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
 * While a Treat Wounds runs, `currentTreatWounds()` names it — `{ actor, kind,
 * medicine }`, `kind` "battle" when the roll options say Battle Medicine — so
 * a render hook on PF2e's dialog knows whose dialog it is. A feature may also put its own window in front of that dialog
 * (`setTreatPrompt`: the PF2e HUD's Treat Wounds window), which answers with
 * the `selection` PF2e would have asked for. A ruleset may roll the check in
 * PF2e's place (`setTreatRoller`: Flatfinder's competence check), through
 * the action's own SingleCheckActionVariant#use, so the check is still a
 * PF2e skill check. When it resolves, every `onTreatWounds` listener is handed
 * the context and the results (`[{ actor, message, outcome, roll }]`, empty
 * when the dialog was closed). A caller may pass `medicine` (the patients it
 * treats); it is taken off the options before PF2e sees them.
 *
 * PF2e posts the healing roll (and Risky Surgery's) the moment the check's message
 * exists, so Dice So Nice throws the healing dice beside the d20 and the total is
 * on the table before the check lands. `installTreatHold()` holds those messages
 * back until the check's dice have settled on the poster's client.
 */

import { warn } from "./const.mjs";
import { isBattleMedicine } from "./pf2e-medicine.mjs";
import { diceSettled } from "./dice-wait.mjs";

const listeners = new Set();
/* the runs in progress, newest last: two Treat Wounds may overlap (two windows, a GM and a macro) and end in either order */
const runs = [];
let prompt = null;
let roller = null;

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
/**
 * Roll every Treat Wounds in PF2e's place: `fn(ctx, { rollCheck })` resolves to
 * the results (`[{ actor, message, outcome, roll }]`, `[]` for nothing rolled),
 * or undefined to let PF2e roll it after all. `rollCheck(options)` is the
 * action's own SingleCheckActionVariant#use: PF2e's Statistic, with the
 * action's roll options and traits, at whatever DC (or none) it is handed.
 * Asked after the prompt, so `ctx.options.selection` is the answer when a
 * window gave one. Returns an off switch.
 */
export function setTreatRoller(fn) {
  roller = fn;
  return () => { if (roller === fn) roller = null; };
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
  installTreatHold();
  const action = globalThis.game?.pf2e?.actions?.get?.("treat-wounds");
  let proto = null;
  try { proto = Object.getPrototypeOf(action?.toActionVariant?.() ?? null); } catch { proto = null; }
  if (!proto || typeof proto.use !== "function") {
    warn("PF2e Treat Wounds seam: PF2e's Treat Wounds variant was not found; Battle Medicine immunity and the relabelled dialog are off");
    return false;
  }
  const original = proto.use;
  /* the plain single-check variant TreatWoundsActionVariant extends */
  const checkUse = Object.getPrototypeOf(proto)?.use ?? null;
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
      if (roller && typeof checkUse === "function") {
        const rollCheck = (o) => checkUse.call(this, o);
        results = await roller(ctx, { rollCheck });
      }
      if (results === undefined) results = await original.call(this, opts, ...rest);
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

/* ── the healing waits for its check ─────────────────────────────────────── */

/** The create option a message carries once it has waited for its check (the hold lets it through). */
export const TREAT_HELD = "glTreatHeld";
const rollClassOf = (r) => {
  if (!r) return null;
  if (typeof r === "string") { try { return JSON.parse(r)?.class ?? null; } catch { return null; } }
  return r.class ?? r.constructor?.name ?? null;
};

/**
 * The check a Treat Wounds follow-up roll came from, or null. PF2e's
 * `treatWoundsMacroCallback` posts the healing (and Risky Surgery's damage)
 * with the check's own flags plus `pf2e.origin.messageId`, and a roll that is
 * not a CheckRoll. Pure over the message's data.
 */
export function treatFollowupOf(data) {
  const pf2e = data?.flags?.pf2e ?? null;
  const origin = pf2e?.origin?.messageId ?? null;
  if (!origin || typeof origin !== "string") return null;
  const opts = Array.isArray(pf2e?.context?.options) ? pf2e.context.options : [];
  if (!opts.includes("action:treat-wounds")) return null;
  const rolls = Array.isArray(data?.rolls) ? data.rolls : [];
  if (!rolls.length || rolls.some((r) => rollClassOf(r) === "CheckRoll")) return null;
  return origin;
}

/* per check: the chain its follow-ups are posted on, so they keep PF2e's order */
const waits = new Map();

/**
 * Run `post()` once the dice of check `checkId` have landed on this client,
 * after any follow-up of the same check queued before it. Resolves to what
 * `post` resolves to. Anything that re-posts a Treat Wounds follow-up
 * posts through this, with `TREAT_HELD` in
 * its create options, so the hold lets it through.
 */
export function afterTreatCheck(checkId, post) {
  const check = checkId ? globalThis.game?.messages?.get?.(checkId) : null;
  const before = waits.get(checkId) ?? (check ? diceSettled(check) : Promise.resolve());
  const result = before.then(() => post());
  const next = result.catch(() => {}).finally(() => { if (waits.get(checkId) === next) waits.delete(checkId); });
  if (checkId) waits.set(checkId, next);
  return result;
}

let holding = false;

/**
 * Hold PF2e's Treat Wounds follow-up messages until the check's dice land:
 * the creation is refused in `preCreateChatMessage` and made again, with the
 * same data and options plus `TREAT_HELD`, once the check has settled.
 * Idempotent.
 */
export function installTreatHold() {
  if (holding) return;
  holding = true;
  Hooks.on("preCreateChatMessage", (doc, data, options, userId) => {
    try {
      if (options?.[TREAT_HELD] || (userId && userId !== globalThis.game?.user?.id)) return true;
      /* no dice board, nothing to wait for */
      if (typeof globalThis.game?.dice3d?.waitFor3DAnimationByMessageID !== "function") return true;
      const source = typeof doc?.toObject === "function" ? doc.toObject() : { ...data };
      const id = treatFollowupOf(source);
      if (!id || !globalThis.game?.messages?.get?.(id)) return true;
      delete source._id;
      /* a check deleted meanwhile (PF2e's reroll clears its follow-ups) takes its follow-up with it */
      afterTreatCheck(id, () => (globalThis.game?.messages?.get?.(id) ? globalThis.ChatMessage?.implementation?.create?.(source, { ...options, [TREAT_HELD]: true }) : null))
        .catch((error) => warn("PF2e Treat Wounds: a held healing roll could not be posted", error));
      return false;
    } catch (error) {
      warn("PF2e Treat Wounds: the healing hold failed; PF2e's roll posts at once", error);
      return true;
    }
  });
}
