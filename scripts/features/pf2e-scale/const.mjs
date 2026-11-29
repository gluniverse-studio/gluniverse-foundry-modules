/**
 * Creature Scale — the fixed vocabulary. Pure: reaches no world.
 *
 * A **mark** is one benchmark number (the Low mark for AC at level 7 is 22).
 * A **reading** is the ruler a creature is measured with. The **rung** is the
 * five-segment glyph; the **read** is the role, the tells and the warnings.
 * See docs/PF2E_SCALE.md.
 */

export const FEATURE_ID = "pf2e-scale";
export const PREFIX = "scale.";

/** Raised when a view switch changes, so the HUD and the dex redraw. */
export const SCALE_HOOK = "gluniverse.scale.changed";

/** Client settings only: it is the GM's own view, nothing here is world state. */
export const SETTINGS = Object.freeze({
  sheet: "scale.sheet",
  rail: "scale.rail",
  dex: "scale.dex",
  notes: "scale.notes",
  plateOpen: "scale.plateOpen",
});

/** Band index 0..4, weakest to strongest. */
export const BANDS = Object.freeze(["terrible", "low", "moderate", "high", "extreme"]);
export const MODERATE = 2;

/** How hard a number is on the party, per band. */
export const TONES = Object.freeze(["ter", "low", "mod", "high", "ext"]);
/** A weakness is never hard on the party: a big one is an opening. */
export const WEAKNESS_TONES = Object.freeze(["mod", "mod", "low", "ter", "ter"]);

/** The rulers. */
export const READINGS = Object.freeze(["vanilla", "flat", "trueworld"]);

/**
 * Every statistic the scale reads. `table` is the Benchmarks table; `d20`
 * marks a number a flat ruler takes the level off; `off` is the off-scale
 * margin: `{ over, under }` in points past the last mark (null = never),
 * or `"p"` to judge by position (≥ 5 over, ≤ −1 under).
 */
export const STAT_KINDS = Object.freeze({
  ac: { table: "ac", d20: true, off: { over: 3, under: 3 } },
  perception: { table: "perception", d20: true, off: { over: 3, under: 3 } },
  save: { table: "save", d20: true, off: { over: 3, under: 3 } },
  skill: { table: "skill", d20: true, off: { over: 3, under: null } },
  attack: { table: "attack", d20: true, off: { over: 2, under: 5 } },
  spellAttack: { table: "spellAttack", d20: true, off: { over: 2, under: 5 } },
  dc: { table: "dc", d20: true, off: { over: 2, under: 5 } },
  ability: { table: "ability", d20: false, off: null },
  damage: { table: "damage", d20: false, off: "p" },
  hp: { table: "hp", d20: false, off: "p" },
  resistance: { table: "resistance", d20: false, off: null },
  weakness: { table: "resistance", d20: false, off: null },
});

export const SAVES = Object.freeze(["fortitude", "reflex", "will"]);
export const ABILITIES = Object.freeze(["str", "dex", "con", "int", "wis", "cha"]);
export const DEFENCES = Object.freeze(["ac", "fortitude", "reflex", "will"]);

/** The book's seven road maps, in tie order. */
export const ROLES = Object.freeze(["spellcaster", "sniper", "skirmisher", "soldier", "brute", "magicalStriker", "skillParagon"]);
export const ROLE_QUALIFIES = 0.6;

/** Balance warnings (counted in the flag), in the order they are listed. */
export const WARNINGS = Object.freeze([
  "over", "under", "wall", "threeHigh", "twoExtremeSaves", "extremeAcLowLevel", "acAndHp",
  "broadResist", "attackAndDamage", "agileExtreme", "rangedExtreme", "uncompensated", "noHigh",
]);

/** Consistency notes (listed under the warnings, never counted). */
export const NOTES = Object.freeze(["flyRanged", "oozeAc", "swarmHp"]);

/** Warnings a boss is built to break: its Hit Points are multiplied on purpose. */
export const BOSS_SUPPRESSED = Object.freeze(["acAndHp", "broadResist"]);

/**
 * PF2e's own Elite/Weak Hit Point step, keyed on the BASE level
 * (`getHpAdjustment` in the system bundle; the check compares the two).
 */
export function hpStep(baseLevel, adjustment) {
  const L = Math.trunc(Number(baseLevel) || 0);
  if (adjustment === "elite") return L >= 20 ? 30 : L >= 5 ? 20 : L >= 2 ? 15 : 10;
  if (adjustment === "weak") return L >= 21 ? -30 : L >= 6 ? -20 : L >= 3 ? -15 : L >= 1 ? -10 : 0;
  return 0;
}

/**
 * Family rules: a creature of trait `trait` is expected to carry the rest.
 * Each row is one note (`trait.<trait>.<i>` in the lang file). `holy` rows are
 * skipped for a pre-Remaster creature, which uses alignment damage instead.
 */
export const TRAIT_RULES = Object.freeze([
  { trait: "aeon", needsTrait: ["monitor"] },
  { trait: "angel", needsTrait: ["celestial", "holy"], holy: true },
  { trait: "archon", needsTrait: ["celestial", "holy"], holy: true },
  { trait: "azata", needsTrait: ["celestial", "holy"], holy: true },
  { trait: "celestial", needsTrait: ["holy"], needsWeakness: ["unholy"], holy: true },
  { trait: "daemon", needsTrait: ["fiend", "unholy"], holy: true },
  { trait: "demon", needsTrait: ["fiend", "unholy"], holy: true },
  { trait: "devil", needsTrait: ["fiend", "unholy"], holy: true },
  { trait: "fiend", needsTrait: ["unholy"], needsWeakness: ["holy"], holy: true },
  { trait: "demon", needsWeakness: ["cold-iron"] },
  { trait: "devil", needsWeakness: ["holy"], needsImmunity: ["fire"], holy: true },
  { trait: "daemon", needsImmunity: ["death-effects"] },
  { trait: "protean", needsTrait: ["monitor"], needsResistance: ["precision"] },
  { trait: "psychopomp", needsTrait: ["monitor"], needsImmunity: ["death-effects", "disease"], needsResistance: ["poison", "void"] },
  { trait: "undead", needsTrait: ["unholy"], holy: true },
  { trait: "swarm", needsImmunity: ["precision"] },
  { trait: "fire", needsImmunityOrResistance: ["fire"] },
  { trait: "cold", needsImmunityOrResistance: ["cold"] },
  { trait: "azata", needsWeakness: ["cold-iron"] },
  { trait: "fey", needsWeakness: ["cold-iron"] },
  { trait: "wood", needsWeaknessAny: ["fire", "slashing"] },
]);

/** Damage types a resistance must name to count as broad. */
export const BROAD_RESISTANCES = Object.freeze(["physical", "all-damage"]);

/** At most this many cells in the Creaturedex plate's grid. */
export const DEX_CELLS = 12;
/** At most this many marks stagger in when the switch turns them on. */
export const STAGGER_CAP = 12;
