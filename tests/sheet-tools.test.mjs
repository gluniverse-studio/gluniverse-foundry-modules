// The suite's AppV1 title-bar menu (scripts/core/sheet-tools.mjs).
// Run: node --test tests/sheet-tools.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MENU_CLASS, collapseSheetTools, menuEntries, sheetTool } from "../scripts/core/sheet-tools.mjs";

const sys = (cls) => ({ class: cls, icon: "fa-solid fa-x", label: cls, onclick: () => {} });
const tool = (cls, opts) => sheetTool({ class: cls, icon: "fa-solid fa-y", label: cls, onclick: () => cls }, opts);
const classes = (buttons) => buttons.map((b) => b.class);

test("two or more suite tools collapse into one button before Close", () => {
  const buttons = [tool("glfx-open"), tool("gldex-open"), sys("configure-sheet"), sys("configure-token"), sys("close")];
  collapseSheetTools(buttons, { label: "GLUniverse" });
  assert.deepEqual(classes(buttons), ["configure-sheet", "configure-token", MENU_CLASS, "close"]);
  const menu = buttons.find((b) => b.class === MENU_CLASS);
  assert.equal(menu.label, "GLUniverse");
  assert.equal(menu.class.includes(" "), false, "Foundry finds a pressed button by classList.contains(b.class)");
});

test("a single suite tool stays where it is", () => {
  const buttons = [tool("glfx-open"), sys("close")];
  collapseSheetTools(buttons);
  assert.deepEqual(classes(buttons), ["glfx-open", "close"]);
});

test("a later hook in the chain adds to the same menu, once per class", () => {
  let opened = null;
  const open = (_e, tools) => (opened = tools);
  const buttons = [tool("a"), tool("b"), sys("close")];
  collapseSheetTools(buttons, { open });
  // a feature re-adds its button on the next hook, and another arrives
  buttons.unshift(tool("c"), tool("a"));
  collapseSheetTools(buttons, { open });
  assert.deepEqual(classes(buttons), [MENU_CLASS, "close"]);
  buttons[0].onclick({});
  assert.deepEqual(classes(opened), ["c", "a", "b"]);
});

test("the menu keeps the title bar's order and runs the tool's own onclick", () => {
  const buttons = [tool("first"), tool("second"), tool("third"), sys("close")];
  let opened;
  collapseSheetTools(buttons, { open: (_e, tools) => (opened = tools) });
  buttons[0].onclick({});
  assert.deepEqual(classes(opened), ["first", "second", "third"]);
  const entries = menuEntries(opened);
  assert.equal(entries[1].onClick({}), "second", "the entry runs the tool's own onclick");
  assert.deepEqual(entries.map((e) => e.label), ["first", "second", "third"]);
  assert.ok(entries.every((e) => e.name === e.label && typeof e.callback === "function"), "v13's entry shape rides along");
});

test("a switch-like tool is drawn as on or off when the menu opens", () => {
  let on = true;
  const entries = () => menuEntries([tool("glsc-toggle", { active: () => on }), tool("plain")]);
  assert.match(entries()[0].classes, /\bis-switch\b.*\bis-on\b/);
  on = false;
  assert.match(entries()[0].classes, /\bis-off\b/);
  assert.doesNotMatch(entries()[1].classes, /is-switch/);
});

test("every AppV1 header button the suite adds is marked", () => {
  const files = {
    "scripts/features/critical/module.js": "HEADER_BTN_CLASS",
    "scripts/features/initiative/gluniverse-initiative.mjs": "gluni-portrait-frame",
    "scripts/features/pf2e-fx/looks-app.mjs": "glfx-open",
    "scripts/features/diorama/view/standee-app.mjs": "gldio-standee-open",
    "scripts/features/stream-cards/framing/sheet-header.js": "class: ACTION",
    "scripts/features/pf2e-recall/index.mjs": "glrk-open",
    "scripts/features/pf2e-creaturedex/index.mjs": "gldex-open",
    "scripts/features/pf2e-scale/sheet.mjs": "glsc-toggle",
  };
  for (const [file, cls] of Object.entries(files)) {
    const src = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    for (const m of src.matchAll(/buttons\.unshift\(([\s\S]*?)\);/g)) {
      if (!m[1].includes(cls)) continue;
      assert.match(m[1], /^\s*sheetTool\(/, `${file}: the ${cls} header button is not marked with sheetTool()`);
    }
    assert.match(src, /buttons\.unshift\(\s*sheetTool\(/, `${file} adds no marked header button`);
  }
  const main = readFileSync(new URL("../scripts/main.mjs", import.meta.url), "utf8");
  assert.ok(main.indexOf("wireSheetTools()") > main.indexOf('Suite.runPhase("onReady")'), "the collapse is wired after every feature's onReady");
});
