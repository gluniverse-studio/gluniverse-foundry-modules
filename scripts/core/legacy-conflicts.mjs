/**
 * GLUniverse Suite — standalone modules the suite replaced, still switched on.
 *
 * Every feature that came from a standalone module names it in its `legacy.id`
 * (`gluniverse-stream`, `gluniverse-critical`, …). The migration copies that
 * module's settings once; nothing ever turned the module itself off. A world
 * that keeps it enabled runs both copies side by side, and nothing reports it:
 * on 2026-12-03 Innocent Lost's capture login ran the old `gluniverse-stream`
 * beside the suite's Stream, and two cameras took turns framing the shot (the
 * GM had set the old one to Manual), zooming in and out on every move.
 *
 * So every GM is told, once per session, which of them to disable. The
 * suite never switches a module off by itself: that is a world setting and a
 * reload, which belong to the GM.
 *
 * `legacyConflicts` is pure, so the check tools can drive it under Node.
 */

import { SUITE_ID, warn } from "./const.mjs";

/**
 * The legacy modules still active beside an enabled feature that replaced them.
 * @param {Array<{id: string, legacy?: {id?: string}}>} features
 * @param {(moduleId: string) => boolean} isActive   is that module enabled in the world
 * @param {(featureId: string) => boolean} isEnabled is that suite feature on
 * @returns {Array<{module: string, features: string[]}>} one row per module, in registration order
 */
export function legacyConflicts(features, isActive, isEnabled) {
  const byModule = new Map();
  for (const def of features ?? []) {
    const moduleId = def?.legacy?.id;
    if (!moduleId || moduleId === SUITE_ID || !isActive(moduleId) || !isEnabled(def.id)) continue;
    if (!byModule.has(moduleId)) byModule.set(moduleId, []);
    byModule.get(moduleId).push(def.id);
  }
  return [...byModule].map(([module, ids]) => ({ module, features: ids }));
}

/** Tell a GM which standalone modules to disable. Called once from `ready`. */
export function warnLegacyConflicts(Suite) {
  const rows = legacyConflicts(
    Suite.all(),
    (id) => Boolean(game.modules.get(id)?.active),
    (id) => Suite.enabled(id)
  );
  if (!rows.length) return rows;
  const list = rows.map((r) => game.modules.get(r.module)?.title ?? r.module).join(", ");
  warn(`Standalone modules the suite replaces are still enabled: ${rows.map((r) => `${r.module} (${r.features.join(", ")})`).join("; ")}`);
  if (game.user?.isGM) {
    ui.notifications?.warn(game.i18n.format("GLS.legacy.conflict", { modules: list }), { permanent: true });
  }
  return rows;
}
