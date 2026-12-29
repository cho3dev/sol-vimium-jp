// Writes the open tabs as a Markdown list of links.

function toLink({ title, url }) {
  const text = (title || url).replace(/\s+/g, " ").trim().replace(/[\\[\]]/g, "\\$&");
  // These would end the link early.
  const address = url.replace(/[()\s]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
  return `- [${text}](${address})`;
}

// tabs: from chrome.tabs.query, so in the order of the windows and of their tabs. `current` is the
// tab the user is in, whose window comes first. Returns { text, count }.
export function listTabs(tabs, current) {
  // Text from incognito windows shouldn't turn up in other ones.
  const listed = tabs.filter((tab) =>
    tab.url && Boolean(tab.incognito) === Boolean(current.incognito)
  );
  const windows = new Map([[current.windowId, []]]);
  for (const tab of listed) {
    if (!windows.has(tab.windowId)) {
      windows.set(tab.windowId, []);
    }
    windows.get(tab.windowId).push(toLink(tab));
  }
  return {
    text: [...windows.values()].map((links) => links.join("\n")).join("\n\n") + "\n",
    count: listed.length,
  };
}
