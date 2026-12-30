import "./all_content_scripts.js";
import * as UIComponentMessenger from "./ui_component_messenger.js";
import * as allCommands from "../background_scripts/all_commands.js";
import { sections } from "./help_sections.js";

// The ordering we show key bindings is alphanumerical, except that special keys sort to the end.
function compareKeys(a, b) {
  a = a.replace("<", "~");
  b = b.replace("<", "~");
  if (a < b) {
    return -1;
  } else if (b < a) {
    return 1;
  } else {
    return 0;
  }
}

const ellipsis = "...";
// Truncates `s` and appends an ellipsis if `s` is longer than maxLength.
function ellipsize(s, maxLength) {
  if (s.length <= maxLength) {
    return s;
  }
  return s.substring(0, Math.max(0, maxLength - ellipsis.length)) + ellipsis;
}

// Returns true if the command should be labeled as "advanced" for UI purposes.
function isAdvancedCommand(command, options) {
  // Use some bespoke logic to label some command + option combos as advanced.
  return command.advanced ||
    (command.name == "reload" && options.includes("hard"));
}

const Page = {
  dialogElement: null,

  // This setting is pulled out of local storage. It's false by default.
  getShowAdvancedCommands() {
    return Settings.get("helpDialog_showAdvancedCommands");
  },

  init() {
    if (this.dialogElement != null) {
      return;
    }
    this.dialogElement = document.querySelector("#dialog");

    const closeButton = this.dialogElement.querySelector("#close");
    closeButton.addEventListener("click", (event) => {
      event.preventDefault();
      this.hide();
    }, false);

    // "auxclick" handles a click with the middle mouse button.
    const optionsLink = document.querySelector("#options-page");
    for (const eventName of ["click", "auxclick"]) {
      optionsLink.addEventListener(eventName, (event) => {
        event.preventDefault();
        chrome.runtime.sendMessage({ handler: "openOptionsPageInNewTab" });
      }, false);
    }

    document.querySelector("#toggle-advanced a").addEventListener(
      "click",
      Page.toggleAdvancedCommands.bind(Page),
      false,
    );

    document.documentElement.addEventListener("click", (event) => {
      if (!this.dialogElement.contains(event.target)) {
        this.hide();
      }
    }, false);
  },

  // Returns the rows to show in each of the boxes.
  // Returns: { section: [[command, options, keys], ...], ... }
  getRowsForDialog(commandToOptionsToKeys) {
    const byName = Object.fromEntries(allCommands.list.map((command) => [command.name, command]));
    const result = {};
    for (const [section, names] of Object.entries(sections)) {
      result[section] = names.flatMap((name) =>
        // Note that commands which are unbound won't be present in this data structure, and that's
        // desired; we don't want to show unbound commands in the help dialog.
        Object.entries(commandToOptionsToKeys[name] ?? {})
          .map(([options, keys]) => [byName[name], options, keys])
      );
    }
    return result;
  },

  getRowEl(command, options, keys) {
    const rowTemplate = document.querySelector("template#row").content;
    const keysTemplate = document.querySelector("template#keys").content;

    const rowEl = rowTemplate.cloneNode(true);
    rowEl.querySelector(".help-description").textContent = command.desc;
    if (isAdvancedCommand(command, options)) {
      rowEl.querySelector(".row").classList.add("advanced");
    }
    const keysEl = rowEl.querySelector(".key-bindings");
    for (const key of keys.sort(compareKeys)) {
      const node = keysTemplate.cloneNode(true);
      node.querySelector(".key").textContent = key;
      keysEl.appendChild(node);
    }

    const maxLength = 40;
    const descEl = rowEl.querySelector(".help-description");
    let desc = command.desc;
    if (options != "") {
      const optionsString = ellipsize(options, maxLength - command.desc.length);
      desc += ` (${optionsString})`;
      const isTruncated = optionsString != options;
      if (isTruncated) {
        // Show the full option string on hover.
        descEl.title = `${command.desc} (${options})`;
      }
    }
    descEl.textContent = desc;
    return rowEl;
  },

  async show() {
    document.getElementById("vimium-version").textContent = Utils.getCurrentVersion();

    const commandToOptionsToKeys =
      (await chrome.storage.session.get("commandToOptionsToKeys")).commandToOptionsToKeys;
    const rowsBySection = this.getRowsForDialog(commandToOptionsToKeys);

    for (const [section, rows] of Object.entries(rowsBySection)) {
      const container = this.dialogElement.querySelector(`[data-section="${section}"]`);
      container.querySelector(".rows").replaceChildren(
        ...rows.map(([command, options, keys]) => this.getRowEl(command, options, keys)),
      );
      // A box with only advanced commands is hidden along with them, and so is an empty one.
      container.classList.toggle(
        "advanced",
        rows.every(([command, options]) => isAdvancedCommand(command, options)),
      );
      container.hidden = rows.length === 0;
    }

    this.showAdvancedCommands(this.getShowAdvancedCommands());

    // "Click" the dialog element (so that it becomes scrollable).
    DomUtils.simulateClick(this.dialogElement);
  },

  hide() {
    UIComponentMessenger.postMessage({ name: "hide" });
  },

  //
  // Advanced commands are hidden by default so they don't overwhelm new and casual users.
  //
  toggleAdvancedCommands(event) {
    const container = document.querySelector("#container");
    const scrollHeightBefore = container.scrollHeight;
    event.preventDefault();
    const showAdvanced = Page.getShowAdvancedCommands();
    Page.showAdvancedCommands(!showAdvanced);
    Settings.set("helpDialog_showAdvancedCommands", !showAdvanced);
    // Try to keep the "show advanced commands" button in the same scroll position.
    const scrollHeightDelta = container.scrollHeight - scrollHeightBefore;
    if (scrollHeightDelta > 0) {
      container.scrollTop += scrollHeightDelta;
    }
  },

  showAdvancedCommands(visible) {
    const caption = I18n.get(visible ? "help_hideAdvanced" : "help_showAdvanced");
    document.querySelector("#toggle-advanced a").textContent = caption;
    if (visible) {
      Page.dialogElement.classList.add("show-advanced");
    } else {
      Page.dialogElement.classList.remove("show-advanced");
    }
  },
};

function init() {
  UIComponentMessenger.init();
  UIComponentMessenger.registerHandler(async function (event) {
    await Settings.onLoaded();
    await Utils.populateBrowserInfo();
    switch (event.data.name) {
      case "hide":
        Page.hide();
        break;
      case "show":
        Page.init();
        await Page.show(event.data);
        // If we abandoned (see below) in a mode with a HUD indicator, then we have to reinstate it.
        Mode.setIndicator();
        break;
      case "hidden":
        // Abandon any HUD which might be showing within the help dialog.
        HUD.abandon();
        break;
      default:
        Utils.assert(false, "Unrecognized message type.", event.data);
    }
  });
}

globalThis.HelpDialogPage = Page;
globalThis.isVimiumHelpDialogPage = true;

const testEnv = globalThis.window == null;
if (!testEnv) {
  document.addEventListener("DOMContentLoaded", async () => {
    await Settings.onLoaded();
    DomUtils.injectUserCss(); // Manually inject custom user styles.
  });
  init();
}

export { Page };
