/**
 * Handouts: what one is, and what may happen to it (pure).
 *
 * The state is the GM's: everything prepared or given, who holds what, who has read it. It is
 * kept in the Vault (`vault.mjs`) and changed in one place, `apply`, on the one GM client that
 * is the authority. Players are sent only the projections at the end of this file.
 */

import { LIMITS, KINDS } from "./constants.mjs";
import { MARKS, PICTURES, POSTERS, TEMPLATES, familyOf, slotsOf, templateOf, variantOf } from "./templates.mjs";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
export function newId(n = 16) {
  const bytes = crypto.getRandomValues(new Uint8Array(n * 2));
  let out = "";
  for (const b of bytes) if (b < 248 && out.length < n) out += ALPHABET[b % 62];
  return out.length === n ? out : newId(n);
}

const isId = (v) => typeof v === "string" && /^[A-Za-z0-9]{8,40}$/.test(v);
const str = (v, max) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").slice(0, max) : "");
const BARRED = /\|\|([\s\S]+?)\|\|/g;
/** Words of at most `max` letters. Cut inside ||a bar||, the bar is closed: what is left of it stays black. */
const text = (v, max) => {
  const s = str(v, Infinity);
  if (s.length <= max) return s;
  for (const m of s.matchAll(BARRED)) {
    if (m.index >= max) break;
    if (m.index + m[0].length > max) return max - 2 > m.index + 2 ? `${s.slice(0, max - 2)}||` : s.slice(0, m.index);
  }
  return s.slice(0, max);
};
const num = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d);
const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});

/* ── one side, one Handout ─────────────────────────────────────────────── */

/** A picture: a file of ours in the private folder (`file`), or one that comes with the suite (`own`). */
export function cleanPic(raw) {
  const p = obj(raw);
  const own = typeof p.own === "string" && (PICTURES.includes(p.own) || (p.own[0] === "@" && POSTERS.includes(p.own.slice(1)))) ? p.own : null;
  const file = !own && typeof p.file === "string" && /^[A-Za-z0-9]{24,40}\.json$/.test(p.file) ? p.file : null;
  if (!own && !file) return null;
  return {
    ...(own ? { own } : { file }),
    w: Math.round(num(p.w, 1, 8192, 4)), h: Math.round(num(p.h, 1, 8192, 3)),
    x: num(p.x, 0, 1, 0.5), y: num(p.y, 0, 1, 0.5), z: num(p.z, 1, 4, 1),
  };
}

export function cleanSide(raw) {
  const s = obj(raw);
  const t = templateOf(s.t);
  const v = variantOf(t, s.v);
  const f = {};
  for (const [k, slot] of Object.entries(t.slots)) {
    if (slot.kind === "pic" || typeof obj(s.f)[k] !== "string") continue;
    f[k] = text(s.f[k], slot.kind === "line" ? LIMITS.slot : LIMITS.body);
  }
  const out = { t: t.id, v, f };
  const pic = cleanPic(s.pic);
  if (pic) out.pic = pic;
  if (familyOf(s.fh)) out.fh = s.fh.slice(0, 80);
  if (familyOf(s.fb)) out.fb = s.fb.slice(0, 80);
  if (MARKS.includes(s.mark) || s.mark === "none") out.mark = s.mark;
  const wear = Math.round(num(s.wear, 0, 2, 0));
  if (wear) out.wear = wear;
  return out;
}

export function cleanHandout(raw) {
  const h = obj(raw);
  const pages = (Array.isArray(h.pages) ? h.pages : []).slice(0, LIMITS.pages)
    .map((p) => ({ front: cleanSide(obj(p).front), back: obj(p).back ? cleanSide(p.back) : null }));
  if (!pages.length) pages.push({ front: cleanSide({}), back: null });
  return {
    id: isId(h.id) ? h.id : newId(),
    name: text(h.name, LIMITS.name),
    from: text(h.from, LIMITS.from),
    plain: text(h.plain, LIMITS.plain),
    pages,
    by: isId(h.by) ? h.by : null,
    // A GM has written on this player's page: there may be words under its bars now.
    ...(h.edited ? { edited: true } : {}),
    at: num(h.at, 0, 9e15, 0),
    // `ver` moves when what its readers see changes; `rev` with every save, and only GMs hear it.
    ver: Math.round(num(h.ver, 1, 1e9, 1)),
    rev: Math.round(num(h.rev, 0, 1e9, 0)),
  };
}

/* ── words ─────────────────────────────────────────────────────────────── */

/**
 * Words the GM blacked out, `||like this||`, leave the GM's client as bars of the same length.
 * What is under the bar is never sent, so no console can lift it.
 */
export const BAR = "\u2588";
const blackOut = (s) => s.replace(BARRED, (_, w) => w.replace(/[^\s]/g, BAR));

/** Typed words without their marks: for plain text, names and finding. */
export const bare = (s) => String(s ?? "")
  .replace(/\*\*([\s\S]+?)\*\*/g, "$1").replace(/(^|[^*])\*([^*\n]+?)\*/g, "$1$2")
  .replace(/__([\s\S]+?)__/g, "$1").replace(/~~([\s\S]+?)~~/g, "$1").replace(/\|\|([\s\S]+?)\|\|/g, "$1");

const sides = (h) => h.pages.flatMap((p) => (p.back ? [p.front, p.back] : [p.front]));

/** What a side says, in reading order, with the words its template prints on it. */
export function sideWords(side, def = () => "") {
  const t = templateOf(side.t);
  return slotsOf(t, side.v).filter((k) => t.slots[k].kind !== "pic" && k !== "seal")
    .map((k) => bare(side.f[k] ?? def(t.id, k)).trim()).filter(Boolean).join("\n");
}

/** The words on it, for anyone who can't read the hand. */
export const plainOf = (h, def) => bare(h.plain).trim() || sides(h).map((s) => sideWords(s, def)).filter(Boolean).join("\n\n");

/**
 * What it is called: its name, the start of what somebody typed on it, or nothing. With the
 * words under its bars: for anybody but the GM, ask it of `readable(h)`.
 */
export function nameOf(h) {
  if (h.name.trim()) return h.name.trim();
  const f = h.pages[0].front;
  for (const k of ["title", "name", "head", "body", "cap"]) {
    const w = bare(f.f[k] ?? "").trim().split("\n")[0];
    if (w) return w.length > LIMITS.name ? `${w.slice(0, LIMITS.name - 1).trimEnd()}…` : w;
  }
  return "";
}

export const kindOf = (h) => { const k = templateOf(h.pages[0].front.t).kind; return KINDS.includes(k) ? k : "letter"; };

/** Every file of ours a Handout shows. */
export const filesOf = (h) => sides(h).map((s) => s.pic?.file).filter(Boolean);

/* ── the state ─────────────────────────────────────────────────────────── */

export const emptyState = () => ({ v: 1, seq: 0, handouts: {}, party: {}, own: {}, lying: {}, held: {}, read: {} });

const spot = (raw) => {
  const p = obj(raw);
  return { x: num(p.x, 0, 1, 0.5), y: num(p.y, 0, 1, 0.5), r: num(p.r, -12, 12, 0), z: Math.round(num(p.z, 0, 1e6, 0)), at: num(p.at, 0, 9e15, 0), ...(p.aside ? { aside: true } : {}), ...(p.set ? { set: true } : {}) };
};

/** Anything read back from a file, made total. */
export function cleanState(raw) {
  const s = obj(raw);
  const out = emptyState();
  out.seq = Math.round(num(s.seq, 0, 9e15, 0));
  for (const h of Object.values(obj(s.handouts)).slice(0, LIMITS.vault)) { const c = cleanHandout(h); out.handouts[c.id] = c; }
  const has = (id) => Object.hasOwn(out.handouts, id);
  for (const [id, p] of Object.entries(obj(s.party))) if (has(id)) out.party[id] = spot(p);
  for (const [u, desk] of Object.entries(obj(s.own))) {
    for (const [id, p] of Object.entries(obj(desk))) if (isId(u) && has(id)) (out.own[u] ??= {})[id] = spot(p);
  }
  for (const [id, l] of Object.entries(obj(s.lying))) {
    if (has(id) && isId(l?.key) && typeof l.scene === "string") out.lying[id] = { key: l.key, scene: l.scene, x: num(l.x, -1e6, 1e6, 0), y: num(l.y, -1e6, 1e6, 0), at: num(l.at, 0, 9e15, 0) };
  }
  for (const [u, h] of Object.entries(obj(s.held))) if (has(h?.id) && isId(u)) out.held[u] = { id: h.id, at: num(h.at, 0, 9e15, 0), was: h.was ?? null };
  for (const [id, by] of Object.entries(obj(s.read))) {
    if (!has(id)) continue;
    for (const [u, r] of Object.entries(obj(by))) if (isId(u)) (out.read[id] ??= {})[u] = { ver: Math.round(num(r?.ver, 0, 1e9, 1)), pages: (Array.isArray(r?.pages) ? r.pages : []).filter(Number.isInteger).slice(0, LIMITS.pages), back: !!r?.back };
  }
  return out;
}

/** Who can read it now. */
export const holders = (state, id) => Object.keys(state.own).filter((u) => state.own[u]?.[id]);
export const isGiven = (state, id) => !!state.party[id] || !!state.lying[id] || holders(state, id).length > 0 || Object.values(state.held).some((h) => h.id === id);
const mayRead = (state, user, id) => !!state.party[id] || !!state.own[user]?.[id] || state.held[user]?.id === id;
/** A page a player wrote, has, and nobody else has: theirs, and not the GM's to read. One the GM took back is the GM's. */
export const isKept = (state, h) => !!h?.by && (!!state.own[h.by]?.[h.id] || state.held[h.by]?.id === h.id) && !state.party[h.id] && !state.lying[h.id] && !holders(state, h.id).some((u) => u !== h.by) && !Object.entries(state.held).some(([u, x]) => x.id === h.id && u !== h.by);
/** Its name as the players may read it. */
const publicName = (h) => nameOf(readable(h));
const readBy = (state, id) => Object.keys(state.read[id] ?? {});

/* ── what may happen ───────────────────────────────────────────────────── */

/**
 * Apply one thing somebody did. `who` is { id, gm } as the SERVER named the sender, never as the
 * message did. `world` is { now, players: [ids], onScene(user, scene) }: may that user be standing
 * on that scene right now?
 *
 * Returns { state, news, undo } with a new state, or { error } (a key of GLHO.error) and nothing
 * changed. `news` is what to tell whom: { to: "all" | "stream" | [user ids], t, ... }.
 */
export function apply(before, op, who, world) {
  const state = structuredClone(before);
  const { now, players } = world;
  const news = [];
  const id = op?.id;
  const h = typeof id === "string" && Object.hasOwn(state.handouts, id) ? state.handouts[id] : null;
  const no = (error) => ({ error });
  const done = (extra = {}) => { state.seq += 1; return { state, news, ...extra }; };
  const top = (desk) => Math.max(0, ...Object.values(desk).map((p) => p.z)) + 1;
  const lay = (desk, hid, give = {}) => { desk[hid] = spot({ ...desk[hid], ...give, z: top(desk), at: desk[hid]?.at || now, r: desk[hid]?.r ?? tilt(hid) }); };
  const toOwn = (u, hid) => { state.own[u] ??= {}; lay(state.own[u], hid); delete state.own[u][hid].aside; };
  const offOwn = (u, hid) => { if (state.own[u]) { delete state.own[u][hid]; if (!Object.keys(state.own[u]).length) delete state.own[u]; } };
  const unhold = (hid) => { for (const [u, x] of Object.entries(state.held)) if (x.id === hid) { delete state.held[u]; news.push({ to: [u], t: "gone", id: hid }); } };
  // In somebody's hand, undo puts it back where it lay.
  const inHand = () => Object.values(state.held).find((x) => x.id === id);
  const snap = () => structuredClone({ id, party: state.party[id] ?? null, lying: state.lying[id] ?? inHand()?.was ?? null, own: Object.fromEntries(holders(state, id).map((u) => [u, state.own[u][id]])) });

  // The stream may still be showing it.
  const offStream = () => { if (before.party[id] && !state.party[id]) news.push({ to: "stream", t: "away", id }); };

  if (who.gm) {
    switch (op.t) {
      case "save": {
        const c = cleanHandout(op.handout);
        const old = state.handouts[c.id];
        // Somebody else saved it since this one was opened: say so, and lose neither.
        if (old && old.rev !== c.rev) return no("stale");
        c.rev += 1;
        // A page a player keeps to themselves is theirs: a GM can't rewrite it by accident.
        c.by = old?.by ?? null;
        c.at = old?.at || now;
        c.ver = old ? old.ver : 1;
        const words = (x) => JSON.stringify([x.pages, x.plain]);
        const wrote = !!old && (words(old) !== words(c) || old.name !== c.name);
        delete c.edited;
        if (c.by && (old.edited || wrote)) c.edited = true;
        if (old && words(old) !== words(c)) {
          // Changed after it was given: everyone who has it gets "New" on it again.
          if (isGiven(state, c.id)) c.ver = old.ver + 1;
        }
        if (!old && Object.keys(state.handouts).length >= LIMITS.vault) return no("full");
        state.handouts[c.id] = c;
        return done({ rev: c.rev });
      }
      case "remove": {
        if (!h) return no("gone");
        unhold(id);
        delete state.handouts[id]; delete state.party[id]; delete state.lying[id]; delete state.read[id];
        for (const u of Object.keys(state.own)) offOwn(u, id);
        offStream();
        return done();
      }
      case "show": {
        if (!h) return no("gone");
        const undo = snap();
        lay(state.party, id); delete state.party[id].aside; delete state.lying[id];
        unhold(id);
        for (const u of holders(state, id)) offOwn(u, id);
        news.push({ to: "all", t: "shown", id }, { to: "stream", t: "shown", id });
        return done({ undo });
      }
      case "slip": {
        if (!h) return no("gone");
        const to = (Array.isArray(op.users) ? op.users : []).filter((u) => players.includes(u));
        if (!to.length) return no("nobody");
        const undo = snap();
        for (const u of to) toOwn(u, id);
        news.push({ to, t: "slipped", id });
        return done({ undo });
      }
      case "leave": {
        if (!h) return no("gone");
        if (typeof op.scene !== "string" || !op.scene) return no("nowhere");
        if (!state.lying[id] && Object.keys(state.lying).length >= LIMITS.lying) return no("manyLying");
        const undo = snap();
        unhold(id);
        state.lying[id] = { key: state.lying[id]?.key ?? newId(), scene: op.scene, x: num(op.x, -1e6, 1e6, 0), y: num(op.y, -1e6, 1e6, 0), at: now };
        return done({ undo });
      }
      case "take": {
        if (!h) return no("gone");
        const from = new Set([...holders(state, id), ...(state.party[id] ? players : [])]);
        unhold(id);
        delete state.party[id]; delete state.lying[id];
        for (const u of holders(state, id)) offOwn(u, id);
        if (from.size) news.push({ to: [...from], t: "taken", id });
        offStream();
        return done();
      }
      case "restore": {
        // Undo of a show, a slip or a leave: who holds it is as it was before.
        if (!h || op.was?.id !== id) return no("gone");
        const now_ = new Set([...holders(state, id), ...(state.party[id] ? players : [])]);
        unhold(id);
        if (op.was.party) state.party[id] = spot(op.was.party); else delete state.party[id];
        if (op.was.lying) state.lying[id] = op.was.lying; else delete state.lying[id];
        for (const u of holders(state, id)) offOwn(u, id);
        for (const [u, p] of Object.entries(obj(op.was.own))) (state.own[u] ??= {})[id] = spot(p);
        const lost = [...now_].filter((u) => !mayRead(state, u, id));
        if (lost.length) news.push({ to: lost, t: "taken", id });
        offStream();
        return done();
      }
      case "away":
        news.push({ to: "all", t: "away", id }, { to: "stream", t: "away", id });
        return done();
      case "let-go": {
        // The player's connection dropped, or three minutes passed with it in their hand.
        const held = state.held[op.user];
        if (!held) return no("gone");
        delete state.held[op.user];
        lay(state.party, held.id);
        news.push({ to: [op.user], t: "gone", id: held.id }, { to: "all", t: "went", who: op.user, where: "party", name: publicName(state.handouts[held.id]) });
        return done();
      }
      default: break;
    }
  }

  /* What a player may do (and a GM too, where it makes sense). */
  switch (op?.t) {
    case "pick": {
      const found = Object.entries(state.lying).find(([, l]) => l.key === op.key);
      if (!found) return no("gotThere");
      if (who.gm || !players.includes(who.id)) return no("notYours");
      const [hid, was] = found;
      // Every browser knows every mark's key, so the map it lies on has to be the one they are on.
      if (!world.onScene?.(who.id, was.scene)) return no("notYours");
      if (state.held[who.id]) lay(state.party, state.held[who.id].id);
      delete state.lying[hid];
      state.held[who.id] = { id: hid, at: now, was };
      news.push({ to: [who.id], t: "picked", id: hid }, { to: "all", not: who.id, t: "picks", who: who.id }, { to: "stream", t: "picks", who: who.id });
      return done();
    }
    case "put": {
      const held = state.held[who.id];
      if (!held) return no("gone");
      const hid = held.id;
      delete state.held[who.id];
      if (op.where === "back" && held.was) state.lying[hid] = held.was;
      else if (op.where === "own") { toOwn(who.id, hid); }
      else lay(state.party, hid);
      const where = op.where === "back" && held.was ? "back" : op.where === "own" ? "own" : "party";
      news.push({ to: "all", t: "went", who: who.id, where, ...(where === "party" ? { name: publicName(state.handouts[hid]) } : {}) });
      return done();
    }
    case "pass": {
      // Own Desk: to one player, to the party's Desk, or up in front of everyone.
      if (!h) return no("gone");
      const mine = !!state.own[who.id]?.[id];
      const party = !!state.party[id];
      if (op.to === "show" && (mine || party)) {
        offOwn(who.id, id); lay(state.party, id);
        news.push({ to: "all", t: "shown", id, by: who.id }, { to: "stream", t: "shown", id });
        return done();
      }
      if (op.to === "party" && mine) {
        offOwn(who.id, id); lay(state.party, id);
        news.push({ to: "all", t: "went", who: who.id, where: "party", name: publicName(h) });
        return done();
      }
      if (op.to === "mine" && party && !who.gm) {
        delete state.party[id]; toOwn(who.id, id);
        news.push({ to: "all", t: "went", who: who.id, where: "took", name: publicName(h) });
        return done();
      }
      if (op.to === "gm" && mine && h.by === who.id) {
        news.push({ to: "gms", t: "forGM", id, by: who.id });
        return done();
      }
      if (isId(op.to) && mine && op.to !== who.id && players.includes(op.to)) {
        offOwn(who.id, id); toOwn(op.to, id);
        news.push({ to: [op.to], t: "slipped", id, by: who.id });
        return done();
      }
      return no("notYours");
    }
    case "move": {
      const desk = op.desk === "party" ? state.party : state.own[who.id];
      if (!h || !desk?.[id]) return no("gone");
      desk[id] = spot({ ...desk[id], x: op.x, y: op.y, z: top(desk), set: true });
      return done({ quiet: true });
    }
    case "tidy": {
      const desk = op.desk === "party" ? state.party : state.own[who.id];
      if (!desk) return done({ quiet: true });
      const list = (Array.isArray(op.spots) ? op.spots : []).slice(0, LIMITS.vault);
      for (const s of list) if (typeof s?.id === "string" && Object.hasOwn(desk, s.id)) desk[s.id] = spot({ ...desk[s.id], x: s.x, y: s.y, r: s.r, z: s.z, set: true });
      return done({ quiet: true });
    }
    case "aside": {
      const p = h && state.own[who.id]?.[id];
      if (!p) return no("gone");
      if (op.on) p.aside = true; else delete p.aside;
      return done({ quiet: true });
    }
    case "read": {
      if (!h || who.gm || !mayRead(state, who.id, id)) return no("notYours");
      const r = ((state.read[id] ??= {})[who.id] ??= { ver: 0, pages: [], back: false });
      if (r.ver !== h.ver) { r.ver = h.ver; r.pages = []; r.back = false; }
      const page = Math.round(num(op.page, 0, h.pages.length - 1, 0));
      if (!r.pages.includes(page)) r.pages.push(page);
      if (op.back) r.back = true;
      return done({ quiet: true });
    }
    case "write": {
      // A page of a player's own. They may change it while nobody else has it.
      if (who.gm || !players.includes(who.id)) return no("notYours");
      const c = cleanHandout({ ...op.handout, by: who.id });
      for (const s of sides(c)) if (s.pic?.file) delete s.pic;
      const old = state.handouts[c.id];
      if (old && (old.by !== who.id || old.edited || !state.own[who.id]?.[c.id] || holders(state, c.id).some((u) => u !== who.id) || state.party[c.id] || state.lying[c.id] || Object.values(state.held).some((x) => x.id === c.id))) return no("notYours");
      const count = Object.values(state.handouts).filter((x) => x.by === who.id).length;
      if (!old && count >= LIMITS.pagesByPlayer) return no("manyPages");
      delete c.edited;
      c.at = old?.at || now; c.ver = (old?.ver ?? 0) + 1; c.rev = (old?.rev ?? 0) + 1; c.from = "";
      state.handouts[c.id] = c;
      toOwn(who.id, c.id);
      (state.read[c.id] ??= {})[who.id] = { ver: c.ver, pages: [0], back: true };
      return done();
    }
    case "unwrite": {
      if (!h || h.by !== who.id || !isKept(state, h) || state.held[who.id]?.id === id) return no("notYours");
      delete state.handouts[id]; delete state.read[id]; offOwn(who.id, id);
      return done();
    }
    default: return no("unknown");
  }
}

/** A turn of up to 4°, the same on every screen. */
export function tilt(id) {
  let n = 7;
  for (const c of String(id)) n = (n * 31 + c.charCodeAt(0)) % 9973;
  return Math.round(((n % 81) / 10 - 4) * 10) / 10;
}

/* ── what each is sent ─────────────────────────────────────────────────── */

/** A Handout as somebody who has it may read it. Nothing under a black bar, nothing about the giving. */
export function readable(h) {
  const side = (s) => s && { ...s, f: Object.fromEntries(Object.entries(s.f).map(([k, v]) => [k, blackOut(v)])) };
  return { id: h.id, name: blackOut(h.name), from: blackOut(h.from), plain: blackOut(h.plain), by: h.by, at: h.at, ver: h.ver, pages: h.pages.map((p) => ({ front: side(p.front), back: side(p.back) })) };
}

/** The party's Desk, for the world: every player may read all of it. */
export const partyView = (state) => Object.fromEntries(Object.keys(state.party).map((id) => [id, readable(state.handouts[id])]));
export const layoutView = (state) => Object.fromEntries(Object.entries(state.party).map(([id, p]) => [id, { ...p }]));

/** What lies on a map: a place and a kind. The key is not the Handout's id. */
export const lyingView = (state) => Object.entries(state.lying).map(([id, l]) => ({ key: l.key, scene: l.scene, x: l.x, y: l.y, kind: kindOf(state.handouts[id]) }));

/** One player's own: only ever sent to that player. */
export function ownView(state, user) {
  const own = state.own[user] ?? {};
  const held = state.held[user] ?? null;
  const ids = new Set([...Object.keys(own), ...(held ? [held.id] : [])]);
  const read = {};
  for (const id of new Set([...ids, ...Object.keys(state.party)])) { const r = state.read[id]?.[user]; if (r) read[id] = r.ver; }
  return {
    seq: state.seq,
    // A page of their own they get as they typed it, to go on with it. Once a GM wrote on it, as everybody would.
    handouts: Object.fromEntries([...ids].map((id) => { const h = state.handouts[id]; return [id, h.by !== user ? readable(h) : h.edited ? { ...readable(h), edited: true } : { ...readable(h), pages: structuredClone(h.pages) }]; })),
    desk: structuredClone(own),
    held: held ? { id: held.id, back: !!held.was } : null,
    // "You and Tamsin have this": the others it was slipped to.
    with: Object.fromEntries(Object.keys(own).map((id) => [id, holders(state, id).filter((u) => u !== user)]).filter(([, l]) => l.length)),
    read,
  };
}

export { readBy };
export const TEMPLATE_COUNT = TEMPLATES.length;
