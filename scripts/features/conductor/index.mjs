import { SUITE_ID } from "../../core/const.mjs";
import { Suite } from "../../core/registry.mjs";
import { createBridge } from "./bridge.mjs";
import { eligible } from "./snapshot.mjs";

let bridge;

Suite.register({
  id: "conductor",
  title: "GLS.feature.conductor.title",
  hint: "GLS.feature.conductor.hint",
  icon: "fa-solid fa-headset",
  settingPrefix: "conductor.",
  defaultEnabled: false,

  registerSettings() {
    game.settings.registerMenu(SUITE_ID, "conductor.pair", {
      name: "GLCD.pair", label: "GLCD.open", hint: "GLCD.hint",
      icon: "fa-solid fa-link", restricted: true,
      type: class ConductorMenu extends foundry.applications.api.ApplicationV2 {
        async render() {
          if (eligible()) await bridge?.pair();
          return this;
        }
      },
    });
  },

  onReady() {
    if (!eligible() || bridge) return;
    bridge = createBridge();
    bridge.listen();
  },
});
