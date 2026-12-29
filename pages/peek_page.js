// The window which shows the page of a link without opening it. See content_scripts/peek_window.js.
import "../lib/chrome_api_stubs.js";
import "../lib/i18n.js";
import "../lib/utils.js";
import "../lib/dom_utils.js";
import "../lib/settings.js";
import "../lib/keyboard_utils.js";
import { PeekView } from "./peek_view.js";
import * as UIComponentMessenger from "./ui_component_messenger.js";

let view = null;
let url = null;

const close = () => UIComponentMessenger.postMessage({ name: "hide" });

function getView() {
  view ??= new PeekView(document.querySelector("#page"), {
    keepFocus: () => {
      globalThis.focus();
      document.body.focus();
    },
    onEscape: close,
  });
  return view;
}

export function show(newUrl) {
  url = newUrl;
  document.querySelector("#address").textContent = url;
  document.body.focus();
  return getView().show(url);
}

export function hidden() {
  view?.clear();
}

export function onKeyEvent(event) {
  const open = (newTab) => {
    UIComponentMessenger.postMessage({ name: "openPeeked", url, newTab });
    close();
  };
  const step = Settings.get("scrollStepSize");
  const actions = {
    "j": () => getView().scroll(step),
    "k": () => getView().scroll(-step),
    "<down>": () => getView().scroll(step),
    "<up>": () => getView().scroll(-step),
    "d": () => getView().scroll("0.5"),
    "u": () => getView().scroll("-0.5"),
    "g": () => getView().scroll("top"),
    "G": () => getView().scroll("bottom"),
    "m": () => getView().toggle(),
    "q": close,
    "t": () => open(true),
    "<enter>": () => open(false),
  };
  const action = KeyboardUtils.isEscape(event)
    ? close
    : actions[KeyboardUtils.getKeyCharString(event)];
  if (action) {
    DomUtils.suppressEvent(event);
    return action();
  }
}

// Used by unit tests.
export function reset() {
  view = null;
}

function init() {
  document.addEventListener("keydown", onKeyEvent);
  UIComponentMessenger.init();
  UIComponentMessenger.registerHandler(async ({ data }) => {
    await Settings.onLoaded();
    return data.name === "show" ? show(data.url) : hidden();
  });
}

const testEnv = globalThis.window == null;
if (!testEnv) {
  init();
}
