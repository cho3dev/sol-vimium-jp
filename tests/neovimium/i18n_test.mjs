// Checks the text in _locales, for every language there. Run with: node --test tests/neovimium/
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { createI18n } from "../fake_i18n.js";
const root = path.resolve(import.meta.dirname, "../..");
const { JSDOM } = createRequire(process.env.JSDOM_FROM ?? import.meta.url)("jsdom");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const languages = fs.readdirSync(path.join(root, "_locales"));
const messagesIn = Object.fromEntries(
  languages.map((l) => [l, JSON.parse(read(`_locales/${l}/messages.json`))]),
);
const { en } = messagesIn;
const others = languages.filter((l) => l !== "en");
const pages = ["options", "action", "help_dialog_page", "command_listing", "doc_search_completion", "translation_page"];
const sources = ["background_scripts", "background_scripts/completion", "content_scripts", "pages", "lib"]
  .flatMap((d) => fs.readdirSync(path.join(root, d)).filter((f) => f.endsWith(".js")).map((f) => `${d}/${f}`));
const isPlural = (key) => /_(zero|one|two|few|many|other)$/.test(key) && `${key.replace(/_[a-z]+$/, "")}_other` in en;
const list = (text, regexp) => (text.match(regexp) ?? []).sort();

const openPage = (name, language) => {
  const w = new JSDOM(read(`pages/${name}.html`), { runScripts: "outside-only" }).window;
  w.chrome = { i18n: createI18n(messagesIn[language], en) };
  w.eval(read("lib/i18n.js") + ";" + read("pages/fill_in_language.js"));
  return w.document;
};

test("どの言語にも同じ文があり、差し込む所とタグが同じ", () => {
  assert.ok(languages.includes("en") && languages.includes("ja"));
  for (const language of others) {
    const messages = messagesIn[language];
    assert.equal(messages.language.message, language.replace("_", "-"));
    const required = Object.keys(en).filter((key) => !isPlural(key) || key.endsWith("_other"));
    assert.deepEqual(required.filter((key) => !messages[key]?.message), [], language);
    for (const [key, { message }] of Object.entries(messages)) {
      const english = en[key] ?? en[key.replace(/_[a-z]+$/, "_other")];
      assert.ok(english, `${language}: ${key} isn't in English`);
      assert.deepEqual(list(message, /\$\d/g), list(english.message, /\$\d/g), key);
      // Text shown with innerHTML has only simple tags, and they keep their number.
      if (/<\w+>/.test(english.message)) {
        for (const tag of ["a", "span", "strong", "em"]) {
          const count = (text) => text.split(`<${tag}>`).length;
          assert.equal(count(message), count(english.message), `${language}: ${key} <${tag}>`);
        }
      }
      assert.ok(!/<\/?(?!(?:a|br|code|em|span|strong|tt)>)[a-z]/.test(message), `${language}: ${key}`);
    }
  }
  for (const language of languages) {
    assert.ok(messagesIn[language].extensionDescription.message.length <= 132, language);
  }
});

test("コードで使う文は全部あり、使わない文はない", () => {
  const used = new Set(["extensionDescription"]);
  for (const file of sources) {
    const code = read(file);
    for (const [, method, key] of code.matchAll(/I18n\.(get|count)\(\s*"(\w+)"/g)) {
      used.add(method === "count" ? `${key}_other` : key);
    }
    for (const [, key] of code.matchAll(/"((?:hints|mark|action)_\w+)"|get\("language"\)/g)) used.add(key ?? "language");
    for (const [, a, b] of code.matchAll(/\? "(help_\w+)" : "(help_\w+)"/g)) used.add(a).add(b);
  }
  for (const page of pages) {
    for (const [, key] of read(`pages/${page}.html`).matchAll(/data-i18n(?:-placeholder)?="(\w+)"/g)) used.add(key);
  }
  assert.deepEqual([...used].filter((key) => !en[key]), []);
  const byName = /^(command|engine|list|source|vomnibar)_/;
  const unused = Object.keys(en).filter((key) => !used.has(isPlural(key) ? key.replace(/_[a-z]+$/, "_other") : key) && !byName.test(key));
  assert.deepEqual(unused, []);
  // The keys which are put together from a name.
  const completers = [...read("background_scripts/main.js").match(/const completersByName = \{[^}]*\}/)[0].matchAll(/^  (\w+):/gm)].map((m) => m[1]);
  assert.ok(completers.length >= 6);
  for (const name of [...completers, "headings", "sentences", "copies"].filter((n) => n !== "omni")) assert.ok(en[`vomnibar_${name}`], name);
  for (const name of [...completers, "headings", "sentences", "copies"]) assert.ok(en[`list_${name}`], name);
  for (const [, name] of read("background_scripts/completion/completers.js").matchAll(/description: "(\w+)"/g)) {
    if (name !== "command") assert.ok(en[`source_${name}`], name);
  }
});

test("一覧の種類の名前は、どの言語でも左の列に収まる", () => {
  const css = read("pages/vomnibar_page.css").match(/li \.source \+ \.source \{[^}]*\}/)[0];
  const [left, width, size] = ["left", "width", "font-size"].map((n) => Number(css.match(new RegExp(`\\n  ${n}: (\\d+)px`))[1]));
  const start = Number(read("pages/vomnibar_page.css").match(/padding: 5px 20px 5px (\d+)px/)[1]);
  assert.equal(start - left - width, 12);
  for (const language of languages) {
    for (const name of ["tab", "history", "bookmark", "domain", "read", "note"]) {
      const text = messagesIn[language][`source_${name}`].message;
      // Japanese letters are as wide as they are high. For the others this is on the safe side.
      const needed = [...text].reduce((sum, c) => sum + size * (c.charCodeAt(0) > 0xff ? 1 : 0.62), 0);
      assert.ok(needed <= width, `${language} ${text}: ${needed}`);
    }
  }
});

test("コードに、訳されない文が残っていない", () => {
  for (const file of sources.filter((f) => !f.includes("stubs"))) {
    const shown = read(file).match(/(?:HUD\.show|this\.show|confirm|alert|setIndicator|errors\.push|showMessage)\(\s*["`][^)]*|(?:indicator|message|title): ["`][A-Za-z][^\n]*|textContent = ["`][A-Za-z][^\n]*/g) ?? [];
    assert.deepEqual(shown.filter((s) => !/: "(hints|mark)_\w+"|showMessage\("mark_/.test(s)), [], file);
  }
});

test("操作の説明: 英語はコードと同じで、各言語の文が出る", async () => {
  const { list: commands } = await import(path.join(root, "background_scripts/all_commands.js"));
  const expected = {};
  for (const { name, desc, details, options } of commands) {
    const key = `command_${name.replaceAll(".", "_")}`;
    expected[key] = desc;
    if (details) expected[`${key}_details`] = details;
    for (const [option, text] of Object.entries(options ?? {})) {
      expected[`${key}_option_${option.replace(/\W+/g, "_").replace(/^_|_$/g, "")}`] = text;
    }
  }
  const actual = Object.fromEntries(Object.entries(en).filter(([k]) => k.startsWith("command_")).map(([k, v]) => [k, v.message]));
  assert.deepEqual(actual, expected);

  const before = globalThis.chrome;
  globalThis.chrome = { i18n: createI18n(messagesIn.ja, en) };
  const { list: japanese } = await import(path.join(root, "background_scripts/all_commands.js?ja"));
  globalThis.chrome = before;
  for (const command of japanese) {
    for (const text of [command.desc, command.details ?? "あ", ...Object.values(command.options ?? {})]) assert.match(text, /[ぁ-んァ-ヶ一-龠]/, command.name);
    assert.match(command.englishDesc, /^[A-Z]/);
  }
});

// The text of a page, without the parts which are the same in every language.
const textNodes = (root) => {
  const nodes = [];
  const visit = (node) => {
    if (["PRE", "TT", "CODE", "SCRIPT", "STYLE", "STRONG"].includes(node.nodeName)) return;
    if (node.nodeType === 3 && node.data.trim()) nodes.push(node);
    for (const child of (node.nodeName === "TEMPLATE" ? node.content : node).childNodes) visit(child);
  };
  visit(root);
  return nodes;
};

test("ページの英語はHTMLと同じで、文は全部訳される", () => {
  const squash = (html) => html.replace(/<(\w+)\s[^>]*>/g, "<$1>").replace(/\s+/g, " ").replace(/ ?<br> ?/g, "<br>").replace(/<(\w+)> /g, "<$1>").replace(/ <\//g, "</").trim();
  for (const page of pages) {
    const document = new JSDOM(read(`pages/${page}.html`)).window.document;
    const all = [document, ...[...document.querySelectorAll("template")].map((t) => t.content)];
    for (const element of all.flatMap((d) => [...d.querySelectorAll("[data-i18n]")])) {
      const key = element.dataset.i18n;
      const text = new JSDOM(`<div>${en[key].message.replace(/ >(?= |<)/g, " &gt;")}</div>`).window.document.querySelector("div");
      assert.equal(squash(element.innerHTML), squash(text.innerHTML), key);
    }
    for (const node of all.flatMap((d) => textNodes(d))) {
      let covered = false;
      for (let e = node.parentElement; e; e = e.parentElement) covered ||= e.hasAttribute("data-i18n");
      assert.ok(covered || !/[A-Za-z]{2}/.test(node.data) || /^(an-example-command|Example description\.|Engine name|px)$/.test(node.data.trim()), `${page}: ${node.data.trim()}`);
    }
  }
});

test("ページを日本語にしても、リンク先や部品は変わらない", () => {
  for (const page of pages) {
    const [before, after] = [openPage(page, "en"), openPage(page, "ja")];
    const parts = (d) => [...d.querySelectorAll("a, [id], input, button")].map((e) => `${e.nodeName}#${e.id} ${e.getAttribute("href")} ${e.getAttribute("target")} ${e.name ?? ""}`);
    assert.deepEqual(parts(after), parts(before), page);
    assert.equal(after.documentElement.lang, "ja");
    const english = textNodes(after.documentElement).map((n) => n.data.trim())
      .filter((t) => /[A-Za-z]{2}/.test(t) && !/[ぁ-んァ-ヶ一-龠]/.test(t) && !/^(Vimium|Neo|vim|px|Vomnibar|an-example-command|Example description\.|Engine name|about:addons.*)$/.test(t));
    assert.deepEqual(english, [], page);
  }
  const options = openPage("options", "ja");
  assert.equal(options.querySelector("template").content.querySelector("[name=passKeys]").placeholder, "すべて");
  assert.match(options.querySelector("#footer-help-text").innerHTML, /<strong id="shortcut-to-save-all">/);
});

test("訳にタグの属性が入っていても、使わない", () => {
  const w = new JSDOM(`<p data-i18n="x">See <a href="right.html">here</a>.</p>`, { runScripts: "outside-only" }).window;
  w.chrome = { i18n: createI18n({ x: { message: `<a href="https://wrong.example" onclick="x()">ここ</a><a href="javascript:1">他</a>` } }) };
  w.eval(read("lib/i18n.js") + ";I18n.fillPage()");
  assert.equal(w.document.querySelector("p").innerHTML, `<a href="right.html">ここ</a><a>他</a>`);
});

test("数で変わる文を、言語ごとに選ぶ", () => {
  const load = (language, messages) => {
    const w = new JSDOM("", { runScripts: "outside-only" }).window;
    w.chrome = { i18n: createI18n(messages ?? messagesIn[language], en) };
    w.eval(read("lib/i18n.js"));
    return w.I18n;
  };
  assert.equal(load("en").count("find_matches", 1), "1 Match");
  assert.equal(load("en").count("find_matches", 2), "2 Matches");
  assert.equal(load("ja").count("find_matches", 1), "一致1件");
  assert.equal(load("en").count("copied_text", 3, "a$1b"), 'Yanked 3 characters: "a$1b".');
  // Russian has another kind, and "many" is missing here.
  const russian = { language: { message: "ru" }, n_one: { message: "$1 a" }, n_few: { message: "$1 b" }, n_other: { message: "$1 c" } };
  assert.deepEqual([1, 3, 5, 21].map((n) => load("", russian).count("n", n)), ["1 a", "3 b", "5 c", "21 a"]);
});

test("右下の1行に収まる長さ", () => {
  // About how wide the text is, in units of a full-width letter. The HUD has room for 314px of 14px text.
  const width = (text) => [...text].reduce((sum, c) => sum + (c.codePointAt(0) < 0x2000 ? 0.55 : 1), 0);
  const shown = /^(hints_|pace_|notes_|translation_noText|markdown_|chat_|headings_gone|walk_|section_|jump_|expand_|vomnibar_noCopies|numbers_|vomnibar_nothingToResume|sentences_gone|vomnibar_noSentences|fixed_|mark_|tabs_|mode_|visual_|copy_|find_no|noInputs|repeat_nothing|readPages_on|vomnibar_noHeadings)/;
  for (const language of others) {
    const tooLong = Object.entries(messagesIn[language])
      .filter(([key, { message }]) => shown.test(key) && width(message) > 22.4).map(([key, { message }]) => `${key}: ${message} ${width(message)}`);
    assert.deepEqual(tooLong, []);
  }
});
