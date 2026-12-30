//
// This implements link hinting. Typing "F" will enter link-hinting mode, where all clickable items
// on the page have a hint marker displayed containing a sequence of letters. Typing those letters
// will select a link.
//
// In our 'default' mode, the characters we use to show link hints are a user-configurable option.
// By default they're the home row. The CSS which is used on the link hints is also a configurable
// option.
//
// In 'filter' mode, our link hints are numbers, and the user can narrow down the range of
// possibilities by typing the text of the link itself.
//

// Special cases for clickable elements on specific sites, which our general heuristics don't detect
// or don't activate correctly. Keyed by host. Each rule has:
// - selector: the elements which should get hints.
// - activation: how to activate them.
//   - "doubleClick": a single click only selects the element; it takes a double click to open it.
//   - "clickCenter": the page ignores clicks on the element itself, and only handles clicks on its
//     descendants, so click the descendant at the element's center, as a real click would.
const siteSpecificClickables = {
  // Files and folders are rows in Drive's list view, and grid cells in its grid view. Clicking on
  // them just selects them, which isn't useful. Double-clicking opens the file/folder. See #2919.
  "drive.google.com": {
    selector: '[role="row"][jsaction*="dblclick:"], [role="gridcell"][jsaction*="dblclick:"]',
    activation: "doubleClick",
  },
  // Files and templates on the Docs, Sheets and Slides home pages, in both grid and list views.
  "docs.google.com": {
    selector: '[role="listbox"] [role="option"]',
    activation: "clickCenter",
  },
};

// Returns the site-specific rule which applies to `element`, or null.
function siteSpecificRule(element) {
  const rule = siteSpecificClickables[globalThis.location.host];
  return rule != null && element.matches(rule.selector) ? rule : null;
}

// Returns the descendant of `element` at its center, or `element` if there's none.
function descendantAtCenter(element) {
  const rect = element.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const descendant = document.elementFromPoint(x, y);
  return (descendant != element && element.contains(descendant)) ? descendant : element;
}

function simulateClickForSite(element, modifiers) {
  switch (siteSpecificRule(element)?.activation) {
    case "doubleClick":
      return DomUtils.simulateDoubleClick(element, modifiers);
    case "clickCenter":
      return DomUtils.simulateClick(descendantAtCenter(element), modifiers);
    default:
      return DomUtils.simulateClick(element, modifiers);
  }
}

// A DOM element that sits on top of a link, showing the key the user should type to select the
// link.
class HintMarker {
  hintDescriptor;
  localHint;
  linkText; // Used in FilterHints
  hintString; // Used in AlphabetHints
  markerRect; // Cached rectangle of the element, used for rotating hints.
  // Element is null if the hint marker reflects a hint that's owned by another frame.
  element;
  // Cached book-keeping when computing a marker's score against a query.
  linkWords;
  score;
  stableSortCount;
  constructor() {
    Object.seal(this);
  }
  isLocalMarker() {
    return this.localHint != null;
  }
}

// A clickable element in the current frame, plus metadata about how to show a hint marker for it.
class LocalHint {
  element; // The clickable element.
  image; // When element is an <area> (image map), `image` is its associated image.
  rect; // The rectangle where the hint should shown, to avoid overlapping with other hints.
  linkText; // Used in FilterHints.
  showLinkText; // Used in FilterHints.
  // The reason that an element has a link hint when the reason isn't obvious, e.g. the body of a
  // frame so that the frame can be focused. This reason is shown to the user in the hint's caption.
  reason;
  // "secondClassCitizen" means the element isn't clickable, but does have a tab index. We show
  // hints for these elements unless their hit box collides with another clickable element.
  secondClassCitizen;
  // An element that may be clickable based on our heuristics. It's a "false positive" if one of its
  // child elements is detected as clickable.
  possibleFalsePositive;
  constructor(o) {
    Object.seal(this);
    if (o) {
      Object.assign(this, o);
    }
  }
}

// Metadata about each LocalHint which is transferred to other frames in the current tab, so that
// every frame can be aware of every other frame's local hints.
class HintDescriptor {
  frameId; // The frameId that the hint is local to.
  localIndex; // An index into the owner frame's localHints.
  linkText; // The link's text. This is non-null only for FilterHints.
  constructor(o) {
    Object.seal(this);
    if (o) {
      Object.assign(this, o);
    }
  }
}

// The "name" property below appears in the link-hints mode's name (e.g.
// "link-hints/open-in-current-tab"), which appears in the HUD's data-message-name attribute. This
// allows users to write CSS for each HUD message (hiding some of them).
const isMac = KeyboardUtils.platform === "Mac";
const OPEN_IN_CURRENT_TAB = {
  name: "open-in-current-tab",
  indicator: "hints_open",
};
const OPEN_IN_NEW_BG_TAB = {
  name: "open-in-new-background-tab",
  indicator: "hints_openInNewTab",
  clickModifiers: { metaKey: isMac, ctrlKey: !isMac },
};
const OPEN_IN_NEW_FG_TAB = {
  name: "open-in-new-foreground-tab",
  indicator: "hints_openAndSwitch",
  clickModifiers: { shiftKey: true, metaKey: isMac, ctrlKey: !isMac },
};
const OPEN_WITH_QUEUE = {
  name: "open-with-queue",
  indicator: "hints_openMany",
  clickModifiers: { metaKey: isMac, ctrlKey: !isMac },
};
const COPY_LINK_URL = {
  name: "copy-link-url",
  indicator: "hints_copyUrl",
  linkActivator(link) {
    if (link.href != null) {
      let url = link.href;
      if (url.slice(0, 7) === "mailto:") {
        url = url.slice(7);
      }
      HUD.copyToClipboard(url);
      if (28 < url.length) {
        url = url.slice(0, 26) + "....";
      }
      HUD.show(I18n.get("copied", url), 2000);
    } else {
      HUD.show(I18n.get("copy_noLink"), 2000);
    }
  },
};
const OPEN_IN_SPLIT_VIEW = {
  name: "open-in-split-view",
  indicator: "hints_openInSplitView",
  linkActivator(link) {
    // A link like "javascript:..." only does something in its own page.
    if (/^javascript:/i.test(link.href)) {
      DomUtils.simulateClick(link);
    } else {
      chrome.runtime.sendMessage({ handler: "openUrlInSplitView", url: link.href });
    }
  },
};
const OPEN_INCOGNITO = {
  name: "open-incognito",
  indicator: "hints_openIncognito",
  linkActivator(link) {
    chrome.runtime.sendMessage({ handler: "openUrlInIncognito", url: link.href });
  },
};
const DOWNLOAD_LINK_URL = {
  name: "download-link-url",
  indicator: "hints_download",
  clickModifiers: { altKey: true, ctrlKey: false, metaKey: false },
};
const COPY_LINK_TEXT = {
  name: "copy-link-text",
  indicator: "hints_copyText",
  linkActivator(link) {
    let text = link.textContent;
    if (text.length > 0) {
      HUD.copyToClipboard(text);
      if (28 < text.length) {
        text = text.slice(0, 26) + "....";
      }
      HUD.show(I18n.get("copied", text), 2000);
    } else {
      HUD.show(I18n.get("copy_noText"), 2000);
    }
  },
};
const HOVER_LINK = {
  name: "hover-link",
  indicator: "hints_hover",
  linkActivator(link) {
    new HoverMode(link);
  },
};
const FOCUS_LINK = {
  name: "focus-link",
  indicator: "hints_focus",
  linkActivator(link) {
    link.focus();
  },
};

// These two always filter the links by their text, whatever the filterLinkHints setting is.
const OPEN_BY_TEXT = Object.assign({}, OPEN_IN_CURRENT_TAB, {
  name: "open-by-text",
  indicator: "hints_typeText",
  filterByText: true,
});
const OPEN_BY_TEXT_IN_NEW_TAB = Object.assign({}, OPEN_IN_NEW_BG_TAB, {
  name: "open-by-text-in-new-tab",
  indicator: "hints_typeTextForNewTab",
  filterByText: true,
});

// These three put hints on blocks of text rather than on links.
const WRITE_NOTE = {
  name: "write-note",
  indicator: "hints_writeNote",
  blocks: true,
  linkActivator: (block) => Notes.write(block),
};
const COPY_BLOCK = {
  name: "copy-block",
  indicator: "hints_copyMarkdown",
  blocks: true,
  linkActivator: (block) => MarkdownCopy.copy(Markdown.fromBlock(block)),
};
const COPY_BLOCK_AND_OPEN_CHAT = {
  name: "copy-block-and-open-chat",
  indicator: "hints_copyMarkdownForChat",
  blocks: true,
  linkActivator: (block) => MarkdownCopy.copy(Markdown.fromBlock(block), true),
};

const filtersByText = (mode) => Boolean(mode?.filterByText || Settings.get("filterLinkHints"));

const availableModes = [
  OPEN_IN_CURRENT_TAB,
  OPEN_IN_NEW_BG_TAB,
  OPEN_IN_NEW_FG_TAB,
  OPEN_WITH_QUEUE,
  COPY_LINK_URL,
  OPEN_INCOGNITO,
  DOWNLOAD_LINK_URL,
  COPY_LINK_TEXT,
  HOVER_LINK,
  FOCUS_LINK,
  OPEN_BY_TEXT,
  OPEN_BY_TEXT_IN_NEW_TAB,
  COPY_BLOCK,
  COPY_BLOCK_AND_OPEN_CHAT,
  WRITE_NOTE,
  OPEN_IN_SPLIT_VIEW,
];

const HintCoordinator = {
  onExit: [],
  localHints: null,
  cacheAllKeydownEvents: null,

  // A WeakRef to the last clicked element. We track this so that we can mouse of it if the user
  // types ESC after clicking on it. See #3073.
  lastClickedElementRef: null,

  // Returns if the HintCoordinator will handle a given LinkHintsMessage.
  // Some messages will not be handled in the case where the help dialog is shown, and is then
  // hidden, but is still receiving link hints messages via broadcastLinkHintsMessage.
  willHandleMessage(messageType) {
    if (this.linkHintsMode) {
      return true;
    }
    return ["prepareToActivateMode", "activateMode", "getHintDescriptors", "exit"].includes(
      messageType,
    );
  },

  sendMessage(messageType, request) {
    if (request == null) {
      request = {};
    }
    request = Object.assign(request, { messageType, handler: "broadcastLinkHintsMessage" });
    chrome.runtime.sendMessage(request);
  },

  prepareToActivateMode(mode, onExit) {
    // We need to communicate with the background page (and other frames) to initiate link-hints
    // mode. To prevent other Vimium commands from being triggered before link-hints mode is
    // launched, we install a temporary mode to block (and cache) keyboard events.
    let cacheAllKeydownEvents;
    this.cacheAllKeydownEvents = cacheAllKeydownEvents = new CacheAllKeydownEvents({
      name: "link-hints/suppress-keyboard-events",
      singleton: "link-hints-mode",
      indicator: I18n.get("hints_collecting"),
      exitOnEscape: true,
    });
    // FIXME(smblott) Global link hints is currently insufficiently reliable. If the mode above is
    // left in place, then Vimium blocks. As a temporary measure, we install a timer to remove it.
    // TODO(philc): I believe link hints is sufficiently reliable after the manifest V3 port
    // that this safeguard can now be removed.
    Utils.setTimeout(1000, function () {
      if (cacheAllKeydownEvents && cacheAllKeydownEvents.modeIsActive) {
        cacheAllKeydownEvents.exit();
      }
    });
    this.onExit = [onExit];
    const protocol = globalThis.location.protocol;
    // chrome-extension, moz-extension (Firefox), extension (Edge).
    const isExtensionPage = protocol.endsWith("extension:");
    chrome.runtime.sendMessage({
      handler: "prepareToActivateLinkHintsMode",
      modeIndex: availableModes.indexOf(mode),
      isExtensionPage,
      requestedByHelpDialog: globalThis.isVimiumHelpDialog,
    });
  },

  // Returns a list of HintDescriptors. Hint descriptors are global. They include all of the
  // information necessary for each frame to determine whether and when a hint from *any* frame is
  // selected.
  getHintDescriptors({ modeIndex, requestedByHelpDialog }, _sender) {
    if (!DomUtils.isReady() || DomUtils.windowIsTooSmall()) {
      return [];
    }

    const requireHref = [COPY_LINK_URL, OPEN_INCOGNITO, OPEN_IN_SPLIT_VIEW].includes(
      availableModes[modeIndex],
    );
    // If link hints is launched within the help dialog, then we only offer hints from that frame.
    // This improves the usability of the help dialog on the options page (particularly for
    // selecting command names).
    if (requestedByHelpDialog && !globalThis.isVimiumHelpDialog) {
      this.localHints = [];
    } else if (availableModes[modeIndex].blocks) {
      this.localHints = LocalHints.getBlockHints();
    } else {
      this.localHints = LocalHints.getLocalHints(
        requireHref,
        filtersByText(availableModes[modeIndex]),
      );
    }
    this.localHintDescriptors = this.localHints.map(({ linkText }, localIndex) => (
      new HintDescriptor({
        frameId,
        localIndex,
        linkText,
      })
    ));
    return this.localHintDescriptors;
  },

  // We activate LinkHintsMode() in every frame and provide every frame with exactly the same hint
  // descriptors. We also propagate the key state between frames. Therefore, the hint-selection
  // process proceeds in lock step in every frame, and this.linkHintsMode is in the same state in
  // every frame.
  activateMode({ frameId, frameIdToHintDescriptors, modeIndex, originatingFrameId }) {
    // We do not receive the frame's own hint descritors back from the background page. Instead, we
    // merge them with the hint descriptors from other frames here. Note that
    // this.localHintDescriptors can be null if "getHintDescriptors" failed in this frame when it
    // was last called, or if this frame didn't exist at the time that hints were requested.
    frameIdToHintDescriptors[frameId] = this.localHintDescriptors || [];
    this.localHintDescriptors = null;

    const hintDescriptors = Object.keys(frameIdToHintDescriptors)
      .sort()
      .flatMap((frame) => frameIdToHintDescriptors[frame]);

    if (this.cacheAllKeydownEvents?.modeIsActive) {
      this.cacheAllKeydownEvents.exit();
    }
    if (frameId !== originatingFrameId) {
      this.onExit = [];
    }
    this.linkHintsMode = new LinkHintsMode(hintDescriptors, availableModes[modeIndex]);
    // Replay keydown events which we missed (but for filtered hints only).
    if (filtersByText(availableModes[modeIndex]) && this.cacheAllKeydownEvents) {
      this.cacheAllKeydownEvents.replayKeydownEvents();
    }
    this.cacheAllKeydownEvents = null;
  },

  // The following messages are exchanged between frames while link-hints mode is active.
  updateKeyState(request) {
    this.linkHintsMode.updateKeyState(request);
  },
  rotateHints() {
    this.linkHintsMode.rotateHints();
  },
  setOpenLinkMode({ modeIndex }) {
    this.linkHintsMode.setOpenLinkMode(availableModes[modeIndex], false);
  },
  activateActiveHintMarker() {
    const { activeHintMarker } = this.linkHintsMode.markerMatcher;
    if (activeHintMarker) {
      this.linkHintsMode.activateLink(activeHintMarker);
    }
  },
  getLocalHint(hint) {
    return this.localHints[hint.localIndex];
  },

  exit({ isSuccess }) {
    if (this.linkHintsMode != null) {
      this.linkHintsMode.deactivateMode();
    }
    while (this.onExit.length > 0) {
      this.onExit.pop()(isSuccess);
    }
    this.linkHintsMode = this.localHints = null;
  },

  mouseOutOfLastClickedElement() {
    if (this.lastClickedElementRef == null) {
      return;
    }
    const el = this.lastClickedElementRef.deref();
    if (el) {
      DomUtils.simulateMouseEvent("mouseout", el, null);
    }
    this.lastClickedElementRef = null;
  },
};

const MarkdownCopy = {
  async copy(markdown, openChat) {
    const title = document.title.replace(/[\[\]\n]/g, " ").trim() || location.host;
    const text = `${markdown}\n\n[${title}](${location.href})\n`;
    if (openChat) {
      await this.openChat(text);
      return;
    }
    await this.copyText(text, I18n.get("markdown_copied", markdown.length));
  },

  // Copies the text, and collects it for `yc`. Then this shows `message`.
  async copyText(text, message) {
    const copying = HUD.copyToClipboard(text);
    // Showing a message right away also makes sure that the HUD's frame gets hidden again.
    HUD.show(I18n.get("markdown_copying"), 2000);
    // The text is collected even if copying failed, since `yc` doesn't need the clipboard.
    const [copied, count] = await Promise.all([copying, CollectedText.add(text).catch(() => 0)]);
    const result = copied ? message : I18n.get("markdown_failed");
    HUD.show(count > 1 ? I18n.get("markdown_collected", result, count) : result, 2000);
  },

  // Opens the AI chat with what has been collected, and then `text` if there is any.
  async openChat(text) {
    const collected = await CollectedText.read().catch(() => []);
    const texts = text ? [...collected.filter((other) => other !== text), text] : collected;
    if (texts.length === 0) {
      return;
    }
    const all = texts.join(CollectedText.separator);
    const copying = HUD.copyToClipboard(all);
    HUD.show(
      texts.length > 1
        ? I18n.get("chat_openingWithTexts", texts.length)
        : I18n.get("chat_opening"),
      2000,
    );
    await copying;
    // The chat page gets the text from the background page, so this works even if copying failed.
    chrome.runtime.sendMessage({ handler: "openChat", text: all });
    if (collected.length > 0) {
      await CollectedText.clear();
    }
  },
};

const LinkHints = {
  activateMode(count, { mode, registryEntry }) {
    if (count == null) {
      count = 1;
    }
    if (mode == null) {
      mode = OPEN_IN_CURRENT_TAB;
    }

    switch (registryEntry?.options.action) {
      case "copy-text":
        mode = COPY_LINK_TEXT;
        break;
      case "hover":
        mode = HOVER_LINK;
        break;
      case "focus":
        mode = FOCUS_LINK;
        break;
    }

    if ((count > 0) || (mode === OPEN_WITH_QUEUE)) {
      HintCoordinator.prepareToActivateMode(mode, function (isSuccess) {
        if (isSuccess) {
          // Wait for the next tick to allow the previous mode to exit. It might yet generate a
          // click event, which would cause our new mode to exit immediately.
          Utils.nextTick(() => LinkHints.activateMode(count - 1, { mode }));
        }
      });
    }
  },

  activateModeToOpenInNewTab(count) {
    this.activateMode(count, { mode: OPEN_IN_NEW_BG_TAB });
  },
  activateModeToOpenInNewForegroundTab(count) {
    this.activateMode(count, { mode: OPEN_IN_NEW_FG_TAB });
  },
  activateModeToCopyLinkUrl(count) {
    this.activateMode(count, { mode: COPY_LINK_URL });
  },
  activateModeByText(count) {
    this.activateMode(count, { mode: OPEN_BY_TEXT });
  },
  activateModeByTextInNewTab(count) {
    this.activateMode(count, { mode: OPEN_BY_TEXT_IN_NEW_TAB });
  },
  // If some text is selected, copies that, without showing any hints.
  async copyBlock(openChat) {
    const selection = Markdown.fromSelection(globalThis.getSelection());
    if (selection) {
      MarkdownCopy.copy(selection, openChat);
    } else {
      if (openChat) {
        await CollectedText.updateCount().catch(() => {});
      }
      this.activateMode(1, { mode: openChat ? COPY_BLOCK_AND_OPEN_CHAT : COPY_BLOCK });
    }
  },
  // If some text is selected, the note goes on its paragraph, without showing any hints.
  writeNote() {
    if (!Settings.get("notes")) {
      return;
    }
    const selection = globalThis.getSelection();
    if (selection.type === "Range") {
      const { startContainer, startOffset } = selection.getRangeAt(0);
      Notes.write(startContainer.childNodes[startOffset] ?? startContainer);
    } else {
      this.activateMode(1, { mode: WRITE_NOTE });
    }
  },
  activateModeWithQueue() {
    this.activateMode(1, { mode: OPEN_WITH_QUEUE });
  },
  activateModeToOpenInSplitView(count) {
    if (Settings.get("splitView")) {
      this.activateMode(count, { mode: OPEN_IN_SPLIT_VIEW });
    }
  },
  activateModeToOpenIncognito(count) {
    this.activateMode(count, { mode: OPEN_INCOGNITO });
  },
  activateModeToDownloadLink(count) {
    this.activateMode(count, { mode: DOWNLOAD_LINK_URL });
  },
};

class LinkHintsMode {
  // @mode: One of the enums listed at the top of this file.
  constructor(hintDescriptors, mode) {
    if (mode == null) {
      mode = OPEN_IN_CURRENT_TAB;
    }
    this.mode = mode;
    // We need documentElement to be ready in order to append links.
    if (!document.documentElement) {
      return;
    }

    this.containerEl = null;
    // Function that does the appropriate action on the selected link.
    this.linkActivator = undefined;
    // The link-hints "mode" (in the key-handler, indicator sense).
    this.hintMode = null;
    // A count of the number of Tab presses since the last non-Tab keyboard event.
    this.tabCount = 0;
    // Whether we're waiting for the user to confirm a single match before activating it. One of:
    //   null      - not confirming.
    //   "enter"   - waiting for an explicit Enter (confirm) or Escape (cancel).
    //   "timeout" - waiting for a pause in typing before confirming.
    this.confirming = null;

    if (hintDescriptors.length === 0 && this.hasCollectedText() && windowIsFocused()) {
      MarkdownCopy.openChat();
      return;
    }
    if (hintDescriptors.length === 0) {
      HUD.show(I18n.get("hints_noLinks"), 2000);
      return;
    }

    // This count is used to rank equal-scoring hints when sorting, thereby making JavaScript's sort
    // stable.
    this.stableSortCount = 0;
    this.hintMarkers = hintDescriptors.map((desc) => this.createMarkerFor(desc));
    this.markerMatcher = filtersByText(mode) ? new FilterHints() : new AlphabetHints();
    this.markerMatcher.fillInMarkers(this.hintMarkers);

    this.hintMode = new Mode();
    this.hintMode.init({
      name: `link-hints/${this.mode.name}`,
      indicator: false,
      singleton: "link-hints-mode",
      suppressAllKeyboardEvents: true,
      suppressTrailingKeyEvents: true,
      exitOnEscape: true,
      exitOnClick: true,
      keydown: this.onKeyDownInMode.bind(this),
      keypress: this.onKeyPressInMode.bind(this),
    });

    this.hintMode.onExit((event) => {
      // If we were mid-confirmation (see beginConfirmation()), clear its pending timer.
      clearTimeout(this.confirmTimerId);
      clearTimeout(this.openTimerId);
      this.confirming = null;

      const hintsWereCancelled = (event?.type === "click") ||
        ((event?.type === "keydown") &&
          (KeyboardUtils.isEscape(event) || KeyboardUtils.isBackspace(event)));
      if (hintsWereCancelled) {
        HintCoordinator.sendMessage("exit", { isSuccess: false });
      }
    });

    this.renderHints();
    this.setIndicator();
  }

  // Whether `yc` has text to put into the chat already, so that the user needn't choose any here.
  hasCollectedText() {
    return this.mode === COPY_BLOCK_AND_OPEN_CHAT && CollectedText.count > 0;
  }

  renderHints() {
    if (this.containerEl == null) {
      const div = DomUtils.createElement("div");
      div.id = "vimium-hint-marker-container";
      div.className = "vimium-reset";
      this.containerEl = div;
      document.documentElement.appendChild(div);
    }

    // Append these markers as top level children instead of as child nodes to the link itself,
    // because some clickable elements cannot contain children, e.g. submit buttons.
    const markerEls = this.hintMarkers.filter((m) => m.isLocalMarker()).map((m) => m.element);
    for (const el of markerEls) {
      this.containerEl.appendChild(el);
    }

    // TODO(philc): 2024-03-27 Remove this hasPopoverSupport check once Firefox has popover support.
    // Also move this CSS into vimium.css.
    const hasPopoverSupport = this.containerEl.showPopover != null;
    if (hasPopoverSupport) {
      this.containerEl.popover = "manual";
      this.containerEl.showPopover();
      Object.assign(this.containerEl.style, {
        top: 0,
        left: 0,
        position: "absolute",
        // This display: block is required to override Github Enterprise's CSS circa 2024-04-01. See
        // #4446.
        display: "block",
        width: "100%",
        height: "100%",
        overflow: "visible",
      });
    }

    this.setIndicator();
  }

  setOpenLinkMode(mode, shouldPropagateToOtherFrames) {
    this.mode = mode;
    if (shouldPropagateToOtherFrames == null) {
      shouldPropagateToOtherFrames = true;
    }
    if (shouldPropagateToOtherFrames) {
      HintCoordinator.sendMessage("setOpenLinkMode", {
        modeIndex: availableModes.indexOf(this.mode),
      });
    } else {
      this.setIndicator();
    }
  }

  setIndicator() {
    // If we're waiting for enter confirmation, we're showing an HUD message; don't clobber it.
    if (this.confirming === "enter") {
      return;
    }

    if (windowIsFocused()) {
      const typedCharacters = this.markerMatcher.linkTextKeystrokeQueue
        ? this.markerMatcher.linkTextKeystrokeQueue.join("")
        : "";
      if (this.hasCollectedText() && !typedCharacters) {
        this.hintMode.setIndicator(I18n.get("hints_sendCollected", CollectedText.count));
        return;
      }
      const modeText = I18n.get(this.mode.indicator);
      const indicator = !typedCharacters
        ? I18n.get("hints_idle", modeText)
        : this.mode.filterByText
        ? this.describeTypedText(typedCharacters)
        : I18n.get("hints_typing", modeText, typedCharacters);
      this.hintMode.setIndicator(indicator);
    }
  }

  // The HUD has room for one short line, so the typed text comes first.
  describeTypedText(text) {
    const maxLength = 24;
    const shown = text.length > maxLength ? "…" + text.slice(1 - maxLength) : text;
    const count = this.matchCount;
    const status = count === 0
      ? I18n.get("hints_noneYet")
      : count === 1
      ? I18n.get("hints_one")
      : I18n.get("hints_many", count);
    return `${shown}  (${status})`;
  }

  // Creates a link marker for the given link.
  createMarkerFor(desc) {
    const marker = new HintMarker();
    const isLocalMarker = desc.frameId === frameId;
    if (isLocalMarker) {
      const localHint = HintCoordinator.getLocalHint(desc);
      const el = DomUtils.createElement("div");
      el.style.left = localHint.rect.left + "px";
      el.style.top = localHint.rect.top + "px";
      // Note that Vimium's CSS is user-customizable. We're adding the "vimiumHintMarker" class here
      // for users to customize. See further comments about this in vimium.css.
      el.className = "vimium-reset internal-vimium-hint-marker vimiumHintMarker";
      Object.assign(marker, {
        element: el,
        localHint,
      });
    }

    return Object.assign(marker, {
      hintDescriptor: desc,
      linkText: desc.linkText,
      stableSortCount: ++this.stableSortCount,
    });
  }

  // Handles all keyboard events.
  onKeyDownInMode(event) {
    if (this.confirming) {
      if ((this.confirming === "enter") && (event.key === "Enter")) {
        this.finishConfirmation(true);
      } else if (this.confirming === "timeout") {
        this.resetConfirmTimer();
      }
      // Escape isn't handled here. hintMode's own exitOnEscape handler (pushed above this one on
      // the stack, so it sees the event first) cancels it for us, the same as it does outside of
      // confirmation.
      return;
    }
    if (event.repeat) {
      return;
    }

    if (this.hasCollectedText() && this.hasTypedNothing()) {
      if (event.key === "Enter") {
        HintCoordinator.sendMessage("exit", { isSuccess: false });
        MarkdownCopy.openChat();
        return handlerStack.suppressEvent;
      } else if (KeyboardUtils.isBackspace(event)) {
        CollectedText.clear();
        this.setIndicator();
        return handlerStack.suppressEvent;
      }
    }

    // NOTE(smblott) The modifier behaviour here applies only to alphabet hints.
    if (
      ["Control", "Shift"].includes(event.key) && !filtersByText(this.mode) &&
      [OPEN_IN_CURRENT_TAB, OPEN_WITH_QUEUE, OPEN_IN_NEW_BG_TAB, OPEN_IN_NEW_FG_TAB].includes(
        this.mode,
      )
    ) {
      // Toggle whether to open the link in a new or current tab.
      const previousMode = this.mode;
      const key = event.key;

      switch (key) {
        case "Shift":
          this.setOpenLinkMode(
            this.mode === OPEN_IN_CURRENT_TAB ? OPEN_IN_NEW_BG_TAB : OPEN_IN_CURRENT_TAB,
          );
          break;
        case "Control":
          this.setOpenLinkMode(
            this.mode === OPEN_IN_NEW_FG_TAB ? OPEN_IN_NEW_BG_TAB : OPEN_IN_NEW_FG_TAB,
          );
          break;
      }

      this.hintMode.push({
        keyup: (event) => {
          if (event.key === key) {
            handlerStack.remove();
            this.setOpenLinkMode(previousMode);
          }
          return true; // Continue bubbling the event.
        },
      });
    } else if (KeyboardUtils.isBackspace(event)) {
      if (this.markerMatcher.popKeyChar()) {
        this.tabCount = 0;
        this.updateVisibleMarkers();
      } else {
        // Exit via @hintMode.exit(), so that the LinkHints.activate() "onExit" callback sees the
        // key event and knows not to restart hints mode.
        this.hintMode.exit(event);
      }
    } else if (event.key === "Enter") {
      // Activate the active hint, if there is one.  Only FilterHints uses an active hint. When
      // opening by text, the letters typed last may still be on their way, so the check for whether
      // there is one comes later, in activateActiveHintMarker().
      if (this.mode.filterByText || this.markerMatcher.activeHintMarker) {
        HintCoordinator.sendMessage("activateActiveHintMarker");
      }
    } else if (event.key === "Tab") {
      if (event.shiftKey) {
        this.tabCount--;
      } else {
        this.tabCount++;
      }
      this.updateVisibleMarkers();
    } else if ((event.key === " ") && this.markerMatcher.shouldRotateHints(event)) {
      HintCoordinator.sendMessage("rotateHints");
    } else {
      if (!event.repeat) {
        let keyChar = filtersByText(this.mode)
          ? KeyboardUtils.getKeyChar(event)
          : KeyboardUtils.getKeyChar(event).toLowerCase();
        if (keyChar) {
          if (keyChar === "space") {
            keyChar = " ";
          }
          if (keyChar.length === 1) {
            this.tabCount = 0;
            this.markerMatcher.pushKeyChar(keyChar);
            this.updateVisibleMarkers();
          } else {
            return handlerStack.suppressPropagation;
          }
        }
      }
    }

    return handlerStack.suppressEvent;
  }

  hasTypedNothing() {
    const { hintKeystrokeQueue, linkTextKeystrokeQueue } = this.markerMatcher;
    return hintKeystrokeQueue.length === 0 && !(linkTextKeystrokeQueue?.length > 0);
  }

  onKeyPressInMode() {
    if (this.confirming === "timeout") {
      this.resetConfirmTimer();
    }
  }

  updateVisibleMarkers() {
    clearTimeout(this.openTimerId);
    const { hintKeystrokeQueue, linkTextKeystrokeQueue } = this.markerMatcher;
    return HintCoordinator.sendMessage("updateKeyState", {
      hintKeystrokeQueue,
      linkTextKeystrokeQueue,
      tabCount: this.tabCount,
    });
  }

  updateKeyState(
    {
      hintKeystrokeQueue,
      linkTextKeystrokeQueue,
      tabCount,
      migemoPatterns,
      relatedPatterns,
      mayMatchLater,
    },
  ) {
    Object.assign(this.markerMatcher, { hintKeystrokeQueue, linkTextKeystrokeQueue });
    // The background page adds these, so that every frame filters its links in the same way.
    this.markerMatcher.migemoPatterns = migemoPatterns ?? {};
    this.markerMatcher.relatedPatterns = relatedPatterns ?? {};
    // Whether to accept typed text which doesn't match any link yet. "sakujo" finds "Delete", but
    // "saku" doesn't.
    const { filterByText } = this.mode;
    this.markerMatcher.mayMatchLater = Boolean(filterByText && mayMatchLater);

    const { linksMatched, userMightOverType } = this.markerMatcher.getMatchingHints(
      this.hintMarkers,
      tabCount,
    );
    this.matchCount = linksMatched.length;
    const isTypingText = filterByText && linkTextKeystrokeQueue.length > 0 &&
      hintKeystrokeQueue.length === 0;
    if (linksMatched.length === 0 && !isTypingText) {
      this.deactivateMode();
    } else if (linksMatched.length === 1 && !(isTypingText && userMightOverType)) {
      this.activateLink(linksMatched[0], userMightOverType);
    } else {
      for (const marker of this.hintMarkers) {
        this.hideMarker(marker);
      }
      for (const matched of linksMatched) {
        this.showMarker(matched, this.markerMatcher.hintKeystrokeQueue.length);
      }
      // The user can go on typing even when only one link is left, since the rest of the word may
      // lead to another one.
      if (linksMatched.length === 1 && isTypingText) {
        this.openAfterPause(mayMatchLater);
      }
    }

    return this.setIndicator();
  }

  // Opens the only link left without waiting for Enter, if the user has chosen that.
  openAfterPause(mayMatchLater) {
    clearTimeout(this.openTimerId);
    if (!Settings.get("waitForEnterForFilteredHints") && windowIsFocused()) {
      this.openTimerId = Utils.setTimeout(
        mayMatchLater ? 600 : 200,
        () => HintCoordinator.sendMessage("activateActiveHintMarker"),
      );
    }
  }

  markerOverlapsStack(marker, stack) {
    for (const otherMarker of stack) {
      if (Rect.intersects(marker.markerRect, otherMarker.markerRect)) {
        return true;
      }
    }
    return false;
  }

  // Rotate the hints' z-index values so that hidden hints become visible.
  rotateHints() {
    // Partitions array into two arrays, based on the bool return value of predicate.
    function partition(array, predicate) {
      const a = [];
      const b = [];
      for (const item of array) {
        const target = predicate(item) ? a : b;
        target.push(item);
      }
      return [a, b];
    }

    // Get local, visible hint markers.
    const [localMarkers, otherMarkers] = partition(
      this.hintMarkers,
      (m) => m.isLocalMarker() && (m.element.style.display !== "none"),
    );

    // Fill in the markers' rects, if necessary.
    for (const m of localMarkers) {
      if (m.markerRect == null) {
        m.markerRect = m.element.getClientRects()[0];
      }
    }

    // Calculate the overlapping groups of hints. We call each group a "stack". This is O(n^2).
    let stacks = [];
    for (const m of localMarkers) {
      let stackForThisMarker = null;
      const results = [];
      for (const stack of stacks) {
        const markerOverlapsThisStack = this.markerOverlapsStack(m, stack);
        if (markerOverlapsThisStack && (stackForThisMarker == null)) {
          // We've found an existing stack for this marker.
          stack.push(m);
          stackForThisMarker = stack;
          results.push(stack);
        } else if (markerOverlapsThisStack && (stackForThisMarker != null)) {
          // This marker overlaps a second (or subsequent) stack; merge that stack into
          // stackForThisMarker and discard it.
          stackForThisMarker.push(...stack);
          continue; // Discard this stack.
        } else {
          stack; // Keep this stack.
          results.push(stack);
        }
      }
      stacks = results;

      if (stackForThisMarker == null) {
        stacks.push([m]);
      }
    }

    let newMarkers = [];
    for (let stack of stacks) {
      if (stack.length > 1) {
        // Push the last element to the beginning.
        stack = stack.splice(-1, 1).concat(stack);
      }
      newMarkers.push(...stack);
    }

    newMarkers = newMarkers.concat(otherMarkers);
    this.hintMarkers = newMarkers;
    this.renderHints();
  }

  // When only one hint remains, activate it in the appropriate way. The current frame may or may
  // not contain the matched link, and may or may not have the focus. The resulting four cases are
  // accounted for here by selectively pushing the appropriate HintCoordinator.onExit handlers.
  activateLink(linkMatched, userMightOverType) {
    let clickEl;
    if (userMightOverType == null) {
      userMightOverType = false;
    }
    this.removeHintMarkers();

    if (linkMatched.isLocalMarker()) {
      const localHint = linkMatched.localHint;
      clickEl = localHint.element;
      HintCoordinator.onExit.push((isSuccess) => {
        if (isSuccess) {
          if (localHint.reason === "Frame.") {
            return Utils.nextTick(() => focusThisFrame({ highlight: true }));
          } else if (localHint.reason === "Scroll.") {
            // Tell the scroller that this is the activated element.
            return handlerStack.bubbleEvent(Utils.isFirefox() ? "click" : "DOMActivate", {
              target: clickEl,
            });
          } else if (localHint.reason === "Open.") {
            return clickEl.open = !clickEl.open;
          } else if (DomUtils.isSelectable(clickEl)) {
            globalThis.focus();
            return DomUtils.simulateSelect(clickEl);
          } else {
            const clickActivator = (modifiers) => (link) => simulateClickForSite(link, modifiers);
            const linkActivator = this.mode.linkActivator != null
              ? this.mode.linkActivator
              : clickActivator(this.mode.clickModifiers);
            // Note(gdh1995): Here we should allow special elements to get focus,
            // <select>: latest Chrome refuses `mousedown` event, and we can only focus it to let
            //     user press space to activate the popup menu
            // <object> & <embed>: for Flash games which have their own key event handlers since we
            //     have been able to blur them by pressing `Escape`
            if (["input", "select", "object", "embed"].includes(clickEl.nodeName.toLowerCase())) {
              clickEl.focus();
            }
            HintCoordinator.lastClickedElementRef = new WeakRef(clickEl);
            return linkActivator(clickEl);
          }
        }
      });
    }

    // If flash elements are created, then this function can be used later to remove them.
    let removeFlashElements = function () {};
    if (linkMatched.isLocalMarker()) {
      const { top: viewportTop, left: viewportLeft } = DomUtils.getViewportTopLeft();
      const flashElements = Array.from(clickEl.getClientRects()).map((rect) =>
        DomUtils.addFlashRect(Rect.translate(rect, viewportLeft, viewportTop))
      );
      removeFlashElements = () => flashElements.map((flashEl) => DomUtils.removeElement(flashEl));
    }

    // If we're using a keyboard blocker, then the frame with the focus sends the "exit" message,
    // otherwise the frame containing the matched link does.
    if (userMightOverType) {
      HintCoordinator.onExit.push(removeFlashElements);
      if (windowIsFocused()) {
        const callback = (isSuccess) => HintCoordinator.sendMessage("exit", { isSuccess });
        this.beginConfirmation(callback);
      }
    } else if (linkMatched.isLocalMarker()) {
      Utils.setTimeout(400, removeFlashElements);
      return HintCoordinator.sendMessage("exit", { isSuccess: true });
    }
  }

  // Called when exactly one hint matches, but the user might still be mid-way through typing a
  // longer link text that would match a different hint. We take over key handling to decide whether
  // to commit to this hint:
  //   - waitForEnterForFilteredHints on: wait for an explicit Enter (confirm) or Escape (cancel).
  //   - otherwise: wait for the user to stop typing for a short delay, then confirm.
  // Escape will cancel this mode via hintMode's own exitOnEscape handling.
  beginConfirmation(callback) {
    this.confirmCallback = callback;
    if (Settings.get("waitForEnterForFilteredHints")) {
      this.confirming = "enter";
      this.hintMode.setIndicator(I18n.get("hints_pressEnter"));
    } else {
      this.confirming = "timeout";
      this.resetConfirmTimer();
    }
  }

  resetConfirmTimer() {
    clearTimeout(this.confirmTimerId);
    this.confirmTimerId = Utils.setTimeout(200, () => this.finishConfirmation(true));
  }

  finishConfirmation(isSuccess) {
    this.confirming = null;
    this.confirmCallback(isSuccess);
  }

  // Shows the marker, highlighting matchingCharCount characters.
  showMarker(linkMarker, matchingCharCount) {
    if (!linkMarker.isLocalMarker()) {
      return;
    }

    linkMarker.element.style.display = "";
    for (let j = 0, end = linkMarker.element.childNodes.length; j < end; j++) {
      if (j < matchingCharCount) {
        linkMarker.element.childNodes[j].classList.add("matchingCharacter");
      } else {
        linkMarker.element.childNodes[j].classList.remove("matchingCharacter");
      }
    }
  }

  hideMarker(marker) {
    if (marker.isLocalMarker()) {
      marker.element.style.display = "none";
    }
  }

  deactivateMode() {
    this.removeHintMarkers();
    if (this.hintMode != null) {
      this.hintMode.exit();
    }
  }

  removeHintMarkers() {
    if (this.containerEl) {
      DomUtils.removeElement(this.containerEl);
    }
    this.containerEl = null;
  }
}

// Use characters for hints, and do not filter links by their text.
class AlphabetHints {
  constructor() {
    this.linkHintCharacters = Settings.get("linkHintCharacters").toLowerCase();
    // Ensure we have more than 1 character to generate hint strings. With 1 character, every hint
    // will be another hint's prefix ("1", "11", ...).
    if (this.linkHintCharacters.length <= 1) {
      throw new Error("The linkHintCharacters setting must have more than 1 character.");
    }
    this.hintKeystrokeQueue = [];
  }

  fillInMarkers(hintMarkers) {
    const hintStrings = this.hintStrings(hintMarkers.length);
    if (hintMarkers.length != hintStrings.length) {
      // This can only happen if the user's linkHintCharacters setting is empty.
      console.warn("Unable to generate link hint strings.");
    } else {
      for (let i = 0; i < hintMarkers.length; i++) {
        const marker = hintMarkers[i];
        marker.hintString = hintStrings[i];
        if (marker.isLocalMarker()) {
          marker.element.innerHTML = spanWrap(marker.hintString.toUpperCase());
        }
      }
    }
  }

  //
  // Returns a list of hint strings which will uniquely identify the given number of links. The hint
  // strings may be of different lengths.
  //
  hintStrings(linkCount) {
    let hints = [""];
    let offset = 0;
    while (((hints.length - offset) < linkCount) || (hints.length === 1)) {
      const hint = hints[offset++];
      for (const ch of this.linkHintCharacters) {
        hints.push(ch + hint);
      }
    }
    hints = hints.slice(offset, offset + linkCount);

    // Shuffle the hints so that they're scattered; hints starting with the same character and short
    // hints are spread evenly throughout the array.
    return hints.sort().map((str) => str.reverse());
  }

  getMatchingHints(hintMarkers) {
    const matchString = this.hintKeystrokeQueue.join("");
    return {
      linksMatched: hintMarkers.filter((m) => m.hintString.startsWith(matchString)),
    };
  }

  pushKeyChar(keyChar) {
    this.hintKeystrokeQueue.push(keyChar);
  }

  popKeyChar() {
    return this.hintKeystrokeQueue.pop();
  }

  // For alphabet hints, <Space> always rotates the hints, regardless of modifiers.
  shouldRotateHints() {
    return true;
  }
}

// Use characters for hints, and also filter links by their text.
class FilterHints {
  constructor() {
    this.linkHintNumbers = Settings.get("linkHintNumbers").toUpperCase();
    // Ensure we have more than 1 character to generate hint strings. With 1 character, every hint
    // will be another hint's prefix ("1", "11", ...).
    if (this.linkHintNumbers.length <= 1) {
      throw new Error("The linkHintNumbers setting must have more than 1 character.");
    }

    this.hintKeystrokeQueue = [];
    this.linkTextKeystrokeQueue = [];
    this.activeHintMarker = null;
    // { word: pattern } for the typed words which are romaji.
    this.migemoPatterns = {};
    // The same, for other words with the same meaning.
    this.relatedPatterns = {};
    // The regexp for splitting typed text and link texts. We split on sequences of non-word
    // characters and link-hint numbers.
    this.splitRegexp = new RegExp(
      `[\\W${Utils.escapeRegexSpecialCharacters(this.linkHintNumbers)}]+`,
    );
  }

  generateHintString(linkHintNumber) {
    const base = this.linkHintNumbers.length;
    const hint = [];
    while (linkHintNumber > 0) {
      hint.push(this.linkHintNumbers[Math.floor(linkHintNumber % base)]);
      linkHintNumber = Math.floor(linkHintNumber / base);
    }
    return hint.reverse().join("");
  }

  // Populates the marker's element with the correct caption.
  renderMarker(marker) {
    let linkText = marker.linkText;
    if (linkText.length > 35) {
      linkText = linkText.slice(0, 33) + "...";
    }
    const caption = marker.hintString + (marker.localHint.showLinkText ? ": " + linkText : "");
    marker.element.innerHTML = spanWrap(caption);
  }

  fillInMarkers(hintMarkers) {
    for (const marker of hintMarkers) {
      if (marker.isLocalMarker()) {
        this.renderMarker(marker);
      }
    }

    // We use getMatchingHints() here (although we know that all of the hints will match) to get an
    // order on the hints and highlight the first one.
    return this.getMatchingHints(hintMarkers, 0);
  }

  getMatchingHints(hintMarkers, tabCount) {
    // At this point, linkTextKeystrokeQueue and hintKeystrokeQueue have been updated to reflect the
    // latest input. Use them to filter the link hints accordingly.
    const matchString = this.hintKeystrokeQueue.join("");
    let linksMatched = this.filterLinkHints(hintMarkers);
    linksMatched = linksMatched.filter((linkMarker) =>
      linkMarker.hintString.startsWith(matchString)
    );

    // Visually highlight the active hint (that is, the one that will be activated if the user types
    // <Enter>).
    tabCount = ((linksMatched.length * Math.abs(tabCount)) + tabCount) % linksMatched.length;

    if (this.activeHintMarker?.element) {
      this.activeHintMarker.element.classList.remove("vimiumActiveHintMarker");
    }

    this.activeHintMarker = linksMatched[tabCount];

    if (this.activeHintMarker?.element) {
      this.activeHintMarker.element.classList.add("vimiumActiveHintMarker");
    }

    return {
      linksMatched,
      userMightOverType: (this.hintKeystrokeQueue.length === 0) &&
        (this.linkTextKeystrokeQueue.length > 0),
    };
  }

  pushKeyChar(keyChar) {
    if (this.linkHintNumbers.indexOf(keyChar) >= 0) {
      this.hintKeystrokeQueue.push(keyChar);
    } else if (
      (keyChar.toLowerCase() !== keyChar) &&
      (this.linkHintNumbers.toLowerCase() !== this.linkHintNumbers.toUpperCase())
    ) {
      // The keyChar is upper case and the link hint "numbers" contain characters (e.g.
      // [a-zA-Z]). We don't want some upper-case letters matching hints (above) and some matching
      // text (below), so we ignore such keys.
      return;
      // We only accept <Space> and characters which are not used for splitting (e.g. "a", "b",
      // etc., but not "-").
    } else if ((keyChar === " ") || !this.splitRegexp.test(keyChar)) {
      // Since we might renumber the hints, we should reset the current hintKeyStrokeQueue.
      this.hintKeystrokeQueue = [];
      this.linkTextKeystrokeQueue.push(keyChar.toLowerCase());
    }
  }

  popKeyChar() {
    return this.hintKeystrokeQueue.pop() || this.linkTextKeystrokeQueue.pop();
  }

  // Filter link hints by search string, renumbering the hints as necessary.
  filterLinkHints(hintMarkers) {
    const scoreFunction = this.scoreLinkHint(this.linkTextKeystrokeQueue.join(""));
    const matchingHintMarkers = hintMarkers
      .filter((linkMarker) => {
        linkMarker.score = scoreFunction(linkMarker);
        return (this.linkTextKeystrokeQueue.length === 0) || (linkMarker.score > 0);
      }).sort(function (a, b) {
        if (b.score === a.score) {
          return b.stableSortCount - a.stableSortCount;
        } else {
          return b.score - a.score;
        }
      });

    if (
      (matchingHintMarkers.length === 0) && (this.hintKeystrokeQueue.length === 0) &&
      (this.linkTextKeystrokeQueue.length > 0)
    ) {
      if (this.mayMatchLater) {
        this.rememberAccepted();
        return [];
      }
      // We don't accept typed text which doesn't match any hints. Go back to what we had before.
      const { queue = [], migemoPatterns = {}, relatedPatterns = {}, mayMatchLater = false } =
        this.accepted ?? {};
      const wasAccepted = queue.length < this.linkTextKeystrokeQueue.length;
      Object.assign(this, { migemoPatterns, relatedPatterns, mayMatchLater });
      this.linkTextKeystrokeQueue = wasAccepted ? [...queue] : [];
      return this.filterLinkHints(hintMarkers);
    } else {
      this.rememberAccepted();
      let linkHintNumber = 1;
      return matchingHintMarkers.map((m) => {
        m.hintString = this.generateHintString(linkHintNumber++);
        if (m.isLocalMarker()) {
          this.renderMarker(m);
        }
        return m;
      });
    }
  }

  rememberAccepted() {
    this.accepted = {
      queue: [...this.linkTextKeystrokeQueue],
      migemoPatterns: this.migemoPatterns,
      relatedPatterns: this.relatedPatterns,
      mayMatchLater: this.mayMatchLater,
    };
  }

  // Assign a score to a filter match (higher is better). We assign a higher score for matches at
  // the start of a word, and a considerably higher score still for matches which are whole words.
  scoreLinkHint(linkSearchString) {
    const searchWords = linkSearchString.trim().toLowerCase().split(this.splitRegexp);
    const toRegexps = (patterns) =>
      searchWords.map((word) => patterns[word] ? new RegExp(patterns[word], "i") : null);
    const migemoRegexps = toRegexps(this.migemoPatterns);
    const relatedRegexps = toRegexps(this.relatedPatterns);
    return (linkMarker) => {
      if (!(searchWords.length > 0)) {
        return 0;
      }

      // We only keep non-empty link words. Empty link words cannot be matched, and leading empty
      // link words disrupt the scoring of matches at the start of the text.
      if (!linkMarker.linkWords) {
        linkMarker.linkWords = linkMarker.linkText.toLowerCase().split(this.splitRegexp).filter(
          (term) => term,
        );
      }

      const linkWords = linkMarker.linkWords;

      const searchWordScores = searchWords.map((searchWord, searchWordIndex) => {
        const linkWordScores = linkWords.map((linkWord, idx) => {
          const position = linkWord.indexOf(searchWord);
          if (position < 0) {
            return 0; // No match.
          } else if ((position === 0) && (searchWord.length === linkWord.length)) {
            if (idx === 0) {
              return 8;
            } else {
              return 4;
            } // Whole-word match.
          } else if (position === 0) {
            if (idx === 0) {
              return 6;
            } else {
              return 2;
            } // Match at the start of a word.
          } else {
            return 1;
          }
        }); // 0 < position; other match.

        // Japanese text has no word boundaries, so match against the whole text. A match at its
        // start scores as high as one at the start of an English link's first word.
        const position = linkMarker.linkText.search(migemoRegexps[searchWordIndex] ?? /$^/);
        const migemoScore = position < 0 ? 0 : (position === 0 ? 6 : 2);

        // Lower than any match for the text itself.
        const relatedScore = relatedRegexps[searchWordIndex]?.test(linkMarker.linkText) ? 0.5 : 0;

        return Math.max(relatedScore, migemoScore, ...linkWordScores);
      });

      if (searchWordScores.includes(0)) {
        return 0;
      } else {
        const addFunc = (a, b) => a + b;
        const score = searchWordScores.reduce(addFunc, 0);
        // Prefer matches in shorter texts. To keep things balanced for links without any text, we
        // just weight them as if their length was 100 (so, quite long).
        return score / Math.log(1 + (linkMarker.linkText.length || 100));
      }
    };
  }

  // For filtered hints, we require a modifier (because <Space> on its own is a token separator).
  shouldRotateHints(event) {
    return event.ctrlKey || event.altKey || event.metaKey || event.shiftKey;
  }
}

//
// Make each hint character a span, so that we can highlight the typed characters as you type them.
//
function spanWrap(hintString) {
  const innerHTML = [];
  for (const char of hintString) {
    innerHTML.push("<span class='vimium-reset'>" + char + "</span>");
  }
  return innerHTML.join("");
}

const LocalHints = {
  // Returns an array of LocalHints if the element is visible and clickable, and computes the rect
  // which bounds this element in the viewport. We return an array because there may be more than
  // one part of element which is clickable (for example, if it's an image); if so, each LocalHint
  // represents one of the clickable rectangles of the element.
  getLocalHintsForElement(element) {
    // Get the tag name. However, `element.tagName` can be an element (not a string, see #2035), so
    // we guard against that.
    const tagName = element.tagName.toLowerCase?.() || "";
    let isClickable = false;
    let onlyHasTabIndex = false;
    let possibleFalsePositive = false;
    const hints = [];
    const imageMapAreas = [];
    let reason = null;

    // Insert area elements that provide click functionality to an img.
    if (tagName === "img") {
      let mapName = element.getAttribute("usemap");
      if (mapName) {
        const imgClientRects = element.getClientRects();
        mapName = mapName.replace(/^#/, "").replace('"', '\\"');
        const map = document.querySelector(`map[name=\"${mapName}\"]`);
        if (map && (imgClientRects.length > 0)) {
          isClickable = true;
          const areas = map.getElementsByTagName("area");
          let areasAndRects = DomUtils.getClientRectsForAreas(imgClientRects[0], areas);
          // We use this image property when detecting overlapping links.
          areasAndRects = areasAndRects.map((o) => Object.assign(o, { image: element }));
          imageMapAreas.push(...areasAndRects);
        }
      }
    }

    // Check aria properties to see if the element should be ignored.
    // Note that we're showing hints for elements with aria-hidden=true. See #3501 for discussion.
    const ariaDisabled = element.getAttribute("aria-disabled");
    if (ariaDisabled && ["", "true"].includes(ariaDisabled.toLowerCase())) {
      return []; // This element should never have a link hint.
    }

    // Check for AngularJS listeners on the element.
    if (!this.checkForAngularJs) {
      this.checkForAngularJs = (function () {
        const angularElements = document.getElementsByClassName("ng-scope");
        if (angularElements.length === 0) {
          return () => false;
        } else {
          const ngAttributes = [];
          for (const prefix of ["", "data-", "x-"]) {
            for (const separator of ["-", ":", "_"]) {
              ngAttributes.push(`${prefix}ng${separator}click`);
            }
          }
          return function (element) {
            for (const attribute of ngAttributes) {
              if (element.hasAttribute(attribute)) {
                return true;
              }
            }
            return false;
          };
        }
      })();
    }

    if (!isClickable) {
      isClickable = this.checkForAngularJs(element);
    }

    if (element.hasAttribute("onclick")) {
      isClickable = true;
    } else {
      const role = element.getAttribute("role");
      const clickableRoles = [
        "button",
        "tab",
        "link",
        "checkbox",
        "menuitem",
        "menuitemcheckbox",
        "menuitemradio",
        "radio",
        "textbox",
      ];
      if (role != null && clickableRoles.includes(role.toLowerCase())) {
        isClickable = true;
      } else {
        const contentEditable = element.getAttribute("contentEditable");
        if (
          contentEditable != null &&
          ["", "contenteditable", "true"].includes(contentEditable.toLowerCase())
        ) {
          isClickable = true;
        }
      }
    }

    // Check for jsaction event listeners on the element.
    if (!isClickable && element.hasAttribute("jsaction")) {
      const jsactionRules = element.getAttribute("jsaction").split(";");
      for (const jsactionRule of jsactionRules) {
        const ruleSplit = jsactionRule.trim().split(":");
        if ((ruleSplit.length >= 1) && (ruleSplit.length <= 2)) {
          // A rule without an event type is for click events.
          const [eventType, handler] = ruleSplit.length === 1 ? ["click", ruleSplit[0]] : ruleSplit;
          // Handlers used to have the form "namespace.actionName". Google's sites now use a
          // single opaque name, like "click:h5M12e" on Google Drive's file rows. See #2919.
          const [namespace, actionName] = handler.trim().split(".");
          const isInactive = ["none", "_"].includes(namespace) || (actionName === "_");
          if (!isClickable) {
            isClickable = (eventType === "click") && !isInactive;
          }
        }
      }
    }

    if (!isClickable && siteSpecificRule(element)) {
      isClickable = true;
    }

    // Check for tagNames which are natively clickable.
    switch (tagName) {
      case "a":
        isClickable = true;
        break;
      case "textarea":
        isClickable ||= !element.disabled && !element.readOnly;
        break;
      case "input":
        isClickable ||= !((element.getAttribute("type")?.toLowerCase() == "hidden") ||
          element.disabled ||
          (element.readOnly && DomUtils.isSelectable(element)));
        break;
      case "button":
      case "select":
        isClickable ||= !element.disabled;
        break;
      case "object":
      case "embed":
        isClickable = true;
        break;
      case "label":
        isClickable ||= (element.control != null) &&
          !element.control.disabled &&
          ((this.getLocalHintsForElement(element.control)).length === 0);
        break;
      case "body":
        isClickable ||= (element === document.body) && !windowIsFocused() &&
            (globalThis.innerWidth > 3) && (globalThis.innerHeight > 3) &&
            ((document.body != null ? document.body.tagName.toLowerCase() : undefined) !==
              "frameset")
          ? (reason = "Frame.")
          : undefined;
        isClickable ||= (element === document.body) && windowIsFocused() &&
            Scroller.isScrollableElement(element)
          ? (reason = "Scroll.")
          : undefined;
        break;
      case "img":
        isClickable ||= ["zoom-in", "zoom-out"].includes(element.style.cursor);
        break;
      case "div":
      case "ol":
      case "ul":
        isClickable ||=
          (element.clientHeight < element.scrollHeight) && Scroller.isScrollableElement(element)
            ? (reason = "Scroll.")
            : undefined;
        break;
      case "details":
        isClickable = true;
        reason = "Open.";
        break;
    }

    // NOTE(smblott) Disabled pending resolution of #2997.
    // # Detect elements with "click" listeners installed with `addEventListener()`.
    // isClickable ||= element.hasAttribute "_vimium-has-onclick-listener"

    // An element with a class name containing the text "button" might be clickable. However, real
    // clickables are often wrapped in elements with such class names. So, when we find clickables
    // based only on their class name, we mark them as unreliable.
    if (!isClickable) {
      const className = element.getAttribute("class")?.toLowerCase();
      if (className?.includes("button") || className?.includes("btn")) {
        isClickable = true;
        possibleFalsePositive = true;
      }
    }

    // If the span is clickable but wraps something else that is clickable, we want to instead favor
    // showing hints for descendants which are clickable. Flag the span as a possible false postive.
    if (tagName == "span") {
      possibleFalsePositive = true;
    }

    // Elements with tabindex are sometimes useful, but usually not. We can treat them as second
    // class citizens when it improves UX, so take special note of them.
    const tabIndexValue = element.getAttribute("tabindex");
    const tabIndex = tabIndexValue ? parseInt(tabIndexValue) : -1;
    if (!isClickable && !(tabIndex < 0) && !isNaN(tabIndex)) {
      isClickable = true;
      onlyHasTabIndex = true;
    }

    if (isClickable) {
      // An image map has multiple clickable areas, and so can represent multiple LocalHints.
      if (imageMapAreas.length > 0) {
        const mapHints = imageMapAreas.map((areaAndRect) => {
          return new LocalHint({
            element: areaAndRect.element,
            image: element,
            // element,
            rect: areaAndRect.rect,
            secondClassCitizen: onlyHasTabIndex,
            possibleFalsePositive,
            reason,
          });
        });
        hints.push(...mapHints);
      } else {
        const clientRect = DomUtils.getVisibleClientRect(element, true);
        if (clientRect !== null) {
          const hint = new LocalHint({
            element,
            rect: clientRect,
            secondClassCitizen: onlyHasTabIndex,
            possibleFalsePositive,
            reason,
          });
          hints.push(hint);
        }
      }
    }

    return hints;
  },

  //
  // Returns element at a given (x,y) with an optional root element.
  // If the returned element is a shadow root, descend into that shadow root recursively until we
  // hit an actual element.
  getElementFromPoint(x, y, root, stack) {
    if (root == null) {
      root = document;
    }
    if (stack == null) {
      stack = [];
    }
    const element = root.elementsFromPoint
      ? root.elementsFromPoint(x, y)[0]
      : root.elementFromPoint(x, y);

    if (stack.includes(element)) {
      return element;
    }

    stack.push(element);

    if (element && element.shadowRoot) {
      // A shadow root can contain just a text node; see #4620. In that case, return the shadow root
      // itself.
      return LocalHints.getElementFromPoint(x, y, element.shadowRoot, stack) || element;
    }

    return element;
  },

  // Returns an array of LocalHints representing all clickable elements that are not hidden and are
  // in the current viewport, along with rectangles at which (parts of) the elements are displayed.
  // In the process, we try to find rects where elements do not overlap so that link hints are
  // unambiguous. Because of this, the rects returned will frequently *NOT* be equivalent to the
  // rects for the whole element.
  // - requireHref: true if the hintable element must have an href, because an href is required for
  //   commands like "LinkHints.activateModeToCopyLinkUrl".
  getLocalHints(requireHref, withText) {
    // We need documentElement to be ready in order to find links.
    if (!document.documentElement) {
      return [];
    }

    // Find all elements, recursing into shadow DOM if present.
    const getAllElements = (root, elements) => {
      if (elements == null) {
        elements = [];
      }
      for (const element of Array.from(root.querySelectorAll("*"))) {
        elements.push(element);
        if (element.shadowRoot) {
          getAllElements(element.shadowRoot, elements);
        }
      }
      return elements;
    };

    const elements = getAllElements(document.documentElement);
    let localHints = [];

    // The order of elements here is important; they should appear in the order they are in the DOM,
    // so that we can work out which element is on top when multiple elements overlap. Detecting
    // elements in this loop is the sensible, efficient way to ensure this happens.
    // NOTE(mrmr1993): Our previous method (combined XPath and DOM traversal for jsaction) couldn't
    // provide this, so it's necessary to check whether elements are clickable in order, as we do
    // below.
    for (const element of Array.from(elements)) {
      if (!requireHref || !!element.href) {
        const hints = this.getLocalHintsForElement(element);
        localHints.push(...hints);
      }
    }

    // Traverse the DOM from descendants to ancestors, so later elements show above earlier ones.
    localHints = localHints.reverse();

    // Filter out suspected false positives. A false positive is taken to be an element marked as a
    // possible false positive for which a close descendant is already clickable. False positives
    // tend to be close together in the DOM, so - to keep the cost down - we only search nearby
    // elements. NOTE(smblott): The visible elements have already been reversed, so we're visiting
    // descendants before their ancestors.
    // This determines how many descendants we're willing to consider.
    const descendantsToCheck = [1, 2, 3];
    localHints = localHints.filter((hint, position) => {
      if (!hint.possibleFalsePositive) {
        return true;
      }
      // Determine if the clickable element is indeed a false positive.
      const lookbackWindow = 6;
      let index = Math.max(0, position - lookbackWindow);
      while (index < position) {
        let candidateDescendant = localHints[index].element;
        for (const _ of descendantsToCheck) {
          candidateDescendant = candidateDescendant?.parentElement;
          if (candidateDescendant === hint.element) {
            // This is a false positive; exclude it from visibleElements.
            return false;
          }
        }
        index += 1;
      }
      return true;
    });

    // This loop will check if any corner or center of element is clickable.
    // document.elementFromPoint will find an element at a x,y location.
    // Node.contain checks to see if an element contains another. note: someNode.contains(someNode)
    // === true. If we do not find our element as a descendant of any element we find, assume it's
    // completely covered.

    const nonOverlappingHints = localHints.filter((hint) => {
      if (hint.secondClassCitizen) {
        return false;
      }
      const rect = hint.rect;

      // Check middle of element first, as this is perhaps most likely to return true.
      const elementFromMiddlePoint = LocalHints.getElementFromPoint(
        rect.left + (rect.width * 0.5),
        rect.top + (rect.height * 0.5),
      );
      const hasIntersection = elementFromMiddlePoint &&
        (hint.element.contains(elementFromMiddlePoint) ||
          elementFromMiddlePoint.contains(hint.element));
      if (hasIntersection) {
        return true;
      }

      // Handle image maps
      if (hint.element.localName == "area" && elementFromMiddlePoint == hint.image) {
        return true;
      }

      // If not in middle, try corners.
      // Adjusting the rect by 0.1 towards the upper left, which empirically fixes some cases where
      // another element would've been found instead. NOTE(philc): This isn't well explained.
      // Originated in #2251.
      const verticalCoords = [rect.top + 0.1, rect.bottom - 0.1];
      const horizontalCoords = [rect.left + 0.1, rect.right - 0.1];

      for (const verticalCoord of verticalCoords) {
        for (const horizontalCoord of horizontalCoords) {
          const elementFromPoint = LocalHints.getElementFromPoint(horizontalCoord, verticalCoord);
          const hasIntersection = elementFromPoint &&
            (hint.element.contains(elementFromPoint) || elementFromPoint.contains(hint.element));
          if (hasIntersection) {
            return true;
          }
        }
      }
    });

    nonOverlappingHints.reverse();

    // Position the rects within the window.
    const { top, left } = DomUtils.getViewportTopLeft();
    for (const hint of nonOverlappingHints) {
      hint.rect.top += top;
      hint.rect.left += left;
    }

    if (withText ?? Settings.get("filterLinkHints")) {
      for (const hint of nonOverlappingHints) {
        Object.assign(hint, this.generateLinkText(hint));
      }
    }
    return nonOverlappingHints;
  },

  // Hints for the blocks of text in view: headings (which stand for their whole section),
  // paragraphs, lists, tables, code and quotes.
  getBlockHints() {
    const selector = "h1, h2, h3, h4, h5, h6, p, pre, table, ul, ol, dl, blockquote, article, main";
    const containers = "pre, table, ul, ol, dl, blockquote";
    const { top, left } = DomUtils.getViewportTopLeft();
    const elements = new Set(document.querySelectorAll(selector));
    // Many sites put text straight into a div.
    for (const div of document.querySelectorAll("div, section")) {
      const ownText = [...div.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.data).join("").trim();
      if (ownText.length >= 40) {
        elements.add(div);
      }
    }
    const hints = [];
    for (const element of elements) {
      const isMenu = element.closest("nav, [role=navigation], [role=menu]") != null;
      if (isMenu || element.parentElement?.closest(containers) || !element.textContent.trim()) {
        continue;
      }
      const rect = DomUtils.getVisibleClientRect(element, true);
      if (!rect) {
        continue;
      }
      // A block often starts where the block around it does. Move its hint aside to show both.
      while (hints.some((h) => Math.abs(h.x - rect.left) < 20 && Math.abs(h.y - rect.top) < 12)) {
        rect.left += 26;
      }
      hints.push({ element, x: rect.left, y: rect.top, rect, linkText: "", showLinkText: false });
    }
    for (const hint of hints) {
      hint.rect.top += top;
      hint.rect.left += left;
    }
    return hints;
  },

  generateLinkText(hint) {
    const element = hint.element;
    let linkText = "";
    let showLinkText = false;
    // toLowerCase is necessary as html documents return "IMG" and xhtml documents return "img"
    const nodeName = element.nodeName.toLowerCase();

    if (nodeName === "input") {
      if ((element.labels != null) && (element.labels.length > 0)) {
        linkText = element.labels[0].textContent.trim();
        // Remove trailing ":" commonly found in labels.
        if (linkText[linkText.length - 1] === ":") {
          linkText = linkText.slice(0, linkText.length - 1);
        }
        showLinkText = true;
      } else if ((element.getAttribute("type") || "").toLowerCase() === "file") {
        linkText = I18n.get("hints_chooseFile");
      } else if (element.type !== "password") {
        linkText = element.value;
        if (!linkText && "placeholder" in element) {
          linkText = element.placeholder;
        }
      }
      // Check if there is an image embedded in the <a> tag.
    } else if (
      (nodeName === "a") && !element.textContent.trim() &&
      element.firstElementChild &&
      (element.firstElementChild.nodeName.toLowerCase() === "img")
    ) {
      linkText = element.firstElementChild.alt || element.firstElementChild.title;
      if (linkText) {
        showLinkText = true;
      }
    } else if (hint.reason != null) {
      linkText = hint.reason;
      showLinkText = true;
    } else if (element.textContent.length > 0) {
      linkText = element.textContent.slice(0, 256);
    } else if (element.hasAttribute("title")) {
      linkText = element.getAttribute("title");
    } else {
      linkText = element.innerHTML.slice(0, 256);
    }

    return { linkText: linkText.trim(), showLinkText };
  },
};

class HoverMode extends Mode {
  constructor(link) {
    super();
    super.init({ name: "hover-mode", singleton: "hover-mode", exitOnEscape: true });
    this.link = link;
    DomUtils.simulateHover(this.link);
    this.onExit(() => DomUtils.simulateUnhover(this.link));
  }
}

Object.assign(globalThis, {
  LinkHints,
  HintCoordinator,
  MarkdownCopy,
  simulateClickForSite,
  // Exported for tests.
  LinkHintsMode,
  LocalHints,
  AlphabetHints,
  FilterHints,
});
