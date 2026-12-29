import * as testHelper from "./test_helper.js";
import "../../tests/unit_tests/test_chrome_stubs.js";
import "../../lib/settings.js";
import * as translationPage from "../../pages/translation_page.js";
import * as UIComponentMessenger from "../../pages/ui_component_messenger.js";

const newKeyEvent = (key) => ({
  type: "keydown",
  key,
  code: "",
  preventDefault() {},
  stopImmediatePropagation() {},
});

context("translation page", () => {
  let created;
  let availability;
  let createError;
  const status = () => document.querySelector("#status").textContent;
  const result = () => document.querySelector("#text").textContent;

  setup(async () => {
    await testHelper.jsdomStub("pages/translation_page.html");
    await Settings.onLoaded();
    created = [];
    availability = "available";
    createError = null;
    stub(globalThis, "Translator", {
      availability: () => Promise.resolve(availability),
      create: (options) => {
        if (createError) {
          return Promise.reject(createError);
        }
        created.push(`${options.sourceLanguage} ${options.targetLanguage}`);
        return Promise.resolve({ translate: (text) => Promise.resolve(`[${text}]`) });
      },
    });
    stub(chrome.i18n, "getUILanguage", () => "ja");
    stub(chrome.i18n, "detectLanguage", (text) =>
      Promise.resolve({
        isReliable: true,
        languages: [{ language: /[а-я]/.test(text) ? "ru" : /漢/.test(text) ? "zh-TW" : "en" }],
      }));
  });

  should("tell the language, and choose what to translate into", async () => {
    assert.equal("ja", await translationPage.detectLanguage("解約する"));
    assert.equal("en", await translationPage.detectLanguage("You can cancel."));
    assert.equal("zh-Hant", await translationPage.detectLanguage("漢字"));
    assert.equal("ja", translationPage.getTarget("en"));
    assert.equal("en", translationPage.getTarget("ja"));
    stub(chrome.i18n, "getUILanguage", () => "en-US");
    assert.equal("ja", translationPage.getTarget("en"));
    assert.equal("en", translationPage.getTarget("ja"));
  });

  should("wait for Enter when Chrome has to fetch the language data", async () => {
    availability = "downloadable";
    createError = Object.assign(new Error(), { name: "NotAllowedError" });
    await translationPage.translate({ text: "да" });
    assert.equal(I18n.get("translation_pressEnter"), status());
    createError = null;
    await translationPage.onKeyEvent(newKeyEvent("Enter"));
    assert.equal("[да]", result());
    assert.equal("ru ja", created.join());
  });

  should("translate each paragraph, and create a translator only once", async () => {
    await translationPage.translate({ text: "One <b>.\n\nTwo.", isCut: true });
    assert.equal("[One <b>.]\n\n[Two.]", result());
    assert.equal(I18n.get("translation_cut"), status());
    await translationPage.translate({ text: "Three." });
    assert.equal("[Three.]", result());
    assert.equal("", status());
    assert.equal("en ja", created.join());
  });

  should("show only the text which was asked for last", async () => {
    await Promise.all([
      translationPage.translate({ text: "First." }),
      translationPage.translate({ text: "Second." }),
    ]);
    assert.equal("[Second.]", result());
    translationPage.hidden();
    assert.equal("", result());
  });

  should("say why it can't translate", async () => {
    availability = "unavailable";
    await translationPage.translate({ text: "One." });
    assert.equal(I18n.get("translation_unavailable"), status());
    stub(globalThis, "Translator", undefined);
    await translationPage.translate({ text: "One." });
    assert.equal(I18n.get("translation_tooOld"), status());
  });

  should("close on Escape and q", async () => {
    const posted = [];
    stub(globalThis, "parent", globalThis);
    stub(chrome.storage.session, "get", () => Promise.resolve({ vimiumSecret: "secret" }));
    await UIComponentMessenger.registerPortWithOwnerPage({
      source: globalThis.parent,
      data: "secret",
      ports: [{ postMessage: (message) => posted.push(message.name) }],
    });
    posted.length = 0;
    await translationPage.onKeyEvent(newKeyEvent("q"));
    await translationPage.onKeyEvent(newKeyEvent("Escape"));
    UIComponentMessenger.unregister();
    assert.equal("hide,hide", posted.join());
  });
});
