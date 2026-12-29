// Finds other words with the same meaning, in Japanese and in English: "kaiyaku", 解約 and "cancel"
// lead to each other. It only looks words up, in two lists:
// - resources/synonyms.txt: the Sudachi synonym dictionary, with readings added by
//   tools/build_synonyms.py.
// - resources/meanings.json: a short list for this extension, for words common on web pages which that
//   dictionary doesn't connect (tools/meanings.txt).
import { RomajiProcessor2 } from "../lib/vendor/jsmigemo.mjs";

let index = null;
let loading = null;
const cache = new Map();

const escapeRegex = (s) => s.replace(/[\\^$.*+?()[\]{}|\/-]/g, "\\$&");
const toHiragana = (s) =>
  s.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
const normalize = (s) => s.normalize("NFKC").toLowerCase();
const isEnglish = (s) => /^[ -~\u00c0-\u024f]+$/.test(s);

// Names and abbreviations such as "IT", "WHO" and "Will" would match these words on every page.
const commonEnglishWords = new Set(
  ("a about after all also am an and any are as at back be been before but by can come could day did " +
    "do does down each even every few first for from get give go good had has have he her here him " +
    "his how i if in into is it its just know last like long look made make many may me more most " +
    "much must my new no not now of off on one only or other our out over own part people s say " +
    "see she should so some such take than that the their them then there these they this those " +
    "through time to too two up us use very want was way we well were what when where which while " +
    "who why will with would year you your").split(" "),
);

const isTooCommon = (word) => word.length < 3 || commonEnglishWords.has(word.toLowerCase());

// groups: [[[[word, ...readings], ...], [english, ...]], ...]. An English word ending in "*" stands
// for every word which starts with it.
// synonyms: one group per line; see tools/build_synonyms.py.
export function setMeanings(groups, synonyms = "") {
  // Each maps a word to the groups it leads to.
  const words = new Map();
  const stems = new Map();
  const results = [];
  const add = (map, key, i) => {
    const existing = map.get(key);
    if (existing) {
      existing.push(i);
    } else {
      map.set(key, [i]);
    }
  };

  for (const [japanese, english] of groups) {
    for (const keys of japanese) {
      keys.forEach((key) => add(words, key, results.length));
    }
    for (const word of english) {
      if (word.endsWith("*")) {
        add(stems, word.slice(0, -1), results.length);
      } else {
        add(words, word, results.length);
      }
    }
    results.push([...japanese.map(([word]) => word), ...english]);
  }

  for (const line of synonyms.split("\n")) {
    if (line === "") {
      continue;
    }
    const group = [];
    for (const cell of line.split("\t")) {
      const onlyResult = cell[0] === "'";
      const onlyTrigger = cell[0] === "?";
      const [word, ...readings] = (onlyResult || onlyTrigger ? cell.slice(1) : cell).split("=");
      if (!onlyTrigger && !(isEnglish(word) && isTooCommon(word))) {
        group.push(word);
      }
      if (!onlyResult) {
        const key = word.toLowerCase();
        add(words, key, results.length);
        const kana = toHiragana(key);
        if (kana !== key) {
          add(words, kana, results.length);
        }
        readings.forEach((reading) => add(words, reading, results.length));
      }
    }
    results.push(group);
  }

  index = { words, stems, results, romaji: RomajiProcessor2.build() };
  cache.clear();
}

export function load() {
  loading ??= (async () => {
    const get = (name) => fetch(chrome.runtime.getURL(`resources/${name}`));
    const [groups, synonyms] = await Promise.all([
      get("meanings.json").then((response) => response.json()),
      get("synonyms.txt").then((response) => response.text()),
    ]);
    setMeanings(groups, synonyms);
  })().catch((error) => {
    console.error("Could not load the lists of synonyms", error);
    loading = null;
  });
  return loading;
}

// The forms which an English word may have in the dictionary: "refunds" and "refunded" -> "refund".
function baseForms(word) {
  const forms = [];
  const match = /^(.*[a-z]{3})(ies|ied|es|s|ed|d|ing)$/.exec(word);
  if (match) {
    const [, stem, ending] = match;
    forms.push(stem, stem + (/^i/.test(ending) && ending !== "ing" ? "y" : "e"));
    if (/([bdglmnprt])\1$/.test(stem)) {
      forms.push(stem.slice(0, -1));
    }
  }
  return forms;
}

// The groups which `text` belongs to. Only whole words count, so that results don't jump around
// while the user is still typing one.
function findGroups(text) {
  const found = new Set();
  const addAll = (list) => list?.forEach((i) => found.add(i));
  addAll(index.words.get(text));
  if (/^[a-z][a-z' \-]*$/.test(text)) {
    if (found.size === 0) {
      baseForms(text).forEach((form) => addAll(index.words.get(form)));
    }
    // "cancellation" belongs with "cancel*".
    for (let length = 3; length <= text.length; length++) {
      addAll(index.stems.get(text.slice(0, length)));
    }
    const kana = text.split(/ +/).map((word) => index.romaji.romajiToHiragana(word)).join("");
    if (/^[\u3041-\u3096ー]+$/.test(kana)) {
      addAll(index.words.get(kana));
    }
  } else {
    addAll(index.words.get(toHiragana(text)));
  }
  return found;
}

function englishPattern(word) {
  if (word.endsWith("*")) {
    return escapeRegex(word.slice(0, -1)) + "[a-z]*";
  }
  // The usual endings: cancel(l)ed, copies, updating.
  const [, start, last] = /^(.*?)([a-z]+)$/.exec(word) ?? [];
  if (!last || last.length < 3) {
    return escapeRegex(word);
  }
  const before = escapeRegex(start + last.slice(0, -1));
  const end = last.at(-1);
  if (end === "e") {
    return `${before}(?:e[sd]?|ing)`;
  } else if (end === "y" && !/[aeiou]y$/.test(last)) {
    return `${before}(?:y|ie[sd]|ying)`;
  }
  const doubled = /[^aeiou][aeiou][bdglmnprt]$/.test(last) ? `${end}?` : "";
  return `${before}${end}(?:e?s|${doubled}(?:ed|ing))?`;
}

const godanEndings = {
  う: "わいうえおっ", く: "かきくけこい", ぐ: "がぎぐげごい", す: "さしすせそ", つ: "たちつてとっ",
  ぬ: "なにぬねのん", ぶ: "ばびぶべぼん", む: "まみむめもん", る: "らりるれろっ",
};

function japanesePattern(word) {
  // One kanji on its own, and very short kana, are part of too many other words.
  if (word.length < 2 || /^[\u3041-\u3096]{2}$/.test(word)) {
    return null;
  }
  if (/^[\u30a1-\u30faー]{2,3}$/.test(word)) {
    return `(?<![\u30a1-\u30faー])${word}(?![\u30a1-\u30faー])`;
  }
  // Verbs: 払い戻す also stands for 払い戻し and 払い戻された.
  const verb = /^(.*[\u4e00-\u9fff々][\u3041-\u3096]*)([うくぐすつぬぶむる])$/.exec(word);
  if (verb) {
    const [, stem, ending] = verb;
    if (ending === "る" && stem.length > 1 && /[いきぎしじちにひびみりえけげせぜてでねへべめれ]$/.test(stem)) {
      return escapeRegex(stem);
    }
    return `${escapeRegex(stem)}[${godanEndings[ending]}]`;
  }
  return escapeRegex(word);
}

// Returns the source of a regular expression for the other words, or null if there are none.
export function pattern(query) {
  const text = normalize(query).trim().replace(/[ \u3000]+/g, " ");
  if (!index || text.length < (/^[a-z]/.test(text) ? 3 : 2)) {
    return null;
  }
  let result = cache.get(text);
  if (result === undefined) {
    const japanese = new Set();
    const english = new Set();
    for (const i of findGroups(text)) {
      for (const word of index.results[i]) {
        if (isEnglish(word)) {
          const lowercase = word.toLowerCase();
          if (lowercase !== text) {
            english.add(lowercase);
          }
        } else if (word !== text) {
          japanese.add(word);
        }
      }
    }
    // Longer words first, since a regular expression takes the first alternative which matches.
    const sorted = (set) => [...set].sort((a, b) => b.length - a.length);
    const parts = sorted(japanese).map(japanesePattern).filter((part) => part);
    if (english.size > 0) {
      // \b is much faster than looking around, but only knows ASCII letters.
      const [ascii, others] = [[], []];
      sorted(english).forEach((word) =>
        (/^[a-z0-9].*[a-z0-9*]$/.test(word) ? ascii : others).push(englishPattern(word))
      );
      if (ascii.length > 0) {
        parts.push(`\\b(?:${ascii.join("|")})\\b`);
      }
      parts.push(...others.map((word) => `${word}(?![a-z0-9])`));
    }
    result = parts.length > 0 ? `(?:${[...new Set(parts)].join("|")})` : null;
    if (cache.size > 300) {
      cache.clear();
    }
    cache.set(text, result);
  }
  return result;
}
