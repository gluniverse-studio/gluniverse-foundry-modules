/**
 * The Tension Clock's store: the only reader and writer of its world setting
 * and scene flags.
 *
 * The clock is one world setting, `tension.state`, read back through the
 * model's normalizer (so a hand-edited or half-written value still draws a
 * clock) and written by the ACTIVE GM only — a player's client, or a second GM,
 * never writes it. A setting write replaces the whole value, so nothing merges.
 *
 * Per scene: the default Active Clock, the GM's hide and the per-Severity
 * RollTable overrides, as flags. The tables are an object, and a plain nested
 * update merges, so a cleared Severity would survive; they are written as a
 * forced replacement (v14 `ForcedReplacement`, v13 `==key`).
 */

import { SUITE_ID } from "../../../core/const.mjs";
import { CLOCKS, HOSTILITIES, SEVERITIES, SEVERITY_MODES, TN_FLAGS, TN_SETTINGS, tableSetting } from "./const.mjs";
import { normalizeKept, normalizeState } from "./model.mjs";

const get = (key, fallback) => {
  try { return game.settings.get(SUITE_ID, key); } catch { return fallback; }
};

/** The active GM's client is the only one that writes. */
export function isActiveGM(user = game.user) {
  return !!user?.isGM && game.users?.activeGM?.id === user.id;
}

/** The clock as it stands, normalized. */
export function readState() {
  return normalizeState(get(TN_SETTINGS.state, null), game.time?.worldTime ?? 0);
}

/** Replace the clock (active GM only; refused anywhere else). */
export async function writeState(state) {
  if (!isActiveGM()) return false;
  await game.settings.set(SUITE_ID, TN_SETTINGS.state, normalizeState(state, game.time?.worldTime ?? 0));
  return true;
}

/** How many worlds' kept faces one browser holds (the oldest go first). */
const KEPT_WORLDS = 8;

/** This browser's kept secret-roll faces for this world (a client setting; never on the world). */
export function readKept() {
  const all = get(TN_SETTINGS.kept, {});
  return normalizeKept(all && typeof all === "object" ? all[game.world?.id ?? ""] : null);
}

/** Keep this world's secret-roll faces in this browser. */
export function keepFaces(kept) {
  const world = game.world?.id ?? "";
  if (!world) return;
  const raw = get(TN_SETTINGS.kept, {});
  const all = raw && typeof raw === "object" ? { ...raw } : {};
  all[world] = { ...normalizeKept(kept), at: Date.now() };
  const keep = Object.entries(all).sort((a, b) => (b[1]?.at ?? 0) - (a[1]?.at ?? 0)).slice(0, KEPT_WORLDS);
  try { game.settings.set(SUITE_ID, TN_SETTINGS.kept, Object.fromEntries(keep))?.catch?.(() => {}); } catch { /* a browser that cannot keep them asks the other GMs */ }
}

export const secretRoll = () => !!get(TN_SETTINGS.secretRoll, false);

/** Turn the secret roll on or off for the rolls to come (a world setting: a GM's to write). */
export async function setSecretRoll(on) {
  if (!game.user?.isGM) return false;
  await game.settings.set(SUITE_ID, TN_SETTINGS.secretRoll, !!on);
  return true;
}
export const chatLineOn = () => !!get(TN_SETTINGS.chatLine, true);

/** Who rolls a Complication's Severity: auto (the GM's client, at once), gm or player (by hand). */
export function severityMode() {
  const v = get(TN_SETTINGS.severityRoll, "auto");
  return SEVERITY_MODES.includes(v) ? v : "auto";
}

/** The world's default hostility. */
export function worldHostility() {
  const v = get(TN_SETTINGS.hostility, "normal");
  return HOSTILITIES.includes(v) ? v : "normal";
}

/* ------------------------------ scene flags ----------------------------- */

const flag = (scene, key) => {
  try { return scene?.getFlag?.(SUITE_ID, key); } catch { return undefined; }
};

/** A scene's default Active Clock, or null when it sets none. */
export function sceneClock(scene) {
  const v = flag(scene, TN_FLAGS.clock);
  return CLOCKS.includes(v) ? v : null;
}

/** Whether the GM hid the HUD from players on this scene. */
export function sceneHidden(scene) {
  return flag(scene, TN_FLAGS.hidden) === true;
}

/** The scene's own hostility, or null when it uses the world's. */
export function sceneHostility(scene) {
  const v = flag(scene, TN_FLAGS.hostility);
  return HOSTILITIES.includes(v) ? v : null;
}

/** The hostility the Severity is read on for a scene: the scene's, else the world's. */
export function hostilityFor(scene) {
  return sceneHostility(scene) ?? worldHostility();
}

export async function setSceneHostility(scene, hostility) {
  if (!scene || !game.user?.isGM) return;
  if (HOSTILITIES.includes(hostility)) await scene.setFlag(SUITE_ID, TN_FLAGS.hostility, hostility);
  else await scene.unsetFlag(SUITE_ID, TN_FLAGS.hostility);
}

/** The scene's own RollTable UUIDs, per Severity (blank = use the world's). */
export function sceneTables(scene) {
  const raw = flag(scene, TN_FLAGS.tables);
  return Object.fromEntries(SEVERITIES.map((s) => [s, typeof raw?.[s] === "string" ? raw[s].trim() : ""]));
}

/** The world's RollTable UUIDs, per Severity. */
export function worldTables() {
  return Object.fromEntries(SEVERITIES.map((s) => [s, String(get(tableSetting(s), "") ?? "").trim()]));
}

/** The RollTable UUID for a Severity on a scene: the scene's, else the world's, else "". */
export function tableFor(severity, scene) {
  return sceneTables(scene)[severity] || worldTables()[severity] || "";
}

export async function setSceneClock(scene, clock) {
  if (!scene || !game.user?.isGM) return;
  if (CLOCKS.includes(clock)) await scene.setFlag(SUITE_ID, TN_FLAGS.clock, clock);
  else await scene.unsetFlag(SUITE_ID, TN_FLAGS.clock);
}

export async function setSceneHidden(scene, hidden) {
  if (!scene || !game.user?.isGM) return;
  if (hidden) await scene.setFlag(SUITE_ID, TN_FLAGS.hidden, true);
  else await scene.unsetFlag(SUITE_ID, TN_FLAGS.hidden);
}

/** Replace the scene's tables whole, so a cleared Severity does not survive the merge. */
export async function setSceneTables(scene, tables) {
  if (!scene || !game.user?.isGM) return;
  const clean = Object.fromEntries(SEVERITIES.map((s) => [s, typeof tables?.[s] === "string" ? tables[s].trim() : ""]));
  const path = `flags.${SUITE_ID}.${TN_FLAGS.tables}`;
  const O = globalThis.foundry?.data?.operators;
  const upd = {};
  if (O?.ForcedReplacement) upd[path] = O.ForcedReplacement.create(clean);
  else { const i = path.lastIndexOf("."); upd[`${path.slice(0, i)}.==${path.slice(i + 1)}`] = clean; }
  await scene.update(upd);
}
