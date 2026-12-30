import * as testHelper from "./test_helper.js";
import "./test_chrome_stubs.js";
import * as dataNotice from "../../background_scripts/data_notice.js";
import * as welcome from "../../pages/welcome.js";

context("welcome page", () => {
  setup(async () => {
    await testHelper.jsdomStub("pages/welcome.html");
    await Settings.load();
    await chrome.storage.local.set({ dataNoticeAccepted: null });
  });

  should("save the user's choices, and only then tell the background page", async () => {
    const sent = [];
    stub(chrome.runtime, "sendMessage", async ({ handler }) => {
      sent.push([handler, Settings.get("tabPictures"), Settings.get("copyHistory")].join());
    });
    await welcome.init();
    document.querySelector("input[name=tabPictures]").checked = false;
    assert.isTrue(document.querySelector("#done").hidden);
    await welcome.accept();
    assert.equal("acceptDataNotice,false,true", sent.join(" "));
    assert.isTrue(document.querySelector("#agreement").hidden);
    assert.isFalse(document.querySelector("#done").hidden);
    await Settings.clear();
  });

  should("open until the user agrees", async () => {
    let opened = 0;
    chrome.tabs ??= {};
    stub(chrome.tabs, "create", async () => opened++);
    stub(chrome.runtime, "getURL", (path) => path);
    await dataNotice.openIfNeeded();
    await dataNotice.accept();
    await dataNotice.openIfNeeded();
    assert.equal(1, opened);
  });
});
