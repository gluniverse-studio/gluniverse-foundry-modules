/**
 * Cutscene — the library: the only reader and writer of `cut.library`.
 *
 * A world setting (docs/adr/0031): prepared before the session on any GM's
 * machine and played on another. It reaches every client, like every Foundry
 * document would, so it is not a secrecy boundary; what keeps a private vision
 * private is the Run travelling only to its audience (runtime.mjs).
 *
 * Reads go through `normaliseLibrary`, so every row has a unique id; writes are
 * queued, so two quick edits are two writes in order, never one lost.
 */

import { SUITE_ID } from "../../core/const.mjs";
import { seesTruth } from "../../core/gm-authority.mjs";
import { SETTINGS } from "./constants.mjs";
import { newId, normaliseCutscene, normaliseLibrary, normalisePanel } from "./model.mjs";

export function readLibrary() {
  try { return normaliseLibrary(game.settings.get(SUITE_ID, SETTINGS.library)); } catch { return []; }
}

export const findCutscene = (id) => readLibrary().find((c) => c.id === id) ?? null;

let queue = Promise.resolve();

/** Apply `fn(list) → list` to the library and write it. GMs who see the truth only. */
export function mutate(fn) {
  const run = async () => {
    if (!seesTruth(game.user)) return null;
    const next = normaliseLibrary(fn(readLibrary()) ?? []);
    await game.settings.set(SUITE_ID, SETTINGS.library, next);
    return next;
  };
  queue = queue.then(run, run);
  return queue;
}

/** Replace one Cutscene through `fn(cutscene) → cutscene`. */
export const updateCutscene = (id, fn) => mutate((list) => list.map((c) => (c.id === id ? normaliseCutscene(fn(structuredClone(c)) ?? c) : c)));

export async function createCutscene(name) {
  const c = normaliseCutscene({ id: newId(), name, panels: [] });
  await mutate((list) => [...list, c]);
  return c;
}

export const deleteCutscene = (id) => mutate((list) => list.filter((c) => c.id !== id));

export async function duplicateCutscene(id, suffix) {
  const src = findCutscene(id);
  if (!src) return null;
  const copy = normaliseCutscene({ ...structuredClone(src), id: newId(), name: `${src.name} ${suffix}`.trim(), panels: src.panels.map((p) => ({ ...p, id: newId() })) });
  await mutate((list) => {
    const i = list.findIndex((c) => c.id === id);
    const out = [...list];
    out.splice(i + 1, 0, copy);
    return out;
  });
  return copy;
}

/** Add panels for these pictures after `afterId` (or at the end). Returns the new panels' ids. */
export async function addPanels(id, srcs, afterId = null) {
  const fresh = srcs.filter(Boolean).map((src) => normalisePanel({ id: newId(), src }));
  if (!fresh.length) return [];
  await updateCutscene(id, (c) => {
    const at = afterId ? c.panels.findIndex((p) => p.id === afterId) : -1;
    const i = at < 0 ? c.panels.length : at + 1;
    c.panels.splice(i, 0, ...fresh);
    return c;
  });
  return fresh.map((p) => p.id);
}

export const updatePanel = (id, panelId, fn) => updateCutscene(id, (c) => {
  c.panels = c.panels.map((p) => (p.id === panelId ? fn(p) ?? p : p));
  return c;
});

export const deletePanel = (id, panelId) => updateCutscene(id, (c) => {
  c.panels = c.panels.filter((p) => p.id !== panelId);
  return c;
});

/** Move a panel one place (`delta` −1 or +1). */
export const movePanel = (id, panelId, delta) => updateCutscene(id, (c) => {
  const i = c.panels.findIndex((p) => p.id === panelId);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= c.panels.length) return c;
  [c.panels[i], c.panels[j]] = [c.panels[j], c.panels[i]];
  return c;
});
