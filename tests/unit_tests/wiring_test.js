import "./test_helper.js";
import * as testHelper from "./test_helper.js";

const readText = (path) => Deno.readTextFileSync(path);

// Everything here goes through the background page's message listener, as it does in the browser.
const listeners = [];
chrome.runtime.onMessage.addListener = (listener) => listeners.push(listener);
chrome.runtime.getURL = (path) => `https://extension.test/${path.replace(/^\//, "")}`;
globalThis.fetch = (url) => {
  const path = String(url).replace("https://extension.test/", "");
  return path.endsWith(".txt")
    ? Promise.resolve({ text: () => Promise.resolve(readText(path)) })
    : Promise.reject(new Error("There are only text files here."));
};
const event = { addListener() {} };
for (const area of ["tabs", "windows"]) {
  for (const name of ["onActivated", "onRemoved", "onReplaced", "onFocusChanged"]) {
    chrome[area] ??= {};
    chrome[area][name] ??= event;
  }
}
chrome.history = {
  search: async () => [
    { url: "https://often/", title: "Often", visitCount: 9, lastVisitTime: Date.now() },
    { url: "https://once/", title: "Once", visitCount: 1, lastVisitTime: Date.now() },
  ],
  onVisited: event,
  onVisitRemoved: event,
};
chrome.bookmarks ??= {};
chrome.bookmarks.getTree ??= async () => [];
await import("../../background_scripts/main.js");
const { defaultKeyMappings } = await import("../../background_scripts/commands.js");
const { list } = await import("../../background_scripts/all_commands.js");

const send = (request, sender = {}) =>
  new Promise((resolve, reject) => {
    const isHandled = listeners.some((listener) =>
      listener(
        request,
        { tab: { id: 1, url: "https://a/" }, url: "https://a/", frameId: 0, ...sender },
        resolve,
      )
    );
    if (!isHandled) {
      reject(new Error(`Nothing handles ${request.handler}`));
    }
  });

context("wiring", () => {
  let tabs, sent, removed;

  setup(async () => {
    await Settings.load();
    await chrome.storage.session.clear();
    await chrome.storage.local.set({ dataNoticeAccepted: 1 });
    tabs = [
      { id: 1, title: "One", url: "https://a/", active: true },
      { id: 2, title: "Two", url: "https://b/" },
      { id: 3, title: "Two", url: "https://b/" },
      { id: 4, title: "Settings", url: "chrome://settings" },
    ];
    sent = [];
    removed = [];
    stub(chrome.tabs, "query", testHelper.withPromise(() => tabs));
    stub(chrome.tabs, "get", testHelper.withPromise((id) => tabs.find((t) => t.id === id)));
    stub(chrome.tabs, "update", testHelper.withPromise((id) => sent.push(["select", id])));
    stub(chrome.windows, "update", testHelper.withPromise(() => {}));
    stub(chrome.tabs, "remove", async (ids) => {
      removed.push(...[ids].flat());
      tabs = tabs.filter((t) => !removed.includes(t.id));
    });
    stub(chrome.tabs, "sendMessage", async (id, message) => {
      sent.push([message.handler, id, message.query ?? message.message]);
      if (message.handler === "getPageText") {
        if (id === 4) {
          throw new Error("Could not establish connection.");
        }
        return { 1: "First page.", 2: "You can cancel at any time.", 3: "Hello" }[id];
      }
    });
  });

  should("have a completer for each list which the Vomnibar opens", async () => {
    const source = readText("content_scripts/vomnibar.js");
    const names = new Set([...source.matchAll(/completer: "(\w+)"/g)].map(([_, name]) => name));
    // The Vomnibar filters what's on the page by itself.
    names.delete("headings");
    names.delete("sentences");
    names.delete("copies");
    assert.isTrue(names.size >= 6);
    for (const completerName of names) {
      await send({ handler: "refreshCompletions", completerName });
      const results = await send({
        handler: "filterCompletions",
        completerName,
        queryTerms: [],
        query: "",
      });
      assert.isTrue(Array.isArray(results));
    }
  });

  should("search the text of tabs, go to one, and close one", async () => {
    await send({ handler: "refreshCompletions", completerName: "tabText" });
    const search = (query) =>
      send({
        handler: "filterCompletions",
        completerName: "tabText",
        queryTerms: query.split(" "),
        query,
      });
    const ids = async (query) => (await search(query)).map((c) => c.tabId).join();
    assert.equal("2", await ids("cancel"));
    assert.equal("2", await ids("かいやく"));
    assert.equal("4", await ids("settings"));
    assert.equal("", await ids("nothing"));
    const [completion] = await search("cancel");
    assert.equal("tab", completion.description);
    assert.isTrue(completion.html.includes("at any time"));
    await send({ handler: "goToTabText", id: 2, query: "cancel" });
    assert.equal("select,2 goToMatch,2,cancel", sent.slice(-2).join(" "));
    await send({ handler: "closeTab", id: 2 });
    assert.equal("2", removed.join());
    assert.equal("", await ids("cancel"));
  });

  should("go through the matches in each tab", async () => {
    const pages = { 1: "cancel cancel", 2: "You can cancel.", 3: "Nothing any more", 4: "cancel" };
    const visited = [];
    stub(chrome.tabs, "sendMessage", async (id, message) => {
      if (message.handler === "getPageText") {
        return id === 3 ? "cancel" : pages[id];
      } else if (message.handler === "goToMatch") {
        if (id === 4) {
          throw new Error("The tab is asleep.");
        }
        visited.push(`${id}${message.fromEnd ? "-" : "+"}`);
        return pages[id].includes(message.query);
      } else {
        visited.push(message.message);
      }
    });
    const walk = (id, step, more = {}) =>
      send(
        { handler: "walkTabMatches", step, query: null, hasMore: false, ...more },
        { tab: tabs.find((t) => t.id === id) },
      );
    assert.equal("none", await walk(1, 1));
    await send({ handler: "refreshCompletions", completerName: "tabText" });
    const results = await send({
      handler: "filterCompletions",
      completerName: "tabText",
      queryTerms: ["cancel"],
      query: "cancel",
    });
    assert.equal(4, results.length);
    const order = results.map((r) => r.tabId);
    await send({ handler: "goToTabText", id: order[0], query: "cancel" });
    assert.equal("here", await walk(order[0], 1, { hasMore: true, query: "cancel" }));
    visited.length = 0;
    // Tabs which are asleep or have changed are left out.
    let id = order[0];
    const seen = [id];
    while (await walk(id, 1) === "moved") {
      id = Number(visited.at(-2)[0]);
      seen.push(id);
    }
    assert.equal(order.filter((i) => i < 3).join(), seen.join());
    assert.isTrue(/^Tab \d of 4$/.test(visited.findLast((v) => v.startsWith("Tab"))));
    // Going back starts from the end of the page.
    assert.equal("moved", await walk(id, -1));
    assert.equal(`${seen[0]}-`, visited.at(-2));
    assert.equal("end", await walk(seen[0], -1));
  });

  should("give tabs numbers, and go back to them even after they were closed", async () => {
    const run = (command, id, options = {}) =>
      send(
        { handler: "runBackgroundCommand", registryEntry: { command, options } },
        { tab: tabs.find((t) => t.id === id) },
      );
    const lastMessage = () => sent.findLast(([handler]) => handler === "showMessage").at(-1);
    await run("numberTab", 1);
    assert.equal("This tab is number 1. '1 comes back", lastMessage());
    await run("numberTab", 2);
    await run("numberTab", 1);
    assert.equal("This tab is number 1. '1 comes back", lastMessage());
    assert.equal('{"1":"One","2":"Two"}', JSON.stringify(await send({ handler: "getNumberedTabs" })));
    await run("goToNumberedTab", 1, { number: "2" });
    assert.equal("select,2", sent.at(-1).join());
    await run("goToNumberedTab", 1, { number: "7" });
    assert.equal("There's no tab with number 7", lastMessage());
    // Another tab shows the same page, so this goes there.
    tabs = tabs.filter((t) => t.id !== 2);
    await run("goToNumberedTab", 1, { number: "2" });
    assert.equal("select,3", sent.at(-1).join());
    // Now the page isn't open anywhere.
    tabs = tabs.filter((t) => t.id !== 3);
    const opened = [];
    stub(chrome.tabs, "create", async ({ url }) => {
      opened.push(url);
      tabs.push({ id: 8, url, title: "New" });
      return tabs.at(-1);
    });
    await run("goToNumberedTab", 1, { number: "2" });
    assert.equal("https://b/", opened.join());
    assert.equal("select,8", sent.at(-1).join());
    await run("unnumberTab", 1);
    assert.equal("Took number 1 away", lastMessage());
    await run("unnumberTab", 1);
    assert.equal("This tab has no number", lastMessage());
    // The number is free again.
    await run("numberTab", 4);
    assert.equal("This tab is number 1. '1 comes back", lastMessage());
    tabs.push({ id: 9, url: "https://s/", title: "Secret", incognito: true });
    await run("numberTab", 9);
    assert.equal("Incognito tabs can't have numbers", lastMessage());
  });

  should("keep what the user copies, newest first, and only outside of incognito windows", async () => {
    const add = (text, tab = tabs[0]) => send({ handler: "addCopiedText", text }, { tab });
    const texts = async () =>
      (await send({ handler: "getCopiedTexts" })).map((copy) => `${copy.title}:${copy.text}`).join();
    // These arrive at the same time, and none gets lost.
    await Promise.all([add("a"), add("b", tabs[1]), add("c")]);
    assert.equal("One:c,Two:b,One:a", await texts());
    // Copying the same text again only moves it.
    await add("a", tabs[1]);
    await add("secret", { ...tabs[0], incognito: true });
    await add("x".repeat(200001));
    assert.equal("Two:a,One:c,Two:b", await texts());
    const ids = (await send({ handler: "getCopiedTexts" })).map((copy) => copy.id);
    assert.equal(3, new Set(ids).size);
    await send({ handler: "removeCopiedText", id: ids[1] });
    assert.equal("Two:a,Two:b", await texts());
    for (let i = 0; i < 60; i++) {
      await add(`text ${i}`);
    }
    assert.equal(50, (await send({ handler: "getCopiedTexts" })).length);
    for (let i = 0; i < 6; i++) {
      await add(String(i).repeat(190000));
    }
    assert.equal(5, (await send({ handler: "getCopiedTexts" })).length);
  });

  should("list the open tabs as Markdown", async () => {
    const { text, count } = await send({ handler: "getTabList", window: false });
    assert.equal(4, count);
    assert.isTrue(text.startsWith("- [One](https://a/)\n- [Two](https://b/)\n"));
  });

  should("close duplicate tabs", async () => {
    await send({
      handler: "runBackgroundCommand",
      registryEntry: { command: "closeDuplicateTabs", options: {} },
    });
    assert.equal(1, removed.length);
    assert.equal("showMessage,1,Closed 1 tab. X reopens it", sent.at(-1).join());
  });

  should("show tabs side by side", async () => {
    const calls = [];
    tabs = tabs.map((tab, i) => ({
      ...tab,
      index: i,
      windowId: 1,
      groupId: -1,
      pinned: false,
      splitViewId: -1,
    }));
    const run = (command) =>
      send({ handler: "runBackgroundCommand", registryEntry: { command, options: {} } });
    // Older versions of Chrome can't do this.
    await run("addSplitView");
    assert.equal("showMessage,1,This takes Chrome 155 or later", sent.at(-1).join());
    chrome.tabs.createSplit = async (ids) => {
      calls.push(`split ${ids}`);
      const [a, b] = ids.map((id) => tabs.find((t) => t.id === id));
      assert.equal(1, Math.abs(a.index - b.index));
      a.splitViewId = b.splitViewId = 7;
    };
    chrome.tabs.unsplit = async (id) => {
      calls.push(`unsplit ${id}`);
      tabs.filter((t) => t.splitViewId === id).forEach((t) => t.splitViewId = -1);
    };
    stub(chrome.tabs, "move", async (id, { index }) => {
      const tab = tabs.find((t) => t.id === id);
      tabs = tabs.filter((t) => t.id !== id);
      tabs.splice(index, 0, tab);
      tabs.forEach((t, i) => t.index = i);
    });
    stub(chrome.tabs, "create", async (config) => {
      calls.push(`create ${config.url} ${config.splitWithTabId}`);
      return { id: 20 };
    });
    const order = () => tabs.map((t) => t.id).join("");
    try {
      await run("separateSplitView");
      assert.equal("showMessage,1,This tab isn't in a split view", sent.at(-1).join());
      await send({ handler: "openUrlInSplitView", url: "https://new/" });
      assert.equal("create https://new/ 1", calls.pop());
      // A tab from the right, and then another one in its place. The first one stays open.
      await send({ handler: "openTabInSplitView", id: 3 });
      assert.equal(["1324", "split 1,3", "select,3"], [order(), calls.pop(), sent.at(-1).join()]);
      await send({ handler: "openTabInSplitView", id: 4 });
      assert.equal(["1432", "unsplit 7,split 1,4"], [order(), calls.splice(0).join()]);
      assert.equal(0, removed.length);
      // The other side shows the next page.
      stub(chrome.tabs, "update", async (id, change) => calls.push(`${id} ${change.url ?? ""}`));
      await send({ handler: "openUrlInSplitView", url: "https://next/" });
      assert.equal("4 https://next/,4 ", calls.splice(0).join());
      await run("reverseSplitViewTabs");
      assert.equal("4132", order());
      // A tab from the left goes to the right too.
      await run("separateSplitView");
      await send({ handler: "openTabInSplitView", id: 4 });
      assert.equal("1432", order());
      await run("addSplitView");
      assert.equal("showMessage,1,There are two tabs here already", sent.at(-1).join());
      await run("closeSplitViewTabs");
      assert.equal("1,4", removed.join());
      calls.length = 0;
      Settings._settings.splitView = false;
      tabs.push({ id: 1, url: "https://a/", splitViewId: -1 });
      await send({ handler: "openUrlInSplitView", url: "https://new/" });
      assert.equal(0, calls.length);
    } finally {
      Settings._settings.splitView = true;
      delete chrome.tabs.createSplit;
      delete chrome.tabs.unsplit;
    }
  });

  should("list something for `o` before anything is typed", async () => {
    const list = async () =>
      (await send({
        handler: "filterCompletions",
        completerName: "omni",
        queryTerms: [],
        query: "",
      })).map((c) => `${c.description} ${c.url}`);
    await send({ handler: "refreshCompletions", completerName: "omni" });
    const entries = await list();
    assert.isTrue(entries[0].startsWith("tab "));
    assert.equal(["topSite https://often/", "history https://once/"], entries.slice(-2));
    Settings._settings.listBeforeTyping = false;
    assert.equal([], await list());
    Settings._settings.listBeforeTyping = true;
  });

  should("have a function for each command, and a command for each key", () => {
    const source = readText("content_scripts/mode_normal.js");
    const missing = list.filter(({ name, background }) =>
      background
        ? globalThis.BackgroundCommands[name] == null
        : !new RegExp(`^  (?:async )?"?${name.replace(".", "\\.")}"?[:(]`, "m").test(source) &&
          !source.includes(`command === "${name}"`)
    );
    assert.equal("", missing.map(({ name }) => name).join());
    const unknown = Object.values(defaultKeyMappings)
      .filter((command) => !list.some(({ name }) => name === command.split(" ")[0]));
    assert.equal("", unknown.join());
  });

  should("keep no copied text before the user has agreed", async () => {
    const add = (text) => send({ handler: "addCopiedText", text }, { tab: tabs[0] });
    await chrome.storage.local.set({ dataNoticeAccepted: null });
    await add("a");
    assert.equal(0, (await send({ handler: "getCopiedTexts" })).length);
    await send({ handler: "acceptDataNotice" });
    await add("b");
    assert.equal("b", (await send({ handler: "getCopiedTexts" })).map(({ text }) => text).join());
  });

  should("add the notes of a backup to the ones which are here", async () => {
    await chrome.storage.local.set({ notes: [] });
    const save = (text) =>
      send({
        handler: "saveNote",
        note: { url: "https://a/", title: "A", text, quote: "q", occurrence: 0 },
      });
    await save("one");
    const backup = await send({ handler: "exportNotes" });
    await save("two");
    const extra = { url: "https://b/", text: "three", quote: "r", id: 1, time: 5, html: "x" };
    const broken = [null, "x", { url: "https://b/" }, { url: 1, text: "t", quote: "q" }];
    await send({ handler: "importNotes", notes: [...backup, extra, ...broken] });
    // Loading the same file again changes nothing.
    await send({ handler: "importNotes", notes: [...backup, extra] });
    await send({ handler: "importNotes", notes: "x" });
    const notes = await send({ handler: "exportNotes" });
    assert.equal("one,three,two", notes.map(({ text }) => text).sort().join());
    assert.equal(3, new Set(notes.map(({ id }) => id)).size);
    assert.isFalse("html" in notes.find(({ text }) => text === "three"));
    await chrome.storage.local.set({ notes: [] });
  });

  should("keep notes, list them, and go to the page of one", async () => {
    await chrome.storage.local.remove?.("notes");
    const note = { url: "https://b/x#y", title: "Two", text: "check this", quote: "You can" };
    await send({ handler: "saveNote", note });
    await send({ handler: "saveNote", note }, { tab: { id: 9, url: "https://a/", incognito: true } });
    const [found] = await send({
      handler: "filterCompletions",
      completerName: "notes",
      queryTerms: ["check"],
      query: "check",
    });
    assert.equal("check this — Two", found.title);
    await send({ handler: "goToNote", id: found.noteId });
    assert.equal("select,1", sent.at(-1).join());
    const get = (url) => send({ handler: "getNotes", url });
    assert.equal(0, (await get("https://a/")).notes.length);
    const { notes, idToShow } = await get("https://b/x");
    assert.equal("1,true", [notes.length, idToShow === found.noteId].join());
    assert.equal(undefined, (await get("https://b/x")).idToShow);
    // Already there.
    await send({ handler: "goToNote", id: found.noteId }, { tab: { id: 2, url: "https://b/x#z" } });
    assert.equal("showNote,2", sent.at(-1).slice(0, 2).join());
    await send({ handler: "removeNote", id: found.noteId });
    assert.equal(0, (await get("https://b/x")).notes.length);
  });

  should("show each tab's own picture or text next to the lists", async () => {
    await testHelper.jsdomStub("pages/vomnibar_page.html");
    const vomnibarPage = await import("../../pages/vomnibar_page.js");
    // As in the browser, the messages go through the background page.
    stub(chrome.runtime, "sendMessage", async (message) => {
      const answer = await send(JSON.parse(JSON.stringify(message)));
      return answer === undefined ? undefined : JSON.parse(JSON.stringify(answer));
    });
    await chrome.storage.session.set({
      tabPictures: { 2: { url: "https://b/", time: 1, length: 9 } },
      "tabPicture:2": "data:image/webp;base64,AA",
    });
    vomnibarPage.reset();
    const wait = (ms = 200) => new Promise((resolve) => setTimeout(resolve, ms));
    const press = async (key) => {
      await vomnibarPage.ui.onKeyEvent({
        type: "keydown",
        key,
        code: "",
        ctrlKey: true,
        preventDefault() {},
        stopImmediatePropagation() {},
      });
      await wait();
    };
    const shown = {};
    const list = async (options) => {
      await vomnibarPage.activate({ selectFirst: true, ...options });
      const { ui } = vomnibarPage;
      for (const { tabId } of ui.completions) {
        await wait();
        shown[`${options.completer} ${tabId}`] = [
          ui.detail.textContent,
          ui.detail.querySelector("img")?.src,
        ].join();
        await press("j");
      }
    };
    // Tabs show what they look like, and never their text.
    await list({ completer: "tabs" });
    const noPicture = I18n.get("detail_noPicture");
    assert.equal(`One${noPicture},`, shown["tabs 1"]);
    assert.equal("Two,data:image/webp;base64,AA", shown["tabs 2"]);
    assert.equal(`Two${noPicture},`, shown["tabs 3"]);
    assert.equal(`Settings${noPicture},`, shown["tabs 4"]);
    await list({ completer: "tabText", query: "can" });
    assert.equal("TwoYou can cancel at any time.,data:image/webp;base64,AA", shown["tabText 2"]);
    assert.equal(null, await send({ handler: "getTabDetail", listedTabId: 99 }));
  });

  should("handle each message which pages and content scripts send", () => {
    const directories = ["content_scripts", "pages", "lib"];
    const files = JSON.parse(readText("manifest.json")).content_scripts[0].js.concat([
      "pages/vomnibar_page.js",
      "pages/page_list_filter.js",
      "pages/options.js",
      "pages/action.js",
      "pages/help_dialog_page.js",
      "pages/hud_page.js",
      "pages/list_detail.js",
      "pages/translation_page.js",
    ]);
    assert.isTrue(files.every((f) => directories.includes(f.split("/")[0])));
    const background = readText("background_scripts/main.js");
    const frontend = readText("content_scripts/vimium_frontend.js");
    const all = files.map(readText).join("\n");
    const names = new Set([...all.matchAll(/handler: "(\w+)"/g)].map(([_, name]) => name));
    assert.isTrue(names.size > 25);
    // This one is only sent to see whether anything answers. See action.js.
    names.delete("isVimiumInstalledInTab");
    const missing = [...names].filter((name) => {
      const isHandler = new RegExp(`^  (?:async )?${name}(?:,|:|\\()`, "m");
      return !isHandler.test(background) && !isHandler.test(frontend) &&
        !new RegExp(`\\["${name}"\\]|[!=]== "${name}"`).test(all + frontend);
    });
    assert.equal("", missing.join());
  });
});
