/**
 * Trauma — the strip on a character sheet.
 *
 * Everyone who can open the sheet reads the count, the pips and what Hit
 * Points recover to. The −/+ pair is drawn only for a GM who sees the truth
 * (`seesTruth()`, never `isGM`: the stream login holds GM rights and the
 * players watch it), and a press asks again before it writes.
 *
 * PF2e's character sheet is AppV1, so the render hook hands over jQuery; an
 * AppV2 sheet hands over an element. Both are handled. The sheet re-renders on
 * every actor update, which redraws the strip.
 */

import { warn } from "../../core/const.mjs";
import { seesTruth } from "../../core/gm-authority.mjs";
import { pcVitality } from "./vitality.mjs";
import { stripHTML } from "./view.mjs";
import { adjustTrauma } from "./store.mjs";

const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));

/** Where the strip goes, first match wins: the top of the sheet's main tab. */
export const SLOTS = Object.freeze(['.tab[data-tab="character"]', '.tab[data-tab="main"]', ".sheet-body", "section.window-content form", "form"]);

let _active = () => false;

export function stripModel(actor, user = game.user) {
  const v = pcVitality(actor);
  if (!v) return null;
  return { actorId: actor.id, controls: seesTruth(user), trauma: v.trauma, traumaDoomed: v.traumaDoomed, penalty: v.penalty, base: v.base, ceiling: v.ceiling };
}

function inject(app, html) {
  try {
    if (!_active()) return;
    const actor = app?.actor ?? app?.document;
    if (actor?.type !== "character") return;
    const root = html instanceof HTMLElement ? html : html?.[0] ?? app.element?.[0] ?? app.element;
    if (!root?.querySelector) return;
    root.querySelectorAll(".gltr-strip").forEach((n) => n.remove());
    const slot = SLOTS.map((s) => root.querySelector(s)).find(Boolean);
    if (!slot) return;
    slot.insertAdjacentHTML("afterbegin", stripHTML(stripModel(actor), t));
    const strip = slot.querySelector(":scope > .gltr-strip");
    strip?.addEventListener("click", (event) => {
      const btn = event.target.closest?.("button[data-gltr]");
      if (!btn || btn.disabled) return;
      event.preventDefault();
      event.stopPropagation();
      if (!seesTruth()) return;
      btn.disabled = true;
      adjustTrauma(actor, btn.dataset.gltr === "add" ? 1 : -1)
        .catch((error) => warn("trauma | could not change the Trauma", error))
        .finally(() => { if (btn.isConnected) btn.disabled = false; });
    });
  } catch (error) {
    warn("trauma | could not draw the sheet strip", error);
  }
}

export function installPanel({ active }) {
  _active = active;
  Hooks.on("renderActorSheet", inject);
  Hooks.on("renderActorSheetV2", inject);
}
