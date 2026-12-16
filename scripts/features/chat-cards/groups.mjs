/**
 * Chat Cards — how cards relate to each other in the log. Pure: no `game`, no DOM.
 *
 * Two relations, both computed from light summaries of the messages this viewer can see, in log
 * order (`summarize(message)` builds one from stored data):
 *
 *   Turn Groups   consecutive cards from one speaker in one turn share one header and a spine.
 *   Area links    an effect's cast, the saves made against it and its damage share the origin
 *                 item's uuid; each save and damage card is linked to the latest cast of that item
 *                 before it, and the cast learns who saved and how. A creature's own action that
 *                 calls for a save (Breath Weapon: an item card with one inline save link) is a
 *                 cast too: a save rolled from its link carries the action as its origin.
 */

import { FLAGS, ownFlag } from "./constants.mjs";
import { SUITE_ID } from "../../core/const.mjs";
import { sourcesOf } from "./merge.mjs";

/** Out of combat, two lines from one speaker this close together still read as one beat. */
export const GROUP_WINDOW_MS = 120000;

/** Cards that take over their own whole entry: left alone, and never grouped. */
export function isTakeover(message) {
  if (["tension.line", "ct.poolRoll", "ct.weatherCard"].some((k) => ownFlag(message, SUITE_ID, k))) return true;
  const content = String(message?.content ?? "");
  return /class="[^"]*\b(gllg-card|glct-chatcard|gltn-card|gsk-spend-card)\b/.test(content);
}

/** The speaker's identity for grouping: the token when there is one, else the actor, else the alias. */
function speakerKey(message) {
  const sp = message?.speaker ?? {};
  if (sp.token) return `t:${sp.scene ?? ""}.${sp.token}`;
  if (sp.actor) return `a:${sp.actor}`;
  return `n:${sp.alias ?? ""}:${message?.author ?? ""}`;
}

const SAVE_LINK = /<a\b[^>]*\bclass="[^"]*\binline-check\b[^"]*"[^>]*>/gi;

/**
 * The one save an item card calls for, from its inline check link (`@Check[reflex|dc:36|basic]`):
 * `{ statistic, dc }`, or null when it calls for none, or for saves of different statistics (which
 * one a row means would be a guess). Several links to one save (a repeated DC) are one save. A
 * spell's cast card carries PF2e's own save button and is not read here.
 */
export function saveLinkOf(content) {
  const links = [...String(content ?? "").matchAll(SAVE_LINK)].map((m) => m[0])
    .filter((tag) => /\bdata-pf2-check="(?:fortitude|reflex|will)"/.test(tag));
  const stats = new Set(links.map((tag) => /\bdata-pf2-check="(\w+)"/.exec(tag)[1]));
  if (stats.size !== 1) return null;
  const statistic = [...stats][0];
  const dc = Number(/\bdata-pf2-dc="(\d+)"/.exec(links[0])?.[1]);
  return { statistic, dc: Number.isFinite(dc) ? dc : null };
}

/**
 * The save an item's own text calls for, from its enricher syntax (`@Check[reflex|dc:36|basic]`,
 * or the older `@Check[type:reflex|dc:36|basic:true]`): `{ statistic, dc, basic, options }`, or null
 * when it calls for none or for saves of different statistics. Language-free, unlike the label
 * PF2e draws ("Basic Reflex").
 */
export function saveSpecOf(text) {
  const specs = [...String(text ?? "").matchAll(/@Check\[([^\]]*)\]/gi)].map((m) => {
    const parts = m[1].split("|").map((p) => p.trim());
    const head = parts[0].replace(/^type:/i, "").toLowerCase();
    const get = (k) => parts.find((p) => p.toLowerCase().startsWith(`${k}:`))?.slice(k.length + 1) ?? null;
    const dc = Number(get("dc"));
    const basic = parts.some((p) => /^basic(?::\s*true)?$/i.test(p));
    const options = (get("options") ?? "").split(",").map((o) => o.trim()).filter(Boolean);
    return { statistic: head, dc: Number.isFinite(dc) ? dc : null, basic, options };
  }).filter((x) => ["fortitude", "reflex", "will"].includes(x.statistic));
  if (!specs.length || new Set(specs.map((x) => x.statistic)).size !== 1) return null;
  return { ...specs[0], basic: specs.some((x) => x.basic) };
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
    // an item card (no check of its own) that calls for one save: the anchor of that save's area
    saveLink: !ctx.type && pf2e.origin?.uuid ? saveLinkOf(message?.content) : null,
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
 * Area links. Returns `{ casts: { [castId]: { origin, kind, save, saves: [...], damages: [ids] } }, of: { [id]: castId } }`.
 * `kind` is "cast" (a spell) or "action" (an item card calling for one save, `save` its statistic and DC),
 * or "damage": damage that calls for a save (`sourceType: "save"`) with no card of its own before it
 * (an inline `@Damage` pressed on a sheet) anchors the saves rolled after it.
 * A save names its saver (actor and token uuid), its outcome and the message it came from; a later
 * save by the same saver against the same cast replaces the earlier one (a reroll).
 */
export function areaLinks(summaries) {
  const casts = {};
  const of = {};
  const latest = new Map();
  for (const s of summaries) {
    if (!s?.id || !s.origin) continue;
    if (s.type === "spell-cast" || s.saveLink) {
      casts[s.id] = { origin: s.origin, saves: [], damages: [], kind: s.type === "spell-cast" ? "cast" : "action", save: s.saveLink ?? null };
      latest.set(s.origin, s.id);
      continue;
    }
    if (!latest.get(s.origin) && s.type === "damage-roll" && s.sourceType === "save") {
      casts[s.id] = { origin: s.origin, saves: [], damages: [s.id], kind: "damage", save: null };
      latest.set(s.origin, s.id);
      of[s.id] = s.id;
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
