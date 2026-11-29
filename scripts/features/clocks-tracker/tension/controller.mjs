/**
 * The Tension Clock's controller: the one place the clock meets the world.
 *
 * Two halves run on every client.
 *
 * THE TRUTH (the active GM's client only). Every time advance reaches
 * `updateWorldTime`, however it was made, and is handed to the model; the GM's
 * calls (Risky, Dangerous, Take back, Delve / Day) are model calls too. Faces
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
 * everyone else, and GMs get the faces in their own copy of the batch.
 */

import { SUITE_ID } from "../../../core/const.mjs";
import { emitSocket, onSocket } from "../../../core/socket.mjs";
import { registerQuickProvider } from "../../../core/quick-palette.mjs";
import { escapeHTML, matchesQuery } from "../../../core/util.mjs";
import { TimeEngine } from "../engine.js";
import { WATCHES } from "../const.js";
import {
  CLOCKS, SEVERITIES, TENSION_HOOKS, TENSION_SOCKET, TN_CHAT_FLAG, TN_TIMING
} from "./const.mjs";
import * as M from "./model.mjs";
import * as Store from "./store.mjs";
import { playBeat, rendererDrawsDice } from "./renderer.mjs";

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
  /** A GM's secret-roll faces, per clock (never on the world setting). */
  secretFaces: { hourly: [], daily: [] },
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
    if (Store.isActiveGM()) this._truth = Store.readState();
    this._emit();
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
      faces: truth ? this.secretFaces : null, marks, clock: truth ? tstate.clock : ""
    });
  },

  /* ---------------------------- the GM's calls --------------------------- */

  /** Time Passes: advance one segment of the Active Clock; the die seats on updateWorldTime. */
  async timePasses() {
    if (!game.user?.isGM || this.locked) return;
    const st = this._truth ?? Store.readState();
    await game.time.advance(M.segmentSeconds(st.active, game.time.worldTime));
  },

  async risky({ dangerous = false } = {}) { return this._call("risky", { dangerous }); },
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
    if (action === "risky") {
      if (this.locked) return;
      const opts = { dangerous: !!args.dangerous };
      const faces = await rollFaces(M.facesNeeded(M.risky, st, opts));
      const { state, roll } = M.risky(st, opts, M.drawFrom(faces));
      return this._commit(state, [{ type: "roll", clock: st.active, roll: { ...roll, id: newId() } }]);
    }
    if (action === "takeback") {
      if (this.locked) return;
      const tb = M.takeBack(st, { now });
      if (!tb) return;
      if ((await this._commit(tb.state, [{ type: "takeback", clock: tb.clock, socket: tb.socket }])) === false) return;
      // The rewind reaches updateWorldTime as a backwards advance, which seats nothing.
      await game.time.advance(-tb.rewind);
      return;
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
      return this._commit(state, events.map((e) => (e.roll ? { ...e, roll: { ...e.roll, id: newId() } } : e)));
    }
  },

  async _onWorldTime(worldTime, delta) {
    if (!this.running || !Store.isActiveGM() || !Number.isFinite(delta) || !delta) return;
    const locked = this.locked;
    return this._op(async () => {
      const st = this._truth ?? Store.readState();
      const ctx = { from: worldTime - delta, to: worldTime, locked };
      const faces = await rollFaces(M.facesNeeded(M.advance, st, ctx));
      const { state, events } = M.advance(st, ctx, M.drawFrom(faces));
      if (!events.length && JSON.stringify(state) === JSON.stringify(st)) return;
      return this._commit(state, events.map((e) => (e.roll ? { ...e, roll: { ...e.roll, id: newId() } } : e)));
    });
  },

  /**
   * Publish a new state and the beats that led to it: the socket batch first
   * (so other clients animate rather than jump), then the world setting, then
   * this client's own playback, then the chat line once the dice are at rest.
   */
  async _commit(next, events) {
    if (!Store.isActiveGM()) return false;
    const secret = Store.secretRoll();
    const prev = this._truth ?? Store.readState();
    const state = M.cloneState(next);
    state.seq = prev.seq + 1;
    const rolls = events.filter((e) => e.roll).map((e) => e.roll);
    const lastRoll = rolls.at(-1) ?? null;
    if (lastRoll) state.last = secret ? M.sealRoll(lastRoll) : { ...lastRoll };
    // Under the secret roll no rolled face reaches the world setting.
    const gmFaces = { hourly: null, daily: null };
    if (secret) {
      for (const r of rolls) {
        if (r.kind === "single") continue;
        gmFaces[r.clock] = [...r.faces];
        if (r.kind !== "clearing") {
          if (r.clock === "daily") for (let i = 0; i < r.count; i++) state.daily.faces[i] = null;
          else state.hourly.faces = state.hourly.faces.map(() => null);
        }
      }
    }
    this._truth = state;

    const truthIds = [], sealedIds = [];
    for (const u of game.users ?? []) {
      if (!u.active || u.id === game.user.id) continue;
      (secret && !seesTruth(u) ? sealedIds : truthIds).push(u.id);
    }
    const open = { type: "batch", seq: state.seq, events, state, faces: secret ? gmFaces : null };
    const sealed = { type: "batch", seq: state.seq, events: events.map((e) => (e.roll ? { ...e, roll: M.sealRoll(e.roll) } : e)), state, faces: null };
    if (truthIds.length) emitSocket(TENSION_SOCKET, open, { recipients: truthIds });
    if (sealedIds.length) emitSocket(TENSION_SOCKET, sealed, { recipients: sealedIds });
    // Played here before the write lands, so the setting arriving back is
    // already counted as shown and is not drawn a second time.
    // The active GM can be the stream login, which never sees the secret faces.
    const played = this._enqueue(secret && !seesTruth() ? sealed : open);
    await Store.writeState(state);
    // The chat line waits for the dice to settle on the GM's own screen.
    if (rolls.length) played.then(() => this._announce(rolls, secret)).catch((e) => console.warn("Tension Clock | chat line failed", e));
    return played;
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
        if (batch.faces) for (const c of CLOCKS) if (batch.faces[c] && !cleared.has(c)) this.secretFaces[c] = [...batch.faces[c]];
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
    if (evt.type !== "cleared") this.shown = after;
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
          severity: r.severity ?? null, sealed: !!r.sealed, truth: seesTruth()
        };
        if (batch.faces?.[p.clock] && p.kind !== "single" && !p.faces) p.faces = [...batch.faces[p.clock]];
        if (batch.faces && r.kind !== "single") this.secretFaces[p.clock] = [...(p.faces ?? [])];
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
        this.secretFaces[evt.clock] = [];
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
        Hooks.callAll(TENSION_HOOKS.clock, { active: evt.clock });
        this._emit();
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
    // Nothing on this channel is honoured unless the server attests a GM sent it.
    if (!M.attestedGM(meta, game.users)) return;
    if (payload.type === "batch") return this._enqueue(payload);
    if (payload.type === "gmline" && seesTruth() && Array.isArray(payload.rolls)) return this._gmLines(payload.rolls, payload.scene);
    if (payload.type === "intent" && Store.isActiveGM()) {
      const { action, args } = payload;
      if (["risky", "takeback", "switch"].includes(action)) return this._op(() => this._run(action, args ?? {}));
    }
  },

  /** A state that arrived on the setting with no batch: draw it as it stands (never replayed). */
  _onSetting(setting) {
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
      const call = L(`GLTN.call.${r.call}`);
      const dice = L(r.count === 1 ? "GLTN.chat.die" : "GLTN.chat.dice", { n: r.count });
      const verdict = r.complication ? L("GLTN.verdict.complication") : L("GLTN.verdict.safe");
      const single = r.kind === "single" ? ` · ${L("GLTN.chat.notKept")}` : "";
      if (Store.chatLineOn()) {
        const body = secret ? L("GLTN.chat.secret") : verdict;
        await ChatMessage.create({
          speaker, flags: flags(r.kind),
          content: `<div class="gltn-line${!secret && r.complication ? " is-complication" : ""}"><b>${escapeHTML(L("GLTN.name"))}</b> · ${escapeHTML(call)} · ${escapeHTML(dice)}${escapeHTML(single)} — <span class="gltn-verdict">${escapeHTML(body)}</span></div>`
        });
      }
    }
    // The GM's own lines. The stream login never authors one (an author always sees its own
    // whisper): when it is the active GM it hands them to one GM who sees the truth.
    const lines = rolls.filter((r) => r.complication || secret);
    if (!lines.length) return;
    if (seesTruth()) return this._gmLines(lines, canvas?.scene?.id);
    const to = game.users.find((u) => u.active && seesTruth(u));
    if (to) emitSocket(TENSION_SOCKET, { type: "gmline", rolls: lines, scene: canvas?.scene?.id ?? null }, { recipients: [to.id] });
  },

  /** Whisper the faces, the Severity and the table's answer to every GM who sees the truth. */
  async _gmLines(rolls, sceneId) {
    const gms = game.users.filter((u) => seesTruth(u)).map((u) => u.id);
    // An empty whisper is a public message: with no GM to tell, the faces stay unposted.
    if (!gms.length) return;
    // Only the scene the roll was made on; none resolves → the world's tables.
    const scene = sceneId ? game.scenes?.get(sceneId) ?? null : null;
    const speaker = { alias: L("GLTN.name") };
    const flags = (kind) => ({ [SUITE_ID]: { [TN_CHAT_FLAG]: { line: true, kind } } });
    for (const r of rolls) {
      const call = L(`GLTN.call.${r.call}`);
      const faces = (r.faces ?? []).join(" ");
      let detail = r.complication
        ? `${escapeHTML(L("GLTN.verdict.complication"))} · ${escapeHTML(L(`GLTN.severity.${r.severity}`))}`
        : escapeHTML(L("GLTN.verdict.safe"));
      if (r.complication) {
        const result = await drawComplication(r.severity, scene);
        detail += result
          ? `<div class="gltn-result">${result}</div>`
          : `<div class="gltn-result is-empty">${escapeHTML(L("GLTN.chat.narrate"))}</div>`;
      }
      await ChatMessage.create({
        speaker, whisper: gms, flags: flags(`${r.kind}-gm`),
        content: `<div class="gltn-line gltn-gm${r.complication ? " is-complication" : ""}"><b>${escapeHTML(L("GLTN.name"))}</b> · ${escapeHTML(call)} · <span class="gltn-faces">${escapeHTML(faces)}</span><br>${detail}</div>`
      });
    }
  },

  /* ------------------------------ Ctrl+K --------------------------------- */

  _quickItems(query) {
    const st = this._truth ?? this.shown ?? Store.readState();
    const rows = [
      { key: "time", title: L("GLTN.call.time"), icon: "fa-solid fa-hourglass-end", run: () => this.timePasses() },
      { key: "risky", title: L("GLTN.call.risky"), icon: "fa-solid fa-dice", run: () => this.risky() },
      { key: "dangerous", title: L("GLTN.call.dangerous"), icon: "fa-solid fa-skull", run: () => this.risky({ dangerous: true }) },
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

/** Roll `n` d6 with a Foundry Roll on this (the GM's) client. Never posted. */
async function rollFaces(n) {
  if (!n) return [];
  const roll = new Roll(`${n}d6`);
  await roll.evaluate();
  return roll.dice.flatMap((d) => d.results.map((r) => r.result));
}

/** Draw the Severity's RollTable (the scene's, else the world's) and return its text, or "" with none linked. */
async function drawComplication(severity, scene) {
  if (!SEVERITIES.includes(severity)) return "";
  const uuid = Store.tableFor(severity, scene);
  if (!uuid) return "";
  try {
    const table = await fromUuid(uuid);
    if (!(table instanceof RollTable)) return "";
    const draw = await table.draw({ displayChat: false });
    const parts = (draw?.results ?? []).map((r) => {
      const name = r.name || r.text || "";
      const desc = r.description || "";
      return `<b>${escapeHTML(table.name)}</b>: ${escapeHTML(name)}${desc ? ` — ${desc}` : ""}`;
    });
    return parts.join("<br>");
  } catch (e) {
    console.warn("Tension Clock | the Complication table could not be drawn", e);
    return "";
  }
}
