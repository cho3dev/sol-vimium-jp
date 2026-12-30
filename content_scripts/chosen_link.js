// Opens the heading or the sentence which the user has chosen in the lists of `go` and `gl`, if it's
// a link as a whole. A link which is only a part of it doesn't count, since the user may want to read
// the rest.
const ChosenLink = {
  isLetter: /[\p{L}\p{N}]/u,

  // Returns the link of a heading, or null.
  ofHeading(element) {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let first = null;
    let last = null;
    // What has no letters is often a mark for linking to the heading itself, such as "#".
    while (walker.nextNode()) {
      if (this.isLetter.test(walker.currentNode.data)) {
        first ??= walker.currentNode;
        last = walker.currentNode;
      }
    }
    return first && this.around(first, last);
  },

  // Returns the link of a sentence, or null. See Sentences.places for the argument.
  ofSentence({ run, start, end }) {
    const text = run.text.slice(start, end);
    const first = text.search(this.isLetter);
    const afterLast = text.match(/[^\p{L}\p{N}]*$/u).index;
    return this.around(
      findPiece(run.pieces, start + first, false).node,
      findPiece(run.pieces, start + afterLast, true).node,
    );
  },

  // Returns the link which has both text nodes, or null.
  around(first, last) {
    const link = Settings.get("openChosenLinks") ? first.parentElement?.closest("a[href]") : null;
    return link?.contains(last) && this.leadsSomewhere(link) ? link : null;
  },

  leadsSomewhere(link) {
    if (!["http:", "https:", "file:"].includes(link.protocol)) {
      return false;
    }
    const isSamePage = link.origin === location.origin && link.pathname === location.pathname &&
      link.search === location.search;
    // Some sites have the address of a page after the "#".
    if (!isSamePage || /^#!?\//.test(link.hash)) {
      return true;
    }
    // Headings often link to themselves. A table of contents links to other places on the page.
    return link.hash !== "" && link.closest("h1,h2,h3,h4,h5,h6,[role=heading]") == null &&
      link.querySelector("h1,h2,h3,h4,h5,h6,[role=heading]") == null;
  },

  open(link, target) {
    if (target === "tab") {
      chrome.runtime.sendMessage({ handler: "openUrlInNewTab", url: link.href });
    } else {
      simulateClickForSite(link);
    }
  },
};

globalThis.ChosenLink = ChosenLink;
