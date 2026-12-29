// Finds out how to show a page to the user without opening it. The site isn't told who the user is: no
// cookies are sent, so the HTML is what the page shows to someone who isn't logged in.
import "../lib/utils.js";

const maxBytes = 2000000;
const maxWait = 8000;
const maxPages = 20;

// The pages got last, until the background page stops: url -> { html, url }.
const pages = new Map();

// Only opening some links does something, such as leaving a mailing list, or using up a link which
// works once.
const actions =
  /[/?&=_-](unsubscribe|opt-?out|log-?out|sign-?out)\b|[?&](token|code|otp|key|sig|signature)=/i;

// Whether the site lets other pages show this one in a frame. Chrome goes by the first of these two
// headers if the page has both.
export function isFramingRefused(headers) {
  const ancestors = /frame-ancestors([^;,]*)/i.exec(headers.get("content-security-policy") ?? "");
  if (ancestors) {
    return !ancestors[1].trim().split(/\s+/).includes("*");
  }
  return /deny|sameorigin/i.test(headers.get("x-frame-options") ?? "");
}

// Returns { canEmbed: true, url } if the page can be shown in a frame, and otherwise { html, url } or
// { error }: "type" if it isn't a page, "action" if opening it may do something, or "failed".
// asText: whether to return the HTML even if the page can be shown in a frame.
export async function getPage(url, { isIncognito, asText }) {
  if (!/^https?:/i.test(url)) {
    return { error: "type" };
  }
  if (actions.test(url)) {
    return { error: "action" };
  }
  const key = url.replace(/#.*$/, "");
  if (asText && pages.has(key) && !isIncognito) {
    return pages.get(key);
  }
  try {
    const response = await fetch(key, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: isIncognito ? "no-store" : "default",
      signal: AbortSignal.timeout(maxWait),
    });
    const type = response.headers.get("content-type") ?? "";
    // The page may have moved.
    const finalUrl = response.url || key;
    const isPage = /html|text\/plain/i.test(type);
    // The extension's own pages count as secure ones, so they can't hold a page without HTTPS.
    const canEmbed = !asText && /^https:/i.test(finalUrl) && !isFramingRefused(response.headers) &&
      (isPage || /^image\//i.test(type));
    if (canEmbed || !isPage || !response.ok) {
      response.body?.cancel();
      if (canEmbed) {
        return { canEmbed, url: finalUrl + (/#.*$/.exec(url)?.[0] ?? "") };
      }
      return { error: isPage ? "failed" : "type" };
    }
    const text = decode(await readStart(response), type);
    const html = /html/i.test(type) ? text : `<pre>${Utils.escapeHtml(text)}</pre>`;
    const page = { html, url: finalUrl };
    if (!isIncognito) {
      pages.set(key, page);
      if (pages.size > maxPages) {
        pages.delete(pages.keys().next().value);
      }
    }
    return page;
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
