/**
 * GLUniverse Suite — feature adapter for "pf2e-solo" (Solo Monsters).
 *
 * A solo is one PF2e NPC built to fight a whole party alone: a Break Gauge
 * with weak points on the initiative rail's own gauge and Broken, states its
 * abilities switch on, recharges, phases and legendary actions
 * (docs/SOLO.md, docs/adr/0032-solo-monsters.md). Zero import-time side
 * effects: the wrapper, the hooks, the rail decoration and the buttons are
 * installed in onInit / onReady only while the feature is on.
 *
 * Needs the initiative feature: Broken, the gauge and the rail are its.
 */

import { Suite } from "../../core/registry.mjs";
import { SUITE_ID, warn } from "../../core/const.mjs";
import { seesTruth } from "../../core/gm-authority.mjs";
import { registerRailDecor } from "../../core/rail-decor.mjs";
import { sheetTool } from "../../core/sheet-tools.mjs";
import { FEATURE_ID, PREFIX, SETTINGS } from "./constants.mjs";
import { isSoloProfile, soloXpFactor } from "./profile.mjs";
import { railHTML, railModel } from "./view.mjs";
import {
  appliedOf, conditionsOf, dormantItems, isSolo, knownOf, liveOf, profileOf, rail, resetEncounter, enterPhase, undoPhase, writeProfile,
} from "./store.mjs";
import { installDetect, readyDetect } from "./detect.mjs";
import { installTurns, spendFromPrompt } from "./turns.mjs";
import { installPrompt } from "./prompt.mjs";
import { openConsole, openProfile } from "./apps.mjs";

let LIVE = false;

const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const setting = (key, d) => { try { return game.settings.get(SUITE_ID, key); } catch { return d; } };

function registerSettings() {
  const rerender = () => { try { rail()?.refresh?.(); } catch { /* the rail may be off */ } };
  game.settings.register(SUITE_ID, SETTINGS.automation, {
    name: "GLSOLO.settings.automation.name", hint: "GLSOLO.settings.automation.hint",
    scope: "world", config: true, type: Boolean, default: true,
  });
  game.settings.register(SUITE_ID, SETTINGS.showLegendary, {
    name: "GLSOLO.settings.showLegendary.name", hint: "GLSOLO.settings.showLegendary.hint",
    scope: "world", config: true, type: Boolean, default: true, onChange: rerender,
  });
  game.settings.register(SUITE_ID, SETTINGS.resetPrompt, {
    name: "GLSOLO.settings.resetPrompt.name", hint: "GLSOLO.settings.resetPrompt.hint",
    scope: "world", config: true, type: Boolean, default: true,
  });
}

/* ── The rail ────────────────────────────────────────────────────────── */

/** What this viewer sees of a solo on its rail card (core/rail-decor.mjs). */
function decorFor(combatant) {
  const actor = combatant?.actor;
  if (!LIVE || !actor || actor.type !== "npc") return null;
  const profile = profileOf(actor);
  if (!isSoloProfile(profile)) return null;
  const api = rail();
  const model = railModel({
    profile, live: liveOf(combatant), known: knownOf(actor), applied: appliedOf(actor),
    truth: seesTruth(), showLegendary: setting(SETTINGS.showLegendary, true) !== false,
    broken: !!api?.guardBroken?.(combatant), conditions: conditionsOf(actor),
    round: combatant.combat?.round ?? 0,
  });
  return { size: "boss", classes: ["glsolo-card"], strip: railHTML(model, L) };
}

/** A GM's click on a solo's strip opens its console. */
function onStripClick(event) {
  const strip = event.target?.closest?.("[data-glsolo-strip]");
  if (!strip || !seesTruth()) return;
  const id = strip.closest("[data-combatant-id]")?.dataset?.combatantId;
  const c = id ? game.combat?.combatants?.get(id) : null;
  if (c?.actor) openConsole(c.actor);
}

/* ── Ways in ─────────────────────────────────────────────────────────── */

function registerSheetTools() {
  Hooks.on("getActorSheetHeaderButtons", (app, buttons) => {
    if (!seesTruth()) return;
    const actor = app?.actor ?? app?.document ?? null;
    if (actor?.type !== "npc") return;
    buttons.unshift(sheetTool({ class: "glsolo-profile-open", icon: "fa-solid fa-dragon", label: L("GLSOLO.sheet.profile"), onclick: () => openProfile(actor) }));
    if (isSolo(actor)) buttons.unshift(sheetTool({ class: "glsolo-console-open", icon: "fa-solid fa-gauge-high", label: L("GLSOLO.sheet.console"), onclick: () => openConsole(actor) }));
  });
}

function registerTokenHud() {
  Hooks.on("renderTokenHUD", (hud, html) => {
    try {
      if (!seesTruth()) return;
      const actor = hud?.object?.actor ?? null;
      if (!actor || !isSolo(actor)) return;
      const root = html instanceof HTMLElement ? html : html?.[0] ?? null;
      const column = root?.querySelector(".col.right") ?? root?.querySelector(".control-icons");
      if (!column) return;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "control-icon glsolo-hud";
      button.dataset.tooltip = L("GLSOLO.sheet.console");
      button.setAttribute("aria-label", L("GLSOLO.sheet.console"));
      button.innerHTML = '<i class="fa-solid fa-gauge-high"></i>';
      button.addEventListener("click", () => openConsole(actor));
      column.append(button);
    } catch (error) {
      warn("pf2e-solo | could not add the token HUD button", error);
    }
  });
}

function onInit() {
  LIVE = game.system?.id === "pf2e";
  if (!LIVE) return;
  const active = () => LIVE;
  installDetect({ active, automation: () => setting(SETTINGS.automation, true) !== false });
  installTurns({ active });
  installPrompt({ spend: spendFromPrompt });
  registerRailDecor(FEATURE_ID, decorFor);
  registerSheetTools();
  registerTokenHud();
}

function onReady() {
  if (!LIVE) return;
  readyDetect();
  document.addEventListener("click", onStripClick);
  rail()?.refresh?.();
}

/**
 * `game.modules.get(SUITE_ID).api.features["pf2e-solo"]`. The stat block
 * importer hands a parsed profile over through `importProfile` and reads one
 * back through `profileOf` (and the abilities a phase has not brought in
 * yet through `dormantItems`) for export; it touches no `solo.*` flag itself.
 */
const api = Object.freeze({
  enabled: () => LIVE,
  profileOf: (actor) => (actor ? profileOf(actor) : null),
  dormantItems: (actor) => (actor && seesTruth() ? dormantItems(actor) : []),
  importProfile: (actor, profile) => (LIVE && seesTruth() ? writeProfile(actor, profile) : Promise.resolve(null)),
  openConsole: (actor) => (LIVE ? openConsole(actor) : null),
  openProfile: (actor) => (LIVE ? openProfile(actor) : null),
  enterPhase: (actor, id) => (LIVE ? enterPhase(actor, id) : Promise.resolve(null)),
  undoPhase: (actor, id) => (LIVE ? undoPhase(actor, id) : Promise.resolve(null)),
  reset: (actor) => (LIVE ? resetEncounter(actor) : Promise.resolve()),
  xpFactor: soloXpFactor,
});

Suite.register({
  id: FEATURE_ID,
  title: "GLS.feature.pf2e-solo.title",
  hint: "GLS.feature.pf2e-solo.hint",
  icon: "fa-solid fa-dragon",
  settingPrefix: PREFIX,
  system: "pf2e",
  requires: [],
  requiresFeature: "initiative",
  core: false,
  defaultEnabled: false,
  registerSettings,
  onInit,
  onReady,
  api,
});
