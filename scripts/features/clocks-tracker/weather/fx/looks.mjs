/**
 * Weather FX — the pure model. An effect spec (`{ archetype, kind, intensity,
 * tintParticle, tintGlow, drift }`, plus optional speed, scale, opacity and layers)
 * resolves to the shader programs and their inputs. Nothing here touches the DOM, WebGL or the world:
 * the check tool and the preview page import it under plain Node / a bare page.
 *
 * Archetypes stay the stored vocabulary (they are world data). A library kind
 * whose archetype is still its own may ask for a richer look than its archetype
 * (aurora draws curtains, a sandstorm drives grit, a meteor shower streaks) —
 * but only while the GM has not re-pointed that hex at a different archetype,
 * so a retargeted hex always draws what its archetype says.
 */

import { WEATHER_DRIFTS, WEATHER_TINTS } from "./defaults.mjs";

/** Saved vocabulary → shader. Variants in a family share a compiled
 *  program, with four numeric channels for its material switches. */
export const ARCHETYPE_LOOK = Object.freeze({
  clear: { look: "clear" },
  streaks: { look: "rain" },
  drips: { look: "drips" },
  flashes: { look: "storm" },
  flakes: { look: "snow" },
  dust: { look: "dust" },
  shards: { look: "hail" },
  volume: { look: "fog" },
  shadow: { look: "shadow" },
  miasma: { look: "miasma" },
  gusts: { look: "wind" },
  ripples: { look: "ripples" },
  embers: { look: "embers" },
  creep: { look: "creep" },
  bubbles: { look: "bubbles" },
  motes: { look: "motes" },
  spores: { look: "spores" },
  aurora: { look: "aurora" },
  petals: { look: "petals" },
  fireflies: { look: "fireflies" },
  static: { look: "static" },
  swarm: { look: "swarm" },
  runes: { look: "runes" },
  void: { look: "void" },
  clouds: { look: "clouds" },
  meteors: { look: "meteors" },
  sand: { look: "sand" },
  frost: { look: "frost" },
  vortex: { look: "vortex" },
  eclipse: { look: "eclipse" },
  mirage: { look: "mirage" }
});

export const KIND_LOOK = Object.freeze({
  "heavy-rain": { archetype: "streaks", look: "rain", p: [1, 0, 0, 0] },
  "acid-rain": { archetype: "streaks", look: "rain", p: [0, 1, 0, 0] },
  "blood-rain": { archetype: "streaks", look: "drips", p: [1, 0, 0, 0] },
  "crimson-lightning": { archetype: "flashes", look: "storm", p: [1, 0, 0, 0] },
  ashfall: { archetype: "flakes", look: "dust", p: [1, 0, 0, 0] },
  miasma: { archetype: "volume", look: "miasma" },
  aurora: { archetype: "motes", look: "aurora" },
  sand: { archetype: "gusts", look: "sand" },
  "meteor-shower": { archetype: "shards", look: "meteors" },
  clouds: { archetype: "volume", look: "clouds" },
  "arcane-mist": { archetype: "volume", look: "fog", p: [1, 0, 0, 0] },
  blizzard: { archetype: "flakes", look: "snow", p: [1, 0, 0, 0] },
  "spore-bloom": { archetype: "motes", look: "spores" }
});

export const LOOKS = Object.freeze([...new Set(
  [...Object.values(ARCHETYPE_LOOK), ...Object.values(KIND_LOOK)].map(v => v.look)
)]);

/** Seconds in the idle loop. Every idle term turns a whole number of times in
 *  it (the shaders `floor()` every rate), so nothing steps when the clock wraps. */
export const LOOP_SECONDS = 64;

/** Behaviours the shared frame budget may shed, cheapest to lose first. */
export const SHED_ORDER = Object.freeze(["fullRate", "depth", "haze", "resolution", "motion"]);

/** Frame rates: full, and once `fullRate` is shed. */
export const FPS = Object.freeze({ full: 60, shed: 30 });

/** Backing-store density cap, and the one used once `resolution` is shed. */
export const DPR = Object.freeze({ max: 2, shed: 1 });

/** Lightning timing, in seconds (the storm look's only transient). */
export const BOLT = Object.freeze({ flashDecay: 4.2, boltDecay: 9, minGap: 1.6, rate: 0.16, rateI: 0.55, points: 32, segments: 13 });

const clamp01 = (v) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));

/** "#rrggbb" → [r, g, b] in 0..1 (fallback when malformed). */
export function rgb(hex, fallback = [1, 1, 1]) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? ""));
  if (!m) return [...fallback];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** The unit direction particles travel in, host px (y down). */
export function direction(look, drift, intensity) {
  const I = clamp01(intensity);
  const sx = drift === "left" ? -1 : drift === "right" ? 1 : 0;
  const norm = ([x, y]) => { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; };
  switch (look) {
    case "rain": case "drips": case "storm": return norm([sx * (0.16 + 0.22 * I), 1]);
    case "meteors": return norm([sx < 0 ? -1.6 : 1.6, 1]);
    case "hail": return norm([sx * 0.12, 1]);
    case "dust": case "petals": case "snow": {
      if (drift === "rise") return norm([0.08, -1]);
      return norm([sx * (0.35 + 1.4 * I), 1]);
    }
    case "sand": case "wind": {
      if (drift === "rise") return [0, -1];
      if (drift === "fall") return [0, 1];
      return [sx < 0 ? -1 : 1, 0];
    }
    case "bubbles": case "embers": return norm([sx * 0.35, drift === "fall" ? 1 : -1]);
    case "vortex": case "eclipse": case "mirage": case "void":
    case "clouds": case "shadow": case "miasma": case "fog": case "aurora": case "clear": return [sx < 0 ? -1 : 1, 0];
    case "creep": case "static": case "ripples": case "frost":
    case "swarm": case "spores": case "runes": case "fireflies": case "motes": {
      if (drift === "still") return [0, 0];
      if (drift === "rise") return [0, -1];
      if (drift === "fall") return [0, 1];
      return [sx, 0];
    }
    default: return [0, 1];
  }
}

/**
 * Resolve an effect spec to what one draw needs. Pure; the same spec always
 * gives the same answer (the seed is the host's, not the spec's).
 * @returns {{ look: string, I: number, tint: number[], glow: number[], dir: number[], p: number[], still: boolean }}
 */
export function resolveLook(spec) {
  const s = spec ?? {};
  const arch = Object.hasOwn(ARCHETYPE_LOOK, s.archetype) ? s.archetype : "clear";
  const byKind = Object.hasOwn(KIND_LOOK, s.kind) && KIND_LOOK[s.kind].archetype === arch ? KIND_LOOK[s.kind] : null;
  const base = byKind ?? ARCHETYPE_LOOK[arch];
  const look = base.look;
  const I = clamp01(s.intensity ?? 0.5);
  return {
    look,
    I,
    tint: rgb(s.tintParticle, [0.81, 0.91, 1]),
    glow: rgb(s.tintGlow, [0.5, 0.7, 0.9]),
    dir: direction(look, s.drift, I),
    p: [...(base.p ?? [0, 0, 0, 0])],
    still: look === "motes" && s.drift === "still"
  };
}

/** Authoring limits, shared by the editor, JSON imports and runtime.
 *  Speed multiplies elapsed time. Scale changes the field's coordinate system,
 *  keeping the same backing resolution and device-pixel antialiasing. */
export const FX_RANGES = Object.freeze({
  intensity: [0, 1, 0.5],
  speed: [0, 2, 1],
  scale: [0.5, 2, 1],
  opacity: [0, 1, 1]
});

export function sceneOptions(spec = {}) {
  const out = {};
  for (const [key, [min, max, initial]] of Object.entries(FX_RANGES)) {
    const n = spec[key];
    out[key] = Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : initial;
  }
  return out;
}

// The original effect is always the base. Imported layers are leaves,
// never a recursive scene. Keep author order, including muted layers.
export const MAX_OVERLAYS = 3;
export const BLENDS = Object.freeze(["normal", "screen", "add"]);

export function normalizeLayers(layers) {
  if (!Array.isArray(layers)) return [];
  const valid = layer => typeof layer?.archetype === "string" && Object.hasOwn(ARCHETYPE_LOOK, layer.archetype);
  const color = (v, fallback) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : fallback;
  return layers.slice(0, MAX_OVERLAYS).filter(valid).map(layer => ({
    ...sceneOptions(layer),
    archetype: layer.archetype,
    blend: BLENDS.includes(layer.blend) ? layer.blend : "normal",
    drift: WEATHER_DRIFTS.includes(layer.drift) ? layer.drift : "fall",
    tintParticle: color(layer.tintParticle, WEATHER_TINTS.tint),
    tintGlow: color(layer.tintGlow, WEATHER_TINTS.glow)
  }));
}

/** Compile every material once per edit. Each layer has its own transport
 *  and palette. All storms share a single flash envelope per surface. */
export function resolveScene(spec = {}) {
  const layers = [{ ...spec, ...sceneOptions(spec) }, ...normalizeLayers(spec.layers)];
  return layers.map((layer, index) => ({
    ...resolveLook(layer), speed: layer.speed, scale: layer.scale, opacity: layer.opacity,
    blend: index ? layer.blend : "normal"
  }));
}

/** True if a spec draws lightning (the only look with a JS-side transient). */
export const hasBolts = (look) => look === "storm";

/**
 * A fresh forked bolt in host CSS px: a main channel plus two or three branches,
 * flattened into `BOLT.points` vec2 slots; a segment whose start is the
 * sentinel (-1,-1) is skipped by the shader, so branches are separated by it.
 * `rand` is injected so the check tool can drive it deterministically.
 */
export function makeBolt(w, h, rand = Math.random) {
  const pts = [];
  const r = (a, b) => a + (b - a) * rand();
  const wide = w / h > 3;
  // Leave the dial clear. Either wing can ground a strike.
  const side = rand() < 0.5 ? 1 : -1;
  let x = w * (wide ? 0.5 + side * r(0.18, 0.44) : r(0.3, 0.7));
  const segs = BOLT.segments;
  const jit = Math.min(w * 0.13, h * .14);
  const main = [];
  for (let i = 0; i <= segs; i++) {
    main.push([Math.max(2, Math.min(w - 2, x)), (h * 1.05 * i) / segs - h * 0.05]);
    x += r(-1, 1) * jit;
  }
  pts.push(...main);
  const branches = rand() < 0.6 ? 2 : 3;
  for (let b = 0; b < branches && pts.length < BOLT.points - 3; b++) {
    const from = main[1 + Math.floor(rand() * (segs - 3))];
    const dir = rand() < 0.5 ? -1 : 1;
    pts.push([-1, -1]);
    let bx = from[0], by = from[1];
    pts.push([bx, by]);
    const n = Math.min(4, BOLT.points - pts.length);
    for (let i = 0; i < n; i++) {
      bx = Math.max(2, Math.min(w - 2, bx + dir * jit * r(.22, 1.25)));
      by += (h / segs) * r(.28, 1.6);
      pts.push([bx, by]);
    }
  }
  while (pts.length < BOLT.points) pts.push([-1, -1]);
  return pts.slice(0, BOLT.points);
}
