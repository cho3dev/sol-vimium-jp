// Reads the text and pictures of a page from its HTML, without opening the page: nothing in it runs
// or loads.
const HtmlText = {
  maxLength: 20000,
  maxImages: 30,
  // Smaller pictures are icons and the like.
  minImageSize: 60,
  // An article shorter than this is probably only a part of the page's text.
  minArticleLength: 200,
  skipped: "script, style, noscript, template, svg, iframe, object, button, input, select, " +
    "textarea, nav, footer, aside, dialog, [hidden], [aria-hidden=true], [role=navigation], " +
    "[role=contentinfo], [role=complementary], [role=banner]",

  // url: where the page is. Returns { title, blocks, cover }. `cover` is the address of the picture
  // which stands for the page, or null. Each block has a `type`, which is "text",
  // "heading", "item", "code" or "image", and a `text`. Images have a `src` too.
  parse(html, url) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const getMeta = (name) =>
      doc.querySelector(`meta[property="og:${name}"], meta[name="${name}"]`)?.content?.trim() ?? "";
    const title = this.squash(doc.title) || getMeta("title");
    const description = getMeta("description");
    this.baseUrl = this.getUrl(doc.querySelector("base[href]")?.getAttribute("href"), url) ?? url;
    const cover = this.getUrl(getMeta("image"), this.baseUrl);
    doc.querySelectorAll(this.skipped).forEach((element) => element.remove());
    const getLength = (element) => this.squash(element.textContent).length;
    const articles = Array.from(doc.querySelectorAll("article, main, [role=main]"))
      .filter((element) => getLength(element) >= this.minArticleLength)
      .sort((a, b) => getLength(b) - getLength(a));
    let blocks = this.read(articles[0] ?? doc.body);
    // Some pages put their text together only once they run.
    if (!blocks.some(({ type }) => type !== "image") && description) {
      blocks = [{ type: "text", text: description }, ...blocks];
    }
    if (cover && blocks.length > 0 && !blocks.some(({ type }) => type === "image")) {
      blocks.unshift({ type: "image", text: "", src: cover });
    }
    return { title, blocks, cover };
  },

  squash(text) {
    return (text ?? "").replace(/\s+/g, " ").trim();
  },

  // Returns null unless it's an address on the web.
  getUrl(text, baseUrl) {
    try {
      const { href, protocol } = new URL(text.trim(), baseUrl);
      return /^https?:$/.test(protocol) ? href : null;
    } catch {
      return null;
    }
  },

  // Returns the address of a picture, or null if it's only decoration. Many pages put the address
  // elsewhere, and load the picture once the user gets there.
  getImage(element) {
    const isSmall = ["width", "height"].some((name) => {
      const size = parseInt(element.getAttribute(name));
      return size > 0 && size < this.minImageSize;
    });
    if (isSmall) {
      return null;
    }
    const largest = (set) => set?.split(/,\s+/).at(-1).trim().split(/\s+/)[0];
    const sources = [
      element.getAttribute("data-src"),
      element.getAttribute("data-original"),
      largest(element.getAttribute("data-srcset")),
      largest(element.getAttribute("srcset")),
      element.getAttribute("src"),
    ];
    for (const source of sources) {
      const url = source && this.getUrl(source, this.baseUrl);
      if (url) {
        return url;
      }
    }
    return null;
  },

  read(root) {
    const blocks = [];
    let length = 0;
    let images = 0;
    let line = "";
    const finishLine = (type = "text") => {
      const text = this.squash(line);
      line = "";
      if (text !== "" && length < this.maxLength) {
        blocks.push({ type, text });
        length += text.length;
      }
    };
    const visit = (parent, type) => {
      for (const child of parent.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) {
          line += child.data;
        } else if (child.nodeName === "BR") {
          finishLine(type);
        } else if (child.nodeName === "IMG") {
          const src = this.getImage(child);
          if (src && images < this.maxImages && length < this.maxLength) {
            finishLine(type);
            blocks.push({ type: "image", text: this.squash(child.getAttribute("alt")), src });
            images++;
          }
        } else if (child.nodeName === "PRE") {
          finishLine(type);
          child.textContent.split("\n").forEach((text) => {
            if (text.trim() !== "" && length < this.maxLength) {
              blocks.push({ type: "code", text: text.trimEnd() });
              length += text.length;
            }
          });
        } else if (Markdown.isBlock(child)) {
          finishLine(type);
          const childType = /^H[1-6]$/.test(child.nodeName)
            ? "heading"
            : child.nodeName === "LI"
            ? "item"
            : type;
          visit(child, childType);
          finishLine(childType);
        } else if (child.nodeType === Node.ELEMENT_NODE) {
          // Cells and the like would run into each other.
          line += /^T[DH]$/.test(child.nodeName) ? " " : "";
          visit(child, type);
        }
      }
    };
    if (root) {
      visit(root, "text");
      finishLine();
    }
    return blocks;
  },
};

globalThis.HtmlText = HtmlText;
