// Keeps the text of pages the user has read, on this computer only, and searches it. The user turns
// this on themselves; see Vomnibar.activateReadPages and the options page.
import * as migemo from "./migemo.js";
import * as meanings from "./meanings.js";
import "../lib/utils.js";
import "../lib/settings.js";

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

export async function count() {
  return await withStore("readonly", (store) => store.count());
}

// The text around the first match, on one line.
function makeSnippet(text, position) {
  const start = Math.max(0, position - 20);
  const snippet = text.slice(start, position + 60).replace(/\s+/g, " ").trim();
  return (start > 0 ? "…" : "") + snippet + (position + 60 < text.length ? "…" : "");
}

// Returns the pages which have every term in their title or text, best first, as
// { page, snippet, score }. A term counts for less when only its meaning matches.
export async function search(queryTerms) {
  if (queryTerms.length === 0) {
    return [];
  }
  await Settings.onLoaded();
  await Promise.all([migemo.load(), meanings.load()]);
  const terms = queryTerms.map((term) => {
    const literal = Utils.escapeRegexSpecialCharacters(term);
    const direct = Settings.get("migemo") && migemo.isLongEnough(term) ? migemo.pattern(term) : null;
    const related = Settings.get("meaningsInReadPages") ? meanings.pattern(term) : null;
    return {
      direct: new RegExp(direct ?? literal, "i"),
      related: related && new RegExp(related, "i"),
    };
  });
  const now = Date.now();
  const results = [];
  for (const page of await getPages()) {
    let score = 0;
    let position = -1;
    const hasAllTerms = terms.every(({ direct, related }) => {
      for (const [regexp, weight] of [[direct, 1], [related, 0.4]]) {
        const inTitle = regexp?.test(page.title);
        const inText = regexp ? page.text.search(regexp) : -1;
        if (inTitle || inText >= 0) {
          score += weight * (inTitle ? 1 : 0.6);
          position = position < 0 ? inText : position;
          return true;
        }
      }
      return false;
    });
    if (hasAllTerms) {
      const recency = Math.max(0, 1 - (now - page.time) / maxAge);
      results.push({
        page,
        snippet: position >= 0 ? makeSnippet(page.text, position) : "",
        score: 0.8 * score / terms.length + 0.2 * recency,
      });
    }
  }
  return results.sort((a, b) => b.score - a.score).slice(0, maxResults);
}
