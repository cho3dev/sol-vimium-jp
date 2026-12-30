//
// The icons in the list of `o`, which tell what kind of entry each one is. They were drawn for this
// extension, on a grid of 16 by 16.
//

const shapes = {
  bookmark:
    '<path d="M8 1.9l1.85 3.9 4.25.55-3.1 2.95.8 4.2L8 11.45 4.2 13.5l.8-4.2L1.9 6.35l4.25-.55z"/>',
  domain:
    '<path d="M2 7.75L8 2.25l6 5.5"/>' +
    '<path d="M3.75 6.5v7h8.5v-7"/>' +
    '<path d="M6.75 13.25v-3.5h2.5v3.5"/>',
  history:
    '<circle cx="8" cy="8" r="6.25"/>' +
    '<path d="M8 4.5V8l2.5 1.75"/>',
  search:
    '<circle cx="7" cy="7" r="4.75"/>' +
    '<path d="M10.5 10.5l3.75 3.75"/>',
  tab:
    '<rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.75"/>' +
    '<path d="M1.75 6.25h12.5M4.2 4.55h.01M6.4 4.55h.01"/>',
};

// These are sites too.
shapes.topSite = shapes.domain;

// What the user has set up as a search engine has a description of its own.
export const getKind = ({ description, isCustomSearch }) =>
  !isCustomSearch && Object.hasOwn(shapes, description) ? description : "search";

// Puts the icon into the element, which holds the name of the kind. The name stays for people who
// point at the icon, or who have the list read to them.
export function showKindIcon(element, kind) {
  const name = element.textContent;
  element.className = `kind kind-${kind}`;
  element.setAttribute("role", "img");
  element.setAttribute("aria-label", name);
  element.title = name;
  element.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true">${shapes[kind]}</svg>`;
}
