/**
 * Roleplay Chat — suite adapter.
 *
 * Speak, act and think as a character from the chat box. A switch above the box picks out of character
 * or in character, and in character, Say, Do or Think; the speaker is a chip beside it. Every client
 * draws the line over the speaker's token (or in a caption lane when there is no token it can see),
 * the chat log sets each line in its voice, and the stream shows it as a card of its own kind.
 *
 * Any system. It does not require `stream`: the stream reads the line's `rp.mode` flag through
 * `core/rp-mode.mjs` and this feature only contributes one switch to the stream's Control Room.
 *
 * The GM can also mark the token they are voicing as speaking (`speaking.mjs`): a ring on it for every
 * client, driven by the GM's mic when they allow it.
 *
 * Nothing runs at import: every hook, element and command is wired in `onInit` / `onReady`, so a
 * disabled feature leaves Foundry's chat exactly as it was.
 */

import { Suite } from "../../core/registry.mjs";
import { SUITE_ID } from "../../core/const.mjs";
import { onSocketConnection } from "../../core/socket.mjs";
import { registerPanelSection } from "../stream/extensions.mjs";
import { CSS, FEATURE_ID, PREFIX, SETTINGS } from "./constants.mjs";
import { registerKeybindings, registerSettings } from "./settings.mjs";
import { cycle, mountComposer, refreshTyping, render, scheduleRender, toggle } from "./composer.mjs";
import { onChatMessage, registerThinkCommand } from "./send.mjs";
import { restyleMessage } from "./log.mjs";
import { overlay } from "./overlay.mjs";
import { listenSocket } from "./socket.mjs";
import {
  askWhoIsSpeaking,
  onCanvasReady,
  onConnection,
  onRenderTokenHUD,
  onTokenChange,
  onUserChange,
  onUserConnected,
  onSpeakingCameraSetting,
  onSpeakingSetting,
  refresh as refreshSpeaking,
  speakKeyDown,
  speakingToken,
  syncMic,
  watchSpeaking
} from "./speaking.mjs";
import { setSpeakingHandlers } from "./settings.mjs";
import { currentSpeaker } from "./speaker.mjs";
import { claimChange, renderSection } from "./panel.mjs";
import * as Model from "./model.mjs";

/**
 * World settings that change who may read the speaker's name: PF2e's "tokens set name visibility"
 * switch, and which login is the stream's (its screen reads names as a player would).
 */
const NAME_SETTINGS = new Set(["pf2e.metagame_tokenSetsNameVisibility", `${SUITE_ID}.stream.streamUserId`]);

Suite.register({
  id: FEATURE_ID,
  title: "GLS.feature.roleplay-chat.title",
  hint: "GLS.feature.roleplay-chat.hint",
  icon: "fa-solid fa-masks-theater",
  settingPrefix: PREFIX,
  requires: [],
  // The composer and send path speak v14's chat API (`core.messageMode`, `renderChatInput`).
  minimumGeneration: 14,
  core: false,
  defaultEnabled: false,

  registerSettings() { registerSettings(); },

  onInit() {
    registerKeybindings({ onToggle: toggle, onCycle: cycle, onSpeakDown: speakKeyDown });
    registerThinkCommand();
    Hooks.on("chatMessage", onChatMessage);
    Hooks.on("renderChatMessageHTML", restyleMessage);
    Hooks.on("renderChatInput", (_app, elements) => mountComposer(elements?.["#chat-message"]));
  },

  onReady() {
    document.body.classList.add(CSS.bodyOn);
    // Foundry's own "In character" message mode is this feature's switch now, and its button is hidden.
    // A client left on it would see no mode button pressed, so it is put back on Public, which is what
    // a typed line is posted as anyway (`visibilityMode`).
    if (game.settings.get("core", "messageMode") === "ic") game.settings.set("core", "messageMode", "public");

    mountComposer(document.getElementById("chat-message"));
    for (const hook of ["controlToken", "canvasReady", "createToken", "deleteToken", "createActor", "deleteActor"]) {
      Hooks.on(hook, scheduleRender);
    }
    Hooks.on("updateToken", (doc, change) => { if ("name" in change || "hidden" in change) scheduleRender(); });
    Hooks.on("updateActor", (doc, change) => { if ("ownership" in change || "name" in change || "img" in change) scheduleRender(); });
    Hooks.on("updateUser", (user, change) => { if (user.id === game.user.id && "character" in change) scheduleRender(); });
    // Foundry's message mode is a client setting, announced here rather than on updateSetting. A line
    // switched to a whisper mid-sentence takes its "…" down now, not at the next keystroke.
    Hooks.on("clientSettingChanged", (key) => { if (key === "core.messageMode") refreshTyping(); });

    Hooks.on("createChatMessage", (message) => overlay.show(message));
    Hooks.on("deleteChatMessage", (message) => overlay.forget(message.id));
    Hooks.on("canvasTearDown", () => overlay.clearTokens());
    listenSocket();

    // Who the GM is voicing: the ring, the lane plate, the mic, and everything that ends it.
    Hooks.on("canvasReady", onCanvasReady);
    Hooks.on("deleteToken", (doc) => onTokenChange(doc, null, true));
    Hooks.on("updateToken", (doc, change) => onTokenChange(doc, change));
    Hooks.on("userConnected", onUserConnected);
    Hooks.on("renderTokenHUD", onRenderTokenHUD);
    Hooks.on("clientSettingChanged", (key) => { if (key === `${SUITE_ID}.${SETTINGS.overlays}`) refreshSpeaking(); });
    // Who may read the speaker's name: a player owner gained or lost (an actor's ownership, or a
    // user's role), PF2e's name switch, or a new stream login.
    Hooks.on("updateActor", (_actor, change) => { if (change?.ownership !== undefined) refreshSpeaking(); });
    Hooks.on("updateUser", (user, change) => { if (change?.role !== undefined) onUserChange(user); });
    Hooks.on("deleteUser", (user) => onUserChange(user));
    const nameSetting = (setting) => { if (NAME_SETTINGS.has(setting?.key)) refreshSpeaking(); };
    Hooks.on("updateSetting", nameSetting);
    Hooks.on("createSetting", nameSetting);
    setSpeakingHandlers({ speaking: onSpeakingSetting, camera: onSpeakingCameraSetting, mic: syncMic });
    onSocketConnection(onConnection);
    syncMic();
    askWhoIsSpeaking();
    watchSpeaking();

    registerPanelSection({ id: FEATURE_ID, order: 30, render: renderSection, change: claimChange, gmOnly: true });
    render();
  },

  // `speaker`: who this client posts as (speaker.mjs). Emotes are shown by the same one.
  api: { model: Model, speakingToken, speaker: currentSpeaker }
});
