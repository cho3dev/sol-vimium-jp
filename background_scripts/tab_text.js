// Searches the text of the open tabs. Pages are asked for their text each time the Vomnibar opens,
// and nothing is kept for longer than the background page lives.
import * as bgUtils from "./bg_utils.js";
import * as textSearch from "./text_search.js";

const maxResults = 10;
// Some pages never answer, such as those which Chrome has frozen.
const maxWait = 1000;

// A promise of [{ tab, text }].
let reading = null;

async function readTab(tab) {
  let text = null;
  if (!tab.discarded) {
    let timerId;
    const timeout = new Promise((resolve) => timerId = setTimeout(resolve, maxWait));
    // Pages such as Chrome's own can't be asked.
    const answer = chrome.tabs.sendMessage(tab.id, { handler: "getPageText" }, { frameId: 0 })
      .catch(() => null);
    text = await Promise.race([answer, timeout]);
    clearTimeout(timerId);
  }
  return { tab, text: text ?? "" };
}

async function readTabs() {
  const tabs = await chrome.tabs.query({});
  return await Promise.all(tabs.filter((tab) => !tab.incognito).map(readTab));
}

export function refresh() {
  reading = readTabs();
}

export function forget(tabId) {
  reading = reading?.then((tabs) => tabs.filter(({ tab }) => tab.id !== tabId));
}

// Returns the tabs which have every term in their title or text, best first, as
// { tab, snippet, score }.
export async function search(queryTerms) {
  if (queryTerms.length === 0) {
    return [];
  }
  reading ??= readTabs();
  const terms = await textSearch.prepareTerms(queryTerms, "meaningsInTabText");
  await bgUtils.tabRecency.init();
  const results = [];
  for (const { tab, text } of await reading) {
    const match = textSearch.match(terms, tab.title ?? "", text);
    if (match) {
      const recency = bgUtils.tabRecency.recencyScore(tab.id);
      results.push({ tab, snippet: match.snippet, score: 0.8 * match.score + 0.2 * recency });
    }
  }
  return results.sort((a, b) => b.score - a.score).slice(0, maxResults);
}

// The first of the terms which is in the tab's text, to search for once the tab is open.
export async function findTerm(tabId, queryTerms) {
  const terms = await textSearch.prepareTerms(queryTerms, "meaningsInTabText");
  const found = (await (reading ?? []))?.find(({ tab }) => tab.id === tabId);
  return found ? textSearch.match(terms, found.tab.title ?? "", found.text)?.term : null;
}
