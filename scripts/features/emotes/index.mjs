/**
 * Emotes: thirty faces and hands of our own, two presses away, at whoever shows them.
 *
 * `.` and a key shows one at your hero; `:joy:` puts one in a line; the smile at a line answers it.
 * Works in any system and without Roleplay Chat; with it, the emote comes from whoever its chip
 * says you are, and its bubbles draw what is in a line.
 */
import { Suite } from "../../core/registry.mjs";
import { SUITE_ID, warn } from "../../core/const.mjs";
import { drawEmotes } from "../../core/emotes.mjs";
import { isStreamLogin } from "../../core/gm-authority.mjs";
import { bindSuiteToolClicks, ensureSuiteGroup } from "../../core/scene-controls.mjs";
import { FEATURE_ID, HOOK, KEY, PREFIX, SETTINGS, TOOL } from "./constants.mjs";

let runtime = null, picker = null, onMessage = null;
let last = -Infinity;
function toggle() {
  if (!picker || isStreamLogin(game.user) || performance.now() - last < 150) return;
  last = performance.now();
  picker.toggle();
}

Suite.register({
  id: FEATURE_ID,
  title: "GLS.feature.emotes.title",
  hint: "GLS.feature.emotes.hint",
  icon: "fa-solid fa-face-smile",
  settingPrefix: PREFIX,
  system: null,
  requires: [],
  core: false,
  defaultEnabled: false,

  registerSettings() {
    const set = (key, o) => game.settings.register(SUITE_ID, key, { config: false, ...o });
    const named = (k) => ({ config: true, name: `GLEM.settings.${k}.name`, hint: `GLEM.settings.${k}.hint` });
    set(SETTINGS.show, { scope: "client", type: Boolean, default: true, ...named("show") });
    set(SETTINGS.stream, { scope: "world", type: Boolean, default: true, ...named("stream") });
    set(SETTINGS.rest, { scope: "world", type: Boolean, default: false, onChange: () => runtime?.onRest() });
    set(SETTINGS.recent, { scope: "client", type: Array, default: [], onChange: () => Hooks.callAll(HOOK) });
  },

  onInit() {
    drawEmotes((slug) => game.i18n.localize(`GLEM.name.${slug}`));
    try {
      game.keybindings.register(SUITE_ID, KEY, { name: "GLEM.keys.open", hint: "GLEM.keys.openHint", editable: [{ key: "Period" }], onDown: () => { toggle(); return true; } });
    } catch (e) { warn("emotes | keybinding", e); }
    Hooks.on("getSceneControlButtons", (controls) => {
      if (isStreamLogin(game.user)) return;
      const group = ensureSuiteGroup(controls);
      if (group) group.tools[TOOL] = { name: TOOL, title: "GLEM.title", icon: "fa-solid fa-face-smile", order: Object.keys(group.tools).length, button: true, visible: true, onChange: toggle };
    });
    Hooks.on("renderSceneControls", (_app, html) => bindSuiteToolClicks(html, { [TOOL]: toggle }));
    // The log is drawn before the world is ready.
    const chat = import("./chat.mjs");
    Hooks.on("renderChatMessageHTML", (message, html) => { if (onMessage) onMessage(message, html); else chat.then((m) => m.onMessage(message, html)); });
    chat.then((m) => { onMessage = m.onMessage; });
  },

  async onReady() {
    runtime = await import("./runtime.mjs");
    runtime.start();
    if (isStreamLogin(game.user)) return;
    // Here before the first press: the key after `.` may come at once.
    picker = await import("./picker.mjs");
    const suggest = await import("./suggest.mjs");
    suggest.start();
    Hooks.on("renderChatInput", (_app, elements) => suggest.mount(elements?.["#chat-message"]));
    suggest.mount(document.getElementById("chat-message"));
  },

  api: {
    /** Show one of the thirty, as whoever this client is. */
    show: (slug) => runtime?.show(slug) ?? false,
    pick: () => toggle(),
  },
});
