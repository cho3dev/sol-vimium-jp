// Lets content scripts use the romaji search in background_scripts/migemo.js. Asking for a pattern
// is asynchronous, but find mode builds its regular expression synchronously, so callers first
// await prepare(), and then get() returns the pattern at once.
const MigemoClient = {
  patterns: new Map(),

  // The query as find mode searches for it: without flags such as \c.
  stripFlags(query) {
    return query.replace(/\\[rRcCmM]/g, "");
  },

  async prepare(query) {
    const text = this.stripFlags(query || "");
    if (!Settings.get("migemo") || !/^[a-z]/i.test(text) || this.patterns.has(text)) {
      return;
    }
    let pattern = null;
    try {
      pattern = await chrome.runtime.sendMessage({ handler: "getMigemoPattern", text });
    } catch {
      // The extension was reloaded or the service worker is gone. Search for the plain text.
      return;
    }
    if (this.patterns.size > 200) {
      this.patterns.clear();
    }
    this.patterns.set(text, pattern ?? null);
  },

  get(text) {
    return Settings.get("migemo") ? this.patterns.get(text) ?? null : null;
  },
};

globalThis.MigemoClient = MigemoClient;
