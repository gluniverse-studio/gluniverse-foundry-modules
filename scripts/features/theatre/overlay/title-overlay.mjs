/**
 * Theatre — the full-screen half of a cue: film black, the letterbox bars,
 * scrims, the title and the corner tag.
 *
 * PURE DOM: no `game`, `canvas`, `foundry`, `ui` or `Hooks`. The preview page
 * (tools/theatre-preview.mjs) drives this exact file, so anything that reads the
 * world here would have to be reimplemented there.
 *
 * A transition is two halves (../timeline.mjs): `playOut` covers the screen
 * (black rises, bars close), `playIn` uncovers it (black lifts, bars open) and
 * plays the title. Stills and Limbo, the other covers, are the cover layer's
 * (cover.mjs), which sits under the interface; this layer sits over it.
 *
 * Timing. Every beat BETWEEN renderers comes from the scaled half the caller
 * passes. What happens INSIDE a beat (the rules opening half a second into the
 * title, one letter after another) is `BEATS` below, the one place those
 * offsets are written, multiplied by the same motion scale (`opts.scale`).
 *
 * WAAPI fill rule. The first animation of a property on an element fills
 * "both"; every later one on the same element and property fills "forwards".
 * A later animation's BACKWARD fill would otherwise hold its own `from` from
 * t = 0 and override the earlier one for its whole delay.
 *
 * Every animation's clock is the half's: it is created with `delay` = the
 * beat's time from the half's start and its `currentTime` set so t = 0 is
 * `startAt` (performance.now() based). A client that is a little late simply
 * joins mid-flight; `settle` jumps to the end state with nothing animated.
 *
 * Stacking. At rest the layer sits under Foundry's UI (the corner tag must not
 * cover the controls). While a cue plays it is LIVE (`.glth-overlay--live`):
 * raised over the UI columns, the chat sidebar and windows, so the dip, the
 * bars and the title fill the whole screen. It drops back when the in-half's
 * last beat ends. The layer never takes the pointer either way.
 */

import { FACES, DEFAULT_FACE, TIMING } from "../constants.mjs";
import { BARS_CLOSED, CREDIT_LETTER_STAGGER, inHalf, scaleHalf, segmentValue } from "../timeline.mjs";

export const OVERLAY_ID = "glth-overlay";
export const LIVE_CLASS = "glth-overlay--live";

/**
 * The letterbox bars are this fraction of the viewport tall at rest and are
 * scaled down to the value (transform only — no layout per frame). Closed, they
 * are BARS_CLOSED each, so they overlap in the middle.
 */
export const BAR_SPAN = 0.51;

/** How long the layer stays raised while it waits for a redraw between the halves (ms, real time). */
export const LIVE_WAIT = 20000;

/**
 * Intra-beat offsets and durations (ms at motion scale 1), relative to the
 * beat the half gives. The ONE place these numbers live.
 */
export const BEATS = Object.freeze({
  centre: Object.freeze({
    trackFrom: 1.1, blur: 8,                        // name: tracking (em) collapses over half.title.arrive
    ruleAt: 500, ruleDur: 1800,
    eyebrowAt: 900, eyebrowDur: 1000, eyebrowRise: 8,
    subAt: 1100, subDur: 1000, subRise: 8,
  }),
  chapter: Object.freeze({
    eyebrowAt: 0, eyebrowDur: 900, eyebrowSlide: 24,
    nameAt: 200, nameDur: 1300, nameSlide: 16,
    underlineAt: 900, underlineDur: 1000,
    subAt: 1000, subDur: 1500, subTrackExtra: 0.4,
  }),
  credits: Object.freeze({
    letterDur: 800, letterRise: 10, letterBlur: 4,  // stagger: CREDIT_LETTER_STAGGER (timeline.mjs)
    subGap: 200, subDur: 1000,
  }),
  wipe: Object.freeze({
    eyebrowAt: 0, eyebrowDur: 800,
    wordAt: 100, wordStagger: 170, wordDur: 1000,
    subAt: 600, subDur: 1100, subRise: 6,
  }),
  out: Object.freeze({ blur: 6 }),
  scrim: Object.freeze({ lead: 300, inDur: 900 }),
  tag: Object.freeze({ inDur: 900, outDur: 400, slide: 10 }),
  black: Object.freeze({ dur: 700 }),                // setBlack()
  clear: Object.freeze({ dur: 500 }),                // clearTitle()
  fitWidth: 0.88,                                    // a title never sets wider than this fraction of the viewport
});

/** Which scrim sits behind which title placement. */
const SCRIM_FOR = Object.freeze({ centre: "mid", cut: "mid", chapter: "low", credits: "low", wipe: "high" });
const TITLE_LAYOUT = Object.freeze({ centre: "centre", cut: "centre", chapter: "chapter", credits: "credits", wipe: "wipe" });

const now = () => performance.now();
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};
const em = (v) => `${v}em`;
const parseEm = (s) => { const n = parseFloat(s); return Number.isFinite(n) ? n : 0; };

/** Resolve a FACES entry from an entry or a key. */
export function resolveFace(face) {
  if (face && typeof face === "object" && face.family) return face;
  return FACES[face] ?? FACES[DEFAULT_FACE];
}

/** Apply a face (or a secondary) to an element's inline style. */
export function setVoice(node, v) {
  node.style.fontFamily = v.family;
  node.style.fontWeight = String(v.weight);
  node.style.fontStretch = v.stretch ?? "100%";
  node.style.fontStyle = v.style ?? "normal";
  node.style.letterSpacing = v.track ?? "0";
  node.style.textTransform = v.upper ? "uppercase" : "none";
}

/** The end value of a segment list (or `fallback` when it has none). */
const endOf = (segs, fallback) => (segs?.length ? segs[segs.length - 1].to : fallback);

export class TitleOverlay {
  /**
   * @param {object} [o]
   * @param {HTMLElement} [o.root=document.body]  Where #glth-overlay is mounted.
   * @param {number} [o.zIndex]  Overrides the stylesheet's z-index.
   */
  constructor({ root = null, zIndex = null } = {}) {
    this.root = root;
    this.zIndex = zIndex;
    this.node = null;
    /** @type {{anim: Animation, el: Element, props: string[], cue: boolean, startAt: number}[]} */
    this._anims = [];
    /** el → Set of properties already animated in this cue (the fill rule). */
    this._seen = new WeakMap();
    this._k = 1;                 // motion scale of the last half
    this._black = 0;             // resting black
    this._tagText = null;
    this._last = null;           // last half played, for seek()
    this._frozen = false;
    this._liveTimer = null;
    this._liveUntil = 0;         // performance.now() the layer drops back under the UI
    this._onVisibility = () => { if (document.visibilityState === "visible") this._resync(); };
  }

  /* ── lifecycle ─────────────────────────────────────────────────────── */

  mount() {
    if (this.node?.isConnected) return this.node;
    const host = this.root ?? document.body;
    document.getElementById(OVERLAY_ID)?.remove();
    const n = el("div", "glth-overlay gl-type");
    n.id = OVERLAY_ID;
    n.setAttribute("aria-hidden", "true");
    if (Number.isFinite(this.zIndex)) n.style.zIndex = String(this.zIndex);
    this.$ = {
      scrims: { mid: el("div", "glth-scrim glth-scrim--mid"), low: el("div", "glth-scrim glth-scrim--low"), high: el("div", "glth-scrim glth-scrim--high") },
      tag: el("div", "glth-tag"),
      black: el("div", "glth-black"),
      barTop: el("div", "glth-bar glth-bar--top"),
      barBottom: el("div", "glth-bar glth-bar--bottom"),
      title: el("div", "glth-title"),
    };
    for (const b of [this.$.barTop, this.$.barBottom]) {
      b.style.height = `${BAR_SPAN * 100}%`;
      b.style.transform = "scaleY(0)";
    }
    n.append(...Object.values(this.$.scrims), this.$.tag, this.$.black, this.$.barTop, this.$.barBottom, this.$.title);
    host.append(n);
    this.node = n;
    document.addEventListener("visibilitychange", this._onVisibility);
    this._applyRest();
    return n;
  }

  unmount() {
    document.removeEventListener("visibilitychange", this._onVisibility);
    this._live(false);
    this._cancel(() => true, false);
    this.node?.remove();
    this.node = null;
    this.$ = null;
    this._black = 0;
  }

  /* ── the two halves ────────────────────────────────────────────────── */

  /**
   * Cover the screen: black rises, the bars close (a still or Limbo is the
   * cover layer's). The layer is raised over the UI until the in-half ends.
   * @param {object} out  a scaled out-half (timeline.mjs outHalf + scaleHalf)
   * @param {{ startAt?: number, scale?: number }} [o]
   */
  playOut(out, { startAt = now(), scale = 1 } = {}) {
    if (!this.node) this.mount();
    this._k = scale;
    this._last = { kind: "out", args: [out, { scale }] };
    this._frozen = false;
    this._cancel(() => true, true);
    this._seen = new WeakMap();
    this._clearTitleDom();
    const clock = { startAt };
    this._hideTag(clock);
    this._live(true, clock, Math.max(out.total, LIVE_WAIT));
    this._playSegs(this.$.black, out.black, clock, "opacity");
    this._playBars(out.bars, out.bars, clock);
    this._black = endOf(out.black, this._black);
  }

  /**
   * Uncover the screen and play the title (or, into Limbo, nothing over it:
   * the line is the cover layer's).
   * @param {object} inn  a scaled in-half (timeline.mjs inHalf + scaleHalf)
   * @param {object} cue
   * @param {string} [cue.style]
   * @param {{eyebrow?:string,title?:string,subtitle?:string}} [cue.title]
   * @param {object|string} [cue.face]  FACES entry (or key)
   * @param {string|null} [cue.tag]     corner tag text once the title has gone; null hides it
   * @param {{ startAt?: number, scale?: number }} [o]
   */
  playIn(inn, cue = {}, { startAt = now(), scale = 1 } = {}) {
    if (!this.node) this.mount();
    this._k = scale;
    this._last = { kind: "in", args: [inn, cue, { scale }] };
    this._frozen = false;
    // The out-half's own animations are done (or are superseded): keep what they show, start from there.
    this._cancel(() => true, true);
    this._seen = new WeakMap();
    this._clearTitleDom();
    this._tagText = cue.tag ?? null;
    const clock = { startAt };
    this._live(true, clock, inn.total);
    const black = inn.black.length ? inn.black : (this._opacity(this.$.black) > 0 ? [{ at: 0, dur: BEATS.black.dur * scale, from: 1, to: 0 }] : []);
    this._playSegs(this.$.black, black, clock, "opacity");
    this._black = endOf(black, 0);
    const bottom = inn.creditsBars
      ? inn.bars.map((g) => ({ ...g, from: g.from === inn.creditsBars.top ? inn.creditsBars.bottom : g.from, to: g.to === inn.creditsBars.top ? inn.creditsBars.bottom : g.to }))
      : inn.bars;
    if (inn.bars.length) this._playBars(inn.bars, bottom, clock);
    else this._closeBarsIfOpen(clock);
    const face = resolveFace(cue.face);
    if (inn.title && this._hasText(cue.title)) this._playTitle(cue.style ?? inn.style ?? "centre", cue.title, face, inn.title, clock, scale, 0);
    this._showTag(inn.total + TIMING.tagDelay * scale, clock, scale);
  }

  /**
   * Re-announce the title of the Shot on air: the title beats alone, pulled
   * forward so the scrim leads by its usual margin. A dip or bars still running
   * keep running.
   */
  playTitle(cue = {}, { startAt = now(), scale = 1, hold = TIMING.hold } = {}) {
    if (!this.node) this.mount();
    if (!this._hasText(cue.title)) return;
    const style = cue.style ?? "centre";
    const beat = scaleHalf(inHalf(style, { hold, letters: (cue.title?.title ?? "").length }), scale).title;
    if (!beat) return;
    this._k = scale;
    this._last = { kind: "title", args: [cue, { scale, hold }] };
    this._frozen = false;
    const layers = [this.$.title, this.$.tag, ...Object.values(this.$.scrims)];
    this._cancel((a) => layers.some((n) => n === a.el || n.contains(a.el)), true);
    this._clearTitleDom();
    this._tagText = cue.tag ?? this._tagText;
    const clock = { startAt };
    const shift = BEATS.scrim.lead * scale - beat.at;
    this._live(true, clock, beat.outAt + beat.outDur + shift, { extend: true });
    this._hideTag(clock);
    this._playTitle(style, cue.title, resolveFace(cue.face), beat, clock, scale, shift);
    this._showTag(beat.outAt + beat.outDur + shift + TIMING.tagDelay * scale, clock, scale);
  }

  /** The end state of a scene at rest, nothing animated: no black, no bars, the tag if any. */
  settle({ tag = null } = {}) {
    if (!this.node) this.mount();
    this._frozen = false;
    this._live(false);
    this._cancel(() => true, false);
    this._clearTitleDom();
    this._tagText = tag;
    this.$.black.style.opacity = "0";
    this._black = 0;
    for (const b of [this.$.barTop, this.$.barBottom]) b.style.transform = "scaleY(0)";
    this._showTag(0, { startAt: now() }, this._k, true);
  }

  /** Cut to black (on) or lift it (off). Used to hold the screen over a redraw. */
  setBlack(on, { animate = true } = {}) {
    if (!this.node) this.mount();
    const to = on ? 1 : 0;
    this._black = to;
    const b = this.$.black;
    const from = this._opacity(b);
    this._cancel((a) => a.el === b, true);
    if (on) this._hideTag({ startAt: now() });
    if (!animate) { b.style.opacity = String(to); return; }
    this._run(b, [{ opacity: from }, { opacity: to }],
      { duration: BEATS.black.dur * this._k, easing: this._ease(on ? "exit" : "ease") }, { cue: false });
  }

  /** Raise the layer (or drop it) without playing anything: a reveal that never comes must not leave it up. */
  release() { this._live(false); }

  /** Freeze every beat of the last half at `ms` after its start (inspection). Replays it first. */
  seek(ms) {
    if (!this._last) return;
    const { kind, args } = this._last;
    const last = args[args.length - 1];
    const opts = { ...last, startAt: now() };
    if (kind === "out") this.playOut(args[0], opts);
    else if (kind === "in") this.playIn(args[0], args[1], opts);
    else this.playTitle(args[0], opts);
    this._frozen = true;
    for (const { anim } of this._anims) { anim.pause(); anim.currentTime = Math.max(0, ms); }
  }

  /** Let a seeked half run on from where it was frozen. */
  resume() {
    this._frozen = false;
    for (const { anim } of this._anims) anim.play();
  }

  /**
   * Raise the layer over Foundry's UI until `until` ms after the clock's start,
   * or drop it now. A later call replaces the deadline, except with `extend` (a
   * re-announce), which only ever lengthens it. A frozen (seeked) half stays
   * raised until it runs out.
   */
  _live(on, clock = null, until = 0, { extend = false } = {}) {
    if (this._liveTimer !== null) { clearTimeout(this._liveTimer); this._liveTimer = null; }
    if (!this.node) return;
    let end = on ? (clock?.startAt ?? now()) + Math.max(0, until) : 0;
    if (extend) end = Math.max(end, this._liveUntil);
    this._liveUntil = end;
    const left = end - now();
    if (!(left > 0)) { this.node.classList.remove(LIVE_CLASS); return; }
    this.node.classList.add(LIVE_CLASS);
    const drop = () => {
      this._liveTimer = null;
      if (this._frozen) { this._liveTimer = setTimeout(drop, 250); return; }
      this.node?.classList.remove(LIVE_CLASS);
    };
    this._liveTimer = setTimeout(drop, left);
  }

  /* ── cue parts ─────────────────────────────────────────────────────── */

  _hasText(t) { return !!(t && (t.eyebrow || t.title || t.subtitle)); }

  _playSegs(node, segs, clock, prop) {
    const cur = this._opacity(node);
    (segs ?? []).forEach((g, i) => {
      const from = i === 0 ? cur : g.from;
      this._run(node, [{ [prop]: from }, { [prop]: g.to }],
        { delay: g.at, duration: Math.max(1, g.dur), easing: this._ease(g.to > from ? "exit" : "ease") }, clock);
    });
  }

  _playBars(top, bottom, clock) {
    for (const [bar, segs] of [[this.$.barTop, top], [this.$.barBottom, bottom]]) {
      const cur = this._barValue(bar);
      (segs ?? []).forEach((g, i) => {
        const from = i === 0 ? cur : g.from;
        this._run(bar, [{ transform: `scaleY(${from / BAR_SPAN})` }, { transform: `scaleY(${g.to / BAR_SPAN})` }],
          { delay: g.at, duration: Math.max(1, g.dur), easing: this._ease(g.to > from ? "sharp" : "ease") }, clock);
      });
    }
  }

  /** Bars left closed by a credits out-half open when the in-half is another style's. */
  _closeBarsIfOpen(clock) {
    for (const bar of [this.$.barTop, this.$.barBottom]) {
      const cur = this._barValue(bar);
      if (cur <= 0.001) continue;
      this._run(bar, [{ transform: `scaleY(${cur / BAR_SPAN})` }, { transform: "scaleY(0)" }],
        { duration: BEATS.black.dur * this._k, easing: this._ease("ease") }, clock);
    }
  }

  /**
   * @param {string} style   placement (centre/cut/chapter/credits/wipe)
   * @param {number} shift   ms added to every beat (re-announce pulls the title forward)
   */
  _playTitle(style, text, face, beat, clock, k, shift) {
    const layout = TITLE_LAYOUT[style] ?? "centre";
    const t = this.$.title;
    t.className = `glth-title glth-title--${layout}`;
    t.classList.toggle("glth-title--serif-secondary", !face.secondary.upper);
    const parts = this._buildTitle(layout, text, face);
    this._fit(parts.name, face);

    const at = beat.at + shift;
    const B = BEATS[layout] ?? BEATS.centre;
    const E = this._ease("ease"), SHARP = this._ease("sharp");
    const run = (n, frames, delay, dur, easing = E) => n && this._run(n, frames, { delay: at + delay * k, duration: Math.max(1, dur * k), easing }, clock);

    // Scrim leads the title and leaves with it.
    const scrim = this.$.scrims[SCRIM_FOR[style] ?? "mid"];
    this._run(scrim, [{ opacity: 0 }, { opacity: 1 }], { delay: at - BEATS.scrim.lead * k, duration: BEATS.scrim.inDur * k, easing: E }, clock);
    this._run(scrim, [{ opacity: 1 }, { opacity: 0 }], { delay: beat.outAt + shift, duration: beat.outDur, easing: this._ease("exit") }, clock);

    this._run(t, [{ opacity: 0 }, { opacity: 1 }], { delay: at, duration: 1, easing: "linear" }, clock);

    if (layout === "centre") {
      if (parts.name) this._run(parts.name, [
        { letterSpacing: em(B.trackFrom), opacity: 0, filter: `blur(${B.blur}px)` },
        { letterSpacing: face.track, opacity: 1, filter: "blur(0px)" },
      ], { delay: at, duration: Math.max(1, beat.arrive), easing: E }, clock);
      for (const r of parts.rules) run(r, [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], B.ruleAt, B.ruleDur);
      run(parts.eyebrow, [{ opacity: 0, transform: `translateY(${-B.eyebrowRise}px)` }, { opacity: 1, transform: "none" }], B.eyebrowAt, B.eyebrowDur);
      run(parts.sub, [{ opacity: 0, transform: `translateY(${B.subRise}px)` }, { opacity: 1, transform: "none" }], B.subAt, B.subDur);
    } else if (layout === "chapter") {
      run(parts.eyebrow, [{ opacity: 0, transform: `translateX(${-B.eyebrowSlide}px)` }, { opacity: 1, transform: "none" }], B.eyebrowAt, B.eyebrowDur);
      run(parts.name, [
        { clipPath: "inset(-20% 100% -20% 0)", transform: `translateX(${-B.nameSlide}px)` },
        { clipPath: "inset(-20% 0% -20% 0)", transform: "none" },
      ], B.nameAt, B.nameDur, SHARP);
      run(parts.underline, [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], B.underlineAt, B.underlineDur);
      const track = parseEm(face.secondary.track);
      run(parts.sub, [{ opacity: 0, letterSpacing: em(track + B.subTrackExtra) }, { opacity: 1, letterSpacing: face.secondary.track }], B.subAt, B.subDur);
    } else if (layout === "credits") {
      const letters = parts.pieces;
      letters.forEach((c, i) => run(c, [
        { opacity: 0, transform: `translateY(${B.letterRise}px)`, filter: `blur(${B.letterBlur}px)` },
        { opacity: 1, transform: "none", filter: "blur(0px)" },
      ], i * CREDIT_LETTER_STAGGER, B.letterDur));
      run(parts.sub, [{ opacity: 0 }, { opacity: 1 }], letters.length * CREDIT_LETTER_STAGGER + B.subGap, B.subDur);
    } else if (layout === "wipe") {
      run(parts.eyebrow, [{ opacity: 0 }, { opacity: 1 }], B.eyebrowAt, B.eyebrowDur);
      parts.pieces.forEach((w, i) => run(w, [{ transform: "translateY(105%)" }, { transform: "none" }], B.wordAt + i * B.wordStagger, B.wordDur));
      run(parts.sub, [{ opacity: 0, transform: `translateY(${B.subRise}px)` }, { opacity: 1, transform: "none" }], B.subAt, B.subDur);
    }

    this._run(t, [{ opacity: 1, filter: "blur(0px)" }, { opacity: 0, filter: `blur(${BEATS.out.blur}px)` }],
      { delay: beat.outAt + shift, duration: Math.max(1, beat.outDur), easing: this._ease("exit") }, clock);
  }

  _buildTitle(layout, text, face) {
    const t = this.$.title;
    t.replaceChildren();
    const parts = { name: null, eyebrow: null, sub: null, rules: [], underline: null, pieces: [] };
    if (text.eyebrow && layout !== "credits") {
      parts.eyebrow = el("div", "glth-title__eyebrow", text.eyebrow);
      setVoice(parts.eyebrow, face.secondary);
    }
    if (text.title) {
      parts.name = el("div", "glth-title__name");
      setVoice(parts.name, face);
      if (layout === "credits") {
        for (const ch of [...text.title]) {
          const p = el("span", "glth-title__piece", ch === " " ? "\u00a0" : ch);
          parts.pieces.push(p);
          parts.name.append(p);
        }
      } else if (layout === "wipe") {
        text.title.split(/\s+/).filter(Boolean).forEach((w, i) => {
          if (i) parts.name.append(document.createTextNode(" "));
          const mask = el("span", "glth-title__mask");
          const word = el("span", "glth-title__piece", w);
          mask.append(word);
          parts.pieces.push(word);
          parts.name.append(mask);
        });
      } else parts.name.textContent = text.title;
    }
    if (text.subtitle) {
      parts.sub = el("div", "glth-title__sub", text.subtitle);
      setVoice(parts.sub, face.secondary);
    }
    if (layout === "centre") {
      parts.rules = [el("div", "glth-title__rule"), el("div", "glth-title__rule")];
      t.append(...[parts.eyebrow, parts.rules[0], parts.name, parts.rules[1], parts.sub].filter(Boolean));
    } else if (layout === "chapter") {
      if (parts.name) parts.underline = el("div", "glth-title__underline");
      t.append(...[parts.eyebrow, parts.name, parts.underline, parts.sub].filter(Boolean));
    } else {
      t.append(...[parts.eyebrow, parts.name, parts.sub].filter(Boolean));
    }
    return parts;
  }

  /** Shrink a title that would set wider than BEATS.fitWidth of the screen (measured at its resting tracking). */
  _fit(name, face) {
    if (!name) return;
    name.style.fontSize = "";
    const max = Math.max(1, this.node.clientWidth || window.innerWidth) * BEATS.fitWidth;
    name.style.letterSpacing = face.track;
    const w = name.scrollWidth;
    if (w > max && w > 0) {
      const px = parseFloat(getComputedStyle(name).fontSize) || 0;
      if (px) name.style.fontSize = `${Math.floor(px * (max / w))}px`;
    }
  }

  _hideTag(clock) {
    const tag = this.$.tag;
    const from = this._opacity(tag);
    this._cancel((a) => a.el === tag, true);
    if (from > 0) this._run(tag, [{ opacity: from }, { opacity: 0 }], { duration: BEATS.tag.outDur * this._k, easing: this._ease("exit"), fill: "forwards" }, clock);
    else tag.style.opacity = "0";
  }

  _showTag(at, clock, k, instant = false) {
    const tag = this.$.tag;
    if (!this._tagText) { tag.textContent = ""; tag.style.opacity = "0"; return; }
    tag.textContent = this._tagText;
    if (instant) { this._cancel((a) => a.el === tag, false); tag.style.opacity = "1"; tag.style.transform = "none"; return; }
    this._run(tag, [{ opacity: 0, transform: `translateX(${-BEATS.tag.slide}px)` }, { opacity: 1, transform: "none" }],
      { delay: at, duration: BEATS.tag.inDur * k, easing: this._ease("ease"), fill: "forwards" }, clock);
  }

  /** Static state, used on mount. */
  _applyRest() {
    this.$.black.style.opacity = String(this._black);
    for (const s of Object.values(this.$.scrims)) s.style.opacity = "0";
    this.$.tag.style.opacity = "0";
    this.$.title.style.opacity = "0";
  }

  _clearTitleDom() {
    this.$.title.replaceChildren();
    // The title node outlives its cue, and a cancelled cue COMMITS its values
    // inline — the exit's blur among them. Nothing in the next cue animates the
    // node's filter, so a committed blur would soften every title after the first.
    this.$.title.style.cssText = "";
    this.$.title.style.opacity = "0";
    this.$.title.className = "glth-title";
    for (const s of Object.values(this.$.scrims)) s.style.opacity = "0";
  }

  /* ── animation plumbing ────────────────────────────────────────────── */

  /**
   * One animation on the half's clock. `fill` follows the rule in the header
   * unless the caller pins it.
   * @param {object|{startAt:number}} clock  half clock, or { cue:false } for a free-standing animation that starts now
   */
  _run(node, frames, options, clock) {
    const props = [...new Set(frames.flatMap((f) => Object.keys(f)).filter((p) => p !== "offset" && p !== "easing"))];
    let seen = this._seen.get(node);
    if (!seen) this._seen.set(node, (seen = new Set()));
    const fill = options.fill ?? (props.some((p) => seen.has(p)) ? "forwards" : "both");
    props.forEach((p) => seen.add(p));
    const anim = node.animate(frames, { fill, ...options, delay: options.delay ?? 0 });
    // Anchor to the half on performance.now(), never via document.timeline: a
    // hidden tab's timeline is stale (it only advances on rendered frames), so
    // `startTime = timeline + offset` jumps a backgrounded player's cue ahead by
    // however long the tab has been hidden. `_resync` re-anchors on return.
    const startAt = clock?.startAt;
    if (Number.isFinite(startAt)) anim.currentTime = now() - startAt;
    if (this._frozen) anim.pause();
    const entry = { anim, el: node, props, cue: clock?.cue !== false, startAt: Number.isFinite(startAt) ? startAt : now() };
    this._anims.push(entry);
    anim.finished?.then(() => this._release(entry), () => { /* cancelled */ });
    return anim;
  }

  /**
   * A finished animation keeps filling its end value, and an element with a
   * live animation keeps its compositor layer: left alone, every cue would hold
   * a full-screen scrim, both bars and each title piece on the GPU until the
   * next one. So a finished animation writes its end value inline and goes,
   * once EVERY animation on its element has finished, committed in creation
   * order (the topmost value wins, as in `_cancel`).
   */
  _release(entry) {
    if (this._frozen || !this._anims.includes(entry)) return;
    const group = this._anims.filter((a) => a.el === entry.el);
    if (group.some((a) => a.anim.playState !== "finished")) return;
    if (entry.el.isConnected) {
      for (const a of group) {
        try { a.anim.commitStyles(); } catch { /* not rendered */ }
      }
    }
    for (const a of group) a.anim.cancel();
    this._anims = this._anims.filter((a) => a.el !== entry.el);
  }

  /**
   * Cancel animations matching `pred`. With `commit`, the element keeps the
   * value it was showing (so the next half starts from where this one left it).
   */
  _cancel(pred, commit) {
    const keep = [];
    const hit = [];
    for (const a of this._anims) (pred(a) ? hit : keep).push(a);
    if (commit) {
      for (const a of hit) {
        if (!a.el.isConnected) continue;
        try { a.anim.commitStyles(); } catch { /* not rendered */ }
      }
    }
    for (const a of hit) a.anim.cancel();
    this._anims = keep;
    for (const a of hit) this._seen.get(a.el)?.clear();
  }

  /** Put every running animation back on its half's clock (after the tab was hidden). */
  _resync() {
    if (this._frozen) return;
    const t = now();
    for (const a of this._anims) {
      try { a.anim.currentTime = t - a.startAt; } catch { /* cancelled */ }
    }
  }

  _opacity(node) {
    const v = parseFloat(getComputedStyle(node).opacity);
    return Number.isFinite(v) ? v : 0;
  }

  _barValue(bar) {
    try {
      const m = new DOMMatrixReadOnly(getComputedStyle(bar).transform);
      return Math.max(0, m.d) * BAR_SPAN;
    } catch { return 0; }
  }

  /** An easing token from gl-tokens.css, read live (so a retheme reaches it). */
  _ease(kind) {
    const name = { ease: "--gl-ease", exit: "--gl-exit", sharp: "--gl-ease-sharp", inout: "--gl-ease-inout" }[kind] ?? "--gl-ease";
    const v = getComputedStyle(this.node ?? document.documentElement).getPropertyValue(name).trim();
    return v || (kind === "exit" ? "ease-in" : "ease-out");
  }
}

/** Value of a segment list at `ms` — re-exported so callers inspecting the overlay need one import. */
export { segmentValue, BARS_CLOSED };
