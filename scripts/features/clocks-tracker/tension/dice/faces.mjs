/**
 * Graphite dice share the same face drawings in WebGL, the fallback and chat.
 * Distances are in die widths, with +Y up. The atlas is baked once per look.
 * Compute gradients from continuous local position, never the discontinuous
 * atlas coordinates, or a turn through an edge samples neighbouring cells.
 */
/** The slope of the brand's 115° cut. */
export const CUT = Math.tan((25 * Math.PI) / 180);

/**
 * The atlas: 3 x 3 cells, rows bottom-up. Face v (1..6) is cell v - 1, the seal
 * (SEAL, a face this viewer may not see) cell 6: cell i at column i % 3, row floor(i / 3).
 */
export const FACE_ATLAS = Object.freeze({ cols: 3, rows: 3, cell: 256 });
/** The value a die is told when its face is not known here (dice/math.mjs: 0 is not a face). */
export const SEAL = 0;
/** Which atlas cell a value is baked into. */
export const cellOf = (v) => (v === SEAL ? 6 : v - 1);

/** The design, in face units: the face is 1 wide, origin at its centre, y up; the flat of the die is ±0.392. */
export const FACE = Object.freeze({
  safe: 0.4,                                                     // no mark reaches past this
  pip: Object.freeze({ grid: 0.222, w: 0.164, h: 0.164, clip: 0.052, r: 0.008 }),
  plate: Object.freeze({ pts: [[-0.364, -0.254], [0.364, -0.254], [0, 0.376]], r: 0.038, keyInset: 0.023, keyWidth: 0.012 }),
  stroke: Object.freeze({
    bar: [[-0.038, -0.067], [0.038, -0.067], [0.05, 0.10], [0.036, 0.114], [-0.036, 0.114], [-0.05, 0.10]],
    dot: [[-0.039, -0.191], [0.039, -0.191], [0.039, -0.113], [-0.039, -0.113]],
    r: 0.007, gap: 0.012
  }),
  hatch: Object.freeze({ period: 0.086, width: 0.017, frame: 0.364, clear: 0.070 }),
  // The sealed state uses the same crosshatched shutter on every side.
  seal: Object.freeze({ half: 0.362, r: 0.052, pitch: 0.057, band: 0.072 }),
  bevel: 0.010,      // half the width of the chamfer where an inlay meets the face
  halo: 0.063,        // how far the light bleeds around a mark when the die is lit
  core: 0.024,        // how deep inside the stroke its white-hot centre starts
});
/** Where the pips sit, in grid steps. */
export const PIPS = Object.freeze({ 2: [[-1, 1], [1, -1]], 3: [[-1, 1], [0, 0], [1, -1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] });

/**
 * How the faces are lit and shaded. Colours here are factors of the two suite
 * colours a die uses (paper and red, handed to `createFaces`), so nothing in
 * this file states a suite colour.
 */
export const FACE_LOOK = Object.freeze({
  paper: 0.93,
  strokeRest: 0.079,
  hot: 0.94,
  wall: 0.42,
  rough: 0.28,
  inset: 0.020,
  normal: 1.16,
  sharpen: 0.68,
  bleed: 0.30,
  hatch: 0.43,
  penumbra: 0.12,
  seal: 0.069
});

/* ───────── signed distance fields (negative inside) ───────── */
function inset(P, o) { // a CCW polygon moved inward by o (outward for o < 0)
  const n = P.length, out = [];
  for (let i = 0; i < n; i++) {
    const a = P[(i + n - 1) % n], b = P[i], c = P[(i + 1) % n];
    let e1x = b[0] - a[0], e1y = b[1] - a[1], e2x = c[0] - b[0], e2y = c[1] - b[1];
    const l1 = Math.hypot(e1x, e1y), l2 = Math.hypot(e2x, e2y); e1x /= l1; e1y /= l1; e2x /= l2; e2y /= l2;
    const n1x = -e1y, n1y = e1x, n2x = -e2y, n2y = e2x, k = o / (1 + n1x * n2x + n1y * n2y);
    out.push([b[0] + (n1x + n2x) * k, b[1] + (n1y + n2y) * k]);
  }
  return out;
}
function sdPoly(x, y, P) { // exact distance to a polygon
  let d = Infinity, s = 1;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const ax = P[i][0], ay = P[i][1], ex = P[j][0] - ax, ey = P[j][1] - ay, wx = x - ax, wy = y - ay;
    const t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey))), bx = wx - ex * t, by = wy - ey * t;
    d = Math.min(d, bx * bx + by * by);
    const c1 = y >= ay, c2 = y < P[j][1], c3 = ex * wy > ey * wx;
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
  }
  return s * Math.sqrt(d);
}
/** A polygon with its corners rounded by r, as a field. */
const rounded = (pts, r) => { const Q = r ? inset(pts, r) : pts; return (x, y) => sdPoly(x, y, Q) - r; };
/** A parallelogram leaning by the brand cut. */
export function cutPoints(cx, cy, w, h) {
  const k = CUT * h / 2, x = w / 2, y = h / 2;
  return [[cx - x - k, cy - y], [cx + x - k, cy - y], [cx + x + k, cy + y], [cx - x + k, cy + y]];
}
/** A square cap with two opposite corners clipped away. */
function pipPoints(cx, cy) {
  const { w, h, clip } = FACE.pip, x = w / 2, y = h / 2;
  return [[-x, -y], [x - clip, -y], [x, -y + clip], [x, y], [-x + clip, y], [-x, y - clip]]
    .map(([u, v]) => [cx + u, cy + v]);
}

// Engraved index marks sit just outside the three corners of the plate.
const GUARDS = [
  [[-0.087, 0.311], [-0.045, 0.38], [0.045, 0.38], [0.087, 0.311], [0.059, 0.311], [0.032, 0.357], [-0.032, 0.357], [-0.059, 0.311]],
  ...[-1, 1].map(sign => [[0.29, -0.305], [0.356, -0.305], [0.388, -0.25], [0.35, -0.185],
    [0.336, -0.21], [0.36, -0.25], [0.342, -0.281], [0.276, -0.281]].map(([x, y]) => [x * sign, y]))
];
// A pair of three-part scales follows the plate's slopes. The cuts get
// longer towards the base so the lamp also has a clear upright direction.
const SCALES = [-1, 1].flatMap(sign => [0, 1, 2].map(i => {
  const x = 0.178 + i * 0.04, y = 0.14 - i * 0.069, w = 0.018 + 0.009 * i;
  return [[x, y], [x + w, y + w * 0.58], [x + w + 0.01, y + w * 0.58 - 0.017], [x + 0.01, y - 0.017]]
    .map(([a, b]) => [sign * a, b]);
}));
const INDEX = [0, 1, 2].map(i => cutPoints(0.257 + i * 0.041, -0.339, 0.022, 0.046));
const FAR = 1;

/** The seal's pane: a rounded square, as a field. */
const sealPane = (x, y) => { const { half, r } = FACE.seal, qx = Math.abs(x) - (half - r), qy = Math.abs(y) - (half - r); return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r; };

// A machined privacy shutter. The crossing grooves are baked, so their
// highlights disappear into a quiet satin finish in the smaller mip levels.
function shutter(x, y, pane) {
  const { pitch, band } = FACE.seal;
  const groove = t => 1 - smooth(0.001, 0.009, Math.abs(t - pitch * Math.round(t / pitch)));
  const lattice = Math.max(groove(x + y), groove(x - y));
  const rail = Math.abs(y) - band;
  const field = smooth(-0.029, -0.043, pane) * smooth(0.012, 0.022, rail);
  const frame = 1 - smooth(0.003, 0.009, Math.abs(pane + 0.021));
  const lip = (1 - smooth(0.002, 0.009, Math.abs(rail))) * smooth(-0.016, -0.039, pane);
  const trim = Math.max(frame, lip);
  const relief = 0.49 + field * (0.11 + 0.16 * lattice) - trim * 0.23;
  const sheen = 0.07 + field * (0.31 - 0.26 * lattice) + trim * 0.81;
  return [relief, sheen];
}

/**
 * The fields of one face: (x, y) -> [paper, danger, litOnly, plateEdge?], each a signed
 * distance in face units. `paper` is the inlay, `danger` the stroke that burns,
 * `litOnly` what is drawn only when the die is lit. `SEAL` is the seal: the
 * same on every side of a die whose face this viewer may not see.
 */
export function faceField(v) {
  if (v === SEAL) {
    return (x, y) => [sealPane(x, y), FAR, FAR];
  }
  if (v !== 1) {
    const { grid, w, h, r } = FACE.pip, pip = rounded(pipPoints(0, 0), r), at = PIPS[v].map(([px, py]) => [px * grid, py * grid]), reach = Math.max(w, h);
    return (x, y) => {
      let d = FAR;
      for (const [cx, cy] of at) { const dx = x - cx, dy = y - cy; if (Math.abs(dx) < reach && Math.abs(dy) < reach) d = Math.min(d, pip(dx, dy)); }
      return [d, FAR, FAR];
    };
  }
  const { pts, r, keyInset, keyWidth } = FACE.plate, S = FACE.stroke, H = FACE.hatch;
  const tri = rounded(pts, r);
  const bar = rounded(S.bar, S.r), dot = rounded(S.dot, S.r);
  const across = 1 / Math.hypot(1, CUT);
  return (x, y) => {
    const edge = tri(x, y), key = Math.abs(edge + keyInset) - keyWidth / 2;
    const danger = Math.min(bar(x, y), dot(x, y));
    const plate = Math.max(edge, -key, S.gap - danger);
    const u = x - CUT * y;
    const stripe = Math.abs(u - H.period * Math.round(u / H.period)) - H.width / 2;
    const hatch = Math.max(stripe * across, Math.max(Math.abs(x), Math.abs(y)) - H.frame, H.clear - edge);
    return [plate, danger, hatch, edge];
  };
}

/**
 * A face as SVG path data for a 2D die glyph (the HUD's fallback): `size` is the
 * die's edge, origin at its centre, y down. Fill `paper` with fill-rule evenodd.
 * `SEAL` gives `seal` instead: the crosshatched shutter, a rounded square.
 */
export function faceGlyph(v, size = 1) {
  const d = (pts) => `M${pts.map(([x, y]) => `${+(x * size).toFixed(2)},${+(-y * size).toFixed(2)}`).join("L")}Z`;
  if (v === SEAL) {
    const { half, r } = FACE.seal, n = (v) => +(v * size).toFixed(2), h = n(half), k = n(r);
    const slats = [], w = half - 0.04, step = w / 3;
    for (let i = -5; i <= 5; i++) {
      const a = Math.max(-w, i * step - w), b = Math.min(w, i * step + w);
      for (const sign of [-1, 1]) {
        slats.push(`M${n(a)},${n(sign * (a - i * step))}L${n(b)},${n(sign * (b - i * step))}`);
      }
    }
    return { paper: "", danger: "", lattice: slats.join(""), band: d([[-w, -FACE.seal.band], [w, -FACE.seal.band], [w, FACE.seal.band], [-w, FACE.seal.band]]), seal: `M${-h + k},${-h}H${h - k}A${k},${k} 0 0 1 ${h},${-h + k}V${h - k}A${k},${k} 0 0 1 ${h - k},${h}H${-h + k}A${k},${k} 0 0 1 ${-h},${h - k}V${-h + k}A${k},${k} 0 0 1 ${-h + k},${-h}Z` };
  }
  if (v !== 1) {
    const { grid } = FACE.pip;
    return { paper: PIPS[v].map(([px, py]) => d(pipPoints(px * grid, py * grid))).join(""), danger: "" };
  }
  const S = FACE.stroke;
  return {
    paper: d(FACE.plate.pts) + d(inset(S.bar, -S.gap)) + d(inset(S.dot, -S.gap)),
    danger: d(S.bar) + d(S.dot), guards: [...GUARDS, ...SCALES].map(d).join("")
  };
}

/* ───────── the bake ───────── */
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/**
 * Two RGBA byte atlases, rows bottom-up (v up), `FACE_ATLAS` cells of `cell` px:
 *   map  R inlay · G stroke · B halo (shutter reflectance for the seal) · A depth
 *   map  cell 7 contains fine grain, brushing, registration cuts and hazard guards
 *   nrm  RG the chamfer's normal (tangent space, u right, v up) · B core (how deep inside the stroke) · A lit-only layer
 */
export function bakeFaces({ cell = FACE_ATLAS.cell } = {}) {
  const S = cell, W = S * FACE_ATLAS.cols, H = S * FACE_ATLAS.rows, map = new Uint8Array(W * H * 4), nrm = new Uint8Array(W * H * 4);
  const open = new Float32Array(S * S), cov = (sd) => Math.max(0, Math.min(1, 0.5 - sd * S));
  // The eighth cell is shared across all six faces. Keep machining marks
  // in material space so they turn with the die and filter out at HUD size.
  let seed = 0xb54a;
  const grain = () => ((seed = Math.imul(seed, 1664525) + 1013904223 | 0) >>> 24);
  for (let y = 0; y < S; y++) {
    const line = grain(), b = (y + 0.5) / S - 0.5;
    for (let x = 0; x < S; x++) {
      const a = (x + 0.5) / S - 0.5, o = ((2 * S + y) * W + S + x) * 4;
      map[o] = grain();
      map[o + 1] = 0.72 * line + 0.28 * grain();
      if (b < -0.3 && a > 0.2) {
        for (const pts of INDEX) map[o + 2] = Math.max(map[o + 2], 255 * cov(sdPoly(a, b, pts)));
      }
      if (b > -0.025 && b < 0.16 && Math.abs(a) > 0.17 && Math.abs(a) < 0.32) {
        for (const pts of SCALES) map[o + 3] = Math.max(map[o + 3], 210 * cov(sdPoly(a, b, pts)));
      }
      if (b > 0.29 || (b < -0.17 && Math.abs(a) > 0.25)) {
        for (const pts of GUARDS) map[o + 3] = Math.max(map[o + 3], 255 * cov(sdPoly(a, b, pts)));
      }
    }
  }
  for (const v of [1, 2, 3, 4, 5, 6, SEAL]) {
    const field = faceField(v), cx = cellOf(v) % FACE_ATLAS.cols, cy = Math.floor(cellOf(v) / FACE_ATLAS.cols);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const a = (x + 0.5) / S - 0.5, b = (y + 0.5) / S - 0.5;
      const [p, d, l, edge] = field(a, b), u = Math.min(p, d);
      const o = ((cy * S + y) * W + cx * S + x) * 4;
      if (v === SEAL) {
        const [relief, sheen] = shutter(a, b, p);
        map[o] = cov(p) * 255;
        map[o + 2] = cov(p) * sheen * 255;
        open[y * S + x] = smooth(FACE.bevel, -FACE.bevel, p) * relief;
        map[o + 3] = open[y * S + x] * 255;
        continue;
      }
      // A narrow bright chamfer, a dark annular trench, then a shallow
      // dished enamel floor. A separate deeper cut houses the indicator.
      const depth = smooth(FACE.bevel, -FACE.bevel, u) *
        (0.74 + 0.09 * smooth(-0.012, -0.07, u) + 0.17 * smooth(0, -0.018, d))
        + 0.26 * smooth(0.014, 0.003, Math.abs(u + 0.006));
      const detail = ((2 * S + y) * W + S + x) * 4;
      const cut = map[detail + (v === 1 ? 3 : 2)] / 255;
      open[y * S + x] = Math.min(1, depth + 0.21 * cut);
      map[o] = cov(p) * 255; map[o + 1] = cov(d) * 255; map[o + 2] = smooth(FACE.halo, -0.4 * FACE.halo, u) * 255; map[o + 3] = open[y * S + x] * 255;
      if (v === 1) {
        // B carries the hot core and its penumbra. A encodes both the
        // outer hatch and the much brighter narrow perimeter light.
        nrm[o + 2] = (smooth(0.105, 0, d) * 0.5 + smooth(0, -FACE.core, d) * 0.5) * 255;
        const lamp = cov(Math.abs(edge + 0.009) - 0.007);
        nrm[o + 3] = 255 * Math.max(lamp, 0.43 * cov(l) * smooth(0.32, 0.022, edge));
      }
    }
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { // the inlay is sunk: the normal leans down the chamfer, into the mark
      const o = ((cy * S + y) * W + cx * S + x) * 4, at = (xx, yy) => open[Math.max(0, Math.min(S - 1, yy)) * S + Math.max(0, Math.min(S - 1, xx))];
      let nx = (at(x + 1, y) - at(x - 1, y)) * 0.5 * FACE.bevel * S, ny = (at(x, y + 1) - at(x, y - 1)) * 0.5 * FACE.bevel * S; const k = 1 / Math.hypot(nx, ny, 1);
      nrm[o] = (nx * k * 0.5 + 0.5) * 255; nrm[o + 1] = (ny * k * 0.5 + 0.5) * 255;
    }
  }
  return { map, nrm, width: W, height: H, cell: S };
}

/* ───────── the shader ───────── */
/** Every uniform the face patch declares; `createFaces().uniforms()` writes each one. */
export const FACE_UNIFORMS = Object.freeze(["uGlfMap", "uGlfNrm", "uGlfPaper", "uGlfOne", "uGlfRed", "uGlfHot", "uGlfWall", "uGlfPlate", "uGlfK", "uGlfS", "uGlfL"]);
/** Part of the material's program cache key: bump it when the patch below changes. */
export const FACE_PROGRAM_KEY = "glf-graphite-1";
const VARYINGS = "varying vec2 vFinish; varying vec3 vLp; varying vec3 vLd;";
const VERTEX = /* glsl */ `
  vFinish = finish;
  vLp = position;
  vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz;
  vec3 wd = isOrthographic ? -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]) : wp - cameraPosition;
  vLd = wd * mat3(modelMatrix);`;

/* Which atlas cell and which in-plane axes each face uses. The value on each axis is the die's FACE_NORMAL
   (math.mjs): 1 +Y, 6 -Y, 3 +X, 4 -X, 2 +Z, 5 -Z. glfTu x glfTv is the face's outward normal. */
const FACE_HEAD = /* glsl */ `
${VARYINGS}
uniform sampler2D uGlfMap; uniform sampler2D uGlfNrm;
#ifndef USE_NORMALMAP_OBJECTSPACE
uniform mat3 normalMatrix;   // three declares it in a fragment shader only for object-space normal maps; it is set for every program by name
#endif
uniform vec3 uGlfPaper; uniform vec3 uGlfOne; uniform vec3 uGlfRed; uniform vec3 uGlfHot; uniform vec3 uGlfWall; uniform vec3 uGlfPlate;
uniform vec4 uGlfK;   // x faces on · y lit · z bleed · w roughness of an inlay
uniform vec4 uGlfS;   // x chamfer strength · y mip sharpen · z lamp intensity · w depth of the inlay's floor
uniform vec4 uGlfL;   // x lit: the plate goes to uGlfPlate · y lit: the hatch · z sealed (every side is the seal) · w the seal's cover
vec4 glfM = vec4(0.0); vec4 glfN = vec4(0.5, 0.5, 0.0, 0.0); vec3 glfTu = vec3(1.0, 0.0, 0.0); vec3 glfTv = vec3(0.0, 1.0, 0.0);
vec4 glfTool; vec2 glfP;
float glfOpen = 0.0; float glfWallOne = 0.0; float glfIsOne = 0.0;
vec2 glfUv(vec2 cell, vec2 f) { return (cell + clamp(f + 0.5, 0.004, 0.996)) * vec2(1.0 / 3.0); }
void glfSample() {
  vec3 p = vLp, a = abs(p); vec2 cell;
  if (a.y >= a.x && a.y >= a.z) {
    if (p.y > 0.0) { glfIsOne = 1.0; cell = vec2(0.0, 0.0); glfTu = vec3(1.0, 0.0, 0.0); glfTv = vec3(0.0, 0.0, -1.0); }   // 1
    else { cell = vec2(2.0, 1.0); glfTu = vec3(1.0, 0.0, 0.0); glfTv = vec3(0.0, 0.0, 1.0); }                                // 6
  } else if (a.x >= a.z) {
    if (p.x > 0.0) { cell = vec2(2.0, 0.0); glfTu = vec3(0.0, 0.0, -1.0); glfTv = vec3(0.0, 1.0, 0.0); }                     // 3
    else { cell = vec2(0.0, 1.0); glfTu = vec3(0.0, 0.0, 1.0); glfTv = vec3(0.0, 1.0, 0.0); }                                // 4
  } else {
    if (p.z > 0.0) { cell = vec2(1.0, 0.0); glfTu = vec3(1.0, 0.0, 0.0); glfTv = vec3(0.0, 1.0, 0.0); }                      // 2
    else { cell = vec2(1.0, 1.0); glfTu = vec3(-1.0, 0.0, 0.0); glfTv = vec3(0.0, 1.0, 0.0); }                               // 5
  }
  if (uGlfL.z > 0.5) { cell = vec2(0.0, 2.0); glfIsOne = 0.0; }                                                         // the seal, on every side
  vec2 f = vec2(dot(p, glfTu), dot(p, glfTv));
  // gradients from the position, which is continuous across the die's edges (the face choice is not)
  vec3 dpx = dFdx(vLp), dpy = dFdy(vLp); vec2 sc = vec2(1.0 / 3.0) * uGlfS.y;
  vec2 gx = vec2(dot(dpx, glfTu), dot(dpx, glfTv)) * sc, gy = vec2(dot(dpy, glfTu), dot(dpy, glfTv)) * sc;
  float plate = (1.0 - smoothstep(0.385, 0.425, max(abs(f.x), abs(f.y)))) * uGlfK.x;
  glfP = f;
  glfTool = textureGrad(uGlfMap, glfUv(vec2(1.0, 2.0), f), gx, gy);
  glfTool.xy -= 0.5;
  glfTool *= plate;
  glfTool.z *= (1.0 - glfIsOne) * (1.0 - uGlfL.z);
  glfTool.w *= glfIsOne;

  // Sample the well entrance and its floor along the local eye ray. Fade
  // parallax when it becomes subpixel, preserving coverage at socket size.
  vec3 vd = normalize(vLd);
  vec2 slope = vec2(dot(vd, glfTu), dot(vd, glfTv)) / max(-dot(vd, cross(glfTu, glfTv)), 0.32);
  vec4 top = textureGrad(uGlfMap, glfUv(cell, f), gx, gy) * plate;
  float relief = 1.0 - smoothstep(0.006, 0.030, max(length(dpx), length(dpy)));
  vec2 par = slope * uGlfS.w * top.a * relief;
  vec4 flo = textureGrad(uGlfMap, glfUv(cell, f + par), gx, gy) * plate;
  glfOpen = max(top.r, top.g);
  glfWallOne = max(0.0, top.g - flo.g);
  glfM = vec4(min(top.r, flo.r) * mix(1.0, uGlfL.w, uGlfL.z), min(top.g, flo.g), top.b, flo.a);
  glfN = textureGrad(uGlfNrm, glfUv(cell, f), gx, gy);
  glfN.xy = mix(vec2(0.5), glfN.xy, plate); glfN.zw *= plate;
}`;
const FACE_COLOR = /* glsl */ `
  glfSample();
  { float shade = mix(0.67, 1.0, smoothstep(0.50, 0.82, glfM.a));
    diffuseColor.rgb *= 1.0 + dot(glfTool.xy, vec2(0.19, 0.1)) - 0.7 * glfM.b;
    diffuseColor.rgb = mix(diffuseColor.rgb, uGlfWall, glfOpen);
    vec3 enamel = vec3(1.0, 0.966, 0.9) * shade;
    vec3 shutter = vec3(0.83, 0.91, 1.0) * (0.12 + 2.1 * glfM.b);
    diffuseColor.rgb = mix(diffuseColor.rgb, uGlfPaper * mix(enamel, shutter, uGlfL.z), glfM.r);
    diffuseColor.rgb = mix(diffuseColor.rgb, uGlfOne * shade, glfM.g);
    diffuseColor.rgb = mix(diffuseColor.rgb, uGlfPaper * 0.42, glfTool.w + glfTool.z * 0.4);
  }`;
const FACE_ROUGH = /* glsl */ `
  roughnessFactor += dot(glfTool.xy, vec2(0.13, 0.08));
  roughnessFactor = mix(roughnessFactor, 0.16, vFinish.x);
  roughnessFactor = mix(roughnessFactor, uGlfK.w, glfOpen * (1.0 - uGlfL.z));
  roughnessFactor -= uGlfL.z * glfM.b * 0.25;`;
const FACE_NORMAL_GLSL = /* glsl */ `
  { vec2 gn = (glfN.xy * 2.0 - 1.0) * uGlfS.x + glfTool.xy * vec2(0.029, 0.045) * (1.0 - glfOpen);
    normal = normalize(normal + normalize(normalMatrix * glfTu) * gn.x + normalize(normalMatrix * glfTv) * gn.y); }`;
const FACE_LIGHT = /* glsl */ `
  { float lit = uGlfK.y * glfIsOne;
    float edge = 1.0 - max(dot(normal, normalize(vViewPosition)), 0.0);
    // Long soft studio strips roll across the polished shoulders.
    vec3 refl = reflect(vec3(0.0, 0.0, -1.0), normal);
    float ribbon = pow(abs(refl.x), 8.0) + pow(abs(refl.y), 9.0);
    float silk = pow(abs(dot(refl, normalize(vec3(0.88, 0.35, 0.30)))), 18.0)
               + pow(abs(dot(refl, normalize(vec3(-0.22, 0.87, 0.44)))), 22.0);
    gl_FragColor.rgb += uGlfPaper * vFinish.x * silk * 0.8;
    gl_FragColor.rgb += uGlfPaper * vFinish.x * ribbon * (0.72 + 0.48 * refl.y);
    gl_FragColor.rgb += uGlfPaper * (0.049 * edge * edge + 0.019 * vFinish.x);
    gl_FragColor.rgb *= vFinish.y;
    // The plate has a scarlet glass border, a white ceramic warning lamp
    // and three backlit corner tabs. Only the 1 switches on.
    float heat = 1.0 - smoothstep(0.002, 0.29, length(glfP + vec2(0.0, 0.058)));
    vec3 plate = mix(uGlfPlate * 0.23, uGlfRed, heat * 0.85 + 0.18 * glfM.a);
    plate += uGlfRed * 0.38 * glfN.b + uGlfHot * uGlfS.z * (4.0 * glfN.b * glfN.b);
    plate += (uGlfRed + 0.24 * uGlfHot) * glfN.a;
    gl_FragColor.rgb = mix(gl_FragColor.rgb, plate, glfM.r * lit * uGlfL.x);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, uGlfRed * 0.6, glfWallOne * lit);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(uGlfRed, uGlfHot, smoothstep(0.44, 0.72, glfN.b)), glfM.g * lit);
    gl_FragColor.rgb += uGlfRed * (glfN.a * uGlfL.y + glfM.b * uGlfK.z + glfN.b * 0.44) * lit * (1.0 - glfOpen);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(uGlfRed, uGlfHot, 0.44), glfTool.w * lit);
  }`;

/** Patch the pinned Three standard shader. Fail at a missing hook so the
 * fallback can take over instead of displaying unmarked dice. */
export function patchFaceShader(shader) {
  function after(src, name, extra) {
    const anchor = "#include <" + name + ">";
    if (!src.includes(anchor)) throw new Error("Tension Dice: missing shader hook " + name);
    return src.replace(anchor, anchor + "\n" + extra);
  }
  const vert = after(shader.vertexShader, "common", "attribute vec2 finish; " + VARYINGS);
  shader.vertexShader = after(vert, "begin_vertex", VERTEX);
  let f = after(shader.fragmentShader, "common", FACE_HEAD);
  f = after(f, "color_fragment", FACE_COLOR);
  f = after(f, "roughnessmap_fragment", FACE_ROUGH);
  f = after(f, "metalnessmap_fragment", "metalnessFactor = mix(metalnessFactor + 0.42 * vFinish.x, 0.04, glfOpen);");
  f = after(f, "normal_fragment_maps", FACE_NORMAL_GLSL);
  shader.fragmentShader = after(f, "tonemapping_fragment", FACE_LIGHT);
  return shader;
}

/**
 * The faces for one renderer's look.
 *   THREE      the three.js namespace (r169)
 *   paper, red the two suite colours, as anything THREE.Color takes (INK_SIGNAL.paper, INK_SIGNAL.red)
 *   wall       the wall colour of the well in linear RGB
 *   anisotropy at most the renderer's (renderer.capabilities.getMaxAnisotropy())
 * Returns { map, nrm, uniforms(state), patch(shader), key, dispose() }. `uniforms`
 * takes the die's state { lit, dim, blank } and returns fresh uniform objects for
 * one material (`blank`: a face this viewer may not see, drawn as the seal on
 * every side); the two textures are shared by every material of the look.
 */
export function createFaces(THREE, { paper, red, wall = [0.03, 0.032, 0.04], cell = FACE_ATLAS.cell, anisotropy = 8 } = {}) {
  const baked = bakeFaces({ cell });
  const tex = (data) => {
    const t = new THREE.DataTexture(data, baked.width, baked.height, THREE.RGBAFormat, THREE.UnsignedByteType);
    t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = anisotropy; t.needsUpdate = true;
    return t;
  };
  const map = tex(baked.map), nrm = tex(baked.nrm), L = FACE_LOOK;
  const P = new THREE.Color(paper), R = new THREE.Color(red), hot = R.clone().lerp(new THREE.Color(1, 1, 1), L.hot);
  return {
    map, nrm, key: FACE_PROGRAM_KEY, patch: patchFaceShader,
    uniforms({ lit = false, dim = 1, blank = false } = {}) {
      return {
        uGlfMap: { value: map }, uGlfNrm: { value: nrm },
        uGlfPaper: { value: P.clone().multiplyScalar(L.paper * dim) },
        uGlfOne: { value: R.clone().multiplyScalar(L.strokeRest * dim) },
        uGlfRed: { value: R.clone() }, uGlfHot: { value: hot.clone() },
        uGlfWall: { value: new THREE.Color(wall[0], wall[1], wall[2]).multiplyScalar(L.wall * dim) },
        uGlfPlate: { value: R.clone().multiply(new THREE.Color(1, 0.23, 0.18)) },
        uGlfK: { value: new THREE.Vector4(1, lit && !blank ? 1 : 0, L.bleed, L.rough) },
        uGlfS: { value: new THREE.Vector4(L.normal, L.sharpen, L.penumbra, L.inset) },
        uGlfL: { value: new THREE.Vector4(1, L.hatch, blank ? 1 : 0, L.seal) },
      };
    },
    dispose() { map.dispose(); nrm.dispose(); },
  };
}
