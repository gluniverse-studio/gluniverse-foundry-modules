/**
 * Flatfinder — Treat Wounds and Battle Medicine, as pure functions.
 *
 * Flatfinder v2.2 ("Treat Wounds", "Feat Replacements") turns Treat Wounds
 * into a Medicine competence check: no DC, and the competence band the total
 * lands in (rules.mjs `competence()`, a natural 1 or 20 shifting it one step)
 * decides what the patient gets. From a Solid result up that is the healer's
 * Base Healing, set by the healer's proficiency rank in the skill rolled and
 * the HEALER's level (never the patient's). Battle Medicine rolls "the same
 * DC as Treat Wounds" in PF2e, so under Flatfinder it reads the same table.
 *
 * Nothing here reads the world: the glue (treat-wounds.mjs) and the PF2e HUD
 * hand in ranks, levels and modifiers, and tools/flatfinder-check.mjs holds
 * every row to the v2.2 tables.
 */

import { COMPETENCE_BANDS } from "./constants.js";
import { competence } from "./rules.mjs";

const isNum = (n) => typeof n === "number" && Number.isFinite(n);
const int = (v, d = 0) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) ? n : d; };

/** The roll option every Flatfinder Treat Wounds carries, and Risky Surgery's table. */
export const FF_TREAT_OPTION = "flatfinder:treat-wounds";
export const FF_RISKY_OPTION = "flatfinder:risky-surgery";

/**
 * The usual table, one row per competence band (index 0, a negative total,
 * to 7, 30 or over). `heal` rows restore `flat` HP, or Base Healing + `plus`;
 * `damage` rows roll `formula`; `wounded` is the Wounded value the patient
 * gains.
 */
export const TREAT_TABLE = Object.freeze([
  Object.freeze({ kind: "damage", formula: "1d8", wounded: 1 }),
  Object.freeze({ kind: "damage", formula: "1d4" }),
  Object.freeze({ kind: "none" }),
  Object.freeze({ kind: "heal", flat: 5 }),
  Object.freeze({ kind: "heal", plus: 0 }),
  Object.freeze({ kind: "heal", plus: 5 }),
  Object.freeze({ kind: "heal", plus: 10 }),
  Object.freeze({ kind: "heal", plus: 20 }),
]);

/** Risky Surgery's replacement table (Treat Wounds only; no Assurance). */
export const RISKY_TABLE = Object.freeze([
  Object.freeze({ kind: "damage", formula: "4d8", wounded: 1 }),
  Object.freeze({ kind: "damage", formula: "3d8", wounded: 1 }),
  Object.freeze({ kind: "damage", formula: "2d8" }),
  Object.freeze({ kind: "damage", formula: "1d8" }),
  Object.freeze({ kind: "heal", plus: 10 }),
  Object.freeze({ kind: "heal", plus: 15 }),
  Object.freeze({ kind: "heal", plus: 20 }),
  Object.freeze({ kind: "heal", plus: 30 }),
]);

/**
 * Base Healing by proficiency rank (1 trained to 4 legendary) and the
 * healer's level; Medic Dedication raises it from expert. "Half your level"
 * rounds down, as PF2e rounds every half. Null below trained: Treat Wounds is
 * a trained action.
 *   Trained 10 · Expert 10 + ½L · Master 10 + L · Legendary 2L
 *   Medic: Expert 15 + ½L · Master 20 + L · Legendary 15 + 2L
 */
export function baseHealing({ rank = 0, level = 0, medic = false } = {}) {
  const r = int(rank), L = Math.max(0, int(level)), half = Math.floor(L / 2);
  if (r < 1) return null;
  if (r === 1) return 10;
  if (r === 2) return (medic ? 15 : 10) + half;
  if (r === 3) return (medic ? 20 : 10) + L;
  return (medic ? 15 : 0) + 2 * L;
}

/** The table a check reads: Risky Surgery's for a Treat Wounds that chose it, else the usual. */
export const tableFor = ({ risky = false, battle = false } = {}) => (risky && !battle ? RISKY_TABLE : TREAT_TABLE);

/** What a row comes to at a Base Healing: `{ kind, amount, formula, wounded }`. */
export function rowEffect(row, base) {
  const b = isNum(base) ? base : 0;
  if (row?.kind === "heal") return { kind: "heal", amount: isNum(row.flat) ? row.flat : b + (row.plus ?? 0), formula: null, wounded: 0 };
  if (row?.kind === "damage") return { kind: "damage", amount: null, formula: row.formula, wounded: row.wounded ?? 0 };
  return { kind: "none", amount: null, formula: null, wounded: 0 };
}

/**
 * The result of one Flatfinder Treat Wounds or Battle Medicine check.
 *   total, natural   the check's total and its kept d20 (null for Assurance)
 *   base             the healer's Base Healing
 *   risky            Risky Surgery's table (Treat Wounds only)
 *   battle           Battle Medicine: the same table, and it never ends Wounded
 * `clearsWounded`: Treat Wounds that restores Hit Points ends Wounded.
 */
export function healingResult({ total, natural = null, base, risky = false, battle = false } = {}) {
  const c = competence({ total, natural });
  if (!c) return null;
  const table = tableFor({ risky, battle });
  const effect = rowEffect(table[c.index], base);
  return {
    index: c.index, band: c.band.key, shifts: c.shifts, total, natural,
    risky: table === RISKY_TABLE, battle: !!battle, base: isNum(base) ? base : null,
    ...effect,
    clearsWounded: effect.kind === "heal" && !battle,
  };
}

/** The PF2e degree a result is handed on as (the seam's listeners read `outcome`): harm, nothing, healing. */
export const degreeOf = (r) => (r?.kind === "heal" ? "success" : r?.kind === "damage" ? "criticalFailure" : r ? "failure" : null);

/** The chance of each band (index 0-7) for a d20 check at `mod`, natural steps included. */
export function bandOdds(mod) {
  const out = new Array(COMPETENCE_BANDS.length).fill(0);
  if (!isNum(mod)) return out;
  for (let face = 1; face <= 20; face++) out[competence({ total: face + mod, natural: face }).index] += 1 / 20;
  return out.map((p) => Math.round(p * 1000) / 1000);
}

/** A band's printed range: `{ min, max }` (min null for "negative", max null for "or over"). */
export function bandRange(index) {
  const lo = COMPETENCE_BANDS[index]?.min;
  const next = COMPETENCE_BANDS[index + 1]?.min;
  return { min: Number.isFinite(lo) ? lo : null, max: Number.isFinite(next) ? next - 1 : null };
}

/**
 * Everything a surface prints for one healer: the Base Healing, the table at
 * it with each band's chance at `mod`, and the odds that matter (`heal` any
 * healing, `full` Base Healing or better, `harm` damage, `wounded` Wounded).
 * Null when the healer cannot Treat Wounds with the skill (below trained).
 */
export function healingTable({ rank = 0, level = 0, medic = false, mod = 0, risky = false, battle = false } = {}) {
  const base = baseHealing({ rank, level, medic });
  if (base == null) return null;
  const odds = bandOdds(mod);
  const table = tableFor({ risky, battle });
  const rows = table.map((row, index) => ({ index, key: COMPETENCE_BANDS[index].key, label: COMPETENCE_BANDS[index].label, ...bandRange(index), ...rowEffect(row, base), chance: odds[index] }));
  const sum = (pred) => Math.round(rows.filter(pred).reduce((a, r) => a + r.chance, 0) * 1000) / 1000;
  /* the first band that gives Base Healing (or more): Solid on both tables */
  const fullAt = rows.find((r) => r.kind === "heal" && r.amount >= base)?.index ?? 4;
  return {
    base, mod, risky: table === RISKY_TABLE, battle: !!battle, rows,
    full: sum((r) => r.index >= fullAt), heal: sum((r) => r.kind === "heal"),
    harm: sum((r) => r.kind === "damage"), wounded: sum((r) => r.wounded > 0),
    fullMin: rows[fullAt].min, fullAmount: rows[fullAt].amount,
  };
}

/** The kept d20 of a check roll (fortune and misfortune keep one of two), or null (Assurance rolls none). */
export function naturalOf(roll) {
  const die = (roll?.dice ?? roll?.terms ?? []).find((d) => d?.faces === 20);
  if (!die) return null;
  const kept = (die.results ?? []).find((r) => r.active !== false && !r.discarded) ?? die.results?.[0];
  const face = kept?.result ?? die.total;
  return isNum(face) ? face : null;
}

/** Did a check substitute its roll (Assurance)? Read off its stored roll options. */
export const substituted = (options) => (Array.isArray(options) ? options : options ? [...options] : []).some((o) => typeof o === "string" && o.startsWith("substitute:"));

/**
 * Read a stored Flatfinder Treat Wounds check back: the result its own roll
 * makes, from the message's data alone (so a GM re-derives what a player's
 * client posted). `base` comes from the healer's sheet. Null for any other
 * message. Risky Surgery's table is dropped when Assurance was used: the
 * feat forbids the two together, and the substitution is what was rolled.
 */
export function readTreatCheck(data, { base } = {}) {
  const ctx = data?.flags?.pf2e?.context ?? null;
  const opts = Array.isArray(ctx?.options) ? ctx.options : [];
  if (ctx?.type !== "skill-check" || !opts.includes(FF_TREAT_OPTION)) return null;
  /* a follow-up (the result card) carries the check's flags too: it names its check, and its roll is no CheckRoll */
  if (data?.flags?.pf2e?.origin?.messageId) return null;
  const roll = (data.rolls ?? [])[0];
  const r = typeof roll === "string" ? (() => { try { return JSON.parse(roll); } catch { return null; } })() : roll;
  if (r?.class && r.class !== "CheckRoll") return null;
  const total = isNum(r?.total) ? r.total : isNum(r?._total) ? r._total : null;
  if (total == null) return null;
  const battle = opts.includes("action:battle-medicine");
  const risky = opts.includes(FF_RISKY_OPTION) && !substituted(opts);
  return healingResult({ total, natural: naturalOf(r), base, risky, battle });
}
