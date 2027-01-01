/**
 * Handouts: who knows what, and how it gets there.
 *
 * One GM client is the authority (`core/gm-authority.mjs`; never the stream login). It alone
 * changes the state (`model.mjs` `apply`), keeps it in the Vault and tells the others:
 *   - the other GMs get the whole state, over the socket, by name;
 *   - a player gets their own Desk and what they hold, over the socket, by name;
 *   - the party's Desk and the marks on the maps are world settings: every player may read them.
 * Foundry's server delivers a message with `recipients` to those users and to nobody else, and
 * says itself who sent it. An operation is judged by that name, never by one in the message.
 *
 * The same GM may have two windows open. One of them writes (the first that was there); the
 * others send it what they do, like any other GM.
 */

import { SUITE_ID, warn } from "../../core/const.mjs";
import { authorityGM, isAuthority, isStreamLogin, seesTruth, truthGMIds } from "../../core/gm-authority.mjs";
import { emitSocket, onSocket, onSocketConnection } from "../../core/socket.mjs";
import { FEATURE_ID, HOOK_VIEW, SETTINGS, TIMES } from "./constants.mjs";
import { apply, cleanHandout, cleanState, isKept, kindOf, layoutView, lyingView, nameOf, newId, ownView, partyView, readable } from "./model.mjs";
import * as vault from "./vault.mjs";

const t = (k, d) => (d ? game.i18n.format(k, d) : game.i18n.localize(k));
const EMPTY = Object.freeze({ seq: 0, handouts: {}, desk: {}, held: null, with: {}, read: {} });

let state = null;      // the GMs' (null until known)
let own = EMPTY;       // a player's
let loading = null;
let wasAuthority = false;
const sent = new Map(); // user id → the last own view sent, as JSON
const put = new Map();  // setting → what was last written to it, as JSON
const listeners = new Set();

/* ── which window writes ───────────────────────────────────────────────── */

const TAB = newId(12);
let writer = null;     // the other window of this GM that writes, if there is one
/** Is it this window that changes the state? Never the stream login's, even with no other GM here. */
const others = new Map(); // this user's other windows → when one was last heard
const HEARD = 150_000;    // a hidden tab's clock may tick once a minute
const othersHere = () => [...others.values()].some((at) => Date.now() - at < HEARD);
const mayWrite = () => seesTruth() && isAuthority() && !writer;
/** Tell some users. The server sends it to all their windows, this one too: `tab` tells them apart. */
const send = (msg, recipients) => emitSocket(FEATURE_ID, { ...msg, tab: TAB }, { recipients });

/** Ask this GM's other windows whether one of them writes. */
async function claim() {
  writer = null;
  send({ t: "claim" }, [game.user.id]);
  await new Promise((r) => setTimeout(r, 400));
  return !writer;
}

/** Another window writes. Is it still there? It may have been closed without a word; then this one takes its place. */
let asking = null, heard = null;
function writerThere() {
  return asking ??= new Promise((r) => {
    heard = r;
    send({ t: "ping" }, [game.user.id]);
    setTimeout(() => r(false), 1200);
  }).then((there) => {
    asking = heard = null;
    if (!there && writer) { writer = null; wasAuthority = false; loading = null; seats(); }
    return there;
  });
}

const get = (key, fallback) => { try { return game.settings.get(SUITE_ID, key) ?? fallback; } catch { return fallback; } };

/** Users who can be given something: not a GM, not the stream. */
export const playerUsers = () => game.users.filter((u) => !u.isGM && !isStreamLogin(u) && u.role > 0);
const isPlayer = () => !game.user.isGM && !isStreamLogin(game.user);
export const nameOfUser = (id) => { const u = game.users.get(id); return u?.character?.name ?? u?.name ?? "?"; };
/** "Kai", "Kai and Mira", "Kai, Mira and Tomas", in this client's language. */
export const nameList = (ids) => {
  const names = ids.map(nameOfUser);
  try { return new Intl.ListFormat(game.i18n.lang, { type: "conjunction" }).format(names); } catch { return names.join(", "); }
};

/** What something is called here: its name, the start of its words, or what kind of thing it is. */
export const titleOf = (h) => nameOf(h) || t(`GLHO.tpl.${h.pages[0].front.t}.name`);

/* ── what this client may see ──────────────────────────────────────────── */

let partyCache = null, partyRaw = null;
export const view = {
  get state() { return state; },
  /** The party's Desk: { id: readable Handout }. */
  get party() {
    const raw = get(SETTINGS.party, {});
    if (raw !== partyRaw) { partyRaw = raw; partyCache = Object.fromEntries(Object.values(raw).map((h) => { const c = cleanHandout(h); return [c.id, c]; })); }
    return partyCache;
  },
  get layout() { return get(SETTINGS.layout, {}); },
  get lying() { const l = get(SETTINGS.lying, []); return Array.isArray(l) ? l : []; },
  get own() { return own; },
  /** A Handout this user may read, or null. */
  find(id) { return own.handouts[id] ?? this.party[id] ?? state?.handouts[id] ?? null; },
  /** Has this player read it as it is now? */
  isNew: (h) => isPlayer() && own.read[h.id] !== h.ver,
  get gmHere() { return !!authorityGM() && !isStreamLogin(authorityGM()); },
  /** Is `own` what the GM says now, and not this browser's copy of it? */
  get sure() { return live && this.gmHere; },
  /** What a GM may look through: everything but the pages players keep to themselves. */
  get library() { return state ? Object.values(state.handouts).filter((h) => !isKept(state, h)) : []; },
};

/** Hear something that happened to this client: fn(news). Returns the unsubscribe. */
export function onNews(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function tell(n) { for (const fn of listeners) { try { fn(n); } catch (e) { warn("handouts | a screen failed", e); } } }
let live = false;
let drawn = 0;
function changed() { if (!drawn) drawn = setTimeout(() => { drawn = 0; Hooks.callAll(HOOK_VIEW); }, 0); }

/* ── doing something ───────────────────────────────────────────────────── */

const waiting = new Map();
const answered = new Map(); // what was asked of this window, by whom and under which number → its answer
let rid = 0;

/**
 * Do something (model.mjs `apply`). Resolves to { undo?, rev? } or { error }, and says the error itself
 * unless `quiet`.
 */
export async function act(op, { quiet = false } = {}) {
  const n = `${TAB}${++rid}`;
  let res;
  // Becoming the one that writes may end with another window writing.
  if (mayWrite()) await ready();
  if (mayWrite()) res = await run(op, game.user.id);
  else if (!view.gmHere) res = { error: "noGM" };
  else {
    res = await new Promise((resolve) => {
      waiting.set(n, resolve);
      const ask = () => send({ t: "op", rid: n, op }, [authorityGM()?.id].filter(Boolean));
      let again = writer ? 4 : 2;
      const late = async () => {
        if (!waiting.has(n)) return;
        // The GM's window is slow, or was just opened and didn't hear. It does a thing once, however often it is asked.
        if (again-- > 0 && (writer ? await writerThere() : view.gmHere)) { if (waiting.has(n)) { ask(); setTimeout(late, 2800); } return; }
        if (waiting.delete(n)) resolve({ error: "noGM", late: true });
      };
      ask();
      setTimeout(late, 2800);
    });
    // The other window was closed without a word: this one takes its place.
    if (res.late && !writer && mayWrite()) return act(op, { quiet });
  }
  if (res.error && !quiet) ui.notifications.warn(t(`GLHO.error.${res.error}`));
  return res;
}

async function run(op, userId) {
  await ready();
  if (!state) return { error: "vault" };
  const user = game.users.get(userId);
  if (!user || isStreamLogin(user)) return { error: "unknown" };
  const before = state;
  const res = apply(before, op, { id: userId, gm: user.isGM }, { now: Date.now(), players: playerUsers().map((u) => u.id), onScene });
  if (res.error) return { error: res.error };
  // What can't be shown to everybody is not kept either.
  try { partyView(res.state); lyingView(res.state); for (const u of playerUsers()) ownView(res.state, u.id); } catch (e) { warn("handouts | refused", e); return { error: "unknown" }; }
  state = res.state;
  vault.save(state, res.quiet ? 1500 : 500);
  publish();
  for (const n of res.news) deliver(n, before);
  changed();
  return { undo: res.undo ?? null, rev: res.rev ?? null };
}

/** May this player be standing on that scene? They say themselves which one they look at; what they have there, they can't. */
function onScene(userId, sceneId) {
  const user = game.users.get(userId), scene = game.scenes.get(sceneId);
  if (!user || !scene || user.viewedScene !== sceneId) return false;
  if (scene.tokens.some((tk) => tk.actor?.testUserPermission(user, "OBSERVER"))) return true;
  return !scene.tokenVision && (scene.active || (scene.navigation && scene.testUserPermission(user, "LIMITED")));
}

/** Bring every projection up to date. Only what changed is written or sent. */
function publish() {
  // Against what was last sent: an answer may still be on its way.
  const set = (key, value) => {
    const json = JSON.stringify(value);
    if ((put.get(key) ?? JSON.stringify(get(key, null))) === json) return;
    put.set(key, json);
    game.settings.set(SUITE_ID, key, value).catch((e) => { put.delete(key); warn(`handouts | ${key}`, e); });
  };
  set(SETTINGS.party, partyView(state));
  set(SETTINGS.layout, layoutView(state));
  set(SETTINGS.lying, lyingView(state));
  for (const u of playerUsers()) if (u.active) sendOwn(u.id);
  send({ t: "gm", state, writes: true }, activeGMs().filter((id) => id !== game.user.id || othersHere()));
}
/** The GMs who are here, this one's other windows too. */
const activeGMs = () => truthGMIds().filter((id) => game.users.get(id)?.active);

function sendOwn(userId, always = false) {
  const v = ownView(state, userId);
  // `seq` moves with everybody's doings: sending it would tell a player that something happened.
  v.seq = 0;
  const json = JSON.stringify(v);
  if (!always && sent.get(userId) === json) return;
  sent.set(userId, json);
  send({ t: "own", view: v }, [userId]);
}

function deliver(n, before) {
  const { to, not, ...news } = n;
  const h = (news.id && (state.handouts[news.id] ?? before.handouts[news.id])) || null;
  const active = game.users.filter((u) => u.active);
  if (to === "stream") {
    // The broadcast: the face of the first page, and only of what everyone is shown.
    const ids = active.filter((u) => isStreamLogin(u)).map((u) => u.id);
    if (!ids.length) return;
    const msg = { t: news.t, ...(news.who ? { who: news.who } : {}) };
    if (news.t === "shown") { const r = readable(h); msg.h = { ...r, plain: "", pages: [{ front: r.pages[0].front, back: null }] }; }
    send({ t: "news", n: msg }, ids);
    return;
  }
  const ids = to === "all" ? active.filter((u) => !isStreamLogin(u) && u.id !== not).map((u) => u.id)
    : to === "gms" ? truthGMIds().filter((id) => game.users.get(id)?.active) : to.filter((id) => game.users.get(id)?.active);
  if (news.t === "went" && !news.name && news.where === "party" && h) news.name = titleOf(readable(h));
  if (["shown", "slipped", "picked", "forGM"].includes(news.t) && h) news.h = readable(h);
  if (ids.length) send({ t: "news", n: news }, ids);
  if (ids.includes(game.user.id)) tell(news);
}

/* ── becoming the authority ────────────────────────────────────────────── */

function ready() {
  if (!mayWrite()) return loading ?? Promise.resolve();
  loading ??= takeOver().catch((e) => {
    warn("handouts | the Vault could not be opened", e);
    ui.notifications.error("GLHO.error.vault", { localize: true });
    loading = null;
  });
  return loading;
}

async function takeOver() {
  if (!await claim()) { loading = null; hello(); return; }
  // Another window may say that it writes while this one is still looking.
  const yields = () => { if (writer) { loading = null; hello(); } return !!writer; };
  const got = await vault.load();
  if (yields()) return;
  // Another GM may hold something newer than the file: theirs was about to be written.
  const gms = activeGMs().filter((id) => id !== game.user.id);
  if (gms.length) {
    send({ t: "hello" }, gms);
    await new Promise((r) => setTimeout(r, 700));
    if (yields()) return;
  }
  // So may this window, from just before it was reloaded.
  const left = recall(LEFT());
  const mine = left ? cleanState(left) : null;
  if (mine && mine.seq > (state?.seq ?? 0)) state = mine;
  if (state && state.seq > got.state.seq) vault.save(state, 0);
  else state = got.state;
  if (!got.secret) ui.notifications.warn(t("GLHO.vault.notPrivate", { path: vault.folder() }), { permanent: true });
  wasAuthority = true;
  sent.clear(); put.clear();
  publish();
  changed();
}

function seats() {
  if (!seesTruth()) return;
  if (isAuthority()) { if (!writer && (!wasAuthority || !state)) ready(); } else {
    writer = null;
    if (wasAuthority) { wasAuthority = false; loading = null; vault.flush(); }
  }
}

/* ── what a reload would lose ──────────────────────────────────────────── */

const LEFT = () => `glho.left.${game.world.id}.${game.user.id}`;
const DRAFT = () => `glho.draft.${game.world.id}.${game.user.id}`;
/** Read it once. In this window's own storage: nobody else who uses this browser later finds it. */
function recall(key) {
  try { const v = sessionStorage.getItem(key); sessionStorage.removeItem(key); return JSON.parse(v ?? "null"); } catch { return null; }
}
const remember = (key, value) => { try { sessionStorage.setItem(key, JSON.stringify(value)); } catch { /* no room */ } };
let unsaved = () => null;
/** The maker says what it has that isn't saved: fn() → { draft, sent }, or null. `sent`: a save is on its way. */
export const onLeave = (fn) => { unsaved = fn; };
function leave() {
  const typed = seesTruth() ? unsaved() : null;
  if (typed) remember(DRAFT(), typed);
  if (!mayWrite()) return;
  if (state && vault.unsaved()) { remember(LEFT(), state); vault.flush(); }
  if (wasAuthority) send({ t: "bye" }, [game.user.id]);
}
/** What was being typed when the window was reloaded. */
async function pickUpDraft() {
  const typed = seesTruth() ? recall(DRAFT()) : null;
  if (!typed?.draft) return;
  const { draft, sent: onItsWay } = typed;
  // The save that was on its way may have arrived: then this is the one after it.
  if (onItsWay && view.state?.handouts[draft.id]?.rev === draft.rev + 1) draft.rev += 1;
  const res = await act({ t: "save", handout: draft }, { quiet: true });
  if (res.error === "stale") await act({ t: "save", handout: { ...draft, id: newId(), rev: 0 } });
  else if (res.error) remember(DRAFT(), typed);
}

/* ── a thing in somebody's hand doesn't stay there ─────────────────────── */

const letGo = (user) => act({ t: "let-go", user }, { quiet: true });
function watchHands() {
  if (!mayWrite() || !state) return;
  for (const [u, h] of Object.entries(state.held)) if (Date.now() - h.at > TIMES.held) letGo(u);
}

/* ── the wire ──────────────────────────────────────────────────────────── */

const CACHE = () => `glho.own.${game.world.id}.${game.user.id}`;
const cleanOwn = (raw) => {
  const handouts = Object.fromEntries(Object.values(raw?.handouts ?? {}).map((h) => { const c = cleanHandout(h); return [c.id, c]; }));
  return { ...EMPTY, ...raw, handouts };
};

async function receive(msg, _claimed, { attested }) {
  if (msg.tab === TAB) return;
  const from = attested ? game.users.get(attested) : null;
  if (!from) return;
  const fromGM = seesTruth(from);
  const fromMe = from.id === game.user.id && fromGM;
  if (fromMe) others.set(msg.tab, Date.now());
  switch (msg.t) {
    case "op": {
      if (!seesTruth()) return;
      // When one window of a GM closes, Foundry says for a moment that they are gone. What was asked then still counts.
      for (let i = 0; i < 12 && !isAuthority(); i++) await new Promise((r) => setTimeout(r, 200));
      if (!isAuthority() || (writer && await writerThere())) return;
      await ready();
      if (!mayWrite()) return;
      const key = `${from.id}:${String(msg.rid).slice(0, 40)}`;
      if (!answered.has(key)) {
        answered.set(key, run(msg.op, from.id));
        if (answered.size > 200) answered.delete(answered.keys().next().value);
      }
      const res = await answered.get(key);
      send({ t: "ack", rid: msg.rid, res }, [from.id]);
      return;
    }
    case "claim":
      // Another window of this GM asks. Who already writes goes on; of two that ask at once, one does.
      if (fromMe && mayWrite() && (wasAuthority || TAB < msg.tab)) send({ t: "mine" }, [from.id]);
      return;
    case "mine":
      if (!fromMe) return;
      // Both write, after one of them was frozen for a while: the one with the lower name goes on.
      if (wasAuthority && mayWrite() && TAB < msg.tab) { send({ t: "gm", state, writes: true }, [from.id]); return; }
      writer = msg.tab;
      heard?.(true);
      wasAuthority = false; loading = null;
      return;
    case "ping":
      if (fromMe && mayWrite() && (wasAuthority || loading)) send({ t: "mine" }, [from.id]);
      return;
    case "bye":
      if (fromMe) others.delete(msg.tab);
      if (fromMe && writer === msg.tab) { writer = null; loading = null; seats(); }
      return;
    case "ack": {
      if (!fromGM) return;
      const done = waiting.get(msg.rid);
      waiting.delete(msg.rid);
      done?.(msg.res ?? { error: "unknown" });
      return;
    }
    case "hello":
      if (fromGM && seesTruth()) { if (state) send({ t: "gm", state, writes: wasAuthority }, [from.id]); return; }
      if (!mayWrite() || isStreamLogin(from)) return;
      await ready();
      if (state) sendOwn(from.id, true);
      return;
    case "gm": {
      if (!fromGM || !seesTruth()) return;
      const s = cleanState(msg.state);
      // Two windows of this GM that both write: the one with the lower name goes on.
      if (fromMe && msg.writes && isAuthority() && (!wasAuthority || msg.tab < TAB)) { writer = msg.tab; wasAuthority = false; loading = null; }
      // The one that writes is right, also when it began again from an older file.
      if (state && s.seq < state.seq && !(msg.writes && !wasAuthority && from.id === authorityGM()?.id)) return;
      if (wasAuthority && state && s.seq <= state.seq) return;
      state = s;
      if (wasAuthority) { vault.save(state); publish(); }
      changed();
      return;
    }
    case "own":
      if (!fromGM || !isPlayer()) return;
      own = cleanOwn(msg.view);
      live = true;
      // Their own copy, for a night without the GM. It is theirs to read.
      try { localStorage.setItem(CACHE(), JSON.stringify(own)); } catch { /* no room: it is asked for again */ }
      changed();
      return;
    case "news": {
      if (!fromGM || !msg.n) return;
      const n = { ...msg.n };
      if (n.h) n.h = cleanHandout(n.h);
      tell(n);
      return;
    }
    default:
  }
}

const hello = () => {
  if (isStreamLogin(game.user)) return;
  const to = seesTruth() ? activeGMs() : [authorityGM()?.id].filter(Boolean);
  if (to.length) send({ t: "hello" }, to);
};

export async function start() {
  onSocket(FEATURE_ID, receive);
  if (isPlayer()) {
    try { const c = JSON.parse(localStorage.getItem(CACHE()) ?? "null"); if (c) own = cleanOwn(c); } catch { /* none */ }
  }
  Hooks.on("userConnected", (user, connected) => {
    setTimeout(() => {
      seats();
      if (!view.gmHere) live = false;
      if (connected && user.isGM && !mayWrite()) hello();
      if (!connected && mayWrite() && state?.held[user.id]) setTimeout(() => { if (!game.users.get(user.id)?.active) letGo(user.id); }, TIMES.gone);
      if (!connected) sent.delete(user.id);
      changed();
    }, 50);
  });
  onSocketConnection((on) => {
    if (!on) { live = false; return; }
    setTimeout(() => { if (vault.unsaved()) vault.flush(); sent.clear(); seats(); hello(); }, 500);
    // What was written while the line was down may never have arrived. Another GM may have gone on: hear them first.
    setTimeout(() => { if (wasAuthority && mayWrite() && state) { put.clear(); publish(); } }, 1500);
  });
  window.addEventListener("beforeunload", leave);
  setInterval(() => { watchHands(); if (writer) writerThere(); }, 15000);
  if (mayWrite()) ready().then(pickUpDraft); else { hello(); setTimeout(pickUpDraft, 1500); }
}

export const gmTools = { kindOf, apply };
