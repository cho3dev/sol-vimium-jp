// Lets content scripts search by romaji (background_scripts/migemo.js) and by meaning
// (background_scripts/meanings.js). Asking for a pattern
// is asynchronous, but find mode builds its regular expression synchronously, so callers first
// await prepare(), and then get() returns the pattern at once.
const MigemoClient = {
  // text -> { direct, related }. Each is the source of a regular expression, or null.
  patterns: new Map(),

  // The query as find mode searches for it: without flags such as \c.
  stripFlags(query) {
    return query.replace(/\\[rRcCmM]/g, "");
  },

  // Loads the dictionaries before the user has typed anything, since the browser stops the background
  // page, and drops them, when it's idle.
  warmUp() {
    if (Settings.get("migemo") || Settings.get("meaningsInFindMode")) {
      chrome.runtime.sendMessage({ handler: "getSearchPatterns", text: "" })?.catch?.(() => {});
    }
  },

  async prepare(query) {
    const text = this.stripFlags(query || "");
    if (text.length < 2 || text.length > 60 || this.patterns.has(text)) {
      return;
    }
    let pattern;
    try {
      pattern = await chrome.runtime.sendMessage({ handler: "getSearchPatterns", text });
    } catch {
      // The extension was reloaded or the service worker is gone. Search for the plain text.
      return;
    }
    if (this.patterns.size > 200) {
      this.patterns.clear();
    }
    this.patterns.set(text, pattern ?? {});
  },

  // The text itself, and the Japanese which it could stand for as romaji.
  get(text) {
    return Settings.get("migemo") ? this.patterns.get(text)?.direct ?? null : null;
  },

  // Other words with the same meaning, in Japanese and in English.
  getRelated(text) {
    return Settings.get("meaningsInFindMode") ? this.patterns.get(text)?.related ?? null : null;
  },
};

globalThis.MigemoClient = MigemoClient;
