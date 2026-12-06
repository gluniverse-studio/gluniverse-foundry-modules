/**
 * Creature Scale fixtures: plain snapshots, the shape `snapshot.mjs` returns.
 * Shared by tools/pf2e-scale-check.mjs and tools/pf2e-scale-preview.mjs.
 *
 * Ashfen Mauler is the spec's worked example (docs/PF2E_SCALE.md, appendix B):
 * an invented level-7 brute whose bands the model must reproduce exactly.
 * The role fixtures are built on the book's own marks at level 7 through
 * `at(kind, band)`, so each one sits squarely on the road map it names.
 */

import { marksFor } from "../../../scripts/features/pf2e-scale/marks.mjs";

export const LEVEL = 7;
/** The printed mark of `kind` at band index `b` (0 Terrible … 4 Extreme), level 7. */
export const at = (kind, b, level = LEVEL) => Math.round(marksFor(kind, level, "vanilla").m[b]);
const dmg = (b) => ({ T: "1d4+6", L: "2d6+6", M: "2d8+8", H: "2d10+9", E: "2d12+12" })["TLMHE"[b]];
const avg = (b) => marksFor("damage", LEVEL, "vanilla").m[b];

const base = (o = {}) => ({
  type: "npc", name: "Fixture", level: LEVEL, baseLevel: LEVEL, adjustment: null, flatten: false,
  ac: at("ac", 2), hp: at("hp", 2), perception: at("perception", 2),
  saves: { fortitude: at("save", 2), reflex: at("save", 2), will: at("save", 2) },
  abilities: { str: at("ability", 2), dex: at("ability", 2), con: at("ability", 2), int: at("ability", 2), wis: at("ability", 2), cha: at("ability", 2) },
  skills: [], strikes: [], spells: [], resistances: [], weaknesses: [], immunities: [], traits: [],
  speeds: { land: 25, fly: 0 }, remaster: true, boss: false, hasReaction: false,
  ...o,
});
const strike = (id, name, atkBand, dmgBand, o = {}) => ({ id, name, attack: at("attack", atkBand), average: avg(dmgBand), formula: dmg(dmgBand), ranged: false, agile: false, ...o });

export const ASHFEN = base({
  name: "Ashfen Mauler", ac: 22, hp: 150, perception: 12,
  saves: { fortitude: 18, reflex: 12, will: 9 },
  abilities: { str: 7, dex: 2, con: 6, int: -3, wis: 2, cha: 0 },
  skills: [{ slug: "athletics", label: "Athletics", value: 18 }, { slug: "survival", label: "Survival", value: 13 }, { slug: "stealth", label: "Stealth", value: 15 }],
  strikes: [
    { id: "jaws", name: "Jaws", attack: 18, average: 25, formula: "2d12+12" },
    { id: "rock", name: "Hurled Rock", ranged: true, attack: 15, average: 13, formula: "2d6+6" },
    { id: "claw", name: "Claw", agile: true, attack: 14, average: 18, formula: "2d8+9" },
  ],
  weaknesses: [{ type: "fire", label: "Fire", value: 10 }],
  resistances: [{ type: "physical", label: "Physical", value: 5 }],
  traits: ["beast", "earth"], speeds: { land: 30, fly: 0 },
});

/** Appendix B, as the model must read it. */
export const ASHFEN_BANDS = {
  ac: "low", hp: "high", perception: "low", fortitude: "high", reflex: "low", will: "terrible", str: "extreme", athletics: "high",
  "jaws.attack": "high", "jaws.damage": "extreme", "claw.damage": "moderate", "rock.attack": "moderate", weakness: "high", resistance: "low",
};

export const ROLE_FIXTURES = {
  brute: ASHFEN,
  soldier: base({
    name: "Shield Warden", ac: at("ac", 3), hp: at("hp", 2), perception: at("perception", 2),
    saves: { fortitude: at("save", 3), reflex: at("save", 2), will: at("save", 2) },
    abilities: { str: at("ability", 3), dex: at("ability", 2), con: at("ability", 2), int: 0, wis: 1, cha: 0 },
    strikes: [strike("sword", "Longsword", 3, 3)], hasReaction: true,
  }),
  sniper: base({
    name: "Ridge Archer", hp: at("hp", 1), perception: at("perception", 3),
    saves: { fortitude: at("save", 1), reflex: at("save", 3), will: at("save", 2) },
    abilities: { str: 0, dex: at("ability", 3), con: 1, int: 0, wis: 2, cha: 0 },
    strikes: [strike("bow", "Longbow", 3, 3, { ranged: true }), strike("knife", "Knife", 1, 1, { agile: true })],
  }),
  skirmisher: base({
    name: "Dune Runner", saves: { fortitude: at("save", 1), reflex: at("save", 3), will: at("save", 2) },
    abilities: { str: 1, dex: at("ability", 3), con: 1, int: 0, wis: 1, cha: 0 },
    strikes: [strike("blade", "Blade", 2, 2)], speeds: { land: 40, fly: 0 },
  }),
  spellcaster: base({
    name: "Ash Witch", hp: at("hp", 1), saves: { fortitude: at("save", 1), reflex: at("save", 2), will: at("save", 3) },
    abilities: { str: 0, dex: 1, con: 0, int: at("ability", 3), wis: 2, cha: 1 },
    strikes: [strike("staff", "Staff", 1, 1)], spells: [{ id: "arcane", name: "Arcane Spells", dc: at("dc", 3), attack: at("spellAttack", 3) }],
  }),
  magicalStriker: base({
    name: "Rune Knight", saves: { fortitude: at("save", 2), reflex: at("save", 2), will: at("save", 2) },
    strikes: [strike("glaive", "Glaive", 3, 3)], spells: [{ id: "occult", name: "Occult Spells", dc: at("dc", 2), attack: at("spellAttack", 2) }],
  }),
  skillParagon: base({
    name: "Court Spy", saves: { fortitude: at("save", 1), reflex: at("save", 3), will: at("save", 2) },
    abilities: { str: 0, dex: at("ability", 3), con: 1, int: 2, wis: 2, cha: at("ability", 3) },
    skills: [{ slug: "deception", label: "Deception", value: at("skill", 4) }, { slug: "stealth", label: "Stealth", value: at("skill", 3) }, { slug: "society", label: "Society", value: at("skill", 3) }],
  }),
  none: base({ name: "Plain Guard" }),
};
