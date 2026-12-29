// Lets the up and down keys go through the results of a web search. The selected result has the
// focus, so the browser itself opens it with Enter, and in a new tab with Ctrl or Command.
const SearchResults = {
  className: "vimium-search-result",

  engines: [
    { host: /^www\.google\.(com?\.)?[a-z]+$/, path: /^\/search$/ },
    { host: /^(www|cn)\.bing\.com$/, path: /^\/search$/ },
    { host: /^search\.yahoo\.co\.jp$/, path: /^\/search$/ },
    { host: /^(\w+\.)?duckduckgo\.com$/, path: /^\/(html\/?)?$/ },
    { host: /^search\.brave\.com$/, path: /^\/search$/ },
    { host: /^www\.startpage\.com$/, path: /^\/(do|sp)\/search$/ },
    { host: /^www\.ecosia\.org$/, path: /^\/search$/ },
  ],

  isSearchPage({ hostname, pathname } = globalThis.location) {
    return this.engines.some(({ host, path }) => host.test(hostname) && path.test(pathname));
  },

  // The links of the results, in the order of the page. On all of these sites, a result's title is
  // a heading in a link, or a link in a heading.
  collect() {
    const links = [];
    for (const heading of document.querySelectorAll("h2, h3")) {
      const link = heading.closest("a[href]") ?? heading.querySelector("a[href]");
      if (link && !links.includes(link) && this.isResult(link)) {
        links.push(link);
      }
    }
    // Leave out what's beside the results, such as a summary from Wikipedia.
    const left = links[0]?.getBoundingClientRect().left;
    return links.filter((link) => Math.abs(link.getBoundingClientRect().left - left) < 200);
  },

  isResult(link) {
    const { protocol, hostname, pathname } = new URL(link.href, globalThis.location.href);
    if (!/^https?:$/.test(protocol)) {
      return false;
    }
    // Links to more pictures, news and so on. Bing's results also have its own address, at first.
    if (hostname === globalThis.location.hostname && /search|chat|image|video/.test(pathname)) {
      return false;
    }
    return !link.closest("nav, header, footer, .b_ad, #tads, #tadsb, [data-testid=ad]") &&
      Headings.isVisible(link);
  },

  onKeydown(event) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (
      !step || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey ||
      event.isComposing || !Settings.isLoaded() || !Settings.get("searchResultKeys") || !this.isSearchPage()
    ) {
      return false;
    }
    // Lists and menus use these keys themselves.
    const focused = document.activeElement;
    if (focused && focused !== document.body && !focused.matches("html, a[href]:not([role])")) {
      return false;
    }
    const link = this.findNext(this.collect(), focused, step);
    if (!link) {
      // The page scrolls instead.
      return false;
    }
    this.select(link);
    return true;
  },

  findNext(links, focused, step) {
    const isInView = (link) => {
      const { top, bottom } = link.getBoundingClientRect();
      return bottom > 0 && top < globalThis.innerHeight;
    };
    const index = links.indexOf(focused);
    if (index >= 0 && isInView(focused)) {
      return links[index + step];
    }
    // Start from what the user is looking at.
    const inView = links.filter(isInView);
    return step > 0 ? inView[0] : inView.at(-1);
  },

  select(link) {
    link.classList.add(this.className);
    link.addEventListener("blur", () => link.classList.remove(this.className), { once: true });
    link.focus({ preventScroll: true });
    link.scrollIntoView({ block: "nearest", behavior: "instant" });
  },
};

globalThis.SearchResults = SearchResults;
