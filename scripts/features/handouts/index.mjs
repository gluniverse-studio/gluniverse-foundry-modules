import { SUITE_ID, warn } from "../../core/const.mjs";
import { isStreamLogin, seesTruth } from "../../core/gm-authority.mjs";
import { registerQuickProvider } from "../../core/quick-palette.mjs";
import { Suite } from "../../core/registry.mjs";
import { bindSuiteToolClicks, ensureSuiteGroup } from "../../core/scene-controls.mjs";
import { foldText, matchScore } from "../../core/util.mjs";
import { FEATURE_ID, HOOK_VIEW, PREFIX, SETTINGS } from "./constants.mjs";

/**
 * Handouts and the Desk (docs/HANDOUTS.md, docs/adr/0034).
 *
 * What has not been given is never in a document, a flag or a setting: Foundry sends every one
 * of those to every browser. The screens load when they are first needed.
 */

const TOOLS = { maker: "glho-maker", desk: "glho-desk" };
const safe = (job) => job.catch((e) => warn("handouts | a screen could not open", e));
const makerApp = () => import("./ui/maker.mjs");
const deskApp = () => import("./ui/desk.mjs");

const DEDUPE_MS = 250;
const once = (fn) => { let last = -Infinity; return () => { const now = performance.now(); if (now - last < DEDUPE_MS) return; last = now; fn(); }; };
const toggleMaker = once(() => { if (seesTruth(game.user)) safe(makerApp().then((m) => m.toggleMaker())); });
const toggleDesk = once(() => { if (!isStreamLogin(game.user)) safe(deskApp().then((m) => m.toggle())); });

function registerSettings() {
  const seen = () => Hooks.callAll(HOOK_VIEW);
  const set = (key, scope, type, def, onChange) => game.settings.register(SUITE_ID, key, { scope, config: false, type, default: def, ...(onChange ? { onChange } : {}) });
  set(SETTINGS.party, "world", Object, {}, seen);
  set(SETTINGS.layout, "world", Object, {}, seen);
  set(SETTINGS.lying, "world", Array, [], seen);
  set(SETTINGS.tabAt, "client", Number, 0.5);
  game.settings.register(SUITE_ID, SETTINGS.tab, { scope: "client", config: true, type: Boolean, default: true, name: "GLHO.settings.tab", hint: "GLHO.settings.tabHint", onChange: seen });
  set(SETTINGS.plain, "client", Boolean, false);
}

function onInit() {
  const key = (id, name, editable, run, restricted = false) => {
    try {
      game.keybindings.register(SUITE_ID, id, { name, hint: `${name}Hint`, editable, restricted, onDown: () => { run(); return true; } });
    } catch (e) { warn(`handouts | keybinding ${id}`, e); }
  };
  key("ho.desk", "GLHO.keys.desk", [{ key: "KeyJ" }], toggleDesk);
  key("ho.maker", "GLHO.keys.maker", [{ key: "KeyJ", modifiers: ["Shift"] }], toggleMaker, true);

  Hooks.on("getSceneControlButtons", (controls) => {
    if (isStreamLogin(game.user)) return;
    const group = ensureSuiteGroup(controls);
    if (!group) return;
    const tool = (name, title, icon, onChange) => { group.tools[name] = { name, title, icon, order: Object.keys(group.tools).length, button: true, visible: true, onChange }; };
    if (seesTruth(game.user)) tool(TOOLS.maker, "GLHO.controls.maker", "fa-solid fa-scroll", toggleMaker);
    tool(TOOLS.desk, "GLHO.controls.desk", "fa-solid fa-table", toggleDesk);
  });
  Hooks.on("renderSceneControls", (_app, html) => bindSuiteToolClicks(html, { [TOOLS.maker]: toggleMaker, [TOOLS.desk]: toggleDesk }));

  registerQuickProvider({
    id: FEATURE_ID, order: 2, label: "GLHO.quick.group", icon: "fa-solid fa-scroll",
    available: () => seesTruth(game.user) && !!runtime?.view.state && Object.keys(runtime.view.state.handouts).length > 0,
    search: (query) => {
      const L = (k) => game.i18n.localize(k);
      const { view, titleOf } = runtime;
      return Object.values(view.state.handouts).map((h) => ({ h, title: titleOf(h) }))
        .map((r) => ({ ...r, score: foldText(query) ? matchScore(r.title, `${r.title} ${r.h.from}`, query) : 1 }))
        .filter((r) => r.score > 0).sort((a, b) => b.score - a.score || b.h.at - a.h.at).slice(0, 12)
        .map(({ h, title }) => ({
          key: `ho:${h.id}`, title, sub: h.from || L(`GLHO.tpl.${h.pages[0].front.t}.name`), icon: "fa-solid fa-scroll",
          actions: [
            { id: "show", label: L("GLHO.quick.show"), icon: "fa-solid fa-users", mod: "" },
            { id: "edit", label: L("GLHO.quick.edit"), icon: "fa-solid fa-pen-nib", mod: "shift" },
            { id: "leave", label: L("GLHO.quick.leave"), icon: "fa-solid fa-location-dot", mod: "ctrl" },
          ],
          async run(action) {
            const m = await makerApp();
            return action === "edit" ? m.openMaker({ id: h.id }) : m.give(h.id, action);
          },
        }));
    },
  });
}

let runtime = null;
async function onReady() {
  runtime = await import("./runtime.mjs");
  const [{ news, still }, hand, lying, tab] = await Promise.all([import("./ui/news.mjs"), import("./ui/hand.mjs"), import("./ui/lying.mjs"), import("./ui/tab.mjs")]);
  runtime.onNews(news);
  Hooks.on(HOOK_VIEW, () => { hand.refresh(); still(); });
  await runtime.start();
  if (!isStreamLogin(game.user)) lying.start();
  tab.start();
}

Suite.register({
  id: FEATURE_ID,
  title: "GLS.feature.handouts.title",
  hint: "GLS.feature.handouts.hint",
  icon: "fa-solid fa-scroll",
  settingPrefix: PREFIX,
  system: null,
  requires: [],
  core: false,
  defaultEnabled: false,

  registerSettings,
  onInit,
  onReady,
  api: {
    desk: () => toggleDesk(),
    open: (o) => makerApp().then((m) => m.openMaker(o)),
    give: (id, how, users) => makerApp().then((m) => m.give(id, how, users)),
    list: () => (seesTruth(game.user) ? Object.values(runtime?.view.state?.handouts ?? {}).map((h) => ({ id: h.id, name: runtime.titleOf(h) })) : []),
  },
});
