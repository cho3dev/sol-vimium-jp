// Reads the text of a page from its HTML, without opening the page: nothing in it runs or loads.
const HtmlText = {
  maxLength: 20000,
  // An article shorter than this is probably only a part of the page's text.
  minArticleLength: 200,
  skipped: "script, style, noscript, template, svg, iframe, object, button, input, select, " +
    "textarea, nav, footer, aside, dialog, [hidden], [aria-hidden=true], [role=navigation], " +
    "[role=contentinfo], [role=complementary], [role=banner]",

  // Returns { title, paragraphs: [{ text, isHeading }] }.
  parse(html) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const getMeta = (name) =>
      doc.querySelector(`meta[property="og:${name}"], meta[name="${name}"]`)?.content?.trim() ?? "";
    const title = this.squash(doc.title) || getMeta("title");
    const description = getMeta("description");
    doc.querySelectorAll(this.skipped).forEach((element) => element.remove());
    const getLength = (element) => this.squash(element.textContent).length;
    const articles = Array.from(doc.querySelectorAll("article, main, [role=main]"))
      .filter((element) => getLength(element) >= this.minArticleLength)
      .sort((a, b) => getLength(b) - getLength(a));
    let paragraphs = this.read(articles[0] ?? doc.body);
    // Some pages put their text together only once they run.
    if (paragraphs.length === 0 && description) {
      paragraphs = [{ text: description, isHeading: false }];
    }
    return { title, paragraphs };
  },

  squash(text) {
    return (text ?? "").replace(/\s+/g, " ").trim();
  },

  read(root) {
    const paragraphs = [];
    let length = 0;
    let line = "";
    const finishLine = (isHeading = false) => {
      const text = this.squash(line);
      line = "";
      if (text !== "" && length < this.maxLength) {
        paragraphs.push({ text, isHeading });
        length += text.length;
      }
    };
    const visit = (parent) => {
      for (const child of parent.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) {
          line += child.data;
        } else if (child.nodeName === "BR") {
          finishLine();
        } else if (child.nodeName === "PRE") {
          finishLine();
          child.textContent.split("\n").forEach((text) => {
            line = text;
            finishLine();
          });
        } else if (Markdown.isBlock(child)) {
          finishLine();
          visit(child);
          finishLine(/^H[1-6]$/.test(child.nodeName));
        } else if (child.nodeType === Node.ELEMENT_NODE) {
          // Cells and the like would run into each other.
          line += /^T[DH]$/.test(child.nodeName) ? " " : "";
          visit(child);
        }
      }
    };
    if (root) {
      visit(root);
      finishLine();
    }
    return paragraphs;
  },
};

globalThis.HtmlText = HtmlText;
