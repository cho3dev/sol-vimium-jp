// Keeps what the user copies, with Vimium's commands or with the browser, for `gy` to list. The
// background page holds it. See background_scripts/copy_history.js.
const CopyHistory = {
  // What was listed last: [{ id, text, title, time }].
  listed: [],

  init() {
    for (const type of ["copy", "cut"]) {
      globalThis.addEventListener(type, forTrusted((event) => this.onCopy(event)), true);
    }
  },

  add(text) {
    // Text from incognito windows shouldn't turn up in other ones.
    if (
      Settings.isLoaded() && Settings.get("copyHistory") &&
      !chrome.extension.inIncognitoContext && text.trim() !== ""
    ) {
      try {
        chrome.runtime.sendMessage({ handler: "addCopiedText", text })?.catch?.(() => {});
      } catch {
        // The extension was reloaded.
      }
    }
  },

  // The user has copied something with the browser, such as with Ctrl+C.
  onCopy(event) {
    if (
      HUD.isCopying || !isEnabledForUrl || !Settings.isLoaded() ||
      !Settings.get("copyHistoryFromPages")
    ) {
      return;
    }
    const element = event.composedPath()[0];
    if (this.isSecret(element)) {
      return;
    }
    let text = this.getSelectedText(element);
    // The page can put something else on the clipboard. That can be read only during the event.
    const onPageDone = () => {
      if (event.defaultPrevented) {
        text = event.clipboardData?.getData("text/plain") ?? "";
      }
    };
    globalThis.addEventListener(event.type, onPageDone, { once: true });
    setTimeout(() => {
      globalThis.removeEventListener(event.type, onPageDone);
      this.add(text);
    }, 0);
  },

  isSecret(element) {
    return element.type === "password" ||
      /password|one-time-code|\bcc-/.test(element.getAttribute?.("autocomplete") ?? "");
  },

  getSelectedText(element) {
    if (typeof element.selectionStart === "number") {
      return element.value.slice(element.selectionStart, element.selectionEnd);
    }
    return globalThis.getSelection().toString();
  },

  // Returns the texts for the Vomnibar, newest first.
  async collect() {
    this.listed = await chrome.runtime.sendMessage({ handler: "getCopiedTexts" }) ?? [];
    return this.listed;
  },

  async copyAgain(id) {
    const text = this.listed.find((copy) => copy.id === id)?.text;
    if (text == null) {
      return;
    }
    const copying = HUD.copyToClipboard(text);
    const start = text.replace(/\s+/g, " ").trim();
    const message = start.length > 15 ? start.slice(0, 12) + "..." : start;
    HUD.show(I18n.count("copied_text", text.length, message), 2500);
    if (!await copying) {
      HUD.show(I18n.get("markdown_failed"), 2500);
    }
  },
};

globalThis.CopyHistory = CopyHistory;
