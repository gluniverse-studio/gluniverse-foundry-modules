/**
 * GlctHud — the time HUD, remade around the Tension Clock
 * (docs/TENSION_CLOCK.md, "The HUD": shape A+).
 *
 * A frameless ApplicationV2 on every screen. The bar carries the date and the
 * weather on its left wing and the Watch on its right; its centrepiece is the
 * Active Clock's dial (tension/dial.mjs), six segments with a Socket each,
 * where the Tension Dice seat. Collapsed, the HUD is the dial alone.
 *
 * Who sees what is `seesTruth()` (a GM who is not the stream login): the GM
 * reads the minutes, the odds and the hand and has the controls; everyone else
 * reads the Watch, its Light and the segments, and never a time.
 *
 * Painting: the template is the skeleton; `update()` writes the text fields
 * and redraws the dial's SVG only when its markup changes. The clock's beats
 * (a die seating, a throw, a Clearing) are played by the controller through
 * the renderer slot. This HUD installs the 2D fallback for them
 * (`_fallbackRenderer`) and, while the Tension Clock runs, loads the 3D
 * Tension Dice (tension/dice-host.mjs), which take the beats over wherever a
 * WebGL context can be had and hand them back when it is lost.
 *
 * Three things of the clock are drawn outside this element, on the page
 * (`TN_LAYERS`): the Clearing's band under the HUD, the dice over it, and the
 * small call-out over the dice (tension/overlay.mjs): a Risky roll's verdict,
 * and a Complication's Severity, which takes none of the screen. This element is
 * transformed, so nothing `position: fixed` can live inside it.
 */

import { MODULE_ID, SETTINGS, FALLBACK_TINTS, WATCHES } from "../const.js";
import { motionDuration } from "../../../core/motion.mjs";
import { motionScale, cssVar } from "../../../core/theme.mjs";
import { Features } from "../features.js";
import { TimeEngine } from "../engine.js";
import { WeatherStore } from "../weather/weather-store.js";
import { WeatherEngine } from "../weather/engine.js";
import { WeatherEffect } from "../weather/effects.js";
import { Tension, seesTruth, isStreamUser } from "../tension/controller.mjs";
import { dialSvg, dialClasses, dieGlyph, lightMark, socketPoint, litStretches, pourSvg, GEO, GEO_DISC } from "../tension/dial.mjs";
import { HeatLayer } from "../tension/heat-host.mjs";
import { eventTabs, placeTabs } from "./hud-tabs.mjs";
import { emptyState, viewFor, viewWithSeated, watchOf } from "../tension/model.mjs";
import { rendererDrawsDice, setFallbackRenderer } from "../tension/renderer.mjs";
import { TN_LAYERS, TN_TIMING, severitySound } from "../tension/const.mjs";
import { createTensionOverlay } from "../tension/overlay.mjs";
import { TensionDiceHost } from "../tension/dice-host.mjs";
import { TensionSound } from "../tension/sound.mjs";
import * as TStore from "../tension/store.mjs";
import { cssZoom } from "../../../core/util.mjs";

/** The GM's per-scene hide belongs to the Tension Clock, and holds only while it runs. */
const tensionHiddenHere = () => Tension.running && TStore.sceneHidden(canvas?.scene);

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const LIGHTS = WATCHES.map((w) => w.light);
/** The dial's staging between a beat's start and its dice landing (tension/dice-host.mjs). */
const FX_REST = Object.freeze({ hold: null, hit: -1, strike: false, flash: false, full: false, drained: false, pour: [], drain: false });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const L = (k, d) => (d ? game.i18n.format(k, d) : game.i18n.localize(k));
/**
 * Set only the properties that differ. Every combat, scene and time update
 * repaints the HUD, and writing an attribute its own value back still restyles
 * the page around it before the dice can read where the dial is.
 */
const put = (el, props) => { for (const [k, v] of Object.entries(props)) if (el[k] !== v) el[k] = v; };
const markSvg = (light, s) => `<svg width="${s}" height="${s}" viewBox="${-s / 2} ${-s / 2} ${s} ${s}" aria-hidden="true">${lightMark(light, s * 0.92)}</svg>`;

/** A table result's description as plain text (it is the GM's markup), cut at `max` characters on a word. */
function plainText(html, max = 180) {
  if (!html) return "";
  const text = (new DOMParser().parseFromString(String(html), "text/html").body.textContent ?? "").replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max * 0.6)).trimEnd()}…`;
}

/**
 * Give a cloned dial its own SVG ids, and point its references at them: two
 * dials on the page sharing ids resolve every `url(#…)` to the first, so the
 * outgoing face would be painted with the incoming face's gradients.
 */
function ghostIds(svg, suffix = "-ghost") {
  const ids = new Set();
  for (const el of svg.querySelectorAll("[id]")) { ids.add(el.id); el.id += suffix; }
  if (!ids.size) return;
  const ref = /url\(#([^)]+)\)/g;
  for (const el of [svg, ...svg.querySelectorAll("*")]) {
    for (const at of [...el.attributes]) {
      let v = at.value;
      if (v.includes("url(#")) v = v.replace(ref, (m, id) => (ids.has(id) ? `url(#${id}${suffix})` : m));
      if ((at.name === "href" || at.name === "xlink:href") && v.startsWith("#") && ids.has(v.slice(1))) v += suffix;
      if (v !== at.value) el.setAttribute(at.name, v);
    }
  }
}

export class GlctHud extends HandlebarsApplicationMixin(ApplicationV2) {
  static instance = null;

  /** Open (or focus) the singleton HUD. It is on every screen. */
  static async open() {
    if (!this.instance) this.instance = new this();
    await this.instance.render(true);
    return this.instance;
  }

  /** Repaint the live HUD from the current world time (no re-render). */
  static refreshState() { this.instance?.update(); }

  /** The Tension Clock's state changed: repaint the dial. */
  static refreshTension() { this.instance?.update(); }

  /** Force a structural re-render (the viewer's role, the clock switched on…). */
  static async refreshStructure() {
    if (this.instance?.rendered) await this.instance.render();
  }

  /** Engage/lift the "temporal distortion" glitch live (no re-render). */
  static applyGlitch() { this.instance?._applyGlitch(); }

  /** Repaint just the weather (after a weatherChanged / enable toggle). */
  static refreshWeather() { this.instance?._paintWeather(); }

  static DEFAULT_OPTIONS = {
    id: "glct-hud",
    classes: ["glct"],
    tag: "div",
    window: { frame: false, positioned: false, minimizable: false, resizable: false },
    actions: {
      advance: GlctHud.prototype._onAdvance,
      rewind: GlctHud.prototype._onRewind,
      nextWatch: GlctHud.prototype._onNextWatch,
      setTime: GlctHud.prototype._onSetTime,
      toggleGlitch: GlctHud.prototype._onToggleGlitch,
      openMission: GlctHud.prototype._onOpenMission,
      openCalendar: GlctHud.prototype._onOpenCalendar,
      openWeather: GlctHud.prototype._onOpenWeather,
      timePasses: GlctHud.prototype._onTimePasses,
      risky: GlctHud.prototype._onRisky,
      dangerous: GlctHud.prototype._onDangerous,
      rollClearing: GlctHud.prototype._onRollClearing,
      setHostility: GlctHud.prototype._onSetHostility,
      toggleSecret: GlctHud.prototype._onToggleSecret,
      setClock: GlctHud.prototype._onSetClock,
      setSceneClock: GlctHud.prototype._onSetSceneClock,
      toggleHide: GlctHud.prototype._onToggleHide,
      openTables: GlctHud.prototype._onOpenTables,
      takeBack: GlctHud.prototype._onTakeBack,
      toggleMenu: GlctHud.prototype._onToggleMenu
    }
  };

  static PARTS = {
    hud: { template: `modules/${MODULE_ID}/templates/clocks-tracker/hud.hbs` }
  };

  _wx = null;           // WeatherEffect (the bar's weather layer), lazily created
  _wxHub = null;        // the same weather in the hub of the collapsed disc
  _fx = { ...FX_REST }; // the dial's staging while a beat plays
  _overlay = null;      // the Clearing's band and the call-outs (tension/overlay.mjs)
  _dice = null;         // the 3D Tension Dice's bridge (tension/dice-host.mjs)
  _dialSig = null;      // the dial markup last drawn
  _sig = null;          // the text fields last written
  _glitchT = null;      // 1 Hz scramble while the temporal distortion is live
  _menuOpen = false;
  _callDone = Promise.resolve();
  _unsub = null;

  /**
   * Whether the bar's bite holds a dial: always while the Tension Clock runs (the
   * dial is the clock), else the time HUD's `dial` switch. Without one the HUD is
   * the bar alone, and it cannot collapse (the collapsed HUD is the dial).
   */
  get hasDial() {
    return !!Tension.running || Features.on("timeHud.dial");
  }

  get collapsed() {
    if (!this.hasDial) return false;
    try { return game.settings.get(MODULE_ID, SETTINGS.hudCollapsed); } catch { return false; }
  }

  /** World-wide "temporal distortion": the GM corrupts the HUD's readout into noise. */
  get glitched() {
    try { return !!game.settings.get(MODULE_ID, SETTINGS.hudGlitch); } catch { return false; }
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    return Object.assign(context, {
      truth: seesTruth(),
      tension: !!Tension.running,
      dial: this.hasDial,
      collapsed: this.collapsed
    });
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    GlctHud.instance = this;
    this._wx?.destroy(); this._wx = null;   // the weather hosts are recreated on re-render
    this._wxHub?.destroy(); this._wxHub = null;
    this._dialSig = null; this._sig = null; this._hubSig = null;
    this._menuOpen = false;
    this._applyFeatureGates();
    this._streamUserHook ??= Hooks.on("updateSetting", (s) => {
      if (s?.key === `${MODULE_ID}.stream.streamUserId`) this.render();
    });
    this._sceneHook ??= Hooks.on("canvasReady", () => this.update());
    this._unsub?.();
    this._unsub = Tension.subscribe(() => this.update());
    Tension.setBeatContext(() => this._beatCtx());
    setFallbackRenderer(this._fallbackRenderer());
    this._applyPosition();
    this._wireViewportClamp();
    this._activateInteractions();
    this._syncTensionLayers();
    this.update();
    this._paintWeather();
    this._applyGlitch();
  }

  /** Hide the pieces whose sub-feature is switched off in Module Configuration. */
  _applyFeatureGates() {
    const root = this.element;
    if (!root) return;
    const gate = (on, ...sels) => {
      for (const sel of sels) root.querySelectorAll(sel).forEach((el) => el.classList.toggle("feat-off", !on));
    };
    const calendar = Features.on("timeHud.calendar");
    const date = root.querySelector(".cell.date");
    date.classList.toggle("feat-noclick", !calendar);
    if (!calendar) {
      for (const attr of ["role", "tabindex", "title", "aria-label"]) date.removeAttribute(attr);
    }
    gate(calendar, "[data-calbtn]");
    gate(Features.on("timeHud.mission"), "[data-missionbtn]");
    gate(Features.on("timeHud.gmControls"), '[data-action="advance"]', '[data-action="rewind"]',
      '[data-action="nextWatch"]', '[data-action="setTime"]', '[data-action="toggleGlitch"]');
  }

  async _onClose(options) {
    clearInterval(this._glitchT); this._glitchT = null;
    clearTimeout(this._clampT);
    this._wx?.destroy(); this._wx = null;
    this._wxHub?.destroy(); this._wxHub = null;
    this._unsub?.(); this._unsub = null;
    Tension.setBeatContext(null);
    setFallbackRenderer(null);
    this._dice?.destroy(); this._dice = null;
    this._overlay?.destroy(); this._overlay = null;
    this._heat?.destroy(); this._heat = null;
    this._fx = { ...FX_REST };
    this._topMut?.disconnect(); this._topMut = null;
    this._topSize?.disconnect(); this._topSize = null;
    if (this._onViewportResize) window.removeEventListener("resize", this._onViewportResize);
    if (this._streamUserHook != null) { Hooks.off("updateSetting", this._streamUserHook); this._streamUserHook = null; }
    if (this._sceneHook != null) { Hooks.off("canvasReady", this._sceneHook); this._sceneHook = null; }
    if (this._resizeRAF) { cancelAnimationFrame(this._resizeRAF); this._resizeRAF = null; }
    return super._onClose(options);
  }

  /* ------------------------------ the view ------------------------------ */

  /** The dial's view model: the Tension Clock's, or the Daily face from the time alone. */
  _view(now = TimeEngine.worldTime) {
    const v = Tension.view();
    if (v) return v;
    // The clock is switched off: the dial is the day, its Watches and their Light, and no Sockets.
    const st = emptyState(now, "daily");
    return viewFor({ state: { ...st, daily: { ...st.daily, n: 0 } }, now, truth: false });
  }

  /**
   * The view as the dial draws it while a beat plays: the dice a 3D renderer
   * still has in the air are not counted yet (`hold`), and a Clearing shows
   * the clock full while its dice lift (`full`).
   */
  _staged(view) {
    const fx = this._fx;
    if (fx.full) return viewWithSeated(view, 6);
    return fx.hold == null ? view : viewWithSeated(view, fx.hold);
  }

  /** Whether nothing of the clock is drawn for this viewer (the GM's per-scene hide). */
  _off() {
    return tensionHiddenHere() && !seesTruth();
  }

  /** Repaint the text fields and the dial (each only when it changed). */
  update() {
    if (!this.rendered) return;
    const now = TimeEngine.worldTime;
    const st = TimeEngine.getStateAt(now);
    const view = this._staged(this._view(now));
    const truth = seesTruth();
    const root = this.element.querySelector(".hud-root");
    if (!root) return;

    // The GM's per-scene hide: gone from players' screens; the GM sees a badge.
    const hidden = tensionHiddenHere();
    root.classList.toggle("is-hidden-here", hidden && !truth);
    root.classList.toggle("gm-hidden", hidden && truth);

    // the heat ladder and the lock ride the root, so the bar warms with the dial
    for (let i = 0; i <= 6; i++) root.classList.toggle(`n${i}`, view.heat === i);
    root.classList.toggle("is-locked", view.locked);
    // a Full Clock burns and waits: the GM's row offers its Clearing (every screen sees only the burning clock)
    root.classList.toggle("is-full", !!view.full && Tension.running);
    root.classList.toggle("face-hourly", view.face === "hourly");
    root.classList.toggle("face-daily", view.face === "daily");

    const sig = [st.watchIndex, st.watch.name, st.date.weekday, st.date.day, st.date.monthAbbr, st.seasonName,
      st.moonPhase, truth ? st.clock : "", view.n, view.face, view.locked, this._eventsSig(st), st.mission.active, st.mission.label].join("|");
    if (sig !== this._sig) {
      this._sig = sig;
      this._paintText(st, view, truth);
      Hooks.callAll(`${MODULE_ID}.timeChanged`, st);
    }
    this._paintDial(view);
    this._paintHub(st);
    this._paintControls(view, truth);
    this._dice?.sync();
    this._paintPrompt();
  }

  /** The waiting Complication's prompt under the HUD (and its presses), or nothing. */
  _paintPrompt() {
    const ov = this._overlay;
    if (!ov) return;
    const at = this._miniAt();
    ov.prompt(this._off() ? null : Tension.pendingPrompt(), (id, value) => {
      if (id === "roll") Tension.rollSeverity();
      else if (id === "ask") Tension.askPlayer(value);
      else if (id === "dismiss") Tension.dismissSeverity();
    }, { x: at.x, y: at.y });
  }

  _paintText(st, view, truth) {
    const w = WATCHES[st.watchIndex] ?? WATCHES[0];
    const next = (st.watchIndex + 1) % WATCHES.length;
    const root = this.element.querySelector(".hud-root");
    root.dataset.skyWatch = w.key;
    root.querySelector(".watchcell").style.setProperty("--glct-watch", st.watchIndex);
    root.querySelectorAll("[data-watches] i").forEach((el, i) => {
      el.classList.toggle("is-current", i === st.watchIndex);
      el.classList.toggle("is-past", i < st.watchIndex);
    });
    this._setText("[data-watch]", st.watch.name);
    this._setText("[data-lightname]", st.watch.lightName);
    this._setText("[data-wd]", st.date.weekday);
    this._setText("[data-dy]", st.date.day);
    this._setText("[data-ord]", st.date.ordinal);
    this._setText("[data-moshort]", `${st.date.monthAbbr}`);
    const season = [st.seasonName, `${st.date.year}${st.date.yearLabel ? " " + st.date.yearLabel : ""}`].filter(Boolean).join(" · ");
    this._setText("[data-season]", season);
    this.element.querySelectorAll("[data-moon]").forEach((sh) => { sh.style.left = `${(st.moonPhase / 7) * 14 - 7}px`; });
    const mark = this.element.querySelector("[data-watchmark]");
    if (mark) { mark.className = `watchmark l-${w.light}`; mark.innerHTML = markSvg(w.light, 24); }
    const chip = this.element.querySelector("[data-lightchip]");
    if (chip) chip.className = `lchip l-${w.light}`;
    if (truth) {
      this._setText("[data-gmclock]", st.clock);
    } else {
      this._setText("[data-then]", TimeEngine.watchNames[next] ?? "");
      const tm = this.element.querySelector("[data-thenmark]");
      if (tm) tm.innerHTML = markSvg(WATCHES[next].light, 15);
    }
    this._paintTabs(st, view, truth);
  }

  /**
   * Today's events, the pinned ones, the next one and the mission, as tabs.
   * Never a time: a Watch or a day count. A pinned event ("Always show on
   * HUD") always gets a tab (`hud-tabs.mjs`).
   */
  _paintTabs(st, view, truth) {
    const ev = st.events ?? {};
    const tabs = Features.on("timeHud.events") && !isStreamUser()
      ? eventTabs(ev).map((t) => ({
        kind: "event", dim: !!t.next, pinned: t.pinned, label: t.name,
        when: t.today ? L("GLTN.tabs.today") : L("GLTN.tabs.inDays", { n: t.days })
      }))
      : [];
    const m = st.mission;
    const mission = Features.on("timeHud.mission") && m.active ? {
      kind: m.kind === "deadline" ? "deadline" : "goal",
      label: m.label || L(m.kind === "deadline" ? "GLTN.tabs.deadline" : "GLTN.tabs.goal"),
      when: m.reached
        ? L(m.kind === "deadline" ? "GLCT.hud.missionExpiredShort" : "GLCT.hud.missionReachedShort")
        : truth ? L("GLCT.hud.missionLeft", { n: m.stretchesLeft }) : this._missionWhen(m)
    } : null;
    const make = (t) => {
      const el = document.createElement("span");
      el.className = `tab is-${t.kind}${t.dim ? " is-dim" : ""}`;
      const i = document.createElement("i"), b = document.createElement("b"), em = document.createElement("em");
      b.textContent = t.label; em.textContent = t.when ?? "";
      el.title = [t.label, t.when].filter(Boolean).join(" · ");
      el.append(i, b, em);
      return el;
    };
    const left = this.element.querySelector("[data-tabs-l]");
    const right = this.element.querySelector("[data-tabs-r]");
    // The GM's row holds its controls: one tab under them (the mission first),
    // then the pinned events. A player's: two on the left, under the date; the
    // mission and the rest on the right.
    const placed = placeTabs(tabs, mission, { truth });
    if (!truth) left?.replaceChildren(...placed.left.map(make));
    right?.replaceChildren(...placed.right.map(make));
  }

  /** When a mission falls, for a player: the Watch today, else in days. */
  _missionWhen(m) {
    const now = TimeEngine.worldTime;
    const days = Math.floor((m.target - now) / 86400);
    if (days >= 1) return L("GLTN.tabs.inDays", { n: days });
    return TimeEngine.watchNames[watchOf(m.target)] ?? "";
  }

  _eventsSig(st) {
    const ev = st.events ?? {};
    const part = (list) => (list ?? []).map((e) => `${e.name}@${e.days ?? ""}${e.pinned ? "*" : ""}`).join(",");
    return `${part(ev.today)}|${part(ev.pinned)}|${ev.next ? `${ev.next.name}@${ev.next.days}` : ""}`;
  }

  /** Redraw the dial's SVG only when its markup changes. */
  _paintDial(view) {
    const host = this.element.querySelector("[data-dial]");
    if (!host) return;
    const fx = this._fx;
    put(host, { className: `gltn-dialbox ${dialClasses(view)}${Tension.running ? "" : " is-plain"}${this.collapsed ? " is-disc" : ""}${fx.strike ? " is-strike" : ""}${fx.flash ? " is-flash" : ""}` });
    const heat = this._heatLayer();
    const svg = dialSvg(view, {
      lights: LIGHTS, plain: !Tension.running, drawsDice: rendererDrawsDice() || !Tension.running, id: "gltnhud",
      geo: this._geo(), hit: fx.hit, drained: fx.drained, pour: fx.pour ?? [], drain: !!fx.drain,
      heat: heat ? "gl" : "svg"
    });
    if (svg !== this._dialSig) {
      this._dialSig = svg;
      host.innerHTML = svg;
    }
    heat?.mount(host.querySelector("[data-heatslot]"), host, view, this._geo(), { pour: fx.pour ?? [] });
  }

  /**
   * The heat's live layer (tension/heat-host.mjs), while the clock runs and a
   * WebGL2 context can be had; null otherwise, and the dial draws its SVG plate.
   * A layer that fails (no context, a program that will not compile) is
   * dropped for the session and the dial repaints without it.
   */
  _heatLayer() {
    if (!Tension.running || this._heatFailed) return null;
    if (!this._heat) {
      this._heat = HeatLayer.create();
      if (!this._heat) { this._heatFailed = true; return null; }
      this._heat.onFail = () => {
        this._heatFailed = true;
        this._heat?.destroy(); this._heat = null;
        this._dialSig = null;
        if (this.rendered) this.update();
      };
    }
    return this._heat;
  }

  /** The dial's geometry: the bar's dial, or the disc the HUD collapses to. */
  _geo() { return this.collapsed ? GEO_DISC : GEO; }

  /* ------------------------------ the heat ------------------------------ */

  /** The heat's own layer over the dial: in the dial's box, wearing its classes so it takes the same tone. */
  _pourLayer(view, ks) {
    const host = this.element?.querySelector("[data-dial]");
    if (!host) return null;
    const el = document.createElement("div");
    el.className = `gltn-dialbox gltn-pourbox ${dialClasses(view)}`;
    el.innerHTML = pourSvg(view, ks, { geo: this._geo() });
    host.after(el);
    return el;
  }

  /**
   * A seated die's heat floods its stretch: held unlit from now, then, `delay`
   * ms on (when the die has struck), poured out from its Socket to either end
   * of the stretch, where the dial's own slab takes over.
   */
  async _pour(k, delay = 0) {
    if (!this.element || this._off() || !Tension.running) return;
    this._fx.pour = [...new Set([...(this._fx.pour ?? []), k])];
    this.update();
    const done = (layer) => { this._fx.pour = (this._fx.pour ?? []).filter((x) => x !== k); if (this.rendered) this.update(); layer?.remove(); };
    if (delay > 0) await wait(delay);
    const view = this.rendered ? this._view() : null;
    if (!view || this._off() || !litStretches(view).includes(k)) return done(null);
    if (this._heat?.live) {
      // the live layer pours it in itself, out of the Socket, with a molten front
      await this._heat.pour(k, motionDuration(TN_TIMING.pour, this.element), cssVar("--gl-ease-inout", "ease-in-out", this.element));
      return done(null);
    }
    const layer = this._pourLayer(view, [k]);
    if (!layer) return done(null);
    // in-out: the heat gathers at the Socket, runs, and settles into the ends of the stretch
    const easing = cssVar("--gl-ease-inout", "ease-in-out", layer);
    const runs = [...layer.querySelectorAll(".gltn-pour-arc")].map((a) => a.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }],
      { duration: motionDuration(TN_TIMING.pour, this.element), easing, fill: "forwards" }).finished.catch(() => {}));
    await Promise.all(runs);
    done(layer);
  }

  /**
   * A Clearing: the heat runs out of every lit stretch back into its Socket,
   * the sixth first and round to the first, before the clock empties. The
   * slabs stay unlit after (no repaint): the empty clock is painted next.
   */
  async _drain() {
    const view = this.rendered && !this._off() ? this._view() : null;
    const ks = view ? litStretches(view) : [];
    if (!ks.length) return;
    if (this._heat?.live) {
      const order = [...ks].sort((a, b) => b - a);
      this._fx.drain = true;
      this.update();
      await this._heat.drain(ks, motionDuration(TN_TIMING.drain, this.element),
        (k) => motionDuration(TN_TIMING.drainStagger, this.element) * order.indexOf(k), cssVar("--gl-ease-inout", "ease-in-out", this.element));
      this._fx.drain = false;
      return;
    }
    const layer = this._pourLayer(view, ks);
    if (!layer) return;
    this._fx.drain = true;
    this.update();
    const order = [...ks].sort((a, b) => b - a);
    const easing = cssVar("--gl-ease-inout", "ease-in-out", layer);
    const runs = [];
    for (const g of layer.querySelectorAll("[data-pour]")) {
      const delay = motionDuration(TN_TIMING.drainStagger, this.element) * order.indexOf(Number(g.dataset.pour));
      for (const a of g.querySelectorAll(".gltn-pour-arc")) {
        runs.push(a.animate([{ strokeDashoffset: 0 }, { strokeDashoffset: 1 }],
          { duration: motionDuration(TN_TIMING.drain, this.element), delay, easing, fill: "both" }).finished.catch(() => {}));
      }
    }
    await Promise.all(runs);
    layer.remove();
    this._fx.drain = false;
  }

  /** The collapsed disc's hub carries the Watch's Light (the bar that names it is gone). */
  _paintHub(st) {
    const mark = this.element.querySelector("[data-hubmark]");
    if (!mark) return;
    const w = WATCHES[st.watchIndex] ?? WATCHES[0];
    if (this._hubSig === w.light) return;
    this._hubSig = w.light;
    mark.className = `gltn-hubmark l-${w.light}`;
    mark.innerHTML = markSvg(w.light, 26);
  }

  _paintControls(view, truth) {
    const root = this.element;
    if (!truth) return;
    const gm = view.gm;
    // "3 dice · 42%": the count in text, the chance in the heat's tone once it is worth a look
    const odds = root.querySelector("[data-odds]");
    const oddsSig = gm && Tension.running ? `${gm.dice}|${gm.odds}` : "";
    if (odds && odds.dataset.sig !== oddsSig) {
      odds.dataset.sig = oddsSig;
      if (!oddsSig) odds.replaceChildren();
      else {
        const n = document.createElement("b"), dot = document.createElement("i"), p = document.createElement("b");
        n.textContent = L(gm.dice === 1 ? "GLTN.chat.die" : "GLTN.chat.dice", { n: gm.dice });
        dot.textContent = "·"; p.textContent = `${gm.odds}%`;
        odds.replaceChildren(n, dot, p);
      }
    }
    const busy = Tension._playing > 0;
    // Time Passes stays live on a Full Clock (the time is still the time); Risky and Dangerous give way to the Clearing
    const full = !!view.full && Tension.running;
    root.querySelectorAll("[data-tncall]").forEach((b) => put(b, { disabled: !gm?.canRoll || busy }));
    root.querySelectorAll("[data-tnroll]").forEach((b) => put(b, { hidden: full }));
    const clear = root.querySelector("[data-tnclear]");
    if (clear) put(clear, { hidden: !full, disabled: !gm?.canClear || busy });
    this._paintSwitches(root);
    root.querySelectorAll('[data-action="setClock"]').forEach((b) => {
      b.classList.toggle("on", b.dataset.clock === view.face);
      put(b, { ariaPressed: String(b.dataset.clock === view.face), disabled: !!view.locked || busy });
    });
    const sceneClock = TStore.sceneClock(canvas?.scene) ?? "";
    root.querySelectorAll('[data-action="setSceneClock"]').forEach((b) => b.classList.toggle("on", b.dataset.clock === sceneClock));
    root.querySelector("[data-hidebtn]")?.classList.toggle("on", tensionHiddenHere());
    root.querySelector("[data-glitchbtn]")?.classList.toggle("on", this.glitched);
    const tb = root.querySelector("[data-takeback]");
    if (tb) put(tb, { disabled: !gm?.canTakeBack || busy });
    this._setText("[data-takebackkbd]", L(view.face === "daily" ? "GLTN.menu.takeBackDaily" : "GLTN.menu.takeBackHourly"));
    const menu = root.querySelector("[data-menu]");
    if (menu && menu.matches(":popover-open") !== this._menuOpen) {
      menu.togglePopover(this._menuOpen);
      if (this._menuOpen) this._placeMenu();
    }
    const menuButton = root.querySelector("[data-menubtn]");
    menuButton?.classList.toggle("on", this._menuOpen);
    if (menuButton) put(menuButton, { ariaExpanded: String(this._menuOpen) });
  }

  /**
   * The GM's two switches: the viewed scene's Hostility (a scene with none of
   * its own shows the world's, marked as the world's) and the secret roll for
   * the next roll. `gmSwitches()` is null for anyone who does not see the truth.
   */
  _paintSwitches(root) {
    const sw = Tension.gmSwitches();
    const host = root.querySelector("[data-hostility]");
    if (host) {
      put(host, { hidden: !sw });
      host.classList.toggle("is-world", !!sw && !sw.own);
      host.querySelectorAll("[data-hostility-set]").forEach((b) => {
        const h = b.dataset.hostilitySet, on = sw?.hostility === h;
        b.classList.toggle("on", on);
        put(b, {
          ariaPressed: String(on), ariaLabel: L(`GLTN.hostility.${h}`),
          title: L(on && !sw?.own ? "GLTN.hud.hostilityWorld" : "GLTN.hud.hostilityHint", { name: L(`GLTN.hostility.${h}`) })
        });
      });
    }
    const eye = root.querySelector("[data-secretbtn]");
    if (eye) {
      const secret = !!sw?.secret;
      eye.classList.toggle("on", secret);
      const label = L(secret ? "GLTN.hud.secretOn" : "GLTN.hud.secretOff");
      put(eye, { hidden: !sw, ariaPressed: String(secret), title: label, ariaLabel: label });
      const ico = eye.querySelector("i");
      if (ico) put(ico, { className: `fa-solid ${secret ? "fa-eye-slash" : "fa-eye"}` });
    }
  }

  _setText(sel, txt) {
    this.element.querySelectorAll(sel).forEach((e) => put(e, { textContent: String(txt ?? "") }));
  }

  /* -------------------------- the 2D fallback --------------------------- */

  /** What a renderer is handed with each beat. */
  _beatCtx() {
    const dial = this.element?.querySelector("[data-dial]") ?? null;
    return {
      dial,
      center: () => {
        const r = dial?.getBoundingClientRect();
        return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: 0, y: 0 };
      },
      socketPoint: (k) => {
        const r = dial?.getBoundingClientRect();
        const geo = this._geo();
        const p = socketPoint(k, geo);
        const s = r ? r.width / (geo.box * 2) : 1;
        return { x: (r?.left ?? 0) + p.x * s, y: (r?.top ?? 0) + p.y * s, angle: p.angle };
      }
    };
  }

  /**
   * The beats drawn in 2D: a die drops into its Socket, thrown dice tumble in
   * their Sockets (or one in the hub off an empty clock) and settle on the GM's
   * faces, the 1s light while the call-out is up, a Clearing lifts the dice out.
   * The tumbling faces are decoration: the faces a die settles on are the GM's.
   */
  _fallbackRenderer() {
    const hud = this;
    const dur = (ms) => motionDuration(ms, hud.element);
    const sockets = () => hud.element?.querySelector("[data-dial]");
    const flash = (el, cls, ms) => { if (!el) return; el.classList.remove(cls); void el.getBoundingClientRect(); el.classList.add(cls); setTimeout(() => el.classList.remove(cls), ms); };
    // every client plays its own sounds from the beats it draws; a clock hidden from this viewer is silent
    const sound = (name, opts) => { if (!hud._off()) TensionSound.play(name, opts); };
    return {
      async seat(evt) {
        sound(evt.heavy ? "seatHeavy" : "seat", { at: dur(TN_TIMING.seat) * 0.55 });
        hud._pour(evt.socket, dur(TN_TIMING.seat) * 0.55);
        const dial = sockets();
        const g = dial?.querySelector(`[data-socket="${evt.socket}"]`);
        flash(g, "is-arriving", dur(TN_TIMING.seat) + 40);
        if (evt.heavy) flash(dial, "is-struck", dur(TN_TIMING.seat) + 40);
        await wait(dur(TN_TIMING.seat));
      },
      async roll(p) {
        await hud._callDone;
        const dial = sockets();
        const single = p.kind === "single";
        const hub = hud.element?.querySelector("[data-hubdie]");
        const shown = p.faces ?? Array(p.count).fill(null);
        sound(p.kind === "clearing" ? "throw" : "roll");
        dial?.classList.add("is-rolling");
        if (single && hub) hub.classList.add("is-on");
        const t0 = performance.now(), total = dur(TN_TIMING.shuffle);
        while (performance.now() - t0 < total) {
          for (let k = 0; k < p.count; k++) {
            const f = 1 + Math.floor(Math.random() * 6);
            if (single) { if (hub) hub.innerHTML = `<svg viewBox="-14 -14 28 28" width="28" height="28">${dieGlyph(p.sealed ? null : f, 24)}</svg>`; }
            else {
              const die = dial?.querySelector(`[data-socket="${k}"] .gltn-die`);
              if (die) die.innerHTML = dieGlyph(p.sealed ? null : f);
            }
          }
          await wait(dur(TN_TIMING.shuffleStep));
        }
        dial?.classList.remove("is-rolling");
        // at rest on the GM's faces
        for (let k = 0; k < p.count; k++) {
          const f = shown[k] ?? null;
          if (single) { if (hub) hub.innerHTML = `<svg viewBox="-14 -14 28 28" width="28" height="28">${dieGlyph(f, 24)}</svg>`; hub?.classList.toggle("is-lit", f === 1); }
          else {
            const g = dial?.querySelector(`[data-socket="${k}"]`);
            const die = g?.querySelector(".gltn-die");
            if (die) { die.innerHTML = dieGlyph(f); die.dataset.face = f ?? ""; }
            g?.classList.toggle("is-lit", f === 1);
          }
        }
        if (p.complication === true) sound("one"); else if (p.complication === false) sound("safe");
        hud._showCall(p);
        await wait(dur(TN_TIMING.seat));
      },
      async clear() {
        await hud._callDone;
        const dial = sockets();
        dial?.classList.add("is-clearing");
        await wait(dur(TN_TIMING.clear));
        dial?.classList.remove("is-clearing");
        await hud._drain();
      },
      async takeback(evt) {
        flash(sockets()?.querySelector(`[data-socket="${evt.socket}"]`), "is-leaving", dur(TN_TIMING.seat) + 40);
        await wait(dur(TN_TIMING.seat));
      },
      async severity(p) {
        await hud._callDone;
        if (hud._off()) return;
        sound("roll");
        await hud._showSeverity(p);
      },
      /**
       * The Active Clock changes face: the seated dice fade, the old face turns
       * out a quarter-turn back as the new one turns in from ahead, and the rim
       * flashes as it lands. Silent: nothing got worse.
       */
      async clock(p) {
        await hud._callDone;
        const host = sockets();
        if (!host || hud._off() || !hud.element?.isConnected) { p.swap(); return; }
        const ease = cssVar("--gl-ease", "ease-out", host), inout = cssVar("--gl-ease-inout", "ease-in-out", host);
        await hud._dice?.veil(true, dur(TN_TIMING.faceDice), inout);
        const old = host.querySelector(":scope > svg")?.cloneNode(true);
        // the old face keeps its own dial box (face and rung classes), or the new face's rules repaint it
        const oldClass = host.className.replace(/\bis-(strike|flash)\b/g, "").trim();
        hud._heat?.copyInto(old);
        if (old) ghostIds(old);
        p.swap();
        const now = host.querySelector(":scope > svg");
        if (!now) return;
        let ghost = null;
        if (old) {
          ghost = document.createElement("div");
          ghost.className = `${oldClass} gltn-dial-ghost`;
          ghost.append(old);
          host.after(ghost);
          // the svg turns, not the box: the box keeps the dial's own opacity (a glitched HUD dims it)
          old.animate([{ transform: "rotate(0deg) scale(1)", opacity: 1 }, { transform: "rotate(-70deg) scale(0.82)", opacity: 0 }],
            { duration: dur(TN_TIMING.faceOut), easing: inout, fill: "forwards" });
        }
        const turnIn = now.animate([{ transform: "rotate(70deg) scale(0.82)", opacity: 0 }, { transform: "rotate(0deg) scale(1)", opacity: 1 }],
          { duration: dur(TN_TIMING.faceIn), delay: dur(TN_TIMING.faceOut) * 0.45, easing: ease, fill: "backwards" });
        await turnIn.finished.catch(() => {});
        ghost?.remove();
        await hud._dice?.veil(false, dur(TN_TIMING.faceDice), ease);
      },
      lock() { hud.update(); }
    };
  }

  /** What the small call-out says of a roll: every screen calls Complication (or Safe, for now). */
  _callFor(p) {
    const dice = L(p.count === 1 ? "GLTN.chat.die" : "GLTN.chat.dice", { n: p.count });
    const callName = L(`GLTN.call.${p.call}`);
    const eyebrow = p.kind === "single" ? L("GLTN.hud.eyebrowSingle", { call: callName }) : L("GLTN.hud.eyebrow", { call: callName, dice });
    let text, sub = "";
    if (p.sealed || p.complication == null) text = L("GLTN.verdict.secret");
    else if (p.complication) {
      text = L("GLTN.verdict.complication");
      sub = L("GLTN.verdict.severityNext");
    } else text = L("GLTN.verdict.safe");
    return { eyebrow, text, sub, red: p.complication === true };
  }

  /**
   * What the band's call-out says of a Clearing: its name while the dice are
   * in the air (`p` null), then the verdict. A Complication's Severity is
   * thrown next, small, at the HUD.
   */
  _clearingCallFor(p) {
    if (!p) return { eyebrow: L("GLTN.name"), text: L("GLTN.call.clearing") };
    const eyebrow = L("GLTN.band.eyebrow", { name: L("GLTN.name"), call: L("GLTN.call.clearing") });
    if (p.sealed || p.complication == null) return { eyebrow, text: L("GLTN.verdict.secret"), sub: L("GLTN.band.secret") };
    if (!p.complication) return { eyebrow, text: L("GLTN.verdict.safe"), sub: L("GLTN.band.safe") };
    const ones = Number(p.ones) || 0;
    const came = ones > 1 ? L("GLTN.band.ones", { n: ones }) : L("GLTN.band.one");
    return { eyebrow, text: L("GLTN.verdict.complication"), red: true, sub: came };
  }

  /**
   * What the small call-out says of a Complication's Severity: what the dice
   * are for while they tumble (`sev` null), then the Severity in its tone,
   * what it brings, the 2d6, and the table's answer.
   */
  _severityCallFor(sev) {
    if (!sev) return { eyebrow: L("GLTN.severity.title"), text: L("GLTN.severity.rolling"), sub: L("GLTN.severity.rollingSub"), tone: "sev-rolling", dice: [null, null], diceSize: 22 };
    const total = (sev.faces ?? []).reduce((a, f) => a + (Number(f) || 0), 0);
    const by = sev.by ? game.users?.get(sev.by) : null;
    const more = [];
    if (sev.worse) more.push({ cls: "is-note", text: L("GLTN.severity.worse", { from: L(`GLTN.severity.${sev.base}`) }) });
    if (sev.draw?.table) more.push({ cls: "is-table", text: sev.draw.table });
    if (sev.draw?.name) more.push({ cls: "is-draw", text: sev.draw.name });
    const desc = plainText(sev.draw?.desc, 180);
    if (desc) more.push({ cls: "is-desc", text: desc });
    return {
      eyebrow: [L("GLTN.pending.eyebrow", { call: L(`GLTN.call.${sev.call}`) }), L(`GLTN.hostility.${sev.hostility}`), by && !by.isGM ? L("GLTN.severity.byName", { name: by.name }) : ""].filter(Boolean).join(" · "),
      text: L(`GLTN.severity.${sev.severity}`),
      sub: `${L(`GLTN.encounter.${sev.encounter}`)} · ${L("GLTN.severity.total", { n: total })}`,
      tone: `sev-${sev.severity}`, red: sev.severity !== "trivial", dice: sev.faces, diceSize: 22, more
    };
  }

  /**
   * The Severity thrown without the 3D dice (no WebGL, or a move cut short):
   * two small 2D dice tumble in the call-out under the HUD for about a second
   * and settle on the GM's faces, and the answer takes the call-out.
   */
  async _showSeverity(p) {
    const ov = this._overlay;
    if (!ov || !this.element || this._off()) return;
    const tumble = motionDuration(TN_TIMING.severityThrow, this.element);
    ov.mini(this._severityCallFor(null), this._miniAt());
    const t0 = performance.now();
    while (performance.now() - t0 < tumble) {
      ov.miniDice([1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)], 22);
      await wait(motionDuration(TN_TIMING.shuffleStep, this.element));
    }
    this._severityShow(p);
    TensionSound.play(severitySound(p?.severity));
  }

  /**
   * A Complication's Severity, answered: the small call-out under the HUD in
   * the Severity's tone, held for its reading time (not awaited: the next
   * beat is not kept waiting, and the next call-out takes its place).
   */
  _severityShow(sev) {
    if (!sev || !this.element || this._off()) return;
    this._overlay?.mini(this._severityCallFor(sev), { ...this._miniAt(), hold: TN_TIMING.severityLinger });
  }

  /** Where the small call-out sits: centred under the HUD, at the HUD's scale. */
  _miniAt() {
    const r = this.element?.querySelector(".hud-root")?.getBoundingClientRect();
    if (!r?.width) return { x: window.innerWidth / 2, y: 120, scale: 1 };
    return { x: r.left + r.width / 2, y: r.bottom + 12, scale: 1 };
  }

  /**
   * The call-out a roll lands with when the 2D dice played it (or a 3D move
   * was cut short): up for the reading time, then gone, the 1s unlit with it.
   */
  _showCall(p) {
    if (!this.element || this._off()) return;
    const end = () => {
      this.element?.querySelectorAll(".is-lit").forEach((el) => el.classList.remove("is-lit"));
      this.element?.querySelector("[data-hubdie]")?.classList.remove("is-on");
    };
    const hold = motionDuration(TN_TIMING.hold, this.element);
    const shown = this._overlay?.mini(this._callFor(p), { ...this._miniAt(), hold }) ?? wait(hold);
    this._callDone = shown.then(end, end);
  }

  /* --------------------- the dice and the page layers -------------------- */

  /**
   * While the Tension Clock runs: the overlay (cheap DOM) and the 3D dice
   * (loaded lazily, once, by their bridge). Switched off, both are gone.
   */
  _syncTensionLayers() {
    if (!Tension.running) {
      this._dice?.destroy(); this._dice = null;
      this._overlay?.destroy(); this._overlay = null;
      this._fx = { ...FX_REST };
      return;
    }
    this._overlay ??= createTensionOverlay({ motion: () => motionScale(this.element), ghost: L("GLTN.call.clearing") });
    TensionSound.preload();
    if (!this._dice) {
      this._dice = new TensionDiceHost(this._dicePort());
      this._dice.start();
    }
  }

  /** Everything the dice's bridge may ask of this HUD. */
  _dicePort() {
    const hud = this;
    return {
      dial: () => hud.element?.querySelector("[data-dial]") ?? null,
      geo: () => hud._geo(),
      motion: () => motionScale(hud.element),
      view: () => (hud.rendered ? hud._view() : null),
      off: () => !hud.rendered || hud._off(),
      playing: () => Tension._playing > 0,
      overlay: () => hud._overlay,
      fxNow: () => hud._fx,
      fx: (patch, paint = true) => {
        let changed = false;
        for (const [k, v] of Object.entries(patch)) if (hud._fx[k] !== v) { hud._fx[k] = v; changed = true; }
        if (changed && paint) hud.update();
      },
      recoil: (r) => hud._recoil(r),
      repaint: () => hud.update(),
      call: (p) => hud._callFor(p),
      clearingCall: (p) => hud._clearingCallFor(p),
      showSeverity: (p) => hud._showSeverity(p),
      severityShow: (p) => hud._severityShow(p),
      miniAt: () => hud._miniAt(),
      showCall: (p) => hud._showCall(p),
      pour: (k, delay) => hud._pour(k, delay),
      drain: () => hud._drain()
    };
  }

  /**
   * The dice struck something: the dial is shoved and springs back about its
   * centre, and the HUD shakes (the dice's RECOIL, per frame; null = at rest).
   * The dice have already moved by the same amounts in this frame.
   */
  _recoil(r) {
    const punch = this.element?.querySelector("[data-punch]");
    const root = this.element?.querySelector(".hud-root");
    if (punch) punch.style.transform = r && (r.scale !== 1 || r.x || r.y) ? `translate(${r.x}px,${r.y}px) scale(${r.scale})` : "";
    if (root) root.style.transform = r && (r.shakeX || r.shakeY) ? `translate(${r.shakeX}px,${r.shakeY}px)` : "";
  }

  /* ------------------------------ weather ------------------------------- */

  /**
   * Repaint the weather readout and the bar's weather layer from the current
   * condition. The readout is a cell on the left wing; the animated effect is
   * the shared shader layer behind it. The condition tint is scoped to the
   * weather cell and the bar, never the HUD's own colours.
   */
  _paintWeather() {
    if (!this.rendered) return;
    const cell = this.element.querySelector("[data-weather]");
    const host = this.element.querySelector("[data-wxbar]");
    const bar = this.element.querySelector("[data-bar]");

    const enabled = WeatherStore.enabled && WeatherStore.configured && Features.on("weather.hudChip");
    const off = () => {
      cell?.classList.add("hidden");
      host?.classList.add("off");
      bar?.classList.remove("has-wx");
    };
    const hub = this.element.querySelector("[data-wxhub]");
    const hubOff = () => { hub?.classList.add("off"); this._wxHub?.pause(); };
    if (!enabled) { off(); hubOff(); this._wx?.destroy(); this._wx = null; this._wxHub?.destroy(); this._wxHub = null; return; }

    const cur = WeatherEngine.getCurrent();
    const hex = cur?.hex;
    if (!hex) { off(); hubOff(); this._wx?.pause(); return; }
    const e = hex.effect ?? {};

    cell?.classList.remove("hidden");
    this._setText("[data-wxlabel]", hex.label ?? "");
    const tempEl = cell?.querySelector("[data-wxtemp]");
    if (tempEl) { tempEl.textContent = hex.temperature ?? ""; tempEl.style.display = hex.temperature ? "" : "none"; }
    const ico = cell?.querySelector("[data-wxicon]");
    if (ico) ico.className = hex.icon ?? "fa-solid fa-cloud";
    for (const el of [cell, bar]) {
      if (!el) continue;
      el.style.setProperty("--glct-weather-tint", e.tintParticle ?? FALLBACK_TINTS.weather.tint);
      el.style.setProperty("--glct-weather-glow", e.tintGlow ?? FALLBACK_TINTS.weather.glow);
    }
    cell?.classList.toggle("ominous", !!e.ominous);
    bar?.classList.toggle("wx-ominous", !!e.ominous);

    // The layer keeps animating whatever the tab's visibility: the frame loop is
    // rAF (which a hidden tab does not run) and the shared context is released
    // through Surfaces, so a hidden tab costs nothing and a change made while it
    // was hidden is on screen when it comes back.
    if (host && !this.collapsed) {
      host.classList.remove("off");
      bar?.classList.add("has-wx");
      if (!this._wx) this._wx = WeatherEffect.create(host, e);
      else this._wx.setSpec(e, { transition: true });
      this._wx?.resize();
      if (!this.glitched) this._wx?.resume();
    } else {
      this._wx?.pause();
    }
    // collapsed, the bar is gone and the same weather shows through the disc's hub
    if (hub && this.collapsed) {
      hub.classList.remove("off");
      if (!this._wxHub) this._wxHub = WeatherEffect.create(hub, e);
      else this._wxHub.setSpec(e, { transition: true });
      this._wxHub?.resize();
      if (!this.glitched) this._wxHub?.resume();
    } else hubOff();
  }

  async _onOpenWeather() {
    const { WeatherHud } = await import("./weather-hud.js");
    await WeatherHud.open();
  }

  /* ---------------------------- interactions ---------------------------- */

  _activateInteractions() {
    const root = this.element;
    // right-click a step button to rewind that step
    root.querySelectorAll('[data-action="advance"]').forEach((c) => {
      c.addEventListener("contextmenu", (ev) => {
        ev.preventDefault();
        if (!game.user.isGM) return;
        TimeEngine.advanceStep(c.dataset.step, { rewind: true });
      });
    });
    root.querySelector(".hud-root").addEventListener("keydown", (ev) => {
      if (ev.key !== "Escape" || !this._menuOpen) return;
      ev.preventDefault();
      ev.stopPropagation();
      this._onToggleMenu();
      root.querySelector("[data-menubtn]")?.focus();
    });
    root.querySelectorAll('[role="button"]').forEach((el) =>
      el.addEventListener("keydown", (ev) => {
        if (ev.key !== "Enter" && ev.key !== " ") return;
        ev.preventDefault();
        if (ev.repeat) return;
        if (el.hasAttribute("data-tension")) this._onToggleCollapse();
        else el.click();
      })
    );
    root.querySelector(".grip")?.addEventListener("pointerdown", this._onDragStart.bind(this));
    // double-click the grip or the dial to switch the bar <-> the clock alone
    root.querySelectorAll(".grip, [data-tension]").forEach((el) =>
      el.addEventListener("dblclick", (ev) => { ev.preventDefault(); this._onToggleCollapse(); })
    );
    // a collapsed HUD is dragged by the dial
    root.querySelector("[data-tension]")?.addEventListener("pointerdown", (ev) => { if (this.collapsed) this._onDragStart(ev); });
    // the menu closes on a click anywhere else
    this._outside ??= (ev) => {
      if (!this._menuOpen || !this.element) return;
      if (ev.target.closest?.("[data-menu], [data-menubtn]")) return;
      this._menuOpen = false; this.update();
    };
    document.removeEventListener("pointerdown", this._outside, true);
    document.addEventListener("pointerdown", this._outside, true);
  }

  /** Anchor the HUD by its horizontal centre (`left` = centre-x, translateX(-50%)). */
  _applyPosition() {
    const el = this.element;
    el.style.position = "fixed";
    el.style.zIndex = String(TN_LAYERS.hud);
    el.style.transform = "translateX(-50%)";
    let pos = {};
    try { pos = game.settings.get(MODULE_ID, SETTINGS.hudPosition) ?? {}; } catch { /* ignore */ }
    const cx = Number.isFinite(pos.cx) ? pos.cx
      : Number.isFinite(pos.left) ? pos.left + el.getBoundingClientRect().width / 2
      : null;
    this._placed = Number.isFinite(cx) && Number.isFinite(pos.top);
    if (this._placed) {
      // positions are kept in screen pixels; the HUD is zoomed by the Interface Scale
      const z = cssZoom(el);
      el.style.left = `${cx / z}px`; el.style.top = `${pos.top / z}px`;
      this._clampToViewport();
    } else {
      // Top centre, under whatever is already there (`_topClearance`).
      el.style.left = "50%"; el.style.top = `${Math.round((this._topClearance() + 6) / cssZoom(el))}px`;
    }
    this._watchTop();
    this._dice?.layout();
    if (this._menuOpen) this._placeMenu();
  }

  /**
   * The bottom edge of whatever the game system or another module pins at the
   * top centre (Foundry's `#ui-top`), or 0 with nothing there. A system that
   * owns that spot (Daggerheart's Fear tracker and its tabs) was being drawn
   * UNDER this HUD, which sits above Foundry's interface: its tracker was
   * hidden and only the tabs showed, peeking out under the bar. The HUD's
   * default place is below it. A place the user dragged the HUD to is theirs.
   */
  _topClearance() {
    let y = 0;
    for (const el of document.getElementById("ui-top")?.children ?? []) {
      const r = el.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0)) continue;
      // scrollHeight reaches what hangs below the element's own box (the tracker's tabs)
      y = Math.max(y, r.top + Math.max(r.height, el.scrollHeight));
    }
    return y > 0 && y < window.innerHeight / 3 ? y : 0;
  }

  /** Whatever sits at the top centre may arrive, grow or go after this HUD is drawn: follow it. */
  _watchTop() {
    const top = document.getElementById("ui-top");
    if (this._topMut || !top || typeof ResizeObserver !== "function") return;
    const again = () => { if (this.rendered && !this._placed) this._applyPosition(); };
    this._topSize = new ResizeObserver(again);
    const watch = () => { this._topSize.disconnect(); for (const el of top.children) this._topSize.observe(el); };
    this._topMut = new MutationObserver(() => { watch(); again(); });
    this._topMut.observe(top, { childList: true });
    watch();
  }

  /** Keep the HUD fully on screen (it is centre-anchored, so bound the centre by half the width). */
  _clampToViewport() {
    const el = this.element;
    if (!el || !el.style.left.endsWith("px")) return;
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) return;
    const m = 6, hw = r.width / 2;
    const minCx = m + hw, maxCx = window.innerWidth - m - hw;
    let cx = r.left + hw;
    cx = minCx > maxCx ? window.innerWidth / 2 : Math.min(Math.max(cx, minCx), maxCx);
    const top = Math.min(Math.max(r.top, m), Math.max(m, window.innerHeight - m - r.height));
    const z = cssZoom(el);
    el.style.left = `${Math.round(cx / z)}px`;
    el.style.top = `${Math.round(top / z)}px`;
    this._dice?.layout();
  }

  _wireViewportClamp() {
    this._onViewportResize ??= () => {
      if (this._resizeRAF) return;
      this._resizeRAF = requestAnimationFrame(() => {
        this._resizeRAF = null;
        if (this.rendered) this._applyPosition();
      });
    };
    window.removeEventListener("resize", this._onViewportResize);
    window.addEventListener("resize", this._onViewportResize);
  }

  _onDragStart(ev) {
    if (ev.button !== 0) return;
    if (ev.target.closest?.("button")) return;
    ev.preventDefault();
    const el = this.element;
    const rect = el.getBoundingClientRect();
    const ox = ev.clientX - (rect.left + rect.width / 2), oy = ev.clientY - rect.top;
    const start = { x: ev.clientX, y: ev.clientY };
    let moved = false;
    const move = (e) => {
      if (!moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) {
        moved = true; el.style.transform = "translateX(-50%)";
      }
      if (moved) {
        const z = cssZoom(el);
        el.style.left = `${(e.clientX - ox) / z}px`; el.style.top = `${(e.clientY - oy) / z}px`;
        this._clampToViewport();
      }
    };
    const up = async () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (!moved) return;
      const r = el.getBoundingClientRect();
      this._placed = true;
      try { await game.settings.set(MODULE_ID, SETTINGS.hudPosition, { cx: Math.round(r.left + r.width / 2), top: Math.round(r.top) }); } catch { /* ignore */ }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  /* --------------------------- action handlers -------------------------- */

  async _onAdvance(ev, target) {
    if (!game.user.isGM) return;
    await TimeEngine.advanceStep(target.dataset.step);
  }
  async _onRewind() {
    if (!game.user.isGM) return;
    await TimeEngine.advanceStep("stretch", { rewind: true });
  }
  async _onNextWatch() {
    if (!game.user.isGM) return;
    await TimeEngine.nextWatch();
  }
  async _onTimePasses() {
    if (!seesTruth()) return;
    if (!Tension.running) return TimeEngine.advanceStep("stretch");
    await Tension.timePasses();
  }
  async _onRisky() { if (seesTruth()) await Tension.risky(); }
  async _onDangerous() { if (seesTruth()) await Tension.risky({ dangerous: true }); }
  async _onRollClearing() { if (seesTruth()) await Tension.clearing(); }
  async _onSetHostility(ev, target) { if (seesTruth()) await Tension.setHostility(target.dataset.hostilitySet); }
  async _onToggleSecret() { if (seesTruth()) await Tension.toggleSecret(); }
  async _onSetClock(ev, target) { if (seesTruth()) await Tension.setActive(target.dataset.clock); }
  async _onTakeBack() { if (seesTruth()) { this._menuOpen = false; await Tension.takeBack(); this.update(); } }
  async _onSetSceneClock(ev, target) {
    if (!seesTruth()) return;
    await TStore.setSceneClock(canvas?.scene, target.dataset.clock || null);
    this.update();
  }
  async _onToggleHide() {
    if (!seesTruth()) return;
    await TStore.setSceneHidden(canvas?.scene, !tensionHiddenHere());
    this.update();
  }
  async _onOpenTables() {
    if (!seesTruth()) return;
    this._menuOpen = false; this.update();
    const { openSceneTables } = await import("./tension-tables.js");
    openSceneTables(canvas?.scene);
  }
  _onToggleMenu() {
    this._menuOpen = !this._menuOpen;
    this.update();
  }

  /** A manual popover keeps the menu above the dice and Severity prompt.
   * Its containing block is the viewport, even inside the transformed HUD. */
  _placeMenu() {
    const menu = this.element.querySelector("[data-menu]");
    const button = this.element.querySelector("[data-menubtn]");
    if (!menu || !button) return;
    const z = cssZoom(menu);
    const r = button.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 10;
    const above = r.top - 10;
    const up = below < menu.scrollHeight * z && above > below;
    const edge = up ? r.top : r.bottom;
    menu.style.right = `${(window.innerWidth - r.right) / z}px`;
    menu.style.setProperty("--glct-menu-room", `${Math.max(0, up ? above : below) / z}px`);
    menu.style.setProperty("--glct-menu-top", `${edge / z + (up ? -menu.offsetHeight - 3 : 3)}px`);
  }

  async _onToggleCollapse() {
    if (!this.hasDial) return;
    const next = !this.collapsed;
    try { await game.settings.set(MODULE_ID, SETTINGS.hudCollapsed, next); } catch { /* ignore */ }
    this._menuOpen = false;
    this.element.querySelector(".hud-root")?.classList.toggle("is-collapsed", next);
    this.element.querySelector("[data-tension]")?.setAttribute("aria-expanded", String(!next));
    this.update();                // the dial is redrawn in its other geometry, and the dice are told
    this._paintWeather();
    clearTimeout(this._clampT);
    this._clampT = setTimeout(() => { this._clampToViewport(); this._dice?.layout(); }, 60);
  }
  async _onSetTime() {
    if (!game.user.isGM) return;
    this._menuOpen = false; this.update();
    const { SetTimeDialog } = await import("./set-time-dialog.js");
    SetTimeDialog.show();
  }
  async _onOpenMission() {
    if (!game.user.isGM || !Features.on("timeHud.mission")) return;
    this._menuOpen = false; this.update();
    const { MissionDialog } = await import("./mission-dialog.js");
    MissionDialog.show();
  }
  async _onOpenCalendar() {
    if (!Features.on("timeHud.calendar")) return;
    this._menuOpen = false; this.update();
    const { CalendarView } = await import("./calendar-view.js");
    CalendarView.show();
  }

  /* ---------------------- temporal distortion (glitch) ------------------- */

  async _onToggleGlitch() {
    if (!game.user.isGM) return;
    try { await game.settings.set(MODULE_ID, SETTINGS.hudGlitch, !this.glitched); } catch { /* ignore */ }
  }

  /**
   * Engage or lift the glitch on the live DOM. The real text stays in the DOM
   * (CSS renders it transparent) so nothing changes width; the scramble is an
   * ::after reading `data-glitch`, refreshed once a second, and the dial is
   * blurred into the static (its shape carries the time of day).
   */
  _applyGlitch() {
    if (!this.rendered) return;
    const on = this.glitched;
    const root = this.element.querySelector(".hud-root");
    const was = root?.classList.contains("glitched") ?? false;
    root?.classList.toggle("glitched", on);
    clearInterval(this._glitchT); this._glitchT = null;
    if (on) {
      this._wx?.pause(); this._wxHub?.pause();
      this._corrupt();
      this._glitchT = setInterval(() => { if (this.rendered) this._corrupt(); }, 1000);
    } else if (was) {
      this.element.querySelectorAll("[data-glitch]").forEach((el) => { delete el.dataset.glitch; });
      this._sig = null;
      this.update();
      this._paintWeather();
    }
  }

  /** Glyph pool: letters, digits and technical punctuation. */
  static GLITCH_GLYPHS = "ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#%&?!/\\=<>*+";

  _scramble(str) {
    const g = GlctHud.GLITCH_GLYPHS;
    let out = "";
    for (const ch of String(str ?? "")) out += " ·:/.".includes(ch) ? ch : g[(Math.random() * g.length) | 0];
    return out;
  }

  /** Every readout that names the when, the where or the weather. */
  static GLITCH_NODES = "[data-watch],[data-wd],[data-dy],[data-ord],[data-moshort],[data-season]," +
    "[data-lightname],[data-gmclock],[data-then],[data-wxlabel],[data-wxtemp]";

  _corrupt() {
    this.element.querySelectorAll(GlctHud.GLITCH_NODES)
      .forEach((el) => { el.dataset.glitch = this._scramble(el.textContent); });
  }
}
