/**
 * The Tension Dice in the time HUD: the bridge between the clock's beats
 * (controller.mjs, through the renderer slot), the 3D dice (dice/index.mjs)
 * and the HUD's own DOM.
 *
 * The dice know nothing of the world and the HUD knows nothing of three.js;
 * this is the one place the two meet. It does four things:
 *
 *   1. Loads the dice lazily (three.js is not small) and hands them the real
 *      dial's geometry (`dialLayout`) on every render, resize, drag and collapse.
 *   2. Registers itself as the Tension renderer while a WebGL context is alive,
 *      mapping each beat to a move: seat, risky, single, clearing, unseat. With
 *      no context (unavailable, or lost) it steps aside and the HUD's 2D
 *      fallback plays every beat; a restored context takes them back.
 *   3. Stages the HUD from the dice's events, as the approved preview does
 *      (tools/templates/tension-dice-preview.html): a die counts as seated at
 *      CONTACT, not when its beat starts; the struck Socket and segment are
 *      paper for the hitstop; RECOIL moves the dial, the HUD and the band; a
 *      Clearing's LIFT, THROW, SETTLED and EXIT bring the band and the
 *      call-out in and out.
 *   4. Plays the sounds from the same events (sound.mjs), so a hit is heard on
 *      the frame it is seen. A move that is flushed (a reload, a lost context,
 *      a state drawn as it stands) is silent.
 *
 * A state shown as it stands is `sync()`: it compares the view's Sockets with
 * the dice on the stage and, only when they differ and nothing is playing,
 * calls `setSeated`, which never animates. That one path covers a reload, a
 * late join, a scene change, a switched clock and a missed batch.
 *
 * What a viewer may see is decided before anything reaches this file: a sealed
 * roll (the secret roll, on a player's screen) carries no faces, and the dice
 * are told 0, a die with a blank face. The verdict's text and sound come from
 * the controller's payload, never from the faces the dice were handed.
 *
 * Reaches the HUD only through `port` (apps/hud.js `_dicePort`), so the check
 * tool can drive it with a stand-in.
 */

import { Budget } from "../../../core/budget.mjs";
import { TN_LAYERS } from "./const.mjs";
import { ACTIONS, CONTACTS, EVENTS, LOOKS } from "./dice/const.mjs";
import { dialLayout } from "./dial.mjs";
import { registerTensionRenderer } from "./renderer.mjs";
import { TensionSound } from "./sound.mjs";

/** The HUD's own staging around the dice's events (ms, before the motion scale). From the approved preview. */
export const HOST_TIMING = Object.freeze({
  strike: 34,          // the whole dial is struck paper this long when the sixth die lands
  flash: 240,          // a Clearing thrown from a clock that was not just filled: the dial flashes full
  drainAfterBand: 100, // the Sockets are drawn empty this long after the dice clear the HUD
  emptyAfterExit: 140, // the clock's heat drops this long after the thrown dice start to leave
  early: 150,          // an event this much ahead of its plan was flushed, not played
  loaded: 400          // the dice's own start-up is over this long after they come up
});

const SOCKETS = 6;
const now = () => globalThis.performance?.now?.() ?? Date.now();
const loadDice = () => import("./dice/index.mjs");

export class TensionDiceHost {
  /**
   * @param {object} port  the HUD's side (apps/hud.js `_dicePort`)
   * @param {{ load?: () => Promise<object>, host?: Element }} [opts]  `load` returns the dice module (the check hands in a stand-in)
   */
  constructor(port, { load = loadDice, host = null } = {}) {
    this.port = port;
    this._load = load;
    this._host = host;
    this.stage = null;
    /** idle → loading → live | down (no context: the 2D fallback plays) | dead (the module would not load) */
    this.state = "idle";
    this.plan = null; this.planAt = 0;
    this.prev = null;            // the last move that finished: { action, index }
    this.rolls = [];             // roll payloads waiting for their move to start
    this.cur = null;             // the roll being shown
    this.muted = false;          // this file is flushing the dice itself: nothing is staged or heard
    this.recoiling = false;
    this.miniUp = false;
    this.letGo = false;
    this._gate = null;           // resolves when a Clearing's dice have left
    this._openGate = null;
    this._hit = 0;
    this._timers = new Set();
    this._offs = [];
    this._look = null;
    this.renderer = Object.freeze({
      drawsDice: true,
      seat: (evt) => this._seat(evt),
      roll: (p) => this._roll(p),
      clear: (evt) => this._clear(evt),
      takeback: (evt) => this._takeback(evt),
      severity: (p) => this._severity(p),
      lock: (locked) => this._lock(locked)
    });
    this.sev = null;             // the Severity being thrown
  }

  /** Whether the 3D dice are drawing the beats now. */
  get live() { return this.state === "live"; }

  /** Load the dice (once) and take the beats over. */
  async start() {
    if (this.state !== "idle") return;
    this.state = "loading";
    let mod = null;
    try { mod = await this._load(); } catch (e) {
      console.warn("Tension Clock | the 3D dice could not be loaded; the 2D dice are drawn", e);
    }
    if (this.state !== "loading") return;               // destroyed while loading
    if (!mod?.createTensionDice) { this.state = "dead"; return; }
    try {
      this.stage = mod.createTensionDice({
        host: this._host ?? document.body, zIndex: TN_LAYERS.dice, motion: () => this.port.motion()
      });
    } catch (e) {
      console.warn("Tension Clock | the 3D dice could not be started; the 2D dice are drawn", e);
      this.state = "dead";
      return;
    }
    const s = this.stage;
    this._offs = [
      s.on(EVENTS.PLAN, (p) => this._onPlan(p)),
      s.on(EVENTS.CONTACT, (c) => this._onContact(c)),
      s.on(EVENTS.RECOIL, (r) => this._onRecoil(r)),
      s.on(EVENTS.LIFT, () => this._onLift()),
      s.on(EVENTS.THROW, () => this._onThrow()),
      s.on(EVENTS.SETTLED, (r) => this._onSettled(r)),
      s.on(EVENTS.EXIT, (e) => this._onExit(e)),
      s.on(EVENTS.DONE, (r) => this._onDone(r)),
      s.on(EVENTS.CONTEXT, (c) => this._onContext(c))
    ];
    if (s.available) this._up(); else this._down();
    this._afterLoad();
  }

  /**
   * The dice's own start-up (three.js parsed, a context built, its shaders
   * compiled, the faces baked) is a burst of long frames, once a session. The
   * shared frame budget reads a long frame as a slow machine and sheds, and on
   * a 60 Hz display it cannot recover by itself: every interval is 16.7 ms,
   * above the 15 ms it recovers at (tools/budget-check.mjs). Left alone, a
   * player on a 60 Hz screen would never see the dice's shadows, sparks or
   * physics, because of the dice's own load. A load is not a slow machine,
   * which is what `Budget.settle()` says after a scene change; this says it
   * once more, after this one. A machine that really is slow sheds again within
   * a few frames.
   */
  _afterLoad() {
    this._after(HOST_TIMING.loaded, () => { if (this.stage) Budget.settle(); });
  }

  /* ----------------------------- up and down ----------------------------- */

  _up() {
    if (!this.stage || this.state === "live") return;
    this.state = "live";
    this.stage.element.style.display = "";
    registerTensionRenderer(this.renderer);
    this.port.repaint();                                 // the Sockets lose their 2D glyphs
    this.sync();
  }

  /** No context: the HUD's 2D dice are what is seen, and its fallback plays every beat. */
  _down() {
    if (!this.stage) return;
    this.state = "down";
    registerTensionRenderer(null);
    this.stage.element.style.display = "none";
    this._settleStaging();
    this.port.overlay()?.resetBand();
    this.port.repaint();
  }

  /** Put the HUD's own staging back to rest. */
  _settleStaging(paint = true) {
    for (const t of this._timers) clearTimeout(t);
    this._timers.clear();
    this._hit++;
    this.letGo = false;
    this.recoiling = false;
    this.port.recoil(null);
    this.port.overlay()?.recoil(0, 0);
    this.port.fx({ hold: null, hit: -1, strike: false, flash: false, full: false, drained: false }, paint);
    this._openGate?.();
  }

  _after(ms, fn) {
    if (!(ms > 0)) { fn(); return; }
    const t = setTimeout(() => { this._timers.delete(t); fn(); }, ms);
    this._timers.add(t);
  }

  /* ------------------------------ geometry ------------------------------- */

  /** Hand the dice the dial as it is drawn now. False when there is no dial to measure. */
  layout() {
    const el = this.port.dial();
    if (!el || !this.stage || this.recoiling) return false;
    const r = el.getBoundingClientRect();
    if (!(r.width > 0)) return false;
    const lay = dialLayout({ left: r.left, top: r.top, width: r.width }, this.port.geo());
    this.stage.setSockets({ sockets: lay.sockets, dial: lay.dial });
    this.port.overlay()?.layout(this.stage.band());
    return true;
  }

  /**
   * Draw the state as it stands: where the dial is, the combat look, and the
   * seated dice when they differ from the view. Never animates, never sounds.
   */
  sync() {
    if (!this.stage) return;
    const off = !!this.port.off();
    this.stage.element.style.display = off || !this.live ? "none" : "";
    this.port.overlay()?.setHidden(off);
    if (off || !this.live) return;
    this.layout();
    const view = this.port.view();
    if (!view) return;
    this._setLook(view.locked);
    if (this.port.playing() || this.stage.busy) return;
    this._reseat(view);
  }

  /** Put the view's seated dice on the dial, at rest, if they differ. */
  _reseat(view) {
    const want = view.sockets.map((s) => (s.state === "seated" ? (s.face ?? 0) : null));
    const have = this.stage.values();
    if (want.every((v, k) => v === (have[k] ?? null))) return;
    this._quietly(() => this.stage.setSeated(want));
  }

  /**
   * The Active Clock is changing face: the seated dice fade out (`on`), or are
   * seated on the new face while unseen and fade back in. Resolves when done.
   */
  veil(on, ms, easing) {
    const el = this.stage?.element;
    if (!el || !this.live || this.port.off()) return Promise.resolve();
    if (!on) {
      this.layout();
      const view = this.port.view();
      if (view && !this.stage.busy) this._reseat(view);
    }
    this._veil?.cancel();
    const a = el.animate([{ opacity: on ? 1 : 0 }, { opacity: on ? 0 : 1 }], { duration: Math.max(0, ms), easing, fill: "forwards" });
    this._veil = a;
    return a.finished.then(() => { if (!on && this._veil === a) { a.cancel(); this._veil = null; } }, () => {});
  }

  _setLook(locked) {
    const look = locked ? LOOKS.COMBAT : LOOKS.NORMAL;
    if (look === this._look) return;
    this._look = look;
    this.stage.setLook(look);
  }

  /** Run something that flushes the dice: every event it fires is ignored. */
  _quietly(fn) {
    const was = this.muted;
    this.muted = true;
    try { fn(); } finally { this.muted = was; }
  }

  /* ----------------------------- the beats ------------------------------- */

  async _seat(evt) {
    if (this.port.off()) return;
    this.layout();
    // the die is in the air: the dial keeps its old count until it lands
    this.port.fx({ hold: evt.socket });
    await this.stage.seat(evt.socket, evt.face ?? 0, { heavy: !!evt.heavy });
    if (this.port.fxNow().hold === evt.socket) this.port.fx({ hold: null });
  }

  async _roll(p) {
    if (this.port.off()) return;
    this.layout();
    const faces = p.sealed || !Array.isArray(p.faces) ? [] : p.faces;
    const clearing = p.kind === "clearing";
    if (!clearing && p.kind !== "single") this._ensureSeated(p.count);
    this.rolls.push(p);
    let move;
    if (clearing) {
      this._gate = new Promise((resolve) => { this._openGate = () => { this._openGate = null; resolve(); }; });
      move = this.stage.clearing(faces);
    } else if (p.kind === "single") move = this.stage.single(faces[0] ?? 0);
    else move = this.stage.risky(faces);
    const r = await move.settled;
    // a move the dice could not make (no geometry, torn down): the verdict is still called
    if (r?.skipped || (r?.interrupted && !Array.isArray(r?.faces))) {
      this.rolls = this.rolls.filter((o) => o !== p);
      if (clearing) this._openGate?.();
      this.port.showCall(p);
    }
  }

  /**
   * A Complication's Severity: two dice that are no Socket's thrown onto the
   * band, the Severity slammed into its call-out when they rest.
   */
  async _severity(p) {
    if (this.port.off()) return;
    this.layout();
    this.sev = p;
    const move = this.stage.severity(p.faces ?? [], { hold: this.port.severityHold(p), red: p.severity === "major" });
    const r = await move.settled;
    if (r?.skipped || (r?.interrupted && !Array.isArray(r?.faces))) {
      // the dice could not throw (no geometry, torn down): the Severity is still called, in the HUD's own time
      this.sev = null;
      this.port.overlay()?.resetBand();
      await this.port.showSeverity(p);
    }
  }

  /** A Risky roll hops the seated dice: make sure the stage holds them (a batch this client half missed). */
  _ensureSeated(count) {
    if (this.stage.busy) return;
    const have = this.stage.values();
    const n = Math.max(0, Math.min(SOCKETS, Number(count) || 0));
    if (have.every((v, k) => (k < n) === (v != null))) return;
    this._quietly(() => this.stage.setSeated(Array.from({ length: SOCKETS }, (_, k) => (k < n ? have[k] ?? 0 : null))));
  }

  async _clear() {
    if (this.port.off()) return;
    if (this._gate) {
      // the Clearing's dice are on the band: the clock empties as they leave
      await this._gate;
      this._gate = null;
      await this.port.drain?.();
      this.port.fx({ hold: null, full: false, drained: false, flash: false }, false);
      return;
    }
    // let go, unthrown: the dice lift out from the top
    const have = this.stage.values();
    let last = null;
    this.letGo = true;
    for (let k = SOCKETS - 1; k >= 0; k--) if (have[k] != null) last = this.stage.unseat(k);
    if (last) await last;
    this.letGo = false;
    await this.port.drain?.();
    this.port.fx({ hold: null }, false);
  }

  async _takeback(evt) {
    if (this.port.off()) return;
    // the state has already dropped the die: the dial keeps it until it has lifted out
    this.port.fx({ hold: evt.socket + 1 });
    await this.stage.unseat(evt.socket);
    this.port.fx({ hold: null });
  }

  _lock(locked) {
    if (this.stage && this.live) this._setLook(!!locked);
    this.port.repaint();
  }

  /* --------------------------- the dice's events ------------------------- */

  /** Whether the event `name` of the move in flight is landing ahead of its plan: the move was flushed. */
  _flushed(name) {
    const s = this.plan?.schedule;
    if (!s) return false;
    if (s.done === 0 && this.port.motion() > 0) return true;       // begun and ended in one go
    const due = s[name];
    return Number.isFinite(due) && now() - this.planAt < due - HOST_TIMING.early;
  }

  _onPlan(p) {
    this.plan = p; this.planAt = now();
    const roll = p.action === ACTIONS.RISKY || p.action === ACTIONS.SINGLE || p.action === ACTIONS.CLEARING;
    if (roll) this.cur = this.rolls.shift() ?? null;
    if (this.muted || this._flushed("lift")) return;
    const s = p.schedule;
    if (p.action === ACTIONS.SEVERITY) {
      this.port.overlay()?.severityIn({ band: this.stage.band(), call: this.port.severityCall(null), ghost: this.port.severityGhost(), ms: s.settled ?? 0 });
      return;
    }
    // the fill's swell ends on the throw; with no motion there is no throw to meet
    if (p.action === ACTIONS.CLEARING && s.throw > 0) TensionSound.play("fill", { at: s.throw });
    else if (roll && p.action !== ACTIONS.CLEARING && s.settled > 0) TensionSound.play("roll");
  }

  _onContact(c) {
    if (c.kind !== CONTACTS.SEAT) return;
    const quiet = this.muted || this._flushed("contact");
    const tok = ++this._hit;
    const struck = !quiet && c.hold > 0;
    // contact: the die is seated, the clock takes its heat, and for the hitstop its segment and Socket are struck paper
    this.port.fx({ hold: null, hit: struck ? c.index : -1, strike: struck && !!c.heavy });
    if (quiet) return;
    // the heat floods its stretch out of the Socket once the hitstop lets go
    if (struck) this.port.pour?.(c.index, c.hold);
    TensionSound.play(c.heavy ? "seatHeavy" : "seat");
    if (!struck) return;
    if (c.heavy) this._after(HOST_TIMING.strike * this.port.motion(), () => { if (this._hit === tok) this.port.fx({ strike: false }); });
    this._after(c.hold, () => { if (this._hit === tok) this.port.fx({ hit: -1, strike: false }); });
  }

  _onRecoil(r) {
    const still = r.scale === 1 && !r.x && !r.y && !r.shakeX && !r.shakeY && !r.floorX && !r.floorY;
    this.recoiling = !still;
    this.port.recoil(still ? null : r);
    this.port.overlay()?.recoil(r.floorX, r.floorY);
  }

  _onLift() {
    if (this.muted || this._flushed("lift")) return;
    const s = this.plan?.schedule ?? {}, k = this.port.motion();
    // the sixth die has only just struck: the dial is already full and has had its flash
    const afterSixth = this.prev?.action === ACTIONS.SEAT && this.prev.index === SOCKETS - 1;
    this.port.fx({ hold: null, full: true, drained: false, flash: !afterSixth });
    if (!afterSixth) this._after(HOST_TIMING.flash * k, () => this.port.fx({ flash: false }));
    this._after((s.band ?? 0) + HOST_TIMING.drainAfterBand * k, () => { if (this.port.fxNow().full) this.port.fx({ drained: true }); });
    this.port.overlay()?.clearingLift({ band: this.stage.band(), bandAt: s.band ?? 0, call: this.port.clearingCall(null) });
  }

  _onThrow() {
    if (this.muted || this._flushed("throw")) return;
    const s = this.plan?.schedule ?? {}, k = this.port.motion();
    if (this.plan?.action === ACTIONS.SEVERITY) { TensionSound.play("roll"); return; }
    this.port.overlay()?.clearingThrow((s.settled ?? 0) - (s.throw ?? 0) - 200 * k);
    if (s.throw > 0) TensionSound.play("throw");
  }

  _onSettled(r) {
    if (r?.action === ACTIONS.SEVERITY) {
      const sev = this.sev;
      if (this.muted || !sev) return;
      if (this._flushed("settled")) { this.port.overlay()?.resetBand(); this.port.showSeverity(sev); return; }
      this.port.overlay()?.severityResult(this.port.severityCall(sev));
      TensionSound.play("omen");
      return;
    }
    const p = this.cur;
    if (this.muted || !p) return;
    const ov = this.port.overlay();
    const flushed = this._flushed("settled");
    if (flushed) {
      // the move was cut short (a lost context): the verdict is still called, in the HUD's own time
      if (r.action === ACTIONS.CLEARING) { ov?.resetBand(); this.port.fx({ full: false, drained: false, flash: false }); }
      this.port.showCall(p);
      return;
    }
    if (r.action === ACTIONS.CLEARING) ov?.clearingResult(this.port.clearingCall(p));
    else { ov?.mini(this.port.call(p), this.port.miniAt()); this.miniUp = true; }
    // the verdict's sound is the verdict's: a sealed roll says nothing
    if (p.complication === true) TensionSound.play("one");
    else if (p.complication === false) TensionSound.play("safe");
  }

  _onExit(e) {
    const ov = this.port.overlay();
    if (e.action === ACTIONS.SEVERITY) {
      const sev = this.sev;
      this.sev = null;
      if (!this.muted) ov?.clearingExit(); else ov?.resetBand();
      // the answer stays under the HUD after the band has gone
      if (sev && !this.muted) this.port.severityAfter(sev);
      return;
    }
    if (e.action === ACTIONS.CLEARING) {
      if (!this.muted) ov?.clearingExit();
      const open = this._openGate;
      if (open) this._after(this.muted || this._flushed("exit") ? 0 : HOST_TIMING.emptyAfterExit * this.port.motion(), open);
    } else if (this.miniUp) { this.miniUp = false; ov?.miniOut(); }
  }

  _onDone(r) {
    this.prev = { action: r.action, index: r.index ?? -1 };
    if (r.action === ACTIONS.UNSEAT && this.letGo && Number.isInteger(r.index)) this.port.fx({ hold: r.index });
    if (!this.muted) queueMicrotask(() => { if (this.stage) this.sync(); });
  }

  _onContext({ state } = {}) {
    if (state === "unavailable" || state === "lost") this._down();
    else if (state === "restored") this._up();
  }

  /* ------------------------------- the end ------------------------------- */

  destroy() {
    const was = this.state;
    this.state = "dead";
    if (was === "live") registerTensionRenderer(null);
    this.muted = true;
    for (const off of this._offs) { try { off(); } catch { /* the stage is going anyway */ } }
    this._offs = [];
    try { this.stage?.destroy(); } catch (e) { console.warn("Tension Clock | the 3D dice did not tear down cleanly", e); }
    this.stage = null;
    this._settleStaging(false);
    this.rolls = []; this.cur = null;
  }
}
