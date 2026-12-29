// Guides the user's eyes through the page's text, a phrase at a time, at a steady speed.
class PaceMode extends Mode {
  static highlightNames = ["vimium-pace-sentence", "vimium-pace"];
  static speedKey = "readingSpeed";
  // In Japanese letters a minute. Letters of other languages count for less, see getWeight().
  static defaultSpeed = 700;
  static speeds = [200, 300, 400, 500, 600, 700, 800, 900, 1000, 1200, 1400, 1600, 2000, 2500, 3000];
  // Where the user stopped last: { run, start }.
  static lastPlace = null;

  static async start() {
    if (!Settings.get("paceReading")) {
      return;
    }
    const stored = (await chrome.storage.local.get(this.speedKey))[this.speedKey];
    const mode = new PaceMode();
    if (!mode.prepare()) {
      HUD.show(I18n.get("pace_noText"), 2000);
      return;
    }
    mode.speed = this.speeds.includes(stored) ? stored : this.defaultSpeed;
    mode.init();
    return mode;
  }

  // Finds the text, and where to start. Returns false if there's none.
  prepare() {
    const all = PageText.runs().filter(({ text }) => /[\p{L}\p{N}]/u.test(text));
    const main = all.filter((run) => !PageText.isBoilerplate(run));
    this.runs = main.length > 0 ? main : all;
    this.units = [];
    this.runIndex = -1;
    this.index = 0;
    const place = this.findSelection() ?? this.findLastPlace() ?? this.findOnScreen();
    if (!place) {
      return false;
    }
    this.goToRun(place.runIndex);
    this.index = Math.max(0, this.units.findLastIndex(({ start }) => start <= place.start));
    return this.units.length > 0;
  }

  findSelection() {
    const selection = globalThis.getSelection();
    if (selection.type !== "Range") {
      return null;
    }
    const range = selection.getRangeAt(0);
    for (const [runIndex, { pieces }] of this.runs.entries()) {
      const piece = pieces.find(({ node }) => range.intersectsNode(node));
      if (piece) {
        const offset = piece.node === range.startContainer ? range.startOffset : 0;
        const inPiece = piece.offsets ? piece.offsets.filter((o) => o < offset).length : offset;
        return { runIndex, start: piece.start + inPiece };
      }
    }
    return null;
  }

  // Goes on from where the user stopped, if that's still on the screen.
  findLastPlace() {
    const { node, start } = PaceMode.lastPlace ?? {};
    const runIndex = node?.isConnected
      ? this.runs.findIndex(({ pieces }) => pieces[0].node === node)
      : -1;
    if (runIndex < 0) {
      return null;
    }
    const unit = PaceMode.split(this.runs[runIndex].text).find((unit) => unit.start === start);
    const rect = unit && this.getRect(this.runs[runIndex], unit);
    return rect && this.isOnScreen(rect) ? { runIndex, start } : null;
  }

  // Starts at the first paragraph on the screen, rather than at a button or a date.
  findOnScreen() {
    let first = null;
    for (const [runIndex, run] of this.runs.entries()) {
      const rect = this.getRect(run, { start: 0, end: run.text.length });
      if (rect && this.isOnScreen(rect)) {
        if (run.text.trim().length >= 20) {
          return { runIndex, start: 0 };
        }
        first ??= { runIndex, start: 0 };
      }
    }
    return first;
  }

  isOnScreen({ top, bottom }) {
    return top >= 0 && bottom > 0 && top < globalThis.innerHeight;
  }

  getRect(run, { start, end }) {
    const rect = Sentences.createRange({ run, start, end })?.getBoundingClientRect();
    return rect && rect.width > 0 && rect.height > 0 ? rect : null;
  }

  init() {
    this.isPaused = false;
    super.init({
      name: "pace",
      indicator: this.getStatus(),
      singleton: "pace",
      exitOnEscape: true,
      exitOnClick: true,
      suppressAllKeyboardEvents: true,
      keydown: (event) => this.onKey(KeyboardUtils.getKeyCharString(event)),
    });
    this.onExit(() => {
      clearTimeout(this.timerId);
      PaceMode.highlightNames.forEach((name) => CSS.highlights.delete(name));
      const unit = this.units[this.index];
      PaceMode.lastPlace = unit && !this.isDone
        ? { node: this.runs[this.runIndex].pieces[0].node, start: unit.start }
        : null;
    });
    // The keys are held back long enough for the user to find the place.
    this.show(400);
  }

  getStatus() {
    return this.isPaused ? I18n.get("pace_paused") : I18n.get("pace_reading", this.speed);
  }

  onKey(key) {
    const actions = {
      " ": () => this.pause(!this.isPaused),
      "<space>": () => this.pause(!this.isPaused),
      "w": () => this.move(1),
      "b": () => this.move(-1),
      ")": () => this.moveToSentence(1),
      "(": () => this.moveToSentence(-1),
      "j": () => this.moveToParagraph(1),
      "k": () => this.moveToParagraph(-1),
      "+": () => this.changeSpeed(1),
      "=": () => this.changeSpeed(1),
      "-": () => this.changeSpeed(-1),
      "q": () => this.exit(),
    };
    actions[key]?.();
  }

  pause(isPaused) {
    this.isPaused = isPaused;
    this.setIndicator(this.getStatus());
    this.show();
  }

  changeSpeed(step) {
    const { speeds } = PaceMode;
    const index = Math.max(0, Math.min(speeds.length - 1, speeds.indexOf(this.speed) + step));
    this.speed = speeds[index];
    this.setIndicator(this.getStatus());
    chrome.storage.local.set({ [PaceMode.speedKey]: this.speed });
  }

  // Returns false if there's no run with text there.
  goToRun(index, atEnd = false) {
    const run = this.runs[index];
    if (!run) {
      return false;
    }
    this.runIndex = index;
    this.units = PaceMode.split(run.text);
    this.index = atEnd ? this.units.length - 1 : 0;
    return true;
  }

  // Returns false at the end of the text.
  step(direction) {
    const index = this.index + direction;
    if (index >= 0 && index < this.units.length) {
      this.index = index;
      return true;
    }
    return this.goToRun(this.runIndex + direction, direction < 0);
  }

  move(direction) {
    this.step(direction);
    this.show();
  }

  moveToSentence(direction) {
    const { sentence } = this.units[this.index];
    if (direction > 0) {
      const next = this.units.findIndex((unit) => unit.sentence > sentence);
      if (next >= 0) {
        this.index = next;
      } else {
        this.goToRun(this.runIndex + 1);
      }
    } else {
      // Like Vim, this goes to the start of the sentence first.
      const isAtStart = this.units[this.index - 1]?.sentence !== sentence;
      if (isAtStart) {
        this.step(-1);
      }
      const { sentence: wanted } = this.units[this.index];
      this.index = this.units.findIndex((unit) => unit.sentence === wanted);
    }
    this.show();
  }

  moveToParagraph(direction) {
    if (direction < 0 && this.index > 0) {
      this.index = 0;
    } else {
      this.goToRun(this.runIndex + direction);
    }
    this.show();
  }

  // Shows the current phrase, and goes on to the next one after a while.
  show(extraTime = 0) {
    clearTimeout(this.timerId);
    let rect;
    const run = () => this.runs[this.runIndex];
    // Parts of the page may have gone, or be hidden, since this started.
    while (!(rect = this.getRect(run(), this.units[this.index]))) {
      if (!this.goToRun(this.runIndex + 1)) {
        this.finish();
        return;
      }
    }
    const unit = this.units[this.index];
    const sentence = this.units.filter((other) => other.sentence === unit.sentence);
    const ranges = [
      { start: sentence[0].start, end: sentence.at(-1).end },
      unit,
    ].map(({ start, end }) => Sentences.createRange({ run: run(), start, end }));
    PaceMode.highlightNames.forEach((name, i) => {
      const highlight = new Highlight(ranges[i]);
      highlight.priority = i;
      CSS.highlights.set(name, highlight);
    });
    if (this.scrollTo(rect, ranges[1])) {
      extraTime += 300;
    }
    if (!this.isPaused) {
      const time = PaceMode.getTime(unit.text, this.speed) + extraTime;
      this.timerId = setTimeout(() => this.next(), time);
    }
  }

  next() {
    // The user has gone to another tab.
    if (document.hidden) {
      this.pause(true);
    } else if (this.step(1)) {
      this.show();
    } else {
      this.finish();
    }
  }

  finish() {
    this.isDone = true;
    this.exit();
    HUD.show(I18n.get("pace_done"), 2000);
  }

  // Keeps the phrase in the upper part of the window. Returns whether the page had to move.
  scrollTo(rect, range) {
    const height = globalThis.innerHeight;
    const scroller = Headings.getScroller(range.startContainer.parentElement);
    // The start of the page can't go any further down.
    const canGoDown = (scroller === globalThis ? globalThis.scrollY : scroller.scrollTop) > 0;
    const isTooHigh = rect.top < height * 0.1 && canGoDown;
    if (!isTooHigh && rect.bottom <= height * 0.7) {
      return false;
    }
    const behavior = Settings.get("smoothScroll") ? "smooth" : "instant";
    scroller.scrollBy({ top: rect.top - height * 0.3, behavior });
    return true;
  }

  // Letters which take longer to read count for more.
  static getWeight(text) {
    const japanese = text.match(/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}ー]/gu)?.length ?? 0;
    const others = text.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
    return japanese + Math.max(0, others - japanese) * 0.4;
  }

  static getTime(text, speed) {
    const perLetter = 60000 / speed;
    const pause = /[。．.!?！？…]["'”’」』）)]*\s*$/.test(text) ? 3 : /[、，,;:：；]\s*$/.test(text) ? 1 : 0;
    // Very short phrases would only flicker.
    return Math.max(120, this.getWeight(text) * perLetter) + pause * perLetter;
  }

  // Returns [{ start, end, text, sentence }]: the phrases of the text, each with the punctuation
  // around it. `sentence` is the number of the sentence it's in.
  static split(text) {
    const units = [];
    const segmenter = this.segmenter ??= new Intl.Segmenter(undefined, { granularity: "sentence" });
    Sentences.split(segmenter, text).forEach(({ text: sentenceText, index }, sentence) => {
      let start = index;
      const add = (end) => {
        const raw = text.slice(start, end);
        const trimmed = raw.trim();
        if (/[\p{L}\p{N}]/u.test(trimmed)) {
          const from = start + raw.indexOf(trimmed);
          units.push({ start: from, end: from + trimmed.length, text: trimmed, sentence });
          start = end;
        } else if (end === index + sentenceText.length && units.at(-1)?.sentence === sentence) {
          // What's left is only punctuation.
          const last = units.at(-1);
          last.end = start + raw.trimEnd().length;
          last.text = text.slice(last.start, last.end);
        }
      };
      for (const end of this.getEnds(sentenceText)) {
        // Too short to look at on its own.
        if (this.getWeight(text.slice(start, index + end)) >= 2) {
          add(index + end);
        }
      }
      add(index + sentenceText.length);
    });
    return units;
  }

  // Returns where the phrases of a sentence end, after the punctuation which follows them.
  static getEnds(text) {
    const ends = [];
    for (const { 0: letters, index } of text.matchAll(/[\p{L}\p{N}\p{M}_]+/gu)) {
      if (JapaneseWords.japanese.test(letters)) {
        const phraseEnds = [...JapaneseWords.split(letters, index).phraseEnds];
        // を is always the end of a phrase, but the words after it may be only one letter long.
        const objects = [...letters.matchAll(/を(?=..)/g)].map((match) => index + match.index + 1);
        ends.push(...new Set([...phraseEnds, ...objects].sort((a, b) => a - b)));
      } else {
        const end = index + letters.length;
        // Two or three words of other languages are read at once.
        const start = ends.at(-1) ?? 0;
        const isShort = this.getWeight(text.slice(start, end)) < 4;
        // 3.5, don't
        const goesOn = /^['’.,:\-‐][\p{L}\p{N}]/u.test(text.slice(end));
        if (!goesOn && !(isShort && /^\s+[\p{L}\p{N}]/u.test(text.slice(end)))) {
          ends.push(end);
        }
      }
    }
    return ends
      .map((end) =>
        end + text.slice(end).match(/^[^\p{L}\p{N}\p{M}_\s「『（【〈《“‘(\[]*/u)[0].length
      )
      // 「解約」の
      .filter((end) => !/[」』）)”’】〉》]\p{sc=Hiragana}/u.test(text.slice(end - 1, end + 1)));
  }
}

globalThis.PaceMode = PaceMode;
