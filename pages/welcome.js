import "../lib/chrome_api_stubs.js";
import "../lib/i18n.js";
import "../lib/utils.js";
import "../lib/settings.js";

const names = ["tabPictures", "copyHistory"];
const getCheckbox = (name) => document.querySelector(`input[name=${name}]`);

export async function init() {
  await Settings.onLoaded();
  for (const name of names) {
    getCheckbox(name).checked = Settings.get(name);
  }
  document.querySelector("#accept").addEventListener("click", accept);
}

export async function accept() {
  for (const name of names) {
    await Settings.set(name, getCheckbox(name).checked);
  }
  await chrome.runtime.sendMessage({ handler: "acceptDataNotice" });
  document.querySelector("#agreement").hidden = true;
  document.querySelector("#done").hidden = false;
}

const testEnv = globalThis.window == null;
if (!testEnv) {
  document.addEventListener("DOMContentLoaded", init);
}
