/**
 * tools/tension-clock-check.mjs — the Tension Clock's rules, driven.
 *
 *   node tools/tension-clock-check.mjs
 *
 * Zero problems required. It drives the pure model (scripts/features/
 * clocks-tracker/tension/model.mjs) through every rule docs/TENSION_CLOCK.md
 * states, then pins the seams nothing else would notice breaking: the player's
 * view carrying no time or odds, the socket honouring only server-attested
 * GMs, the hook names fired against the one constant, every GLTN key
 * (runtime-built ones included), the stream's chat-filter row, and the dial and
 * stylesheet staying inside their prefix.
 *
 * It also drives what the 3D dice meet the HUD through: the dial's two
 * geometries and its 2D die, the sound player (local, silent at 0), and the
 * bridge (tension/dice-host.mjs) against a stand-in for the dice: a reload
 * that never replays, a die that counts at contact, a Clearing's fill and
 * verdict, a sealed roll handed no faces, a lost context falling back to 2D.
 * The dice themselves are tools/tension-dice-check.mjs.
 */

import fs from "node:fs";

const ROOT = new URL("../", import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, ROOT), "utf8");
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const problems = [];
let passed = 0;
const fail = (m) => problems.push(m);
const check = (ok, m) => { if (ok) passed++; else fail(m); };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const M = await import(new URL("scripts/features/clocks-tracker/tension/model.mjs", ROOT));
const C = await import(new URL("scripts/features/clocks-tracker/tension/const.mjs", ROOT));
const D = await import(new URL("scripts/features/clocks-tracker/tension/dial.mjs", ROOT));

const H = 3600, DAY = 86400, STRETCH = 600;
const always = (f) => () => f;
const seq = (...faces) => M.drawFrom(faces);
const hourlyAt = (now, faces = []) => ({ ...M.emptyState(now, "hourly"), hourly: { faces: [...faces], start: now } });
const types = (events) => events.map((e) => e.type);

/* ---------------------------- the Hourly Clock --------------------------- */
{
  const t0 = 10 * H;
  let r = M.advance(hourlyAt(t0), { from: t0, to: t0 + STRETCH }, always(4));
  check(eq(types(r.events), ["seat"]) && r.state.hourly.faces.length === 1 && r.events[0].socket === 0,
    "one stretch seats one die in Socket 0");
  check(r.events[0].face === 4, "a seated die carries the face it was handed");

  r = M.advance(hourlyAt(t0, [3]), { from: t0, to: t0 + 3 * STRETCH }, always(5));
  check(eq(r.events.map((e) => e.socket), [1, 2, 3]) && r.state.hourly.faces.length === 4,
    "three stretches seat three dice, in Socket order");
  check(!r.roll, "no Clearing short of six");

  // across a Clearing: four seated, three stretches → two seat, the sixth clears, one is dropped
  r = M.advance(hourlyAt(t0, [2, 2, 2, 2]), { from: t0, to: t0 + 3 * STRETCH }, seq(4, 5, 1, 2, 3, 4, 5, 6));
  check(eq(types(r.events), ["seat", "seat", "clearing", "cleared"]), `across a Clearing the beats are seat, seat, clearing, cleared (got ${types(r.events)})`);
  check(r.events[1].heavy === true && r.events[0].heavy === false, "the sixth die is the heavy one");
  check(r.roll?.count === 6 && eq(r.roll.faces, [1, 2, 3, 4, 5, 6]), "the Clearing throws all six");
  check(r.state.hourly.faces.length === 0, "after the Clearing the clock is empty: the die beyond it is dropped");
  check(r.state.hourly.start === t0 + 3 * STRETCH, "the emptied clock starts counting when it emptied");

  // two Clearings' worth in one advance → one
  r = M.advance(hourlyAt(t0), { from: t0, to: t0 + 13 * STRETCH }, always(3));
  check(types(r.events).filter((t) => t === "clearing").length === 1, "thirteen stretches cause exactly one Clearing");
  check(r.state.hourly.faces.length === 0, "the dice beyond the one Clearing are dropped");
  r = M.advance(hourlyAt(t0), { from: t0, to: t0 + 365 * DAY }, always(3));
  check(types(r.events).filter((t) => t === "clearing").length === 1 && r.events.length === 8,
    "a year's advance is still six seats and one Clearing");

  // a time not on a stretch: boundaries are counted, not seconds
  r = M.advance(hourlyAt(t0 + 300), { from: t0 + 300, to: t0 + 300 + STRETCH }, always(3));
  check(r.events.length === 1, "an advance of one stretch from mid-stretch crosses one boundary");
  r = M.advance(hourlyAt(t0), { from: t0, to: t0 + 300 }, always(3));
  check(r.events.length === 0, "half a stretch seats nothing");
  // stretches count from the Hourly Clock's start, as its hand does (Delve at :09, one minute on)
  r = M.advance(hourlyAt(t0 + 540), { from: t0 + 540, to: t0 + 600 }, always(3));
  check(r.events.length === 0, "a minute after the Hourly Clock starts at :09 seats nothing");
  r = M.advance(hourlyAt(t0 + 540), { from: t0 + 480, to: t0 + 540 }, always(3));
  check(r.events.length === 0, "coming back up to the Hourly start after a rewind seats nothing");

  // backwards: dice leave only by being rolled
  r = M.advance(hourlyAt(t0, [4, 4]), { from: t0, to: t0 - 2 * STRETCH }, always(3));
  check(r.state.hourly.faces.length === 2 && !r.events.length, "rewinding the time takes no Hourly die back");

  // combat lock: keeps the dice, seats nothing, and the start follows the time
  r = M.advance(hourlyAt(t0, [4]), { from: t0, to: t0 + 4 * STRETCH, locked: true }, always(3));
  check(r.state.hourly.faces.length === 1 && !r.events.length, "a locked clock seats nothing");
  check(r.state.hourly.start === t0 + 4 * STRETCH, "a locked clock's start moves with the time");
  check(M.facesNeeded(M.advance, hourlyAt(t0, [4]), { from: t0, to: t0 + 4 * STRETCH, locked: true }) === 0, "a locked advance asks for no dice");
}

/* ----------------------------- the Daily Clock --------------------------- */
{
  // the fill is the Watches since Dawn, hour by hour
  const expect = (h) => (h >= 2 && h < 6 ? 0 : h >= 6 && h < 10 ? 1 : h >= 10 && h < 14 ? 2 : h >= 14 && h < 18 ? 3 : h >= 18 && h < 22 ? 4 : 5);
  let ok = true;
  for (let h = 0; h < 24; h++) if (M.emptyState(h * H + 30 * 60).daily.n !== expect(h)) { ok = false; fail(`the Daily fill at ${h}:30 is ${M.emptyState(h * H + 1800).daily.n}, not ${expect(h)}`); }
  check(ok, "the Daily fill follows the Watch");

  // stepping Watch by Watch from Dawn seats Sockets 0..4, then Dawn is the sixth
  let st = M.emptyState(3 * H, "daily"), t = 3 * H;
  const seen = [];
  let clearing = 0;
  for (let i = 0; i < 6; i++) {
    const to = t + M.secondsToNextWatch(t);
    const r = M.advance(st, { from: t, to }, always(4));
    for (const e of r.events) { if (e.type === "seat") seen.push(e.socket); if (e.type === "clearing") clearing++; }
    st = r.state; t = to;
  }
  check(eq(seen, [0, 1, 2, 3, 4, 5]), `Watch by Watch the Daily Clock seats Sockets 0–5 (got ${seen})`);
  check(clearing === 1 && st.daily.n === 0, "the sixth Daily die (Dawn) forces one Clearing and the clock starts again");

  // two days in one advance: one Clearing, the fill is the time of day after it
  const r = M.advance(M.emptyState(11 * H, "daily"), { from: 11 * H, to: 11 * H + 2 * DAY }, always(5));
  check(types(r.events).filter((x) => x === "clearing").length === 1, "two days on the Daily Clock: one Clearing");
  check(r.state.daily.n === 2, "after it the Daily fill is the time of day again (Midday: two)");

  // a Clearing leaves no face of yesterday's in today's sockets
  const late = { ...M.emptyState(1 * H, "daily"), daily: { n: 5, faces: [1, 4, 4, 4, 4, null] } };
  const dawn = M.advance(late, { from: 1 * H, to: 7 * H }, always(3));
  check(dawn.roll && dawn.state.daily.n === 1 && dawn.state.daily.faces.every((f) => f == null),
    "a Daily Clearing crossed on the way to Morning keeps none of yesterday's faces");

  // never rolls while the Hourly Clock is Active
  const h = M.advance(hourlyAt(11 * H), { from: 11 * H, to: 11 * H + 2 * DAY }, always(5));
  check(!h.events.some((e) => e.clock === "daily"), "while the Hourly Clock is Active the Daily Clock plays no beat");
  check(h.roll?.clock === "hourly" && types(h.events).filter((x) => x === "clearing").length === 1, "…and the one Clearing is the Hourly Clock's");
  check(h.state.daily.n === 2, "…but the Daily Clock still fills with the time of day");

  // rewinding moves the Daily fill (it is the time of day)
  const back = M.advance(M.emptyState(15 * H, "daily"), { from: 15 * H, to: 9 * H }, always(5));
  check(back.state.daily.n === 1 && !back.events.length, "rewinding across a Watch boundary moves the Daily fill back, with no beat");
}

/* --------------------------- Risky and Dangerous ------------------------- */
{
  let r = M.risky(hourlyAt(0, [4, 4, 4]), {}, seq(1, 5, 6));
  check(r.roll.kind === "risky" && r.roll.count === 3 && eq(r.state.hourly.faces, [1, 5, 6]), "Risky rolls the seated dice and puts them back on their faces");
  check(r.roll.complication && r.roll.ones === 1 && !("severity" in r.roll), "one 1 is a Complication, and the roll carries no Severity (that is a roll of its own)");
  r = M.risky(hourlyAt(0), {}, seq(1));
  check(r.roll.kind === "single" && r.roll.count === 1 && r.state.hourly.faces.length === 0, "an empty clock rolls one die and does not keep it");
  r = M.risky(hourlyAt(0, [4, 4]), { dangerous: true }, seq(1, 3));
  check(r.roll.kind === "dangerous" && r.roll.call === "dangerous" && r.roll.complication, "Dangerous is rolled as Risky and its call is kept for the Severity");
  r = M.risky(hourlyAt(0), { dangerous: true }, seq(1));
  check(r.roll.kind === "single" && r.roll.call === "dangerous", "Dangerous on an empty clock: one die, the call kept");
  r = M.risky(hourlyAt(0, [4, 4]), {}, seq(2, 3));
  check(!r.roll.complication && r.roll.ones === 0, "no 1 is Safe, for now");
  check([[1], [1, 1], [1, 1, 1, 1, 1, 1]].every((f) => eq(M.outcome(f), { ones: f.length, complication: true })), "any number of 1s is one Complication");
}

/* ------------------- the Severity: 2d6 on the region's hostility ---------- */
{
  // Angry's Basic Adventure Complication Table, row by row (below 2, 2..12, above 12)
  const book = {
    low:    "S Mo Mo Mi Mi T T T Mi Mi Mo Mo S",
    normal: "S Mo Mo Mi Mi T T Mi Mi Mo Mo S S",
    high:   "S S Mo Mo Mi Mi T Mi Mi Mo Mo S S"
  };
  const word = { S: "major", Mo: "moderate", Mi: "minor", T: "trivial" };
  check(eq(Object.keys(M.SEVERITY_TABLE), [...C.HOSTILITIES]), "the table has one column per hostility");
  for (const [h, row] of Object.entries(book)) {
    const want = row.split(" ").map((w) => word[w]);
    check(eq([...M.SEVERITY_TABLE[h]], want), `the ${h} column is the book's (${M.SEVERITY_TABLE[h].join(",")})`);
    for (let t = 0; t <= 14; t++) check(M.severityFor(t, h).severity === want[t < 2 ? 0 : t > 12 ? 12 : t - 1], `${h} ${t} reads row ${M.severityRow(t)}`);
  }
  check(M.severityFor(7, "normal").severity === "trivial" && M.severityFor(7, "normal").encounter === "none", "a 7 in normal hostility is a Trivial non-encounter");
  check(M.severityFor(12, "normal").severity === "major" && M.severityFor(12, "normal").encounter === "average", "a 12 in normal hostility is Severe: an average encounter");
  check(eq(Object.values(M.ENCOUNTERS), ["none", "veryEasy", "easy", "average"]) && eq(Object.keys(M.ENCOUNTERS), [...C.SEVERITIES]), "every Severity names its encounter, mildest first");
  for (const h of C.HOSTILITIES) for (let t = 2; t <= 12; t++) {
    const plain = M.severityFor(t, h), worse = M.severityFor(t, h, { dangerous: true });
    const i = C.SEVERITIES.indexOf(plain.severity);
    check(worse.severity === C.SEVERITIES[Math.min(3, i + 1)] && worse.base === plain.severity && worse.worse === (i < 3), `Dangerous takes the next band up (${h} ${t})`);
  }
  check(M.severityFor(12, "high", { dangerous: true }).severity === "major", "Dangerous never goes past Severe");
  check(M.severityFor(7, "bogus").hostility === "normal", "an unknown hostility reads the normal column");
  // the Severity roll as it travels: its result is always recomputed from its faces
  const forged = M.normalizeSeverityRoll({ faces: [6, 6], hostility: "normal", call: "risky", severity: "trivial", encounter: "none" });
  check(forged.severity === "major" && forged.total === 12, "a Severity roll's result comes from its faces, never from what it claims");
  check(M.normalizeSeverityRoll({ faces: [7, 1] }) === null && M.normalizeSeverityRoll({ faces: [3] }) === null && M.normalizeSeverityRoll(null) === null, "a Severity roll without two real faces is refused");
  check(M.normalizeSeverityRoll({ faces: [1, 1], call: "dangerous" }).worse === true, "a Dangerous Severity roll is one band worse");
  // a Complication waiting for a hand
  const pend = M.normalizePending({ id: "a", roll: "r", call: "dangerous", clock: "daily", scene: "s", mode: "player", roller: "u1" });
  check(eq(pend, { id: "a", roll: "r", call: "dangerous", clock: "daily", scene: "s", mode: "player", roller: "u1" }), "a waiting Complication keeps what it needs");
  check(M.normalizePending({ id: "a", mode: "gm", roller: "u1" }).roller === "" && M.normalizePending({ id: "a", mode: "auto" }).mode === "gm", "only a player-mode wait names a roller, and nothing waits on auto");
  check(M.normalizePending({ mode: "gm" }) === null && M.normalizePending("x") === null, "a wait with no id is nothing");
  const held = M.normalizeState({ ...M.emptyState(0), pending: { id: "p1", mode: "gm" } }, 0);
  check(held.pending?.id === "p1" && M.cloneState(held).pending !== held.pending && M.emptyState(0).pending === null, "the wait rides the state, copied with it, and a fresh clock has none");
  const daily = M.risky(M.emptyState(15 * H, "daily"), {}, seq(6, 6, 1));
  check(daily.roll.clock === "daily" && daily.roll.count === 3 && eq(daily.state.daily.faces.slice(0, 3), [6, 6, 1]), "Risky on the Daily Clock rolls its Watches' dice");
  check(M.facesNeeded(M.risky, hourlyAt(0, [1, 2, 3, 4]), {}) === 4 && M.facesNeeded(M.risky, hourlyAt(0), {}) === 1, "facesNeeded counts the dice a call throws");
}

/* ---------------------------- Take back, odds ---------------------------- */
{
  let tb = M.takeBack(hourlyAt(0, [3, 4]), { now: 5000 });
  check(tb && tb.socket === 1 && tb.rewind === STRETCH && eq(tb.state.hourly.faces, [3]), "Take back on the Hourly Clock removes the last die and rewinds one stretch");
  check(M.takeBack(hourlyAt(0), { now: 0 }) === null, "an empty clock has nothing to take back");
  const now = 11 * H + 1800;   // Midday, two dice
  tb = M.takeBack(M.emptyState(now, "daily"), { now });
  check(tb && tb.state.daily.n === 1 && M.watchOf(now - tb.rewind) === 1, "Take back on the Daily Clock rewinds into the previous Watch");
  const pct = [0, 1, 2, 3, 4, 5, 6].map(M.oddsPercent);
  check(eq(pct, ["16.7", "16.7", "30.6", "42.1", "51.8", "59.8", "66.5"]), `the odds read 16.7 … 66.5 (got ${pct})`);
  check(Math.abs(M.odds(3) - (1 - (5 / 6) ** 3)) < 1e-12, "the odds are 1 − (5/6)^n");
}

/* --------------------------- leaving the Hourly -------------------------- */
{
  const rows = [1, 2, 3, 4, 5].map((n) => M.leavingHourly(hourlyAt(0, Array(n).fill(4))).choice);
  check(eq(rows, ["let", "let", "clear", "clear", "clear"]), `leaving defaults by at least half full (got ${rows})`);
  check(M.leavingHourly(hourlyAt(0)) === null && M.leavingHourly(M.emptyState(0, "daily")) === null, "nothing to decide with an empty or inactive Hourly Clock");
  let r = M.switchClock(hourlyAt(0, [4, 4, 4]), "daily", { now: 15 * H }, always(2));
  check(r.roll?.kind === "clearing" && r.roll.count === 6 && r.state.active === "daily", "Clear now throws the Clearing (the clock rounded up to full)");
  check(r.state.daily.n === 3, "…and the Daily Clock is the time of day");
  r = M.switchClock(hourlyAt(0, [4, 4]), "daily", { now: 15 * H, resolution: "let" }, always(2));
  check(!r.roll && eq(types(r.events), ["cleared", "clock"]), "Let it go drops the dice unthrown");
  r = M.switchClock(M.emptyState(15 * H, "daily"), "hourly", { now: 15 * H }, always(2));
  check(r.state.active === "hourly" && r.state.hourly.faces.length === 0 && r.state.hourly.start === 15 * H, "the Hourly Clock starts empty when it becomes Active");
  r = M.switchClock(hourlyAt(0, [4]), "hourly", { now: 0 });
  check(!r.events.length, "switching to the clock already Active does nothing");
}

/* --------------------------- the drawn state ----------------------------- */
{
  // replaying the beats on the drawn state lands where the truth does
  const t0 = 10 * H;
  const start = hourlyAt(t0, [2, 2, 2]);
  const r = M.advance(start, { from: t0, to: t0 + 5 * STRETCH }, always(4));
  let drawn = start, peak = 0;
  for (const e of r.events) { drawn = M.applyEvent(drawn, e); peak = Math.max(peak, M.seated(drawn)); }
  check(peak === 6, "while the sixth die's Clearing plays the drawn clock is full");
  check(M.seated(drawn) === M.seated(r.state) && drawn.active === r.state.active, "the beats replayed on the drawn state land on the truth");
  // normalizer
  const n = M.normalizeState({ active: "nope", hourly: { faces: [9, 1, "x", 3, 4, 5, 6] }, daily: { n: 99 } }, 0);
  check(n.active === "daily" && n.hourly.faces.length === 5 && n.hourly.faces[0] === null && n.daily.n === 5, "the normalizer repairs a broken state");
  check(eq(M.normalizeState(null, 15 * H), M.emptyState(15 * H)), "no stored state reads as a fresh clock");
  check(M.normalizeRoll({ kind: "risky", sealed: true, faces: [1] }).faces === null, "a sealed roll carries no faces");
  const sealed = M.sealRoll(M.makeRoll({ kind: "risky", call: "risky", clock: "hourly", faces: [1, 1] }));
  check(sealed.faces === null && sealed.complication === null && sealed.ones === null && sealed.count === 2, "the secret roll seals the faces and the Complication, and keeps the count");
}

/* ------------------------- who sees what: the view ----------------------- */
{
  const now = 15 * H + 1234;
  const st = M.risky(hourlyAt(now - 1800, [4, 4, 4]), {}, seq(1, 2, 3)).state;
  const marks = M.marksFor({ clock: "hourly", now, start: st.hourly.start, mission: { active: true, kind: "deadline", label: "Ritual", target: st.hourly.start + 4 * STRETCH + 30 } });
  const player = M.viewFor({ state: st, now, truth: false, marks, clock: "15:20" });
  const gm = M.viewFor({ state: st, now, truth: true, marks, clock: "15:20" });
  const pj = JSON.stringify(player);
  check(player.gm === null, "a player's view carries no GM block");
  check(!/15:20|"odds"|"hand"|"clock"|worldTime|"start"/.test(pj), "a player's view carries no time, no odds and no hand");
  check(!/\d\d:\d\d/.test(pj) && !pj.includes(String(now)), "no exact time anywhere in a player's view");
  check(gm.gm?.clock === "15:20" && gm.gm.odds === "42.1" && Number.isFinite(gm.gm.hand), "the GM's view has the minutes, the odds and the hand");
  check(player.marks.length === 1 && player.marks[0].seg === 4 && player.marks[0].kind === "deadline", "an Hourly-scale deadline marks the Hourly face");
  const dmarks = M.marksFor({ clock: "daily", now, events: [{ name: "Lantern Festival", watch: "dusk" }, { name: "No time" }], watchKeys: ["dawn", "morning", "midday", "afternoon", "dusk", "midnight"] });
  check(dmarks.length === 1 && dmarks[0].seg === 4, "today's events mark the Watch they fall in on the Daily face (none without a Watch)");
  const locked = M.viewFor({ state: st, now, truth: true, locked: true });
  check(locked.locked && !locked.gm.canRoll && !locked.gm.canTimePass && !locked.gm.canTakeBack, "a locked clock offers the GM no call");
  const pv = D.dialSvg(player, { lights: ["twilight", "daylight", "daylight", "daylight", "twilight", "darkness"] });
  const gv = D.dialSvg(gm, {});
  check(!/gltn-hand/.test(pv) && /gltn-hand/.test(gv), "the dial draws the hand for the GM only");
  check((pv.match(/data-socket=/g) ?? []).length === 6 && (pv.match(/data-seg=/g) ?? []).length === 6, "the dial draws six segments and six Sockets");
  check((pv.match(/class="gltn-die"/g) ?? []).length === 3, "the dial draws the three seated dice");
  check(!/class="gltn-die"/.test(D.dialSvg(player, { drawsDice: true })), "a renderer that draws its own dice gets no 2D glyphs");
  check(/data-face="1"/.test(pv), "a seated die shows its last face");
  // the Daily face carries its heat on the rim: one slab behind each seated die, the whole rim when full,
  // still there while a Clearing lifts the dice out; the Hourly face's heat is its segments, so it draws none
  const rim = (v, o = {}) => (D.dialSvg(v, o).match(/class="gltn-rimheat/g) ?? []).length;
  const seatedN = player.sockets.filter((x) => x.state === "seated").length;
  check(rim({ ...player, face: "daily" }) === seatedN && seatedN > 0 && rim({ ...player, face: "hourly" }) === 0, "the Daily face draws a rim slab behind each seated die, the Hourly face none");
  check(rim({ ...player, face: "daily", n: 6 }) === 6 && rim({ ...player, face: "daily" }, { drained: true }) === seatedN, "a full Daily clock is a full rim, and a Clearing's lift keeps the heat until the clock empties");
  // the heat pours: the pour is clipped to the very sector the dial draws for that stretch, so it lands on the slab
  // that replaces it; the stretch is held unlit only while its pour runs; a drain holds every lit stretch
  for (const face of ["hourly", "daily"]) {
    const v = { ...player, face };
    const lit = D.litStretches(v);
    check(lit.length > 0 && lit.every((k) => Number.isInteger(k)), face + ": the lit stretches are named");
    const k = lit[0], pour = D.pourSvg(v, [k]);
    const drawn = face === "daily" ? new RegExp('<path d="([^"]+)" class="gltn-rimheat[^"]*" data-rimheat="' + k + '"').exec(D.dialSvg(v))?.[1]
      : new RegExp('data-seg="' + k + '"><path d="([^"]+)" class="gltn-body"').exec(D.dialSvg(v))?.[1];
    check(!!drawn && pour.includes('<path d="' + drawn + '" fill="white"/>'), face + ": the pour is clipped to the stretch's own slab");
    check((pour.match(/class="gltn-pour-arc"/g) ?? []).length === 2 && (pour.match(/pathLength="1"/g) ?? []).length === 2, face + ": a pour runs both ways out of the Socket");
    const held = D.dialSvg(v, { pour: [k] });
    check((held.match(/is-pouring/g) ?? []).length === 1 && !/is-pouring/.test(D.dialSvg(v)), face + ": only the pouring stretch is held unlit, and only while it pours");
    check((D.dialSvg(v, { drain: true }).match(/is-draining/g) ?? []).length === lit.length, face + ": a drain holds every lit stretch");
  }
  const tcss = strip(read("styles/clocks-tracker-tension.css"));
  check(/@property --gltn-tone \{ syntax: "<color>"/.test(tcss) && /\.gltn-dialbox \{[^}]*transition: --gltn-tone/.test(tcss), "the heat is a typed colour, so a rung glides into the next");
  check(/\.gltn-pour-arc \{[^}]*stroke-dashoffset: 1/.test(tcss), "a pour layer starts empty, whatever frame it lands in");
  check(/class="gltn-rimtab is-deadline"/.test(pv), "the deadline is a rim tab");
}

/* ----------------------------- the socket -------------------------------- */
{
  const users = new Map([["gm1", { isGM: true }], ["p1", { isGM: false }]]);
  check(M.attestedGM({ attested: "gm1" }, users) === true, "a server-attested GM is honoured");
  check(M.attestedGM({ attested: "p1" }, users) === false, "a server-attested player is refused");
  check(M.attestedGM({ attested: null }, users) === false && M.attestedGM(null, users) === false, "an unattested message is refused");
  check(M.attestedGM({ attested: "ghost" }, users) === false, "an unknown sender is refused");
  const ctl = strip(read("scripts/features/clocks-tracker/tension/controller.mjs"));
  const at = ctl.indexOf("_onSocket(payload, meta) {");
  const body = ctl.slice(at, ctl.indexOf("_onSetting(setting) {", at));
  const guard = body.indexOf("M.attestedGM(meta, game.users)");
  const ask = body.indexOf('payload.type === "severityAsk"');
  const others = body.slice(guard).match(/payload\.type === "(\w+)"/g) ?? [];
  check(guard > 0 && ask > 0 && ask < guard && body.slice(0, guard).match(/payload\.type === "/g)?.length === 1, "the socket handler asks attestedGM before anything but the one player request");
  check(others.length >= 3 && !others.some((o) => o.includes("severityAsk")), "every other message is read after attestedGM");
  const askBody = body.slice(ask, guard);
  check(/meta\?\.attested/.test(askBody) && /p\.roller !== by/.test(askBody) && /p\.mode !== "player"/.test(askBody) && /isActiveGM\(\)/.test(askBody),
    "a player's Severity request is honoured only from the server-attested player the GM asked, by the active GM");
  check(/rollFaces\(2\)/.test(ctl) && /_severity\(p, by\)/.test(ctl), "the Severity's 2d6 is a Foundry Roll on the active GM's client");
  check(/events\.filter\(\(e\) => e\.type !== "severity"\)/.test(ctl), "a sealed viewer's batch carries no Severity (it does not know a Complication came)");
  check(/const mode = secret \? "auto" : Store\.severityMode\(\)/.test(ctl), "under the secret roll the Severity is always thrown at once");
  check(/onSocket\(TENSION_SOCKET,\s*\(payload,\s*_claimed,\s*meta\)\s*=>\s*this\._onSocket\(payload,\s*meta\)\)/.test(ctl), "the socket handler is handed the server's attestation");
  check(!/game\.socket/.test(ctl), "the controller never calls game.socket directly");
  check(!/toMessage\(|dice3d|dice-so-nice/.test(ctl), "the controller never posts a Roll or reaches Dice So Nice");
  check(/new Roll\(`\$\{n\}d6`\)/.test(ctl) && /evaluate\(\)/.test(ctl), "faces are rolled with a Foundry Roll");
  check(/recipients:\s*sealedIds/.test(ctl) && /M\.sealRoll\(e\.roll\)/.test(ctl), "under the secret roll the players' batch is sealed and sent only to them");
  check(/if \(!Store\.isActiveGM\(\)\)[\s\S]{0,200}type: "intent"/.test(ctl), "another GM's call is sent to the active GM as an intent");
}

/* ------------------------------ the hooks -------------------------------- */
{
  const names = Object.values(C.TENSION_HOOKS);
  check(names.every((n) => /^gluniverse\.tension\.[a-z]+$/.test(n)) && new Set(names).size === names.length, "every hook is a unique gluniverse.tension.* name");
  const ctl = strip(read("scripts/features/clocks-tracker/tension/controller.mjs"));
  const fired = new Set([...ctl.matchAll(/Hooks\.callAll\(TENSION_HOOKS\.([a-z]+)/g)].map((m) => m[1]));
  for (const k of Object.keys(C.TENSION_HOOKS)) check(fired.has(k), `the hook ${k} is declared and never fired`);
  for (const k of fired) check(k in C.TENSION_HOOKS, `the controller fires TENSION_HOOKS.${k}, which is not declared`);
  const files = ["scripts/features/clocks-tracker/tension/controller.mjs", "scripts/features/clocks-tracker/apps/hud.js", "scripts/features/clocks-tracker/module.js"];
  for (const f of files) check(!/["'`]gluniverse\.tension\./.test(strip(read(f))), `${f} spells a hook name out instead of reading TENSION_HOOKS`);
  const doc = read("docs/TENSION_CLOCK.md");
  const seams = doc.slice(doc.indexOf("## Seams"));
  check(doc.includes("## Seams"), "docs/TENSION_CLOCK.md has a Seams section");
  for (const n of names) check(seams.includes(n), `docs/TENSION_CLOCK.md "Seams" does not document ${n}`);
  check(/registerTensionRenderer/.test(seams), "the Seams section documents registerTensionRenderer");
}

/* ------------------------------- i18n ------------------------------------ */
{
  const lang = JSON.parse(read("lang/tension-clock.en.json"));
  const all = { ...JSON.parse(read("lang/clocks-tracker.en.json")), ...lang, ...JSON.parse(read("lang/en.json")) };
  const sources = [
    "scripts/features/clocks-tracker/tension/controller.mjs", "scripts/features/clocks-tracker/tension/settings.mjs",
    "scripts/features/clocks-tracker/apps/hud.js", "scripts/features/clocks-tracker/apps/tension-tables.js",
    "scripts/features/clocks-tracker/module.js", "templates/clocks-tracker/hud.hbs"
  ];
  let literal = 0;
  for (const f of sources) {
    const s = read(f);
    for (const m of s.matchAll(/["'`](GLTN\.[A-Za-z0-9_.]+)["'`]/g)) { literal++; check(m[1] in all, `${f} uses ${m[1]}, which is in no lang file`); }
    for (const m of s.matchAll(/`(GLTN\.[A-Za-z0-9_.]*)\$\{/g)) {
      const families = { "GLTN.call.": [...C.CALLS, "time"], "GLTN.severity.": C.SEVERITIES, "GLTN.clock.": C.CLOCKS, "GLTN.toggle.": C.CLOCKS, "GLTN.settings.table.": C.SEVERITIES,
        "GLTN.hostility.": C.HOSTILITIES, "GLTN.encounter.": Object.values(M.ENCOUNTERS), "GLTN.settings.severityRoll.": C.SEVERITY_MODES };
      const fam = families[m[1]];
      check(!!fam, `${f} builds a GLTN key from "${m[1]}\${…}", a family this check does not know`);
      for (const v of fam ?? []) {
        const key = m[1] === "GLTN.settings.table." ? `${m[1]}${v}.name` : `${m[1]}${v}`;
        check(key in all, `the runtime-built key ${key} is not defined`);
      }
    }
  }
  check(literal > 40, `only ${literal} GLTN keys found in the sources; the scan is not reading them`);
  // a key that is also another's head drops the whole file when Foundry expands it
  const keys = Object.keys(lang);
  for (const k of keys) check(!keys.some((o) => o.startsWith(`${k}.`)), `lang/tension-clock.en.json: ${k} is also the head of another key (Foundry drops the file)`);
  check(keys.every((k) => k.startsWith("GLTN.")), "every key in lang/tension-clock.en.json is GLTN.*");
  const manifest = JSON.parse(read("module.json"));
  check(manifest.languages.some((l) => l.path === "lang/tension-clock.en.json"), "module.json loads lang/tension-clock.en.json");
  check(manifest.styles.includes("styles/clocks-tracker-tension.css"), "module.json loads styles/clocks-tracker-tension.css");
}

/* ----------------------------- names and CSS ----------------------------- */
{
  check(Object.values(C.TN_SETTINGS).every((k) => k.startsWith("tension.")) && C.SEVERITIES.every((s) => C.tableSetting(s).startsWith("tension.")), "every setting is under tension.");
  check(Object.values(C.TN_FLAGS).every((k) => k.startsWith("tension.")), "every scene flag is under tension.");
  const subs = read("scripts/features/clocks-tracker/sub-features.mjs");
  check(/id: "clocks-tension"[\s\S]*?settingPrefix: "tension\."/.test(subs), "the feature owns the tension. prefix");
  const css = strip(read("styles/clocks-tracker-tension.css"));
  check(!/(^|[\s,}]):root\b/.test(css), "the Tension stylesheet writes nothing on :root");
  for (const m of css.matchAll(/@keyframes\s+([A-Za-z0-9_-]+)/g)) check(m[1].startsWith("gltn-"), `keyframes ${m[1]} is not gltn-`);
  check(!/\b\d+(\.\d+)?m?s\s+(ease|linear|cubic-bezier)/.test(css) && !/transition:[^;]*\b\d+m?s\b/.test(css), "no raw duration in the Tension stylesheet");
  check(!/rgba?\(\s*255\s*,\s*255\s*,\s*255/.test(css) && !/#[0-9a-fA-F]{3,8}\b/.test(css), "no raw veil or hex in the Tension stylesheet");
  check(!/@media\s*\(prefers-reduced-motion/.test(css), "the Tension stylesheet does not honour the OS reduced-motion preference (suite rule)");
  const dial = read("scripts/features/clocks-tracker/tension/dial.mjs");
  const classes = [...dial.matchAll(/class="([^"$]+)"/g)].flatMap((m) => m[1].split(/\s+/)).filter(Boolean);
  check(classes.every((c) => c.startsWith("gltn-") || /^(is|l|n|face)-|^n\d$/.test(c)), "every class the dial draws is gltn- (or a state modifier)");
  for (const f of ["model.mjs", "dial.mjs", "const.mjs", "renderer.mjs", "heat.mjs"]) {
    const s = strip(read(`scripts/features/clocks-tracker/tension/${f}`));
    check(!/\bgame\.|\bcanvas\.|\bfoundry\.|\bui\.|\bdocument\.|\bwindow\./.test(s), `tension/${f} reaches the world or the DOM`);
  }
}

/* --------------------------- the stream's row ---------------------------- */
{
  const cf = await import(new URL("scripts/features/stream/chat-filter.mjs", ROOT));
  const row = cf.CHAT_FILTER_ROWS.find((r) => r.id === "tension");
  check(!!row && cf.DEFAULT_CHAT_FILTER.rows.tension.player === false && cf.DEFAULT_CHAT_FILTER.rows.tension.gm === false, "the stream's Tension Clock row is off by default");
  check(cf.classifyMessage({ tension: true, style: 0 }) === "tension", "a Tension Clock line files under its own row");
  check(cf.classifyMessage({ style: 0 }) === "other", "an ordinary message still files under other");
  const overlay = read("scripts/features/stream/chat-overlay.js");
  check(/tension:\s*Boolean\(message\?\.flags\?\.\[MODULE_ID\]\?\.tension\?\.line\)/.test(overlay), "the cloned-card path hands classifyMessage the Tension Clock flag");
  const ctl = read("scripts/features/clocks-tracker/tension/controller.mjs");
  check(/\[TN_CHAT_FLAG\]: \{ line: true/.test(ctl), "the chat line carries the flag the filter reads");
}

/* ------------------------------ the chat cards --------------------------- */
{
  const CC = await import(new URL("scripts/features/clocks-tracker/tension/chat-card.mjs", ROOT));
  const lang = { ...JSON.parse(read("lang/tension-clock.en.json")) };
  const missing = new Set();
  const t = (k, d) => { if (!(k in lang)) missing.add(k); return String(lang[k] ?? k).replace(/\{(\w+)\}/g, (_, n) => d?.[n] ?? ""); };
  const base = { call: "risky", clock: "hourly", count: 3, faces: [1, 4, 6], complication: true };
  const pub = CC.chatCardHtml(base, t);
  const sealed = CC.chatCardHtml({ ...base, faces: null, sealed: true }, t);
  const gm = CC.chatCardHtml({ ...base, call: "dangerous", gm: true }, t);
  const safe = CC.chatCardHtml({ ...base, faces: [2, 3, 5], complication: false }, t);
  const sevRoll = M.normalizeSeverityRoll({ call: "dangerous", clock: "hourly", faces: [3, 4], hostility: "normal", draw: { table: "Wilds", name: "Wolves", desc: "<b>R</b>" } });
  const sevPub = CC.severityCardHtml(sevRoll, t);
  const sevGm = CC.severityCardHtml({ ...sevRoll, gm: true, byName: "Ana" }, t);
  const sevNone = CC.severityCardHtml({ ...sevRoll, draw: null }, t);
  for (const h of C.HOSTILITIES) for (const f of [[1, 1], [3, 4], [6, 6]]) CC.severityCardHtml(M.normalizeSeverityRoll({ faces: f, hostility: h }), t);
  const single = CC.chatCardHtml({ ...base, count: 1, faces: [5], complication: false, single: true }, t);
  for (const call of ["risky", "dangerous", "clearing"]) for (const clock of ["hourly", "daily"]) CC.chatCardHtml({ ...base, call, clock, gm: true }, t);
  check(!missing.size, `the chat cards read keys that are in no lang file: ${[...missing].join(", ")}`);
  check(/class="gltn-card is-complication/.test(pub) && /gltn-card-die f1 is-lit/.test(pub), "the table's card shows the dice as they landed, the 1 lit");
  check(!/Trivial|Minor|Moderate|Severe/.test(pub + gm) && /Severity next/.test(pub), "a roll's card names no Severity: it says the Severity comes next");
  check(/class="gltn-card is-severity sev-minor/.test(sevPub) && /Minor/.test(sevPub) && /Very easy encounter/.test(sevPub) && /2d6 = 7/.test(sevPub),
    "the Severity card names the Severity, what it brings and the 2d6 (a Dangerous 7 in normal hostility is Minor)");
  check((sevPub.match(/gltn-card-die f\d/g) ?? []).length === 2 && /Normal hostility/.test(sevPub), "the Severity card draws its two dice and the hostility it was read on");
  check(/one band worse than Trivial/.test(sevPub), "a Dangerous Severity says what it would have been");
  check(/<b class="gltn-card-draw">Wolves<\/b><div class="gltn-card-desc"><b>R<\/b><\/div>/.test(sevPub) && /gltn-card-result is-empty/.test(sevNone), "the Severity card prints the table's answer, or asks the GM to narrate");
  check(/gltn-card-tag/.test(sevGm) && !/gltn-card-tag/.test(sevPub) && /thrown by Ana/.test(sevGm), "a whispered Severity card is tagged GM only, and names the player who threw it");
  check(/class="gltn-card is-sealed/.test(sealed) && !/gltn-card-die f\d/.test(sealed) && (sealed.match(/is-sealed"/g) ?? []).length === 3,
    "a secret roll's card draws blank dice, one per die thrown, and no face");
  check(!/Complication|Moderate|gltn-card-ones/.test(sealed), "a secret roll's card carries no verdict, Severity or count of 1s");
  check(/gltn-card-tag/.test(gm) && !/gltn-card-tag/.test(pub), "only the GM's card is tagged GM only");
  check(!/gltn-card-result/.test(pub + gm), "a roll's card carries no table answer: that is the Severity card's");
  check(/class="gltn-card is-safe/.test(safe) && !/is-lit/.test(safe) && !/gltn-card-ones/.test(safe), "a safe roll is the paper card, nothing lit");
  check(/not kept/.test(single), "an empty clock's one die says it is not kept");
  check(!/<script|onerror/i.test(CC.chatCardHtml({ ...base, call: "<script>", clock: "x\" onerror=\"y" }, t)), "nothing from the roll reaches the card unescaped");
  check(!/<script|<img| onerror="/i.test(CC.severityCardHtml({ ...sevRoll, severity: "<img>", hostility: "\" onerror=\"", draw: { table: "<script>", name: "<img onerror=1>" }, byName: "<script>" }, t)), "nothing but a result's own description reaches the Severity card unescaped");
  const css = strip(read("styles/clocks-tracker-tension.css"));
  check(/\.chat-message\.gltn-msg \{[^}]*padding: 0[^}]*background: var\(--gl-is-ink-1\)[^}]*border:/.test(css), "the card takes over its entry: no padding, its own ink and frame");
  check(/\.chat-message\.gltn-msg \.message-header \{[^}]*position: absolute/.test(css) && /\.chat-message\.gltn-msg \.message-header :is\(\.message-sender, \.flavor-text, \.whisper-to\) \{ display: none; \}/.test(css),
    "Foundry's header is reduced to its corner (no sender, flavour or whisper line)");
  check(/\.chat-message\.gltn-msg \.message-content \{[^}]*padding: 0/.test(css), "the content box adds no inset around the card");
  check(/:where\([^)]*\.gltn-card\) \{/.test(css), "the card is a root of the scoped skin");
  const mod = strip(read("scripts/features/clocks-tracker/module.js"));
  check(/tension\?\.line\) \{\s*el\.classList\.add\("gltn-msg"\);\s*hydrateCard\(el\);/.test(mod), "a Tension Clock message is tagged for the takeover and its dice drawn");
  // Foundry's server strips SVG from a message: the card stores spans, drawn when it renders.
  check(![pub, sealed, gm].some((h) => /<svg|<path/.test(h)), "a stored card carries no SVG (the server would strip it)");
  const f1 = CC.dieSvg("gltn-card-die f1 is-lit"), f4 = CC.dieSvg("gltn-card-die f4"), blank = CC.dieSvg("gltn-card-die is-sealed");
  check(/gltn-die-danger/.test(f1) && /gltn-die-pips/.test(f4) && !/gltn-die-danger/.test(f4), "a drawn 1 is the hazard plate, a 4 its pips");
  check(!/gltn-die-pips|gltn-die-danger/.test(blank) && /gltn-die-body/.test(blank), "a sealed die is drawn blank");
  const ctl = read("scripts/features/clocks-tracker/tension/controller.mjs");
  check((ctl.match(/content: chatCardHtml\(/g) ?? []).length === 2 && !/gltn-line/.test(ctl), "both chat messages are cards");
}

/* -------------------------- the HUD's promises --------------------------- */
{
  const hud = strip(read("scripts/features/clocks-tracker/apps/hud.js"));
  check(!/hudVisibleToPlayers/.test(hud), "the HUD no longer reads the old player switch (it is on every screen)");
  check(/truth: seesTruth\(\)/.test(hud) && !/isGM \?\? false,\s*\n\s*collapsed/.test(hud), "the HUD decides the GM's view by seesTruth (the stream login gets the player's)");
  check(/setFallbackRenderer\(this\._fallbackRenderer\(\)\)/.test(hud), "the HUD installs the 2D fallback renderer");
  const mod = strip(read("scripts/features/clocks-tracker/module.js"));
  const wire = mod.slice(mod.indexOf("function registerKeybindings()"), mod.indexOf("async function toggleHud()"));
  check(/"tension\.timePasses"/.test(wire) && /"tension\.risky"/.test(wire), "the two keybindings are registered with the shared ones (once)");
  const tpl = read("templates/clocks-tracker/hud.hbs");
  check(/\{\{#if truth\}\}[\s\S]*data-action="timePasses"/.test(tpl), "the GM's calls are drawn only for the truth");
  check(!/data-gmclock[\s\S]*\{\{else\}\}[\s\S]*data-gmclock/.test(tpl) && /\{\{#if truth\}\}\s*<div class="gmread"/.test(tpl), "the exact time is drawn only for the truth");
}

/* ---------------------------- the heat is light --------------------------- */
// docs/adr/0023-tension-heat-light.md. Everything here fails silently: a uniform the host never
// writes holds the driver's 0 (a black plate, or a plate that never pours); a stretch the dial
// leaves clear with no layer under it is a hole; a layer seated over the Sockets buries the dice;
// a rate on uPhase that is not a whole number of turns steps once a loop.
{
  const HT = await import(new URL("scripts/features/clocks-tracker/tension/heat.mjs", ROOT));
  const host = strip(read("scripts/features/clocks-tracker/tension/heat-host.mjs"));
  const frag = HT.HEAT_FRAG;
  const declared = [...frag.matchAll(/^uniform\s+\w+\s+(\w+)/gm)].map((m) => m[1]);
  check(eq([...declared].sort(), [...HT.HEAT_UNIFORMS].sort()), `the heat's uniform list is exactly what its shader declares (declared ${declared}, listed ${HT.HEAT_UNIFORMS})`);
  for (const u of HT.HEAT_UNIFORMS) check(new RegExp(`gl\\.uniform\\w+\\(loc\\.${u}\\b`).test(host), `the heat layer never writes ${u}: it holds the driver's value`);
  const body = frag.replace(/^uniform.*$/gm, "");
  for (const u of declared) check(new RegExp(`\\b${u}\\b`).test(body), `the heat's shader declares ${u} and never reads it`);
  // whole turns: every rate on uPhase is a whole-number literal or a count built with floor(); the flow's
  // rate is its caller's, so every call of flowAt hands it a whole-number literal
  const flowTurns = [...frag.matchAll(/flowAt\((?:[^(),]|\([^()]*\))*,\s*([^,]+),/g)].map((m) => m[1].trim()).filter((t) => t !== "float k");
  for (const m of frag.matchAll(/uPhase((?:\s*\*\s*[\w.]+)+)/g)) {
    const terms = m[1].split("*").map((x) => x.trim()).filter(Boolean);
    const whole = terms.every((x) => /^\d+\.0$/.test(x) || new RegExp(`float ${x} = [^;]*floor\\(`).test(frag) || (x === "k" && flowTurns.length > 0 && flowTurns.every((t) => /^\d+\.0$/.test(t))));
    check(whole, `uPhase * ${m[1]} is not a whole number of turns: the heat steps once every ${HT.HEAT_LOOP} s`);
  }
  check(HT.SHED_ORDER.every((n) => new RegExp(`allows\\("${n}"\\)`).test(host)), "every rung of the heat's SHED_ORDER is read by its host");
  check(/Budget\.ladder\(LADDER_ID, SHED_ORDER\)/.test(host) && /Surfaces\.register\(/.test(host), "the heat sheds on the one frame clock and is a registered surface");
  check(/SharedFx\.renderer\(\)\.drawProgram\(/.test(host) && !/getContext\(\s*["'`]webgl/.test(host), "the heat draws on the time HUD's one shared context, never a context of its own");
  check(/HEAT_LOOP/.test(host) && /this\._t % HEAT_LOOP/.test(host), "the heat's time reaches the shader as a phase of its loop");
  check(/!this\.level\.still/.test(host) && HT.heatLevel({ heat: 3, locked: true }).still === true, "a clock locked by combat keeps its heat and holds it still");
  // what each stretch shows
  const v = { face: "hourly", n: 3, heat: 3, segments: [0, 1, 2, 3, 4, 5].map((k) => ({ k, state: k < 3 ? "passed" : k === 3 ? "current" : "future", sixth: k === 5 })),
    sockets: [0, 1, 2, 3, 4, 5].map((k) => ({ k, state: k < 3 ? "seated" : k === 3 ? "next" : "empty", face: k < 3 ? 4 : null, sixth: k === 5 })), marks: [] };
  check(eq(HT.heatTargets(v), [1, 1, 1, 0, 0, 0]) && eq(HT.heatTargets(v, { pour: [2] }), [1, 1, 0, 0, 0, 0]), "a lit stretch is lit; one held for its pour starts dark for the pour to raise");
  check(eq(HT.heatOwned(v, { pour: [2] }), [1, 1, 1, 0, 0, 0]), "the layer owns every lit stretch and the one held for its pour");
  check(HT.heatLevel({ heat: 5 }).throb === 1 && HT.heatLevel({ heat: 4 }).throb === 0 && HT.heatLevel({ heat: 6 }).heat === 1, "the heat throbs one step from the Clearing, and is whole when full");
  const ease = HT.easingFn("cubic-bezier(0.4, 0, 0.2, 1)");
  check(ease(0) === 0 && ease(1) === 1 && ease(0.5) > 0.5 && HT.easingFn("linear")(0.3) === 0.3, "the pour's easing is the suite's curve");
  // the dial's two heats
  for (const face of ["hourly", "daily"]) {
    const fv = { ...v, face };
    const lit = D.litStretches(fv);
    const svg = D.dialSvg(fv, { heat: "svg" }), gl = D.dialSvg(fv, { heat: "gl" });
    check((svg.match(/class="gltn-heat"/g) ?? []).length === lit.length && !/data-heatslot/.test(svg), `${face}: the SVG heat draws one plate per lit stretch, and no slot`);
    check((D.dialSvg(fv, { heat: "svg", pour: [lit[0]] }).match(/class="gltn-heat"/g) ?? []).length === lit.length - 1 && !/class="gltn-heat"/.test(D.dialSvg(fv, { heat: "svg", drain: true })),
      `${face}: a stretch pouring or draining has no plate: the pour carries it`);
    check(!/class="gltn-heat"/.test(gl) && /class="gltn-svg is-glheat"/.test(gl), `${face}: the live heat's dial draws no plate of its own and says so`);
    const at = (re) => gl.search(re);
    check(at(/data-heatslot/) > at(/class="gltn-wash"/) && at(/data-heatslot/) < at(/class="gltn-tick"/) && at(/data-heatslot/) < at(/data-socket=/) && at(/data-heatslot/) < at(/data-seg=/),
      `${face}: the live heat is seated over the ground and under the ticks, the segments and the Sockets`);
    check(/<stop offset="[\d.]+" class="gltn-hs-white"\/>/.test(svg) && /class="gltn-hs-ember"/.test(D.pourSvg(fv, [lit[0]])), `${face}: the plate and its pour share the light's ramp`);
  }
  check(/class="gltn-heat-halo"/.test(D.dialSvg(v, { heat: "svg" })) && !/gltn-heat-halo/.test(D.dialSvg({ ...v, face: "daily" }, { heat: "svg" })), "on the Hourly face a seated die lights the ground round its Socket");
  const tcss = strip(read("styles/clocks-tracker-tension.css"));
  check(/\.gltn-svg\.is-glheat \.gltn-seg:is\(\.is-passed, \.is-full\) \.gltn-body \{ fill: none; \}/.test(tcss) && /\.gltn-svg\.is-glheat \.gltn-rimheat \{ fill: none; \}/.test(tcss),
    "under the live heat the dial leaves its lit stretches clear");
  // the black body's stops follow the rung's typed heat colours, so the SVG plate glides as the live one does
  for (const s of ["white", "hot", "tone", "ember", "far"]) check(new RegExp(`stop\\.gltn-hs-${s} \\{ stop-color:[^}]*--gltn-heat`).test(tcss), `the plate's ${s} stop follows the heat's colours`);
  for (const p of ["--gltn-heat", "--gltn-heat-hot", "--gltn-heat-white"]) {
    check(new RegExp(`@property ${p} \\{ syntax: "<color>"`).test(tcss) && new RegExp(`transition:[^}]*${p} var\\(--gl-d-glide\\)`).test(tcss), `${p} is a typed colour that glides with the rung`);
    check(new RegExp(`getPropertyValue\\("${p}"\\)`).test(host), `the live heat reads ${p} off the dial box`);
    for (let n = 1; n <= 6; n++) check(new RegExp(`\\.gltn-dialbox\\.n${n} \\{[^}]*${p}:`).test(tcss), `rung n${n} states ${p}`);
  }
  // the ramp is one statement: the shader's stops and the SVG gradient's are HEAT_RAMP's
  check(Object.values(D.HEAT_RAMP).every((v, i, a) => i === 0 || v > a[i - 1]) && D.HEAT_RAMP.far === 1, "the heat's ramp runs outward, white to far");
  for (const v of Object.values(D.HEAT_RAMP).slice(0, -1)) check(frag.includes(`seg(${v}, `) || frag.includes(`, ${v}, t)`), `the shader's ramp carries HEAT_RAMP's ${v}`);
  // the sweep and the machining: both faces' plates are swept in the SVG, the heat's band only on the Hourly face
  check(HT.heatRing(D.GEO, "hourly").slant === D.GEO.slant && HT.heatRing(D.GEO, "daily").slant === 0 && D.GEO.slant > 0 && D.GEO_DISC.slant === D.GEO.slant, "the live heat is told the Hourly plates' sweep, and none for the Daily rim");
  check((frag.match(/gv = max\(gv, grooveAt\(/g) ?? []).length === D.HEAT_GROOVES.length, "the shader cuts every groove the dial lists");
  check(D.HEAT_GROOVES.every((g) => g.a1 - g.a0 < 54) && new Set(D.HEAT_GROOVES.map((g) => g.a1 - g.a0)).size === D.HEAT_GROOVES.length, "no groove runs a plate's whole width, and no two the same length: six plates never close a ring");
  // calm at rest: the stir is none below five dice, and a pour settles back to the level's own
  check(HT.heatLevel({ heat: 3 }).stir === 0 && HT.heatLevel({ heat: 4 }).stir === 0 && HT.heatLevel({ heat: 5 }).stir > 0 && HT.heatLevel({ heat: 6 }).stir > HT.heatLevel({ heat: 5 }).stir, "a clock of one to four dice rests unstirred; five simmers, full burns");
  { const L = HT.heatLevel({ heat: 3 });
    check(HT.heatStir(L) === 0 && HT.heatStir(L, { pouring: true }) === 1 && HT.heatStir(L, { since: 0 }) === 1 && HT.heatStir(L, { since: HT.HEAT_STIR.settle }) === 0
      && HT.heatStir(L, { since: HT.HEAT_STIR.settle / 2 }) < 0.5, "a pour stirs the clock whole and it settles back to rest"); }
  check(/fil = smoothstep\([\d.]+, [\d.]+, fil\) \* stir;/.test(frag) && /liveS = [^;]*smoothstep\([\d.]+, [\d.]+, stir\);/.test(frag) && /lifeS = liveS \*/.test(frag), "filaments and embers show only with the stir: a resting clock has neither");
  // the stir is each plate's own: the shader reads it per stretch, and the host raises it only on the stretch a pour runs on
  check(/uniform float uStir\[6\]/.test(frag) && /stir = stirOf\(k\)/.test(frag) && !/uStir(?!\[)/.test(frag.replace(/^uniform.*$/gm, "").replace(/\/\/.*$/gm, "")), "the stir is read per stretch, never as one number for the clock");
  check(/pouring: this\.anims\.has\(k\)/.test(host) && /this\._landed\[k\] = t/.test(host), "a pour stirs the stretch it runs on, and that stretch settles from its own landing");
  // the far end stays the far end: the ramp is bent by an exponent (1 stays 1), never scaled
  check(/float t = pow\(clamp\(\(dC - uNear\) \/ uReach, 0\.0, 1\.0\), /.test(frag) && HT.HEAT_BURN.hot > HT.HEAT_BURN.cool, "a fuller clock burns further out by bending the ramp, so the hub end is near black at every rung");
  // an ember holds on an ordinary display: its core is floored in device px
  check(new RegExp(`rc = max\\(${HT.HEAT_EMBER.core}, ${HT.HEAT_EMBER.px} \\* u\\)`).test(frag) && HT.HEAT_EMBER.px >= 1, "an ember's core never goes under a device pixel");
  // the Daily face's lines are lit only where the heat is, and its ticks are cut for their ground
  { const dv = { ...v, face: "daily" };
    for (const mode of ["svg", "gl"]) {
      const s = D.dialSvg(dv, { heat: mode }), n = D.litStretches(dv).length;
      check((s.match(/class="gltn-lip-heat"/g) ?? []).length === n && (s.match(/class="gltn-edge-heat"/g) ?? []).length === n, `daily (${mode}): each lit stretch lights its own lip and its own arc of the edge`);
      check((s.match(/class="gltn-tick is-onhot"/g) ?? []).length === 1 && (s.match(/class="gltn-tick is-onheat"/g) ?? []).length === 1, `daily (${mode}): the ticks over lit plates are cut for their ground`);
    }
    check(!/gltn-lip-heat|gltn-edge-heat|is-onhot/.test(D.dialSvg(v, { heat: "gl" })) && !/gltn-lip-heat/.test(D.dialSvg(dv, { heat: "gl", drain: true })), "the Hourly face and a draining Daily face light no line");
    check(/\.face-daily \.gltn-edge \{ stroke:[^}]*--gltn-heat-deep/.test(tcss) && !/face-daily:is\([^)]*\) \.gltn-tick/.test(tcss), "the Daily edge is dark under its lit arcs, and no rule darkens every tick at once"); }
  // the chrome and the plate are one colour from three dice up
  for (let n = 3; n <= 6; n++) check(new RegExp(`\\.gltn-dialbox\\.n${n} \\{ --gltn-heat: var\\(--gltn-tone\\);`).test(tcss), `rung n${n}: the plate's body is the rung's tone`);
  check(Number.isInteger(HT.HEAT_FLOW.drift[0]) && HT.HEAT_FLOW.drift[0] <= 2 && HT.HEAT_FLOW.drift[2] <= 0.2 && HT.HEAT_FLOW.drift[2] < HT.HEAT_FLOW.run[2] / 2, "the resting drift is two turns a loop at most and moves the ramp a fifth at most, well under the stirred run");
  const hudSrc = strip(read("scripts/features/clocks-tracker/apps/hud.js"));
  check(/heat: heat \? "gl" : "svg"/.test(hudSrc) && /heat\?\.mount\(host\.querySelector\("\[data-heatslot\]"\)/.test(hudSrc), "the HUD seats the live heat on every paint, and falls back to the SVG plate");
  check(/hud\._heat\?\.copyInto\(old\)/.test(hudSrc), "the Active Clock's old face turns out with its heat");
  check(/this\._heat\?\.live[\s\S]{0,200}this\._heat\.pour\(/.test(hudSrc) && /this\._heat\?\.live[\s\S]{0,400}this\._heat\.drain\(/.test(hudSrc), "the live heat pours and drains itself");
}

/* ------------------- the dial's two shapes and its 2D die ------------------- */
{
  const now = 10 * H;
  const view = M.viewFor({ state: hourlyAt(now, [4, 2, 1]), now, truth: true, clock: "10:00" });
  // what the 3D dice are told is the dial as drawn: a Socket's centre from the same geometry the SVG uses
  for (const geo of [D.GEO, D.GEO_DISC]) {
    const lay = D.dialLayout({ left: 100, top: 40, width: geo.box * 2 * 1.5 }, geo);
    const p0 = D.socketPoint(0, geo);
    check(lay.sockets.length === 6 && Math.abs(lay.sockets[0].x - (100 + p0.x * 1.5)) < 1e-6 && Math.abs(lay.sockets[0].y - (40 + p0.y * 1.5)) < 1e-6,
      "dialLayout places a Socket where the dial draws it, at the dial's scale");
    check(Math.abs(lay.dial.x - (100 + geo.box * 1.5)) < 1e-6 && Math.abs(lay.dial.edge - geo.edge * 1.5) < 1e-6 && Math.abs(lay.sockets[0].size - geo.die * 1.5) < 1e-6,
      "dialLayout hands over the dial's centre, its rim and a seated die's edge");
    check(geo.sock + geo.pocket / 2 < geo.edge && geo.edge < geo.box, "a Socket's well sits inside the rim, and the rim inside the box");
  }
  check(D.GEO.die === D.GEO_DISC.die, "a seated die is the same size on the bar's dial and on the disc (the 3D dice are told one size)");
  check(/gltn-moat/.test(D.dialSvg(view, { geo: D.GEO_DISC })) && !/gltn-moat/.test(D.dialSvg(view, { geo: D.GEO })), "only the collapsed disc sits on a moat plate");
  const hit = D.dialSvg(view, { hit: 2 });
  check((hit.match(/is-hit/g) ?? []).length === 2 && /gltn-seg[^"]*is-hit[^>]*data-seg="2"/.test(hit) && /gltn-socket[^"]*is-hit[^>]*data-socket="2"/.test(hit),
    "a struck Socket and its segment, and only they, are drawn struck");
  check(!/class="gltn-die"/.test(D.dialSvg(view, { drained: true })) && /class="gltn-die"/.test(D.dialSvg(view, {})), "a drained dial draws its Sockets empty");
  // the 2D die wears the 3D die's marks: the 1 is the hazard plate with its stroke, never a single pip
  const one = D.dieGlyph(1), four = D.dieGlyph(4), blank = D.dieGlyph(null);
  check(/gltn-die-danger/.test(one) && !/gltn-die-danger/.test(four) && /gltn-die-pips/.test(four), "the 2D die's 1 is the hazard plate with its stroke; 2 to 6 are cut pips");
  check(!/gltn-die-pips|gltn-die-danger/.test(blank), "a face this client does not know is a blank block in 2D too");
  // a view staged while the dice and the state disagree
  const held = M.viewWithSeated(view, 2), full = M.viewWithSeated(view, 6);
  check(held.n === 2 && held.heat === 2 && held.sockets[2].state === "next" && held.sockets[2].face == null && held.gm.dice === 2 && held.gm.odds === M.oddsPercent(2),
    "a die still in the air is not counted: the heat, the Socket and the GM's odds are the count before it");
  check(full.n === 6 && full.sockets.every((x) => x.state === "seated") && full.segments.every((x) => x.state === "passed"), "a Clearing thrown from a clock that was not full shows it full");
  check(M.viewWithSeated(view, 3) === view, "a view already at that count is handed back untouched");
  const css = strip(read("styles/clocks-tracker-tension.css"));
  for (const c of ["gltn-moat", "gltn-die-danger", "gltn-punch", "gltn-hub", "gltn-hub-wx", "gltn-hubmark"]) check(css.includes("." + c), "the stylesheet has no rule for ." + c);
  for (const c of ["is-hit", "is-strike", "is-flash"]) check(css.includes("." + c), "the stylesheet has no rule for the struck state ." + c);
}

/* ------------------------- sounds: local, and silent at 0 ------------------ */
{
  const names = Object.keys(C.TN_SOUNDS);
  check(eq(names, ["seat", "seatHeavy", "fill", "throw", "roll", "one", "safe", "omen"]), "the eight sounds are the eight beats (" + names + ")");
  for (const n of names) check(fs.existsSync(new URL("assets/tension-clock/sounds/" + C.TN_SOUNDS[n].file, ROOT)), "assets/tension-clock/sounds/" + C.TN_SOUNDS[n].file + " is missing");
  check(C.TN_SOUNDS.fill.peak > 0.5 && names.filter((n) => n !== "fill").every((n) => C.TN_SOUNDS[n].peak === 0), "only the fill swells before its hit");
  check(C.TN_SETTINGS.volume === "tension.volume", "the volume is tension.volume");
  const set = strip(read("scripts/features/clocks-tracker/tension/settings.mjs"));
  check(/TN_SETTINGS\.volume,\s*\{[^}]*scope:\s*"client"[^}]*type:\s*Number[^}]*default:\s*0\.6[^}]*range:\s*\{\s*min:\s*0,\s*max:\s*1/.test(set), "tension.volume is a client setting, a 0 to 1 range, 0.6 by default");
  const src = strip(read("scripts/features/clocks-tracker/tension/sound.mjs"));
  check(!/emitSocket|game\.socket|AudioHelper\.play\(|\{\s*broadcast|socket\s*:/.test(src), "the sound player never broadcasts: every client plays its own");
  check(/audio\.interface/.test(src), "the sounds play on Foundry's interface channel");

  const plays = []; let volume = 0.6, locked = false;
  globalThis.game = {
    settings: { get: () => volume },
    audio: { get locked() { return locked; }, interface: {}, play: async (file, o) => { plays.push({ file: file.split("/").pop(), ...o }); return { stop() {} }; } }
  };
  const { TensionSound } = await import(new URL("scripts/features/clocks-tracker/tension/sound.mjs", ROOT));
  check(TensionSound.play("seat") === true && plays.length === 1 && plays[0].file === "seat.ogg" && plays[0].volume === 0.6 && plays[0].loop === false, "a sound plays once, at this client's volume");
  TensionSound.play("fill", { at: 2000 });
  check(Math.abs(plays[1].delay - 1.09) < 1e-9 && plays[1].offset === 0, "the fill starts early enough for its peak to meet the throw");
  TensionSound.play("fill", { at: 500 });
  check(plays[2].delay === 0 && Math.abs(plays[2].offset - 0.41) < 1e-9, "a throw closer than the swell is long starts the fill part-way in");
  volume = 0;
  check(TensionSound.play("seat") === false && plays.length === 3, "volume 0 asks nothing of the audio engine");
  volume = 0.6; locked = true;
  check(TensionSound.play("seat") === false && plays.length === 3, "before the page's first gesture nothing is queued to land late");
  locked = false;
  check(TensionSound.play("nope") === false && plays.length === 3, "an unknown sound is refused");

  /* -------------------- the dice in the HUD: the bridge, driven -------------------- */
  const R = await import(new URL("scripts/features/clocks-tracker/tension/renderer.mjs", ROOT));
  const { TensionDiceHost, HOST_TIMING } = await import(new URL("scripts/features/clocks-tracker/tension/dice-host.mjs", ROOT));
  const DC = await import(new URL("scripts/features/clocks-tracker/tension/dice/const.mjs", ROOT));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const tick = () => new Promise((r) => setTimeout(r, 0));

  function rig({ available = true } = {}) {
    const listeners = new Map(), calls = [], moves = [];
    let vals = Array(6).fill(null);
    const move = (name, ...a) => {
      calls.push([name, ...a]);
      let done, settled;
      const pr = new Promise((r) => { done = r; });
      pr.settled = new Promise((r) => { settled = r; });
      moves.push({ name, done, settled });
      return pr;
    };
    const stage = {
      available, busy: false, element: { style: {} },
      on(e, f) { if (!listeners.has(e)) listeners.set(e, new Set()); listeners.get(e).add(f); return () => listeners.get(e).delete(f); },
      setSockets: (g) => calls.push(["setSockets", g]),
      setSeated: (v) => { calls.push(["setSeated", [...v]]); vals = [...v]; },
      setLook: (l) => calls.push(["setLook", l]),
      seat: (k, v, o) => move("seat", k, v, o), unseat: (k) => move("unseat", k),
      risky: (f) => move("risky", [...f]), single: (f) => move("single", f), clearing: (f) => move("clearing", [...f]),
      values: () => [...vals], band: () => ({ top: 400, height: 300, centreY: 550 }),
      destroy: () => calls.push(["destroy"])
    };
    const emit = (e, p) => { for (const f of [...(listeners.get(e) ?? [])]) f(p); };
    const fx = { hold: null, hit: -1, strike: false, flash: false, full: false, drained: false };
    const state = { view: null, off: false, playing: false, shown: [], repaints: 0 };
    const port = {
      dial: () => ({ getBoundingClientRect: () => ({ left: 300, top: 4, width: 196 }) }),
      geo: () => D.GEO, motion: () => 1, view: () => state.view, off: () => state.off, playing: () => state.playing,
      overlay: () => null, fxNow: () => fx, fx: (patch) => Object.assign(fx, patch), recoil() {}, repaint() { state.repaints++; },
      call: () => ({}), clearingCall: () => ({}), miniAt: () => ({ x: 0, y: 0, scale: 1 }), showCall: (p) => state.shown.push(p)
    };
    const host = new TensionDiceHost(port, { load: async () => ({ createTensionDice: () => stage }), host: {} });
    return { host, stage, emit, calls, moves, fx, state };
  }
  const named = (calls, n) => calls.filter((c) => c[0] === n);
  const now = 10 * H;
  const viewOf = (faces) => M.viewFor({ state: hourlyAt(now, faces), now, truth: true });

  {
    // a state shown as it stands: the dice are set once, silently, and never while a batch plays
    const r = rig();
    r.state.view = viewOf([4, 2, 6]);
    plays.length = 0;
    check(!R.rendererDrawsDice(), "nothing draws dice before the 3D dice are up");
    await r.host.start();
    check(R.rendererDrawsDice() && r.host.live, "with a context, the 3D dice take the beats over");
    check(eq(named(r.calls, "setSeated").map((c) => c[1]), [[4, 2, 6, null, null, null]]), "a reload seats the dice as the state stands, in one call");
    check(named(r.calls, "setSockets").length > 0 && Math.abs(named(r.calls, "setSockets")[0][1].dial.x - (300 + 98)) < 1e-6, "the dice are handed the real dial's geometry");
    r.host.sync(); r.host.sync();
    check(named(r.calls, "setSeated").length === 1, "a state that already matches is not set again");
    r.state.view = viewOf([4, 2, 6, 5]); r.state.playing = true; r.host.sync();
    check(named(r.calls, "setSeated").length === 1, "a state is never drawn as it stands while its beats are playing");
    r.state.playing = false; r.stage.busy = true; r.host.sync();
    check(named(r.calls, "setSeated").length === 1, "nor while the dice are still moving");
    r.stage.busy = false; r.host.sync();
    check(named(r.calls, "setSeated").length === 2 && plays.length === 0, "a missed batch is drawn as it stands, and a state drawn as it stands is silent");
    r.state.view = { ...viewOf([4, 2, 6, 5]), locked: true }; r.host.sync();
    check(eq(named(r.calls, "setLook").at(-1), ["setLook", DC.LOOKS.COMBAT]), "a combat's lock dims the seated dice");

    // a seat: the die is in the air until CONTACT, which is also when it is heard
    const beat = r.host.renderer.seat({ clock: "hourly", socket: 4, face: 3, heavy: false });
    check(r.fx.hold === 4 && eq(named(r.calls, "seat")[0], ["seat", 4, 3, { heavy: false }]), "a seat beat starts the slam and holds the dial at its old count");
    r.emit(DC.EVENTS.PLAN, { action: DC.ACTIONS.SEAT, id: 1, schedule: { contact: 0, done: 400 } });
    check(plays.length === 0, "nothing is heard before the die lands");
    r.emit(DC.EVENTS.CONTACT, { kind: DC.CONTACTS.SEAT, index: 4, hold: 40, heavy: false });
    check(r.fx.hold === null && r.fx.hit === 4 && !r.fx.strike && eq(plays.map((x) => x.file), ["seat.ogg"]), "CONTACT seats the die, strikes its Socket and plays the hit");
    r.emit(DC.EVENTS.CONTACT, { kind: DC.CONTACTS.TAP, index: 4, hold: 0 });
    check(plays.length === 1, "the small bounce after it is not a second hit");
    await sleep(70);
    check(r.fx.hit === -1, "the struck Socket goes back after the hitstop");
    r.moves.at(-1).done({ action: "seat", index: 4 }); await beat;
    r.emit(DC.EVENTS.DONE, { action: DC.ACTIONS.SEAT, index: 4 });

    // the sixth: heavier, and the whole dial is struck for a moment
    plays.length = 0;
    const sixth = r.host.renderer.seat({ clock: "hourly", socket: 5, face: 2, heavy: true });
    r.emit(DC.EVENTS.PLAN, { action: DC.ACTIONS.SEAT, id: 2, schedule: { contact: 0, done: 400 } });
    r.emit(DC.EVENTS.CONTACT, { kind: DC.CONTACTS.SEAT, index: 5, hold: 120, heavy: true });
    check(r.fx.strike && r.fx.hit === 5 && eq(plays.map((x) => x.file), ["seat-heavy.ogg"]), "the sixth die strikes the whole dial and has its own sound");
    await sleep(HOST_TIMING.strike + 30);
    check(!r.fx.strike && r.fx.hit === 5, "the strike is over before the hitstop is");
    r.moves.at(-1).done({ action: "seat", index: 5 }); await sixth;
    r.emit(DC.EVENTS.DONE, { action: DC.ACTIONS.SEAT, index: 5 });

    // its Clearing: fill timed to the throw, the band staged, the clock emptied only as the dice leave
    plays.length = 0;
    const p = { kind: "clearing", call: "clearing", clock: "hourly", count: 6, faces: [1, 4, 4, 2, 6, 3], ones: 1, complication: true, severity: "trivial", sealed: false };
    const rollBeat = r.host.renderer.roll(p);
    check(eq(named(r.calls, "clearing")[0], ["clearing", [1, 4, 4, 2, 6, 3]]), "an open Clearing hands the dice the GM's six faces");
    r.emit(DC.EVENTS.PLAN, { action: DC.ACTIONS.CLEARING, id: 3, schedule: { lift: 0, band: 20, throw: 60, settled: 80, exit: 90, done: 100 } });
    check(eq(plays.map((x) => x.file), ["fill.ogg"]) && plays[0].delay === 0 && Math.abs(plays[0].offset - (0.91 - 0.06)) < 1e-9, "the fill is scheduled from the plan so its peak meets the throw");
    r.emit(DC.EVENTS.LIFT, { action: DC.ACTIONS.CLEARING });
    check(r.fx.full && !r.fx.flash, "the dice lift from a full dial; after the sixth's own strike it does not flash again");
    r.emit(DC.EVENTS.THROW, { action: DC.ACTIONS.CLEARING });
    r.emit(DC.EVENTS.SETTLED, { action: DC.ACTIONS.CLEARING, faces: p.faces, ones: [0], points: [] });
    check(eq(plays.map((x) => x.file), ["fill.ogg", "throw.ogg", "one.ogg"]), "a Clearing is heard as fill, throw, then the 1");
    r.moves.at(-1).settled({ action: "clearing", faces: p.faces }); await rollBeat;
    let cleared = false;
    const clearBeat = r.host.renderer.clear({ clock: "hourly" }).then(() => { cleared = true; });
    await sleep(30);
    check(!cleared && r.fx.full, "the clock stays full while the thrown dice are read");
    r.emit(DC.EVENTS.EXIT, { action: DC.ACTIONS.CLEARING });
    await sleep(HOST_TIMING.emptyAfterExit + 40); await clearBeat;
    check(cleared && !r.fx.full && !r.fx.drained, "the clock empties as the dice leave");
    check(named(r.calls, "unseat").length === 0, "a Clearing's dice are thrown, never lifted out one by one");
    r.moves.at(-1).done({ action: "clearing" });
    r.emit(DC.EVENTS.DONE, { action: DC.ACTIONS.CLEARING });
    await tick();
    r.host.destroy();
    check(!R.rendererDrawsDice() && named(r.calls, "destroy").length === 1, "closing the HUD hands the beats back and tears the dice down");
  }
  {
    // a sealed roll: the dice get no faces, and neither the text nor the sound gives the verdict away
    const r = rig();
    r.state.view = viewOf([null, null, null]);
    await r.host.start();
    plays.length = 0;
    const sealed = { kind: "risky", call: "risky", clock: "hourly", count: 3, faces: null, ones: null, complication: null, severity: null, sealed: true };
    const beat = r.host.renderer.roll(sealed);
    check(eq(named(r.calls, "risky")[0], ["risky", []]), "a sealed roll hands the dice no faces: they hop and land blank");
    r.emit(DC.EVENTS.PLAN, { action: DC.ACTIONS.RISKY, id: 1, schedule: { contact: 30, settled: 60, exit: 2000, done: 2000 } });
    r.emit(DC.EVENTS.SETTLED, { action: DC.ACTIONS.RISKY, faces: [0, 0, 0], ones: [], points: [] });
    check(eq(plays.map((x) => x.file), ["roll.ogg"]), "a sealed roll is heard thrown and never called: no 1, no safe");
    r.moves.at(-1).settled({ action: "risky", faces: [0, 0, 0] }); await beat;
    r.emit(DC.EVENTS.EXIT, { action: DC.ACTIONS.RISKY }); r.moves.at(-1).done({ action: "risky" }); r.emit(DC.EVENTS.DONE, { action: DC.ACTIONS.RISKY });
    await tick();

    // an open one, safe
    plays.length = 0;
    const open = { kind: "risky", call: "risky", clock: "hourly", count: 3, faces: [4, 2, 6], ones: 0, complication: false, severity: null, sealed: false };
    const b2 = r.host.renderer.roll(open);
    check(eq(named(r.calls, "risky")[1], ["risky", [4, 2, 6]]), "an open roll hands the dice the GM's faces, by Socket");
    r.emit(DC.EVENTS.PLAN, { action: DC.ACTIONS.RISKY, id: 2, schedule: { contact: 30, settled: 60, exit: 2000, done: 2000 } });
    r.emit(DC.EVENTS.SETTLED, { action: DC.ACTIONS.RISKY, faces: [4, 2, 6], ones: [], points: [] });
    check(eq(plays.map((x) => x.file), ["roll.ogg", "safe.ogg"]), "an open roll with no 1 is called safe");
    r.moves.at(-1).settled({ action: "risky", faces: [4, 2, 6] }); await b2;
    r.moves.at(-1).done({ action: "risky" }); r.emit(DC.EVENTS.DONE, { action: DC.ACTIONS.RISKY });
    await tick();

    // a move ended ahead of its plan was flushed, not played: nothing is heard, nothing is struck
    plays.length = 0;
    const b3 = r.host.renderer.seat({ clock: "hourly", socket: 3, face: 2, heavy: false });
    r.emit(DC.EVENTS.PLAN, { action: DC.ACTIONS.SEAT, id: 3, schedule: { contact: 600, done: 900 } });
    r.emit(DC.EVENTS.CONTACT, { kind: DC.CONTACTS.SEAT, index: 3, hold: 40, heavy: false });
    check(plays.length === 0 && r.fx.hit === -1 && r.fx.hold === null, "a flushed seat is silent and strikes nothing, and the die still counts as seated");
    r.moves.at(-1).done({ action: "seat", index: 3, interrupted: true }); await b3;

    // take back: the dial keeps the die until it has lifted out
    const b4 = r.host.renderer.takeback({ clock: "hourly", socket: 2 });
    check(r.fx.hold === 3 && eq(named(r.calls, "unseat").at(-1), ["unseat", 2]), "a die taken back lifts out of its Socket before the dial drops it");
    r.moves.at(-1).done({ action: "unseat", index: 2 }); await b4;
    check(r.fx.hold === null, "and then the dial follows the state again");

    // a clock hidden from this viewer plays nothing
    const before = r.calls.length;
    r.state.off = true; plays.length = 0;
    await r.host.renderer.seat({ clock: "hourly", socket: 3, face: 2, heavy: false });
    await r.host.renderer.roll(open);
    check(r.calls.length === before && plays.length === 0, "a clock the GM hid from this viewer moves no dice and makes no sound");
    r.state.off = false;

    // the context: lost, the 2D dice take every beat; restored, the 3D dice take them back
    r.emit(DC.EVENTS.CONTEXT, { state: "lost" });
    check(!R.rendererDrawsDice() && !r.host.live && r.stage.element.style.display === "none", "a lost context hands the beats to the 2D dice and hides the layer");
    r.emit(DC.EVENTS.CONTEXT, { state: "restored" });
    check(R.rendererDrawsDice() && r.host.live && r.stage.element.style.display === "", "a restored context takes them back");
    r.host.destroy();
  }
  {
    const r = rig({ available: false });
    r.state.view = viewOf([4]);
    await r.host.start();
    check(!R.rendererDrawsDice() && r.host.state === "down" && named(r.calls, "setSeated").length === 0, "with no WebGL the dice never register: the HUD's 2D dice are what is seen");
    r.host.destroy();
    const dead = new TensionDiceHost({ motion: () => 1 }, { load: async () => { throw new Error("no module"); }, host: {} });
    const warn = console.warn; console.warn = () => {};
    await dead.start();
    console.warn = warn;
    check(dead.state === "dead" && !R.rendererDrawsDice(), "dice that will not load leave the 2D fallback in charge");
  }
  delete globalThis.game;

  // the seams in source: lazy, gated, on the right layers
  const hostSrc = strip(read("scripts/features/clocks-tracker/tension/dice-host.mjs"));
  const hudSrc = strip(read("scripts/features/clocks-tracker/apps/hud.js"));
  for (const [f, text] of [["tension/dice-host.mjs", hostSrc], ["apps/hud.js", hudSrc]]) {
    check(!/^\s*import\s[^;]*["'][^"']*(dice\/index|dice\/stage|dice\/physics|vendor\/three|vendor\/rapier)[^"']*["']/m.test(text), f + " imports the 3D dice statically (three.js would load on every client, clock or no clock)");
  }
  check(/import\(\s*["']\.\/dice\/index\.mjs["']\s*\)/.test(hostSrc), "the dice are loaded with a dynamic import");
  check(/_afterLoad\(\)\s*\{[\s\S]*?Budget\.settle\(\)/.test(hostSrc) && /this\._afterLoad\(\);/.test(hostSrc), "the dice's own load is settled out of the frame budget (a 60 Hz client would hold its shed for the session)");
  check(/_syncTensionLayers\(\)\s*\{\s*if \(!Tension\.running\)/.test(hudSrc), "the dice and the overlay exist only while the Tension Clock runs");
  check(/new TensionDiceHost\(this\._dicePort\(\)\)/.test(hudSrc) && /this\._dice\?\.destroy\(\)/.test(hudSrc), "the HUD starts the dice's bridge and tears it down");
  check(/sound = \(name, opts\) => \{ if \(!hud\._off\(\)\)/.test(hudSrc), "the 2D fallback's sounds are silent on a clock hidden from this viewer");
  check(!/gluniverse\.tension\./.test(hostSrc), "the bridge spells no hook name out");
  check(!/\bgame\.|\bcanvas\.|\bui\./.test(hostSrc) && !/\bgame\.|\bcanvas\.|\bfoundry\.|\bui\./.test(strip(read("scripts/features/clocks-tracker/tension/overlay.mjs"))), "the bridge and the overlay reach no world: the HUD hands them what they need");
  check(C.TN_LAYERS.under < C.TN_LAYERS.hud && C.TN_LAYERS.hud < C.TN_LAYERS.dice && C.TN_LAYERS.dice < C.TN_LAYERS.over && C.TN_LAYERS.over < 100,
    "the layers stack band, HUD, dice, call-out, all under Foundry's windows");
  check(/zIndex = String\(TN_LAYERS\.hud\)/.test(hudSrc), "the HUD sits on its layer from the one constant");
  const ovSrc = read("scripts/features/clocks-tracker/tension/overlay.mjs");
  const css = strip(read("styles/clocks-tracker-tension.css"));
  const made = new Set([...ovSrc.matchAll(/(?<!--)gltn-[a-z-]+/g)].map((m) => m[0]).filter((c) => !/^gltn-fx-(under|over)$/.test(c)));
  check(made.size >= 8, "only " + made.size + " overlay classes found; the scan is not reading them");
  for (const c of made) check(css.includes("." + c), "the overlay draws ." + c + ", which the stylesheet does not style");
  for (const c of ["is-big", "is-mini", "is-red", "is-off"]) check(ovSrc.includes(c), "the overlay no longer sets " + c);
  for (const c of ["is-mini", "is-red", "is-off"]) check(css.includes(".gltn-fx.is-off") && css.includes("." + c), "the stylesheet has no rule for the overlay's " + c);
  check(/:where\([^)]*\.gltn-fx[^)]*\)/.test(css), "the page layers are a token root (they are outside #glct-hud)");
  const tpl = read("templates/clocks-tracker/hud.hbs");
  check(/data-punch[\s\S]*data-dial[\s\S]*data-hubmark/.test(tpl) && !/data-call\b/.test(tpl), "the dial and its hub recoil together, and the call-out is no longer inside the transformed HUD");

  // The Active Clock changes face inside its beat: the renderer turns the old face out, then swap() puts the
  // new one on. A road that never calls swap() would leave the HUD on the old face for the rest of the batch.
  const ctlRaw = strip(read("scripts/features/clocks-tracker/tension/controller.mjs"));
  check(/evt\.type !== "cleared" && evt\.type !== "clock"\) this\.shown = after/.test(ctlRaw), "the face change is not drawn before its own beat");
  check(/await playBeat\("clock"[\s\S]{0,120}\);\s*swap\(\);/.test(ctlRaw), "the controller swaps the face after the clock beat, whatever the renderer did");
  const clockBeat = /async clock\(p\) \{([\s\S]*?)\n      \},/.exec(hudSrc)?.[1] ?? "";
  check(clockBeat && /\{ p\.swap\(\); return; \}/.test(clockBeat) && /p\.swap\(\);\s*const now/.test(clockBeat), "the HUD's face change swaps on every road (closed, hidden, or played)");
  check(!/sound\(/.test(clockBeat), "the face change is silent: nothing got worse");
  // Dismiss is the GM's: it rides the attested-GM intent path, never severityAsk's player exception.
  check(/\["risky", "takeback", "switch", "severity", "ask", "dismiss"\]\.includes\(action\)/.test(ctlRaw) && /if \(!M\.attestedGM\(meta, game\.users\)\) return;[\s\S]*"dismiss"\]\.includes/.test(ctlRaw),
    "dismissing a waiting Complication is honoured from an attested GM only");
  check(css.includes(".gltn-band.is-severity.sev-trivial") && /sev-trivial[^{]*\{[^}]*line-strong/.test(css), "a Trivial Severity withdraws the band's red");
}

if (problems.length) {
  console.log(problems.map((p) => "FAIL  " + p).join("\n"));
  console.log(`\ntension-clock-check: ${problems.length} problem(s), ${passed} passed`);
  process.exit(1);
}
console.log(`tension-clock-check: 0 problems, ${passed} assertions passed.`);
