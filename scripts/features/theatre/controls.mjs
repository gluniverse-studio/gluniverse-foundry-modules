/**
 * Theatre — the scene-control tool and keybindings (GM only; nothing for players).
 *
 * One tool, in the suite's own group, on EVERY scene: it opens the Theatre
 * window, which offers Start Theatre on a scene without a Reel. A `button`
 * tool fires onChange only when the active tool CHANGES, so clicks are also
 * bound directly (bindSuiteToolClicks) and every action goes through a short
 * de-duplication window, because a click can arrive through both roads and
 * toggling the window twice looks like a dead button.
 *
 * The window is imported lazily: a missing or broken app file must never take
 * the feature's init down with it.
 *   apps/window.mjs  export function toggleWindow(), openWindow({ shotId?, edit? })
 */

import { SUITE_ID, warn } from "../../core/const.mjs";
import { bindSuiteToolClicks, ensureSuiteGroup } from "../../core/scene-controls.mjs";
import { TheatreStore } from "./store.mjs";

export const TOOL_THEATRE = "glth-theatre";

const DEDUPE_MS = 250;
const lastRun = new Map();
const once = (name, fn) => (...args) => {
  const now = performance.now();
  if (now - (lastRun.get(name) ?? -Infinity) < DEDUPE_MS) return;
  lastRun.set(name, now);
  Promise.resolve().then(() => fn(...args)).catch((e) => warn(`theatre | ${name} failed`, e));
};

export async function toggleWindow() {
  const m = await import("./apps/window.mjs");
  return m.toggleWindow?.();
}

/** Open the Theatre window, optionally on one entry (`edit` opens it expanded, editing that entry). */
export async function openWindow(o = {}) {
  const m = await import("./apps/window.mjs");
  return m.openWindow?.(o);
}

const onTheatre = once(TOOL_THEATRE, toggleWindow);

export function onGetSceneControlButtons(controls) {
  if (!game.user.isGM || !globalThis.canvas?.scene) return;
  const group = ensureSuiteGroup(controls);
  if (!group) return;
  group.tools[TOOL_THEATRE] = {
    name: TOOL_THEATRE,
    title: "GLTH.controls.theatre",
    icon: "fa-solid fa-clapperboard",
    order: Object.keys(group.tools).length,
    button: true,
    visible: true,
    onChange: onTheatre,
  };
}

export function onRenderSceneControls(_app, html) {
  if (!game.user.isGM) return;
  bindSuiteToolClicks(html, { [TOOL_THEATRE]: onTheatre });
}

/**
 * GM only. The play keys act only while Theatre runs on the viewed scene:
 * returning false anywhere else hands the key on, so PageDown keeps whatever it
 * means outside Theatre.
 */
const BINDINGS = [
  { key: "th.next", name: "GLTH.keys.next", hint: "GLTH.keys.nextHint", editable: [{ key: "PageDown" }], run: (s) => s.next() },
  { key: "th.prev", name: "GLTH.keys.prev", hint: "GLTH.keys.prevHint", editable: [{ key: "PageUp" }], run: (s) => s.prev() },
  { key: "th.hold", name: "GLTH.keys.hold", hint: "GLTH.keys.holdHint", editable: [], run: (s) => s.toggleHold() },
  { key: "th.return", name: "GLTH.keys.return", hint: "GLTH.keys.returnHint", editable: [], run: (s) => s.ret() },
  { key: "th.reannounce", name: "GLTH.keys.reannounce", hint: "GLTH.keys.reannounceHint", editable: [], run: (s) => s.reannounce() },
];

export function registerKeybindings() {
  for (const b of BINDINGS) {
    try {
      game.keybindings.register(SUITE_ID, b.key, {
        name: b.name,
        hint: b.hint,
        editable: b.editable,
        restricted: true,
        precedence: CONST.KEYBINDING_PRECEDENCE?.NORMAL ?? 0,
        onDown: () => {
          const store = TheatreStore.current;
          if (!game.user.isGM || !store) return false;
          Promise.resolve(b.run(store)).catch((e) => warn(`theatre | ${b.key} failed`, e));
          return true;
        },
      });
    } catch (e) {
      warn(`theatre | could not register keybinding ${b.key}`, e);
    }
  }
  try {
    game.keybindings.register(SUITE_ID, "th.window", {
      name: "GLTH.keys.window",
      hint: "GLTH.keys.windowHint",
      editable: [],
      restricted: true,
      precedence: CONST.KEYBINDING_PRECEDENCE?.NORMAL ?? 0,
      onDown: () => {
        if (!game.user.isGM || !globalThis.canvas?.scene) return false;
        toggleWindow().catch((e) => warn("theatre | window failed", e));
        return true;
      },
    });
  } catch (e) {
    warn("theatre | could not register keybinding th.window", e);
  }
}
