/**
 * Cutscene — the data and the maths. PURE: no `game`, `foundry`, `canvas`,
 * DOM or Hooks, so the check tool and the preview import it as is.
 *
 *   Cutscene { id, name, panels: Panel[], audience: Audience, sound: { src, volume } | null }
 *   Panel    { id, src, eyebrow, title, line, seconds (0 = Hold), move: { kind, dir }, focus: { x, y } }
 *   Audience { everyone, stream, users: userId[], actors: actorId[] }
 *
 * Every normaliser is total: any input gives a well-formed value, so a library
 * written by an older build, a hand-edited setting or a forged socket payload
 * all read the same way.
 *
 * `actors` is reserved: v1 chooses players by their user chip (labelled with
 * their character), but an actor's owners resolve through `resolveAudience`
 * already, so a later builder can offer actors without a data change.
 */

import { CAMERA, DIRS, MOVES, SECONDS_MAX, VIDEO_RE, WIPE } from "./constants.mjs";

const str = (v, max = 400) => (typeof v === "string" ? v.slice(0, max) : "");
const num = (v, lo, hi, d) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};
const ids = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === "string" && x))] : []);
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const validId = (v) => typeof v === "string" && ID_RE.test(v);

/** A fresh random id (16 base-62 characters, Foundry's shape). */
export function newId() {
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let s = "";
  for (let i = 0; i < 16; i++) s += abc[Math.floor(Math.random() * abc.length)];
  return s;
}

export const isVideo = (src) => VIDEO_RE.test(String(src ?? ""));

export function normaliseMove(m) {
  const kind = MOVES.includes(m?.kind) ? m.kind : "push";
  const dir = DIRS.includes(m?.dir) ? m.dir : "right";
  return { kind, dir };
}

export function normaliseFocus(f) {
  return { x: num(f?.x, 0, 1, 0.5), y: num(f?.y, 0, 1, 0.5) };
}

export function normalisePanel(p) {
  return {
    id: validId(p?.id) ? p.id : newId(),
    src: str(p?.src, 2000).trim(),
    eyebrow: str(p?.eyebrow, 120),
    title: str(p?.title, 200),
    line: str(p?.line, 600),
    // 0 is Hold: the panel waits for the GM. The default, because the GM narrates
    // live and a vision that ends mid-sentence is the worst failure.
    seconds: Math.round(num(p?.seconds, 0, SECONDS_MAX, 0)),
    move: normaliseMove(p?.move),
    focus: normaliseFocus(p?.focus),
  };
}

export function normaliseAudience(a) {
  return {
    everyone: a?.everyone === true,
    stream: a?.stream === true,
    users: ids(a?.users),
    actors: ids(a?.actors),
  };
}

export const isEmptyAudience = (a) => {
  const n = normaliseAudience(a);
  return !n.everyone && !n.stream && !n.users.length && !n.actors.length;
};

export function normaliseSound(s) {
  const src = str(s?.src, 2000).trim();
  return src ? { src, volume: num(s?.volume, 0, 1, 0.8) } : null;
}

export function normaliseCutscene(c) {
  const seen = new Set();
  const panels = (Array.isArray(c?.panels) ? c.panels : []).map(normalisePanel).map((p) => {
    // ids must be unique: every builder control resolves its panel by id
    if (seen.has(p.id)) p.id = newId();
    seen.add(p.id);
    return p;
  });
  return {
    id: validId(c?.id) ? c.id : newId(),
    name: str(c?.name, 120),
    panels,
    // A new Cutscene reaches nobody until the GM chooses: Everyone as a default
    // is one click from broadcasting a private vision.
    audience: normaliseAudience(c?.audience),
    sound: normaliseSound(c?.sound),
  };
}

export function normaliseLibrary(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).map(normaliseCutscene).map((c) => {
    if (seen.has(c.id)) c.id = newId();
    seen.add(c.id);
    return c;
  });
}

/** Panels that can be shown (they have a picture). */
export const playablePanels = (c) => (c?.panels ?? []).filter((p) => !!p.src);

/* ── Audience ───────────────────────────────────────────────────────────── */

/**
 * The user ids an Audience reaches. GMs who see the truth are never in it (they
 * get the Monitor); the stream login is in it only through `stream`.
 *
 * @param {object} audience
 * @param {{ id: string, isGM: boolean, isStream: boolean }[]} users  every user in the world
 * @param {(actorId: string) => string[]} [ownersOf]  the user ids owning an actor
 * @returns {string[]}
 */
export function resolveAudience(audience, users, ownersOf = () => []) {
  const a = normaliseAudience(audience);
  const byId = new Map((users ?? []).map((u) => [u.id, u]));
  const out = new Set();
  const isPlayer = (u) => !!u && !u.isGM && !u.isStream;
  if (a.everyone) for (const u of byId.values()) if (isPlayer(u)) out.add(u.id);
  if (a.stream) for (const u of byId.values()) if (u.isStream) out.add(u.id);
  for (const id of a.users) if (isPlayer(byId.get(id))) out.add(id);
  for (const actorId of a.actors) for (const id of ownersOf(actorId) ?? []) if (isPlayer(byId.get(id))) out.add(id);
  return [...out];
}

/* ── The clock ──────────────────────────────────────────────────────────── */

/**
 * Where a Run stands at server time `now`, from the panel the GM last put up
 * (`index`, begun at `at`). Timed panels advance on their own; a Hold stops the
 * clock; a timed last panel ends the Run. Panel lengths are content, not
 * motion, so they are never motion-scaled.
 *
 * @returns {{ index: number, at: number, ended: boolean }}
 */
export function clockAt(panels, index, at, now) {
  const n = panels?.length ?? 0;
  if (!n) return { index: 0, at, ended: true };
  let i = Math.min(n - 1, Math.max(0, Math.trunc(Number(index) || 0)));
  let t = Number.isFinite(at) ? at : now;
  for (;;) {
    const s = panels[i].seconds;
    if (!(s > 0)) return { index: i, at: t, ended: false };
    const end = t + s * 1000;
    if (now < end) return { index: i, at: t, ended: false };
    if (i === n - 1) return { index: i, at: t, ended: true };
    i += 1;
    t = end;
  }
}

/** Milliseconds until the clock next changes on its own, or null (a Hold). */
export function msToNext(panels, index, at, now) {
  const c = clockAt(panels, index, at, now);
  if (c.ended) return null;
  const s = panels[c.index].seconds;
  return s > 0 ? Math.max(0, c.at + s * 1000 - now) : null;
}

/* ── The camera ─────────────────────────────────────────────────────────── */

/**
 * The camera's keyframes for one panel: from and to transforms of the picture
 * (scale about the focus point, then a translate as a fraction of the frame),
 * and how long the move runs. A pan is clamped so no edge of the picture ever
 * shows: scaling by s about origin o leaves o·(s−1) of margin on the near side
 * and (1−o)·(s−1) on the far side.
 *
 * @returns {{ from: {s,tx,ty}, to: {s,tx,ty}, ms: number }}
 */
export function cameraFor(panel, { video = false } = {}) {
  const move = panel?.move ?? { kind: "none" };
  const f = normaliseFocus(panel?.focus);
  const timedMs = panel?.seconds > 0 ? panel.seconds * 1000 : 0;
  const still = { s: 1, tx: 0, ty: 0 };
  if (video || move.kind === "none") return { from: still, to: still, ms: 0 };
  if (move.kind === "push") {
    if (timedMs) return { from: { s: CAMERA.pushFrom, tx: 0, ty: 0 }, to: { s: CAMERA.pushTo, tx: 0, ty: 0 }, ms: timedMs };
    const ms = ((CAMERA.holdCap - CAMERA.pushFrom) / CAMERA.holdRate) * 1000;
    return { from: { s: CAMERA.pushFrom, tx: 0, ty: 0 }, to: { s: CAMERA.holdCap, tx: 0, ty: 0 }, ms };
  }
  // pan: the camera travels in `dir`, so the picture moves the other way
  const s = CAMERA.panScale;
  const ms = timedMs || CAMERA.panHoldMs;
  const horizontal = move.dir === "left" || move.dir === "right";
  const o = horizontal ? f.x : f.y;
  const near = o * (s - 1);          // room to move the picture towards + (shows its left/top side)
  const far = (1 - o) * (s - 1);     // room to move it towards −
  const plus = Math.min(CAMERA.panReach, near);
  const minus = Math.min(CAMERA.panReach, far);
  // camera right/down → picture travels from + to −
  const forward = move.dir === "right" || move.dir === "down";
  const a = forward ? plus : -minus;
  const b = forward ? -minus : plus;
  const from = horizontal ? { s, tx: a, ty: 0 } : { s, tx: 0, ty: a };
  const to = horizontal ? { s, tx: b, ty: 0 } : { s, tx: 0, ty: b };
  return { from, to, ms };
}

/* ── The 115° slab wipe ─────────────────────────────────────────────────── */

/**
 * How far the top of a 115° edge sits AHEAD of its foot, for a frame `h`
 * tall. The edge leans like the brand's tags (their right edge runs from the
 * top right down to the left, `/`).
 */
export const slantOffset = (h) => h * Math.tan(((WIPE.slant - 90) * Math.PI) / 180);

/**
 * The wipe's geometry for a frame w × h, travelling left to right (the player
 * mirrors it for a step back). `e` is the x of the reveal edge's FOOT; its top
 * is at `e + s`. Behind the edge is the new picture; ahead of it the
 * film-black slab, then the leading paper slab. Every shape is a list of
 * [x, y] points in px.
 */
export function wipeGeometry(w, h) {
  const s = slantOffset(h);
  const black = WIPE.black * w;
  const paper = WIPE.paper * w;
  const lo = -2;
  const hi = w + s + black + paper + 2;
  return {
    w, h, s, black, paper,
    // start: the whole slab train is off the left edge (its top right corner at 0);
    // end: the black slab's foot has cleared the right edge
    e0: -(black + paper + s),
    e1: w,
    /** everything left of the edge (what is revealed). */
    reveal: (e) => [[lo + Math.min(0, e), 0], [e + s, 0], [e, h], [lo + Math.min(0, e), h]],
    /** everything right of the edge (what is being wiped away). */
    remain: (e) => [[e + s, 0], [hi, 0], [hi, h], [e, h]],
    /** a slanted slab `x0` ahead of the edge, `width` wide. */
    slab: (x0, width, e) => [[e + x0 + s, 0], [e + x0 + width + s, 0], [e + x0 + width, h], [e + x0, h]],
  };
}

/** A point list as a CSS polygon, mirrored left-right across a frame `w` wide when `mirror`. */
export function polygon(points, w, mirror = false) {
  const xs = (x) => (mirror ? w - x : x);
  return `polygon(${points.map(([x, y]) => `${xs(x).toFixed(1)}px ${y.toFixed(1)}px`).join(", ")})`;
}

/* ── The payload a client receives ──────────────────────────────────────── */

/**
 * The Run as it travels: the Cutscene's playable panels and sound, nothing else.
 * Players get no audience list; GMs get it for the Monitor.
 */
export function runPayload(run, { forGM = false } = {}) {
  const out = {
    id: run.id,
    cutsceneId: run.cutsceneId,
    name: forGM ? run.name : "",
    panels: run.panels.map(normalisePanel),
    sound: normaliseSound(run.sound),
    preview: !!run.preview,
  };
  if (forGM) {
    out.audience = ids(run.audience);
    out.owner = typeof run.owner === "string" ? run.owner : null;
  }
  return out;
}

/** A received Run, read totally. Null when it carries nothing to show. */
export function normaliseRun(r) {
  if (!r || typeof r !== "object" || !validId(r.id)) return null;
  const panels = (Array.isArray(r.panels) ? r.panels : []).map(normalisePanel).filter((p) => p.src);
  if (!panels.length) return null;
  return {
    id: r.id,
    cutsceneId: typeof r.cutsceneId === "string" ? r.cutsceneId : null,
    name: str(r.name, 120),
    panels,
    sound: normaliseSound(r.sound),
    preview: r.preview === true,
    audience: ids(r.audience),
    owner: typeof r.owner === "string" ? r.owner : null,
  };
}
