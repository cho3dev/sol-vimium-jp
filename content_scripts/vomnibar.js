//
// This wraps the vomnibar iframe, which we inject into the page to provide the vomnibar.
//
const Vomnibar = {
  vomnibarUI: null,

  // sourceFrameId here (and below) is the ID of the frame from which this request originates, which
  // may be different from the current frame.

  activate(sourceFrameId, registryEntry) {
    const options = Object.assign({}, registryEntry.options, { completer: "omni" });
    this.open(sourceFrameId, options);
  },

  activateInNewTab(sourceFrameId, registryEntry) {
    const options = Object.assign({}, registryEntry.options, { completer: "omni", newTab: true });
    this.open(sourceFrameId, options);
  },

  // These open what the user selects next to the current tab, in a split view.
  activateInSplitView(sourceFrameId, registryEntry) {
    this.openForSplitView(sourceFrameId, { ...registryEntry.options, completer: "omni" });
  },

  activateBookmarksInSplitView(sourceFrameId, registryEntry) {
    this.openForSplitView(sourceFrameId, {
      ...registryEntry.options,
      completer: "bookmarks",
      selectFirst: true,
    });
  },

  activateTabSelectionInSplitView(sourceFrameId) {
    this.openForSplitView(sourceFrameId, { completer: "tabs", selectFirst: true });
  },

  activateEditUrlInSplitView(sourceFrameId) {
    this.openForSplitView(sourceFrameId, { completer: "omni", query: globalThis.location.href });
  },

  openForSplitView(sourceFrameId, options) {
    if (Settings.get("splitView")) {
      this.open(sourceFrameId, { ...options, splitView: true });
    }
  },

  activateTabSelection(sourceFrameId) {
    this.open(sourceFrameId, {
      completer: "tabs",
      selectFirst: true,
    });
  },

  // Searches the text of pages the user has read. Nothing is kept until the user agrees to it here.
  async activateReadPages(sourceFrameId) {
    const { rememberPages } = await chrome.storage.local.get("rememberPages");
    if (!rememberPages) {
      if (confirm(I18n.get("readPages_question"))) {
        await chrome.storage.local.set({ rememberPages: true });
        HUD.show(I18n.get("readPages_on"), 5000);
      }
      return;
    }
    this.open(sourceFrameId, { completer: "pages", selectFirst: true });
  },

  // Lists the notes on all pages.
  activateNotes(sourceFrameId) {
    if (Settings.get("notes")) {
      this.open(sourceFrameId, { completer: "notes", selectFirst: true });
    }
  },

  // Searches the text of the open tabs.
  activateTabText(sourceFrameId) {
    if (Settings.get("tabTextSearch")) {
      this.open(sourceFrameId, { completer: "tabText", selectFirst: true });
    }
  },

  // Opens the list which was closed last again, with what the user had typed and selected.
  async resume(sourceFrameId) {
    if (!Settings.get("resumeList")) {
      return;
    }
    const { lastList } = await chrome.storage.session.get("lastList");
    if (!lastList) {
      HUD.show(I18n.get("vomnibar_nothingToResume"), 2000);
    } else if (lastList.completer === "headings") {
      this.activateHeadings(sourceFrameId, null, lastList);
    } else if (lastList.completer === "sentences") {
      this.activateSentences(sourceFrameId, null, lastList);
    } else if (lastList.completer === "copies") {
      await this.activateCopies(sourceFrameId, null, lastList);
    } else {
      this.open(sourceFrameId, lastList);
    }
  },

  // Lists the headings of the page, to jump to one.
  activateHeadings(sourceFrameId, _registryEntry, lastList) {
    if (!Settings.get("headingsList")) {
      return;
    }
    const headings = Headings.collect();
    if (headings.length === 0) {
      HUD.show(I18n.get("vomnibar_noHeadings"), 2000);
      return;
    }
    this.open(sourceFrameId, { completer: "headings", selectFirst: true, headings, ...lastList });
  },

  // Lists the sentences of the page which match what the user types, to jump to one.
  activateSentences(sourceFrameId, _registryEntry, lastList) {
    if (!Settings.get("sentenceList")) {
      return;
    }
    const sentences = Sentences.collect();
    if (sentences.length === 0) {
      HUD.show(I18n.get("vomnibar_noSentences"), 2000);
      return;
    }
    this.open(sourceFrameId, { completer: "sentences", selectFirst: true, sentences, ...lastList });
  },

  // Lists what the user has copied, to copy one of the texts again.
  async activateCopies(sourceFrameId, _registryEntry, lastList) {
    if (!Settings.get("copyHistory")) {
      return;
    }
    const copies = await CopyHistory.collect();
    if (copies.length === 0) {
      HUD.show(I18n.get("vomnibar_noCopies"), 2000);
      return;
    }
    this.open(sourceFrameId, { completer: "copies", selectFirst: true, copies, ...lastList });
  },

  activateBookmarks(sourceFrameId, registryEntry) {
    const options = Object.assign({}, registryEntry.options, {
      completer: "bookmarks",
      selectFirst: true,
    });
    this.open(sourceFrameId, options);
  },

  activateCommandSelection(sourceFrameId, registryEntry) {
    const options = Object.assign({}, registryEntry.options, {
      completer: "commands",
      selectFirst: true,
    });
    this.open(sourceFrameId, options);
  },

  activateBookmarksInNewTab(sourceFrameId, registryEntry) {
    const options = Object.assign({}, registryEntry.options, {
      completer: "bookmarks",
      selectFirst: true,
      newTab: true,
    });
    this.open(sourceFrameId, options);
  },

  activateEditUrl(sourceFrameId) {
    this.open(sourceFrameId, {
      completer: "omni",
      selectFirst: false,
      query: globalThis.location.href,
    });
  },

  activateEditUrlInNewTab(sourceFrameId) {
    this.open(sourceFrameId, {
      completer: "omni",
      selectFirst: false,
      query: globalThis.location.href,
      newTab: true,
    });
  },

  init() {
    if (!this.vomnibarUI) {
      this.vomnibarUI = new UIComponent();
      this.vomnibarUI.load("pages/vomnibar_page.html", "vomnibar-frame", ({ data }) => {
        if (data.name === "goToHeading") {
          Headings.goTo(data.index, data.target);
        } else if (data.name === "goToSentence") {
          Sentences.goTo(data.index, data.query, data.target);
        } else if (data.name === "copyAgain") {
          CopyHistory.copyAgain(data.id);
        } else {
          ListPreview.onMessage(data);
        }
      });
    }
  },

  // Opens the vomnibar.
  // - vomnibarShowOptions:
  //     completer: The name of the completer to fetch results from.
  //     query: Optional. Text to prefill the Vomnibar with.
  //     selectFirst: Optional. Whether to select the first entry.
  //     newTab: Optional. Whether to open the result in a new tab.
  //     splitView: Optional. Whether to open the result next to the current tab.
  //     keyword: A keyword which will scope the search to a UserSearchEngine.
  async open(sourceFrameId, vomnibarShowOptions) {
    this.init();
    // The Vomnibar cannot coexist with the help dialog (it causes focus issues).
    HelpDialog.abort();
    Utils.assertType(VomnibarShowOptions, vomnibarShowOptions);

    // Until the Vomnibar's iframe has loaded and taken the focus, keys go to the page. On the
    // Vomnibar's first use in a page, that takes long enough that a quick typist's first few keys
    // are lost, or run as Vimium commands. E.g. typing "w hello" would search for "ello" with the
    // default search engine, rather than for "hello" with the "w" search engine. So we capture
    // the text typed while the Vomnibar is loading, and pass it on.
    let typedText = "";
    let wasCancelled = false;
    const keyBuffer = new Mode();
    keyBuffer.init({
      name: "vomnibar/buffer-keys-while-loading",
      keydown: (event) => {
        if (KeyboardUtils.isEscape(event)) {
          wasCancelled = true;
        } else {
          typedText += KeyboardUtils.getTypedText(event);
        }
        return handlerStack.suppressEvent;
      },
      keypress: () => handlerStack.suppressEvent,
      keyup: () => handlerStack.suppressEvent,
    });
    await this.vomnibarUI.iframePort;
    keyBuffer.exit();
    if (wasCancelled) {
      return;
    }

    const { classList } = this.vomnibarUI.iframeElement;
    classList.toggle(
      "vimium-floating-list",
      ListPreview.isUsedFor(vomnibarShowOptions.completer),
    );
    classList.remove("vimium-floating-list-at-top");
    this.vomnibarUI.show(
      Object.assign(vomnibarShowOptions, { name: "activate", typedText }),
      { sourceFrameId, focus: true },
    );
  },
};

globalThis.Vomnibar = Vomnibar;
