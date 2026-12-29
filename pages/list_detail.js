// What an entry in the Vomnibar's list holds: the text of the tab, of the page or of what was copied.
import "../lib/markdown.js";
import "../lib/html_text.js";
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

// Returns { text, title }, { canPeek: true } if the page would have to be asked for, or { error }.
// `peek`: whether to ask for it.
export async function getDetail(completion, copies, peek) {
  if (completion.copyId != null) {
    const copy = copies.find(({ id }) => id === completion.copyId);
    return { text: copy?.text ?? "", title: copy?.title };
  }
  const { tabId, url } = completion;
  const detail = await chrome.runtime.sendMessage({ handler: "getListDetail", tabId, url })
    .catch(() => null);
  if (detail?.text) {
    return detail;
  }
  if (tabId != null) {
    return { error: I18n.get("detail_noTabText") };
  }
  if (!peek) {
    return { canPeek: true };
  }
  const { html, error } = await chrome.runtime.sendMessage({ handler: "peek", url })
    .catch(() => null) ?? { error: "failed" };
  if (error) {
    if (error === "type") {
      return { error: I18n.get("peek_notPage") };
    }
    return { error: error === "action" ? I18n.get("peek_action") : I18n.get("peek_failed") };
  }
  const { title, paragraphs } = HtmlText.parse(html);
  const text = paragraphs.map((paragraph) => paragraph.text).join("\n");
  return text ? { text, title } : { error: I18n.get("peek_noText") };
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
