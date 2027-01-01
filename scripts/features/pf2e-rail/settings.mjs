/**
 * PF2e HUD — settings and stored keys. Every key is `ph.`.
 *
 * What is stored, and where:
 *   - the portrait's frame: the ACTOR flag `ph.frame` (`{ x, y, scale }`),
 *     the owner's, so every screen that draws the plinth draws it framed;
 *   - the skill finder's pins: the USER flag `ph.pins`, `{ [actorId]: slug[] }`,
 *     so a player's pins follow them to another computer and a GM's pins
 *     for one creature never crowd another's;
 *   - whether the rail is folded, and the three preferences below: client
 *     settings, because they are about this screen;
 *   - the actor a GM pinned to their HUD (`ph.pinned`, a token or actor
 *     uuid, "" for none): a client setting, because a pin is about what
 *     this GM is looking at, never the table;
 *   - whether the exploration bar offers PF2e's standard activities to a
 *     character who lacks them: a world setting, the table's.
 * The action economy is stored nowhere (turn.mjs).
 */
import { SUITE_ID } from "../../core/const.mjs";

export const SETTINGS = Object.freeze({
  hideHotbar: "ph.hideHotbar",
  hidePlayers: "ph.hidePlayers",
  gmRail: "ph.gmRail",
  folded: "ph.folded",
  keepOpen: "ph.keepOpen",
  coreExploration: "ph.coreExploration",
  kitVolume: "ph.kitVolume",
  pinned: "ph.pinned",
  risks: "ph.risks",
});

export const FLAGS = Object.freeze({
  frame: "ph.frame",
  pins: "ph.pins",
});

export function registerSettings() {
  game.settings.register(SUITE_ID, SETTINGS.hideHotbar, {
    name: "GLRAIL.settings.hideHotbar.name",
    hint: "GLRAIL.settings.hideHotbar.hint",
    scope: "client", config: true, type: Boolean, default: true,
  });
  game.settings.register(SUITE_ID, SETTINGS.hidePlayers, {
    name: "GLRAIL.settings.hidePlayers.name",
    hint: "GLRAIL.settings.hidePlayers.hint",
    scope: "client", config: true, type: Boolean, default: true,
  });
  game.settings.register(SUITE_ID, SETTINGS.gmRail, {
    name: "GLRAIL.settings.gmRail.name",
    hint: "GLRAIL.settings.gmRail.hint",
    scope: "client", config: true, type: Boolean, default: true,
  });
  game.settings.register(SUITE_ID, SETTINGS.coreExploration, {
    name: "GLRAIL.settings.coreExploration.name",
    hint: "GLRAIL.settings.coreExploration.hint",
    scope: "world", config: true, type: Boolean, default: true,
  });
  game.settings.register(SUITE_ID, SETTINGS.keepOpen, {
    name: "GLRAIL.settings.keepOpen.name",
    hint: "GLRAIL.settings.keepOpen.hint",
    scope: "client", config: true, type: Boolean, default: false,
  });
  game.settings.register(SUITE_ID, SETTINGS.risks, {
    name: "GLRAIL.settings.risks.name",
    hint: "GLRAIL.settings.risks.hint",
    scope: "client", config: true, type: Boolean, default: true,
  });
  game.settings.register(SUITE_ID, SETTINGS.folded, { scope: "client", config: false, type: Boolean, default: false });
  game.settings.register(SUITE_ID, SETTINGS.pinned, { scope: "client", config: false, type: String, default: "" });
  /* the class kits' beats (kits/moments.mjs), on this client only */
  game.settings.register(SUITE_ID, SETTINGS.kitVolume, {
    name: "GLRAIL.settings.kitVolume.name",
    hint: "GLRAIL.settings.kitVolume.hint",
    scope: "client", config: true, type: Number, default: 0.5,
    range: { min: 0, max: 1, step: 0.05 },
  });
}

export const setting = (key, fallback) => {
  try { return game.settings.get(SUITE_ID, key); } catch { return fallback; }
};
