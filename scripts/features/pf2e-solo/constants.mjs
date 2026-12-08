/**
 * Solo Monsters — constants. Pure: no `game`, no `foundry`.
 */

export const FEATURE_ID = "pf2e-solo";
export const PREFIX = "solo.";

/** Flags, all under the suite's scope. */
export const FLAGS = Object.freeze({
  /** Actor: the authored setup (profile.mjs `normalizeProfile`). */
  profile: "solo.profile",
  /** World actor: ids of the weak points the party has found. */
  known: "solo.known",
  /** Actor: one entry per phase entered, with what it replaced (phases.mjs). */
  applied: "solo.applied",
  /** Actor: sources of abilities a phase brings in, kept out of play until then. */
  dormant: "solo.dormant",
  /** Combatant: this fight's states, recharges, legendary pool and hit log (live.mjs). */
  live: "solo.live",
});

/** The initiative rail's break gauge flag. The rail owns it; this feature writes it only through the rail's api. */
export const RAIL_GAUGE_FLAG = "init.breakGauge";

export const SETTINGS = Object.freeze({
  /** World: detect weak-point hits, ability uses and phases automatically. */
  automation: "solo.automation",
  /** World: draw the legendary pool on the rail for everyone (else GM only). */
  showLegendary: "solo.showLegendary",
  /** World: ask at combat end whether to undo the phases a solo entered. */
  resetPrompt: "solo.resetPrompt",
});

/** What can take a pip off. `manual` is a GM's press and nothing else. */
export const TRIGGER_KINDS = Object.freeze(["damage", "action", "condition", "strike", "check", "save", "manual"]);

/** A Strike trigger's filter. */
export const STRIKE_FILTERS = Object.freeze(["any", "melee", "ranged"]);

/** When a state switches itself off. `manual` never does. */
export const STATE_ENDS = Object.freeze(["turn-start", "turn-end", "round-end", "manual"]);

/** What stops a legendary action. Broken is the rail's; the rest are PF2e conditions. */
export const BLOCKERS = Object.freeze(["broken", "grabbed", "restrained", "unconscious", "paralyzed", "stunned", "petrified"]);
export const DEFAULT_BLOCKERS = Object.freeze(["broken", "grabbed", "restrained"]);

/** A legendary option is a movement, a Strike, or one of the creature's own abilities. */
export const OPTION_KINDS = Object.freeze(["move", "strike", "item"]);
export const MOVES = Object.freeze(["stride", "step", "climb", "fly", "swim", "burrow", "leap"]);

/** A phase starts at an HP value, a share of the maximum, or a GM's press. */
export const PHASE_AT = Object.freeze(["hp", "percent", "manual"]);

/** Most pips one action or effect may take; a critical takes this many. */
export const PIPS_PER_ACTION = 1;
export const PIPS_PER_CRITICAL = 2;

/** Entries kept in a combatant's hit log, and action keys remembered for the cap. */
export const LOG_MAX = 24;
export const HITS_MAX = 60;

/**
 * An effect follows its action. A condition that lands this soon after a hit
 * on the same weak point is that hit's effect (Demoralize, then frightened),
 * never a second pip.
 */
export const EFFECT_FOLLOWS_MS = 60000;

/** How long after an attack its damage is still the same action. */
export const ACTION_WINDOW_MS = 120000;

/** Window ids. */
export const CONSOLE_ID = "glsolo-console";
export const PROFILE_ID = "glsolo-profile";
export const PROMPT_ID = "glsolo-prompt";

/** Icons a weak point may name (Font Awesome solid), with a default per trigger kind. */
export const ICONS = Object.freeze({
  cold: "fa-snowflake", fire: "fa-fire", electricity: "fa-bolt", acid: "fa-flask", sonic: "fa-wave-square",
  poison: "fa-skull-crossbones", mental: "fa-brain", force: "fa-burst", vitality: "fa-sun", void: "fa-moon",
  spirit: "fa-ghost", bleed: "fa-droplet", fear: "fa-face-flushed", eye: "fa-eye", heart: "fa-heart",
  seed: "fa-seedling", ranged: "fa-crosshairs", melee: "fa-hand-fist", star: "fa-star", voice: "fa-comment",
  lock: "fa-lock", shield: "fa-shield-halved", crack: "fa-burst",
});
export const KIND_ICON = Object.freeze({
  damage: "crack", action: "fear", condition: "fear", strike: "ranged", check: "star", save: "shield", manual: "star",
});
