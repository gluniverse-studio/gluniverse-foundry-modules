/**
 * GLUniverse Suite — feature adapter for "trauma".
 *
 * Trauma for PF2e player characters on PF2e's own Hit Points, extracted from
 * the retired Trueworld feature (docs/TRAUMA.md). Zero import-time side
 * effects: the wrappers, hooks and the quick palette rows are installed only
 * in onInit / onReady while the feature is enabled in a PF2e world.
 */

import { Suite } from "../../core/registry.mjs";
import { seesTruth } from "../../core/gm-authority.mjs";
import { registerQuickProvider } from "../../core/quick-palette.mjs";
import { matchesQuery } from "../../core/util.mjs";
import { FEATURE_ID, PREFIX, REST_SITES, SETTINGS } from "./constants.mjs";
import { registerSettings, get } from "./settings.mjs";
import { installPrepare } from "./prepare.mjs";
import { installDamage, readyDamage } from "./damage.mjs";
import { installPanel } from "./panel.mjs";
import { adjustTrauma, recordGain, rest } from "./store.mjs";
import { markLive, pcVitality } from "./vitality.mjs";
import { openRest } from "./rest-app.mjs";

let LIVE = false;

const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));

/** The quick palette's rows: the two rests. */
export const quickProvider = Object.freeze({
  id: FEATURE_ID,
  order: 40,
  label: "GLTR.quick.label",
  icon: "fa-solid fa-heart-crack",
  available: () => LIVE && seesTruth(),
  search: (query) =>
    REST_SITES.map((site) => ({ site, title: L(`GLTR.card.rest.${site}`) }))
      .filter((r) => !query || matchesQuery(`${r.title} ${L("GLTR.quick.label")} ${L("GLTR.quick.words")}`, query))
      .map((r) => ({
        key: `trauma.rest.${r.site}`,
        title: r.title,
        sub: L(`GLTR.rest.hint.${r.site}`),
        icon: r.site === "haven" ? "fa-solid fa-house-chimney" : "fa-solid fa-campground",
        actions: [{ id: "open", label: L("GLTR.quick.open"), icon: "fa-solid fa-bed", mod: "" }],
        run: () => openRest({ site: r.site }),
      })),
});

function onInit() {
  LIVE = installPrepare();
  markLive(LIVE);
  installDamage({
    active: () => LIVE,
    automation: () => get(SETTINGS.automation, true) !== false,
    onEvent: (actor, reason) => recordGain(actor, reason),
  });
  installPanel({ active: () => LIVE });
  registerQuickProvider(quickProvider);
}

function onReady() {
  if (!LIVE) return;
  readyDamage();
}

/** `game.modules.get(SUITE_ID).api.features.trauma`. Writes are a GM's who sees the truth. */
const api = Object.freeze({
  read: (actor) => (LIVE ? pcVitality(actor) : null),
  adjust: (actor, delta) => (LIVE ? adjustTrauma(actor, delta) : Promise.resolve(null)),
  openRest: (opts) => (LIVE ? openRest(opts) : null),
  rest: (actors, opts) => (LIVE ? rest(actors, opts) : Promise.resolve([])),
});

Suite.register({
  id: FEATURE_ID,
  title: "GLS.feature.trauma.title",
  hint: "GLS.feature.trauma.hint",
  icon: "fa-solid fa-heart-crack",
  settingPrefix: PREFIX,
  system: "pf2e",
  requires: [],
  core: false,
  defaultEnabled: false,
  registerSettings,
  onInit,
  onReady,
  api,
});
