// Gets a page for the user to look into without opening it. The site isn't told who the user is: no
// cookies are sent, so what's shown is what the page shows to someone who isn't logged in.
import "../lib/utils.js";

const maxBytes = 2000000;
const maxWait = 8000;
const maxPages = 20;

// The pages got last, until the background page stops: url -> html.
const pages = new Map();

// Only opening some links does something, such as leaving a mailing list, or using up a link which
// works once.
const actions =
  /[/?&=_-](unsubscribe|opt-?out|log-?out|sign-?out)\b|[?&](token|code|otp|key|sig|signature)=/i;

// Returns { html } or { error }: "type" if it isn't a page, "action" if opening it may do something,
// or "failed".
export async function getPage(url, isIncognito) {
  if (!/^https?:/i.test(url)) {
    return { error: "type" };
  }
  if (actions.test(url)) {
    return { error: "action" };
  }
  url = url.replace(/#.*$/, "");
  if (pages.has(url) && !isIncognito) {
    return { html: pages.get(url) };
  }
  try {
    const response = await fetch(url, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: isIncognito ? "no-store" : "default",
      signal: AbortSignal.timeout(maxWait),
    });
    const type = response.headers.get("content-type") ?? "";
    if (!/html|text\/plain/i.test(type)) {
      response.body?.cancel();
      return { error: "type" };
    }
    if (!response.ok) {
      response.body?.cancel();
      return { error: "failed" };
    }
    const text = decode(await readStart(response), type);
    const html = /html/i.test(type) ? text : `<pre>${Utils.escapeHtml(text)}</pre>`;
    if (!isIncognito) {
      pages.set(url, html);
      if (pages.size > maxPages) {
        pages.delete(pages.keys().next().value);
      }
    }
    return { html };
  } catch {
    return { error: "failed" };
  }
}

async function readStart(response) {
  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;
  while (length < maxBytes) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    chunks.push(value);
    length += value.length;
  }
  reader.cancel().catch(() => {});
  const bytes = new Uint8Array(length);
  let position = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, position);
    position += chunk.length;
  }
  return bytes;
}

// Older Japanese pages are often in Shift_JIS or EUC-JP. The page says so in the header, or near its
// start.
export function decode(bytes, contentType) {
  const start = new TextDecoder("latin1").decode(bytes.subarray(0, 4096));
  const charset = /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ??
    /<meta[^>]+charset=["']?([\w-]+)/i.exec(start)?.[1] ?? "utf-8";
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}
