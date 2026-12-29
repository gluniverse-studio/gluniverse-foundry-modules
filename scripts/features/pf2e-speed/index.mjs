/**
 * GLUniverse Suite: feature adapter for "pf2e-speed".
 *
 * Takes repeated work out of PF2e's turn changes, sheet closing and item naming. It has no settings and changes
 * nothing on screen: turn it off to get the system's own timing back.
 */
import { Suite } from "../../core/registry.mjs";
import { installPatches } from "./patches.mjs";

Suite.register({
  id: "pf2e-speed",
  title: "GLS.feature.pf2e-speed.title",
  hint: "GLS.feature.pf2e-speed.hint",
  icon: "fa-solid fa-gauge-high",
  settingPrefix: "speed.",
  system: "pf2e",
  requires: [],
  core: false,
  defaultEnabled: true,

  registerSettings() {},

  // PF2e has its document classes from init and its public functions by setup.
  onInit() {
    Hooks.once("setup", installPatches);
  },

  api: null,
});
