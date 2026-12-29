// Filters the page's headings for the Vomnibar, by romaji and by meaning.

// The regular expressions for one search term: for the text itself, and for its meaning.
async function getRegexps(term) {
  const patterns = await chrome.runtime.sendMessage({ handler: "getSearchPatterns", text: term })
    .catch(() => null);
  const direct = (Settings.get("migemo") && patterns?.direct) ||
    Utils.escapeRegexSpecialCharacters(term);
  const related = Settings.get("meaningsInHeadings") && patterns?.related;
  return {
    direct: new RegExp(direct, "gi"),
    all: new RegExp(related ? `${direct}|${related}` : direct, "gi"),
  };
}

function toHtml(text, regexps) {
  const isMatch = new Uint8Array(text.length);
  for (const { all } of regexps) {
    for (const match of text.matchAll(all)) {
      isMatch.fill(1, match.index, match.index + match[0].length);
    }
  }
  let html = "";
  for (let start = 0, end; start < text.length; start = end) {
    for (end = start + 1; end < text.length && isMatch[end] === isMatch[start];) {
      end++;
    }
    const part = Utils.escapeHtml(text.slice(start, end));
    html += isMatch[start] ? `<span class="match">${part}</span>` : part;
  }
  return html;
}

// headings: see Headings.collect(). Returns the headings which have every term, in the order of the
// page, and which one to select: the one being read until the user types something.
export async function filterHeadings(headings, query) {
  const terms = query.trim().split(/\s+/).filter((term) => term !== "");
  const regexps = await Promise.all(terms.map(getRegexps));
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
