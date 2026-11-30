/**
 * The roll card's sounds.
 *
 * Played on the stream login only, from the beats the card draws: nothing is broadcast, so a sound can
 * never arrive out of step with the card it belongs to, and the players' own screens stay silent (they
 * have their own dice and their own chat). The volume is the world setting `stream.card.soundVolume`,
 * set from the Control Room, and it ships at 0: a table turns the sounds on, never finds them on. The
 * files play through Foundry's audio on the interface channel, so the stream login's own Interface
 * slider scales them too, and the capture picks them up with the rest of the browser's audio.
 *
 * `cardSoundPlayer()` is pure apart from the audio it is handed, so the gallery and the check can run
 * it with a stand-in. `at` lands a sound's PEAK that many ms from now: a stamp's thump has to meet the
 * stamp, not start with it.
 */

import { suitePath } from "../../../core/const.mjs";

/** Every sound a card can make, the file and where its peak sits (seconds from its start). */
export const CARD_SOUNDS = Object.freeze({
  arrive: Object.freeze({ file: "arrive.ogg", peak: 0.24 }), // the strip unfolds
  stamp: Object.freeze({ file: "stamp.ogg", peak: 0.03 }),   // a result strikes
  crit: Object.freeze({ file: "crit.ogg", peak: 0.36 }),     // a critical's light
  fumble: Object.freeze({ file: "fumble.ogg", peak: 0.03 }), // a critical failure's shake
  row: Object.freeze({ file: "row.ogg", peak: 0 })           // a Target Row's answer
});

/** The range the Control Room offers, and the shipped value: off. */
export const SOUND_VOLUME = Object.freeze({ min: 0, max: 1, step: 0.05, default: 0 });

export const soundSrc = (name) => suitePath(`assets/stream-cards/sounds/${CARD_SOUNDS[name].file}`);

/** A volume from storage or a form: a number in range, anything else the default (off). */
export function sanitizeVolume(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(SOUND_VOLUME.max, Math.max(SOUND_VOLUME.min, n)) : SOUND_VOLUME.default;
}

/**
 * A player for the card's beats.
 * @param {{ volume: () => number, allowed?: () => boolean, audio?: () => any, log?: Array }} deps
 * @returns {(name: keyof CARD_SOUNDS, opts?: { at?: number }) => boolean} whether a sound was started
 */
export function cardSoundPlayer({ volume, allowed = () => true, audio = () => globalThis.game?.audio, log = null }) {
  return (name, { at = 0 } = {}) => {
    const def = CARD_SOUNDS[name];
    if (!def) return false;
    const v = sanitizeVolume(volume());
    // Silent means nothing is even asked of the audio engine.
    if (v <= 0 || !allowed()) return false;
    const engine = audio();
    // Before the page's first gesture a play would be held and then land late, on top of everything after it.
    if (!engine?.play || engine.locked) return false;
    const lead = at / 1000 - def.peak;
    const delay = Math.max(0, lead);
    const offset = Math.max(0, -lead);
    log?.push({ name, delay, offset, volume: v });
    try {
      // game.audio.play is local: only AudioHelper.play with socket options reaches other clients.
      Promise.resolve(engine.play(soundSrc(name), { context: engine.interface, volume: v, delay, offset, loop: false })).catch(() => {});
    } catch (_error) {
      return false;
    }
    return true;
  };
}

/** Fetch and decode every file once, so the first card does not stamp in silence. */
export function preloadCardSounds() {
  const helper = globalThis.foundry?.audio?.AudioHelper;
  if (!helper?.preloadSound || !globalThis.game?.audio) return;
  for (const name of Object.keys(CARD_SOUNDS)) helper.preloadSound(soundSrc(name)).catch(() => {});
}
