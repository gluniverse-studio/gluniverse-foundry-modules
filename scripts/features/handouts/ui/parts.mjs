/** Handouts: small pieces every screen uses. */

import { foldText } from "../../../core/util.mjs";
import { plainOf } from "../model.mjs";
import { sizeOf } from "../templates.mjs";
import { scaled, settle, sideEl, sideKey } from "../thing.mjs";
import { pictures } from "../vault.mjs";
import "./faces.mjs";

export const t = (k, d) => (d ? game.i18n.format(k, d) : game.i18n.localize(k));
const word = (k) => { const s = game.i18n.localize(k); return s === k ? "" : s; };
export const words = Object.freeze({
  def: (tpl, slot) => word(`GLHO.tpl.${tpl}.def.${slot}`),
  sample: (tpl, slot, v) => word(`GLHO.tpl.${tpl}.sample.${slot}_${v}`) || word(`GLHO.tpl.${tpl}.sample.${slot}`),
  hint: (_tpl, slot) => word(`GLHO.slot.${slot}`),
  label: (key) => word(`GLHO.label.${key}`),
});

/** Make an element: h("button.a.b", { title }, ...children). `on` is { click: fn }. */
export function h(spec, props = {}, ...kids) {
  const [tag, ...cls] = spec.split(".");
  const n = document.createElement(tag || "div");
  if (cls.length) n.className = cls.join(" ");
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "on") for (const [e, fn] of Object.entries(v)) n.addEventListener(e, fn);
    else if (k === "data") Object.assign(n.dataset, v);
    else if (k === "text") n.textContent = v;
    else if (k in n && typeof v !== "string") n[k] = v;
    else n.setAttribute(k, v === true ? "" : v);
  }
  if (tag === "button" && !props?.type) n.type = "button";
  for (const kid of kids.flat()) if (kid || kid === 0) n.append(kid);
  return n;
}

export const icon = (name) => h(`i.fa-solid.fa-${name}`, { "aria-hidden": "true" });

/** A button: label, and what it does. `kind` is "main" | "quiet" | "bad" | "". */
export const btn = (label, fn, { kind = "", ico = null, title = null, pressed = null, disabled = false } = {}) => h(`button.glho-btn${kind ? `.is-${kind}` : ""}`, {
  title, disabled, ...(pressed === null ? {} : { "aria-pressed": String(pressed) }), on: { click: fn },
}, ico ? icon(ico) : null, label ? h("span", { text: label }) : null);

/** A side drawn `width` wide, its words fitted once it is in the document. `back` draws the blank back of a sheet. */
export function thing(side, width, { back = false, cls = "" } = {}) {
  const el = sideEl(side, { def: words.def, label: words.label, pictures });
  if (back) el.classList.add("is-back");
  const box = scaled(el, width, cls);
  // After it was put in the document.
  queueMicrotask(() => requestAnimationFrame(() => settle(el, sideKey(side))));
  return box;
}

/** A Handout's own measure: of its first page's front. */
export const measure = (handout, page = 0) => sizeOf((handout.pages[page] ?? handout.pages[0]).front);

const found = new WeakMap();
/** What finding looks at: its name, where it's from and what it says. */
export function searchText(handout, title) {
  let s = found.get(handout);
  if (s === undefined) { s = foldText(`${title} ${handout.from} ${plainOf(handout, words.def)}`); found.set(handout, s); }
  return s;
}

/** Is there a fight on here? Then nothing of ours covers the map. */
export const inFight = () => !!game.combat?.started;
