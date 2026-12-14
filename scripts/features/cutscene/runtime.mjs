/**
 * Cutscene — the Run: who sees it, the socket protocol, the clock, the sound,
 * and the safety nets. Every hook is registered from onReady, never at import.
 *
 * Nothing is written to a document while a Run plays. The Run lives in memory
 * on the GMs' clients and on the audience's; it travels on the suite socket
 * with `recipients`, which the SERVER filters, so a player outside the audience
 * never receives the pictures or even the news that a Run exists.
 *
 *   run  { run, index, at }   to the audience (no audience list) and the other truth GMs (with it)
 *   step { runId, index, at } same recipients
 *   end  { runId } | { all }  same recipients; `all` (the panic) to everyone
 *   ask  {}                    a client that just loaded, to the truth GMs
 *   ack  { runId, loaded }     an audience client, to the truth GMs (the Monitor's chips)
 *
 * Authority is `seesTruth` (core/gm-authority), never `isGM`: the stream login
 * holds GM rights and is only ever audience. run/step/end are honoured only from
 * a server-attested truth GM (`meta.attested`).
 *
 * The clock is local and deterministic (model.mjs clockAt): every client turns
 * (index, at) into the panel on screen, timed panels advance on their own, a
 * Hold waits for the GM. `at` is SERVER time (game.time.serverTime).
 *
 * Safety nets (docs/adr/0031): the GM who started a Run keeps it in
 * sessionStorage and puts it back after a reload; an audience client ends its
 * own overlay when no truth GM has been online for SAFETY.noGmGrace; and
 * `panic()` clears every screen in the world whether or not a Run is known.
 */

import { warn } from "../../core/const.mjs";
import { emitSocket, onSocket } from "../../core/socket.mjs";
import { isStreamLogin, seesTruth, truthGMIds } from "../../core/gm-authority.mjs";
import { motionScale } from "../../core/theme.mjs";
import { FEATURE_ID, HOOK_RUN, MSG, PERSIST_KEY, SAFETY, TIMING } from "./constants.mjs";
import { clockAt, msToNext, newId, normaliseRun, playablePanels, resolveAudience, runPayload } from "./model.mjs";
import { CutscenePlayer, preloadPanels } from "./overlay/player.mjs";
import { CutsceneMonitor } from "./overlay/monitor.mjs";

const serverNow = () => game.time?.serverTime ?? Date.now();
const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const changed = () => Hooks.callAll(HOOK_RUN, api.current);

/** This client's Run: { run, index, at, shown, ended, acks: Map, watching }. */
let cur = null;
/** The full-screen player (audience, or a GM watching), and the GM's Monitor. */
let player = null;
let monitor = null;
let timer = null;
let lingerTimer = null;
let sound = null;
let failsafe = null;   // the no-GM poll (never cleared: it is a no-op without a Run)
let noGmSince = null;
let lastEnded = null;   // the Run that just ended, for the Monitor's Reveal buttons
let keyBlock = null;

const me = () => game.user;
const isTruth = () => seesTruth(me());

/* ── recipients ─────────────────────────────────────────────────────────── */

function audienceIds(cutscene, override = null) {
  const users = game.users.contents.map((u) => ({ id: u.id, isGM: u.isGM, isStream: isStreamLogin(u) }));
  const ownersOf = (actorId) => {
    const a = game.actors.get(actorId);
    return a ? game.users.filter((u) => !u.isGM && a.testUserPermission(u, "OWNER")).map((u) => u.id) : [];
  };
  return resolveAudience(override ?? cutscene.audience, users, ownersOf);
}

const otherTruthGMs = () => truthGMIds().filter((id) => id !== me().id);

/** Send a message to the Run's audience (player payload) and the other truth GMs (GM payload). */
function sendRun(run, index, at) {
  if (run.preview) return;
  const players = run.audience.filter((id) => id !== me().id);
  if (players.length) emitSocket(FEATURE_ID, { t: MSG.run, run: runPayload(run), index, at }, { recipients: players });
  const gms = otherTruthGMs();
  if (gms.length) emitSocket(FEATURE_ID, { t: MSG.run, run: runPayload(run, { forGM: true }), index, at }, { recipients: gms });
}

function sendAll(run, payload) {
  if (run.preview) return;
  const to = [...new Set([...run.audience, ...otherTruthGMs()])].filter((id) => id !== me().id);
  if (to.length) emitSocket(FEATURE_ID, payload, { recipients: to });
}

/* ── persistence (the Run's owner only) ─────────────────────────────────── */

function persist() {
  try {
    if (!cur || cur.ended || cur.run.preview || cur.run.owner !== me().id) { sessionStorage.removeItem(PERSIST_KEY); return; }
    sessionStorage.setItem(PERSIST_KEY, JSON.stringify({ run: runPayload(cur.run, { forGM: true }), index: cur.index, at: cur.at, savedAt: Date.now() }));
  } catch { /* storage full or blocked: the Run still plays */ }
}

function restore() {
  try {
    const raw = sessionStorage.getItem(PERSIST_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    const run = normaliseRun(data?.run);
    if (!run || run.owner !== me().id || !(Date.now() - data.savedAt < SAFETY.persistMaxAge)) { sessionStorage.removeItem(PERSIST_KEY); return null; }
    return { run, index: data.index, at: data.at };
  } catch { return null; }
}

/* ── the clock and the screens ──────────────────────────────────────────── */

function clearTimer() {
  if (timer) clearTimeout(timer);
  timer = null;
}

/** Schedule the next thing the clock does on its own (a timed panel ending). */
function schedule() {
  clearTimer();
  if (!cur || cur.ended) return;
  const ms = msToNext(cur.run.panels, cur.index, cur.at, serverNow());
  if (ms == null) return;
  timer = setTimeout(() => { timer = null; tick(); }, ms + 30);
}

/** The clock moved: show the panel it names, or end. */
function tick() {
  if (!cur || cur.ended) return;
  const c = clockAt(cur.run.panels, cur.index, cur.at, serverNow());
  if (c.ended) { finishLocal(); return; }
  if (c.index !== cur.shown) showLocal(c.index);
  schedule();
}

const scale = () => motionScale();

function viewPlayer() { return player ?? (player = new CutscenePlayer({ root: document.body })); }

/** Does this client show the full-screen overlay for the current Run? */
const wantsFull = () => !!cur && (!isTruth() || cur.watching);

async function openLocal() {
  const run = cur.run;
  const mine = run.id;
  const loaded = await preloadPanels(run.panels);
  if (cur?.run.id !== mine) return;
  // the first wipe waits for the panel to decode, never for less than the stamped time
  const wait = cur.at - serverNow();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  if (cur?.run.id !== mine || cur.ended) return;
  const c = clockAt(run.panels, cur.index, cur.at, serverNow());
  if (c.ended) { finishLocal({ quiet: true }); return; }
  cur.shown = c.index;
  if (wantsFull()) {
    viewPlayer().open(run.panels, c.index, { scale: scale() });
    blockKeys(!isTruth());
    playSound();
  }
  if (isTruth()) {
    monitor?.player?.open(run.panels, c.index, { scale: scale() });
    renderMonitor();
  } else if (!run.preview) {
    emitSocket(FEATURE_ID, { t: MSG.ack, runId: run.id, loaded }, { recipients: truthGMIds() });
  }
  schedule();
}

function showLocal(index) {
  if (!cur) return;
  const dir = index < (cur.shown ?? 0) ? -1 : 1;
  cur.shown = index;
  if (wantsFull() && player?.mounted) player.show(index, { dir, scale: scale() });
  if (isTruth()) { monitor?.player?.show(index, { dir, scale: scale() }); renderMonitor(); }
  changed();
}

/** Start (or re-sync to) a Run on this client. */
function startLocal(run, index, at) {
  if (cur && cur.run.id === run.id && !cur.ended) {
    // the same Run again (the owner came back from a reload): just follow the clock
    cur.index = index; cur.at = at;
    // the owner came back with an empty receipt list: say again that this screen has it
    if (!isTruth() && cur.shown != null && !run.preview) emitSocket(FEATURE_ID, { t: MSG.ack, runId: run.id, loaded: true }, { recipients: truthGMIds() });
    tick();
    return;
  }
  if (cur && !cur.ended) dropLocal();
  if (lingerTimer) { clearTimeout(lingerTimer); lingerTimer = null; }
  cur = { run, index, at, shown: null, ended: false, acks: new Map(), watching: isTruth() && run.preview };
  lastEnded = null;
  if (isTruth()) { ensureMonitor(); renderMonitor(); }
  persist();
  openLocal().catch((e) => warn("cutscene | could not open the Run", e));
  changed();
}

function stepLocal(index, at) {
  if (!cur || cur.ended) return;
  cur.index = index; cur.at = at;
  persist();
  const go = () => tick();
  const wait = at - serverNow();
  if (wait > 0) setTimeout(go, wait); else go();
}

/** The Run ended on its own clock or by the GM: play the close, then keep the Monitor's Reveal buttons a moment. */
function finishLocal({ quiet = false } = {}) {
  if (!cur || cur.ended) return;
  cur.ended = true;
  clearTimer();
  blockKeys(false);
  stopSound();
  const k = scale();
  if (player?.mounted) (quiet ? Promise.resolve(player.unmount()) : player.close({ scale: k })).catch(() => {});
  if (isTruth()) {
    lastEnded = cur;
    monitor?.player?.close({ scale: k }).catch(() => {});
    renderMonitor();
    lingerTimer = setTimeout(() => { lingerTimer = null; if (cur?.ended) dismiss(); }, SAFETY.revealLinger);
  } else {
    cur = null;
  }
  persist();
  changed();
}

/** Drop everything at once (a new Run replacing this one, the panic). */
function dropLocal() {
  clearTimer();
  blockKeys(false);
  stopSound();
  player?.unmount();
  monitor?.player?.unmount();
  if (cur) cur.ended = true;
  persist();
}

function dismiss() {
  if (lingerTimer) { clearTimeout(lingerTimer); lingerTimer = null; }
  if (cur && !cur.ended) return;
  cur = null;
  lastEnded = null;
  monitor?.unmount();
  monitor = null;
  changed();
}

/* ── the Monitor ────────────────────────────────────────────────────────── */

function ensureMonitor() {
  if (!monitor) monitor = new CutsceneMonitor({ t, onAction: onMonitorAction });
  monitor.mount();
}

function userLabel(id) {
  const u = game.users.get(id);
  if (!u) return "?";
  if (isStreamLogin(u)) return t("GLCUT.audience.stream");
  return u.character?.name ? `${u.character.name} · ${u.name}` : u.name;
}

function renderMonitor() {
  if (!isTruth() || !cur) return;
  ensureMonitor();
  const run = cur.run;
  const c = cur.ended ? { index: cur.shown ?? 0 } : clockAt(run.panels, cur.index, cur.at, serverNow());
  const audience = run.audience.map((id) => {
    const u = game.users.get(id);
    const ack = cur.acks.get(id);
    const state = !u?.active ? "off" : ack === true ? "ok" : ack === false ? "fail" : "wait";
    return { id, label: userLabel(id), state, stream: !!u && isStreamLogin(u) };
  });
  const panel = run.panels[c.index];
  monitor.update({
    name: run.name,
    index: c.index,
    count: run.panels.length,
    hold: !cur.ended && !(panel?.seconds > 0),
    ended: cur.ended,
    preview: run.preview,
    watching: !!cur.watching && !cur.ended,
    audience,
  }, () => {
    if (!cur || cur.ended) return { progress: null };
    const k = clockAt(cur.run.panels, cur.index, cur.at, serverNow());
    const s = cur.run.panels[k.index]?.seconds;
    return { progress: s > 0 ? (serverNow() - k.at) / (s * 1000) : null };
  });
}

function onMonitorAction(action) {
  switch (action) {
    case "prev": return step(-1);
    case "next": return step(1);
    case "end": return end();
    case "watch": return toggleWatch();
    case "reveal-everyone": return reveal({ everyone: true, stream: false, users: [], actors: [] });
    case "reveal-stream": return reveal({ everyone: false, stream: true, users: [], actors: [] });
    case "dismiss": return dismiss();
    default: return null;
  }
}

function toggleWatch() {
  if (!cur || cur.ended) return;
  cur.watching = !cur.watching;
  if (cur.watching) {
    const c = clockAt(cur.run.panels, cur.index, cur.at, serverNow());
    viewPlayer().open(cur.run.panels, c.index, { scale: scale() });
  } else {
    player?.close({ scale: scale() }).catch(() => {});
  }
  renderMonitor();
}

/* ── sound ──────────────────────────────────────────────────────────────── */

function playSound() {
  const s = cur?.run.sound;
  if (!s?.src) return;
  const AH = foundry.audio?.AudioHelper ?? globalThis.AudioHelper;
  Promise.resolve(AH?.play?.({ src: s.src, volume: s.volume, loop: false, autoplay: true }, false))
    .then((snd) => { if (cur && !cur.ended) sound = snd ?? null; else snd?.stop?.(); })
    .catch((e) => warn("cutscene | the sound cue did not play", e));
}

function stopSound() {
  const s = sound;
  sound = null;
  if (!s) return;
  try {
    if (typeof s.fade === "function") s.fade(0, { duration: 600 }).then(() => s.stop?.()).catch(() => s.stop?.());
    else s.stop?.();
  } catch { /* already gone */ }
}

/* ── the audience's keyboard ────────────────────────────────────────────── */

/**
 * While the overlay is up on a player's screen, Foundry's keys (movement,
 * tools) would act on a board the player cannot see. A capture listener on the
 * window runs before Foundry's own; typing into a field still works.
 */
function blockKeys(on) {
  if (on && !keyBlock) {
    keyBlock = (e) => {
      const tgt = e.target;
      if (tgt?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(tgt?.tagName ?? "")) return;
      e.stopPropagation();
    };
    window.addEventListener("keydown", keyBlock, true);
    window.addEventListener("keyup", keyBlock, true);
  } else if (!on && keyBlock) {
    window.removeEventListener("keydown", keyBlock, true);
    window.removeEventListener("keyup", keyBlock, true);
    keyBlock = null;
  }
}

/* ── the no-GM failsafe (audience only) ─────────────────────────────────── */

function checkGMs() {
  if (!cur || cur.ended || isTruth()) { noGmSince = null; return; }
  const online = game.users.some((u) => u.active && seesTruth(u));
  if (online) { noGmSince = null; return; }
  noGmSince ??= Date.now();
  if (Date.now() - noGmSince >= SAFETY.noGmGrace) {
    warn("cutscene | no GM online: ending the cutscene on this screen");
    finishLocal();
  }
}

/* ── the GM's commands ──────────────────────────────────────────────────── */

/**
 * Play a Cutscene. `audience` overrides the Cutscene's own (a Reveal);
 * `preview` plays it on this GM's screen only.
 * @returns {boolean} whether a Run started
 */
export function play(cutscene, { audience = null, preview = false } = {}) {
  if (!isTruth()) return false;
  const panels = playablePanels(cutscene);
  if (!panels.length) { ui.notifications?.warn(t("GLCUT.warn.noPanels")); return false; }
  const ids = preview ? [] : audienceIds(cutscene, audience);
  if (!preview && !ids.length) { ui.notifications?.warn(t("GLCUT.warn.noAudience")); return false; }
  // a Run already playing ends on its own recipients first, or a viewer left out of the new one hangs
  if (cur && !cur.ended) {
    sendAll(cur.run, { t: MSG.end, runId: cur.run.id });
    dropLocal();
  }
  const run = {
    id: newId(),
    cutsceneId: cutscene.id,
    name: cutscene.name,
    panels,
    sound: cutscene.sound,
    preview,
    audience: ids,
    owner: me().id,
  };
  const at = serverNow() + TIMING.lead;
  sendRun(run, 0, at);
  startLocal(normaliseRun(runPayload(run, { forGM: true })), 0, at);
  return true;
}

/** Step the Run on air by `delta` panels (Next on the last panel finishes it). */
export function step(delta) {
  if (!isTruth() || !cur || cur.ended) return;
  const c = clockAt(cur.run.panels, cur.index, cur.at, serverNow());
  const index = c.index + delta;
  if (index >= cur.run.panels.length) { end(); return; }
  if (index < 0) return;
  const at = serverNow() + TIMING.lead / 4;
  sendAll(cur.run, { t: MSG.step, runId: cur.run.id, index, at });
  stepLocal(index, at);
}

export function end() {
  if (!isTruth() || !cur || cur.ended) return;
  sendAll(cur.run, { t: MSG.end, runId: cur.run.id });
  finishLocal();
}

/** Clear every cutscene from every screen in the world, known Run or not. */
export function panic() {
  if (!isTruth()) return;
  emitSocket(FEATURE_ID, { t: MSG.end, all: true });
  if (cur) { dropLocal(); dismiss(); }
  try { sessionStorage.removeItem(PERSIST_KEY); } catch { /* blocked */ }
}

/** Play the Run that just ended (or the one on air) again, to another audience. */
function reveal(audience) {
  const src = lastEnded?.run ?? cur?.run;
  if (!src) return;
  const lib = api.library?.() ?? [];
  const cs = lib.find((c) => c.id === src.cutsceneId) ?? { id: src.cutsceneId, name: src.name, panels: src.panels, sound: src.sound, audience: {} };
  play(cs, { audience });
}

/* ── the socket ─────────────────────────────────────────────────────────── */

function fromTruth(meta) {
  const u = meta?.attested ? game.users.get(meta.attested) : null;
  return !!u && seesTruth(u);
}

function onMessage(msg, _claimed, meta) {
  switch (msg?.t) {
    case MSG.run: {
      if (!fromTruth(meta)) return;
      const run = normaliseRun(msg.run);
      if (!run) return;
      startLocal(run, Number(msg.index) || 0, Number(msg.at) || serverNow());
      return;
    }
    case MSG.step: {
      if (!fromTruth(meta) || !cur || cur.run.id !== msg.runId) return;
      stepLocal(Number(msg.index) || 0, Number(msg.at) || serverNow());
      return;
    }
    case MSG.end: {
      if (!fromTruth(meta)) return;
      if (msg.all === true) { if (cur) { dropLocal(); if (isTruth()) dismiss(); else cur = null; changed(); } return; }
      if (cur && cur.run.id === msg.runId) finishLocal();
      return;
    }
    case MSG.ack: {
      if (!isTruth() || !cur || cur.run.id !== msg.runId || !meta?.attested) return;
      if (!cur.run.audience.includes(meta.attested)) return;
      cur.acks.set(meta.attested, msg.loaded === true);
      renderMonitor();
      return;
    }
    case MSG.ask: {
      if (!isTruth() || !cur || cur.ended || cur.run.preview || !meta?.attested) return;
      // the owner answers; another truth GM only when the owner is not online
      const owner = cur.run.owner ? game.users.get(cur.run.owner) : null;
      if (owner?.active && owner.id !== me().id) return;
      const who = game.users.get(meta.attested);
      if (!who) return;
      if (seesTruth(who)) {
        emitSocket(FEATURE_ID, { t: MSG.run, run: runPayload(cur.run, { forGM: true }), index: cur.index, at: cur.at }, { recipients: [who.id] });
      } else if (cur.run.audience.includes(who.id) && !cur.run.preview) {
        emitSocket(FEATURE_ID, { t: MSG.run, run: runPayload(cur.run), index: cur.index, at: cur.at }, { recipients: [who.id] });
      }
      return;
    }
    default:
  }
}

/* ── lifecycle ──────────────────────────────────────────────────────────── */

export function onReady() {
  onSocket(FEATURE_ID, onMessage);
  // the owner of a Run comes back from a reload with it
  if (isTruth()) {
    const kept = restore();
    if (kept) {
      const c = clockAt(kept.run.panels, kept.index, kept.at, serverNow());
      if (!c.ended) {
        sendRun(kept.run, kept.index, kept.at);
        startLocal(kept.run, kept.index, kept.at);
      } else {
        try { sessionStorage.removeItem(PERSIST_KEY); } catch { /* blocked */ }
      }
    }
  }
  // anyone who just loaded asks whether a Run is playing for them
  const gms = otherTruthGMs();
  if (gms.length) emitSocket(FEATURE_ID, { t: MSG.ask }, { recipients: gms });
  Hooks.on("userConnected", () => { if (cur) renderMonitor(); });
  if (!failsafe) failsafe = setInterval(checkGMs, SAFETY.noGmPoll);
}

/* ── api ────────────────────────────────────────────────────────────────── */

export const api = {
  get audience() {
    return isTruth() && cur && !cur.ended && !cur.run.preview ? [...cur.run.audience] : [];
  },
  play, step, end, panic,
  next: () => step(1),
  prev: () => step(-1),
  /** The Run on this client, read only: { id, cutsceneId, name, index, count, ended, preview } or null. */
  get current() {
    if (!cur) return null;
    const c = cur.ended ? { index: cur.shown ?? 0 } : clockAt(cur.run.panels, cur.index, cur.at, serverNow());
    return { id: cur.run.id, cutsceneId: cur.run.cutsceneId, name: cur.run.name, index: c.index, count: cur.run.panels.length, ended: cur.ended, preview: cur.run.preview };
  },
  /** Set by the adapter: the library reader (store.mjs), so a Reveal plays the saved Cutscene. */
  library: null,
};

