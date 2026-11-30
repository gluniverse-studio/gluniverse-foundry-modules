/**
 * The one seam on PF2e's own Treat Wounds, shared by every feature that reads it.
 *
 * PF2e 8.7.2 runs every Treat Wounds — the sheet's skill action, an inline
 * `[[/act treat-wounds]]` (Battle Medicine's card), `game.pf2e.actions.
 * treatWounds`, the HUD — through `TreatWoundsActionVariant#use`: it resolves
 * the healer, opens its `skill-action-prompt` dialog, rolls the check through
 * the Statistic and posts the healing. The variant class is not exported, but
 * every variant the action hands out shares its prototype, so the seam wraps
 * that prototype's `use` once (and never at import time).
 *
 * Breath and Blood redirects the Action object's own `use` (an own property,
 * actions.mjs installRedirects), which never reaches the variant: while it
 * owns Treat Wounds, nothing here runs.
 *
 * While a Treat Wounds runs, `currentTreatWounds()` names it — `{ actor, kind,
 * medicine }`, `kind` "battle" when the roll options say Battle Medicine — so
 * a render hook on PF2e's dialog knows whose dialog it is (Trueworld relabels
 * it). A feature may also put its own window in front of that dialog
 * (`setTreatPrompt`: the PF2e HUD's Treat Wounds window), which answers with
 * the `selection` PF2e would have asked for. When it resolves, every `onTreatWounds` listener is handed the context
 * and PF2e's results (`[{ actor, message, outcome, roll }]`, empty when the
 * dialog was closed). A caller may pass `medicine` (the patients it treats);
 * it is taken off the options before PF2e sees them.
 */

import { warn } from "./const.mjs";
import { isBattleMedicine } from "./pf2e-medicine.mjs";

const listeners = new Set();
/* the runs in progress, newest last: two Treat Wounds may overlap (two windows, a GM and a macro) and end in either order */
const runs = [];
let prompt = null;

/**
 * Put a window of the suite's in front of PF2e's prompt: `fn(ctx)` resolves to
 * PF2e's `selection` (`{ skill, rank, modifier, feats }`), null when the user
 * closed it (nothing is rolled), or undefined to let PF2e's prompt open after
 * all. Asked only when the caller passed no `selection` of its own. Returns an
 * off switch.
 */
export function setTreatPrompt(fn) {
  prompt = fn;
  return () => { if (prompt === fn) prompt = null; };
}
let installed = false;

/** The Treat Wounds running now, or null. */
export const currentTreatWounds = () => runs.at(-1) ?? null;

/** Hand `fn(ctx, results)` every Treat Wounds that resolves. Returns an off switch. */
export function onTreatWounds(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** PF2e's own healer resolution (`getSelectedActors` with the assigned fallback). */
function healerOf(opts) {
  const a = Array.isArray(opts?.actors) ? opts.actors[0] : opts?.actors;
  if (a) return a;
  const user = globalThis.game?.user;
  const tokens = user?.getActiveTokens?.() ?? [];
  const own = tokens.map((t) => t?.actor).find((x) => x && !x.isOfType?.("loot", "party"));
  return own ?? user?.character ?? null;
}

/** Install the seam. Idempotent; false when PF2e's Treat Wounds is not where 8.7 keeps it. */
export function installTreatSeam() {
  if (installed) return true;
  const action = globalThis.game?.pf2e?.actions?.get?.("treat-wounds");
  let proto = null;
  try { proto = Object.getPrototypeOf(action?.toActionVariant?.() ?? null); } catch { proto = null; }
  if (!proto || typeof proto.use !== "function") {
    warn("PF2e Treat Wounds seam: PF2e's Treat Wounds variant was not found; Battle Medicine immunity and the relabelled dialog are off");
    return false;
  }
  const original = proto.use;
  proto.use = async function glTreatWounds(args = {}, ...rest) {
    const { medicine = null, ...opts } = args ?? {};
    const ctx = { actor: healerOf(opts), kind: isBattleMedicine(opts.rollOptions) ? "battle" : "treat", medicine, options: opts };
    runs.push(ctx);
    let results;
    try {
      if (!opts.selection && prompt && ctx.actor) {
        const selection = await prompt(ctx);
        if (selection === null) return [];
        if (selection) opts.selection = selection;
      }
      results = await original.call(this, opts, ...rest);
    } finally {
      runs.splice(runs.indexOf(ctx), 1);
    }
    for (const fn of listeners) {
      try { await fn(ctx, Array.isArray(results) ? results : []); } catch (error) { warn("PF2e Treat Wounds seam: a listener failed", error); }
    }
    return results;
  };
  installed = true;
  return true;
}
