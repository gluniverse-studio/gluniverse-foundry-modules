import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { snapshotMessage } from "../scripts/features/stream-cards/pf2e/snapshot.js";
import { readStatusChange } from "../scripts/features/stream-cards/pf2e/read-status.js";
import { snapshotStatusChange } from "../scripts/features/stream-cards/pf2e/status-snapshot.js";
import { StatusCardFeed } from "../scripts/features/stream-cards/pf2e/status-feed.js";
import { DEFAULT_STATUS_UPDATES } from "../scripts/features/stream-cards/settings.js";
import { DEFAULT_CHAT_FILTER } from "../scripts/features/stream/chat-filter.mjs";

/**
 * What the stream must not say. Every case here renders perfectly when it is wrong — the leak is a
 * number or a name on a screen the players are watching — so each is pinned by the model it produces.
 */

const capture = JSON.parse(readFileSync(new URL("./fixtures/pf2e/capture-player.json", import.meta.url), "utf8"));
const fixture = (label) => structuredClone(capture.messages.find((m) => m.label === label));

/** The few `game` reads the snapshot builders make, with PF2e's settings set as a test asks. */
function stubGame({ metagameDcs = false, uuids = {} } = {}) {
  globalThis.game = {
    settings: { get: () => undefined },
    pf2e: { settings: { metagame: { dcs: metagameDcs }, tokens: { nameVisibility: false } } }
  };
  globalThis.fromUuidSync = (uuid) => uuids[uuid] ?? null;
}

/*
 * What a Roll Card may say (a DC, a blind roll's result, a creature's natural) is pinned in
 * tests/pf2e-read-card.test.mjs, against the reader the cards draw from. The snapshot's half stays here.
 */
describe("the snapshot", () => {
  test("the snapshot names the opposer the way PF2e's reroll path does", () => {
    const message = (context, rollerUuid) => ({
      id: "m1",
      flags: { pf2e: { context } },
      actor: { uuid: rollerUuid, name: "Roller" },
      rolls: []
    });
    stubGame({ metagameDcs: true, uuids: { "Actor.pc": { hasPlayerOwner: true }, "Scene.s.Token.t.Actor.npc": { hasPlayerOwner: false } } });
    // A strike: the roller is the origin, so the opposer is the target.
    const strike = snapshotMessage(message({ origin: { actor: "Actor.pc" }, target: { actor: "Scene.s.Token.t.Actor.npc" } }, "Actor.pc"));
    assert.deepEqual(strike.derived.opposer, { hasPlayerOwner: false });
    assert.equal(strike.derived.metagameDcs, true);
    // A save against the NPC's spell: the roller is the target, so the opposer is the origin.
    const save = snapshotMessage(message({ origin: { actor: "Scene.s.Token.t.Actor.npc" }, target: { actor: "Actor.pc" } }, "Actor.pc"));
    assert.deepEqual(save.derived.opposer, { hasPlayerOwner: false });
    // An NPC attacking a PC: the opposer is the PC.
    const npcStrike = snapshotMessage(message({ origin: { actor: "Scene.s.Token.t.Actor.npc" }, target: { actor: "Actor.pc" } }, "Scene.s.Token.t.Actor.npc"));
    assert.deepEqual(npcStrike.derived.opposer, { hasPlayerOwner: true });
    // No context, or nobody on the other side.
    assert.equal(snapshotMessage(message(undefined, "Actor.pc")).derived.opposer, null);
    assert.equal(snapshotMessage(message({ origin: null, target: { actor: "Actor.pc" } }, "Actor.pc")).derived.opposer, null);
  });
});

describe("status cards", () => {
  const settings = { ...DEFAULT_STATUS_UPDATES, enabled: true };
  // Effects ship switched off; these cases are about what an *enabled* row may say.
  const effectsOn = { ...DEFAULT_CHAT_FILTER, rows: { ...DEFAULT_CHAT_FILTER.rows, effect: { player: true, gm: true } } };
  const actor = (id, uuid) => ({
    id,
    uuid,
    name: "Goblin",
    type: "npc",
    img: "goblin.webp",
    hasPlayerOwner: false,
    token: { id: uuid, name: "Goblin", hidden: false, texture: { src: "goblin-token.webp" } },
    getActiveTokens: () => []
  });
  const item = (parent, patch = {}) => ({
    id: "item1",
    uuid: `${parent.uuid}.Item.item1`,
    type: "effect",
    name: "Effect: Secret Curse",
    img: "curse.webp",
    system: {},
    parent,
    ...patch
  });

  test("an unidentified effect is refused, name and icon alike", () => {
    stubGame();
    const goblin = actor("base", "Scene.s.Token.a.Actor.base");
    const snapshot = snapshotStatusChange(item(goblin, { system: { unidentified: true } }), "gained", null);
    assert.equal(snapshot.change.unidentified, true);
    assert.equal(readStatusChange(snapshot, settings, effectsOn), null);
    const identified = snapshotStatusChange(item(goblin), "gained", null);
    assert.equal(identified.change.unidentified, false);
    assert.ok(readStatusChange(identified, settings, effectsOn), "the same effect identified is drawn");
  });

  test("an unidentified flag on a condition is not read as an effect's", () => {
    stubGame();
    const snapshot = snapshotStatusChange(item(actor("base", "Actor.base"), { type: "condition", system: { unidentified: true } }), "gained", 1);
    assert.equal(snapshot.change.unidentified, false);
  });

  test("two unlinked tokens of one base actor are two creatures", () => {
    stubGame();
    // Synthetic actors carry their base actor's _id; only the uuid runs through the token.
    const a = snapshotStatusChange(item(actor("base", "Scene.s.Token.a.Actor.base")), "gained", null);
    const b = snapshotStatusChange(item(actor("base", "Scene.s.Token.b.Actor.base")), "gained", null);
    assert.notEqual(a.actor.key, b.actor.key);
    assert.notEqual(readStatusChange(a, settings, effectsOn).key, readStatusChange(b, settings, effectsOn).key);
  });

  test("their conditions' remembered values do not overwrite each other", () => {
    stubGame();
    const feed = new StatusCardFeed(null); // no overlay: never live, so nothing is drawn
    const frightened = (parent, value) => item(parent, { type: "condition", name: "Frightened", system: { value: { value } } });
    const a = frightened(actor("base", "Scene.s.Token.a.Actor.base"), 2);
    const b = frightened(actor("base", "Scene.s.Token.b.Actor.base"), 3);
    feed.handleCreate(a);
    feed.handleCreate(b);
    assert.equal(feed.values.get(a.uuid), 2);
    assert.equal(feed.values.get(b.uuid), 3);
    feed.handleDelete(b);
    assert.equal(feed.values.get(a.uuid), 2, "losing one goblin's condition forgets only that goblin's");
  });
});
