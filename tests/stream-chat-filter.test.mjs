/**
 * The stream chat filter: one vocabulary of content types, each switched for players and for the GM.
 *
 * Both card paths read it — the cloned chat card through `classifyMessage`, PF2e roll cards through the
 * reader's `rowOf` — so these pin that the two agree, that the sanitizer is total (a row a world never
 * stored arrives at its default, never as "off"), and that a hidden detail is removed from the model
 * rather than left for the card to hide.
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  CHAT_FILTER_ROWS,
  DEFAULT_CHAT_FILTER,
  PF2E_CHECK_ROWS,
  RP_MODE_ROWS,
  allows,
  classifyMessage,
  sanitizeChatFilter,
  showsDetail
} from "../scripts/features/stream/chat-filter.mjs";
import { rowOf } from "../scripts/features/stream-cards/pf2e/read-card.mjs";
import { RP_TEXT } from "../scripts/features/stream-cards/text/read-text.js";
import { RP_MODES, rpModeFlags } from "../scripts/core/rp-mode.mjs";

const filterWith = (rows = {}, details = {}) => ({
  rows: { ...DEFAULT_CHAT_FILTER.rows, ...rows },
  details: { ...DEFAULT_CHAT_FILTER.details, ...details }
});

describe("the filter itself", () => {
  test("sanitizing nothing gives the shipped defaults, every cell a boolean", () => {
    const filter = sanitizeChatFilter(undefined);
    assert.deepEqual(filter, JSON.parse(JSON.stringify(DEFAULT_CHAT_FILTER)));
    for (const row of CHAT_FILTER_ROWS) {
      for (const author of ["player", "gm"]) assert.equal(typeof filter.rows[row.id][author], "boolean", `${row.id}.${author}`);
    }
  });

  test("a stored row keeps its cells, a missing row arrives at its default, an unknown row is dropped", () => {
    const filter = sanitizeChatFilter({ rows: { speech: { player: false }, bogus: { player: true } } });
    assert.deepEqual(filter.rows.speech, { player: false, gm: true });
    assert.deepEqual(filter.rows.attack, { player: true, gm: true });
    assert.equal(filter.rows.bogus, undefined);
  });

  test("effects, out-of-character chat and Tension Clock lines start off; everything else starts on", () => {
    const off = new Set(["effect", "ooc", "tension"]);
    for (const row of CHAT_FILTER_ROWS) {
      const want = !off.has(row.id);
      assert.deepEqual(DEFAULT_CHAT_FILTER.rows[row.id], { player: want, gm: want }, row.id);
    }
    assert.equal(allows(DEFAULT_CHAT_FILTER, "speech", "gm"), true);
    assert.equal(allows(DEFAULT_CHAT_FILTER, "thought", "player"), true);
  });

  test("a detail with no column for an author is never shown for them", () => {
    assert.equal(showsDetail(DEFAULT_CHAT_FILTER, "dc", "gm"), false);
    assert.equal(showsDetail(DEFAULT_CHAT_FILTER, "playerName", "gm"), false);
    assert.equal(showsDetail(DEFAULT_CHAT_FILTER, "dc", "player"), true);
  });

  test("an unknown row is refused rather than waved through", () => {
    assert.equal(allows(DEFAULT_CHAT_FILTER, "nope", "player"), false);
    assert.equal(allows(DEFAULT_CHAT_FILTER, null, "player"), false);
  });
});

describe("both card paths file a message under the same row", () => {
  test("PF2e check types", () => {
    for (const [type, row] of Object.entries(PF2E_CHECK_ROWS)) {
      assert.equal(classifyMessage({ contextType: type, rollCount: 1 }), row, type);
      assert.equal(rowOf("check", { type }, {}), row, type);
    }
  });

  test("damage, spells, actions, plain rolls and typed chat", () => {
    assert.equal(classifyMessage({ contextType: "damage-roll", rollCount: 1 }), rowOf("damage"));
    assert.equal(classifyMessage({ contextType: "spell-cast" }), rowOf("cast"));
    assert.equal(classifyMessage({ originType: "feat" }), rowOf("action"));
    assert.equal(classifyMessage({ rollCount: 1 }), rowOf("roll"));
    for (const style of [1, 2, 3]) assert.equal(classifyMessage({ style }), rowOf("text", null, { style }));
  });

  test("a Roleplay Chat line files under its mode's row on both paths, whatever its style", () => {
    for (const mode of RP_MODES) {
      const flags = rpModeFlags(mode);
      // The style each mode is posted with, and the wrong one, to prove the flag wins over it.
      for (const style of [1, 2, 3]) {
        const want = RP_TEXT[mode].row;
        assert.equal(classifyMessage({ style, rpMode: mode }), want, `${mode} as style ${style}`);
        assert.equal(rowOf("text", null, { style, flags }), want, `${mode} as style ${style}`);
        assert.equal(RP_MODE_ROWS[mode], want, mode);
      }
    }
    assert.equal(classifyMessage({ style: 2, rpMode: "think", rollCount: 1 }), "roll", "a roll is a roll before it is a line");
  });

  test("everything else is `other`, which only the cloned path draws", () => {
    assert.equal(classifyMessage({ style: 0 }), "other");
    assert.ok(CHAT_FILTER_ROWS.some((row) => row.id === "other"));
  });

  test("every row the classifier can produce exists", () => {
    const ids = new Set(CHAT_FILTER_ROWS.map((row) => row.id));
    const produced = [
      ...Object.values(PF2E_CHECK_ROWS),
      classifyMessage({ contextType: "damage-roll" }),
      classifyMessage({ casting: true }),
      classifyMessage({ originType: "action" }),
      classifyMessage({ rollCount: 2 }),
      classifyMessage({ style: 1 }),
      classifyMessage({ style: 2 }),
      classifyMessage({ style: 3 }),
      classifyMessage({ tension: true }),
      classifyMessage({})
    ];
    for (const row of produced) assert.ok(ids.has(row), row);
  });
});

/*
 * A row switched off for one author, and each card detail removed from the view rather than left for
 * the card to hide, are pinned against the Roll Card reader in tests/pf2e-read-card.test.mjs.
 */
