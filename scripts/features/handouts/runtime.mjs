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
 */

import { SUITE_ID, warn } from "../../core/const.mjs";
import { authorityGM, isAuthority, isStreamLogin, seesTruth, truthGMIds } from "../../core/gm-authority.mjs";
import { emitSocket, onSocket, onSocketConnection } from "../../core/socket.mjs";
import { FEATURE_ID, HOOK_VIEW, SETTINGS, TIMES } from "./constants.mjs";
import { apply, cleanHandout, cleanState, kindOf, layoutView, lyingView, nameOf, ownView, partyView, readable } from "./model.mjs";
import * as vault from "./vault.mjs";

const t = (k, d) => (d ? game.i18n.format(k, d) : game.i18n.localize(k));
const EMPTY = Object.freeze({ seq: 0, handouts: {}, desk: {}, held: null, with: {}, read: {} });

let state = null;      // the GMs' (null until known)
let own = EMPTY;       // a player's
let loading = null;
let wasAuthority = false;
const sent = new Map(); // user id → the last own view sent, as JSON
const listeners = new Set();

const get = (key, fallback) => { try { return game.settings.get(SUITE_ID, key) ?? fallback; } catch { return fallback; } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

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
};

/** Hear something that happened to this client: fn(news). Returns the unsubscribe. */
export function onNews(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function tell(n) { for (const fn of listeners) { try { fn(n); } catch (e) { warn("handouts | a screen failed", e); } } }
let drawn = 0;
function changed() { if (!drawn) drawn = setTimeout(() => { drawn = 0; Hooks.callAll(HOOK_VIEW); }, 0); }

/* ── doing something ───────────────────────────────────────────────────── */

const waiting = new Map();
let rid = 0;

/**
 * Do something (model.mjs `apply`). Resolves to { undo? } or { error }, and says the error itself
 * unless `quiet`.
 */
export async function act(op, { quiet = false } = {}) {
  let res;
  if (isAuthority()) res = await run(op, game.user.id);
  else if (!view.gmHere) res = { error: "noGM" };
  else {
    const n = ++rid;
    res = await new Promise((resolve) => {
      waiting.set(n, resolve);
      emitSocket(FEATURE_ID, { t: "op", rid: n, op }, { recipients: [authorityGM().id] });
      setTimeout(() => { if (waiting.delete(n)) resolve({ error: "noGM" }); }, 8000);
    });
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
  const res = apply(before, op, { id: userId, gm: user.isGM }, { now: Date.now(), players: playerUsers().map((u) => u.id) });
  if (res.error) return { error: res.error };
  state = res.state;
  vault.save(state, res.quiet ? 1500 : 500);
  publish();
  for (const n of res.news) deliver(n, before);
  changed();
  return { undo: res.undo ?? null };
}

/** Bring every projection up to date. Only what changed is written or sent. */
function publish() {
  const set = (key, value) => { if (!same(get(key, null), value)) game.settings.set(SUITE_ID, key, value).catch((e) => warn(`handouts | ${key}`, e)); };
  set(SETTINGS.party, partyView(state));
  set(SETTINGS.layout, layoutView(state));
  set(SETTINGS.lying, lyingView(state));
  for (const u of playerUsers()) if (u.active) sendOwn(u.id);
  const gms = truthGMIds().filter((id) => id !== game.user.id && game.users.get(id)?.active);
  if (gms.length) emitSocket(FEATURE_ID, { t: "gm", state }, { recipients: gms });
}

function sendOwn(userId, always = false) {
  const v = ownView(state, userId);
  // `seq` moves with everybody's doings: sending it would tell a player that something happened.
  v.seq = 0;
  const json = JSON.stringify(v);
  if (!always && sent.get(userId) === json) return;
  sent.set(userId, json);
  emitSocket(FEATURE_ID, { t: "own", view: v }, { recipients: [userId] });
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
    emitSocket(FEATURE_ID, { t: "news", n: msg }, { recipients: ids });
    return;
  }
  const ids = to === "all" ? active.filter((u) => !isStreamLogin(u) && u.id !== not).map((u) => u.id)
    : to === "gms" ? truthGMIds().filter((id) => game.users.get(id)?.active) : to.filter((id) => game.users.get(id)?.active);
  if (news.t === "went" && !news.name && news.where === "party" && h) news.name = titleOf(h);
  if (["shown", "slipped", "picked", "forGM"].includes(news.t) && h) news.h = readable(h);
  if (news.name) news.name = readable({ id: "", name: news.name, from: "", plain: "", pages: [] }).name;
  const others = ids.filter((id) => id !== game.user.id);
  if (others.length) emitSocket(FEATURE_ID, { t: "news", n: news }, { recipients: others });
  if (ids.includes(game.user.id)) tell(news);
}

/* ── becoming the authority ────────────────────────────────────────────── */

function ready() {
  if (!isAuthority()) return loading ?? Promise.resolve();
  loading ??= takeOver().catch((e) => {
    warn("handouts | the Vault could not be opened", e);
    ui.notifications.error("GLHO.error.vault", { localize: true });
    loading = null;
  });
  return loading;
}

async function takeOver() {
  const got = await vault.load();
  // Another GM may hold something newer than the file: theirs was about to be written.
  const gms = truthGMIds().filter((id) => id !== game.user.id && game.users.get(id)?.active);
  if (gms.length) {
    emitSocket(FEATURE_ID, { t: "hello" }, { recipients: gms });
    await new Promise((r) => setTimeout(r, 700));
  }
  const newer = state && state.seq > got.state.seq;
  if (!newer) state = got.state;
  else vault.save(state, 0);
  if (!got.secret) ui.notifications.warn(t("GLHO.vault.notPrivate", { path: vault.folder() }), { permanent: true });
  wasAuthority = true;
  sent.clear();
  publish();
  changed();
}

function seats() {
  if (!seesTruth()) return;
  if (isAuthority()) { if (!wasAuthority || !state) { loading = null; ready(); } } else if (wasAuthority) {
    wasAuthority = false; loading = null;
    vault.flush();
  }
}

/* ── a thing in somebody's hand doesn't stay there ─────────────────────── */

const letGo = (user) => act({ t: "let-go", user }, { quiet: true });
function watchHands() {
  if (!isAuthority() || !state) return;
  for (const [u, h] of Object.entries(state.held)) if (Date.now() - h.at > TIMES.held) letGo(u);
}

/* ── the wire ──────────────────────────────────────────────────────────── */

const CACHE = () => `glho.own.${game.world.id}.${game.user.id}`;
const cleanOwn = (raw) => {
  const handouts = Object.fromEntries(Object.values(raw?.handouts ?? {}).map((h) => { const c = cleanHandout(h); return [c.id, c]; }));
  return { ...EMPTY, ...raw, handouts };
};

async function receive(msg, _claimed, { attested }) {
  const from = attested ? game.users.get(attested) : null;
  if (!from) return;
  const fromGM = seesTruth(from);
  switch (msg.t) {
    case "op": {
      if (!isAuthority()) return;
      const res = await run(msg.op, from.id);
      emitSocket(FEATURE_ID, { t: "ack", rid: msg.rid, res }, { recipients: [from.id] });
      return;
    }
    case "ack": {
      if (!fromGM) return;
      const done = waiting.get(msg.rid);
      waiting.delete(msg.rid);
      done?.(msg.res ?? { error: "unknown" });
      return;
    }
    case "hello":
      if (fromGM && seesTruth()) { if (state) emitSocket(FEATURE_ID, { t: "gm", state }, { recipients: [from.id] }); return; }
      if (!isAuthority() || isStreamLogin(from)) return;
      await ready();
      if (state) sendOwn(from.id, true);
      return;
    case "gm": {
      if (!fromGM || !seesTruth()) return;
      const s = cleanState(msg.state);
      if (state && s.seq < state.seq) return;
      if (wasAuthority && state && s.seq <= state.seq) return;
      state = s;
      changed();
      return;
    }
    case "own":
      if (!fromGM || !isPlayer()) return;
      own = cleanOwn(msg.view);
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
  const to = seesTruth() ? truthGMIds().filter((id) => id !== game.user.id) : [authorityGM()?.id].filter(Boolean);
  if (to.length) emitSocket(FEATURE_ID, { t: "hello" }, { recipients: to });
};

export async function start() {
  onSocket(FEATURE_ID, receive);
  if (isPlayer()) {
    try { const c = JSON.parse(localStorage.getItem(CACHE()) ?? "null"); if (c) own = cleanOwn(c); } catch { /* none */ }
  }
  Hooks.on("userConnected", (user, connected) => {
    setTimeout(() => {
      seats();
      if (connected && user.isGM && !isAuthority()) hello();
      if (!connected && isAuthority() && state?.held[user.id]) setTimeout(() => { if (!game.users.get(user.id)?.active) letGo(user.id); }, TIMES.gone);
      if (!connected) sent.delete(user.id);
      changed();
    }, 50);
  });
  onSocketConnection((on) => { if (on) setTimeout(() => { seats(); hello(); }, 500); });
  window.addEventListener("beforeunload", () => { if (vault.unsaved()) vault.flush(); });
  setInterval(watchHands, 15000);
  if (isAuthority()) ready(); else hello();
}

export const gmTools = { kindOf, apply };
