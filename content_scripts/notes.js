// Shows the user's notes next to the paragraphs they were put on, and lets the user write them. The
// background page keeps them. See background_scripts/notes.js.
const Notes = {
  width: 200,
  // How alike the start of a paragraph has to be, if the page has changed since then.
  minLikeness: 0.6,
  // How often to look again while the page changes.
  delay: 700,
  notes: [],
  // [{ note, run, element }]
  placed: [],
  host: null,
  loadId: 0,

  init() {
    if (!DomUtils.isTopFrame()) {
      return;
    }
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes.notes) {
        this.load();
      }
    });
    globalThis.addEventListener("resize", () => this.position(), { passive: true });
    // The notes move along with the page, but not with a part of it which scrolls.
    globalThis.addEventListener("scroll", (event) => {
      if (event.target !== document) {
        this.position();
      }
    }, { capture: true, passive: true });
    DomUtils.documentReady().then(() => this.load());
  },

  isOn() {
    return DomUtils.isTopFrame() && isEnabledForUrl && Settings.get("notes");
  },

  // Gets the notes of this page again, such as when its address changes.
  async load() {
    const id = ++this.loadId;
    await Settings.onLoaded();
    const { notes, idToShow } = this.isOn()
      ? await chrome.runtime.sendMessage({ handler: "getNotes", url: location.href })
        .catch(() => null) ?? {}
      : {};
    if (id !== this.loadId) {
      return;
    }
    this.notes = notes ?? [];
    this.idToShow = idToShow ?? null;
    this.place();
    this.observe();
  },

  // Many pages add their text only after they've loaded.
  observe() {
    if (this.notes.length === 0) {
      this.observer?.disconnect();
      this.observer = null;
      return;
    }
    if (this.observer) {
      return;
    }
    this.observer = new MutationObserver(() => {
      this.timerId ??= setTimeout(() => {
        this.timerId = null;
        const isLost = ({ run }) => run.pieces.some(({ node }) => !node.isConnected);
        if (this.placed.length < this.notes.length || this.placed.some(isLost)) {
          this.place();
        } else {
          this.position();
        }
      }, this.delay);
    });
    this.observer.observe(document.body, { childList: true, subtree: true, attributes: true });
  },

  place() {
    const runs = this.notes.length > 0 ? PageText.runs() : [];
    this.placed = this.notes.flatMap((note) => {
      const run = this.findRun(note, runs);
      return run ? [{ note, run }] : [];
    });
    this.draw();
    const toShow = this.placed.find(({ note }) => note.id === this.idToShow);
    if (toShow) {
      this.idToShow = null;
      this.show(toShow);
    }
  },

  getQuote(run) {
    return run.text.trim().slice(0, 200);
  },

  // Returns the paragraph which the note was put on, or null.
  findRun({ quote, occurrence }, runs) {
    const same = runs.filter((run) => this.getQuote(run) === quote);
    if (same.length > 0) {
      return same[Math.min(occurrence, same.length - 1)];
    }
    let best = null;
    let bestLikeness = this.minLikeness;
    const pairs = this.getPairs(quote);
    // Short texts are alike by chance.
    for (const run of pairs.size >= 8 ? runs : []) {
      const others = this.getPairs(this.getQuote(run));
      const shared = [...pairs].filter((pair) => others.has(pair)).length;
      const likeness = 2 * shared / (pairs.size + others.size);
      if (likeness > bestLikeness) {
        best = run;
        bestLikeness = likeness;
      }
    }
    return best;
  },

  getPairs(text) {
    return new Set(Array.from(text.slice(1), (_, i) => text.slice(i, i + 2)));
  },

  draw() {
    if (this.placed.length === 0) {
      this.host?.remove();
      this.host = null;
      return;
    }
    if (!this.host?.isConnected) {
      // The page can't see what's in a closed shadow tree.
      this.host = DomUtils.createElement("div");
      this.host.className = "vimium-reset vimium-notes";
      const root = this.host.attachShadow({ mode: "closed" });
      const style = DomUtils.createElement("style");
      this.list = DomUtils.createElement("div");
      this.list.hidden = true;
      root.append(style, this.list);
      const { list } = this;
      chrome.storage.session.get("vimiumCSSInChromeStorage").then((items) => {
        style.textContent = items.vimiumCSSInChromeStorage;
        list.hidden = false;
      });
      document.documentElement.append(this.host);
    }
    this.list.replaceChildren();
    for (const place of this.placed) {
      place.mark = DomUtils.createElement("div");
      place.mark.className = "vimium-reset vimium-note-mark";
      place.element = DomUtils.createElement("div");
      place.element.className = "vimium-reset vimium-note";
      place.element.textContent = place.note.text;
      this.list.append(place.mark, place.element);
    }
    this.position();
  },

  position() {
    if (this.placed.length === 0) {
      return;
    }
    const { top, left } = DomUtils.getViewportTopLeft();
    const width = document.documentElement.clientWidth || globalThis.innerWidth;
    for (const { run, element, mark } of this.placed) {
      const rect = this.getRange(run)?.getBoundingClientRect();
      const isShown = rect != null && rect.height > 0 && this.isInPane(run, rect);
      element.style.display = mark.style.display = isShown ? "block" : "none";
      if (!isShown) {
        continue;
      }
      const hasRoom = rect.right + 12 + this.width <= width;
      const x = hasRoom ? rect.right + 12 : Math.max(0, rect.right - this.width);
      const y = hasRoom ? rect.top : rect.top - element.offsetHeight - 2;
      element.style.left = `${x + left}px`;
      element.style.top = `${Math.max(0, y + top)}px`;
      mark.style.left = `${Math.max(0, rect.left + left - 8)}px`;
      mark.style.top = `${rect.top + top}px`;
      mark.style.height = `${rect.height}px`;
    }
  },

  // Whether the paragraph is in sight, if it's in a part of the page which scrolls.
  isInPane(run, rect) {
    const scroller = Headings.getScroller(run.pieces[0].node.parentElement);
    if (scroller === globalThis) {
      return true;
    }
    const pane = scroller.getBoundingClientRect();
    return rect.top < pane.bottom && rect.bottom > pane.top;
  },

  getRange(run) {
    return Sentences.createRange({ run, start: 0, end: run.text.length });
  },

  // Goes to the paragraph of a note.
  show({ run }) {
    const range = this.getRange(run);
    if (range) {
      Marks.setPreviousPosition();
      revealMatch(range, run.pieces[0].node.parentElement);
      this.position();
      Headings.flash(range);
    }
  },

  showById(id) {
    const place = this.placed.find(({ note }) => note.id === id);
    if (place) {
      this.show(place);
    } else {
      HUD.show(I18n.get("notes_lost"), 3000);
    }
  },

  // Asks for a note for the paragraph which `node` is in, or for the first one in it.
  async write(node) {
    if (!DomUtils.isTopFrame()) {
      HUD.show(I18n.get("notes_notInFrame"), 3000);
      return;
    }
    if (chrome.extension.inIncognitoContext) {
      HUD.show(I18n.get("notes_notInIncognito"), 3000);
      return;
    }
    const runs = PageText.runs();
    const run = runs.find(({ pieces }) =>
      pieces.some((piece) => piece.node === node || node.contains(piece.node))
    );
    if (!run) {
      HUD.show(I18n.get("notes_noText"), 2000);
      return;
    }
    const quote = this.getQuote(run);
    const isHere = ({ run: other }) => other.pieces[0].node === run.pieces[0].node;
    const old = this.placed.find(isHere)?.note;
    // While the user writes, the page may go on to another address.
    const url = location.href;
    const title = document.title;
    const text = await HUD.askForText(I18n.get("notes_prompt"), old?.text ?? "");
    if (text == null || text.trim() === (old?.text ?? "")) {
      return;
    }
    const occurrence = runs.slice(0, runs.indexOf(run))
      .filter((other) => this.getQuote(other) === quote).length;
    const note = { id: old?.id, url, title, text, quote, occurrence };
    await chrome.runtime.sendMessage({ handler: "saveNote", note });
    HUD.show(text.trim() ? I18n.get("notes_saved") : I18n.get("notes_removed"), 2000);
  },
};

globalThis.Notes = Notes;
