/**
 * PF2e spaces a few blocks with `> * + *`. Chromium files that under every element on the page, so adding or removing
 * any node anywhere restyles all of its later siblings and everything in them (docs/DESIGN_SYSTEM.md, "Sibling
 * selectors"). "Not the first child" picks the same elements at the same specificity without that.
 */
const OPEN_SIBLING = />\s*\*\s*\+\s*\*(?=\s*(?:,|$))/g;

/** The same selector without an open sibling rule in it. */
export function closeSiblings(selector) {
  return selector.replace(OPEN_SIBLING, "> :where(:not(:first-child))");
}

function* styleRules(rules) {
  for (const rule of rules ?? []) {
    if (rule.styleSheet) yield* styleRules(rule.styleSheet.cssRules);
    if (rule.selectorText) yield rule;
    if (rule.cssRules?.length) yield* styleRules(rule.cssRules);
  }
}

/** Every sheet the system ships, also when Foundry imports it into a layer. */
function* systemSheets(sheets) {
  for (const sheet of sheets) {
    if (sheet.href) {
      if (sheet.href.includes("/systems/pf2e/")) yield sheet;
      continue;
    }
    for (const rule of sheet.cssRules) if (rule.styleSheet) yield* systemSheets([rule.styleSheet]);
  }
}

/** Rewrite the system's open sibling rules in place. Returns how many there were. */
export function patchSiblingRules(sheets = document.styleSheets) {
  const open = [];
  for (const sheet of systemSheets(sheets)) {
    for (const rule of styleRules(sheet.cssRules)) if (closeSiblings(rule.selectorText) !== rule.selectorText) open.push(rule);
  }
  for (const rule of open) rule.selectorText = closeSiblings(rule.selectorText);
  return open.length;
}
