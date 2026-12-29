// Turns romaji into a regular expression which also matches the Japanese it could stand for, e.g.
// "kensaku" also matches 検索. The dictionary lives only here, in the service worker, so that pages
// don't each load a copy of it.
import { CompactDictionary, Migemo } from "../lib/vendor/jsmigemo.mjs";
import { englishPattern, isKana, toHalfWidth } from "../lib/kana.js";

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

// Whether the text was typed with the Japanese input left on.
function isFromJapaneseInput(text) {
  const { Settings } = globalThis;
  if (Settings?.isLoaded() && !Settings.get("japaneseInput")) {
    return false;
  }
  const typed = toHalfWidth(text);
  return (isKana(typed) && typed.trim().length > 1) || (typed !== text && isRomaji(typed));
}

// Whether the term is long enough to stand for other text in long lists. A kana takes about two
// letters to type.
export function isLongEnough(term) {
  return term.length >= 3 || (term.length === 2 && isKana(term));
}

// Returns the source of a regular expression, or null when `text` should be searched for as it is.
export function pattern(text) {
  if (!engine || !(isRomaji(text) || isFromJapaneseInput(text))) {
    return null;
  }
  let result = cache.get(text);
  if (result === undefined) {
    // Japanese has no spaces between words, so a space in the query matches zero or more of them:
    // "teiki kounyuu" finds 定期購入.
    const words = text.trim().split(/[ \u3000]+/).map((word) => {
      const literal = escapeRegex(word);
      const typed = toHalfWidth(word);
      if (typed.length < 2 || !/[a-z\u3041-\u3096]/i.test(typed)) {
        return literal;
      }
      const parts = [literal, withoutCaptures(engine.query(typed))];
      if (typed !== word) {
        parts.push(escapeRegex(typed));
      }
      const english = isKana(typed) ? englishPattern(typed) : null;
      if (english) {
        parts.push(english);
      }
      return `(?:${parts.join("|")})`;
    });
    result = words.join("[\\s\\u3000]*");
    if (cache.size >= maxCached) {
      cache.delete(cache.keys().next().value);
    }
    cache.set(text, result);
  }
  return result;
}
