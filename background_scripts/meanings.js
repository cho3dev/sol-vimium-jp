// Finds other words with the same meaning, in Japanese and in English: "kaiyaku", 解約 and "cancel"
// all lead to each other. It only looks words up in a list, which was written with AI's help ahead of
// time (tools/meanings.txt), so it takes no longer than any other search.
import { RomajiProcessor2 } from "../lib/vendor/jsmigemo.mjs";

let index = null;
let loading = null;
const cache = new Map();

const escapeRegex = (s) => s.replace(/[\\^$.*+?()[\]{}|\/-]/g, "\\$&");
const toHiragana = (s) =>
  s.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

// groups: [[[[word, ...readings], ...], [english, ...]], ...]. An English word ending in "*" stands
// for every word which starts with it.
export function setMeanings(groups) {
  const byJapanese = new Map();
  const byEnglish = new Map();
  const add = (map, key, i) => map.set(key, (map.get(key) ?? new Set()).add(i));
  groups.forEach(([japanese, english], i) => {
    for (const keys of japanese) {
      keys.forEach((key) => add(byJapanese, key, i));
    }
    english.forEach((word) => add(byEnglish, word, i));
  });
  index = { groups, byJapanese, byEnglish, romaji: RomajiProcessor2.build() };
  cache.clear();
}

export function load() {
  loading ??= (async () => {
    const response = await fetch(chrome.runtime.getURL("resources/meanings.json"));
    setMeanings(await response.json());
  })().catch((error) => {
    console.error("Could not load the list of meanings", error);
    loading = null;
  });
  return loading;
}

// The groups which `text` belongs to. Only whole words count, so that results don't jump around
// while the user is still typing one.
function findGroups(text) {
  const found = new Set();
  const addAll = (set) => set?.forEach((i) => found.add(i));
  if (/^[a-z][a-z' \-]*$/.test(text)) {
    addAll(index.byEnglish.get(text));
    // "cancellation" belongs with "cancel*".
    for (let length = 3; length <= text.length; length++) {
      addAll(index.byEnglish.get(text.slice(0, length) + "*"));
    }
    const kana = text.split(/ +/).map((word) => index.romaji.romajiToHiragana(word)).join("");
    if (/^[\u3041-\u3096ー]+$/.test(kana)) {
      addAll(index.byJapanese.get(kana));
    }
  } else {
    addAll(index.byJapanese.get(text));
    addAll(index.byJapanese.get(toHiragana(text)));
  }
  return found;
}

// Returns the source of a regular expression for the other words, or null if there are none.
export function pattern(query) {
  const text = query.normalize("NFKC").trim().toLowerCase().replace(/[ \u3000]+/g, " ");
  if (!index || text.length < (/^[a-z]/.test(text) ? 3 : 2)) {
    return null;
  }
  let result = cache.get(text);
  if (result === undefined) {
    const japanese = new Set();
    const english = new Set();
    for (const i of findGroups(text)) {
      const [words, translations] = index.groups[i];
      // One kanji on its own is part of too many other words.
      words.filter(([word]) => word.length > 1).forEach(([word]) => japanese.add(word));
      translations.forEach((word) => english.add(word));
    }
    japanese.delete(text);
    english.delete(text);
    // Longer words first, since a regular expression takes the first alternative which matches.
    const sorted = (set) => [...set].sort((a, b) => b.length - a.length);
    const parts = sorted(japanese).map(escapeRegex);
    if (english.size > 0) {
      const words = sorted(english).map((word) =>
        word.endsWith("*") ? escapeRegex(word.slice(0, -1)) + "[a-z]*" : escapeRegex(word)
      );
      parts.push(`\\b(?:${words.join("|")})\\b`);
    }
    result = parts.length > 0 ? `(?:${parts.join("|")})` : null;
    if (cache.size > 300) {
      cache.clear();
    }
    cache.set(text, result);
  }
  return result;
}
