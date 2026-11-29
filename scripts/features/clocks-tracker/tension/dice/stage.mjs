/**
 * Tension Dice — the scene: one three.js renderer over the whole viewport,
 * drawn only when something changed. Pure of the world.
 *
 * World units are thrown-die edges (`U` CSS px each), so the lights, the pools
 * and the shadows are tuned once; a seated die is the same die scaled down to
 * its Socket. The camera is orthographic in screen pixels, tilted off the
 * vertical, so a point on the ground maps to a pixel by plain arithmetic
 * (`ground2` / `screenOf`) and the HUD's Sockets can be handed over in CSS px.
 *
 * What a die IS (which Socket, which face, which look, where it was last
 * placed) is kept apart from what draws it. A lost WebGL context stays lost on
 * its canvas, so `teardown()` throws every GPU object away and `build()` makes
 * them again on a new canvas, from that state.
 */
import * as THREE from "./three.mjs";
import { TILT_DEG, UNIT_PX, SOCKETS } from "./const.mjs";
import { V3, UP, QY, D2R, isFace, seatQuat } from "./math.mjs";
import { createLook, DIE_STATES, MARCH_STEPS } from "./look.mjs";

const TILT = TILT_DEG * D2R, CT = Math.cos(TILT), SN = Math.sin(TILT);
/** The key light's strength, and how far it drops while 1s are lit so their red carries. */
const KEY = 1.9, KEY_UNDER_RED = 0.8;
const SHADOW_MAP = Object.freeze({ full: 4096, shed: 1024 });
/** The quarter turn each Socket's die rests at, so six seated dice do not look stamped. */
const SEAT_TURNS = Object.freeze([0, 1, 3, 2, 1, 0]);
export const seatTurn = (k) => SEAT_TURNS[((k % SOCKETS) + SOCKETS) % SOCKETS];

const _q = new THREE.Quaternion(), _up = new THREE.Vector3();

/** One Tension Die: its place on the clock and, while a context lives, the meshes that draw it. */
export class Die {
  constructor(stage, { k = -1, value = 1, lq = null, look = "normal", frame = null } = {}) {
    this.stage = stage; this.k = k; this.value = value; this.blank = !isFace(value); this.frame = frame;
    this.lq = lq ? lq.clone() : seatQuat(value, seatTurn(Math.max(0, k)));
    this.look = look; this.visible = true; this.pose = null; this.g = null; this.vars = {}; this.pool = null; this.glow = null;
    this.busy = false;   // a track is placing it this frame: the dial's recoil leaves it alone
    this.loose = false;  // it has left its Socket for the band (a Clearing)
    if (stage.gl) this.mount();
  }
  mount() {
    const gl = this.stage.gl;
    this.g = new THREE.Group(); this.vars = {}; this.pool = null; this.glow = null;
    gl.scene.add(this.g);
    const look = this.look; this.look = null; this.setLook(look);
    this.g.visible = this.visible;
    if (this.pose) { const o = this.pose; this.place(o.p, o.q, o.size, o.k, o.sq); }
  }
  /** Forget the meshes (the context is gone); keep what the die is. */
  unmount() { this.g = null; this.vars = {}; this.pool = null; this.glow = null; }
  setLook(look) {
    if (this.blank && look === "lit") look = "dim";            // a face nobody may see cannot light
    if (this.look === look) return;
    this.look = look;
    const gl = this.stage.gl; if (!gl || !this.g) return;
    if (!this.vars[look]) {
      const v = (this.vars[look] = gl.look.die({ ...DIE_STATES[look], blank: this.blank }));
      if (!this.stage.castShadows) v.traverse((o) => { o.castShadow = false; });
      this.g.add(v);
    }
    for (const [name, v] of Object.entries(this.vars)) v.visible = name === look;
    const lit = look === "lit";
    if (lit && !this.pool) { this.pool = gl.look.pool(); gl.scene.add(this.pool); }
    // the red a lit die throws on its neighbours comes from a fixed pool of lights: adding one would recompile every material
    if (lit && !this.glow) { this.glow = gl.glows.find((g) => !g.userData.owner) ?? null; if (this.glow) this.glow.userData.owner = this; }
    if (!lit && this.glow) { this.glow.userData.owner = null; this.glow.intensity = 0; this.glow = null; }
    this.syncExtras(); this.stage.dirty = true;
  }
  /** p: the die's centre (world). size: its edge (world). k: a draw-only scale (the pull towards the eye). sq: squash. */
  place(p, q, size, k = 1, sq = 1) {
    const o = (this.pose ??= { p: V3(), q: new THREE.Quaternion(), size: 1, k: 1, sq: 1 });
    o.p.copy(p); o.q.copy(q); o.size = size; o.k = k; o.sq = sq;
    this.stage.dirty = true;
    if (!this.g) return;
    this.g.position.copy(p); this.g.quaternion.copy(q); this.g.scale.setScalar(Math.max(1e-4, size * k));
    if (sq !== 1) { // squash along the vertical: the die's own axis that points up takes it, the other two bulge
      const l = _up.set(0, 1, 0).applyQuaternion(_q.copy(q).invert()), ax = Math.abs(l.x), ay = Math.abs(l.y), az = Math.abs(l.z), b = 1 + (1 - sq) * 0.6, s = this.g.scale;
      s.set(s.x * (ax > ay && ax > az ? sq : b), s.y * (ay >= ax && ay >= az ? sq : b), s.z * (az > ax && az > ay ? sq : b));
    }
    this.syncExtras();
  }
  syncExtras() {
    if (!this.pose) return;
    const p = this.pose.p, s = this.pose.size, k = this.pose.k, lit = this.look === "lit" && this.visible;
    if (this.pool) { this.pool.visible = lit; this.pool.position.set(p.x, 0.004 * s, p.z + 0.15 * s); this.pool.scale.setScalar(3.8 * s * k); }
    if (this.glow) { this.glow.position.set(p.x, p.y + 1.4 * s, p.z + 0.2 * s); this.glow.intensity = lit ? 1.3 * s ** 1.8 : 0; this.glow.distance = 5 * s; }
  }
  show(v) { this.visible = v; if (this.g) this.g.visible = v; this.syncExtras(); this.stage.dirty = true; }
  dispose() {
    const scene = this.stage.gl?.scene;
    if (scene) for (const o of [this.g, this.pool]) if (o) scene.remove(o);
    if (this.glow) { this.glow.userData.owner = null; this.glow.intensity = 0; }
    this.unmount(); this.stage.dirty = true;
  }
}

export class DiceStage {
  constructor() {
    this.gl = null;                 // { renderer, canvas, scene, cam, key, ground, glows, look } while a context lives
    this.dice = [];                 // by Socket; holes are null
    this.extra = null;              // the single die of an empty clock
    this.sockets = []; this.hub = null;
    this.W = 1920; this.H = 1080; this.U = UNIT_PX; this.ratio = 1;
    this.punch = { s: 1, dx: 0, dy: 0, x: 0, z: 0 }; this.shx = 0; this.shy = 0;
    this.dirty = false; this.frames = 0; this.shadowMode = "hud";
    this.castShadows = true; this.shadowSize = SHADOW_MAP.full; this.march = MARCH_STEPS.full; this.underRed = false;
  }

  /* ── the context ── */
  /** Make the renderer and everything drawn with it, on `canvas`. Throws if no WebGL2 context can be had. */
  build(canvas) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: "high-performance" });
    renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1;
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setClearColor(0x000000, 0);
    const look = createLook(renderer), scene = new THREE.Scene();
    const key = new THREE.DirectionalLight(0xffffff, KEY);
    key.castShadow = true; key.shadow.mapSize.set(this.shadowSize, this.shadowSize); key.shadow.bias = -0.0005; key.shadow.normalBias = 0.02;
    scene.add(key, key.target);
    const rim = new THREE.DirectionalLight(new THREE.Color(0.8, 0.87, 1), 0.9); rim.position.set(8, 5, -9); scene.add(rim);
    const glows = [0, 1, 2].map(() => { const g = new THREE.PointLight(look.glowColor(), 0, 5, 1.8); g.position.set(0, 50, 0); scene.add(g); return g; });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.ShadowMaterial({ opacity: 0.62 }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; ground.visible = this.castShadows; scene.add(ground);
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.5, 300);
    this.gl = { renderer, canvas, scene, cam, key, ground, glows, look, L: V3(-5, 12, 7).normalize() };
    look.setMarch(this.march);
    this.layout(this.W, this.H, this.ratio);
    for (const d of this.all()) d.mount();
    this.setUnderRed(this.underRed);
    this.warm();
    this.restAll();
  }
  /** Build and compile every look of the die now, so the first lit or dimmed die does not stall a frame mid-throw. */
  warm() {
    const gl = this.gl; if (!gl) return;
    const g = new THREE.Group();
    for (const st of Object.values(DIE_STATES)) g.add(gl.look.die(st));
    g.add(gl.look.die({ blank: true }), gl.look.pool());
    g.scale.setScalar(1e-3); g.position.set(0, -50, 0);
    gl.scene.add(g);
    try { gl.renderer.compile(gl.scene, gl.cam); } catch { /* compiled on the first draw instead */ }
    gl.scene.remove(g);
  }
  /** Free the context and every GPU object. The dice keep what they are. */
  teardown() {
    const gl = this.gl; if (!gl) return;
    this.gl = null;
    for (const d of this.all()) d.unmount();
    try {
      gl.look.dispose(); gl.ground.geometry.dispose(); gl.ground.material.dispose(); gl.key.shadow.map?.dispose(); gl.renderer.dispose();
      if (!gl.renderer.getContext().isContextLost()) gl.renderer.forceContextLoss();   // give the slot back now, not at garbage collection
    } catch { /* already gone */ }
  }
  all() { return [...this.dice.filter(Boolean), ...(this.extra ? [this.extra] : [])]; }

  /* ── the screen ── */
  /** W, H: the viewport (CSS px). ratio: buffer pixels per CSS px. */
  layout(W, H, ratio) {
    this.W = W; this.H = H; this.ratio = ratio; this.U = UNIT_PX * (H / 1080);
    const gl = this.gl; if (!gl) return;
    gl.renderer.setPixelRatio(ratio); gl.renderer.setSize(W, H, false);
    const c = gl.cam, hw = W / 2 / this.U, hh = H / 2 / this.U;
    c.left = -hw - this.shx / this.U; c.right = hw - this.shx / this.U; c.top = hh + this.shy / this.U; c.bottom = -hh + this.shy / this.U;
    c.position.set(0, CT * 120, SN * 120); c.up.set(0, 0, -1); c.lookAt(0, 0, 0); c.updateProjectionMatrix(); c.updateMatrixWorld();
    this.fitShadow(this.shadowMode);
    this.dirty = true;
  }
  /** The ground point under a die whose centre, `lift` above the ground, draws at screen (sx, sy). */
  ground2(sx, sy, lift = 0) { return V3((sx - this.W / 2) / this.U, 0, ((sy - this.H / 2) / this.U + lift * SN) / CT); }
  /** Where a world point draws (CSS px). */
  screenOf(p) { return [this.W / 2 + p.x * this.U, this.H / 2 + (p.z * CT - p.y * SN) * this.U]; }
  /** A length on the ground, front to back, as it draws (CSS px per world unit). */
  get depthPx() { return this.U * CT; }

  /* ── the clock ── */
  /** sockets: [{ x, y, angle, size }] in CSS px (size: a seated die's edge). hub: { x, y, size }. */
  setSockets(sockets, hub) {
    this.socketPx = sockets.map((s) => ({ ...s })); this.hubPx = hub ? { ...hub } : null;
    this.sockets = sockets.map((s) => { const size = s.size / this.U; return { origin: this.ground2(s.x, s.y, size / 2), yaw: -(s.angle ?? 0) * D2R, size }; });
    this.hub = hub ? ((size) => ({ origin: this.ground2(hub.x, hub.y, size / 2), yaw: 0, size }))(hub.size / this.U) : null;
    this.restAll();
  }
  /** The Sockets again from their pixels (the viewport changed, so a pixel is a different length). */
  resockets() { if (this.socketPx) this.setSockets(this.socketPx, this.hubPx); }
  /** A pose in a Socket's frame, in the world. The dial's recoil (setPunch) is applied here, so every seated die follows it. */
  toWorld(fr, lp, lq) {
    const P = this.punch, c = this.hub?.origin, o = fr.origin.clone();
    let size = fr.size;
    if (c && (P.s !== 1 || P.x || P.z)) { o.sub(c).multiplyScalar(P.s).add(c); o.x += P.x; o.z += P.z; size *= P.s; }
    return { p: lp.clone().applyAxisAngle(UP, fr.yaw).multiplyScalar(size).add(o), q: QY(fr.yaw).multiply(lq), size };
  }
  frameOf(d) { return d.frame ?? this.sockets[d.k] ?? null; }
  rest(d) { const fr = this.frameOf(d); if (!fr) return; const w = this.toWorld(fr, V3(0, 0.5, 0), d.lq); d.place(w.p, w.q, w.size); }
  restAll() { for (const d of this.dice) if (d && !d.loose) this.rest(d); this.fitShadow(this.shadowMode); this.dirty = true; }
  /** The dial recoils: a scale about its centre and a shove, in CSS px. Seated dice go with it. */
  setPunch(s = 1, dx = 0, dy = 0) {
    const P = this.punch; if (P.s === s && P.dx === dx && P.dy === dy) return;
    Object.assign(P, { s, dx, dy, x: dx / this.U, z: dy / this.U / CT });
    for (const d of this.dice) if (d && !d.loose && !d.busy) this.rest(d);
    this.dirty = true;
  }
  /** Shake: every die moves by (dx, dy) CSS px. The camera's window moves; nothing is placed again. */
  setShake(dx = 0, dy = 0) {
    if (this.shx === dx && this.shy === dy) return;
    this.shx = dx; this.shy = dy;
    const c = this.gl?.cam;
    if (c) { const hw = this.W / 2 / this.U, hh = this.H / 2 / this.U, ox = dx / this.U, oy = dy / this.U; c.left = -hw - ox; c.right = hw - ox; c.top = hh + oy; c.bottom = -hh + oy; c.updateProjectionMatrix(); }
    this.dirty = true;
  }
  /** Seat dice at once, no motion: values[k] for each Socket (anything not 0-6 leaves it empty; 0 is a blank die). */
  setSeated(values, look = "normal") {
    for (const d of this.dice) d?.dispose();
    this.extra?.dispose(); this.extra = null;
    this.dice = [];
    values.slice(0, SOCKETS).forEach((v, k) => { if (Number.isInteger(v) && v >= 0 && v <= 6) this.dice[k] = new Die(this, { k, value: v, look }); });
    this.restAll();
  }
  setLook(look, only = null) { for (const d of this.dice) if (d && (!only || only(d))) d.setLook(look); this.dirty = true; }
  values() { return Array.from({ length: SOCKETS }, (_, k) => this.dice[k]?.value ?? null); }
  count() { return this.dice.filter(Boolean).length; }

  /* ── light ── */
  /** Shadows are fitted to where the dice are: around the dial, or the whole screen for a throw. */
  fitShadow(mode) {
    this.shadowMode = mode;
    const gl = this.gl; if (!gl) return;
    let cx = 0, cz = 0, ext = 8, ref = 1;
    if (mode === "hud" && this.sockets.length) {
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (const s of this.sockets) { x0 = Math.min(x0, s.origin.x); x1 = Math.max(x1, s.origin.x); z0 = Math.min(z0, s.origin.z); z1 = Math.max(z1, s.origin.z); }
      ref = this.sockets[0].size; cx = (x0 + x1) / 2; cz = (z0 + z1) / 2; ext = Math.max(x1 - x0, z1 - z0) / 2 + ref * 7;
    } else ext = Math.max(this.W / this.U, this.H / this.U / CT) * 0.56;
    const k = gl.key; k.target.position.set(cx, 0, cz); k.position.copy(k.target.position).addScaledVector(gl.L, 60);
    const c = k.shadow.camera; c.left = -ext; c.right = ext; c.top = ext; c.bottom = -ext; c.near = 1; c.far = 140; c.updateProjectionMatrix();
    k.shadow.normalBias = 0.02 * Math.min(1, ref * 1.6); k.target.updateMatrixWorld();
    gl.renderer.shadowMap.needsUpdate = true;
    this.dirty = true;
  }
  /** While 1s are lit the key drops, so their red carries. */
  setUnderRed(on) { this.underRed = on; if (this.gl) this.gl.key.intensity = on ? KEY * KEY_UNDER_RED : KEY; this.dirty = true; }

  /* ── what the frame budget may take ── */
  /** `shadowDetail`: the shadow map at 4096, or 1024. */
  setShadowDetail(full) {
    const size = full ? SHADOW_MAP.full : SHADOW_MAP.shed; if (size === this.shadowSize) return;
    this.shadowSize = size;
    const k = this.gl?.key; if (!k) return;
    k.shadow.mapSize.set(size, size); k.shadow.map?.dispose(); k.shadow.map = null;
    this.gl.renderer.shadowMap.needsUpdate = true; this.dirty = true;
  }
  /** `shadows`: nothing casts and the ground receives nothing. The light keeps its shadow, so no program recompiles. */
  setShadows(on) {
    if (on === this.castShadows) return;
    this.castShadows = on;
    const gl = this.gl; if (!gl) return;
    gl.ground.visible = on;
    for (const d of this.all()) for (const v of Object.values(d.vars)) v.traverse((o) => { if (o.isMesh) o.castShadow = on && !!o.userData.casts; });
    gl.renderer.shadowMap.autoUpdate = on; gl.renderer.shadowMap.needsUpdate = true;   // one last pass empties the map
    this.dirty = true;
  }
  /** `interior`: the resin's inner march at full length, or a third of it. */
  setInterior(full) { this.march = full ? MARCH_STEPS.full : MARCH_STEPS.shed; this.gl?.look.setMarch(this.march); this.dirty = true; }

  /** Draw. The caller has asked its surface first (`Surfaces.use()`). */
  render() {
    const gl = this.gl; if (!gl) return false;
    gl.renderer.render(gl.scene, gl.cam);
    this.dirty = false; this.frames++;
    return true;
  }
}
