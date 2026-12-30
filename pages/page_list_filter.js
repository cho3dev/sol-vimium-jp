// Filters the page's headings and sentences, and what the user has copied, for the Vomnibar, by romaji and by meaning.

// Only so many sentences are shown at once.
export const maxSentences = 200;
const maxTextLength = 160;

// Copied text can have entities in it, such as "&lt;", which should be shown as they are.
function escapeText(text) {
  return Utils.escapeHtml(text.replaceAll("&", "&amp;"));
}

// The regular expressions for one search term: for the text itself, and for its meaning.
export async function getRegexps(term, meaningsSetting) {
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
export function toHtml(text, regexps, maxLength = Infinity) {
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
    const part = escapeText(text.slice(start, end));
    html += isMatch[start] ? `<span class="match">${part}</span>` : part;
  }
  return to < text.length ? html + "…" : html;
}

export function getTerms(query) {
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
  headings.forEach(({ text, level, isCurrent, isLink }, headingIndex) => {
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
      isLink,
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
    completions: shown.map(({ text, heading, isLink, sentenceIndex }) => ({
      sentenceIndex,
      isLink,
      html: `<div class="sentence">${toHtml(text, regexps, maxTextLength)}</div>` +
        (heading ? `<div class="sentence-heading">${escapeText(heading)}</div>` : ""),
    })),
    selection: shown.length > 0 ? Math.max(0, direct) : -1,
    count: matches.length,
  };
}

// How long ago something was, such as "5 min. ago".
function formatAge(time) {
  const format = new Intl.RelativeTimeFormat(I18n.get("language") || "en", {
    numeric: "auto",
    style: "short",
  });
  const minutes = Math.floor((Date.now() - time) / 60000);
  if (minutes < 1) {
    return format.format(0, "second");
  } else if (minutes < 60) {
    return format.format(-minutes, "minute");
  } else if (minutes < 24 * 60) {
    return format.format(-Math.floor(minutes / 60), "hour");
  }
  return format.format(-Math.floor(minutes / 60 / 24), "day");
}

// copies: see CopyHistory.collect(). Returns the texts which have every term, newest first.
export async function filterCopies(copies, query) {
  const terms = getTerms(query);
  const regexps = await Promise.all(terms.map((term) => getRegexps(term, "meaningsInCopies")));
  const completions = [];
  for (const { id, text, title, time } of copies) {
    const line = text.replace(/\s+/g, " ").trim();
    if (regexps.every(({ all }) => line.search(all) >= 0)) {
      const source = [title, formatAge(time)].filter((part) => part).join(" · ");
      completions.push({
        copyId: id,
        html: `<div class="sentence">${toHtml(line, regexps, maxTextLength)}</div>` +
          `<div class="sentence-heading">${escapeText(source)}</div>`,
      });
    }
  }
  return { completions, selection: completions.length > 0 ? 0 : -1 };
}
