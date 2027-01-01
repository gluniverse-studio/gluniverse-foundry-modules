/** Emotes: names and times. Pure. */
import { SUITE_ID } from "../../core/const.mjs";

export const FEATURE_ID = "emotes";
export const PREFIX = "em.";
export const SETTINGS = Object.freeze({
  /** client · emotes at people, on this screen. */
  show: `${PREFIX}show`,
  /** world · and on the stream login's. */
  stream: `${PREFIX}stream`,
  /** world · the GM wants quiet: nobody shows any. Set in the picker. */
  rest: `${PREFIX}rest`,
  /** client · the ten used last, each in its own place. */
  recent: `${PREFIX}recent`,
});
export const KEY = `${PREFIX}open`;
export const TOOL = "gls-emotes";
/** The picker asks to be drawn again. */
export const HOOK = `${SUITE_ID}.emotes.changed`;

export const TIMES = Object.freeze({
  /** How long one stays at somebody. To be read, so no motion tier changes it. */
  shown: 2600,
  /** One a second of each person; over the network two of those may come a little closer together. */
  apart: 1000, apartHeard: 900,
  /** An emote this soon after a line answers it. */
  answers: 6000,
});
/** At a token, and beside a face at the foot of the screen, in px. */
export const SIZE = Object.freeze({ token: 54, hero: 72, foot: 44 });
