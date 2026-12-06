/**
 * Trauma — settings. Every key begins `trauma.`, the adapter's settingPrefix.
 * (The actor FLAGS keep Trueworld's `tw.` keys: see constants.mjs.)
 */

import { SUITE_ID } from "../../core/const.mjs";
import { SETTINGS } from "./constants.mjs";
import { RestApp } from "./rest-app.mjs";

const label = (key) => ({
  name: `GLTR.settings.${key.slice("trauma.".length)}.name`,
  hint: `GLTR.settings.${key.slice("trauma.".length)}.hint`,
});

export function registerSettings() {
  game.settings.register(SUITE_ID, SETTINGS.automation, {
    ...label(SETTINGS.automation),
    scope: "world",
    config: true,
    type: Boolean,
    default: true,
  });
  game.settings.registerMenu(SUITE_ID, SETTINGS.restMenu, {
    ...label(SETTINGS.restMenu),
    label: "GLTR.settings.restMenu.label",
    icon: "fa-solid fa-bed",
    type: RestApp(),
    restricted: true,
  });
}

export function get(key, fallback = undefined) {
  try {
    return game.settings.get(SUITE_ID, key);
  } catch {
    return fallback;
  }
}
