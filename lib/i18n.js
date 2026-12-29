// Text in the language of the user's browser. The text itself is in _locales, with one directory for
// each language. Chrome picks the language, and uses English for anything missing from it.
//
// To add a language, copy _locales/en to a directory with the language's code, and translate the
// messages in it, including "language". The unit tests check that nothing is missing.
const I18n = {
  // $1, $2 and so on in the message are replaced with `values`.
  get(key, ...values) {
    return chrome.i18n.getMessage(key, values.map(String));
  },

  // For a message which depends on a number, $1. English has different text for one and for other
  // numbers, Japanese doesn't, and some languages have more kinds. So "tabs" is "tabs_one",
  // "tabs_few" and so on. Every language has "tabs_other".
  count(key, number, ...values) {
    this.pluralRules ??= new Intl.PluralRules(this.get("language") || "en");
    const kind = this.pluralRules.select(number);
    return this.get(`${key}_${kind}`, number, ...values) ||
      this.get(`${key}_other`, number, ...values);
  },

  // Replaces the text of the elements which have data-i18n="key", which is there in English.
  //
  // A message can contain simple tags without attributes, such as <tt> and <a>. They get the
  // attributes of the same tags in the page, so that a translation can't change where a link goes.
  fillPage(root = document) {
    for (const element of root.querySelectorAll("[data-i18n]")) {
      const message = this.get(element.dataset.i18n);
      if (message) {
        this.setMarkup(element, message);
      }
    }
    for (const element of root.querySelectorAll("[data-i18n-placeholder]")) {
      element.placeholder = this.get(element.dataset.i18nPlaceholder) || element.placeholder;
    }
    // The contents of templates aren't part of the page.
    for (const template of root.querySelectorAll("template")) {
      this.fillPage(template.content);
    }
  },

  setMarkup(element, message) {
    if (!message.includes("<")) {
      element.textContent = message;
      return;
    }
    const template = document.createElement("template");
    template.innerHTML = message;
    for (const child of template.content.querySelectorAll("*")) {
      for (const { name } of Array.from(child.attributes)) {
        child.removeAttribute(name);
      }
    }
    const originals = Object.groupBy(element.querySelectorAll("*"), (el) => el.nodeName);
    for (const child of template.content.querySelectorAll("*")) {
      const original = originals[child.nodeName]?.shift();
      for (const { name, value } of original?.attributes ?? []) {
        child.setAttribute(name, value);
      }
    }
    element.replaceChildren(template.content);
  },
};

globalThis.I18n = I18n;
