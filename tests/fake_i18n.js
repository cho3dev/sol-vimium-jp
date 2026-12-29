// Stands in for chrome.i18n, which isn't available in tests.

// messages: the contents of a messages.json file.
export function createI18n(messages, fallback = {}) {
  return {
    getMessage(key, values = []) {
      const entry = messages[key] ?? fallback[key];
      return entry?.message.replace(/\$([1-9])/g, (_, i) => [values].flat()[i - 1] ?? "") ?? "";
    },
  };
}
