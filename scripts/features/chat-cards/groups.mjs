/**
 * Chat Cards — how cards relate to each other in the log. Pure: no `game`, no DOM.
 *
 * Two relations, both computed from light summaries of the messages this viewer can see, in log
 * order (`summarize(message)` builds one from stored data):
 *
 *   Turn Groups   consecutive cards from one speaker in one turn share one header and a spine.
 *   Area links    an effect's cast, the saves made against it and its damage share the origin
 *                 item's uuid; each save and damage card is linked to the latest cast of that item
 *                 before it, and the cast learns who saved and how.
 */

import { FLAGS, ownFlag } from "./constants.mjs";
import { SUITE_ID } from "../../core/const.mjs";
import { sourcesOf } from "./merge.mjs";

/** Out of combat, two lines from one speaker this close together still read as one beat. */
export const GROUP_WINDOW_MS = 120000;

/** The speaker's identity for grouping: the token when there is one, else the actor, else the alias. */
function speakerKey(message) {
  const sp = message?.speaker ?? {};
  if (sp.token) return `t:${sp.scene ?? ""}.${sp.token}`;
  if (sp.actor) return `a:${sp.actor}`;
  return `n:${sp.alias ?? ""}:${message?.author ?? ""}`;
}

/** A message's summary: everything the relations need and nothing else. */
export function summarize(message, { takeover = false } = {}) {
  const pf2e = message?.flags?.pf2e ?? {};
  const ctx = pf2e.context ?? {};
  const turn = ownFlag(message, SUITE_ID, FLAGS.turn) ?? null;
  // a merged damage roll (ours or PF2e Toolbelt's, which stores no type) answers every source's Strike
  const sources = sourcesOf(message);
  return {
    id: message?._id ?? message?.id ?? null,
    speaker: speakerKey(message),
    at: Number(message?.timestamp) || 0,
    type: ctx.type ?? (sources ? "damage-roll" : null),
    origin: pf2e.origin?.uuid ?? null,
    origins: sources ? [...new Set(sources.map((x) => x.origin).filter(Boolean))] : [],
    sourceType: ctx.sourceType ?? null,
    outcome: ctx.outcome ?? null,
    saver: ctx.type === "saving-throw" ? (ctx.target?.actor ?? ctx.actor ?? null) : null,
    saverToken: ctx.type === "saving-throw" ? (ctx.target?.token ?? null) : null,
    whispered: (message?.whisper?.length ?? 0) > 0 || !!message?.blind,
    turn: turn && typeof turn === "object" ? { combat: turn.combat ?? null, round: turn.round ?? null, turn: turn.turn ?? null } : null,
    takeover: !!takeover
  };
}

const sameTurn = (a, b) => {
  if (a.turn && b.turn) return a.turn.combat === b.turn.combat && a.turn.round === b.turn.round && a.turn.turn === b.turn.turn;
  if (a.turn || b.turn) return false;
  return Math.abs(b.at - a.at) <= GROUP_WINDOW_MS;
};

/**
 * Turn Groups over summaries in log order. Returns `{ [id]: { head, tail, group } }`: `head` is the
 * card that draws the group's one header, `tail` the last card (the spine ends there). A card that
 * takes over its whole entry (the Tension Clock, Loot Gen …) and a whispered card never join a group.
 */
export function turnGroups(summaries) {
  const out = {};
  let prev = null;
  let group = null;
  for (const s of summaries) {
    if (!s?.id) continue;
    const joins = prev && !s.takeover && !prev.takeover && !s.whispered && !prev.whispered
      && s.speaker === prev.speaker && sameTurn(prev, s);
    if (joins) {
      out[prev.id].tail = false;
      out[s.id] = { head: false, tail: true, group };
    } else {
      group = s.id;
      out[s.id] = { head: true, tail: true, group };
    }
    prev = s;
  }
  return out;
}

/**
 * Area links. Returns `{ casts: { [castId]: { origin, saves: [...], damages: [ids] } }, of: { [id]: castId } }`.
 * A save names its saver (actor and token uuid), its outcome and the message it came from; a later
 * save by the same saver against the same cast replaces the earlier one (a reroll).
 */
export function areaLinks(summaries) {
  const casts = {};
  const of = {};
  const latest = new Map();
  for (const s of summaries) {
    if (!s?.id || !s.origin) continue;
    if (s.type === "spell-cast") {
      casts[s.id] = { origin: s.origin, saves: [], damages: [] };
      latest.set(s.origin, s.id);
      continue;
    }
    const castId = latest.get(s.origin);
    if (!castId) continue;
    if (s.type === "saving-throw" && s.saver) {
      const saves = casts[castId].saves;
      const at = saves.findIndex((x) => x.actor === s.saver);
      const entry = { message: s.id, actor: s.saver, token: s.saverToken, outcome: s.outcome };
      if (at >= 0) saves[at] = entry; else saves.push(entry);
      of[s.id] = castId;
    } else if (s.type === "damage-roll") {
      casts[castId].damages.push(s.id);
      of[s.id] = castId;
    }
  }
  return { casts, of };
}
