/**
 * Theatre — starting it on a scene, stopping it, and laying a Shot out.
 *
 *   startTheatre(scene)       give a scene a Reel. What it replaces is kept in th.restore, and
 *                             the scene's own picture becomes the first Shot, already on air.
 *   stopTheatre(scene)        give the scene back exactly as it was (the Reel and config are KEPT,
 *                             so starting again brings the Reel back)
 *   writeShotLayout(scene, s) make Shot `s` the scene background (docs/adr/0028)
 *   migrateScene(scene)       one-time move of a scene saved by an older build
 *
 * There is no special scene and no directory entry: Theatre starts and stops
 * from the Theatre window on whatever scene the GM is viewing.
 *
 * Start turns token vision off (vision would black out a painting) and the
 * grid off (lines over a painting), and keeps the scene's size until the first
 * cut, so nothing flashes. A cut lays the scene out at one fixed scale on the
 * Surround (layout.mjs), always under a cover (timeline.mjs).
 *
 * v14 moved the background onto the scene's Levels and drops the legacy fields
 * without a word, so every read and write of the background goes through
 * `bgRead` / `bgWrite`, which use the first Level where there is one.
 */

import { SUITE_ID, warn } from "../../core/const.mjs";
import { DEFAULT_STYLE, FLAGS, SETTINGS, STYLES, SURROUND } from "./constants.mjs";
import {
  configNeedsMigration, normalizeConfig, normalizeShots, normalizeState, storedState,
} from "./model.mjs";
import { measureSource, shotLayout } from "./layout.mjs";
import { dialsOf, currentGrade, gradeFragment, stageEnabled } from "./stage-bridge.mjs";

const FLAG_ROOT = `flags.${SUITE_ID}`;
export const PATHS = Object.freeze({
  enabled: `${FLAG_ROOT}.${FLAGS.enabled}`,
  shots: `${FLAG_ROOT}.${FLAGS.shots}`,
  folders: `${FLAG_ROOT}.${FLAGS.folders}`,
  config: `${FLAG_ROOT}.${FLAGS.config}`,
  state: `${FLAG_ROOT}.${FLAGS.state}`,
  restore: `${FLAG_ROOT}.${FLAGS.restore}`,
});

/* ── Update builders ────────────────────────────────────────────────────── */

const operators = () => globalThis.foundry?.data?.operators ?? null;

/** Force-replace the value at a dotted path (exactly hexcrawl/store.mjs's rule). */
export function forceSet(upd, path, value) {
  const O = operators();
  if (O?.ForcedReplacement) { upd[path] = O.ForcedReplacement.create(value); return upd; }
  const i = path.lastIndexOf(".");
  upd[`${path.slice(0, i)}.==${path.slice(i + 1)}`] = value;
  return upd;
}

/** Delete the key at a dotted path. */
export function forceDelete(upd, path) {
  const O = operators();
  if (O?.ForcedDeletion) { upd[path] = new O.ForcedDeletion(); return upd; }
  const i = path.lastIndexOf(".");
  upd[`${path.slice(0, i)}.-=${path.slice(i + 1)}`] = null;
  return upd;
}

export const isTheatreScene = (scene) => !!scene?.getFlag?.(SUITE_ID, FLAGS.enabled);

const gridless = () => globalThis.CONST?.GRID_TYPES?.GRIDLESS ?? 0;

function setting(key, list, fallback) {
  try {
    const v = game.settings.get(SUITE_ID, key);
    return list.includes(v) ? v : fallback;
  } catch { return fallback; }
}

/**
 * The starting config of a Reel. Its face is left empty, so it follows the GM's
 * default typeface for as long as nobody picks one.
 */
export function initialConfig() {
  return normalizeConfig({ style: setting(SETTINGS.defaultStyle, STYLES, DEFAULT_STYLE), face: null });
}

/* ── Background (v13 fields / v14 Level) ────────────────────────────────── */

const levelOf = (scene) => scene?.levels?.contents?.[0] ?? null;

export function bgRead(scene) {
  const level = levelOf(scene);
  return {
    src: level?.background?.src ?? scene?.background?.src ?? "",
    color: level?.background?.color ?? scene?.backgroundColor ?? null,
  };
}

/** Write the background src/colour where this generation keeps it. */
async function bgWrite(scene, { src, color }) {
  const level = levelOf(scene);
  const upd = {};
  if (src !== undefined) upd["background.src"] = src || null;
  if (level) {
    if (color !== undefined && color !== null) upd["background.color"] = color;
    if (Object.keys(upd).length) await level.update(upd);
    return;
  }
  if (color !== undefined && color !== null) upd.backgroundColor = color;
  if (Object.keys(upd).length) await scene.update(upd);
}

/* ── A Shot as the scene ────────────────────────────────────────────────── */

/**
 * Lay the scene out for `shot`: its picture as the background, at the fixed
 * scale, padded, on its Surround. Resolves the measurement (size, Surround,
 * Limbo hue), or null when the picture cannot be loaded (the scene is left as
 * it was).
 */
export async function writeShotLayout(scene, shot) {
  if (!game.user.isGM || !scene || !shot?.src) return null;
  const m = await measureSource(shot.src, { warn: (...a) => warn("theatre |", ...a) });
  // A picture that cannot be measured still goes up, at the size the scene has, on the plain Surround.
  const color = m?.color ?? SURROUND.fallback;
  if (m) {
    const layout = shotLayout(m, color);
    const upd = {};
    if (scene.width !== layout.width) upd.width = layout.width;
    if (scene.height !== layout.height) upd.height = layout.height;
    if (scene.padding !== layout.padding) upd.padding = layout.padding;
    if (Object.keys(upd).length) await scene.update(upd);
  }
  const bg = bgRead(scene);
  if (bg.src !== shot.src || bg.color !== color) await bgWrite(scene, { src: shot.src, color });
  return m;
}

/* ── Start / stop ───────────────────────────────────────────────────────── */

/**
 * Start Theatre on a scene. Its own picture, if it has one, becomes the first
 * Shot, on air at once and untitled, so nothing changes on screen and Previous
 * can always come back to it. A Reel kept from an earlier Stop comes back.
 * Resolves true when started.
 */
export async function startTheatre(scene) {
  if (!game.user.isGM || !scene || isTheatreScene(scene)) return false;
  const bg = bgRead(scene);
  const restore = {
    background: bg.src || "",
    backgroundColor: bg.color,
    width: scene.width,
    height: scene.height,
    padding: scene.padding,
    gridType: scene.grid?.type ?? gridless(),
    tokenVision: scene.tokenVision,
  };

  let shots = normalizeShots(scene.getFlag(SUITE_ID, FLAGS.shots));
  let onAir = null;
  if (bg.src) {
    onAir = shots.find((s) => s.kind === "shot" && s.src === bg.src) ?? null;
    if (!onAir) {
      [onAir] = normalizeShots([{ src: bg.src, title: "" }]);
      shots = [onAir, ...shots];
    }
  }
  const hadConfig = !!scene.getFlag(SUITE_ID, FLAGS.config);
  const config = hadConfig ? normalizeConfig(scene.getFlag(SUITE_ID, FLAGS.config)) : initialConfig();
  const prev = normalizeState(scene.getFlag(SUITE_ID, FLAGS.state));

  const upd = { "grid.type": gridless(), tokenVision: false, [PATHS.enabled]: true };
  forceSet(upd, PATHS.restore, restore);
  forceSet(upd, PATHS.shots, shots);
  forceSet(upd, PATHS.config, config);
  // The picture already on screen is the Shot on air, and it is drawn: no cue plays.
  forceSet(upd, PATHS.state, storedState({ shotId: onAir?.id ?? null, limbo: null, cue: null, drawn: prev.seq }));
  await scene.update(upd);
  return true;
}

/** Stop Theatre on a scene and give it back exactly as Start found it. */
export async function stopTheatre(scene) {
  if (!game.user.isGM || !scene || !isTheatreScene(scene)) return false;
  const restore = scene.getFlag(SUITE_ID, FLAGS.restore);
  const prev = normalizeState(scene.getFlag(SUITE_ID, FLAGS.state));
  const upd = { [PATHS.enabled]: false };
  forceDelete(upd, PATHS.restore);
  // Nothing on air and no Limbo next time: the next Start adopts whatever the scene shows then.
  forceSet(upd, PATHS.state, storedState({ shotId: null, limbo: null, cue: null, drawn: prev.seq }));
  if (restore && typeof restore === "object") {
    if (Number.isFinite(restore.width)) upd.width = restore.width;
    if (Number.isFinite(restore.height)) upd.height = restore.height;
    if (restore.padding !== undefined) upd.padding = restore.padding;
    if (restore.gridType !== undefined) upd["grid.type"] = restore.gridType;
    if (typeof restore.tokenVision === "boolean") upd.tokenVision = restore.tokenVision;
  }
  // Stage stops drawing a Shot's picture (or Limbo) and reads the scene's own background again.
  if (stageEnabled()) {
    // From Limbo, the GM's own dials come back, not the Limbo light's.
    const dials = prev.limbo?.dials ?? dialsOf(currentGrade(scene));
    const frag = dials ? gradeFragment({ ...dials, src: null, picture: null, limbo: null }) : null;
    if (frag) Object.assign(upd, frag);
  }
  await scene.update(upd);
  if (restore && typeof restore === "object") {
    await bgWrite(scene, { src: restore.background || "", color: restore.backgroundColor ?? undefined });
  }
  return true;
}

/* ── One-time move from an older build ──────────────────────────────────── */

/** True when a Theatre scene was saved by a build before docs/adr/0028. */
export function needsMigration(scene) {
  if (!isTheatreScene(scene)) return false;
  const config = scene.getFlag(SUITE_ID, FLAGS.config);
  if (configNeedsMigration(config)) return true;
  const shots = scene.getFlag(SUITE_ID, FLAGS.shots);
  const list = Array.isArray(shots) ? shots : shots && typeof shots === "object" ? Object.values(shots) : [];
  if (list.some((s) => s && typeof s === "object" && (!("kind" in s) || "treatment" in s || "shake" in s))) return true;
  const state = scene.getFlag(SUITE_ID, FLAGS.state);
  return !!state?.cue && !["shot", "title", "hold", "line"].includes(state.cue.kind);
}

/**
 * Move a scene saved by an older build onto this model, once, on the active
 * GM's client: interlude Shots become Prepared Holds with their title as the
 * line, treatment and shake are dropped, a Black cue becomes Limbo, and a
 * Frame-mode scene is laid out the new way on its Shot on air. Every Shot,
 * folder, title and Stage light is kept. Resolves true when it wrote.
 */
export async function migrateScene(scene) {
  if (!game.user?.isGM || !needsMigration(scene)) return false;
  const active = game.users?.activeGM;
  if (active && !active.isSelf) return false;
  const rawConfig = scene.getFlag(SUITE_ID, FLAGS.config);
  const frameMode = !rawConfig || rawConfig.mode !== "canvas";
  const shots = normalizeShots(scene.getFlag(SUITE_ID, FLAGS.shots));
  const state = normalizeState(scene.getFlag(SUITE_ID, FLAGS.state));
  const upd = {};
  forceSet(upd, PATHS.shots, shots);
  forceSet(upd, PATHS.config, normalizeConfig(rawConfig));
  // A Reel saved resting on an interlude card rests in Limbo on that Prepared Hold now.
  const onHold = shots.find((s) => s.id === state.shotId && s.kind === "hold");
  const moved = onHold ? { ...state, shotId: null, limbo: { from: null, holdId: onHold.id, line: onHold.line, hue: null, dials: null } } : state;
  forceSet(upd, PATHS.state, storedState({ ...moved, drawn: state.seq }));
  await scene.update(upd);
  // Frame mode drew its own layer over a black 16:9 scene: put the Shot on air in the scene itself.
  const onAir = shots.find((s) => s.id === state.shotId && s.kind === "shot");
  if (frameMode && onAir?.src) {
    try { await writeShotLayout(scene, onAir); } catch (e) { warn("theatre | could not lay out a migrated scene", e); }
  }
  return true;
}
