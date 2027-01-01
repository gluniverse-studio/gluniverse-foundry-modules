/* What could go wrong with a press on the PF2e HUD: the rules (risks.mjs) and the marks (risk-marks.mjs). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fails, partsOf, risksOf, triggerOf, wordsOf } from "../scripts/features/pf2e-rail/risks.mjs";
import { marksHTML } from "../scripts/features/pf2e-rail/risk-marks.mjs";

const RS = "<p><strong>Trigger</strong> A creature within the monster's reach uses a manipulate action or a move action, makes a ranged attack, or leaves a square during a move action it's using.</p><hr /><p><strong>Effect</strong> The monster attempts a melee Strike.</p>";
const thing = (traits, o = {}) => ({ traits: new Set(traits), ...o });
const wight = (o = {}) => ({ id: "w", name: "Wight", img: "w.webp", side: "opposition", distance: 5, reach: 5, reactions: [triggerOf("Reactive Strike", RS)], ...o });
const at = (o = {}) => ({ own: {}, foes: [], target: null, ...o });
const kinds = (r) => r.map((x) => x.kind).join();

test("triggers are read from a reaction's own words", () => {
  assert.deepEqual(triggerOf("Snap", RS), { name: "Snap", on: ["manipulate", "move", "ranged"], within: "reach" });
  assert.deepEqual(triggerOf("Reactive Strike (Jaws Only)", "").on, ["manipulate", "move", "ranged"], "by name where the text says nothing");
  assert.deepEqual(triggerOf("Nimble Dodge", "<p><strong>Trigger</strong> A creature targets you with an attack and you can see the attacker.</p>").on, ["attacked"]);
  const c = triggerOf("Retributive Strike", "<p><strong>Trigger</strong> An enemy damages your ally, and both are within 15 feet of you.</p>");
  assert.deepEqual([c.on, c.within], [["ally"], 15]);
  assert.deepEqual(triggerOf("Shield Block", "<p><strong>Trigger</strong> While you have your shield raised, you would take damage from a physical attack.</p>").on, ["attacked"]);
  const T = (s) => triggerOf("x", `<p><strong>Trigger</strong> ${s}</p>`);
  assert.deepEqual(T("A creature within the jabberwock's reach uses a move action."), { name: "x", on: ["move"], within: "reach" });
  assert.equal(T("An adjacent creature uses a manipulate action.").within, 5);
  assert.deepEqual(T("Veshumirix is targeted with an attack.").on, ["attacked"]);
  assert.deepEqual(T("The sneak is hit by an attack.").on, ["attacked"]);
  assert.equal(triggerOf("Grab an Edge", "<p><strong>Trigger</strong> You fall from or past an edge or handhold.</p>"), null);
  assert.equal(triggerOf("Odd", "no trigger"), null);
});

test("a foe reacts to what sets it off, within its reach", () => {
  const now = (o) => at({ foes: [wight(o)] });
  assert.equal(kinds(risksOf(thing(["concentrate", "manipulate"]), now())), "reaction");
  assert.equal(kinds(risksOf(thing(["move"]), now())), "reaction");
  assert.equal(kinds(risksOf(thing(["attack"], { ranged: true, strikes: true }), now())), "reaction");
  assert.equal(kinds(risksOf(thing(["attack"], { strikes: true }), now())), "", "a melee Strike sets nothing off");
  assert.equal(kinds(risksOf(thing(["concentrate"]), now())), "");
  assert.equal(kinds(risksOf(thing(["manipulate"]), now({ distance: 10 }))), "", "out of its reach");
  assert.equal(kinds(risksOf(thing(["manipulate"]), now({ reactions: [] }))), "", "one that isn't known says nothing");
});

test("flat checks: one's own all count, of the target's only the worst", () => {
  assert.equal(fails(5), 0.2); assert.equal(fails(11), 0.5);
  const spell = thing(["manipulate"], { cast: true, aims: true });
  const r = risksOf(spell, at({ own: { grabbed: true, stupefied: 1 }, target: { id: "w", name: "Wight", distance: 5, checks: [{ why: "concealed", dc: 5 }, { why: "hidden", dc: 11 }] } }));
  assert.deepEqual(r.map((x) => x.dc), [5, 6, 11]);
  assert.equal(partsOf(r).lost, Math.round((1 - 0.8 * 0.75 * 0.5) * 100));
  assert.equal(kinds(risksOf(thing(["manipulate"], { cast: true }), at({ target: { id: "w", checks: [{ why: "hidden", dc: 11 }] } }))), "", "what aims at nobody needs no check for them");
});

test("too far, far away, and what doesn't mind it", () => {
  const to = (distance, o = {}) => at({ target: { id: "w", name: "Wight", distance, immune: [], resist: [], ...o } });
  assert.deepEqual(risksOf(thing(["attack"], { aims: true, reach: 5 }), to(20)), [{ kind: "reach", by: 15 }]);
  assert.deepEqual(risksOf(thing(["attack"], { aims: true, range: { increment: 60, max: 360 } }), to(130)), [{ kind: "range", penalty: 4 }]);
  assert.equal(kinds(risksOf(thing([], { aims: true, types: ["slashing"] }), to(5, { resist: [{ type: "physical", text: "physical 5" }] }))), "defense");
  assert.equal(kinds(risksOf(thing(["attack"], { aims: true, reach: 10 }), to(15, { at: () => 10 }))), "", "two diagonals are in a 10-foot reach");
  const cold = { resist: [{ type: "cold", text: "cold 5" }] }, phys = { resist: [{ type: "physical", text: "physical 5 (except silver)" }] };
  assert.equal(kinds(risksOf(thing([], { aims: true, types: ["fire", "cold"] }), to(5, cold))), "", "half of it isn't resisted");
  assert.equal(kinds(risksOf(thing([], { aims: true, types: ["slashing"], material: "silver" }), to(5, phys))), "");
  assert.equal(kinds(risksOf(thing([], { aims: true, types: ["slashing"] }), to(5, phys))), "defense");
  assert.equal(risksOf(thing(["fear", "mental"], { aims: true }), to(5, { immune: ["fear-effects"] }))[0].how, "immune");
  assert.equal(kinds(risksOf(thing([], { aims: true, types: ["fire", "cold"] }), to(5, { immune: ["fire"] }))), "", "half of it still hurts");
});

test("three marks at most, and every risk in words", () => {
  const t = (k, d = {}) => `${k}${JSON.stringify(d)}`;
  const r = [{ kind: "reaction", who: "A", name: "R", img: "a') ; x" }, { kind: "flat", why: "hidden", dc: 11 }, { kind: "reach", by: 5 }, { kind: "defense", how: "resist", what: "fire 5" }];
  assert.equal(partsOf(r).signs.length, 1);
  assert.equal(wordsOf(r, t).length, 4);
  const html = marksHTML(r, t);
  assert.ok(!html.includes("a') ;"), "a picture's address can't leave its quotes");
  assert.equal((marksHTML(r, t, { one: true }).match(/gph-rk(?:face|flat|sign)"/g) ?? []).length, 1, "a row has room for one");
});

test("nothing says that something was left out, and marks are never part of the model", () => {
  const read = readFileSync(new URL("../scripts/features/pf2e-rail/risk-read.mjs", import.meta.url), "utf8");
  const host = readFileSync(new URL("../scripts/features/pf2e-rail/host.mjs", import.meta.url), "utf8");
  const lang = JSON.parse(readFileSync(new URL("../lang/pf2e-rail.en.json", import.meta.url), "utf8"));
  assert.match(read, /truth \|\| actor\.testUserPermission\(game\.user, "OBSERVER"\) \? truthOf\(actor\) : knownOf\(actor\)/, "one gate decides what a viewer reads of a creature");
  assert.match(read, /truth \|\| \(tk\.visible && !tk\.document\.hidden && !has\(tk\.actor, "undetected"\)/, "a foe they can't see isn't there");
  assert.equal((read.match(/truthOf\(/g) ?? []).length, 2, "the truth is read behind that gate only");
  assert.ok(!Object.keys(lang).some((k) => k.startsWith("GLRAIL.risk.") && /unknown|maybe/i.test(k + lang[k])));
  assert.ok(!/model\.risks\s*=|this\.model = \{[^}]*risks/.test(host));
});
