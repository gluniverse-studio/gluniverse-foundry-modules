/**
 * Puts a freshly rendered rail on screen without rebuilding the cards that did
 * not change.
 *
 * The rail is markup, and replacing all of it restyles and lays out every node
 * of every card: for a long order that is the most expensive thing a turn
 * change does, and all but two or three of those cards come out the same. Here
 * a card stays only when it is node for node the card the new markup asks for.
 * Anything else about it (a motion class, a flash still on it, a drag offset)
 * means a new element, exactly as a full rebuild gave.
 *
 * DOM, but no Foundry.
 */

const LISTS = [".gluni-rail", ".gluni-delayed-list"];
/** Set by the card effects on the canvas they draw into (CardFXRenderer), never by the markup. */
const CANVAS_OWN = new Set(["width", "height"]);
const tokens = (value) => (value ?? "").split(/\s+/).filter(Boolean).join(" ");

function sameAttributes(a, b) {
  const names = new Set([...a.getAttributeNames(), ...b.getAttributeNames()]);
  for (const name of names) {
    if (name === "class") {
      if (tokens(a.getAttribute("class")) !== tokens(b.getAttribute("class"))) return false;
    } else if (name === "style") {
      // Read back through the parser: a style written and taken off again
      // leaves an empty attribute, or the same declarations spelled another way.
      if (a.style.cssText !== b.style.cssText) return false;
    } else if (a.getAttribute(name) !== b.getAttribute(name)) {
      if (a.localName === "canvas" && CANVAS_OWN.has(name)) continue;
      return false;
    }
  }
  return true;
}

/** Whether two nodes would draw the same thing, all the way down. */
export function sameNode(a, b) {
  if (a.nodeType !== b.nodeType) return false;
  if (a.nodeType !== 1) return a.data === b.data;
  if (a.localName !== b.localName || a.childNodes.length !== b.childNodes.length || !sameAttributes(a, b)) return false;
  for (let x = a.firstChild, y = b.firstChild; x; x = x.nextSibling, y = y.nextSibling) if (!sameNode(x, y)) return false;
  return true;
}

function patchList(list, fresh, busy) {
  const held = new Map([...list.children].map((node) => [node.dataset.gluniKey, node]));
  const wanted = [...fresh.children].map((node) => {
    const old = held.get(node.dataset.gluniKey);
    if (!node.dataset.gluniKey || !old || busy(old) || !sameNode(old, node)) return node;
    held.delete(node.dataset.gluniKey);
    return old;
  });
  const keep = new Set(wanted);
  for (const node of [...list.children]) if (!keep.has(node)) node.remove();
  let at = list.firstElementChild;
  for (const node of wanted) {
    if (node === at) at = at.nextElementSibling;
    else list.insertBefore(node, at);
  }
}

/**
 * Draw `markup` in `root`, keeping the cards it leaves as they were.
 * @param {HTMLElement} root
 * @param {string} markup
 */
export function patchRail(root, markup) {
  const shell = root.querySelector(":scope > .gluni-shell");
  const template = document.createElement("template");
  template.innerHTML = markup;
  const next = template.content.firstElementChild;
  if (!shell || !next?.matches(".gluni-shell") || LISTS.some((list) => !shell.querySelector(list) !== !next.querySelector(list))) {
    root.innerHTML = markup;
    return;
  }

  // A card in the middle of a transition or an animation is measured where it
  // is, not where it belongs; one under the pointer or holding the focus is
  // drawn open. Both start over as new elements.
  const moving = new Set();
  for (const animation of shell.getAnimations({ subtree: true })) {
    const card = animation.effect?.target?.closest?.("[data-gluni-key]");
    if (card) moving.add(card);
  }
  const busy = (card) => moving.has(card) || card.matches(":hover, :focus-within");

  for (const node of [...root.children]) if (node !== shell) node.remove();
  // The fit is measured again on every render, from a shell that carries none.
  shell.removeAttribute("style");
  for (const list of LISTS) {
    const old = shell.querySelector(list);
    if (old) patchList(old, next.querySelector(list), busy);
  }
  // Around the lists: the header, and anything a state adds beside them.
  const held = (node) => LISTS.some((list) => node.matches(list) || node.querySelector(list));
  for (const node of [...shell.children]) if (!held(node)) node.remove();
  let at = shell.firstElementChild;
  for (const node of [...next.children]) {
    if (held(node)) at = at.nextElementSibling;
    else shell.insertBefore(node, at);
  }
}
