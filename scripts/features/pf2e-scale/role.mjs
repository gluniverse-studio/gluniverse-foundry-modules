/**
 * Creature Scale — what kind of fight a creature is built for. Pure.
 *
 * The seven road maps of Building Creatures, each a gate (must hold) and a
 * list of criteria (one point each). A role qualifies on its gate and a score
 * of at least 0.6; the best qualifier is the role, a qualifying runner-up is
 * printed as "leans", ties go to the earlier row. docs/PF2E_SCALE.md §6.
 */

import { ROLE_QUALIFIES, ROLES } from "./const.mjs";

const b = (j) => (j ? j.band : null);
/** true / false, or null when the statistic is missing (the criterion is not counted). */
const ge = (j, n) => (j ? j.band >= n : null);
const le = (j, n) => (j ? j.band <= n : null);
const hit = (s) => {
  if (!s?.attack) return false;
  const a = s.attack.band, d = s.damage?.band ?? -1;
  return (a >= 3 && d >= 3) || (a === 2 && d === 4);
};

const maxJ = (...js) => js.filter(Boolean).reduce((best, j) => (best == null || j.p > best.p ? j : best), null);

/** Every role's gate and criteria against a model. */
export function roleCriteria(m) {
  const A = m.abilities ?? {};
  const mental = maxJ(A.int, A.wis, A.cha);
  const fort = m.saves?.fortitude, ref = m.saves?.reflex, will = m.saves?.will;
  const best = m.best?.strike, melee = m.best?.melee, ranged = m.best?.ranged;
  const dc = m.best?.spell?.dc ?? null;
  const skillsHigh = (m.skills ?? []).filter((s) => s.j.band >= 3).length;
  const skillExtreme = (m.skills ?? []).some((s) => s.j.band === 4);
  const fast = (m.speeds?.land ?? 0) >= 35;
  const strikes = m.strikes ?? [];
  const meleeHits = strikes.some((s) => !s.ranged && (ge(s.attack, 3) || ge(s.damage, 3)));
  const bestAbility = m.best?.ability?.j ?? null;
  const score = (s) => (s ? (s.attack?.p ?? -9) + (s.damage?.p ?? -9) : -Infinity);

  return {
    spellcaster: {
      gate: !!dc,
      criteria: [ge(mental, 3), le(fort, 1), ge(will, 3), le(m.hp, 1), ge(dc, 3),
        !best || (b(best.attack) <= 2 && (best.damage ? best.damage.band <= 2 : true))],
    },
    sniper: {
      gate: !!ranged,
      criteria: [ge(m.perception, 3), ge(A.dex, 3), le(fort, 1), ge(ref, 3), le(m.hp, 2), hit(ranged),
        !!ranged && score(ranged) > score(melee)],
    },
    skirmisher: {
      gate: true,
      criteria: [ge(A.dex, 3), le(fort, 1), ge(ref, 3), fast],
    },
    soldier: {
      gate: !!melee,
      criteria: [ge(A.str, 3), ge(m.ac, 3), ge(fort, 3), ge(melee?.attack, 3), ge(melee?.damage, 3), !!m.hasReaction],
    },
    brute: {
      gate: meleeHits,
      criteria: [le(m.perception, 2), ge(A.str, 3), ge(A.con, 2), le(A.dex, 2), le(m.ac, 2), ge(fort, 3),
        (ref ? ref.band <= 1 : false) || (will ? will.band <= 1 : false), ge(m.hp, 3), hit(melee)],
    },
    magicalStriker: {
      gate: !!dc && !!best,
      criteria: [ge(best?.attack, 3), ge(best?.damage, 3), dc ? dc.band >= 2 && dc.band <= 3 : null],
    },
    skillParagon: {
      gate: skillsHigh >= 3 || skillExtreme,
      criteria: [ge(bestAbility, 3), (ref ? ref.band >= 3 : false) || (will ? will.band >= 3 : false), le(fort, 1), skillsHigh >= 3, skillExtreme],
    },
  };
}

/** Points ÷ the criteria that could be counted. */
const scoreOf = ({ criteria }) => {
  const counted = criteria.filter((c) => c != null);
  return counted.length ? counted.filter(Boolean).length / counted.length : 0;
};

/**
 * @returns {{ id: string, score: number, points: number, of: number, leans: string|null, boss: boolean }}
 *   `id` is "none" when nothing qualifies.
 */
export function roleOf(m) {
  const all = roleCriteria(m);
  const ranked = ROLES.map((id, order) => {
    const r = all[id];
    const counted = r.criteria.filter((c) => c != null);
    return { id, order, gate: r.gate, score: scoreOf(r), points: counted.filter(Boolean).length, of: counted.length };
  }).filter((r) => r.gate && r.score >= ROLE_QUALIFIES - 1e-9)
    .sort((x, y) => y.score - x.score || x.order - y.order);
  const top = ranked[0];
  return {
    id: top?.id ?? "none", score: top?.score ?? 0, points: top?.points ?? 0, of: top?.of ?? 0,
    leans: ranked[1]?.id ?? null, boss: !!m.boss,
  };
}

const DEFENCE_ORDER = ["fortitude", "reflex", "will", "ac"];
const defenceOf = (m, k) => (k === "ac" ? m.ac : m.saves?.[k]);

/**
 * The tells: where to aim, what it hides behind, what it leads with, and the
 * opening a weakness gives. Each carries the stat key and its judgement.
 */
export function tellsOf(m) {
  const defs = DEFENCE_ORDER.map((k) => ({ key: k, j: defenceOf(m, k) })).filter((x) => x.j);
  const aimAt = defs.reduce((lo, x) => (lo == null || x.j.p < lo.j.p ? x : lo), null);
  const top = defs.reduce((hi, x) => (hi == null || x.j.p > hi.j.p ? x : hi), null);
  const wall = top && top.j.band >= 3 && top.key !== aimAt?.key ? top : null;
  const s = m.best?.strike;
  const leadsWith = s
    ? { key: "strike", name: s.name, formula: s.formula ?? null, j: s.damage ?? s.attack }
    : m.best?.spell ? { key: "spell", name: m.best.spell.name, j: m.best.spell.dc } : null;
  const w = (m.weaknesses ?? []).reduce((hi, x) => (hi == null || x.j.p > hi.j.p ? x : hi), null);
  const opening = w ? { key: "weakness", name: w.label ?? w.type, type: w.type, j: w.j } : null;
  return { aimAt, wall, leadsWith, opening };
}
