import * as testHelper from "./test_helper.js";
import "../../tests/unit_tests/test_chrome_stubs.js";
import * as hudPage from "../../pages/hud_page.js";
import * as UIComponentMessenger from "../../pages/ui_component_messenger.js";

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

context("hud page", () => {
  setup(async () => {
    stub(Utils, "isFirefox", () => false);
    await testHelper.jsdomStub("pages/hud_page.html");
    // Make Utils.setTimeout synchronous so that the tests easier to deal with.
    stub(Utils, "setTimeout", (_timeout, fn) => {
      fn();
    });
  });

  teardown(() => {
    UIComponentMessenger.unregister();
  });

  should("sets a data-message-name attribute", () => {
    const el = document.querySelector("#hud");
    hudPage.handlers.show({
      text: "example",
      messageName: "example-name",
    });
    assert.equal("example-name", el.dataset.messageName);
  });

  should("find mode hides when escape is pressed", async () => {
    let message;
    const stubPort = {
      postMessage: (event) => {
        message = event;
      },
    };
    await UIComponentMessenger.registerPortWithOwnerPage({
      data: (await chrome.storage.session.get("vimiumSecret")).vimiumSecret,
      ports: [stubPort],
    });
    hudPage.handlers.showFindMode();
    await hudPage.onKeyEvent(newKeyEvent({ key: "Escape" }));
    assert.equal("hideFindMode", message.name);
  });

  should("read the clipboard only where the page allows it, and always answer", async () => {
    const messages = [];
    await UIComponentMessenger.registerPortWithOwnerPage({
      data: (await chrome.storage.session.get("vimiumSecret")).vimiumSecret,
      ports: [{ postMessage: (message) => messages.push(message) }],
    });
    let reads = 0;
    const read = async (allowed, readText) => {
      messages.length = 0;
      reads = 0;
      document.featurePolicy = { allowsFeature: () => allowed };
      const clipboard = readText && { readText: () => (reads++, readText()) };
      Object.defineProperty(navigator, "clipboard", { value: clipboard, configurable: true });
      hudPage.handlers.pasteFromClipboard();
      await new Promise((resolve) => setTimeout(resolve, 5));
      return [reads, ...messages.map(({ name, data }) => `${name}:${data}`)].join(" ");
    };
    stub(globalThis, "focus", () => {});
    let parentFocused = 0;
    stub(globalThis, "parent", { focus: () => parentFocused++ });
    assert.equal("1 pasteResponse:https://a/ b", await read(true, async () => "https://a/\xa0b"));
    assert.equal(
      "1 pasteBlocked:undefined",
      await read(true, async () => {
        throw new Error("NotAllowedError");
      }),
    );
    // The page has the focus again, also after a failure.
    assert.equal(2, parentFocused);
    assert.equal("0 pasteBlocked:undefined", await read(false, async () => "x"));
    // Without HTTPS.
    assert.equal("0 pasteBlocked:undefined", await read(true, null));
  });

  should("pass on a line of text once Enter is pressed, and nothing on Escape", async () => {
    const messages = [];
    await UIComponentMessenger.registerPortWithOwnerPage({
      data: (await chrome.storage.session.get("vimiumSecret")).vimiumSecret,
      ports: [{ postMessage: (message) => messages.push(message) }],
    });
    messages.length = 0;
    hudPage.handlers.askForText({ prompt: "Note:", text: "old" });
    const input = document.querySelector("#hud-text-input");
    assert.equal("old", input.value);
    input.value = "確認";
    // The keydown may only end the Japanese input's conversion.
    hudPage.onKeyEvent(newKeyEvent({ key: "Enter" }));
    assert.equal(0, messages.length);
    hudPage.onKeyEvent(newKeyEvent({ key: "Enter", type: "keypress" }));
    hudPage.handlers.show({ text: "Saved" });
    assert.equal("Saved", document.querySelector("#hud").textContent);
    hudPage.handlers.askForText({ prompt: "Note:", text: "" });
    hudPage.onKeyEvent(newKeyEvent({ key: "Escape" }));
    assert.equal("textEntered:確認 textEntered:null", messages.map(({ name, text }) => `${name}:${text}`).join(" "));
  });

  should("put text typed into the page before text typed into find mode", async () => {
    const messages = [];
    const stubPort = { postMessage: (event) => messages.push(event) };
    await UIComponentMessenger.registerPortWithOwnerPage({
      data: (await chrome.storage.session.get("vimiumSecret")).vimiumSecret,
      ports: [stubPort],
    });
    // The jsdom stub doesn't provide the window's selection.
    stub(globalThis, "getSelection", () => ({ removeAllRanges() {}, addRange() {} }));
    hudPage.handlers.showFindMode();
    // The user typed "the", but only "e" reached the input directly.
    document.querySelector("#hud-find-input").textContent = "e";
    hudPage.handlers.typeInFindMode({ text: "t" });
    hudPage.handlers.typeInFindMode({ text: "h" });
    assert.equal("the", document.querySelector("#hud-find-input").textContent);
    assert.equal("the", messages.at(-1).query);
  });
});
