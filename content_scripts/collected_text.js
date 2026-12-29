// What the user has copied with `ym`, for `yc` to put into the AI chat together. It's kept in memory
// only, and until the user hasn't added anything for a while, so that old text isn't sent by surprise.
const CollectedText = {
  key: "collectedText",
  maxAge: 30 * 60 * 1000,
  maxLength: 500000,
  separator: "\n---\n\n",
  // How many there were when `yc` was pressed in this frame.
  count: 0,

  isEnabled() {
    // Text from incognito windows shouldn't turn up in other ones.
    return Settings.get("collectForChat") && !chrome.extension.inIncognitoContext;
  },

  // Returns the texts, oldest first.
  async read() {
    if (!this.isEnabled()) {
      return [];
    }
    const collected = (await chrome.storage.session.get(this.key))?.[this.key];
    return collected && Date.now() - collected.time < this.maxAge ? collected.texts : [];
  },

  // Returns how many texts there are now.
  async add(text) {
    if (!this.isEnabled()) {
      return 0;
    }
    const texts = (await this.read()).filter((other) => other !== text);
    texts.push(text);
    while (texts.length > 1 && texts.reduce((sum, t) => sum + t.length, 0) > this.maxLength) {
      texts.shift();
    }
    await chrome.storage.session.set({ [this.key]: { time: Date.now(), texts } });
    return texts.length;
  },

  async clear() {
    this.count = 0;
    await chrome.storage.session.remove(this.key);
  },

  async updateCount() {
    this.count = (await this.read()).length;
  },
};

globalThis.CollectedText = CollectedText;
