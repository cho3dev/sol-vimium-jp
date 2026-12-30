// Tells the user what this extension does with the pages they read, before it keeps anything by
// itself: pictures of tabs, and what they copy. See pages/welcome.html.
const key = "dataNoticeAccepted";

export async function isAccepted() {
  return Boolean((await chrome.storage.local.get(key))[key]);
}

export async function accept() {
  await chrome.storage.local.set({ [key]: Date.now() });
}

// Called when the extension has been installed or updated.
export async function openIfNeeded() {
  if (!await isAccepted()) {
    await chrome.tabs.create({ url: chrome.runtime.getURL("pages/welcome.html") });
  }
}
