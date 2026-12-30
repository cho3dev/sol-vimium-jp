//
// This controls the contents of the Vomnibar iframe. We use an iframe to avoid changing the
// selection on the page (useful for bookmarklets), ensure that the Vomnibar style is unaffected by
// the page, and simplify key handling in vimium_frontend.js
//

import "../lib/types.js";
import "../lib/i18n.js";
import "../lib/utils.js";
import "../lib/url_utils.js";
import "../lib/settings.js";
import "../lib/keyboard_utils.js";
import "../lib/dom_utils.js";
import "../lib/handler_stack.js";
import * as UIComponentMessenger from "./ui_component_messenger.js";
import {
  filterCopies,
  filterHeadings,
  filterSentences,
  maxSentences,
} from "./page_list_filter.js";
import { getKind, showKindIcon } from "./kind_icons.js";
import { canHaveDetail, detailToHtml, getDetail, showsText } from "./list_detail.js";
import * as userSearchEngines from "../background_scripts/user_search_engines.js";

// The command which opens each list: in the current tab, in a new one, and in a split view. The name of the list has its key in front.
const commandsByCompleter = {
  bookmarks: [
    "Vomnibar.activateBookmarks",
    "Vomnibar.activateBookmarksInNewTab",
    "Vomnibar.activateBookmarksInSplitView",
  ],
  commands: ["Vomnibar.activateCommandSelection"],
  copies: ["Vomnibar.activateCopies"],
  headings: ["Vomnibar.activateHeadings"],
  notes: ["Vomnibar.activateNotes"],
  omni: ["Vomnibar.activate", "Vomnibar.activateInNewTab", "Vomnibar.activateInSplitView"],
  pages: ["Vomnibar.activateReadPages"],
  sentences: ["Vomnibar.activateSentences"],
  tabs: ["Vomnibar.activateTabSelection", null, "Vomnibar.activateTabSelectionInSplitView"],
  tabText: ["Vomnibar.activateTabText"],
};

// The titles stand out in these lists.
const listsWithGrayUrls = ["omni", "tabs", "bookmarks"];

// An instance of VomnibarUI. Exported for use by tests.
export let ui;

// Used for tests.
export function reset() {
  ui = null;
}

export async function activate(options) {
  Utils.assertType(VomnibarShowOptions, options || {});
  await Settings.onLoaded();
  userSearchEngines.set(Settings.get("searchEngines"));

  const defaults = {
    completer: "omni",
    query: "",
    newTab: false,
    splitView: false,
    selectFirst: false,
    keyword: null,
    prefixCount: 1,
  };

  options = Object.assign(defaults, options);

  if (ui == null) {
    ui = new VomnibarUI();
  }
  ui.setCompleterName(options.completer);
  ui.setPageItems(options.headings ?? options.sentences ?? options.copies);
  ui.refreshCompletions();
  ui.setInitialSelectionValue(options.selectFirst ? 0 : -1);
  ui.setTarget(options.splitView ? "split" : options.newTab ? "tab" : "current");
  ui.updateLook();
  ui.setQuery(options.query);
  ui.setPrefixCount(options.prefixCount);
  ui.setActiveUserSearchEngine(userSearchEngines.keywordToEngine[options.keyword]);
  if (options.typedText) {
    ui.input.value += options.typedText;
    // onInput calls update().
    await ui.onInput();
    return;
  }
  // Use await here for vomnibar_test.js, so that this page doesn't get unloaded while a test is
  // running.
  await ui.update();
  if (options.selected) {
    ui.select(options.selected);
  }
}

class VomnibarUI {
  constructor() {
    this.onKeyEvent = this.onKeyEvent.bind(this);
    this.onInput = this.onInput.bind(this);
    this.update = this.update.bind(this);
    this.onHiddenCallback = null;
    this.initDom();
    // The user's custom search engine, if they have prefixed their query with the keyword for one
    // of their search engines.
    this.activeUserSearchEngine = null;
    // Used for synchronizing requests and responses to the background page.
    this.lastRequestId = null;
  }

  setQuery(query) {
    this.input.value = query;
  }
  setActiveUserSearchEngine(userSearchEngine) {
    this.activeUserSearchEngine = userSearchEngine;
  }
  setInitialSelectionValue(initialSelectionValue) {
    this.initialSelectionValue = initialSelectionValue;
  }
  // Where to open the selected entry: "current", "tab" or "split".
  setTarget(target) {
    this.target = target;
  }

  // name: one of [omni, bookmarks, commands, tabs].
  setCompleterName(name) {
    this.completerName = name;
    this.isFloating = Settings.get("movePageWithList") && ["headings", "sentences"].includes(name);
    this.box.classList.toggle("floating", this.isFloating);
    this.box.classList.toggle("one-kind", name !== "omni");
    this.box.classList.toggle("tabs", name === "tabs");
    this.box.classList.toggle("sentences", name === "sentences");
    this.box.classList.toggle("gray-urls", listsWithGrayUrls.includes(name));
    const placeholder = name === "omni" ? "" : I18n.get(`vomnibar_${name}`);
    this.input.setAttribute("placeholder", placeholder);
    this.reset();
  }

  // The page's own part of the look: how dark the list is, and its name with its key.
  updateLook() {
    const darkness = Number(Settings.get("listDarkness")) || 100;
    this.box.style.setProperty("--opacity", String(Math.min(100, Math.max(50, darkness)) / 100));
    this.updateName();
  }

  async updateName() {
    const { completerName } = this;
    const name = I18n.get(`list_${completerName}`);
    this.listName.textContent = name;
    const names = commandsByCompleter[completerName];
    const command = names[["current", "tab", "split"].indexOf(this.target)] ?? names[0];
    const { commandToOptionsToKeys } = await chrome.storage.session.get("commandToOptionsToKeys");
    const key = commandToOptionsToKeys?.[command]?.[""]?.[0];
    if (key && this.completerName === completerName) {
      const keyElement = document.createElement("kbd");
      keyElement.textContent = key;
      this.listName.replaceChildren(keyElement, name);
    }
  }

  // The keys which work now, below the list.
  updateKeys() {
    const isLink = this.completions[this.selection]?.isLink;
    const onEnter = isLink
      ? "list_open"
      : this.target === "split"
      ? "list_chooseForSplitView"
      : "list_choose";
    const keys = [
      ["Ctrl+J K", I18n.get("list_move")],
      ["Enter", I18n.get(onEnter)],
      isLink && ["Ctrl+Enter", I18n.get("list_onlyGo")],
      // The other lists show a picture, which fits.
      this.isDetailShown() && showsText(this.completerName) && ["Ctrl+D U", I18n.get("list_scrollDetail")],
      this.canRemoveSelected() && ["Shift+Delete", I18n.get("list_remove")],
      ["Esc", I18n.get("list_close")],
    ].filter(Boolean);
    this.keysLabel.replaceChildren(...keys.map(([key, label]) => {
      const element = document.createElement("span");
      const keyElement = document.createElement("kbd");
      keyElement.textContent = key;
      element.append(keyElement, label);
      return element;
    }));
  }

  // The page's headings or sentences, or what the user has copied. This lists them itself rather than
  // asking the background page.
  setPageItems(items) {
    this.pageItems = items;
  }

  isPageList() {
    return ["headings", "sentences", "copies"].includes(this.completerName);
  }

  setPrefixCount(prefixCount) {
    this.prefixCount = prefixCount;
  }

  // True if the user has entered the keyword of one of their custom search engines.
  isUserSearchEngineActive() {
    return this.activeUserSearchEngine != null;
  }

  // The sequence of events when the vomnibar is hidden:
  // 1. Post a "hide" message to the host page.
  // 2. The host page hides the vomnibar.
  // 3. When that page receives the focus, it posts back a "hidden" message.
  // 4. Only once the "hidden" message is received here is onHiddenCallback called.
  //
  // This ensures that the vomnibar is actually hidden before any new tab is created, and avoids
  // flicker after opening a link in a new tab then returning to the original tab. See #1485.
  hide(onHiddenCallback = null) {
    this.saveList();
    if (this.isFloating && !onHiddenCallback) {
      UIComponentMessenger.postMessage({ name: "cancelPreview" });
    }
    this.onHiddenCallback = onHiddenCallback;
    this.input.blur();
    this.reset();
    // Wait until this iframe's DOM has been rendered before hiding the iframe. This is to prevent
    // Chrome caching the previous visual state of the vomnibar iframe. See #4708.
    setTimeout(() => {
      UIComponentMessenger.postMessage({ name: "hide" });
    }, 0);
  }

  // Keeps what's in the list, for opening it again with `g.`. See Vomnibar.resume().
  saveList() {
    const query = (this.previousInputValue ?? this.input.value).trim();
    if (
      query === "" || this.completerName === "commands" || chrome.extension.inIncognitoContext
    ) {
      return;
    }
    const lastList = {
      completer: this.completerName,
      query,
      newTab: this.target === "tab",
      splitView: this.target === "split",
      selectFirst: this.initialSelectionValue === 0,
      selected: this.getKey(this.completions[this.selection]),
    };
    if (this.isUserSearchEngineActive()) {
      lastList.keyword = this.activeUserSearchEngine.keyword;
    }
    chrome.storage.session.set({ lastList });
  }

  // What tells an entry of the list from the others, the next time that it's opened.
  getKey(completion) {
    if (!completion) {
      return null;
    }
    const { headingIndex, sentenceIndex, copyId, noteId, tabId, url } = completion;
    return { headingIndex, sentenceIndex, copyId, noteId, tabId, url };
  }

  select(key) {
    const index = this.completions.findIndex((completion) =>
      Object.entries(this.getKey(completion)).every(([name, value]) => value === key[name])
    );
    if (index >= 0) {
      this.selection = index;
      this.updateSelection();
    }
  }

  onHidden() {
    // The user may have clicked on the page.
    this.saveList();
    this.onHiddenCallback?.();
    this.onHiddenCallback = null;
    if (this.isFloating) {
      UIComponentMessenger.postMessage({ name: "endPreview" });
    }
    this.reset();
  }

  reset() {
    this.input.value = "";
    this.completions = [];
    this.completionList.classList.toggle("page-list", this.isPageList());
    this.countLabel.textContent = "";
    this.kindLabel.textContent = "";
    this.positionLabel.textContent = "";
    this.renderCompletions(this.completions);
    this.previousInputValue = null;
    this.activeUserSearchEngine = null;
    this.selection = this.initialSelectionValue;
    this.seenTabToOpenCompletionList = false;
    this.lastRequestId = null;
    this.hasMoved = false;
    this.previewedIndex = null;
    this.details = new Map();
    this.hideDetail();
  }

  hideDetail() {
    this.detailId = null;
    this.detail.replaceChildren();
    this.box.classList.remove("with-detail");
    this.updateKeys();
  }

  // Shows what's in the selected entry next to the list: what a tab looks like, or a text.
  async updateDetail() {
    const completion = this.completions[this.selection];
    if (this.isFloating || !canHaveDetail(this.completerName, completion)) {
      this.hideDetail();
      return;
    }
    const id = this.detailId = Utils.createUniqueId();
    const isCurrent = () => this.detailId === id;
    if (showsText(this.completerName)) {
      await this.updateText(completion, isCurrent);
    } else {
      await this.updatePicture(completion, isCurrent);
    }
  }

  async updateText(completion, isCurrent) {
    const query = this.input.value;
    // Without this, what's in the last entry would seem to be in this one.
    const timerId = setTimeout(() => {
      if (isCurrent()) {
        this.showDetail({ note: I18n.get("detail_loading") });
      }
    }, 150);
    const detail = await this.readDetail(completion, isCurrent);
    const html = detail?.text
      ? await detailToHtml(detail.text, query, this.completerName)
      : null;
    clearTimeout(timerId);
    // The user may have gone on meanwhile.
    if (isCurrent()) {
      const { title, picture } = detail;
      this.showDetail({ title, picture, html, note: I18n.get("detail_noTabText") });
    }
  }

  async updatePicture(completion, isCurrent) {
    const detail = await this.readDetail(completion, isCurrent);
    if (isCurrent()) {
      const { title = completion.title, picture } = detail;
      const note = picture ? null : I18n.get("detail_noPicture");
      this.showDetail({ title, picture, note });
    }
  }

  // Returns null if the user has gone on before this started. Reading a long page takes a while, so
  // this waits until the user stops at an entry, and keeps the texts until the list closes.
  async readDetail(completion, isCurrent) {
    const { copyId, tabId } = completion;
    const key = copyId ?? tabId;
    if (this.details.has(key)) {
      return this.details.get(key);
    }
    if (copyId == null) {
      await new Promise((resolve) => setTimeout(resolve, 80));
      if (!isCurrent()) {
        return null;
      }
    }
    const detail = await getDetail(this.completerName, completion, this.pageItems);
    if (detail.text || detail.picture) {
      this.details.set(key, detail);
    }
    return detail;
  }

  showDetail({ title, picture, html, note }) {
    const create = (name, className) => {
      const element = document.createElement(name);
      element.className = className;
      return element;
    };
    const titleElement = create("div", "detail-title");
    titleElement.textContent = title ?? "";
    const parts = [titleElement];
    if (picture) {
      const image = create("img", "detail-picture");
      image.src = picture;
      parts.push(image);
    }
    if (html) {
      const text = create("div", "detail-text");
      text.innerHTML = html;
      parts.push(text);
    } else if (note) {
      const noteElement = create("div", "detail-note");
      noteElement.textContent = note;
      parts.push(noteElement);
    }
    this.detail.replaceChildren(...parts);
    this.detail.scrollTop = 0;
    this.box.classList.add("with-detail");
    this.updateKeys();
  }

  // Has the page go to the selected entry. When the list opens, the page stays where it is until the
  // user types something or moves the selection.
  updatePreview() {
    const { headingIndex, sentenceIndex } = this.completions[this.selection] ?? {};
    const isShown = this.hasMoved || this.input.value.trim() !== "";
    const index = isShown ? headingIndex ?? sentenceIndex ?? null : null;
    if (index === this.previewedIndex) {
      return;
    }
    this.previewedIndex = index;
    UIComponentMessenger.postMessage(
      index === null
        ? { name: "restorePreview" }
        : { name: "preview", completer: this.completerName, index },
    );
  }

  updateSelection() {
    // For suggestions from custom search engines, we copy the suggestion's text into the input when
    // the suggestion is selected, and revert when it is not. This allows the user to select a
    // suggestion and then continue typing.
    const completion = this.completions[this.selection];
    const shouldReplaceInputWithSuggestion = this.selection >= 0 &&
      completion.insertText != null;
    if (shouldReplaceInputWithSuggestion) {
      if (this.previousInputValue == null) {
        this.previousInputValue = this.input.value;
      }
      this.input.value = completion.insertText;
    } else if (this.previousInputValue != null) {
      this.input.value = this.previousInputValue;
      this.previousInputValue = null;
    }

    // Highlight the selected entry.
    for (const [i, el] of Object.entries(this.completionList.children)) {
      el.className = i == this.selection ? "selected" : "";
    }
    this.completionList.children[this.selection]?.scrollIntoView?.({ block: "nearest" });
    const { length } = this.completions;
    // The icons may not speak for themselves.
    this.kindLabel.textContent =
      this.completionList.children[this.selection]?.querySelector(".kind")?.title ?? "";
    this.positionLabel.textContent = length > 0 ? `${this.selection + 1}/${length}` : "";
    if (this.isFloating) {
      this.updatePreview();
    }
    this.updateDetail();
    this.updateKeys();
  }

  // Returns the user's action ("up", "down", "tab", etc, or null) based on their keypress. We
  // support the arrow keys and various other shortcuts, and this function hides the event-decoding
  // complexity.
  actionFromKeyEvent(event) {
    const key = KeyboardUtils.getKeyChar(event);
    // Handle <Enter> on "keypress", and other events on "keydown". This avoids interence with CJK
    // translation (see #2915 and #2934).
    if ((event.type === "keypress") && (key !== "enter")) {
      return null;
    }
    if ((event.type === "keydown") && (key === "enter")) {
      return null;
    }
    if (KeyboardUtils.isEscape(event)) {
      return "dismiss";
    } else if (
      (key === "up") ||
      (event.shiftKey && (event.key === "Tab")) ||
      (event.ctrlKey && ((key === "k") || (key === "p")))
    ) {
      return "up";
    } else if ((event.key === "Tab") && !event.shiftKey) {
      return "tab";
    } else if (
      (key === "down") ||
      (event.ctrlKey && ((key === "j") || (key === "n")))
    ) {
      return "down";
    } else if (event.ctrlKey && ["d", "u"].includes(key) && this.isDetailShown()) {
      return key === "d" ? "detail-down" : "detail-up";
    } else if (event.ctrlKey && (key === "enter")) {
      return "ctrl-enter";
    } else if (event.key === "Enter") {
      return "enter";
    } else if ((event.key === "Delete") && event.shiftKey && !event.ctrlKey && !event.altKey) {
      return "remove";
    } else if (KeyboardUtils.isBackspace(event)) {
      return "delete";
    }

    return null;
  }

  async onKeyEvent(event) {
    let action = this.actionFromKeyEvent(event);
    // The Delete key of a Mac arrives as Backspace.
    const isMacDelete = action === "delete" && event.shiftKey && event.key === "Backspace" &&
      KeyboardUtils.platform === "Mac";
    if (isMacDelete && this.canRemoveSelected()) {
      action = "remove";
    }
    if (!action) {
      return;
    }

    if (action === "dismiss") {
      this.hide();
    } else if (["tab", "down"].includes(action)) {
      if (
        (action === "tab") &&
        (this.completerName === "omni") &&
        !this.seenTabToOpenCompletionList &&
        (this.completions.length === 0) &&
        (this.input.value.trim().length === 0)
      ) {
        this.seenTabToOpenCompletionList = true;
        this.update();
      } else if (this.completions.length > 0) {
        this.selection += 1;
        if (this.selection === this.completions.length) {
          this.selection = this.initialSelectionValue;
        }
        this.hasMoved = true;
        this.updateSelection();
      }
    } else if (action === "up") {
      this.hasMoved = true;
      this.selection -= 1;
      if (this.selection < this.initialSelectionValue) {
        this.selection = this.completions.length - 1;
      }
      this.updateSelection();
    } else if (action === "enter") {
      await this.handleEnterKey(event);
    } else if (action === "ctrl-enter" && this.completions[this.selection]?.isLink) {
      // Go to the heading or sentence without opening its link.
      await this.handleEnterKey(event);
    } else if (action === "ctrl-enter") {
      // Populate the vomnibar with the current selection's URL.
      if (
        !this.isUserSearchEngineActive() && this.completerName !== "commands" &&
        !this.isPageList() &&
        (this.selection >= 0)
      ) {
        if (this.previousInputValue == null) {
          this.previousInputValue = this.input.value;
        }
        this.input.value = this.completions[this.selection]?.url;
        this.input.scrollLeft = this.input.scrollWidth;
      }
    } else if (action === "delete") {
      if (this.isUserSearchEngineActive() && (this.input.selectionEnd === 0)) {
        // Normally, with custom search engines, the keyword (e.g. the "w" of "w query terms") is
        // suppressed. If the cursor is at the start of the input, then reinstate the keyword (the
        // "w").
        const keyword = this.activeUserSearchEngine.keyword;
        this.input.value = keyword + this.input.value.trimStart();
        this.input.selectionStart = this.input.selectionEnd = keyword.length;
        this.activeUserSearchEngine = null;
        this.update();
      } else if (this.seenTabToOpenCompletionList && (this.input.value.trim().length === 0)) {
        this.seenTabToOpenCompletionList = false;
        this.update();
      } else {
        return; // Do not suppress event.
      }
    } else if (action === "detail-down" || action === "detail-up") {
      const step = this.detail.clientHeight / 2;
      this.detail.scrollTop += action === "detail-down" ? step : -step;
    } else if (action === "remove" && this.canRemoveSelected()) {
      this.removeSelected();
    }

    event.stopImmediatePropagation();
    event.preventDefault();
  }

  isDetailShown() {
    return this.box.classList.contains("with-detail");
  }

  canRemoveSelected() {
    const { tabId, copyId, noteId } = this.completions[this.selection] ?? {};
    return copyId != null || noteId != null || (Settings.get("closeTabsInList") && tabId != null);
  }

  // Closes the selected tab, or forgets the selected text. The list stays open so that the user can go
  // on to the next one.
  async removeSelected() {
    if (this.isRemoving) {
      return;
    }
    this.isRemoving = true;
    const { selection } = this;
    try {
      const { tabId, copyId, noteId } = this.completions[selection];
      if (copyId != null) {
        await chrome.runtime.sendMessage({ handler: "removeCopiedText", id: copyId });
        this.pageItems = this.pageItems.filter(({ id }) => id !== copyId);
      } else if (noteId != null) {
        await chrome.runtime.sendMessage({ handler: "removeNote", id: noteId });
      } else {
        await chrome.runtime.sendMessage({ handler: "closeTab", id: tabId });
      }
      await this.updateCompletions();
      this.selection = Math.min(selection, this.completions.length - 1);
      this.updateSelection();
    } finally {
      this.isRemoving = false;
    }
  }

  async handleEnterKey(event) {
    const isPrimarySearchSuggestion = (c) => c?.isPrimarySuggestion && c?.isCustomSearch;
    if (this.isPageList()) {
      // The letters typed last may still be on their way through the dictionary.
      event.preventDefault();
      await this.pendingUpdate;
    }
    let query = this.input.value.trim();

    // Note that it's possible that this.completions is empty. This can happen in practice if the
    // user hits enter quickly after loading the vomnibar, before the filterCompletions request to
    // the background page finishes.
    const waitingOnCompletions = this.completions.length == 0;
    const completion = this.completions[this.selection];

    const hasModifier = event.shiftKey || event.ctrlKey || event.altKey || event.metaKey;
    const isOnlyGoing = this.isPageList() && event.ctrlKey;
    const target = isOnlyGoing ? "none" : hasModifier ? "tab" : this.target;

    // If the user types something and hits enter without selecting a completion from the list,
    // then:
    //   - If they've activated a custom search engine in the Vomnibar, launch that search using the
    //     typed-in query.
    //   - Otherwise, open the query as a URL or create a default search as appropriate.
    //
    //  When launching a query in a custom search engine, the user may have typed more text than
    //  that which is included in the URL associated with the primary suggestion, because the
    //  suggestions are updated asynchronously. Therefore, to avoid a race condition, we construct
    //  the search URL from the actual contents of the input (query).
    if (this.completerName === "pages" && this.selection != -1 && query.length > 0) {
      await searchForOnOpening(query);
    }

    if (waitingOnCompletions || this.selection == -1) {
      // <Enter> on an empty query is a no-op.
      if (query.length == 0) {
        return;
      }

      // If the user typed a custom search engine keyword, use that directly. This handles the race
      // condition where the user hits Enter before the async completions response arrives
      // (waitingOnCompletions).
      if (this.isUserSearchEngineActive()) {
        query = UrlUtils.createSearchUrl(query, this.activeUserSearchEngine.url);
        this.hide(() => this.launchUrl(query, target));
        return;
      }

      // <Enter> with no selection on a completer other than "omni" is a no-op.
      if (this.completerName != "omni") {
        return;
      }

      const firstCompletion = this.completions[0];
      const isPrimary = isPrimarySearchSuggestion(firstCompletion);
      if (isPrimary) {
        query = UrlUtils.createSearchUrl(query, firstCompletion.searchUrl);
        await this.launchUrl(query);
      } else {
        // If the query looks like a URL, try to open it directly. Otherwise, pass the query to
        // the user's default search engine.
        // TODO(philc):
        const isUrl = await UrlUtils.isUrl(query);
        if (isUrl) {
          this.hide(() => this.launchUrl(query, target));
        } else {
          this.hide(() =>
            chrome.runtime.sendMessage(
              target === "split"
                ? { handler: "openUrlInSplitView", url: query }
                : { handler: "launchSearchQuery", query, openInNewTab: target === "tab" },
            )
          );
        }
      }
    } else if (isPrimarySearchSuggestion(completion)) {
      query = UrlUtils.createSearchUrl(query, completion.searchUrl);
      this.hide(() => this.launchUrl(query, target));
    } else if (completion.command) {
      this.hide(async () => {
        await chrome.runtime.sendMessage({
          handler: "runNormalModeCommand",
          command: completion.command.registryEntry,
          count: this.prefixCount,
        });
      });
    } else {
      this.hide(() => this.openCompletion(completion, target, query));
    }
  }

  // Return the background-page query corresponding to the current input state. In other words,
  // reinstate any search engine keyword which is currently being suppressed, and strip any prompted
  // text.
  getInputValueAsQuery() {
    const prefix = this.isUserSearchEngineActive() ? this.activeUserSearchEngine.keyword + " " : "";
    return prefix + this.input.value;
  }

  async updatePageList() {
    const requestId = Utils.createUniqueId();
    this.lastRequestId = requestId;
    const filters = { headings: filterHeadings, sentences: filterSentences, copies: filterCopies };
    const filter = filters[this.completerName];
    const { completions, selection, count } = await filter(this.pageItems, this.input.value);
    if (this.lastRequestId != requestId) {
      return;
    }
    this.completions = completions;
    this.selection = selection;
    this.renderCompletions(completions);
    this.updateSelection();
    if (this.completerName === "sentences" && this.input.value.trim() !== "") {
      this.countLabel.textContent = count > maxSentences
        ? I18n.get("sentences_firstOf", maxSentences, count)
        : I18n.count("sentences_count", count);
    } else {
      this.countLabel.textContent = "";
    }
  }

  async updateCompletions() {
    if (this.isPageList()) {
      return await (this.pendingUpdate = this.updatePageList());
    }
    const requestId = Utils.createUniqueId();
    this.lastRequestId = requestId;
    const query = this.getInputValueAsQuery();
    const queryTerms = query.trim().split(/\s+/).filter((s) => s.length > 0);

    const results = await chrome.runtime.sendMessage({
      handler: "filterCompletions",
      completerName: this.completerName,
      queryTerms,
      query,
      seenTabToOpenCompletionList: this.seenTabToOpenCompletionList,
    });

    // Ensure that no new filter requests have gone out while waiting for this result.
    if (this.lastRequestId != requestId) {
      return;
    }

    this.completions = results;
    this.selection = this.completions[0]?.autoSelect ? 0 : this.initialSelectionValue;
    this.renderCompletions(this.completions);
    this.selection = Math.min(
      this.completions.length - 1,
      Math.max(this.initialSelectionValue, this.selection),
    );
    this.updateSelection();
  }

  renderCompletions(completions) {
    this.completionList.innerHTML = completions.map((c) => `<li>${c.html}</li>`).join("\n");
    if (this.completerName === "omni") {
      for (const [index, entry] of [...this.completionList.children].entries()) {
        const source = entry.querySelector(".source + .source");
        if (source) {
          showKindIcon(source, getKind(completions[index]));
        }
      }
    }
    this.completionList.style.display = completions.length > 0 ? "block" : "";
  }

  refreshCompletions() {
    if (this.isPageList()) {
      return;
    }
    chrome.runtime.sendMessage({
      handler: "refreshCompletions",
      completerName: this.completerName,
    });
  }

  cancelCompletions() {
    if (this.isPageList()) {
      return;
    }
    // Let the background page's completer optionally abandon any pending query, because the user is
    // typing and another query will arrive soon.
    chrome.runtime.sendMessage({
      handler: "cancelCompletions",
      completerName: this.completerName,
    });
  }

  onInput() {
    this.seenTabToOpenCompletionList = false;
    this.cancelCompletions();

    // For custom search engines, we suppress the leading prefix (e.g. the "w" of "w query terms")
    // within the vomnibar input.
    if (
      !this.isPageList() && !this.isUserSearchEngineActive() &&
      this.getUserSearchEngineForQuery() != null
    ) {
      this.activeUserSearchEngine = this.getUserSearchEngineForQuery();
      const queryTerms = this.input.value.trim().split(/\s+/);
      this.input.value = queryTerms.slice(1).join(" ");
    }

    // If the user types, then don't reset any previous text, and reset the selection.
    if (this.previousInputValue != null) {
      this.previousInputValue = null;
      this.selection = -1;
    }
    return this.update();
  }

  // Returns the UserSearchEngine for the given query. Returns null if the query does not begin with
  // a keyword from one of the user's search engines.
  getUserSearchEngineForQuery() {
    // This logic is duplicated from SearchEngineCompleter.getEngineForQueryPrefix
    const parts = this.input.value.trimStart().split(/\s+/);
    // For a keyword "w", we match "w search terms" and "w ", but not "w" on its own.
    const keyword = parts[0];
    if (parts.length <= 1) {
      return null;
    }
    // Don't match queries for built-in properties like "constructor". See #4396.
    if (Object.hasOwn(userSearchEngines.keywordToEngine, keyword)) {
      return userSearchEngines.keywordToEngine[keyword];
    }
    return null;
  }

  async update() {
    await this.updateCompletions();
    this.input.focus();
  }

  openCompletion(completion, target, query) {
    if (completion.headingIndex != null) {
      UIComponentMessenger.postMessage({
        name: "goToHeading",
        index: completion.headingIndex,
        target,
      });
    } else if (completion.sentenceIndex != null) {
      UIComponentMessenger.postMessage({
        name: "goToSentence",
        index: completion.sentenceIndex,
        query,
        target,
      });
    } else if (completion.copyId != null) {
      UIComponentMessenger.postMessage({ name: "copyAgain", id: completion.copyId });
    } else if (completion.noteId != null) {
      const openInNewTab = target === "tab";
      chrome.runtime.sendMessage({ handler: "goToNote", id: completion.noteId, openInNewTab });
    } else if (this.completerName === "tabText") {
      chrome.runtime.sendMessage({ handler: "goToTabText", id: completion.tabId, query });
    } else if (completion.description == "tab") {
      const handler = target === "split" ? "openTabInSplitView" : "selectSpecificTab";
      chrome.runtime.sendMessage({ handler, id: completion.tabId });
    } else {
      this.launchUrl(completion.url, target);
    }
  }

  async launchUrl(url, target) {
    // If the URL is a bookmarklet (so, prefixed with "javascript:"), then always open it in the
    // current tab.
    if (UrlUtils.hasJavascriptProtocol(url)) {
      target = "current";
    }
    const handlers = { tab: "openUrlInNewTab", split: "openUrlInSplitView" };
    await chrome.runtime.sendMessage({ handler: handlers[target] ?? "openUrlInCurrentTab", url });
  }

  initDom() {
    this.box = document.getElementById("vomnibar");

    this.input = this.box.querySelector("input");
    this.countLabel = this.box.querySelector("#count");
    this.kindLabel = this.box.querySelector("#kind");
    this.positionLabel = this.box.querySelector("#position");
    this.listName = this.box.querySelector("#list-name");
    this.keysLabel = this.box.querySelector("#list-keys");
    this.input.addEventListener("input", this.onInput);
    this.input.addEventListener("keydown", this.onKeyEvent);
    this.input.addEventListener("keypress", this.onKeyEvent);
    this.completionList = this.box.querySelector("ul");
    this.detail = this.box.querySelector("#detail");
    this.completionList.style.display = "";

    globalThis.addEventListener("focus", () => this.input.focus());
    // A click in the vomnibar itself refocuses the input.
    this.box.addEventListener("click", (event) => {
      this.input.focus();
      return event.stopImmediatePropagation();
    });
    // A click anywhere else hides the vomnibar.
    document.addEventListener("click", () => this.hide());
  }
}

function init() {
  UIComponentMessenger.init();
  UIComponentMessenger.registerHandler(function (event) {
    switch (event.data.name) {
      case "hide":
        ui?.hide();
        break;
      case "hidden":
        ui?.onHidden();
        break;
      case "activate": {
        const options = Object.assign({}, event.data);
        delete options.name;
        activate(options);
        break;
      }
      default:
        Utils.assert(false, "Unrecognized message type.", event.data);
    }
  });
}

const testEnv = globalThis.window == null ||
  globalThis.window.location.search.includes("dom_tests=true");
if (!testEnv) {
  document.addEventListener("DOMContentLoaded", async () => {
    await Settings.onLoaded();
    DomUtils.injectUserCss(); // Manually inject custom user styles.
  });
  init();
}

// Makes this the last search, so that n goes to where the text is on the page being opened.
async function searchForOnOpening(query) {
  const key = "findModeRawQueryList";
  const queries = (await chrome.storage.session.get(key))[key] ?? [];
  const term = query.trim().split(/\s+/)[0];
  await chrome.storage.session.set({
    [key]: [term, ...queries.filter((q) => q !== term)].slice(0, 50),
  });
}
