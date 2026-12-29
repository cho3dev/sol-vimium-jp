// Hides what stays in place over the page while it scrolls: bars, banners and dialogs.
const FixedElements = {
  // What was hidden: [{ element, property, value, priority }], to be able to bring it back.
  hidden: [],

  toggle() {
    if (!Settings.get("hideFixedElements")) {
      return;
    }
    const count = this.hide();
    if (count > 0) {
      HUD.show(`Hid ${count} item${count === 1 ? "" : "s"}. zx brings back what it can`, 3000);
    } else if (this.hidden.length > 0) {
      this.restore();
      HUD.show("Brought back the hidden items", 2000);
    } else {
      HUD.show("Nothing here stays in place", 2000);
    }
  },

  // Returns how many items it hid.
  hide() {
    const elements = [];
    this.textLength = document.body?.textContent.length ?? 0;
    this.collect(document.body, elements);
    for (const { element, position } of elements) {
      if (element.nodeName === "DIALOG" && element.matches(":modal")) {
        // The rest of the page can't be used while this is open, even if it's out of sight.
        element.close();
      } else if (position === "sticky") {
        // These have their own place on the page, so they only need to stay there.
        this.setStyle(element, "position", "static");
      } else {
        this.setStyle(element, "display", "none");
      }
    }
    if (elements.length > 0) {
      this.allowScrolling();
    }
    return elements.length;
  },

  collect(parent, results) {
    for (const element of parent?.children ?? []) {
      if (/^(?:SCRIPT|STYLE|TEMPLATE|LINK)$/i.test(element.nodeName) || this.isOwn(element)) {
        continue;
      }
      const style = getComputedStyle(element);
      if (style.display === "none") {
        continue;
      }
      const isStuck = style.position === "fixed" || style.position === "sticky";
      if (isStuck && this.isInView(element, style) && !this.isMainContent(element)) {
        results.push({ element, position: style.position });
        continue;
      }
      if (element.shadowRoot) {
        this.collect(element.shadowRoot, results);
      }
      this.collect(element, results);
    }
  },

  isOwn(element) {
    return /(?:^|\s)vimium-/.test(element.getAttribute("class") ?? "") ||
      element.id === "vimium-hint-marker-container";
  },

  isInView(element, style) {
    if (style.visibility === "hidden" || style.opacity === "0") {
      return false;
    }
    // What is in a box may be out of view, or outside of the box.
    return [element, ...element.children].some((el) => {
      const { top, bottom, left, right, width, height } = el.getBoundingClientRect();
      return width > 0 && height > 0 && bottom > 0 && right > 0 &&
        top < globalThis.innerHeight && left < globalThis.innerWidth;
    });
  },

  // Some sites put the whole page into a box which stays in place.
  isMainContent(element) {
    return element.matches("main, [role=main]") ||
      element.querySelector("main, [role=main]") != null ||
      (this.textLength > 0 && element.textContent.length > this.textLength / 2 &&
        !element.matches("dialog, [role=dialog], [role=alertdialog], [aria-modal=true]"));
  },

  // Dialogs often keep the page behind them from scrolling.
  allowScrolling() {
    for (const element of [document.documentElement, document.body]) {
      const { overflowY, position } = getComputedStyle(element);
      if (overflowY === "hidden" || overflowY === "clip") {
        this.setStyle(element, "overflow", "auto");
      }
      if (position === "fixed") {
        this.setStyle(element, "position", "static");
      }
    }
  },

  setStyle(element, property, value) {
    this.hidden.push({
      element,
      property,
      value: element.style.getPropertyValue(property),
      priority: element.style.getPropertyPriority(property),
    });
    element.style.setProperty(property, value, "important");
  },

  restore() {
    for (const { element, property, value, priority } of this.hidden.reverse()) {
      element.style.setProperty(property, value, priority);
    }
    this.hidden = [];
  },
};

globalThis.FixedElements = FixedElements;
