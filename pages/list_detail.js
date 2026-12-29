// What an entry in the Vomnibar's list holds: what its page looks like, or its text.
import { getRegexps, getTerms, toHtml } from "./page_list_filter.js";

const maxLength = 4000;

// These show the text, since that's what the user is looking for. The others show the page.
const listsWithText = ["tabText", "copies"];

const meaningsSettings = {
  copies: "meaningsInCopies",
  tabText: "meaningsInTabText",
};

export const showsText = (completerName) => listsWithText.includes(completerName);

// Whether the entry is a tab, or a page on the web.
export const isPage = ({ url }) => /^https?:/i.test(url ?? "");

export function canHaveDetail(completerName, completion) {
  return Settings.get("detailInList") && completion != null && completion.command == null &&
    completion.headingIndex == null && completion.sentenceIndex == null &&
    !completion.isCustomSearch &&
    (completerName === "copies" || completion.tabId != null || isPage(completion));
}

// Returns { text, title, picture }. The picture is what the tab looked like when the user saw it
// last. Either can be missing. This asks no website for anything.
export async function getDetail(completerName, { copyId, tabId }, copies) {
  if (copyId != null) {
    const copy = copies.find(({ id }) => id === copyId);
    return { text: copy?.text ?? "", title: copy?.title };
  }
  return await chrome.runtime
    .sendMessage({ handler: "getTabDetail", listedTabId: tabId, withText: showsText(completerName) })
    .catch(() => null) ?? {};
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
