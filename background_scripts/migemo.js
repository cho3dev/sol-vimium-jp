// Turns romaji into a regular expression which also matches the Japanese it could stand for, e.g.
// "kensaku" also matches 検索. The dictionary lives only here, in the service worker, so that pages
// don't each load a copy of it.
import { CompactDictionary, Migemo } from "../lib/vendor/jsmigemo.mjs";

const maxCached = 300;
const cache = new Map();
let engine = null;
let loading = null;

export function setDictionary(arrayBuffer) {
  const migemo = new Migemo();
  migemo.setDict(new CompactDictionary(arrayBuffer));
  engine = migemo;
  cache.clear();
}

export function load() {
  loading ??= (async () => {
    const response = await fetch(chrome.runtime.getURL("resources/migemo-dict.bin"));
    setDictionary(await response.arrayBuffer());
  })().catch((error) => {
    // Search still works without the dictionary, as a plain text search. Try again next time.
    console.error("Could not load the migemo dictionary", error);
    loading = null;
  });
  return loading;
}

// One letter would match a large part of a Japanese page, so it's searched for as it is.
export function isRomaji(text) {
  return /^[a-z][a-z0-9'\- ]*$/i.test(text) && /[a-z][a-z'\-]/i.test(text);
}

// Makes every group in a pattern non-capturing, since callers use it inside String.split().
function withoutCaptures(pattern) {
  return pattern.replace(/\\.|\((?!\?)/gs, (s) => s === "(" ? "(?:" : s);
}

const escapeRegex = (s) => s.replace(/[\\^$.*+?()[\]{}|\/-]/g, "\\$&");

// Returns the source of a regular expression, or null when `text` should be searched for as it is.
export function pattern(text) {
  if (!engine || !isRomaji(text)) {
    return null;
  }
  let result = cache.get(text);
  if (result === undefined) {
    // Japanese has no spaces between words, so a space in the query matches zero or more of them:
    // "teiki kounyuu" finds 定期購入.
    const words = text.trim().split(/ +/).map((word) => {
      const literal = escapeRegex(word);
      return /[a-z]/i.test(word) && word.length > 1
        ? `(?:${literal}|${withoutCaptures(engine.query(word))})`
        : literal;
    });
    result = words.join("[\\s\\u3000]*");
    if (cache.size >= maxCached) {
      cache.delete(cache.keys().next().value);
    }
    cache.set(text, result);
  }
  return result;
}
