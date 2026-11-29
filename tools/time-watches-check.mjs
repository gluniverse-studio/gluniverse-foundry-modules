#!/usr/bin/env node
/**
 * tools/time-watches-check.mjs — pin the time engine's six-Watch day (ADR 0016).
 *
 *   node tools/time-watches-check.mjs
 *
 * Everything here fails without a word: a Watch boundary an hour off still
 * names a Watch, just the wrong one, and the HUD, the tint and the weather
 * cadence all read the same wrong answer. So the boundaries are driven minute
 * by minute against the table in docs/TENSION_CLOCK.md, with the Light each
 * Watch carries, plus "next Watch", the steps, the HUD state the engine builds,
 * and the one-time drop of the old four-shift names.
 *
 * Zero problems required. Exits non-zero otherwise.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "node:path";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const rel = (p) => resolve(ROOT, p);
const imp = (p) => import(pathToFileURL(rel(p)).href);
const src = (p) => readFileSync(rel(p), "utf8");

const problems = [];
const fail = (msg) => problems.push(msg);

const CT = "scripts/features/clocks-tracker/";
const M = await imp(CT + "time-math.js");
const { WATCHES, LIGHTS, STEPS, DEFAULT_WATCH_NAMES, SETTINGS } = await imp(CT + "const.js");

/* ---- 1. the table ---- */
const TABLE = [
  ["dawn", 2, 6, "twilight"], ["morning", 6, 10, "daylight"], ["midday", 10, 14, "daylight"],
  ["afternoon", 14, 18, "daylight"], ["dusk", 18, 22, "twilight"], ["midnight", 22, 26, "darkness"]
];
if (WATCHES.length !== 6) fail(`WATCHES has ${WATCHES.length} entries, not 6`);
TABLE.forEach(([key, , , light], i) => {
  if (WATCHES[i]?.key !== key) fail(`Watch ${i} is "${WATCHES[i]?.key}", expected "${key}"`);
  if (WATCHES[i]?.light !== light) fail(`${key} has Light "${WATCHES[i]?.light}", expected "${light}"`);
  if (!LIGHTS.includes(WATCHES[i]?.light)) fail(`${key}'s Light is not one of ${LIGHTS.join("/")}`);
});
if (DEFAULT_WATCH_NAMES.join() !== "Dawn,Morning,Midday,Afternoon,Dusk,Midnight") fail(`default names are ${DEFAULT_WATCH_NAMES.join(", ")}`);
if (M.HOURS_PER_WATCH !== 4 || M.WATCHES_PER_DAY !== 6 || M.STRETCHES_PER_WATCH !== 24 || M.STRETCHES_PER_DAY !== 144) fail("the day is not six Watches of four hours");
if (STEPS.join() !== "stretch,hour,watch,day") fail(`STEPS is ${STEPS.join(",")}`);

// Daylight is clear; the two Twilights differ; Midnight is tinted.
const glow = Object.fromEntries(WATCHES.map((w) => [w.key, w.glow]));
for (const k of ["morning", "midday", "afternoon"]) if (glow[k] !== "transparent") fail(`${k} (Daylight) tints the scene: ${glow[k]}`);
for (const k of ["dawn", "dusk", "midnight"]) if (!glow[k] || glow[k] === "transparent") fail(`${k} draws no scene tint`);
if (glow.dawn === glow.dusk) fail("Dawn and Dusk share one tint; Dawn is cool and Dusk warm");
const rgb = (s) => (String(s).match(/[\d.]+/g) ?? []).map(Number);
const [dr, , db] = rgb(glow.dawn), [ur, , ub] = rgb(glow.dusk), [mr, , mb] = rgb(glow.midnight);
if (!(db > dr)) fail(`Dawn's tint is not cool (${glow.dawn})`);
if (!(ur > ub)) fail(`Dusk's tint is not warm (${glow.dusk})`);
if (!(mb > mr)) fail(`Midnight's tint is not blue (${glow.midnight})`);

/* ---- 2. every minute of the day lands in its Watch ---- */
const at = (h, m = 0) => h * 3600 + m * 60;
const expected = (minuteOfDay) => {
  const h = minuteOfDay / 60;
  return TABLE.findIndex(([, a, b]) => (h >= a && h < b) || (h + 24 >= a && h + 24 < b));
};
for (let minute = 0; minute < 24 * 60; minute += 10) {
  const d = M.decompose(minute * 60 + 7 * 86400);
  const want = expected(minute);
  if (d.watchIndex !== want) { fail(`${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")} is Watch ${d.watchIndex}, expected ${want} (${TABLE[want][0]})`); break; }
}
const named = [
  [at(1, 59), "midnight"], [at(2), "dawn"], [at(5, 59), "dawn"], [at(6), "morning"], [at(9, 59), "morning"],
  [at(10), "midday"], [at(13, 59), "midday"], [at(14), "afternoon"], [at(17, 59), "afternoon"],
  [at(18), "dusk"], [at(21, 59), "dusk"], [at(22), "midnight"], [at(23, 59), "midnight"], [at(0), "midnight"]
];
for (const [s, key] of named) {
  const d = M.decompose(s);
  const got = WATCHES[d.watchIndex]?.key;
  if (got !== key) fail(`${M.formatClock(d)} reads as ${got}, expected ${key}`);
}
// Position inside a Watch: Midnight counts from 22:00 straight across 00:00.
const pos = [[at(22), 0], [at(23, 50), 11], [at(0), 12], [at(1, 50), 23], [at(2), 0], [at(10, 30), 3]];
for (const [s, n] of pos) {
  const d = M.decompose(s);
  if (d.stretchInWatch !== n) fail(`${M.formatClock(d)}: stretch ${d.stretchInWatch} of its Watch, expected ${n}`);
  if (d.stretchesLeftInWatch !== 24 - n) fail(`${M.formatClock(d)}: ${d.stretchesLeftInWatch} stretches left, expected ${24 - n}`);
  if (d.hourOfWatch !== Math.floor(n / 6)) fail(`${M.formatClock(d)}: hour ${d.hourOfWatch} of its Watch`);
}
// Negative world time (before the epoch) decomposes the same way.
if (WATCHES[M.decompose(-at(1)).watchIndex].key !== "midnight") fail("23:00 the day before the epoch is not Midnight");

/* ---- 3. next Watch and the steps ---- */
for (const [s, want] of [[at(1, 50), at(2)], [at(2), at(6)], [at(21, 50), at(22)], [at(22), at(26)], [at(23), at(26)], [at(13), at(14)],
  [at(1, 56), at(2)], [at(12, 3), at(14)], [at(9, 59) + 30, at(10)]]) {
  const got = s + M.secondsToNextWatch(s);
  if (Math.abs(got - want) > 0) fail(`next Watch from ${M.formatClock(M.decompose(s))} lands at ${got / 3600}h, expected ${want / 3600}h`);
}
if (M.stepToSeconds("watch") !== 4 * 3600) fail("a Watch step is not four hours");
if (M.stepToSeconds("stretch") !== 600 || M.stepToSeconds("hour") !== 3600 || M.stepToSeconds("day") !== 86400) fail("stretch/hour/day steps changed");
if (M.stepToSeconds("shift") !== 0) fail('the old "shift" step still advances time');

/* ---- 4. the state the HUD draws ---- */
globalThis.game = {
  user: { isGM: false },
  i18n: { localize: (k) => k },
  settings: { get: () => { throw new Error("unset"); } },
  time: { worldTime: 0, calendar: null, components: {} }
};
const { TimeEngine } = await imp(CT + "engine.js");
const stateAt = (h, m = 0) => {
  const s = at(h, m);
  const cal = { timeToComponents: () => ({ hour: h, minute: m, second: 0, year: 1, month: 0, dayOfMonth: 0, day: 0 }), months: { values: [] }, days: { values: [] }, seasons: { values: [] } };
  game.time.calendar = cal;
  return TimeEngine.getStateAt(s);
};
for (const [h, m, key, light, name] of [[1, 59, "midnight", "darkness", "Midnight"], [2, 0, "dawn", "twilight", "Dawn"], [12, 0, "midday", "daylight", "Midday"], [19, 0, "dusk", "twilight", "Dusk"]]) {
  const st = stateAt(h, m);
  if (st.watch.key !== key || st.watch.light !== light) fail(`state at ${h}:${m}: ${st.watch.key}/${st.watch.light}, expected ${key}/${light}`);
  if (st.watch.name !== name) fail(`state at ${h}:${m} names the Watch "${st.watch.name}", expected "${name}"`);
  for (const k of Object.keys(st)) if (/shift/i.test(k)) fail(`the HUD state still carries "${k}"`);
}
// The GM's names win, a blank one keeps its default, a four-entry list is ignored.
const names = ["Grey", "", "High Sun", "", "", "Dark"];
game.settings.get = (_ns, k) => { if (k === SETTINGS.watchNames) return names; throw new Error("unset"); };
if (TimeEngine.watchNames.join() !== "Grey,Morning,High Sun,Afternoon,Dusk,Dark") fail(`custom names read as ${TimeEngine.watchNames.join(",")}`);
game.settings.get = (_ns, k) => { if (k === SETTINGS.watchNames) return ["a", "b", "c", "d"]; throw new Error("unset"); };
if (TimeEngine.watchNames.join() !== DEFAULT_WATCH_NAMES.join()) fail("a four-name list is read as Watch names");

/* ---- 5. the old shift names: dropped once, the GM told only when they were custom ---- */
const { migrateToWatches, hasCustomShiftNames } = await imp(CT + "watch-migration.js");
const keys = { shiftNames: SETTINGS.shiftNames, weatherCadencePeriod: SETTINGS.weatherCadencePeriod, delving: SETTINGS.delving };
async function run(store, { activeGM = true } = {}) {
  const log = { notices: 0, reseeds: 0, writes: [] };
  const io = {
    isActiveGM: () => activeGM,
    get: (k) => { if (!store.has(k)) throw new Error("unset"); return store.get(k); },
    set: async (k, v) => { store.set(k, v); log.writes.push(k); },
    notify: () => { log.notices++; },
    reseedWeather: async () => { log.reseeds++; },
    keys
  };
  const first = await migrateToWatches(io);
  const second = await migrateToWatches(io);
  return { first, second, log, store };
}
let r = await run(new Map([[keys.shiftNames, ["Owl", "Lark", "Sun", "Ember"]], [keys.weatherCadencePeriod, "shift"]]));
if (r.log.notices !== 1) fail(`custom shift names: the GM was told ${r.log.notices} times, expected once`);
if (r.store.get(keys.shiftNames).length !== 0) fail("custom shift names were not cleared");
if (r.store.get(keys.weatherCadencePeriod) !== "watch") fail(`a six-hour weather cadence became "${r.store.get(keys.weatherCadencePeriod)}", not "watch"`);
if (r.log.reseeds !== 1) fail(`the weather walk was re-seeded ${r.log.reseeds} times, expected once`);
if (r.second.names || r.second.notified || r.second.cadence) fail("the move to Watches ran twice");
r = await run(new Map([[keys.shiftNames, ["Night Watch", "Dawn Watch", "Day Watch", "Dusk Watch"]]]));
if (r.log.notices !== 0) fail("the shipped default shift names raised a notice");
r = await run(new Map([[keys.shiftNames, []], [keys.weatherCadencePeriod, "day"]]));
if (r.log.writes.length || r.log.notices || r.log.reseeds) fail(`a world with nothing to move was written to: ${r.log.writes.join(", ")}`);
r = await run(new Map([[keys.shiftNames, ["Owl", "Lark", "Sun", "Ember"]]]), { activeGM: false });
if (r.log.writes.length || r.log.notices) fail("a client that is not the active GM migrated");
if (hasCustomShiftNames(["Night Watch", "", "Day Watch", "Dusk Watch"])) fail("a blank old name counts as custom");
// A world upgraded mid-delve: Delving had suspended the weather walk; it is re-seeded once and the flag cleared.
r = await run(new Map([[keys.delving, { active: true, resources: [{ name: "Torches" }] }], [keys.weatherCadencePeriod, "day"]]));
if (r.log.reseeds !== 1) fail(`a live delve at the upgrade re-seeded the weather ${r.log.reseeds} times, expected once`);
if (r.store.get(keys.delving).active !== false || r.store.get(keys.delving).resources?.length !== 1) fail("the live delve flag was not cleared, or its resources were touched");
if (r.second.delve) fail("the live-delve re-seed ran twice");
r = await run(new Map([[keys.delving, { active: true }], [keys.weatherCadencePeriod, "shift"]]));
if (r.log.reseeds !== 1) fail(`a live delve with a six-hour cadence re-seeded the weather ${r.log.reseeds} times, expected once`);
r = await run(new Map([[keys.delving, {}]]));
if (r.log.writes.length || r.log.reseeds) fail("a world with no live delve was written to");

/* ---- 6. worldTime is never written by the migration ---- */
const mig = src(CT + "watch-migration.js").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
if (/game\.time|worldTime/.test(mig)) fail("watch-migration.js reaches game.time");

/* ---- 7. no "shift" in what anyone reads ---- */
const lang = JSON.parse(src("lang/clocks-tracker.en.json"));
for (const [k, v] of Object.entries(lang)) if (/\bshifts?\b/i.test(v)) fail(`UI text says "shift": ${k} = "${v}"`);
for (const w of WATCHES) {
  if (!lang[`GLCT.watch.${w.key}`]) fail(`missing lang key GLCT.watch.${w.key}`);
  if (!lang[`GLCT.light.${w.light}`]) fail(`missing lang key GLCT.light.${w.light}`);
}
const hbs = src("templates/clocks-tracker/hud.hbs");
// The HUD carries the Tension Clock's controls too, whose words are in its own file.
const hudLang = { ...lang, ...JSON.parse(src("lang/tension-clock.en.json")) };
for (const m of hbs.matchAll(/localize '([^']+)'/g)) if (!hudLang[m[1]]) fail(`hud.hbs localizes "${m[1]}", which is not in the lang files`);
if (/data-step="shift"/.test(hbs)) fail('the GM dock still steps a "shift"');

if (problems.length) {
  console.log(problems.map((p) => "FAIL  " + p).join("\n"));
  console.log(`\n${problems.length} problem(s)`);
  process.exit(1);
}
console.log("time-watches-check: the six-Watch day holds (boundaries, Light, next Watch, state, migration)");
