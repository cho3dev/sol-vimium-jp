// Finds the ends of words in Japanese text, which has no spaces between them, for visual mode.
//
// A phrase is roughly a word with the particles after it: 解約は | 更新日の | 7日前までに. It ends
// where hiragana is followed by something else.
const JapaneseWords = {
  japanese: /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}]/u,
  hiragana: /^[\p{sc=Hiragana}ー]+$/u,
  endsWithHiragana: /[\p{sc=Hiragana}]$/u,
  // A new phrase can start after these even if it's in hiragana.
  particle: /^(?:[はがをにでともへの]|から|まで)$/,
  // These go on with the phrase.
  suffix: /^(?:.|から|まで|より|など|だけ|ほど|くらい|ぐらい|しか|さえ|こそ|でも|とも|には|では|とは|のみ|ます|まし|ませ|です|でし|だっ|なら|ない|なく|たい|れる|られ|せる|させ|する)$/u,
  honorific: /^[おご]$/,

  // Returns where the word (or phrase) at `position` ends, or null if there's no Japanese next to it.
  getEnd(text, position, byPhrase) {
    const run = this.findRun(text, position);
    return run && run.ends.find((end) => end > position && (!byPhrase || run.phraseEnds.has(end)));
  },

  // Returns where the word (or phrase) before `position` starts, or null.
  getStart(text, position, byPhrase) {
    const { length } = text.slice(0, position).replace(/[^\p{L}\p{N}\p{M}_]+$/u, "");
    const run = length > 0 ? this.findRun(text, length - 1) : null;
    return run && (run.ends.findLast((end) =>
      end < length && (!byPhrase || run.phraseEnds.has(end))
    ) ?? run.start);
  },

  // Returns the letters around `position` which have nothing between them, as { start, ends,
  // phraseEnds }, or null if none of them is Japanese.
  findRun(text, position) {
    for (const { 0: letters, index: start } of text.matchAll(/[\p{L}\p{N}\p{M}_]+/gu)) {
      if (start > position) {
        break;
      }
      if (position < start + letters.length) {
        return this.japanese.test(letters) ? this.split(letters, start) : null;
      }
    }
    return null;
  },

  split(letters, start) {
    this.segmenter ??= new Intl.Segmenter("ja", { granularity: "word" });
    const words = Array.from(this.segmenter.segment(letters), ({ segment }) => segment);
    const ends = [];
    const phraseEnds = new Set();
    let end = start;
    words.forEach((word, i) => {
      end += word.length;
      ends.push(end);
      if (i === words.length - 1 || this.isPhraseEnd(word, words[i + 1], words[i + 2])) {
        phraseEnds.add(end);
      }
    });
    return { start, ends, phraseEnds };
  },

  isPhraseEnd(word, next, afterNext) {
    if (this.honorific.test(word)) {
      return false;
    }
    if (!this.hiragana.test(next)) {
      return this.endsWithHiragana.test(word);
    }
    // お申し出
    if (this.honorific.test(next) && afterNext && !this.hiragana.test(afterNext)) {
      return true;
    }
    return this.particle.test(word) && !this.suffix.test(next);
  },
};

// The text of the paragraph which a place on the page is in, and where each part of it comes from.
class ParagraphText {
  // Returns null if the place isn't in the text of the page, but in an input for example.
  static around(node, offset) {
    if (node?.nodeType !== Node.TEXT_NODE || !node.parentElement) {
      return null;
    }
    const paragraph = new ParagraphText();
    paragraph.read(node);
    paragraph.position = paragraph.pieces.find((piece) => piece.node === node).start + offset;
    return paragraph;
  }

  read(node) {
    this.text = "";
    this.pieces = [];
    const getDisplay = (element) => getComputedStyle(element).display;
    const isInline = (display) => /^(?:inline|contents|ruby)$/.test(display);
    let block = node.parentElement;
    while (block.parentElement && isInline(getDisplay(block))) {
      block = block.parentElement;
    }
    // Line breaks in the page's source are only spaces on the screen.
    const hasLines = /pre|break-spaces/.test(getComputedStyle(block).whiteSpace);
    const visit = (parent) => {
      for (const child of parent.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) {
          this.pieces.push({ node: child, start: this.text.length });
          this.text += hasLines ? child.data : child.data.replace(/[\t\n\r\f]/g, " ");
        } else if (child.nodeType === Node.ELEMENT_NODE) {
          const display = getDisplay(child);
          if (child.nodeName === "BR") {
            this.text += "\n";
          } else if (isInline(display)) {
            visit(child);
          } else if (display !== "none" && display !== "ruby-text") {
            // Another paragraph, or a picture.
            this.text += "\u2029";
          }
        }
      }
    };
    visit(block);
  }

  // Returns [node, offset] for a place in the text. If it's between two nodes, `isEnd` is whether to
  // take the first one.
  locate(position, isEnd) {
    const piece = this.pieces.findLast(({ start }) => isEnd ? start < position : start <= position);
    return [piece.node, Math.min(position - piece.start, piece.node.length)];
  }
}

globalThis.JapaneseWords = JapaneseWords;
globalThis.ParagraphText = ParagraphText;
