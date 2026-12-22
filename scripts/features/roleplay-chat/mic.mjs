/**
 * Roleplay Chat — the GM's microphone, as a level.
 *
 * Only a number leaves this module: how loud the GM is, 0 to 1, read ten times a second. No audio is
 * kept, recorded or sent. The mic is open for as long as the client setting **Mic reactive** is on
 * (`rp.mic`), so the first syllable after a marker goes up is not lost to a warm-up, and the browser's
 * own mic light says plainly when it is listening. It never starts or stops a marker: it cannot tell a
 * line in character from narration, so it only animates the one the GM chose.
 *
 * Browsers open a microphone only in a secure context (https, or localhost). Anywhere else, or when
 * the GM refuses, it says why once and the marker simply stays still.
 */

import { SPEAKING, levelFromRms, smoothLevel } from "./model.mjs";
import { micDevice, micGate } from "./settings.mjs";

let stream = null;
let context = null;
let analyser = null;
let buffer = null;
let timer = 0;
let level = 0;
let opening = null;
/** Bumped by every close: an open request holding an older number is void when it resolves. */
let generation = 0;
let warned = false;
const listeners = new Set();
const stateListeners = new Set();

/** Hear every level reading while the mic is open. Returns the unsubscribe. */
export function onLevel(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * Hear the mic start or stop listening on its own: the browser waking its audio, or the device
 * unplugged or its permission revoked mid-scene. Returns the unsubscribe.
 */
export function onMicState(fn) {
  stateListeners.add(fn);
  return () => stateListeners.delete(fn);
}

export const micLevel = () => level;
/** Whether the mic is really listening: open, its track live, and its audio running (not suspended). */
export const micOpen = () =>
  Boolean(stream && context?.state === "running" && stream.getAudioTracks?.().some((t) => t.readyState === "live"));

/**
 * Open the mic if it is not open. Resolves true when it is listening.
 *
 * The browser may sit on its permission prompt for as long as the GM likes, and the GM may switch the
 * mic off (or pick another device) meanwhile. Each request is numbered: one that `closeMic` has
 * superseded by the time the browser answers stops the tracks it was handed and installs nothing, so
 * a mic switched off can never come on behind the GM's back.
 */
export async function openMic() {
  if (stream) return true;
  if (opening) return opening;
  const ticket = ++generation;
  opening = (async () => {
    if (!globalThis.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      warnOnce("GLRP.mic.insecure");
      return false;
    }
    const device = micDevice();
    let got = null;
    try {
      got = await navigator.mediaDevices.getUserMedia({
        audio: {
          ...(device ? { deviceId: { exact: device } } : {}),
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: false
        }
      });
    } catch (error) {
      if (ticket !== generation) return false;
      console.warn("GLUniverse Suite | Roleplay Chat: the microphone did not open", error);
      warnOnce(error?.name === "NotAllowedError" ? "GLRP.mic.denied" : "GLRP.mic.failed");
      return false;
    }
    if (ticket !== generation) {
      stopTracks(got);
      return false;
    }
    let ctx = null;
    try {
      const Ctx = globalThis.AudioContext ?? globalThis.webkitAudioContext;
      ctx = new Ctx();
      const node = ctx.createAnalyser();
      node.fftSize = 1024;
      ctx.createMediaStreamSource(got).connect(node);
      stream = got;
      context = ctx;
      analyser = node;
      buffer = new Float32Array(node.fftSize);
      timer = setInterval(read, SPEAKING.levelMs);
      ctx.onstatechange = () => { if (context === ctx) emitState(); };
      // An unplugged or revoked device ends its track: let everything go, and say so.
      for (const track of got.getAudioTracks?.() ?? []) {
        track.addEventListener?.("ended", () => {
          if (stream !== got) return;
          closeMic();
          emitState();
        });
      }
      emitState();
      return true;
    } catch (error) {
      console.warn("GLUniverse Suite | Roleplay Chat: the microphone could not be read", error);
      stopTracks(got);
      ctx?.close?.().catch(() => {});
      warnOnce("GLRP.mic.failed");
      return false;
    }
  })();
  try {
    return await opening;
  } finally {
    if (ticket === generation) opening = null;
  }
}

/** Close the mic and let the browser's indicator go out. A request still waiting on the browser is void. */
export function closeMic() {
  generation += 1;
  opening = null;
  clearInterval(timer);
  timer = 0;
  stopTracks(stream);
  context?.close?.().catch(() => {});
  stream = context = analyser = buffer = null;
  level = 0;
  emit();
}

function stopTracks(media) {
  for (const track of media?.getTracks?.() ?? []) track.stop();
}

/**
 * An AudioContext made before any click in the window starts suspended. The speak key is a gesture,
 * so the controller wakes it here on every press.
 */
export function wakeMic() {
  if (context?.state === "suspended") context.resume().catch(() => {});
}

/** The devices to offer in the Control Room. Labels are empty until the mic has been allowed once. */
export async function micDevices() {
  try {
    const all = await navigator.mediaDevices?.enumerateDevices?.();
    return (all ?? []).filter((d) => d.kind === "audioinput" && d.deviceId && d.deviceId !== "default" && d.deviceId !== "communications");
  } catch {
    return [];
  }
}

function read() {
  if (!analyser || !buffer) return;
  analyser.getFloatTimeDomainData(buffer);
  let sum = 0;
  for (let i = 0; i < buffer.length; i++) sum += buffer[i] * buffer[i];
  level = smoothLevel(level, levelFromRms(Math.sqrt(sum / buffer.length), micGate()));
  emit();
}

function emitState() {
  for (const fn of stateListeners) {
    try {
      fn(micOpen());
    } catch (error) {
      console.error("GLUniverse Suite | Roleplay Chat: a mic state listener threw", error);
    }
  }
}

function emit() {
  for (const fn of listeners) {
    try {
      fn(level);
    } catch (error) {
      console.error("GLUniverse Suite | Roleplay Chat: a mic level listener threw", error);
    }
  }
}

function warnOnce(key) {
  if (warned) return;
  warned = true;
  ui.notifications?.warn?.(game.i18n.localize(key));
}
