/**
 * Trauma — ids, keys and vocabularies. Pure: no Foundry globals.
 *
 * The FLAGS keep Trueworld's `tw.` prefix on purpose. Trauma was a part of
 * Trueworld, and a live campaign holds every character's count and event log
 * under those keys; reading and writing the same keys is what carries them
 * over. Settings are new, so they take this feature's own `trauma.` prefix.
 */

export { SUITE_ID } from "../../core/const.mjs";
import { SUITE_ID } from "../../core/const.mjs";

export const FEATURE_ID = "trauma";
export const PREFIX = "trauma.";

/** The track: five Trauma, then each further one is a Trauma-Doomed. */
export const TRAUMA_MAX = 5;
/** Effective doomed (doomed + Trauma-Doomed) never passes this. */
export const DOOMED_CAP = 3;
/** Entries kept in a character's event log. */
export const EVENT_LOG_LIMIT = 50;
/** How old a chat message may be to vouch for a critical (ms). */
export const MESSAGE_FRESH_MS = 120000;
/** How long after a click on a chat message its degree is still the damage's (ms). */
export const CLICK_WINDOW_MS = 5000;

export const SETTINGS = Object.freeze({
  automation: `${PREFIX}automation`,
  restMenu: `${PREFIX}restMenu`,
});

/** Actor flags, under SUITE_ID. Trueworld's keys: see the header. */
export const FLAGS = Object.freeze({
  trauma: "tw.trauma",
  eventLog: "tw.eventLog",
});

/** The update-option key the damaging client tags and the GM reads. */
export const TAG = "glTrauma";

/** Why a Trauma came. `gm` is a GM's hand on the sheet. */
export const TRAUMA_REASONS = Object.freeze({ severeBlow: "severeBlow", droppedToZero: "droppedToZero", gm: "gm" });
export const REASON_KEYS = Object.freeze(Object.values(TRAUMA_REASONS));

/** Rest sites. */
export const REST_SITES = Object.freeze(["haven", "camp"]);
/** What the GM records for Camp Surgery. */
export const SURGERY_DEGREES = Object.freeze(["none", "success", "criticalSuccess"]);

/** The Trauma tones, lowest to highest (the bars, the HUD and the strip share them). */
export const TONES = Object.freeze(["steel", "amber", "ember", "red"]);

/** The synthetic modifiers' slugs. */
export const PENALTY_SLUG = "trauma-penalty";
export const SPEED_SLUG = "trauma-speed";

export const flagPath = (key) => `flags.${SUITE_ID}.${key}`;

/** Read a flag from raw flags: a literal dotted key (`"tw.trauma"`) or the nested shape. */
export function readFlag(flags, key) {
  const scope = flags?.[SUITE_ID];
  if (!scope || typeof scope !== "object") return undefined;
  if (key in scope) return scope[key];
  return key.split(".").reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), scope);
}
