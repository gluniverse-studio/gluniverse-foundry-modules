/**
 * The Tension Clock, as pure functions (docs/TENSION_CLOCK.md).
 *
 * No `game`, no DOM, no Foundry: every rule of the clock lives here so the
 * check tool can drive it under plain Node, and the controller only reads the
 * world, asks this module what happens, rolls the dice it says are needed and
 * writes the answer back.
 *
 * Dice faces never come from here. A function that needs faces takes a
 * `draw()` that returns one face (1..6); the controller first runs it with a
 * counting draw to learn how many faces to roll (`facesNeeded`), rolls them
 * with a Foundry `Roll` on the GM's client, and runs it again with those.
 *
 * The state (the `tension.state` world setting, read only through
 * `normalizeState`):
 *
 *   { v: 1, seq,
 *     active: "hourly" | "daily",
 *     hourly: { faces: face[] (0..6 seated), start: worldTime the empty clock began, on a stretch },
 *     daily:  { n: 0..6 seated, faces: face[6] (the last face in each Socket),
 *               fullAt: the Dawn (worldTime) that made it a Full Clock, or null },
 *     last:   the last roll, sealed or not (never replayed; a late joiner's call-out),
 *     secret: { hourly, daily }: the id of the secret roll whose faces that clock's
 *             unknown Sockets hide ("" when none). An id and never a face: it is how a
 *             GM's kept faces (controller.mjs) are matched to the dice they belong to.
 *     pending: a Complication waiting for its Severity to be rolled by hand, or null
 *              { id, roll, call, clock, scene, mode: "gm"|"player", roller: user id or "" } }
 *
 * A face is 1..6, or null when it is not known on this client (Angry's secret
 * roll keeps rolled faces off the world setting).
 *
 * The clocks are READ FROM THE TIME (docs/adr/0025): the Hour Clock's dice are
 * the stretches since its own start, the Day Clock's the Watches since Dawn,
 * whichever way the time moves. A clock with six dice is a Full Clock and
 * waits for the GM to call its Clearing (docs/adr/0024); nothing here throws
 * one because the time moved.
 */

import {
  SECONDS_PER_STRETCH, SECONDS_PER_WATCH, SECONDS_PER_DAY, WATCH_START_HOUR, decompose
} from "../time-math.js";
import { CLOCKS, HOSTILITIES, SEVERITIES, SEVERITY_MODES, SOCKETS, STRETCH_SECONDS } from "./const.mjs";

const WATCH_ORIGIN = WATCH_START_HOUR * 3600;   // Dawn begins at 04:00
const isFace = (v) => Number.isInteger(v) && v >= 1 && v <= 6;
const face = (v) => (isFace(v) ? v : null);
const finite = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

/* ------------------------------- the day -------------------------------- */

/** The Watch (0 = Dawn … 5 = Midnight) at an absolute world time. */
export function watchOf(seconds) {
  return decompose(finite(seconds)).watchIndex;
}

/** How many stretch boundaries an advance from → to crosses (forward only). */
export function stretchesCrossed(from, to) {
  return Math.max(0, Math.floor(to / SECONDS_PER_STRETCH) - Math.floor(from / SECONDS_PER_STRETCH));
}

/** How many Watch boundaries an advance from → to crosses (forward only). */
export function watchesCrossed(from, to) {
  const at = (t) => Math.floor((t - WATCH_ORIGIN) / SECONDS_PER_WATCH);
  return Math.max(0, at(to) - at(from));
}

/** Seconds from `now` to the start of the next Watch (Time Passes on the Daily Clock). */
export function secondsToNextWatch(now) {
  const into = (((finite(now) - WATCH_ORIGIN) % SECONDS_PER_WATCH) + SECONDS_PER_WATCH) % SECONDS_PER_WATCH;
  return SECONDS_PER_WATCH - into;
}

/** Seconds Time Passes advances on a clock: one stretch, or to the next Watch. */
export function segmentSeconds(clock, now) {
  return clock === "daily" ? secondsToNextWatch(now) : STRETCH_SECONDS;
}

/** The stretch a time falls in: its start. The Hour Clock's segments fall on :x0. */
export function stretchStart(seconds) {
  return Math.floor(finite(seconds) / STRETCH_SECONDS) * STRETCH_SECONDS;
}

const watchIndex = (t) => Math.floor((t - WATCH_ORIGIN) / SECONDS_PER_WATCH);
const dayOf = (t) => Math.floor(watchIndex(t) / SOCKETS);

/* ------------------------------- the state ------------------------------ */

/** A fresh clock: the Daily Clock Active, filled to the time of day. */
export function emptyState(now = 0, active = "daily") {
  return {
    v: 1, seq: 0,
    active: CLOCKS.includes(active) ? active : "daily",
    hourly: { faces: [], start: stretchStart(now) },
    daily: { n: watchOf(now), faces: Array(SOCKETS).fill(null), fullAt: null },
    last: null,
    secret: { hourly: "", daily: "" },
    pending: null
  };
}

/** A stored `secret` (the ids of the secret rolls behind each clock's unknown faces). */
export function normalizeSecret(raw) {
  return { hourly: str(raw?.hourly), daily: str(raw?.daily) };
}

/* ------------------------------ kept faces ------------------------------ */

/**
 * A GM's KEPT faces: the faces of a secret roll, which the world setting never
 * carries, held by the GMs who saw it thrown (in memory, in a client setting,
 * and handed GM to GM on the socket). Per clock `{ id, faces }`, where `id` is
 * the roll's. Read anything as one; never throws.
 */
export function normalizeKept(raw) {
  const one = (k) => {
    const id = str(k?.id);
    const faces = id && Array.isArray(k?.faces) ? k.faces.slice(0, SOCKETS).map(face) : [];
    return { id: faces.length ? id : "", faces: id ? faces : [] };
  };
  return { hourly: one(raw?.hourly), daily: one(raw?.daily) };
}

/**
 * The kept faces that belong to the state as it stands: a clock's are used only
 * while its `secret` names the roll they came from. Faces from an older roll
 * (another browser's, a cleared clock's) would fill the Sockets with the wrong
 * faces, so they give nothing. Returns { hourly: face[], daily: face[] } for `viewFor`.
 */
export function keptFacesFor(state, kept) {
  const k = normalizeKept(kept), sec = normalizeSecret(state?.secret);
  const out = {};
  for (const c of CLOCKS) out[c] = k[c].id && k[c].id === sec[c] ? [...k[c].faces] : [];
  return out;
}

/** The clocks whose seated dice hide faces this GM does not hold: what a GM asks the others for. */
export function facesMissing(state, kept) {
  const have = keptFacesFor(state, kept), sec = normalizeSecret(state?.secret);
  return CLOCKS.filter((c) => sec[c] && seatedFaces(state, c).some((f, i) => f == null && have[c][i] == null));
}

/** Read any stored value as a valid state. Never throws, never returns null. */
export function normalizeState(raw, now = 0) {
  const src = raw && typeof raw === "object" ? raw : null;
  if (!src) return emptyState(now);
  const active = CLOCKS.includes(src.active) ? src.active : "daily";
  const hf = Array.isArray(src.hourly?.faces) ? src.hourly.faces.slice(0, SOCKETS).map(face) : [];
  const df = Array.from({ length: SOCKETS }, (_, i) => face(src.daily?.faces?.[i]));
  // a Full Day Clock is one that says which Dawn filled it; any other holds five at most
  const fullAt = Number.isFinite(src.daily?.fullAt) ? src.daily.fullAt : null;
  const dn = fullAt != null ? SOCKETS : Number.isInteger(src.daily?.n) ? Math.max(0, Math.min(SOCKETS - 1, src.daily.n)) : watchOf(now);
  return {
    v: 1,
    seq: Math.max(0, Math.floor(finite(src.seq))),
    active,
    hourly: { faces: hf, start: finite(src.hourly?.start, now) },
    daily: { n: dn, faces: df, fullAt },
    last: normalizeRoll(src.last),
    secret: normalizeSecret(src.secret),
    pending: normalizePending(src.pending)
  };
}

const str = (v) => (typeof v === "string" ? v : "");

/** A stored waiting Complication, or null. Only a hand-rolled Severity ever waits. */
export function normalizePending(raw) {
  if (!raw || typeof raw !== "object" || typeof raw.id !== "string" || !raw.id) return null;
  const mode = SEVERITY_MODES.includes(raw.mode) && raw.mode !== "auto" ? raw.mode : "gm";
  return {
    id: raw.id,
    roll: str(raw.roll),
    call: ["risky", "dangerous", "clearing"].includes(raw.call) ? raw.call : "risky",
    clock: CLOCKS.includes(raw.clock) ? raw.clock : "hourly",
    scene: str(raw.scene),
    mode,
    roller: mode === "player" ? str(raw.roller) : ""
  };
}

/** A stored roll record, or null. */
export function normalizeRoll(raw) {
  if (!raw || typeof raw !== "object") return null;
  const kind = ["risky", "dangerous", "clearing", "single"].includes(raw.kind) ? raw.kind : null;
  if (!kind) return null;
  const sealed = !!raw.sealed;
  const faces = !sealed && Array.isArray(raw.faces) ? raw.faces.map(face) : null;
  const out = faces ? outcome(faces) : null;
  return {
    id: typeof raw.id === "string" ? raw.id : "",
    kind,
    call: ["risky", "dangerous", "clearing"].includes(raw.call) ? raw.call : (kind === "clearing" ? "clearing" : "risky"),
    clock: CLOCKS.includes(raw.clock) ? raw.clock : "hourly",
    count: Math.max(1, Math.min(SOCKETS, Math.floor(finite(raw.count, faces?.length ?? 1)))),
    sealed,
    faces,
    ones: out ? out.ones : null,
    complication: out ? out.complication : null
  };
}

/** Copy a state (the functions below never mutate their input). */
export function cloneState(s) {
  return {
    ...s,
    hourly: { faces: [...s.hourly.faces], start: s.hourly.start },
    daily: { n: s.daily.n, faces: [...s.daily.faces], fullAt: s.daily.fullAt ?? null },
    last: s.last ? { ...s.last, faces: s.last.faces ? [...s.last.faces] : null } : null,
    secret: normalizeSecret(s.secret),
    pending: s.pending ? { ...s.pending } : null
  };
}

/** How many dice sit in a clock's Sockets. */
export function seated(state, clock = state.active) {
  return clock === "daily" ? state.daily.n : state.hourly.faces.length;
}

/** A Full Clock: all six seated, waiting for the GM to call its Clearing. More time adds nothing to it. */
export function isFull(state, clock = state.active) {
  return seated(state, clock) >= SOCKETS;
}

/** The seated faces of a clock, Socket order. */
export function seatedFaces(state, clock = state.active) {
  return clock === "daily" ? state.daily.faces.slice(0, state.daily.n) : [...state.hourly.faces];
}

/* ------------------------------ the outcome ----------------------------- */

/**
 * What a set of faces brings. Any 1 is a Complication, however many 1s: one
 * throw brings one Complication. How bad it is is a roll of its own
 * (`severityFor`), never the number of 1s.
 */
export function outcome(faces) {
  const known = (faces ?? []).filter(isFace);
  const ones = known.filter((f) => f === 1).length;
  return { ones, complication: ones > 0 };
}

/* ------------------------------ the Severity ---------------------------- */

const T = "trivial", MI = "minor", MO = "moderate", SV = "major";

/**
 * Angry's Basic Adventure Complication Table: 2d6, read on the region's
 * hostility. Thirteen rows per column: below 2, then 2 to 12, then above 12
 * (a modified roll; a plain 2d6 never reaches either end).
 */
export const SEVERITY_TABLE = Object.freeze({
  low:    Object.freeze([SV, MO, MO, MI, MI, T, T, T, MI, MI, MO, MO, SV]),
  normal: Object.freeze([SV, MO, MO, MI, MI, T, T, MI, MI, MO, MO, SV, SV]),
  high:   Object.freeze([SV, SV, MO, MO, MI, MI, T, MI, MI, MO, MO, SV, SV])
});

/** What each Severity's Complication is, as the table names it. */
export const ENCOUNTERS = Object.freeze({ trivial: "none", minor: "veryEasy", moderate: "easy", major: "average" });

/** The table's row for a 2d6 total: 0 below 2, 1..11 for 2..12, 12 above 12. */
export function severityRow(total) {
  const t = Math.floor(finite(total));
  return t < 2 ? 0 : t > 12 ? 12 : t - 1;
}

/**
 * The Severity a 2d6 total brings on a column. A Dangerous action takes the
 * nearest Complication from the next highest Severity band (the table's
 * footnote): one Severity worse, never past Severe.
 * Returns { total, row, hostility, base, severity, encounter, worse }.
 */
export function severityFor(total, hostility = "normal", { dangerous = false } = {}) {
  const col = HOSTILITIES.includes(hostility) ? hostility : "normal";
  const row = severityRow(total);
  const base = SEVERITY_TABLE[col][row];
  const i = SEVERITIES.indexOf(base);
  const severity = dangerous ? SEVERITIES[Math.min(SEVERITIES.length - 1, i + 1)] : base;
  return { total: Math.floor(finite(total)), row, hostility: col, base, severity, encounter: ENCOUNTERS[severity], worse: severity !== base };
}

/** A Severity roll as it travels (`severity` beats, the hook, the card). Never throws. */
export function normalizeSeverityRoll(raw) {
  if (!raw || typeof raw !== "object") return null;
  const faces = Array.isArray(raw.faces) ? raw.faces.slice(0, 2).map(face) : [];
  if (faces.length !== 2 || faces.some((f) => f == null)) return null;
  const call = ["risky", "dangerous", "clearing"].includes(raw.call) ? raw.call : "risky";
  const out = severityFor(faces[0] + faces[1], raw.hostility, { dangerous: call === "dangerous" });
  const d = raw.draw && typeof raw.draw === "object" ? { table: str(raw.draw.table), name: str(raw.draw.name), desc: str(raw.draw.desc) } : null;
  return {
    id: str(raw.id), roll: str(raw.roll), call,
    clock: CLOCKS.includes(raw.clock) ? raw.clock : "hourly",
    by: str(raw.by), faces, ...out,
    draw: d && (d.name || d.table) ? d : null
  };
}

/** The chance of a Complication on a Risky roll with `n` seated (an empty clock rolls one). */
export function odds(n) {
  return 1 - (5 / 6) ** Math.max(1, Math.min(SOCKETS, Math.floor(finite(n))));
}

/** The odds as the GM reads them: one decimal, 16.7 … 66.5. */
export function oddsPercent(n) {
  return (Math.round(odds(n) * 1000) / 10).toFixed(1);
}

/* ------------------------------- the advance ---------------------------- */

/**
 * What a change of the time from → to does to both clocks.
 *
 * Time is the only truth: every change (Time Passes, the step buttons, set
 * time, another module's rest, a rewind) arrives here, and each clock is read
 * from where the time now stands. Dice seat as the time moves forward and come
 * off, the last first, as it moves back, at every step size.
 *
 *   The Hour Clock counts stretches since its own start, six at most. A rewind
 *   past the start leaves it empty, starting at the new time.
 *   The Day Clock counts Watches since Dawn. Active, the Dawn it reaches seats
 *   its sixth die. Not Active, it follows the time of day silently and is
 *   never full: one delve is not punished twice for the same hours.
 *
 * The sixth die makes a Full Clock, which waits for the GM (`clearing`): more
 * time passing adds nothing to it, however much, and a Full Day Clock stays
 * full past Dawn. Rewinding to before the sixth die takes it off again. A
 * rewind never undoes a Clearing's throw: the dice it brings back are only the
 * time read again, and crossing that boundary again fills the clock again.
 *
 * A locked clock (a combat running on the viewed scene) keeps its dice and
 * seats nothing; the Hour Clock's start moves with the time so a combat never
 * counts as stretches spent.
 *
 * Returns { state, events }. `events` are the beats to play, in order:
 *   { type: "seat", clock, socket, face, heavy }   heavy = the sixth die
 *   { type: "takeback", clock, socket }            a die the rewind took off
 */
export function advance(input, { from, to, locked = false } = {}, draw = () => null) {
  const state = cloneState(input);
  const events = [];
  from = finite(from); to = finite(to);
  if (to === from) return { state, events };

  if (locked) {
    // The lock keeps the dice. The Hour Clock's start follows the time, so the
    // combat's rounds are not counted against it afterwards.
    state.hourly.start += to - from;
    return { state, events };
  }

  if (state.active === "hourly") {
    readHour(state.hourly, to, events, draw);
    // The Day Clock follows the time of day and never fills.
    state.daily.fullAt = null;
    state.daily.n = watchOf(to);
    return { state, events };
  }
  readDay(state.daily, from, to, events, draw);
  return { state, events };
}

/** The Hour Clock at `to`: stretches since its start, six at most. */
function readHour(h, to, events, draw) {
  if (to < h.start) h.start = stretchStart(to);
  const want = Math.min(SOCKETS, Math.floor((to - h.start) / STRETCH_SECONDS));
  while (h.faces.length > want) {
    h.faces.pop();
    events.push({ type: "takeback", clock: "hourly", socket: h.faces.length });
  }
  while (h.faces.length < want) {
    const socket = h.faces.length, f = face(draw());
    h.faces.push(f);
    events.push({ type: "seat", clock: "hourly", socket, face: f, heavy: socket === SOCKETS - 1 });
  }
}

/** Count `n` Day dice as seated without a beat: the ones newly counted get a face, as a seated die has. */
function standDay(d, n, draw) {
  for (let k = d.n; k < n; k++) d.faces[k] = face(draw());
  d.n = n;
}

/** The Active Day Clock from → to: a die per Watch boundary, the Dawn it reaches the sixth. */
function readDay(d, from, to, events, draw) {
  if (d.fullAt != null && to >= d.fullAt) return;          // a Full Clock takes nothing more
  if (to < from) {
    const cur = d.fullAt != null ? SOCKETS : d.n, want = watchOf(to);
    // the day the seated dice count: a Full Clock's is the one its Dawn ended
    const day = d.fullAt != null ? dayOf(d.fullAt) - 1 : dayOf(from);
    d.fullAt = null;
    if (dayOf(to) !== day) {
      // into another day: its Watches as the time stands, with faces of their own and no beat
      d.n = 0; d.faces = Array(SOCKETS).fill(null);
      standDay(d, want, draw);
    } else if (want <= cur) {
      for (let k = cur - 1; k >= want; k--) events.push({ type: "takeback", clock: "daily", socket: k });
      d.n = want;
    } else standDay(d, want, draw);                         // back across Dawn: yesterday's Watches, as the time stands
    return;
  }
  // A fill that drifted (a lock that outlasted a Watch) is put right before the
  // boundaries are counted, silently: those dice were never thrown in.
  d.fullAt = null;
  if (d.n > watchOf(from)) d.n = watchOf(from); else standDay(d, watchOf(from), draw);
  const b = watchesCrossed(from, to), i0 = watchIndex(from);
  let w = watchOf(from);
  for (let i = 1; i <= b; i++) {
    w = (w + 1) % SOCKETS;
    const socket = w === 0 ? SOCKETS - 1 : w - 1, f = face(draw());
    d.faces[socket] = f;
    events.push({ type: "seat", clock: "daily", socket, face: f, heavy: socket === SOCKETS - 1 });
    if (w === 0) {
      // Dawn: the sixth die. The clock is full and waits, whatever time lies beyond.
      d.n = SOCKETS;
      d.fullAt = WATCH_ORIGIN + (i0 + i) * SECONDS_PER_WATCH;
      return;
    }
  }
  d.n = watchOf(to);
}

/**
 * The Clearing: the roll of a Full Clock, made when the GM calls it. All six
 * dice are thrown and the clock starts again: the Hour Clock empty from the
 * press (the wait cost no dice), the Day Clock reading the time of day.
 * Returns { state, events, roll }; nothing (no events) unless the Active Clock
 * is full.
 */
export function clearing(input, { now = 0 } = {}, draw = () => null) {
  const state = cloneState(input);
  const clock = state.active;
  if (!isFull(state, clock)) return { state, events: [], roll: null };
  const roll = clearingRoll(clock, draw);
  const events = [{ type: "clearing", clock, roll }, { type: "cleared", clock }];
  if (clock === "hourly") state.hourly = { faces: [], start: stretchStart(now) };
  else {
    state.daily = { n: 0, faces: Array(SOCKETS).fill(null), fullAt: null };
    standDay(state.daily, watchOf(now), draw);
  }
  return { state, events, roll };
}

function clearingRoll(clock, draw) {
  const faces = Array.from({ length: SOCKETS }, () => face(draw()));
  return makeRoll({ kind: "clearing", call: "clearing", clock, faces });
}

/** A roll record: what was thrown and what it brings. */
export function makeRoll({ kind, call, clock, faces, id = "" }) {
  const out = outcome(faces);
  return { id, kind, call, clock, count: faces.length, sealed: false, faces: [...faces], ...out };
}

/** The roll as a client without the truth receives it under the secret roll. */
export function sealRoll(roll) {
  if (!roll) return null;
  return { ...roll, sealed: true, faces: null, ones: null, complication: null };
}

/* ------------------------------ the GM's calls -------------------------- */

/**
 * Risky (or Dangerous): the seated dice are rolled and put back. With an
 * empty clock one die is rolled and not kept. Any roll of a Full Clock is its
 * Clearing. Returns { state, roll, events }.
 */
export function risky(input, { dangerous = false, now = 0 } = {}, draw = () => null) {
  if (isFull(input)) return clearing(input, { now }, draw);
  const state = cloneState(input);
  const clock = state.active;
  const call = dangerous ? "dangerous" : "risky";
  const n = seated(state, clock);
  if (!n) {
    const roll = makeRoll({ kind: "single", call, clock, faces: [face(draw())] });
    return { state, roll, events: [{ type: "roll", clock, roll }] };
  }
  const faces = Array.from({ length: n }, () => face(draw()));
  if (clock === "daily") faces.forEach((f, i) => { state.daily.faces[i] = f; });
  else state.hourly.faces = [...faces];
  const roll = makeRoll({ kind: call, call, clock, faces });
  return { state, roll, events: [{ type: "roll", clock, roll }] };
}

/**
 * Take back the last die: nothing but "rewind one segment". It names how far
 * the time goes back and changes no die itself; the rewind reaches `advance`,
 * which takes the die off as any rewind would. Hour Clock: into the stretch
 * before the last die (a Full Clock that has waited goes back over the wait
 * too). Day Clock: into the previous Watch, to its last stretch.
 * Returns { clock, socket, rewind } (rewind in seconds, positive), or null
 * when there is nothing to take back.
 */
export function takeBack(input, { now = 0 } = {}) {
  const clock = input.active;
  const n = seated(input, clock);
  if (!n) return null;
  now = finite(now);
  let rewind;
  if (clock === "daily") {
    const since = input.daily.fullAt != null ? now - input.daily.fullAt : SECONDS_PER_WATCH - secondsToNextWatch(now);
    rewind = Math.max(0, since) + SECONDS_PER_STRETCH;
  } else {
    const over = Math.max(0, Math.floor((now - input.hourly.start) / STRETCH_SECONDS) - n);
    rewind = (over + 1) * STRETCH_SECONDS;
  }
  return { clock, socket: n - 1, rewind };
}

/**
 * Leaving the Hourly Clock with dice seated offers Clear now or Let it go —
 * Angry's rounding: at least half full rounds up to a full clock (a Clearing),
 * less rounds down. Returns null when there is nothing to decide.
 */
export function leavingHourly(state) {
  const n = state.hourly.faces.length;
  if (state.active !== "hourly" || !n) return null;
  return { n, halfFull: n * 2 >= SOCKETS, choice: n * 2 >= SOCKETS ? "clear" : "let" };
}

/**
 * Make `clock` the Active Clock at `now`. The Hourly Clock starts empty; the
 * Daily Clock is the time of day. Leaving the Hourly Clock with dice seated
 * needs a `resolution`: "clear" throws a Clearing (the clock rounded up to
 * full), "let" lets the dice go. Returns { state, events, roll } — unchanged
 * (no events) when `clock` is already Active.
 */
export function switchClock(input, clock, { now = 0, resolution = null } = {}, draw = () => null) {
  if (!CLOCKS.includes(clock) || input.active === clock) return { state: cloneState(input), events: [], roll: null };
  const state = cloneState(input);
  const events = [];
  let roll = null;
  const leaving = leavingHourly(state);
  if (leaving) {
    const how = resolution ?? leaving.choice;
    if (how === "clear") {
      roll = clearingRoll("hourly", draw);
      events.push({ type: "clearing", clock: "hourly", roll });
    }
    events.push({ type: "cleared", clock: "hourly" });
  }
  state.active = clock;
  state.hourly = { faces: [], start: stretchStart(now) };
  // The Day Clock is the time of day. One left full is let go: it never rolls when it is not Active.
  state.daily.fullAt = null;
  if (clock === "daily") { state.daily.n = 0; state.daily.faces = Array(SOCKETS).fill(null); standDay(state.daily, watchOf(now), draw); }
  else state.daily.n = watchOf(now);
  events.push({ type: "clock", clock });
  return { state, events, roll };
}

/**
 * How many faces `fn(state, ctx, draw)` will ask for: run it with a counting
 * draw. The controller rolls exactly this many with one Foundry Roll.
 */
export function facesNeeded(fn, ...args) {
  let n = 0;
  fn(...args, () => { n++; return 2; });
  return n;
}

/** A `draw` over a list of faces, in order (null when it runs dry). */
export function drawFrom(faces) {
  let i = 0;
  return () => (i < faces.length ? faces[i++] : null);
}

/**
 * One beat applied to the state a client is DRAWING while an event plays
 * (never to the truth: the truth arrives whole with the batch).
 */
export function applyEvent(input, evt) {
  const s = cloneState(input);
  const clock = evt?.clock === "daily" ? "daily" : "hourly";
  switch (evt?.type) {
    case "seat":
      if (clock === "daily") { s.daily.faces[evt.socket] = face(evt.face); s.daily.n = Math.max(s.daily.n, evt.socket + 1); }
      else { s.hourly.faces = [...s.hourly.faces.slice(0, evt.socket), face(evt.face)]; }
      break;
    case "clearing":
    case "roll": {
      const r = evt.roll;
      if (!r || r.kind === "single") break;
      const faces = Array.isArray(r.faces) ? r.faces.map(face) : Array(r.count).fill(null);
      if (clock === "daily") { faces.forEach((f, i) => { s.daily.faces[i] = f; }); s.daily.n = Math.max(s.daily.n, faces.length); }
      else s.hourly.faces = faces;
      break;
    }
    case "cleared":
      if (clock === "daily") s.daily.n = 0; else s.hourly.faces = [];
      break;
    case "takeback":
      if (clock === "daily") s.daily.n = Math.max(0, Math.min(s.daily.n, Number.isInteger(evt.socket) ? evt.socket : s.daily.n - 1));
      else s.hourly.faces = s.hourly.faces.slice(0, Number.isInteger(evt.socket) ? evt.socket : -1);
      break;
    case "clock":
      if (CLOCKS.includes(evt.clock)) s.active = evt.clock;
      break;
    default: break;
  }
  return s;
}

/* -------------------------------- the marks ----------------------------- */

/**
 * Where today's events and the mission fall on the Active Clock's face.
 *   events:  [{ name, watch }] today's events (watch: index or Watch key; none = no segment)
 *   mission: { active, kind, label, target } (target an absolute world time)
 * Returns [{ seg, kind: "event"|"deadline"|"goal", label, watch }] — `watch`
 * is a Watch index, never a time, so it is safe to draw for a player.
 */
export function marksFor({ clock, now = 0, start = 0, events = [], mission = null, watchKeys = [] }) {
  const marks = [];
  if (clock === "daily") {
    for (const e of events ?? []) {
      const w = Number.isInteger(e?.watch) ? e.watch : watchKeys.indexOf(e?.watch);
      if (w >= 0 && w < SOCKETS) marks.push({ seg: w, kind: "event", label: String(e.name ?? ""), watch: w });
    }
  }
  if (mission?.active && Number.isFinite(mission.target)) {
    const kind = mission.kind === "deadline" ? "deadline" : "goal";
    const t = mission.target;
    if (clock === "daily") {
      // Today's: the Watch it falls in, if it is still to come before the next Dawn.
      const dayStart = now - ((((now - WATCH_ORIGIN) % SECONDS_PER_DAY) + SECONDS_PER_DAY) % SECONDS_PER_DAY);
      if (t >= dayStart && t < dayStart + SECONDS_PER_DAY) {
        marks.push({ seg: watchOf(t), kind, label: String(mission.label ?? ""), watch: watchOf(t) });
      }
    } else {
      const seg = Math.floor((t - start) / STRETCH_SECONDS);
      if (seg >= 0 && seg < SOCKETS) marks.push({ seg, kind, label: String(mission.label ?? ""), watch: watchOf(t) });
    }
  }
  return marks;
}

/* ------------------------------- the view ------------------------------- */

/**
 * Compass degrees (noon up, clockwise) of segment 0's centre. On the Daily face
 * that is Dawn, 04–08, centred on 06:00; noon is the boundary between Morning
 * and Afternoon (docs/adr/0027-watches-paired-by-light.md). Both faces share it.
 */
export const FACE_START = 270;

/** Compass degrees (noon up, clockwise) of a segment's centre on a face. */
export function segmentAngle(k) {
  return (FACE_START + 60 * k) % 360;
}

/**
 * What the HUD draws, for one viewer. `truth` is a GM who is not the stream
 * login: only then does the view carry the time, the odds and the hand.
 *
 *   state, now, truth, locked, hidden, faces: { hourly?: face[], daily?: face[] }
 *   (a GM's secret-roll faces, which the world setting does not carry),
 *   marks (from marksFor), clock (the HH:MM, truth only)
 */
export function viewFor({ state, now = 0, truth = false, locked = false, hidden = false, faces = null, marks = [], clock = "" }) {
  const face0 = state.active;
  const n = seated(state, face0);
  const watch = watchOf(now);
  const shown = seatedFaces(state, face0).map((f, i) => (f ?? faces?.[face0]?.[i] ?? null));
  const segments = Array.from({ length: SOCKETS }, (_, k) => {
    const current = face0 === "daily" ? k === watch : k === n;
    const passed = k < n;
    return {
      k,
      state: passed ? "passed" : current ? "current" : "future",
      sixth: k === SOCKETS - 1,
      marks: marks.filter((m) => m.seg === k).map((m) => m.kind)
    };
  });
  const sockets = Array.from({ length: SOCKETS }, (_, k) => ({
    k,
    state: k < n ? "seated" : k === n ? "next" : "empty",
    face: k < n ? shown[k] : null,
    sixth: k === SOCKETS - 1
  }));
  const view = {
    face: face0,
    n,
    full: n >= SOCKETS,
    heat: n,
    watch,
    locked: !!locked,
    hidden: !!hidden,
    segments,
    sockets,
    marks: marks.map((m) => ({ seg: m.seg, kind: m.kind, label: m.label, watch: m.watch })),
    last: state.last ? { kind: state.last.kind, call: state.last.call, count: state.last.count, sealed: state.last.sealed } : null,
    gm: null
  };
  if (truth) {
    view.gm = {
      clock: String(clock ?? ""),
      odds: oddsPercent(n),
      dice: Math.max(1, n),
      hand: handAngle(face0, now, state.hourly.start),
      canTimePass: !locked,
      canRoll: !locked,
      canClear: !locked && n >= SOCKETS,
      canTakeBack: !locked && n > 0,
      leaving: leavingHourly(state)
    };
  }
  return view;
}

/**
 * A view redrawn as if exactly `n` dice were seated, whatever the state says.
 * The HUD draws it while the dice and the state disagree for a moment: a die
 * the state already holds is still in the air (a 3D renderer seats it on
 * contact, not when its beat starts), or a Clearing thrown from a clock that
 * was not full (Clear now) shows it full while the dice lift. Everything that
 * follows the fill is redrawn for n: the heat, the segments, the Sockets and
 * the GM's odds. A Socket the state does not hold shows a die of no known face.
 */
export function viewWithSeated(view, n) {
  const k0 = Math.max(0, Math.min(SOCKETS, Math.floor(finite(n))));
  if (!view || k0 === view.n) return view;
  const daily = view.face === "daily";
  return {
    ...view,
    n: k0,
    full: k0 >= SOCKETS,
    heat: k0,
    segments: view.segments.map((s) => ({ ...s, state: s.k < k0 ? "passed" : (daily ? s.k === view.watch : s.k === k0) ? "current" : "future" })),
    sockets: view.sockets.map((s) => ({ ...s, state: s.k < k0 ? "seated" : s.k === k0 ? "next" : "empty", face: s.k < k0 ? s.face ?? null : null })),
    gm: view.gm ? { ...view.gm, odds: oddsPercent(k0), dice: Math.max(1, k0), canClear: view.gm.canRoll && k0 >= SOCKETS, canTakeBack: view.gm.canTakeBack && k0 > 0 } : null
  };
}

/** The GM's hand: the exact time on the face (compass degrees), Hourly from the clock's start. */
export function handAngle(clock, now, start) {
  if (clock === "daily") {
    const sec = ((finite(now) % SECONDS_PER_DAY) + SECONDS_PER_DAY) % SECONDS_PER_DAY;
    return ((sec / 3600 - 12) * 15 + 360) % 360;
  }
  const into = Math.max(0, Math.min(SOCKETS * STRETCH_SECONDS, finite(now) - finite(start)));
  return (segmentAngle(0) - 30 + (into / STRETCH_SECONDS) * 60 + 360) % 360;
}

/* ------------------------------ the socket ------------------------------ */

/**
 * Whether a socket message may be honoured: only when the SERVER attests the
 * sender, and that user is a GM. A client-written sender id is never enough.
 */
export function attestedGM(meta, users) {
  const id = typeof meta?.attested === "string" ? meta.attested : null;
  if (!id) return false;
  const u = typeof users?.get === "function" ? users.get(id) : null;
  return !!u?.isGM;
}
