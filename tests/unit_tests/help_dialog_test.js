import * as testHelper from "./test_helper.js";
import "../../tests/unit_tests/test_chrome_stubs.js";
import "../../background_scripts/completion/completers.js";
import * as allCommands from "../../background_scripts/all_commands.js";
import * as helpDialogPage from "../../pages/help_dialog_page.js";
import { sections } from "../../pages/help_sections.js";

context("help dialog", () => {
  setup(async () => {
    await testHelper.jsdomStub("pages/help_dialog_page.html");
    await Settings.onLoaded();
    const sessionGet = (key) => {
      if (key == "commandToOptionsToKeys") {
        const data = {
          "reload": {
            "": ["a"],
            "hard": ["b"],
          },
        };
        return { commandToOptionsToKeys: data };
      }
    };
    stub(chrome.storage.session, "get", testHelper.withPromise(sessionGet));
  });

  should("getRowsForDialog includes one row per command-options pair", () => {
    const config = {
      "reload": {
        "": ["a"],
        "hard": ["b", "c"],
      },
    };
    const result = helpDialogPage.Page.getRowsForDialog(config);
    const rows = result["navigation"]
      .filter((row) => row[0].name == "reload");
    assert.equal(2, rows.length);
    assert.equal(["reload", "", ["a"]], [rows[0][0].name, rows[0][1], rows[0][2]]);
    assert.equal(["reload", "hard", ["b", "c"]], [rows[1][0].name, rows[1][1], rows[1][2]]);
  });

  should("show every command in one section", async () => {
    // This test is to prevent code editing errors, where a command is added but isn't in the help.
    assert.equal(
      allCommands.list.map((c) => c.name).sort(),
      Object.values(sections).flat().sort(),
    );
    helpDialogPage.Page.init();
    await helpDialogPage.Page.show();
    const boxes = Array.from(helpDialogPage.Page.dialogElement.querySelectorAll("section"));
    assert.equal(Object.keys(sections), boxes.map((box) => box.dataset.section));
  });

  should("hide the sections which have nothing to show", async () => {
    helpDialogPage.Page.init();
    await helpDialogPage.Page.show();
    const boxes = Array.from(helpDialogPage.Page.dialogElement.querySelectorAll("section"));
    assert.equal(["navigation"], boxes.filter((b) => !b.hidden).map((b) => b.dataset.section));
    assert.isFalse(boxes[0].classList.contains("advanced"));
    const rows = Array.from(boxes[0].querySelectorAll(".row"));
    assert.equal([false, true], rows.map((row) => row.classList.contains("advanced")));
  });
});
