/**
 * Solo Monsters — every read and write against Foundry.
 *
 * Reads go through the pure normalizers. Writes are a GM's: the console's
 * presses on any GM who sees the truth, the automation on the authority
 * alone (detect.mjs, turns.mjs). Writes to one combatant's live state run
 * one after another (`queue`), each reading the document fresh, so two hits
 * landing together are two steps and never one overwriting the other.
 *
 * Maps are written as FORCED replacements: a plain nested update merges, so a
 * state switched off or a recharge cleared would survive the write.
 *
 * The gauge is the initiative rail's. It is written only through the rail's
 * api (`api.features.initiative.setBreakGauge`), so emptying it here breaks
 * the guard exactly as emptying it in the rail's own gauge editor does.
 */

import { SUITE_ID, warn } from "../../core/const.mjs";
import { escapeHTML } from "../../core/util.mjs";
import { seesTruth, truthGMIds } from "../../core/gm-authority.mjs";
import { FLAGS } from "./constants.mjs";
import { normalizeLive, emptyLive } from "./live.mjs";
import { isSoloProfile, normalizeProfile, phaseEnabledNames, readProfile, slug } from "./profile.mjs";
import {
  applyHits, appliedEntry, effectiveDie, effectivePips, gaugeAfter, normalizeApplied, phasePlan, startRecharge, turnKeyOf,
} from "./rules.mjs";

const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));

/* ── Update builders ─────────────────────────────────────────────────── */

const operators = () => globalThis.foundry?.data?.operators ?? null;

/** Force-replace the value at a dotted path (v14 ForcedReplacement, v13 `==`). */
export function forceSet(upd, path, value) {
  const O = operators();
  if (O?.ForcedReplacement) { upd[path] = O.ForcedReplacement.create(value); return upd; }
  const i = path.lastIndexOf(".");
  upd[`${path.slice(0, i)}.==${path.slice(i + 1)}`] = value;
  return upd;
}

const flagPath = (key) => `flags.${SUITE_ID}.${key}`;

/* ── Reads ───────────────────────────────────────────────────────────── */

export const rail = () => game.modules.get(SUITE_ID)?.api?.features?.initiative ?? null;

/** The world actor behind a token's actor (an unlinked token shares its id). */
export function baseActor(actor) {
  if (!actor) return null;
  return (actor.isToken ? game.actors?.get?.(actor.id) : null) ?? actor;
}

export const profileOf = (actor) => readProfile(actor, SUITE_ID);
export const isSolo = (actor) => actor?.type === "npc" && isSoloProfile(profileOf(actor));

export function knownOf(actor) {
  const raw = baseActor(actor)?.getFlag?.(SUITE_ID, FLAGS.known);
  return new Set(Array.isArray(raw) ? raw.filter((s) => typeof s === "string").map(slug) : []);
}

export const appliedOf = (actor) => normalizeApplied(actor?.getFlag?.(SUITE_ID, FLAGS.applied));
export const liveOf = (combatant) => normalizeLive(combatant?.getFlag?.(SUITE_ID, FLAGS.live));

export function dormantOf(actor) {
  const raw = actor?.getFlag?.(SUITE_ID, FLAGS.dormant);
  return raw && typeof raw === "object" ? raw : {};
}

export const conditionsOf = (actor) => (actor?.itemTypes?.condition ?? []).map((c) => c.slug ?? slug(c.name));

export function hpOf(actor) {
  const hp = actor?.system?.attributes?.hp;
  return hp ? { value: Math.trunc(Number(hp.value) || 0), max: Math.trunc(Number(hp.max) || 0) } : null;
}

/** The solo combatants in a combat (one per token). */
export function soloCombatants(combat) {
  return [...(combat?.combatants ?? [])].filter((c) => c?.actor && isSolo(c.actor));
}

/** This actor's combatants in the active combat. */
export function combatantsOf(actor) {
  const combat = game.combat;
  if (!combat || !actor) return [];
  return [...combat.combatants].filter((c) => c.actor && (c.actor === actor || c.actor.uuid === actor.uuid || (c.token?.id && c.token.id === actor.token?.id)));
}

/* ── The per-combatant queue ─────────────────────────────────────────── */

const QUEUE = new Map();

export function queue(key, task) {
  const run = (QUEUE.get(key) ?? Promise.resolve()).catch(() => {}).then(task);
  QUEUE.set(key, run);
  run.catch((error) => warn("pf2e-solo | a write failed", error)).finally(() => { if (QUEUE.get(key) === run) QUEUE.delete(key); });
  return run;
}

export async function writeLive(combatant, live) {
  await combatant.update(forceSet({}, flagPath(FLAGS.live), normalizeLive(live)));
}

export function mutateLive(combatant, fn) {
  return queue(combatant.id, async () => {
    const fresh = combatant.combat?.combatants?.get?.(combatant.id) ?? combatant;
    const next = await fn(liveOf(fresh), fresh);
    if (next) await writeLive(fresh, next);
    return next;
  });
}

/* ── Profile ─────────────────────────────────────────────────────────── */

/**
 * The abilities a phase has not brought in yet, as unsaved Item documents
 * (for the stat block export, so a dormant ability is not lost on a round
 * trip). Nothing here is created on the actor.
 */
export function dormantItems(actor) {
  const Cls = globalThis.CONFIG?.Item?.documentClass;
  if (!Cls || !actor) return [];
  // An entered phase's abilities are on the actor and still kept here (for
  // undo); those export from the actor, once.
  // Only what the current profile still brings in: a source left over from
  // an edited or cleared profile is not this creature's.
  const want = new Set(phaseEnabledNames(profileOf(actor)).map(slug));
  const have = new Set(actor.items.map((i) => slug(i.name)));
  return Object.values(dormantOf(actor)).filter((src) => src?.name && want.has(slug(src.name)) && !have.has(slug(src.name))).map((src) => {
    try { return new Cls(foundry.utils.deepClone(src), { parent: actor }); } catch { return null; }
  }).filter(Boolean);
}

/**
 * Store a profile. Abilities a phase brings in are taken out of play here and
 * kept as dormant sources until that phase (`Enable:`), so an imported solo
 * does not start the fight with its phase-two kit.
 */
export async function writeProfile(actor, profile) {
  const p = normalizeProfile(profile);
  const upd = forceSet({}, flagPath(FLAGS.profile), p);
  const dormant = { ...dormantOf(actor) };
  const toDelete = [];
  // A phase already entered keeps what it brought in: saving the profile in
  // the middle of the fight must not take its kit away again.
  const entered = appliedOf(actor).map((e) => e.phase);
  const inPlay = new Set(p.phases.filter((ph) => entered.includes(ph.id)).flatMap((ph) => ph.changes.enable).map(slug));
  for (const name of phaseEnabledNames(p, { except: entered })) {
    if (inPlay.has(slug(name))) continue;
    const item = actor.items.find((i) => slug(i.name) === slug(name));
    if (!item) continue;
    const src = item.toObject();
    delete src._id;
    dormant[slug(name)] = src;
    toDelete.push(item.id);
  }
  const restore = orphans(actor, dormant, phaseEnabledNames(p));
  forceSet(upd, flagPath(FLAGS.dormant), dormant);
  await actor.update(upd);
  if (toDelete.length) await actor.deleteEmbeddedDocuments("Item", [...new Set(toDelete)]);
  if (restore.length) await actor.createEmbeddedDocuments("Item", restore);
  rail()?.refresh?.();
  return p;
}

/**
 * Dormant sources no phase brings in any more (an `Enable:` line deleted, or
 * the profile cleared) go back on the actor and out of the store, so an
 * edit never loses an ability. One the actor already holds stays stored: a
 * phase in play may still need it to undo. Mutates `dormant`.
 */
function orphans(actor, dormant, wanted) {
  const want = new Set(wanted.map(slug));
  const have = new Set(actor.items.map((i) => slug(i.name)));
  const back = [];
  for (const [key, src] of Object.entries(dormant)) {
    if (want.has(key) || have.has(key)) continue;
    if (src && typeof src === "object" && src.name) back.push(foundry.utils.deepClone(src));
    delete dormant[key];
  }
  return back;
}

export async function clearProfile(actor) {
  const dormant = { ...dormantOf(actor) };
  const restore = orphans(actor, dormant, []);
  const upd = forceSet({}, flagPath(FLAGS.profile), null);
  forceSet(upd, flagPath(FLAGS.dormant), dormant);
  await actor.update(upd);
  if (restore.length) await actor.createEmbeddedDocuments("Item", restore);
  rail()?.refresh?.();
}

/* ── Weak points ─────────────────────────────────────────────────────── */

export async function setKnown(actor, ids, on) {
  const base = baseActor(actor);
  const known = knownOf(actor);
  let changed = false;
  for (const id of ids) {
    if (on && !known.has(id)) { known.add(id); changed = true; }
    if (!on && known.delete(id)) changed = true;
  }
  if (!changed) return false;
  await base.update(forceSet({}, flagPath(FLAGS.known), [...known]));
  rail()?.refresh?.();
  return true;
}

/** The rail's gauge for a combatant, seeded from the profile if it has none yet. */
export async function ensureGauge(combatant) {
  const api = rail();
  if (!api) return null;
  const have = api.breakGauge(combatant);
  if (have) return have;
  const pips = effectivePips(profileOf(combatant.actor), appliedOf(combatant.actor));
  if (!pips) return null;
  await api.setBreakGauge(combatant, { max: pips, value: pips, mode: "segmented" });
  return api.breakGauge(combatant);
}

/**
 * Take (or with a negative number, give back) pips. At 0 the rail breaks the
 * guard. Returns what really moved: a hit on a gauge with 1 pip left takes 1,
 * and the log records 1, so Undo gives back 1.
 */
export async function takePips(combatant, delta) {
  const api = rail();
  if (!api || !delta) return 0;
  const gauge = await ensureGauge(combatant);
  if (!gauge) return 0;
  const next = gaugeAfter(gauge, delta);
  if (next.value === gauge.value) return 0;
  await api.setBreakGauge(combatant, { max: next.max, value: next.value, mode: "segmented" });
  return gauge.value - next.value;
}

/**
 * Record one decision (rules.mjs `hitsFor` or `gmHit`): the reveal, the
 * pips, then the log and the cap. A weak point is revealed even when the hit
 * takes nothing (the action already spent its pip, or the gauge is empty): it
 * was still hit where it is weak.
 *
 * `decide` is a decision or a function of the live state. Automation passes
 * the function, so the cap is read inside the queue from the state the last
 * write left, never from a read taken before it: an attack and its damage
 * landing together are then one pip, not two.
 */
export function recordHits(combatant, decide, { by = "auto", note = "" } = {}) {
  return mutateLive(combatant, async (live) => {
    const decision = typeof decide === "function" ? decide(live) : decide;
    if (!decision?.revealed?.length && !decision?.take) return null;
    if (decision.revealed.length) await setKnown(combatant.actor, decision.revealed, true);
    const taken = decision.take ? await takePips(combatant, decision.take) : 0;
    const done = taken === decision.take ? decision
      : { ...decision, take: taken, hits: taken > 0 && decision.hits.length ? [{ wp: decision.hits[0].wp, pips: taken }] : [] };
    return applyHits(live, done, { now: Date.now(), id: foundry.utils.randomID(10), by, note });
  });
}

/** Undo one log entry: the pips come back and the action's cap is freed. */
export function undoLogEntry(combatant, entryId) {
  return mutateLive(combatant, async (live) => {
    const entry = live.log.find((e) => e.id === entryId);
    if (!entry) return null;
    const next = normalizeLive({ ...live, log: live.log.filter((e) => e.id !== entryId) });
    if (entry.key && next.hits[entry.key]) next.hits[entry.key] = Math.max(0, next.hits[entry.key] - entry.pips);
    await takePips(combatant, -entry.pips);
    return next;
  });
}

/* ── States and recharges ────────────────────────────────────────────── */

export const currentTurnKey = (combat) => turnKeyOf(combat?.round, combat?.combatant?.id);

/** Roll a recharge die and start the countdown; the GMs who see the truth are told the result. */
export async function rollRecharge(combatant, abilityId, { silent = false } = {}) {
  const actor = combatant.actor;
  const profile = profileOf(actor);
  const die = effectiveDie(profile, appliedOf(actor), abilityId);
  if (!die) return null;
  const roll = await new Roll(die).evaluate();
  const round = combatant.combat?.round ?? 0;
  await mutateLive(combatant, (live) => startRecharge(live, abilityId, { round, rolled: roll.total, die }));
  if (!silent) {
    const name = profile.abilities.find((a) => a.id === abilityId)?.name ?? abilityId;
    await whisperGMs(actor, L("GLSOLO.chat.recharge", { name, die, n: roll.total, round: round + roll.total }), [roll]);
  }
  rail()?.refresh?.();
  return roll.total;
}

/**
 * A short message to the GMs who see the truth, never the stream login. The
 * stream login may be the authority when no other GM is on, and an author
 * always sees their own whisper, so it posts nothing.
 */
export async function whisperGMs(actor, text, rolls = []) {
  if (!seesTruth()) return null;
  const whisper = truthGMIds();
  if (!whisper.length) return null;
  return ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    whisper,
    content: `<p class="glsolo-chat">${escapeHTML(text)}</p>`,
    rolls,
    flags: { [SUITE_ID]: { solo: { note: true } } },
  });
}

/* ── Phases ──────────────────────────────────────────────────────────── */

/**
 * The update option a phase's own write carries. A phase that sets or gives
 * back Hit Points is not damage and not a crossing: judged as one, undoing a
 * phase could enter it again from the Hit Points it restores.
 */
export const PHASE_WRITE = "glSoloPhase";

function snapshot(actor) {
  const src = actor._source?.system ?? actor.system;
  return {
    speed: { value: Number(src?.attributes?.speed?.value) || 0, otherSpeeds: (src?.attributes?.speed?.otherSpeeds ?? []).map((o) => ({ ...o })) },
    hp: { value: Number(src?.attributes?.hp?.value) || 0, max: Number(actor.system?.attributes?.hp?.max) || 0 },
    items: actor.items.map((i) => {
      const source = i.toObject();
      delete source._id;
      return { id: i.id, name: i.name, type: i.type, traits: [...(i._source?.system?.traits?.value ?? [])], source };
    }),
    dormant: dormantOf(actor),
  };
}

/** Re-size the gauge after a phase changed it (or undid that change). Never clears Broken. */
async function resizeGauge(actor, { refill = false } = {}) {
  const api = rail();
  if (!api) return;
  const pips = effectivePips(profileOf(actor), appliedOf(actor));
  for (const c of combatantsOf(actor)) {
    const g = api.breakGauge(c);
    if (!g || !pips) continue;
    const broken = api.guardBroken(c);
    const value = broken ? 0 : refill ? pips : Math.min(g.value, pips);
    if (g.max === pips && g.value === value) continue;
    await api.setBreakGauge(c, { max: pips, value, mode: "segmented" });
  }
}

/** Each combatant's gauge as it stands, for a phase that changes the gauge to give back. */
function gaugesOf(actor) {
  const api = rail();
  if (!api) return [];
  return combatantsOf(actor).filter((c) => !api.guardBroken(c)).map((c) => ({ id: c.id, ...api.breakGauge(c) })).filter((g) => g.max > 0 && g.value > 0)
    .map((g) => ({ id: g.id, max: g.max, value: g.value }));
}

/**
 * Undoing a phase that refilled the gauge puts back the pips it gave: the
 * value it had, never more than it has now (a hit since stays taken). A
 * Broken guard is the rail's and stays broken.
 */
async function restoreGauges(actor, gauges) {
  const api = rail();
  if (!api || !gauges?.length) return;
  for (const c of combatantsOf(actor)) {
    const was = gauges.find((g) => g.id === c.id);
    const g = api.breakGauge(c);
    // Never to 0: undoing a phase must not break a guard.
    if (!was || was.value <= 0 || !g || api.guardBroken(c)) continue;
    const value = Math.max(0, Math.min(was.value, g.value, g.max));
    if (value !== g.value) await api.setBreakGauge(c, { max: g.max, value, mode: "segmented" });
  }
}

/** Enter a phase: write its changes, record how to undo them, tell the table. */
export async function enterPhase(actor, phaseId, { announce = true } = {}) {
  const profile = profileOf(actor);
  const phase = profile.phases.find((p) => p.id === phaseId);
  if (!phase) return null;
  const applied = appliedOf(actor);
  if (applied.some((e) => e.phase === phaseId)) return null;
  const plan = phasePlan(phase, snapshot(actor));
  for (const w of plan.warnings) warn(`pf2e-solo | ${actor.name}, ${phase.name}: ${w}`);
  if (Object.keys(plan.update).length) await actor.update(plan.update, { [PHASE_WRITE]: true });
  if (plan.items.length) await actor.updateEmbeddedDocuments("Item", plan.items);
  if (plan.create.length) {
    const created = await actor.createEmbeddedDocuments("Item", plan.create);
    plan.inverse.created = created.map((d) => d.id);
  }
  if (plan.remove.length) await actor.deleteEmbeddedDocuments("Item", plan.remove);
  // Only a refill gives pips to give back, and never to a Broken guard (resizeGauge leaves it at 0).
  if (phase.changes.gauge?.refill) plan.inverse.gauges = gaugesOf(actor);
  const entry = appliedEntry(phase, plan, { round: game.combat?.round ?? 0 });
  await actor.update(forceSet({}, flagPath(FLAGS.applied), [...applied, entry]));
  if (phase.changes.gauge) await resizeGauge(actor, { refill: phase.changes.gauge.refill });
  if (announce) await announcePhase(actor, phase);
  rail()?.refresh?.();
  return entry;
}

/** Undo the last phase entered (only the last: an earlier one's record may be stale under a later one). */
export async function undoPhase(actor, phaseId = null) {
  const applied = appliedOf(actor);
  const entry = applied[applied.length - 1];
  if (!entry || (phaseId && entry.phase !== phaseId)) return null;
  const inv = entry.inverse;
  if (Object.keys(inv.update).length) await actor.update(inv.update, { [PHASE_WRITE]: true });
  const live = inv.items.filter((i) => actor.items.has(i._id));
  if (live.length) await actor.updateEmbeddedDocuments("Item", live);
  const created = inv.created.filter((id) => actor.items.has(id));
  if (created.length) await actor.deleteEmbeddedDocuments("Item", created);
  if (inv.removed.length) await actor.createEmbeddedDocuments("Item", inv.removed);
  await actor.update(forceSet({}, flagPath(FLAGS.applied), applied.slice(0, -1)));
  await resizeGauge(actor);
  await restoreGauges(actor, inv.gauges);
  rail()?.refresh?.();
  return entry;
}

/** Undo every phase, newest first. */
export async function undoAllPhases(actor) {
  let n = 0;
  while (appliedOf(actor).length && n < 20) { await undoPhase(actor); n++; }
  return n;
}

async function announcePhase(actor, phase) {
  const item = actor.items.find((i) => slug(i.name) === phase.id && i.type === "action");
  if (item?.toMessage) {
    try { await item.toMessage(undefined, { create: true }); return; } catch (error) { warn("pf2e-solo | could not post the phase's card", error); }
  }
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<p class="glsolo-chat"><strong>${escapeHTML(phase.name)}</strong></p>`,
  });
}

/* ── Reset ───────────────────────────────────────────────────────────── */

/**
 * Put the solo back as it was before this fight: every phase undone, the
 * live state cleared, the gauge full and Broken lifted. Found weak points
 * stay found: that is the party's knowledge, not the fight's.
 */
export async function resetEncounter(actor) {
  await undoAllPhases(actor);
  const api = rail();
  for (const c of combatantsOf(actor)) {
    await queue(c.id, () => writeLive(c, emptyLive()));
    if (api?.guardBroken(c)) await api.clearGuardBreak(c);
    const pips = effectivePips(profileOf(actor), appliedOf(actor));
    if (pips && api) await api.setBreakGauge(c, { max: pips, value: pips, mode: "segmented" });
  }
  rail()?.refresh?.();
}
