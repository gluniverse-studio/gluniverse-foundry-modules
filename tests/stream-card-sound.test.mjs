import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { CARD_SOUNDS, SOUND_VOLUME, cardSoundPlayer, sanitizeVolume, soundSrc } from "../scripts/features/stream-cards/cards/sound.mjs";

function engine() {
  const plays = [];
  return { plays, audio: () => ({ interface: "ui", locked: false, play: (src, opts) => plays.push({ src, ...opts }) }) };
}

test("the cards ship silent: the default volume is 0, and 0 asks nothing of the audio engine", () => {
  assert.equal(SOUND_VOLUME.default, 0);
  const e = engine();
  const play = cardSoundPlayer({ volume: () => SOUND_VOLUME.default, audio: e.audio });
  assert.equal(play("stamp"), false);
  assert.equal(e.plays.length, 0);
});

test("only the stream login plays: a client that is not allowed starts nothing", () => {
  const e = engine();
  const play = cardSoundPlayer({ volume: () => 0.5, allowed: () => false, audio: e.audio });
  assert.equal(play("crit"), false);
  assert.equal(e.plays.length, 0);
});

test("a locked engine (no gesture yet) is not asked: a held play would land late", () => {
  const plays = [];
  const play = cardSoundPlayer({ volume: () => 1, audio: () => ({ locked: true, play: () => plays.push(1) }) });
  assert.equal(play("arrive"), false);
  assert.equal(plays.length, 0);
});

test("a sound's peak lands at `at`: the file starts that much earlier, or part-way in", () => {
  const e = engine();
  const play = cardSoundPlayer({ volume: () => 0.4, audio: e.audio });
  play("crit", { at: 500 });
  const [late] = e.plays;
  assert.ok(Math.abs(late.delay - (0.5 - CARD_SOUNDS.crit.peak)) < 1e-9);
  assert.equal(late.offset, 0);
  assert.equal(late.volume, 0.4);
  assert.equal(late.context, "ui");
  assert.equal(late.loop, false);
  play("crit", { at: 100 });
  assert.equal(e.plays[1].delay, 0);
  assert.ok(Math.abs(e.plays[1].offset - (CARD_SOUNDS.crit.peak - 0.1)) < 1e-9);
});

test("an unknown sound plays nothing, and a volume is held to its range", () => {
  const e = engine();
  assert.equal(cardSoundPlayer({ volume: () => 1, audio: e.audio })("whoosh"), false);
  assert.equal(sanitizeVolume("0.35"), 0.35);
  assert.equal(sanitizeVolume(7), 1);
  assert.equal(sanitizeVolume(-1), 0);
  assert.equal(sanitizeVolume("loud"), 0);
});

test("every sound's file is shipped", () => {
  for (const name of Object.keys(CARD_SOUNDS)) {
    const rel = soundSrc(name).replace(/^modules\/[^/]+\//, "");
    assert.ok(existsSync(new URL(`../${rel}`, import.meta.url)), rel);
  }
});
