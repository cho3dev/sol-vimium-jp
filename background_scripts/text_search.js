// Searches long texts, such as those of pages, for all of the words the user typed.
import * as migemo from "./migemo.js";
import * as meanings from "./meanings.js";
import "../lib/utils.js";
import "../lib/settings.js";

// meaningsSetting: the setting which says whether to search by meaning too.
// Returns what match() needs to know about the words.
export async function prepareTerms(queryTerms, meaningsSetting) {
  await Settings.onLoaded();
  await Promise.all([migemo.load(), meanings.load()]);
  return queryTerms.map((term) => {
    const literal = Utils.escapeRegexSpecialCharacters(term);
    const direct = Settings.get("migemo") && migemo.isLongEnough(term)
      ? migemo.pattern(term)
      : null;
    const related = Settings.get(meaningsSetting) ? meanings.pattern(term) : null;
    return {
      term,
      direct: new RegExp(direct ?? literal, "i"),
      related: related && new RegExp(related, "i"),
    };
  });
}

// Returns { score, snippet, term }, or null unless the title or the text has every term. A term
// counts for less when only its meaning matches. `term` is the first one which is in the text.
export function match(terms, title, text) {
  let score = 0;
  let position = -1;
  let termInText = null;
  for (const { term, direct, related } of terms) {
    let isFound = false;
    for (const [regexp, weight] of [[direct, 1], [related, 0.4]]) {
      const inTitle = regexp?.test(title);
      const inText = regexp ? text.search(regexp) : -1;
      if (inTitle || inText >= 0) {
        score += weight * (inTitle ? 1 : 0.6);
        if (position < 0 && inText >= 0) {
          position = inText;
          termInText = term;
        }
        isFound = true;
        break;
      }
    }
    if (!isFound) {
      return null;
    }
  }
  return {
    score: score / terms.length,
    snippet: position >= 0 ? makeSnippet(text, position) : "",
    term: termInText,
  };
}

// The text around the first match, on one line.
function makeSnippet(text, position) {
  const start = Math.max(0, position - 20);
  const snippet = text.slice(start, position + 60).replace(/\s+/g, " ").trim();
  return (start > 0 ? "…" : "") + snippet + (position + 60 < text.length ? "…" : "");
}
