// Turns a part of a page into Markdown, for pasting into an AI chat or a note.
const Markdown = {
  skipped: "script, style, noscript, template, svg, iframe, button, input, select, textarea, " +
    "[hidden], [aria-hidden=true]",

  // A heading stands for its whole section: everything up to the next heading of its level or above.
  fromBlock(element) {
    const level = this.headingLevel(element);
    if (!level) {
      return this.tidy(this.block(element));
    }
    // Some sites wrap each heading in an element of its own.
    let start = element;
    const text = element.textContent.trim();
    while (
      start.parentElement && start.parentElement !== document.body &&
      start.parentElement.textContent.trim() === text
    ) {
      start = start.parentElement;
    }
    const parts = [this.block(element)];
    for (let next = start.nextElementSibling; next; next = next.nextElementSibling) {
      const headings = [next, ...next.querySelectorAll("h1, h2, h3, h4, h5, h6")];
      if (headings.some((h) => this.headingLevel(h) && this.headingLevel(h) <= level)) {
        break;
      }
      parts.push(this.block(next));
    }
    return this.tidy(parts.join("\n\n"));
  },

  fromSelection(selection) {
    if (!selection || selection.isCollapsed || !selection.toString().trim()) {
      return null;
    }
    const container = document.createElement("div");
    for (let i = 0; i < selection.rangeCount; i++) {
      container.appendChild(selection.getRangeAt(i).cloneContents());
    }
    return this.tidy(this.block(container)) || selection.toString().trim();
  },

  headingLevel(element) {
    return Number(element.nodeName.match(/^h([1-6])$/i)?.[1] ?? 0);
  },

  tidy(text) {
    return text.replace(/[ \t]+\n/g, (s) => s.startsWith("  ") ? "  \n" : "\n")
      .replace(/\n{3,}/g, "\n\n").trim();
  },

  isBlock(node) {
    return node.nodeType === Node.ELEMENT_NODE &&
      /^(address|article|aside|blockquote|body|dd|details|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|summary|table|ul)$/i
        .test(node.nodeName);
  },

  // An inline element can hold blocks, such as a link around a card.
  holdsBlocks(node) {
    return node.nodeType === Node.ELEMENT_NODE && !node.matches(this.skipped) &&
      [...node.children].some((child) => this.isBlock(child) || this.holdsBlocks(child));
  },

  // The Markdown for the children of `element`, with an empty line between blocks.
  children(element) {
    const parts = [];
    let inline = "";
    const endInline = () => {
      if (inline.trim()) {
        parts.push(inline.trim());
      }
      inline = "";
    };
    for (const node of element.childNodes) {
      if (this.isBlock(node) || this.holdsBlocks(node)) {
        endInline();
        const text = this.block(node);
        if (text.trim()) {
          parts.push(text);
        }
      } else {
        inline += this.inline(node);
      }
    }
    endInline();
    return parts.join("\n\n");
  },

  block(element) {
    if (element.matches(this.skipped)) {
      return "";
    }
    const level = this.headingLevel(element);
    if (level) {
      const text = this.inlineChildren(element).replace(/\s+/g, " ").trim();
      return text ? `${"#".repeat(level)} ${text}` : "";
    }
    switch (element.nodeName.toLowerCase()) {
      case "pre":
        return this.codeBlock(element);
      case "ul":
      case "ol":
        return this.list(element);
      case "table":
        return this.table(element);
      case "blockquote":
        return this.children(element).split("\n").map((line) => `> ${line}`.trimEnd()).join("\n");
      case "dt":
        return `**${this.inlineChildren(element).trim()}**`;
      case "hr":
        return "---";
      default:
        return this.isBlock(element) || this.holdsBlocks(element)
          ? this.children(element)
          : this.inline(element).trim();
    }
  },

  codeBlock(element) {
    const code = element.querySelector("code") ?? element;
    const language = `${code.className} ${element.className}`.match(/\blang(?:uage)?-([\w+#-]+)/);
    const text = element.textContent.replace(/\n+$/, "");
    // The fence must be longer than any run of backticks in the code.
    const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((s) => s.length));
    const fence = "`".repeat(longest + 1);
    return `${fence}${language?.[1] ?? ""}\n${text}\n${fence}`;
  },

  list(element) {
    const isOrdered = element.nodeName.toLowerCase() === "ol";
    let number = Number(element.getAttribute("start") ?? 1);
    const items = [];
    for (const item of element.children) {
      const text = this.block(item).replace(/\n\n(?=\s*(?:[-*]|\d+\.) )/g, "\n");
      if (!text.trim()) {
        continue;
      }
      const marker = isOrdered ? `${number++}. ` : "- ";
      items.push(marker + text.replace(/\n(?=.)/g, "\n" + " ".repeat(marker.length)));
    }
    return items.join("\n");
  },

  table(element) {
    const rows = [...element.querySelectorAll("tr")]
      .filter((row) => row.closest("table") === element)
      .map((row) =>
        [...row.children].map((cell) =>
          this.children(cell).replace(/\s*\n\s*/g, " ").replace(/\|/g, "\\|").trim()
        )
      ).filter((row) => row.length > 0);
    if (rows.length === 0) {
      return "";
    }
    const width = Math.max(...rows.map((row) => row.length));
    // Tables with one column are only there for layout.
    if (width === 1) {
      return rows.map((row) => row[0]).join("\n\n");
    }
    const lines = rows.map((row) =>
      `| ${Array.from({ length: width }, (_, i) => row[i] ?? "").join(" | ")} |`
    );
    lines.splice(1, 0, `|${" --- |".repeat(width)}`);
    return lines.join("\n");
  },

  inlineChildren(element) {
    return [...element.childNodes].map((node) => this.inline(node)).join("");
  },

  inline(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      return node.data.replace(/\s+/g, " ");
    }
    if (node.nodeType !== Node.ELEMENT_NODE || node.matches(this.skipped)) {
      return "";
    }
    const text = this.inlineChildren(node);
    // Keep the spaces outside the marks: "** a**" isn't bold.
    const wrap = (mark) =>
      text.trim() ? text.replace(/^(\s*)([\s\S]*?)(\s*)$/, `$1${mark}$2${mark}$3`) : text;
    switch (node.nodeName.toLowerCase()) {
      case "br":
        return "  \n";
      case "strong":
      case "b":
        return wrap("**");
      case "em":
      case "i":
        return wrap("*");
      case "del":
      case "s":
        return wrap("~~");
      case "code":
        return text.includes("`") ? `\`\` ${text} \`\`` : (text.trim() ? `\`${text}\`` : text);
      case "a":
        return this.link(node, text);
      case "img":
        return this.image(node);
      default:
        return text;
    }
  },

  link(node, text) {
    const label = text.trim();
    // Links within the page, such as the "#" beside a heading, lead nowhere outside it.
    if (!/^https?:/.test(node.href) || node.getAttribute("href").startsWith("#")) {
      return /^[#¶§]?$/.test(label) ? "" : text;
    }
    return label ? `[${label}](${node.href.replace(/\(/g, "%28").replace(/\)/g, "%29")})` : "";
  },

  image(node) {
    const alt = (node.getAttribute("alt") ?? "").replace(/[\[\]\n]/g, " ").trim();
    return alt && /^https?:/.test(node.src) ? `![${alt}](${node.src})` : "";
  },
};

globalThis.Markdown = Markdown;
