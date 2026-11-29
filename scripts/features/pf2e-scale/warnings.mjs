/**
 * Creature Scale — where a creature's build breaks the book. Pure.
 *
 * Warnings (tier `warn`) are balance problems and are counted in the flag;
 * notes (tier `note`) are consistency checks and are not. Each entry carries
 * its id, the stats behind it (`facts`) and any names it needs (`args`); the
 * sentence and the book's reason live in the lang file under
 * `GLSC.warn.<id>` / `GLSC.note.<id>`. docs/PF2E_SCALE.md §7.
 */

import { BOSS_SUPPRESSED, BROAD_RESISTANCES, SAVES, TRAIT_RULES } from "./const.mjs";

const fact = (stat, j, name = null) => (j ? { stat, name, value: j.value, band: j.band, word: j.word, tone: j.tone, off: j.off ?? null } : null);

/** The statistics the balance rules weigh, with a label for each. */
export function coreStats(m) {
  const out = [
    fact("ac", m.ac), fact("hp", m.hp),
    ...SAVES.map((s) => fact(s, m.saves?.[s])),
  ];
  for (const s of (m.strikes ?? []).slice(0, 3)) {
    out.push(fact("attack", s.attack, s.name));
    if (s.damage) out.push(fact("damage", s.damage, s.name));
  }
  const spell = (m.spells ?? []).find((s) => s.dc) ?? (m.spells ?? [])[0];
  if (spell) {
    out.push(fact("dc", spell.dc, spell.name));
    out.push(fact("spellAttack", spell.attack, spell.name));
  }
  return out.filter(Boolean);
}

const traitSet = (m) => new Set((m.traits ?? []).map((t) => String(t).toLowerCase()));
const typesOf = (list) => new Set((list ?? []).map((x) => String(x.type ?? x).toLowerCase()));

/** @returns {{ id: string, tier: "warn", facts: object[], args?: object }[]} */
export function warningsOf(m) {
  const out = [];
  const add = (id, facts = [], args = {}) => out.push({ id, tier: "warn", facts: facts.filter(Boolean), args });
  const L = m.level;
  const traits = traitSet(m);
  const ooze = traits.has("ooze");
  const boss = !!m.boss;
  const core = coreStats(m);
  const defs = [fact("ac", m.ac), ...SAVES.map((s) => fact(s, m.saves?.[s]))].filter(Boolean);

  /* off the table, either way (Perception counts too) */
  const pool = [...core, fact("perception", m.perception)].filter(Boolean);
  const offOf = (dir) => pool.filter((f) => {
    if (f.off !== dir) return false;
    if (dir === "over" && boss && f.stat === "hp") return false;
    if (dir === "under" && ooze && (f.stat === "ac" || f.stat === "reflex")) return false;
    return true;
  });
  const over = offOf("over"), under = offOf("under");
  if (over.length) add("over", over);
  if (under.length) add("under", under);

  const hiDefs = defs.filter((f) => f.band >= 3);
  const loDefs = defs.filter((f) => f.band <= 1);
  const extremeSaves = SAVES.map((s) => fact(s, m.saves?.[s])).filter((f) => f && f.band === 4);
  const wall = defs.length === 4 && hiDefs.length === 4;
  if (wall) add("wall", defs);
  if (extremeSaves.length >= 2) add("twoExtremeSaves", extremeSaves);
  if (!wall && extremeSaves.length < 2 && hiDefs.length === 3 && !loDefs.length) add("threeHigh", hiDefs);
  if (L <= 5 && m.ac?.band === 4) add("extremeAcLowLevel", [fact("ac", m.ac)]);
  if (!boss && L >= 1 && m.ac && m.hp && ((m.ac.band === 4 && m.hp.band >= 3) || (m.hp.band === 4 && m.ac.band >= 3))) {
    add("acAndHp", [fact("ac", m.ac), fact("hp", m.hp)]);
  }
  const broad = (m.resistances ?? []).find((r) => BROAD_RESISTANCES.includes(String(r.type).toLowerCase()) && r.j.band >= 1);
  if (!boss && broad && m.hp && m.hp.band >= 3) add("broadResist", [fact("hp", m.hp), fact("resistance", broad.j, broad.label ?? broad.type)]);

  const both = (m.strikes ?? []).filter((s) => s.attack && s.damage
    && ((s.attack.band === 4 && s.damage.band >= 3) || (s.damage.band === 4 && s.attack.band >= 3)));
  if (both.length) add("attackAndDamage", both.flatMap((s) => [fact("attack", s.attack, s.name), fact("damage", s.damage, s.name)]), { names: both.map((s) => s.name) });
  if (L >= 2) {
    const agile = (m.strikes ?? []).filter((s) => s.agile && s.damage?.band === 4);
    if (agile.length) add("agileExtreme", agile.map((s) => fact("damage", s.damage, s.name)), { names: agile.map((s) => s.name) });
    const ranged = (m.strikes ?? []).filter((s) => s.ranged && s.damage?.band === 4);
    if (ranged.length) add("rangedExtreme", ranged.map((s) => fact("damage", s.damage, s.name)), { names: ranged.map((s) => s.name) });
  }
  if (L >= 2 && L <= 9 && core.some((f) => f.band === 4) && !core.some((f) => f.band === 0) && core.filter((f) => f.band === 1).length < 2) {
    add("uncompensated", core.filter((f) => f.band === 4));
  }
  if (core.length && !core.some((f) => f.band >= 3) && core.some((f) => f.band <= 1)) add("noHigh", core.filter((f) => f.band <= 1));

  return boss ? out.filter((w) => !BOSS_SUPPRESSED.includes(w.id)) : out;
}

/** @returns {{ id: string, tier: "note", facts: object[], args?: object }[]} */
export function notesOf(m) {
  const out = [];
  const add = (id, facts = [], args = {}) => out.push({ id, tier: "note", facts: facts.filter(Boolean), args });
  const traits = traitSet(m);
  if (m.level <= 5 && (m.speeds?.fly ?? 0) > 0 && (m.strikes ?? []).some((s) => s.ranged)) add("flyRanged");
  if (traits.has("ooze") && m.ac && m.ac.band !== 0) add("oozeAc", [fact("ac", m.ac)]);
  if (traits.has("swarm") && m.hp && m.hp.band >= 3) add("swarmHp", [fact("hp", m.hp)]);

  const weak = typesOf(m.weaknesses), resist = typesOf(m.resistances), immune = typesOf(m.immunities);
  const keep = (xs) => (xs ?? []).filter((x) => m.remaster || !/^(un)?holy$/.test(x));
  for (const rule of TRAIT_RULES) {
    if (!traits.has(rule.trait)) continue;
    const need = (key, missing) => { if (missing.length) add(`trait.${key}`, [], { trait: rule.trait, missing }); };
    need("trait", keep(rule.needsTrait).filter((x) => !traits.has(x)));
    need("weakness", keep(rule.needsWeakness).filter((x) => !weak.has(x)));
    need("resistance", keep(rule.needsResistance).filter((x) => !resist.has(x)));
    need("immunity", keep(rule.needsImmunity).filter((x) => !immune.has(x)));
    need("either", keep(rule.needsImmunityOrResistance).filter((x) => !immune.has(x) && !resist.has(x)));
    const any = keep(rule.needsWeaknessAny);
    if (any.length && !any.some((x) => weak.has(x))) add("trait.weaknessAny", [], { trait: rule.trait, missing: any });
  }
  return out;
}
