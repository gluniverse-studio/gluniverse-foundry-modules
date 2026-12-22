/**
 * Roleplay Chat — its one socket handler.
 *
 * The suite keeps one handler per feature id (`core/socket.mjs`): a second `onSocket` for this feature
 * would silently replace the first. The typing pill and the speaking marker therefore share this
 * router, each message validated by the half that owns its kind before either reads it.
 */

import { onSocket } from "../../core/socket.mjs";
import { FEATURE_ID } from "./constants.mjs";
import { KIND as TYPING, onTyping, validTyping } from "./typing.mjs";
import { SPEAK_KINDS, validSpeak } from "./model.mjs";
import { onSpeakMessage } from "./speaking.mjs";

export function listenSocket() {
  onSocket(FEATURE_ID, (payload, _claimed, meta) => {
    if (payload.t === TYPING) return onTyping(payload, meta);
    if (SPEAK_KINDS.includes(payload.t)) return onSpeakMessage(payload, meta);
  }, {
    validate: (p) => (p?.t === TYPING ? validTyping(p) : validSpeak(p))
  });
}
