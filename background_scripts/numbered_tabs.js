// Tabs which the user has given a number, to go back to them with one key. The page is kept too, so
// that the number still works after the tab was closed or the browser restarted.

const maxNumber = 9;
// { number: { url, title } }, on this computer.
const pagesKey = "numberedPages";
// { number: tabId }, until the browser closes, since tabs get new IDs then.
const idsKey = "numberedTabIds";

let queue = Promise.resolve();

// Changes happen one after another, so that none of them gets lost.
function change(callback) {
  const result = queue.then(async () => {
    const pages = (await chrome.storage.local.get(pagesKey))[pagesKey] ?? {};
    const ids = (await chrome.storage.session.get(idsKey))[idsKey] ?? {};
    const before = JSON.stringify([pages, ids]);
    const value = await callback(pages, ids);
    if (JSON.stringify([pages, ids]) !== before) {
      await chrome.storage.local.set({ [pagesKey]: pages });
      await chrome.storage.session.set({ [idsKey]: ids });
    }
    return value;
  });
  queue = result.catch(() => {});
  return result;
}

const numberOf = (ids, tabId) => Object.keys(ids).find((number) => ids[number] === tabId);

function set(pages, ids, number, tab) {
  pages[number] = { url: tab.url, title: tab.title || tab.url };
  ids[number] = tab.id;
}

// Gives the tab the lowest free number. Returns the number, or null if they're all taken.
export function add(tab) {
  return change((pages, ids) => {
    let number = numberOf(ids, tab.id);
    for (let i = 1; !number && i <= maxNumber; i++) {
      number = pages[i] ? null : String(i);
    }
    if (number) {
      set(pages, ids, number, tab);
    }
    return number ?? null;
  });
}

// Returns the number which the tab had, or null.
export function remove(tabId) {
  return change((pages, ids) => {
    const number = numberOf(ids, tabId);
    delete pages[number];
    delete ids[number];
    return number ?? null;
  });
}

// Returns { number: title }.
export function list() {
  return change((pages) =>
    Object.fromEntries(Object.entries(pages).map(([number, { title }]) => [number, title]))
  );
}

// Returns the tab with the number, as { id }. If it's gone, `open` is called with its URL, and
// returns a new tab. Returns null if there's no such number.
export function find(number, open) {
  return change(async (pages, ids) => {
    if (!pages[number]) {
      return null;
    }
    const tabs = await chrome.tabs.query({});
    let tab = tabs.find(({ id }) => id === ids[number]);
    if (!tab) {
      const { url } = pages[number];
      tab = tabs.find((other) => other.url === url && !other.incognito && !numberOf(ids, other.id));
      ids[number] = (tab ?? await open(url)).id;
    }
    return { id: ids[number] };
  });
}

// Keeps up with the page which a numbered tab shows.
export async function update(tab) {
  const ids = (await chrome.storage.session.get(idsKey))[idsKey] ?? {};
  if (!numberOf(ids, tab.id)) {
    return;
  }
  await change((pages, ids) => {
    const number = numberOf(ids, tab.id);
    if (number && tab.url) {
      set(pages, ids, number, tab);
    }
  });
}
