/**
 * PF2e HUD — the GM's pin, from the Actors directory.
 *
 * Wired from the adapter's onInit, so a disabled feature adds nothing.
 */
import { SUITE_ID } from "../../core/const.mjs";
import { SETTINGS, setting } from "./settings.mjs";

/** The Actors directory's right-click: a GM pins a character, a creature or a
 *  hazard to their HUD without a token on the board (prep, or a creature
 *  still off the map). The pin is the same client setting the plinth's pin
 *  button writes (`ph.pinned`). v13 renamed the hook, so both names are
 *  registered, and a fresh entry goes into each menu (ContextMenu writes
 *  `entry.element` onto the object it renders). */
export function registerPinMenu({ mounted = () => true } = {}) {
  const PINNABLE = new Set(["character", "npc", "hazard"]);
  const actorOf = (target) => {
    const li = target instanceof HTMLElement ? target : target?.[0];
    return game.actors?.get(li?.dataset?.entryId ?? li?.dataset?.documentId) ?? null;
  };
  const pinnedTo = (a) => !!a && setting(SETTINGS.pinned, "") === a.uuid;
  const entries = () => [
    { name: "GLRAIL.pin.menuPin", icon: '<i class="fa-solid fa-thumbtack"></i>',
      condition: (target) => { const a = actorOf(target); return !!game.user?.isGM && mounted() && !!a && PINNABLE.has(a.type) && (a.type === "character" || setting(SETTINGS.gmRail, true)) && !pinnedTo(a); },
      callback: (target) => { const a = actorOf(target); return a ? game.settings.set(SUITE_ID, SETTINGS.pinned, a.uuid) : null; } },
    { name: "GLRAIL.pin.menuUnpin", icon: '<i class="fa-solid fa-thumbtack-slash"></i>',
      condition: (target) => !!game.user?.isGM && pinnedTo(actorOf(target)),
      callback: () => game.settings.set(SUITE_ID, SETTINGS.pinned, "") },
  ];
  const add = (options) => { if (!options.some((o) => o.name === "GLRAIL.pin.menuPin")) options.push(...entries()); };
  Hooks.on("getActorDirectoryEntryContext", (_html, options) => add(options));
  Hooks.on("getActorContextOptions", (_app, options) => add(options));
}
