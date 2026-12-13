/**
 * Drawing a badge model: the tag that rides the targeting line, the plate that
 * opens beside it, the inline readout on a sheet button and the mark on a
 * landed die.
 *
 * Pure: no `game`, no `canvas`. Markup is built as strings (escaped) and
 * updated in place with plain DOM calls, so the preview page drives the very
 * same code the line, the sheet, the roll dialog and the save prompt do. A
 * preview built on a second copy flatters whichever copy was touched last.
 *
 * Text arrives through `t(key)`, an i18n function the caller supplies. Keys
 * are passed through it; anything that is not a key (a weapon name) comes back
 * from Foundry's localize unchanged.
 *
 * ## The die, in numerical order
 *
 * Twenty bars, one per d20 face, and a bar's HEIGHT is the degree that face
 * lands on: a critical stands tallest, a success below it, a failure low and a
 * critical failure a stub. Colour says the same thing again (amber, paper,
 * steel, red), so the strip reads without hue, on a stream's compressed video
 * and to a colour-blind player alike. A face whose degree is still uncertain
 * is drawn solid to the lower degree and hatched up to the higher; with
 * nothing known the strip stays hidden until evidence arrives.
 *
 * ## The beats
 *
 * `updateBadge` diffs the previous model against the next one instead of
 * re-rendering, because the two things worth watching are changes:
 *
 *   • NARROW: faces that were uncertain become certain. They resolve one at a
 *     time, staggered outward from the boundary that moved, and the headline
 *     counts from the old range to the new.
 *   • COLLAPSE: the range closes to exact. The plate's rule draws across in
 *     amber once.
 *
 * Every duration is a token in CSS; the stagger is TIMING.pipStagger scaled by
 * the motion scale, set as a custom property per bar.
 */

import { SUCCESS } from "../../core/pf2e-odds.mjs";
import { escapeHTML } from "../../core/util.mjs";
import { DEGREE_STAMP, TIMING } from "./constants.mjs";

const PIP_COUNT = 20;
const DEGREE = ["cf", "f", "s", "c"];

const ident = (k) => k;

/** "60%", "55–70%" → the number part and the unit, for split typography. */
function headlineParts(text) {
  if (!text) return null;
  const m = String(text).match(/^(\d+)(?:–(\d+))?%$/);
  if (!m) return { a: text, b: null };
  return { a: m[1], b: m[2] ?? null };
}

export function headlineHTML(model) {
  if (!model || model.state === "unknown") return `<span class="glod-pct glod-pct--unknown">?</span>`;
  const p = headlineParts(model.headline);
  if (!p) return `<span class="glod-pct glod-pct--unknown">?</span>`;
  return p.b == null
    ? `<span class="glod-pct"><span class="glod-pct-n">${escapeHTML(p.a)}</span><small>%</small></span>`
    : `<span class="glod-pct"><span class="glod-pct-n">${escapeHTML(p.a)}</span><small class="glod-pct-to${p.b.length > 2 ? " glod-pct-wide" : ""}">–</small><span class="glod-pct-n">${escapeHTML(p.b)}</span><small>%</small></span>`;
}

/** One bar's attributes: a certain degree, or the two it could still be. */
function pipAttrs(face, unknown) {
  if (unknown) return `data-u="x"`;
  if (face.certain) return `data-d="${DEGREE[face.lo]}"`;
  const lo = DEGREE[face.lo];
  const hi = DEGREE[face.hi];
  return `data-u="${lo}-${hi}" style="--glod-lo:var(--glod-${lo});--glod-hi:var(--glod-${hi});--glod-lo-h:var(--glod-h-${lo});--glod-hi-h:var(--glod-h-${hi})"`;
}

// Fixed positions 1–20. A result raises its own bar with no reflow.
export function stripHTML(model) {
  const unknown = !model || model.state === "unknown";
  const faces = model?.odds?.faces ?? [];
  const pips = [];
  for (let i = 0; i < PIP_COUNT; i++) {
    const f = faces[i] ?? { lo: 0, hi: 3, certain: false };
    const n = i + 1;
    pips.push(`<span class="glod-stop"><i class="glod-pip" data-face="${n}" ${pipAttrs(f, unknown)}></i></span>`);
  }
  return `<span class="glod-strip" aria-hidden="true">${pips.join("")}</span>`;
}

function chipText(chip, t) {
  const label = t(chip.label);
  if (chip.key === "flat") return { label, value: `${t("GLOD.word.dc")} ${chip.flatDc} · ${Math.round((chip.chance ?? 0) * 100)}%` };
  if (chip.key === "fixed") return { label, value: String(chip.value) };
  if (chip.value == null) return { label, value: "" };
  return { label, value: chip.value > 0 ? `+${chip.value}` : `−${Math.abs(chip.value)}` };
}

export function chipsHTML(model, t = ident) {
  const chips = model?.chips ?? [];
  if (!chips.length) return "";
  return `<div class="glod-chips">${chips
    .map((c) => {
      const { label, value } = chipText(c, t);
      return `<span class="glod-chip" data-tone="${escapeHTML(c.tone)}">${escapeHTML(label)}${value ? `<b>${escapeHTML(value)}</b>` : ""}</span>`;
    })
    .join("")}</div>`;
}

/** The word for what the headline is the chance of. */
export function chanceWord(model) {
  if (model?.invert) return "GLOD.word.theyFail";
  return model?.stamps === "check" ? "GLOD.word.success" : "GLOD.word.hit";
}

/** Show a face interval only when it entirely explains the answer. A
 * further flat check, a fixed face, a range or an adjustment that leaves a
 * hole in the interval would make a single threshold misleading. */
function winningFaces(model) {
  const odds = model.odds;
  if (model.state !== "exact" || odds?.faces?.length !== PIP_COUNT || odds.flat || typeof odds.rollTwice === "object") return "";
  const hits = odds.faces.filter((f) => model.invert ? f.hi < SUCCESS : f.lo >= SUCCESS);
  const first = hits[0]?.face, last = hits.at(-1)?.face;
  if (!first || last - first + 1 !== hits.length) return "";
  const faces = first === last ? String(first) : `${first}–${last}`;
  const short = first === last ? first : last === 20 ? `${first}+` : first === 1 ? `≤${last}` : faces;
  return { faces, short };
}

function thresholdHTML(model) {
  const range = winningFaces(model);
  if (!range) return "";
  return `<span class="glod-needed" title="${range.faces}"><svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M8 1L14 4.5V11.5L8 15L2 11.5V4.5ZM2 4.5L14 4.5L8 15ZM2 11.5L8 1L14 11.5Z"/></svg>${range.short}</span>`;
}

const AIM = '<circle r="7"/><path d="M0-10V-5M0 5V10M-10 0H-5M5 0H10"/><circle r="2" fill="currentColor"/>';
const SAVE = '<path d="M0-9L8-6V-1Q8 5 0 9Q-8 5 -8-1V-6Z"/>';
const CRIT = '<svg viewBox="-10 -10 20 20" aria-hidden="true"><path fill="currentColor" d="M0-10L2-3L7-7L3-2L10 0L3 2L7 7L2 3L0 10L-2 3L-7 7L-3 2L-10 0L-3-2L-7-7L-2-3Z"/></svg>';

function checkIcon(model) {
  const sign = model.invert ? "M-3-2L0 2L3-2" : "M-4-1L-1 2L4-3";
  const glyph = model.stamps === "check" ? SAVE + `<path d="${sign}"/>` : AIM;
  return `<svg class="glod-aim" viewBox="-11 -11 22 22" aria-hidden="true">${glyph}</svg>`;
}

const critWord = (m, t) => t(m.invert ? "GLOD.word.critFail" : "GLOD.word.crit");
const unseen = (m, t) => t(m.side === "mod" ? "GLOD.unseen.attack" : "GLOD.unseen.defence");

/** The defence being rolled against: its label over its value, at the plate's right. */
function dcHTML(model, t) {
  if (!model?.dcText || model.state === "unknown") return "";
  return `<span class="glod-dc"><small>${escapeHTML(t(model.dcLabel ?? "GLOD.word.dc"))}</small><b>${escapeHTML(model.dcText)}</b></span>`;
}

/** Single readout shared by the map and roll dialog. Only computed, visible
 * information can reach either the icons or their accessible equivalents. */
function rowHTML(model, t, target) {
  const known = model.state !== "unknown";
  const word = known ? t(chanceWord(model)) : unseen(model, t);
  const crit = known && model.crit
    ? `<span class="glod-critical" title="${escapeHTML(critWord(model, t))}">${CRIT}${escapeHTML(model.crit)}</span>` : "";
  return checkIcon(model) + headlineHTML(model)
    + `<span class="glod-word">${escapeHTML(word)}</span>`
    + `<span class="glod-detail">${crit}${thresholdHTML(model)}</span>`
    + (target ? `<span class="glod-against">${escapeHTML(target)}</span>` : "");
}

function gmHTML(model, t) {
  const gm = model?.gm;
  if (!gm) return "";
  const truth = gm.truth ? `${Math.round(gm.truth.lo * 100)}%` : "—";
  const theirs = !gm.players ? "?" : gm.playersExact ? t("GLOD.gm.exact") : `${Math.round(gm.players.lo * 100)}–${Math.round(gm.players.hi * 100)}%`;
  const flags = [gm.lie ? t("GLOD.gm.lie") : null, gm.contradiction ? t("GLOD.gm.reset") : null].filter(Boolean);
  return `<div class="glod-gm"><span>${escapeHTML(t("GLOD.gm.true"))} <b>${escapeHTML(truth)}</b></span><span>${escapeHTML(t("GLOD.gm.players"))} <b>${escapeHTML(theirs)}</b></span>${flags
    .map((f) => `<span class="glod-gm-flag">${escapeHTML(f)}</span>`)
    .join("")}</div>`;
}

/** The plate's heading: the action, its attack ordinal, and who it is against. */
function headHTML(model, t, target) {
  const sub = model.sub ? `<span class="glod-ord">${escapeHTML(t(model.sub))}</span>` : "";
  const against = target ? `<span class="glod-target"><i>${escapeHTML(t("GLOD.word.vs"))}</i> ${escapeHTML(target)}</span>` : "";
  return `<div class="glod-head"><span class="glod-title">${escapeHTML(t(model.label))}</span>${sub}${against}</div>`;
}

/** The explanation is strictly optional and never duplicates the headline. */
function breakdownHTML(model, t, target, gm) {
  const crit = model.crit ? `<span class="glod-crit-label">${CRIT}${escapeHTML(critWord(model, t))} ${escapeHTML(model.crit)}</span>` : "";
  const stats = crit + dcHTML(model, t);
  return headHTML(model, t, target)
    + (stats ? `<div class="glod-stats">${stats}</div>` : "")
    + chipsHTML(model, t) + (gm ? gmHTML(model, t) : "");
}

function accessibleLabel(model, t, target) {
  const chance = model.state === "unknown" ? unseen(model, t) : `${t(chanceWord(model))} ${model.headline}`;
  const crit = model.crit ? `${critWord(model, t)} ${model.crit}` : "";
  const range = winningFaces(model);
  const die = range ? `${t("GLOD.word.faces")} ${range.faces}` : "";
  return [model.label && t(model.label), model.sub && t(model.sub), target, chance, crit, die, t("GLOD.word.details")].filter(Boolean).join(", ");
}

/** A single native disclosure. On the canvas the summary follows the arc
 * and its optional explanation is placed independently around obstacles. */
export function badgeHTML(model, { t = ident, target = "", gm = true } = {}) {
  if (!model) return "";
  if (model.state === "oor") {
    return `<div class="glod-badge gl-type" data-state="oor"><div class="glod-tag glod-oor">${escapeHTML(target || t(model.label))} · ${escapeHTML(t("GLOD.outOfRange"))}</div></div>`;
  }
  return `<details class="glod-badge gl-type" data-state="${model.state}" data-stamps="${model.stamps}" data-invert="${!!model.invert}">`
    + `<summary class="glod-tag" aria-label="${escapeHTML(accessibleLabel(model,t,target))}">`
    + `<span class="glod-row">${rowHTML(model,t,target)}</span>`
    + `<span class="glod-stamp" aria-live="polite"></span>${stripHTML(model)}</summary>`
    + `<div class="glod-more">${breakdownHTML(model,t,target,gm)}</div></details>`;
}

/** A sheet button's inline readout: the number and a bar under it. */
export function inlineHTML(model) {
  if (!model || model.state === "oor") return "";
  const lo = model.odds?.headline?.lo ?? 0;
  const hi = model.odds?.headline?.hi ?? 0;
  const text = model.state === "unknown" ? "?" : model.headline;
  return `<span class="glod-inline gl-type" data-state="${model.state}" style="--glod-lo-p:${Math.round(lo * 100)}%;--glod-hi-p:${Math.round(hi * 100)}%"><span class="glod-inline-n">${escapeHTML(text)}</span><span class="glod-inline-bar"></span></span>`;
}

/**
 * The mark drawn over a landed Dice So Nice d20. Positioned by the caller
 * through --glod-die-x/-y/-r; this is only the mark.
 * @param {{degree: number, stamps?: "attack"|"check"}} landing
 */
export function diceHTML(landing, { t = ident } = {}) {
  if (!landing || !Number.isInteger(landing.degree)) return "";
  const word = (DEGREE_STAMP[landing.stamps] ?? DEGREE_STAMP.attack)[landing.degree];
  const d = DEGREE[landing.degree];
  const face = landing.face;
  const tooth = Number.isInteger(face) && face >= 1 && face <= 20
    ? `<path class="glod-dice-tooth" transform="translate(${((face - 10.5) * 4.4).toFixed(1)} 0)" d="M-4 49L0 41L4 49Z"/>` : "";
  return `<div class="glod-dice-mark" data-d="${d}"><svg class="glod-dice-ring" viewBox="-56 -56 112 112" aria-hidden="true" focusable="false">`
    + '<g class="glod-dice-iris"><path class="glod-dice-seat" d="M-42 -13A44 44 0 0 0 -31 31M42 -13A44 44 0 0 1 31 31"/>'
    + '<path class="glod-dice-notches" d="M-46 -17A49 49 0 0 0 -36 33M46 -17A49 49 0 0 1 36 33" stroke-dasharray="1 3"/>'
    + '<path class="glod-dice-seal" d="M-44 -5L-39 0L-44 5L-49 0ZM44 -5L39 0L44 5L49 0Z"/></g>'
    + '<path class="glod-dice-scale" d="M-44 37H44" pathLength="20" stroke-dasharray=".73 .27" stroke-dashoffset="-.135"/>'
    + tooth
    + `</svg><span class="glod-dice-stamp">${escapeHTML(t(word))}</span></div>`;
}

/* ── in-place updates and the two beats ──────────────────────────────────── */

const pipKey = (p) => p.getAttribute("data-d") ?? `u:${p.getAttribute("data-u")}`;

/** Whether two models would draw the same plate: the redraw on a refresh that changed nothing is skipped. */
export function sameModel(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

/**
 * Update a mounted `.glod-badge` to a new model, playing the narrowing beat
 * where bars resolve. Falls back to a re-render when the badge's shape changed.
 *
 * @param {HTMLElement} el     the `.glod-badge`
 * @param {object} prev        the model it was drawn from
 * @param {object} next
 * @param {{t?: Function, target?: string, motion?: number, gm?: boolean}} [opts]
 */
export function updateBadge(el, prev, next, opts = {}) {
  const t = opts.t ?? ident;
  if (!el || !next || !prev || prev.state === "oor" || next.state === "oor") {
    if (el) el.outerHTML = badgeHTML(next, opts);
    return "replaced";
  }
  const scale = Number.isFinite(opts.motion) ? opts.motion : 1;
  el.dataset.state = next.state;
  el.dataset.stamps = next.stamps;
  el.dataset.invert = String(!!next.invert);
  const target = opts.target ?? "";
  el.querySelector(".glod-tag")?.setAttribute("aria-label", accessibleLabel(next, t, target));

  // Headline: count from the old numbers to the new.
  const row = el.querySelector(".glod-row");
  if (row) {
    const fromNums = [...row.querySelectorAll(".glod-pct-n")].map((n) => Number(n.textContent));
    row.innerHTML = rowHTML(next, t, target);
    const to = [...row.querySelectorAll(".glod-pct-n")];
    if (scale > 0 && fromNums.length && to.length) countUp(to, fromNums, TIMING.count * scale);
  }

  // Bars: diff and stagger the ones that changed outward from the moved edge.
  const nextHtml = document.createElement("div");
  nextHtml.innerHTML = stripHTML(next);
  const fresh = [...nextHtml.querySelectorAll(".glod-pip")];
  const pips = [...el.querySelectorAll(".glod-strip .glod-pip")];
  const moved = [];
  pips.forEach((p, i) => {
    if (fresh[i] && pipKey(p) !== pipKey(fresh[i])) moved.push(i);
  });
  if (moved.length) {
    const centre = moved.reduce((a, b) => a + b, 0) / moved.length;
    const order = [...moved].sort((a, b) => Math.abs(a - centre) - Math.abs(b - centre));
    // Batch the restart. Reading layout inside the writes would force up
    // to twenty synchronous layouts per plate as an unseen defence opens.
    for (const i of order) pips[i].classList.remove("is-resolving");
    if (scale > 0) void el.offsetWidth;
    order.forEach((i, rank) => {
      const p = pips[i];
      const f = fresh[i];
      for (const a of ["data-d", "data-u", "style"]) {
        if (f.hasAttribute(a)) p.setAttribute(a, f.getAttribute(a));
        else p.removeAttribute(a);
      }
      if (scale > 0) {
        p.style.setProperty("--glod-delay", `${Math.round(rank * TIMING.pipStagger * scale)}ms`);
        p.classList.add("is-resolving");
      }
    });
  }
  if (next.state === "exact" && prev.state !== "exact" && scale > 0) {
    el.classList.remove("is-collapsing");
    void el.offsetWidth;
    el.classList.add("is-collapsing");
  }

  // Keep the user's open state and keyboard focus through live adjustments.
  const more = el.querySelector(".glod-more");
  if (more) more.innerHTML = breakdownHTML(next, t, target, opts.gm !== false);
  return moved.length ? "narrowed" : "updated";
}

function countUp(nodes, from, ms) {
  const to = nodes.map((n) => Number(n.textContent));
  const starts = nodes.map((_, i) => (Number.isFinite(from[i]) ? from[i] : from[0] ?? to[i]));
  if (starts.every((s, i) => s === to[i])) return;
  const t0 = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - t0) / ms);
    const e = 1 - Math.pow(1 - k, 3);
    nodes.forEach((n, i) => {
      if (!n.isConnected) return;
      n.textContent = String(Math.round(starts[i] + (to[i] - starts[i]) * e));
    });
    if (k < 1 && nodes[0]?.isConnected) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/**
 * The landing beat: the face that came up lifts from the scale, and the
 * plate shows the degree stamp for TIMING.stampHold.
 */
export function playLanding(el, { face, degree, stamps = "attack", t = ident, motion = 1 }) {
  if (!el) return;
  clearTimeout(el._glodStamp);
  el.querySelector(".glod-pip.is-landed")?.classList.remove("is-landed");
  el.classList.remove("is-stamped");
  const pip = el.querySelector(`.glod-strip .glod-pip[data-face="${face}"]`);
  const stamp = el.querySelector(".glod-stamp");
  pip?.classList.remove("is-resolving");
  if (motion > 0) void el.offsetWidth;
  pip?.classList.add("is-landed");
  if (stamp) { stamp.textContent = ""; delete stamp.dataset.d; }
  if (stamp && Number.isInteger(degree)) {
    const keys = DEGREE_STAMP[stamps] ?? DEGREE_STAMP.attack;
    stamp.textContent = t(keys[degree]);
    stamp.dataset.d = DEGREE[degree];
    el.classList.add("is-stamped");
  }
  el._glodStamp = setTimeout(() => {
    el.classList.remove("is-stamped");
    pip?.classList.remove("is-landed");
    if (stamp) { stamp.textContent = ""; delete stamp.dataset.d; }
  }, Math.max(400, TIMING.stampHold * (motion || 1)));
}
