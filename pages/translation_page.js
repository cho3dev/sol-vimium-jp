// Translates a text with the translator which is built into Chrome, and shows the result.
import "../lib/chrome_api_stubs.js";
import "../lib/i18n.js";
import "../lib/utils.js";
import "../lib/dom_utils.js";
import "../lib/settings.js";
import "../lib/keyboard_utils.js";
import * as UIComponentMessenger from "./ui_component_messenger.js";

// What's being shown: { text, isCut, source, target }, or null.
let request = null;
// The translators which are ready: "en ja" -> Translator.
const translators = new Map();
// Set while the user has to press Enter before Chrome fetches the language data.
let isWaitingForEnter = false;

const find = (selector) => document.querySelector(selector);

function setStatus(text) {
  find("#status").textContent = text;
}

// Returns the language of the text, such as "en".
export async function detectLanguage(text) {
  if (/[\p{sc=Hiragana}\p{sc=Katakana}]/u.test(text)) {
    return "ja";
  }
  const result = await chrome.i18n.detectLanguage(text).catch(() => null);
  const language = result?.languages?.[0]?.language;
  if (language && language !== "und" && (result.isReliable || text.length >= 20)) {
    return /^zh-(TW|HK|Hant)/i.test(language) ? "zh-Hant" : language.split("-")[0];
  }
  return /\p{sc=Han}/u.test(text) ? "ja" : "en";
}

// Translates into the user's language, or between Japanese and English if it's in that already.
export function getTarget(source) {
  const own = chrome.i18n.getUILanguage().split("-")[0];
  return source !== own ? own : own === "en" ? "ja" : "en";
}

function getLanguageName(language) {
  try {
    return new Intl.DisplayNames([chrome.i18n.getUILanguage()], { type: "language" }).of(language);
  } catch {
    return language;
  }
}

async function getTranslator({ source, target }) {
  const key = `${source} ${target}`;
  if (!translators.has(key)) {
    const translator = await globalThis.Translator.create({
      sourceLanguage: source,
      targetLanguage: target,
      monitor(monitor) {
        monitor.addEventListener("downloadprogress", ({ loaded }) => {
          if (request?.source === source && loaded < 1) {
            setStatus(I18n.get("translation_downloading", Math.floor(loaded * 100)));
          }
        });
      },
    });
    translators.set(key, translator);
  }
  return translators.get(key);
}

export async function translate({ text, isCut }) {
  const current = request = { text, isCut };
  const isCurrent = () => request === current;
  isWaitingForEnter = false;
  find("#languages").textContent = "";
  find("#text").textContent = "";
  find("#text").scrollTop = 0;
  setStatus(I18n.get("translation_working"));
  current.source = await detectLanguage(text);
  current.target = getTarget(current.source);
  if (isCurrent()) {
    await run(current, isCurrent);
  }
}

async function run(current, isCurrent) {
  const { text, isCut, source, target } = current;
  find("#languages").textContent = `${getLanguageName(source)} → ${getLanguageName(target)}`;
  if (!globalThis.Translator) {
    setStatus(I18n.get("translation_tooOld"));
    return;
  }
  const languages = { sourceLanguage: source, targetLanguage: target };
  const availability = await globalThis.Translator.availability(languages)
    .catch(() => "unavailable");
  if (!isCurrent()) {
    return;
  }
  if (availability === "unavailable") {
    setStatus(I18n.get("translation_unavailable"));
    return;
  }
  let translator;
  try {
    translator = await getTranslator(current);
  } catch (error) {
    if (isCurrent()) {
      // Chrome fetches language data only after a key press in this page.
      isWaitingForEnter = error.name === "NotAllowedError";
      setStatus(
        isWaitingForEnter ? I18n.get("translation_pressEnter") : I18n.get("translation_failed"),
      );
    }
    return;
  }
  find("#text").lang = target;
  try {
    // One paragraph at a time, so that the first ones can be read while the others are on their way.
    let result = "";
    for (const line of text.split("\n")) {
      if (!isCurrent()) {
        return;
      }
      result += (line.trim() ? await translator.translate(line) : "") + "\n";
      if (isCurrent()) {
        find("#text").textContent = result.replace(/\n{3,}/g, "\n\n").trim();
      }
    }
    if (isCurrent()) {
      current.isDone = true;
      setStatus(isCut ? I18n.get("translation_cut") : "");
    }
  } catch {
    if (isCurrent()) {
      setStatus(I18n.get("translation_failed"));
    }
  }
}

async function copy() {
  const text = find("#text").textContent;
  if (!text) {
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    UIComponentMessenger.postMessage({ name: "copied", text });
    setStatus(I18n.get("translation_copied"));
  } catch {
    setStatus(I18n.get("translation_notCopied"));
  }
}

export async function onKeyEvent(event) {
  const key = KeyboardUtils.getKeyCharString(event);
  const element = find("#text");
  const step = Settings.get("scrollStepSize");
  const scroll = (top) => element.scrollBy({ top, behavior: "instant" });
  const close = () => UIComponentMessenger.postMessage({ name: "hide" });
  const actions = {
    "j": () => scroll(step),
    "k": () => scroll(-step),
    "<down>": () => scroll(step),
    "<up>": () => scroll(-step),
    "d": () => scroll(element.clientHeight / 2),
    "u": () => scroll(-element.clientHeight / 2),
    "y": copy,
    "q": close,
    "<enter>": () => {
      if (isWaitingForEnter) {
        isWaitingForEnter = false;
        const current = request;
        setStatus(I18n.get("translation_working"));
        return run(current, () => request === current);
      }
    },
  };
  const action = KeyboardUtils.isEscape(event) ? close : actions[key];
  if (action) {
    DomUtils.suppressEvent(event);
    await action();
  }
}

export function hidden() {
  request = null;
  isWaitingForEnter = false;
  find("#text").textContent = "";
}

function init() {
  document.addEventListener("DOMContentLoaded", async () => {
    await Settings.onLoaded();
    DomUtils.injectUserCss();
  });
  document.addEventListener("keydown", onKeyEvent);
  UIComponentMessenger.init();
  UIComponentMessenger.registerHandler(async ({ data }) => {
    await Settings.onLoaded();
    return data.name === "translate" ? translate(data) : hidden();
  });
}

const testEnv = globalThis.window == null;
if (!testEnv) {
  init();
}
