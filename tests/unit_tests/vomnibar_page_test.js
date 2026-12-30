import * as testHelper from "./test_helper.js";
import "../../tests/unit_tests/test_chrome_stubs.js";
import * as completers from "../../background_scripts/completion/completers.js";
import * as vomnibarPage from "../../pages/vomnibar_page.js";
import * as UIComponentMessenger from "../../pages/ui_component_messenger.js";
import * as userSearchEngines from "../../background_scripts/user_search_engines.js";
import * as commands from "../../background_scripts/commands.js";
import * as completersTest from "./completion/completers_test.js";

function newKeyEvent(properties) {
  return Object.assign(
    {
      type: "keydown",
      key: "a",
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      metaKey: false,
      stopImmediatePropagation: function () {},
      preventDefault: function () {},
    },
    properties,
  );
}

context("vomnibar page", () => {
  let ui;
  setup(async () => {
    await testHelper.jsdomStub("pages/vomnibar_page.html");
    stub(
      chrome.runtime,
      "sendMessage",
      testHelper.withPromise((message) => {
        if (message.handler == "filterCompletions") {
          return [];
        }
      }),
    );
    vomnibarPage.reset();
    await vomnibarPage.activate();
    ui = vomnibarPage.ui;
  });

  should("hide when escape is pressed", async () => {
    ui.setQuery("www.example.com");
    // Here we assert that the dialog has been reset when esc is pressed, which happens as part of
    // hiding the dialog. It would be better to check more directly that the dialog was hidden, but
    // jacking into the channels for this are not worthwhile for this test.
    await ui.onKeyEvent(newKeyEvent({ key: "Escape" }));
    assert.equal("", ui.input.value);
  });

  should("edit a completion's URL when ctrl-enter is pressed", async () => {
    stub(
      chrome.runtime,
      "sendMessage",
      testHelper.withPromise((message) => {
        if (message.handler == "filterCompletions") {
          const s = new completers.Suggestion({ url: "http://hello.com" });
          return [s];
        }
      }),
    );
    await ui.update();
    await ui.onKeyEvent(newKeyEvent({ type: "keydown", key: "up" }));
    // TODO(philc): Why does this need to be lowercase enter?
    await ui.onKeyEvent(newKeyEvent({ type: "keypress", ctrlKey: true, key: "enter" }));
    assert.equal("http://hello.com", ui.input.value);
  });

  should("open the last list again with the same query and selection", async () => {
    const saved = {};
    stub(chrome.storage.session, "set", (items) => Object.assign(saved, items));
    stub(chrome.runtime, "sendMessage", (message) =>
      Promise.resolve(
        message.handler == "filterCompletions"
          ? ["https://a/", "https://b/", "https://c/"].map((url, i) => ({ url, tabId: i, html: "" }))
          : undefined,
      ));
    await vomnibarPage.activate({ completer: "tabText", selectFirst: true });
    // Nothing is kept until the user types something.
    ui.hide();
    assert.equal(undefined, saved.lastList);
    await vomnibarPage.activate({ completer: "tabText", selectFirst: true });
    ui.input.value = "cancel";
    await ui.onInput();
    await ui.onKeyEvent(newKeyEvent({ key: "down" }));
    ui.hide();
    // This comes once the list is hidden, and has nothing to add.
    ui.onHidden();
    const { lastList } = saved;
    assert.equal("tabText cancel 1", [
      lastList.completer,
      lastList.query,
      lastList.selected.tabId,
    ].join(" "));
    await vomnibarPage.activate(JSON.parse(JSON.stringify(lastList)));
    assert.equal("cancel", ui.input.value);
    assert.equal(1, ui.selection);
    // The tab was closed since.
    await vomnibarPage.activate({ ...lastList, selected: { tabId: 9, url: "https://z/" } });
    assert.equal(0, ui.selection);
    await vomnibarPage.activate({ completer: "commands", query: "zoom" });
    ui.hide();
    assert.equal("tabText", saved.lastList.completer);
  });

  should("list what was copied, and forget one of the texts", async () => {
    const sent = [];
    stub(chrome.runtime, "sendMessage", (message) => {
      sent.push(message);
      return Promise.resolve();
    });
    const copies = ["cancel <b>", "refund", "cancel later"].map((text, i) => ({
      id: 9 - i,
      text,
      title: "Terms & more",
      time: Date.now() - i * 60 * 60 * 1000,
    }));
    await vomnibarPage.activate({ completer: "copies", selectFirst: true, copies });
    assert.equal(3, ui.completions.length);
    assert.isTrue(ui.completions[0].html.includes("cancel &lt;b&gt;"));
    assert.isTrue(/Terms &amp; more · 1 hr\.? ago/.test(ui.completions[1].html));
    ui.input.value = "cancel";
    await ui.onInput();
    assert.equal("9,7", ui.completions.map((c) => c.copyId).join());
    await ui.onKeyEvent(newKeyEvent({ key: "Delete", shiftKey: true }));
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(9, sent.find((m) => m.handler === "removeCopiedText").id);
    assert.equal("7", ui.completions.map((c) => c.copyId).join());
  });

  should("list the sentences which match, count them, and go to the selected one", async () => {
    const sentences = ["One.", "Two.", "Three."].map((text) => ({ text, heading: "" }));
    await vomnibarPage.activate({ completer: "sentences", selectFirst: true, sentences });
    assert.isTrue(ui.box.classList.contains("sentences"));
    assert.equal(0, ui.completionList.children.length);
    assert.equal("", ui.countLabel.textContent);
    ui.input.value = "t";
    await ui.onInput();
    assert.equal(2, ui.completionList.children.length);
    assert.equal("2 sentences", ui.countLabel.textContent);
    await ui.onKeyEvent(newKeyEvent({ key: "down" }));
    const messages = [];
    stub(ui, "hide", (callback) => callback());
    stub(ui, "openCompletion", (completion, _newTab, query) => messages.push([completion, query]));
    await ui.onKeyEvent(newKeyEvent({ type: "keypress", key: "Enter" }));
    assert.equal(2, messages[0][0].sentenceIndex);
    assert.equal("t", messages[0][1]);
    // The next list starts without a count.
    await vomnibarPage.activate({ completer: "tabs" });
    assert.equal("", ui.countLabel.textContent);
  });

  should("go to a note, and remove one", async () => {
    const sent = [];
    let list = [1, 2].map((noteId) => ({ noteId, url: "https://a/", description: "note", html: "" }));
    stub(chrome.runtime, "sendMessage", (message) => {
      sent.push(message);
      if (message.handler === "removeNote") {
        list = list.filter(({ noteId }) => noteId !== message.id);
      }
      return Promise.resolve(message.handler === "filterCompletions" ? list : null);
    });
    await vomnibarPage.activate({ completer: "notes", selectFirst: true });
    assert.isTrue(ui.canRemoveSelected());
    await ui.removeSelected();
    assert.equal("2", ui.completions.map(({ noteId }) => noteId).join());
    ui.openCompletion(ui.completions[0], "tab");
    const { handler, id, openInNewTab } = sent.at(-1);
    assert.equal("goToNote,2,true", [handler, id, openInNewTab].join());
  });

  should("show the text of tabs and of what was copied, from just before the match", async () => {
    const texts = { 1: "x\n".repeat(300) + "You can <b> cancel.", 2: "" };
    stub(chrome.runtime, "sendMessage", (message) =>
      Promise.resolve({
        filterCompletions: () => [
          { tabId: 1, url: "https://a/", description: "tab", html: "" },
          { tabId: 2, url: "https://b/", description: "tab", html: "" },
        ],
        getTabDetail: () => ({ text: texts[message.listedTabId], title: "T" }),
      }[message.handler]?.()));
    const wait = () => new Promise((resolve) => setTimeout(resolve, 110));
    await vomnibarPage.activate({ completer: "tabText", selectFirst: true, query: "cancel" });
    await wait();
    assert.isTrue(ui.isDetailShown());
    // The page's own HTML is only text here.
    assert.isTrue(/^…(x\n){1,200}You can &lt;b&gt; <span class="match">cancel<\/span>\.$/.test(
      ui.detail.querySelector(".detail-text").innerHTML,
    ));
    await ui.onKeyEvent(newKeyEvent({ key: "j", ctrlKey: true }));
    await wait();
    assert.equal("TThis tab's text can't be read", ui.detail.textContent);
    const copies = [{ id: 5, text: "a &amp; b", title: "Copied", time: Date.now() }];
    await vomnibarPage.activate({ completer: "copies", selectFirst: true, copies });
    await wait();
    assert.equal("Copieda &amp; b", ui.detail.textContent);
    // The other lists have only the list, and no website is asked for anything.
    const asked = [];
    stub(chrome.runtime, "sendMessage", (message) => {
      asked.push(message.handler);
      return Promise.resolve(
        message.handler === "filterCompletions"
          ? [{ url: "https://a/", html: "" }, { tabId: 1, url: "https://b/", html: "" }]
          : null,
      );
    });
    for (const completer of ["omni", "bookmarks", "pages", "notes"]) {
      await vomnibarPage.activate({ completer, selectFirst: true, query: "x" });
      await ui.onKeyEvent(newKeyEvent({ key: "j", ctrlKey: true }));
      await wait();
      assert.isTrue(!ui.isDetailShown());
    }
    assert.isTrue(!asked.includes("getTabDetail"));
    await vomnibarPage.activate({ completer: "copies", selectFirst: true, copies });
    await wait();
    assert.isTrue(ui.isDetailShown());
    ui.hide();
    assert.isTrue(!ui.isDetailShown());
    await Settings.set("detailInList", false);
    await vomnibarPage.activate({ completer: "copies", selectFirst: true, copies });
    await wait();
    assert.isTrue(!ui.isDetailShown());
    await Settings.set("detailInList", true);
  });

  should("have the page move along with the selected heading or sentence", async () => {
    const sent = [];
    stub(chrome.storage.session, "get", () => Promise.resolve({ vimiumSecret: "secret" }));
    await UIComponentMessenger.registerPortWithOwnerPage({
      source: globalThis.parent,
      data: "secret",
      ports: [{
        postMessage: ({ name, completer, index }) =>
          sent.push([name, completer, index].filter((x) => x != null).join(" ")),
      }],
    });
    const take = () => sent.splice(0).filter((m) => m.includes("review")).join();
    const headings = ["One", "Two", "Three"].map((text) => ({ text, level: 2 }));
    await vomnibarPage.activate({ completer: "headings", selectFirst: true, headings });
    // The page stays where it is until the user does something.
    assert.equal("", take());
    await ui.onKeyEvent(newKeyEvent({ key: "j", ctrlKey: true }));
    await ui.onKeyEvent(newKeyEvent({ key: "j", ctrlKey: true }));
    assert.equal("preview headings 1,preview headings 2", take());
    ui.hide();
    ui.onHidden();
    assert.equal("cancelPreview,endPreview", take());
    const sentences = ["One.", "Two.", "Three."].map((text) => ({ text, heading: "" }));
    await vomnibarPage.activate({ completer: "sentences", selectFirst: true, sentences });
    for (const query of ["t", "tw", "zzz", ""]) {
      ui.input.value = query;
      await ui.onInput();
    }
    assert.equal("preview sentences 1,restorePreview", take());
    ui.input.value = "t";
    await ui.onInput();
    ui.hide(() => sent.push("chosen in preview"));
    ui.onHidden();
    assert.equal("preview sentences 1,chosen in preview,endPreview", take());
    await Settings.set("movePageWithList", false);
    await vomnibarPage.activate({ completer: "headings", selectFirst: true, headings });
    await ui.onKeyEvent(newKeyEvent({ key: "j", ctrlKey: true }));
    ui.hide();
    assert.equal("", take());
    await Settings.set("movePageWithList", true);
    UIComponentMessenger.unregister();
  });

  should("list headings, filter them, and go to the selected one", async () => {
    const headings = ["One", "Two", "Three"].map((text, i) => ({
      text,
      level: 2,
      isCurrent: i == 1,
    }));
    await vomnibarPage.activate({ completer: "headings", selectFirst: true, headings });
    assert.equal(3, ui.completionList.children.length);
    assert.equal(1, ui.selection);
    ui.input.value = "t";
    await ui.onInput();
    assert.equal(2, ui.completionList.children.length);
    let opened;
    stub(ui, "openCompletion", (completion) => opened = completion.headingIndex);
    stub(ui, "hide", (onHidden) => onHidden());
    // Enter waits for the letters typed just before it.
    ui.input.value = "thr";
    ui.onInput();
    await ui.onKeyEvent(newKeyEvent({ type: "keypress", key: "Enter" }));
    assert.equal(2, opened);
  });

  should("open a heading which is a link, or only go to it", async () => {
    const headings = ["One", "Two"].map((text, i) => ({ text, level: 2, isLink: i == 1 }));
    await vomnibarPage.activate({ completer: "headings", selectFirst: true, headings });
    const keys = () => ui.keysLabel.textContent;
    assert.isFalse(keys().includes("Ctrl+Enter"));
    const targets = [];
    stub(ui, "openCompletion", (_completion, target) => targets.push(target));
    stub(ui, "hide", (onHidden) => onHidden());
    const press = (modifiers) =>
      ui.onKeyEvent(newKeyEvent({ type: "keypress", key: "Enter", ...modifiers }));
    // This one isn't a link.
    await press({ ctrlKey: true });
    assert.equal(0, targets.length);
    await ui.onKeyEvent(newKeyEvent({ key: "down" }));
    assert.isTrue(keys().includes("EnterOpen") && keys().includes("Ctrl+EnterOnly go there"));
    await press({});
    await press({ shiftKey: true });
    await press({ ctrlKey: true });
    assert.equal("current,tab,none", targets.join());
  });

  should("close the selected tab, and stay open", async () => {
    let ids = [1, 2, 3];
    const messages = [];
    stub(
      chrome.runtime,
      "sendMessage",
      testHelper.withPromise((message) => {
        messages.push(message);
        if (message.handler == "closeTab") {
          ids = ids.filter((id) => id !== message.id);
        } else if (message.handler == "filterCompletions") {
          return ids.map((tabId) => ({ description: "tab", tabId, html: "" }));
        }
      }),
    );
    await vomnibarPage.activate({ completer: "tabs", selectFirst: true });
    const pressDelete = async () => {
      await ui.onKeyEvent(newKeyEvent({ key: "Delete", shiftKey: true }));
      await new Promise((resolve) => setTimeout(resolve, 10));
    };
    await ui.onKeyEvent(newKeyEvent({ key: "ArrowDown" }));
    await pressDelete();
    assert.equal("1,3", ids.join());
    assert.equal(1, ui.selection);
    await pressDelete();
    assert.equal("1", ids.join());
    assert.equal(0, ui.selection);
    await Settings.set("closeTabsInList", false);
    await pressDelete();
    assert.equal("1", ids.join());
    await Settings.set("closeTabsInList", true);
    // Enter goes to where the text is.
    await vomnibarPage.activate({ completer: "tabText", selectFirst: true, query: "abc" });
    stub(ui, "hide", (onHidden) => onHidden());
    await ui.onKeyEvent(newKeyEvent({ type: "keypress", key: "Enter" }));
    const { handler, id, query } = messages.at(-1);
    assert.equal("goToTabText,1,abc", [handler, id, query].join());
  });

  should("open a URL-like query when enter is pressed", async () => {
    ui.setQuery("www.example.com");
    let handler = null;
    let url = null;
    stub(
      chrome.runtime,
      "sendMessage",
      testHelper.withPromise((message) => {
        handler = message.handler;
        url = message.url;
      }),
    );
    await ui.onKeyEvent(newKeyEvent({ type: "keypress", key: "Enter" }));
    ui.onHidden();
    assert.equal("openUrlInCurrentTab", handler);
    assert.equal("www.example.com", url);
  });

  should("search for a non-URL query when enter is pressed", async () => {
    ui.setQuery("example");
    let handler = null;
    let query = null;
    stub(
      chrome.runtime,
      "sendMessage",
      testHelper.withPromise((message) => {
        handler = message.handler;
        query = message.query;
      }),
    );
    await ui.onKeyEvent(newKeyEvent({ type: "keypress", key: "Enter" }));
    ui.onHidden();
    assert.equal("launchSearchQuery", handler);
    assert.equal("example", query);
  });

  should("show the list's name with its key, and the keys which work in it", async () => {
    const wait = () => new Promise((resolve) => setTimeout(resolve, 120));
    // Earlier tests have turned these off.
    Object.assign(Settings._settings, { closeTabsInList: true, detailInList: true });
    await commands.Commands.loadKeyMappings("map X Vomnibar.activateTabSelection\nunmap T");
    stub(chrome.runtime, "sendMessage", (message) =>
      Promise.resolve(
        message.handler === "filterCompletions" ? [{ tabId: 1, url: "https://a/", html: "" }] : null,
      ));
    const names = { omni: "o", bookmarks: "b", pages: "gh", tabText: "ga", notes: "gM", tabs: "X" };
    for (const [completer, key] of Object.entries(names)) {
      await vomnibarPage.activate({ completer });
      await wait();
      assert.equal(key + I18n.get(`list_${completer}`), ui.listName.textContent);
      // Only this list has more than one kind of entry.
      assert.equal(completer !== "omni", ui.box.classList.contains("one-kind"));
      assert.equal(completer === "tabs", ui.box.classList.contains("tabs"));
      const hasGrayUrls = ["omni", "tabs", "bookmarks"].includes(completer);
      assert.equal(hasGrayUrls, ui.box.classList.contains("gray-urls"));
    }
    await vomnibarPage.activate({ completer: "omni", newTab: true });
    await wait();
    assert.equal("O", ui.listName.querySelector("kbd").textContent);
    const shownKeys = () => [...ui.keysLabel.querySelectorAll("kbd")].map((e) => e.textContent);
    // Nothing is selected yet, so nothing can be removed.
    assert.equal(["Ctrl+J K", "Enter", "Esc"], shownKeys());
    assert.equal("0/1", ui.positionLabel.textContent);
    await vomnibarPage.activate({ completer: "tabs", selectFirst: true });
    await wait();
    assert.isTrue(ui.isDetailShown());
    assert.equal(["Ctrl+J K", "Enter", "Shift+Delete", "Esc"], shownKeys());
    // The key itself works there too.
    assert.equal("detail-down", ui.actionFromKeyEvent(newKeyEvent({ key: "d", ctrlKey: true })));
    assert.equal("1/1", ui.positionLabel.textContent);
    await vomnibarPage.activate({ completer: "tabText", selectFirst: true });
    await wait();
    assert.equal(["Ctrl+J K", "Enter", "Ctrl+D U", "Shift+Delete", "Esc"], shownKeys());
  });

  should("open entries next to the current tab", async () => {
    const sent = [];
    const entries = [
      { description: "tab", tabId: 5, url: "https://a/", html: "" },
      { description: "history", url: "https://b/", html: "" },
    ];
    stub(chrome.runtime, "sendMessage", (message) => {
      sent.push(message);
      return Promise.resolve(message.handler === "filterCompletions" ? entries : null);
    });
    await vomnibarPage.activate({ completer: "tabs", selectFirst: true, splitView: true });
    await ui.handleEnterKey(newKeyEvent({ key: "Enter" }));
    ui.onHidden();
    assert.equal(["openTabInSplitView", 5], [sent.at(-1).handler, sent.at(-1).id]);
    ui.openCompletion(entries[1], "split");
    assert.equal(["openUrlInSplitView", "https://b/"], [sent.at(-1).handler, sent.at(-1).url]);
    await ui.launchUrl("javascript:x", "split");
    assert.equal("openUrlInCurrentTab", sent.at(-1).handler);
    await vomnibarPage.activate({ completer: "omni", splitView: true });
    assert.isTrue(ui.keysLabel.textContent.includes(I18n.get("list_chooseForSplitView")));
  });

  should("show an icon for each kind of entry in the list of everything", async () => {
    stub(chrome.runtime, "getURL", (path) => `chrome-extension://abc${path}`);
    const suggest = (description, options) => {
      const suggestion = new completers.Suggestion({
        url: "https://a/",
        title: "a",
        queryTerms: [],
        relevancy: 1,
        description,
        ...options,
      });
      suggestion.generateHtml();
      return JSON.parse(JSON.stringify(suggestion));
    };
    const custom = { insertText: "x", isCustomSearch: true };
    const entries = [
      ...["tab", "history", "bookmark", "domain"].map((kind) => suggest(kind)),
      suggest("Wikipedia", custom),
    ];
    stub(chrome.runtime, "sendMessage", (message) =>
      Promise.resolve(message.handler === "filterCompletions" ? entries : null));
    await vomnibarPage.activate({ completer: "omni" });
    const icons = [...ui.completionList.querySelectorAll("li > .top-half > .kind")];
    const names = ["tab", "history", "bookmark", "domain"].map((kind) => I18n.get(`source_${kind}`));
    assert.equal([...names, "Wikipedia"], icons.map((icon) => icon.title));
    assert.equal([...names, "Wikipedia"], icons.map((icon) => icon.getAttribute("aria-label")));
    const kinds = ["tab", "history", "bookmark", "domain", "search"];
    assert.equal(kinds.map((kind) => `kind kind-${kind}`), icons.map((icon) => icon.className));
    assert.equal(5, new Set(icons.map((icon) => icon.querySelector("svg").innerHTML)).size);
    // The name of the selected entry's kind is at the top.
    assert.equal("", ui.kindLabel.textContent);
    await ui.onKeyEvent(newKeyEvent({ key: "j", ctrlKey: true }));
    await ui.onKeyEvent(newKeyEvent({ key: "j", ctrlKey: true }));
    assert.equal(names[1], ui.kindLabel.textContent);
    // The other lists have one kind each, so there's nothing to tell apart.
    await vomnibarPage.activate({ completer: "bookmarks", selectFirst: true });
    assert.equal(0, ui.completionList.querySelectorAll(".kind").length);
    assert.equal("", ui.kindLabel.textContent);
  });

  should("be as dark as the user wants", async () => {
    const opacity = () => ui.box.style.getPropertyValue("--opacity");
    assert.equal("0.85", opacity());
    const { listDarkness } = Settings._settings;
    for (const [setting, expected] of [[60, "0.6"], [100, "1"], [5, "0.5"], ["x", "1"]]) {
      Settings._settings.listDarkness = setting;
      await vomnibarPage.activate({ completer: "omni" });
      assert.equal(expected, opacity());
    }
    Settings._settings.listDarkness = listDarkness;
  });

  // This test covers #4396.
  should("not treat javascript keywords as user-defined search engines", () => {
    ui.setQuery("constructor "); // "constructor" is a built-in JS property
    ui.onInput();
    // The query should not be treated as a user search engine.
    assert.equal("constructor ", ui.input.value);
  });

  should("use custom search engine when enter is pressed before completions arrive", async () => {
    userSearchEngines.set("e: https://www.example.com/search?q=%s Example");

    let capturedUrl = null;
    stub(
      chrome.runtime,
      "sendMessage",
      testHelper.withPromise((message) => {
        // Return a never-resolving promise for filterCompletions to simulate the race condition
        // where the user hits Enter before the background page responds with completions.
        if (message.handler === "filterCompletions") {
          return new Promise(() => {});
        }
        if (message.handler === "openUrlInCurrentTab") {
          capturedUrl = message.url;
        }
      }),
    );

    ui.setQuery("e hello");
    ui.onInput();
    // completions is empty because the filterCompletions stub, above, is unresolved.
    assert.equal(0, ui.completions.length);

    await ui.onKeyEvent(newKeyEvent({ type: "keypress", key: "Enter" }));
    ui.onHidden();

    assert.equal("https://www.example.com/search?q=hello", capturedUrl);
  });

  should("create command suggestions with correct HTML for key bindings", async () => {
    await commands.Commands.loadKeyMappings("");
    const multiCompleter = new completers.Multi([new completers.Command()]);
    const suggestions = await completersTest.filterCompleter(multiCompleter, [
      "go",
      "tab",
      "right",
    ]);
    stub(chrome.runtime, "sendMessage", testHelper.withPromise(() => suggestions));
    await ui.updateCompletions();
    assert.equal(1, ui.completionList.childNodes.length);
    const keys = Array.from(ui.completionList.querySelectorAll(".key")).map((x) => x.textContent);
    assert.equal(["K", "gt"], keys);
  });
});
