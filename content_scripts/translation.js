// Shows a translation of the selected text in a window over the page. Chrome does the translation on
// this computer. It happens in the extension's own page (pages/translation_page.html), so that the
// language data is fetched only once rather than for each site.
const Translation = {
  maxLength: 5000,
  ui: null,

  show(text, range) {
    text = text.trim();
    if (!text) {
      HUD.show(I18n.get("translation_noText"), 2000);
      return;
    }
    if (!this.ui) {
      this.ui = new UIComponent();
      this.ui.load(
        "pages/translation_page.html",
        "vimium-translation-frame",
        ({ data }) => this.onMessage(data),
        "clipboard-write; translator; language-detector",
      );
    }
    // Leave the selected text in sight.
    const rect = range?.getBoundingClientRect();
    const isAtTop = rect != null && rect.top > globalThis.innerHeight * 0.45;
    this.ui.iframeElement.classList.toggle("vimium-translation-at-top", isAtTop);
    return this.ui.show({
      name: "translate",
      text: text.slice(0, this.maxLength),
      isCut: text.length > this.maxLength,
    }, { focus: true });
  },

  onMessage({ name, text }) {
    if (name === "copied") {
      CopyHistory.add(text);
    }
  },
};

globalThis.Translation = Translation;
