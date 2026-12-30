// Shows which keys can come next, when the user pauses in the middle of a command such as "gg".
const KeyGuide = {
  // Quick typists never see the guide.
  delay: 500,
  element: null,
  timerId: null,
  labels: {},
  // The settings which turn commands off.
  settings: {
    "Vomnibar.activateHeadings": "headingsList",
    "Vomnibar.activateSentences": "sentenceList",
    "Vomnibar.activateTabText": "tabTextSearch",
    "copyTabList": "copyTabList",
    "startPaceReading": "paceReading",
    "LinkHints.writeNote": "notes",
    "Vomnibar.activateNotes": "notes",
    "Vomnibar.resume": "resumeList",
    "Vomnibar.activateCopies": "copyHistory",
    "enterVisualModeAtText": "jumpToSelect",
    "toggleCurrentSection": "currentSection",
    "nextTabMatch": "walkTabMatches",
    "previousTabMatch": "walkTabMatches",
    "numberTab": "numberedTabs",
    "unnumberTab": "numberedTabs",
    "goToNumberedTab": "numberedTabs",
    "closeDuplicateTabs": "closeDuplicateTabs",
    "addSplitView": "splitView",
    "closeSplitViewTabs": "splitView",
    "duplicateTabInSplitView": "splitView",
    "reverseSplitViewTabs": "splitView",
    "separateSplitView": "splitView",
    "openCopiedUrlInSplitView": "splitView",
    "LinkHints.activateModeToOpenInSplitView": "splitView",
    "Vomnibar.activateInSplitView": "splitView",
    "Vomnibar.activateBookmarksInSplitView": "splitView",
    "Vomnibar.activateTabSelectionInSplitView": "splitView",
    "Vomnibar.activateEditUrlInSplitView": "splitView",
    "repeatLastCommand": "repeatWithDot",
    "toggleFixedElements": "hideFixedElements",
  },

  isTurnedOff(command) {
    const setting = this.settings[command];
    return setting != null && Settings.isLoaded() && !Settings.get(setting);
  },

  showAfterPause(nextKeys) {
    this.hide();
    if (Settings.isLoaded() && Settings.get("showNextKeys")) {
      this.timerId = setTimeout(() => this.show(nextKeys), this.delay);
    }
  },

  hide() {
    clearTimeout(this.timerId);
    this.timerId = null;
    if (this.element) {
      DomUtils.removeElement(this.element);
      this.element = null;
    }
  },

  async show(nextKeys) {
    const { timerId } = this;
    let keys = Object.entries(nextKeys)
      .filter(([_, { command }]) => !this.isTurnedOff(command));
    const commands = keys.map(([_, { command }]) => command).filter((command) => command);
    let numberedTabs = {};
    try {
      if (commands.some((command) => !this.labels[command])) {
        const labels = await chrome.runtime.sendMessage({ handler: "getCommandLabels", commands });
        Object.assign(this.labels, labels);
      }
      if (commands.includes("goToNumberedTab")) {
        numberedTabs = await chrome.runtime.sendMessage({ handler: "getNumberedTabs" }) ?? {};
      }
    } catch {
      // The extension was reloaded.
      return;
    }
    // Show the titles of the numbered tabs, and leave out the numbers which aren't in use.
    const getTitle = ({ command, options }) =>
      command === "goToNumberedTab" ? numberedTabs[options?.number]?.slice(0, 40) : null;
    keys = keys.filter(([_, entry]) => entry.command !== "goToNumberedTab" || getTitle(entry));
    // The user may have gone on typing meanwhile.
    if (this.timerId !== timerId || keys.length === 0) {
      return;
    }

    const create = (className, text) => {
      const element = DomUtils.createElement("div");
      element.className = `vimium-reset ${className}`;
      element.textContent = text;
      return element;
    };
    this.element = create("vimium-key-guide", "");
    this.element.classList.toggle("vimium-key-guide-wide", keys.length > 8);
    for (const [key, entry] of keys) {
      const { command } = entry;
      const row = create("vimium-key-guide-row", "");
      row.append(
        create("vimium-key-guide-key", key),
        create("vimium-key-guide-label", command ? getTitle(entry) ?? this.labels[command] ?? command : "…"),
      );
      this.element.append(row);
    }
    document.documentElement.append(this.element);
    // Without this, a dialog on the page may cover the guide.
    if (this.element.showPopover) {
      this.element.popover = "manual";
      this.element.showPopover();
    }
  },
};

globalThis.KeyGuide = KeyGuide;
