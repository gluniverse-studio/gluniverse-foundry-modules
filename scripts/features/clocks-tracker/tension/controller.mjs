/**
 * The Tension Clock's controller: the one place the clock meets the world.
 *
 * Two halves run on every client.
 *
 * THE TRUTH (the active GM's client only). Every change of the time reaches
 * `updateWorldTime`, however it was made and whichever way it went, and is
 * handed to the model, which reads both clocks from it (docs/adr/0025); the
 * GM's calls (Risky, Dangerous, the Clearing, Hour / Day) are model calls too.
 * The sixth die makes a Full Clock that waits: its Clearing is thrown only
 * when the GM calls it (docs/adr/0024), so a Clearing is two batches, the
 * heavy seat and, at the press, roll, settled, cleared. Take back is a rewind
 * of the time and nothing else: the die comes off as that rewind arrives. Faces
 * are rolled here and nowhere else, with a Foundry `Roll` that is never posted
 * (no Dice So Nice: ADR 0015), and the result goes out as one BATCH: the beats
 * to play and the state they end on. Another GM's buttons send an intent to
 * the active GM; anything arriving on the socket is honoured only when the
 * server attests a GM sent it (`attestedGM`).
 *
 * THE PLAYBACK (every client). A batch plays its beats in order through the
 * renderer slot (`renderer.mjs`), firing a hook per beat (`TENSION_HOOKS`), and
 * the HUD draws the state the beats have reached. A batch is played once: a
 * client that reloads, joins late or misses the socket draws the world setting
 * as it stands (after `TN_TIMING.socketWait`, in case the batch is on its way)
 * and never replays it.
 *
 * Under Angry's secret roll the throw is seen everywhere and the faces only by
 * the GM: the world setting carries no rolled face, a sealed roll goes to
 * everyone else, and GMs get the faces in their own copy of the batch. A GM
 * who saw them KEEPS them (`kept`, per clock with the roll's id): in memory and
 * in a client setting, so a reload still draws them. A GM who has none (joined
 * late, opened another browser) asks the other GMs who see the truth, and
 * takes an answer only from one the server attests. The state names the roll
 * behind each clock's unknown faces (`secret`), so faces from an older roll are
 * never drawn. Where nobody has them, the dice wear the seal.
 *
 * A COMPLICATION'S SEVERITY is a roll of its own: 2d6 on the region's
 * Hostility (`M.severityFor`), thrown small at the HUD as a `severity` beat once the
 * dice that brought it are at rest. `tension.severityRoll` says who throws it:
 * auto (the active GM's client, at once), gm or player (by hand: the
 * Complication waits in `state.pending` and the HUD offers the press). The
 * faces still come from a Foundry `Roll` on the active GM's client; a player
 * the GM picked only asks for it, and is the one non-GM whose message this
 * channel honours (`meta.attested` must be that player). Under the secret roll
 * nobody else knows a Complication came, so it is rolled at once and only the
 * GMs who see the truth see it thrown.
 *
 * THE SECRET ROLL is read when a roll is made and travels with it: the HUD's
 * eye flips the world setting for the NEXT roll, and never seals or reveals
 * one already thrown. A Complication keeps the mode of the roll that brought
 * it, so one waiting for a hand stays open whatever the eye says since.
 */

import { SUITE_ID } from "../../../core/const.mjs";
import { emitSocket, onSocket } from "../../../core/socket.mjs";
import { registerQuickProvider } from "../../../core/quick-palette.mjs";
import { escapeHTML, matchesQuery } from "../../../core/util.mjs";
import { TimeEngine } from "../engine.js";
import { WATCHES } from "../const.js";
import {
  CLOCKS, SEVERITIES, TENSION_HOOKS, TENSION_SOCKET, TN_CHAT_FLAG, TN_SETTINGS, TN_TIMING
} from "./const.mjs";
import * as M from "./model.mjs";
import * as Store from "./store.mjs";
import { playBeat, rendererDrawsDice } from "./renderer.mjs";
import { chatCardHtml, severityCardHtml } from "./chat-card.mjs";

const L = (k, d) => (d ? game.i18n.format(k, d) : game.i18n.localize(k));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let rollSeq = 0;
const newId = () => `${Date.now().toString(36)}-${(++rollSeq).toString(36)}`;

/** The stream feature's capture login, read off its setting (no import of Stream). */
export function isStreamUser(user = game.user) {
  try { return !!user?.id && game.settings.get(SUITE_ID, "stream.streamUserId") === user.id; } catch { return false; }
}

/** Does this user see the truth (the time, the odds, secret faces)? A GM, never the stream login. */
export function seesTruth(user = game.user) {
  return !!user?.isGM && !isStreamUser(user);
}

/** A combat that has started on `scene` (or belongs to no scene). A prepared one does not count. */
export function runningCombatOn(scene) {
  const id = scene?.id ?? null;
  for (const c of game.combats ?? []) {
    if (!c?.started) continue;
    const sid = c.scene?.id ?? c._source?.scene ?? null;
    if (sid == null || sid === id) return c;
  }
  return null;
}

export const Tension = {
  /** Set by the feature's onInit: the clock exists in this world. */
  running: false,

  /** The state this client is drawing. */
  shown: null,
  shownSeq: -1,
  /** A GM's KEPT faces of a secret roll, per clock { id, faces } (never on the world setting). */
  kept: M.normalizeKept(null),
  locked: false,

  _truth: null,        // the active GM's latest written state
  _ops: Promise.resolve(),
  _play: Promise.resolve(),
  _playing: 0,
  _listeners: new Set(),
  _ctx: null,          // () => beat ctx, from the HUD
  _pendingSetting: null,

  /* ------------------------------ lifecycle ------------------------------ */

  init() {
    this.running = true;
    onSocket(TENSION_SOCKET, (payload, _claimed, meta) => this._onSocket(payload, meta));
    registerQuickProvider({
      id: "tension",
      order: 30,
      label: "GLTN.quick.label",
      icon: "fa-solid fa-dice-d6",
      available: () => this.running && seesTruth(),
      search: (q) => this._quickItems(q)
    });
  },

  async ready() {
    this.shown = Store.readState();
    this.shownSeq = this.shown.seq;
    this.locked = !!runningCombatOn(canvas?.scene);
    Hooks.on("updateWorldTime", (worldTime, delta) => this._onWorldTime(worldTime, delta));
    for (const h of ["createSetting", "updateSetting"]) Hooks.on(h, (setting) => this._onSetting(setting));
    for (const h of ["createCombat", "updateCombat", "deleteCombat", "combatStart", "canvasReady"]) Hooks.on(h, () => this._checkLock());
    Hooks.on("updateScene", (scene, changes) => this._onScene(scene, changes));
    // the GM's pick list for a hand-rolled Severity is the players online now
    Hooks.on("userConnected", () => this._emit());
    if (Store.isActiveGM()) this._truth = Store.readState();
    if (seesTruth()) {
      this.kept = Store.readKept();
      this._askFaces();
    }
    this._emit();
  },

  /* ------------------------------ kept faces ----------------------------- */

  /** Keep a clock's secret faces (a GM who sees the truth only): in memory and in this browser. */
  _keep(clock, id, faces) {
    if (!seesTruth()) return;
    this.kept = M.normalizeKept({ ...this.kept, [clock]: { id, faces } });
    Store.keepFaces(this.kept);
  },

  /** Ask the other GMs who see the truth for the faces this GM is missing. */
  _askFaces() {
    const clocks = M.facesMissing(this.shown ?? Store.readState(), this.kept);
    if (!clocks.length) return;
    const to = (game.users ?? []).filter((u) => u.active && u.id !== game.user.id && seesTruth(u)).map((u) => u.id);
    if (to.length) emitSocket(TENSION_SOCKET, { type: "facesAsk", clocks }, { recipients: to });
  },

  /** The GM a kept-faces message came from, when both ends see the truth (never the stream login). */
  _truthPeer(meta) {
    const from = typeof meta?.attested === "string" ? game.users?.get(meta.attested) : null;
    return from && from.id !== game.user.id && seesTruth() && seesTruth(from) ? from : null;
  },

  /** Hand a GM the faces it asked for: only those that belong to the clock as it stands. */
  _answerFaces(meta) {
    const from = this._truthPeer(meta);
    if (!from) return;
    const st = this.shown ?? Store.readState(), have = M.keptFacesFor(st, this.kept);
    const kept = {};
    for (const c of CLOCKS) if (have[c].length) kept[c] = { id: this.kept[c].id, faces: have[c] };
    if (Object.keys(kept).length) emitSocket(TENSION_SOCKET, { type: "faces", kept }, { recipients: [from.id] });
  },

  /** Take the faces another GM handed over, where they belong to the clock as it stands. */
  _takeFaces(raw, meta) {
    if (!this._truthPeer(meta)) return;
    const got = M.normalizeKept(raw), sec = M.normalizeSecret((this.shown ?? Store.readState()).secret);
    let took = false;
    for (const c of CLOCKS) {
      if (!got[c].id || got[c].id !== sec[c] || this.kept[c].id === got[c].id) continue;
      this._keep(c, got[c].id, got[c].faces);
      took = true;
    }
    if (took) this._emit();
  },

  /* ------------------------------ the view ------------------------------- */

  /** Subscribe to redraws (the HUD); returns an unsubscribe. */
  subscribe(fn) { this._listeners.add(fn); return () => this._listeners.delete(fn); },
  /** The HUD hands over a beat-context builder while it is open. */
  setBeatContext(fn) { this._ctx = typeof fn === "function" ? fn : null; },
  _emit() { for (const fn of this._listeners) { try { fn(); } catch (e) { console.warn("Tension Clock | redraw failed", e); } } },

  /** Is the HUD hidden from this viewer on the scene they are looking at? */
  hiddenHere() {
    return !seesTruth() && Store.sceneHidden(canvas?.scene);
  },

  /** The view model this client draws (null when the clock is not running). */
  view() {
    if (!this.running || !this.shown) return null;
    const now = game.time.worldTime;
    const st = this.shown;
    const truth = seesTruth();
    const tstate = TimeEngine.getStateAt(now);
    const events = (tstate.events?.today ?? []).map((e) => ({ name: e.name, watch: e.watch }));
    const marks = M.marksFor({
      clock: st.active, now, start: st.hourly.start, events,
      mission: TimeEngine.mission, watchKeys: WATCHES.map((w) => w.key)
    });
    return M.viewFor({
      state: st, now, truth, locked: this.locked, hidden: Store.sceneHidden(canvas?.scene),
      faces: truth ? M.keptFacesFor(st, this.kept) : null, marks, clock: truth ? tstate.clock : ""
    });
  },

  /* ---------------------------- the GM's calls --------------------------- */

  /** Time Passes: advance one segment of the Active Clock; the die seats on updateWorldTime. */
  async timePasses() {
    if (!game.user?.isGM || this.locked) return;
    const st = this._truth ?? Store.readState();
    await game.time.advance(M.segmentSeconds(st.active, game.time.worldTime));
  },

  /** Risky (or Dangerous). Any roll of a Full Clock is its Clearing, so the key and Ctrl+K call that instead. */
  async risky({ dangerous = false } = {}) { return this._call("risky", { dangerous }); },

  /** Roll the Clearing: the GM's call on a Full Clock. Nothing on any other. */
  async clearing() { return this._call("clearing", {}); },

  /** The secret roll, for the NEXT roll (a GM who sees the truth; the stream login never). */
  async toggleSecret() {
    if (!seesTruth()) return;
    await Store.setSecretRoll(!Store.secretRoll());
    this._emit();
  },

  /** Give the viewed scene its own Hostility (the column a Severity's 2d6 is read on). */
  async setHostility(hostility) {
    if (!seesTruth() || !canvas?.scene) return;
    await Store.setSceneHostility(canvas.scene, hostility);
    this._emit();
  },

  /**
   * What the GM's row shows, or null for anyone who does not see the truth:
   * the viewed scene's Hostility (`own` false: it is the world's, the scene
   * has none of its own) and whether the next roll is secret.
   */
  gmSwitches() {
    if (!this.running || !seesTruth()) return null;
    const scene = canvas?.scene ?? null;
    return { hostility: Store.hostilityFor(scene), own: Store.sceneHostility(scene) != null, secret: Store.secretRoll() };
  },

  /** Roll the waiting Complication's Severity: a GM, or the player the GM asked. */
  async rollSeverity() {
    const p = (this._truth ?? this.shown)?.pending;
    if (!p) return;
    if (game.user?.isGM) return this._call("severity", { id: p.id });
    if (p.mode !== "player" || p.roller !== game.user?.id) return;
    emitSocket(TENSION_SOCKET, { type: "severityAsk", id: p.id }, { recipients: [game.users.activeGM?.id].filter(Boolean) });
  },

  /** Stand a waiting Complication down unrolled: the GM narrates it, or it was a misclick (GM only). */
  async dismissSeverity() {
    const p = (this._truth ?? this.shown)?.pending;
    if (!p || !game.user?.isGM) return;
    return this._call("dismiss", { id: p.id });
  },

  /** Hand the waiting Severity roll to a player (GM only; "" takes it back). */
  async askPlayer(userId) {
    const p = (this._truth ?? this.shown)?.pending;
    if (!p || !game.user?.isGM) return;
    return this._call("ask", { id: p.id, user: String(userId ?? "") });
  },

  /**
   * What the waiting Complication says to this viewer, or null when nothing
   * waits (or the clock is hidden here). Text is localized; `actions` are what
   * this viewer may press, `players` the GM's pick list.
   */
  pendingPrompt() {
    const p = this.shown?.pending;
    if (!this.running || !p || this.hiddenHere()) return null;
    const truth = seesTruth();
    const name = (id) => game.users?.get(id)?.name ?? "";
    const eyebrow = L("GLTN.pending.eyebrow", { call: L(`GLTN.call.${p.call}`) });
    const base = { id: p.id, eyebrow, text: L("GLTN.pending.text"), sub: "", actions: [], players: null, roller: p.roller };
    if (game.user?.isGM) {
      // the stream login holds GM rights but is watched: it reads the table's line, never the controls
      if (!truth) return { ...base, sub: p.roller ? L("GLTN.pending.by", { name: name(p.roller) }) : "" };
      const actions = [{ id: "roll", label: L(p.mode === "player" ? "GLTN.pending.rollMine" : "GLTN.pending.roll") }, { id: "dismiss", label: L("GLTN.pending.dismiss") }];
      if (p.mode !== "player") return { ...base, actions };
      const players = (game.users ?? []).filter((u) => u.active && !u.isGM).map((u) => ({ id: u.id, name: u.name, on: u.id === p.roller }));
      if (players.length) actions.unshift({ id: "ask", label: L(p.roller ? "GLTN.pending.askOther" : "GLTN.pending.ask") });
      return { ...base, sub: p.roller ? L("GLTN.pending.waiting", { name: name(p.roller) }) : L(players.length ? "GLTN.pending.pick" : "GLTN.pending.noPlayers"), actions, players };
    }
    if (p.mode === "player" && p.roller === game.user?.id) return { ...base, text: L("GLTN.pending.yours"), actions: [{ id: "roll", label: L("GLTN.pending.roll") }] };
    return { ...base, sub: p.roller ? L("GLTN.pending.by", { name: name(p.roller) }) : L("GLTN.pending.gm") };
  },
  async takeBack() { return this._call("takeback", {}); },

  /** Make `clock` Active; leaving a seated Hourly Clock asks Clear now / Let it go. */
  async setActive(clock, { resolution = null, ask = true, scene = null } = {}) {
    if (!game.user?.isGM || !CLOCKS.includes(clock)) return;
    const st = this._truth ?? Store.readState();
    if (st.active === clock) return;
    let how = resolution;
    const leaving = M.leavingHourly(st);
    if (leaving && !how && ask) {
      how = await this._askLeaving(leaving);
      if (!how) return;
    }
    return this._call("switch", { clock, resolution: how, scene });
  },

  /** Route a call to the active GM (an intent), or run it here when this is the active GM. */
  async _call(action, args) {
    if (!game.user?.isGM) return;
    if (!Store.isActiveGM()) {
      emitSocket(TENSION_SOCKET, { type: "intent", action, args }, { recipients: [game.users.activeGM?.id].filter(Boolean) });
      return;
    }
    return this._op(() => this._run(action, args));
  },

  _op(fn) {
    const next = this._ops.then(fn, fn);
    this._ops = next.catch((e) => console.error("Tension Clock |", e));
    return next;
  },

  async _run(action, args = {}) {
    const st = this._truth ?? Store.readState();
    const now = game.time.worldTime;
    if (action === "risky" || action === "clearing") {
      if (this.locked) return;
      // the Clearing is the roll of a Full Clock and of no other; a Risky call on a Full Clock is that Clearing
      if (action === "clearing" && !M.isFull(st)) return;
      const opts = { dangerous: !!args.dangerous, now };
      const faces = await rollFaces(M.facesNeeded(M.risky, st, opts));
      const { state, events } = M.risky(st, opts, M.drawFrom(faces));
      return this._commit(state, withIds(events));
    }
    if (action === "takeback") {
      if (this.locked) return;
      const tb = M.takeBack(st, { now });
      if (!tb) return;
      // Nothing but a rewind: the model takes the die off as any rewind would. It is read here, in this
      // call's own turn, so a call queued behind it never meets the old dice at the new time; the
      // updateWorldTime this rewind raises is the same change, and is passed over once.
      this._ownRewind = { to: now - tb.rewind, delta: -tb.rewind };
      try { await game.time.advance(-tb.rewind); }
      catch (e) { this._ownRewind = null; throw e; }   // no rewind happened: nothing of it is left to pass over
      return this._timeMoved(now, game.time.worldTime, false);
    }
    if (action === "severity") {
      const p = st.pending;
      if (!p || p.id !== args.id) return;
      return this._severity(p, args.by ?? game.user.id, false);
    }
    if (action === "dismiss") {
      const p = st.pending;
      if (!p || p.id !== args.id) return;
      const next = M.cloneState(st);
      next.pending = null;
      return this._commit(next, [{ type: "pending", pending: null }], { secret: false });
    }
    if (action === "ask") {
      const p = st.pending;
      if (!p || p.id !== args.id || p.mode !== "player") return;
      const u = args.user ? game.users?.get(args.user) : null;
      const roller = u && !u.isGM ? u.id : "";
      if (roller === p.roller) return;
      const next = M.cloneState(st);
      next.pending = { ...p, roller };
      return this._commit(next, [{ type: "pending", pending: next.pending }], { secret: false });
    }
    if (action === "switch") {
      // A scene activation answers to the scene it opens, checked when the switch runs (the
      // leave dialog may have been open a while); the outgoing scene's lock is stale.
      if (args.scene) {
        const dest = game.scenes?.get(args.scene);
        if (!dest?.active || runningCombatOn(dest)) return;
      } else if (this.locked) return;
      const ctx = { now, resolution: args.resolution ?? null };
      const faces = await rollFaces(M.facesNeeded(M.switchClock, st, args.clock, ctx));
      const { state, events } = M.switchClock(st, args.clock, ctx, M.drawFrom(faces));
      return this._commit(state, withIds(events));
    }
  },

  async _onWorldTime(worldTime, delta) {
    if (!this.running || !Store.isActiveGM() || !Number.isFinite(delta) || !delta) return;
    const own = this._ownRewind;
    this._ownRewind = null;
    if (own && own.to === worldTime && own.delta === delta) return;   // Take back's rewind, already read in its own turn
    const locked = this.locked;
    return this._op(() => this._timeMoved(worldTime - delta, worldTime, locked));
  },

  /** Read the clocks from a change of the time (active GM, inside `_op`). */
  async _timeMoved(from, to, locked) {
    const st = this._truth ?? Store.readState();
    const ctx = { from, to, locked };
    const faces = await rollFaces(M.facesNeeded(M.advance, st, ctx));
    const { state, events } = M.advance(st, ctx, M.drawFrom(faces));
    if (!events.length && JSON.stringify(state) === JSON.stringify(st)) return;
    return this._commit(state, withIds(events));
  },

  /**
   * Publish a new state and the beats that led to it: the socket batch first
   * (so other clients animate rather than jump), then the world setting, then
   * this client's own playback, then the chat line once the dice are at rest.
   */
  async _commit(next, events, { secret = Store.secretRoll() } = {}) {
    if (!Store.isActiveGM()) return false;
    const prev = this._truth ?? Store.readState();
    const state = M.cloneState(next);
    state.seq = prev.seq + 1;
    const rolls = events.filter((e) => e.roll).map((e) => e.roll);
    const lastRoll = rolls.at(-1) ?? null;
    if (lastRoll) state.last = secret ? M.sealRoll(lastRoll) : { ...lastRoll };
    // Under the secret roll no rolled face reaches the world setting.
    // The state names the secret roll behind each clock's unknown faces (an id, never a face).
    const gmFaces = { hourly: null, daily: null };
    for (const r of rolls) {
      if (r.kind === "single") continue;
      state.secret[r.clock] = secret && r.kind !== "clearing" ? r.id : "";
      if (!secret) continue;
      gmFaces[r.clock] = [...r.faces];
      if (r.kind !== "clearing") {
        if (r.clock === "daily") for (let i = 0; i < r.count; i++) state.daily.faces[i] = null;
        else state.hourly.faces = state.hourly.faces.map(() => null);
      }
    }
    this._truth = state;

    const truthIds = [], sealedIds = [];
    for (const u of game.users ?? []) {
      if (!u.active || u.id === game.user.id) continue;
      (secret && !seesTruth(u) ? sealedIds : truthIds).push(u.id);
    }
    const open = { type: "batch", seq: state.seq, events, state, faces: secret ? gmFaces : null };
    // a sealed viewer is never told a Severity was thrown: under the secret roll it does not know a Complication came
    const sealed = { type: "batch", seq: state.seq, events: events.filter((e) => e.type !== "severity").map((e) => (e.roll ? { ...e, roll: M.sealRoll(e.roll) } : e)), state, faces: null };
    if (truthIds.length) emitSocket(TENSION_SOCKET, open, { recipients: truthIds });
    if (sealedIds.length) emitSocket(TENSION_SOCKET, sealed, { recipients: sealedIds });
    // Played here before the write lands, so the setting arriving back is
    // already counted as shown and is not drawn a second time.
    // The active GM can be the stream login, which never sees the secret faces.
    const played = this._enqueue(secret && !seesTruth() ? sealed : open);
    await Store.writeState(state);
    // The chat line waits for the dice to settle on the GM's own screen.
    if (rolls.length) played.then(() => this._announce(rolls, secret)).catch((e) => console.warn("Tension Clock | chat line failed", e));
    const sev = events.find((e) => e.type === "severity")?.sev;
    if (sev) played.then(() => this._announceSeverity(sev, secret)).catch((e) => console.warn("Tension Clock | the Severity card failed", e));
    // One throw brings one Complication, however many 1s: its Severity follows the dice.
    const brought = rolls.filter((r) => r.complication).at(-1);
    if (brought) played.then(() => this._complicate(brought, canvas?.scene?.id ?? "", secret)).catch((e) => console.error("Tension Clock |", e));
    return played;
  },

  /**
   * A Complication came: roll its Severity now (auto, and always under the
   * secret roll), or leave it waiting for a hand on the HUD.
   */
  _complicate(roll, scene, secret) {
    if (!Store.isActiveGM()) return;
    const mode = secret ? "auto" : Store.severityMode();
    const p = { id: newId(), roll: roll.id ?? "", call: roll.call, clock: roll.clock, scene, mode, roller: "" };
    return this._op(async () => {
      const st = this._truth ?? Store.readState();
      // a Complication still waiting when the next one comes is thrown first, by the GM (it was open: only an open one waits)
      if (st.pending) await this._severity(st.pending, game.user.id, false);
      if (mode === "auto") return this._severity(p, game.user.id, secret);
      const next = M.cloneState(this._truth ?? Store.readState());
      next.pending = M.normalizePending(p);
      return this._commit(next, [{ type: "pending", pending: next.pending }], { secret: false });
    });
  },

  /**
   * Throw a Complication's Severity (active GM, inside `_op`): 2d6 on the scene's Hostility, then its table.
   * `secret` is the mode of the roll that brought it, never the setting as it stands now.
   */
  async _severity(p, by, secret = false) {
    const scene = p.scene ? game.scenes?.get(p.scene) ?? null : null;
    const faces = await rollFaces(2);
    const out = M.severityFor(faces[0] + faces[1], Store.hostilityFor(scene), { dangerous: p.call === "dangerous" });
    const draw = await drawComplication(out.severity, scene);
    const sev = M.normalizeSeverityRoll({ id: newId(), roll: p.roll, call: p.call, clock: p.clock, by, faces, hostility: out.hostility, draw });
    const st = this._truth ?? Store.readState();
    const next = M.cloneState(st);
    if (next.pending?.id === p.id) next.pending = null;
    const events = [{ type: "severity", sev, scene: p.scene }];
    if (st.pending?.id === p.id) events.unshift({ type: "pending", pending: null });
    return this._commit(next, events, { secret });
  },

  /* ------------------------------- playback ------------------------------ */

  _enqueue(batch) {
    if (!batch || batch.seq <= this.shownSeq) return Promise.resolve();
    this.shownSeq = batch.seq;
    const run = async () => {
      this._playing++;
      try {
        for (const evt of batch.events ?? []) await this._beat(evt, batch);
      } finally {
        this._playing--;
        this.shown = M.normalizeState(batch.state, game.time.worldTime);
        const cleared = new Set((batch.events ?? []).filter((e) => e.type === "cleared").map((e) => e.clock));
        const sec = M.normalizeSecret(batch.state?.secret);
        if (batch.faces) for (const c of CLOCKS) if (batch.faces[c] && !cleared.has(c)) this._keep(c, sec[c], batch.faces[c]);
        this._emit();
      }
    };
    this._play = this._play.then(run, run);
    return this._play;
  },

  async _beat(evt, batch) {
    const ctx = { ...(this._ctx?.() ?? { dial: null }), truth: seesTruth() };
    const after = M.applyEvent(this.shown ?? M.emptyState(), evt);
    // A clock empties AFTER its dice have been lifted out; every other beat
    // shows its result while it plays.
    // the Active Clock changes face inside its own beat (`swap`), so the old face can turn out first.
    if (evt.type !== "cleared" && evt.type !== "clock") this.shown = after;
    switch (evt.type) {
      case "seat": {
        const p = { clock: evt.clock, socket: evt.socket, face: evt.face ?? null, heavy: !!evt.heavy };
        Hooks.callAll(TENSION_HOOKS.seat, p);
        this._emit();
        await playBeat("seat", p, this._freshCtx(ctx));
        // The 3D dice keep their own beat between two seats and before a Clearing lifts.
        if (!rendererDrawsDice()) await wait(TN_TIMING.seatGap);
        break;
      }
      case "roll":
      case "clearing": {
        const r = evt.roll ?? {};
        const p = {
          id: r.id ?? "", kind: r.kind, call: r.call, clock: r.clock ?? evt.clock, count: r.count,
          faces: r.faces ?? null, ones: r.ones ?? null, complication: r.complication ?? null,
          sealed: !!r.sealed, truth: seesTruth()
        };
        if (batch.faces?.[p.clock] && p.kind !== "single" && !p.faces) p.faces = [...batch.faces[p.clock]];
        if (batch.faces && r.kind !== "single") this._keep(p.clock, p.id, p.faces ?? []);
        Hooks.callAll(TENSION_HOOKS.roll, p);
        this._emit();
        await playBeat("roll", p, this._freshCtx(ctx));
        Hooks.callAll(TENSION_HOOKS.settled, p);
        break;
      }
      case "cleared": {
        const p = { clock: evt.clock };
        await playBeat("clear", p, this._freshCtx(ctx));
        this.shown = after;
        this._keep(evt.clock, "", []);
        Hooks.callAll(TENSION_HOOKS.cleared, p);
        this._emit();
        break;
      }
      case "takeback": {
        const p = { clock: evt.clock, socket: evt.socket };
        Hooks.callAll(TENSION_HOOKS.takeback, p);
        this._emit();
        await playBeat("takeback", p, this._freshCtx(ctx));
        break;
      }
      case "clock": {
        const from = this.shown?.active ?? null;
        let swapped = false;
        const swap = () => {
          if (swapped) return;
          swapped = true;
          this.shown = after;
          Hooks.callAll(TENSION_HOOKS.clock, { active: evt.clock });
          this._emit();
        };
        if (from && from !== after.active) await playBeat("clock", { from, to: after.active, swap }, this._freshCtx(ctx));
        swap();   // a renderer that never called it, or no change of face
        break;
      }
      case "pending": {
        // the state the batch ends on carries it; drawn now so the HUD's prompt comes and goes with its beat
        if (this.shown) this.shown = { ...this.shown, pending: M.normalizePending(evt.pending) };
        Hooks.callAll(TENSION_HOOKS.pending, { pending: this.shown?.pending ?? null });
        this._emit();
        break;
      }
      case "severity": {
        const sev = M.normalizeSeverityRoll(evt.sev);
        if (!sev) break;
        const p = { ...sev, truth: seesTruth() };
        Hooks.callAll(TENSION_HOOKS.severity, p);
        await playBeat("severity", p, this._freshCtx(ctx));
        break;
      }
      default: break;
    }
  },

  _freshCtx(base) {
    const fresh = this._ctx?.();
    return { ...(fresh ?? base), view: this.view(), truth: seesTruth(), drawsDice: rendererDrawsDice() };
  },

  _onSocket(payload, meta) {
    if (!this.running || !payload || typeof payload !== "object") return;
    // The one player message honoured: the player the GM asked to roll a waiting Severity, as the server attests.
    if (payload.type === "severityAsk") {
      if (!Store.isActiveGM()) return;
      const by = typeof meta?.attested === "string" ? meta.attested : "";
      return this._op(() => {
        const p = (this._truth ?? Store.readState()).pending;
        if (!by || !p || p.id !== payload.id || p.mode !== "player" || p.roller !== by) return;
        return this._run("severity", { id: p.id, by });
      });
    }
    // Nothing else on this channel is honoured unless the server attests a GM sent it.
    if (!M.attestedGM(meta, game.users)) return;
    if (payload.type === "batch") return this._enqueue(payload);
    if (payload.type === "facesAsk") return this._answerFaces(meta);
    if (payload.type === "faces") return this._takeFaces(payload.kept, meta);
    if (payload.type === "gmline" && seesTruth() && Array.isArray(payload.rolls)) return this._gmLines(payload.rolls, payload.scene);
    if (payload.type === "sevline" && seesTruth() && payload.sev) return this._severityCard(M.normalizeSeverityRoll(payload.sev), true);
    if (payload.type === "intent" && Store.isActiveGM()) {
      const { action, args } = payload;
      if (["risky", "clearing", "takeback", "switch", "severity", "ask", "dismiss"].includes(action)) return this._op(() => this._run(action, args ?? {}));
    }
  },

  /** A state that arrived on the setting with no batch: draw it as it stands (never replayed). */
  _onSetting(setting) {
    // the GM's row shows the secret roll and the world's Hostility as they stand
    if (this.running && (setting?.key === `${SUITE_ID}.${TN_SETTINGS.secretRoll}` || setting?.key === `${SUITE_ID}.${TN_SETTINGS.hostility}`)) return this._emit();
    if (!this.running || setting?.key !== `${SUITE_ID}.tension.state`) return;
    const st = Store.readState();
    if (Store.isActiveGM() && (!this._truth || st.seq > this._truth.seq)) this._truth = st;
    if (st.seq <= this.shownSeq) return;
    clearTimeout(this._pendingSetting);
    this._pendingSetting = setTimeout(() => {
      // Queued behind any batch still playing, so its end cannot draw over a newer state.
      const now = Store.readState();
      const draw = () => {
        if (now.seq <= this.shownSeq) return;
        this.shownSeq = now.seq;
        this.shown = now;
        this._emit();
      };
      this._play = this._play.then(draw, draw);
    }, TN_TIMING.socketWait);
  },

  _checkLock() {
    const locked = !!runningCombatOn(canvas?.scene);
    if (locked === this.locked) { this._emit(); return; }
    this.locked = locked;
    Hooks.callAll(TENSION_HOOKS.lock, { locked });
    playBeat("lock", locked, this._freshCtx({ dial: null }));
    this._emit();
  },

  /** A scene the GM activates may set the Active Clock (a dungeon starts the Hourly Clock). */
  _onScene(scene, changes) {
    this._emit();
    if (!Store.isActiveGM() || changes?.active !== true) return;
    const clock = Store.sceneClock(scene);
    if (clock && !runningCombatOn(scene)) this.setActive(clock, { scene: scene.id });
  },

  async _askLeaving(leaving) {
    const { DialogV2 } = foundry.applications.api;
    const clear = leaving.choice === "clear";
    try {
      return await DialogV2.wait({
        window: { title: L("GLTN.leave.title") },
        classes: ["gltn-dialog"],
        content: `<p>${escapeHTML(L("GLTN.leave.body", { n: leaving.n }))}</p><p class="gltn-hint">${escapeHTML(L(leaving.halfFull ? "GLTN.leave.half" : "GLTN.leave.less"))}</p>`,
        buttons: [
          { action: "clear", label: L("GLTN.leave.clear"), icon: "fa-solid fa-dice", default: clear },
          { action: "let", label: L("GLTN.leave.let"), icon: "fa-solid fa-hand", default: !clear }
        ],
        rejectClose: false
      });
    } catch { return null; }
  },

  /* ------------------------------ the chat line -------------------------- */

  async _announce(rolls, secret) {
    if (!Store.isActiveGM()) return;
    const speaker = { alias: L("GLTN.name") };
    const flags = (kind) => ({ [SUITE_ID]: { [TN_CHAT_FLAG]: { line: true, kind } } });
    for (const r of rolls) {
      if (!Store.chatLineOn()) break;
      await ChatMessage.create({
        speaker, flags: flags(r.kind),
        content: chatCardHtml({
          call: r.call, clock: r.clock, count: r.count, faces: secret ? null : r.faces, sealed: secret,
          complication: r.complication, single: r.kind === "single"
        }, L)
      });
    }
    // Under the secret roll the GMs get the faces in a line of their own. The stream login never authors one (an author always sees its own
    // whisper): when it is the active GM it hands them to one GM who sees the truth.
    const lines = secret ? rolls : [];
    if (!lines.length) return;
    if (seesTruth()) return this._gmLines(lines, canvas?.scene?.id);
    const to = game.users.find((u) => u.active && seesTruth(u));
    if (to) emitSocket(TENSION_SOCKET, { type: "gmline", rolls: lines, scene: canvas?.scene?.id ?? null }, { recipients: [to.id] });
  },

  /**
   * A Severity's card: public on an open roll (every screen saw it thrown), else
   * whispered to the GMs who see the truth. The stream login never authors a
   * whisper: it hands the card to one GM who does.
   */
  async _announceSeverity(sev, secret) {
    if (!Store.isActiveGM() || !sev || !Store.chatLineOn()) return;
    if (!secret) return this._severityCard(sev, false);
    if (seesTruth()) return this._severityCard(sev, true);
    const to = game.users.find((u) => u.active && seesTruth(u));
    if (to) emitSocket(TENSION_SOCKET, { type: "sevline", sev }, { recipients: [to.id] });
  },

  async _severityCard(sev, whisper) {
    if (!sev) return;
    const gms = whisper ? game.users.filter((u) => seesTruth(u)).map((u) => u.id) : null;
    // an empty whisper is a public message
    if (whisper && !gms.length) return;
    const by = sev.by ? game.users?.get(sev.by) : null;
    await ChatMessage.create({
      speaker: { alias: L("GLTN.name") }, ...(whisper ? { whisper: gms } : {}),
      flags: { [SUITE_ID]: { [TN_CHAT_FLAG]: { line: true, kind: whisper ? "severity-gm" : "severity" } } },
      content: severityCardHtml({ ...sev, gm: whisper, byName: by && !by.isGM ? by.name : "" }, L)
    });
  },

  /** Whisper the faces of a secret roll to every GM who sees the truth. */
  async _gmLines(rolls, sceneId) {
    const gms = game.users.filter((u) => seesTruth(u)).map((u) => u.id);
    // An empty whisper is a public message: with no GM to tell, the faces stay unposted.
    if (!gms.length) return;
    void sceneId;
    const speaker = { alias: L("GLTN.name") };
    const flags = (kind) => ({ [SUITE_ID]: { [TN_CHAT_FLAG]: { line: true, kind } } });
    for (const r of rolls) {
      await ChatMessage.create({
        speaker, whisper: gms, flags: flags(`${r.kind}-gm`),
        content: chatCardHtml({
          gm: true, call: r.call, clock: r.clock, count: r.count, faces: r.faces,
          complication: r.complication, single: r.kind === "single"
        }, L)
      });
    }
  },

  /* ------------------------------ Ctrl+K --------------------------------- */

  _quickItems(query) {
    const st = this._truth ?? this.shown ?? Store.readState();
    // a Full Clock is rolled one way only: its Clearing takes Risky's and Dangerous's place
    const rolls = M.isFull(st)
      ? [{ key: "clearing", title: L("GLTN.call.rollClearing"), icon: "fa-solid fa-dice", run: () => this.clearing() }]
      : [{ key: "risky", title: L("GLTN.call.risky"), icon: "fa-solid fa-dice", run: () => this.risky() },
        { key: "dangerous", title: L("GLTN.call.dangerous"), icon: "fa-solid fa-skull", run: () => this.risky({ dangerous: true }) }];
    const rows = [
      { key: "time", title: L("GLTN.call.time"), icon: "fa-solid fa-hourglass-end", run: () => this.timePasses() },
      ...rolls,
      { key: "hourly", title: L("GLTN.clock.hourly"), icon: "fa-solid fa-dungeon", run: () => this.setActive("hourly") },
      { key: "daily", title: L("GLTN.clock.daily"), icon: "fa-solid fa-sun", run: () => this.setActive("daily") },
      { key: "takeback", title: L("GLTN.menu.takeBack"), icon: "fa-solid fa-rotate-left", run: () => this.takeBack() }
    ];
    const sub = L("GLTN.quick.sub", { clock: L(`GLTN.clock.${st.active}`), n: M.seated(st) });
    return rows
      .filter((r) => !query || matchesQuery(`${r.title} ${L("GLTN.name")}`, query))
      .map((r) => ({
        key: `tension.${r.key}`, title: r.title, sub, icon: r.icon,
        actions: [{ id: "run", label: L("GLTN.quick.run"), icon: r.icon, mod: "" }],
        run: () => r.run()
      }));
  }
};

/** Every roll a batch carries gets its id here, on the active GM's client. */
const withIds = (events) => events.map((e) => (e.roll ? { ...e, roll: { ...e.roll, id: newId() } } : e));

/** Roll `n` d6 with a Foundry Roll on this (the GM's) client. Never posted. */
async function rollFaces(n) {
  if (!n) return [];
  const roll = new Roll(`${n}d6`);
  await roll.evaluate();
  return roll.dice.flatMap((d) => d.results.map((r) => r.result));
}

/**
 * Draw the Severity's RollTable (the scene's, else the world's): { table, name,
 * desc } (desc is the result's own markup, for the card only), or null with
 * none linked.
 */
async function drawComplication(severity, scene) {
  if (!SEVERITIES.includes(severity)) return null;
  const uuid = Store.tableFor(severity, scene);
  if (!uuid) return null;
  try {
    const table = await fromUuid(uuid);
    if (!(table instanceof RollTable)) return null;
    const draw = await table.draw({ displayChat: false });
    const results = draw?.results ?? [];
    if (!results.length) return null;
    return {
      table: table.name ?? "",
      name: results.map((r) => r.name || r.text || "").filter(Boolean).join(" · "),
      desc: results.map((r) => r.description || "").filter(Boolean).join("")
    };
  } catch (e) {
    console.warn("Tension Clock | the Complication table could not be drawn", e);
    return null;
  }
}
