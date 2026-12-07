/**
 * The Tension Clock's settings, every key under `tension.` (the feature's own
 * Control Center group). Registered unconditionally, as every feature's are, so
 * the toggles exist with the clock switched off; nothing here runs the clock.
 */

import { SUITE_ID } from "../../../core/const.mjs";
import { HOSTILITIES, SEVERITIES, SEVERITY_MODES, TN_SETTINGS, tableSetting } from "./const.mjs";

export function registerTensionSettings({ onState = () => {} } = {}) {
  // The clock itself. Written by the active GM only (store.mjs); every client
  // redraws from it when no batch is on its way (controller.mjs).
  game.settings.register(SUITE_ID, TN_SETTINGS.state, {
    scope: "world", config: false, type: Object, default: null,
    onChange: () => onState()
  });

  game.settings.register(SUITE_ID, TN_SETTINGS.secretRoll, {
    name: "GLTN.settings.secretRoll.name", hint: "GLTN.settings.secretRoll.hint",
    scope: "world", config: true, type: Boolean, default: false
  });

  game.settings.register(SUITE_ID, TN_SETTINGS.chatLine, {
    name: "GLTN.settings.chatLine.name", hint: "GLTN.settings.chatLine.hint",
    scope: "world", config: true, type: Boolean, default: true
  });

  // A Complication's Severity: 2d6 on the region's hostility, thrown on screen.
  game.settings.register(SUITE_ID, TN_SETTINGS.severityRoll, {
    name: "GLTN.settings.severityRoll.name", hint: "GLTN.settings.severityRoll.hint",
    scope: "world", config: true, type: String, default: "auto",
    choices: Object.fromEntries(SEVERITY_MODES.map((m) => [m, `GLTN.settings.severityRoll.${m}`]))
  });

  game.settings.register(SUITE_ID, TN_SETTINGS.hostility, {
    name: "GLTN.settings.hostility.name", hint: "GLTN.settings.hostility.hint",
    scope: "world", config: true, type: String, default: "normal",
    choices: Object.fromEntries(HOSTILITIES.map((h) => [h, `GLTN.hostility.${h}`]))
  });

  // The clock's sounds, per client: every client plays its own from the beats
  // it draws (sound.mjs), so each has its own volume. 0 is silent.
  game.settings.register(SUITE_ID, TN_SETTINGS.volume, {
    name: "GLTN.settings.volume.name", hint: "GLTN.settings.volume.hint",
    scope: "client", config: true, type: Number, default: 0.6,
    range: { min: 0, max: 1, step: 0.05 }
  });

  // A GM's kept faces of a secret roll, in this browser only, so a reload still
  // draws them. Keyed by world (a client setting is shared by every world here).
  game.settings.register(SUITE_ID, TN_SETTINGS.kept, {
    scope: "client", config: false, type: Object, default: {}
  });

  for (const s of SEVERITIES) {
    game.settings.register(SUITE_ID, tableSetting(s), {
      name: `GLTN.settings.table.${s}.name`, hint: "GLTN.settings.table.hint",
      scope: "world", config: true, type: String, default: ""
    });
  }
}
