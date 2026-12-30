//
// A heads-up-display (HUD) for showing Vimium page operations.
// Note: you cannot interact with the HUD until document.body is available.
//
const HUD = {
  tween: null,
  hudUI: null,
  findMode: null,
  abandon() {
    if (this.hudUI) {
      this.hudUI.hide(false);
    }
  },

  // Set by @pasteFromClipboard to handle the value returned by pasteResponse
  pasteListener: null,

  // This HUD is styled to precisely mimick the chrome HUD on Mac. Use the
  // "has_popup_and_link_hud.html" test harness to tweak these styles to match Chrome's. One
  // limitation of our HUD display is that it doesn't sit on top of horizontal scrollbars like
  // Chrome's HUD does.

  handleUIComponentMessage({ data }) {
    const handlers = {
      hideFindMode: this.hideFindMode,
      search: this.search,
      findInputFocused: this.findInputFocused,
      unfocusIfFocused: this.unfocusIfFocused,
      clipboardResult: this.clipboardResult,
      pasteResponse: this.pasteResponse,
      pasteBlocked: this.pasteBlocked,
      showClipboardUnavailableMessage: this.showClipboardUnavailableMessage,
      textEntered: this.textEntered,
    };
    const handler = handlers[data.name];
    if (handler) {
      return handler.bind(this)(data);
    }
  },

  async init(focusable) {
    await Settings.onLoaded();
    if (focusable == null) {
      focusable = true;
    }
    if (this.hudUI == null) {
      const queryString = globalThis.vimiumDomTestsAreRunning ? "?dom_tests=true" : "";
      this.hudUI = new UIComponent();
      this.hudUI.load(
        `pages/hud_page.html${queryString}`,
        "vimium-hud-frame",
        this.handleUIComponentMessage.bind(this),
      );
    }
    // this[data.name]? data
    if (this.tween == null) {
      this.tween = new Tween(
        "iframe.vimium-hud-frame.vimium-ui-component-visible",
        this.hudUI.shadowDOM,
      );
    }
    const classList = this.hudUI.iframeElement.classList;
    if (focusable) {
      classList.remove("vimium-non-clickable");
      classList.add("vimium-clickable");
      // Note(gdh1995): Chrome 74 only acknowledges text selection when a frame has been visible.
      // See more in #3277.
      // Note(mrmr1993): Show the HUD frame, so Firefox will actually perform the paste.
      this.hudUI.setIframeVisible(true);
      // Force the re-computation of styles, so Chrome sends a visibility change message to the
      // child frame. See https://github.com/philc/vimium/pull/3277#issuecomment-487363284
      getComputedStyle(this.hudUI.iframeElement).display;
    } else {
      classList.remove("vimium-non-clickable");
      classList.add("vimium-clickable");
    }
  },

  // duration - if omitted, the message will show until dismissed.
  // messageName - an optional identifier for this message, exposed as a data attribute so the HUD
  // UI for each message can be targeted by a user's custom CSS. See #3112.
  async show(text, duration, messageName) {
    await DomUtils.documentComplete();
    clearTimeout(this._showForDurationTimerId);
    // @hudUI.activate will take charge of making it visible
    await this.init(false);
    this.hudUI.show({ name: "show", text, messageName });
    this.tween.fade(1.0, 150);

    if (duration != null) {
      this._showForDurationTimerId = setTimeout(() => this.hide(), duration);
    }
  },

  showFindMode(findMode = null) {
    this.findMode = findMode;
    MigemoClient.warmUp();
    // typeInFindMode waits for this, so that its text reaches the HUD after find mode's input
    // exists.
    this.findModeShown = (async () => {
      await DomUtils.documentComplete();
      await this.init();
      await this.hudUI.show({ name: "showFindMode", reverse: findMode?.options.reverse });
      this.tween.fade(1.0, 150);
    })();
    return this.findModeShown;
  },

  // Has the user type a line of text into the HUD, where the page can't see it. Returns the text, or
  // null if the user gives up.
  async askForText(prompt, text) {
    const mode = new Mode();
    const result = new Promise((resolve) => {
      this.onTextEntered = resolve;
      mode.init({
        name: "ask-for-text",
        indicator: false,
        singleton: "ask-for-text",
        exitOnEscape: true,
        exitOnClick: true,
        suppressAllKeyboardEvents: true,
      });
      mode.onExit(() => resolve(null));
    });
    await DomUtils.documentComplete();
    await this.init();
    await this.hudUI.show({ name: "askForText", prompt, text });
    this.tween.fade(1.0, 150);
    const entered = await result;
    globalThis.focus();
    mode.exit();
    return entered;
  },

  textEntered({ text }) {
    this.onTextEntered?.(text);
    this.onTextEntered = null;
  },

  // Passes the HUD text which the user typed into the page before find mode's input had the
  // focus.
  async typeInFindMode(text) {
    await this.findModeShown;
    this.hudUI.postMessage({ name: "typeInFindMode", text });
  },

  findInputFocused() {
    this.findMode?.onInputFocused();
  },

  // The search for the latest text typed into find mode. Finding out which Japanese the text could
  // stand for takes a message to the background page, so a search may finish after the next one
  // starts; only the latest one counts.
  search(data) {
    this.latestSearch = data;
    return this.pendingSearch = (async () => {
      const findMode = this.findMode;
      await MigemoClient.prepare(data.query);
      if (this.latestSearch === data && this.findMode === findMode && findMode.modeIsActive) {
        this.runSearch(data);
      }
    })();
  },

  runSearch(data) {
    // NOTE(mrmr1993): On Firefox, window.find moves the window focus away from the HUD. We use
    // postFindFocus to put it back, so the user can continue typing.
    this.findMode.findInPlace(data.query, {
      "postFindFocus": this.hudUI.iframeElement.contentWindow,
    });

    // Show the number of matches in the HUD UI.
    const matchCount = FindMode.query.parsedQuery.length > 0 ? FindMode.query.matchCount : 0;
    const showMatchText = FindMode.query.rawQuery.length > 0;
    const relatedCount = matchCount - (FindMode.query.directCount ?? matchCount);
    this.hudUI.postMessage({
      name: "updateMatchesCount",
      matchCount: Math.max(0, matchCount - relatedCount),
      relatedCount: Math.max(0, relatedCount),
      showMatchText,
    });
  },

  // Hide the HUD.
  // If :immediate is falsy, then the HUD is faded out smoothly (otherwise it is hidden
  // immediately).
  // If :updateIndicator is truthy, then we also refresh the mode indicator. The only time we don't
  // update the mode indicator, is when hide() is called for the mode indicator itself.
  hide(immediate, updateIndicator) {
    if (immediate == null) {
      immediate = false;
    }
    if (updateIndicator == null) {
      updateIndicator = true;
    }
    if ((this.hudUI != null) && (this.tween != null)) {
      clearTimeout(this._showForDurationTimerId);
      this.tween.stop();
      if (immediate) {
        if (updateIndicator) {
          Mode.setIndicator();
        } else {
          this.hudUI.hide();
        }
      } else {
        this.tween.fade(0, 150, () => this.hide(true, updateIndicator));
      }
    }
  },

  // These parameters describe the reason find mode is exiting, and come from the HUD UI component.
  async hideFindMode({ exitEventIsEnter, exitEventIsEscape }) {
    // Enter can arrive before the search for the last letter typed has finished.
    await this.pendingSearch;
    if (!this.findMode.modeIsActive) {
      return;
    }
    let postExit;
    this.findMode.checkReturnToViewPort();

    // An element won't receive a focus event if the search landed on it while we were in the HUD
    // iframe. To end up with the correct modes active, we create a focus/blur event manually after
    // refocusing this window.
    globalThis.focus();

    const focusNode = DomUtils.getSelectionFocusElement();
    if (document.activeElement != null) {
      document.activeElement.blur();
    }

    if (focusNode && focusNode.focus) {
      focusNode.focus();
    }

    if (exitEventIsEnter) {
      FindMode.handleEnter();
      if (FindMode.query.hasResults) {
        postExit = () => newPostFindMode();
      }
    } else if (exitEventIsEscape) {
      // We don't want FindMode to handle the click events that FindMode.handleEscape can generate,
      // so we wait until the mode is closed before running it.
      postExit = FindMode.handleEscape;
    }

    this.findMode.exit();
    if (postExit) {
      postExit();
    }
  },

  // These commands manage copying and pasting from the clipboard in the HUD frame.
  // NOTE(mrmr1993): We need this to copy and paste on Firefox:
  // * an element can't be focused in the background page, so copying/pasting doesn't work
  // * we don't want to disrupt the focus in the page, in case the page is listening for focus/blur
  // * events.
  // * the HUD shouldn't be active for this frame while any of the copy/paste commands are running.
  // Returns whether the text got into the clipboard.
  async copyToClipboard(text) {
    if (this.copyFromPage(text)) {
      CopyHistory.add(text);
      return true;
    }
    await DomUtils.documentComplete();
    await this.init();
    const copied = await new Promise((resolve) => {
      this.onClipboardResult = resolve;
      // Don't leave the caller waiting if the HUD's frame can't answer.
      setTimeout(() => resolve(false), 1500);
      this.hudUI.postMessage({ name: "copyToClipboard", data: text });
    });
    if (copied) {
      CopyHistory.add(text);
    }
    return copied;
  },

  // Copies without the HUD's frame. That frame can only write to the clipboard while it's visible
  // and has the focus, and it may be hidden at any time by a mode which is exiting.
  copyFromPage(text) {
    let copied = false;
    const onCopy = (event) => {
      event.clipboardData.setData("text/plain", text.replace(/\xa0/g, " "));
      event.preventDefault();
      event.stopImmediatePropagation();
      copied = true;
    };
    globalThis.addEventListener("copy", onCopy, true);
    this.isCopying = true;
    try {
      return Boolean(document.execCommand?.("copy")) && copied;
    } catch {
      return false;
    } finally {
      this.isCopying = false;
      globalThis.removeEventListener("copy", onCopy, true);
    }
  },

  clipboardResult({ copied }) {
    this.onClipboardResult?.(copied);
    this.onClipboardResult = null;
  },

  async pasteFromClipboard(pasteListener) {
    this.pasteListener = pasteListener;
    await DomUtils.documentComplete();
    await this.init();
    this.tween.fade(0, 0);
    this.hudUI.postMessage({ name: "pasteFromClipboard" });
  },

  pasteResponse({ data }) {
    // Hide the HUD frame again.
    this.hudUI.setIframeVisible(false);
    this.unfocusIfFocused();
    this.pasteListener(data);
  },

  // The HUD's frame can't read the clipboard here. The browser always lets the user paste, so this
  // takes the text from that. Any other key gives it up, and does what it usually does.
  pasteBlocked() {
    this.hudUI.setIframeVisible(false);
    this.unfocusIfFocused();
    const mode = new Mode();
    const onPaste = forTrusted((event) => {
      const text = event.clipboardData.getData("text/plain");
      event.preventDefault();
      event.stopImmediatePropagation();
      mode.exit();
      this.pasteListener(text.replace(/\xa0/g, " "));
    });
    mode.init({
      name: "wait-for-paste",
      indicator: false,
      singleton: "wait-for-paste",
      exitOnEscape: true,
      exitOnClick: true,
      keydown: (event) => {
        const isPaste = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "v" ||
          event.shiftKey && event.key === "Insert";
        if (isPaste) {
          return mode.passEventToPage;
        }
        if (!["Control", "Meta", "Shift", "Alt"].includes(event.key)) {
          mode.exit();
        }
        return mode.continueBubbling;
      },
    });
    globalThis.addEventListener("paste", onPaste, true);
    mode.onExit(() => {
      globalThis.removeEventListener("paste", onPaste, true);
      this.hide();
    });
    const key = KeyboardUtils.platform === "Mac" ? "Cmd+V" : "Ctrl+V";
    this.show(I18n.get("paste_pressKey", key));
  },

  unfocusIfFocused() {
    // On Firefox, if an <iframe> disappears when it's focused, then it will keep "focused", which
    // means keyboard events will always be dispatched to the HUD iframe
    if (this.hudUI && this.hudUI.showing) {
      this.hudUI.iframeElement.blur();
      globalThis.focus();
    }
  },

  // Navigator.clipboard is only available in secure contexts. Show a warning when clipboard actions
  // fail on non-HTTPS sites. See #4572.
  async showClipboardUnavailableMessage() {
    await DomUtils.documentComplete();
    await this.init();
    // Since the message is long and surprising, show it for longer to allow more time to reading.
    this.show(I18n.get("copy_needsHttps"), 4000);
  },
};

class Tween {
  constructor(cssSelector, insertionPoint) {
    this.opacity = 0;
    this.intervalId = -1;
    this.styleElement = null;
    this.cssSelector = cssSelector;
    if (insertionPoint == null) {
      insertionPoint = document.documentElement;
    }
    this.styleElement = DomUtils.createElement("style");

    if (!this.styleElement.style) {
      // We're in an XML document, so we shouldn't inject any elements. See the comment in
      // UIComponent.
      Tween.prototype.fade = Tween.prototype.stop = Tween.prototype.updateStyle = function () {};
      return;
    }

    this.styleElement.type = "text/css";
    this.styleElement.innerHTML = "";
    insertionPoint.appendChild(this.styleElement);
  }

  fade(toAlpha, duration, onComplete) {
    clearInterval(this.intervalId);
    const startTime = (new Date()).getTime();
    const fromAlpha = this.opacity;
    const alphaStep = toAlpha - fromAlpha;

    const performStep = () => {
      const elapsed = (new Date()).getTime() - startTime;
      if (elapsed >= duration) {
        clearInterval(this.intervalId);
        this.updateStyle(toAlpha);
        if (onComplete) {
          onComplete();
        }
      } else {
        const value = ((elapsed / duration) * alphaStep) + fromAlpha;
        this.updateStyle(value);
      }
    };

    this.updateStyle(this.opacity);
    this.intervalId = setInterval(performStep, 50);
  }

  stop() {
    clearInterval(this.intervalId);
  }

  updateStyle(opacity) {
    this.opacity = opacity;
    this.styleElement.innerHTML = `\
${this.cssSelector} {
  opacity: ${this.opacity};
}\
`;
  }
}

globalThis.HUD = HUD;
