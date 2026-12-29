// Shows which section the user is reading at the top of the window, once its heading has scrolled out
// of sight: the heading, and the ones above it.
const CurrentSection = {
  // How long to wait after the page scrolls, so that this doesn't slow scrolling down.
  delay: 100,
  // How long the list of headings is used for, since pages change.
  maxAge: 2000,
  // With fewer headings than this, the page has no sections to get lost in.
  minHeadings: 3,
  headings: [],
  time: -Infinity,
  timerId: null,
  element: null,
  // Whether the user has hidden it with `zc`, on every page.
  isHidden: true,
  key: "currentSectionHidden",

  async init() {
    if (!DomUtils.isTopFrame()) {
      return;
    }
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes[this.key]) {
        this.isHidden = Boolean(changes[this.key].newValue);
        this.update();
      }
    });
    const updateLater = () => {
      this.timerId ??= setTimeout(() => {
        this.timerId = null;
        this.update();
      }, this.delay);
    };
    // Parts of the page can scroll too, and their events don't bubble.
    globalThis.addEventListener("scroll", updateLater, { capture: true, passive: true });
    globalThis.addEventListener("resize", updateLater, { passive: true });
    await Settings.onLoaded();
    this.isHidden = Boolean((await chrome.storage.local.get(this.key))[this.key]);
    updateLater();
  },

  async toggle() {
    if (!Settings.get("currentSection")) {
      return;
    }
    this.isHidden = !this.isHidden;
    this.update();
    HUD.show(this.isHidden ? I18n.get("section_hidden") : I18n.get("section_shown"), 2500);
    await chrome.storage.local.set({ [this.key]: this.isHidden });
  },

  update() {
    const isOn = !this.isHidden && isEnabledForUrl && Settings.get("currentSection");
    const section = isOn ? this.find() : null;
    if (section) {
      this.show(section);
    } else {
      this.hide();
    }
  },

  // Returns { path, top, left }, or null if the user isn't below any heading.
  find() {
    if (
      performance.now() - this.time > this.maxAge ||
      this.headings.some(({ element }) => !element.isConnected)
    ) {
      this.headings = this.collect();
      this.time = performance.now();
    }
    if (this.headings.length < this.minHeadings) {
      return null;
    }
    const scroller = Headings.getScroller(this.headings[0].element);
    let top = scroller === globalThis ? 0 : Math.max(0, scroller.getBoundingClientRect().top);
    let path = this.getPath(top);
    // The site's own bars hide a part of the page. There may be a few, one below the other.
    for (let i = 0; i < 3 && path.length > 0; i++) {
      const { element } = path.at(-1);
      const x = this.getLeft(element) + 40;
      const bar = Headings.findBar(document.elementFromPoint?.(x, top + 1), element);
      if (!bar) {
        break;
      }
      top = Math.max(top + 1, bar.getBoundingClientRect().bottom);
      path = this.getPath(top);
    }
    return path.length > 0 && top < globalThis.innerHeight / 2
      ? { path: path.map(({ text }) => text), top, left: this.getLeft(path.at(-1).element) }
      : null;
  },

  getLeft(element) {
    const { left } = element.getBoundingClientRect();
    return Math.min(Math.max(left, 8), globalThis.innerWidth / 2);
  },

  // The headings of the section which is at `top`, from the outermost one. The ones which can still
  // be seen aren't in it.
  getPath(top) {
    const path = [];
    for (const heading of this.headings) {
      if (heading.element.getBoundingClientRect().bottom > top) {
        break;
      }
      while (path.length > 0 && path.at(-1).level >= heading.level) {
        path.pop();
      }
      path.push(heading);
    }
    return path;
  },

  // Returns [{ element, text, level }], for the headings of the page's main text only.
  collect() {
    const stuck = new Map();
    const isStuck = (element) => {
      if (!element) {
        return false;
      }
      if (!stuck.has(element)) {
        const { position } = getComputedStyle(element);
        stuck.set(
          element,
          position === "fixed" || position === "sticky" || isStuck(element.parentElement),
        );
      }
      return stuck.get(element);
    };
    const outside = "aside, nav, footer, dialog, [role=complementary], [role=navigation], " +
      "[role=contentinfo], [role=dialog], [role=banner]";
    // The site's own header, rather than that of an article.
    const isInHeader = (element) =>
      element.closest("header") != null && !element.closest("main, article");
    return Headings.find().filter(({ element, text }) =>
      !element.closest(outside) && !isInHeader(element) && !this.isLinkToAnotherPage(element, text) && !isStuck(element)
    );
  },

  // The titles in a list of articles or search results aren't sections.
  isLinkToAnotherPage(element, text) {
    const link = element.closest("a[href]") ??
      Array.from(element.querySelectorAll("a[href]")).find((a) =>
        Headings.getText(a) === text
      );
    return link != null &&
      (link.origin !== location.origin || link.pathname !== location.pathname ||
        link.search !== location.search);
  },

  show({ path, top, left }) {
    if (!this.element) {
      this.element = DomUtils.createElement("div");
      this.element.className = "vimium-reset vimium-current-section";
    }
    // The page may have removed it.
    if (!this.element.isConnected) {
      document.documentElement.append(this.element);
    }
    this.element.style.top = `${Math.round(top)}px`;
    this.element.style.left = `${Math.round(left)}px`;
    if (this.path === JSON.stringify(path)) {
      return;
    }
    this.path = JSON.stringify(path);
    this.element.replaceChildren(...path.map((text) => {
      const element = DomUtils.createElement("div");
      element.className = "vimium-reset vimium-current-section-heading";
      element.textContent = text;
      return element;
    }));
  },

  hide() {
    if (this.element) {
      DomUtils.removeElement(this.element);
      this.element = null;
      this.path = null;
    }
  },
};

globalThis.CurrentSection = CurrentSection;
