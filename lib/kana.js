// Works out what was typed while the Japanese input was left on: "けんs" for "kens", or "ぉぎｎ" for
// "login".

const vowels = ["a", "i", "u", "e", "o"];

// Maps kana to the keys which type it, as the source of a regular expression.
const keys = (() => {
  const all = new Map();
  const add = (kana, ...spellings) => {
    all.set(kana, [...(all.get(kana) ?? []), ...spellings]);
  };
  const rows = {
    "": "あいうえお", k: "かきくけこ", s: "さしすせそ", t: "たちつてと", n: "なにぬねの",
    h: "はひふへほ", m: "まみむめも", y: "や ゆ よ", r: "らりるれろ", w: "わ   を",
    g: "がぎぐげご", z: "ざじずぜぞ", d: "だぢづでど", b: "ばびぶべぼ", p: "ぱぴぷぺぽ",
    x: "ぁぃぅぇぉ", l: "ぁぃぅぇぉ", c: "かしくせこ",
  };
  for (const [consonant, row] of Object.entries(rows)) {
    [...row].forEach((kana, i) => kana !== " " && add(kana, consonant + vowels[i]));
  }
  for (const [kana, spellings] of Object.entries({ し: "shi", ち: "chi", つ: "tsu", ふ: "fu",
    じ: "ji", く: "qu", ゔ: "vu", ヴ: "vu", ー: "-", "。": "\\.", "、": "," })) {
    add(kana, spellings);
  }
  ["ゃ", "ゅ", "ょ"].forEach((small, i) => {
    const vowel = "auo"[i];
    add(small, "xy" + vowel, "ly" + vowel);
    const first = { き: ["ky"], し: ["sy", "sh"], ち: ["ty", "ch", "cy"], に: ["ny"], ひ: ["hy"],
      み: ["my"], り: ["ry"], ぎ: ["gy"], じ: ["j", "zy", "jy"], ぢ: ["dy"], び: ["by"], ぴ: ["py"],
      て: ["th"], で: ["dh"], ふ: ["fy"] };
    for (const [kana, starts] of Object.entries(first)) {
      add(kana + small, ...starts.map((start) => start + vowel));
    }
  });
  const withSmallVowels = {
    ふ: ["f", "f", null, "f", "f"], ゔ: ["v", "v", null, "v", "v"], ヴ: ["v", "v", null, "v", "v"],
    う: ["wh", "w", null, "w", "wh"], く: ["q", "q", null, "q", "q"],
    つ: ["ts", "ts", null, "ts", "ts"], て: [null, "th", null, "th", null],
    で: [null, "dh", null, "dh", null], と: [null, null, "tw", null, null],
    ど: [null, null, "dw", null, null], い: [null, null, null, "y", null],
    し: [null, null, null, "sh", null], ち: [null, null, null, "ch", null],
    じ: [null, null, null, "j", null],
  };
  for (const [kana, starts] of Object.entries(withSmallVowels)) {
    starts.forEach((start, i) => start && add(kana + "ぁぃぅぇぉ"[i], start + vowels[i]));
  }
  // The same kana may come from an "l" in the middle of a word: "delete" gives でぇて.
  for (const compound of [...all.keys()].filter((kana) => kana.length === 2)) {
    for (const first of all.get(compound[0])) {
      add(compound, ...all.get(compound[1]).filter((s) => s[0] === "l").map((s) => first + s));
    }
  }
  add("ん", "nn", "n", "xn");
  add("っ", "[b-df-hj-np-tv-z]", "[lx]tu");
  return new Map([...all].map(([kana, spellings]) => {
    const unique = [...new Set(spellings)];
    return [kana, {
      pattern: unique.length > 1 ? `(?:${unique.join("|")})` : unique[0],
      length: Math.min(...unique.map((s) => s.startsWith("[") ? 1 : s.length)),
    }];
  }));
})();

// While the Japanese input is on, unfinished letters may be full-width ones.
export const toHalfWidth = (text) =>
  text.replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, " ");

// Whether the text is hiragana, perhaps with letters which aren't part of a kana yet.
export const isKana = (text) =>
  /^[\u3041-\u3096ヴー。、a-z0-9 .\-]+$/i.test(text) && /[\u3041-\u3096]/.test(text);

// Returns the source of a regular expression for the English which the same keys type, or null if
// that's too short to search for.
export function englishPattern(kana) {
  let pattern = "";
  let length = 0;
  for (let i = 0; i < kana.length;) {
    const size = keys.has(kana.slice(i, i + 2)) ? 2 : 1;
    const part = kana.slice(i, i + size);
    const typed = keys.get(part);
    if (typed) {
      pattern += typed.pattern;
      length += typed.length;
    } else if (/[a-z0-9]/i.test(part)) {
      pattern += part;
      length += 1;
    } else {
      return null;
    }
    i += size;
  }
  return length >= 3 ? `(?<![a-z])${pattern}` : null;
}
