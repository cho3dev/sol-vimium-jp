// Moves the page along with the selection in the lists of `gl` and `go`, and brings it back if the
// user closes the list without choosing anything.
const ListPreview = {
  completers: ["headings", "sentences"],
  highlightName: "vimium-preview",
  // How far down the window the text goes, so that some of the text before it can be read too. The
  // list covers the lower part of the window.
  textTop: 0.2,
  listTop: 0.55,
  isActive: false,
  // Where everything which has been scrolled was: element -> [left, top].
  positions: new Map(),
  // What's shown: { range, element }, or null.
  target: null,

  isUsedFor(completer) {
    return Settings.get("movePageWithList") && this.completers.includes(completer);
  },

  onMessage({ name, completer, index }) {
    if (name === "preview") {
      this.show(completer, index);
    } else if (name === "restorePreview") {
      this.restore();
    } else if (name === "cancelPreview") {
      this.restore();
      this.end();
    } else if (name === "endPreview") {
      this.end();
    }
  },

  show(completer, index) {
    const target = completer === "headings"
      ? this.getHeading(Headings.elements[index])
      : this.getSentence(Sentences.places[index]);
    if (target) {
      if (!this.isActive) {
        this.isActive = true;
        this.positions.clear();
        this.positions.set(globalThis, [globalThis.scrollX, globalThis.scrollY]);
      }
      this.target = target;
      this.scrollToTarget();
      CSS.highlights.set(this.highlightName, new Highlight(target.range));
    }
  },

  getHeading(element) {
    if (!element?.isConnected) {
      return null;
    }
    const range = document.createRange();
    range.selectNodeContents(element);
    return { range, element };
  },

  getSentence(place) {
    const range = place && Sentences.createRange(place);
    return range ? { range, element: range.startContainer.parentElement } : null;
  },

  scrollToTarget() {
    const { range, element } = this.target;
    for (let parent = element; parent; parent = parent.parentElement) {
      if (!this.positions.has(parent) && parent.scrollHeight > parent.clientHeight) {
        this.positions.set(parent, [parent.scrollLeft, parent.scrollTop]);
      }
    }
    revealMatch(range, element);
    const scroller = Headings.getScroller(element);
    const paneTop = scroller === globalThis ? 0 : Math.max(0, scroller.getBoundingClientRect().top);
    const wantedTop = paneTop + (globalThis.innerHeight - paneTop) * this.textTop;
    scroller.scrollBy({
      top: range.getBoundingClientRect().top - wantedTop,
      behavior: "instant",
    });
    // Near the end of the page the text can't go that far up, so the list has to make room.
    const { bottom } = range.getBoundingClientRect();
    Vomnibar.vomnibarUI?.iframeElement?.classList.toggle(
      "vimium-floating-list-at-top",
      bottom > globalThis.innerHeight * this.listTop,
    );
  },

  restore() {
    if (!this.isActive) {
      return;
    }
    for (const [element, [left, top]] of this.positions) {
      element.scrollTo({ left, top, behavior: "instant" });
    }
    this.clearHighlight();
    this.target = null;
  },

  end() {
    this.clearHighlight();
    this.isActive = false;
    this.target = null;
  },

  clearHighlight() {
    CSS.highlights.delete(this.highlightName);
  },

  // The user has chosen what's shown. The page stays there, and `` goes back to where it was before
  // the list was opened. Returns false if the page hasn't moved along with the list.
  finish() {
    const { target } = this;
    if (!target) {
      this.end();
      return false;
    }
    this.restore();
    Marks.setPreviousPosition();
    this.target = target;
    this.scrollToTarget();
    this.end();
    return true;
  },
};

globalThis.ListPreview = ListPreview;
