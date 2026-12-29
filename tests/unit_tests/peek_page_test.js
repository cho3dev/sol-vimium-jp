import * as testHelper from "./test_helper.js";
import "../../tests/unit_tests/test_chrome_stubs.js";
import "../../lib/settings.js";
import * as peekPage from "../../pages/peek_page.js";
import * as UIComponentMessenger from "../../pages/ui_component_messenger.js";

const newKeyEvent = (key) => ({
  type: "keydown",
  key,
  code: "",
  preventDefault() {},
  stopImmediatePropagation() {},
});

context("peek page", () => {
  let listener, sent, answer, posted;
  const page = () => document.querySelector("#page");
  const wait = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

  setup(async () => {
    await testHelper.jsdomStub("pages/peek_page.html");
    stub(globalThis, "DOMParser", globalThis.window.DOMParser);
    stub(globalThis, "Node", globalThis.window.Node);
    await Settings.onLoaded();
    sent = [];
    answer = { canEmbed: true, url: "https://a/x", tabId: 7 };
    stub(chrome.runtime, "sendMessage", (message) => {
      sent.push(message);
      return Promise.resolve(
        message.asText ? { html: "<title>T</title><p>Text <b>only</b></p>", url: "https://a/x" } : answer,
      );
    });
    stub(chrome.runtime.onMessage, "addListener", (fn) => listener = fn);
    peekPage.reset();
    posted = [];
    await UIComponentMessenger.registerPortWithOwnerPage({
      source: globalThis.parent,
      data: (await chrome.storage.session.get("vimiumSecret")).vimiumSecret,
      ports: [{ postMessage: (message) => posted.push(message) }],
    });
    posted.length = 0;
  });

  teardown(() => {
    peekPage.hidden();
    UIComponentMessenger.unregister();
  });

  should("show the page itself, and scroll and leave it", async () => {
    await peekPage.show("https://a/x");
    const frame = page().querySelector("iframe");
    assert.equal("https://a/x", frame.src);
    // The page can't take the tab over.
    assert.isTrue(!frame.getAttribute("sandbox").includes("top-navigation"));
    assert.isTrue(!frame.getAttribute("sandbox").includes("modals"));
    // Other tabs may be showing pages too.
    listener({ handler: "peekedPageIsReady" }, { tab: { id: 8 }, frameId: 3 });
    assert.isTrue(page().querySelector(".peek-note") != null);
    listener({ handler: "peekedPageIsReady" }, { tab: { id: 7 }, frameId: 4 });
    assert.equal(null, page().querySelector(".peek-note"));
    peekPage.onKeyEvent(newKeyEvent("d"));
    const { handler, frameId, amount } = sent.at(-1);
    assert.equal("scrollPeekedPage 4 0.5", [handler, frameId, amount].join(" "));
    listener({ handler: "peekedPageEscape" }, { tab: { id: 7 }, frameId: 4 });
    assert.equal("hide", posted.at(-1).name);
    peekPage.hidden();
    assert.equal(null, page().querySelector("iframe"));
  });

  should("show the text if the page doesn't come up in the frame", async () => {
    await peekPage.show("https://a/x");
    page().querySelector("iframe").dispatchEvent(new globalThis.window.Event("load"));
    await wait(1600);
    assert.equal(null, page().querySelector("iframe"));
    assert.equal("TText only", page().textContent);
  });

  should("change between the page and its text", async () => {
    await peekPage.show("https://a/x");
    await peekPage.onKeyEvent(newKeyEvent("m"));
    assert.equal("TText only", page().textContent);
    await peekPage.onKeyEvent(newKeyEvent("m"));
    assert.isTrue(page().querySelector("iframe") != null);
    Settings._settings.embedPages = false;
    await peekPage.show("https://a/x");
    assert.equal("TText only", page().textContent);
    Settings._settings.embedPages = true;
  });

  should("show pictures, and only text for what's in the page", async () => {
    answer = {
      html: '<p>One &lt;b&gt;</p><img src="p.png" onerror="x"><h2>Two</h2><ul><li>Three</li></ul>',
      url: "https://a/dir/",
    };
    await peekPage.show("https://a/dir/");
    assert.equal("One <b>TwoThree", page().textContent);
    assert.equal("https://a/dir/p.png", page().querySelector("img").src);
    assert.equal(null, page().querySelector("img").getAttribute("onerror"));
    assert.equal("Two", page().querySelector(".peek-heading").textContent);
  });

  should("say why there's nothing to show", async () => {
    for (const error of ["type", "action", "failed"]) {
      answer = { error };
      await peekPage.show("https://a/x");
      const key = { type: "peek_notPage", action: "peek_action", failed: "peek_failed" }[error];
      assert.equal(I18n.get(key), page().textContent);
    }
  });

  should("open the page, or close", async () => {
    await peekPage.show("https://a/x");
    peekPage.onKeyEvent(newKeyEvent("t"));
    peekPage.onKeyEvent(newKeyEvent("Enter"));
    peekPage.onKeyEvent(newKeyEvent("q"));
    peekPage.onKeyEvent(newKeyEvent("Escape"));
    assert.equal(
      "openPeeked true,hide,openPeeked false,hide,hide,hide",
      posted.map(({ name, newTab }) => newTab == null ? name : `${name} ${newTab}`).join(),
    );
  });
});
