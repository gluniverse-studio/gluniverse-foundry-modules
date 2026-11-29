/**
 * Trueworld PF2e v2.0 — settings registration (all prefixed `tw.` under SUITE_ID).
 */

import { SETTINGS, SUITE_ID, TOGGLE_KEYS } from "./constants.mjs";

const t = (key) => globalThis.game?.i18n?.localize?.(key) ?? key;

/** Declarative definitions so check tools and Foundry registration read one list. */
export function settingDefinitions(onChange = () => {}) {
  const toggles = TOGGLE_KEYS.map((k) => [
    SETTINGS[k],
    {
      name: t(`GLTW.settings.${k}.name`),
      hint: t(`GLTW.settings.${k}.hint`),
      scope: "world",
      config: true,
      restricted: true,
      type: Boolean,
      default: k !== "silverStandard",
      onChange,
    },
  ]);

  return [
    ...toggles,
    [
      SETTINGS.worksheet,
      {
        scope: "client",
        config: false,
        type: Object,
        default: { source: "combat", manualEnemies: [], retainers: [], partyManual: "" },
      },
    ],
    [
      SETTINGS.expedition,
      {
        scope: "world",
        config: false,
        type: Object,
        default: { site: "dungeon", turns: 0, lastRoll: null, campExposed: false },
      },
    ],
    [
      SETTINGS.chase,
      {
        scope: "world",
        config: false,
        type: Object,
        default: { active: false, round: 1, dc: 14, cumulativeSuccesses: 0, participants: [] },
      },
    ],
  ];
}

export function registerSettings(onChange = () => {}) {
  for (const [key, def] of settingDefinitions(onChange)) {
    game.settings.register(SUITE_ID, key, def);
  }
}

export function getSetting(key) {
  try {
    return game.settings.get(SUITE_ID, key);
  } catch {
    return undefined;
  }
}

export function readDials() {
  return {
    autoConvert: getSetting(SETTINGS.autoConvert) !== false,
    pcHpChassis: getSetting(SETTINGS.pcHpChassis) !== false,
    traumaAutomation: getSetting(SETTINGS.traumaAutomation) !== false,
    mediumCritBuffer: getSetting(SETTINGS.mediumCritBuffer) !== false,
    scopedAssurance: getSetting(SETTINGS.scopedAssurance) !== false,
    tierIncapacitation: getSetting(SETTINGS.tierIncapacitation) !== false,
    pcRules: getSetting(SETTINGS.pcRules) !== false,
    silverStandard: !!getSetting(SETTINGS.silverStandard),
  };
}
