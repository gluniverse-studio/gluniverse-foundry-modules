/**
 * Creature Scale (`pf2e-scale`) — suite adapter.
 *
 * A GM-only read of where each NPC statistic sits on PF2e's Building
 * Creatures scale (Terrible, Low, Moderate, High, Extreme), what the creature
 * is built to do, and where its build breaks the book. It replaces
 * `pf2e-see-simple-scale-statistics` and reads vanilla PF2e, Level Ground and
 * Trueworld numbers alike. Surfaces: the NPC sheet (here), the PF2e HUD's
 * creature panel and target peek (`pf2e-rail`), and the Creaturedex GM view
 * (`pf2e-creaturedex`), each asking `mayRead()` first.
 *
 * It writes nothing: every setting is client scope, and no flag, world
 * setting, socket message or chat card exists. See docs/PF2E_SCALE.md.
 *
 * Nothing at import time: hooks are wired in onInit/onReady only.
 */

import { Suite } from "../../core/registry.mjs";
import { SUITE_ID } from "../../core/const.mjs";
import { FEATURE_ID, PREFIX, SCALE_HOOK, SETTINGS } from "./const.mjs";
import { forgetAll, mayRead, scaleFor, wireCache } from "./live.mjs";
import { refreshSheets, wireSheet } from "./sheet.mjs";

const announce = () => {
  try { Hooks.callAll(SCALE_HOOK); } catch { /* before init */ }
};

const toggle = (key, dflt, { config = true, onChange } = {}) => ({
  name: `GLSC.settings.${key.slice(PREFIX.length)}.name`,
  hint: `GLSC.settings.${key.slice(PREFIX.length)}.hint`,
  scope: "client",
  config,
  type: Boolean,
  default: dflt,
  onChange,
});

function registerSettings() {
  game.settings.register(SUITE_ID, SETTINGS.sheet, toggle(SETTINGS.sheet, true, { onChange: () => refreshSheets() }));
  game.settings.register(SUITE_ID, SETTINGS.rail, toggle(SETTINGS.rail, true, { onChange: announce }));
  game.settings.register(SUITE_ID, SETTINGS.dex, toggle(SETTINGS.dex, true, { onChange: announce }));
  game.settings.register(SUITE_ID, SETTINGS.notes, toggle(SETTINGS.notes, true, { onChange: () => { refreshSheets(); announce(); } }));
  game.settings.register(SUITE_ID, SETTINGS.plateOpen, toggle(SETTINGS.plateOpen, false, { config: false }));
}

Suite.register({
  id: FEATURE_ID,
  title: "GLS.feature.pf2e-scale.title",
  hint: "GLS.feature.pf2e-scale.hint",
  icon: "fa-solid fa-signal",
  settingPrefix: PREFIX,
  system: "pf2e",
  requires: [],
  core: false,
  defaultEnabled: false,
  registerSettings,
  onInit() {
    wireSheet();
  },
  onReady() {
    wireCache();
    forgetAll();
    /* the stream login closes the gate on that client: redraw who may read */
    Hooks.on("updateSetting", (s) => {
      if (s?.key !== `${SUITE_ID}.stream.streamUserId`) return;
      refreshSheets();
      announce();
    });
  },
  api: {
    /** The model of an NPC for this viewer, or null. Never stored anywhere. */
    scaleFor: (actor) => scaleFor(actor),
    mayRead: () => mayRead(),
  },
});
