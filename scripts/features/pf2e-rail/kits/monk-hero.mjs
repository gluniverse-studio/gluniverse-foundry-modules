/**
 * PF2e HUD — class kits, the monk's beats (DRAFT; RULES sections 11 and 12).
 *
 * At rest the kit is the HUD readout. When PF2e answers, the INSTRUMENT
 * ITSELF moves: a ghost of the gauge's own part, at its own size and in its
 * own place, re-forms over it, and a small qi effect (WebGL) breathes in the
 * part's light. No poster type, no slabs stamping words: the words are the
 * rail's own type at the rail's sizes. Scaled to the moment:
 *
 *   stance   the gauge's stance slab re-forms: qi motes are drawn into the
 *            sigil (the inhale), the sigil turns a sixth onto itself, the
 *            tone fills the slab on the cut under the new name, and a ring
 *            and a hairline along the gauge's top edge let the breath out
 *   strike   one Strike of a Flurry landed: its slot is fired up along the
 *            cut; a hit bursts into qi sparks at the tip, a miss whiffs past
 *            as a paper hairline
 *   flurry   both Strikes hit: the two slots fuse, the tone runs through the
 *            press on the cut, and a small "2 hits" tag hangs off it
 *   stun     Stunning Blows landed (the save failed): the chip opens into a
 *            card in the suite's card language (the eyebrow, the word, the
 *            line) while the qi ruptures out of the chip, then folds back
 *   resist   the save was made: a quiet tag on the chip, nothing else
 *
 * Built like the rail's light (light.mjs): one layer and one WebGL2 canvas
 * owned here, re-attached to the `.gph` root after every render (a render
 * replaces the rail's markup; these nodes survive the move and each beat is
 * sought back to where it stood, so a redraw neither cuts nor replays it).
 * The canvas is registered with `Surfaces`, shed through the rail's
 * `SHED_ORDER` ("burst"), claims motion only while it draws, and its
 * hairlines are device pixels. At rest the layer is empty and the canvas
 * clear. Pure DOM and core: no `game`, so the preview plays the shipped
 * beats; the caller hands the words in, already localised.
 */
import { Surfaces } from "../../../core/gl-surfaces.mjs";
import { Budget } from "../../../core/budget.mjs";
import { INK_SIGNAL, cssVar, hexToRgbFloat } from "../../../core/theme.mjs";
import { escapeHTML as esc } from "../../../core/util.mjs";
import { FEATURE_ID, SHED_ORDER } from "../const.mjs";
import { token, zoomOf } from "../drive.mjs";

/**
 * Each beat's length (a motion token, so the tier scales it) and its steps
 * as fractions of it. The stylesheet's keyframes are written at these
 * percentages; the kits check holds the two together.
 *
 *   stance  turn     the sigil lands its turn and the fill reaches the cut
 *                    (the inhale ends, the breath goes out)
 *           fade     the ghost hands over to the redrawn gauge
 *   strike  tip      the fired slot reaches its tip (the sparks)
 *   flurry  fuse     the slots have fused and the tone is through the press
 *           fade     the tag lets go
 *   stun    open     the card is open (the rupture)
 *           fold     it starts folding back into the chip
 *   resist  fade     the tag lets go
 */
export const HERO = Object.freeze({
  stance: Object.freeze({ length: "--gl-d-reveal", fallback: 620, turn: 0.42, fade: 0.82 }),
  strike: Object.freeze({ length: "--gl-d-swift", fallback: 340, tip: 0.45 }),
  flurry: Object.freeze({ length: "--gl-d-glide", fallback: 540, fuse: 0.36, fade: 0.8 }),
  stun: Object.freeze({ length: "--gl-d-splash", fallback: 720, open: 0.2, fold: 0.78 }),
  resist: Object.freeze({ length: "--gl-d-move", fallback: 420, fade: 0.7 }),
});
/** The qi effect per beat: its mode in the shader, its length as a token,
 *  and when it starts as a fraction of the beat. */
export const QI = Object.freeze({
  stance: Object.freeze({ mode: 0, length: "--gl-d-reveal", fallback: 620, at: 0 }),
  strike: Object.freeze({ mode: 1, length: "--gl-d-move", fallback: 420, at: HERO.strike.tip }),
  stun: Object.freeze({ mode: 2, length: "--gl-d-reveal", fallback: 620, at: HERO.stun.open }),
});
/** The piece of the gauge each beat stands on. */
export const HERO_ANCHOR = Object.freeze({ stance: ".is-sigil", strike: ".is-flurry .gph-kslots", flurry: ".is-flurry", stun: ".is-stun", resist: ".is-stun" });
/** Every beat the monk has, smallest first. */
export const HERO_BEATS = Object.freeze(["resist", "strike", "stance", "flurry", "stun"]);

/** A beat's markup. `w` carries the words, localised by the caller (and,
 *  for a strike, which one and whether it hit). Pure. */
export function heroMarkup(beat, w = {}) {
  const tag = (s) => (s ? `<em class="gph-kmhtag">${esc(s)}</em>` : "");
  if (beat === "strike") return `<div class="gph-kmhero is-strike" data-n="${w.n === 2 ? 2 : 1}" data-hit="${w.hit ? 1 : 0}"><i class="gph-kmhshot"></i></div>`;
  if (beat === "flurry") return `<div class="gph-kmhero is-flurry"><span class="gph-kmhslab"><i class="gph-kmhfill"></i><i class="gph-kmhfuse"></i><i class="gph-kmhfuse"></i></span>${tag(w.tag)}</div>`;
  if (beat === "resist") return `<div class="gph-kmhero is-resist">${tag(w.tag)}</div>`;
  if (beat === "stun") {
    return `<div class="gph-kmhero is-stun" data-crit="${w.crit ? 1 : 0}"><div class="gph-kmhcard"><i class="gph-kmhedge"></i>`
      + `<span class="gph-kmheye">${esc(w.eyebrow ?? "")}</span><b class="gph-kmhword">${esc(w.word ?? "")}</b>`
      + `${w.line ? `<span class="gph-kmhline">${esc(w.line)}</span>` : ""}</div><i class="gph-kmhring"></i></div>`;
  }
  return `<div class="gph-kmhero is-stance"><span class="gph-kmhslab"><i class="gph-kmhfill"></i><i class="gph-kmhsig"><span>${w.icon ?? ""}</span><span>${w.icon ?? ""}</span></i><b class="gph-kmhname">${esc(w.word ?? "")}</b></span><i class="gph-kmhrule"></i></div>`;
}

const MAX_DPR = 2;
/* the qi canvas, CSS px: centred on the part */
const BOX = 260;

const VERT = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

/* Qi, in device pixels about the centre, gone at uT = 1. Three modes:
   0 breath   motes spiral in to the centre (the inhale), then one hairline
              ring and a short glow let it out
   1 impact   a fan of short sparks out along uDir and a small ring
   2 rupture  the ring pinches in, then breaks outward in two rings with
              sparks and motes thrown out; uPow > 1 is a critical failure
   Tone light only, screened with a paper core; nothing at rest. */
const FRAG = `#version 300 es
precision highp float;
uniform float uDpr;
uniform float uT;
uniform float uMode;
uniform float uPow;
uniform vec2 uSize;
uniform vec2 uDir;
uniform vec3 uTone;
uniform vec3 uPaper;
out vec4 outColor;
float hash(float n) { return fract(sin(n * 91.345) * 47453.17); }
float hair(float d, float w) { return smoothstep(w + 1.0, w, abs(d)); }
float ease(float x) { return 1.0 - pow(1.0 - clamp(x, 0.0, 1.0), 3.0); }
void main() {
  vec2 p = (gl_FragCoord.xy - uSize * 0.5) / uDpr;
  float r = length(p);
  float a = atan(p.y, p.x);
  float tone = 0.0, paper = 0.0;
  if (uMode < 0.5) {
    float g = clamp(uT / 0.42, 0.0, 1.0);
    float o = clamp((uT - 0.42) / 0.58, 0.0, 1.0);
    for (int i = 0; i < 18; i++) {
      float fi = float(i);
      float ang = fi / 18.0 * 6.2831853 + hash(fi) * 0.5 + g * 1.4;
      float r0 = 58.0 + 34.0 * hash(fi + 3.0);
      float k = clamp(g * (1.0 + 0.5 * hash(fi + 9.0)), 0.0, 1.0);
      float rr = mix(r0, 4.0, k * k);
      vec2 c = vec2(cos(ang), sin(ang)) * rr;
      float d = length(p - c);
      float live = smoothstep(0.0, 0.15, g) * (1.0 - smoothstep(0.85, 1.0, k));
      tone += (smoothstep(2.6, 0.8, d) + smoothstep(7.0, 0.0, d) * 0.28) * live;
      vec2 tail = c * (1.0 + 0.22 * (1.0 - k));
      float seg = clamp(dot(p - c, tail - c) / max(dot(tail - c, tail - c), 0.001), 0.0, 1.0);
      tone += smoothstep(1.4, 0.3, length(p - mix(c, tail, seg))) * live * 0.6 * (1.0 - seg);
    }
    float R = mix(8.0, 58.0, ease(o));
    tone += hair(r - R, mix(0.6, 1.6, o)) * step(0.001, o) * (1.0 - o);
    paper += smoothstep(14.0, 0.0, r) * step(0.001, o) * (1.0 - smoothstep(0.0, 0.5, o)) * 0.8;
  } else if (uMode < 1.5) {
    float e = ease(uT), fade = 1.0 - uT;
    float base = atan(uDir.y, uDir.x);
    for (int i = 0; i < 9; i++) {
      float fi = float(i);
      float ang = base + (hash(fi) - 0.5) * 1.9;
      float da = abs(mod(a - ang + 3.14159265, 6.2831853) - 3.14159265);
      float head = mix(4.0, 32.0 + 26.0 * hash(fi + 5.0), e);
      float len = mix(4.0, 15.0, fade);
      float along = smoothstep(head - len, head, r) * step(r, head);
      float across = smoothstep(1.4 / max(r, 1.0), 0.0, da * 0.5);
      tone += along * across * fade;
    }
    tone += hair(r - mix(2.0, 22.0, e), mix(0.6, 1.2, uT)) * fade * 0.9;
    paper += smoothstep(9.0, 0.0, r) * (1.0 - smoothstep(0.0, 0.3, uT));
  } else {
    float pinch = clamp(uT / 0.18, 0.0, 1.0);
    float o = clamp((uT - 0.18) / 0.82, 0.0, 1.0), e = ease(o), fade = 1.0 - o;
    float R0 = mix(30.0, 9.0, pinch * pinch);
    tone += hair(r - R0, 0.8) * (1.0 - step(0.001, o)) * smoothstep(0.0, 0.3, pinch);
    float R1 = mix(9.0, 96.0 * uPow, e), R2 = mix(9.0, 62.0 * uPow, ease(o * 1.25));
    tone += hair(r - R1, mix(0.8, 2.6, o)) * fade * step(0.001, o);
    tone += hair(r - R2, 0.6) * fade * step(0.001, o) * 0.7;
    for (int i = 0; i < 14; i++) {
      float fi = float(i);
      float ang = fi / 14.0 * 6.2831853 + hash(fi) * 0.35;
      float da = abs(mod(a - ang + 3.14159265, 6.2831853) - 3.14159265);
      float head = mix(10.0, (70.0 + 40.0 * hash(fi + 7.0)) * uPow, e);
      float len = mix(6.0, 22.0, fade);
      float along = smoothstep(head - len, head, r) * step(r, head);
      float across = smoothstep(1.5 / max(r, 1.0), 0.0, da * 0.5);
      tone += along * across * fade * step(0.001, o);
    }
    paper += smoothstep(18.0, 0.0, r) * step(0.001, o) * (1.0 - smoothstep(0.0, 0.35, o));
  }
  tone = clamp(tone, 0.0, 1.0); paper = clamp(paper, 0.0, 1.0);
  vec3 col = mix(uTone * tone, uPaper, paper);
  outColor = vec4(col, clamp(max(tone, paper), 0.0, 1.0));
}`;

const UNIFORMS = ["uDpr", "uT", "uMode", "uPow", "uSize", "uDir", "uTone", "uPaper"];
const rgb = (el, name, fallback) => {
  const v = cssVar(name, "", el);
  return /^#[0-9a-f]{6}$/i.test(v) ? hexToRgbFloat(v) : hexToRgbFloat(fallback);
};
function loseContext(gl) { try { gl?.getExtension("WEBGL_lose_context")?.loseContext(); } catch { /* gone */ } }

export class MonkHero {
  constructor() {
    this.layer = null;
    this.canvas = null;
    this.gl = null; this.u = null;
    this.raf = 0; this.timer = 0; this.drawing = false;
    this.failed = false;
    this.ladder = Budget.ladder(FEATURE_ID, SHED_ORDER);
    this.surface = null;
  }

  /** Put the layer back on a freshly drawn `.gph` root. */
  attach(root) {
    if (!root) return;
    if (!this.layer) {
      const l = document.createElement("div");
      l.className = "gph-kmheroes";
      l.setAttribute("aria-hidden", "true");
      this.layer = l;
    }
    if (this.layer.parentNode === root) return;
    root.append(this.layer);
    /* a render replaced the rail's markup, and the layer went with it. Put
       back, its CSS animations would start again from 0 (the beat played
       twice), so each is sought back to where its beat stands. */
    const now = performance.now();
    for (const hero of this.layer.querySelectorAll(".gph-kmhero[data-t0]")) {
      const at = now - Number(hero.dataset.t0);
      for (const an of hero.getAnimations?.({ subtree: true }) ?? []) an.currentTime = at;
    }
  }

  canvasEl() {
    if (this.canvas || this.failed) return this.canvas;
    const c = document.createElement("canvas");
    c.className = "gph-kmhburst";
    this.canvas = c;
    this.surface = Surfaces.register({
      id: `${FEATURE_ID}.monkhero`,
      element: () => this.canvas,
      pause: () => { if (!this.canvas?.isConnected) this.stopQi(); },
      release: () => this.drop(),
      holds: () => false,
    });
    return c;
  }

  ensure() {
    if (this.gl) return true;
    const c = this.canvasEl();
    if (!c) return false;
    const gl = c.getContext("webgl2", { alpha: true, premultipliedAlpha: false, antialias: false });
    if (!gl) { this.failed = true; return false; }
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      console.warn("PF2e HUD | the monk's qi did not compile:", gl.getProgramInfoLog(p));
      loseContext(gl); this.failed = true; return false;
    }
    gl.useProgram(p);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(p, "aPos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.u = Object.fromEntries(UNIFORMS.map((n) => [n, gl.getUniformLocation(p, n)]));
    this.gl = gl;
    return true;
  }

  /**
   * Play `beat` on the gauge under `root`. `w` is the words (and, for a
   * strike, which one and whether it hit; for the stun, `crit`). Returns the
   * beat's length in ms, or 0 when there is nothing to play it on.
   */
  play(root, beat, w = {}) {
    if (!root || document.hidden || root.hasAttribute("data-folded")) return 0;
    this.attach(root);
    const gauge = root.querySelector("[data-kitbar]");
    let piece = gauge?.querySelector(HERO_ANCHOR[beat]) ?? gauge;
    if (!gauge || !this.layer || !piece) return 0;
    /* a strike stands on its own slot */
    if (beat === "strike") piece = piece.children[w.n === 2 ? 1 : 0] ?? piece;
    const z = zoomOf(root) || 1, rr = root.getBoundingClientRect(), gr = gauge.getBoundingClientRect(), pr = piece.getBoundingClientRect();
    const spec = HERO[beat] ?? HERO.stance, ms = token(root, spec.length, spec.fallback);
    const el = document.createElement("div");
    el.innerHTML = heroMarkup(beat, { ...w, icon: beat === "stance" ? piece.querySelector("svg")?.outerHTML ?? "" : "" });
    const hero = el.firstElementChild;
    const px = (v) => `${Math.round(v / z)}px`;
    hero.dataset.tone = gauge.dataset.tone ?? "";
    /* the part's own box: the ghost re-forms over it at its size */
    hero.style.setProperty("--gph-hx", px(pr.left - rr.left));
    hero.style.setProperty("--gph-hy", px(pr.top - rr.top));
    hero.style.setProperty("--gph-hw", px(pr.width));
    hero.style.setProperty("--gph-hh", px(pr.height));
    /* the rest of the gauge to its right edge, for the breath's hairline */
    hero.style.setProperty("--gph-hgw", px(gr.right - pr.left));
    hero.style.setProperty("--gph-hgy", px(gr.top - rr.top));
    /* a beat of the same kind replaces the one still playing */
    this.layer.querySelectorAll(`.gph-kmhero.is-${beat}`).forEach((x) => x.remove());
    hero.dataset.t0 = String(performance.now());
    this.layer.append(hero);
    setTimeout(() => hero.remove(), ms + 40);
    const qi = QI[beat];
    if (qi && !(beat === "strike" && !w.hit)) {
      /* the qi sits on the sigil, the tip of the fired slot, the chip */
      const cx = (pr.left + pr.width / 2 - rr.left) / z, cy = (pr.top + pr.height / 2 - rr.top) / z;
      const at = beat === "strike" ? { x: cx + 15, y: cy - 34 } : { x: cx, y: cy };
      this.qi(root, qi, at, ms * qi.at, { pow: beat === "stun" && w.crit ? 1.35 : 1 });
    }
    return ms;
  }

  /** The qi effect at `at` (CSS px in the root), from `delay` ms; none when
   *  shed or without WebGL2 (the stylesheet's own rings stand in). */
  qi(root, spec, at, delay, { pow = 1 } = {}) {
    if (!this.ladder.allows("burst")) return false;
    this.surface?.use();
    if (!this.ensure()) return false;
    const c = this.canvas, dpr = Math.min(MAX_DPR, globalThis.devicePixelRatio || 1);
    const W = Math.round(BOX * dpr);
    if (c.width !== W) { c.width = W; c.height = W; }
    Object.assign(c.style, { left: `${Math.round(at.x - BOX / 2)}px`, top: `${Math.round(at.y - BOX / 2)}px` });
    /* qi still running gives way to this one */
    this.stopQi();
    clearTimeout(this.timer);
    if (c.parentNode !== this.layer) this.layer.append(c);
    this.layer.classList.add("has-qi");
    const gl = this.gl, u = this.u, len = token(root, spec.length, spec.fallback);
    gl.viewport(0, 0, W, W);
    gl.uniform1f(u.uDpr, dpr);
    gl.uniform2f(u.uSize, W, W);
    gl.uniform1f(u.uMode, spec.mode);
    gl.uniform1f(u.uPow, pow);
    /* up the cut: 115°, as the slots lean */
    gl.uniform2f(u.uDir, Math.cos((65 * Math.PI) / 180), Math.sin((65 * Math.PI) / 180));
    const tone = root.querySelector("[data-kitbar]");
    gl.uniform3fv(u.uTone, rgb(tone, "--gph-kt", INK_SIGNAL.green));
    gl.uniform3fv(u.uPaper, rgb(root, "--gph-paper", INK_SIGNAL.paper));
    /* timers start it, frames draw it: a background tab never holds a beat */
    this.timer = setTimeout(() => {
      const t0 = performance.now();
      this.drawing = true;
      Budget.claimMotion(`${FEATURE_ID}.monkhero`, true);
      const frame = (now) => {
        const k = Math.min(1, (now - t0) / len);
        this.draw(k);
        if (k < 1) this.raf = requestAnimationFrame(frame); else this.stopQi();
      };
      this.raf = requestAnimationFrame(frame);
      setTimeout(() => this.stopQi(), len + 200);
    }, delay);
    return true;
  }

  draw(k) {
    const gl = this.gl;
    if (!gl) return;
    this.surface?.use();
    gl.uniform1f(this.u.uT, k);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  stopQi() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (this.drawing) {
      this.drawing = false;
      Budget.claimMotion(`${FEATURE_ID}.monkhero`, false);
      const gl = this.gl;
      if (gl) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
    }
    this.layer?.classList.remove("has-qi");
  }

  /** Free the context; the next beat rebuilds it on a fresh canvas. */
  drop() {
    this.stopQi();
    loseContext(this.gl);
    this.gl = null; this.u = null;
    this.canvas?.remove();
    this.canvas = null;
    this.surface?.dispose();
    this.surface = null;
  }

  dispose() {
    clearTimeout(this.timer);
    this.drop();
    this.layer?.remove();
    this.layer = null;
  }
}
