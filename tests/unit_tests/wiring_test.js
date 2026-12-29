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
    assert.equal("select,2 findInPage,2,cancel", sent.slice(-2).join(" "));
    await send({ handler: "closeTab", id: 2 });
    assert.equal("2", removed.join());
    assert.equal("", await ids("cancel"));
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

  should("handle each message which pages and content scripts send", () => {
    const directories = ["content_scripts", "pages", "lib"];
    const files = JSON.parse(readText("manifest.json")).content_scripts[0].js.concat([
      "pages/vomnibar_page.js",
      "pages/page_list_filter.js",
      "pages/options.js",
      "pages/action.js",
      "pages/help_dialog_page.js",
      "pages/hud_page.js",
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
