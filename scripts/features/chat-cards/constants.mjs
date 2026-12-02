/**
 * Chat Cards — identifiers and tables. Pure: importable under plain Node.
 *
 * A Chat Card is one message in the PF2e chat log as this feature draws it (GLOSSARY.md, "Chat
 * Cards"). Everything a card decides from data lives in `read.mjs`; this file only names things.
 */

import { CREATION_FLAGS } from "../../core/pf2e-message-flags.mjs";

export const FEATURE_ID = "chat-cards";

/**
 * One of the suite's flags on a message. A dotted key ("cc.targets") reaches the document in two
 * shapes: an update or `updateSource` path stores it nested (`{ cc: { targets } }`), `setFlag` sends
 * the literal key. Read it under either, or a card finds nothing on a message that carries it.
 */
export function ownFlag(message, suiteId, key) {
  const own = message?.flags?.[suiteId];
  if (!own || typeof own !== "object") return undefined;
  if (key in own) return own[key];
  let at = own;
  for (const part of key.split(".")) { at = at?.[part]; if (at === undefined) return undefined; }
  return at;
}

/** Setting and flag prefix. */
export const PREFIX = "cc.";

export const SETTINGS = Object.freeze({
  /** client · "comfortable" | "compact". The only per-player choice: colour and layout are the world's. */
  density: `${PREFIX}density`,
  /** world · Target Rows on check, save and damage cards. Off leaves PF2e's own buttons in charge. */
  targetRows: `${PREFIX}targetRows`
});

/**
 * Flags this feature reads and writes, under the suite scope. Never content: the stream reads that.
 * `targets` and `turn` are written at creation by core (pf2e-message-flags.mjs) while this feature
 * or the stream's Roll Cards is on; their keys are core's, restated nowhere.
 */
export const FLAGS = Object.freeze({
  /** `[{ token, actor }]` uuids: the author's targets when the message was created. PF2e keeps one. */
  targets: CREATION_FLAGS.targets,
  /** `{ combat, round, turn }`: the encounter turn the message was created in, for Turn Groups. */
  turn: CREATION_FLAGS.turn,
  /** `{ actor, token, mods }`: the opposed DC's modifiers when the check was made (ADR 0026). */
  dc: CREATION_FLAGS.dc,
  /** `{ sources: [{ name, outcome, total, origin, source }] }`: a merged damage message's sources (merge.mjs). */
  merged: `${PREFIX}merged`
});

export const DENSITIES = Object.freeze(["comfortable", "compact"]);

/** Modifier slugs the working names short (`GLCC.mod.short.<slug>`): the six abilities, MAP, potency. */
export const SHORT_MODS = Object.freeze(["str", "dex", "con", "int", "wis", "cha", "multiple-attack-penalty", "weapon-potency"]);

/** Class prefix and the classes the host writes onto Foundry's own elements. */
export const CSS = Object.freeze({
  prefix: "glcc-",
  /** On `<li.chat-message>` once the card has been taken over. */
  msg: "glcc-msg",
  /** On `<body>` while the feature runs. */
  bodyOn: "glcc-on",
  /** On `<body>` for compact density. */
  compact: "glcc-compact",
  /** The card root inside the message. */
  card: "glcc-card"
});

/**
 * The four degrees in PF2e's order, keyed by `flags.pf2e.context.outcome`. `tone` is the slab's
 * colour role: gold for a critical success (the suite's crit gold, Spotlight Roll's degree 3), paper
 * for a success, dim ink for a failure, red for a critical failure. Green is healing only.
 */
export const DEGREES = Object.freeze({
  criticalSuccess: Object.freeze({ rank: 3, tone: "crit", slug: "critical-success" }),
  success: Object.freeze({ rank: 2, tone: "success", slug: "success" }),
  failure: Object.freeze({ rank: 1, tone: "failure", slug: "failure" }),
  criticalFailure: Object.freeze({ rank: 0, tone: "fumble", slug: "critical-failure" })
});

/** Outcome keys in descending order: index by `3 - rank`. */
export const DEGREE_ORDER = Object.freeze(["criticalSuccess", "success", "failure", "criticalFailure"]);

/**
 * What a basic save's Degree does to the damage the saver takes (Player Core: basic saving throws).
 * Read only for a save against an effect that carries `item:defense:basic`.
 */
export const BASIC_SAVE_MULTIPLIER = Object.freeze({
  criticalSuccess: 0,
  success: 0.5,
  failure: 1,
  criticalFailure: 2
});

/**
 * PF2e check types this feature draws as a check card (the Degree unit). Anything else with a d20
 * check roll and an outcome is drawn as a generic check.
 */
export const CHECK_TYPES = Object.freeze([
  "attack-roll", "spell-attack-roll", "saving-throw", "skill-check", "perception-check",
  "flat-check", "initiative", "check", "counteract-check"
]);

/** Attack rolls read in PF2e's own words: Critical Hit, Hit, Miss, Critical Miss. */
export const ATTACK_TYPES = Object.freeze(["attack-roll", "spell-attack-roll"]);

/**
 * Damage types, each with PF2e's own icon (the Font Awesome class its chat card already uses) and
 * the PF2e Areas material whose colour pair it wears, so a fireball's area on the map and its chip
 * in the log are one colour. Bludgeoning, piercing and slashing share one material and are told
 * apart by icon. `bleed` has a material of its own (pf2e-aoe `MATERIAL_COLORS`).
 */
export const DAMAGE_TYPES = Object.freeze({
  bludgeoning: Object.freeze({ icon: "fa-hammer", material: "kinetic" }),
  piercing: Object.freeze({ icon: "fa-bow-arrow", material: "kinetic" }),
  slashing: Object.freeze({ icon: "fa-axe", material: "kinetic" }),
  bleed: Object.freeze({ icon: "fa-droplet", material: "bleed" }),
  acid: Object.freeze({ icon: "fa-vial", material: "acid" }),
  cold: Object.freeze({ icon: "fa-snowflake", material: "cold" }),
  electricity: Object.freeze({ icon: "fa-bolt", material: "electricity" }),
  fire: Object.freeze({ icon: "fa-fire", material: "fire" }),
  sonic: Object.freeze({ icon: "fa-volume-high", material: "sonic" }),
  force: Object.freeze({ icon: "fa-sparkles", material: "force" }),
  vitality: Object.freeze({ icon: "fa-sun", material: "vitality" }),
  void: Object.freeze({ icon: "fa-skull", material: "void" }),
  mental: Object.freeze({ icon: "fa-brain", material: "mental" }),
  poison: Object.freeze({ icon: "fa-spider", material: "poison" }),
  spirit: Object.freeze({ icon: "fa-ghost", material: "spirit" }),
  untyped: Object.freeze({ icon: "fa-burst", material: "neutral" })
});

/** Medallion kinds, the Cutline rail's set (initiative `cutline.mjs`). */
export const MEDAL_KINDS = Object.freeze(["friendly", "hostile", "neutral", "boss", "secret"]);
