// Small pictures of what the tabs looked like when the user saw them last. Chrome can only take a
// picture of the tab which is in front. They're kept in memory only, so they're gone once the
// browser closes.

const indexKey = "tabPictures";
const getKey = (tabId) => `tabPicture:${tabId}`;
const maxWidth = 720;
const maxPictures = 80;
// Chrome keeps at most 10 MB for all of the extension.
const maxLength = 5000000;

let queue = Promise.resolve();

// Changes happen one after another, so that none of them gets lost.
function change(callback) {
  const result = queue.then(callback);
  queue = result.catch(() => {});
  return result;
}

const removeHash = (url) => url.replace(/#.*$/, "");

// Returns { tabId: { url, time, length } }.
async function getIndex() {
  return (await chrome.storage.session.get(indexKey))[indexKey] ?? {};
}

export async function take(tab) {
  if (tab.incognito || !tab.active) {
    return;
  }
  let picture;
  try {
    const full = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "jpeg", quality: 80 });
    // The user may have gone to another tab meanwhile, and the picture would be of that one.
    const now = await chrome.tabs.get(tab.id);
    if (!now.active || removeHash(now.url) !== removeHash(tab.url)) {
      return;
    }
    picture = await shrink(full);
  } catch {
    // The tab has closed, or other pictures were taken just now.
    return;
  }
  await change(() => save(tab, picture));
}

async function shrink(dataUrl) {
  const blob = await (await fetch(dataUrl)).blob();
  const image = await createImageBitmap(blob);
  const scale = Math.min(1, maxWidth / image.width);
  const canvas = new OffscreenCanvas(
    Math.round(image.width * scale),
    Math.round(image.height * scale),
  );
  const context = canvas.getContext("2d");
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const small = await canvas.convertToBlob({ type: "image/webp", quality: 0.6 });
  const bytes = new Uint8Array(await small.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return `data:${small.type};base64,${btoa(binary)}`;
}

async function save(tab, picture) {
  const index = await getIndex();
  delete index[tab.id];
  const entries = Object.entries(index).sort(([_a, a], [_b, b]) => b.time - a.time);
  let length = picture.length;
  const kept = entries.slice(0, maxPictures - 1)
    .filter(([_, entry]) => (length += entry.length) <= maxLength);
  const newIndex = Object.fromEntries(kept);
  newIndex[tab.id] = { url: removeHash(tab.url), time: Date.now(), length: picture.length };
  const dropped = entries.filter(([id]) => !newIndex[id]).map(([id]) => getKey(id));
  if (dropped.length > 0) {
    await chrome.storage.session.remove(dropped);
  }
  await chrome.storage.session.set({ [indexKey]: newIndex, [getKey(tab.id)]: picture });
}

// Returns the picture of the tab, or null if there's none of the page which is in it now.
export async function get(tab) {
  const entry = (await getIndex())[tab.id];
  if (!entry || entry.url !== removeHash(tab.url ?? "")) {
    return null;
  }
  const key = getKey(tab.id);
  return (await chrome.storage.session.get(key))[key] ?? null;
}

export function forget(tabId) {
  return change(async () => {
    const index = await getIndex();
    if (index[tabId]) {
      delete index[tabId];
      await chrome.storage.session.remove(getKey(tabId));
      await chrome.storage.session.set({ [indexKey]: index });
    }
  });
}
