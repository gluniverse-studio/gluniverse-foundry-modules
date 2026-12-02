/**
 * Roll Cards — every word a card can say, by key, in English: what a world with no translation
 * loaded shows, and what the gallery and the check draw with. Pure.
 *
 * The live card asks Foundry first (`GLUNIVERSE_STREAM.rollCard.<key>` in lang/stream-cards.en.json)
 * and falls back here; `{name}`-style holes are filled either way. A key that is the head of another
 * (`short` beside `short.success`) would make Foundry drop the whole lang file, so families nest
 * one level and never have a leaf of their own name.
 */

export const DEFAULT_LABELS = Object.freeze({
  // Degrees, and attack rolls in PF2e's own words
  CritSuccess: "Critical Success",
  Success: "Success",
  Failure: "Failure",
  CritFailure: "Critical Failure",
  CritHit: "Critical Hit",
  Hit: "Hit",
  Miss: "Miss",
  CritMiss: "Critical Miss",
  "short.criticalSuccess": "Crit Success",
  "short.success": "Success",
  "short.failure": "Failure",
  "short.criticalFailure": "Crit Failure",
  Rolling: "Rolling",
  // who
  NPC: "NPC",
  Unknown: "Unknown",
  Blind: "Blind",
  Reroll: "Reroll",
  // what was done
  Strike: "Strike",
  AttackRoll: "Attack",
  SpellAttack: "Spell attack",
  SkillCheck: "Skill Check",
  Save: "Save",
  PerceptionCheck: "Perception",
  FlatCheck: "Flat Check",
  Initiative: "Initiative",
  CounteractCheck: "Counteract",
  Check: "Check",
  CastsSpell: "Casts a spell",
  UsesAction: "Takes an action",
  PlainRoll: "Roll",
  VersusName: "vs {name}",
  MapTag: "MAP",
  Rank: "Rank",
  Cantrip: "Cantrip",
  RankN: "Rank {n}",
  CantripN: "Cantrip {n}",
  Merged: "{n} rolls merged",
  // what it was measured against
  DC: "DC",
  AC: "AC",
  Raised: "raised {from} to {to}",
  Lowered: "lowered {from} to {to}",
  Whose: "{name}’s {dc}",
  TargetWord: "Target",
  Evasion: "Evasion",
  BasicSave: "Basic {save}",
  SaveName: "{save}",
  fortitude: "Fortitude",
  reflex: "Reflex",
  will: "Will",
  // damage
  Damage: "Damage",
  Healing: "Healing",
  Critical: "Critical",
  CritMax: "Critical",
  "dmg.bludgeoning": "Bludgeoning",
  "dmg.piercing": "Piercing",
  "dmg.slashing": "Slashing",
  "dmg.bleed": "Bleed",
  "dmg.acid": "Acid",
  "dmg.cold": "Cold",
  "dmg.electricity": "Electricity",
  "dmg.fire": "Fire",
  "dmg.sonic": "Sonic",
  "dmg.force": "Force",
  "dmg.vitality": "Vitality",
  "dmg.void": "Void",
  "dmg.mental": "Mental",
  "dmg.poison": "Poison",
  "dmg.spirit": "Spirit",
  "dmg.untyped": "Untyped",
  "dmg.physical": "Physical",
  "dmg.magical": "Magic",
  // Target Rows
  Waiting: "Waiting on the save",
  NoSave: "No save",
  More: "+{n} more",
  // typed lines
  Says: "Says",
  Emotes: "Emotes",
  OutOfCharacter: "Out of character",
  Does: "Does",
  Thinks: "Thinks",
  Narration: "Narration",
  // Daggerheart (stream-cards/daggerheart/read-message.js)
  WithHope: "With Hope",
  WithFear: "With Fear",
  Adversary: "Adversary",
  Environment: "Environment",
  PlusFear: "+1 Fear",
  UsesFeature: "Uses a feature",
  Price: "{verb} {n} {unit}",
  Spend: "Spend",
  Mark: "Mark",
  Hope: "Hope",
  Fear: "Fear",
  Stress: "Stress",
  ArmorSlot: "Armor Slot",
  ArmorSlots: "Armor Slots",
  HitPoint: "Hit Point",
  HitPoints: "Hit Points",
  DualityRoll: "Duality Roll",
  ReactionRoll: "Reaction Roll",
  Action: "Action",
  Actions: "Actions",
  Reaction: "Reaction",
  FreeAction: "Free action"
});

const fill = (text, data) => String(text).replace(/\{(\w+)\}/g, (m, k) => (data && data[k] != null ? String(data[k]) : m));

/** The English fallback for a key, holes filled. */
export function defaultLabel(key, data) {
  return fill(DEFAULT_LABELS[key] ?? key, data);
}

/** The live localiser: Foundry's string when the lang file has one, else the English fallback. */
export function liveLabel(key, data) {
  const path = `GLUNIVERSE_STREAM.rollCard.${key}`;
  const i18n = globalThis.game?.i18n;
  if (i18n?.has?.(path)) return data ? i18n.format(path, data) : i18n.localize(path);
  return defaultLabel(key, data);
}
