// Filters the page's headings and sentences for the Vomnibar, by romaji and by meaning.

// Only so many sentences are shown at once.
export const maxSentences = 200;
const maxSentenceLength = 160;

// The regular expressions for one search term: for the text itself, and for its meaning.
async function getRegexps(term, meaningsSetting) {
  const patterns = await chrome.runtime.sendMessage({ handler: "getSearchPatterns", text: term })
    .catch(() => null);
  const direct = (Settings.get("migemo") && patterns?.direct) ||
    Utils.escapeRegexSpecialCharacters(term);
  const related = Settings.get(meaningsSetting) && patterns?.related;
  return {
    direct: new RegExp(direct, "gi"),
    all: new RegExp(related ? `${direct}|${related}` : direct, "gi"),
  };
}

// If the text is longer than `maxLength`, this shows only the part around the first match.
function toHtml(text, regexps, maxLength = Infinity) {
  const isMatch = new Uint8Array(text.length);
  for (const { all } of regexps) {
    for (const match of text.matchAll(all)) {
      isMatch.fill(1, match.index, match.index + match[0].length);
    }
  }
  const isCut = text.length > maxLength;
  const from = isCut ? Math.max(0, Math.min(isMatch.indexOf(1) - 40, text.length - maxLength)) : 0;
  const to = Math.min(text.length, from + maxLength);
  let html = from > 0 ? "…" : "";
  for (let start = from, end; start < to; start = end) {
    for (end = start + 1; end < to && isMatch[end] === isMatch[start];) {
      end++;
    }
    const part = Utils.escapeHtml(text.slice(start, end));
    html += isMatch[start] ? `<span class="match">${part}</span>` : part;
  }
  return to < text.length ? html + "…" : html;
}

function getTerms(query) {
  return query.trim().split(/\s+/).filter((term) => term !== "");
}

// headings: see Headings.collect(). Returns the headings which have every term, in the order of the
// page, and which one to select: the one being read until the user types something.
export async function filterHeadings(headings, query) {
  const terms = getTerms(query);
  const regexps = await Promise.all(terms.map((term) => getRegexps(term, "meaningsInHeadings")));
  const lowestLevel = Math.min(...headings.map(({ level }) => level));
  const completions = [];
  let selection = 0;
  let foundDirectMatch = false;
  headings.forEach(({ text, level, isCurrent }, headingIndex) => {
    if (!regexps.every(({ all }) => text.search(all) >= 0)) {
      return;
    }
    if (terms.length === 0) {
      selection = isCurrent ? completions.length : selection;
    } else if (!foundDirectMatch && regexps.every(({ direct }) => text.search(direct) >= 0)) {
      foundDirectMatch = true;
      selection = completions.length;
    }
    const indent = level - lowestLevel;
    completions.push({
      headingIndex,
      html: `<div class="heading heading-${indent}">${toHtml(text, regexps)}</div>`,
    });
  });
  return { completions, selection: completions.length > 0 ? selection : -1 };
}

// sentences: see Sentences.collect(). Returns the sentences which have every term, in the order of
// the page, up to maxSentences of them, and how many there are in all. Nothing is listed until the
// user types something.
export async function filterSentences(sentences, query) {
  const terms = getTerms(query);
  const regexps = await Promise.all(terms.map((term) => getRegexps(term, "meaningsInSentences")));
  const matches = [];
  if (terms.length > 0) {
    sentences.forEach((sentence, sentenceIndex) => {
      if (regexps.every(({ all }) => sentence.text.search(all) >= 0)) {
        matches.push({ ...sentence, sentenceIndex });
      }
    });
  }
  const shown = matches.slice(0, maxSentences);
  const direct = shown.findIndex(({ text }) =>
    regexps.every(({ direct }) => text.search(direct) >= 0)
  );
  return {
    completions: shown.map(({ text, heading, sentenceIndex }) => ({
      sentenceIndex,
      html: `<div class="sentence">${toHtml(text, regexps, maxSentenceLength)}</div>` +
        (heading ? `<div class="sentence-heading">${Utils.escapeHtml(heading)}</div>` : ""),
    })),
    selection: shown.length > 0 ? Math.max(0, direct) : -1,
    count: matches.length,
  };
}
