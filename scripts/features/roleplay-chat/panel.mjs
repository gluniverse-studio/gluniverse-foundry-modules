/**
 * Roleplay Chat — its section of the stream Control Room.
 *
 * **Bubbles on the stream**: whether the stream login draws bubbles and captions too. Off by default,
 * because a line that reaches the stream already arrives as a card in the stream's chat overlay, and
 * drawing it twice says it twice.
 *
 * **Speaking**: whether the stream camera widens to take in the token the GM is voicing, and this GM's
 * own mic: on or off, and which device. The mic is a client setting, the camera a world one. Both world
 * settings have no delegated write path, so the section declares `gmOnly` and a trusted director sees
 * it disabled rather than live controls that discard every edit.
 *
 * Every setting here is also reachable from the Control Center (the device only from here), so a table
 * that runs Roleplay Chat without the stream feature still has them.
 */

import { featurePath } from "../../core/const.mjs";
import { FEATURE_ID, SETTINGS } from "./constants.mjs";
import { micDevices } from "./mic.mjs";
import {
  micDevice,
  micOn,
  setMic,
  setMicDevice,
  setSpeakingCamera,
  setStreamBubbles,
  speakingCameraOn,
  streamBubblesOn
} from "./settings.mjs";

export async function renderSection() {
  const chosen = micDevice();
  const devices = (await micDevices()).map((d, i) => ({
    id: d.deviceId,
    label: d.label || game.i18n.format("GLRP.panel.micUnnamed", { n: i + 1 }),
    selected: d.deviceId === chosen
  }));
  return foundry.applications.handlebars.renderTemplate(featurePath(FEATURE_ID, "templates/section.hbs"), {
    name: SETTINGS.streamBubbles,
    streamBubbles: streamBubblesOn(),
    cameraName: SETTINGS.speakingCamera,
    speakingCamera: speakingCameraOn(),
    micName: SETTINGS.mic,
    mic: micOn(),
    deviceName: SETTINGS.micDevice,
    devices,
    defaultDevice: !chosen || !devices.some((d) => d.selected),
    canEdit: Boolean(game.user?.isGM)
  });
}

export async function claimChange(name, value) {
  switch (name) {
    case SETTINGS.streamBubbles:
      await setStreamBubbles(Boolean(value));
      return true;
    case SETTINGS.speakingCamera:
      await setSpeakingCamera(Boolean(value));
      return true;
    case SETTINGS.mic:
      await setMic(Boolean(value));
      return true;
    case SETTINGS.micDevice:
      await setMicDevice(String(value ?? ""));
      return true;
    default:
      return false;
  }
}
