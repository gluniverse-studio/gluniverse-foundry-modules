import { SUITE_ID, warn } from "../../core/const.mjs";
import { seesTruth } from "../../core/gm-authority.mjs";
import { Suite } from "../../core/registry.mjs";
import { bindSuiteToolClicks, ensureSuiteGroup } from "../../core/scene-controls.mjs";
import { FEATURE_ID, FLAG, PREFIX, SETTINGS } from "./constants.mjs";

/**
 * Drop a map in (docs/MAP_DROP.md): a GM drops a picture on the table and gets a Scene whose grid
 * lies on the printed squares. Nothing is loaded before something is dropped.
 */

const TOOL = "glmd-map";
const safe = (job) => job.catch((e) => warn("map-drop | a screen could not open", e));
let last = -Infinity;
const choose = () => { const now = performance.now(); if (now - last < 250 || !seesTruth(game.user)) return; last = now; safe(import("./ui/tray.mjs").then((m) => m.choose())); };

function registerSettings() {
  game.settings.register(SUITE_ID, SETTINGS.open, { scope: "client", config: true, type: Boolean, default: true, name: "GLMD.settings.open", hint: "GLMD.settings.openHint" });
}

function onInit() {
  Hooks.on("getSceneControlButtons", (controls) => {
    if (!seesTruth(game.user)) return;
    const group = ensureSuiteGroup(controls);
    if (group) group.tools[TOOL] = { name: TOOL, title: "GLMD.controls.map", icon: "fa-solid fa-map", order: Object.keys(group.tools).length, button: true, visible: true, onChange: choose };
  });
  Hooks.on("renderSceneControls", (_app, html) => { if (seesTruth(game.user)) bindSuiteToolClicks(html, { [TOOL]: choose }); });
  // Any Scene, also one that was made without this.
  Hooks.on("getSceneContextOptions", (_app, options) => {
    const idOf = (li) => (li instanceof HTMLElement ? li : li?.[0])?.dataset?.entryId;
    const entry = {
      name: "GLMD.row.lineUp", label: "GLMD.row.lineUp", icon: '<i class="fa-solid fa-border-all"></i>',
      condition: (li) => seesTruth(game.user) && !!game.scenes.get(idOf(li)) && game.scenes.get(idOf(li)).grid.type === CONST.GRID_TYPES.SQUARE,
      callback: (li) => safe(import("./ui/line-up.mjs").then((m) => m.lineUpScene(game.scenes.get(idOf(li))))),
    };
    if (game.release.generation >= 14) Object.assign(entry, { icon: "fa-solid fa-border-all", visible: entry.condition, onClick: (_e, li) => entry.callback(li) });
    options.push(entry);
  });
}

async function onReady() {
  if (!seesTruth(game.user)) return;
  (await import("./ui/drop.mjs")).start();
  // A new Scene opens itself before its row is there: the list is asked first.
  const remind = () => { const f = canvas?.scene?.getFlag(SUITE_ID, FLAG); if (f && !f.sure) setTimeout(() => safe(import("./ui/tray.mjs").then((m) => m.remind(canvas.scene))), 800); };
  Hooks.on("canvasReady", remind);
  remind();
}

Suite.register({
  id: FEATURE_ID,
  title: "GLS.feature.map-drop.title",
  hint: "GLS.feature.map-drop.hint",
  icon: "fa-solid fa-map",
  settingPrefix: PREFIX,
  system: null,
  requires: [],
  core: false,
  defaultEnabled: false,

  registerSettings,
  onInit,
  onReady,
  api: {
    choose: () => choose(),
    lineUp: (scene) => import("./ui/line-up.mjs").then((m) => m.lineUpScene(scene ?? canvas.scene)),
  },
});
