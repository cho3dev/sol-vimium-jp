// What an entry in the Vomnibar's list holds: the text of the tab, of the page or of what was copied.
import { getRegexps, getTerms, toHtml } from "./page_list_filter.js";

const maxLength = 4000;

// These show it at once. In the others it takes Ctrl+O.
export const listsWithDetail = ["tabs", "tabText", "pages", "copies"];

const meaningsSettings = {
  copies: "meaningsInCopies",
  pages: "meaningsInReadPages",
  tabText: "meaningsInTabText",
};

export function canHaveDetail(completerName, completion) {
  return Settings.get("detailInList") && completion != null && completion.command == null &&
    completion.headingIndex == null && completion.sentenceIndex == null &&
    !completion.isCustomSearch &&
    (completerName === "copies" || completion.tabId != null ||
      /^https?:/i.test(completion.url ?? ""));
}

// Returns { text, title, picture }, { canPeek: true } if the site would have to be asked, or { error }.
export async function getDetail(completion, copies) {
  if (completion.copyId != null) {
    const copy = copies.find(({ id }) => id === completion.copyId);
    return { text: copy?.text ?? "", title: copy?.title };
  }
  const { tabId, url } = completion;
  const detail = await chrome.runtime
    .sendMessage({ handler: "getListDetail", listedTabId: tabId, url })
    .catch(() => null);
  if (detail?.text || detail?.picture) {
    return detail;
  }
  return tabId != null ? { error: I18n.get("detail_noTabText") } : { canPeek: true };
}

// Returns the HTML of the text, from just before the first match if the list is for searching texts.
export async function detailToHtml(text, query, completerName) {
  const setting = meaningsSettings[completerName];
  const terms = getTerms(query);
  const regexps = await Promise.all(
    terms.map((term) => getRegexps(term, setting ?? "meaningsInVomnibar")),
  );
  let start = 0;
  if (setting) {
    const matches = regexps.map(({ all }) => text.search(all)).filter((index) => index >= 0);
    const first = matches.length > 0 ? Math.min(...matches) : 0;
    start = first > 200 ? text.lastIndexOf("\n", first - 100) + 1 : 0;
    // The text may have no lines at all.
    start = Math.max(start, first - 400);
  }
  const part = text.slice(start, start + maxLength);
  return (start > 0 ? "…" : "") + toHtml(part, regexps) +
    (start + maxLength < text.length ? "…" : "");
}
