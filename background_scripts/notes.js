// The notes which the user has put on paragraphs of pages. They're kept on this computer only.
import * as textSearch from "./text_search.js";

const key = "notes";
const maxTextLength = 300;
const maxQuoteLength = 200;

let queue = Promise.resolve();

// Changes happen one after another, so that none of them gets lost.
function change(callback) {
  const result = queue.then(async () =>
    chrome.storage.local.set({ [key]: callback(await list()) })
  );
  queue = result.catch(() => {});
  return result;
}

// Returns [{ id, url, title, text, quote, occurrence, time }], newest first. `quote` is how the
// paragraph starts, and `occurrence` is how many paragraphs before it start the same way.
export async function list() {
  return (await chrome.storage.local.get(key))[key] ?? [];
}

// Leaves out what doesn't say which page it is, so that the page is found again.
export function normalizeUrl(url) {
  try {
    const parsed = new URL(url);
    parsed.hash = "";
    for (const name of [...parsed.searchParams.keys()]) {
      if (/^(?:utm_\w+|gclid|fbclid|yclid)$/.test(name)) {
        parsed.searchParams.delete(name);
      }
    }
    return parsed.href;
  } catch {
    return url;
  }
}

export async function listForPage(url) {
  const wanted = normalizeUrl(url);
  return (await list()).filter((note) => note.url === wanted);
}

export async function find(id) {
  return (await list()).find((note) => note.id === id);
}

// Adds a note, or changes the one with the same id. A note without text is removed.
export function save({ id, url, title, text, quote, occurrence }) {
  text = String(text).trim().slice(0, maxTextLength);
  return change((notes) => {
    const others = notes.filter((note) => note.id !== id);
    if (text === "") {
      return others;
    }
    return [{
      id: id ?? Math.max(0, ...notes.map((note) => note.id)) + 1,
      url: normalizeUrl(url),
      title: String(title).slice(0, 200),
      text,
      quote: String(quote).slice(0, maxQuoteLength),
      occurrence: occurrence ?? 0,
      time: Date.now(),
    }, ...others];
  });
}

// Adds the notes of a backup, except for the ones which are here already.
export function importNotes(imported) {
  const isNote = (note) =>
    typeof note?.url === "string" && typeof note.text === "string" && note.text.trim() !== "" &&
    typeof note.quote === "string";
  const getKey = ({ url, text, quote, occurrence }) =>
    JSON.stringify([url, text, quote, occurrence ?? 0]);
  return change((notes) => {
    const known = new Set(notes.map(getKey));
    let id = Math.max(0, ...notes.map((note) => note.id));
    const added = [];
    for (const note of Array.isArray(imported) ? imported.filter(isNote) : []) {
      if (known.has(getKey(note))) {
        continue;
      }
      known.add(getKey(note));
      added.push({
        id: ++id,
        url: note.url,
        title: String(note.title ?? "").slice(0, 200),
        text: note.text.slice(0, maxTextLength),
        quote: note.quote.slice(0, maxQuoteLength),
        occurrence: Number(note.occurrence) || 0,
        time: Number(note.time) || 0,
      });
    }
    return [...notes, ...added].sort((a, b) => b.time - a.time);
  });
}

export function remove(id) {
  return change((notes) => notes.filter((note) => note.id !== id));
}

// Returns the notes which have every term, as [{ note, score }], newest first without any terms.
export async function search(queryTerms) {
  const notes = await list();
  if (queryTerms.length === 0) {
    return notes.map((note, i) => ({ note, score: 1 / (i + 1) }));
  }
  const terms = await textSearch.prepareTerms(queryTerms, "meaningsInVomnibar");
  return notes.flatMap((note) => {
    const match = textSearch.match(terms, note.text, `${note.title}\n${note.quote}`);
    return match ? [{ note, score: match.score }] : [];
  });
}
