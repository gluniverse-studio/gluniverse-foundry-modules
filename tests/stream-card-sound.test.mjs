import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

for (const feature of ["stream-cards", "stream-pacer"]) {
  const folder = new URL(`../scripts/features/${feature}/`, import.meta.url);
  test(`${feature} has no playback or preload path`, () => {
    for (const filename of readdirSync(folder, { recursive: true }).filter(name => /\.m?js$/.test(name))) {
      const source = readFileSync(new URL(filename, folder), "utf8");
      assert.doesNotMatch(source, /\b(?:AudioHelper|playCue|preloadSound|playSound|cardSoundPlayer|new Audio)\b|\.ogg\b/, filename);
    }
  });
  test(`${feature} preserves legacy audio keys as dormant settings`, () => {
    const settings = readFileSync(new URL("settings.js", folder), "utf8");
    for (const key of feature === "stream-cards" ? ["SETTINGS.soundVolume"] : ["'sp.sound'", "'sp.volume'"]) {
      const registration = settings.split(key + ", {")[1]?.split("});")[0];
      assert.match(registration ?? "", /config: false/);
      assert.match(registration ?? "", /default: (?:false|0)\b/);
    }
  });
}
