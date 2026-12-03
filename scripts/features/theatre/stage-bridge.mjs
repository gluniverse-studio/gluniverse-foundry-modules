/**
 * Theatre — the seam with Stage.
 *
 * Theatre works with Stage disabled and Stage works with Theatre disabled, so
 * nothing here is imported statically from the stage feature. Everything is
 * reached through Stage's public feature api (registered with the suite), and
 * only while `Suite.enabled("stage")` says it is running. Every function here
 * degrades to "no grade" rather than throwing.
 *
 * What crosses the seam:
 *   gradeUpdateData(grade)  the update-data fragment that writes a scene's grade
 *                           as a FORCED replacement, merged into Theatre's own
 *                           single scene.update so a cut is one write
 *   tweenUpdateOptions(t)   the update OPTIONS carrying the relight timing (key TWEEN_OPTION)
 *   gradeFromSrc(src)       a proposed grade sampled from a shot's image
 *   readSceneGrade(scene)   the grade currently on the scene ("capture current grade")
 *
 * A stored grade is the light's DIALS only. What Stage draws behind the cast —
 * the picture (`src`) and how it is cropped (`picture`: the Shot's focus
 * point), or Limbo's hue (`limbo`) — belongs to the cut, so `shotLight` and
 * `limboLight` take it from the entry at the moment of the cue. Stored, it goes
 * stale the moment the GM swaps a Shot's picture, and a light captured on one
 * Shot and saved to another would draw the first Shot's picture behind the
 * second.
 */

import { warn } from "../../core/const.mjs";
import { Suite } from "../../core/registry.mjs";

const STAGE_ID = "stage";
/** Stage's own key, restated only as the fallback for an api that predates it. */
const TWEEN_OPTION_FALLBACK = "glStageTween";

export function stageEnabled() {
  try { return Suite.enabled(STAGE_ID); } catch { return false; }
}

/**
 * Stage's feature api, or null when Stage is off. The api object exists even
 * when Stage is disabled, so the enabled gate comes first, always.
 */
export function stageApi() {
  if (!stageEnabled()) return null;
  try {
    return Suite.get(STAGE_ID)?.api ?? globalThis.GLUniverseStage ?? null;
  } catch {
    return null;
  }
}

export function tweenOptionKey() {
  return stageApi()?.TWEEN_OPTION ?? TWEEN_OPTION_FALLBACK;
}

/**
 * The update OPTIONS carrying a relight's timing. `at` is the cue's server
 * time; `delayMs` and `durationMs` are ALREADY motion-scaled (Stage does not
 * rescale an explicit duration).
 */
export function tweenOptions({ at, delayMs = 0, durationMs }) {
  const api = stageApi();
  if (typeof api?.tweenUpdateOptions === "function") {
    try { return api.tweenUpdateOptions({ at, delayMs, durationMs }) ?? {}; } catch (e) { warn("theatre | Stage tweenUpdateOptions failed", e); }
  }
  return { [tweenOptionKey()]: { at, delayMs, durationMs } };
}

/**
 * The scene-update fragment that writes `grade` to the scene, or null when
 * Stage is off or the api is missing. The caller merges it into its own update.
 */
export function gradeFragment(grade) {
  if (!grade || typeof grade !== "object") return null;
  const api = stageApi();
  if (typeof api?.gradeUpdateData !== "function") return null;
  try {
    const frag = api.gradeUpdateData(grade);
    return frag && typeof frag === "object" ? frag : null;
  } catch (e) {
    warn("theatre | Stage gradeUpdateData failed", e);
    return null;
  }
}

/** A light without the Shot's own picture: the dials an entry stores. */
export function dialsOf(grade) {
  if (!grade || typeof grade !== "object") return null;
  const { src: _src, picture: _picture, limbo: _limbo, ...dials } = grade;
  return dials;
}

/** How a Shot's picture is shown, as Stage's `light.picture`: its focus point (Foundry draws the picture as it is). */
export function pictureOf(shot) {
  return { focus: { x: shot?.focus?.x ?? 0.5, y: shot?.focus?.y ?? 0.5 } };
}

/**
 * The light a cut to `shot` writes: the Shot's dials (a Shot with none keeps
 * the scene's — the GM's light is left alone; leaving Limbo, the dials it was
 * entered on, `fallback`), always on the Shot's own picture, cropped about its
 * focus point. Null when there is nothing to write.
 */
export function shotLight(shot, scene, fallback = null) {
  if (!shot?.src && !shot?.grade) return null;
  const dials = dialsOf(shot.grade) ?? dialsOf(fallback) ?? dialsOf(currentGrade(scene)) ?? {};
  return { ...dials, src: shot.src || null, picture: pictureOf(shot), limbo: null };
}

/**
 * The dials Limbo lights the cast with when the Hold carries none of its own:
 * a dark room that pulls the cast well into it, a strong rim, little key, and
 * grain. Stage builds the room itself from the hue (rig.mjs `limboRoom`).
 */
export const LIMBO_DIALS = Object.freeze({
  mood: "auto", strength: 1, match: 0.85, key: 0.25, rim: 1.4, glow: 0.45, blur: 0, grain: 0.45, darkness: false, flicker: false,
});

/**
 * The light a Hold writes: no picture, the Limbo room in `hue` (the Shot that
 * was left), on the Prepared Hold's own dials or the Limbo dials.
 */
export function limboLight(hue, hold = null) {
  const dials = dialsOf(hold?.grade) ?? LIMBO_DIALS;
  return { ...dials, src: null, picture: null, limbo: hue || "#6f7a8a" };
}

/**
 * Whether the light on a scene already shows `want`'s picture (src, crop and
 * Limbo; the dials are the GM's and are not compared). Absent picture fields
 * read as Stage's neutral values.
 */
export function showsPicture(have, want) {
  if (!have || !want) return false;
  if ((have.src || null) !== (want.src || null)) return false;
  if ((have.limbo || null) !== (want.limbo || null)) return false;
  const a = have.picture?.focus ?? {};
  const b = want.picture?.focus ?? {};
  const n = (v) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Number(v) : 0.5);
  return n(a.x) === n(b.x) && n(a.y) === n(b.y);
}

/** A grade proposed from an image, or null (Stage off, a video, a load failure). */
export async function sampleGrade(src) {
  const api = stageApi();
  if (!src || typeof api?.gradeFromSrc !== "function") return null;
  try {
    const grade = await api.gradeFromSrc(src);
    return grade && typeof grade === "object" ? dialsOf(grade) : null;
  } catch (e) {
    warn(`theatre | Stage could not sample a grade from ${src}`, e);
    return null;
  }
}

/** The grade on a scene right now, or null when Stage is off. */
export function currentGrade(scene) {
  const api = stageApi();
  if (!scene || typeof api?.readSceneGrade !== "function") return null;
  try {
    const grade = api.readSceneGrade(scene);
    return grade && typeof grade === "object" ? foundry.utils.deepClone(grade) : null;
  } catch (e) {
    warn("theatre | Stage readSceneGrade failed", e);
    return null;
  }
}
