/**
 * Creature Scale — the five marks of a statistic at a level, on a ruler.
 *
 * Pure. Every number comes from `Benchmarks.rawRow()` (never `resolve()`,
 * which takes the level off under PWoL). A mark the book does not print is
 * derived and flagged, so the tooltip can put a dagger on it.
 *
 * The Trueworld ruler runs the book's printed marks through the same
 * converters that changed the creature (`trueworld/rules.mjs`), THEN derives
 * the missing ones, so it cannot drift from a conversion.
 */

import { Benchmarks } from "../statsblock-import/benchmarks.js";
import { convertDamage, convertMonsterHp, convertResistance, parseDiceFormula } from "../trueworld/rules.mjs";
import { STAT_KINDS } from "./const.mjs";

export const LEVEL_MIN = -1;
export const LEVEL_MAX = 24;
const EPS = 0.01;

export const clampScaleLevel = (level) => Math.max(LEVEL_MIN, Math.min(LEVEL_MAX, Math.trunc(Number(level) || 0)));

/** The average of a dice expression: dice at (faces + 1) / 2, flats added. */
export const diceAverage = (formula) => parseDiceFormula(formula).average;

/** The printed cells of a statistic at a level, before any ruler. */
function printedRow(kind, level) {
  const spec = STAT_KINDS[kind];
  if (!spec) return null;
  return Benchmarks.rawRow(spec.table, level);
}

/**
 * Force strictly increasing so a position is always defined. Moderate stays
 * where the book put it and ties are pushed outward from it: at level −1 the
 * damage table prints 1d4 for both Low and Moderate, and a 1d4 strike there
 * is an ordinary one, not a weak one.
 */
function increasing(m) {
  const out = m.slice();
  for (let i = 1; i >= 0; i--) if (!(out[i] < out[i + 1])) out[i] = out[i + 1] - EPS;
  for (let i = 3; i < out.length; i++) if (!(out[i] > out[i - 1])) out[i] = out[i - 1] + EPS;
  return out;
}

/**
 * Fill the missing marks of a [T, L, M, H, E] row (nulls) by the rules of
 * docs/PF2E_SCALE.md §3.1. `kind` decides which derivation applies.
 */
function fill(kind, v) {
  const [T, L, M, H, E] = v;
  const out = v.slice();
  if (kind === "hp") {
    const step = H - M;
    out[4] = H + step;
    out[0] = Math.max(1, L - step);
    return out;
  }
  if (kind === "resistance" || kind === "weakness") {
    const step = Math.max(1, (H - L) / 2);
    out[4] = H + step;
    out[0] = Math.max(0, L - step);
    return out;
  }
  if (kind === "damage") {
    out[0] = Math.max(1, L - (M - L));
    return out;
  }
  if (kind === "dc" || kind === "spellAttack") {
    const gap = H - M;
    out[1] = M - gap;
    out[0] = out[1] - gap;
    return out;
  }
  if (kind === "ability" && E == null) out[4] = H + (H - M);
  if (T == null) out[0] = L - (M - L);
  return out;
}

/** The book's row as [T, L, M, H, E] numbers (nulls where it prints none). */
function bookRow(kind, level) {
  const row = printedRow(kind, level);
  if (!row) return null;
  if (kind === "hp") {
    const mid = (r) => (r[0] + r[1]) / 2;
    return { vals: [null, mid(row.low), mid(row.moderate), mid(row.high), null], dice: null };
  }
  if (kind === "resistance" || kind === "weakness") {
    return { vals: [null, row.min, (row.min + row.max) / 2, row.max, null], dice: null };
  }
  if (kind === "damage") {
    const dice = [null, row.low, row.moderate, row.high, row.extreme];
    return { vals: dice.map((d) => (d == null ? null : diceAverage(d))), dice };
  }
  return { vals: [row.terrible ?? null, row.low ?? null, row.moderate ?? null, row.high ?? null, row.extreme ?? null], dice: null };
}

/**
 * The five marks of `kind` at `level` on `reading`.
 *
 * `at` is the level the creature's own numbers were converted or stripped at,
 * which is its PRINTED level: Trueworld and Level Ground both work from it,
 * and PF2e lays an Elite or Weak step on top afterwards. The book's row is
 * still `level` (the Elite level); only the conversion is done at `at`, so an
 * Elite creature keeps its vanilla band on the Trueworld ruler.
 * @returns {{ m: number[], derived: boolean[], dice: (string|null)[]|null, level: number, clamped: boolean }}
 */
export function marksFor(kind, level, reading = "vanilla", { at = level } = {}) {
  const L = clampScaleLevel(level);
  /* the book's rows stop at 24, but Trueworld strips a level-25 creature by 25 */
  const A = Math.max(-1, Math.min(25, Math.trunc(Number(at) || 0)));
  const clamped = L !== Math.trunc(Number(level) || 0);
  const book = bookRow(kind, L);
  if (!book) return null;
  let vals = book.vals.slice();
  let dice = book.dice ? book.dice.slice() : null;
  const printed = vals.map((x) => x != null);
  const spec = STAT_KINDS[kind];
  /* the middle of a resistance is not printed either: it is the halfway point */
  if (kind === "resistance" || kind === "weakness") printed[2] = false;

  if (reading === "flat" && spec.d20) {
    /* Level Ground's Strip takes off max(level, 0) (stripActor): a level −1 creature keeps its numbers */
    vals = vals.map((x) => (x == null ? null : x - Math.max(A, 0)));
  } else if (reading === "trueworld") {
    if (spec.d20) vals = vals.map((x) => (x == null ? null : x - A));
    else if (kind === "hp") vals = vals.map((x) => (x == null ? null : convertMonsterHp(x, A)));
    else if (kind === "resistance" || kind === "weakness") {
      const lo = convertResistance(vals[1], A), hi = convertResistance(vals[3], A);
      vals = [null, lo, (lo + hi) / 2, hi, null];
    } else if (kind === "damage") {
      dice = dice.map((d) => (d == null ? null : String(convertDamage({ branchHint: "mobStrike", level: A, formula: d }).formula)));
      vals = dice.map((d) => (d == null ? null : diceAverage(d)));
    }
  }
  const m = increasing(fill(kind, vals));
  return { m, derived: printed.map((p) => !p), dice, level: L, clamped };
}

/** A mark as printed: whole where it is whole, else one decimal. */
export const markText = (n) => (Number.isInteger(n) ? String(n) : (Math.round(n * 10) / 10).toFixed(1).replace(/\.0$/, ""));
