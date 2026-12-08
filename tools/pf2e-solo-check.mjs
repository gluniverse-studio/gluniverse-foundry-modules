#!/usr/bin/env node
/**
 * Solo Monsters — consistency check. Everything it covers fails silently:
 * a weak point a pip too generous is a plausible fight, a hidden weak point
 * named in a player's markup is a spoiler nobody reports, a recharge one
 * round off is a plausible recharge, and a phase that cannot be undone is
 * only found at the table.
 *
 *   node tools/pf2e-solo-check.mjs
 *
 * It drives the real grammar, rules and views (all pure) against a solo
 * built like the Brother (docs/SOLO.md), then reads the sources for the
 * structural rules: pure modules stay pure, the rail never imports the
 * feature, the gauge is written only through the rail's api, every key
 * resolves, and the skin is scoped.
 */

import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";

import { BLOCKERS, STATE_ENDS, TRIGGER_KINDS, EFFECT_FOLLOWS_MS, FLAGS, RAIL_GAUGE_FLAG } from "../scripts/features/pf2e-solo/constants.mjs";
import { parseSolo, rungLabel, soloMarkdown, soloSections, triggerList } from "../scripts/features/pf2e-solo/grammar.mjs";
import { isSoloProfile, normalizeProfile, readProfile, soloXpFactor } from "../scripts/features/pf2e-solo/profile.mjs";
import { emptyLive, normalizeLive } from "../scripts/features/pf2e-solo/live.mjs";
import * as R from "../scripts/features/pf2e-solo/rules.mjs";
import { consoleHTML, consoleModel, profileHTML, promptHTML, promptModel, railHTML, railModel } from "../scripts/features/pf2e-solo/view.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const problems = [];
const fail = (msg) => problems.push(msg);
const ok = (cond, msg) => { if (!cond) fail(msg); };
const eq = (a, b, msg) => { if (!isDeepStrictEqual(a, b)) fail(`${msg}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); };

/* ── Language ─────────────────────────────────────────────────────────── */

const LANG = JSON.parse(read("lang/pf2e-solo.en.json"));
const used = new Set();
const t = (key, data) => {
  used.add(key);
  let s = LANG[key];
  if (typeof s !== "string") { fail(`missing lang key ${key}`); return key; }
  for (const [k, v] of Object.entries(data ?? {})) s = s.replaceAll(`{${k}}`, String(v));
  if (/\{[a-zA-Z]+\}/.test(s)) fail(`${key}: unfilled placeholder in "${s}"`);
  return s;
};

/* ── The fixture: the Brother's solo sections ─────────────────────────── */

const BROTHER = `# The Brother
Level: 12
HP: 215
Speed: 30 feet, climb 20 feet

## Attacks
### Root-Hand
Type: melee
Bonus: +26
Damage: 3d10+14 slashing
Traits: reach-10

## Actions
### Stolen Voice
Type: action
Actions: 1
Sets: Open Ribs
Description: It speaks in a stolen voice.

### Bloom Burst
Type: action
Actions: 2
Recharge: 1d4
Sets: Open Ribs
Description: Spores burst.

## Break Gauge
Pips: 6

### Cold
On: damage cold
Icon: cold
Hint: Cold slows it.

### The hive panics
On: damage sonic
On: action demoralize
On: condition frightened
Icon: fear
Hint: Loud noise and real threats make the hive flinch.

### Open Ribs
On: strike ranged
While: Open Ribs
Icon: heart
Hint: The bloom in its chest.

### The Seed
On: manual
Icon: seed
Hint: Cutting a Seed out of an ally.

## States
### Open Ribs
Public: yes
Ends: start of its turn
Hint: The green goes bright.

### Listening
Public: no
Ends: manual

## Legendary Actions
Pool: 3
Blocked: broken, grabbed, restrained
XP: ×2
Option: Stride
Option: Step
Option: Strike Root-Hand -5
Option: Stolen Voice

## Phases
### Second Bloom
At: HP 107
Speed: 40 feet
Reach: Root-Hand 15
Recharge: Bloom Burst 1d2
Gauge: 8, refill
Description: It sheds its shell.

### Not Yet
At: manual
HP: 60
Description: It rises once.

## Recall Knowledge
Nature DC 30: Cold slows it. (Reveals Cold.)
Medicine DC 30: The bloom in its chest. (Reveals Open Ribs.)
`;

/* ── Grammar ──────────────────────────────────────────────────────────── */

const { profile: P, warnings } = parseSolo(BROTHER);
eq(warnings, [], "the Brother parses with no warnings");
ok(isSoloProfile(P), "the Brother is a solo");
eq(P.gauge, { pips: 6 }, "gauge");
eq(P.weakPoints.map((w) => w.id), ["cold", "the-hive-panics", "open-ribs", "the-seed"], "weak point ids");
eq(P.weakPoints[1].triggers, [{ kind: "damage", value: "sonic" }, { kind: "action", value: "demoralize" }, { kind: "condition", value: "frightened" }], "the hive panics' triggers");
eq(P.weakPoints[2].while, ["open-ribs"], "Open Ribs is a While weak point");
eq(P.weakPoints[3].triggers, [{ kind: "manual", value: "" }], "The Seed is manual");
eq(P.weakPoints[0].reveal, "Nature DC 30", "Recall Knowledge reveals Cold");
eq(P.states.map((s) => [s.id, s.public, s.ends]), [["open-ribs", true, "turn-start"], ["listening", false, "manual"]], "states");
eq(P.abilities.map((a) => [a.id, a.recharge, a.sets]), [["stolen-voice", "", ["open-ribs"]], ["bloom-burst", "1d4", ["open-ribs"]]], "abilities");
eq(P.legendary?.pool, 3, "legendary pool");
eq(P.legendary?.blocked, ["broken", "grabbed", "restrained"], "legendary blockers");
eq(P.legendary?.options.map((o) => [o.kind, o.ref, o.penalty]), [["move", "stride", 0], ["move", "step", 0], ["strike", "Root-Hand", -5], ["item", "Stolen Voice", 0]], "legendary options");
eq(P.xpFactor, 2, "XP factor");
eq(P.phases.map((p) => [p.id, p.at.kind, p.at.value]), [["second-bloom", "hp", 107], ["not-yet", "manual", 0]], "phases");
eq(P.phases[0].changes.gauge, { pips: 8, refill: true }, "Second Bloom's gauge");
eq(P.phases[0].changes.recharge, [{ ability: "Bloom Burst", die: "1d2" }], "Second Bloom's recharge");
eq(P.phases[1].changes.hp, 60, "Not Yet's HP");
ok(!P.phases[0].reversible && !P.phases[1].reversible, "phases are one-way by default");

// The round trip: what the exporter writes reads back as the same profile.
const again = parseSolo(`# X\n\n## Actions\n### Stolen Voice\nSets: Open Ribs\n\n### Bloom Burst\nRecharge: 1d4\nSets: Open Ribs\n\n${soloMarkdown(P)}`);
eq(again.warnings, [], "the exported profile parses with no warnings");
eq(normalizeProfile(again.profile).weakPoints, P.weakPoints, "round trip: weak points");
eq(again.profile.states, P.states, "round trip: states");
eq(again.profile.legendary, P.legendary, "round trip: legendary");
eq(again.profile.phases.map((p) => [p.id, p.at, p.changes]), P.phases.map((p) => [p.id, p.at, p.changes]), "round trip: phases");
eq(again.profile.xpFactor, P.xpFactor, "round trip: XP");
{
  const noLeg = normalizeProfile({ ...P, legendary: null, xpFactor: 2 });
  eq(parseSolo(`# X\n\n${soloMarkdown(noLeg)}`).profile.xpFactor, 2, "round trip: XP with no legendary actions (Pool: 0)");
}
eq(triggerList("damage cold, fire, action demoralize"), ["damage cold", "damage fire", "action demoralize"], "a comma list keeps its trigger kind");
eq(parseSolo("# X\n\n## Break Gauge\nPips: 3\n\n### Glass\nOn: damage cold, fire\n").profile.weakPoints[0].triggers.map((t) => t.value), ["cold", "fire"], "On: damage cold, fire is two triggers");
ok(soloSections(P).length > 0, "soloSections writes sections");
// The exporter writes rungs as "DC 30 (Nature)": the label must not change in a round trip.
eq([rungLabel("DC 30 (Nature)"), rungLabel("Nature DC 30"), rungLabel("Society or Aegis Lore DC 30"), rungLabel("DC 30 (Society or Aegis Lore)")], ["Nature DC 30", "Nature DC 30", "Society or Aegis Lore DC 30", "Society or Aegis Lore DC 30"], "a rung label reads the same in either form");
eq(parseSolo(BROTHER.replace("Nature DC 30: Cold", "DC 30 (Nature): Cold")).profile.weakPoints[0].reveal, "Nature DC 30", "an exported rung keeps its weak point label");

// A plain creature is not a solo; a junk flag reads as an empty profile, never a throw.
ok(!isSoloProfile(parseSolo("# Goblin\nLevel: 1\nHP: 6\n").profile), "a plain creature is not a solo");
ok(!isSoloProfile(normalizeProfile({ gauge: "x", weakPoints: "nope", legendary: 7 })), "junk normalizes to nothing");
eq(soloXpFactor({ getFlag: () => ({ xpFactor: 9 }) }), 3, "XP factor clamps to 3");
eq(readProfile({ getFlag: () => { throw new Error("x"); } }).xpFactor, 1, "a throwing actor reads as no profile");

/* ── Weak points and the cap ──────────────────────────────────────────── */

let live = emptyLive();
const now = 1_000_000;

let d = R.hitsFor(P, live, { kind: "damage", types: ["cold"], crit: false, key: "a1" }, now);
eq([d.take, d.revealed], [1, ["cold"]], "cold damage takes one pip and reveals Cold");
d = R.hitsFor(P, live, { kind: "damage", types: ["cold"], crit: true, key: "a2" }, now);
eq(d.take, 2, "a critical takes two");
d = R.hitsFor(P, live, { kind: "damage", types: ["fire"], key: "a3" }, now);
eq(d.take, 0, "fire hits nothing");

// One action is one pip however many events it arrives as, and however many weak points it hits.
live = R.applyHits(live, R.hitsFor(P, live, { kind: "damage", types: ["cold", "sonic"], key: "b1" }, now), { now, id: "b1" });
eq(live.hits.b1, 1, "cold and sonic in one action take one pip");
d = R.hitsFor(P, live, { kind: "damage", types: ["sonic"], key: "b1" }, now);
eq(d.take, 0, "a second event of the same action takes nothing");
d = R.hitsFor(P, live, { kind: "damage", types: ["sonic"], crit: true, key: "b1" }, now);
eq(d.take, 1, "a critical event of an action that took one takes one more (two in all)");

// A ranged Strike hits Open Ribs only while the ribs are open, and only on a hit.
d = R.hitsFor(P, live, { kind: "strike", range: "ranged", degree: "success", key: "c1" }, now);
eq(d.take, 0, "a ranged Strike with the ribs closed hits nothing");
const open = R.statesAfterUse(P, live, "Bloom Burst", "2:brother");
ok(open?.states["open-ribs"], "Bloom Burst opens the ribs");
d = R.hitsFor(P, open, { kind: "strike", range: "ranged", degree: "success", key: "c1" }, now);
eq([d.take, d.hits[0]?.wp], [1, "open-ribs"], "a ranged Strike with the ribs open hits Open Ribs");
eq(R.hitsFor(P, open, { kind: "strike", range: "melee", degree: "success", key: "c2" }, now).take, 0, "a melee Strike does not");
eq(R.hitsFor(P, open, { kind: "strike", range: "ranged", degree: "failure", key: "c3" }, now).take, 0, "a miss does not");
eq(R.hitsFor(P, open, { kind: "strike", range: "ranged", degree: "criticalSuccess", key: "c4" }, now).take, 2, "a critical hit takes two");

// Demoralize, then the frightened it caused: one pip, not two.
let l2 = emptyLive();
d = R.hitsFor(P, l2, { kind: "check", actions: ["demoralize"], skill: "intimidation", degree: "success", key: "d1" }, now);
eq(d.take, 1, "a successful Demoralize takes one");
eq(R.hitsFor(P, l2, { kind: "check", actions: ["demoralize"], degree: "failure", key: "d0" }, now).take, 0, "a failed Demoralize takes nothing");
l2 = R.applyHits(l2, d, { now, id: "d1" });
eq(R.hitsFor(P, l2, { kind: "condition", slug: "frightened", key: "e1" }, now + 2000).take, 0, "the frightened that follows the Demoralize takes nothing");
eq(R.hitsFor(P, l2, { kind: "condition", slug: "frightened", key: "e2" }, now + EFFECT_FOLLOWS_MS + 1).take, 1, "a later frightened takes one");

// A GM's press has no cap and always reveals.
eq(R.gmHit(P, "the-seed", 3).take, 3, "a GM's press takes what the GM says (Vital's Voice: 3)");
eq(R.gmHit(P, "nope", 3).take, 0, "a press on an unknown weak point takes nothing");
eq(R.gaugeAfter({ max: 6, value: 1 }, 2), { max: 6, value: 0 }, "the gauge never goes below 0");
eq(R.gaugeAfter({ max: 6, value: 5 }, -4), { max: 6, value: 6 }, "nor above its max");

// No gauge, no pips: weak points are still revealed.
const noGauge = { ...P, gauge: null };
d = R.hitsFor(noGauge, emptyLive(), { kind: "damage", types: ["cold"], key: "g" }, now);
eq([d.take, d.revealed], [0, ["cold"]], "with no gauge a hit only reveals");

// The log and the cap memory stay bounded.
let big = emptyLive();
for (let i = 0; i < 200; i++) big = R.applyHits(big, R.hitsFor(P, big, { kind: "damage", types: ["cold"], key: `k${i}` }, now + i), { now: now + i, id: `k${i}` });
ok(big.log.length <= 24 && Object.keys(big.hits).length <= 60, "the hit log and the cap memory are bounded");

/* ── States ───────────────────────────────────────────────────────────── */

eq(R.statesAtBoundary(P, open, "turn-start", "3:brother")?.states, {}, "Open Ribs ends at the start of its turn");
eq(R.statesAtBoundary(P, open, "turn-end", "2:brother"), null, "and not at the end of the turn that opened it");
const listening = R.toggleState(emptyLive(), "listening", true);
eq(R.statesAtBoundary(P, listening, "turn-start", "9:x"), null, "a manual state never ends by itself");
eq(R.statesAfterUse(P, emptyLive(), "Graft", "1:x"), null, "an ability with no Sets changes nothing");

/* ── Recharge ─────────────────────────────────────────────────────────── */

let rc = R.startRecharge(emptyLive(), "bloom-burst", { round: 2, rolled: 3, die: "1d4" });
eq(rc.recharge["bloom-burst"].ready, 5, "rolled 3 in round 2: ready in round 5");
eq(R.roundsLeft(rc.recharge["bloom-burst"], 3), 2, "two rounds left in round 3");
eq(R.rechargesAtTurnStart(rc, 4), null, "not ready in round 4");
eq(R.rechargesAtTurnStart(rc, 5)?.ready, ["bloom-burst"], "ready at its turn in round 5");
eq(R.effectiveDie(P, [], "bloom-burst"), "1d4", "Bloom Burst recharges on 1d4");
eq(R.effectiveDie(P, [{ phase: "second-bloom" }], "bloom-burst"), "1d2", "and 1d2 after Second Bloom");
eq(R.effectivePips(P, []), 6, "the gauge is 6");
eq(R.effectivePips(P, [{ phase: "second-bloom" }]), 8, "and 8 after Second Bloom");

/* ── Legendary actions ────────────────────────────────────────────────── */

let lg = emptyLive();
eq(R.legendaryState(P, lg).left, 3, "a fresh solo has its full pool");
let can = R.canSpendLegendary(P, lg, { endedKey: "1:pc1" });
ok(can.ok && can.left === 3, "it can spend at the end of another creature's turn");
lg = R.spendLegendary(P, lg, { endedKey: "1:pc1" });
eq(R.canSpendLegendary(P, lg, { endedKey: "1:pc1" }).reason, "spent", "only once per other creature's turn");
eq(R.canSpendLegendary(P, lg, { endedKey: "1:brother", endedIsSelf: true }).reason, "own-turn", "never at the end of its own turn");
eq(R.canSpendLegendary(P, lg, { endedKey: "1:pc2", conditions: ["grabbed"] }).reason, "grabbed", "grabbed blocks it");
eq(R.canSpendLegendary(P, lg, { endedKey: "1:pc2", conditions: ["restrained"] }).reason, "restrained", "restrained blocks it");
eq(R.canSpendLegendary(P, lg, { endedKey: "1:pc2", broken: true }).reason, "broken", "Broken blocks it");
eq(R.canSpendLegendary(P, lg, { endedKey: "1:pc2", conditions: ["frightened"] }).ok, true, "frightened does not");
lg = R.spendLegendary(P, lg, { endedKey: "1:pc2" });
lg = R.spendLegendary(P, lg, { endedKey: "1:pc3" });
eq(R.canSpendLegendary(P, lg, { endedKey: "1:pc4" }).reason, "empty", "three a round");
// The last PC's turn ends and the solo's begins in one update: the pool has
// refreshed, but the spend belongs to the turn that ended, before the refresh.
let lg2 = R.spendLegendary(P, emptyLive(), { endedKey: "1:pc1" });
lg2 = R.refreshLegendary(P, lg2, "2:brother");
eq([lg2.legendary.left, lg2.legendary.carry], [3, 2], "the refresh keeps what was left as the carry");
can = R.canSpendLegendary(P, lg2, { endedKey: "1:pc5", ownTurnKey: "2:brother" });
ok(can.ok && can.fromCarry, "the spend at the end of the turn before its own comes from the carry");
lg2 = R.spendLegendary(P, lg2, { endedKey: "1:pc5", fromCarry: true });
eq([lg2.legendary.left, lg2.legendary.carry], [3, 1], "and does not cost the new round's pool");
eq(R.refreshLegendary(P, lg2, "2:brother"), null, "a refresh happens once per turn");
// Round 3 begins: the prompt for the turn before it is drawn before the new
// refresh is written. Round 2's carry is stale then and must not be read.
let lg3 = R.spendLegendary(P, lg2, { endedKey: "2:pc1" });
lg3 = R.spendLegendary(P, lg3, { endedKey: "2:pc2" });
eq([lg3.legendary.left, lg3.legendary.carry], [1, 1], "round 2 leaves one in the pool and a stale carry of one");
lg3 = R.spendLegendary(P, lg3, { endedKey: "2:pc3" });
can = R.canSpendLegendary(P, lg3, { endedKey: "2:pc5", ownTurnKey: "3:brother" });
eq([can.ok, can.reason], [false, "empty"], "before round 3's refresh, round 2's spent pool is read, never round 2's stale carry");
const lg4 = R.spendLegendary(P, R.spendLegendary(P, lg2, { endedKey: "2:pc1" }), { endedKey: "2:pc2" });
can = R.canSpendLegendary(P, lg4, { endedKey: "2:pc5", ownTurnKey: "3:brother" });
ok(can.ok && !can.fromCarry && can.left === 1, "and one left in round 2 can still be spent at the end of its last turn");
eq(R.canSpendLegendary({ ...P, legendary: null }, emptyLive(), { endedKey: "x" }).reason, "none", "no pool, no legendary actions");

/* ── Phases ───────────────────────────────────────────────────────────── */

eq(R.phasesDue(P, [], { before: 120, after: 100, max: 215 }), { enter: ["second-bloom"], leave: [] }, "falling past 107 enters Second Bloom");
eq(R.phasesDue(P, [], { before: 100, after: 90, max: 215 }), { enter: [], leave: [] }, "already below (the GM undid it): not entered again");
eq(R.phasesDue(P, [{ phase: "second-bloom" }], { before: 90, after: 150, max: 215 }), { enter: [], leave: [] }, "healing above it does not change it back (one-way)");
const rev = { ...P, phases: P.phases.map((p) => (p.id === "second-bloom" ? { ...p, reversible: true } : p)) };
eq(R.phasesDue(rev, [{ phase: "second-bloom" }], { before: 90, after: 150, max: 215 }).leave, ["second-bloom"], "a reversible phase leaves on the rise");
eq(R.phasesDue(P, [], { before: 10, after: 0, max: 215 }).enter, [], "a manual phase is never due from HP");
eq(R.phaseThreshold({ at: { kind: "percent", value: 50 } }, 215), 107, "a share rounds down");

const snap = {
  speed: { value: 30, otherSpeeds: [{ type: "climb", value: 20 }] },
  hp: { value: 100, max: 215 },
  items: [{ id: "rh", name: "Root-Hand", type: "melee", traits: ["reach-10", "unarmed"] }, { id: "sv", name: "Stolen Voice", type: "action", traits: [], source: { name: "Stolen Voice" } }],
  dormant: {},
};
const plan = R.phasePlan(P.phases[0], snap);
eq(plan.warnings, [], "Second Bloom plans with no warnings");
eq(plan.update, { "system.attributes.speed.value": 40 }, "Second Bloom's Speed");
eq(plan.items, [{ _id: "rh", "system.traits.value": ["unarmed", "reach-15"] }], "Root-Hand's reach becomes 15");
eq(plan.inverse.update, { "system.attributes.speed.value": 30 }, "the undo restores the Speed");
eq(plan.inverse.items, [{ _id: "rh", "system.traits.value": ["reach-10", "unarmed"] }], "and the reach");
const ny = R.phasePlan(P.phases[1], { ...snap, hp: { value: 0, max: 215 } });
eq([ny.update["system.attributes.hp.value"], ny.inverse.update["system.attributes.hp.value"]], [60, 0], "Not Yet rises with 60, and the undo puts it back at 0");
const flyLoss = R.phasePlan({ changes: { speed: [{ type: "climb", value: 0 }], reach: [], recharge: [], gauge: null, hp: null, enable: ["Graft"], disable: ["Stolen Voice"] } }, snap);
eq(flyLoss.update["system.attributes.speed.otherSpeeds"], [], "a Speed of 0 takes that movement away");
eq(flyLoss.inverse.update["system.attributes.speed.otherSpeeds"], [{ type: "climb", value: 20 }], "and the undo gives it back");
eq(flyLoss.remove, ["sv"], "Disable removes the ability");
eq(flyLoss.inverse.removed, [{ name: "Stolen Voice" }], "keeping its source for the undo");
ok(flyLoss.warnings.some((w) => w.includes("Graft")), "Enable with no dormant source warns");
const entry = R.appliedEntry(P.phases[0], plan, { at: 5, round: 3 });
eq(R.normalizeApplied([entry, null, { phase: "" }, "x"]), [{ phase: "second-bloom", at: 5, round: 3, inverse: { ...plan.inverse, gauges: [] } }], "applied entries normalize");
eq(R.normalizeApplied([{ ...entry, inverse: { ...entry.inverse, gauges: [{ id: "c1", max: 6, value: "2" }, { max: 3 }] } }])[0].inverse.gauges, [{ id: "c1", max: 6, value: 2 }], "a phase keeps the gauges it changed, to give back on undo");

/* ── Privacy: what a player and the stream see ────────────────────────── */

const all = normalizeLive({ ...open, states: { "open-ribs": { since: "x" }, listening: { since: "x" } }, recharge: { "bloom-burst": { ready: 5, rolled: 3, die: "1d4" } } });
const known = new Set(["cold"]);
const player = railModel({ profile: P, live: all, known, applied: [{ phase: "second-bloom" }], truth: false, showLegendary: true, round: 3, now });
const playerHTML = railHTML(player, t);
eq(player.weakPoints.map((w) => w.id), ["cold", null, null, null], "a player's model holds only the found weak point");
ok(player.weakPoints.slice(1).every((w) => Object.keys(w).sort().join() === "found,hit,id"), "an unfound weak point carries no name, icon or hint");
for (const secret of ["The hive panics", "the-hive-panics", "Open Ribs\" data", "The Seed", "the-seed", "Listening", "Bloom Burst", "bloom-burst", "seedling", "Cutting a Seed"]) {
  ok(!playerHTML.includes(secret), `a player's strip does not say "${secret}"`);
}
ok(playerHTML.includes("Cold slows it"), "a found weak point shows its hint");
ok(playerHTML.includes("Open Ribs"), "a public state is on the strip (as a tag)");
ok(playerHTML.includes("Second Bloom"), "the phase is on the strip");
eq(player.recharges, [], "a player sees no recharge");
eq((playerHTML.match(/glsolo-wp--hidden/g) ?? []).length, 3, "three hidden weak points draw as ?");
const quiet = railModel({ profile: P, live: all, known, truth: false, showLegendary: false });
eq(quiet.legendary, null, "with the pool private a player sees no pool");
const gm = railModel({ profile: P, live: all, known, truth: true, showLegendary: false, round: 3, now });
const gmHTML = railHTML(gm, t);
ok(gm.legendary && gm.recharges.length === 1 && gm.states.length === 2, "the GM sees the pool, the recharge and the private state");
ok(gmHTML.includes("The hive panics") && gmHTML.includes("glsolo-wp--gm"), "the GM sees unfound weak points, dimmed");
ok(gmHTML.includes("Bloom Burst <b>2</b>"), "the GM's recharge tag counts down");
const xss = railHTML(railModel({ profile: { ...P, weakPoints: [{ ...P.weakPoints[0], name: "<img src=x>", hint: "\"><b>" }] }, live: emptyLive(), known: new Set(["cold"]) }), t);
ok(!xss.includes("<img src=x>") && !xss.includes("\"><b>"), "names and hints are escaped");
eq(railHTML(railModel({ profile: normalizeProfile({}), live: emptyLive() }), t), "", "a creature with nothing to show draws no strip");

// The console, the prompt and the profile window draw every key they ask for.
const actor = { name: "The Brother", img: "x.webp", hp: { value: 100, max: 215 } };
const cm = consoleModel({ actor, combatant: { id: "c" }, profile: P, live: all, known, applied: [{ phase: "second-bloom" }], gauge: { max: 8, value: 5 }, broken: false, round: 3, inCombat: true });
const ch = consoleHTML(cm, t);
ok(consoleHTML({ ...cm, recharges: cm.recharges.map((r) => ({ ...r, left: 0 })) }, t).includes('data-action="recharge-roll"'), "a ready recharge offers the roll");
for (const action of ["gauge", "hit", "reveal", "state", "recharge-clear", "leg-adjust", "phase-enter", "phase-undo", "reset"]) ok(ch.includes(`data-action="${action}"`), `the console draws ${action}`);
const pm = promptModel({ combatantId: "c", name: "The Brother", img: "", profile: P, check: R.canSpendLegendary(P, emptyLive(), { endedKey: "1:pc" }), endedName: "Aaron", endedKey: "1:pc" });
const ph = promptHTML([pm], t);
ok(ph.includes("data-action=\"leg-spend\"") && ph.includes("data-action=\"leg-pass\""), "the prompt offers each option and Pass");
for (const reason of ["grabbed", "broken", "empty"]) { const h = promptHTML([{ ...pm, blockedBy: reason }], t); ok(h.includes("glsolo-note--warn") && !h.includes("leg-spend"), `a blocked prompt says why and offers nothing (${reason})`); }
profileHTML({ name: "The Brother", text: soloMarkdown(P), profile: P, warnings: ["x"], hasImport: true }, t);
for (const b of BLOCKERS) consoleHTML(consoleModel({ actor, profile: { ...P, legendary: { ...P.legendary, blocked: [b] } }, live: all, known, applied: [], gauge: null, broken: b === "broken", conditions: [b] }), t);
for (const e of STATE_ENDS) consoleHTML(consoleModel({ actor, profile: { ...P, states: [{ ...P.states[0], ends: e }] }, live: all, known, applied: [], gauge: null }), t);
for (const k of TRIGGER_KINDS) consoleHTML(consoleModel({ actor, profile: { ...P, weakPoints: [{ ...P.weakPoints[0], triggers: [{ kind: k, value: k === "manual" ? "" : "x" }] }] }, live: all, known, applied: [], gauge: null }), t);

/* ── Language: every key, every runtime family, no head clash ─────────── */

const keyRefs = new Set();
const SOURCES = readdirSync(join(ROOT, "scripts/features/pf2e-solo")).map((f) => `scripts/features/pf2e-solo/${f}`);
for (const f of SOURCES) for (const m of read(f).matchAll(/["'`](GLSOLO\.[A-Za-z0-9_.-]+[A-Za-z0-9_])["'`]/g)) keyRefs.add(m[1]);
for (const k of keyRefs) ok(k in LANG, `${k} is used and missing from lang/pf2e-solo.en.json`);
for (const b of [...BLOCKERS, "spent", "own-turn", "empty", "none"]) ok(`GLSOLO.blocker.${b}` in LANG, `GLSOLO.blocker.${b} (built at runtime) is missing`);
for (const e of STATE_ENDS) ok(`GLSOLO.ends.${e}` in LANG, `GLSOLO.ends.${e} (built at runtime) is missing`);
for (const k of TRIGGER_KINDS) ok(`GLSOLO.trigger.${k}` in LANG, `GLSOLO.trigger.${k} (built at runtime) is missing`);
const keys = Object.keys(LANG);
for (const k of keys) if (keys.some((o) => o.startsWith(`${k}.`))) fail(`lang key ${k} is also the head of another key: Foundry drops the whole file`);
ok(LANG["GLS.feature.pf2e-solo.title"] && LANG["GLS.feature.pf2e-solo.hint"], "the feature's Control Center title and hint");
const sbi = JSON.parse(read("lang/statsblock-import.en.json"));
for (const m of read("scripts/features/statsblock-import/importer.js").matchAll(/["'`](GLSBI\.(?:notify\.solo|preview\.solo)[A-Za-z0-9_.]*)["'`]/g)) ok(m[1] in sbi, `${m[1]} is missing from lang/statsblock-import.en.json`);

/* ── Structure ────────────────────────────────────────────────────────── */

const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
for (const f of ["constants", "profile", "grammar", "live", "rules", "view"]) {
  const src = strip(read(`scripts/features/pf2e-solo/${f}.mjs`));
  for (const g of ["game", "canvas", "foundry", "ui", "Hooks", "CONFIG", "document"]) {
    ok(!new RegExp(`\\b${g}\\.`).test(src), `${f}.mjs is pure and must not reach ${g}`);
  }
}
const adapter = strip(read("scripts/features/pf2e-solo/index.mjs"));
const topLevel = adapter.split("\n").filter((l) => /^(Hooks|game|ui|canvas)\./.test(l));
eq(topLevel, [], "the adapter does nothing at import time");
ok(/requiresFeature:\s*"initiative"/.test(adapter) && /settingPrefix:\s*PREFIX/.test(adapter), "the adapter needs the initiative rail and owns solo.*");
ok(/system:\s*"pf2e"/.test(adapter), "the adapter is PF2e only");
for (const f of readdirSync(join(ROOT, "scripts/features/initiative"))) {
  if (/\.m?js$/.test(f)) ok(!read(`scripts/features/initiative/${f}`).includes("pf2e-solo"), `the rail (${f}) never imports Solo Monsters`);
}
for (const f of SOURCES) {
  const src = strip(read(f));
  ok(!src.includes(`"${RAIL_GAUGE_FLAG}"`) || f.endsWith("constants.mjs"), `${f} writes the gauge only through the rail's api`);
  ok(!/game\.socket/.test(src), `${f} never calls game.socket directly`);
  ok(!/\bisGM\b/.test(src.replace(/\b(?:user|u|author)\??\.isGM/g, "")) || /seesTruth/.test(src), `${f} asks seesTruth, never isGM alone`);
}
const store = read("scripts/features/pf2e-solo/store.mjs");
ok(/ForcedReplacement|"==/.test(store) || /forceSet/.test(store), "the store writes flags as forced replacements");
ok(/clearGuardBreak|applyGuardBreak/.test(read("scripts/features/pf2e-solo/store.mjs") + read("scripts/features/pf2e-solo/apps.mjs") + read("scripts/features/pf2e-solo/turns.mjs")), "Broken is the rail's, reached through its api");
ok(!/resizeGauge[\s\S]{0,400}clearGuardBreak/.test(store), "a phase's gauge resize never clears Broken");
ok(/return gauge\.value - next\.value/.test(store), "takePips returns the pips that really moved");
ok(/typeof decide === "function" \? decide\(live\)/.test(store) && /recordHits\(combatant, \(live\) => hitsFor/.test(strip(read("scripts/features/pf2e-solo/detect.mjs"))), "the cap is decided inside the queue, from the live state the last write left");
ok(/PHASE_WRITE\]: true/.test(store) && /options\?\.\[PHASE_WRITE\]/.test(read("scripts/features/pf2e-solo/detect.mjs")), "a phase's own Hit Point write is never judged as a crossing");
ok(/restoreGauges\(actor, inv\.gauges\)/.test(store), "undoing a phase gives back the gauge it changed");
ok(/if \(phase\.changes\.gauge\?\.refill\) plan\.inverse\.gauges/.test(store), "only a refilling phase records gauges to give back");
ok(/filter\(\(c\) => !api\.guardBroken\(c\)\)/.test(store) && /was\.value <= 0/.test(store), "undoing a phase never drives a gauge to 0 (a fresh Guard Break)");
ok(/!have\.has\(slug\(src\.name\)\)/.test(store), "an entered phase's abilities export once, from the actor");
ok(/solo && isSoloProfile\(solo\) \? \(soloApi\.dormantItems/.test(read("scripts/features/statsblock-import/importer.js")), "a cleared profile exports no dormant abilities");
ok(/if \(seesTruth\(\)\) ui\.notifications\?\.warn\(L\("GLSOLO\.notify\.notReady"/.test(read("scripts/features/pf2e-solo/detect.mjs")), "the recharge toast never reaches the stream login");
ok(/new Set\(toDelete\)/.test(store), "a profile naming one ability twice deletes it once");
ok(/want\.has\(slug\(src\.name\)\) && !have\.has/.test(store), "only abilities the current profile brings in export as dormant");
ok(/orphans\(actor, dormant, \[\]\)/.test(store) && /orphans\(actor, dormant, phaseEnabledNames\(p\)\)/.test(store), "an ability no phase brings in any more goes back on the actor");
ok(/whisperGMs\(actor, text, rolls = \[\]\) \{\n  if \(!seesTruth\(\)\) return null;/.test(store), "the stream login never authors a GM whisper (an author sees their own)");
{
  const { actionKeyOf } = await import("../scripts/features/pf2e-solo/detect.mjs");
  const solo = { uuid: "Scene.s.Token.t.Actor.a", id: "a", isToken: true, token: { uuid: "Scene.s.Token.t" } };
  const save = { id: "sv", timestamp: 1000, flags: { pf2e: { context: { type: "saving-throw", actor: "Scene.s.Token.t.Actor.a" }, origin: { uuid: "Item.fb" } } } };
  const other = { id: "sv2", timestamp: 1000, flags: { pf2e: { context: { type: "saving-throw", actor: "Scene.s.Token.u.Actor.a" }, origin: { uuid: "Item.fb" } } } };
  const dmg = { id: "dm", timestamp: 1500, flags: { pf2e: { context: { type: "damage-roll", sourceType: "save" }, origin: { uuid: "Item.fb" } } } };
  eq(actionKeyOf(dmg, solo, { messages: [save, dmg] }), "msg:sv", "a save's damage is one action with the solo's own save");
  eq(actionKeyOf(dmg, solo, { messages: [other, dmg] }), "msg:dm", "another token of the same creature's save is not this solo's");
}
const encounter = read("scripts/features/flatfinder/encounter.js");
ok(/Math\.max\(bossXpFactor\(actor\), solo\)/.test(encounter), "Flatfinder counts the larger of the boss and solo factors, never the product");
ok(/Suite\.enabled\("pf2e-solo"\)/.test(encounter), "Flatfinder counts the solo factor only while the feature is on");
for (const [k, v] of Object.entries(FLAGS)) ok(v.startsWith("solo."), `flag ${k} is under solo.`);
const mj = JSON.parse(read("module.json"));
ok(mj.styles.includes("styles/pf2e-solo.css"), "module.json loads the skin");
ok(mj.languages.some((l) => l.path === "lang/pf2e-solo.en.json"), "module.json loads the lang file");
ok(read("scripts/features/index.mjs").includes('import "./pf2e-solo/index.mjs";'), "the adapter is imported");

/* ── The skin ─────────────────────────────────────────────────────────── */

const css = read("styles/pf2e-solo.css");
const cssBody = css.replace(/\/\*[\s\S]*?\*\//g, "");
ok(!/:root/.test(cssBody), "the skin writes nothing on :root");
ok(!/#[0-9a-fA-F]{3,8}\b(?![\w-]*\s*\{)/.test(cssBody.replace(/#glsolo-prompt/g, "")), "no raw hex");
ok(!/rgba?\(\s*255/.test(cssBody), "no raw white veil");
ok(!/@font-face|@import/.test(cssBody), "no @font-face or @import");
ok(!/@media\s*\(prefers-reduced-motion/.test(cssBody), "the suite does not honour the OS motion setting");
for (const m of cssBody.matchAll(/@keyframes\s+([\w-]+)/g)) ok(m[1].startsWith("glsolo-"), `keyframes ${m[1]} is prefixed glsolo-`);
for (const m of cssBody.matchAll(/(?:transition|animation)[^;]*;/g)) ok(!/\b\d+(?:\.\d+)?m?s\b/.test(m[0]), `no literal duration: ${m[0].trim()}`);
for (const m of cssBody.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)) ok(Number(m[1]) >= 11, `no text under 11px (${m[0]})`);
for (const m of cssBody.matchAll(/--gl-(?!is-|d-|ease|lift|z-|blur|glass)[\w-]+/g)) fail(`the skin reads an Etched Glass token: ${m[0]}`);
for (const m of cssBody.matchAll(/var\((--glsolo-[\w-]+)/g)) ok(new RegExp(`${m[1]}\\s*:`).test(cssBody), `${m[1]} is read and never declared`);
for (const sel of cssBody.matchAll(/(^|\})\s*([^{}@]+)\{/g)) {
  for (const part of sel[2].split(",").map((s) => s.trim()).filter(Boolean)) {
    if (/^(from|to|\d+%)$/.test(part)) continue;
    ok(/glsolo/.test(part), `a rule outside the feature's roots: ${part}`);
  }
}

/* ── Report ───────────────────────────────────────────────────────────── */

if (problems.length) {
  for (const p of problems) console.log(`✗ ${p}`);
  console.log(`\npf2e-solo-check: ${problems.length} problem${problems.length === 1 ? "" : "s"}.`);
  process.exit(1);
}
console.log(`pf2e-solo-check: 0 problems (${used.size} lang keys drawn, ${keyRefs.size} referenced).`);
