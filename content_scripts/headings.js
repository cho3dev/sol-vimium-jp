// Finds the headings of the page, for listing them in the Vomnibar.
const Headings = {
  // The elements of the headings listed last.
  elements: [],

  // Returns [{ text, level, isCurrent }], in the order of the page. The current heading is the one
  // whose section is at the top of the window.
  collect() {
    const headings = [];
    this.elements = [];
    let currentTop = -Infinity;
    let current = null;
    for (const element of document.querySelectorAll("h1,h2,h3,h4,h5,h6,[role=heading]")) {
      const text = element.textContent.replace(/\s+/g, " ").trim().slice(0, 200);
      if (text === "" || !this.isVisible(element)) {
        continue;
      }
      const heading = { text, level: this.getLevel(element), isCurrent: false };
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

  goTo(index) {
    const element = this.elements[index];
    if (!element?.isConnected) {
      HUD.show("That heading is no longer on the page", 2000);
      return;
    }
    Marks.setPreviousPosition();
    element.scrollIntoView({ block: "start", behavior: "instant" });
    this.moveBelowBar(element);
    this.flash(element);
  },

  // Many pages have a bar which stays at the top, and would cover the heading.
  moveBelowBar(element) {
    const rect = element.getBoundingClientRect();
    const x = rect.left + Math.min(rect.width / 2, 40);
    let covering = document.elementFromPoint?.(x, rect.top + rect.height / 2);
    if (!covering || element.contains(covering)) {
      return;
    }
    while (covering && !covering.contains(element)) {
      if (["fixed", "sticky"].includes(getComputedStyle(covering).position)) {
        const { bottom, height } = covering.getBoundingClientRect();
        // Something as tall as this is a dialog rather than a bar.
        if (height < globalThis.innerHeight / 2) {
          this.getScroller(element).scrollBy({ top: rect.top - bottom - 8, behavior: "instant" });
        }
        return;
      }
      covering = covering.parentElement;
    }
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
