/** Emotes: the rules (pure). */
import { EMOTES, isEmote } from "../../core/emotes.mjs";
import { SUITE_ID } from "../../core/const.mjs";

const FIRST = ["joy", "laughing", "yes", "no", "wait", "look", "cheer", "thanks", "thinking", "surprise"];
/** The ten used last, made whole. */
export function cleanRecent(raw) {
  const out = [];
  for (const r of Array.isArray(raw) ? raw : []) if (isEmote(r?.s) && !out.some((o) => o.s === r.s) && out.length < 10) out.push({ s: r.s, at: Number(r.at) || 0 });
  for (const s of [...FIRST, ...EMOTES]) if (out.length < 10 && !out.some((o) => o.s === s)) out.push({ s, at: 0 });
  return out;
}
/** A new one takes the place of the one that wasn't used for longest. The others stay where the hand knows them. */
export function useRecent(raw, slug, now) {
  const list = cleanRecent(raw);
  let i = list.findIndex((r) => r.s === slug);
  if (i < 0) i = list.reduce((a, r, j) => (r.at <= list[a].at ? j : a), 0);
  list[i] = { s: slug, at: now };
  return list;
}

const id = (v) => v === null || (typeof v === "string" && /^[A-Za-z0-9]{1,40}$/.test(v));
/** Anything from another client, or null. */
export function cleanMessage(p) {
  if (p?.t === "show") return isEmote(p.s) && id(p.scene) && id(p.token) && id(p.actor) && (p.token || p.actor) ? { t: "show", s: p.s, scene: p.scene, token: p.token, actor: p.actor } : null;
  if (p?.t === "answer") return (p.s === null || isEmote(p.s)) && id(p.id) && p.id && id(p.scene) && id(p.token) && id(p.actor) ? { t: "answer", id: p.id, s: p.s, scene: p.scene, token: p.token, actor: p.actor } : null;
  return null;
}

/** May this user answer that message? Only what they can read, never a blind roll that is the GM's. */
export function mayAnswer({ whisper, blind, authorId }, user) {
  if (user.isGM) return true;
  if (blind) return false;
  return !whisper?.length || whisper.includes(user.id) || authorId === user.id;
}

/** A message's answers: [{ user, s, scene, token, actor }]. Ids only: each reader finds the name they may read. */
export function answersOf(flags) {
  const a = flags?.[SUITE_ID]?.em?.a;
  if (!a || typeof a !== "object") return [];
  return Object.entries(a).filter(([u, x]) => id(u) && u && isEmote(x?.s)).map(([user, x]) => ({ user, s: x.s, scene: id(x.scene) ? x.scene : null, token: id(x.token) ? x.token : null, actor: id(x.actor) ? x.actor : null }));
}
/** In the order they first came: [{ s, by: [answer] }]. */
export function grouped(answers) {
  const by = new Map();
  for (const a of answers) by.set(a.s, [...(by.get(a.s) ?? []), a]);
  return [...by].map(([s, list]) => ({ s, by: list }));
}

/**
 * Where a viewer sees it. `f` is what is true on their screen:
 * { visible, onScreen, hero, party }: the token is in their sight, on their screen; it is their own
 * hero and the HUD shows them; it belongs to a player.
 * Somebody who is neither seen nor of the party shows nothing at all: not even that there was something.
 */
export function placeOf(f) {
  if (f.visible && f.onScreen) return "token";
  if (!f.visible && !f.party) return null;
  return f.hero ? "hero" : "foot";
}

/** What flies off while it moves: what, and where to, in parts of its size. */
const SPARKS = [[-0.72, -0.3], [0.7, -0.38], [0.08, -0.86]];
const SIDES = [[0.8, -0.26], [-0.8, -0.26]];
const TEARS = [[-0.72, 0.12], [0.72, 0.12]];
export const BITS = Object.freeze({
  joy: ["spark", SPARKS], awe: ["spark", SPARKS.slice(0, 2)], idea: ["spark", SPARKS], cheer: ["spark", SPARKS],
  laughing: ["drop", TEARS], help: ["drop", TEARS], sorrow: ["drop", [[-0.2, 0]]],
  love: ["heart", [[-0.44, -0.72], [0.5, -0.66], [0.04, -0.98]]],
  relief: ["puff", SIDES.slice(0, 1)], anger: ["puff", SIDES],
  thinking: ["dot", [[0.42, -0.62], [0.62, -0.78], [0.86, -0.9]]],
  confused: ["ask", [[0.62, -0.56]]],
});
/** After how many ms each bit goes. */
export const bitAfter = (bit, n) => (bit === "dot" ? 200 : 100) + n * ({ dot: 260, heart: 160 }[bit] ?? 66);
