/** Graphite Tension Dice. A shared shell, engraved faces and a studio reflection. */
import * as THREE from "./three.mjs";
import { INK_SIGNAL } from "../../../../core/theme.mjs";
import { graphiteBlock } from "./block.mjs";
import { createFaces } from "./faces.mjs";

const red = () => new THREE.Color(INK_SIGNAL.red);
const GRAPHITE = Object.freeze({
  body: [0.021, 0.024, 0.031],
  wall: [0.021, 0.022, 0.03],
  room: [0.06, 0.064, 0.075],
  coolStrip: [0.8, 0.88, 1.0],
});
const C = (rgb, k = 1) => new THREE.Color(rgb[0] * k, rgb[1] * k, rgb[2] * k);
export const FROST = Object.freeze({ rough: 0.45, lift: 1.25, env: 0.8 });
/** How dim each seated look is. Lit is the result of a roll and never a resting look. */
export const DIE_STATES = Object.freeze({ normal: {}, lit: { lit: true }, dim: { dim: 0.55 }, combat: { dim: 0.42 } });

/** One material variant per visibility/lighting state, all sharing a program. */
export function graphiteMaterial(env, faces, { dim = 1, blank = false, lit = false } = {}) {
  const material = new THREE.MeshStandardMaterial({
    envMap: env, envMapIntensity: 0.48 * dim * (blank ? FROST.env : 1),
    color: C(GRAPHITE.body, dim * (blank ? FROST.lift : 1)),
    roughness: blank ? FROST.rough : 0.38, metalness: 0.23,
  });
  const uniforms = faces.uniforms({ lit, dim, blank });
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    faces.patch(shader);
  };
  material.customProgramCacheKey = () => faces.key;
  return { material, uniforms };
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
  const room = new THREE.Mesh(new THREE.BoxGeometry(60, 34, 60), new THREE.MeshBasicMaterial({ color: C(GRAPHITE.room), side: THREE.BackSide }));
  room.position.y = 6; s.add(room);
  const panel = (w, h, pos, k, { tint = [1, 1, 1], map = null, look = [0, 0, 0] } = {}) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: C(tint, k), side: THREE.DoubleSide, map, transparent: !!map }));
    m.position.set(...pos); m.lookAt(...look); s.add(m);
  };
  panel(30, 28, [0, 14, -7], 2.6, { map: soft, look: [0, 0, -7] });     // ceiling softbox, reaching back: what a top face mirrors
  panel(44, 12, [0, 7, -24], 1.5, { map: up });                          // back wall wash
  panel(2.4, 20, [-15, 3, 10], 12);                                      // tall strip, front left: the streak
  panel(16, 14, [-20, 5, 3], 1.7, { map: soft });                        // big soft fill, left
  panel(1.4, 18, [15, 4, -8], 8, { tint: GRAPHITE.coolStrip });             // cool strip, back right: rim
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
  const bin = [], mats = new Map(), geo = graphiteBlock();
  const faces = createFaces(THREE, { paper: INK_SIGNAL.paper, red: INK_SIGNAL.red, wall: GRAPHITE.wall, anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()) });
  const env = makeEnv(renderer, bin);
  const haloTex = radial({ at: [[0, 1], [0.25, 0.42], [0.6, 0.1], [1, 0]] });
  const poolTex = radial({ at: [[0, 0.9], [0.35, 0.45], [1, 0]] });
  const glow = { blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false };
  const halo = new THREE.SpriteMaterial({ ...glow, map: haloTex, color: red().multiplyScalar(0.12), depthTest: false });
  const pool = new THREE.MeshBasicMaterial({ ...glow, map: poolTex, color: red().multiplyScalar(0.3) });
  const plane = new THREE.PlaneGeometry(1, 1);
  bin.push(geo, faces, haloTex, poolTex, halo, pool, plane);

  return {
    env,
    die({ lit = false, dim = 1, blank = false } = {}) {
      const key = `${lit}|${dim}|${blank}`;
      if (!mats.has(key)) {
        const variant = graphiteMaterial(env, faces, { lit, dim, blank });
        mats.set(key, variant);
        bin.push(variant.material);
      }
      const group = new THREE.Group(), mesh = new THREE.Mesh(geo, mats.get(key).material);
      mesh.userData.casts = mesh.castShadow = mesh.receiveShadow = true;
      mesh.renderOrder = 1;
      group.add(mesh);
      if (lit && !blank) {
        const s = new THREE.Sprite(halo);
        s.scale.setScalar(2.2); s.renderOrder = 20; s.position.set(0, 0.56, 0);
        group.add(s);
      }
      return group;
    },
    pool() {
      const m = new THREE.Mesh(plane, pool);
      m.rotation.x = -Math.PI / 2; m.renderOrder = -5;
      return m;
    },
    /** The colour of the light a lit die throws on its neighbours. */
    glowColor: () => red(),
    /** Every uniform object of every material built so far, for the check. */
    uniformSets: () => [...mats.values()].map((m) => m.uniforms),
    dispose() { for (const o of bin) o.dispose?.(); bin.length = 0; mats.clear(); },
  };
}
