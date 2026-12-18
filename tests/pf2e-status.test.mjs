import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SUITE_ID } from "../scripts/core/const.mjs";
import { api, recipients } from "../scripts/features/pf2e-status/index.mjs";
import { appendSetup, blank, combine, grantLines, durationOf, rulesOf, selectors, signature, stacks, types, units, validate } from "../scripts/features/pf2e-status/model.mjs";
import { applyStatus, authored, importSetup, preflight, library, remember, sourceOf, statusOf } from "../scripts/features/pf2e-status/store.mjs";
import { visibleBadges } from "../scripts/features/pf2e-status/badges.mjs";

const lang = JSON.parse(readFileSync(new URL("../lang/pf2e-status.en.json", import.meta.url)));
const settings = new Map();
let serial = 0;
globalThis.foundry = {
  applications: { api: { ApplicationV2: class {}, DialogV2: { wait: () => "keep" } } },
  utils: { randomID: () => String(++serial) },
};
globalThis.ui = { notifications: { warn() {} } };
globalThis.game = {
  user: { id: "gm", isGM: true }, time: { worldTime: 0 },
  i18n: { localize: k => lang[k] ?? k, format: k => lang[k] ?? k },
  modules: new Map([[SUITE_ID, { api: { features: { "pf2e-status": api } } }]]),
  settings: { get: (_, key) => settings.get(key), set: (_, key, data) => settings.set(key, structuredClone(data)) },
};
const { api: importer } = await import("../scripts/features/statsblock-import/importer.js");
const sample = () => importer.parse(importer.samples.basic());
const heat = { ...blank(), count: 3, name: "Heat", start: true };
function actor() {
  const flags = new Map();
  const items = [];
  return {
    name: "Dummy", type: "npc", uuid: String(++serial), items,
    get itemTypes() { return { effect: items.filter(i => i.type === "effect") }; },
    getFlag: (_, key) => flags.get(key), setFlag: (_, key, data) => flags.set(key, structuredClone(data)),
    async createEmbeddedDocuments(_, [source]) {
      const item = {
        ...structuredClone(source), id: String(++serial),
        getFlag(_, key) { return key === "cs.active" ? this.flags[SUITE_ID].cs.active : undefined; },
        update(changes) {
          this.system.start = changes["system.start"];
          if (this.system.badge) this.system.badge.value = changes["system.badge.value"];
          return this;
        },
        delete() { items.splice(items.indexOf(this), 1); },
      };
      items.push(item);
      return [item];
    },
    deleteEmbeddedDocuments(_, ids) { items.filter(i => ids.includes(i.id)).forEach(i => i.delete()); },
  };
}

test("the in-app sample grants to both sides and leaves native attack effects alone", () => {
  const { npc, errors } = sample();
  assert.deepEqual(errors, []);
  assert.deepEqual(npc.attacks[0].effects, ["grab"]);
  assert.equal(npc.attacks[0].grants[0].count, 1);
  assert.deepEqual(npc.actions[0].grants, [
    { name: "Scorched", count: 2, recipient: "targets" },
    { name: "Heat", count: 1, recipient: "self" },
  ]);
  assert.equal(npc.customStatuses[0].start, true);
  assert.equal(npc.customStatuses[1].rules[0].selector, "ac");
});

test("invalid definitions and unresolved or ambiguous grants block import", () => {
  for (const [before, after] of [
    ["Count: 3", "Count: 0"], ["Cap: 4", "Cap: -1"], ["Icon: fire", "Icon: bad icon"],
    ["### Heat", "### Scorched"], ["Scorched 2", "Missing 2"], ["Scorched 2", "Scorched 0"],
    ["Heat 1 | self", "Heat 1 | unknown"], ["Start: yes", "Start: maybe"],
    ["Stacking: add", "Stacking: both"], ["Duration: 2 rounds", "Duration: never"],
    ["### Heat", "### Scorched 2\n### Heat"], ['"key":"FlatModifier"', '"key":"InvalidRule"'],
  ]) assert.equal(importer.parse(importer.samples.basic().replace(before, after)).valid, false, after);
});

test("stacking, caps and per-count rules are independent of the timer", () => {
  assert.deepEqual(stacks.map(stacking => combine({ ...heat, stacking }, 3, 2)), [5, 3, 2]);
  assert.equal(combine({ ...heat, cap: 4 }, 3, 2), 4);
  assert.equal(combine(blank(), 3, 2), null);
  assert.equal(durationOf("1 round").unit, "rounds");
  const d = { ...heat, modifiers: [{ selector: "ac", amount: -1, type: "status", perCount: true }] };
  assert.equal(validate(d), null);
  assert.equal(validate({ ...d, count: null }), "badModifier");
  assert.equal(rulesOf(d)[0].value, "-1 * @item.badge.value");
  assert.equal(rulesOf({ ...d, hidden: true })[0].label, lang["GLCS.neutral"]);
  assert.equal(signature(d), signature({ ...d, count: 1, start: false }));
  assert.notEqual(signature(d), signature({ ...d, stacking: "replace" }));
});

test("two simultaneous applications share one counter and capped repeats refresh duration", async () => {
  const a = actor();
  const d = await remember({ ...heat, cap: 4 });
  await Promise.all([applyStatus(a, d), applyStatus(a, d)]);
  assert.equal(a.items.length, 1);
  game.time.worldTime = 60;
  const item = await applyStatus(a, d);
  assert.equal(item.system.start.value, 60);
  assert.equal(item.system.badge.value, 4);
  const revised = await remember({ ...d, stacking: "replace" }, { edit: true });
  await applyStatus(a, revised, 1);
  assert.equal(item.system.badge.value, 4);
  assert.equal(statusOf(item).definition.stacking, "add");
  assert.equal(library()[0].stacking, "replace");
});

test("authoring survives export after spending Heat and applying a temporary penalty", async () => {
  const a = actor();
  const { customStatuses, actions } = sample().npc;
  await importSetup(a, customStatuses, "replaceAll");
  a.items[0].system.badge.value = 1;
  const temp = await remember({ ...blank(), name: "Chill" });
  await applyStatus(a, temp);
  a.system = { attributes: { ac: { value: 17 } } };
  a._source = { system: { attributes: { ac: { value: 22 } } } };
  a.items.push({ name: "Blast", type: "action", getFlag() {}, system: {}, flags: { [SUITE_ID]: { cs: { grants: actions[0].grants } } } });
  const md = importer.exportActor(a);
  assert.doesNotMatch(md, /Chill|## Effects/);
  const { npc, errors } = importer.parse(md);
  assert.deepEqual(errors, []);
  assert.equal(npc.ac.value, 22);
  assert.deepEqual(npc.customStatuses, customStatuses);
  assert.deepEqual(npc.actions[0].grants, actions[0].grants);
  await importSetup(a, customStatuses, "appendOnly");
  assert.equal(a.items[0].system.badge.value, 1);
  await importSetup(a, customStatuses, "replaceMatching");
  assert.equal(a.items[0].system.badge.value, 3);
  await importSetup(a, [], "replaceAll");
  assert.deepEqual(a.itemTypes.effect.map(e => e.name), ["Chill"]);
});

test("targeting deduplicates linked actors and validates all recipients before writes", async () => {
  const a = actor(), b = actor();
  const { customStatuses, actions } = sample().npc;
  await importSetup(a, customStatuses, "appendOnly");
  const grants = actions[0].grants;
  assert.throws(() => recipients(a, grants, []));
  assert.equal(recipients(a, [grants[1]], [{}])[0].actor, a);
  assert.deepEqual(recipients(a, grants, [{ actor: b }, { actor: b }]).map(r => r.actor.uuid), [b.uuid, a.uuid]);
  await remember({ ...authored(a)[1], note: "Revision" }, { edit: true });
  assert.equal(recipients(a, grants, [{ actor: b }])[0].d.note, "");
});

test("secret and expired badges stay off the player canvas, and GM writes are guarded", async () => {
  const a = actor();
  const d = { ...heat, id: "x", hidden: true };
  const [item] = await a.createEmbeddedDocuments("Item", [sourceOf(d, 3, false)]);
  assert.deepEqual(visibleBadges(a, false), []);
  assert.equal(visibleBadges(a, true)[0].count, 3);
  item.isExpired = true;
  assert.deepEqual(visibleBadges(a, true), []);
  game.user.isGM = false;
  try { await assert.rejects(applyStatus(a, d)); } finally { game.user.isGM = true; }
});

test("localized dynamic choices and controls", () => {
  for (const key of [...selectors, ...types, ...units, ...stacks]) assert.ok(lang["GLCS." + key], key);
  for (const part of ["index", "badges", "model", "picker", "store"]) {
    const js = readFileSync(new URL("../scripts/features/pf2e-status/" + part + ".mjs", import.meta.url), "utf8");
    for (const [, key] of js.matchAll(/\bL\("([^"]+)"/g)) assert.ok(lang["GLCS." + key], key);
  }
});

test("PF2e can stack different modifier types even under the same hidden label", () => {
  const d = { ...heat, id: "ABC", hidden: true, modifiers: [
    { selector: "ac", type: "status", amount: -2 }, { selector: "ac", type: "circumstance", amount: -1 },
  ], rules: [{ key: "FlatModifier", selector: "ac", value: -1, slug: "explicit" }] };
  assert.deepEqual(rulesOf(d).map(r => r.slug), ["glcs-abc-0", "glcs-abc-1", "explicit"]);
  assert.notEqual(rulesOf(d)[0].slug, rulesOf({ ...d, id: "other" })[0].slug);
});

test("append-only preserves both definitions and remaps just the new grants", async () => {
  const a = actor();
  await importSetup(a, [{ ...heat, count: null, start: false }], "appendOnly");
  const original = sample().npc;
  const incoming = appendSetup(original, authored(a), () => {});
  await importSetup(a, incoming.customStatuses, "appendOnly");
  const self = incoming.actions[0].grants[1];
  assert.equal(self.name, "Heat (2)");
  assert.equal(recipients(a, [self], [])[0].d.count, 3);
  assert.equal(authored(a)[0].count, null);
  assert.equal(original.actions[0].grants[1].name, "Heat");
  const retry = appendSetup(original, authored(a), () => {});
  assert.deepEqual(retry.actions, incoming.actions);
});

test("default quantities never turn an unambiguous grant into a different status name", () => {
  const source = importer.samples.basic().replace("Heat 1 | self", "Heat | self").replace("### Heat\n", "### Heat 3\n### Heat\n");
  const { npc, valid } = importer.parse(source);
  assert.equal(valid, true);
  const lines = grantLines(npc.actions[0].grants, npc.customStatuses);
  assert.deepEqual(lines, ["Apply Status: Scorched 2", "Apply Status: Heat | self"]);
  assert.deepEqual(grantLines([{ name: "Heat 3", count: 1 }], [{ name: "Heat 3", count: 1 }]), ["Apply Status: Heat 3"]);
});

test("preflight surfaces joint failures before creating an effect", () => {
  globalThis.CONFIG = { Item: { documentClass: class {} } };
  game.pf2e = { RuleElements: {
    fromOwnedItem: options => [{ validationFailures: { joint: !options.suppressWarnings } }],
  } };
  try {
    assert.throws(() => preflight(actor(), { ...heat, rules: [{ key: "FlatModifier", type: "untyped", selector: "ac", value: 1, force: true }] }));
  } finally { delete game.pf2e; delete globalThis.CONFIG; }
});

test("appending a counted Heat grant beside a literal Heat 1 preserves both meanings", async () => {
  const a = actor();
  const literal = { ...blank(), name: "Heat 1" };
  await importSetup(a, [literal], "appendOnly");
  const incoming = appendSetup(sample().npc, authored(a), () => {});
  await importSetup(a, incoming.customStatuses, "appendOnly");
  const grants = [...incoming.actions[0].grants, { name: "Heat 1", count: null, recipient: "targets" }];
  a.system = {};
  a.items.push({ name: "Blast", type: "action", getFlag() {}, system: {}, flags: { [SUITE_ID]: { cs: { grants } } } });
  const md = importer.exportActor(a);
  assert.match(md, /Apply Status: "Heat" 1 \| self/);
  assert.match(md, /Apply Status: "Heat 1"\n/);
  const parsed = importer.parse(md);
  assert.deepEqual(parsed.errors, []);
  assert.deepEqual(parsed.npc.actions[0].grants, grants);
});
