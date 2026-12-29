// What the user has copied, for `gy`. It's kept in memory only, so it's gone once the browser closes.

const key = "copyHistory";
const maxCopies = 50;
// Longer texts would push everything else out.
const maxTextLength = 200000;
const maxLength = 1000000;

let queue = Promise.resolve();

// Changes happen one after another, so that none of them gets lost.
function change(callback) {
  const result = queue.then(async () =>
    chrome.storage.session.set({ [key]: callback(await list()) })
  );
  queue = result.catch(() => {});
  return result;
}

// Returns [{ id, text, title, time }], newest first.
export async function list() {
  return (await chrome.storage.session.get(key))[key] ?? [];
}

export function add(text, title) {
  if (text.length > maxTextLength) {
    return;
  }
  return change((copies) => {
    const id = Math.max(0, ...copies.map((copy) => copy.id)) + 1;
    const all = [
      { id, text, title, time: Date.now() },
      ...copies.filter((copy) => copy.text !== text),
    ].slice(0, maxCopies);
    let length = 0;
    return all.filter((copy) => (length += copy.text.length) <= maxLength);
  });
}

export function remove(id) {
  return change((copies) => copies.filter((copy) => copy.id !== id));
}
