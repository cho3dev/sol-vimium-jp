// The sentences of the page, for listing the ones which match a query in the Vomnibar.
const Sentences = {
  // Where each sentence listed last is: { run, start, end }. See getTextRuns().
  places: [],

  // Returns [{ text, heading, isLink }], in the order of the page. `heading` is the one above the
  // sentence.
  collect() {
    const sentences = [];
    this.places = [];
    const segmenter = new Intl.Segmenter(undefined, { granularity: "sentence" });
    const nextHeading = this.headingWalker();
    for (const run of getTextRuns()) {
      if (run.text.trim() === "") {
        continue;
      }
      const heading = nextHeading(run.pieces[0].node);
      for (const { text: sentence, index } of this.split(segmenter, run.text)) {
        const text = sentence.trim();
        // Leave out what has no letters, such as a line of dashes.
        if (!/[\p{L}\p{N}]/u.test(text)) {
          continue;
        }
        const start = index + sentence.indexOf(text);
        const place = { run, start, end: start + text.length };
        const isLink = ChosenLink.ofSentence(place) != null;
        sentences.push({ text, heading: heading === text ? "" : heading, isLink });
        this.places.push(place);
      }
    }
    return sentences;
  },

  // Returns [{ text, index }]. The browser leaves the opening bracket of a quotation at the end of
  // the sentence before it, so this moves it to its own sentence.
  split(segmenter, text) {
    const starts = Array.from(segmenter.segment(text), ({ index }) => {
      const brackets = text.slice(Math.max(0, index - 5), index).match(/[「『（【〈《“‘(\[]+$/)?.[0].length ?? 0;
      return index - brackets;
    });
    return starts.map((index, i) => ({ text: text.slice(index, starts[i + 1]), index }));
  },

  // Returns a function which returns the text of the heading which a text node is under. It has to
  // be called with the text nodes in the order of the page.
  headingWalker() {
    const headings = Array.from(document.querySelectorAll("h1,h2,h3,h4,h5,h6,[role=heading]"));
    let index = -1;
    let text = "";
    return (node) => {
      const isBefore = (heading) =>
        heading.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING;
      const previous = index;
      while (index + 1 < headings.length && isBefore(headings[index + 1])) {
        index++;
      }
      if (index !== previous) {
        text = headings[index].textContent.replace(/\s+/g, " ").trim().slice(0, 80);
      }
      return text;
    };
  },

  // Returns the Range of a part of a text run, or null if the page has changed since then.
  createRange({ run, start, end }) {
    const startPiece = findPiece(run.pieces, start, false);
    const endPiece = findPiece(run.pieces, end, true);
    const range = createMatchRange({
      startNode: startPiece.node,
      startOffset: nodeOffset(startPiece, start, false),
      endNode: endPiece.node,
      endOffset: nodeOffset(endPiece, end, true),
    });
    return range && !range.collapsed && startPiece.node.isConnected && endPiece.node.isConnected
      ? range
      : null;
  },

  // Goes to a sentence, and to the match for the query within it, so that `n` goes on from there.
  // If the sentence is a link, this opens it, in the place given by `target`: "current", "tab", or
  // "none" to only go to the sentence.
  async goTo(index, query, target = "none") {
    const place = this.places[index];
    const range = place && this.createRange(place);
    if (!range) {
      HUD.show(I18n.get("sentences_gone"), 2000);
      return;
    }
    if (!ListPreview.finish()) {
      Marks.setPreviousPosition();
    }
    const link = target === "none" ? null : ChosenLink.ofSentence(place);
    if (link) {
      revealMatch(range, range.startContainer.parentElement);
      ChosenLink.open(link, target);
      return;
    }
    // The list finds sentences which have every word, in any order. Find mode takes the query as one
    // phrase, so try that first, and then each of the words.
    const words = query.trim().split(/\s+/);
    const chooseInRange = (matches) =>
      matches.findIndex(({ startNode, startOffset }) =>
        range.isPointInRange(startNode, startOffset)
      );
    for (const text of new Set([query.trim(), ...words])) {
      if (text !== "" && await FindMode.goToMatch(text, chooseInRange)) {
        if (Settings.get("openChosenLinks")) {
          // Enter opens the link, as after a search with "/".
          getLinkFromSelection()?.focus({ preventScroll: true });
        }
        Headings.flash(range);
        return;
      }
    }
    revealMatch(range, range.startContainer.parentElement);
    Headings.flash(range);
  },
};

globalThis.Sentences = Sentences;
