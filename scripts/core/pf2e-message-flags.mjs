/**
 * The facts a PF2e message carries from the moment it is created, for every feature that reads
 * a roll after the fact: the targets its author had (PF2e keeps one), the encounter turn it was
 * made in, and the modifiers of the DC its check was rolled against (PF2e keeps only the number).
 *
 * They describe the message, not how one feature draws it, so they are written while ANY reader of
 * them is on: Chat Cards (Target Rows, Turn Groups, Decisive Modifiers) and the stream's Roll Cards
 * (Target Rows, the decisive line). A table that keeps PF2e's own chat log still gets Target Rows on
 * the stream. The hook is bound once however many features ask (`bindCreationFlags` latches), and
 * written only by the creating user, on their own message, before it is stored (`updateSource`), so
 * it costs no extra update.
 *
 * The DC's modifiers exist only while PF2e's `Check.roll` runs: its context's DC is a live
 * StatisticDifficultyClass built against the roll's own options (a flanked goblin's AC carries its
 * off-guard there and nowhere else), and PF2e stores `{ label, scope, slug, value, visible }` of it.
 * So `Check.roll` is wrapped to hold that breakdown until the message it creates is stored
 * (docs/adr/0026-chat-cards-dc-modifiers-at-creation.md).
 *
 * A PF2e reroll deletes the message and posts a new one with PF2e's flags alone, so the suite's
 * creation flags of the message it replaces are carried over to it.
 *
 * The keys keep the `cc.` prefix they were first written under: worlds already store them.
 */

import { SUITE_ID } from "./const.mjs";
import { registerWrapper, WRAPPER } from "./wrapper.mjs";

export const CREATION_FLAGS = Object.freeze({
  /** `[{ token, actor }]` uuids: the author's targets when the message was created. */
  targets: "cc.targets",
  /** `{ combat, round, turn }`: the encounter turn the message was created in. */
  turn: "cc.turn",
  /** `{ actor, token, mods: [{ slug, label, modifier, type, enabled, ignored }] }`: the opposed DC's modifiers, as PF2e totalled them for this check. */
  dc: "cc.dc"
});

/** The context types a target list is recorded for. */
export const RECORDED_TYPES = Object.freeze(new Set(["attack-roll", "spell-attack-roll", "damage-roll", "spell-cast", "skill-check", "check"]));

/** A suite flag under either shape a dotted key reaches the document in (nested, or the literal key). */
function flagAt(data, key) {
  const own = data?.flags?.[SUITE_ID];
  if (!own || typeof own !== "object") return undefined;
  if (key in own) return own[key] ?? undefined;
  let at = own;
  for (const part of key.split(".")) { at = at?.[part]; if (at === undefined) return undefined; }
  return at ?? undefined;
}
const carried = (data, key) => flagAt(data, key) !== undefined;

/**
 * The opposed DC's modifiers off a check's live context, as plain data. `who` is the side whose
 * statistic it is: the context's target (a Strike, a skill check against a creature) or its origin
 * (a save against a spell). Null when the DC is a bare number (a creature's printed Breath Weapon DC).
 */
export function dcSnapshot(context) {
  const statistic = context?.dc?.statistic ?? spellDcOf(context);
  const list = statistic?.modifiers;
  if (!Array.isArray(list)) return null;
  const mods = list.map((m) => ({
    slug: String(m?.slug ?? ""),
    label: String(m?.label ?? m?.slug ?? ""),
    modifier: Number(m?.modifier),
    type: typeof m?.type === "string" ? m.type : "untyped",
    enabled: m?.enabled !== false,
    ignored: m?.ignored === true
  })).filter((m) => m.label && Number.isFinite(m.modifier) && m.modifier !== 0);
  let actor = null;
  try { actor = statistic.actor?.uuid ?? statistic.parent?.actor?.uuid ?? null; } catch { actor = null; }
  const side = actor && context.origin?.actor?.uuid === actor ? context.origin
    : actor && context.target?.actor?.uuid === actor ? context.target
    : (context.type === "saving-throw" ? context.origin : context.target);
  const token = (() => { try { return side?.token?.uuid ?? side?.token?.document?.uuid ?? null; } catch { return null; } })();
  return { actor: actor ?? side?.actor?.uuid ?? null, token, mods };
}

/**
 * A save rolled from a spell card's own button: PF2e hands `Check.roll` the DC as a bare number
 * (`{ value }`), with no statistic. The spell's casting DC is the statistic it came from, so it is
 * read there, and only while its value is the one the save is rolled against.
 */
function spellDcOf(context) {
  if (context?.type !== "saving-throw" || !Number.isFinite(Number(context?.dc?.value))) return null;
  let dc = null;
  try {
    const item = context.item ?? context.origin?.item ?? null;
    dc = item?.spellcasting?.statistic?.dc ?? null;
  } catch { dc = null; }
  return dc && Number(dc.value) === Number(context.dc.value) ? dc : null;
}

/* A check in flight on this client, newest last. Check.roll creates its message inside itself, and
   two can be in flight at once (two roll dialogs open). PF2e stores the check's whole context in its
   message (`flags.pf2e.context` is the context spread), so each call marks its context with its own
   key and its message is found by that key alone. Without the mark (a PF2e that stops spreading the
   context), an entry is matched on what PF2e stores of the check. */
const inFlight = [];
/** The context key a call is marked with. */
export const CHECK_MARK = "gluniverseCheck";
let marks = 0;

const tokenUuid = (side) => { try { return side?.token?.document?.uuid ?? side?.token?.uuid ?? null; } catch { return null; } };
const numOrNull = (v) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Number(v) : null);

/** What PF2e stores of a check in its message's context, to find its in-flight entry by. */
function checkKey(context, stored) {
  return stored ? {
    type: context?.type ?? null, actor: context?.actor ?? null, identifier: context?.identifier ?? null,
    dc: numOrNull(context?.dc?.value), target: context?.target?.token ?? null
  } : {
    // PF2e stores the roller as its bare id (`flags.pf2e.context.actor`) and the target's token as a uuid
    type: context?.type ?? null, actor: context?.actor?.id ?? null, identifier: context?.identifier ?? null,
    dc: numOrNull(context?.dc?.value), target: tokenUuid(context?.target)
  };
}

/* type and actor always; the rest wherever both sides know it */
const sameCheck = (a, b) => a.type === b.type && a.actor === b.actor
  && ["identifier", "dc", "target"].every((k) => a[k] == null || b[k] == null || a[k] === b[k]);

function wrapCheckRoll() {
  const check = globalThis.game?.pf2e?.Check;
  if (!check?.roll) return false;
  registerWrapper("game.pf2e.Check.roll", async function (wrapped, ...args) {
    const context = args[1];
    let entry = null;
    try {
      const snap = dcSnapshot(context);
      // every call is marked, a bare DC's too: its message then finds its own entry, with nothing in it
      if (context && typeof context === "object") {
        const mark = `${Date.now().toString(36)}.${++marks}`;
        context[CHECK_MARK] = mark;
        inFlight.push(entry = { mark, key: checkKey(context, false), snap });
      }
    } catch { entry = null; }
    try {
      return await wrapped(...args);
    } finally {
      if (entry) {
        inFlight.splice(inFlight.indexOf(entry), 1);
        if (context?.[CHECK_MARK] === entry.mark) delete context[CHECK_MARK];
      }
    }
  }, WRAPPER);
  return true;
}

/* A rerolled message: its suite flags, held from the moment PF2e deletes it until the reroll is created. */
const replaced = [];
const REPLACED_MS = 10_000;

/** `preDeleteChatMessage`: remember a check's creation flags, in case PF2e is replacing it with a reroll. */
export function rememberReplaced(doc, _options, userId) {
  if (userId !== game.user?.id) return;
  const context = doc?.flags?.pf2e?.context;
  if (!context?.identifier && !context?.type) return;
  const flags = {};
  for (const key of Object.values(CREATION_FLAGS)) {
    const v = flagAt(doc, key);
    if (v !== undefined) flags[key] = foundry.utils.deepClone(v);
  }
  // kept with no flags too: the reroll of a message that had none takes none
  const now = Date.now();
  while (replaced.length && now - replaced[0].at > REPLACED_MS) replaced.shift();
  replaced.push({ at: now, mark: context[CHECK_MARK] ?? null, identifier: context.identifier ?? null, type: context.type ?? null, actor: context.actor ?? null, flags });
}

/** `preCreateChatMessage`: record the author's targets, the encounter turn and the DC's modifiers on their own message. */
export function recordCreationFlags(doc, data, _options, userId) {
  if (userId !== game.user?.id) return;
  const context = data?.flags?.pf2e?.context ?? doc?.flags?.pf2e?.context ?? null;
  const type = context?.type ?? null;
  const update = {};
  const set = (key, value) => { update[`flags.${SUITE_ID}.${key}`] = value; };

  // a reroll keeps what the message it replaces knew, and only that: its targets, its turn, its DC
  if (context?.isReroll) {
    const now = Date.now();
    // PF2e's reroll deep-clones the old message's flags, so it carries that message's mark: an exact match
    const mark = context[CHECK_MARK] ?? null;
    const fresh = (r) => now - r.at <= REPLACED_MS;
    let at = mark ? replaced.findLastIndex((r) => fresh(r) && r.mark === mark) : -1;
    if (at < 0) at = replaced.findLastIndex((r) => fresh(r) && !(mark && r.mark) && r.type === type && r.actor === (context.actor ?? null) && r.identifier === (context.identifier ?? null));
    if (at >= 0) {
      const [hit] = replaced.splice(at, 1);
      for (const [key, value] of Object.entries(hit.flags)) if (!carried(data, key)) set(key, value);
      if (Object.keys(update).length) doc.updateSource(update);
      return;
    }
  }

  if (RECORDED_TYPES.has(type) && !carried(data, CREATION_FLAGS.targets)) {
    const targets = [...(game.user.targets ?? [])]
      .map((tok) => ({ token: tok.document?.uuid, actor: tok.actor?.uuid ?? null }))
      .filter((x) => x.token);
    if (targets.length) set(CREATION_FLAGS.targets, targets);
  }
  const combat = game.combat;
  if (combat?.started && !carried(data, CREATION_FLAGS.turn)) {
    set(CREATION_FLAGS.turn, { combat: combat.id, round: combat.round, turn: combat.turn });
  }
  if (context && !carried(data, CREATION_FLAGS.dc)) {
    const mark = context[CHECK_MARK] ?? null;
    const key = checkKey(context, true);
    const at = mark ? inFlight.findIndex((e) => e.mark === mark) : inFlight.findLastIndex((e) => sameCheck(e.key, key));
    if (at >= 0 && inFlight[at].snap) set(CREATION_FLAGS.dc, inFlight[at].snap);
  }
  if (Object.keys(update).length) doc.updateSource(update);
}

let bound = false;

/** Binds the writers once, whichever feature asks first. PF2e only. */
export function bindCreationFlags() {
  if (bound || game.system?.id !== "pf2e") return;
  bound = true;
  Hooks.on("preCreateChatMessage", recordCreationFlags);
  Hooks.on("preDeleteChatMessage", rememberReplaced);
  // PF2e's Check exists once the system has set up
  if (!wrapCheckRoll()) Hooks.once("setup", () => { if (!wrapCheckRoll()) console.warn("GLUniverse Suite | PF2e's Check.roll is not available: Decisive Modifiers read the roller's side only."); });
}
