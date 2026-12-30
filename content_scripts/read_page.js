// Notices when the user has read a page, and sends its text to the background page to keep, if the
// user has turned that on. See background_scripts/read_pages.js.
const ReadPage = {
  secondsToRead: 15,
  interval: 3,
  enabled: false,
  url: null,
  seconds: 0,
  savedUrl: null,

  async init() {
    if (!DomUtils.isTopFrame() || chrome.extension.inIncognitoContext) {
      return;
    }
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes.rememberPages) {
        this.setEnabled(changes.rememberPages.newValue);
      }
    });
    this.setEnabled((await chrome.storage.local.get("rememberPages")).rememberPages);
  },

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    clearInterval(this.timerId);
    if (this.enabled) {
      this.timerId = setInterval(() => this.tick(), this.interval * 1000);
    }
  },

  shouldKeep() {
    return /^https?:$/.test(location.protocol) && isEnabledForUrl &&
      !document.querySelector("input[type=password]");
  },

  // Counts only the time while the page is in view and has the focus. Sites which change the URL
  // without loading a page start again from zero.
  tick() {
    // The extension was reloaded, so this copy of the script can't do anything any more.
    if (chrome.runtime?.id == null) {
      clearInterval(this.timerId);
      return;
    }
    const url = location.href.replace(/#.*$/, "");
    if (url !== this.url) {
      this.url = url;
      this.seconds = 0;
    }
    if (document.visibilityState !== "visible" || !document.hasFocus() || url === this.savedUrl) {
      return;
    }
    this.seconds += this.interval;
    if (this.seconds < this.secondsToRead) {
      return;
    }
    this.savedUrl = url;
    if (!this.shouldKeep()) {
      return;
    }
    const text = PageText.read();
    if (text.length >= 200) {
      chrome.runtime.sendMessage({
        handler: "savePage",
        page: { url, title: document.title, text },
      }).catch(() => {});
    }
  },
};

globalThis.ReadPage = ReadPage;
if (globalThis.window != null && !globalThis.isUnitTests) {
  ReadPage.init();
}
