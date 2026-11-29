/**
 * Creature Scale — where a number sits, and the whole model of a creature.
 *
 * Pure: a plain snapshot in (`snapshot.mjs` is the only reader of an actor),
 * a plain model out. Nothing here reaches `game`, `canvas`, `foundry`, `ui`,
 * `Hooks` or the DOM, so the check and the preview import it under Node.
 */

import { BANDS, MODERATE, SAVES, STAT_KINDS, TONES, WEAKNESS_TONES } from "./const.mjs";
import { clampScaleLevel, marksFor } from "./marks.mjs";
import { CONVERTING, readingOf } from "./readings.mjs";
import { roleOf, tellsOf } from "./role.mjs";
import { notesOf, warningsOf } from "./warnings.mjs";

const finite = (x) => typeof x === "number" && Number.isFinite(x);

/**
 * Piecewise-linear position of `v` on marks `m` (0 = Terrible mark, 4 =
 * Extreme mark), extended past either end with the end gap.
 */
export function position(v, m) {
  if (v <= m[0]) return (v - m[0]) / (m[1] - m[0]);
  if (v >= m[4]) return 4 + (v - m[4]) / (m[4] - m[3]);
  for (let i = 0; i < 4; i++) {
    if (v <= m[i + 1]) return i + (v - m[i]) / (m[i + 1] - m[i]);
  }
  return 4;
}

/** The band of a position: nearest mark, a dead heat going toward Moderate. */
export function bandOf(p) {
  const lo = Math.floor(p);
  const f = p - lo;
  let b;
  if (Math.abs(f - 0.5) < 1e-9) b = lo < MODERATE ? lo + 1 : lo;
  else b = Math.round(p);
  return Math.max(0, Math.min(4, b));
}

/** "over" / "under" when the value passes the end of the table by its margin. */
export function offScale(kind, v, m, p) {
  const off = STAT_KINDS[kind]?.off;
  if (!off) return null;
  if (off === "p") return p >= 5 ? "over" : p <= -1 ? "under" : null;
  if (off.over != null && v >= m[4] + off.over) return "over";
  if (off.under != null && v <= m[0] - off.under) return "under";
  return null;
}

export const toneOf = (kind, band) => (kind === "weakness" ? WEAKNESS_TONES : TONES)[band];

/**
 * One statistic judged.
 * @returns {{ kind, value, band, word, p, delta, off, tone, n, m, derived, dice, level, reading, near } | null}
 */
export function judgeStat(kind, value, level, reading = "vanilla", { at = level } = {}) {
  if (!finite(value)) return null;
  const marks = marksFor(kind, level, reading, { at });
  if (!marks) return null;
  const { m } = marks;
  const p = position(value, m);
  const band = bandOf(p);
  const delta = value - m[band];
  /* the other mark that brackets the value, for "1 over Moderate, 2 under High" */
  const other = delta >= 0 ? (band < 4 ? band + 1 : null) : (band > 0 ? band - 1 : null);
  return {
    kind, value, band, word: BANDS[band], p, delta,
    near: other == null ? null : { band: other, word: BANDS[other], delta: value - m[other] },
    off: offScale(kind, value, m, p), tone: toneOf(kind, band), n: band + 1,
    m, derived: marks.derived, dice: marks.dice, level: marks.level, reading, at: Math.max(-1, Math.min(25, Math.trunc(Number(at) || 0))),
  };
}

const bestBy = (xs, score) => xs.reduce((best, x) => (best == null || score(x) > score(best) ? x : best), null);

/** A strike's weight: how hard it hits and how often. */
export const strikeScore = (s) => (s.attack?.p ?? -9) + (s.damage?.p ?? -9);

/**
 * The whole model of a creature, from a plain snapshot.
 * Returns null for a sheet nothing has been written on yet (all saves 0, no
 * Strike, no spellcasting: a converted or Weak creature can have 0 saves),
 * and `{ unfinished: true }` for a Trueworld conversion still in progress.
 */
export function judge(snap) {
  if (!snap || snap.type !== "npc") return null;
  if (SAVES.every((s) => !snap.saves?.[s]) && !snap.strikes?.length && !snap.spells?.length) return null;
  const reading = readingOf(snap);
  if (reading === CONVERTING) return { unfinished: true, name: snap.name, reading: "trueworld" };
  const level = clampScaleLevel(snap.level);
  /* converted or stripped at the printed level; an Elite/Weak step lies on top */
  const conv = reading === "vanilla" ? level : Math.trunc(Number(snap.baseLevel ?? snap.level) || 0);
  const at = (kind, v) => judgeStat(kind, v, level, reading, { at: conv });

  const saves = Object.fromEntries(SAVES.map((s) => [s, at("save", snap.saves?.[s])]));
  const abilities = Object.fromEntries(Object.entries(snap.abilities ?? {}).map(([k, v]) => [k, at("ability", v)]));
  const skills = (snap.skills ?? []).map((s) => ({ ...s, j: at("skill", s.value) })).filter((s) => s.j);
  const strikes = (snap.strikes ?? []).map((s) => ({
    ...s, attack: at("attack", s.attack), damage: s.average != null && s.average > 0 ? at("damage", s.average) : null,
  })).filter((s) => s.attack);
  const spells = (snap.spells ?? []).map((s) => ({ ...s, dc: at("dc", s.dc), attack: at("spellAttack", s.attack) })).filter((s) => s.dc || s.attack);
  const iwr = (list, kind) => (list ?? []).filter((x) => finite(x.value) && x.value > 0).map((x) => ({ ...x, j: at(kind, x.value) }));

  const model = {
    name: snap.name, level, clamped: level !== Math.trunc(Number(snap.level) || 0),
    baseLevel: snap.baseLevel ?? level, adjustment: snap.adjustment ?? null, reading,
    flatten: !!snap.flatten, boss: !!snap.boss, remaster: snap.remaster !== false,
    traits: [...(snap.traits ?? [])],
    ac: at("ac", snap.ac), hp: at("hp", snap.hp), perception: at("perception", snap.perception),
    saves, abilities, skills, strikes, spells,
    weaknesses: iwr(snap.weaknesses, "weakness"), resistances: iwr(snap.resistances, "resistance"),
    immunities: [...(snap.immunities ?? [])], speeds: { ...(snap.speeds ?? {}) },
    hasReaction: !!snap.hasReaction,
  };
  model.best = {
    strike: bestBy(strikes, strikeScore),
    melee: bestBy(strikes.filter((s) => !s.ranged), strikeScore),
    ranged: bestBy(strikes.filter((s) => s.ranged), strikeScore),
    spell: bestBy(spells.filter((s) => s.dc), (s) => s.dc.p),
    ability: bestBy(Object.entries(abilities).filter(([, j]) => j).map(([k, j]) => ({ key: k, j })), (x) => x.j.p),
    skill: bestBy(skills, (s) => s.j.p),
  };
  model.role = roleOf(model);
  model.tells = tellsOf(model);
  model.warnings = warningsOf(model);
  model.notes = notesOf(model);
  return model;
}
