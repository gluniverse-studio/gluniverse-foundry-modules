// Offline only. Exercise the real adapter, Stage store, Insight delivery, and GM role checks.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Suite } from "../scripts/core/registry.mjs";
import { SUITE_ID } from "../scripts/core/const.mjs";
import "../scripts/features/conductor/index.mjs";
import { changes, publicRoll, snapshot } from "../scripts/features/conductor/snapshot.mjs";
import { commandHandler } from "../scripts/features/conductor/commands.mjs";

const feature = Suite.get("conductor");
assert.equal(feature.defaultEnabled, false);
const hooks = new Map(), sockets = [], sends = [], prompts = [], writes = [];
let menu, answer = () => false, hide;
globalThis.Hooks = {
  on: (k, fn) => hooks.set(k, fn),
  callAll: (k, ...args) => hooks.get(k)?.(...args),
};
globalThis.addEventListener = (key, fn) => { if (key === "pagehide") hide = fn; };
globalThis.ui = { notifications: { warn() {}, info() {} } };
globalThis.foundry = { applications: { api: {
  ApplicationV2: class {},
  DialogV2: { wait(options) { prompts.push(options); return answer(options); } },
} } };
globalThis.WebSocket = class {
  readyState = 0;
  frames = [];
  constructor(url) { this.url = url; sockets.push(this); }
  send(s) { this.frames.push(JSON.parse(s)); }
  open() { this.readyState = 1; this.onopen(); }
  close() { this.readyState = 3; this.onclose(); }
  receive(cmd) { this.onmessage({ data: JSON.stringify(cmd) }); }
};

const secret = "PRIVATE-MARKER";
const flags = (values) => (_scope, key) => values[key];
const gm = { id: "gm", isGM: true, active: true };
const stream = { ...gm, id: "stream", name: secret };
const pc = {
  id: "p", name: "แก้ว", isGM: false, active: true, viewedScene: "s",
  character: { name: "ดารา", system: { attributes: { hp: { value: 8, max: 12, note: secret } } } },
  getFlag: flags({ spPacer: { status: "hand", note: secret } }),
};
const users = [gm, stream, pc, { id: "hold", active: true, name: "Two", isGM: false,
  getFlag: flags({ spPacer: { status: "hold", answer: secret } }) }];
users.get = (id) => users.find((u) => u.id === id);
const scene = { id: "s", name: "ตลาด", active: true, getFlag: () => false };
const next = { id: "next", name: "<Castle>", activate: () => writes.push("scene") };
const boss = {
  id: "boss", name: "Dragon", actor: { type: "npc", system: pc.character.system,
    getFlag: flags({ "solo.profile": { gauge: { pips: 5 } }, "solo.applied": [{ phase: "rage", inverse: { note: secret } }] }) },
  getFlag: flags({ "solo.live": { states: { flying: {} }, log: [{ note: secret }] } }),
};
const settings = {
  moduleConfig: {}, "stream.streamUserId": "stream", "sp.spotlight": { marks: { p: 2 } },
  "stage.cast": [{ id: "a", name: "Alice" }, { id: "b", name: secret }, { id: "c", name: "Cat" }],
  "stage.state": { visible: true, on: [{ id: "a" }, { id: "b", masked: true }], focus: "b" },
  "stage.comms": { visible: true, calls: [{ callId: "one", castId: "a" }], speaking: "one" },
  "stage.commsState": { calls: [{ callId: secret }] }, "tension.state": { active: "daily", daily: { n: 2 } },
};
globalThis.game = {
  user: gm, users, scenes: { active: scene, get: (id) => [scene, next].find((s) => s.id === id) },
  combat: { scene, round: 2, combatant: boss, combatants: [boss, { name: secret, hidden: true },
    { name: secret, getFlag: flags({ "init.visibility": "mystery" }) }] },
  pf2e: { settings: { metagame: { results: true } } }, i18n: { localize: (s) => s },
  settings: {
    get: (scope, key) => { assert.equal(scope, SUITE_ID); return settings[key]; },
    set: (_scope, key, val) => { writes.push(key); settings[key] = val; },
    registerMenu: (_scope, key, def) => { menu = def; assert.equal(key, "conductor.pair"); },
  },
  socket: { emit: (...args) => sends.push(args) },
};

const timer = { getState: () => ({ active: true, running: true }), getRemaining: () => 5000, start: (ms) => writes.push(ms) };
const cutscene = { current: { cutsceneId: "run", index: 1, count: 3, name: secret }, audience: ["p", "stream"] };
for (const [id, api] of Object.entries({
  "stream-pacer": null, "clocks-tension": null, "pf2e-solo": null, stage: null, insight: null, timer, cutscene,
  initiative: { breakGauge: () => ({ value: 3, max: 5, log: secret }), guardBroken: () => false },
  theatre: { store: { scene, onAir: { id: "shot", notes: secret } } },
  "clocks-trackers": { TrackerStore: { all: [
    { id: "clock", name: "Storm", visibleToPlayers: true, value: 2, slices: 4, type: "clock" },
    { id: "private", name: secret, visibleToPlayers: false, type: "clock" },
  ] } },
})) Suite.register({ id, api, defaultEnabled: true });

feature.registerSettings();
assert.equal(menu.restricted, true);
feature.onReady();
assert.equal(hooks.size, 0);
settings.moduleConfig.conductor = true;
for (const user of [pc, stream]) {
  game.user = user;
  feature.onReady();
  await new menu.type().render();
  assert.equal(hooks.size + prompts.length + sockets.length, 0);
}
game.user = gm;
feature.onReady();
assert.ok(hooks.size);
assert.equal(sockets.length, 0);
const snap = snapshot(true);
assert.ok(!JSON.stringify(snap).includes(secret));
assert.deepEqual(snap.hands, ["p"]);
assert.equal(snap.spotlight[0].marks, 2);
assert.deepEqual(snap.stage.on, [{ id: "a", name: "Alice" }]);
assert.equal(snap.stage.focus, null);
assert.equal(snap.comms.speaking, "one");
assert.equal(snap.players[0].hp.value, 8);
assert.equal(snap.combat.combatants.length, 1);
assert.deepEqual(snap.combat.combatants[0].solo, { phase: "rage", states: ["flying"], gauge: { value: 3, max: 5 }, broken: false });
assert.equal(snap.timer.remainingMs, 5000);
assert.deepEqual(snap.clocks, [{ id: "clock", name: "Storm", value: 2, max: 4 }]);
assert.equal(snap.tension.value, 2);
assert.deepEqual(snap.theatre.audience, ["p"]);
assert.deepEqual(snap.cutscene.audience, ["p"]);
assert.equal(changes({ ...snap, hands: [] }, snap)[0].kind, "hand");
cutscene.current.preview = true;
settings.moduleConfig.stage = false;
timer.getState = () => { throw Error("unavailable"); };
const partial = snapshot(true);
assert.equal(partial.stage, null);
assert.equal(partial.timer, null);
assert.equal(partial.cutscene, null);
assert.equal(partial.players.length, 2);
settings.moduleConfig.stage = true;
timer.getState = () => ({ active: false });

const roll = { isRoll: true, author: pc, rolls: [{ total: 21 }], content: secret, flags: { pf2e: { context: { outcome: "success" } } } };
assert.equal(publicRoll(roll).text, "ทอยได้ 21 สำเร็จ");
game.pf2e.settings.metagame.results = false;
assert.equal(publicRoll(roll).text, "ทอยได้ 21");
assert.equal(publicRoll({ ...roll, speaker: { scene: "next", token: "hidden" } }), null);
next.tokens = new Map([["hidden", { hidden: true }]]);
assert.equal(publicRoll({ ...roll, speaker: { scene: "next", token: "hidden" } }), null);
for (const extra of [{ blind: true }, { whisper: ["p"] }, { isRoll: false }, { isContentVisible: false }, { rolls: [{ total: 12, options: { secret: true } }] }]) {
  assert.equal(publicRoll({ ...roll, ...extra }), null);
}

const pair = async (rehearsal) => {
  answer = ({ buttons }) => buttons[1].callback(null, { form: { elements: { token: { value: "local-token" }, rehearsal: { checked: rehearsal } } } });
  await new menu.type().render();
  const ws = sockets.at(-1);
  assert.equal(ws.url, "ws://127.0.0.1:39741/foundry");
  ws.open();
  assert.deepEqual(ws.frames[0], { type: "hello", token: "local-token" });
  Hooks.callAll("createChatMessage", roll);
  assert.equal(ws.frames.length, 1);
  ws.receive({ type: "paired" });
  assert.equal(ws.frames[1].type, "snapshot");
  assert.equal(ws.frames[1].data.rehearsal, rehearsal);
  return ws;
};
let n = 0;
const make = (action, args) => ({ type: "command", action, args, id: String(++n) });
const activate = () => make("scene.activate", { sceneId: "next" });
const dry = await pair(true);
const initial = prompts.length;
dry.receive(activate());
assert.equal(prompts.length, initial);
const live = await pair(false);
assert.equal(dry.readyState, 3);
answer = ({ buttons }) => buttons[0].callback() ?? "cancel";
await new menu.type().render();
assert.equal(live.readyState, 1);
const handle = commandHandler(), yes = () => true;
const count = prompts.length;
for (const cmd of [
  make("eval", {}), make("constructor", {}), make("stage.exit", { castId: "b" }),
  make("scene.activate", { sceneId: "missing" }), make("timer.start", { seconds: 3601 }),
  make("comms.speak", { callId: "missing" }), make("stage.enter", { castId: "a" }),
  make("insight.send", { userId: "stream", text: "test" }), make("insight.send", { userId: "p", text: "ok", extra: true }),
  { ...activate(), rehearsal: true },
]) await handle(cmd, yes);
assert.equal(prompts.length, count);
answer = ({ buttons, content }) => {
  assert.ok(content.includes("&lt;Castle&gt;"));
  assert.equal(buttons[0].default, true);
  return buttons[0].callback();
};
await handle(activate(), yes);
answer = () => { pc.active = false; return true; };
await handle(make("insight.send", { userId: "p", text: "later" }), yes);
assert.equal(sends.length, 0);
pc.active = true;
answer = () => { next.name = "Changed"; return true; };
await handle(activate(), yes);
assert.equal(writes.length, 0);
answer = ({ buttons }) => buttons[1].callback();
const approved = activate();
await handle(approved, yes);
await handle(approved, yes);
await handle(make("stage.focus", { castId: "a" }), yes);
await handle(make("comms.speak", { callId: "one" }), yes);
await handle(make("stage.enter", { castId: "c" }), yes);
await handle(make("stage.exit", { castId: "c" }), yes);
await handle(make("timer.start", { seconds: 20 }), yes);
assert.deepEqual(writes, ["scene", "stage.state", "stage.comms", "stage.state", "stage.state", 20000]);
await handle(make("insight.send", { userId: "p", text: "<test> " + secret }), yes);
assert.equal(sends[0][1].body, "&lt;test&gt; " + secret);
assert.deepEqual(sends[0][2], { recipients: ["p"] });
assert.equal(live.frames.at(-1).kind, "insight");
assert.deepEqual(live.frames.at(-1).who, ["p"]);
assert.equal(live.frames.at(-1).private, true);
Hooks.callAll("createChatMessage", roll);
assert.equal(live.frames.at(-1).kind, "roll");
const frames = JSON.stringify(live.frames.slice(1));
assert.ok(!frames.includes(secret) && !frames.includes("local-token"));
let approve, closed = false;
answer = (options) => new Promise((resolve) => {
  options.render(null, { close() { closed = true; } });
  approve = resolve;
});
live.receive(activate());
settings["stream.streamUserId"] = "gm";
Hooks.callAll("updateSetting");
assert.equal(live.readyState, 3);
assert.ok(closed);
approve(true);
await new Promise((resolve) => setImmediate(resolve));
assert.equal(writes.length, 6);
settings["stream.streamUserId"] = "stream";
const interrupted = await pair(false);
const timeout = globalThis.setTimeout;
let retry;
globalThis.setTimeout = (fn, ms) => { assert.equal(ms, 1000); retry = fn; };
try { interrupted.close(); } finally { globalThis.setTimeout = timeout; }
retry();
const reconnected = sockets.at(-1);
assert.notEqual(reconnected, interrupted);
reconnected.open();
assert.equal(reconnected.frames.length, 1);
reconnected.receive({ type: "paired" });
assert.deepEqual(reconnected.frames.map((f) => f.type), ["hello", "snapshot"]);
interrupted.receive(activate());
assert.equal(writes.length, 6);
reconnected.onmessage({ data: "not JSON" });
reconnected.onmessage({ data: "x".repeat(4097) });
settings.moduleConfig.conductor = false;
Hooks.callAll("updateSetting");
assert.equal(reconnected.readyState, 3);
hide();
const lang = JSON.parse(readFileSync(new URL("../lang/en.json", import.meta.url)));
for (const prompt of prompts) assert.ok(lang[prompt.window.title]);
console.log("conductor-check: offline lifecycle, projections, privacy, role changes, handshake and approvals passed");
