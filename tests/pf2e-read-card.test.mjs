/**
 * The PF2e Roll Card reader (`stream-cards/pf2e/read-card.mjs`): a stored message read through Chat
 * Cards' `readCard` as the stream login (docs/adr/0023).
 *
 * Almost everything here renders perfectly when it is wrong: a number or a name on a screen the
 * players are watching. So each rule is pinned by the view it produces. The fixtures are PF2e 8.4
 * captures on the GM client and on a player's (`tests/fixtures/pf2e/`), and the env is what
 * `pf2e/env.js` builds live, read off the stored data.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { CHECK_TYPE_KEYS, readStreamCard } from "../scripts/features/stream-cards/pf2e/read-card.mjs";
import { foldDamage, sealPending, ROW_CAP, capRows } from "../scripts/features/stream-cards/cards/view-model.mjs";
import { fxOf, headingText, visibilityOf } from "../scripts/features/stream-cards/read-shared.mjs";
import { originKeyOf } from "../scripts/features/stream-cards/pf2e/roll-card-feed.js";
import { DEFAULT_CHAT_FILTER } from "../scripts/features/stream/chat-filter.mjs";
import { DEFAULT_LABELS, defaultLabel } from "../scripts/features/stream-cards/cards/labels.mjs";
import { sayWith } from "../scripts/features/stream-cards/cards/view.mjs";
import { SUITE_ID } from "../scripts/core/const.mjs";

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/pf2e/${name}`, import.meta.url), "utf8"));
const captures = { gm: load("capture-gm.json"), player: load("capture-player.json") };
const say = sayWith(defaultLabel);

/** The stream login's env for a captured snapshot: no truth, PF2e's metagame settings as stored. */
function envOf(snapshot, { metagameDcs = !!snapshot.derived.metagameDcs } = {}) {
  const { raw, derived } = snapshot;
  const env = {
    viewer: { id: "stream", isGM: false, truth: false, metagame: { results: true, dcs: metagameDcs, breakdowns: false } },
    users: { [raw.author]: { name: derived.authorName, isGM: derived.authorIsGM } },
    speaker: { name: raw.speaker?.alias ?? "", img: derived.actor?.img ?? null, kind: "neutral", owned: false },
    item: derived.item ? { name: derived.item.name, type: derived.item.type, rank: derived.item.rank } : null,
    opposerOwned: derived.opposer?.hasPlayerOwner === true
  };
  const target = raw.flags?.pf2e?.context?.target;
  if (target?.token) env.targets = [{ key: target.token.split(".").pop(), name: derived.target?.tokenName ?? derived.target?.actorName ?? "Target", img: null, kind: "hostile", owned: false }];
  return env;
}

const fixture = (label, capture = captures.player) => {
  const found = capture.messages.find((m) => m.label === label);
  assert.ok(found, `fixture ${label} missing`);
  return structuredClone(found);
};
const read = (snapshot, opts) => readStreamCard(snapshot, envOf(snapshot), opts);
const readLabel = (label, capture) => read(fixture(label, capture));

for (const [client, capture] of Object.entries(captures)) {
  describe(`PF2e 8.4 fixtures captured on the ${client} client`, () => {
    test("a hit: its total, its natural and its Degree in PF2e's words; the creature's AC withheld", () => {
      const card = readLabel("strike-map5", capture);
      assert.equal(card.kind, "check");
      assert.equal(card.plate.n, 15);
      assert.equal(card.plate.die.natural, 12);
      assert.equal(say(card.plate.word), "Hit");
      assert.equal(card.tone, "success");
      assert.equal(card.plate.dc, null, "a player's strike never prints the NPC's AC");
      assert.equal(say(card.plate.tag.label), "MAP");
      assert.equal(card.rows.length, 1, "the creature it was aimed at is a Target Row, never cut short");
    });

    test("a critical hit cracks gold, with or without a natural 20", () => {
      assert.equal(readLabel("strike-crit", capture).fx, "gold");
      const crit = readLabel("strike-map0-hit", capture);
      assert.equal(crit.tone, "crit");
      assert.equal(crit.fx, "gold");
    });

    test("a miss is a failure with no crack", () => {
      const card = readLabel("strike-miss", capture);
      assert.equal(say(card.plate.word), "Miss");
      assert.equal(card.tone, "failure");
      assert.equal(card.fx, null);
    });

    test("a natural 1 critical failure on a save cracks red, and says what it answers", () => {
      const card = readLabel("save-reflex-dc-fumble", capture);
      assert.equal(card.tone, "fumble");
      assert.equal(card.fx, "red");
      assert.equal(say(card.plate.word), "Critical Failure");
      assert.equal(card.rows.length, 0, "a save is a row on its cast, never rows of its own");
    });

    test("a roll with no DC has no Degree, and a natural 20 still cracks gold", () => {
      const card = readLabel("skill-nodc-nat20", capture);
      assert.equal(card.plate.word, null);
      assert.equal(card.tone, "none");
      assert.equal(card.fx, "gold");
    });

    test("damage carries its total and typed chips; a critical's pops", () => {
      const card = readLabel("strike-crit-damage", capture);
      assert.equal(card.kind, "damage");
      assert.equal(card.damage.tone, "crit");
      assert.ok(card.damage.chips.length >= 1 && card.damage.chips.every((c) => c.type));
      assert.equal(card.fx, "pop");
    });

    test("an attack spell's cast, attack and damage share one origin, so they fold onto one card", () => {
      const keys = ["spell-attack-cast", "spell-attack-roll", "spell-attack-damage"].map((l) => originKeyOf(fixture(l, capture)));
      assert.ok(keys[0]);
      assert.ok(keys.every((k) => k === keys[0]));
      assert.equal(originKeyOf(fixture("gm-npc-damage", capture)), originKeyOf(fixture("gm-npc-strike", capture)));
    });

    test("a save spell's cast shows its DC and its save, for a player's caster", () => {
      const card = readLabel("spell-save-cast", capture);
      assert.equal(card.kind, "cast");
      assert.equal(card.plate.n, 19);
      assert.equal(say(card.plate.lead), "DC");
      assert.match(say(card.plate.word), /Will/);
    });

    test("a player's own blind roll says that they rolled, never how", () => {
      const card = readLabel("blind-own-roll", capture);
      assert.equal(card.tone, "blind");
      assert.equal(card.plate.n, "?");
      assert.equal(card.plate.die.natural, null);
      assert.equal(card.fx, null);
      assert.ok(card.chips.some((c) => c.id === "blind"));
      assert.equal(readLabel("gm-secret-blind", capture), null);
      assert.equal(readLabel("gm-whisper", capture), null);
    });

    test("a GM's creature: no player tag, no natural, no DC", () => {
      const card = readLabel("gm-npc-strike", capture);
      assert.equal(card.who.player, null);
      assert.equal(card.who.npc, true);
      assert.equal(card.plate.die.natural, null, "a creature's natural is the GM's");
      assert.equal(card.plate.dc, null);
    });

    test("initiative is a check without a Degree", () => {
      const card = readLabel("initiative", capture);
      assert.equal(card.kind, "check");
      assert.equal(card.plate.word, null);
      assert.equal(card.tone, "none");
    });

    test("an action posted from a sheet is an action card with no Plate", () => {
      const card = readLabel("action-post", capture);
      assert.equal(card.kind, "action");
      assert.equal(card.plate ?? null, null);
    });
  });
}

describe("a DC reaches the stream only where PF2e shows it to players", () => {
  const strike = () => fixture("strike-map5");
  test("each of PF2e's three reasons to show it shows it", () => {
    const owned = strike();
    owned.derived.opposer = { hasPlayerOwner: true };
    assert.ok(read(owned).plate.dc, "a player's own creature's number");
    assert.ok(readStreamCard(strike(), envOf(strike(), { metagameDcs: true })).plate.dc, "the metagame setting");
    const visible = strike();
    visible.raw.flags.pf2e.context.dc.visible = true;
    assert.ok(read(visible).plate.dc, "PF2e marked it visible");
  });

  test("a GM's roll keeps its DC hidden whatever the opposer: the chat filter's DC detail has no GM column", () => {
    const owned = fixture("gm-npc-strike", captures.gm);
    owned.derived.opposer = { hasPlayerOwner: true };
    owned.derived.metagameDcs = true;
    assert.equal(read(owned).plate.dc, null);
  });

  test("a spell's save DC shows for a player's caster and not for an NPC's", () => {
    const npc = fixture("spell-save-cast");
    npc.derived.actor.hasPlayerOwner = false;
    assert.equal(read(npc).plate ?? null, null);
    npc.derived.metagameDcs = true;
    assert.equal(read(npc).plate.n, 19, "the world's metagame setting shows every DC");
  });
});

describe("while the dice tumble, the card says nothing of the result", () => {
  test("a sealed check carries no total, no Degree, no natural, no crack", () => {
    const card = read(fixture("strike-crit"), { pending: true });
    assert.equal(card.pending, true);
    assert.equal(card.plate.n, null);
    assert.equal(card.plate.word, null);
    assert.equal(card.plate.die.natural, null);
    assert.equal(card.fx, null);
    assert.equal(card.tone, "none");
  });

  test("sealed damage and rows carry no amounts and no Degrees", () => {
    const damage = sealPending(read(fixture("strike-crit-damage")));
    assert.equal(damage.damage.total, null);
    assert.ok(damage.damage.chips.every((c) => c.amount == null));
    const rows = sealPending({ kind: "cast", tone: "none", plate: null, damage: null, rows: [{ key: "a", state: "rolled", degree: { key: "failure", tone: "failure" }, total: 12, amount: 8, mult: 1 }] });
    assert.deepEqual(rows.rows[0], { key: "a", state: "waiting", degree: null, total: null, amount: null, mult: null });
  });

  test("a cast keeps its DC while pending: it rolled nothing", () => {
    const card = read(fixture("spell-save-cast"), { pending: true });
    assert.equal(card.plate.n, 19);
  });
});

describe("the attack or cast is the card", () => {
  test("damage folds under its attack: its total and its rows' amounts", () => {
    const attack = read(fixture("strike-crit"));
    const damage = read(fixture("strike-crit-damage"));
    const card = foldDamage(attack, damage);
    assert.equal(card.plate.n, attack.plate.n, "the Plate stays the attack's");
    assert.deepEqual(card.damage, damage.damage);
    assert.equal(card.rows.length, damage.rows.length);
  });

  test("rows past ROW_CAP are counted, not drawn", () => {
    const rows = Array.from({ length: ROW_CAP + 3 }, (_, i) => ({ key: String(i) }));
    const capped = capRows(rows);
    assert.equal(capped.rows.length, ROW_CAP);
    assert.equal(capped.more, 3);
  });
});

describe("the GM's chat filter", () => {
  const filterWith = (rows = {}, details = {}) => ({ rows: { ...DEFAULT_CHAT_FILTER.rows, ...rows }, details: { ...DEFAULT_CHAT_FILTER.details, ...details } });
  const withFilter = (label, filter, capture) => {
    const snapshot = fixture(label, capture);
    snapshot.derived.chatFilter = filter;
    snapshot.derived.metagameDcs = true;
    return read(snapshot);
  };

  test("a row switched off for one author hides that author's rolls only", () => {
    const filter = filterWith({ attack: { player: false, gm: true } });
    assert.equal(withFilter("strike-map5", filter), null);
    assert.ok(withFilter("gm-npc-strike", filter, captures.gm));
  });

  test("on by default: Degree, DC, target and player name all reach the view", () => {
    const card = withFilter("strike-map5", DEFAULT_CHAT_FILTER);
    assert.ok(card.plate.word);
    assert.ok(card.plate.dc);
    assert.equal(card.rows.length, 1);
    assert.ok(card.who.player);
  });

  test("each switched off is removed from the view, never left for the card to hide", () => {
    const card = withFilter("strike-map5", filterWith({}, { degree: { player: false }, dc: { player: false }, target: { player: false }, playerName: { player: false } }));
    assert.equal(card.plate.word, null);
    assert.equal(card.tone, "none");
    assert.equal(card.plate.dc, null);
    assert.equal(card.rows.length, 0);
    assert.equal(card.who.player, null);
    assert.equal(card.plate.n, 15, "the total is not a detail");
  });

  test("what moved the Degree goes with the Degree or the DC", () => {
    const decided = (details) => {
      const snapshot = fixture("strike-map5");
      // a DC-side circumstance modifier so large that taking it away must move the Degree
      const own = (snapshot.raw.flags[SUITE_ID] ??= {});
      own["cc.dc"] = { actor: null, token: null, mods: [{ slug: "off-guard", label: "Off-guard", modifier: -20, type: "circumstance", enabled: true, ignored: false }] };
      snapshot.derived.chatFilter = filterWith({}, details);
      snapshot.derived.metagameDcs = true;
      return read(snapshot);
    };
    assert.ok(decided({}).why.length > 0, "shown where the Degree and the DC are");
    assert.deepEqual(decided({ degree: { player: false } }).why, []);
    assert.deepEqual(decided({ dc: { player: false } }).why, []);
  });

  test("hiding the Degree re-derives the crack from the die alone", () => {
    const card = withFilter("strike-map0-hit", filterWith({}, { degree: { player: false, gm: false } }));
    assert.equal(card.fx, null, "a critical on a natural 14 keeps no gold crack once its Degree is gone");
  });
});

describe("who", () => {
  test("a hidden name stays hidden: the view carries a key, never the name", () => {
    const snapshot = fixture("gm-npc-strike", captures.gm);
    snapshot.derived.nameVisibilitySetting = true;
    if (snapshot.derived.token) snapshot.derived.token.playersCanSeeName = false;
    const card = read(snapshot);
    assert.equal(card.who.name, null);
    assert.equal(card.who.nameKey, "Unknown");
  });

  test("a GM's focus point applies only to the image it was set for", () => {
    const snapshot = fixture("strike-map5", captures.gm);
    const img = snapshot.derived.actor.img;
    snapshot.derived.actor.focusOverrides = [{ src: "old/art.webp", x: 0.9, y: 0.9, w: 0.1 }, { src: img, x: 0.1, y: 0.05, w: 0.6 }];
    assert.deepEqual(read(snapshot).who.focus, { x: 0.1, y: 0.05, w: 0.6 });
    snapshot.derived.actor.focusOverrides = [{ src: "old/art.webp", x: 0.1, y: 0.1, w: 0.5 }];
    assert.equal(read(snapshot).who.focus, null);
  });

  test("a GM roll with no art of its own falls back to the world's default roll art", () => {
    const snapshot = fixture("gm-npc-strike", captures.gm);
    snapshot.derived.defaultArt = { src: "worlds/stream/gm-roll.webp", focus: { x: 0.2, y: 0.05, w: 0.5 } };
    const card = read(snapshot);
    assert.equal(card.who.img, "worlds/stream/gm-roll.webp");
    assert.deepEqual(card.who.focus, { x: 0.2, y: 0.05, w: 0.5 });
  });
});

describe("rules", () => {
  test("visibility: public, own blind, and everything else hidden", () => {
    assert.equal(visibilityOf({ blind: false, whisper: [] }, { authorIsGM: true }), "public");
    assert.equal(visibilityOf({ blind: true, whisper: ["gm"] }, { authorIsGM: false }), "ownBlind");
    assert.equal(visibilityOf({ blind: true, whisper: ["gm"] }, { authorIsGM: true }), null);
    assert.equal(visibilityOf({ blind: false, whisper: ["gm"] }, { authorIsGM: false }), null);
  });

  test("fx: Degree first, natural only without one", () => {
    assert.equal(fxOf(3, 5), "gold");
    assert.equal(fxOf(0, 15), "red");
    assert.equal(fxOf(2, 20), null, "a natural 20 that only reached success does not crack");
    assert.equal(fxOf(null, 20), "gold");
    assert.equal(fxOf(null, 1), "red");
  });

  test("a flat check shows success and failure: its Degree is PF2e's recorded outcome", () => {
    const flat = fixture("skill-nodc");
    flat.raw.flags.pf2e.context.type = "flat-check";
    flat.raw.flags.pf2e.context.outcome = "success";
    flat.raw.flavor = "<p>no heading here</p>";
    const card = read(flat);
    assert.equal(say(card.plate.word), "Success");
    assert.notEqual(say(card.head.name), "flat-check", "a raw context type is not a phrase to put on a stream");
    delete flat.raw.flags.pf2e.context.title;
    assert.notEqual(say(read(flat).head.name), "flat-check");
  });

  test("every check type the reader accepts has a label behind it", () => {
    for (const [type, key] of Object.entries(CHECK_TYPE_KEYS)) assert.ok(Object.hasOwn(DEFAULT_LABELS, key), `${type} -> ${key}`);
  });

  test("headingText strips markup and action glyphs", () => {
    assert.equal(headingText('<h4 class="action"><strong>Take Cover</strong> <span class="pf2-icon larger">1</span></h4>'), "Take Cover");
    assert.equal(headingText("<p>no heading</p>"), null);
  });
});

/* PF2e posts Treat Wounds' healing with the check's flags copied on (skill-check, its outcome) plus
   `origin.messageId`: the stream once drew it as a second check, "Critical Success" and all. */
test("a Treat Wounds healing roll under a copied skill-check context is a damage card, not a check", () => {
  const base = captures.gm.messages.find((m) => m.raw?.flags?.pf2e?.context?.type === "skill-check");
  const heal = structuredClone(base);
  heal.raw.flags.pf2e.origin = { messageId: "check0000000001" };
  heal.derived.rolls = [{ className: "DamageRoll", formula: "4d6", total: 15, d20Results: null, degreeOfSuccess: null, instances: [{ type: "vitality", total: 15, persistent: false, kinds: ["healing"] }] }];
  heal.raw.flavor = "<strong>Healing Roll: Treat Wounds</strong> (Critical Success)";
  assert.equal(read(heal)?.kind ?? "damage", "damage");
  assert.equal(read(structuredClone(base))?.kind, "check", "the check itself stays a check");
});
