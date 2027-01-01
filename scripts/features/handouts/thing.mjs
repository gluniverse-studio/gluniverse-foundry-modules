/**
 * Handouts: a side as something you can look at (DOM; no Foundry needed, the preview uses it too).
 *
 * `sideEl(side, { def, sample, edit, pictures })` builds the side at its own measure (`sizeOf`);
 * `scaled(el, w)` fits that into any width with a transform, so everything in it keeps its
 * proportions on a Desk, in the hand and in the gallery.
 *
 * Words are only ever set as text. Nothing a player or a GM typed becomes markup.
 */

import { familyOf, sizeOf, slotsOf, templateOf, variantOf } from "./templates.mjs";

/** Found from this file, so it also works behind a route prefix and in the preview. */
const ASSETS = new URL("../../../assets/handouts", import.meta.url).href;
const el = (tag, cls, ...kids) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  for (const k of kids) if (k) n.append(k);
  return n;
};

/* ── typed marks ───────────────────────────────────────────────────────── */

const MARKUP = /\*\*([\s\S]+?)\*\*|__([\s\S]+?)__|~~([\s\S]+?)~~|\|\|([\s\S]+?)\|\||\*([^*\n]+?)\*|(\u2588[\u2588 ]*\u2588|\u2588)/g;
const TAG = ["b", "u", "s", "bar", "i", "bar"];

/** `**bold**`, `*slanted*`, `__underlined__`, `~~struck~~`, `||blacked out||`, as nodes. */
export function inked(text) {
  const out = document.createDocumentFragment();
  let at = 0;
  for (const m of String(text).matchAll(MARKUP)) {
    if (m.index > at) out.append(text.slice(at, m.index));
    const i = [1, 2, 3, 4, 5, 6].find((k) => m[k] !== undefined) - 1;
    if (TAG[i] === "bar") {
      const bar = el("span", "glho-bar");
      bar.textContent = m[i + 1].replace(/[^\s]/g, "\u2588");
      out.append(bar);
    } else { const n = el(TAG[i]); n.append(inked(m[i + 1])); out.append(n); }
    at = m.index + m[0].length;
  }
  if (at < text.length) out.append(text.slice(at));
  return out;
}

/** Latin letters cut as runes (the elder row), for a face that has nothing else. */
const RUNES = { a: "ᚨ", b: "ᛒ", c: "ᚲ", d: "ᛞ", e: "ᛖ", f: "ᚠ", g: "ᚷ", h: "ᚺ", i: "ᛁ", j: "ᛃ", k: "ᚲ", l: "ᛚ", m: "ᛗ", n: "ᚾ", o: "ᛟ", p: "ᛈ", q: "ᚲ", r: "ᚱ", s: "ᛊ", t: "ᛏ", u: "ᚢ", v: "ᚹ", w: "ᚹ", x: "ᚲᛊ", y: "ᛇ", z: "ᛉ", "ng": "ᛜ", "th": "ᚦ" };
export const runic = (s) => String(s).toLowerCase().replace(/th|ng|[a-z]/g, (c) => RUNES[c]).replace(/[.,;:!?]/g, "᛫");

function fill(node, kind, value) {
  if (node.dataset.runes) value = runic(value);
  node.replaceChildren();
  if (kind !== "rows") { node.append(inked(value)); return; }
  for (const row of value.split("\n")) {
    const at = row.indexOf("|");
    const bar = row.startsWith("||") || row[at + 1] === "|" ? -1 : at;
    if (bar < 0) { node.append(el("div", "glho-row is-one", inked(row || "\u00a0"))); continue; }
    node.append(el("div", "glho-row", el("span", "", inked(row.slice(0, bar).trim())), el("i", "glho-dots"), el("span", "", inked(row.slice(bar + 1).trim()))));
  }
}

/* ── pictures ──────────────────────────────────────────────────────────── */

/** Where a picture that comes with the suite is. Posters are `@name`. */
export const ownPicture = (name) => `${ASSETS}/pics/${name.replace("@", "poster-")}.webp`;

function picture(side, slot, template, pictures, sample) {
  const given = side.pic ?? null;
  const fallback = template.slots[slot].also?.[variantOf(template, side.v)] ?? template.slots[slot].fallback;
  const pic = given ?? (sample && fallback ? { own: fallback, x: 0.5, y: 0.3, z: 1 } : null);
  const box = el("div", `glho-p glho-p-${slot}`);
  box.dataset.pic = slot;
  if (!pic) { box.classList.add("is-empty"); return box; }
  const img = el("img");
  img.alt = ""; img.draggable = false; img.decoding = "async";
  img.style.objectPosition = `${(pic.x ?? 0.5) * 100}% ${(pic.y ?? 0.5) * 100}%`;
  if (pic.z > 1) { img.style.scale = pic.z; img.style.transformOrigin = img.style.objectPosition; }
  box.append(img);
  if (pic.own) { box.classList.add(pic.own[0] === "@" ? "is-poster" : `is-own-${pic.own}`); img.src = ownPicture(pic.own); }
  else {
    const url = pictures?.now(pic.file);
    if (url) img.src = url;
    else if (pictures) {
      box.classList.add("is-waiting");
      pictures.get(pic.file).then((u) => { img.src = u; box.classList.remove("is-waiting"); }, () => { box.classList.remove("is-waiting"); box.classList.add("is-missing"); });
    } else box.classList.add("is-missing");
  }
  return box;
}

/** Places the heading face sets, and how much larger than others a small-bodied face is set. */
const HEADS = new Set(["title", "head", "name", "reward", "tab"]);
const FACE_SIZE = { hand: 1.22, scrawl: 1.5, terminal: 1.25, black: 1.08 };

/* ── a side ────────────────────────────────────────────────────────────── */

/**
 * @param side       a cleaned side (model.mjs)
 * @param o.def      (templateId, slot) → the words the template prints there
 * @param o.sample   (templateId, slot, variant) → words for the gallery, where nothing was typed
 * @param o.hint     (templateId, slot) → what goes here, drawn faint on an empty place while editing
 * @param o.label    (key) → a printed form label
 * @param o.edit     draw empty places
 * @param o.pictures the picture store: { now(file), get(file) }
 */
export function sideEl(side, o = {}) {
  const t = templateOf(side.t);
  const v = variantOf(t, side.v);
  const size = sizeOf(side);
  const root = el("div", `glho-side glho-t-${t.id} glho-v-${v}`);
  root.style.width = `${size.w}px`;
  root.style.height = `${size.h}px`;
  root.style.setProperty("--w", size.w);
  if (side.wear) root.dataset.wear = side.wear;
  const fh = familyOf(side.fh), fb = familyOf(side.fb);
  if (fh) root.style.setProperty("--fh", fh);
  if (fb) root.style.setProperty("--fb", fb);
  const fetched = [side.fh, side.fb].filter((f) => f?.startsWith("w:")).map((f) => f.slice(2));
  if (fetched.length) root.dataset.faces = fetched.join("|");
  const mark = side.mark ?? t.mark;
  if (mark && mark !== "none") root.style.setProperty("--mark", `url("${ASSETS}/mark/${mark}.webp")`);
  else root.classList.add("no-mark");

  const has = new Set(slotsOf(t, v));
  const ui = {
    x: (cls, ...kids) => el("div", cls.split(" ").map((c) => `glho-${c}`).join(" "), ...kids.flat()),
    l: (key) => { const n = el("span", "glho-l"); n.textContent = o.label?.(key) ?? key; return n; },
    mark: (cls) => (mark && mark !== "none" ? el("i", `glho-mark glho-${cls}`) : null),
    obj: (name, cls = "") => el("i", `glho-obj glho-obj-${name}${cls ? ` glho-${cls}` : ""}`),
    p: (slot, cls) => { if (!has.has(slot)) return null; const n = picture(side, slot, t, o.pictures, !!o.sample); n.classList.add(`glho-${cls}`); return n.classList.contains("is-empty") && !o.edit ? null : n; },
    s: (slot, cls) => {
      if (!has.has(slot)) return null;
      const def = t.slots[slot];
      const typed = side.f[slot];
      const value = typed ?? (o.sample ? o.sample(t.id, slot, v) : "") ?? "";
      const words = value || (typed === undefined ? o.def?.(t.id, slot) ?? "" : "");
      if (!words && !o.edit) return null;
      const n = el("div", `glho-s ${cls.split(" ").map((c) => `glho-${c}`).join(" ")}`);
      n.dataset.slot = slot; n.dataset.kind = def.kind; n.dir = "auto";
      const heads = HEADS.has(slot);
      const face = heads ? side.fh : side.fb;
      if (face === "runes" || (!face && heads && v === "runes")) n.dataset.runes = "1";
      if (face) n.style.setProperty("--sz", FACE_SIZE[face] ?? 1);
      if (def.fit) { n.dataset.max = def.fit[0]; n.dataset.min = def.fit[1]; n.style.fontSize = `${def.fit[0]}px`; }
      if (words) fill(n, def.kind, words); else n.classList.add("is-blank");
      if (o.edit) n.dataset.hint = o.hint?.(t.id, slot) ?? "";
      return n;
    },
  };
  const sheet = el("div", "glho-sheet");
  const ink = el("div", "glho-ink", ...t.draw(ui).flat().filter(Boolean));
  root.append(sheet, ink);
  return root;
}

/** Write a slot's words as they are read (after editing it in place). */
export function rewrite(node, value) {
  node.classList.toggle("is-blank", !value);
  fill(node, node.dataset.kind, value);
}

/* ── words that fit ────────────────────────────────────────────────────── */

const fitted = new Map();
const FITTED_MAX = 400;

/** How far a face's letters reach outside their line, as a share of their size. */
const reach = new Map();
let pen = null;
function spill(cs) {
  const font = `${cs.fontStyle} ${cs.fontWeight} 100px ${cs.fontFamily}`;
  if (!reach.has(font)) {
    pen ??= document.createElement("canvas").getContext("2d");
    pen.font = font;
    const m = pen.measureText("Ag");
    reach.set(font, (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent) / 100);
  }
  const size = parseFloat(cs.fontSize);
  return Math.max(0, reach.get(font) * size - (parseFloat(cs.lineHeight) || size * 1.2)) / 2;
}

function fitOne(n) {
  const cs = getComputedStyle(n);
  // Small-bodied hands are set larger (`--sz` in the stylesheet, or the face chosen).
  const k = parseFloat(cs.getPropertyValue("--sz")) || 1;
  const max = +n.dataset.max * k, min = +n.dataset.min * k;
  if (!max) return true;
  const line = n.dataset.kind === "line";
  // A face taller than its line reaches out of its box: that is not a line too many.
  const over = () => n.scrollWidth > n.clientWidth + 1 || (!line && n.scrollHeight > n.clientHeight + spill(cs) + 1.5);
  n.style.fontSize = `${max}px`;
  if (!over()) return true;
  let lo = min, hi = max;
  n.style.fontSize = `${min}px`;
  const fits = !over();
  if (fits) {
    for (let i = 0; i < 6; i++) { const m = (lo + hi) / 2; n.style.fontSize = `${m}px`; if (over()) hi = m; else lo = m; }
    n.style.fontSize = `${Math.floor(lo * 10) / 10}px`;
  }
  return fits;
}

/**
 * Make every place's words as large as fits. The root has to be in the document. `key` names what
 * is on it, so a piece seen before is not measured again. Returns the slots whose words are too
 * many even at their smallest.
 */
export function fit(root, key = null) {
  const places = [...root.querySelectorAll(".glho-s[data-max]")];
  const known = key && fitted.get(key);
  if (known && known.length === places.length) { places.forEach((n, i) => { n.style.fontSize = known[i]; }); return []; }
  const over = places.filter((n) => !fitOne(n)).map((n) => n.dataset.slot);
  for (const n of places) n.classList.toggle("is-over", over.includes(n.dataset.slot));
  if (key) {
    if (fitted.size >= FITTED_MAX) fitted.delete(fitted.keys().next().value);
    fitted.set(key, places.map((n) => n.style.fontSize));
  }
  return over;
}

/** Somebody who can fetch a face this browser doesn't have yet (ui/faces.mjs). */
export const wanted = { face: null };

/** The faces a side uses, loaded, so that fitting measures the right letters. Never rejects. */
export async function facesReady(root) {
  const seen = new Set();
  const jobs = [];
  // A family that has to be fetched first: its name is in the style, and nothing knows it yet.
  const more = (root.dataset.faces ?? "").split("|").filter(Boolean).map((f) => wanted.face?.(f)).filter(Boolean);
  if (more.length) await Promise.race([Promise.all(more), new Promise((r) => setTimeout(r, 4000))]);
  for (const n of root.querySelectorAll(".glho-s, .glho-l")) {
    if (!n.textContent) continue;
    const cs = getComputedStyle(n);
    const key = `${cs.fontStyle} ${cs.fontWeight} 16px ${cs.fontFamily}`;
    const thai = /[\u0e00-\u0e7f]/.test(n.textContent);
    if (seen.has(key + thai)) continue;
    seen.add(key + thai);
    jobs.push(document.fonts.load(key, thai ? "กA" : "A").catch(() => null));
  }
  await Promise.race([Promise.all(jobs), new Promise((r) => setTimeout(r, 4000))]);
}

/** Put it in the document, then: load its faces, fit its words, show it. */
export async function settle(root, key = null) {
  await facesReady(root);
  return root.isConnected ? fit(root, key) : [];
}

/** A box `width` wide with the side in it, at that scale. */
export function scaled(side, width, cls = "") {
  const w = parseFloat(side.style.width), h = parseFloat(side.style.height);
  const k = width / w;
  const box = el("div", `glho-scaled ${cls}`.trim(), side);
  box.style.width = `${width}px`;
  box.style.height = `${h * k}px`;
  side.style.transform = `scale(${k})`;
  return box;
}

export const sideKey = (side, extra = "") => JSON.stringify([side.t, side.v, side.f, side.fh, side.fb, side.mark, !!side.pic, extra]);
