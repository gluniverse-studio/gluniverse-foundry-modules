import { SUITE_ID, warn } from "../../core/const.mjs";
import { Suite } from "../../core/registry.mjs";
import { seesTruth } from "../../core/gm-authority.mjs";
import { bindSuiteToolClicks, ensureSuiteGroup } from "../../core/scene-controls.mjs";
import { registerQuickProvider } from "../../core/quick-palette.mjs";
import { foldText, matchScore } from "../../core/util.mjs";
import { FEATURE_ID, HOOK_LIBRARY, PREFIX, SETTINGS } from "./constants.mjs";
import { readLibrary } from "./store.mjs";
import { isVideo } from "./model.mjs";
import { api as runtime, onReady as runtimeReady, panic, play } from "./runtime.mjs";

/**
 * Cutscene: a full-screen overlay played over the scene to an audience, never
 * touching the scene (docs/CUTSCENE.md, docs/adr/0031).
 *
 * One world setting (the library) and nothing per viewer. The window and the
 * Run are imported lazily from the tool and the keys, so a broken app file
 * never takes the feature's init down.
 */

export const TOOL = "glcut-builder";

function registerSettings() {
  game.settings.register(SUITE_ID, SETTINGS.library, {
    scope: "world",
    config: false,
    type: Array,
    default: [],
    onChange: () => Hooks.callAll(HOOK_LIBRARY),
  });
  game.settings.register(SUITE_ID, SETTINGS.window, {
    scope: "client",
    config: false,
    type: Object,
    default: {},
  });
}

async function toggleBuilder() {
  const m = await import("./apps/builder.mjs");
  return m.toggleBuilder();
}
async function openBuilder(o) {
  const m = await import("./apps/builder.mjs");
  return m.openBuilder(o);
}

const DEDUPE_MS = 250;
let lastClick = -Infinity;
const onTool = () => {
  const now = performance.now();
  if (now - lastClick < DEDUPE_MS) return;
  lastClick = now;
  toggleBuilder().catch((e) => warn("cutscene | could not open the builder", e));
};

/** GM only, all unbound: Theatre already owns PageUp/PageDown. */
const BINDINGS = [
  { key: "cut.next", name: "GLCUT.keys.next", run: () => runtime.next() },
  { key: "cut.prev", name: "GLCUT.keys.prev", run: () => runtime.prev() },
  { key: "cut.end", name: "GLCUT.keys.end", run: () => runtime.end() },
  { key: "cut.panic", name: "GLCUT.keys.panic", run: () => panic() },
  { key: "cut.builder", name: "GLCUT.keys.builder", run: () => onTool() },
];

function onInit() {
  for (const b of BINDINGS) {
    try {
      game.keybindings.register(SUITE_ID, b.key, {
        name: b.name,
        hint: `${b.name}Hint`,
        editable: [],
        restricted: true,
        onDown: () => {
          if (!seesTruth(game.user)) return false;
          b.run();
          return true;
        },
      });
    } catch (e) { warn(`cutscene | keybinding ${b.key}`, e); }
  }
  Hooks.on("getSceneControlButtons", (controls) => {
    if (!seesTruth(game.user)) return;
    const group = ensureSuiteGroup(controls);
    if (!group) return;
    group.tools[TOOL] = {
      name: TOOL,
      title: "GLCUT.controls.builder",
      icon: "fa-solid fa-film",
      order: Object.keys(group.tools).length,
      button: true,
      visible: true,
      onChange: onTool,
    };
  });
  Hooks.on("renderSceneControls", (_app, html) => {
    if (seesTruth(game.user)) bindSuiteToolClicks(html, { [TOOL]: onTool });
  });
  registerQuickProvider({
    id: FEATURE_ID,
    order: 1,
    label: "GLCUT.quick.group",
    icon: "fa-solid fa-film",
    available: () => seesTruth(game.user) && readLibrary().length > 0,
    search: (query) => {
      const L = (k) => game.i18n.localize(k);
      return readLibrary()
        .map((c, i) => ({ c, i, score: foldText(query) ? matchScore(c.name || "", c.panels.map((p) => `${p.eyebrow} ${p.title} ${p.line}`).join(" "), query) : 1 }))
        .filter((r) => r.score > 0)
        .sort((a, b) => b.score - a.score || a.i - b.i)
        .slice(0, 12)
        .map(({ c }) => ({
          key: `cut:${c.id}`,
          title: c.name || L("GLCUT.untitled"),
          sub: game.i18n.format(c.panels.length === 1 ? "GLCUT.builder.panelCountOne" : "GLCUT.builder.panelCount", { n: c.panels.length }),
          img: c.panels.find((p) => p.src && !isVideo(p.src))?.src ?? null,
          icon: "fa-solid fa-film",
          actions: [
            { id: "play", label: L("GLCUT.quick.play"), icon: "fa-solid fa-play", mod: "" },
            { id: "preview", label: L("GLCUT.quick.preview"), icon: "fa-solid fa-eye", mod: "shift" },
            { id: "edit", label: L("GLCUT.quick.edit"), icon: "fa-solid fa-pen-ruler", mod: "ctrl" },
          ],
          async run(action) {
            if (action === "play") return play(c);
            if (action === "preview") return play(c, { preview: true });
            if (action === "edit") return openBuilder({ cutsceneId: c.id });
            return null;
          },
        }));
    },
  });
}

function onReady() {
  runtime.library = readLibrary;
  runtimeReady();
}

Suite.register({
  id: FEATURE_ID,
  title: "GLS.feature.cutscene.title",
  hint: "GLS.feature.cutscene.hint",
  icon: "fa-solid fa-film",
  settingPrefix: PREFIX,
  system: null,
  requires: [],
  core: false,
  defaultEnabled: false,

  registerSettings,
  onInit,
  onReady,
  api: {
    get current() { return runtime.current; },
    library: () => readLibrary(),
    play: (id, o) => { const c = readLibrary().find((x) => x.id === id); return c ? play(c, o) : false; },
    preview: (id) => { const c = readLibrary().find((x) => x.id === id); return c ? play(c, { preview: true }) : false; },
    next: () => runtime.next(),
    prev: () => runtime.prev(),
    end: () => runtime.end(),
    panic: () => panic(),
    open: (o) => openBuilder(o),
  },
});
