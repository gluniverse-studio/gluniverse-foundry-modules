import { Suite } from "../../core/registry.mjs";
import { escapeHTML } from "../../core/util.mjs";
import * as Stage from "../stage/store.mjs";
import { MAX_ON_STAGE } from "../stage/model.mjs";
import { sendNotification } from "../insight/module/socket.mjs";
import { eligible, player, stageView } from "./snapshot.mjs";

const validId = (s) => typeof s === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(s);
const exact = (obj, ...keys) => obj && typeof obj === "object" && !Array.isArray(obj)
  && Object.keys(obj).length === keys.length && keys.every((k) => Object.hasOwn(obj, k));

/** Resolve a fresh document or Suite operation. Never dispatch by property lookup on user input. */
function resolve({ action, args }) {
  switch (action) {
    case "stage.enter":
    case "stage.focus":
    case "stage.exit": {
      if (!exact(args, "castId") || !validId(args.castId)) return;
      const id = args.castId, stage = stageView()?.stage;
      if (!stage?.visible) return;
      if (action === "stage.enter") {
        const cast = Stage.readMember(id), state = Stage.readState();
        if (!cast || state.on.some((m) => m.id === id) || state.on.length >= MAX_ON_STAGE) return;
        return { label: cast.name, id, run: () => Stage.enter(id) };
      }
      const cast = stage.on.find((c) => c.id === id);
      if (!cast) return;
      return { label: cast.name, id, run: () => action === "stage.focus" ? Stage.setFocus(id) : Stage.exit(id) };
    }
    case "comms.speak": {
      if (!exact(args, "callId") || !validId(args.callId)) return;
      const call = stageView()?.comms.calls.find((c) => c.callId === args.callId);
      if (!call) return;
      return { label: call.name, id: call.id, run: () => Stage.speak(call.callId) };
    }
    case "scene.activate": {
      if (!exact(args, "sceneId") || !validId(args.sceneId)) return;
      const scene = game.scenes.get(args.sceneId);
      if (!scene || scene.active || typeof scene.activate !== "function") return;
      return { label: scene.name, id: scene.id, run: () => scene.activate() };
    }
    case "insight.send": {
      if (!exact(args, "userId", "text") || !validId(args.userId) || !Suite.enabled("insight")) return;
      const user = game.users.get(args.userId), text = args.text;
      if (!player(user) || typeof text !== "string" || !text.trim() || text.length > 600
        || /[\x00-\x09\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(text)) return;
      const body = escapeHTML(text).replaceAll("\n", "<br>");
      return { label: user.name, id: user.id, body, run: () => sendNotification({ target: user.id, body }) };
    }
    case "timer.start": {
      if (!exact(args, "seconds") || !Number.isInteger(args.seconds) || args.seconds < 1 || args.seconds > 3600) return;
      const timer = Suite.enabled("timer") && Suite.get("timer").api;
      if (!timer || timer.getState().active) return;
      return { label: String(args.seconds), run: () => timer.start(args.seconds * 1000) };
    }
  }
}

const t = (key) => game.i18n.localize("GLCD." + key);

async function confirm(action, { label, id, body }, prompt) {
  const target = `<strong>${escapeHTML(label)}</strong>${id ? ` (${escapeHTML(id)})` : ""}`;
  return foundry.applications.api.DialogV2.wait({
    window: { title: t("confirm") },
    render: (_event, dialog) => {
      prompt.dialog = dialog;
      if (prompt.cancelled) void dialog.close();
    },
    content: `<p>${t(action)} ${target}</p>${body ? `<blockquote>${body}</blockquote>` : ""}`,
    buttons: [
      { action: "decline", label: t("decline"), default: true, callback: () => false },
      { action: "approve", label: t("approve"), callback: () => true },
    ],
    rejectClose: false,
  });
}

/** One prompt at a time. The session callback becomes false on disconnect or re-pair. */
export function commandHandler() {
  const seen = new Set();
  let busy = null;
  function cancel() {
    const prompt = busy;
    if (!prompt) return;
    busy = null;
    prompt.cancelled = true;
    clearTimeout(prompt.expiry);
    if (prompt.dialog) void prompt.dialog.close();
  }
  const handle = async (cmd, live) => {
    if (busy || !eligible() || !live() || !exact(cmd, "type", "id", "action", "args")
      || cmd.type !== "command" || !validId(cmd.id) || seen.has(cmd.id)) return;
    const prompt = {};
    try {
      const target = resolve(cmd);
      if (!target) return;
      seen.add(cmd.id);
      if (seen.size > 512) seen.delete(seen.values().next().value);
      busy = prompt;
      prompt.expiry = setTimeout(() => { if (busy === prompt) cancel(); }, 60_000);
      const until = Date.now() + 60_000;
      if (await confirm(cmd.action, target, prompt) !== true || busy !== prompt || !eligible() || !live()) return;
      const fresh = resolve(cmd);
      if (Date.now() > until || !fresh || fresh.id !== target.id || fresh.label !== target.label) {
        ui.notifications?.warn(t("stale"));
        return;
      }
      if (await fresh.run() === false) ui.notifications?.warn(t("failed"));
    } catch {
      if (eligible() && live()) ui.notifications?.warn(t("failed"));
    } finally {
      clearTimeout(prompt.expiry);
      if (busy === prompt) busy = null;
    }
  };
  handle.cancel = cancel;
  return handle;
}
