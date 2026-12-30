// Tests for what this fork adds to Vimium. Run with: node --js-regexp-modifiers --test tests/sol-vimium-jp/
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { createI18n } from "../fake_i18n.js";
const root = path.resolve(import.meta.dirname, "../..");
const { JSDOM } = createRequire(process.env.JSDOM_FROM ?? import.meta.url)("jsdom");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

const migemo = await import(path.join(root, "background_scripts/migemo.js"));
const dict = fs.readFileSync(path.join(root, "resources/migemo-dict.bin"));
migemo.setDictionary(dict.buffer.slice(dict.byteOffset, dict.byteOffset + dict.byteLength));
const meanings = await import(path.join(root, "background_scripts/meanings.js"));
meanings.setSynonyms(read("resources/synonyms.txt"));
const patterns = (text) => ({ direct: migemo.pattern(text), related: meanings.pattern(text) });
const re = (q) => new RegExp(migemo.pattern(q), "i");

test("ローマ字でよく使う日本語が見つかる", () => {
  const words = { kensaku: "検索", kaigi: "会議", riyoukiyaku: "利用規約", saikidou: "再起動",
    kaiyaku: "解約", henkin: "返金", ninshou: "認証", zeijakusei: "脆弱性", kikaigakushuu: "機械学習",
    kakikomi: "書き込み", tsukau: "使う", tukau: "使う", "sa-ba-": "サーバー", "buraujingu": "ブラウジング",
    shiharai: "支払い", siharai: "支払い", hokkaidou: "北海道", settei: "設定", arigatou: "ありがとう",
    "teiki kounyuu": "定期購入", teikiKounyuu: "定期購入", "kojin jouhou": "個人情報" };
  const missed = Object.entries(words).filter(([q, w]) => !re(q).test(w));
  assert.deepEqual(missed, []);
  assert.ok(re("kensaku").test("KENSAKU"));
  assert.ok(re("terms of").test("Terms of Service"));
  assert.ok(!re("kensaku").test("会議"));
});

test("ローマ字でない入力はそのまま探す", () => {
  for (const q of ["k", "検索", "a.b", "foo(", "\\", "123", "", "https://x"]) {
    assert.equal(migemo.pattern(q), null, q);
  }
});

test("どの入力でも正しい正規表現になり、余計なグループを作らない", () => {
  let seed = 7;
  const rnd = (n) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
  for (let i = 0; i < 400; i++) {
    const q = Array.from({ length: 2 + rnd(9) }, () => "aiueokstnhmyrwgzdbpjfvcxlq'- 09K"[rnd(32)]).join("");
    const p = migemo.pattern(q);
    if (p) assert.equal(new RegExp(`${p}|`).exec("").length, 1, q);
  }
});

test("短い入力でも大きなページで待たされない", () => {
  const text = "検索会議設定の利用規約に関する個人情報の取り扱いと解約についての説明です。".repeat(8000);
  for (const q of ["ka", "shi", "ko", "kan", "to"]) {
    const start = performance.now();
    const p = new RegExp(migemo.pattern(q), "gi");
    [...text.matchAll(p)];
    const ms = performance.now() - start;
    assert.ok(ms < 400, `${q}: ${ms}ms`);
  }
});

const messagesIn = (language) => JSON.parse(read(`_locales/${language}/messages.json`));
const englishI18n = createI18n(messagesIn("en"));

// A page with Vimium's content scripts loaded into it, as Chrome loads them.
function openPage(html, { settings = {}, respond, url = "https://example.com/", asModules = false } = {}) {
  const dom = new JSDOM(html, { runScripts: "outside-only", pretendToBeVisual: true, url });
  const w = dom.window;
  const highlights = new Map();
  const sent = [];
  const listeners = [];
  const area = () => ({ get: async () => ({}), set: async () => {}, remove: async () => {} });
  w.chrome = {
    i18n: englishI18n,
    runtime: {
      getURL: (p) => "chrome-extension://x/" + p, getManifest: () => ({ version: "0.1.0" }),
      id: "test",
      sendMessage: async (m) => {
        sent.push(m);
        if (m.handler === "getSearchPatterns") return respond ? respond(m) : patterns(m.text);
      },
      onMessage: { addListener: (f) => listeners.push(f) },
    },
    storage: { local: area(), sync: area(), session: area(), onChanged: { addListener() {} } },
    extension: { inIncognitoContext: false },
  };
  w.structuredClone = structuredClone;
  w.isUnitTests = true;
  w.CSS = { highlights };
  w.Highlight = class extends Set { constructor(...r) { super(r); } };
  w.Element.prototype.checkVisibility = function () { return !this.closest("[hidden],script,style"); };
  w.Range.prototype.getBoundingClientRect = () => ({ top: 10, bottom: 20, left: 0, right: 10, height: 10, width: 10 });
  w.scrollTo = () => {};
  const files = JSON.parse(read("manifest.json")).content_scripts[0].js
    .filter((f) => f !== "content_scripts/vimium_frontend.js");
  if (asModules) {
    for (const file of files) w.eval(`(() => { "use strict";\n${read(file)}\n})()`);
  }
  w.eval((asModules ? "" : files.map(read).join("\n;\n")) + `
    ;globalThis.windowIsFocused = () => true; globalThis.frameId = 0;
    ${asModules ? "" : "Object.assign(globalThis, { FindMode, HUD, PageText, MigemoClient, Settings, FindModeHistory, FilterHints, NormalModeCommands, AlphabetHints, LinkHintsMode, LocalHints, LinkHints, Markdown, ReadPage, ChatText, HintCoordinator, OPEN_BY_TEXT, Headings, KeyGuide, KeyboardUtils, NormalMode, Vomnibar, Marks, FixedElements, CollectedText, MarkdownCopy, Sentences, JumpMode, JapaneseWords, ExpandSelection, ListPreview, TabPicture, PaceMode, Notes, Translation, CurrentSection, CopyHistory, VisualMode, Mode, COPY_BLOCK_AND_OPEN_CHAT });"}
    globalThis.isEnabledForUrl = true;
    Settings._settings = Object.assign({}, Settings.defaultOptions, ${JSON.stringify(settings)});
    FindModeHistory.rawQueryList = [];
  `);
  w.HUD.hudUI = { show: async () => {}, hide() {}, postMessage: (m) => sent.push(m), iframeElement: { contentWindow: w, classList: w.document.body.classList, blur() {} } };
  w.HUD.init = async () => {};
  w.HUD.show = async (text) => sent.push({ hud: text });
  w.HUD.tween = { fade() {}, stop() {} };
  return { w, sent, highlights, count: () => sent.filter((m) => m.name === "updateMatchesCount").at(-1)?.matchCount };
}

// The extension's own pages load the content scripts as modules, which don't share what they declare.
test("拡張のページ: モジュールとして読んでも、ほかのファイルの物が見つかる", () => {
  const files = JSON.parse(read("manifest.json")).content_scripts[0].js;
  const imported = [...read("pages/all_content_scripts.js").matchAll(/^import "\.\.\/(.*)";/gm)].map((m) => m[1]);
  assert.deepEqual(imported.filter((f) => f !== "lib/url_utils.js"), files);

  const code = Object.fromEntries(files.map((f) => [f, read(f).replace(/^\s*\/\/.*$/gm, "")]));
  const shared = new Set();
  for (const source of Object.values(code)) {
    for (const m of source.matchAll(/globalThis\.(\w+)\s*=[^=]/g)) shared.add(m[1]);
    for (const m of source.matchAll(/Object\.assign\(globalThis, \{([^}]*)\}\)/g)) {
      for (const [name] of m[1].replace(/\/\/.*/g, "").matchAll(/\w+/g)) shared.add(name);
    }
  }
  // Common words, which the other files use for things of their own.
  const own = new Set(["character", "count", "line", "sentence", "word"]);
  const missing = [];
  for (const [file, source] of Object.entries(code)) {
    for (const [, name] of source.matchAll(/^(?:const|let|class|(?:async )?function)\*?\s+(\w+)/gm)) {
      const users = files.filter((f) => f !== file && new RegExp(`(?<![\\w.$"'\`-])${name}\\b(?!\\s*:)`).test(code[f]));
      if (users.length > 0 && !shared.has(name) && !own.has(name)) missing.push(`${name}: ${file} -> ${users}`);
    }
  }
  assert.deepEqual(missing, []);
});

test("拡張のページ: 付箋、縮小画像、見出しの表示がエラーにならない", async () => {
  const { w } = openPage(
    "<main><h1>設定</h1><p>a</p><h2>一覧</h2><p>b</p><h2>検索</h2><p>c</p></main>",
    { url: "https://options.example/", asModules: true },
  );
  assert.equal(w.Notes.isOn(), true);
  w.CurrentSection.isHidden = false;
  w.CurrentSection.update();
  assert.equal(typeof w.TabPicture.canTake(), "boolean");
  new w.FindMode();
  await w.HUD.search({ query: "settei" });
  await w.HUD.hideFindMode({ exitEventIsEnter: true });
  w.globalThis.isEnabledForUrl = false;
  assert.equal(w.Notes.isOn(), false);
});

const article = `<nav>検索メニュー</nav><main><h1>利用規約</h1><p>サイト内の検<b>索</b>機能を使えます。</p>
<p>解約は7日前までに連絡してください。</p><p>Kensaku とも書きます。検索結果は保存しません。</p></main>
<footer>会社概要</footer><script>検索</script>`;

test("ページ内検索: ローマ字で日本語が見つかり、nで動ける", async () => {
  const { w, count, highlights } = openPage(article);
  const mode = new w.FindMode();
  await w.HUD.search({ query: "kensaku" });
  assert.equal(count(), 4);
  assert.equal(highlights.get("vimium-find-match").size, 3);
  await w.HUD.hideFindMode({ exitEventIsEnter: true });
  assert.ok(!mode.modeIsActive);
  w.FindModeHistory.rawQueryList = ["kensaku"];
  const first = w.FindMode.query.activeMatchIndex;
  await w.NormalModeCommands.performFind(1);
  assert.equal(w.FindMode.query.activeMatchIndex, (first + 1) % 4);
  await w.NormalModeCommands.performBackwardsFind(1);
  assert.equal(w.FindMode.query.activeMatchIndex, first);
});

test("ページ内検索: \\M、設定、正規表現では文字どおりに探す", async () => {
  for (const [query, settings] of [["\\Mkensaku", {}], ["kensaku", { migemo: false }], ["\\rkensaku", {}]]) {
    const { w, count } = openPage(article, { settings });
    new w.FindMode();
    await w.HUD.search({ query });
    assert.equal(count(), 1, query);
  }
});

test("ページ内検索: 返事が遅くても、最後に打った文字の結果になる", async () => {
  const { w, count } = openPage(article, {
    respond: async ({ text }) => { await tick(text === "ka" ? 60 : 5); return patterns(text); },
  });
  new w.FindMode();
  w.HUD.search({ query: "ka" });
  w.HUD.search({ query: "kaiyaku" });
  // Enter straight after typing must wait for the result.
  await w.HUD.hideFindMode({ exitEventIsEnter: true });
  assert.equal(w.FindMode.query.rawQuery, "kaiyaku");
  assert.equal(count(), 1);
  await tick(90);
  assert.equal(w.FindMode.query.rawQuery, "kaiyaku");
});

test("ページ内検索: 裏側が応答しない時も、普通の検索として動く", async () => {
  const { w, count } = openPage(article, { respond: () => { throw new Error("gone"); } });
  new w.FindMode();
  await w.HUD.search({ query: "kensaku" });
  assert.equal(count(), 1);
});

test("リンク: ローマ字で日本語のリンクを絞り込む", () => {
  const { w } = openPage("<p>x</p>");
  const markers = ["お問い合わせ", "利用規約", "ログイン", "Login help"].map((linkText, i) => ({
    linkText, stableSortCount: i, isLocalMarker: () => false, hintString: "",
  }));
  const filter = (typed, patterns = true) => {
    const hints = new w.FilterHints();
    hints.linkTextKeystrokeQueue = [...typed];
    hints.migemoPatterns = patterns ? { [typed]: migemo.pattern(typed) } : {};
    return hints.getMatchingHints(markers, 0).linksMatched.map((m) => m.linkText);
  };
  assert.deepEqual([...filter("kiyaku")], ["利用規約"]);
  assert.deepEqual([...filter("toiawase")], ["お問い合わせ"]);
  assert.deepEqual([...filter("login")], ["Login help"]);
  assert.deepEqual([...filter("roguin")], ["ログイン"]);
  // Without romaji search, Vimium drops the letters it can't match and shows every link.
  assert.equal(filter("kiyaku", false).length, 4);
});

test("設定画面: 記録の削除は裏側に任せる（裏側の控えも消えるように）", () => {
  const source = read("pages/options.js");
  assert.ok(source.includes('handler: "clearReadPages"') && !source.includes("read_pages.js"));
  assert.ok(read("background_scripts/main.js").includes("clearReadPages: () => readPages.clear()"));
});

test("設定: 意味の検索は、機能ごとに切れて、初めは全部オン", async () => {
  const names = ["meaningsInFindMode", "meaningsInLinkHints", "meaningsInVomnibar", "meaningsInReadPages", "meaningsInHeadings", "meaningsInTabText"];
  const users = ["lib/migemo_client.js", "background_scripts/main.js", "background_scripts/completion/completers.js", "background_scripts/read_pages.js", "pages/page_list_filter.js", "background_scripts/tab_text.js"];
  const { w } = openPage("<p>x</p>");
  for (const name of ["japaneseInput", "headingsList", "showNextKeys", "tabTextSearch", "closeDuplicateTabs", "closeTabsInList", "repeatWithDot", "hideFixedElements", "collectForChat"]) {
    assert.equal(w.Settings.defaultOptions[name], true);
    assert.ok(read("pages/options.html").includes(`name="${name}"`) && read("pages/options.js").includes(`${name}: "boolean"`), name);
  }
  names.forEach((name, i) => {
    assert.equal(w.Settings.defaultOptions[name], true);
    assert.ok(read("pages/options.html").includes(`name="${name}"`) && read("pages/options.js").includes(`${name}: "boolean"`), name);
    assert.ok(read(users[i]).includes(`"${name}"`), name);
  });
  assert.ok(![...users, "lib/settings.js"].some((f) => /["']meanings["']|\bmeanings: /.test(read(f))));
  // Each switch leaves the other features alone.
  const q = "削除";
  const html = "<main><p>You can delete your data.</p></main>";
  for (const name of names) {
    const { w, sent } = openPage(html, { settings: { [name]: false } });
    new w.FindMode();
    await w.HUD.search({ query: q });
    assert.equal(sent.filter((m) => m.name === "updateMatchesCount").at(-1).relatedCount, name === "meaningsInFindMode" ? 0 : 1, name);
  }
});

test("公開前の点検: 部品がそろい、外からコードを読まない", () => {
  const m = JSON.parse(read("manifest.json"));
  const files = [m.background.service_worker, m.options_ui.page, m.action.default_popup,
    ...m.content_scripts.flatMap((c) => [...(c.js ?? []), ...(c.css ?? [])]), ...Object.values(m.icons)];
  for (const f of files) assert.ok(fs.existsSync(path.join(root, f)), f);
  assert.ok(m.name.length <= 75 && m.description.length <= 132, String(m.description.length));
  assert.deepEqual(m.permissions, ["tabs", "bookmarks", "history", "storage", "sessions", "notifications",
    "scripting", "favicon", "webNavigation", "search"]);
  for (const f of ["background_scripts/migemo.js", "lib/migemo_client.js", "background_scripts/meanings.js", "background_scripts/read_pages.js", "content_scripts/read_page.js", "lib/markdown.js", "lib/kana.js", "content_scripts/headings.js", "content_scripts/key_guide.js", "content_scripts/fixed_elements.js", "content_scripts/collected_text.js", "pages/page_list_filter.js", "background_scripts/tab_text.js", "background_scripts/text_search.js", "background_scripts/duplicate_tabs.js", "lib/vendor/jsmigemo.mjs"]) {
    assert.ok(!/\beval\(|new Function|innerHTML|insertAdjacentHTML|https:\/\//.test(read(f)), f);
  }
  for (const f of ["MIT-LICENSE.txt", "THIRD_PARTY_LICENSES.txt"]) assert.ok(read(f).length > 500, f);
});

test("設定: 保存した設定が、古いVimiumの設定と間違われない", () => {
  const source = read("lib/settings.js");
  assert.ok(!source.includes("Utils.getCurrentVersion()"));
});

test("タブ検索: ローマ字で日本語のタブが見つかり、一致した所だけ光る", async () => {
  globalThis.chrome = { i18n: englishI18n, storage: { sync: { get: async () => ({}) }, onChanged: { addListener() {} },
      session: { get: async () => ({}), set: async () => {} }, local: { get: async () => ({}) } },
    runtime: { getURL: (p) => "chrome-extension://x" + p, getManifest: () => ({ version: "0.1.0" }) },
    windows: { onFocusChanged: { addListener() {} } },
    tabs: { onActivated: { addListener() {} }, onRemoved: { addListener() {} }, onReplaced: { addListener() {} },
      query: async () => [
      { id: 1, url: "https://a.example/", title: "第3四半期の会議資料" }, { id: 2, url: "https://b.example/", title: "天気予報" }] } };
  Object.defineProperty(globalThis, "navigator", { value: { userAgent: "Chrome", language: "ja" }, configurable: true });
  await import(path.join(root, "lib/i18n.js"));
  await import(path.join(root, "lib/utils.js"));
  Utils._isFirefox = false; Utils._browserInfoLoaded = true;
  await import(path.join(root, "lib/url_utils.js"));
  await import(path.join(root, "background_scripts/tab_recency.js")).catch(() => {});
  const completers = await import(path.join(root, "background_scripts/completion/completers.js"));
  const bgUtils = await import(path.join(root, "background_scripts/bg_utils.js"));
  bgUtils.tabRecency?.init && (bgUtils.tabRecency.recencyScore = () => 0.5);
  const old = globalThis.fetch;
  globalThis.fetch = async () => ({ arrayBuffer: async () => dict.buffer.slice(dict.byteOffset, dict.byteOffset + dict.byteLength), text: async () => read("resources/synonyms.txt") });
  try {
    const multi = new completers.Multi([new completers.Tab()]);
    const found = await multi.filter({ query: "kaigi", queryTerms: ["kaigi"] });
    assert.deepEqual(found.map((s) => s.tabId), [1]);
    assert.match(found[0].html, /第3四半期の<span class='match'>会議<\/span>資料/);
    // Words with the same meaning come after the others, even in newer tabs.
    const query = async (q) => (await multi.filter({ query: q, queryTerms: q.split(" ") })).map((s) => s.title);
    const oldQuery = globalThis.chrome.tabs.query;
    globalThis.chrome.tabs.query = async () => ["ノートPCの選び方", "パソコン教室", "PCR検査", "Delete your account", "天気"]
      .map((title, id) => ({ id, title, url: `https://t.example/${id}` }));
    assert.deepEqual(await query("pasokon"), ["パソコン教室", "ノートPCの選び方"]);
    assert.deepEqual(await query("sakujo"), ["Delete your account"]);
    assert.deepEqual(await query("pasokon kyoushitsu"), ["パソコン教室"]);
    assert.match((await multi.filter({ query: "sakujo", queryTerms: ["sakujo"] }))[0].html, /<span class='match'>Delete<\/span>/);
    await Settings.onLoaded();
    const settings = Settings._settings.meaningsInVomnibar;
    Settings._settings.meaningsInVomnibar = false;
    assert.deepEqual(await query("pasokon"), ["パソコン教室"]);
    Settings._settings.meaningsInVomnibar = settings;
    globalThis.chrome.tabs.query = oldQuery;
    // 20,000 history entries, as many as Vimium keeps.
    const ranking = await import(path.join(root, "background_scripts/completion/ranking.js"));
    ranking.RegexpCache.useMeanings = true; ranking.RegexpCache.clear();
    const start = performance.now();
    for (let i = 0; i < 20000; i++) ranking.matches(["kakaku"], `https://www.example.com/articles/2026/12/${i}/index.html?ref=top`, `今日の話題 ${i} | 検索と会議のまとめサイト`);
    console.log(`履歴2万件の検索: ${Math.round(performance.now() - start)}ms`);
    assert.ok(performance.now() - start < 500);
  } finally { globalThis.fetch = old; }
});

const related = (q) => { const p = meanings.pattern(q); return p && new RegExp(p, "i"); };

test("Sudachiの辞書: 日本語、ローマ字、英語から引け、活用や語尾の違いも見つかる", () => {
  for (const [q, words] of Object.entries({
    kaiyaku: ["契約解除", "cancel"], 解約: ["キャンセル", "canceled"], cancel: ["取り消し"], zeijakusei: ["vulnerability"],
    arasuji: ["概要", "サマリー", "summary"], 概要: ["あらすじ"], appointment: ["予約", "アポ"], shimekiri: ["〆切", "deadline"],
    haraimodoshi: ["払い戻された", "払戻し"], キャンセル: ["取り消された", "取消"], sakujo: ["delete", "Deleted", "デリート"],
    updates: ["更新"], ゼイジャクセイ: ["vulnerabilities"], サブスク: ["subscription"],
  })) for (const w of words) assert.ok(related(q)?.test(w), `${q} -> ${w}`);
  for (const [q, w] of [["通知", "information"], ["kigen", "ご機嫌"], ["予約", "アポロ"], ["削除", "消費"], ["news", "new"]]) {
    assert.ok(!related(q)?.test(w), `${q} -x-> ${w}`);
  }
  for (const q of ["ka", "to", "ai", "xyzzy", "", "kaiyak", "a.b("]) assert.equal(meanings.pattern(q), null, q);
});

test("略語: PCやTVは、大文字の時だけ見つかる", () => {
  for (const [q, w] of [["パソコン", "PC"], ["pasokon", "ノートPCを買う"], ["pasokon", "PCs"], ["パソコン", "ＰＣ版"], ["terebi", "TV"],
    ["アメリカ", "USA"], ["pc", "パソコン"], ["AI", "人工知能"], ["世界保健機関", "WHO"]]) assert.ok(related(q)?.test(w), `${q} -> ${w}`);
  for (const [q, w] of [["パソコン", "pc"], ["パソコン", "PCR検査"], ["世界保健機関", "who is"], ["terebi", "ATV"]]) {
    assert.ok(!related(q)?.test(w), `${q} -x-> ${w}`);
  }
});

const mixed = `<main><p>Cancel your plan. 解約の前にお読みください。</p><p>契約解除すると元に戻せません。</p><p>解約金は無料です。Canceled plans are free.</p></main>`;
test("意味の検索: 文字どおりの一致を先に回り、そのあと意味の一致へ進む", async () => {
  const { w, sent, highlights } = openPage(mixed);
  new w.FindMode();
  await w.HUD.search({ query: "kaiyaku" });
  const last = sent.filter((m) => m.name === "updateMatchesCount").at(-1);
  assert.deepEqual([last.matchCount, last.relatedCount], [2, 3]);
  assert.equal(highlights.get("vimium-find-related").size, 3);
  await w.HUD.hideFindMode({ exitEventIsEnter: true });
  w.FindModeHistory.rawQueryList = ["kaiyaku"];
  const visited = [w.FindMode.getActiveMatchText()];
  for (let i = 0; i < 5; i++) { await w.NormalModeCommands.performFind(1); visited.push(w.FindMode.getActiveMatchText()); }
  assert.deepEqual(visited, ["解約", "解約", "Cancel", "契約解除", "Canceled", "解約"]);
  w.FindMode.clearHighlights();
  assert.equal(highlights.size, 0);
});

test("意味の検索: 英語だけのページを日本語で探せて、設定で止められる", async () => {
  const html = "<main><p>You can delete your data within 30 days.</p></main>";
  for (const [settings, expected] of [[{}, 1], [{ meaningsInFindMode: false }, 0]]) {
    const { w, sent } = openPage(html, { settings });
    new w.FindMode();
    await w.HUD.search({ query: "削除" });
    const last = sent.filter((m) => m.name === "updateMatchesCount").at(-1);
    assert.equal(last.relatedCount, expected);
    assert.equal(Boolean(w.FindMode.query.hasResults), expected === 1);
  }
});

test("検索: 新しいページで n を押すと、最初の一致から始まる", async () => {
  const { w } = openPage(mixed);
  w.FindModeHistory.rawQueryList = ["kaiyaku"];
  await w.NormalModeCommands.performFind(1);
  assert.equal(w.FindMode.query.activeMatchIndex, 0);
});

test("リンク: 意味の一致は、文字どおりの一致より後ろに出る", () => {
  const { w } = openPage("<p>x</p>");
  const markers = ["Sign up", "新規登録", "Help"].map((linkText, i) => ({ linkText, stableSortCount: i, isLocalMarker: () => false, hintString: "" }));
  const hints = new w.FilterHints();
  hints.linkTextKeystrokeQueue = [..."touroku"];
  hints.migemoPatterns = { touroku: migemo.pattern("touroku") };
  hints.relatedPatterns = { touroku: meanings.pattern("touroku") };
  assert.deepEqual([...hints.getMatchingHints(markers, 0).linksMatched.map((m) => m.linkText)], ["新規登録", "Sign up"]);
});

test("s: 途中でどのリンクにも当たらなくても、意味の一致まで打ち切れる", async () => {
  // Plays the background page's part.
  const open = (texts, settings = {}) => {
    const { w, sent } = openPage(texts.map((t, i) => `<a href="#${i}">${t}</a>`).join(""), { settings });
    w.eval(`{ let y = 0; DomUtils.getVisibleClientRect = () => ({ top: y += 30, left: 0, width: 50, height: 20 }); }
      DomUtils.getViewportTopLeft = () => ({ top: 0, left: 0 }); DomUtils.addFlashRect = () => document.createElement("div");

      Element.prototype.getClientRects = () => [];`);
    let opened = null;
    w.document.addEventListener("click", (e) => { opened = e.target.textContent; e.preventDefault(); });
    const hc = w.HintCoordinator;
    hc.sendMessage = (type, request = {}) => {
      if (type === "updateKeyState") {
        const words = request.linkTextKeystrokeQueue.join("").trim().split(/[\s\d]+/);
        const by = (source) => Object.fromEntries(words.map((x) => [x, source.pattern(x)]).filter(([, p]) => p));
        Object.assign(request, { hintKeystrokeQueue: [...request.hintKeystrokeQueue], linkTextKeystrokeQueue: [...request.linkTextKeystrokeQueue],
          migemoPatterns: by(migemo), relatedPatterns: by(meanings), mayMatchLater: meanings.isStartOfWord(words.at(-1)) });
      }
      hc[type](request);
    };
    const localHints = texts.map((t, i) => ({ element: w.document.querySelectorAll("a")[i], linkText: t, showLinkText: true, rect: { top: i * 30, left: 0, width: 9, height: 9 } }));
    hc.localHints = localHints;
    hc.onExit = [];
    const mode = hc.linkHintsMode = new w.LinkHintsMode(texts.map((t, i) => ({ frameId: 0, localIndex: i, linkText: t })), w.OPEN_BY_TEXT);
    const press = (keys) => keys.forEach((key) => mode.onKeyDownInMode({ key, code: "", type: "keydown", preventDefault() {}, stopImmediatePropagation() {} }));
    const typed = () => mode.markerMatcher.linkTextKeystrokeQueue.join("");
    const shown = () => sent.filter((m) => m.hud).at(-1).hud;
    return { press, typed, mode, shown, opened: () => opened };
  };
  // "sa" fits only "Save", and "saku" fits nothing.
  const a = open(["Save", "Delete", "Help"]);
  assert.equal(a.shown(), "Type a link's text.");
  // The typed text comes first, so that it's never cut off.
  for (const [key, text] of [["s", "s  (1 link, Enter)"], ["a", "sa  (1 link, Enter)"], ["k", "sak  (no link yet)"], ["u", "saku  (no link yet)"], ["j", "sakuj  (no link yet)"], ["o", "sakujo  (1 link, Enter)"]]) {
    a.press([key]);
    assert.equal(a.shown(), text);
  }
  assert.ok(a.mode.describeTypedText("x".repeat(60)).length <= 41);
  assert.equal(a.typed(), "sakujo");
  assert.equal(a.mode.markerMatcher.activeHintMarker.linkText, "Delete");
  assert.equal(a.opened(), null);
  a.press(["Enter"]);
  await tick(20);
  assert.equal(a.opened(), "Delete");
  // Typing mistakes are dropped, and what was typed before them stays.
  const b = open(["Save", "Delete", "Help"]);
  b.press([..."sakuxqjo"]);
  assert.equal(b.typed(), "sakujo");
  const c = open(["検索", "会議", "Help"]);
  c.press([..."kensaxku"]);
  assert.equal(c.typed(), "kensaku");
  c.press(["Backspace"]);
  assert.equal(c.typed(), "kensak");
  // Enter with nothing to open does nothing.
  const d = open(["Save", "Help"]);
  d.press([..."saku", "Enter"]);
  await tick(20);
  assert.equal(d.opened(), null);
  assert.equal(d.typed(), "saku");
  // Without waiting for Enter, a pause opens the link, but not in the middle of a word.
  const e = open(["Save", "Delete", "Help"], { waitForEnterForFilteredHints: false });
  e.press(["s", "a"]);
  await tick(300);
  assert.equal(e.opened(), null);
  e.press([..."kujo"]);
  await tick(700);
  assert.equal(e.opened(), "Delete");
});

const T = "`".repeat(3);
const doc = `<main><div class="h"><h2>使い方 <a href="#a">#</a></h2></div>
<p>まず <strong>設定 </strong>を<a href="/docs/a(1)">開き</a>、<code>npm i</code> を実行。<br>次へ。</p>
<ul><li>一つ目<ul><li>入れ子</li></ul></li><li><p>二つ目</p></li></ul><ol start="3"><li>三</li><li>四</li></ol>
<pre><code class="language-js">const a = "${T}";
b();
</code></pre>
<table><tr><th>名前</th><th>値</th></tr><tr><td>a|b</td><td>1</td></tr></table>
<blockquote><p>引用</p><p>二段目</p></blockquote><img src="/x.png" alt="図"><script>bad()</script><button>押す</button>
<h3>細かい話</h3><p>続き</p><h2>次の章</h2><p>別</p></main>`;
test("Markdown: 見出しは章ごと、部品の形を保って写す", () => {
  const { w } = openPage(doc);
  const md = w.Markdown.fromBlock(w.document.querySelector("h2"));
  assert.equal(md, [
    "## 使い方", "",
    "まず **設定** を[開き](https://example.com/docs/a%281%29)、`npm i` を実行。  ", "次へ。", "",
    "- 一つ目", "  - 入れ子", "- 二つ目", "",
    "3. 三", "4. 四", "",
    T + "`js", `const a = "${T}";`, "b();", T + "`", "",
    "| 名前 | 値 |", "| --- | --- |", "| a\\|b | 1 |", "",
    "> 引用", ">", "> 二段目", "",
    "![図](https://example.com/x.png)", "",
    "### 細かい話", "", "続き",
  ].join("\n"));
});

test("ym と yc: まとまりに印を付け、写し終わってからチャットを開く", async () => {
  const { w, sent } = openPage(`<nav><ul><li>メニュー</li></ul></nav>${doc}<div>${"これは段落の印がない長い文章です。".repeat(5)}</div>`);
  w.eval("DomUtils.getVisibleClientRect = (() => { let y = 0; return () => ({ top: y += 30, left: 0, width: 50, height: 20 }); })(); DomUtils.getViewportTopLeft = () => ({ top: 0, left: 0 });");
  const names = [...w.LocalHints.getBlockHints()].map((h) => h.element.nodeName);
  assert.ok(!names.includes("LI") && names.includes("H2") && names.includes("PRE") && names.includes("DIV"));
  assert.equal(names.filter((n) => n === "UL").length, 1);
  w.getSelection().selectAllChildren(w.document.querySelector("blockquote"));
  // The page itself can copy.
  let clip = null;
  w.document.execCommand = (name) => {
    const e = new w.Event("copy", { bubbles: true, cancelable: true });
    e.clipboardData = { setData: (_t, v) => clip = v };
    w.document.body.dispatchEvent(e);
    return name === "copy" && e.defaultPrevented;
  };
  w.LinkHints.copyBlock(true);
  await tick(20);
  assert.ok(clip.startsWith("引用\n\n二段目") && clip.includes("](https://example.com/)"));
  assert.equal(sent.find((m) => m.handler === "openChat").text, clip);
  assert.ok(!sent.some((m) => m.name === "copyToClipboard"));
  w.LinkHints.copyBlock(false);
  await tick(20);
  assert.match(sent.at(-1).hud, /^Copied/);
});

test("ym と yc: クリップボードが使えない時も、黙って止まらない", async () => {
  for (const [openChat, answer] of [[true, false], [true, null], [false, false], [false, true]]) {
    const { w, sent } = openPage(doc);
    w.document.execCommand = () => false;
    w.getSelection().selectAllChildren(w.document.querySelector("blockquote"));
    w.LinkHints.copyBlock(openChat);
    await tick(80);
    assert.ok(sent.some((m) => m.name === "copyToClipboard") && sent.some((m) => m.hud));
    if (answer != null) w.HUD.handleUIComponentMessage({ data: { name: "clipboardResult", copied: answer } });
    await tick(answer == null ? 1600 : 20);
    if (openChat) assert.ok(sent.some((m) => m.handler === "openChat"));
    else assert.match(sent.at(-1).hud, answer ? /^Copied/ : /^Couldn't/);
  }
});

test("yc: 開いたチャットの入力欄に入れ、送信はしない", async () => {
  const setUp = (html, handlesPaste) => {
    const page = openPage(html);
    const { w } = page;
    w.Element.prototype.getClientRects = function () { return this.closest("[hidden]") ? [] : [1]; };
    w.DataTransfer = class { setData(_t, v) { this.v = v; } getData() { return this.v; } };
    w.ClipboardEvent = class extends w.Event { constructor(t, o) { super(t, o); this.clipboardData = o.clipboardData; } };
    page.got = [];
    w.document.addEventListener("paste", (e) => {
      if (handlesPaste) { e.preventDefault(); page.got.push([e.target.id, e.clipboardData.getData()]); }
    });
    w.document.execCommand = (n, _u, v) => { page.got.push([w.document.activeElement.id, n, v]); return true; };
    w.ChatText.interval = 10;
    return page;
  };
  const box = '<div id="e" contenteditable="true" tabindex="0"></div>';
  const a = setUp(`<div hidden><div id="h" contenteditable="true"></div></div><textarea id="t"></textarea>`, true);
  setTimeout(() => a.w.document.body.insertAdjacentHTML("beforeend", box), 60);
  assert.equal(await a.w.ChatText.insertWhenReady("# 見出し"), true);
  assert.deepEqual(a.got, [["e", "# 見出し"]]);
  // An editor which is replaced while the page starts gets the text again.
  const b = setUp(box, true);
  setTimeout(() => b.w.document.getElementById("e").outerHTML = box.replace('"e"', '"e2"'), 100);
  assert.equal(await b.w.ChatText.insertWhenReady("x"), true);
  assert.deepEqual(b.got.map((g) => g[0]), ["e", "e2"]);
  const c = setUp('<textarea id="t"></textarea>', false);
  c.w.ChatText.timeToPreferEditor = 50;
  assert.equal(await c.w.ChatText.insertWhenReady("x"), true);
  assert.deepEqual(c.got, [["t", "insertText", "x"]]);
  const d = setUp("<p>ログイン</p>", true);
  d.w.ChatText.timeToWaitForBox = 50;
  assert.equal(await d.w.ChatText.insertWhenReady("x"), false);
  assert.ok(d.sent.some((m) => m.hud));
  // Only the page set as the AI chat asks for the text.
  assert.equal(d.w.ChatText.isChatPage(), false);
});

// The page store, on a pretend IndexedDB.
await import(createRequire(process.env.JSDOM_FROM ?? import.meta.url).resolve("fake-indexeddb/auto"));
const local = {};
const storeChrome = {
  storage: { sync: { get: async () => ({}) }, onChanged: { addListener() {} }, local: { get: async () => ({ ...local }) },
    session: { get: async () => ({}), set: async () => {}, setAccessLevel() {} } },
  runtime: { getURL: (p) => "ext:" + p, getManifest: () => ({ version: "0.2.0" }) },
};
globalThis.chrome = storeChrome;
const storeFetch = async (u) => u.includes("synonyms")
  ? { text: async () => read("resources/synonyms.txt") }
  : { arrayBuffer: async () => dict.buffer.slice(dict.byteOffset, dict.byteOffset + dict.byteLength) };
globalThis.fetch = storeFetch;
const readPages = await import(path.join(root, "background_scripts/read_pages.js"));

test("読んだページ: オフの間は何も残さず、オンにすると内容や意味で探せる", async () => {
  globalThis.chrome = storeChrome;
  globalThis.fetch = storeFetch;
  const page = { url: "https://a.example/plan#x", title: "Plans", text: "Compare our plans. You can cancel at any time for free." };
  await readPages.save(page);
  assert.equal(await readPages.count(), 0);
  local.rememberPages = true;
  await readPages.save(page);
  await readPages.save(page);
  await readPages.save({ url: "https://b.example/", title: "料金の比較", text: "各社の料金を比べました。解約はいつでもできます。" });
  await readPages.save({ url: "https://c.example/", title: "天気", text: "明日は晴れです。" });
  await readPages.save({ url: "file:///etc/x", title: "x", text: "解約" });
  assert.equal(await readPages.count(), 3);
  const urls = async (...q) => (await readPages.search(q)).map((r) => r.page.url);
  assert.deepEqual(await urls("kaiyaku"), ["https://b.example/", "https://a.example/plan"]);
  assert.deepEqual(await urls("kaiyaku", "muryou"), ["https://a.example/plan"]);
  assert.deepEqual(await urls("hikaku", "ryoukin"), ["https://b.example/", "https://a.example/plan"].slice(0, (await urls("hikaku", "ryoukin")).length));
  assert.deepEqual(await urls("hare"), ["https://c.example/"]);
  assert.deepEqual(await urls("sonzaishinai"), []);
  assert.match((await readPages.search(["kaiyaku"]))[0].snippet, /解約はいつでも/);
  Settings._settings.meaningsInReadPages = false;
  assert.deepEqual(await urls("kaiyaku"), ["https://b.example/"]);
  Settings._settings.meaningsInReadPages = true;
  await readPages.remove(["https://b.example/#top"]);
  assert.deepEqual(await urls("kaiyaku"), ["https://a.example/plan"]);
  await readPages.clear();
  assert.equal(await readPages.count(), 0);
});

test("読んだページ: 2000ページで打つたびに待たされない。古い物は消える", async () => {
  globalThis.chrome = storeChrome;
  globalThis.fetch = storeFetch;
  local.rememberPages = true;
  const text = "検索会議設定の利用規約に関する個人情報の取り扱いについての説明です。Terms apply. ".repeat(100);
  const db = await new Promise((r) => { const q = indexedDB.open("read-pages", 1); q.onsuccess = () => r(q.result); });
  const tx = db.transaction("pages", "readwrite");
  const day = 86400000;
  for (let i = 0; i < 2005; i++) tx.objectStore("pages").put({ url: `https://e.example/${i}`, title: `ページ${i}`, text, time: Date.now() - (i === 7 ? 100 * day : i * 1000) });
  await new Promise((r) => tx.oncomplete = r);
  await readPages.remove([]);
  await readPages.save({ url: "https://new.example/", title: "新", text: "解約の手順です" });
  assert.equal(await readPages.count(), 2000);
  assert.equal((await readPages.search(["ページ7"])).filter((r) => r.page.url.endsWith("/7")).length, 0);
  for (const q of ["kaiyaku", "sonzaishinai", "sai"]) {
    const start = performance.now();
    await readPages.search([q]);
    const ms = performance.now() - start;
    console.log(`2000ページの検索 ${q}: ${Math.round(ms)}ms`);
    assert.ok(ms < 1500, `${q}: ${ms}ms`);
  }
  await readPages.clear();
});

test("読んだページ: 15秒見たページだけを、一度だけ残す。パスワード欄のページは残さない", async () => {
  const body = `<p>${"読んだ文章です。".repeat(60)}</p>`;
  for (const [html, focused, expected] of [[body, true, 1], [body, false, 0], [body + "<input type=password>", true, 0], ["<p>短い</p>", true, 0]]) {
    const { w, sent } = openPage(html);
    w.document.hasFocus = () => focused;
    for (let i = 0; i < 4; i++) w.ReadPage.tick();
    assert.equal(sent.filter((m) => m.handler === "savePage").length, 0);
    for (let i = 0; i < 6; i++) w.ReadPage.tick();
    const saved = sent.filter((m) => m.handler === "savePage");
    assert.equal(saved.length, expected);
    if (expected) assert.ok(saved[0].page.text.includes("読んだ文章"));
  }
});

test("日本語入力がオンのまま: かなや打ちかけの文字、全角でも、日本語と英語が見つかる", () => {
  const words = { けんさく: "検索", けんs: "検索", けんｓ: "検索", さくじょ: "削除", "ていき　こうにゅう": "定期購入",
    りようきやく: "利用規約", さーばー: "サーバー", ｐｄｆ: "PDF", ぉぎｎ: "login", ごおｇぇ: "Google", ぎてゅｂ: "GitHub",
    せっちんｇ: "Settings", こんえｃｔ: "Connect", でぇて: "Delete", ふぃぇ: "file", もじっぁ: "Mozilla", ぽぃｃｙ: "Policy", うぇｂ: "web" };
  assert.deepEqual(Object.entries(words).filter(([q, w]) => !re(q).test(w)), []);
  for (const q of ["検索", "ケンサク", "け", "検さく", "。。"]) assert.equal(migemo.pattern(q), null, q);
  assert.ok(!re("けんさく").test("会議 token"));
  assert.ok(!re("いｔ").test("wait"));
  // The meaning is found too.
  assert.match("Delete", new RegExp(meanings.pattern("さくじょ"), "i"));
  let seed = 3;
  const rnd = (n) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
  for (let i = 0; i < 400; i++) {
    const q = Array.from({ length: 2 + rnd(6) }, () => "あいうえおきしちつてんっゃゅょぁぃぇぉゔふでーkstｎｇ。 　"[rnd(37)] ?? "か").join("");
    const p = migemo.pattern(q);
    if (p) assert.equal(new RegExp(`${p}|`).exec("").length, 1, q);
  }
});

test("日本語入力がオンのまま: ページ内検索とタブ検索で使え、設定で止められる", async () => {
  const { w, count } = openPage(article);
  new w.FindMode();
  await w.HUD.search({ query: "けんさく" });
  assert.equal(count(), 4);
  const { RegexpCache } = await import(path.join(root, "background_scripts/completion/ranking.js"));
  const { useMigemo } = RegexpCache;
  RegexpCache.useMigemo = true;
  assert.ok(RegexpCache.get("けん").test("検索"));
  assert.ok(!RegexpCache.get("ke").test("検索"));
  RegexpCache.useMigemo = useMigemo;
  const before = globalThis.Settings;
  globalThis.Settings = { isLoaded: () => true, get: (name) => name !== "japaneseInput" };
  assert.equal(migemo.pattern("けんさく"), null);
  assert.ok(migemo.pattern("kensaku"));
  globalThis.Settings = before;
});

test("日本語入力がオンのまま: 命令のキーが、文字の欄の外でだけ働く", () => {
  const { w } = openPage("<input><p>x</p>");
  const [input, p] = w.document.querySelectorAll("input,p");
  const press = (props, target = p) => w.KeyboardUtils.getKeyCharString({ key: "Process", code: "", target, composedPath: () => [target], ...props });
  assert.equal(press({ code: "KeyS" }), "s");
  assert.equal(press({ code: "KeyS", shiftKey: true }), "S");
  assert.equal(press({ code: "Slash" }), "/");
  assert.equal(press({ code: "Slash", shiftKey: true }), "?");
  assert.equal(press({ key: "ｓ", code: "KeyS" }), "s");
  assert.equal(press({ key: "し", code: "KeyS" }), "s");
  assert.equal(press({ key: "　", code: "Space" }), "<space>");
  assert.equal(press({ code: "Digit3" }), "3");
  // Which bracket this is depends on the keyboard, so nothing should happen.
  assert.equal(press({ code: "BracketRight" }), "<process>");
  assert.equal(press({ code: "KeyS" }, input), "<process>");
  assert.equal(press({ code: "KeyS", isComposing: true }), "<process>");
  assert.equal(press({ key: "s", code: "KeyS" }, input), "s");
  assert.equal(w.KeyboardUtils.getTypedText({ key: "Process", code: "KeyK", target: p }), "k");
  assert.equal(w.KeyboardUtils.getTypedText({ key: "k", target: p }), "k");
  assert.equal(w.KeyboardUtils.getTypedText({ key: "Enter", target: p }), "");
  w.Settings._settings.japaneseInput = false;
  assert.equal(press({ code: "KeyS" }), "<process>");
});

const headingsPage = `<h1>利用規約</h1><h2>料金と<em>支払い</em></h2><h3>返金</h3><h2 hidden>隠れた見出し</h2><h2></h2>
<h2>Delete your account</h2><div role="heading" aria-level="4">細かい <b>&lt;条件&gt;</b></div><h2>お問い合わせ</h2>`;

test("見出し: 見えている見出しを順に集め、いま読んでいる所が分かる", () => {
  const { w, sent } = openPage(headingsPage);
  const tops = [-900, -300, 40, 700, 900, 1200];
  const shown = [...w.document.querySelectorAll("h1,h2,h3,[role=heading]")].filter((h) => !h.hidden && h.textContent);
  shown.forEach((h, i) => h.getBoundingClientRect = () => ({ top: tops[i], left: 0, width: 200, height: 20, bottom: tops[i] + 20, right: 200 }));
  const headings = w.Headings.collect();
  assert.deepEqual([...headings].map((h) => [h.level, h.text, h.isCurrent]), [[1, "利用規約", false], [2, "料金と支払い", false],
    [3, "返金", true], [2, "Delete your account", false], [4, "細かい <条件>", false], [2, "お問い合わせ", false]]);
  let scrolled = null;
  w.Element.prototype.scrollIntoView = function () { scrolled = this.textContent; };
  w.document.elementFromPoint = () => null;
  w.Headings.goTo(3);
  assert.equal(scrolled, "Delete your account");
  // ` goes back to where the user was.
  assert.ok(w.Marks.localRegisters["`"]);
  // A heading under a fixed bar is moved out from under it.
  w.document.body.insertAdjacentHTML("beforeend", `<header style="position:fixed"><b>bar</b></header>`);
  const bar = w.document.querySelector("header");
  bar.getBoundingClientRect = () => ({ bottom: 60, height: 60 });
  w.document.elementFromPoint = () => bar.firstChild;
  shown[3].getBoundingClientRect = () => ({ top: 0, left: 0, width: 200, height: 20 });
  let by = null;
  w.scrollBy = (options) => { by = options.top; };
  w.Headings.goTo(3);
  assert.equal(by, -68);
  shown[3].remove();
  w.Headings.goTo(3);
  assert.match(sent.at(-1).hud, /no longer/);
});

test("見出し: go で一覧を開き、見出しがない時と設定がオフの時は開かない", () => {
  for (const [html, settings, opened, message] of [[headingsPage, {}, 1, 0], ["<p>x</p>", {}, 0, 1], [headingsPage, { headingsList: false }, 0, 0]]) {
    const { w, sent } = openPage(html, { settings });
    const calls = [];
    w.Vomnibar.open = (_id, options) => calls.push(options);
    w.NormalModeCommands["Vomnibar.activateHeadings"](0);
    assert.equal(calls.length, opened);
    assert.equal(sent.filter((m) => m.hud).length, message);
    if (opened) assert.equal(calls[0].headings.length, 6);
  }
});

test("見出し: ローマ字と意味で絞れ、文字どおりの一致を先に選ぶ", async () => {
  const before = [globalThis.chrome, globalThis.Settings, globalThis.Utils];
  const { w } = openPage("<p>x</p>");
  const settings = {};
  Object.assign(globalThis, { Utils: w.Utils, Settings: { isLoaded: () => true, get: (name) => settings[name] ?? true },
    chrome: { runtime: { sendMessage: async ({ text }) => patterns(text) } } });
  const { filterHeadings } = await import(path.join(root, "pages/page_list_filter.js"));
  const headings = [["利用規約", 2], ["アカウントを削除する", 3], ["料金と支払い", 3, true], ["Delete <all>", 4], ["FAQ", 2]]
    .map(([text, level, isCurrent = false]) => ({ text, level, isCurrent }));
  const find = async (q) => {
    const { completions, selection } = await filterHeadings(headings, q);
    return [completions.map((c) => c.headingIndex), selection];
  };
  // Everything is listed at first, starting from where the user is.
  assert.deepEqual(await find(""), [[0, 1, 2, 3, 4], 2]);
  assert.deepEqual(await find("shiharai"), [[2], 0]);
  assert.deepEqual(await find("しはらい"), [[2], 0]);
  assert.deepEqual(await find("sakujo"), [[1, 3], 0]);
  assert.deepEqual(await find("delete"), [[1, 3], 1]);
  assert.deepEqual(await find("delete all"), [[3], 0]);
  assert.deepEqual(await find("zzz"), [[], -1]);
  settings.meaningsInHeadings = false;
  assert.deepEqual(await find("delete"), [[3], 0]);
  const { completions } = await filterHeadings(headings, "delete");
  assert.equal(completions[0].html, `<div class="heading heading-2"><span class="match">Delete</span> &lt;all&gt;</div>`);
  // Without an answer from the background page, this is a plain search.
  globalThis.chrome = { runtime: { sendMessage: async () => { throw new Error("gone"); } } };
  assert.deepEqual(await find("faq"), [[4], 0]);
  [globalThis.chrome, globalThis.Settings, globalThis.Utils] = before;
});

test("次のキーの案内: 少し止まると出て、続きを打つと消える", async () => {
  const { commands: _c, ...mod } = await import(path.join(root, "background_scripts/command_labels.js"));
  const { defaultKeyMappings } = await import(path.join(root, "background_scripts/commands.js"));
  const beforeChrome = globalThis.chrome;
  const keyMapping = {};
  for (const [keys, command] of Object.entries(defaultKeyMappings)) {
    if (keys.startsWith("<") && keys.length > 2) continue;
    if (keys.length === 1) keyMapping[keys] = { command, options: {} };
    else (keyMapping[keys[0]] ??= {})[keys.slice(1)] = { command: command.split(" ")[0], options: {} };
  }
  const labels = (language, names) => {
    const messages = messagesIn(language);
    return Object.fromEntries(names.map((n) => [n, messages[`command_${n.replaceAll(".", "_")}`]?.message]));
  };
  // Every two-key command has a Japanese label.
  const names = Object.values(keyMapping).filter((m) => !m.command).flatMap((m) => Object.values(m).map((e) => e.command));
  assert.ok(names.length > 25);
  for (const [name, label] of Object.entries(labels("ja", names))) assert.match(label, /[ぁ-ん一-龠]/, name);
  assert.equal(mod.getCommandLabels(["scrollToTop"]).scrollToTop, "Scroll to the top of the page");

  const open = (settings = {}) => {
    const { w } = openPage("<p>x</p>", { settings });
    w.KeyGuide.delay = 30;
    let asked = 0;
    w.chrome.runtime.sendMessage = async (m) => { asked++; return labels("ja", m.commands); };
    const mode = new w.NormalMode();
    mode.init();
    const run = [];
    mode.setCommandHandler(({ command }) => run.push(command.command));
    mode.setKeyMapping(keyMapping);
    const press = (key) => mode.onKeydown({ key, code: "", type: "keydown", target: w.document.body, preventDefault() {}, stopImmediatePropagation() {} });
    const guide = () => w.document.querySelector(".vimium-key-guide");
    return { press, guide, run, asked: () => asked };
  };
  const a = open();
  await tick(10);
  a.press("g");
  assert.equal(a.guide(), null);
  await tick(60);
  const rows = [...a.guide().children].map((row) => [...row.children].map((c) => c.textContent));
  assert.deepEqual(rows.find(([key]) => key === "o"), ["o", "見出しの一覧"]);
  assert.deepEqual(rows.find(([key]) => key === "g"), ["g", "ページの一番上へ"]);
  // Holding down Shift on the way to the next key leaves the guide open.
  a.press("Shift");
  assert.ok(a.guide());
  a.press("T");
  assert.equal(a.guide(), null);
  assert.deepEqual(a.run, ["previousTab"]);
  // Escape closes it too.
  a.press("g");
  await tick(60);
  assert.ok(a.guide());
  assert.equal(a.asked(), 1);
  a.press("Escape");
  assert.equal(a.guide(), null);
  // Quick typing never shows it.
  a.press("g");
  a.press("g");
  await tick(60);
  assert.equal(a.guide(), null);
  assert.deepEqual(a.run, ["previousTab", "scrollToTop"]);
  const b = open({ showNextKeys: false });
  await tick(10);
  b.press("g");
  await tick(60);
  assert.equal(b.guide(), null);
  b.press("g");
  assert.deepEqual(b.run, ["scrollToTop"]);
});

test("重なったタブ: 1つ残して閉じ、使っている物、固定、音の出ている物は閉じない", async () => {
  const { findDuplicates } = await import(path.join(root, "background_scripts/duplicate_tabs.js"));
  const recency = { 1: 0.1, 2: 0.9, 3: 0.5, 4: 0.2 };
  const closed = (tabs) => findDuplicates(tabs.map((t, i) => ({ id: i + 1, url: "https://a.example/", ...t })), (id) => recency[id] ?? 0)
    .map((t) => t.id).sort();
  // The one used last stays.
  assert.deepEqual(closed([{}, {}, {}]), [1, 3]);
  // The one in use stays, even if the others were used more recently.
  assert.deepEqual(closed([{ active: true }, {}, {}]), [2, 3]);
  assert.deepEqual(closed([{ pinned: true }, {}, { audible: true }]), [2]);
  assert.deepEqual(closed([{ url: "https://a.example/#a" }, { url: "https://a.example/#b" }, { url: "https://a.example/?q" }, {}]), []);
  assert.deepEqual(closed([{ url: "https://a.example/#" }, {}]), [1]);
  assert.deepEqual(closed([{ url: "about:blank" }, { url: "about:blank" }, { url: "" }, { url: undefined }]), []);
  assert.deepEqual(closed([{}]), []);
});

test("全タブの本文: ローマ字と意味で探せ、読めないタブは題名だけで探す", async () => {
  const before = globalThis.chrome;
  const texts = { 1: "この製品の解約は7日前までに連絡してください。", 2: "You can cancel at any time.", 3: null, 5: "解約" };
  const asked = [];
  let tabs = [{ id: 1, title: "利用規約", url: "https://a/" }, { id: 2, title: "Help", url: "https://b/" }, { id: 3, title: "設定", url: "chrome://settings" },
    { id: 4, title: "休止中 解約", url: "https://d/", discarded: true }, { id: 5, title: "秘密", url: "https://e/", incognito: true }, { id: 6, title: "固まった", url: "https://f/" }];
  const listener = { addListener() {} };
  globalThis.chrome = {
    ...before,
    tabs: { query: async () => tabs, onActivated: listener, onRemoved: listener, onReplaced: listener,
      sendMessage: async (id, message, options) => {
        asked.push(id);
        assert.deepEqual([message.handler, options.frameId], ["getPageText", 0]);
        if (id === 6) return new Promise(() => {});
        if (texts[id] == null) throw new Error("no page");
        return texts[id];
      } },
    windows: { onFocusChanged: listener },
    storage: { ...before.storage, session: sharedStorage() },
  };
  globalThis.fetch = storeFetch;
  const tabText = await import(path.join(root, "background_scripts/tab_text.js"));
  tabText.refresh();
  const start = Date.now();
  const find = async (...q) => (await tabText.search(q)).map((r) => r.tab.id);
  assert.deepEqual((await find("kaiyaku")).sort(), [1, 2, 4]);
  // A page which never answers holds this up for a second at most, and only once.
  assert.ok(Date.now() - start < 1500);
  assert.deepEqual(asked.sort(), [1, 2, 3, 6]);
  assert.equal((await find("kaiyaku")).at(-1), 2);
  assert.deepEqual(await find("riyou", "かいやく"), [1]);
  assert.deepEqual(await find("settei"), [3]);
  assert.deepEqual(await find(), []);
  assert.match((await tabText.search(["kaiyaku"])).find((r) => r.tab.id === 1).snippet, /解約は7日前/);
  // The word to look for on the page is one which is in its text, not only in its title.
  assert.equal(await tabText.startWalk(1, ["riyou", "kaiyaku"]), "kaiyaku");
  assert.equal(await tabText.startWalk(4, ["kaiyaku"]), null);
  assert.equal(await tabText.startWalk(99, ["kaiyaku"]), null);
  await tabText.startWalk(2, ["kaiyaku"]);
  assert.deepEqual(await tabText.readWalk(), { entries: [{ id: 1, term: "kaiyaku" }, { id: 2, term: "kaiyaku" }], index: 1 });
  tabText.forget(1);
  assert.deepEqual((await find("kaiyaku")).sort(), [2, 4]);
  Settings._settings.meaningsInTabText = false;
  assert.deepEqual(await find("kaiyaku"), [4]);
  Settings._settings.meaningsInTabText = true;
  // Fifty long pages.
  tabs = Array.from({ length: 50 }, (_, i) => ({ id: 100 + i, title: `t${i}`, url: `https://x/${i}` }));
  for (const t of tabs) texts[t.id] = "検索会議設定の利用規約に関する個人情報の取り扱いについての説明です。Terms apply. ".repeat(1500);
  tabText.refresh();
  for (const q of ["kaiyaku", "sai", "けん"]) {
    const from = performance.now();
    await tabText.search([q]);
    const ms = performance.now() - from;
    console.log(`50タブの検索 ${q}: ${Math.round(ms)}ms`);
    assert.ok(ms < 1500, `${q}: ${ms}ms`);
  }
  globalThis.chrome = before;
});

// Session storage which every page in a test shares, as Chrome's is.
const sharedStorage = () => {
  const data = {};
  return { data, get: async (key) => ({ [key]: structuredClone(data[key]) }), set: async (o) => void Object.assign(data, structuredClone(o)), remove: async (key) => void delete data[key] };
};

test(".: 直前の命令を別のタブでも繰り返し、移動は数えず、切ればキーをページに渡す", async () => {
  const session = sharedStorage();
  const keyMapping = { ".": { command: "repeatLastCommand", options: {} }, j: { command: "scrollDown", options: {} },
    x: { command: "removeTab", background: true, options: {} }, z: { i: { command: "zoomIn", background: true, options: {} } } };
  const open = (settings = {}) => {
    const { w, sent } = openPage("<p>x</p>", { settings });
    w.chrome.storage.session = session;
    w.NormalModeCommands.scrollDown = () => sent.push({ scrolled: true });
    const mode = new w.NormalMode();
    mode.init();
    mode.setKeyMapping(keyMapping);
    const press = async (keys) => {
      const results = [];
      for (const key of keys) {
        results.push(mode.onKeydown({ key, code: "", type: "keydown", target: w.document.body, preventDefault() {}, stopImmediatePropagation() {} }));
        await tick(3);
      }
      return results;
    };
    const run = () => sent.filter((m) => m.handler === "runBackgroundCommand").map((m) => [m.registryEntry.command, m.count]);
    return { w, sent, mode, press, run };
  };
  const a = open();
  await tick(10);
  a.mode.setKeyMapping(keyMapping);
  await a.press(".");
  assert.match(a.sent.at(-1).hud, /no command/);
  await a.press("3zi");
  await a.press("j.");
  assert.deepEqual(a.run(), [["zoomIn", 3], ["zoomIn", 3]]);
  await a.press("2..");
  assert.deepEqual(a.run().slice(2), [["zoomIn", 2], ["zoomIn", 2]]);
  await a.press("x");
  const b = open();
  await tick(10);
  b.mode.setKeyMapping(keyMapping);
  await b.press(".");
  assert.deepEqual(b.run(), [["removeTab", 1]]);
  const c = open({ repeatWithDot: false });
  await tick(10);
  c.mode.setKeyMapping(keyMapping);
  const [result] = await c.press(".");
  assert.equal(result, c.mode.continueBubbling);
  assert.deepEqual(c.run(), []);
});

test("zx: 固定の帯や覆いだけを消し、もう一度押すと戻す", () => {
  const { w, sent } = openPage(`<header id="bar" style="position:sticky;color:red"><nav>メニュー</nav></header>
    <div id="app" style="position:fixed"><main><p>${"本文です。".repeat(50)}</p><div id="inner" style="position:fixed">広告</div></main></div>
    <div id="cookie" style="position:fixed;display:flex !important">Cookie</div><div id="off" style="position:fixed">画面外</div>
    <div id="toast" style="position:fixed"></div><div id="gone" style="position:fixed;display:none">x</div><div class="vimium-reset x" style="position:fixed">HUD</div>
    <dialog id="modal" open style="position:fixed">登録してください</dialog><p id="text">普通の文章</p>`);
  const byId = (id) => w.document.getElementById(id);
  w.Element.prototype.getBoundingClientRect = function () {
    return this.id === "off" ? { top: 9999, bottom: 10099, left: 0, right: 100, width: 100, height: 100 }
      : this.id === "toast" ? { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 }
      : { top: 0, bottom: 50, left: 0, right: 100, width: 100, height: 50 };
  };
  const matches = w.Element.prototype.matches;
  w.Element.prototype.matches = function (s) { return s === ":modal" ? this.id === "modal" && this.open : matches.call(this, s); };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; };
  w.document.documentElement.style.overflowY = "hidden";
  w.NormalModeCommands.toggleFixedElements();
  assert.equal(sent.at(-1).hud, "Hid 4 items. zx brings back what it can");
  assert.equal(byId("bar").style.position, "static");
  assert.equal(byId("cookie").style.display, "none");
  assert.equal(byId("inner").style.display, "none");
  assert.equal(byId("modal").open, false);
  for (const id of ["app", "off", "toast", "text"]) assert.notEqual(byId(id).style.display, "none", id);
  assert.equal(w.document.documentElement.style.overflow, "auto");
  byId("modal").remove();
  w.NormalModeCommands.toggleFixedElements();
  assert.match(sent.at(-1).hud, /^Brought back/);
  assert.equal(byId("bar").style.position, "sticky");
  assert.equal(byId("cookie").style.display, "flex");
  assert.equal(byId("cookie").style.getPropertyPriority("display"), "important");
  assert.equal(byId("inner").style.display, "");
  const plain = openPage("<p>x</p>");
  plain.w.NormalModeCommands.toggleFixedElements();
  assert.match(plain.sent.at(-1).hud, /^Nothing/);
});

test("ym を重ねて yc: 別のページの分もまとめて渡し、渡したら空になる", async () => {
  const session = sharedStorage();
  const open = (html, settings = {}) => {
    const { w, sent } = openPage(html, { settings });
    w.chrome.storage.session = session;
    w.document.execCommand = () => {
      const e = new w.Event("copy", { bubbles: true, cancelable: true });
      e.clipboardData = { setData() {} };
      w.document.body.dispatchEvent(e);
      return true;
    };
    const copy = async (openChat) => {
      w.getSelection().selectAllChildren(w.document.querySelector("p"));
      w.LinkHints.copyBlock(openChat);
      await tick(20);
    };
    const chats = () => sent.filter((m) => m.handler === "openChat").map((m) => m.text);
    return { w, sent, copy, chats };
  };
  const a = open("<p>一つ目</p>");
  await a.copy(false);
  assert.equal(a.sent.at(-1).hud, "Copied 3 characters");
  await a.copy(false);
  const b = open("<p>二つ目</p>");
  await b.copy(false);
  assert.equal(b.sent.at(-1).hud, "Copied 3 characters. 2 for yc");
  const c = open("<p>三つ目</p>");
  await c.copy(true);
  const [text] = c.chats();
  assert.deepEqual(text.match(/.つ目/g), ["一つ目", "二つ目", "三つ目"]);
  assert.equal(text.match(/\(https:\/\/example\.com\/\)/g).length, 3);
  assert.equal(session.data.collectedText, undefined);
  await c.copy(true);
  assert.deepEqual(c.chats()[1].match(/.つ目/g), ["三つ目"]);

  // Text from a while ago is left out.
  await a.copy(false);
  session.data.collectedText.time -= 31 * 60 * 1000;
  await c.copy(true);
  assert.deepEqual(c.chats()[2].match(/.つ目/g), ["三つ目"]);

  // Without choosing anything more, Enter sends what there is, and Backspace discards it.
  const choose = async (key) => {
    session.data.collectedText = { time: Date.now(), texts: ["前の文章"] };
    const d = open("<p>x</p>");
    await d.w.CollectedText.updateCount();
    d.w.eval("DomUtils.getViewportTopLeft = () => ({ top: 0, left: 0 });");
    const exits = [];
    d.w.HintCoordinator.sendMessage = (type) => exits.push(type);
    d.w.HintCoordinator.localHints = [0, 1].map(() => ({ element: d.w.document.querySelector("p"), rect: { top: 0, left: 0 } }));
    const mode = new d.w.LinkHintsMode([0, 1].map((localIndex) => ({ frameId: 0, localIndex, linkText: "" })), d.w.COPY_BLOCK_AND_OPEN_CHAT);
    assert.match(d.sent.filter((m) => m.hud).at(-1).hud, /^Enter: send 1/);
    mode.onKeyDownInMode({ key, code: "", type: "keydown", preventDefault() {}, stopImmediatePropagation() {} });
    await tick(20);
    return { ...d, exits, mode };
  };
  const e = await choose("Enter");
  assert.deepEqual([e.chats(), e.exits], [["前の文章"], ["exit"]]);
  assert.equal(session.data.collectedText, undefined);
  const f = await choose("Backspace");
  assert.deepEqual([f.chats(), f.exits, session.data.collectedText], [[], [], undefined]);
  assert.ok(f.mode.hintMode.modeIsActive);

  const g = open("<p>四つ目</p>", { collectForChat: false });
  await g.copy(false);
  assert.equal(session.data.collectedText, undefined);
});

const terms = `<h1>利用規約</h1><p>最初に<b>お読み</b>ください。解約は更新日の7日前までにお申し
  出ください。「返金はありません。」と書いてあります。</p>
<h2>第8条 料金</h2><p>期間の途中でキャンセルしても返金しません。</p><p>----</p><p hidden>解約（見えない文）。</p>
<h2>Terms</h2><p>You can cancel at any time. We keep your data.</p>`;

test("文の一覧: ページを文に分け、上の見出しを付ける", () => {
  const { w } = openPage(terms);
  assert.deepEqual([...w.Sentences.collect()].map((s) => [s.text, s.heading]), [
    ["利用規約", ""],
    ["最初にお読みください。", "利用規約"],
    ["解約は更新日の7日前までにお申し 出ください。", "利用規約"],
    ["「返金はありません。」", "利用規約"],
    ["と書いてあります。", "利用規約"],
    ["第8条 料金", ""],
    ["期間の途中でキャンセルしても返金しません。", "第8条 料金"],
    ["Terms", ""],
    ["You can cancel at any time.", "Terms"],
    ["We keep your data.", "Terms"],
  ]);
});

test("文の一覧: 選んだ文の中の一致へ移って光り、n で次へ進む", async () => {
  const { w, sent, highlights } = openPage(terms);
  w.DomUtils.getViewportTopLeft = () => ({ top: 0, left: 0 });
  w.FindModeHistory.saveQuery = async (q) => { w.FindModeHistory.rawQueryList = [q]; };
  const active = () => String([...highlights.get("vimium-find-active")][0]);
  const place = () => w.getSelection().anchorNode.data.slice(w.getSelection().anchorOffset).slice(0, 6);
  const texts = [...w.Sentences.collect()].map((x) => x.text);
  const go = (start, query) => w.Sentences.goTo(texts.findIndex((t) => t.startsWith(start)), query);
  await go("期間の", "henkin");
  assert.equal(place(), "返金しません");
  assert.equal(active(), "返金");
  assert.ok(w.Marks.localRegisters["`"]);
  await w.NormalModeCommands.performFind(1);
  assert.equal(place(), "返金はありま");
  // A word with the same meaning.
  await go("You can", "kaiyaku");
  assert.equal(place(), "cancel");
  // Words which aren't next to each other.
  await go("解約は", "moushide kaiyaku");
  assert.equal(place(), "解約は更新日");
  // The page has changed since.
  w.document.querySelectorAll("p")[1].remove();
  await go("期間の", "henkin");
  assert.match(sent.at(-1).hud, /no longer/);
});

test("文の一覧: 打った言葉で絞れ、件数と文字どおりの一致が分かる", async () => {
  const before = [globalThis.chrome, globalThis.Settings, globalThis.Utils];
  const { w } = openPage("<p>x</p>");
  const settings = {};
  Object.assign(globalThis, { Utils: w.Utils, Settings: { isLoaded: () => true, get: (name) => settings[name] ?? true },
    chrome: { runtime: { sendMessage: async ({ text }) => patterns(text) } } });
  const { filterSentences, maxSentences } = await import(path.join(root, "pages/page_list_filter.js"));
  const sentences = ["You can cancel <now>.", "解約は7日前まで。", "天気の話。", "解約とキャンセルの違い。"].map((text) => ({ text, heading: "A <B>" }));
  const find = async (q, from = sentences) => {
    const { completions, selection, count } = await filterSentences(from, q);
    return [completions.map((c) => c.sentenceIndex), selection, count];
  };
  assert.deepEqual(await find(""), [[], -1, 0]);
  assert.deepEqual(await find("kaiyaku"), [[0, 1, 3], 1, 3]);
  assert.deepEqual(await find("かいやく 7日"), [[1], 0, 1]);
  assert.deepEqual(await find("zzz"), [[], -1, 0]);
  settings.meaningsInSentences = false;
  assert.deepEqual(await find("kaiyaku"), [[1, 3], 0, 2]);
  const [first] = (await filterSentences(sentences, "cancel")).completions;
  assert.equal(first.html, `<div class="sentence">You can <span class="match">cancel</span> &lt;now&gt;.</div><div class="sentence-heading">A &lt;B&gt;</div>`);
  // A long sentence is cut so that the match shows.
  const long = [{ text: "あ".repeat(500) + "解約" + "い".repeat(500), heading: "" }];
  const { html } = (await filterSentences(long, "kaiyaku")).completions[0];
  assert.match(html, /^<div class="sentence">…あ{40}<span class="match">解約<\/span>い{118}…<\/div>$/);
  // Many matches, on a long page.
  const many = Array.from({ length: 5000 }, (_, i) => ({ text: `解約の説明その${i}。`, heading: "" }));
  const start = performance.now();
  const [shown, , count] = await find("kaiyaku", many);
  assert.deepEqual([shown.length, count], [maxSentences, 5000]);
  assert.ok(performance.now() - start < 500);
  [globalThis.chrome, globalThis.Settings, globalThis.Utils] = before;
});

test("全タブのコピー: ウィンドウごとに題名とURLを並べ、yc で渡す分にも入れる", async () => {
  const { listTabs } = await import(path.join(root, "background_scripts/tab_list.js"));
  const current = { id: 2, windowId: 7, incognito: false };
  const tabs = [
    { windowId: 1, title: "他の窓", url: "https://a.example/" },
    { windowId: 7, title: "[公式] A\\B\n C", url: "https://b.example/x_(y)?q=1 2" },
    { windowId: 7, title: "", url: "chrome://settings" },
    { windowId: 9, title: "秘密", url: "https://secret.example/", incognito: true },
  ];
  assert.deepEqual(listTabs(tabs, current), { count: 3, text: `- [\\[公式\\] A\\\\B C](https://b.example/x_%28y%29?q=1%202)\n- [chrome://settings](chrome://settings)\n\n- [他の窓](https://a.example/)\n` });

  const { w, sent } = openPage("<p>x</p>", { respond: undefined });
  const store = {};
  w.chrome.storage.session = { get: async (k) => ({ [k]: store[k] }), set: async (o) => Object.assign(store, o), remove: async (k) => delete store[k] };
  const copied = [];
  w.HUD.copyToClipboard = async (text) => { copied.push(text); return true; };
  w.chrome.runtime.sendMessage = async (m) => m.handler === "getTabList" ? { text: `- list ${m.window}\n`, count: 3 } : undefined;
  await w.NormalModeCommands.copyTabList(1, { registryEntry: { options: {} } });
  await w.NormalModeCommands.copyTabList(1, { registryEntry: { options: { window: true } } });
  assert.deepEqual(copied, ["- list false\n", "- list true\n"]);
  assert.equal(sent.filter((m) => m.hud).at(-1).hud, "Copied 3 tabs. 2 for yc");
  assert.equal(store.collectedText.texts.length, 2);
  w.Settings._settings.copyTabList = false;
  await w.NormalModeCommands.copyTabList(1, { registryEntry: { options: {} } });
  assert.equal(copied.length, 2);
});

test("次のキーの案内: 番号を付けたタブの題名が出て、使っていない番号は出ない", async () => {
  const { w } = openPage("<p>x</p>");
  w.KeyGuide.delay = 5;
  w.chrome.runtime.sendMessage = async (m) => m.handler === "getNumberedTabs" ? { 2: "料金の表".repeat(20) } : { numberTab: "番号を付ける", goToNumberedTab: "番号のタブへ" };
  w.KeyGuide.showAfterPause({ a: { command: "numberTab" }, 1: { command: "goToNumberedTab", options: { number: "1" } }, 2: { command: "goToNumberedTab", options: { number: "2" } } });
  await tick(40);
  const rows = [...w.document.querySelectorAll(".vimium-key-guide-row")].map((row) => [...row.children].map((c) => c.textContent));
  assert.deepEqual(rows, [["2", "料金の表".repeat(10)], ["a", "番号を付ける"]]);
});

test("見つけた所を順に回る: ページに続きがあればそこへ、なければ次のタブを頼む", async () => {
  const { w, sent } = openPage("<p>解約1</p><p>解約2</p><p>解約3</p>");
  w.FindModeHistory.saveQuery = async (q) => { w.FindModeHistory.rawQueryList = [q]; };
  const place = () => w.getSelection().anchorNode.data;
  let answer;
  const asked = [];
  const send = w.chrome.runtime.sendMessage;
  w.chrome.runtime.sendMessage = async (m) => {
    if (m.handler !== "walkTabMatches") return send(m);
    asked.push([m.step, m.query, m.hasMore]);
    return answer ?? (m.hasMore ? "here" : "moved");
  };
  assert.equal(await w.FindMode.goToMatch("kaiyaku", () => 0), true);
  assert.equal(place(), "解約1");
  await w.NormalModeCommands.nextTabMatch();
  await w.NormalModeCommands.nextTabMatch();
  assert.equal(place(), "解約3");
  await w.NormalModeCommands.nextTabMatch();
  assert.equal(place(), "解約3");
  await w.NormalModeCommands.previousTabMatch();
  assert.equal(place(), "解約2");
  assert.deepEqual(asked, [[1, "kaiyaku", true], [1, "kaiyaku", true], [1, "kaiyaku", false], [-1, "kaiyaku", true]]);
  assert.equal(await w.FindMode.goToMatch("kaiyaku", (m) => m.length - 1), true);
  assert.equal(place(), "解約3");
  assert.equal(await w.FindMode.goToMatch("zzz", () => 0), false);
  for (const [result, message] of [["end", /last match/], ["none", /with ga first/]]) {
    answer = result;
    await w.NormalModeCommands.nextTabMatch();
    assert.match(sent.at(-1).hud, message);
  }
});

test("一覧を開き直す: 見出しと文は、いまのページから集め直す", async () => {
  const { w, sent } = openPage(terms);
  const opened = [];
  w.Vomnibar.open = (_id, options) => opened.push(options);
  let lastList;
  w.chrome.storage.session.get = async () => ({ lastList });
  await w.Vomnibar.resume(0);
  assert.match(sent.at(-1).hud, /no list/);
  lastList = { completer: "tabText", query: "kaiyaku", newTab: false, selectFirst: true, selected: { tabId: 3 } };
  await w.Vomnibar.resume(0);
  assert.deepEqual(opened.pop(), lastList);
  lastList = { completer: "sentences", query: "henkin", newTab: false, selectFirst: true, selected: { sentenceIndex: 6 } };
  await w.Vomnibar.resume(0);
  assert.equal(opened[0].sentences.length, 10);
  assert.deepEqual([opened[0].query, opened[0].selected.sentenceIndex], ["henkin", 6]);
  w.Settings._settings.resumeList = false;
  await w.Vomnibar.resume(0);
  assert.equal(opened.length, 1);
});

const jumpPatterns = ({ text }) => ({
  current: migemo.pattern(text),
  next: Object.fromEntries([..."abcdefghijklmnopqrstuvwxyz"].map((c) => [c, migemo.pattern(text + c)])),
});
const pressIn = (w) => (key, more = {}) =>
  w.handlerStack.bubbleEvent("keydown", { key, code: "", type: "keydown", target: w.document.body, preventDefault() {}, stopImmediatePropagation() {}, ...more });
// jsdom has no Selection.modify. This moves by characters within one text node.
const addModify = (w) => {
  Object.getPrototypeOf(w.getSelection()).modify = function (alter, direction, unit) {
    if (unit !== "character") return;
    const offset = Math.min(Math.max(this.focusOffset + (direction === "forward" ? 1 : -1), 0), this.focusNode.length);
    alter === "move" ? this.collapse(this.focusNode, offset) : this.extend(this.focusNode, offset);
  };
};

test("打った文字へ飛んで選択を始め、sで打った文字の所まで広げる", async () => {
  const { w, sent, highlights } = openPage("<p>まず解約の前に会社へ連絡し、解約後は返金を待つ。</p><p hidden>解約</p>", { respond: jumpPatterns });
  addModify(w);
  w.chrome.runtime.sendMessage = async (m) => { sent.push(m); return jumpPatterns(m); };
  const press = pressIn(w);
  const type = async (keys) => { for (const k of keys) press(k); await tick(60); };
  const labels = () => [...w.document.querySelectorAll(".vimium-jump-label")].map((l) => l.textContent);
  w.handlerStack.reset?.();
  w.NormalModeCommands.enterVisualModeAtText();
  await type("k");
  assert.deepEqual(labels(), []);
  await type("a");
  // 解約 and 会社 at least. No label is a letter which goes on with one of them.
  assert.ok(labels().length >= 3);
  assert.ok(!labels().includes("i"), labels().join());
  assert.equal(highlights.get("vimium-jump-match").size, labels().length);
  const before = labels();
  await type("iya");
  assert.equal(labels().length, 2);
  assert.ok(!labels().includes("k"));
  await type(["Backspace"]);
  await type("a");
  assert.equal(labels().length, 2);
  await type([labels()[1]]);
  assert.deepEqual(labels(), []);
  assert.ok(!highlights.has("vimium-jump-match"));
  const text = w.document.querySelector("p").firstChild;
  const s = w.getSelection();
  assert.deepEqual([s.anchorNode === text, s.anchorOffset, s.toString()], [true, text.data.lastIndexOf("解約"), "解"]);
  // In visual mode, forwards takes the match in, and so does backwards.
  await type("s");
  await type("henkin");
  await type(["Enter"]);
  assert.equal(s.toString(), "解約後は返金");
  await type("s");
  await type("renraku");
  await type(["Enter"]);
  assert.equal(s.toString(), "連絡し、");
  // Escape leaves the selection alone, and only ends the jump.
  await type("s");
  await type("kai");
  await type(["Escape"]);
  assert.deepEqual(labels(), []);
  assert.equal(s.toString(), "連絡し、");
  assert.ok(w.Mode.singletons["visual-mode-group"]);
  assert.ok(before.length);
});

test("打った文字へ飛ぶ: 一致が多い時も、続きの文字とラベルが混ざらない", async () => {
  const { w, sent } = openPage("<p>" + Array.from({ length: 60 }, (_, i) => `the${"abcdefghij"[i % 10]} `).join("") + "</p>");
  w.chrome.runtime.sendMessage = async (m) => { sent.push(m); return jumpPatterns(m); };
  const mode = new w.JumpMode();
  let jumped = null;
  mode.init({ onJump: (range) => jumped = range });
  const press = pressIn(w);
  press("t"); press("h"); press("e");
  await tick(60);
  const labels = [...w.document.querySelectorAll(".vimium-jump-label")].map((l) => l.textContent);
  assert.ok(labels.every((l) => !"abcdefghij".includes(l)));
  assert.equal(new Set(labels).size, labels.length);
  assert.ok(labels.length > 26 && labels.length < 60, String(labels.length));
  // Labels follow the page when it scrolls.
  w.handlerStack.bubbleEvent("scroll", { type: "scroll" });
  await tick(160);
  assert.ok(mode.modeIsActive);
  assert.deepEqual([...w.document.querySelectorAll(".vimium-jump-label")].map((l) => l.textContent), labels);
  // Typing on narrows it down.
  press("c");
  await tick(60);
  assert.equal(w.document.querySelectorAll(".vimium-jump-label").length, 6);
  press("Q", { shiftKey: true });
  await tick(20);
  assert.ok(mode.modeIsActive === false || jumped === null);
  if (!jumped) press("Enter");
  await tick(20);
  assert.match(String(jumped), /^thec$/);
  assert.ok(!mode.modeIsActive);
});

test("いまの章: 上に消えた見出しを、親の見出しと一緒に出す", async () => {
  const { w, sent } = openPage(`<header><h2>サイト名</h2></header><nav><h2>目次</h2></nav><main><h1>利用規約</h1><h2>料金</h2><h3>返金</h3><h2>解約</h2>
    <h2><a href="/other">関連記事</a></h2><h3><a href="#x">手続き</a></h3></main><footer><h2>会社</h2></footer>`);
  const tops = { サイト名: 0, 目次: 5, 利用規約: 100, 料金: 1000, 返金: 2000, 解約: 3000, 関連記事: 3500, 手続き: 4000, 会社: 5000 };
  let scroll = 0;
  w.Element.prototype.getBoundingClientRect = function () {
    const top = (tops[this.textContent] ?? 0) - scroll;
    return { top, bottom: top + 30, left: 60, right: 460, width: 400, height: 30 };
  };
  const { CurrentSection: c } = w;
  c.isHidden = false;
  const at = (y) => {
    scroll = y;
    c.update();
    return [...w.document.querySelectorAll(".vimium-current-section-heading")].map((h) => h.textContent);
  };
  assert.deepEqual(at(0), []);
  // The heading itself can still be seen.
  assert.deepEqual(at(110), ["サイト名"].slice(1));
  assert.deepEqual(at(500), ["利用規約"]);
  assert.deepEqual(at(1500), ["利用規約", "料金"]);
  assert.deepEqual(at(2500), ["利用規約", "料金", "返金"]);
  assert.deepEqual(at(3600), ["利用規約", "解約"]);
  assert.deepEqual(at(4500), ["利用規約", "解約", "手続き"]);
  assert.deepEqual(at(5500), ["利用規約", "解約", "手続き"]);
  assert.equal(w.document.querySelector(".vimium-current-section").style.left, "60px");
  await c.toggle();
  assert.equal(w.document.querySelector(".vimium-current-section"), null);
  assert.match(sent.at(-1).hud, /zc brings it back/);
  await c.toggle();
  assert.equal(at(2500).length, 3);
  w.Settings._settings.currentSection = false;
  assert.deepEqual(at(2500), []);
  // The site's own bar covers the top.
  w.Settings._settings.currentSection = true;
  const bar = w.document.createElement("div");
  bar.style.position = "fixed";
  w.document.body.append(bar);
  bar.getBoundingClientRect = () => ({ top: 0, bottom: 64, height: 64 });
  w.document.elementFromPoint = (_x, y) => y < 64 ? bar : w.document.body;
  // 返金 is behind the bar.
  assert.deepEqual(at(1980), ["利用規約", "料金", "返金"]);
  assert.equal(w.document.querySelector(".vimium-current-section").style.top, "64px");
});

test("いまの章: 見出しが少ないページと、一覧のページでは出ない", () => {
  for (const html of ["<h1>題名</h1><h2>章</h2>", ...["https://a.example/", "/item"].map((u) => `<h1>検索</h1>${`<h3><a href="${u}">結果</a></h3><a href="${u}"><h3>結果</h3></a>`.repeat(4)}`)]) {
    const { w } = openPage(html);
    w.Element.prototype.getBoundingClientRect = () => ({ top: -100, bottom: -70, left: 0, width: 100, height: 30 });
    w.CurrentSection.isHidden = false;
    w.CurrentSection.update();
    assert.equal(w.document.querySelector(".vimium-current-section"), null);
  }
});

test("コピーの履歴: Ctrl+Cで写した文章を残し、パスワード欄などは残さない", async () => {
  const html = '<p>解約は7日前まで</p><input id=a value="注文 A-1024"><input id=b type=password value=secret><input id=c autocomplete="cc-number" value=4242>';
  const { w, sent } = openPage(html);
  // The events here come from a script.
  w.forTrusted = (f) => f;
  w.eval("forTrusted = (f) => f;");
  w.CopyHistory.init();
  const copied = () => sent.filter((m) => m.handler === "addCopiedText").map((m) => m.text);
  const copy = async (element, onPage) => {
    const event = new w.Event("copy", { bubbles: true, cancelable: true });
    const data = {};
    event.clipboardData = { setData: (_t, s) => data.s = s, getData: () => data.s ?? "" };
    if (onPage) w.document.addEventListener("copy", onPage, { once: true });
    element.dispatchEvent(event);
    await tick();
  };
  const p = w.document.querySelector("p");
  w.getSelection().setBaseAndExtent(p.firstChild, 0, p.firstChild, 2);
  await copy(p);
  assert.deepEqual(copied(), ["解約"]);
  const [a, b, c] = ["a", "b", "c"].map((id) => w.document.getElementById(id));
  for (const input of [a, b, c]) { input.focus(); input.setSelectionRange(3, 9); await copy(input); }
  assert.deepEqual(copied(), ["解約", "A-1024"]);
  // A page puts its own text on the clipboard, or doesn't let the user copy.
  await copy(p, (e) => { e.clipboardData.setData("text/plain", "from the page"); e.preventDefault(); });
  await copy(p, (e) => e.preventDefault());
  assert.deepEqual(copied(), ["解約", "A-1024", "from the page"]);
  w.Settings._settings.copyHistoryFromPages = false;
  await copy(p);
  assert.equal(copied().length, 3);
  // Vimium's own commands.
  w.document.execCommand = () => {
    const event = new w.Event("copy", { bubbles: true, cancelable: true });
    event.clipboardData = { setData() {} };
    w.document.dispatchEvent(event);
    return true;
  };
  w.Settings._settings.copyHistoryFromPages = true;
  assert.equal(await w.HUD.copyToClipboard("https://example.com/"), true);
  await tick();
  assert.deepEqual(copied().slice(3), ["https://example.com/"]);
  w.CopyHistory.listed = [{ id: 4, text: "解約は 更新日の7日前までにお申し出" }];
  await w.CopyHistory.copyAgain(4);
  assert.equal(copied().at(-1), "解約は 更新日の7日前までにお申し出");
  assert.match(sent.findLast((m) => m.hud).hud, /解約は 更新日の7日前ま\.\.\./);
  w.chrome.extension.inIncognitoContext = true;
  await w.HUD.copyToClipboard("x");
  w.chrome.extension.inIncognitoContext = false;
  w.Settings._settings.copyHistory = false;
  await w.HUD.copyToClipboard("y");
  assert.equal(copied().length, 5);
});

test("日本語の単語と文節の区切り", () => {
  const { w } = openPage("");
  const cut = (text, byPhrase) => {
    const parts = [];
    for (let i = 0, end; (end = w.JapaneseWords.getEnd(text, i, byPhrase)) != null; i = end) parts.push(text.slice(i, end));
    return parts.join("|");
  };
  assert.equal(cut("解約は更新日の7日前までに"), "解約|は|更新|日|の|7|日前|まで|に");
  const phrases = ["解約は|更新日の|7日前までに|お申し出ください", "利用規約の|変更について", "インストールしてから", "Chromeを|再起動してください",
    "東京都渋谷区で|開催される|AIカンファレンスに|参加しました", "提供することは|ありません", "お客様の|同意が|必要と|なる|場合が|あります", "2026年1月17日から|新しい|規約が|適用されます"];
  assert.deepEqual(phrases.map((p) => cut(p.replaceAll("|", ""), true)), phrases);
  // Going back stops at the same places.
  for (const byPhrase of [false, true]) {
    const text = "解約は更新日の7日前までにお申し出ください";
    const parts = [];
    for (let i = text.length, start; i > 0; i = start) parts.unshift(text.slice(start = w.JapaneseWords.getStart(text, i, byPhrase), i));
    assert.equal(parts.join("|"), cut(text, byPhrase));
  }
  assert.equal(w.JapaneseWords.getEnd("plain English", 0), null);
  assert.equal(w.JapaneseWords.getStart("plain English", 5), null);
  assert.equal(w.JapaneseWords.getEnd("解約。次", 2), null);
  assert.equal(w.JapaneseWords.getStart("解約。 ", 4), 0);
});

test("選択モードの w e b W B aw: 日本語は単語ごと、英語は前と同じ", async () => {
  const html = "<p>解約は<b>更新</b>日の7日前まで。次に<rt hidden>x</rt>進む</p><p>plain English words</p>";
  const run = (settings, node, offset, keys) => {
    const { w } = openPage(html, { settings });
    addModify(w);
    const s = w.getSelection();
    s.setBaseAndExtent(node(w), offset, node(w), offset + 1);
    new w.VisualMode().init({ userLaunchedMode: true });
    const press = pressIn(w);
    const seen = [];
    for (const key of keys) { press(key); seen.push(s.toString()); }
    return seen;
  };
  const first = (w) => w.document.querySelector("p").firstChild;
  const english = (w) => w.document.querySelectorAll("p")[1].firstChild;
  assert.deepEqual(run({}, first, 0, "wwwwb"), ["解約", "解約は", "解約は更新", "解約は更新日", "解約は更新"]);
  assert.deepEqual(run({}, first, 0, "WWWBB"), ["解約は", "解約は更新日の", "解約は更新日の7日前まで。", "解約は更新日の", "解約は"]);
  assert.deepEqual(run({}, first, 0, "EEE").at(-1), "解約は更新日の7日前まで");
  assert.deepEqual(run({}, english, 0, "wwe"), ["plain ", "plain English ", "plain English words"]);
  assert.deepEqual(run({}, english, 0, "W"), ["plain "]);
  assert.deepEqual(run({ japaneseWords: false }, first, 0, "w"), ["解約は"]);
});

test("選択を広げる: + で単語、文節、文、段落、章の順に広がり、- で戻る", async () => {
  const html = `<main><h1>規約</h1><h2>料金</h2><p>返金は<b>しません</b>。</p><h2>解約</h2>
    <p>最初の文です。解約は更新日の7日前
      までにお申し出ください。最後の文。</p><ul><li>電話で受け付けます。</li><li>窓口</li></ul></main><footer>会社</footer>`;
  const { w, sent } = openPage(html);
  addModify(w);
  const s = w.getSelection();
  const text = w.document.querySelectorAll("p")[1].firstChild;
  const at = text.data.indexOf("更新日") + 1;
  s.setBaseAndExtent(text, at, text, at + 1);
  new w.VisualMode().init({ userLaunchedMode: true });
  const press = pressIn(w);
  const show = () => s.toString().replace(/\s+/g, " ").trim();
  const seen = [];
  for (let i = 0; i < 6; i++) { press("+"); seen.push(show()); }
  assert.deepEqual(seen.slice(0, 5), ["更新", "更新日の", "解約は更新日の7日前 までにお申し出ください。",
    "最初の文です。解約は更新日の7日前 までにお申し出ください。最後の文。",
    "解約 最初の文です。解約は更新日の7日前 までにお申し出ください。最後の文。電話で受け付けます。窓口"]);
  assert.match(seen[5], /^規約料金返金はしません。解約 .*窓口$/);
  assert.equal(sent.some((m) => /wider/.test(m.hud)), false);
  press("+");
  assert.match(sent.findLast((m) => m.hud).hud, /nothing wider/);
  for (const expected of [seen[4], seen[3], seen[2], seen[1], seen[0], "新"]) { press("-"); assert.equal(show(), expected); }
  press("-");
  assert.match(sent.findLast((m) => m.hud).hud, /started/);
  // Three at once, and then the selection goes on from there.
  press("3"); press("+");
  assert.equal(show(), seen[2]);
  // A list: the item, then the whole list. Bold text doesn't cut a phrase in two.
  const item = w.document.querySelector("li").firstChild;
  s.setBaseAndExtent(item, 0, item, 1);
  const list = [];
  for (let i = 0; i < 4; i++) { press("="); list.push(show()); }
  assert.deepEqual(list, ["電話", "電話で", "電話で受け付けます。", "電話で受け付けます。窓口"]);
  const bold = w.document.querySelector("p").firstChild;
  s.setBaseAndExtent(bold, 0, bold, 1);
  press("+"); press("+"); press("+");
  assert.equal(show(), "返金はしません。");
  w.Settings._settings.expandSelection = false;
  press("+");
  assert.equal(show(), "返金はしません。");
});

test("一覧と一緒にページが移り、Escで戻り、Enterで残る", async () => {
  const { w, highlights } = openPage(terms);
  let y = 300;
  Object.defineProperty(w, "scrollY", { get: () => y });
  w.innerHeight = 1000;
  w.scrollTo = (a, b) => y = a?.top ?? b;
  w.scrollBy = ({ top }) => y += top;
  let place = 2000;
  w.Range.prototype.getBoundingClientRect = () => ({ top: place - y, bottom: place - y + 30, left: 0, right: 100, width: 100, height: 30 });
  w.Element.prototype.scrollIntoView = () => assert.fail("The page is already there.");
  let marked = null;
  const mark = w.Marks.setPreviousPosition;
  w.Marks.setPreviousPosition = () => marked = y;
  w.Headings.flash = () => {};
  const { ListPreview: p } = w;
  w.Sentences.collect();
  w.Headings.collect();
  const send = (name, index, completer = "sentences") => p.onMessage({ name, completer, index });
  send("preview", 1);
  assert.equal(place - y, 200);
  assert.equal(highlights.get("vimium-preview").size, 1);
  place = 4000;
  send("preview", 2);
  assert.equal(y, 3800);
  send("cancelPreview");
  assert.equal(y, 300);
  assert.ok(!highlights.has("vimium-preview"));
  // The query was deleted, so the page goes back, and the list is still open.
  send("preview", 2);
  send("restorePreview");
  assert.equal(y, 300);
  send("preview", 1);
  await w.Sentences.goTo(1, "kaiyaku");
  assert.deepEqual([y, marked], [3800, 300]);
  assert.ok(!p.isActive);
  // Headings.
  y = 100; marked = null;
  send("preview", 1, "headings");
  w.Headings.goTo(1);
  assert.deepEqual([y, marked], [3800, 100]);
  // A click on the page leaves it where it is.
  send("preview", 1);
  send("endPreview");
  assert.equal(y, 3800);
  assert.equal(p.isActive, false);
  assert.equal(p.isUsedFor("tabs"), false);
  w.Settings._settings.movePageWithList = false;
  assert.equal(p.isUsedFor("sentences"), false);
});

test("タブの縮小画像: 見ている時だけ頼み、覆いが出ている間は頼まない", async () => {
  const { w, sent } = openPage("<p>x</p>");
  const count = () => sent.filter((m) => m.handler === "takeTabPicture").length;
  w.TabPicture.delay = 10;
  w.TabPicture.minInterval = 150;
  w.Vomnibar.vomnibarUI = { showing: true };
  w.TabPicture.init();
  await tick(40);
  assert.equal(count(), 0);
  w.Vomnibar.vomnibarUI.showing = false;
  for (let i = 0; i < 5; i++) w.dispatchEvent(new w.Event("scroll"));
  await tick(40);
  assert.equal(count(), 1);
  w.dispatchEvent(new w.Event("scroll"));
  await tick(40);
  assert.equal(count(), 1);
  await tick(150);
  assert.equal(count(), 2);
  w.Settings._settings.tabPictures = false;
  w.TabPicture.lastTime = -Infinity;
  w.TabPicture.take();
  assert.equal(count(), 2);
});

test("タブの縮小画像: 小さくして残し、別のタブが写った時と古いページの分は捨てる", async () => {
  const before = { chrome: globalThis.chrome, fetch: globalThis.fetch, bitmap: globalThis.createImageBitmap, canvas: globalThis.OffscreenCanvas };
  const store = {};
  const tabs = { 1: { id: 1, windowId: 5, active: true, url: "https://a/x#1" }, 2: { id: 2, windowId: 5, active: true, url: "https://b/" } };
  let captured = 0;
  let size = 1000;
  const drawn = [];
  globalThis.chrome = {
    storage: { session: { get: async (k) => ({ [k]: structuredClone(store[k]) }), set: async (o) => Object.assign(store, structuredClone(o)), remove: async (ks) => [ks].flat().forEach((k) => delete store[k]) } },
    tabs: { captureVisibleTab: async (id) => { captured++; assert.equal(id, 5); return "data:full"; }, get: async (id) => ({ ...tabs[id] }) },
  };
  globalThis.fetch = async () => new Response("full");
  globalThis.createImageBitmap = async () => ({ width: 1440, height: 900, close() {} });
  globalThis.OffscreenCanvas = class { constructor(w, h) { drawn.push([w, h]); } getContext() { return { drawImage() {} }; } async convertToBlob() { return new Blob([new Uint8Array(size)], { type: "image/webp" }); } };
  const pictures = await import(path.join(root, "background_scripts/tab_pictures.js"));
  await pictures.take(tabs[1]);
  assert.deepEqual(drawn, [[720, 450]]);
  assert.match(await pictures.get({ id: 1, url: "https://a/x#2" }), /^data:image\/webp;base64,AAAA/);
  assert.equal(await pictures.get({ id: 1, url: "https://a/y" }), null);
  assert.equal(await pictures.get({ id: 2, url: "https://b/" }), null);
  // The user has gone to another tab before the picture was there.
  const asked = { ...tabs[2] };
  tabs[2].active = false;
  await pictures.take(asked);
  assert.equal(await pictures.get(tabs[2]), null);
  await pictures.take({ ...tabs[1], incognito: true });
  await pictures.take({ ...tabs[1], active: false });
  assert.equal(captured, 2);
  // The oldest ones go once there are too many.
  size = 1200000;
  for (const id of [11, 12, 13, 14]) {
    tabs[id] = { id, windowId: 5, active: true, url: `https://t${id}/` };
    await pictures.take(tabs[id]);
    await tick(3);
  }
  const kept = Object.keys(store).filter((k) => k.startsWith("tabPicture:"));
  assert.deepEqual(kept.sort(), ["tabPicture:12", "tabPicture:13", "tabPicture:14"]);
  assert.deepEqual(Object.keys(store.tabPictures), ["12", "13", "14"]);
  await pictures.forget(13);
  assert.equal(store["tabPicture:13"], undefined);
  assert.equal(await pictures.get(tabs[13]), null);
  Object.assign(globalThis, { chrome: before.chrome, fetch: before.fetch, createImageBitmap: before.bitmap, OffscreenCanvas: before.canvas });
});

test("速読: 日本語は文節に近いまとまり、英語は2〜3語ずつに分ける", () => {
  const { w } = openPage("");
  const split = (text) => [...w.PaceMode.split(text)].map((u) => u.text);
  assert.deepEqual(split("更新日の7日前までに、「解約」の手続きをしてください。返金は、ありません。"), ["更新日の", "7日前までに、", "「解約」の", "手続きを", "してください。", "返金は、", "ありません。"]);
  assert.deepEqual(split("You can cancel your plan at any time. It's 3.5 dollars."), ["You can cancel", "your plan at", "any time.", "It's 3.5 dollars."]);
  // Nothing is left out, and the places are right.
  for (const text of ["Chromeの設定（詳細）を開き、OKを押す!? はい……", "――はじめに。", "A", "1. 注意：・火気 厳禁"]) {
    const units = [...w.PaceMode.split(text)];
    assert.ok(units.every((u) => text.slice(u.start, u.end) === u.text), text);
    const letters = (s) => s.replace(/[^\p{L}\p{N}]/gu, "");
    assert.equal(letters(units.map((u) => u.text).join("")), letters(text));
  }
  const time = (text, speed) => w.PaceMode.getTime(text, speed);
  assert.equal(time("更新日の", 600), 400);
  assert.equal(time("更新日の", 300), 800);
  assert.ok(time("です。", 600) > time("です", 600));
  assert.ok(time("cancel", 600) < time("解約解約解約", 600));
});

test("速読: 順に光り、キーで止めたり移ったりでき、続きから始まる", async () => {
  const { w, sent, highlights } = openPage("<nav>最初のメニューの項目がここにたくさん並んでいます。</nav><p>短い</p><p>更新日の7日前までに解約の手続きをしてください。返金はありません。</p><p>次の段落の文章です。</p>");
  const saved = {};
  w.chrome.storage.local = { get: async () => ({ readingSpeed: 3000 }), set: async (o) => Object.assign(saved, o) };
  const press = pressIn(w);
  const now = (name = "vimium-pace") => [...(highlights.get(name) ?? [])][0]?.toString();
  let mode = await w.NormalModeCommands.startPaceReading();
  assert.equal(now(), "更新日の");
  assert.equal(now("vimium-pace-sentence"), "更新日の7日前までに解約の手続きをしてください。");
  await tick(560);
  assert.notEqual(now(), "更新日の");
  press(" ");
  assert.ok(mode.isPaused);
  const stopped = now();
  await tick(200);
  assert.equal(now(), stopped);
  press("k"); assert.equal(now(), "更新日の");
  press("w"); assert.equal(now(), "7日前までに");
  press("b"); assert.equal(now(), "更新日の");
  press(")"); assert.equal(now(), "返金は");
  press("w"); press("("); assert.equal(now(), "返金は");
  press("("); assert.equal(now(), "更新日の");
  press("j"); assert.equal(now(), "次の");
  press("k"); assert.equal(now(), "更新日の");
  press("-"); assert.equal(saved.readingSpeed, 2500);
  press("+"); press("+"); assert.equal(saved.readingSpeed, 3000);
  press("w");
  press("q");
  assert.ok(!mode.modeIsActive && !highlights.has("vimium-pace") && !highlights.has("vimium-pace-sentence"));
  mode = await w.NormalModeCommands.startPaceReading();
  assert.equal(now(), "7日前までに");
  press("j");
  await tick(1200);
  assert.ok(!mode.modeIsActive);
  assert.match(sent.at(-1).hud, /reached the end/);
  // From the selection.
  const text = w.document.querySelectorAll("p")[1].firstChild;
  w.getSelection().setBaseAndExtent(text, text.data.indexOf("解約"), text, text.data.indexOf("手続き"));
  mode = await w.NormalModeCommands.startPaceReading();
  assert.equal(now(), "解約の");
  press("Escape");
  w.Settings._settings.paceReading = false;
  assert.equal(await w.NormalModeCommands.startPaceReading(), undefined);
});

test("付箋: このパソコンだけに残し、ローマ字で探せる", async () => {
  const before = globalThis.chrome;
  const store = {};
  globalThis.chrome = { ...before, storage: { ...before?.storage, local: { get: async (k) => ({ [k]: store[k] }), set: async (o) => Object.assign(store, o) } } };
  const notes = await import(path.join(root, "background_scripts/notes.js"));
  const url = "https://example.com/a?utm_source=x&id=1#part";
  await Promise.all([
    notes.save({ url, title: "規約", text: " 要確認 ", quote: "解約は", occurrence: 0 }),
    notes.save({ url: "https://example.com/b", title: "料金", text: "高い", quote: "月額" }),
  ]);
  const [note] = await notes.listForPage("https://example.com/a?id=1");
  assert.deepEqual([note.text, note.url, (await notes.list()).length], ["要確認", "https://example.com/a?id=1", 2]);
  assert.equal((await notes.listForPage("https://example.com/a?id=2")).length, 0);
  await notes.save({ ...note, text: "確認した" });
  assert.deepEqual((await notes.list()).map((n) => n.text), ["確認した", "高い"]);
  const texts = async (...terms) => (await notes.search(terms)).map(({ note }) => note.text);
  assert.deepEqual(await texts(), ["確認した", "高い"]);
  assert.deepEqual(await texts("kakunin"), ["確認した"]);
  assert.deepEqual(await texts("getsugaku"), ["高い"]);
  await notes.save({ ...note, text: "  " });
  await notes.remove((await notes.list())[0].id);
  assert.deepEqual(await notes.list(), []);
  globalThis.chrome = before;
});

test("付箋: 段落の横に出て、文が少し変わっても見つかり、書き直せる", async () => {
  const { w, sent } = openPage("<p>同じ文です。</p><p>同じ文です。</p><p id=a>更新日の8日前までに、解約の手続きをしてください。</p><p>まったく別の内容の段落です。</p>");
  let notes = [
    { id: 1, text: "<b>要確認</b>", quote: "更新日の7日前までに、解約の手続きをしてください。", occurrence: 0 },
    { id: 2, text: "二つ目", quote: "同じ文です。", occurrence: 1 },
    { id: 3, text: "迷子", quote: "もうこのページにはない段落の文章です。", occurrence: 0 },
  ];
  w.chrome.runtime.sendMessage = async (m) => { sent.push(m); return m.handler === "getNotes" ? { notes, idToShow: 1 } : undefined; };
  let shown = 0;
  w.Marks.setPreviousPosition = () => shown++;
  await w.Notes.load();
  assert.deepEqual([...w.Notes.placed].map(({ note, run }) => [note.id, run.text]), [[1, "更新日の8日前までに、解約の手続きをしてください。"], [2, "同じ文です。"]]);
  assert.equal(w.Notes.placed[1].run.pieces[0].node.parentElement, w.document.querySelectorAll("p")[1]);
  // It's text only, out of the page's reach, and the page goes to the one chosen from the list.
  assert.equal(w.Notes.placed[0].element.textContent, "<b>要確認</b>");
  const host = w.document.querySelector(".vimium-notes");
  assert.equal(host.shadowRoot, null);
  assert.ok(!w.document.documentElement.textContent.includes("要確認"));
  assert.equal(shown, 1);
  let asked;
  w.HUD.askForText = async (prompt, text) => { asked = text; return "直した"; };
  await w.Notes.write(w.document.querySelector("#a"));
  assert.equal(asked, "<b>要確認</b>");
  const saved = sent.findLast((m) => m.handler === "saveNote").note;
  assert.deepEqual([saved.id, saved.text, saved.quote, saved.occurrence, saved.url], [1, "直した", "更新日の8日前までに、解約の手続きをしてください。", 0, "https://example.com/"]);
  w.getSelection().selectAllChildren(w.document.querySelectorAll("p")[1]);
  w.HUD.askForText = async (prompt, text) => { asked = text; return null; };
  const count = sent.filter((m) => m.handler === "saveNote").length;
  w.LinkHints.writeNote();
  await tick();
  assert.equal(asked, "二つ目");
  assert.equal(sent.filter((m) => m.handler === "saveNote").length, count);
  // The page adds a paragraph later.
  const late = w.document.createElement("p");
  late.textContent = notes[2].quote;
  w.document.body.append(late);
  await tick(800);
  assert.equal(w.Notes.placed.length, 3);
  notes = [];
  await w.Notes.load();
  assert.equal(w.document.querySelector(".vimium-notes"), null);
  w.chrome.extension.inIncognitoContext = true;
  await w.Notes.write(late);
  assert.match(sent.at(-1).hud, /incognito/);
});

test("付箋の入力: 枠で打った文を受け取り、Escでやめられる", async () => {
  const { w, sent } = openPage("<p>x</p>");
  w.HUD.hudUI.show = async (m) => sent.push(m);
  let answer = w.HUD.askForText("Note:", "old");
  await tick();
  assert.deepEqual([sent.at(-1).name, sent.at(-1).text], ["askForText", "old"]);
  w.HUD.handleUIComponentMessage({ data: { name: "textEntered", text: "new" } });
  assert.equal(await answer, "new");
  assert.ok(!w.Mode.singletons["ask-for-text"]);
  answer = w.HUD.askForText("Note:", "");
  await tick();
  pressIn(w)("Escape");
  assert.equal(await answer, null);
});

test("翻訳: 選択中の t で、選んだ所だけを拡張の小窓に渡す", async () => {
  const { w, sent } = openPage("<p>You can cancel.</p>");
  addModify(w);
  const shown = [];
  w.Translation.ui = { iframeElement: w.document.createElement("iframe"), show: async (...args) => shown.push(args) };
  const text = w.document.querySelector("p").firstChild;
  w.getSelection().setBaseAndExtent(text, 4, text, 14);
  new w.VisualMode().init();
  const press = pressIn(w);
  press("t");
  assert.deepEqual([shown[0][0].text, shown[0][0].isCut, shown[0][1].focus], ["can cancel", false, true]);
  w.Translation.show("あ".repeat(6000));
  assert.deepEqual([shown[1][0].text.length, shown[1][0].isCut], [5000, true]);
  w.Translation.show("  ");
  assert.match(sent.at(-1).hud, /Select/);
  w.Settings._settings.translateSelection = false;
  press("t");
  assert.equal(shown.length, 2);
});

test("一覧の見た目: 最初の透け具合なら、真っ白や真っ黒のページの上でも文字が読める", () => {
  const css = read("pages/vomnibar_page.css");
  const variable = (name) => css.match(new RegExp(`--${name}: ([^;]+);`))[1];
  const hex = (name) => variable(name).match(/[0-9a-f]{2}/g).map((x) => parseInt(x, 16));
  const over = (color, alpha, below) => color.map((c, i) => c * alpha + below[i] * (1 - alpha));
  const luminance = (color) => color.map((c) => c / 255)
    .map((c) => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => {
    const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);
    return (light + 0.05) / (dark + 0.05);
  };
  const opacity = Number(read("lib/settings.js").match(/listDarkness: (\d+)/)[1]) / 100;
  assert.equal(Number(variable("opacity")), opacity);
  const tint = variable("tint").split(" ").map(Number);
  const [r, g, b, alpha] = variable("selected").match(/[\d.]+/g).map(Number);
  for (const page of [[255, 255, 255], [0, 0, 0]]) {
    const list = over(tint, opacity, page);
    const selected = over([r, g, b], alpha, list);
    for (const name of ["text", "faint-text", "match"]) {
      for (const [place, color] of Object.entries({ list, selected })) {
        const ratio = contrast(hex(name), color);
        assert.ok(ratio >= 6, `${name} on ${place}, page ${page[0]}: ${ratio.toFixed(2)}`);
      }
    }
    assert.ok(contrast(list, selected) > 1.5 || page[0] === 255);
  }
  // The gray URLs in the list of tabs can be read too, and are clearly weaker than the titles.
  for (const page of [[255, 255, 255], [0, 0, 0]]) {
    const list = over(tint, opacity, page);
    const selected = over([r, g, b], alpha, list);
    for (const [name, color] of [["gray", list], ["gray-when-selected", selected], ["gray-match", list], ["gray-match", selected]]) {
      assert.ok(contrast(hex(name), color) >= 4.5, `${name}: ${contrast(hex(name), color)}`);
    }
    assert.ok(contrast(hex("text"), hex("gray")) > 2.4);
    assert.match(css, /input::placeholder \{\s*color: var\(--gray\);/);
    assert.ok(contrast(hex("text"), hex("gray-when-selected")) > 1.7);
  }
  // The text of the page behind the list is much fainter than the list's own.
  const [onWhite, onBlack] = [255, 0].map((c) => over(tint, opacity, [c, c, c]));
  assert.ok(contrast(onWhite, onBlack) < 1.6);
  assert.ok(contrast(hex("text"), onWhite) > 12);
  // Nothing blurs the page or the letters.
  assert.ok(!/text-shadow|backdrop-filter|blur/.test(css.replace(/\/\*[^]*?\*\//g, "") + read("content_scripts/vimium.css").match(/iframe\.vomnibar-frame \{[^}]*\}/)[0]));
  // The icons of the kinds stand out from their tiles.
  const kinds = [...css.matchAll(/\.kind-(\w+) \{ color: #(\w+); \}/g)];
  assert.equal(kinds.length, 5);
  for (const [, name, code] of kinds) {
    const color = code.match(/../g).map((x) => parseInt(x, 16));
    for (const page of [[255, 255, 255], [0, 0, 0]]) {
      const list = over(tint, opacity, page);
      for (const below of [list, over([r, g, b], alpha, list)]) {
        assert.ok(contrast(color, over(color, 0.2, below)) >= 3, name);
      }
    }
  }
  // Only in the list of `gl`, the heading is below the sentence, and gray.
  assert.match(css, /\n\.sentence-heading \{\s*order: -1;/);
  assert.match(css, /#vomnibar\.sentences \.sentence-heading \{\s*order: 1;\s*color: var\(--gray\);/);
  // The border doesn't go through the letters of the name.
  assert.match(css.match(/#list-name \{[^}]*\}/)[0], /z-index: 1;/);
  // The sample in the options has the same colors.
  const options = read("pages/options.css");
  assert.ok(options.includes(`rgb(${tint.join(" ")} / var(--opacity))`));
  assert.ok(options.includes(`color: ${variable("text")};`));
});

test("一覧の見た目: 窓が不透明に塗られないように、枠とページの配色の指定がそろっている", () => {
  // Chrome paints a page in an iframe opaque unless both have the same color scheme.
  const scheme = read("pages/vomnibar_page.html").match(/name="color-scheme" content="([^"]+)"/)[1];
  assert.ok(read("content_scripts/vimium.css").match(/iframe\.vimium-ui-component-visible \{[^}]*\}/)[0].includes(`color-scheme: ${scheme};`));
  assert.ok(!/color-scheme/.test(read("pages/vomnibar_page.css")));
});

test("コピーしたURLを開く: ページがクリップボードを読ませない時は、Ctrl+V で開ける", () => {
  const { w, sent } = openPage("<p>x</p>");
  w.HUD.hudUI.setIframeVisible = () => {};
  const paste = (text) => {
    const event = new w.Event("paste", { bubbles: true, cancelable: true });
    event.clipboardData = { getData: () => text };
    w.document.body.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const press = (key, more) => w.handlerStack.bubbleEvent("keydown", new w.KeyboardEvent("keydown", { key, cancelable: true, ...more }));
  const opened = [];
  w.HUD.pasteListener = (text) => opened.push(text);
  const block = () => w.HUD.handleUIComponentMessage({ data: { name: "pasteBlocked" } });
  block();
  assert.match(sent.at(-1).hud, /Press Ctrl\+V/);
  // The page can't make up what the user pastes.
  assert.ok(!paste("https://fake/"));
  press("Escape");
  w.forTrusted = (handler) => handler;
  block();
  press("Control", { ctrlKey: true });
  press("v", { ctrlKey: true });
  assert.ok(paste("https://a/"));
  assert.deepEqual(opened, ["https://a/"]);
  // Only once.
  assert.ok(!paste("https://b/"));
  // Another key gives it up.
  for (const key of ["j", "Escape"]) {
    block();
    press(key);
    assert.ok(!paste("https://c/"), key);
  }
  assert.equal(opened.length, 1);
});

const linksPage = `<h1>規約の<a href="/part">一部</a></h1><h2><a href="/a">記事の題</a></h2><a href="https://other.example/b"><h3>検索結果の題</h3></a>
<h2 id="s1">料金<a href="#s1">#</a></h2><h2><a href="#s2">返金の章</a></h2><h2><a href="#/route">画面の題</a></h2><h2>普通の見出し</h2><h2><a href="javascript:x()">ボタン</a></h2>
<ul><li>・<a href="/c">解約の手順</a></li><li><a href="#s1">目次の料金</a></li><li><a href="mailto:a@b.c">連絡先</a></li></ul>
<p>くわしくは<a href="/d">利用規約</a>をお読みください。最後の文です。</p>`;

test("見出しと文の一覧: 全体がリンクの物だけを開く。印だけの # や、自分を指す見出しは開かない", () => {
  const links = (list) => [...list].filter((x) => x.isLink).map((x) => x.text);
  const { w } = openPage(linksPage);
  assert.deepEqual(links(w.Headings.collect()), ["記事の題", "検索結果の題", "画面の題"]);
  assert.deepEqual(links(w.Sentences.collect()), ["記事の題", "検索結果の題", "画面の題", "・解約の手順", "目次の料金"]);
  const off = openPage(linksPage, { settings: { openChosenLinks: false } }).w;
  assert.deepEqual([links(off.Headings.collect()), links(off.Sentences.collect())], [[], []]);
});

test("見出しと文の一覧: Enter で開き、新しいタブでも開け、移るだけにもできる", async () => {
  for (const [list, args] of [["Headings", []], ["Sentences", ["kiji"]]]) {
    const { w, sent } = openPage(linksPage);
    w.DomUtils.getViewportTopLeft = () => ({ top: 0, left: 0 });
    w.Element.prototype.scrollIntoView = () => {};
    w.document.elementFromPoint = () => null;
    const clicked = [];
    w.document.addEventListener("click", (event) => { event.preventDefault(); clicked.push(event.target.closest("a").getAttribute("href")); });
    const items = [...w[list].collect()];
    const go = async (text, target) => { await w[list].goTo(items.findIndex((x) => x.text === text), ...args, target); };
    await go("記事の題", "current");
    assert.deepEqual(clicked, ["/a"], list);
    assert.ok(w.Marks.localRegisters["`"]);
    await go("記事の題", "tab");
    assert.equal(sent.find((m) => m.handler === "openUrlInNewTab").url, "https://example.com/a");
    await go("記事の題", "none");
    await go("普通の見出し", "current");
    assert.equal(clicked.length, 1, list);
    assert.equal(sent.filter((m) => m.handler === "openUrlInNewTab").length, 1);
  }
});

test("文の一覧: 文の一部がリンクの時は移るだけで、打った言葉がリンクの中なら Enter で開ける", async () => {
  for (const [query, settings, focused] of [["kiyaku", {}, "/d"], ["yomi", {}, null], ["kiyaku", { openChosenLinks: false }, null]]) {
    const { w } = openPage(linksPage, { settings });
    w.DomUtils.getViewportTopLeft = () => ({ top: 0, left: 0 });
    let clicks = 0;
    w.document.addEventListener("click", () => clicks++);
    const index = [...w.Sentences.collect()].findIndex((x) => x.text.startsWith("くわしくは"));
    await w.Sentences.goTo(index, query, "current");
    assert.equal(w.document.activeElement.getAttribute("href"), focused, query);
    assert.equal(clicks, 0);
  }
});

test("拡張を読み込み直したあと、前から開いていたタブでエラーを出さない", async () => {
  const vm = await import("node:vm");
  for (const type of ["focus", "hashchange"]) {
    const listeners = {};
    const sent = [];
    const errors = [];
    const context = vm.createContext({
      window: undefined,
      console: { log() {} },
      DomUtils: { isEditable: () => false },
      document: { location: { href: "https://a/" } },
      forTrusted: (f) => f,
      Utils: { makeIdempotent: (f) => f, isFirefox: () => false },
      Mode: class {},
      Settings: { isLoaded: () => true },
      Scroller: { reset() {} },
      Notes: { load() {} },
      handlerStack: { push() {}, reset() {} },
      HandlerStack: class { push() {} reset() {} },
      HintCoordinator: { exit() {} },
      chrome: { runtime: { id: "x", sendMessage: (m) => { sent.push(m.handler); return new Promise(() => {}); } } },
      addEventListener: (name, f) => (listeners[name] ??= new Set()).add(f),
      removeEventListener: (name, f) => listeners[name].delete(f),
    });
    vm.runInContext(read("content_scripts/vimium_frontend.js"), context);
    vm.runInContext("windowIsFocused = () => true", context);
    const fire = async () => {
      context.document.location.href += "#";
      for (const f of [...listeners[type]]) {
        try {
          await Promise.race([f({ target: undefined }), tick()]);
        } catch (error) {
          errors.push(error);
        }
      }
    };
    await fire();
    assert.deepEqual(sent, ["initializeFrame"], type);
    context.chrome.runtime = undefined;
    await fire();
    assert.deepEqual(errors, [], type);
    await tick();
    // The one which is left only remembers the last input.
    assert.deepEqual([listeners.focus.size, listeners.hashchange.size], [1, 0], type);
  }
});

// Last, since so many regular expressions make the browser engine slower for the rest of the process.
test("意味の辞書: 全部の行が正しい正規表現になり、広すぎる語がない", () => {
  const common = "the and with this that from have which their about would there were been other into".split(" ");
  const sudachi = read("resources/synonyms.txt").split("\n").filter((l) => l).map((l) => l.split("\t").find((c) => c[0] !== "'")?.replace("?", "").split("=")[0]);
  assert.ok(sudachi.length > 25000);
  for (const q of sudachi.filter((q) => q)) {
    const p = meanings.pattern(q);
    if (!p) continue;
    const r = new RegExp(p, "gi");
    for (const w of common) assert.ok(!w.match(r), `${q}: ${w}`);
    assert.ok(!"".match(r), q);
  }
});
