/**
 * The PF2e Roll Card feed's folding and its privacy seam, on the shapes a live world hands it: Target
 * Row keys are full token uuids, a save links to its cast by Chat Cards' area links, and the stream
 * login holds GM rights, so a GM's whispered save is in its log.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { RollCardFeed } from "../scripts/features/stream-cards/pf2e/roll-card-feed.js";
import { sealPrivateSaves } from "../scripts/features/stream-cards/pf2e/env.js";
import { readStreamCard } from "../scripts/features/stream-cards/pf2e/read-card.mjs";

const TOKEN = "Scene.sc1.Token.tok1";
const feed = () => new RollCardFeed({ streamMode: { active: true } }, { status: {}, messages: () => new Map(), links: () => ({ casts: {}, of: {} }) });
const rolled = { key: TOKEN, state: "rolled", degree: { key: "failure", tone: "failure" }, total: 12, amount: null, mult: 1 };

test("a folded save still rolling holds its row, matched by the token's full uuid", () => {
  const f = feed();
  f.tumbling.add("save1");
  const links = { casts: { cast1: { saves: [{ message: "save1", token: TOKEN, outcome: "failure" }] } }, of: { save1: "cast1" } };
  const view = f.holdTumblingRows({ rows: [rolled] }, { castId: "cast1" }, links);
  assert.equal(view.rows[0].state, "waiting");
  assert.equal(view.rows[0].degree, null);
  assert.equal(view.rows[0].total, null);
  f.tumbling.delete("save1");
  assert.equal(f.holdTumblingRows({ rows: [rolled] }, { castId: "cast1" }, links).rows[0].state, "rolled");
});

test("a rolling save that names only its actor holds the row of that actor's token", () => {
  const f = new RollCardFeed({ streamMode: { active: true } }, { status: {}, messages: () => new Map(), actorOfToken: (uuid) => (uuid === TOKEN ? "Actor.ogre" : null) });
  f.tumbling.add("save2");
  const links = { casts: { cast1: { saves: [{ message: "save2", token: null, actor: "Actor.ogre" }] } }, of: {} };
  const other = { ...rolled, key: "Scene.sc1.Token.tok2" };
  const view = f.holdTumblingRows({ rows: [rolled, other] }, { castId: "cast1" }, links);
  assert.equal(view.rows[0].state, "waiting");
  assert.equal(view.rows[1].state, "rolled", "another creature's row is not held");
});

test("a save folds into a live cast, never into an action card, which draws no rows", () => {
  const f = feed();
  const live = (kind) => ({ kind, card: { destroyed: false }, touchedAt: Date.now() });
  const links = { casts: {}, of: { save1: "c1" } };
  f.byMessageId.set("c1", live("cast"));
  assert.equal(f.homeFor("save1", { kind: "check" }, "saving-throw", null, links)?.as, "save");
  f.byMessageId.set("c1", live("action"));
  assert.equal(f.homeFor("save1", { kind: "check" }, "saving-throw", null, links), null);
});

test("a save rolled privately keeps that it was rolled and nothing of how", () => {
  const messages = new Map([
    ["gm", { whisper: ["gm1"], blind: false }],
    ["blind", { whisper: [], blind: true }],
    ["open", { whisper: [], blind: false }]
  ]);
  const prior = globalThis.game;
  globalThis.game = { messages };
  try {
    const row = (key) => ({ key, actorUuid: null, save: { outcome: "criticalFailure", total: 3 } });
    const linked = { saves: [{ message: "gm", token: "a" }, { message: "blind", token: "b" }, { message: "open", token: "c" }] };
    const [a, b, c] = sealPrivateSaves([row("a"), row("b"), row("c")], linked);
    assert.deepEqual(a.save, { outcome: null, total: null });
    assert.deepEqual(b.save, { outcome: null, total: null });
    assert.deepEqual(c.save, { outcome: "criticalFailure", total: 3 });
  } finally {
    globalThis.game = prior;
  }
});

test("a player's own blind plain roll shows no natural, no faces and no crack", () => {
  const nat20 = { total: 25, formula: "1d20 + 5", dice: [{ faces: 20, results: [20] }], d20Results: [{ result: 20, active: true }], degreeOfSuccess: null, instances: null };
  const view = readStreamCard({
    raw: { _id: "m", blind: true, whisper: ["gm1"], speaker: {}, flavor: "", content: "", style: 0, flags: {} },
    derived: { authorName: "Player1", authorIsGM: false, isReroll: false, rollCount: 1, rolls: [nat20], actor: null, token: null, target: null, item: null, defaultArt: { src: "", focus: null }, nameVisibilitySetting: false }
  });
  assert.ok(view, "a player's blind roll is still a card: that they rolled is public");
  assert.notEqual(view.plate.n, 25);
  assert.equal(view.plate.die?.natural ?? null, null);
  assert.equal(view.plate.faces, null);
  assert.equal(view.fx, null);
});
