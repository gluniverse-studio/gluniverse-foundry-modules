/**
 * Roleplay Chat — identifiers. Pure: importable under plain Node.
 */

import { SUITE_ID } from "../../core/const.mjs";
import { RP_PREFIX, RP_SPEAKING_HOOK } from "../../core/rp-mode.mjs";

export const FEATURE_ID = "roleplay-chat";

/** Setting, flag and keybinding prefix. The flag contract itself lives in `core/rp-mode.mjs`. */
export const PREFIX = RP_PREFIX;

export const SETTINGS = Object.freeze({
  /** client · `{ ic: boolean|null, sub: "say"|"do"|"think" }`. `ic: null` = never chosen, use the default. */
  composer: `${PREFIX}composer`,
  /** client · a player's chosen speaker, an actor id. Empty = the assigned character. */
  speaker: `${PREFIX}speaker`,
  /** client · a GM's pinned speaker, `{ kind: "narrator" }` or `{ kind: "token", sceneId, tokenId }`. */
  gmPin: `${PREFIX}gmPin`,
  /** client · bubbles and captions on this screen. */
  overlays: `${PREFIX}overlays`,
  /** world · bubbles and captions on the stream login too (the stream card already shows the line). */
  streamBubbles: `${PREFIX}streamBubbles`,
  /** world · the "…" over a token while its player writes in character. */
  typing: `${PREFIX}typing`,
  /** world · the speaking marker: a ring on the token the GM is voicing. */
  speaking: `${PREFIX}speaking`,
  /** world · the stream camera widens to take in whoever is speaking. */
  speakingCamera: `${PREFIX}speakingCamera`,
  /** client · this GM's mic drives the marker's level. Never starts or stops it. */
  mic: `${PREFIX}mic`,
  /** client · how loud this room is before it counts as speaking, 0 to 100. */
  micGate: `${PREFIX}micGate`,
  /** client · the microphone, a MediaDeviceInfo.deviceId. Empty = the system default. */
  micDevice: `${PREFIX}micDevice`
});

export const KEYBINDINGS = Object.freeze({
  toggle: `${PREFIX}toggleIc`,
  cycle: `${PREFIX}cycleMode`,
  /** Tap to latch the speaker under the pointer, hold to talk, tap again (or at nothing) to stop. */
  speak: `${PREFIX}speak`
});

/** Hooks this feature raises, built in one place so an emitter and a listener cannot drift. */
export const HOOKS = Object.freeze({
  /** The composer's mode or speaker changed on this client. */
  composerChanged: `${SUITE_ID}.rp.composerChanged`,
  /** Who is speaking changed on this client: `{ scene, token } | null`. The stream camera listens. */
  speakingChanged: RP_SPEAKING_HOOK
});

/** Class prefix and the ids of the roots this feature injects. */
export const CSS = Object.freeze({
  prefix: "glrp-",
  bar: "glrp-bar",
  layer: "glrp-layer",
  lane: "glrp-lane",
  speak: "glrp-speak",
  bodyOn: "glrp-on"
});
