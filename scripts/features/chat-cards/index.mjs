/**
 * Chat Cards — suite adapter.
 *
 * Every message in the PF2e chat log in the suite's own look (GLOSSARY.md, "Chat Cards"): the
 * Degree and the number first, one Target Row per creature with what it takes and the button to
 * apply it, Turn Groups that keep a Strike, its damage and its saves under one header. PF2e only.
 * Stands down beside Dorako UI, which restyles the same log.
 *
 * Nothing runs at import: every hook is wired in `onInit` / `onReady`, so a disabled feature leaves
 * PF2e's chat exactly as it was.
 */

import { Suite } from "../../core/registry.mjs";
import { CSS, FEATURE_ID, PREFIX } from "./constants.mjs";
import { registerSettings } from "./settings.mjs";
import { applyDensity, dorakoActive, onCreate, onDelete, onPreCreate, onRender, onSettingChange, onUpdate, redrawAll, scheduleRegroup } from "./host.mjs";
import { noteTaken } from "./apply.mjs";
import * as Read from "./read.mjs";
import { installTreatHold } from "../../core/pf2e-treat-seam.mjs";
import { bindCreationFlags } from "../../core/pf2e-message-flags.mjs";

Suite.register({
  id: FEATURE_ID,
  title: "GLS.feature.chat-cards.title",
  hint: "GLS.feature.chat-cards.hint",
  icon: "fa-solid fa-comment-dots",
  settingPrefix: PREFIX,
  system: "pf2e",
  requires: [],
  // The card speaks v14's chat API (`renderChatMessageHTML`, message modes).
  minimumGeneration: 14,
  core: false,
  defaultEnabled: false,

  registerSettings() { registerSettings({ onDensity: applyDensity }); },

  onInit() {
    Hooks.on("preCreateChatMessage", onPreCreate);
    // the targets and the turn, recorded once however many readers are on (the stream's too)
    bindCreationFlags();
    // what got through: PF2e passes it to its own actor update, between Apply and its message
    Hooks.on("preUpdateActor", noteTaken);
    Hooks.on("renderChatMessageHTML", onRender);
  },

  onReady() {
    // PF2e posts Treat Wounds' healing beside the check's d20: hold it until the d20 lands
    installTreatHold();
    if (dorakoActive()) {
      if (game.user.isGM) ui.notifications?.warn(game.i18n.localize("GLCC.warn.dorako"));
      return;
    }
    document.body.classList.add(CSS.bodyOn);
    applyDensity();
    Hooks.on("createChatMessage", onCreate);
    Hooks.on("updateChatMessage", onUpdate);
    Hooks.on("deleteChatMessage", onDelete);
    Hooks.on("renderChatLog", scheduleRegroup);
    // a Creaturedex reveal may open why a creature took what it took
    Hooks.on("updateSetting", onSettingChange);
    // The log's first draw happens before ready, which onRender leaves to PF2e: draw it now.
    redrawAll();
  },

  api: { read: Read }
});
