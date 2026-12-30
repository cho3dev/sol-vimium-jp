// A centralized file of types which can be shared by both content scripts and background pages.

globalThis.VomnibarShowOptions = {
  // The name of the completer to fetch results from.
  completer: "string",
  // Text to prefill the Vomnibar with.
  query: "string",
  // Text the user typed while the Vomnibar was loading. Unlike `query`, it's handled as typing, so
  // e.g. a search engine keyword in it takes effect.
  typedText: "string",
  // The page's headings, for the "headings" completer. See Headings.collect().
  headings: null,
  // The page's sentences, for the "sentences" completer. See Sentences.collect().
  sentences: null,
  // What the user has copied, for the "copies" completer. See CopyHistory.collect().
  copies: null,
  // Which entry to select, as the Vomnibar page saved it when the list was closed.
  selected: null,
  // Whether to open the result in a new tab.
  newTab: "boolean",
  // Whether to open the result next to the current tab, in a split view.
  splitView: "boolean",
  // Whether to select the first entry.
  selectFirst: "boolean",
  // A keyword which will scope the search to a UserSearchEngine.
  keyword: "string",
  // The count typed before launching command mode, used to repeat the selected command.
  prefixCount: "number",
};
