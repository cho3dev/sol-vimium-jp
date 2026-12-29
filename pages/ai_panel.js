import * as core from "./ai_core.js";
import { ChromeEngine, LocalEngine } from "./ai_engine.js";

const language = navigator.language.startsWith("ja") ? "ja" : "en";
const texts = {
  ja: {
    placeholder: "このページで知りたいこと",
    submit: "聞く (Enter)",
    summarize: "要約",
    reading: "ページを読んでいます…",
    thinking: "考えています…",
    part: (i, n) => `読んでいます… ${i}/${n}`,
    notFound: "このページには答えが見当たりませんでした。",
    refsNote: "数字キーか n / N で、元の文へ移動します。AIの答えは元の文で確かめてください。",
    noRefs: "元の文を特定できませんでした。答えが正しいとは限りません。",
    partial: (n) => `長いページなので、先頭の約${n.toLocaleString()}文字だけを要約しました。`,
    summaryNote: "AIの要約です。大事な点は元の文で確かめてください。",
    cannotRead: "このページは読めません。再読み込みしてから試してください。",
    empty: "このページには読める文章がありません。",
    moved: "元の文が見つかりません。ページの内容が変わったようです。",
    unavailable: "このパソコンでは、Chrome内蔵のAIを使えません。" +
      "下の設定で、手元で動かしているAIを指定できます。",
    downloadable: "最初の1回だけ、Chrome内蔵のAIを取り込みます。数GBあるので、" +
      "通信量に制限のない回線で始めてください。",
    download: "AIを取り込む",
    downloading: (p) => `取り込んでいます… ${p}%`,
    downloaded: "準備ができました。",
    settings: "手元のAIを使う",
    settingsHelp: "OllamaやLM Studioなど、このパソコンか家の中のネットワークにあるAIだけを" +
      "指定できます。空にすると、Chrome内蔵のAIを使います。",
    url: "アドレス",
    model: "モデル名",
    save: "保存",
    saved: "保存しました。",
    notLocal: "このパソコンか家の中のネットワークのアドレスだけを使えます。",
    needModel: "モデル名を入れてください。",
    http403: "手元のAIに断られました。Ollamaなら、OLLAMA_ORIGINSに" +
      "chrome-extension://* を足してください。",
    localFailed: "手元のAIにつながりません。起動しているか、アドレスとモデル名を確かめてください。",
    unreadable: "AIの答えをうまく読み取れませんでした。言い方を変えて、もう一度聞いてください。",
    failed: "AIが答えを返せませんでした。もう一度試してください。",
  },
  en: {
    placeholder: "What do you want to know from this page?",
    submit: "Ask (Enter)",
    summarize: "Summarize",
    reading: "Reading the page…",
    thinking: "Thinking…",
    part: (i, n) => `Reading… ${i}/${n}`,
    notFound: "This page doesn't seem to answer that.",
    refsNote: "Press a number, or n / N on the page, to go to the source. Check answers there.",
    noRefs: "Couldn't tell which text this came from, so it may be wrong.",
    partial: (n) => `This is a long page. Only about the first ${n.toLocaleString()} characters ` +
      "were summarized.",
    summaryNote: "Written by AI. Check important points on the page.",
    cannotRead: "Can't read this page. Reload it and try again.",
    empty: "There's no text to read on this page.",
    moved: "Can't find that text. The page seems to have changed.",
    unavailable: "Chrome's built-in AI isn't available on this computer. " +
      "You can use your own local model instead, below.",
    downloadable: "Chrome needs to download its built-in AI once. It's several GB, " +
      "so use an unmetered connection.",
    download: "Download the AI",
    downloading: (p) => `Downloading… ${p}%`,
    downloaded: "Ready.",
    settings: "Use my own local model",
    settingsHelp: "Only models on this computer or your home network, such as Ollama or LM " +
      "Studio. Leave it empty to use Chrome's built-in AI.",
    url: "Address",
    model: "Model name",
    save: "Save",
    saved: "Saved.",
    notLocal: "Only addresses on this computer or your home network work here.",
    needModel: "Enter the model's name.",
    http403: "The local model refused. With Ollama, add chrome-extension://* to OLLAMA_ORIGINS.",
    localFailed: "Can't reach the local model. Check that it's running, its address and its name.",
    unreadable: "Couldn't read the AI's answer. Try asking in other words.",
    failed: "The AI couldn't answer. Try again.",
  },
};
const t = texts[language];
const el = (id) => document.getElementById(id);

let engine = ChromeEngine;
let targetTabId = null;
let running = null;
let refs = { texts: [], tabId: null, active: -1 };

const setStatus = (text) => el("status").textContent = text;

async function getTabId() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab?.id ?? targetTabId;
}

async function loadSettings() {
  const { localModel } = await chrome.storage.local.get("localModel");
  el("url").value = localModel?.url ?? "";
  el("model").value = localModel?.model ?? "";
  engine = localModel?.url ? new LocalEngine(localModel) : ChromeEngine;
}

// Returns whether the model can be used now, and explains what to do if not.
async function checkReady() {
  el("download").hidden = true;
  if (engine !== ChromeEngine) {
    return true;
  }
  const availability = await ChromeEngine.availability(language);
  if (availability === "available") {
    return true;
  }
  const unavailable = availability === "unavailable";
  setStatus(unavailable ? t.unavailable : t.downloadable);
  el("download").hidden = unavailable;
  document.querySelector("details").open ||= unavailable;
  return false;
}

function clearAnswer() {
  el("answer").textContent = "";
  el("note").textContent = "";
  el("refs").replaceChildren();
  refs = { texts: [], tabId: null, active: -1 };
}

function explain(error) {
  const message = error?.message ?? "";
  if (message === "local-http-403") {
    return t.http403;
  }
  if (message === "unreadable-answer") {
    return t.unreadable;
  }
  if (["cannotRead", "empty"].includes(message)) {
    return t[message];
  }
  return engine === ChromeEngine ? t.failed : t.localFailed;
}

async function readPage(tabId) {
  let page = null;
  try {
    page = await chrome.tabs.sendMessage(tabId, { handler: "getPageText" }, { frameId: 0 });
  } catch {
    // There's no content script on Chrome's own pages, or on tabs opened before the extension was
    // installed.
  }
  if (!page) {
    throw new Error("cannotRead");
  }
  if (page.paragraphs.length === 0) {
    throw new Error("empty");
  }
  return page;
}

// Runs one task at a time. A new one stops the one before it.
async function start(task) {
  running?.abort();
  const controller = running = new AbortController();
  const { signal } = controller;
  clearAnswer();
  setStatus("");
  try {
    if (!await checkReady() || signal.aborted) {
      return;
    }
    setStatus(t.reading);
    const tabId = await getTabId();
    const page = await readPage(tabId);
    if (signal.aborted) {
      return;
    }
    setStatus(t.thinking);
    const run = (prompt, schema) => engine.run(prompt, { language, schema, signal });
    await task({ page, tabId, run, signal });
    if (!signal.aborted) {
      setStatus("");
    }
  } catch (error) {
    if (!signal.aborted) {
      console.error(error);
      setStatus(explain(error));
    }
  }
}

function askPage(question) {
  return start(async ({ page, tabId, run, signal }) => {
    const answer = await core.ask({ page, question, run, budget: engine.budget });
    if (signal.aborted) {
      return;
    }
    if (!answer.found) {
      el("answer").textContent = t.notFound;
      return;
    }
    el("answer").textContent = answer.answer;
    refs = { texts: answer.refs.map((i) => page.paragraphs[i]), tabId, active: -1 };
    el("refs").replaceChildren(...refs.texts.map((text, i) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = `${i + 1}. ${text.length > 90 ? text.slice(0, 90) + "…" : text}`;
      button.addEventListener("click", () => jumpTo(i));
      const item = document.createElement("li");
      item.append(button);
      return item;
    }));
    el("note").textContent = refs.texts.length > 0 ? t.refsNote : t.noRefs;
    if (refs.texts.length > 0) {
      await jumpTo(0);
      // Let the number keys work right away.
      el("question").blur();
    }
  });
}

function summarizePage() {
  return start(async ({ page, run, signal }) => {
    const summary = await core.summarize({
      page,
      run,
      budget: engine.budget,
      onProgress: (i, n) => n > 1 && !signal.aborted && setStatus(t.part(i, n)),
    });
    if (signal.aborted) {
      return;
    }
    el("answer").textContent = summary.text;
    el("note").textContent = summary.complete
      ? t.summaryNote
      : `${t.partial(summary.covered)} ${t.summaryNote}`;
  });
}

async function jumpTo(i) {
  if (!refs.texts[i]) {
    return;
  }
  let count = 0;
  try {
    count = await chrome.tabs.sendMessage(
      refs.tabId,
      { handler: "revealPageText", texts: refs.texts, active: i },
      { frameId: 0 },
    );
  } catch {
    // The tab was closed.
  }
  if (!count) {
    setStatus(t.moved);
    return;
  }
  setStatus("");
  [...el("refs").querySelectorAll("button")].forEach((b, j) => b.classList.toggle("active", i === j));
}

// The background page stores which command was run, and on which tab. Each window has its own panel.
async function handleRequest(request) {
  if (!request || request.windowId !== (await chrome.windows.getCurrent()).id) {
    return;
  }
  targetTabId = request.tabId;
  chrome.storage.session.remove("aiRequest");
  if (request.task === "summarize") {
    summarizePage();
  } else {
    globalThis.focus();
    el("question").focus();
    el("question").select();
    checkReady();
  }
}

async function init() {
  document.documentElement.lang = language;
  el("question").placeholder = t.placeholder;
  el("question").setAttribute("aria-label", t.placeholder);
  el("submit").textContent = t.submit;
  el("summarize").textContent = t.summarize;
  el("download").textContent = t.download;
  el("settings-title").textContent = t.settings;
  el("settings-help").textContent = t.settingsHelp;
  el("url-label").textContent = t.url;
  el("model-label").textContent = t.model;
  el("save").textContent = t.save;

  el("ask").addEventListener("submit", (event) => {
    event.preventDefault();
    const question = el("question").value.trim();
    if (question) {
      askPage(question);
    }
  });
  el("summarize").addEventListener("click", () => summarizePage());
  el("download").addEventListener("click", async () => {
    el("download").hidden = true;
    try {
      await ChromeEngine.download(
        language,
        (loaded) => setStatus(t.downloading(Math.floor(loaded * 100))),
      );
      setStatus(t.downloaded);
    } catch (error) {
      console.error(error);
      setStatus(t.failed);
      el("download").hidden = false;
    }
  });
  el("settings").addEventListener("submit", async (event) => {
    event.preventDefault();
    const url = el("url").value.trim();
    const model = el("model").value.trim();
    if (url && !core.isLocalUrl(url)) {
      el("settings-status").textContent = t.notLocal;
      return;
    }
    if (url && !model) {
      el("settings-status").textContent = t.needModel;
      return;
    }
    await chrome.storage.local.set({ localModel: url ? { url, model } : null });
    await loadSettings();
    el("settings-status").textContent = t.saved;
    setStatus("");
    checkReady();
  });
  document.addEventListener("keydown", (event) => {
    if (event.target.matches("input") || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    if (/^[1-5]$/.test(event.key)) {
      jumpTo(Number(event.key) - 1);
    } else if (event.key === "/") {
      event.preventDefault();
      el("question").focus();
    }
  });

  await loadSettings();
  chrome.storage.session.onChanged.addListener((changes) => {
    handleRequest(changes.aiRequest?.newValue);
  });
  handleRequest((await chrome.storage.session.get("aiRequest")).aiRequest);
}

init();
