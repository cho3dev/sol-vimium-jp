// Searches the text of the open tabs. Pages are asked for their text each time the Vomnibar opens,
// and nothing is kept for longer than the background page lives.
import * as bgUtils from "./bg_utils.js";
import * as textSearch from "./text_search.js";

const maxResults = 10;
// Some pages never answer, such as those which Chrome has frozen.
const maxWait = 1000;

// A promise of [{ tab, text }].
let reading = null;

// Returns { tab, text }. The text is empty if the page can't be read.
export async function readTab(tab) {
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
// { tab, snippet, score, term }. `term` is the first of the terms which is in the text.
async function searchAll(queryTerms) {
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
      const score = 0.8 * match.score + 0.2 * recency;
      results.push({ tab, snippet: match.snippet, score, term: match.term });
    }
  }
  return results.sort((a, b) => b.score - a.score);
}

export async function search(queryTerms) {
  return (await searchAll(queryTerms)).slice(0, maxResults);
}

// The tabs which `gn` goes through after a search: { entries: [{ id, term }], index }.
const walkKey = "tabTextWalk";

export async function readWalk() {
  return (await chrome.storage.session.get(walkKey))[walkKey];
}

export async function saveWalk(walk) {
  await chrome.storage.session.set({ [walkKey]: walk });
}

// Starts a walk through the tabs which have the terms in their text, at the given tab. Returns the
// term to search for in that tab, or null if only its title matches.
export async function startWalk(tabId, queryTerms) {
  const entries = (await searchAll(queryTerms))
    .filter(({ term }) => term)
    .map(({ tab, term }) => ({ id: tab.id, term }));
  const index = entries.findIndex(({ id }) => id === tabId);
  await saveWalk({ entries, index });
  return entries[index]?.term ?? null;
}
