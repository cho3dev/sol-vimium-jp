// Finds the tabs which show the same page as another one.

// Returns the tabs to close, so that one tab is left for each URL: the active one, or else the one
// used last. Tabs which are pinned or playing sound are never closed.
export function findDuplicates(tabs, getRecency) {
  const byUrl = new Map();
  for (const tab of tabs) {
    // The part after "#" stays, since many sites use it to say which page to show.
    const url = (tab.pendingUrl || tab.url || "").replace(/#$/, "");
    if (url !== "" && url !== "about:blank") {
      byUrl.set(url, [...(byUrl.get(url) ?? []), tab]);
    }
  }
  const isKept = (tab) => tab.active || tab.pinned || tab.audible;
  const duplicates = [];
  for (const sameTabs of byUrl.values()) {
    const others = sameTabs.filter((tab) => !isKept(tab))
      .sort((a, b) => getRecency(b.id) - getRecency(a.id));
    duplicates.push(...(others.length < sameTabs.length ? others : others.slice(1)));
  }
  return duplicates;
}
