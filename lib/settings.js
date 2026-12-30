// The possible destinations for new tabs opened using Vimium's `createTab` command.
const newTabDestinations = {
  browserNewTabPage: "browserNewTabPage",
  vimiumNewTabPage: "vimiumNewTabPage",
  customUrl: "customUrl",
};

const vimiumNewTabPageUrl = "https://vimium.github.io/new-tab/";

// The version of Vimium this fork is based on. Settings are stored with this version rather than the
// fork's own, which starts again from 0.1, so that the migrations below don't take new settings for
// ancient ones. It also means a backup of Vimium's settings can be loaded here.
const vimiumBaseVersion = "2.4.2";

const defaultOptions = {
  scrollStepSize: 60,
  smoothScroll: true,
  keyMappings: "# Insert your preferred key mappings here.",
  linkHintCharacters: "sadfjklewcmpgh",
  linkHintNumbers: "0123456789",
  filterLinkHints: false,
  // Whether romaji also matches Japanese, in find mode, link hints and the Vomnibar.
  migemo: true,
  // Whether text typed with the Japanese input left on is searched for in the same way, and whether
  // the keys for commands work then too.
  japaneseInput: true,
  // Where a search also finds other words with the same meaning, in Japanese and in English.
  meaningsInFindMode: true,
  meaningsInLinkHints: true,
  meaningsInVomnibar: true,
  meaningsInReadPages: true,
  meaningsInHeadings: true,
  meaningsInSentences: true,
  meaningsInCopies: true,
  meaningsInTabText: true,
  // Whether `ga` searches the text of the open tabs.
  tabTextSearch: true,
  // Whether `gd` closes tabs which show the same page as another one.
  closeDuplicateTabs: true,
  // Whether tabs can be closed from the Vomnibar's list.
  closeTabsInList: true,
  // Whether "." repeats the last command.
  repeatWithDot: true,
  // Whether `zx` hides bars, banners and dialogs which stay in place.
  hideFixedElements: true,
  // Whether `yc` also takes along what was copied with `ym` before it.
  collectForChat: true,
  // Whether `go` lists the page's headings.
  headingsList: true,
  // Whether `gl` lists the sentences of the page which match.
  sentenceList: true,
  // Whether choosing a heading or a sentence in those lists opens it if it's a link.
  openChosenLinks: true,
  // Whether `g.` opens the list which was closed last again.
  resumeList: true,
  // Whether `gn` goes through what `ga` found, across the tabs.
  walkTabMatches: true,
  // Whether `gy` lists what the user has copied, and whether that has what was copied with the
  // browser rather than with Vimium's commands.
  copyHistory: true,
  copyHistoryFromPages: true,
  // Whether `gv`, and `s` in visual mode, go to the text which the user types.
  jumpToSelect: true,
  // Whether `gr` guides the user's eyes through the text.
  paceReading: true,
  // Whether `gm` puts notes on paragraphs, and pages show them.
  notes: true,
  // Whether `t` in visual mode translates the selection.
  translateSelection: true,
  // Whether to keep small pictures of the tabs for the list of tabs.
  tabPictures: true,
  // Whether the Vomnibar shows what's in the selected entry.
  detailInList: true,
  // How dark the lists are, in percent. The page shows through the rest.
  listDarkness: 85,
  // Whether `+` and `-` in visual mode make the selection wider and narrower.
  expandSelection: true,
  // Whether the page moves along with the selection in the lists of `gl` and `go`.
  movePageWithList: true,
  // Whether w, e and b in visual mode know where Japanese words end.
  japaneseWords: true,
  // Whether to show the heading of the section which the user is reading. `zc` hides it too.
  currentSection: true,
  // Whether tabs can be given numbers.
  numberedTabs: true,
  // Whether `ya` copies a list of the open tabs.
  copyTabList: true,
  // Whether there are commands for showing two tabs side by side.
  splitView: true,
  // Whether the list of `o` has something in it before the user types.
  listBeforeTyping: true,
  // Whether the list of `o` has the tabs first, then sites, bookmarks and the history, and how many
  // entries of each.
  groupKinds: true,
  kindSize: 4,
  // Whether the names of folders are searched along with the bookmarks in them.
  bookmarkFolders: true,
  // Whether to show which keys can come next, after a pause in the middle of a command.
  showNextKeys: true,
  // The page to open after copying text to paste into an AI chat.
  aiChatUrl: "https://claude.ai/new",
  hideHud: false,
  hideUpdateNotifications: true,
  userDefinedLinkHintCss: `\
div > .vimiumHintMarker {
/* linkhint boxes */
background: -webkit-gradient(linear, left top, left bottom, color-stop(0%,#FFF785),
  color-stop(100%,#FFC542));
border: 1px solid #E3BE23;
}

div > .vimiumHintMarker span {
/* linkhint text */
color: black;
font-weight: bold;
font-size: 12px;
}

div > .vimiumHintMarker > .matchingCharacter {
}\
`,
  // Default exclusion rules.
  exclusionRules: [
    // Disable Vimium on Gmail.
    {
      passKeys: "",
      pattern: "https?://mail.google.com/*",
    },
  ],

  // NOTE: If a page contains both a single angle-bracket link and a double angle-bracket link,
  // then in most cases the single bracket link will be "prev/next page" and the double bracket
  // link will be "first/last page", so we put the single bracket first in the pattern string so
  // that it gets searched for first.

  // "\bprev\b,\bprevious\b,\bback\b,<,‹,←,«,≪,<<"
  previousPatterns: "prev,previous,back,older,<,\u2039,\u2190,\xab,\u226a,<<",
  // "\bnext\b,\bmore\b,>,›,→,»,≫,>>"
  nextPatterns: "next,more,newer,>,\u203a,\u2192,\xbb,\u226b,>>",
  // default/fall back search engine
  searchUrl: "https://www.google.com/search?q=",
  // put in an example search engine
  searchEngines: `\
w: https://www.wikipedia.org/w/index.php?title=Special:Search&search=%s Wikipedia

# More examples.
#
# (Vimium supports search completion Wikipedia, as
# above, and for these.)
#
# g: https://www.google.com/search?q=%s Google
# l: https://www.google.com/search?q=%s&btnI I'm feeling lucky...
# y: https://www.youtube.com/results?search_query=%s Youtube
# gm: https://www.google.com/maps?q=%s Google maps
# b: https://www.bing.com/search?q=%s Bing
# d: https://duckduckgo.com/?q=%s DuckDuckGo
# az: https://www.amazon.com/s/?field-keywords=%s
# qw: https://www.qwant.com/?q=%s Qwant\
`,
  newTabDestination: newTabDestinations.browserNewTabPage,
  newTabCustomUrl: "",
  openVomnibarOnNewTabPage: true,
  grabBackFocus: false,
  regexFindMode: false,
  waitForEnterForFilteredHints: true,
  helpDialog_showAdvancedCommands: false,
  ignoreKeyboardLayout: false,
};

/*
 * This class fetches and exposes the view over Vimium's settings data, which is stored in
 * chrome.storage. It merges the user's customizations into the default setting values.
 * It dispatches the "change" event when the settings have been changed.
 */
const Settings = {
  _settings: null,
  _chromeStorageListenerInstalled: false,

  defaultOptions,
  newTabDestinations,
  vimiumNewTabPageUrl,

  async onLoaded() {
    if (!this.isLoaded()) {
      await this.load();
    }
  },

  async chromeStorageOnChanged(_changes, area) {
    // We store data with keys [settings-v1, ...] into the local storage. Only broadcast an event if
    // the object stored with the settings key has changed.
    // We only store settings in the sync area, so storage.sync changes must be settings changes.
    if (area == "sync") {
      await this.load();
      this.dispatchEvent("change");
    }
  },

  async load() {
    // NOTE(philc): If we change the schema of the settings object in a backwards-incompatible way,
    // then we can fetch the whole storage object here and migrate any old settings the user has to
    // the new schema.
    if (!this._chromeStorageListenerInstalled) {
      this._chromeStorageListenerInstalled = true;
      chrome.storage.onChanged.addListener((changes, area) =>
        this.chromeStorageOnChanged(changes, area)
      );
    }

    let result = await chrome.storage.sync.get(null); // Get every key.
    result = this.migrateSettingsIfNecessary(result);
    result["settingsVersion"] = vimiumBaseVersion;
    this._settings = Object.assign(globalThis.structuredClone(defaultOptions), result);
  },

  isLoaded() {
    return this._settings != null;
  },

  get(key) {
    if (!this.isLoaded()) {
      throw new Error(`Getting the setting ${key} before settings have been loaded.`);
    }
    return globalThis.structuredClone(this._settings[key]);
  },

  async set(key, value) {
    if (!this.isLoaded()) {
      throw new Error(`Writing the setting ${key} before settings have been loaded.`);
    }
    this._settings[key] = value;
    await this.setSettings(this._settings);
  },

  getSettings() {
    return globalThis.structuredClone(this._settings);
  },

  migratePre2_0(settings) {
    // Prior to Vimium version 2.0.0:
    // - In chrome.storages.sync, the value of each setting was encoded as a JSON string using
    //   JSON.stringify. This was probably an artifact of originally using localStorage, but is no
    //   longer necessary now that chrome.storage exists and can store objects. Note that when
    //   exporting a backup of settings on the options page, the values were not encoded as JSON
    //   strings.
    // - We only stored the settingsVersion key in the JSON payload when a user exported a backup of
    //   their settings. It wasn't set when writing the settings to chrome.storage.sync.

    // NOTE(philc): We want to migrate settings which have JSON-encoded values. Based on the notes
    // above, that should mean we only need to migrate if the settings object is missing a
    // "settingsVersion" key.
    const shouldMigrate = settings["settingsVersion"] == null;
    if (!shouldMigrate) {
      return settings;
    }

    // Migration for v2.0.0: decode all values so that they're not JSON string encoded.
    const newSettings = {};
    for (const [k, v] of Object.entries(settings)) {
      // Most pre-2.0 settings were strings, but the global marks were stored as native values. See
      // #4323. So check the setting value's type before migrating.
      if (typeof v === "string") {
        newSettings[k] = JSON.parse(v);
      } else {
        newSettings[k] = v;
      }
    }
    // This key is no longer stored in our settings, but rather chrome.storage.session.
    delete newSettings.passNextKeyKeys;
    return newSettings;
  },

  migratePre2_4(settings) {
    const version = settings["settingsVersion"];
    // In 2.4 we added some new settings which control the URL that new tabs are opened in.
    const shouldMigrate = version && (Utils.compareVersions(version, "2.4") < 0);
    if (!shouldMigrate) {
      return settings;
    }
    const previousDefaultNewTabUrl = "about:newtab";
    if (!settings.newTabUrl || settings.newTabUrl == previousDefaultNewTabUrl) {
      // newTabUrl was absent (user never changed from the default, so it was pruned from storage)
      // or was explicitly set to the browser's default new tab URL.
      settings.newTabDestination = newTabDestinations.browserNewTabPage;
    } else if (settings.newTabUrl == "pages/blank.html") {
      // This was meant to be used as a blank page, but we no longer include this page in Vimium.
      // We use "vimium.github.io/new-tab/" instead.
      settings.newTabDestination = newTabDestinations.vimiumNewTabPage;
    } else if (settings.newTabUrl) {
      // It's some other custom URL the user has set.
      settings.newTabDestination = newTabDestinations.customUrl;
      settings.newTabCustomUrl = settings.newTabUrl;
    }
    delete settings.newTabUrl;
    return settings;
  },

  migratePre2_4_1(settings) {
    // In migratePre2_4, there was a bug: pre-2.4 users who had never changed their newTabUrl (which
    // defaulted to "about:newtab") were incorrectly given newTabDestination = "vimiumNewTabPage".
    // Fix this by setting newTabDestination = "browserNewTabPage" for any 2.4.0 user who hasn't set
    // their newTabDestination to something other than "vimiumNewTabPage" (the default value).
    const version = settings["settingsVersion"];
    // Only run this for users that went through the buggy 2.4.0 migration (version >= "2.4" but <
    // "2.4.1"). Users upgrading directly from pre-2.4 are handled correctly by the (since
    // corrected) migratePre2_4 and should not have this fixup applied.
    const shouldMigrate = version &&
      (Utils.compareVersions(version, "2.4") >= 0) &&
      (Utils.compareVersions(version, "2.4.1") < 0);
    if (!shouldMigrate) {
      return settings;
    }
    const dest = settings.newTabDestination;
    if (!dest || dest == newTabDestinations.vimiumNewTabPage) {
      settings.newTabDestination = newTabDestinations.browserNewTabPage;
    }
    return settings;
  },

  // Returns a settings object and performs any migrations required if the settings object is from
  // an older version of Vimium.
  migrateSettingsIfNecessary(settings) {
    settings = this.migratePre2_0(settings);
    settings = this.migratePre2_4(settings);
    settings = this.migratePre2_4_1(settings);
    return settings;
  },

  async setSettings(settings) {
    settings = this.migrateSettingsIfNecessary(settings);
    settings["settingsVersion"] = vimiumBaseVersion;
    const result = this.pruneOutDefaultValues(settings);
    // If, after pruning, some keys were removed because their values are now equal to the default
    // values, then explicitly clear those from storage. Otherwise they will remain.
    // NOTE(philc): This kind of sharp edge is a reason to switch to storing the settings object as
    // one big object, rather than as top-level keys in chrome.storage. The tradeoff is that each
    // value in chrome-storage has a maximum size.
    const resultKeys = Object.keys(result);
    const removedKeys = Object.keys(settings).filter((key) => !resultKeys.includes(key));
    await chrome.storage.sync.remove(removedKeys);
    await chrome.storage.sync.set(result);
    await this.load();
  },

  // Returns a new object, removing the keys from `settings` which are equal to the default values
  // for those keys.
  pruneOutDefaultValues(settings) {
    const clonedSettings = globalThis.structuredClone(settings);
    for (const [k, v] of Object.entries(settings)) {
      if (JSON.stringify(v) == JSON.stringify(defaultOptions[k])) {
        delete clonedSettings[k];
      }
    }
    return clonedSettings;
  },

  // Used only by tests.
  async clear() {
    this._settings = null;
    await chrome.storage.sync.clear();
  },
};

Object.assign(Settings, EventDispatcher);

globalThis.Settings = Settings;
