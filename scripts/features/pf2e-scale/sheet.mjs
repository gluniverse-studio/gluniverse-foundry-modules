/**
 * Creature Scale — the NPC sheet surface (PF2e 8.7.2's AppV1 NPCSheetPF2e).
 *
 * PF2e's DOM is not restructured and its text colour is not changed: a mark
 * is a class pair (`glsc glsc-host`) plus a tone on the statistic's own
 * container, a rung appended inside it and a tooltip. A selector that finds
 * nothing is skipped (and logged once), never thrown. The read plate goes
 * after the sheet's header block.
 *
 * Every entry point asks `mayRead()` first; a player — on a minion they own
 * included — and the stream login get nothing at all.
 */

import { SUITE_ID } from "../../core/const.mjs";
import { sheetTool } from "../../core/sheet-tools.mjs";
import { STAGGER_CAP, SETTINGS } from "./const.mjs";
import { mayRead, scaleFor, setting } from "./live.mjs";
import { READ, RUNG, TIP } from "./view.mjs";

const MARK = Symbol("glsc-sheet");
/* the bands last drawn on a sheet, so an edit that moves one can blink it */
const LAST = Symbol("glsc-bands");
const missing = new Set();

const t = (key, data) => {
  const s = data ? game.i18n.format(key, data) : game.i18n.localize(key);
  return s === key ? "" : s;
};

const rootOf = (app, html) => {
  const el = html?.[0] ?? html ?? app?.element?.[0] ?? app?.element ?? null;
  return el instanceof HTMLElement ? el : null;
};

const isNpcSheet = (app) => app?.actor?.type === "npc" && app?.constructor?.name !== "LootSheetPF2e";

/** Light sheet or dark? Decided from the body's own computed text colour. */
function onPaper(root) {
  try {
    const c = getComputedStyle(root.querySelector(".npc-body") ?? root).color;
    const [r, g, b] = (c.match(/\d+(\.\d+)?/g) ?? []).map(Number);
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.5;
  } catch { return true; }
}

/** Every mark this feature put on a sheet, taken off again. */
export function unmark(root) {
  if (!root) return;
  root.querySelectorAll(".glsc-read").forEach((x) => x.remove());
  root.querySelectorAll(".glsc-rung").forEach((x) => x.remove());
  root.querySelectorAll(".glsc-host").forEach((x) => {
    x.classList.remove("glsc", "glsc-host", "gl-is-paper", "is-struck", "is-cornered");
    for (const k of ["tone", "band", "tooltipHtml", "tooltipClass", "glscN"]) delete x.dataset[k];
  });
}

/**
 * Put a mark on `host` for judgement `j`. A `corner` rung is laid over the
 * host's bottom-right corner and takes no room: PF2e's statistic rows are sized
 * to their own label and number, and a rung appended into the row pushed the
 * number into the next cell. Inline rungs are kept where the host is a run of
 * text (a skill pill, a resistance) or a button whose rung carries its tooltip.
 */
function mark(host, j, tip, { paper, rungOn = host, tipOn = host, size = "", order = 0, strike = false, step = false, corner = false, lead = false }) {
  if (!host || !j) return false;
  host.classList.add("glsc", "glsc-host");
  if (paper) host.classList.add("gl-is-paper");
  if (corner) host.classList.add("is-cornered");
  host.dataset.tone = j.tone;
  host.dataset.band = j.word;
  rungOn.insertAdjacentHTML(lead ? "afterbegin" : "beforeend", RUNG(j, { size, extra: [paper ? "gl-is-paper" : "", strike ? "is-struck" : "", corner ? "is-corner" : "", lead ? "is-lead" : ""].filter(Boolean).join(" ") }));
  const rung = lead ? rungOn.firstElementChild : rungOn.lastElementChild;
  if (strike && rung) rung.style.setProperty("--glsc-i", String(Math.min(order, STAGGER_CAP)));
  if (step && rung) rung.classList.add("is-step");
  const target = tipOn === "rung" ? rung : tipOn;
  if (target) {
    target.dataset.tooltipHtml = tip;
    target.dataset.tooltipClass = "glsc glsc-tip";
  }
  return true;
}

function find(root, selector, label) {
  const el = root.querySelector(selector);
  if (!el && !missing.has(label)) {
    missing.add(label);
    console.debug(`${SUITE_ID} | pf2e-scale | the NPC sheet has no ${label} (${selector}); skipped`);
  }
  return el;
}

/** Draw the marks and the plate for one sheet. */
async function decorate(app, root, { strike = false } = {}) {
  unmark(root);
  if (!mayRead() || !setting(SETTINGS.sheet, true)) return;
  const model = await scaleFor(app.actor);
  /* the gate is asked again: the stream login or the switch may have moved while it read */
  if (!root.isConnected || !mayRead() || !setting(SETTINGS.sheet, true)) return;
  unmark(root);
  if (!model) return;

  const header = root.querySelector(".npc-body > header");
  if (header && !root.classList.contains("simple")) {
    header.insertAdjacentHTML("afterend", READ(model, t, { open: !!setting(SETTINGS.plateOpen, false), notes: !!setting(SETTINGS.notes, true) }));
    const plate = header.nextElementSibling;
    plate?.querySelector("[data-glsc-act='warns']")?.addEventListener("click", async (event) => {
      event.preventDefault();
      const open = !plate.classList.contains("is-open");
      plate.classList.toggle("is-open", open);
      event.currentTarget.setAttribute("aria-expanded", String(open));
      try { await game.settings.set(SUITE_ID, SETTINGS.plateOpen, open); } catch { /* client setting */ }
    });
  }
  if (model.unfinished) return;

  const paper = onPaper(root);
  const flatten = model.flatten && model.reading === "vanilla";
  let order = 0;
  const was = app[LAST] ?? null;
  const now = new Map();
  const put = (host, j, tipArgs, opts = {}) => {
    if (!j) return;
    const key = `${tipArgs.stat}:${tipArgs.name ?? ""}`;
    const step = !strike && !!was && was.has(key) && was.get(key) !== j.band;
    now.set(key, j.band);
    if (mark(host, j, TIP(j, { t, flatten, ...tipArgs }), { paper, strike, order, step, ...opts })) order++;
  };

  const corner = { corner: true, size: "sm" };
  put(find(root, ".armor-class header", "AC"), model.ac, { stat: "ac" }, corner);
  put(find(root, ".subsection.health header", "Hit Points"), model.hp, { stat: "hp" }, corner);
  put(find(root, ".perception.labeled-field", "Perception"), model.perception, { stat: "perception" }, corner);
  for (const [save, j] of Object.entries(model.saves)) {
    put(find(root, `.subsection.saves [data-statistic="${save}"]`, save)?.closest("li"), j, { stat: save }, corner);
  }
  for (const [key, j] of Object.entries(model.abilities)) {
    put(find(root, `.labeled-field[data-attribute="${key}"]`, key), j, { stat: key }, corner);
  }
  for (const s of model.skills) {
    put(root.querySelector(`.skill-entry[data-statistic="${CSS.escape(s.slug)}"]`), s.j, { stat: "skill", name: s.label }, { size: "sm" });
  }
  for (const w of model.weaknesses) put(root.querySelector(`li[data-weakness="${CSS.escape(w.type)}"]`), w.j, { stat: "weakness", name: w.label }, { size: "sm", lead: true });
  for (const r of model.resistances) put(root.querySelector(`li[data-resistance="${CSS.escape(r.type)}"]`), r.j, { stat: "resistance", name: r.label }, { size: "sm", lead: true });
  for (const s of model.strikes) {
    const li = root.querySelector(`li[data-strike][data-item-id="${CSS.escape(s.id)}"]`);
    if (!li) continue;
    const extra = s.agile && s.damage ? t("GLSC.tip.agile") : s.ranged && s.damage ? t("GLSC.tip.ranged") : "";
    const atk = li.querySelector('button[data-action="strike-attack"][data-variant-index="0"]');
    put(atk, s.attack, { stat: "attack", name: s.name }, { tipOn: "rung" });
    const dmg = li.querySelector('button[data-action="strike-damage"]');
    if (s.damage) put(dmg, s.damage, { stat: "damage", name: s.name, formula: s.formula, extra }, { tipOn: "rung" });
  }
  for (const sp of model.spells) {
    const entry = root.querySelector(`.spellcasting-entry[data-item-id="${CSS.escape(sp.id)}"]`);
    if (!entry) continue;
    put(entry.querySelector(".spellDC"), sp.dc, { stat: "dc", name: sp.name }, corner);
    put(entry.querySelector(".spellAttack"), sp.attack, { stat: "spellAttack", name: sp.name }, corner);
  }
  app[LAST] = now;
}

const openSheets = () => Object.values(ui.windows ?? {}).filter((app) => app?.[MARK] && app.rendered !== false);

/** Re-draw every open NPC sheet (the switch, or a client setting, changed). */
export function refreshSheets({ strike = false } = {}) {
  for (const app of openSheets()) {
    syncButton(app);
    const root = rootOf(app, null);
    if (root) decorate(app, root, { strike }).catch(() => {});
  }
}

function onRender(app, html) {
  try {
    if (!isNpcSheet(app)) return;
    const root = rootOf(app, html);
    if (!root) return;
    app[MARK] = true;
    syncButton(app);
    decorate(app, root).catch((error) => console.warn(`${SUITE_ID} | pf2e-scale | sheet`, error));
  } catch {
    /* never break PF2e's render */
  }
}

/** A Scale switch left in the title bar (the only suite tool there) shows whether the marks are on. */
function syncButton(app) {
  const frame = app?.element?.[0] ?? app?.element;
  const btn = frame?.querySelector?.(".window-header .glsc-toggle");
  if (btn) btn.classList.toggle("is-on", !!setting(SETTINGS.sheet, true));
}

async function toggle() {
  const on = !setting(SETTINGS.sheet, true);
  await game.settings.set(SUITE_ID, SETTINGS.sheet, on);
  refreshSheets({ strike: on });
}

export function wireSheet() {
  Hooks.on("getActorSheetHeaderButtons", (app, buttons) => {
    /* PF2e's simple NPC sheet is a sibling of NPCSheetPF2e: no marks are drawn there */
    if (!isNpcSheet(app) || !mayRead() || app.constructor?.name === "SimpleNPCSheet") return;
    /* a switch: the suite's sheet menu draws whether the marks are on */
    buttons.unshift(sheetTool(
      { class: "glsc-toggle", icon: "fa-solid fa-signal", label: t("GLSC.button") || "Scale", onclick: () => toggle() },
      { active: () => !!setting(SETTINGS.sheet, true) },
    ));
  });
  Hooks.on("renderNPCSheetPF2e", onRender);
}
