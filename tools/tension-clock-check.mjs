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
  check(r.roll.complication && r.roll.ones === 1 && r.roll.severity === "trivial", "one 1 is a Trivial Complication");
  r = M.risky(hourlyAt(0), {}, seq(1));
  check(r.roll.kind === "single" && r.roll.count === 1 && r.state.hourly.faces.length === 0, "an empty clock rolls one die and does not keep it");
  r = M.risky(hourlyAt(0, [4, 4]), { dangerous: true }, seq(1, 3));
  check(r.roll.kind === "dangerous" && r.roll.severity === "minor", "Dangerous makes the Complication one Severity worse");
  r = M.risky(hourlyAt(0), { dangerous: true }, seq(1));
  check(r.roll.kind === "single" && r.roll.call === "dangerous" && r.roll.severity === "minor", "Dangerous on an empty clock: one die, one Severity worse");
  r = M.risky(hourlyAt(0, [4, 4]), {}, seq(2, 3));
  check(!r.roll.complication && r.roll.severity === null, "no 1 is Safe, for now");
  const ladder = [[[1], "trivial"], [[1, 1], "minor"], [[1, 1, 1], "moderate"], [[1, 1, 1, 1], "major"], [[1, 1, 1, 1, 1, 1], "major"]];
  check(ladder.every(([f, s]) => M.outcome(f).severity === s), "the Severity rises with the 1s and stops at Major");
  check(M.outcome([1, 1, 1, 1], { dangerous: true }).severity === "major", "Dangerous never goes past Major");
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
  check(sealed.faces === null && sealed.complication === null && sealed.severity === null && sealed.count === 2, "the secret roll seals the faces, the Complication and the Severity, and keeps the count");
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
  check(guard > 0 && guard < body.indexOf("payload.type"), "the socket handler asks attestedGM before it reads anything");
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
      const families = { "GLTN.call.": [...C.CALLS, "time"], "GLTN.severity.": C.SEVERITIES, "GLTN.clock.": C.CLOCKS, "GLTN.toggle.": C.CLOCKS, "GLTN.settings.table.": C.SEVERITIES };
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
  for (const f of ["model.mjs", "dial.mjs", "const.mjs", "renderer.mjs"]) {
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

if (problems.length) {
  console.log(problems.map((p) => "FAIL  " + p).join("\n"));
  console.log(`\ntension-clock-check: ${problems.length} problem(s), ${passed} passed`);
  process.exit(1);
}
console.log(`tension-clock-check: 0 problems, ${passed} assertions passed.`);
