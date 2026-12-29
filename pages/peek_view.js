// Shows a page inside one of the extension's own pages: the page itself in a frame, or, if its site
// doesn't allow that, its text and pictures.
import "../lib/markdown.js";
import "../lib/html_text.js";

// Narrower than this, many sites show the page for phones.
const pageWidth = 1024;
// How long to wait for the page's content script once the page has loaded.
const maxAnswerTime = 1500;
const maxLoadTime = 10000;

export class PeekView {
  // container: what to show the page in.
  // options.keepFocus: a function which puts the focus back to where the user types.
  // options.onEscape: called when the user presses Escape after clicking on the page.
  // options.withoutText: whether to show only a picture from the page if it can't be in a frame.
  constructor(container, { keepFocus, onEscape, withoutText = false }) {
    this.container = container;
    this.keepFocus = keepFocus;
    this.onEscape = onEscape;
    this.withoutText = withoutText;
    this.request = null;
    chrome.runtime.onMessage?.addListener((message, sender) => this.onMessage(message, sender));
    // A page can take the focus by itself while it loads. If the mouse is on it, the user clicked.
    globalThis.addEventListener?.("blur", () => {
      const { frame, isMouseOver } = this.request ?? {};
      if (frame && !isMouseOver) {
        setTimeout(() => this.keepFocus(), 0);
      }
    });
    globalThis.addEventListener?.("resize", () => this.fitFrame());
  }

  isActive() {
    return this.request != null;
  }

  clear() {
    clearTimeout(this.request?.timerId);
    this.request = null;
    this.container.classList.remove("has-frame");
    this.container.replaceChildren();
  }

  // asText: whether to show only the text and pictures.
  async show(url, asText = !Settings.get("embedPages")) {
    this.clear();
    const request = this.request = { url, asText };
    this.setNote(I18n.get("peek_loading"));
    const answer = await chrome.runtime.sendMessage({ handler: "peek", url, asText })
      .catch(() => null) ?? { error: "failed" };
    if (this.request !== request) {
      return;
    }
    request.tabId = answer.tabId;
    if (answer.error) {
      this.setNote(PeekView.getErrorMessage(answer.error));
    } else if (answer.canEmbed) {
      this.showFrame(request, answer.url);
    } else {
      this.showText(answer);
    }
  }

  // Changes between the page itself and its text.
  toggle() {
    if (this.request) {
      return this.show(this.request.url, !this.request.asText);
    }
  }

  // amount: pixels, a part of the height such as "0.5", or "top" or "bottom".
  scroll(amount) {
    const { frame, frameId } = this.request ?? {};
    if (!frame) {
      const { clientHeight, scrollHeight } = this.container;
      const top = { top: -scrollHeight, bottom: scrollHeight }[amount] ??
        (typeof amount === "string" ? Number(amount) * clientHeight : amount);
      this.container.scrollBy({ top, behavior: "instant" });
    } else if (frameId != null) {
      chrome.runtime.sendMessage({ handler: "scrollPeekedPage", frameId, amount });
    }
  }

  setNote(text) {
    this.container.replaceChildren(this.create("div", "peek-note", text));
  }

  create(name, className, text = "") {
    const element = document.createElement(name);
    element.className = className;
    element.textContent = text;
    return element;
  }

  static getErrorMessage(error) {
    if (error === "type") {
      return I18n.get("peek_notPage");
    }
    return error === "action" ? I18n.get("peek_action") : I18n.get("peek_failed");
  }

  showFrame(request, url) {
    const frame = request.frame = document.createElement("iframe");
    // The page can't take the whole tab over, open dialogs or start downloads.
    frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-popups");
    frame.referrerPolicy = "no-referrer";
    frame.src = url;
    frame.addEventListener("mouseenter", () => request.isMouseOver = true);
    frame.addEventListener("mouseleave", () => request.isMouseOver = false);
    frame.addEventListener("load", () => {
      if (request.frameId == null) {
        clearTimeout(request.timerId);
        request.timerId = setTimeout(() => this.giveUpFrame(request), maxAnswerTime);
      }
    });
    request.timerId = setTimeout(() => this.giveUpFrame(request), maxLoadTime);
    this.container.classList.add("has-frame");
    this.container.replaceChildren(frame, this.create("div", "peek-note", I18n.get("peek_loading")));
    this.fitFrame();
  }

  // Shows the whole width of the page, even if there isn't much room.
  fitFrame() {
    const { frame } = this.request ?? {};
    if (!frame) {
      return;
    }
    const { clientWidth, clientHeight } = this.container;
    const scale = Math.min(1, (clientWidth || pageWidth) / pageWidth);
    frame.style.width = `${(clientWidth || pageWidth) / scale}px`;
    frame.style.height = `${clientHeight / scale}px`;
    frame.style.transform = `scale(${scale})`;
  }

  // Our content script runs in the page if it's there, but not in Chrome's message that the site
  // doesn't allow this.
  giveUpFrame(request) {
    if (this.request === request && request.frameId == null) {
      this.show(request.url, true);
    }
  }

  onMessage({ handler }, sender) {
    const { request } = this;
    if (!request?.frame || sender.tab?.id !== request.tabId) {
      return;
    }
    if (handler === "peekedPageIsReady") {
      clearTimeout(request.timerId);
      request.frameId = sender.frameId;
      this.container.querySelector(".peek-note")?.remove();
    } else if (handler === "peekedPageEscape") {
      this.onEscape();
    }
  }

  showText({ html, url }) {
    const { title, blocks, cover } = HtmlText.parse(html, url);
    if (this.withoutText) {
      this.showPicture(title, cover ?? blocks.find(({ type }) => type === "image")?.src);
      return;
    }
    if (blocks.length === 0) {
      this.setNote(I18n.get("peek_noText"));
      return;
    }
    const elements = blocks.map(({ type, text, src }) =>
      type === "image" ? this.createImage(src, text) : this.create("div", `peek-${type}`, text)
    );
    this.container.replaceChildren(this.create("div", "peek-title", title), ...elements);
    this.container.scrollTop = 0;
  }

  createImage(src, text = "") {
    const image = this.create("img", "peek-image");
    image.alt = text;
    image.loading = "lazy";
    image.referrerPolicy = "no-referrer";
    image.addEventListener("error", () => image.remove());
    image.src = src;
    return image;
  }

  // src: the picture which the site itself chose for the page, or the first one in it, if any.
  showPicture(title, src) {
    this.container.replaceChildren(
      this.create("div", "peek-title", title),
      ...(src ? [this.createImage(src)] : []),
      this.create("div", "peek-note", I18n.get("peek_onlyPicture")),
    );
    this.container.scrollTop = 0;
  }
}
