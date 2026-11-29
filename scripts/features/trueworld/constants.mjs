/**
 * Trueworld PF2e v2.0 — feature constants, keys, templates and domains.
 * Pure module: zero Foundry globals, safe under plain Node and browsers.
 */

export const SUITE_ID = "gluniverse-foundry-modules";
export const FEATURE_ID = "trueworld";
export const PREFIX = "tw.";
export const SCHEMA_VERSION = 1;
export const EVENT_LOG_LIMIT = 50;

export const SETTINGS = Object.freeze({
  autoConvert: `${PREFIX}autoConvert`,
  pcHpChassis: `${PREFIX}pcHpChassis`,
  traumaAutomation: `${PREFIX}traumaAutomation`,
  mediumCritBuffer: `${PREFIX}mediumCritBuffer`,
  scopedAssurance: `${PREFIX}scopedAssurance`,
  tierIncapacitation: `${PREFIX}tierIncapacitation`,
  pcRules: `${PREFIX}pcRules`,
  silverStandard: `${PREFIX}silverStandard`,
  worksheet: `${PREFIX}worksheet`,
  expedition: `${PREFIX}expedition`,
  chase: `${PREFIX}chase`,
});

export const TOGGLE_KEYS = Object.freeze([
  "autoConvert",
  "pcHpChassis",
  "traumaAutomation",
  "mediumCritBuffer",
  "scopedAssurance",
  "tierIncapacitation",
  "pcRules",
  "silverStandard",
]);

export const FLAGS = Object.freeze({
  state: `${PREFIX}state`,
  trauma: `${PREFIX}trauma`,
  apex: `${PREFIX}apex`,
  solo: `${PREFIX}solo`,
  eventLog: `${PREFIX}eventLog`,
  card: `${PREFIX}card`,
});

export const flagPath = (key) => `flags.${SUITE_ID}.${key}`;

/** Read a `tw.*` flag from raw flags (supports both nested `tw.x` and literal dotted `"tw.x"`). */
export function readFlag(flags, key) {
  const scope = flags?.[SUITE_ID];
  if (!scope || typeof scope !== "object") return undefined;
  if (key in scope) return scope[key];
  return key.split(".").reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), scope);
}

/** PF2e's native Proficiency Without Level settings and Trueworld expected values. */
export const PWOL = Object.freeze({
  enabled: "proficiencyVariant",
  modifiers: Object.freeze([
    ["proficiencyUntrainedModifier", -2],
    ["proficiencyTrainedModifier", 2],
    ["proficiencyExpertModifier", 4],
    ["proficiencyMasterModifier", 6],
    ["proficiencyLegendaryModifier", 8],
  ]),
});

/** Suite features that conflict with Trueworld if enabled simultaneously. */
export const CONFLICTS = Object.freeze([
  "level-ground",
  "breath-and-blood",
  "vr-lasting-wounds",
  "vr-boss-creatures",
]);

export const TABS = Object.freeze(["encounter", "convert", "expedition", "chase", "setup"]);

export const BAND_KEYS = Object.freeze([
  "trivial",
  "low",
  "moderate",
  "severe",
  "extreme",
  "mythic",
]);

export const TIER_KEYS = Object.freeze(["T1", "T2", "T3", "T4"]);

export const RANKS = Object.freeze(["untrained", "trained", "expert", "master", "legendary"]);

export const ARMOR_WEIGHTS = Object.freeze(["unarmored", "light", "medium", "heavy"]);

export const SITE_TYPES = Object.freeze(["dungeon", "wilderness", "haven"]);

export const OVERRIDE_MODES = Object.freeze(["auto", "override", "manual"]);

/** Roll options that identify §2 World-Ladder checks for Scoped Assurance (14/17/20/23). */
export const WORLD_LADDER_OPTIONS = Object.freeze([
  "trueworld:world-ladder",
  "action:treat-wounds",
  "action:battle-medicine",
  "action:aid",
  "action:signal-opening",
  "action:repair",
  "action:craft",
  "action:earn-income",
  "action:administer-first-aid",
  "action:camp-surgery",
]);

export const PART_TEMPLATES = Object.freeze({
  mobility: {
    id: "mobility",
    thresholdRatio: 0.3,
    icon: "fa-solid fa-feather",
  },
  weaponBreath: {
    id: "weaponBreath",
    thresholdRatio: 0.3,
    icon: "fa-solid fa-fire-flame-curved",
  },
  carapace: {
    id: "carapace",
    thresholdRatio: 0.3,
    icon: "fa-solid fa-shield-halved",
  },
  arcaneCore: {
    id: "arcaneCore",
    thresholdRatio: 0.3,
    icon: "fa-solid fa-gem",
  },
});

export const SIGNATURE_TEMPLATES = Object.freeze({
  cleave: {
    id: "cleave",
    budgetMultiplier: 1.5,
    save: "reflex",
    area: "15-ft cone / 10-ft emanation",
  },
  breath: {
    id: "breath",
    budgetMultiplier: 1.5,
    save: "reflex",
    area: "30-ft cone / 20-ft burst",
  },
  trample: {
    id: "trample",
    budgetMultiplier: 1.5,
    save: "reflex",
    area: "Stride up to Speed",
  },
  roar: {
    id: "roar",
    budgetMultiplier: 0,
    save: "will",
    area: "30-ft emanation",
  },
});

export const SOCKET_ACTIONS = Object.freeze({
  commitTrauma: "commitTrauma",
  commitPartDamage: "commitPartDamage",
  commitSummonerPool: "commitSummonerPool",
  requestUndo: "requestUndo",
  syncApexTelegraph: "syncApexTelegraph",
  soloSaveOutcome: "soloSaveOutcome",
});

export const RETAINER_CARDS = Object.freeze([
  { id: "torchbearer", tier1Level: 0, tier1WageGp: 0.2, tier2Level: null, tier2WageGp: null, nonCombat: true },
  { id: "manAtArms", tier1Level: 1, tier1WageGp: 0.5, tier2Level: 5, tier2WageGp: 3, nonCombat: false },
  { id: "crossbowman", tier1Level: 1, tier1WageGp: 0.5, tier2Level: 5, tier2WageGp: 3, nonCombat: false },
  { id: "scout", tier1Level: 2, tier1WageGp: 1, tier2Level: 6, tier2WageGp: 4, nonCombat: false },
  { id: "chirurgeon", tier1Level: 2, tier1WageGp: 1.5, tier2Level: 6, tier2WageGp: 4.5, nonCombat: false },
  { id: "hedgeMage", tier1Level: 3, tier1WageGp: 2.5, tier2Level: 7, tier2WageGp: 6, nonCombat: false },
]);

export const ACTION_DENYING_CONDITIONS = Object.freeze([
  "stunned",
  "slowed",
  "paralyzed",
  "petrified",
  "confused",
  "controlled",
  "unconscious",
]);

export const TOTAL_LOCKOUT_CONDITIONS = Object.freeze([
  "paralyzed",
  "petrified",
  "confused",
  "controlled",
  "unconscious",
]);
