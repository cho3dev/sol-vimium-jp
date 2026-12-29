// Tests for what this fork adds to Vimium. Run with: node --js-regexp-modifiers --test tests/migemium/
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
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

// A page with Vimium's content scripts loaded into it, as Chrome loads them.
function openPage(html, { settings = {}, respond } = {}) {
  const dom = new JSDOM(html, { runScripts: "outside-only", pretendToBeVisual: true, url: "https://example.com/" });
  const w = dom.window;
  const highlights = new Map();
  const sent = [];
  const listeners = [];
  const area = () => ({ get: async () => ({}), set: async () => {}, remove: async () => {} });
  w.chrome = {
    runtime: {
      getURL: (p) => "chrome-extension://x/" + p, getManifest: () => ({ version: "0.1.0" }),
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
  w.eval(files.map(read).join("\n;\n") + `
    ;globalThis.windowIsFocused = () => true; globalThis.frameId = 0;
    Object.assign(globalThis, { FindMode, HUD, PageText, MigemoClient, Settings, FindModeHistory, FilterHints, NormalModeCommands, AlphabetHints, LinkHintsMode, LocalHints, LinkHints, Markdown, ReadPage, ChatText, HintCoordinator, OPEN_BY_TEXT });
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
  const names = ["meaningsInFindMode", "meaningsInLinkHints", "meaningsInVomnibar", "meaningsInReadPages"];
  const users = ["lib/migemo_client.js", "background_scripts/main.js", "background_scripts/completion/completers.js", "background_scripts/read_pages.js"];
  const { w } = openPage("<p>x</p>");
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
  for (const f of ["background_scripts/migemo.js", "lib/migemo_client.js", "background_scripts/meanings.js", "background_scripts/read_pages.js", "content_scripts/read_page.js", "lib/markdown.js", "lib/vendor/jsmigemo.mjs"]) {
    assert.ok(!/\beval\(|new Function|innerHTML|insertAdjacentHTML|https:\/\//.test(read(f)), f);
  }
  for (const f of ["MIT-LICENSE.txt", "THIRD_PARTY_LICENSES.txt"]) assert.ok(read(f).length > 500, f);
});

test("設定: 保存した設定が、古いVimiumの設定と間違われない", () => {
  const source = read("lib/settings.js");
  assert.ok(!source.includes("Utils.getCurrentVersion()"));
});

test("タブ検索: ローマ字で日本語のタブが見つかり、一致した所だけ光る", async () => {
  globalThis.chrome = { storage: { sync: { get: async () => ({}) }, onChanged: { addListener() {} },
      session: { get: async () => ({}), set: async () => {} }, local: { get: async () => ({}) } },
    runtime: { getURL: (p) => "chrome-extension://x" + p, getManifest: () => ({ version: "0.1.0" }) },
    windows: { onFocusChanged: { addListener() {} } },
    tabs: { onActivated: { addListener() {} }, onRemoved: { addListener() {} }, onReplaced: { addListener() {} },
      query: async () => [
      { id: 1, url: "https://a.example/", title: "第3四半期の会議資料" }, { id: 2, url: "https://b.example/", title: "天気予報" }] } };
  Object.defineProperty(globalThis, "navigator", { value: { userAgent: "Chrome", language: "ja" }, configurable: true });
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
    await tick(20);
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
