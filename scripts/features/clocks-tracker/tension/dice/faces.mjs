/**
 * Tension Dice — the faces of the die ("Hazard").
 *
 * Faces 2 to 6 are the brand's cut pip (a parallelogram leaning by the 115° cut),
 * inlaid in paper. The 1 is not a pip: it is a hazard plate, a paper triangle with
 * a keyline whose stroke (a cut bar and a cut dot) is the mark that burns. So a 1
 * is told from every other face by shape alone, in greyscale, at Socket size.
 *
 * At rest the stroke is an unlit dark red and nothing glows: a 1 at rest never
 * looks lit. When the 1 comes up (the `lit` state) the plate goes red, the stroke
 * white-hot, the face takes the hazard hatch of the dial's sixth Socket, and the
 * pips on the die's other faces are edged with the light inside it.
 *
 * Pure: no DOM, no canvas, no font, no network, no `game`. Every mark is a signed
 * distance field evaluated here and baked into two small RGBA atlases, which the
 * resin material samples through `patchFaceShader`. There is no pip geometry: a
 * die is its blank block, one material, two meshes. three.js is handed in, so the
 * bake and the shader text can be checked under plain Node.
 *
 * Traps this file holds. The atlas is sampled with gradients taken from the
 * die's local position, never from the atlas uv: the uv jumps where the face
 * choice changes (along the rounded edges), and a plain `texture()` there reads
 * the smallest mip, a grey line down every edge. And a mark must stay inside
 * `FACE.safe` of its cell, or it bleeds into its neighbour in the small mips.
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

/** The design, in face units: the face is 1 wide, origin at its centre, y up; the flat of the die is ±0.395. */
export const FACE = Object.freeze({
  safe: 0.4,                                                     // no mark reaches past this
  pip: Object.freeze({ grid: 0.235, w: 0.185, h: 0.18, r: 0.02 }),
  plate: Object.freeze({ pts: [[-0.35, -0.28], [0.35, -0.28], [0, 0.34]], r: 0.042, keyInset: 0.045, keyWidth: 0.008 }),
  stroke: Object.freeze({ bar: [0.014, -0.022, 0.078, 0.2], dot: [-0.05, -0.19, 0.078, 0.06], r: 0.008, gap: 0.034 }),
  hatch: Object.freeze({ period: 0.085, width: 0.03, phase: -1.2, frame: 0.375, cut: 0.1, floor: -0.2, clear: 0.062, clearR: 0.05 }),
  // the seal: a keyline frame with the cut corner, and one long cut slash inside it. Never a pip (a pip is 0.18 tall,
  // the slash over three times that), never the plate (no triangle, no stroke), never the hatch (one bar, not a field)
  seal: Object.freeze({ frame: 0.34, cut: 0.11, width: 0.032, slash: Object.freeze([0, 0, 0.07, 0.54]), r: 0.012 }),
  bevel: 0.007,      // half the width of the chamfer where an inlay meets the face
  halo: 0.05,        // how far the light bleeds around a mark when the die is lit
  core: 0.03,        // how deep inside the stroke its white-hot centre starts
});
/** Where the pips sit, in grid steps. */
export const PIPS = Object.freeze({ 2: [[-1, 1], [1, -1]], 3: [[-1, 1], [0, 0], [1, -1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] });

/**
 * How the faces are lit and shaded. Colours here are factors of the two suite
 * colours a die uses (paper and red, handed to `createFaces`), so nothing in
 * this file states a suite colour.
 */
export const FACE_LOOK = Object.freeze({
  paper: 0.97,        // the inlay, as a factor of paper
  strokeRest: 0.1,    // the 1's stroke at rest, as a factor of red: an unlit lamp, never a glow
  hot: 0.8,           // the white-hot centre: red mixed this far to white
  plateHot: 0.12,     // the lit plate: red mixed this far to the hot colour
  wall: 0.6,          // the wall of an inlay, as a factor of the resin's wall colour
  rough: 0.46,        // an inlay is satin, the resin around it is gloss
  inset: 0.014,       // how far the inlay's floor is sunk (the parallax of its wall)
  normal: 1.0,        // strength of the chamfer
  sharpen: 0.75,      // < 1 picks a sharper mip (0.75 is about -0.4 LOD); 1 is neutral
  bleed: 0.5,         // lit: red light around every mark
  litPaper: 0.75,     // lit: how far the pips of the other faces take the red
  hatch: 0.42,        // lit: the hatch behind the plate
  seal: 0.72,         // the seal is quieter than a face: its inlay, as a factor of the paper's cover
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
/** The cut parallelogram: w wide, h tall, leaning by the cut (its top to the right). CCW. */
export const cutPoints = (cx, cy, w, h) => { const k = CUT * h; return [[cx - w / 2 - k / 2, cy - h / 2], [cx + w / 2 - k / 2, cy - h / 2], [cx + w / 2 + k / 2, cy + h / 2], [cx - w / 2 + k / 2, cy + h / 2]]; };
const FAR = 1;

/** The seal's frame, CCW: a square with the cut taken off its top-left corner. */
const sealFrame = () => { const { frame: f, cut: c } = FACE.seal; return [[-f, -f], [f, -f], [f, f], [-f + c, f], [-f, f - c]]; };

/**
 * The fields of one face: (x, y) -> [paper, danger, litOnly], each a signed
 * distance in face units. `paper` is the inlay, `danger` the stroke that burns,
 * `litOnly` what is drawn only when the die is lit. `SEAL` is the seal: the
 * same on every side of a die whose face this viewer may not see.
 */
export function faceField(v) {
  if (v === SEAL) {
    const S = FACE.seal, frame = sealFrame(), slash = rounded(cutPoints(...S.slash), S.r);
    return (x, y) => [Math.min(Math.abs(sdPoly(x, y, frame)) - S.width / 2, slash(x, y)), FAR, FAR];
  }
  if (v !== 1) {
    const { grid, w, h, r } = FACE.pip, pip = rounded(cutPoints(0, 0, w, h), r), at = PIPS[v].map(([px, py]) => [px * grid, py * grid]), reach = Math.max(w, h);
    return (x, y) => {
      let d = FAR;
      for (const [cx, cy] of at) { const dx = x - cx, dy = y - cy; if (Math.abs(dx) < reach && Math.abs(dy) < reach) d = Math.min(d, pip(dx, dy)); }
      return [d, FAR, FAR];
    };
  }
  const { pts, r, keyInset, keyWidth } = FACE.plate, S = FACE.stroke, H = FACE.hatch;
  const tri = rounded(pts, r), keyPts = inset(pts, keyInset);
  const bar = rounded(cutPoints(...S.bar), S.r), dot = rounded(cutPoints(...S.dot), S.r);
  const barGap = rounded(cutPoints(S.bar[0], S.bar[1], S.bar[2] + S.gap, S.bar[3] + S.gap), S.r), dotGap = rounded(cutPoints(S.dot[0], S.dot[1], S.dot[2] + S.gap, S.dot[3] + S.gap), S.r);
  const f = H.frame, frame = [[-f, H.floor], [f, H.floor], [f, f], [-f + H.cut, f], [-f, f - H.cut]], clear = rounded(inset(pts, -H.clear), H.clearR), across = 1 / Math.hypot(1, CUT);
  return (x, y) => {
    const key = Math.abs(sdPoly(x, y, keyPts)) - keyWidth / 2;
    const plate = Math.max(tri(x, y), -key, -barGap(x, y), -dotGap(x, y));
    const danger = Math.min(bar(x, y), dot(x, y));
    const u = x - CUT * (y + 0.5) - H.phase - H.width / 2, m = (((u + H.period / 2) % H.period) + H.period) % H.period - H.period / 2;
    const hatch = Math.max((Math.abs(m) - H.width / 2) * across, sdPoly(x, y, frame), -clear(x, y));
    return [plate, danger, hatch];
  };
}

/**
 * A face as SVG path data for a 2D die glyph (the HUD's fallback): `size` is the
 * die's edge, origin at its centre, y down. Fill `paper` with fill-rule evenodd.
 * `SEAL` gives `seal` instead (the frame's ring and the slash, evenodd too).
 */
export function faceGlyph(v, size = 1) {
  const d = (pts) => `M${pts.map(([x, y]) => `${+(x * size).toFixed(2)},${+(-y * size).toFixed(2)}`).join("L")}Z`;
  if (v === SEAL) { const S = FACE.seal, f = sealFrame(); return { paper: "", danger: "", seal: d(inset(f, -S.width / 2)) + d(inset(f, S.width / 2)) + d(cutPoints(...S.slash)) }; }
  if (v !== 1) { const { grid, w, h } = FACE.pip; return { paper: PIPS[v].map(([px, py]) => d(cutPoints(px * grid, py * grid, w, h))).join(""), danger: "" }; }
  const S = FACE.stroke, gap = (a) => cutPoints(a[0], a[1], a[2] + S.gap, a[3] + S.gap);
  return { paper: d(FACE.plate.pts) + d(gap(S.bar)) + d(gap(S.dot)), danger: d(cutPoints(...S.bar)) + d(cutPoints(...S.dot)) };
}

/* ───────── the bake ───────── */
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/**
 * Two RGBA byte atlases, rows bottom-up (v up), `FACE_ATLAS` cells of `cell` px:
 *   map  R paper inlay · G the stroke that burns · B halo (1 inside a mark, falling off around it) · A 255
 *   nrm  RG the chamfer's normal (tangent space, u right, v up) · B core (how deep inside the stroke) · A lit-only layer
 */
export function bakeFaces({ cell = FACE_ATLAS.cell } = {}) {
  const S = cell, W = S * FACE_ATLAS.cols, H = S * FACE_ATLAS.rows, map = new Uint8Array(W * H * 4), nrm = new Uint8Array(W * H * 4);
  const open = new Float32Array(S * S), cov = (sd) => Math.max(0, Math.min(1, 0.5 - sd * S));
  for (const v of [1, 2, 3, 4, 5, 6, SEAL]) {
    const field = faceField(v), cx = cellOf(v) % FACE_ATLAS.cols, cy = Math.floor(cellOf(v) / FACE_ATLAS.cols);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const [p, d, l] = field((x + 0.5) / S - 0.5, (y + 0.5) / S - 0.5), o = ((cy * S + y) * W + cx * S + x) * 4, u = Math.min(p, d);
      open[y * S + x] = smooth(FACE.bevel, -FACE.bevel, u);
      map[o] = cov(p) * 255; map[o + 1] = cov(d) * 255; map[o + 2] = smooth(FACE.halo, -0.4 * FACE.halo, u) * 255; map[o + 3] = 255;
      nrm[o + 2] = Math.max(0, Math.min(1, -d / FACE.core)) * 255; nrm[o + 3] = cov(l) * 255;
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
export const FACE_PROGRAM_KEY = "glf-hazard-2";
/** The line of the resin shader this patch rewrites: the interior is not seen through an inlay. */
export const FACE_ANCHOR = "gl_FragColor.rgb += glInterior();";

/* Which atlas cell and which in-plane axes each face uses. The value on each axis is the die's FACE_NORMAL
   (math.mjs): 1 +Y, 6 -Y, 3 +X, 4 -X, 2 +Z, 5 -Z. glfTu x glfTv is the face's outward normal. */
const FACE_HEAD = /* glsl */ `
uniform sampler2D uGlfMap; uniform sampler2D uGlfNrm;
#ifndef USE_NORMALMAP_OBJECTSPACE
uniform mat3 normalMatrix;   // three declares it in a fragment shader only for object-space normal maps; it is set for every program by name
#endif
uniform vec3 uGlfPaper; uniform vec3 uGlfOne; uniform vec3 uGlfRed; uniform vec3 uGlfHot; uniform vec3 uGlfWall; uniform vec3 uGlfPlate;
uniform vec4 uGlfK;   // x faces on · y lit · z bleed · w roughness of an inlay
uniform vec4 uGlfS;   // x chamfer strength · y mip sharpen · z red on the other faces' pips when lit · w depth of the inlay's floor
uniform vec4 uGlfL;   // x lit: the plate goes to uGlfPlate · y lit: the hatch · z sealed (every side is the seal) · w the seal's cover
vec4 glfM = vec4(0.0); vec4 glfN = vec4(0.5, 0.5, 0.0, 0.0); vec3 glfTu = vec3(1.0, 0.0, 0.0); vec3 glfTv = vec3(0.0, 1.0, 0.0);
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
  float plate = step(max(abs(f.x), abs(f.y)), 0.45) * uGlfK.x;
  // the inlay sits on a floor sunk under the face: the opening is read where the eye ray enters, the floor where it lands
  vec3 vd = normalize(vLd); vec2 par = vec2(dot(vd, glfTu), dot(vd, glfTv)) / max(-dot(vd, cross(glfTu, glfTv)), 0.3) * uGlfS.w;
  vec4 top = textureGrad(uGlfMap, glfUv(cell, f), gx, gy) * plate, flo = textureGrad(uGlfMap, glfUv(cell, f + par), gx, gy) * plate;
  glfOpen = max(top.r, top.g);
  glfWallOne = top.g * (1.0 - max(flo.r, flo.g));
  glfM = vec4(flo.r * glfOpen * mix(1.0, uGlfL.w, uGlfL.z), flo.g * glfOpen, top.b, flo.b);
  glfN = textureGrad(uGlfNrm, glfUv(cell, f), gx, gy); glfN.xy = mix(vec2(0.5), glfN.xy, plate); glfN.zw *= plate;
}`;
const FACE_COLOR = /* glsl */ `
  glfSample();
  { float shade = mix(0.84, 1.0, smoothstep(0.72, 1.0, glfM.a));                 // an inlay is a little darker at its rim
    diffuseColor.rgb = mix(diffuseColor.rgb, uGlfWall, glfOpen);
    diffuseColor.rgb = mix(diffuseColor.rgb, uGlfPaper * shade, glfM.r);
    diffuseColor.rgb = mix(diffuseColor.rgb, uGlfOne * shade, glfM.g); }`;
const FACE_ROUGH = /* glsl */ `
  roughnessFactor = mix(roughnessFactor, uGlfK.w, glfOpen);`;
const FACE_NORMAL_GLSL = /* glsl */ `
  { vec2 gn = (glfN.xy * 2.0 - 1.0) * uGlfS.x;
    normal = normalize(normal + normalize(normalMatrix * glfTu) * gn.x + normalize(normalMatrix * glfTv) * gn.y); }`;
const FACE_LIGHT = /* glsl */ `gl_FragColor.rgb += glInterior() * (1.0 - glfOpen);
  { float lit = uGlfK.y, hot = smoothstep(0.35, 0.9, glfN.b);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(uGlfRed, uGlfHot, hot), glfM.g * lit);                                    // the stroke burns
    gl_FragColor.rgb = mix(gl_FragColor.rgb, uGlfRed * 0.6, glfWallOne * lit);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * mix(vec3(1.0), uGlfRed, 0.55) + uGlfRed * 0.1, glfM.r * lit * uGlfS.z);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, uGlfPlate * mix(0.8, 1.0, smoothstep(0.7, 1.0, glfM.a)), glfM.r * glfIsOne * lit * uGlfL.x);
    gl_FragColor.rgb += uGlfRed * (glfN.a * uGlfL.y + glfM.b * uGlfK.z) * lit * (1.0 - glfOpen); }`;

/**
 * Lay the faces into the resin shader. Call it inside the material's
 * onBeforeCompile AFTER the resin's own patch: it needs the resin's varyings
 * (`vLp` local position, `vLd` local eye ray, both in the fragment shader) and
 * its interior line (`FACE_ANCHOR`). Throws when either is missing, so a resin
 * shader that drifts fails loudly instead of drawing a die with no faces.
 */
export function patchFaceShader(shader) {
  let f = shader.fragmentShader;
  for (const need of [FACE_ANCHOR, "vLp", "vLd", "void main() {", "#include <color_fragment>", "#include <roughnessmap_fragment>", "#include <normal_fragment_maps>"])
    if (!f.includes(need)) throw new Error(`Tension Dice faces: the resin shader has no "${need}"`);
  f = f.replace("void main() {", `${FACE_HEAD}\nvoid main() {`)
    .replace("#include <color_fragment>", `#include <color_fragment>${FACE_COLOR}`)
    .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>${FACE_ROUGH}`)
    .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>${FACE_NORMAL_GLSL}`)
    .replace(FACE_ANCHOR, FACE_LIGHT);
  shader.fragmentShader = f;
  return shader;
}

/**
 * The faces for one renderer's look.
 *   THREE      the three.js namespace (r169)
 *   paper, red the two suite colours, as anything THREE.Color takes (INK_SIGNAL.paper, INK_SIGNAL.red)
 *   wall       the resin's wall colour, linear rgb (look.mjs RESIN.wall)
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
        uGlfPlate: { value: R.clone().lerp(hot, L.plateHot) },
        uGlfK: { value: new THREE.Vector4(1, lit && !blank ? 1 : 0, L.bleed, L.rough) },
        uGlfS: { value: new THREE.Vector4(L.normal, L.sharpen, L.litPaper, L.inset) },
        uGlfL: { value: new THREE.Vector4(1, L.hatch, blank ? 1 : 0, L.seal) },
      };
    },
    dispose() { map.dispose(); nrm.dispose(); },
  };
}
