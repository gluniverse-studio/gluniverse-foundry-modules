import assert from "node:assert/strict";
import { test } from "node:test";

// The grant reads one world setting; stand in for it.
globalThis.game = { settings: { get: () => true }, i18n: { localize: (k) => k } };
const { grantAid } = await import("../scripts/features/pf2e-creaturedex/aid.mjs");

function fakePc() {
  const items = [];
  const flags = {};
  return {
    id: "pc1",
    uuid: "Actor.pc1",
    items,
    getFlag: (scope, key) => flags[`${scope}.${key}`],
    async createEmbeddedDocuments(_type, data) {
      await new Promise((r) => setTimeout(r, 20)); // the server round trip
      items.push(...data.map((d) => ({ type: d.type, slug: d.system.slug })));
    },
    async setFlag(scope, key, value) {
      await new Promise((r) => setTimeout(r, 5));
      flags[`${scope}.${key}`] = value;
    },
  };
}

test("two grants racing for one character create one Discerning Aid", async () => {
  const pc = fakePc();
  const results = await Promise.all([grantAid(pc), grantAid(pc)]);
  assert.equal(pc.items.length, 1, "the live world got two copies from two quick reveals");
  assert.deepEqual(results, [true, false]);
});

test("a grant after the first has landed is refused", async () => {
  const pc = fakePc();
  assert.equal(await grantAid(pc), true);
  assert.equal(await grantAid(pc), false);
  assert.equal(pc.items.length, 1);
});
