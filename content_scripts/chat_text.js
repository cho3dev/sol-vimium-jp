// Puts the text copied with the "copy as Markdown and open the AI chat" command into the chat page's
// message box, when that command has just opened this page. It never sends the message.
const ChatText = {
  timeToWaitForBox: 20 * 1000,
  // Chat pages can show a plain <textarea> until their real editor is ready.
  timeToPreferEditor: 4 * 1000,
  interval: 200,

  async init() {
    if (!DomUtils.isTopFrame() || !/^https?:$/.test(location.protocol)) {
      return;
    }
    await Settings.onLoaded();
    if (!this.isChatPage()) {
      return;
    }
    const text = await chrome.runtime.sendMessage({ handler: "takeChatText" });
    if (text) {
      await this.insertWhenReady(text);
    }
  },

  isChatPage() {
    try {
      return new URL(Settings.get("aiChatUrl")).origin === location.origin;
    } catch {
      return false;
    }
  },

  findBox(allowTextarea) {
    const usable = (el) => el.getClientRects().length > 0 && !el.readOnly && !el.disabled;
    const editors = document.querySelectorAll(
      "[contenteditable=true], [contenteditable=''], [contenteditable=plaintext-only]",
    );
    return [...editors].find(usable) ??
      (allowTextarea ? [...document.querySelectorAll("textarea")].find(usable) : null);
  },

  async insertWhenReady(text) {
    const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const start = Date.now();
    while (Date.now() - start < this.timeToWaitForBox) {
      const box = this.findBox(Date.now() - start > this.timeToPreferEditor);
      if (box) {
        const inserted = this.insert(box, text);
        await pause(500);
        // The page may replace its message box while it's still starting up. Then try the new one.
        if (box.isConnected) {
          if (!inserted) {
            break;
          }
          return true;
        }
      }
      await pause(this.interval);
    }
    HUD.show(
      navigator.language?.startsWith("ja")
        ? "入力欄に入れられませんでした。写してあるので、貼り付けてください"
        : "Couldn't fill in the message box. The text is copied, so paste it",
      6000,
    );
    return false;
  },

  // Returns true if the page took the text.
  insert(box, text) {
    box.focus();
    if (box.isContentEditable !== false && box.nodeName !== "TEXTAREA") {
      // Editors handle a paste themselves, which keeps the line breaks.
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", text);
      const paste = new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true });
      box.dispatchEvent(paste);
      if (paste.defaultPrevented) {
        return true;
      }
    }
    return document.execCommand("insertText", false, text);
  },
};

globalThis.ChatText = ChatText;
if (globalThis.window != null && !globalThis.isUnitTests) {
  ChatText.init();
}
