/**
 * The Tension Clock's sounds.
 *
 * Every client plays its own, from the same beats it draws: nothing here is
 * broadcast, so a sound can never arrive from another screen out of step with
 * the dice on this one, and each client has its own volume
 * (`tension.volume`, 0 = silent). The files are played through Foundry's audio
 * on the interface channel, so the Interface slider in Foundry's own audio
 * settings scales them too.
 *
 * `play(name)` plays now. `play(name, { at })` lands a sound's PEAK `at` ms
 * from now: the Clearing's fill swells for 0.91 s before it hits, and it is
 * the hit, not the start of the file, that has to meet the throw. A peak that
 * is already closer than the swell is long starts the file part-way in.
 *
 * Nothing is played on a reload or a late join: the callers only ask from a
 * beat that is being played, never from a state drawn as it stands.
 */

import { SUITE_ID, suitePath } from "../../../core/const.mjs";
import { TN_SETTINGS, TN_SOUNDS } from "./const.mjs";

const srcOf = (name) => suitePath(`assets/tension-clock/sounds/${TN_SOUNDS[name].file}`);

export const TensionSound = {
  /** How many times each sound has been started on this client (for the checks; never reset by play). */
  counts: Object.fromEntries(Object.keys(TN_SOUNDS).map((k) => [k, 0])),
  /** The last few plays: { name, at (performance.now), delay, offset, volume }. */
  log: [],
  _preloaded: false,

  /** This client's volume, 0 to 1. */
  volume() {
    let v = 0.6;
    try { v = Number(game.settings.get(SUITE_ID, TN_SETTINGS.volume)); } catch { /* not registered (a preview): the default */ }
    return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.6;
  },

  /** Fetch and decode every file once, so the first die does not land in silence. */
  preload() {
    if (this._preloaded) return;
    this._preloaded = true;
    const helper = globalThis.foundry?.audio?.AudioHelper;
    if (!helper?.preloadSound || !globalThis.game?.audio) return;
    // Foundry holds a load until the page's first gesture; nothing is awaited here
    for (const name of Object.keys(TN_SOUNDS)) helper.preloadSound(srcOf(name)).catch(() => {});
  },

  /**
   * Play one of TN_SOUNDS on this client only.
   * @param {keyof TN_SOUNDS} name
   * @param {{ at?: number }} [opts]  land the sound's peak this many ms from now (default: start now)
   * @returns {boolean} whether a sound was started
   */
  play(name, { at = null } = {}) {
    const def = TN_SOUNDS[name];
    if (!def) return false;
    const volume = this.volume();
    if (volume <= 0) return false;                      // silent means nothing is even asked of the audio engine
    const audio = globalThis.game?.audio;
    // before the page's first gesture a play would be held and then land late, on top of everything after it
    if (!audio?.play || audio.locked) return false;
    const lead = at == null ? 0 : at / 1000 - def.peak, delay = Math.max(0, lead), offset = Math.max(0, -lead);
    this.counts[name]++;
    this.log.push({ name, at: globalThis.performance?.now?.() ?? 0, delay, offset, volume });
    if (this.log.length > 40) this.log.shift();
    try {
      // game.audio.play is local: only AudioHelper.play with socket options reaches other clients
      Promise.resolve(audio.play(srcOf(name), { context: audio.interface, volume, delay, offset, loop: false }))
        .catch((e) => console.warn("Tension Clock | a sound could not be played", e));
    } catch (e) { console.warn("Tension Clock | a sound could not be played", e); }
    return true;
  }
};
