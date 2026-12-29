// Keeps the text of pages the user has read, on this computer only, and searches it. The user turns
// this on themselves; see Vomnibar.activateReadPages and the options page.
import * as textSearch from "./text_search.js";

const maxPages = 2000;
const maxAge = 90 * 24 * 60 * 60 * 1000;
const maxResults = 10;

let opening = null;
// The pages, newest first, so that typing a query doesn't read them all again for each letter.
let pagesInMemory = null;

function openDatabase() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("read-pages", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("pages", { keyPath: "url" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((error) => {
    opening = null;
    throw error;
  });
  return opening;
}

// Runs `action` on the object store, and resolves once its transaction is done.
async function withStore(mode, action) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction("pages", mode);
    const request = action(transaction.objectStore("pages"));
    transaction.oncomplete = () => resolve(request?.result);
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });
}

async function getPages() {
  pagesInMemory ??= (await withStore("readonly", (store) => store.getAll()))
    .sort((a, b) => b.time - a.time);
  return pagesInMemory;
}

const isEnabled = async () =>
  Boolean((await chrome.storage.local.get("rememberPages")).rememberPages);

export async function save({ url, title, text }) {
  if (!await isEnabled() || !/^https?:/.test(url)) {
    return;
  }
  const page = {
    url: url.replace(/#.*$/, ""),
    title: String(title).slice(0, 300),
    text: String(text).slice(0, 20000),
    time: Date.now(),
  };
  const others = (await getPages()).filter((p) => p.url !== page.url);
  const kept = [page, ...others].slice(0, maxPages).filter((p) => page.time - p.time < maxAge);
  const urls = new Set(kept.map((p) => p.url));
  await withStore("readwrite", (store) => {
    others.filter((p) => !urls.has(p.url)).forEach((p) => store.delete(p.url));
    return store.put(page);
  });
  pagesInMemory = kept;
}

export async function remove(urls) {
  const removed = new Set(urls.map((url) => url.replace(/#.*$/, "")));
  await withStore("readwrite", (store) => {
    removed.forEach((url) => store.delete(url));
  });
  pagesInMemory = null;
}

export async function clear() {
  await withStore("readwrite", (store) => store.clear());
  pagesInMemory = null;
}

// Returns the page, or undefined if it isn't kept.
export async function find(url) {
  return await isEnabled()
    ? (await getPages()).find((page) => page.url === url.replace(/#.*$/, ""))
    : undefined;
}

export async function count() {
  return await withStore("readonly", (store) => store.count());
}

// Returns the pages which have every term in their title or text, best first, as
// { page, snippet, score }. A term counts for less when only its meaning matches.
export async function search(queryTerms) {
  if (queryTerms.length === 0) {
    return [];
  }
  const terms = await textSearch.prepareTerms(queryTerms, "meaningsInReadPages");
  const now = Date.now();
  const results = [];
  for (const page of await getPages()) {
    const match = textSearch.match(terms, page.title, page.text);
    if (match) {
      const recency = Math.max(0, 1 - (now - page.time) / maxAge);
      results.push({ page, snippet: match.snippet, score: 0.8 * match.score + 0.2 * recency });
    }
  }
  return results.sort((a, b) => b.score - a.score).slice(0, maxResults);
}
