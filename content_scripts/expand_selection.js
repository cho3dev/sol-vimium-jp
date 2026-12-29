// Makes the selection wider step by step in visual mode: the word, the phrase (in Japanese), the
// sentence, the paragraph, the list or table, and the sections of the page.
const ExpandSelection = {
  // What `shrink` goes back through: [{ before, after }], each a Range.
  steps: [],
  elements: "li, dd, tr, ul, ol, dl, table, blockquote, pre, figure",

  // Returns false if there's nothing wider.
  expand() {
    const current = this.getCurrentRange();
    const next = current && this.findNext(current);
    if (!next) {
      return false;
    }
    if (!this.isSame(this.steps.at(-1)?.after, current)) {
      this.steps = [];
    }
    this.steps.push({ before: current, after: next });
    this.select(next);
    return true;
  },

  // Returns false if the selection wasn't made with `expand`.
  shrink() {
    const step = this.steps.pop();
    if (!step || !this.isSame(step.after, this.getCurrentRange())) {
      this.steps = [];
      return false;
    }
    this.select(step.before);
    return true;
  },

  getCurrentRange() {
    const selection = globalThis.getSelection();
    return selection.rangeCount > 0 ? selection.getRangeAt(0).cloneRange() : null;
  },

  isSame(range, other) {
    return range != null && other != null &&
      range.compareBoundaryPoints(Range.START_TO_START, other) === 0 &&
      range.compareBoundaryPoints(Range.END_TO_END, other) === 0;
  },

  select({ startContainer, startOffset, endContainer, endOffset }) {
    globalThis.getSelection()
      .setBaseAndExtent(startContainer, startOffset, endContainer, endOffset);
  },

  // Returns the smallest Range which has all of `current` in it, and more text than it.
  findNext(current) {
    const start = this.findText(current);
    if (!start) {
      return null;
    }
    const getLength = (range) => range.toString().trim().length;
    const length = getLength(current);
    let next = null;
    let nextLength = Infinity;
    const ranges = [
      ...this.getTextRanges(start),
      ...this.getElementRanges(start.node),
      ...this.getSectionRanges(start.node),
    ];
    for (const range of ranges) {
      // The end of one text node and the start of the next one are the same place to the user.
      const hasStart = range.isPointInRange(start.node, start.offset);
      const hasEnd = range.compareBoundaryPoints(Range.END_TO_END, current) >= 0;
      const rangeLength = hasStart && hasEnd ? getLength(range) : 0;
      if (rangeLength > length && rangeLength < nextLength) {
        next = range;
        nextLength = rangeLength;
      }
    }
    return next;
  },

  // Returns where the text of the range starts, as { node, offset }, or null.
  findText(range) {
    const { startContainer, startOffset, commonAncestorContainer } = range;
    if (startContainer.nodeType === Node.TEXT_NODE && startOffset < startContainer.length) {
      return { node: startContainer, offset: startOffset };
    }
    const root = commonAncestorContainer.nodeType === Node.TEXT_NODE
      ? commonAncestorContainer.parentNode
      : commonAncestorContainer;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node; (node = walker.nextNode());) {
      if (
        node !== startContainer && node.data.trim() !== "" && range.intersectsNode(node) &&
        range.comparePoint(node, 0) >= 0
      ) {
        return { node, offset: 0 };
      }
    }
    return null;
  },

  // The word, the phrase, the sentence and the paragraph.
  getTextRanges({ node, offset }) {
    const paragraph = ParagraphText.around(node, offset);
    if (!paragraph) {
      return [];
    }
    const { text, position } = paragraph;
    const spans = [];
    if (Settings.get("japaneseWords") && JapaneseWords.findRun(text, position)) {
      for (const byPhrase of [false, true]) {
        spans.push([
          JapaneseWords.getStart(text, position + 1, byPhrase),
          JapaneseWords.getEnd(text, position, byPhrase),
        ]);
      }
    } else {
      spans.push(this.findPart(text, position, /[\p{L}\p{N}\p{M}_]+/gu));
    }
    const line = this.findPart(text, position, /[^\n\u2029]+/g);
    if (line) {
      this.segmenter ??= new Intl.Segmenter(undefined, { granularity: "sentence" });
      const sentences = Sentences.split(this.segmenter, text.slice(...line));
      const sentence = sentences.findLast(({ index }) => line[0] + index <= position);
      const start = line[0] + sentence.index;
      spans.push([start, start + sentence.text.length]);
    }
    spans.push(this.findPart(text, position, /[^\u2029]+/g));
    return spans.filter((span) => span).map(([start, end]) => {
      const part = text.slice(start, end);
      const range = document.createRange();
      range.setStart(...paragraph.locate(start + part.length - part.trimStart().length, false));
      range.setEnd(...paragraph.locate(start + part.trimEnd().length, true));
      return range;
    });
  },

  // Returns [start, end] of the match which `position` is in, or null.
  findPart(text, position, regexp) {
    for (const match of text.matchAll(regexp)) {
      const end = match.index + match[0].length;
      if (match.index <= position && position < end) {
        return [match.index, end];
      }
    }
    return null;
  },

  getElementRanges(node) {
    const ranges = [];
    for (let element = node.parentElement; element; element = element.parentElement) {
      if (element.matches(this.elements)) {
        const range = document.createRange();
        range.selectNodeContents(element);
        ranges.push(range);
      }
    }
    return ranges;
  },

  // The section which the text is in, the section around that one and so on, and the whole article.
  getSectionRanges(node) {
    const article = node.parentElement.closest("article, main, [role=main]");
    const container = article ?? document.body;
    const headings = Headings.find().filter(({ element }) => container.contains(element));
    const ranges = [];
    let level = Infinity;
    for (let i = headings.length - 1; i >= 0; i--) {
      const heading = headings[i];
      const isAfter = heading.element.compareDocumentPosition(node) &
        (Node.DOCUMENT_POSITION_FOLLOWING | Node.DOCUMENT_POSITION_CONTAINED_BY);
      if (!isAfter || heading.level >= level) {
        continue;
      }
      level = heading.level;
      const next = headings.slice(i + 1).find((other) => other.level <= level);
      const range = document.createRange();
      range.setStartBefore(heading.element);
      if (next) {
        range.setEndBefore(next.element);
      } else {
        range.setEnd(container, container.childNodes.length);
      }
      ranges.push(range);
    }
    if (article) {
      const range = document.createRange();
      range.selectNodeContents(article);
      ranges.push(range);
    }
    return ranges;
  },
};

globalThis.ExpandSelection = ExpandSelection;
