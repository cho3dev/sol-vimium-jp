// Tests for what this fork adds to Vimium. Run with: node --test tests/migemium/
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
const core = await import(path.join(root, "pages/ai_core.js"));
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
        if (m.handler === "getMigemoPattern") return respond ? respond(m) : migemo.pattern(m.text);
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
    Object.assign(globalThis, { FindMode, HUD, PageText, MigemoClient, Settings, FindModeHistory, FilterHints, NormalModeCommands, AlphabetHints, LinkHintsMode });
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
    respond: async ({ text }) => { await tick(text === "ka" ? 60 : 5); return migemo.pattern(text); },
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

test("AI: 本文だけを読み、答えの元の文を光らせてnで動ける", async () => {
  const { w, highlights } = openPage(article.replace("サイト内の", "サイト内の説明です。".repeat(25)));
  const page = w.PageText.read();
  assert.ok(!page.paragraphs.some((p) => /メニュー|会社概要/.test(p)));
  const target = page.paragraphs.findIndex((p) => p.includes("7日前"));
  const last = page.paragraphs.length - 1;
  const texts = [page.paragraphs[last], page.paragraphs[target]];
  assert.equal(w.PageText.reveal(texts, 1), 2);
  assert.match(w.FindMode.getActiveMatchText(), /7日前/);
  assert.equal([...highlights.get("vimium-find-active")][0].toString(), page.paragraphs[target]);
  await w.NormalModeCommands.performFind(1);
  assert.match(w.FindMode.getActiveMatchText(), /Kensaku/);
  assert.equal(w.PageText.reveal(["もうない文"], 0), 0);
});

test("AI: 質問に近い段落を選び、予算を守る", () => {
  const paragraphs = Array.from({ length: 200 }, (_, i) => `これは${i}番目の関係ない段落で、天気の話をしています。`);
  paragraphs[120] = "解約をご希望の場合は、更新日の7日前までにお手続きください。";
  const chosen = core.selectParagraphs(paragraphs, "やめるにはどうすればいい？", ["解約", "退会"], 500);
  assert.ok(chosen.includes(120));
  assert.ok(chosen.reduce((n, i) => n + paragraphs[i].length, 0) <= 500);
  assert.deepEqual(chosen, [...chosen].sort((a, b) => a - b));
  assert.ok(core.selectParagraphs(["abc", "def"], "ん", [], 100).length === 2);
});

test("AI: 作り話の番号や壊れた答えを通さない", async () => {
  assert.deepEqual(core.checkAnswer('```json\n{"found":true,"answer":"7日前","refs":[3,99,3]}\n```', [1, 3]),
    { answer: "7日前", refs: [3], found: true });
  assert.equal(core.checkAnswer("わかりません", [1]), null);
  assert.equal(core.checkAnswer('{"answer": 3}', [1]), null);
  const page = { title: "規約", paragraphs: ["解約は7日前までに。"] };
  let calls = 0;
  await assert.rejects(core.ask({ page, question: "解約", budget: 500, run: async () => { calls++; return "?"; } }), /unreadable/);
  assert.equal(calls, 3);
});

test("AI: 長いページは分けて要約し、読めた範囲を正しく返す", async () => {
  const page = { title: "t", paragraphs: Array.from({ length: 40 }, () => "あ".repeat(100)), truncated: false };
  let parts = 0;
  const run = async (p) => { parts++; return p.includes("one part") ? "- 点" : "- まとめ"; };
  const short = await core.summarize({ page, run, budget: 1100 });
  assert.equal(short.text, "- まとめ");
  assert.equal(short.complete, true);
  assert.equal(short.covered, 4000);
  const cut = await core.summarize({ page, run, budget: 500 });
  assert.equal(cut.complete, false);
  assert.ok(cut.covered < 4000 && cut.covered > 1500);
});

test("AI: 文章を送れるのは手元のAIだけ", async () => {
  for (const u of ["http://localhost:11434/v1", "http://127.0.0.1:1234/v1", "http://192.168.1.5:8080", "http://10.0.0.2", "http://172.16.0.1", "http://[::1]:80"]) assert.ok(core.isLocalUrl(u), u);
  for (const u of ["https://api.example.com/v1", "http://localhost.evil.com", "http://localhost@evil.com", "http://192.168.1.5.evil.com", "http://172.32.0.1", "http://8.8.8.8", "file:///etc/passwd", "javascript:1", "x", ""]) assert.ok(!core.isLocalUrl(u), u);
  const { LocalEngine } = await import(path.join(root, "pages/ai_engine.js"));
  assert.throws(() => new LocalEngine({ url: "https://api.example.com/v1", model: "m" }));
  const old = globalThis.fetch;
  let call;
  globalThis.fetch = async (u, o) => { call = { u, o }; return { ok: true, json: async () => ({ choices: [{ message: { content: "<think>a</think>答え" } }] }) }; };
  try {
    assert.equal(await new LocalEngine({ url: "http://localhost:1/v1/", model: "m" }).run("q", { language: "ja" }), "答え");
  } finally { globalThis.fetch = old; }
  assert.equal(call.u, "http://localhost:1/v1/chat/completions");
  assert.equal(call.o.redirect, "error");
  assert.equal(call.o.credentials, "omit");
});

// The side panel, with a pretend browser around it.
let panelCount = 0;
async function openPanel({ page, availability = "available", answers, request, store = {} }) {
  const w = new JSDOM(read("pages/ai_panel.html"), { url: "https://ext.example/" }).window;
  const log = [];
  let onChanged;
  Object.defineProperty(globalThis, "navigator", { value: { language: "ja-JP" }, configurable: true });
  globalThis.document = w.document;
  globalThis.focus = () => {};
  globalThis.chrome = {
    tabs: { query: async () => [{ id: 5 }], sendMessage: async (id, m, o) => {
      log.push({ id, ...m, frameId: o.frameId });
      if (m.handler === "getPageText") { if (!page) throw new Error("no receiver"); return page; }
      return m.texts.length;
    } },
    windows: { getCurrent: async () => ({ id: 1 }) },
    storage: {
      local: { get: async () => store, set: async (o) => Object.assign(store, o) },
      session: { get: async () => ({ aiRequest: request }), remove: async () => {}, onChanged: { addListener: (f) => onChanged = f } },
    },
  };
  globalThis.LanguageModel = availability === null ? undefined : {
    availability: async () => availability,
    create: async (o) => { log.push({ create: o }); return { prompt: async (p, o2) => { log.push({ prompt: p, schema: o2.responseConstraint }); return answers.shift(); }, destroy() { log.push({ destroyed: true }); } }; },
  };
  await import(path.join(root, "pages/ai_panel.js") + "?" + ++panelCount);
  await tick(20);
  const el = (id) => w.document.getElementById(id);
  return { w, el, log, store, send: (r) => onChanged({ aiRequest: { newValue: r } }),
    ask: async (q) => { el("question").value = q; el("ask").dispatchEvent(new w.Event("submit", { cancelable: true })); await tick(30); } };
}
const page = { title: "規約", url: "u", truncated: false, paragraphs: ["第1条 目的です。", "解約は<img src=x onerror=alert(1)>7日前までに。", "その他。"] };

test("パネル: 質問に答え、元の文へ自動で移動し、数字キーで選べる", async () => {
  const p = await openPanel({ page, answers: ['{"words":["解約"]}', '{"found":true,"answer":"<b>7日前</b>までです。","refs":[1,0,42]}'] });
  await p.ask("解約はいつまで？");
  assert.equal(p.el("answer").textContent, "<b>7日前</b>までです。");
  assert.equal(p.el("answer").children.length, 0);
  assert.equal(p.w.document.querySelectorAll("img").length, 0);
  assert.equal(p.el("refs").children.length, 1 + (p.log.find((l) => l.prompt?.includes("Numbered")).prompt.includes("[0]") ? 1 : 0));
  const jump = p.log.find((l) => l.handler === "revealPageText");
  assert.equal(jump.texts[jump.active], page.paragraphs[1]);
  assert.equal(p.log.filter((l) => l.create).length, p.log.filter((l) => l.destroyed).length);
  const before = p.log.length;
  p.w.document.body.dispatchEvent(new p.w.KeyboardEvent("keydown", { key: "1", bubbles: true }));
  await tick();
  assert.equal(p.log.length, before + 1);
});

test("パネル: 答えがない時、読めないページ、AIがない時を正しく伝える", async () => {
  let p = await openPanel({ page, answers: ['{"words":[]}', '{"found":false,"answer":"","refs":[]}'] });
  await p.ask("天気は？");
  assert.match(p.el("answer").textContent, /見当たりません/);
  p = await openPanel({ page: null, answers: [] });
  await p.ask("x");
  assert.match(p.el("status").textContent, /読めません/);
  p = await openPanel({ page, availability: null, answers: [] });
  await p.ask("x");
  assert.match(p.el("status").textContent, /使えません/);
  assert.ok(!p.log.some((l) => l.handler === "getPageText"));
  p = await openPanel({ page, availability: "downloadable", answers: [] });
  await p.ask("x");
  assert.equal(p.el("download").hidden, false);
  p.el("download").click();
  await tick(20);
  assert.match(p.el("status").textContent, /準備/);
});

test("パネル: as で要約し、別の窓の操作には反応しない", async () => {
  const p = await openPanel({ page, answers: ["- 要点"], request: { task: "summarize", tabId: 5, windowId: 1, id: "a" } });
  await tick(20);
  assert.equal(p.el("answer").textContent, "- 要点");
  const before = p.log.length;
  p.send({ task: "summarize", tabId: 9, windowId: 2, id: "b" });
  await tick(20);
  assert.equal(p.log.length, before);
});

test("パネル: 外のアドレスは保存しない", async () => {
  const p = await openPanel({ page, answers: [] });
  p.el("url").value = "https://api.example.com/v1";
  p.el("model").value = "m";
  p.el("settings").dispatchEvent(new p.w.Event("submit", { cancelable: true }));
  await tick(10);
  assert.equal(p.store.localModel, undefined);
  p.el("url").value = "http://localhost:11434/v1";
  p.el("settings").dispatchEvent(new p.w.Event("submit", { cancelable: true }));
  await tick(10);
  assert.equal(p.store.localModel.model, "m");
});

test("裏側: キーを押した直後に、待たずにパネルを開く", () => {
  const source = read("background_scripts/main.js");
  const start = source.indexOf("chrome.runtime.onMessage.addListener((request, sender) => {");
  const listener = source.slice(start, source.indexOf("\n});\n", start));
  assert.ok(start > 0 && listener.includes("sidePanel.open"));
  assert.ok(!/await|async/.test(listener));
});

test("公開前の点検: 部品がそろい、外からコードを読まない", () => {
  const m = JSON.parse(read("manifest.json"));
  const files = [m.background.service_worker, m.side_panel.default_path, m.options_ui.page, m.action.default_popup,
    ...m.content_scripts.flatMap((c) => [...(c.js ?? []), ...(c.css ?? [])]), ...Object.values(m.icons)];
  for (const f of files) assert.ok(fs.existsSync(path.join(root, f)), f);
  assert.ok(m.name.length <= 75 && m.description.length <= 132, String(m.description.length));
  assert.ok(m.permissions.includes("sidePanel"));
  for (const f of ["background_scripts/migemo.js", "lib/migemo_client.js", "pages/ai_core.js", "pages/ai_panel.js", "pages/ai_engine.js", "lib/vendor/jsmigemo.mjs"]) {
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
  globalThis.fetch = async () => ({ arrayBuffer: async () => dict.buffer.slice(dict.byteOffset, dict.byteOffset + dict.byteLength) });
  try {
    const multi = new completers.Multi([new completers.Tab()]);
    const found = await multi.filter({ query: "kaigi", queryTerms: ["kaigi"] });
    assert.deepEqual(found.map((s) => s.tabId), [1]);
    assert.match(found[0].html, /第3四半期の<span class='match'>会議<\/span>資料/);
  } finally { globalThis.fetch = old; }
});
