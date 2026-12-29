// Short descriptions of commands, for showing which keys can come next.
import * as allCommands from "./all_commands.js";

const japaneseLabels = {
  "scrollToTop": "ページの一番上へ",
  "scrollToBottom": "ページの一番下へ",
  "scrollToLeft": "左端へ",
  "scrollToRight": "右端へ",
  "copyCurrentUrl": "このページのURLを写す",
  "focusInput": "入力欄へ移る",
  "goPrevious": "前のページへ",
  "goNext": "次のページへ",
  "nextFrame": "次の枠へ",
  "mainFrame": "一番外の枠へ",
  "goUp": "URLの1つ上の階層へ",
  "goToRoot": "サイトのトップへ",
  "LinkHints.activateModeToCopyLinkUrl": "リンクのURLを写す",
  "LinkHints.copyAsMarkdown": "Markdownで写す",
  "LinkHints.copyAsMarkdownAndOpenChat": "写してAIのチャットへ渡す",
  "Vomnibar.activateReadPages": "読んだページを探す",
  "Vomnibar.activateTabText": "全タブの本文を探す",
  "closeDuplicateTabs": "重なったタブを閉じる",
  "Vomnibar.activateHeadings": "見出しの一覧",
  "Vomnibar.activateEditUrl": "URLを直して開く",
  "Vomnibar.activateEditUrlInNewTab": "URLを直して新しいタブで開く",
  "nextTab": "右のタブへ",
  "previousTab": "左のタブへ",
  "firstTab": "最初のタブへ",
  "lastTab": "最後のタブへ",
  "moveTabLeft": "タブを左へ動かす",
  "moveTabRight": "タブを右へ動かす",
  "duplicateTab": "タブを複製する",
  "zoomIn": "拡大する",
  "zoomOut": "縮小する",
  "zoomReset": "元の大きさに戻す",
  "toggleFixedElements": "邪魔な固定表示を消す・戻す",
  "toggleViewSource": "ソースを見る",
};

// Returns { name: description }, in Japanese if the browser is.
export function getCommandLabels(names) {
  const language = chrome.i18n?.getUILanguage?.() ?? globalThis.navigator?.language ?? "";
  const labels = language.startsWith("ja") ? japaneseLabels : {};
  return Object.fromEntries(
    names.map((name) => [
      name,
      labels[name] ?? allCommands.list.find((command) => command.name === name)?.desc ?? name,
    ]),
  );
}
