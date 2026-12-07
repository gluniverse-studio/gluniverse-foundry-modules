/**
 * Tension Dice — the die itself: its geometry, its light and its material.
 * Pure of the world; needs a DOM only when a look is built (canvas textures).
 *
 * The look is "resin v2" (docs/TENSION_CLOCK.md): a smoked cast block. Its
 * faces are faces.mjs's: cut pips in paper, and on the 1 a hazard plate whose
 * stroke burns. Lit, the plate and the body flood red from inside. A 1 at rest
 * never looks lit: `lit` is a separate material set that only a roll's result
 * puts on. The faces are drawn by the resin's own shader, so a die is its blank
 * block: one material, two meshes.
 *
 * Two traps this file exists to hold. In three r169 a material's
 * `envMapIntensity` is ignored when the environment comes from
 * `scene.environment`, so every material here carries its own `envMap`. And
 * everything built from a renderer (the PMREM environment, compiled programs)
 * dies with its context, so a look belongs to ONE renderer and is rebuilt with
 * it: nothing GPU-side is cached at module scope.
 */
import * as THREE from "./three.mjs";
import { INK_SIGNAL } from "../../../../core/theme.mjs";
import { FACE_NORMAL } from "./math.mjs";
import { createFaces } from "./faces.mjs";

/** The slope of the brand's 115° cut: the core inside the block leans by it. */
const CUT = Math.tan((25 * Math.PI) / 180);

/* The suite's colours a die uses come from the Ink and Signal mirror (paper goes to faces.mjs). Everything else below is the resin's own
   material (smoke, body, rim), not a suite colour: it has no token and is tuned against the environment here. */
const red = () => new THREE.Color(INK_SIGNAL.red);
const RESIN = Object.freeze({
  body: [0.026, 0.028, 0.038],   // the block's surface colour under its gloss
  smoke: [0.19, 0.212, 0.268],   // what the inside scatters back
  rim: [0.52, 0.56, 0.66],       // the glint that holds its outline on ink
  wall: [0.03, 0.032, 0.04],     // the cut walls of an inlay (faces.mjs)
  room: [0.06, 0.064, 0.075],    // the studio the die reflects
  coolStrip: [0.8, 0.88, 1.0],
});
const C = (rgb, k = 1) => new THREE.Color(rgb[0] * k, rgb[1] * k, rgb[2] * k);

/**
 * A sealed die (a face this viewer may not see) is frosted: the resin goes satin and a
 * little milkier, so the die reads as plain on purpose rather than as a die with its
 * marks missing. It carries no mark at all (faces.mjs draws only a pane of frost).
 */
export const FROST = Object.freeze({ rough: 0.32, smoke: 1.3, env: 0.8 });

/** How dim each seated look is. Lit is the result of a roll and never a resting look. */
export const DIE_STATES = Object.freeze({ normal: {}, lit: { lit: true }, dim: { dim: 0.55 }, combat: { dim: 0.42 } });


const P2 = (x, y) => new THREE.Vector2(x, y);

/* ───────── geometry accumulator ───────── */
class Acc {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.col = []; }
  tri(M, a, b, c, ca = 1, cb = 1, cc = 1, na = null, nb = null, nc = null) {
    const va = new THREE.Vector3(a[0], a[1], 0.5 + a[2]).applyMatrix4(M), vb = new THREE.Vector3(b[0], b[1], 0.5 + b[2]).applyMatrix4(M), vc = new THREE.Vector3(c[0], c[1], 0.5 + c[2]).applyMatrix4(M);
    let n1, n2, n3;
    if (na) { n1 = new THREE.Vector3(...na).transformDirection(M); n2 = new THREE.Vector3(...nb).transformDirection(M); n3 = new THREE.Vector3(...nc).transformDirection(M); }
    else { n1 = n2 = n3 = vb.clone().sub(va).cross(vc.clone().sub(va)).normalize(); }
    this.pos.push(va.x, va.y, va.z, vb.x, vb.y, vb.z, vc.x, vc.y, vc.z);
    this.nor.push(n1.x, n1.y, n1.z, n2.x, n2.y, n2.z, n3.x, n3.y, n3.z);
    this.uv.push(a[0] + 0.5, a[1] + 0.5, b[0] + 0.5, b[1] + 0.5, c[0] + 0.5, c[1] + 0.5);
    for (const k of [ca, cb, cc]) this.col.push(k, k, k);
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    return g;
  }
}
function plate(acc, M, outer, holes) {
  const tris = THREE.ShapeUtils.triangulateShape(outer, holes), all = outer.concat(...holes);
  for (const [i, j, k] of tris) {
    const a = all[i]; let b = all[j], c = all[k];
    if ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) < 0) [b, c] = [c, b];
    acc.tri(M, [a.x, a.y, 0], [b.x, b.y, 0], [c.x, c.y, 0]);
  }
}

/* ───────── the die's shape ───────── */
const faceMatrix = (v) => new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), FACE_NORMAL[v]));
const SHAPE = Object.freeze({ bevel: { r: 0.105, k: 7 } });

function buildBevel(acc) { // rounded edges and corners, as a sphere-projected lattice around each face
  const { r, k } = SHAPE.bevel, h = 0.5, b = h - r, T = [];
  for (let j = k; j >= 0; j--) T.push(-(b + r * Math.tan(((j / k) * Math.PI) / 4)));
  for (let j = 0; j <= k; j++) T.push(b + r * Math.tan(((j / k) * Math.PI) / 4));
  const cl = (t) => Math.max(-b, Math.min(b, t));
  const vert = (i, j) => {
    const qx = T[i], qy = T[j], cx = cl(qx), cy = cl(qy), dx = qx - cx, dy = qy - cy, dz = r, e = Math.hypot(dx, dy, dz);
    return { p: [cx + (dx * r) / e, cy + (dy * r) / e, -r + (dz * r) / e], n: [dx / e, dy / e, dz / e] };
  };
  for (let v = 1; v <= 6; v++) {
    const M = faceMatrix(v);
    for (let i = 0; i < T.length - 1; i++) for (let j = 0; j < T.length - 1; j++) {
      if (i === k && j === k) continue;
      const a = vert(i, j), bb = vert(i + 1, j), c = vert(i + 1, j + 1), d = vert(i, j + 1);
      acc.tri(M, a.p, bb.p, c.p, 1, 1, 1, a.n, bb.n, c.n); acc.tri(M, a.p, c.p, d.p, 1, 1, 1, a.n, c.n, d.n);
    }
  }
}
/** { face, bevel }: the block. Its faces are drawn by the material (faces.mjs). */
function dieGeometry() {
  const acc = { face: new Acc(), bevel: new Acc() }, b = 0.5 - SHAPE.bevel.r;
  for (let v = 1; v <= 6; v++) plate(acc.face, faceMatrix(v), [P2(-b, -b), P2(b, -b), P2(b, b), P2(-b, b)], []);
  buildBevel(acc.bevel);
  return { face: acc.face.geo(), bevel: acc.bevel.geo() };
}

/* ───────── the resin: refract the eye ray at the surface, and light what it passes through inside the cube ─────────
   The block holds no shape any more (the 1 is a plate on the face, faces.mjs): what is seen inside is the smoke the
   ray crosses and, on a lit die, the glow of the core. Both are closed forms along the refracted ray, so there is no
   march and nothing to shed. */
const RESIN_HEAD = /* glsl */ `
uniform vec3 uCoreGlow; uniform vec3 uCoreCap; uniform vec3 uSmoke; uniform float uCoreAbs; uniform float uSmokeAbs;
uniform vec3 uRimCol; uniform float uRimPow;
float glSegDist(vec3 ro, vec3 rd, float tmax, vec3 a, vec3 b, out float tc) {
  vec3 ab = b - a, ao = ro - a;
  float d1 = dot(ab, ab), d2 = dot(ab, rd), d3 = dot(ab, ao), d4 = dot(rd, ao);
  float s = clamp((d3 - d4 * d2) / max(d1 - d2 * d2, 1.0e-5), 0.0, 1.0);
  tc = clamp(s * d2 - d4, 0.0, tmax);
  s = clamp((d3 + tc * d2) / d1, 0.0, 1.0);
  return length(ro + rd * tc - a - ab * s);
}
vec3 glInterior() {
  vec3 rd = normalize(vLd), n = normalize(vLn);
  vec3 rr = refract(rd, n, 0.667);
  if (dot(rr, rr) < 0.5) return vec3(0.0);
  rr = normalize(rr + vec3(1.0e-4, 1.3e-4, 0.7e-4));
  vec3 ro = vLp, tt = (sign(rr) * 0.5 - ro) / rr;
  float tExit = max(min(tt.x, min(tt.y, tt.z)), 0.0);
  // the core: a bar under the 1 face, leaning by the cut. Its glow falls off with the ray's distance from it.
  float tc; float sd = max(glSegDist(ro, rr, tExit, vec3(${(CUT * 0.255).toFixed(3)}, 0.17, -0.255), vec3(${(-CUT * 0.255).toFixed(3)}, 0.17, 0.255), tc) - 0.05, 0.0);
  float glow = exp(-uCoreAbs * 0.7 * tc) / (1.0 + sd * sd * 60.0 + sd * 7.0);
  vec3 outc = uSmoke * exp(-uSmokeAbs * tExit);
  outc += uCoreGlow * glow;
  { float fr = 1.0 - abs(dot(rd, n)); fr = pow(clamp(fr, 0.0, 1.0), uRimPow);
    outc += uRimCol * fr; }
  return min(outc, uCoreCap);
}`;
const VARYINGS = "varying vec3 vLp; varying vec3 vLd; varying vec3 vLn;";
/** Every uniform the resin program declares; the check holds the material to writing each one. The faces' own are faces.mjs FACE_UNIFORMS. */
export const RESIN_UNIFORMS = Object.freeze(["uCoreGlow", "uCoreCap", "uSmoke", "uCoreAbs", "uSmokeAbs", "uRimCol", "uRimPow"]);

function resinMaterial(base, uniforms, faces) {
  base.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>\n${VARYINGS}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vLp = position; vLn = normal;
        { vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz;
          vec3 wd = isOrthographic ? -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]) : wp - cameraPosition;
          vLd = wd * mat3(modelMatrix); }`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\n${VARYINGS}\n${RESIN_HEAD}`)
      .replace("#include <tonemapping_fragment>", "#include <tonemapping_fragment>\ngl_FragColor.rgb += glInterior();");
    faces.patch(sh);                                       // after the resin: it needs vLp, vLd and the interior line
  };
  base.customProgramCacheKey = () => `gltn-resin2|${faces.key}`;
  return base;
}

/* ───────── textures: all drawn here, nothing fetched ───────── */
function dishNormal(S = 128, dish = 0.035, dishB = 0.395) { // a faint convex face: the slope rises towards the edge
  const c = document.createElement("canvas"); c.width = c.height = S;
  const g = c.getContext("2d"), img = g.createImageData(S, S), d = img.data;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, u = x / S - 0.5, v = 0.5 - y / S;
    const sx = dish * Math.sin(Math.PI * Math.min(1, Math.abs(u) / dishB)) * Math.sign(u), sy = dish * Math.sin(Math.PI * Math.min(1, Math.abs(v) / dishB)) * Math.sign(v), l = 1 / Math.hypot(sx, sy, 1);
    d[i * 4] = (sx * l * 0.5 + 0.5) * 255; d[i * 4 + 1] = (sy * l * 0.5 + 0.5) * 255; d[i * 4 + 2] = (l * 0.5 + 0.5) * 255; d[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}
function radial(stops) {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d"), grd = g.createRadialGradient(64, 64, stops.r0 ?? 0, 64, 64, 64);
  for (const [at, a] of stops.at) grd.addColorStop(at, `rgba(255,255,255,${a})`);
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function wash() { // a wall lit from above
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d"), grd = g.createLinearGradient(0, 128, 0, 0);
  grd.addColorStop(0, "rgba(255,255,255,0.1)"); grd.addColorStop(1, "rgba(255,255,255,1)");
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The studio a die reflects: softboxes and strips around a dark room, baked to a PMREM for this renderer. */
function makeEnv(renderer, bin) {
  const s = new THREE.Scene(), soft = radial({ r0: 8, at: [[0, 1], [0.55, 0.8], [1, 0]] }), up = wash();
  bin.push(soft, up);
  const room = new THREE.Mesh(new THREE.BoxGeometry(60, 34, 60), new THREE.MeshBasicMaterial({ color: C(RESIN.room), side: THREE.BackSide }));
  room.position.y = 6; s.add(room);
  const panel = (w, h, pos, k, { tint = [1, 1, 1], map = null, look = [0, 0, 0] } = {}) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: C(tint, k), side: THREE.DoubleSide, map, transparent: !!map }));
    m.position.set(...pos); m.lookAt(...look); s.add(m);
  };
  panel(30, 28, [0, 14, -7], 2.6, { map: soft, look: [0, 0, -7] });     // ceiling softbox, reaching back: what a top face mirrors
  panel(44, 12, [0, 7, -24], 1.5, { map: up });                          // back wall wash
  panel(2.4, 20, [-15, 3, 10], 12);                                      // tall strip, front left: the streak
  panel(16, 14, [-20, 5, 3], 1.7, { map: soft });                        // big soft fill, left
  panel(1.4, 18, [15, 4, -8], 8, { tint: RESIN.coolStrip });             // cool strip, back right: rim
  panel(12, 10, [18, 4, 9], 0.9, { map: soft });                         // weaker fill, right
  panel(26, 6, [2, -1, 22], 1.2, { map: soft });                         // low front fill
  panel(5, 5, [12, 10, 12], 3.4);                                        // small square, front right
  const pm = new THREE.PMREMGenerator(renderer), rt = pm.fromScene(s, 0.01);
  pm.dispose();
  s.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  bin.push(rt);
  return rt.texture;
}

/**
 * Everything a die is drawn with, for one renderer. `die(state)` returns a
 * new group sharing this look's geometry and materials; `dispose()` frees all
 * of it (call it before the renderer goes).
 */
export function createLook(renderer) {
  const bin = [], mats = new Map(), geo = dieGeometry();
  const faces = createFaces(THREE, { paper: INK_SIGNAL.paper, red: INK_SIGNAL.red, wall: RESIN.wall, anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()) });
  const env = makeEnv(renderer, bin), dish = dishNormal(), haloTex = radial({ at: [[0, 1], [0.25, 0.42], [0.6, 0.1], [1, 0]] }), poolTex = radial({ at: [[0, 0.9], [0.35, 0.45], [1, 0]] });
  bin.push(dish, haloTex, poolTex, faces, ...Object.values(geo));
  const std = (o) => { const m = new THREE.MeshPhysicalMaterial({ envMap: env, ...o }); bin.push(m); return m; };

  function materials({ lit = false, dim = 1, blank = false } = {}) {
    const key = `${lit}|${dim}|${blank}`;
    if (mats.has(key)) return mats.get(key);
    const dark = new THREE.Color(0, 0, 0), core = !blank;
    // the core is not a mark (the 1 is the hazard plate on the face): it is only the glow inside a lit die
    const U = {
      uCoreGlow: { value: core && lit ? red().multiplyScalar(0.7) : dark.clone() },
      uCoreCap: { value: lit ? red() : new THREE.Color(1, 1, 1) },
      uRimCol: { value: lit ? red().multiplyScalar(0.3) : C(RESIN.rim, 0.62 * dim) }, uRimPow: { value: 2.6 },
      uSmoke: { value: C(RESIN.smoke, dim * (blank ? FROST.smoke : 1)) },
      uCoreAbs: { value: lit ? 1.1 : 5.5 }, uSmokeAbs: { value: 3.3 },
      ...faces.uniforms({ lit, dim, blank }),
    };
    const face = resinMaterial(std({ color: C(RESIN.body), roughness: blank ? FROST.rough : 0.06, metalness: 0, envMapIntensity: (lit ? 0.3 : 0.56) * dim * (blank ? FROST.env : 1), ior: 1.5, normalMap: dish }), U, faces);
    const set = { face, uniforms: U };
    mats.set(key, set);
    return set;
  }

  return {
    env,
    /** A die in one state: { lit, dim, blank }. */
    die(state = {}) {
      const g = geo, m = materials(state), group = new THREE.Group();
      const add = (name, mat, order) => {
        if (!g[name]) return;
        const mesh = new THREE.Mesh(g[name], mat);
        mesh.userData.casts = name === "face" || name === "bevel"; mesh.castShadow = mesh.userData.casts; mesh.receiveShadow = true; mesh.renderOrder = order;
        group.add(mesh);
      };
      add("face", m.face, 1); add("bevel", m.face, 2);
      if (state.lit) { // the bloom a lit core throws on the lens
        const mat = new THREE.SpriteMaterial({ map: haloTex, color: red().multiplyScalar(0.3), blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true, toneMapped: false });
        bin.push(mat);
        const s = new THREE.Sprite(mat); s.scale.setScalar(2.2); s.renderOrder = 20; s.position.set(0, 0.56, 0); group.add(s);
      }
      return group;
    },
    /** The pool of red light a lit die lays on what is under it (additive, on the ground). */
    pool() {
      const mat = new THREE.MeshBasicMaterial({ map: poolTex, color: red().multiplyScalar(0.3), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false });
      bin.push(mat);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat); m.rotation.x = -Math.PI / 2; m.renderOrder = -5;
      bin.push(m.geometry);
      return m;
    },
    /** The colour of the light a lit die throws on its neighbours. */
    glowColor: () => red(),
    /** Every uniform object of every material built so far, for the check. */
    uniformSets: () => [...mats.values()].map((m) => m.uniforms),
    dispose() { for (const o of bin) o.dispose?.(); bin.length = 0; mats.clear(); },
  };
}
