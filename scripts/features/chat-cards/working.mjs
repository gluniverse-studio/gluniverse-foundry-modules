/**
 * Chat Cards — how a roll was made: its traits, its modifiers, a damage roll's parts, and which
 * modifiers decided its Degree. Pure: no `game`, no DOM, no Foundry; importable under plain Node.
 *
 * Everything is read off what PF2e stored when the roll was made, never off the live actor or
 * item, so a card says what was true at the time:
 *   traits     the `.tags` PF2e wrote into the roll's flavor (a check, a damage roll) or into an
 *              item card's header (a cast, an action, an item): its labels, its tooltip keys, its
 *              divider between the action's traits and the item's
 *   modifiers  `flags.pf2e.modifiers`, the roller's side
 *   DC side    the suite's `cc.dc` flag (core/pf2e-message-flags.mjs, ADR 0026): the opposed
 *              statistic's modifiers, which PF2e does not store
 *   parts      a DamageRoll's `options.damage.damage`: base dice per type, extra dice, flat modifiers
 *
 * A Decisive Modifier (GLOSSARY.md) is a circumstance, status or untyped modifier on either side
 * (never PF2e's NPC lump, the untyped "Modifier" with slug `base`, which is the creature's whole number,
 * nor pf2e-flatten's untyped "Flattened Level Proficiency", which is its level taken off every number)
 * that, taken away on its own, would have given the check a different Degree. Taken away means
 * re-stacked the way PF2e stacks (the highest bonus and the lowest penalty of each type; untyped
 * modifiers all add), because removing a status +2 can bring back a status +1 PF2e had set aside.
 * The test runs the same chain the roll did (the bands, the natural's step, then PF2e's stored
 * adjustments, Evasion's included), and a modifier is decisive only where the final Degree moves.
 * The line words it in bands, before the natural and the adjustment, which say their own lines.
 */

import { baseDegree, degreeOf } from "../../core/pf2e-degree.mjs";
import { DEGREE_ORDER, DEGREES } from "./constants.mjs";
import { MODIFIER_LABEL as FLATTEN_LABEL, MODIFIER_SLUG as FLATTEN_SLUG } from "../pf2e-flatten/constants.js";

/** Modifier types that can decide a roll. A creature's ability, proficiency and item are its standing numbers. */
export const SITUATIONAL = Object.freeze(new Set(["circumstance", "status", "untyped"]));

/**
 * Untyped modifiers that are a creature's standing number, never a situation: PF2e's NPC lump
 * (slug `base`) and pf2e-flatten's level offset (Proficiency without Level), which sits on every
 * check and DC of a flattened creature and would otherwise read as the modifier that moved the Degree.
 */
export const standing = (m) => m.slug === "base" || m.slug === FLATTEN_SLUG || m.label === FLATTEN_LABEL;

const RARITY = Object.freeze(new Set(["uncommon", "rare", "unique"]));

const unescape = (s) => String(s ?? "").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
const textOf = (html) => unescape(String(html ?? "").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
const attr = (attrs, name) => {
  const m = new RegExp(`\\b${name}(?:="([^"]*)")?(?=[\\s>/]|$)`).exec(attrs);
  return m ? unescape(m[1] ?? "") : null;
};
const classes = (attrs) => (attr(attrs, "class") ?? "").split(/\s+/).filter(Boolean);
const slugOf = (label) => label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/**
 * The first PF2e trait row in a piece of stored markup: a `div` or `section` carrying `tags` but not
 * `modifiers` (PF2e's working row is `tags modifiers`). In a check's flavor PF2e marks it `tags
 * traits`; in a damage roll's flavor and an item card's header it is plain `tags`.
 * Returns `[{ label, slug, tip, rarity }]` with `{ sep: true }` where PF2e drew its divider.
 */
export function traitsIn(html) {
  const s = String(html ?? "");
  for (const m of s.matchAll(/<(div|section)\b([^>]*)>/g)) {
    const cls = classes(m[2]);
    if (!cls.includes("tags") || cls.includes("modifiers")) continue;
    const end = s.indexOf(`</${m[1]}>`, m.index + m[0].length);
    const inner = s.slice(m.index + m[0].length, end < 0 ? undefined : end);
    const out = [];
    for (const n of inner.matchAll(/<hr\b[^>]*>|<span\b([^>]*)>([\s\S]*?)<\/span>/g)) {
      if (n[0].startsWith("<hr")) { if (out.length && !out.at(-1).sep) out.push({ sep: true }); continue; }
      if (!classes(n[1]).includes("tag")) continue;
      const label = textOf(n[2]);
      if (!label) continue;
      const slug = attr(n[1], "data-slug") || attr(n[1], "data-trait") || slugOf(label);
      out.push({ label, slug, tip: attr(n[1], "data-tooltip") || null, rarity: RARITY.has(slug) ? slug : null });
    }
    while (out.length && out.at(-1).sep) out.pop();
    // an empty row (an action with no traits) is no row: look no further, the next `tags` is not traits
    return out;
  }
  return [];
}

/** One stored modifier, normalised: counted (`on`) or set aside (`off`: a toggle left off, a predicate that failed). */
function modOf(m) {
  if (!m || typeof m !== "object") return null;
  const value = Number(m.modifier ?? m.value);
  const label = String(m.label ?? m.slug ?? "").trim();
  if (!label || !Number.isFinite(value)) return null;
  return {
    label,
    slug: String(m.slug ?? ""),
    value,
    type: typeof m.type === "string" && m.type ? m.type : "untyped",
    on: m.enabled !== false && m.ignored !== true,
    // PF2e sets `ignored` from the predicate and from the dialog's toggle; `enabled` from stacking
    ignored: m.ignored === true
  };
}

/** PF2e's stored modifiers: the ones that counted, then the ones set aside. */
export function modifiersOf(list) {
  const mods = (Array.isArray(list) ? list : []).map(modOf).filter(Boolean);
  return [...mods.filter((m) => m.on), ...mods.filter((m) => !m.on)];
}

/** What a list of modifiers adds up to under PF2e's stacking: per type the highest bonus and the lowest penalty; untyped all add. */
export function stackSum(list) {
  let untyped = 0;
  const best = {};
  const worst = {};
  for (const m of list) {
    if (!Number.isFinite(m?.value)) continue;
    const type = m.type || "untyped";
    if (type === "untyped") untyped += m.value;
    else if (m.value >= 0) best[type] = Math.max(best[type] ?? 0, m.value);
    else worst[type] = Math.min(worst[type] ?? 0, m.value);
  }
  return untyped + Object.values(best).reduce((a, b) => a + b, 0) + Object.values(worst).reduce((a, b) => a + b, 0);
}

/** How much taking `mod` out of `list` moves its sum, re-stacked: the candidates are every modifier not ignored. */
function deltaWithout(list, mod) {
  const pool = list.filter((m) => !m.ignored);
  return stackSum(pool.filter((m) => m !== mod)) - stackSum(pool);
}

const DEGREE_KEYS = ["criticalFailure", "failure", "success", "criticalSuccess"];

/**
 * PF2e's degree adjustment (DegreeOfSuccess): `adjustments` is the map a check stores in
 * `context.dosAdjustments` (`{ all | <degree>: { label, amount } }`, amount a degree or a step),
 * applied to a degree 0..3 exactly as PF2e applies it: the first entry that fits, never raising a
 * critical success or lowering a critical failure.
 */
export function adjustedDegree(degree, adjustments) {
  if (!Number.isInteger(degree) || !adjustments || typeof adjustments !== "object") return degree;
  for (const key of ["all", ...DEGREE_KEYS]) {
    const { label, amount } = adjustments[key] ?? {};
    if (!amount || !label) continue;
    if (degree === 3 && amount === 1) continue;
    if (degree === 0 && amount === -1) continue;
    if (key !== "all" && DEGREE_KEYS.indexOf(key) !== degree) continue;
    const to = DEGREE_KEYS.indexOf(amount);
    return to >= 0 ? to : Math.min(3, Math.max(0, degree + Number(amount)));
  }
  return degree;
}

const keyOf = (degree) => (Number.isInteger(degree) ? DEGREE_ORDER[3 - degree] ?? null : null);

/**
 * The Decisive Modifiers of one check, in the order PF2e totals them (the roller's, then the DC's).
 *   roller   modifiersOf(flags.pf2e.modifiers)
 *   dc       modifiersOf(cc.dc mods), or []
 *   total, dcValue   the check's total and its DC, as PF2e stored them
 *   face     PF2e's natural (rolls.mjs readCheck `face`), for the natural's step
 *   adjustments  the check's stored `context.dosAdjustments`, applied to both outcomes
 * Returns `[{ side: "roller" | "dc", label, slug, value, type, from, to, up }]`: `from` the band the
 * check would have landed in without it, `to` the band it landed in (both before the natural's step,
 * which says its own line), `up` whether it helped the roller.
 */
export function decisiveOf({ roller = [], dc = [], total, dcValue, face = null, adjustments = null } = {}) {
  if (!Number.isFinite(total) || !Number.isFinite(dcValue)) return [];
  const nat = Number.isInteger(face) ? face : null;
  const final = (t, d) => adjustedDegree(degreeOf(t, d, nat), adjustments);
  const pre = final(total, dcValue);
  const band = baseDegree(total, dcValue);
  const out = [];
  const test = (side, list) => {
    for (const m of list) {
      // PF2e's NPC lump ("Modifier +7", slug `base`) and pf2e-flatten's level offset are standing numbers, untyped
      if (!m.on || !SITUATIONAL.has(m.type) || standing(m)) continue;
      const delta = deltaWithout(list, m);
      if (!delta) continue;
      const t = side === "roller" ? total + delta : total;
      const d = side === "dc" ? dcValue + delta : dcValue;
      if (final(t, d) === pre) continue;
      const from = keyOf(baseDegree(t, d));
      const to = keyOf(band);
      if (!from || !to || from === to) continue;
      out.push({ side, label: m.label, slug: m.slug, value: m.value, type: m.type, from, to, up: DEGREES[to].rank > DEGREES[from].rank });
    }
  };
  test("roller", roller);
  test("dc", dc);
  return out;
}

/**
 * A DamageRoll's parts as PF2e's damage dialog built them (`options.damage.damage`): the base dice
 * per type, then extra dice and flat modifiers, kept as PF2e's own formula keeps them
 * (createDamageFormula): a part marked `critical: true` (deadly) only on a critical hit, everything
 * else on every hit, and on a miss only splash. Returns
 * `[{ label, formula, value, dtype, category, on }]` (`dtype` the damage type), the ones that counted first.
 */
export function damagePartsOf(rollOptions, { critical = false, degree = null } = {}) {
  const d = rollOptions?.damage?.damage;
  if (!d || typeof d !== "object") return [];
  const splash = (x) => x?.category === "splash" || x?.damageCategory === "splash";
  const fits = (x) => (critical || x?.critical !== true) && (degree !== 1 || splash(x));
  const on = (x) => x?.enabled !== false && x?.ignored !== true;
  const dice = (n, size) => (Number.isInteger(n) && n > 0 && /^d\d+$/.test(String(size)) ? `${n}${size}` : null);
  const out = [];
  for (const b of Array.isArray(d.base) ? d.base : []) {
    const f = dice(b?.diceNumber, b?.dieSize);
    const flat = Number(b?.modifier) || 0;
    if (!f && !flat) continue;
    out.push({ label: null, formula: f ? `${f}${flat ? (flat > 0 ? `+${flat}` : `${flat}`) : ""}` : null, value: f ? null : flat,
      dtype: b?.damageType ?? null, category: b?.category ?? null, on: true });
  }
  for (const x of Array.isArray(d.dice) ? d.dice : []) {
    if (!fits(x)) continue;
    const f = dice(x?.diceNumber, x?.dieSize);
    if (!f) continue;
    out.push({ label: String(x.label ?? x.slug ?? "").trim() || null, formula: f, value: null, dtype: x.damageType ?? null, category: x.category ?? null, on: on(x) });
  }
  for (const x of Array.isArray(d.modifiers) ? d.modifiers : []) {
    if (!fits(x)) continue;
    const v = Number(x?.modifier);
    if (!Number.isFinite(v) || !v) continue;
    out.push({ label: String(x.label ?? x.slug ?? "").trim() || null, slug: String(x.slug ?? ""), formula: null, value: v, dtype: x.damageType ?? null, category: x.damageCategory ?? null, on: on(x) });
  }
  return [...out.filter((p) => p.on), ...out.filter((p) => !p.on)];
}

/** What the working draws: only what counted. What PF2e set aside stays in the full list, for the Decisive Modifiers' re-stacking. */
export const countedOnly = (list) => list.filter((x) => x.on);

/** Worth a line of its own: more than one part that counted. A lone "Modifier +7" is the number beside the die. */
export const worthBreaking = (list) => countedOnly(list).length > 1;

/**
 * A PF2e reroll (a Hero Point, a fortune effect's reroll): PF2e deletes the message and posts one
 * whose content holds both rolls, the one it set aside marked `reroll-discard`, and whose flavor
 * carries an indicator naming why it rerolled. The stored roll is the kept one; this is the other.
 * Returns `{ other, label }` (the set-aside total, PF2e's words for the reroll) or null.
 */
export function rerollOf(message) {
  if (!message?.flags?.pf2e?.context?.isReroll) return null;
  const html = String(message.content ?? "");
  const at = html.search(/<div\b[^>]*class="[^"]*\breroll-discard\b/);
  if (at < 0) return null;
  const end = html.search(/<div\b[^>]*class="[^"]*\breroll-second\b/);
  const block = end > at ? html.slice(at, end) : html.slice(at);
  const other = Number(textOf(/<h4\b[^>]*class="[^"]*\bdice-total\b[^"]*"[^>]*>([\s\S]*?)<\/h4>/.exec(block)?.[1]));
  const tip = /<i\b[^>]*class="[^"]*\breroll-indicator\b[^"]*"[^>]*>/.exec(String(message.flavor ?? ""))?.[0];
  const label = tip ? attr(tip.slice(2), "data-tooltip") : null;
  return { other: Number.isFinite(other) ? other : null, label: label || null };
}

/** The substitution a check was rolled with (Assurance's fixed 10), by PF2e's label, or null. */
export function substitutionOf(context) {
  const list = Array.isArray(context?.substitutions) ? context.substitutions : [];
  const s = list.find((x) => x?.selected);
  return s ? { label: String(s.label ?? s.slug ?? "").trim() || null, value: Number.isFinite(Number(s.value)) ? Number(s.value) : null } : null;
}

/** Fortune or misfortune: how PF2e rolled the d20 twice ("keep-higher" | "keep-lower"), or null. */
export const rollTwiceOf = (context) => (context?.rollTwice === "keep-higher" || context?.rollTwice === "keep-lower" ? context.rollTwice : null);
