import * as testHelper from "./test_helper.js";
import "../../tests/unit_tests/test_chrome_stubs.js";
import * as optionsPage from "../../pages/options.js";

context("options page", () => {
  setup(async () => {
    await testHelper.jsdomStub("pages/options.html");
    await optionsPage.init();
  });

  teardown(async () => {
    await Settings.clear();
  });

  should("put every setting into a group which has a heading", () => {
    const fields = document.querySelectorAll("#settings input, #settings textarea");
    assert.isTrue(fields.length > 50);
    for (const field of fields) {
      const heading = field.closest(".group")?.previousElementSibling;
      assert.equal("H3", heading?.tagName);
    }
    for (const heading of document.querySelectorAll("h1, h2, h3, h4")) {
      assert.isTrue(heading.textContent.trim() !== "");
    }
  });

  should("indent the settings which depend on the one above them", () => {
    const names = [...document.querySelectorAll(".dependent")].map((element) => [
      element.previousElementSibling.querySelector("input").name,
      element.querySelector("input").name,
    ]);
    assert.equal([
      ["tabTextSearch", "walkTabMatches"],
      ["detailInList", "tabPictures"],
      ["copyHistory", "copyHistoryFromPages"],
      ["filterLinkHints", "waitForEnterForFilteredHints"],
    ], names);
  });

  should("populate the form fields with the settings", () => {
    const settings = Settings.getSettings();
    const field = optionsPage.getEl("keyMappings");
    assert.isTrue(Settings.defaultOptions.keyMappings.length > 0);
    assert.equal(Settings.defaultOptions.keyMappings, settings.keyMappings);
    assert.equal(settings.keyMappings, field.value);
  });

  should("choose the AI chat by its name, or by an address", async () => {
    const url = optionsPage.getEl("aiChatUrl");
    const choose = (name) => {
      const radio = document.querySelector(`[name=aiChat][value=${name}]`);
      radio.checked = true;
      radio.dispatchEvent(new window.Event("input", { bubbles: true }));
    };
    assert.isTrue(document.querySelector("[name=aiChat][value=claude]").checked);
    assert.equal("none", url.style.display);
    choose("chatgpt");
    assert.equal("none", url.style.display);
    await optionsPage.save();
    assert.equal("https://chatgpt.com/", Settings.get("aiChatUrl"));
    choose("other");
    assert.isTrue(url.style.display !== "none");
    url.value = "https://chat.example/new";
    url.dispatchEvent(new window.Event("input", { bubbles: true }));
    await optionsPage.save();
    assert.equal("https://chat.example/new", Settings.get("aiChatUrl"));
  });

  should("show validation errors for invalid fields on save", async () => {
    const el = optionsPage.getEl("keyMappings");
    assert.isFalse(el.classList.contains("validation-error"));
    assert.equal(0, document.querySelectorAll(".validation-message").length);

    el.value = "invalid-mapping-statement";
    await optionsPage.save();
    assert.isTrue(el.classList.contains("validation-error"));

    const messageEls = document.querySelectorAll(".validation-message");
    assert.equal(1, messageEls.length);
    assert.isTrue(messageEls[0].innerHTML.includes(el.value));
  });

  should("show exclusion rule editor for exclusion rules", async () => {
    const rule = {
      passKeys: "",
      pattern: "example.com",
    };
    await Settings.set("exclusionRules", [rule]);
    await optionsPage.init();
    const el = document.querySelector("#exclusion-rules input[name=pattern]");
    assert.equal("example.com", el.value);
  });

  context("backup", () => {
    should("exclude settings which are default values", () => {
      const settings = JSON.parse(optionsPage.prepareBackupSettings());
      // This should exclude all values which are defaults.
      assert.equal(["settingsVersion"], Object.keys(settings));
    });

    should("include settings which have changed from the default", () => {
      optionsPage.getEl("keyMappings").value = "map a scrollUp";
      const settings = JSON.parse(optionsPage.prepareBackupSettings());
      assert.equal(["keyMappings", "settingsVersion"], Object.keys(settings));
      assert.equal("map a scrollUp", settings.keyMappings);
    });

    should("include the notes, if there are any", () => {
      const note = { id: 1, url: "https://a/", text: "確認", quote: "x", occurrence: 0, time: 1 };
      const backup = JSON.parse(optionsPage.prepareBackupSettings([note]));
      assert.equal([note], backup.savedNotes);
      assert.isFalse("savedNotes" in JSON.parse(optionsPage.prepareBackupSettings([])));
    });

    should("export settings with sorted keys", () => {
      optionsPage.getEl("linkHintCharacters").value = "abcd";
      optionsPage.getEl("keyMappings").value = "map a scrollUp";
      const settings = JSON.parse(optionsPage.prepareBackupSettings());
      assert.equal(["keyMappings", "linkHintCharacters", "settingsVersion"], Object.keys(settings));
    });

    should("include exclusion rules", async () => {
      const rule = {
        passKeys: "",
        pattern: "example.com",
      };
      await Settings.set("exclusionRules", [rule]);
      await optionsPage.init();
      const settings = JSON.parse(optionsPage.prepareBackupSettings());
      assert.equal([rule], settings["exclusionRules"]);
    });
  });
});
