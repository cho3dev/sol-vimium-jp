// Goes to a place in the visible text: the user types some letters of it, by romaji too, and then the
// label which appears next to the match.
class JumpMode extends Mode {
  // options.onJump: called with the Range of the match which the user has chosen.
  // options.from: optional, a Range. The matches after its start come first.
  init(options) {
    this.query = "";
    // [{ match, range, label }], in the order in which they get labels.
    this.targets = [];
    this.runs = getVisibleTextRuns();
    // Finding the matches takes a message to the background page, so the keys wait for each other.
    this.queue = Promise.resolve();
    super.init(Object.assign(options, {
      name: "jump",
      indicator: I18n.get("jump_prompt"),
      singleton: "jump-mode",
      exitOnEscape: true,
      exitOnClick: true,
      suppressAllKeyboardEvents: true,
      keydown: (event) => {
        const key = event.key === "Enter"
          ? "enter"
          : KeyboardUtils.isBackspace(event)
          ? "backspace"
          : event.altKey
          ? ""
          : KeyboardUtils.getTypedText(event);
        if (key) {
          this.queue = this.queue.then(() => this.modeIsActive ? this.onKey(key) : null);
        }
      },
    }));
    // The page may still be scrolling from the command before this one.
    this.push({
      _name: `${this.id}/scroll`,
      scroll: () => {
        clearTimeout(this.scrollTimerId);
        this.scrollTimerId = setTimeout(() => this.onScrollEnd(), 100);
        return this.continueBubbling;
      },
    });
    this.onExit(() => {
      clearTimeout(this.scrollTimerId);
      this.clear();
    });
  }

  onScrollEnd() {
    this.queue = this.queue.then(() => {
      if (this.modeIsActive) {
        this.runs = getVisibleTextRuns();
        return this.update();
      }
    });
  }

  async onKey(key) {
    if (key === "enter") {
      this.jump(this.targets[0]);
      return;
    }
    const target = this.targets.find(({ label }) => label === key);
    if (target) {
      this.jump(target);
      return;
    }
    if (key === "backspace") {
      if (this.query === "") {
        this.exit();
        return;
      }
      this.query = this.query.slice(0, -1);
    } else if (this.targets.length > 0 && Utils.hasUpperCase(key)) {
      // Capital letters are only for labels then.
      return;
    } else {
      this.query = (this.query + key.toLowerCase()).trimStart();
    }
    await this.update();
  }

  jump(target) {
    if (target) {
      this.exit();
      this.options.onJump(target.range);
    }
  }

  async update() {
    const { query } = this;
    let targets = [];
    if (query.length >= 2) {
      const patterns = await chrome.runtime.sendMessage({ handler: "getJumpPatterns", text: query })
        .catch(() => null);
      if (!this.modeIsActive) {
        return;
      }
      const regexp = (text, pattern) =>
        new RegExp(pattern ?? Utils.escapeRegexSpecialCharacters(text), "gi");
      targets = this.findTargets(regexp(query, patterns?.current));
      const canContinueWith = (letter) => {
        const next = regexp(query + letter, patterns?.next[letter]);
        return this.runs.some(({ text }) => text.search(next) >= 0);
      };
      this.assignLabels(targets, canContinueWith);
    }
    this.targets = targets;
    this.draw();
    // The HUD has room for only one short line.
    this.setIndicator(
      query === ""
        ? I18n.get("jump_prompt")
        : I18n.get("jump_typed", query.slice(-12), targets.length),
    );
  }

  findTargets(regexp) {
    const targets = [];
    for (const match of findMatches(regexp, null, this.runs)) {
      const range = createMatchRange(match);
      if (range && isRangeInSight(range)) {
        targets.push({ match, range, label: null });
      }
    }
    const { from } = this.options;
    const isBefore = ({ range }) =>
      from != null && range.compareBoundaryPoints(Range.START_TO_START, from) < 0;
    // The nearest ones come first.
    return [
      ...targets.filter((target) => !isBefore(target)),
      ...targets.filter(isBefore).reverse(),
    ];
  }

  // A letter which the user may type next to go on with the word can't be a label, but its capital
  // can. If there are more matches than labels, the rest get one once the user types more.
  assignLabels(targets, canContinueWith) {
    const letters = Array.from("asdfghjklqwertyuiopzxcvbnm");
    const labels = letters.filter((letter) => !canContinueWith(letter));
    labels.push(...letters.map((letter) => letter.toUpperCase()));
    const unused = new Set(labels);
    // A label which is already on the screen stays the same.
    for (const target of targets) {
      const { startNode, startOffset } = target.match;
      const previous = this.targets.find(({ match }) =>
        match.startNode === startNode && match.startOffset === startOffset
      );
      if (unused.delete(previous?.label)) {
        target.label = previous.label;
      }
    }
    const rest = unused.values();
    for (const target of targets) {
      target.label ??= rest.next().value ?? null;
    }
  }

  draw() {
    this.clear();
    if (this.targets.length === 0) {
      return;
    }
    CSS.highlights.set(
      "vimium-jump-match",
      new Highlight(...this.targets.map(({ range }) => range)),
    );
    this.element = DomUtils.createElement("div");
    this.element.className = "vimium-reset vimium-jump-labels";
    for (const { range, label } of this.targets) {
      if (label) {
        const rects = range.getClientRects?.() ?? [];
        const { right, top } = rects[rects.length - 1] ?? range.getBoundingClientRect();
        const element = DomUtils.createElement("div");
        element.className = "vimium-reset vimium-jump-label";
        element.textContent = label;
        // Keep the labels at the right edge in view.
        element.style.left = `${Math.min(right, globalThis.innerWidth - 16)}px`;
        element.style.top = `${top}px`;
        this.element.append(element);
      }
    }
    document.documentElement.append(this.element);
    // Without this, a dialog on the page may cover the labels.
    if (this.element.showPopover) {
      this.element.popover = "manual";
      this.element.showPopover();
    }
  }

  clear() {
    CSS.highlights.delete("vimium-jump-match");
    if (this.element) {
      DomUtils.removeElement(this.element);
      this.element = null;
    }
  }
}

function isInViewport({ top, bottom, left, right, width, height }) {
  return width > 0 && height > 0 && bottom > 0 && right > 0 &&
    top < globalThis.innerHeight && left < globalThis.innerWidth;
}

function getVisibleTextRuns() {
  return getTextRuns().filter(({ pieces }) => {
    if (pieces.length === 0) {
      return false;
    }
    const range = document.createRange();
    range.setStart(pieces[0].node, 0);
    range.setEndAfter(pieces.at(-1).node);
    return isInViewport(range.getBoundingClientRect());
  });
}

// Whether the text is in the window, and nothing else covers it.
function isRangeInSight(range) {
  const rect = range.getBoundingClientRect();
  if (!isInViewport(rect)) {
    return false;
  }
  const element = range.startContainer.parentElement;
  const top = document.elementFromPoint?.(rect.left + 2, rect.top + rect.height / 2);
  return !top || top.contains(element) || element.contains(top);
}

globalThis.JumpMode = JumpMode;
