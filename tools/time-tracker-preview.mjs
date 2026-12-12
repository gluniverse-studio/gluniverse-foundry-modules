/**
 * tools/time-tracker-preview.mjs — write a live preview of the time HUD.
 *
 * The page runs the SHIPPED `GlctHud` (apps/hud.js), its Handlebars template
 * and the shipped stylesheets, inside small Foundry stand-ins: an ApplicationV2
 * that renders a part and wires `data-action`, a settings store, a calendar
 * built from the shipped Ourolyn preset, and the shipped weather library. Nothing drawn on the page is a lookalike.
 *
 *   node tools/time-tracker-preview.mjs [--out=.preview/time.html] [--old]
 *   node tools/preview-server.mjs 8971      # then open /.preview/time.html
 *
 * SERVE it: a file:// page does not execute its module script.
 *
 *   ?wx=storm        the weather kind on the bar (any kind in weather/presets.js; "none" hides it)
 *   &collapsed=1     the clock alone (the dial as a disc)
 *   &gm=0            a player's view (no controls, no time, no odds)
 *   &h=13.5          hour of the day (Watches: Dawn 4–8, Morning 8–12,
 *                    Afternoon 12–16, Dusk 16–20, Night 20–24, Midnight 0–4)
 *   &face=hourly     the Tension Clock's Active Clock: the Hour Clock (the Day Clock by default: its fill is the time of day)
 *   &n=4             dice seated on the Hour Clock (6: a Full Clock, waiting for its Clearing;
 *                    with the Day Clock, &n=6 is a Full Day Clock)
 *   &scenehost=high  the viewed scene's own Hostility (none: it shows the world's, &host=)
 *   &stream=1        this GM login is the stream's capture login (it sees a player's HUD)
 *   &locked=1        a combat is running: the clock dims and locks
 *   &tension=0       the clock switched off (the dial is the day alone)
 *   &dial=0          with &tension=0: the time HUD's dial switched off (the bar alone)
 *   &play=seat       play a beat through the real playback, on the 3D Tension
 *                    Dice the HUD loads: seat (Time Passes), sixth (the heavy seat
 *                    that makes a Full Clock), risky, single (Risky on an empty
 *                    clock), clearing (the GM's Roll the Clearing on a Full
 *                    Clock), takeback, letgo, severity (a Complication's 2d6:
 *                    &faces=3,5 &host=low|normal|high &dangerous=1 &draw=0),
 *                    clock (the Active Clock changes face, from &face to the other);
 *                    &ones=1 forces a 1; &delay=2500 waits for the dice to load
 *                    (earlier, the 2D dice play it)
 *   &pending=gm      a Complication waits for its Severity: gm, or player
 *                    (&roller=p1 the player asked; with &gm=0 that player sees the press)
 *   &nogl=1          no WebGL context can be had: the 2D dice and their beats
 *   &lose=4000       lose the dice's WebGL context this many ms in (it is rebuilt)
 *   &volume=0        this client's sound volume (0.6); plays are listed in
 *                    window.__sounds (the page has no audio engine)
 *   &motion=0        the motion scale on the HUD (--gl-motion-scale)
 *   &secret=1        the secret roll (the throw seen, the faces sealed)
 *   &mission=1       a mission countdown is live
 *   &pinned=0        the far-off "Always show on HUD" event loses its mark
 *   &pins=3          two more pinned events (the tabs stack)
 *   &impl=old        origin/main's code and styles (needs --old)
 *   &arch=frost       override the base archetype
 *   &recipe=omen      apply a weather layer preset
 *   &seek=11         freeze the weather loop at 11 s (headless stills)
 *   &glitch=1        the GM's temporal distortion is on
 *   &view=hud        what else to open beside the bar, each the shipped app:
 *                    weather (the Hex Flower window), calendar (with a day
 *                    selected), events, wxeditor, caledit, modcfg,
 *                    watchnames, cards (the weather chat cards)
 *
 * Templates are compiled with the real Handlebars (from a CDN, as the stream
 * preview does), so every app's template renders as Foundry would render it.
 *
 * `--old` extracts origin/main's scripts, styles, templates and lang into
 * .preview/old/ so the same page can show the before.
 */
import { writeFile, mkdir, rm } from "node:fs/promises";
import { execSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const outArg = process.argv.find((a) => a.startsWith("--out="));
const OUT = resolve(ROOT, outArg ? outArg.slice(6) : ".preview/time.html");

if (process.argv.includes("--old")) {
  const dest = resolve(ROOT, ".preview/old");
  await rm(dest, { recursive: true, force: true });
  await mkdir(dest, { recursive: true });
  execSync(`git archive origin/main scripts styles templates lang module.json assets/fonts | tar -x -C "${dest.replace(/\\/g, "/")}"`, { cwd: ROOT, stdio: "inherit", shell: "bash" });
}

const html = `<!doctype html>
<html><head><meta charset="utf-8"><title>Time HUD preview</title>
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css">
<script src="https://cdnjs.cloudflare.com/ajax/libs/handlebars.js/4.7.8/handlebars.min.js"></script>
<script>
  const BASE = new URLSearchParams(location.search).get("impl") === "old" ? "/.preview/old/" : "/";
  for (const s of ["gl-fonts", "gl-tokens", "gl-motion", "clocks-tracker-hud", "clocks-tracker-weather", "clocks-tracker-tension"])
    document.write('<link rel="stylesheet" href="' + BASE + 'styles/' + s + '.css">');
</script>
<style>
  html, body { margin: 0; height: 100%; overflow: hidden; background: #0b0d0c; }
  #map { position: fixed; inset: 0; background:
    linear-gradient(rgb(255 255 255 / 0.035) 1px, transparent 1px) 0 0 / 70px 70px,
    linear-gradient(90deg, rgb(255 255 255 / 0.035) 1px, transparent 1px) 0 0 / 70px 70px,
    radial-gradient(40% 50% at 30% 60%, #2a3324, transparent 70%),
    radial-gradient(35% 40% at 70% 35%, #3a3022, transparent 70%),
    radial-gradient(60% 60% at 50% 50%, #1c211b, #0b0d0c); }
  #err { position: fixed; left: 8px; bottom: 8px; color: #ff6b6b; font: 12px monospace; white-space: pre; z-index: 99; }
  #glct-hud { position: fixed; top: 14px; left: 50%; transform: translateX(-50%); z-index: 30; }
  /* A stand-in for Foundry's own window frame, so a framed app sits where it would. */
  .pv-stage { position: fixed; top: 220px; left: 0; right: 0; bottom: 0; display: flex; gap: 18px; justify-content: center; align-items: flex-start; flex-wrap: wrap; overflow: auto; padding: 0 18px 18px; z-index: 20; }
  .pv-stage > .application { position: relative !important; inset: auto !important; transform: none !important; }
  .application.pv-framed { display: flex; flex-direction: column; background: #0b0a13; color: #e7e6ef; border: 1px solid #302f3d; border-radius: 6px; box-shadow: 0 0 20px #000; font: 14px/1.4 "Signika", system-ui, sans-serif; }
  .application.pv-framed > .window-header { display: flex; align-items: center; gap: 8px; height: 36px; padding: 0 10px; border-bottom: 1px solid #302f3d; font-weight: 700; }
  .application.pv-framed > .window-header .window-title { flex: 1; margin: 0; font-size: 14px; }
  .application.pv-framed > .window-content { padding: 12px; overflow: auto; }
  .pv-chat { width: 300px; background: #0b0a13; border: 1px solid #302f3d; padding: 6px; display: flex; flex-direction: column; gap: 8px; }
  .pv-chat .chat-message { background: #1a1922; border: 1px solid #302f3d; border-radius: 5px; padding: 8px; color: #e7e6ef; font: 14px/1.4 system-ui, sans-serif; }
  .pv-chat .message-header { display: flex; justify-content: space-between; font-size: 12px; }
  .pv-chat .message-metadata { display: flex; }
</style></head>
<body><div id="map"></div><pre id="err" class="err"></pre>
<script type="module">
const q = new URLSearchParams(location.search);
const BASE = q.get("impl") === "old" ? "/.preview/old/" : "/";
const errEl = document.getElementById("err");
const report = (m) => { errEl.textContent += m + "\\n"; };
window.addEventListener("error", (e) => report(e.message || e));
window.addEventListener("unhandledrejection", (e) => report(e.reason?.stack || e.reason));

try {
  /* ---------------- i18n ---------------- */
  const labels = {};
  const manifest = await fetch(BASE + "module.json").then((r) => r.json());
  for (const lang of manifest.languages) Object.assign(labels, await fetch(BASE + lang.path).then((r) => r.json()));
  const localize = (k) => labels[k] ?? k;
  const format = (k, d = {}) => localize(k).replace(/{(\\w+)}/g, (_, n) => d[n] ?? "");

  /* ---------------- Handlebars: the real one, with Foundry's localize helper ---------------- */
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  Handlebars.registerHelper("localize", (k, opts) => Object.keys(opts?.hash ?? {}).length ? format(k, opts.hash) : localize(k));
  Handlebars.registerHelper("json", (v) => JSON.stringify(v, null, 2));
  const compile = (src) => Handlebars.compile(src);

  /* ---------------- Foundry stand-ins ---------------- */
  const values = new Map();
  const S = (k, v) => values.set(k, v);
  const hooks = new Map(); let hookId = 0;
  globalThis.Hooks = {
    on(n, fn) { const id = ++hookId; if (!hooks.has(n)) hooks.set(n, new Map()); hooks.get(n).set(id, fn); return id; },
    once(n, fn) { return this.on(n, fn); },
    off(n, id) { hooks.get(n)?.delete(id); },
    call(n, ...a) { for (const fn of hooks.get(n)?.values() ?? []) fn(...a); return true; },
    callAll(n, ...a) { return this.call(n, ...a); }
  };
  globalThis.ui = { notifications: { info() {}, warn: console.warn, error: console.error }, controls: null };
  globalThis.CONFIG = { time: {} };
  const deepClone = (o) => (o === undefined ? o : structuredClone(o));
  class ApplicationV2 {
    static DEFAULT_OPTIONS = {};
    static PARTS = {};
    constructor(options = {}) {
      const chain = [];
      for (let c = this.constructor; c && c !== Object; c = Object.getPrototypeOf(c)) chain.unshift(c.DEFAULT_OPTIONS ?? {});
      this.options = Object.assign({}, ...chain, options);
      this.options.actions = Object.assign({}, ...chain.map((o) => o.actions ?? {}));
      this.element = null; this.rendered = false;
    }
    async _prepareContext() { return {}; }
    async _onRender() {}
    async _onClose() {}
    async render() {
      const ctx = await this._prepareContext({});
      let out = "";
      for (const p of Object.values(this.constructor.PARTS)) {
        const path = p.template.replace("modules/" + manifest.id + "/", BASE);
        out += compile(await fetch(path).then((r) => r.text()))(ctx);
      }
      const framed = this.options.window?.frame !== false;
      if (!this.element) {
        const el = document.createElement(this.options.tag || "div");
        if (this.options.id) el.id = this.options.id;
        el.classList.add("application", ...(this.options.classes ?? []));
        if (framed) {
          el.classList.add("pv-framed");
          const w = this.options.position?.width;
          if (typeof w === "number") el.style.width = w + "px";
          const title = localize(this.options.window?.title ?? "");
          el.innerHTML = '<header class="window-header"><h1 class="window-title">' + esc(title) + '</h1><button type="button" class="header-control fa-solid fa-xmark"></button></header><section class="window-content"></section>';
        }
        el.addEventListener("click", (ev) => {
          const t = ev.target.closest("[data-action]");
          const fn = t && this.options.actions[t.dataset.action];
          if (fn) fn.call(this, ev, t);
        });
        (framed ? (document.querySelector(".pv-stage") ?? document.body) : document.body).append(el);
        this.element = el;
      }
      (framed ? this.element.querySelector(".window-content") : this.element).innerHTML = out;
      this.rendered = true;
      await this._onRender(ctx, {});
      return this;
    }
    async close() { await this._onClose({}); this.element?.remove(); this.element = null; this.rendered = false; }
    setPosition() {}
  }
  const DialogV2 = { confirm: async () => false, prompt: async () => null, wait: async () => null };
  globalThis.foundry = {
    utils: { deepClone, randomID: () => Math.random().toString(36).slice(2, 18), escapeHTML: esc, mergeObject: (a, b) => Object.assign(a, b) },
    applications: { api: { ApplicationV2, HandlebarsApplicationMixin: (B) => class extends B {}, DialogV2 }, instances: new Map() }
  };

  /* ---------------- a calendar from the shipped preset ---------------- */
  const { PRESETS, DEFAULT_PRESET } = await import(BASE + "scripts/features/clocks-tracker/calendar/presets.js");
  const cfg = PRESETS[DEFAULT_PRESET];
  const months = cfg.months.values, days = cfg.days.values, seasons = cfg.seasons?.values ?? [];
  const perYear = months.reduce((a, m) => a + (m.days ?? 0), 0);
  const calendar = {
    ...cfg,
    months: { values: months }, days: { ...cfg.days, values: days }, seasons: { values: seasons },
    timeToComponents(t) {
      const d = Math.floor(t / 86400), sod = t - d * 86400;
      const year = Math.floor(d / perYear) + (cfg.years?.yearZero ?? 0);
      let doy = ((d % perYear) + perYear) % perYear, month = 0;
      while (month < months.length - 1 && doy >= months[month].days) { doy -= months[month].days; month++; }
      const season = Math.max(0, seasons.findIndex((s) => {
        const a = s.monthStart, b = s.monthEnd, m = month + 1;
        return a <= b ? m >= a && m <= b : m >= a || m <= b;
      }));
      return { year, day: ((d % perYear) + perYear) % perYear, month, dayOfMonth: doy, dayOfWeek: (((cfg.years?.firstWeekday ?? 0) + d) % days.length + days.length) % days.length,
        hour: Math.floor(sod / 3600), minute: Math.floor((sod % 3600) / 60), second: sod % 60, season };
    },
    componentsToTime(c) { return ((c.year - (cfg.years?.yearZero ?? 0)) * perYear + (c.day ?? 0)) * 86400 + (c.hour ?? 0) * 3600 + (c.minute ?? 0) * 60 + (c.second ?? 0); }
  };
  const hour = Number(q.get("h") ?? 13.5);
  const time = {
    worldTime: (4711 * perYear + 96) * 86400 + Math.round(hour * 6) * 600,
    calendar,
    get components() { return calendar.timeToComponents(this.worldTime); },
    async advance(s) { await this.set(this.worldTime + s); },
    async set(t) { this.worldTime = t; syncWatch(); GlctHud.refreshState(); }
  };
  const isGM = q.get("gm") !== "0";
  // No WebGL at all: the dice report "unavailable" and the HUD's 2D dice play every beat.
  if (q.get("nogl") === "1") {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...a) { return /webgl/.test(type) ? null : real.call(this, type, ...a); };
  }
  // The page has no audio engine: what would have been played is listed instead.
  window.__sounds = [];
  globalThis.game = {
    audio: {
      locked: false, interface: {},
      async play(src, o = {}) { window.__sounds.push({ file: src.split("/").pop(), t: Math.round(performance.now()), volume: o.volume, delay: +(o.delay ?? 0).toFixed(3), offset: +(o.offset ?? 0).toFixed(3) }); return { stop() {} }; }
    },
    user: isGM ? { id: "u1", isGM, name: "GM" } : { id: "p1", isGM: false, name: "Ana" },
    users: Object.assign([{ id: "u1", isGM: true, active: true, name: "GM" }, { id: "p1", isGM: false, active: true, name: "Ana" }, { id: "p2", isGM: false, active: true, name: "Bram" }],
      { activeGM: { id: "u1" }, get(id) { return this.find((u) => u.id === id); } }),
    settings: {
      get(_id, k) { if (values.has(k)) return values.get(k); throw new Error("unset " + k); },
      async set(_id, k, v) { values.set(k, v); return v; },
      register() {}, registerMenu() {}
    },
    i18n: { localize, format, lang: "en" },
    time, combat: null, dice: null, modules: new Map(), system: { id: "pf2e" }
  };

  /* ---------------- the scene ---------------- */
  const { SETTINGS } = await import(BASE + "scripts/features/clocks-tracker/const.js");
  const { makeDefaultWeather, effectFromKind, KINDS } = await import(BASE + "scripts/features/clocks-tracker/weather/presets.js");
  S(SETTINGS.moduleConfig, q.get("dial") === "0" ? { "timeHud.dial": false } : {});
  S(SETTINGS.hudCollapsed, q.get("collapsed") === "1");
  S(SETTINGS.hudGlitch, q.get("glitch") === "1");
  // Events around today, so the badge, the calendar bands and the detail panel all have rows.
  const now = time.components, mo = now.month, td = now.dayOfMonth + 1;
  S(SETTINGS.events, [
    { id: "e1", name: "Harvest Moon", month: mo, day: td, scope: "day", visibleToPlayers: true, notePublic: "The whole valley lights its lanterns." },
    { id: "e2", name: "Caravan to Ourolyn", month: mo, day: Math.max(1, td - 1), endMonth: mo, endDay: td + 3, scope: "range", visibleToPlayers: true, pinned: true },
    { id: "e3", name: "The Duke's Tithe", month: mo, day: td + 5, scope: "day", visibleToPlayers: false, notePrivate: "The tithe is short by a third." },
    { id: "e4", name: "Month of Ash", month: mo, scope: "month", visibleToPlayers: true },
    // A far-off event the GM marked "Always show on HUD": it keeps a tab beside
    // three events today and a nearer one (&pinned=0 drops the mark).
    { id: "e5", name: "Festival of Embers", month: (mo + 2) % months.length, day: 1, scope: "day", visibleToPlayers: true, pinned: q.get("pinned") !== "0" },
    // &pins=3: two more pinned events, to see the tabs stack
    ...(q.get("pins") === "3" ? [
      { id: "e6", name: "The Long Night", month: (mo + 3) % months.length, day: 1, scope: "day", visibleToPlayers: true, pinned: true },
      { id: "e7", name: "Council at Vael", month: (mo + 4) % months.length, day: 1, scope: "day", visibleToPlayers: true, pinned: true }
    ] : [])
  ]);
  S(SETTINGS.mission, q.get("mission") === "1" ? { active: true, target: time.worldTime + 600 * 22, label: "Reach the pass", kind: "deadline" } : { active: false });
  const kind = q.get("wx") ?? "storm";
  S(SETTINGS.weatherEnabled, kind !== "none");
  if (kind !== "none") {
    const w = makeDefaultWeather();
    const region = w.regions[w.activeRegion];
    const k = Object.hasOwn(KINDS, kind) ? kind : "storm";
    const effect = effectFromKind(k);
    if (q.has("arch")) effect.archetype = q.get("arch");
    if (q.has("recipe")) {
      const { RECIPES } = await import("/scripts/features/clocks-tracker/weather/fx/recipes.mjs");
      if (Object.hasOwn(RECIPES, q.get("recipe"))) effect.layers = RECIPES[q.get("recipe")];
    }
    for (const s of Object.values(region.climate.seasons ?? {})) {
      const i = region.state.currentIndex;
      if (s?.hexes?.[i]) s.hexes[i] = { ...s.hexes[i], label: KINDS[k].label, icon: KINDS[k].icon, temperature: KINDS[k].temperature, effect: structuredClone(effect) };
    }
    S(SETTINGS.weather, w);
  }

  // The suite roster is not built here; answer the promoted sub-features the
  // way a world with weather switched on would.
  const { Suite } = await import(BASE + "scripts/core/registry.mjs");
  Suite.enabled = (id) => ({ "clocks-weather": kind !== "none", "clocks-trackers": false })[id] ?? true;

  // The viewed scene, with no flags (no per-scene hide, no default clock).
  const sceneFlags = new Map();
  if (q.has("scenehost")) sceneFlags.set("tension.hostility", q.get("scenehost"));
  globalThis.canvas = { scene: { id: "s1", getFlag: (_id, k) => sceneFlags.get(k),
    async setFlag(_id, k, v) { sceneFlags.set(k, v); }, async unsetFlag(_id, k) { sceneFlags.delete(k); } } };
  game.scenes = { active: canvas.scene };
  game.combats = [];

  // The Tension Clock, as the controller holds it on this client.
  const TM = await import(BASE + "scripts/features/clocks-tracker/tension/model.mjs");
  const { Tension } = await import(BASE + "scripts/features/clocks-tracker/tension/controller.mjs");
  window.Tension = Tension;
  Tension.running = q.get("tension") !== "0";
  const face = q.get("face") === "hourly" ? "hourly" : "daily";
  const play0 = q.get("play");
  const seatedN = play0 === "clearing" ? 6 : play0 === "sixth" ? 5 : Math.max(0, Math.min(6, Number(q.get("n") ?? (face === "hourly" ? 3 : 0))));
  let tst = TM.emptyState(time.worldTime, face);
  if (face === "hourly") tst = { ...tst, hourly: { faces: [4, 2, 6, 3, 5, 2].slice(0, seatedN), start: TM.stretchStart(time.worldTime - seatedN * 600) } };
  else if (seatedN === 6) tst = { ...tst, daily: { n: 6, faces: [4, 2, 6, 3, 5, 2], fullAt: time.worldTime - 600 } };
  if (q.has("pending")) tst = { ...tst, pending: TM.normalizePending({ id: "p-1", roll: "r-1", call: q.get("dangerous") === "1" ? "dangerous" : "risky", clock: face, mode: q.get("pending"), roller: q.get("roller") ?? "" }) };
  Tension.shown = tst; Tension.shownSeq = 0;
  Tension.locked = q.get("locked") === "1";
  S("tension.secretRoll", q.get("secret") === "1");
  S("tension.hostility", q.get("host") ?? "normal");
  if (q.get("stream") === "1") S("stream.streamUserId", game.user.id);
  S("tension.volume", q.has("volume") ? Number(q.get("volume")) : 0.6);
  if (q.has("motion")) document.body.style.setProperty("--gl-motion-scale", q.get("motion"));

  const { GlctHud } = await import(BASE + "scripts/features/clocks-tracker/apps/hud.js");
  // This harness opens the HUD directly, bypassing module.js onReady.
  const { TimeEngine } = await import(BASE + "scripts/features/clocks-tracker/engine.js");
  const { WeatherEffect } = await import(BASE + "scripts/features/clocks-tracker/weather/effects.js");
  const syncWatch = () => WeatherEffect.setWatch?.(TimeEngine.getState().watchIndex);
  syncWatch();
  window.GlctHud = GlctHud;
  await GlctHud.open();

  // A beat through the real playback (controller._enqueue → the HUD's 2D fallback).
  const play = q.get("play");
  if (play && Tension.running) {
    const ones = q.get("ones") === "1";
    const draw = () => (ones ? 1 : 3 + Math.floor(Math.random() * 4));
    const now = time.worldTime;
    let out;
    if (play === "takeback" || play === "letgo") {
      out = { state: play === "letgo" ? { ...tst, hourly: { faces: [], start: now } } : { ...tst, hourly: { faces: tst.hourly.faces.slice(0, -1), start: tst.hourly.start } },
        events: play === "letgo" ? [{ type: "cleared", clock: "hourly" }] : [{ type: "takeback", clock: "hourly", socket: tst.hourly.faces.length - 1 }] };
    } else if (play === "seat" || play === "sixth") {
      out = TM.advance(tst, { from: now, to: now + (face === "daily" ? TM.secondsToNextWatch(now) : 600) }, draw);
    } else if (play === "clearing") {
      // the GM's press on a Full Clock: a batch of its own (roll, settled, cleared)
      out = TM.clearing(tst, { now }, draw);
    } else if (play === "severity") {
      const faces = (q.get("faces") ?? "5,6").split(",").map(Number);
      const sev = TM.normalizeSeverityRoll({ id: "s-1", call: q.get("dangerous") === "1" ? "dangerous" : "risky", clock: face, by: q.get("by") ?? "", faces, hostility: q.get("host") ?? "normal",
        draw: q.get("draw") === "0" ? null : { table: "Wilderness complications", name: "A wolf pack has your scent", desc: "<p>Howls close in from the treeline. The pack circles the camp at dusk and tests the weakest watch.</p>" } });
      out = { state: tst, events: [{ type: "severity", sev }] };
    } else if (play === "clock") {
      const to = tst.active === "daily" ? "hourly" : "daily";
      out = { state: { ...tst, active: to }, events: [{ type: "clock", clock: to }] };
    } else {
      out = TM.risky(play === "single" ? { ...tst, active: "hourly", hourly: { faces: [], start: now } } : tst, { dangerous: q.get("dangerous") === "1", now }, draw);
    }
    Tension.shown = tst;
    const secret = q.get("secret") === "1";
    const events = out.events.map((e) => (e.roll && secret && !isGM ? { ...e, roll: TM.sealRoll(e.roll) } : e));
    setTimeout(() => Tension._enqueue({ seq: 1, events, state: { ...out.state, seq: 1 }, faces: null }), Number(q.get("delay") ?? 600));
  }
  if (q.has("lose")) setTimeout(() => {
    const c = document.querySelector(".gltn-dice-canvas");
    (c?.getContext("webgl2") ?? c?.getContext("webgl"))?.getExtension("WEBGL_lose_context")?.loseContext();
  }, Number(q.get("lose")));
  const seek = q.get("seek");
  if (seek != null) {
    const fx = await import(BASE + "scripts/features/clocks-tracker/weather/effects.js");
    fx.WeatherEffect.seek?.(Number(seek) || 0);
    const i = GlctHud.instance;
    for (const e of [i?._wx]) if ((e?._storm != null || e?.model?.look === "storm") && (e._rate ?? 1) >= 1) { e._strike(0.8); e._draw(); }
  }

  /* ---------------- the other surfaces, each the shipped app ---------------- */
  const view = q.get("view") ?? "hud";
  if (view !== "hud") {
    const stage = document.createElement("div");
    stage.className = "pv-stage";
    document.body.append(stage);
    const app = (f) => import(BASE + "scripts/features/clocks-tracker/apps/" + f);
    globalThis.ChatMessage = { implementation: { getSpeaker: () => ({}), create: async () => null } };
    if (view === "weather") {
      const { WeatherHud } = await app("weather-hud.js");
      await WeatherHud.open();
      const el = document.getElementById("glct-weather-hud");
      if (el) { el.style.position = "fixed"; el.style.left = "calc(50% - 144px)"; el.style.top = "220px"; }
    } else if (view === "calendar") {
      const { CalendarView } = await app("calendar-view.js");
      await CalendarView.show();
      const cell = document.querySelector('.glct-calendar .cal-cell[data-day="' + td + '"]');
      cell?.click();
    } else if (view === "events") {
      const { EventsEditor } = await app("events-editor.js");
      await EventsEditor.show();
    } else if (view === "wxeditor") {
      const { WeatherEditor } = await app("weather-editor.js");
      await WeatherEditor.show();
    } else if (view === "caledit") {
      const { CalendarEditor } = await app("calendar-editor.js");
      await CalendarEditor.show();
    } else if (view === "modcfg") {
      const { ModuleConfigEditor } = await app("module-config-editor.js");
      await ModuleConfigEditor.show();
    } else if (view === "watchnames") {
      const { WatchNamesEditor } = await app("watch-names-editor.js");
      await WatchNamesEditor.show();
    } else if (view === "cards") {
      const { WeatherEngine } = await import(BASE + "scripts/features/clocks-tracker/weather/engine.js");
      const w = game.settings.get("", SETTINGS.weather);
      const region = w?.regions?.[w.activeRegion];
      const season = region ? WeatherEngine.resolveSeason(region.climate, Object.keys(region.climate.seasons ?? {})[0]) : null;
      const at = region?.state?.currentIndex ?? 9;
      const hex = season?.hexes?.[at] ?? { label: "Storm", icon: "fa-solid fa-cloud-bolt", effect: effectFromKind("storm") };
      const ominous = { ...hex, label: "Blood Rain", description: "Red rain hisses where it lands.", effectNote: "Exposure: DC 18 Fortitude each hour.", effect: { ...hex.effect, ominous: true, tintGlow: "#ff4d5a" } };
      const cards = [
        WeatherEngine._cardHtml({ hex: { ...hex, description: hex.description ?? "Thunder rolls down the valley." }, index: at, seasonName: "Spring", meta: { from: 4, dir: "upperRight", roll: 7 } }),
        WeatherEngine._cardHtml({ hex: ominous, index: at, seasonName: "Spring", meta: {} })
      ];
      const log = document.createElement("div");
      log.className = "pv-chat";
      log.id = "chat-log";
      for (const c of cards) {
        const msg = document.createElement("div");
        msg.className = "chat-message glct-weather-msg";
        msg.innerHTML = '<header class="message-header"><span class="message-sender">GM</span><span class="message-metadata"><time>2m ago</time></span></header><div class="message-content">' + c + "</div>";
        log.append(msg);
      }
      stage.append(log);
    } else if (view === "tension-cards") {
      // the Tension Clock's chat cards as they take over their entries: a Complication, then its Severity
      const CC = await import(BASE + "scripts/features/clocks-tracker/tension/chat-card.mjs");
      const t = (k, d) => (d ? game.i18n.format(k, d) : game.i18n.localize(k));
      const sev = (o) => TM.normalizeSeverityRoll({ call: "risky", clock: "hourly", faces: [3, 4], hostility: "normal", ...o });
      const cards = [
        CC.chatCardHtml({ call: "risky", clock: "hourly", count: 3, faces: [1, 4, 6], complication: true }, t),
        CC.severityCardHtml(sev({ call: "dangerous", draw: { table: "Wilderness complications", name: "A wolf pack has your scent", desc: "<p>They circle the camp at dusk; the next rest is interrupted.</p>" } }), t),
        CC.severityCardHtml(sev({ faces: [6, 6] , draw: null }), t),
        CC.severityCardHtml({ ...sev({ faces: [2, 3], hostility: "high" }), gm: true, byName: "Ana" }, t)
      ];
      const log = document.createElement("div");
      log.className = "pv-chat";
      log.id = "chat-log";
      for (const c of cards) {
        const msg = document.createElement("div");
        msg.className = "chat-message gltn-msg";
        msg.innerHTML = '<header class="message-header"><span class="message-sender">Tension Clock</span><span class="message-metadata"><time>now</time></span></header><div class="message-content">' + c + "</div>";
        CC.hydrateCard(msg);
        log.append(msg);
      }
      stage.append(log);
    }
  }
  document.body.dataset.ready = "1";
} catch (e) { report(e.stack || e); }
</script></body></html>
`;

await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, html);
console.log("wrote " + OUT);
