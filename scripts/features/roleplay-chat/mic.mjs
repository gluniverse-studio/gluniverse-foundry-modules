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
let warned = false;
const listeners = new Set();

/** Hear every level reading while the mic is open. Returns the unsubscribe. */
export function onLevel(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const micLevel = () => level;
export const micOpen = () => Boolean(stream);

/** Open the mic (again, on another device) if it is not open. Resolves true when it is listening. */
export async function openMic() {
  if (stream) return true;
  if (opening) return opening;
  opening = (async () => {
    if (!globalThis.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      warnOnce("GLRP.mic.insecure");
      return false;
    }
    const device = micDevice();
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          ...(device ? { deviceId: { exact: device } } : {}),
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: false
        }
      });
    } catch (error) {
      console.warn("GLUniverse Suite | Roleplay Chat: the microphone did not open", error);
      warnOnce(error?.name === "NotAllowedError" ? "GLRP.mic.denied" : "GLRP.mic.failed");
      stream = null;
      return false;
    }
    const Ctx = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    context = new Ctx();
    analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    buffer = new Float32Array(analyser.fftSize);
    context.createMediaStreamSource(stream).connect(analyser);
    timer = setInterval(read, SPEAKING.levelMs);
    return true;
  })();
  try {
    return await opening;
  } finally {
    opening = null;
  }
}

/** Close the mic and let the browser's indicator go out. */
export function closeMic() {
  clearInterval(timer);
  timer = 0;
  for (const track of stream?.getTracks?.() ?? []) track.stop();
  context?.close?.().catch(() => {});
  stream = context = analyser = buffer = null;
  level = 0;
  emit();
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
