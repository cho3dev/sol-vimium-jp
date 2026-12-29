// A window over the page with the text of the page which a link goes to. It's in a closed shadow
// tree, so that the page the user is on can't read what the other site answered.
class PeekWindow extends Mode {
  init(url) {
    this.url = url;
    this.createElement();
    this.setMessage(I18n.get("peek_loading"));
    super.init({
      name: "peek",
      indicator: false,
      singleton: "peek",
      exitOnEscape: true,
      exitOnClick: true,
      suppressAllKeyboardEvents: true,
      keydown: (event) => this.onKey(KeyboardUtils.getKeyCharString(event)),
    });
    this.onExit(() => this.host.remove());
    return this.load();
  }

  onKey(key) {
    const step = Settings.get("scrollStepSize");
    const half = this.body.clientHeight / 2;
    const scroll = (top) => this.body.scrollBy({ top, behavior: "instant" });
    const actions = {
      "j": () => scroll(step),
      "k": () => scroll(-step),
      "<down>": () => scroll(step),
      "<up>": () => scroll(-step),
      "d": () => scroll(half),
      "u": () => scroll(-half),
      "g": () => scroll(-this.body.scrollHeight),
      "G": () => scroll(this.body.scrollHeight),
      "q": () => this.exit(),
      "<enter>": () => this.open("openUrlInCurrentTab"),
      "t": () => this.open("openUrlInNewTab"),
    };
    actions[key]?.();
  }

  open(handler) {
    this.exit();
    chrome.runtime.sendMessage({ handler, url: this.url });
  }

  createElement() {
    const create = (name) => {
      const element = DomUtils.createElement("div");
      element.className = `vimium-reset vimium-${name}`;
      return element;
    };
    this.create = create;
    this.element = create("peek");
    this.title = create("peek-title");
    this.address = create("peek-address");
    this.address.textContent = this.url;
    this.body = create("peek-body");
    const keys = create("peek-keys");
    keys.textContent = I18n.get("peek_keys");
    this.element.append(this.title, this.address, this.body, keys);
    this.host = DomUtils.createElement("div");
    this.host.className = "vimium-reset vimium-peek-host";
    this.root = this.host.attachShadow({ mode: "closed" });
    const style = DomUtils.createElement("style");
    this.root.append(style, this.element);
    chrome.storage.session.get("vimiumCSSInChromeStorage").then((items) => {
      style.textContent = items.vimiumCSSInChromeStorage;
    });
    document.documentElement.append(this.host);
    // Without this, a dialog on the page may cover the window.
    if (this.element.showPopover) {
      this.element.popover = "manual";
      this.element.showPopover();
    }
  }

  static getErrorMessage(error) {
    if (error === "type") {
      return I18n.get("peek_notPage");
    }
    return error === "action" ? I18n.get("peek_action") : I18n.get("peek_failed");
  }

  setMessage(text) {
    this.body.textContent = text;
  }

  async load() {
    const { html, error } = await chrome.runtime.sendMessage({ handler: "peek", url: this.url })
      .catch(() => null) ?? { error: "failed" };
    if (!this.modeIsActive) {
      return;
    }
    if (error) {
      this.setMessage(PeekWindow.getErrorMessage(error));
      return;
    }
    const { title, paragraphs } = HtmlText.parse(html);
    this.title.textContent = title;
    if (paragraphs.length === 0) {
      this.setMessage(I18n.get("peek_noText"));
      return;
    }
    this.body.replaceChildren(...paragraphs.map(({ text, isHeading }) => {
      const element = this.create(isHeading ? "peek-heading" : "peek-paragraph");
      element.textContent = text;
      return element;
    }));
  }
}

globalThis.PeekWindow = PeekWindow;
