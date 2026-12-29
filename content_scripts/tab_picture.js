// Has the background page take a small picture of this tab while the user is looking at it, for the
// list of tabs. See background_scripts/tab_pictures.js.
const TabPicture = {
  // How long the page has to stay as it is first.
  delay: 1200,
  minInterval: 10000,
  lastTime: -Infinity,
  timerId: null,

  init() {
    if (!DomUtils.isTopFrame() || chrome.extension.inIncognitoContext) {
      return;
    }
    const takeLater = () => this.schedule(this.delay);
    document.addEventListener("visibilitychange", takeLater);
    globalThis.addEventListener("load", takeLater);
    globalThis.addEventListener("scroll", takeLater, { capture: true, passive: true });
    takeLater();
  },

  schedule(delay) {
    clearTimeout(this.timerId);
    this.timerId = setTimeout(() => this.take(), delay);
  },

  canTake() {
    const isCovered = Vomnibar.vomnibarUI?.showing || PeekWindow.ui?.showing ||
      Translation.ui?.showing;
    return document.visibilityState === "visible" && isEnabledForUrl && Settings.isLoaded() &&
      Settings.get("tabPictures") && !isCovered;
  },

  take() {
    if (!this.canTake()) {
      return;
    }
    const now = performance.now();
    const wait = this.lastTime + this.minInterval - now;
    if (wait > 0) {
      this.schedule(wait);
      return;
    }
    this.lastTime = now;
    try {
      chrome.runtime.sendMessage({ handler: "takeTabPicture" })?.catch?.(() => {});
    } catch {
      // The extension was reloaded.
    }
  },
};

globalThis.TabPicture = TabPicture;
