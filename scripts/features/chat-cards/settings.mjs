/**
 * Chat Cards — settings.
 *
 * One look for everyone, so nearly nothing is a setting. The GM switches the feature on for the
 * world (the Control Center toggle) and decides whether cards carry Target Rows; each player picks
 * only a density.
 */

import { SUITE_ID } from "../../core/const.mjs";
import { DENSITIES, SETTINGS } from "./constants.mjs";

export function registerSettings({ onDensity } = {}) {
  game.settings.register(SUITE_ID, SETTINGS.density, {
    name: "GLCC.settings.density.name",
    hint: "GLCC.settings.density.hint",
    scope: "client",
    config: true,
    type: String,
    choices: Object.fromEntries(DENSITIES.map((d) => [d, `GLCC.settings.density.${d}`])),
    default: "comfortable",
    onChange: (value) => onDensity?.(value)
  });
  game.settings.register(SUITE_ID, SETTINGS.targetRows, {
    name: "GLCC.settings.targetRows.name",
    hint: "GLCC.settings.targetRows.hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true,
    onChange: () => ui.chat?.render?.()
  });
}

export const density = () => {
  try { return game.settings.get(SUITE_ID, SETTINGS.density); } catch { return "comfortable"; }
};

export const targetRowsOn = () => {
  try { return game.settings.get(SUITE_ID, SETTINGS.targetRows) !== false; } catch { return true; }
};
