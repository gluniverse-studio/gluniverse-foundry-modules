/**
 * GLUniverse Suite — feature adapter for "trueworld" (Trueworld PF2e v2.0).
 *
 * Zero import-time side effects: every Hook, wrapper, socket listener and UI
 * surface is installed only inside `onInit` / `onReady` when the feature is
 * enabled in a PF2e world.
 */

import { Suite } from "../../core/registry.mjs";
import { SUITE_ID, warn } from "../../core/const.mjs";
import { onSocket } from "../../core/socket.mjs";
import { isAuthority, seesTruth } from "../../core/gm-authority.mjs";
import { ensureSuiteGroup, bindSuiteToolClicks } from "../../core/scene-controls.mjs";
import { FEATURE_ID, PREFIX, SOCKET_ACTIONS } from "./constants.mjs";
import { registerSettings } from "./settings.mjs";
import * as rules from "./rules.mjs";
import * as actors from "./actors.mjs";
import * as damage from "./damage.mjs";
import * as checks from "./checks.mjs";
import * as combat from "./combat.mjs";
import * as chat from "./chat.mjs";
import * as setup from "./setup.mjs";
import * as app from "./app.mjs";
import * as panel from "./panel.mjs";
import * as pc from "./pc-automation.mjs";
import * as pcRules from "./pc-rules.mjs";
import * as medicine from "./medicine.mjs";

let LIVE = false;
const TOOL = "gltw-open";

// The writer is the designated GM among those who see the truth: the stream
// login (a GM the players watch) is the authority only when no other GM is online.
const isActiveGM = () => isAuthority();

function onSettingChange() {
  if (!LIVE) return;
  actors.resetPreparedCharacters();
  app.refreshWindow();
  combat.redrawSoon();
}

/**
 * Authorized socket dispatcher (exported for unit/security testing).
 * Verifies server-attested `meta.attested` sender permissions before every mutation.
 */
export async function handleSocketMessage(payload, _claimed, meta) {
  if (!payload || typeof payload !== "object" || !meta?.attested) return false;
  if (!isActiveGM()) return false;
  const sender = game.users?.get?.(meta.attested);
  if (!sender) return false;

  try {
    switch (payload.action) {
      case SOCKET_ACTIONS.commitTrauma: {
        // `commitTraumaEvent` verifies `sender.isGM || actor.testUserPermission(sender, "OWNER")`
        // and derives authoritative undo snapshots on the GM (ignoring client-provided snapshots).
        const res = await damage.commitTraumaEvent(payload, { attestedUserId: meta.attested });
        return !!res;
      }
      case SOCKET_ACTIONS.commitPartDamage: {
        if (!sender.isGM) return false;
        const boss = await globalThis.fromUuid?.(payload.bossUuid);
        if (!boss || !actors.isApex(boss)) return false;
        const amt = Math.trunc(Number(payload.amount) || 0);
        if (amt <= 0 || amt > 500) return false;
        return !!(await actors.damageBossPart(boss, payload.partUid, amt));
      }
      case SOCKET_ACTIONS.requestUndo: {
        if (!sender.isGM) return false;
        const res = await damage.undoEvent(payload.eventId, { force: !!payload.force });
        return !!res?.ok;
      }
      case SOCKET_ACTIONS.soloSaveOutcome: {
        // A co-GM (or a player rolling a creature they own) reports a save the
        // authority could not see, so an Incapacitation critical failure still
        // bypasses the Solo cap when the condition lands on this client.
        const actorUuid = typeof payload.actorUuid === "string" ? payload.actorUuid : null;
        if (!actorUuid || !combat.SAVE_DEGREES.includes(payload.degree)) return false;
        if (!sender.isGM) {
          const actor = await globalThis.fromUuid?.(actorUuid);
          if (!actor?.testUserPermission?.(sender, "OWNER")) return false;
        }
        combat.recordSoloSaveOutcome({ actorUuid, degree: payload.degree, isIncapacitation: !!payload.isIncapacitation });
        return true;
      }
      case SOCKET_ACTIONS.syncApexTelegraph: {
        if (!sender.isGM) return false;
        const boss = await globalThis.fromUuid?.(payload.bossUuid);
        if (!boss) return false;
        return !!(await combat.telegraphSignature(boss, payload.templateId, { linkedPartUid: payload.linkedPartUid ?? null }));
      }
      default:
        return false;
    }
  } catch (error) {
    warn("trueworld | socket action failed", error);
    return false;
  }
}

function onInit() {
  LIVE = true;

  actors.installPrepare({ active: () => LIVE });
  damage.installDamage({ active: () => LIVE });
  panel.installPanel({ active: () => LIVE });
  pc.installPcAutomation({ active: () => LIVE });

  Hooks.on("createActor", actors.onCreateActor);
  Hooks.on("createItem", actors.onCreateItem);
  Hooks.on("updateActor", actors.onUpdateActorLevel);
  Hooks.on("updateActor", (actor) => {
    combat.redrawSoon(actor);
    app.refreshWindow();
  });
  Hooks.on("createItem", combat.onCreateItemSolo);
  Hooks.on("updateItem", combat.onUpdateItemSolo);

  // Not `combatStart`: it fires only on the client that pressed Begin, and before
  // the round is written. Every client hears the round go to 1; the authority locks.
  Hooks.on("updateCombat", combat.onUpdateCombatSolo);
  Hooks.on("combatTurnChange", combat.onCombatTurnChange);
  Hooks.on("renderCombatTracker", (tracker, html) =>
    combat.onRenderCombatTracker(tracker, html, { open: app.openWindow }),
  );
  Hooks.on("renderChatMessageHTML", chat.onRenderChatMessage);

  Hooks.on("getSceneControlButtons", (controls) => {
    if (!seesTruth()) return;
    const group = ensureSuiteGroup(controls);
    if (!group) return;
    group.tools[TOOL] = {
      name: TOOL,
      title: "GLTW.tool",
      icon: "fa-solid fa-compass",
      button: true,
      order: 72,
      onChange: () => app.openWindow(),
    };
  });
  Hooks.on("renderSceneControls", (_app, html) => {
    if (seesTruth()) bindSuiteToolClicks(html, { [TOOL]: () => app.openWindow() });
  });
}

function onReady() {
  if (!LIVE) return;

  damage.readyDamage();
  checks.registerCheckWrapper();
  actors.resetPreparedCharacters();

  onSocket(FEATURE_ID, handleSocketMessage);
  // PF2e's Treat Wounds dialog, relabelled to the DCs and healing Trueworld rolls (medicine.mjs).
  medicine.installTreatPrompt({ live: () => LIVE, heals: () => pc.pcRulesOn(), t: (k, d) => (d ? game.i18n.format(k, d) : game.i18n.localize(k)) });

  if (isActiveGM()) {
    actors.repairBakedAdjustments()
      .then((n) => n && seesTruth() && ui.notifications?.info(game.i18n.format("GLTW.notify.eliteRepaired", { count: n })))
      .catch((error) => warn("trueworld | Elite/Weak repair failed", error));
  }

  setup.promptSetup(app.openWindow).catch((error) => warn("trueworld | setup prompt failed", error));
}

/** Public API exposed on `game.modules.get(SUITE_ID).api.features.trueworld`. */
const api = Object.freeze({
  openWindow: (tab) => (LIVE ? app.openWindow(tab) : null),
  convertActor: (actor, opts) => (LIVE ? actors.convertActor(actor, opts) : Promise.resolve(false)),
  revertActor: (actor, opts) => (LIVE ? actors.revertActor(actor, opts) : Promise.resolve(false)),
  // Stat Block Import: create with `{ twDeferConvert: true }`, then convertImported
  // once the items exist; an update of an existing creature runs inside withPrintedNumbers.
  convertImported: (actor) => (LIVE ? actors.convertImported(actor) : Promise.resolve(false)),
  withPrintedNumbers: (actor, write) => (LIVE ? actors.withPrintedNumbers(actor, write) : write()),
  convertAllWorldNpcs: () => (LIVE ? actors.convertAllWorldNpcs() : Promise.resolve(0)),
  toggleApex: (actor, on) => (LIVE ? actors.toggleApex(actor, on) : Promise.resolve(false)),
  addBossPart: (actor, templateId) => (LIVE ? actors.addBossPart(actor, templateId) : Promise.resolve(false)),
  damageBossPart: (actor, partUid, amount) => (LIVE ? actors.damageBossPart(actor, partUid, amount) : Promise.resolve(null)),
  telegraphSignature: (actor, templateId, opts) => (LIVE ? combat.telegraphSignature(actor, templateId, opts) : Promise.resolve(null)),
  cancelSignature: (actor, reason) => (LIVE ? combat.cancelSignature(actor, reason) : Promise.resolve(false)),
  adjustTrauma: (actor, delta, opts) => (LIVE ? actors.adjustTrauma(actor, delta, opts) : Promise.resolve(null)),
  applyOverchannel: (actor, rank) => (LIVE ? actors.applyOverchannel(actor, rank) : Promise.resolve(false)),
  runOvernightRest: (list, opts) => (LIVE ? actors.runOvernightRest(list, opts) : Promise.resolve([])),
  undoEvent: (eventId, opts) => (LIVE ? damage.undoEvent(eventId, opts) : Promise.resolve({ ok: false })),
  rules,
  pcRules,
});

Suite.register({
  id: FEATURE_ID,
  title: "GLS.feature.trueworld.title",
  hint: "GLS.feature.trueworld.hint",
  icon: "fa-solid fa-compass",
  settingPrefix: PREFIX,
  system: "pf2e",
  requires: [],
  core: false,
  defaultEnabled: false,
  registerSettings() {
    registerSettings(onSettingChange);
  },
  onInit,
  onReady,
  api,
});

export { SUITE_ID };
