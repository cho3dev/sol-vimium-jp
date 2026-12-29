// A window over the page with the page which a link goes to. The extension's own page shows it (see
// pages/peek_page.js), so the page the user is on can't read it.
const PeekWindow = {
  ui: null,

  open(url) {
    if (!DomUtils.isTopFrame()) {
      // There may be little room in this frame.
      chrome.runtime.sendMessage({
        handler: "sendMessageToFrames",
        frameId: 0,
        message: { handler: "openPeekWindow", url },
      });
      return;
    }
    if (!this.ui) {
      this.ui = new UIComponent();
      this.ui.load("pages/peek_page.html", "vimium-peek-frame", ({ data }) => this.onMessage(data));
    }
    return this.ui.show({ name: "show", url }, { focus: true });
  },

  onMessage({ name, url, newTab }) {
    if (name === "openPeeked") {
      chrome.runtime.sendMessage({
        handler: newTab ? "openUrlInNewTab" : "openUrlInCurrentTab",
        url,
      });
    }
  },
};

// What this frame does when it holds a page which the user is only looking into.
const PeekedPage = {
  init() {
    const { ancestorOrigins } = location;
    const isPeeked = !DomUtils.isTopFrame() &&
      `${ancestorOrigins?.[0]}/` === chrome.runtime.getURL("");
    if (isPeeked) {
      chrome.runtime.sendMessage({ handler: "peekedPageIsReady" }).catch(() => {});
      globalThis.addEventListener("keydown", forTrusted((event) => {
        if (KeyboardUtils.isEscape(event) && !DomUtils.isEditable(event.target)) {
          chrome.runtime.sendMessage({ handler: "peekedPageEscape" }).catch(() => {});
        }
      }), true);
    }
  },

  // amount: see PeekView.scroll.
  scroll(amount) {
    if (amount === "top" || amount === "bottom") {
      Scroller.scrollTo("y", amount === "top" ? 0 : "max");
    } else if (typeof amount === "string") {
      Scroller.scrollBy("y", "viewSize", Number(amount));
    } else {
      Scroller.scrollBy("y", amount, 1, false);
    }
  },
};

globalThis.PeekWindow = PeekWindow;
globalThis.PeekedPage = PeekedPage;
