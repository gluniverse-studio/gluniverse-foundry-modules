import { commandHandler } from "./commands.mjs";
import { changes, eligible, insightSent, publicRoll, snapshot } from "./snapshot.mjs";
import { onStageSetting } from "../stage/settings.mjs";
import { HOOK_RUN } from "../cutscene/constants.mjs";

const URL = "ws://127.0.0.1:39741/foundry";
const t = (key) => game.i18n.localize("GLCD." + key);

/** Private to one paired GM tab. There is no world, user flag or browser storage for credentials. */
export function createBridge() {
  const gm = game.user.id;
  const allowed = () => eligible() && game.user.id === gm;
  const command = commandHandler();
  let socket = null, token = "", rehearsal = true, delay = 1000;
  let paired = false;
  let retry, pending, interval, stable, previous, last, lastSent = 0, warned = false;

  function disconnect() {
    paired = false;
    command.cancel();
    clearTimeout(retry);
    clearTimeout(stable);
    clearTimeout(pending);
    clearInterval(interval);
    retry = pending = interval = null;
    previous = last = null;
    token = "";
    rehearsal = true;
    const old = socket;
    socket = null;
    old?.close();
  }

  function open() {
    if (!allowed()) { disconnect(); return false; }
    return paired && socket?.readyState === 1;
  }

  function write(json) {
    if (!open()) return false;
    try {
      if (socket.bufferedAmount > 256 * 1024) { socket.close(); return false; }
      socket.send(json);
      return true;
    } catch {
      socket?.close();
      return false;
    }
  }

  function event(data) {
    if (data) write(JSON.stringify({ type: "event", ...data }));
  }

  function refresh() {
    if (!open()) return;
    try {
      const data = snapshot(rehearsal);
      const frame = JSON.stringify({ type: "snapshot", data });
      // The desktop discards snapshots while paused. Re-announce a quiet table on resume.
      if (frame === last && Date.now() - lastSent < 10_000) return;
      if (!write(frame)) return;
      lastSent = Date.now();
      for (const change of changes(previous, data)) event(change);
      previous = data;
      last = frame;
    } catch {
      // Never log a document or the handshake. Try again on the next heartbeat.
    }
  }

  function schedule() {
    if (!token || !open() || pending) return;
    pending = setTimeout(() => { pending = null; refresh(); }, 120);
  }

  function reconnect() {
    if (!token || !allowed()) return disconnect();
    if (!warned) ui.notifications?.warn(t("retry"));
    warned = true;
    retry = setTimeout(connect, delay);
    delay = Math.min(30_000, delay * 2);
  }

  function connect() {
    if (!token || !allowed()) return disconnect();
    let ws;
    try { ws = new WebSocket(URL); } catch { return reconnect(); }
    socket = ws;
    ws.onopen = () => {
      if (ws !== socket || !allowed()) return ws.close();
      ws.send(JSON.stringify({ type: "hello", token }));
      stable = setTimeout(() => { if (socket === ws && !paired) ws.close(); }, 4000);
    };
    ws.onclose = () => {
      if (ws !== socket) return;
      clearTimeout(stable);
      socket = null;
      paired = false;
      command.cancel();
      reconnect();
    };
    ws.onmessage = ({ data }) => {
      if (ws !== socket || !allowed() || typeof data !== "string" || data.length > 4096) return;
      let cmd;
      try { cmd = JSON.parse(data); } catch { return; }
      if (!paired) {
        if (cmd?.type !== "paired") return;
        paired = true;
        clearTimeout(stable);
        delay = 1000;
        warned = false;
        last = previous = null;
        refresh();
        ui.notifications?.info(t("connected"));
        return;
      }
      if (rehearsal || !open()) return;
      void command(cmd, () => ws === socket && open() && !rehearsal);
    };
  }

  async function pair() {
    if (!allowed()) return;
    const result = await foundry.applications.api.DialogV2.wait({
      window: { title: t("pair") },
      content: `<p>${t("hint")}</p>
        <label>${t("token")}<input type="password" name="token" autocomplete="off" maxlength="512"></label>
        <label><input type="checkbox" name="rehearsal" checked> ${t("rehearsal")}</label>`,
      buttons: [
        { action: "cancel", label: game.i18n.localize("Cancel"), default: true, callback: () => false },
        { action: "save", label: t("save"), callback: (_e, button) => {
          const fields = button.form.elements;
          return { token: fields.token.value.trim(), rehearsal: fields.rehearsal.checked };
        } },
      ],
      rejectClose: false,
    });
    if (!result || !allowed()) return;
    disconnect();
    token = result.token;
    if (!token) return ui.notifications?.info(t("disconnected"));
    rehearsal = result.rehearsal !== false;
    delay = 1000;
    warned = false;
    interval = setInterval(refresh, 2000);
    connect();
  }

  function listen() {
    // Do not inspect chat or user documents until paired.
    for (const hook of ["updateSetting", "updateUser", "userConnected", "updateScene", "canvasReady",
      "createCombat", "updateCombat", "deleteCombat", "createCombatant", "updateCombatant", "deleteCombatant",
      "updateActor", "updateToken", "updateWorldTime", "gluniverse.theatre.changed", HOOK_RUN]) {
      Hooks.on(hook, schedule);
    }
    onStageSetting(schedule);
    Hooks.on("createChatMessage", (message) => {
      if (token && open()) event(publicRoll(message));
    });
    Hooks.on("gluniverse.insight.sent", (id, targets) => {
      if (token && open()) event(insightSent(id, targets));
    });
    globalThis.addEventListener("pagehide", disconnect);
  }

  return { listen, pair };
}
