//
// Shows two tabs side by side, in Chrome's split view. Based on a pull request for Vimium by
// Charalampos Kardaris: https://github.com/philc/vimium/pull/4966
//

import "../lib/url_utils.js";

// Changing split views takes Chrome 155.
export const isSupported = () => chrome.tabs.createSplit != null;

export const isSplit = (tab) => tab?.splitViewId != null && tab.splitViewId !== -1;

// Both tabs of the split view which the tab is in, from left to right.
async function getPair(tab) {
  const tabs = await chrome.tabs.query({ windowId: tab.windowId });
  return tabs.filter((t) => t.splitViewId === tab.splitViewId).sort((a, b) => a.index - b.index);
}

async function getOther(tab) {
  return isSplit(tab) ? (await getPair(tab)).find((t) => t.id !== tab.id) : null;
}

const focus = (tab) => chrome.tabs.update(tab.id, { active: true });

// Puts an open tab to the right of the current one. Chrome wants the two next to each other, in the
// same window and group, and both of them pinned or neither.
async function join(currentTab, tab) {
  if (isSplit(tab)) {
    await chrome.tabs.unsplit(tab.splitViewId);
  }
  if (Boolean(tab.pinned) !== Boolean(currentTab.pinned)) {
    await chrome.tabs.update(tab.id, { pinned: Boolean(currentTab.pinned) });
  }
  if (tab.groupId >= 0 && tab.groupId !== currentTab.groupId) {
    await chrome.tabs.ungroup(tab.id);
  }
  // The steps above move tabs.
  currentTab = await chrome.tabs.get(currentTab.id);
  tab = await chrome.tabs.get(tab.id);
  // Taking a tab away from the left moves the current one to the left.
  const isOnLeft = tab.windowId === currentTab.windowId && tab.index < currentTab.index;
  await chrome.tabs.move(tab.id, {
    windowId: currentTab.windowId,
    index: currentTab.index + (isOnLeft ? 0 : 1),
  });
  if (currentTab.groupId >= 0) {
    await chrome.tabs.group({ tabIds: [tab.id], groupId: currentTab.groupId });
  }
  await chrome.tabs.createSplit([currentTab.id, tab.id]);
  await focus(tab);
}

// Opens a page next to the current tab. If there's a tab next to it already, the page opens there.
export async function openUrl(currentTab, text) {
  const url = await UrlUtils.convertToUrl(text);
  const other = await getOther(currentTab);
  if (other) {
    await (url == null
      ? chrome.search.query({ text, tabId: other.id })
      : chrome.tabs.update(other.id, { url }));
    await focus(other);
    return;
  }
  const config = {};
  if (url == null) {
    // See openUrlInNewTab() in tab_operations.js, for why this isn't a blank tab.
    config.url = "data:text/html,<html></html>";
  } else if (url !== UrlUtils.chromeNewTabUrl) {
    config.url = url;
  }
  if (currentTab.pinned) {
    config.pinned = true;
  }
  const tab = await chrome.tabs.create({ ...config, splitWithTabId: currentTab.id });
  if (url == null) {
    await chrome.search.query({ text, tabId: tab.id });
  }
}

// Shows an open tab next to the current one. A tab which was there stays open.
export async function openTab(currentTab, tabId) {
  if (tabId === currentTab.id) {
    return;
  }
  const other = await getOther(currentTab);
  if (other?.id === tabId) {
    await focus(other);
    return;
  }
  if (isSplit(currentTab)) {
    await chrome.tabs.unsplit(currentTab.splitViewId);
  }
  await join(await chrome.tabs.get(currentTab.id), await chrome.tabs.get(tabId));
}

// Swaps left and right.
export async function reverse(currentTab) {
  const [left, right] = await getPair(currentTab);
  if (right) {
    await chrome.tabs.move(right.id, { index: left.index });
  }
}

export async function closeBoth(currentTab) {
  await chrome.tabs.remove((await getPair(currentTab)).map((tab) => tab.id));
}

export const separate = (currentTab) => chrome.tabs.unsplit(currentTab.splitViewId);
