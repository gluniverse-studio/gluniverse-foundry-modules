/**
 * PF2e HUD (`pf2e-rail`) — suite adapter.
 *
 * A bottom rail for playing a PF2e turn without the sheet: the character on a
 * plinth, vitals, strikes, a tabbed deck and the skill finder; on the GM's
 * screen the creature or hazard panel and a hand of every non-PC token. The
 * design is docs/adr/0013-pf2e-rail-skin.md; the wiring docs/PF2E_RAIL.md.
 *
 * Nothing at import time. The rail mounts in onReady, and only where
 * `shouldMount` says so: never on the stream login, never beside reonZ's
 * pf2e-hud (the GM is told once).
 */
import { Suite } from "../../core/registry.mjs";
import { SUITE_ID, warn } from "../../core/const.mjs";
import { FEATURE_ID, PREFIX } from "./const.mjs";
import { registerSettings } from "./settings.mjs";
import { registerPinMenu } from "./pin-menu.mjs";
import { shouldMount } from "./subject.mjs";
import { RailHost } from "./host.mjs";
import { registerFramePanel } from "./frame-panel.mjs";
import { isConfiguredStreamUser } from "../stream/settings.js";
import { captureForms, installMirror, watchKits } from "./kits/act.mjs";
import { installExploitSkin } from "./kits/ev-choice.mjs";
import { installMedicine } from "./medicine.mjs";
import { installTreatDialog } from "./treat-dialog.mjs";
import { installFrequencyHold } from "../../core/pf2e-frequency.mjs";
import { installThralls } from "./kits/dedication-act.mjs";
import { installTreatCondition } from "./treat-condition.mjs";

let host = null;


/** The stream login is read through the stream feature's own setting, which
 *  is registered whether or not that feature is on. */
const isStream = () => {
  try { return isConfiguredStreamUser(game.user); } catch { return false; }
};

Suite.register({
  id: FEATURE_ID,
  title: "GLS.feature.pf2e-rail.title",
  hint: "GLS.feature.pf2e-rail.hint",
  icon: "fa-solid fa-diamond",
  settingPrefix: PREFIX,
  system: "pf2e",
  requires: [],
  core: false,
  defaultEnabled: false,
  registerSettings,

  /* the HUD's panel in the sheet header's framing dialog (initiative's crop
     button), so a portrait is framed for every surface from one place */
  onInit() {
    registerFramePanel();
    registerPinMenu({ mounted: () => !!host });
    /* R opens the breech of the rail's reload weapon (rebindable) */
    game.keybindings.register(SUITE_ID, "ph.openBreech", {
      name: "GLRAIL.kit.chamber.keyName", hint: "GLRAIL.kit.chamber.keyHint",
      editable: [{ key: "KeyR" }],
      onDown: () => !!host?.openBreech(),
    });
  },

  onReady() {
    const pf2eHud = !!game.modules.get("pf2e-hud")?.active;
    if (pf2eHud && game.user.isGM) ui.notifications?.warn(game.i18n.localize("GLRAIL.warn.pf2eHud"), { permanent: false });
    /* Panache from a bravado roll is written whether or not this client
       draws a rail: the player may be rolling from the sheet. */
    /* Battle Medicine's immunity is written whether or not this client draws
       a rail: the card's link is pressed from chat, and the GM writes for a
       player who may not update the patient (medicine.mjs). */
    if (game.system.id === "pf2e") { try { installMedicine(); } catch (e) { warn("PF2e HUD | medicine", e); } }
    /* Out of combat there are no rounds: a turn or round frequency used
       there (Shift Immanence, from the rail or the sheet) spends nothing
       (core/pf2e-frequency.mjs). Every client, rail or not: the update is
       stripped on the client that writes it. */
    if (game.system.id === "pf2e") installFrequencyHold();
    /* Mirror's Reflection is stood up and taken down by the authority GM,
       rail or not (kits/act.mjs installMirror) */
    if (game.system.id === "pf2e") { try { installMirror(); } catch (e) { warn("PF2e HUD | reflection", e); } }
    /* thralls (kits/dedication-act.mjs): the authority GM raises, spends and
       sweeps them for every caster, rail or not */
    if (game.system.id === "pf2e") { try { installThralls(); } catch (e) { warn("PF2e HUD | thralls", e); } }
    /* Treat Condition's answer is the GM's, pressed on the roll's card (treat-condition.mjs) */
    if (game.system.id === "pf2e") { try { installTreatCondition(); } catch (e) { warn("PF2e HUD | treat condition", e); } }
    if (game.system.id === "pf2e") watchKits({ stream: isStream(), onDeedSpent: (actor, message) => host?.deedSpent(actor, message), onSave: (message) => host?.stunSave(message) });
    if (!shouldMount({ system: game.system.id, stream: isStream(), pf2eHud })) return;
    if (game.pf2eThaumVuln?.exploitVuln) installExploitSkin();
    host = new RailHost({ stream: isStream() });
    try { host.mount(); } catch (e) { warn("PF2e HUD | mount", e); }
    /* the window answers for PF2e's prompt only where a rail is drawn: the
       stream login and a pf2e-hud world keep PF2e's own (or Flatfinder's) */
    if (game.system.id === "pf2e") { try { installTreatDialog(); } catch (e) { warn("PF2e HUD | Treat Wounds window", e); } }
  },

  api: {
    get host() { return host; },
    /** Capture a weapon's forms from the copies a player made of it (a GM's
     *  capture archives the copies to a world folder); see kits/act.mjs. */
    captureForms,
  },
});
