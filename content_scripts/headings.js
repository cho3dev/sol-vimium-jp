// Finds the headings of the page, for listing them in the Vomnibar.
const Headings = {
  // The elements of the headings listed last.
  elements: [],

  // Returns [{ element, text, level }], in the order of the page.
  find() {
    return Array.from(document.querySelectorAll("h1,h2,h3,h4,h5,h6,[role=heading]"))
      .map((element) => ({
        element,
        text: this.getText(element),
        level: this.getLevel(element),
      }))
      .filter(({ element, text }) => text !== "" && this.isVisible(element));
  },

  getText(element) {
    return element.textContent.replace(/\s+/g, " ").trim().slice(0, 200);
  },

  // Returns [{ text, level, isCurrent, isLink }]. The current heading is the one whose section is at the top
  // of the window.
  collect() {
    const headings = [];
    this.elements = [];
    let currentTop = -Infinity;
    let current = null;
    for (const { element, text, level } of this.find()) {
      const isLink = ChosenLink.ofHeading(element) != null;
      const heading = { text, level, isCurrent: false, isLink };
      const { top } = element.getBoundingClientRect();
      // Leave some room, since goTo() may put a heading below a bar at the top of the page.
      if (top <= globalThis.innerHeight / 4 && top >= currentTop) {
        currentTop = top;
        current = heading;
      }
      headings.push(heading);
      this.elements.push(element);
    }
    if (current) {
      current.isCurrent = true;
    }
    return headings;
  },

  getLevel(element) {
    const level = parseInt(element.getAttribute("aria-level") ?? element.localName.slice(1));
    return level >= 1 ? Math.min(level, 6) : 2;
  },

  isVisible(element) {
    // Headings which are only for screen readers are usually one pixel in size.
    const { width, height } = element.getBoundingClientRect();
    if (width === 1 || height === 1) {
      return false;
    }
    if (element.checkVisibility) {
      return element.checkVisibility({ visibilityProperty: true });
    }
    return element.getClientRects().length > 0;
  },

  // If the heading is a link, this opens it, in the place given by `target`: "current", "tab", or
  // "none" to only go to the heading.
  goTo(index, target = "none") {
    const element = this.elements[index];
    if (!element?.isConnected) {
      HUD.show(I18n.get("headings_gone"), 2000);
      return;
    }
    if (!ListPreview.finish()) {
      Marks.setPreviousPosition();
      element.scrollIntoView({ block: "start", behavior: "instant" });
      this.moveBelowBar(element);
    }
    const link = target === "none" ? null : ChosenLink.ofHeading(element);
    if (link) {
      ChosenLink.open(link, target);
    } else {
      this.flash(element);
    }
  },

  // Many pages have a bar which stays at the top, and would cover the heading.
  moveBelowBar(element) {
    const rect = element.getBoundingClientRect();
    const x = rect.left + Math.min(rect.width / 2, 40);
    const bar = this.findBar(
      document.elementFromPoint?.(x, rect.top + rect.height / 2),
      element,
    );
    if (bar) {
      const { bottom } = bar.getBoundingClientRect();
      this.getScroller(element).scrollBy({ top: rect.top - bottom - 8, behavior: "instant" });
    }
  },

  // Returns the bar which `covering` is a part of, or null. `element` is a part of the page's text.
  findBar(covering, element) {
    if (element.contains(covering)) {
      return null;
    }
    for (; covering && !covering.contains(element); covering = covering.parentElement) {
      if (["fixed", "sticky"].includes(getComputedStyle(covering).position)) {
        // Something as tall as this is a dialog rather than a bar.
        const isBar = covering.getBoundingClientRect().height < globalThis.innerHeight / 2;
        return isBar ? covering : null;
      }
    }
    return null;
  },

  getScroller(element) {
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      if (
        parent !== document.body && parent !== document.documentElement &&
        parent.scrollHeight > parent.clientHeight &&
        /auto|scroll/.test(getComputedStyle(parent).overflowY)
      ) {
        return parent;
      }
    }
    return globalThis;
  },

  flash(element) {
    const { top, left } = DomUtils.getViewportTopLeft();
    const flashEl = DomUtils.addFlashRect(
      Rect.translate(Rect.copy(element.getBoundingClientRect()), left, top),
    );
    setTimeout(() => DomUtils.removeElement(flashEl), 400);
  },
};

globalThis.Headings = Headings;
