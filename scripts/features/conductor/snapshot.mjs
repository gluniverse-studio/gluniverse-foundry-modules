import { SUITE_ID } from "../../core/const.mjs";
import { isStreamLogin, seesTruth } from "../../core/gm-authority.mjs";
import { Suite } from "../../core/registry.mjs";
import * as Stage from "../stage/store.mjs";
import { appliedOf, isSolo, liveOf } from "../pf2e-solo/store.mjs";
import { readState, sceneHidden } from "../clocks-tracker/tension/store.mjs";
import { seated } from "../clocks-tracker/tension/model.mjs";

/**
 * @typedef {{id:string, name:string}} Person
 * @typedef {{value:number, max:number}} HP
 * @typedef {{phase:string|null, states:string[], gauge:HP|null, broken:boolean}} Solo
 * @typedef {Person & {hp:HP|null, defeated:boolean, solo:Solo|null}} Combatant
 * @typedef {{kind:"roll"|"spotlight-roll"|"insight"|"scene"|"hand"|"spotlight"|"combat"|"timer", text:string, who?:string[], private?:boolean}} SessionEvent
 * @typedef {object} Snapshot
 * @property {1} version
 * @property {boolean} rehearsal
 * @property {Person|null} scene
 * @property {(Person & {character:string|null, hp:HP|null})[]} players
 * @property {{visible:boolean, shot:string, focus:string|null, on:Person[]}|null} stage
 * @property {{visible:boolean, speaking:string|null, calls:(Person & {callId:string})[]}|null} comms
 * @property {{round:number, current:string|null, combatants:Combatant[]}|null} combat
 * @property {string[]} hands
 * @property {{id:string, marks:number}[]} spotlight
 * @property {{remainingMs:number, running:boolean}|null} timer
 * @property {(Person & HP)[]} clocks
 * @property {{clock:"hourly"|"daily", value:number, max:6}|null} tension
 * @property {{shot:string|null, limbo:boolean, audience:string[]}|null} theatre
 * @property {{id:string, index:number, count:number, audience:string[]}|null} cutscene
 */

// A missing optional integration must not stop the rest of the feed.
function read(fn, fallback = null) {
  try { return fn() ?? fallback; } catch { return fallback; }
}

export function eligible() {
  return read(() => !!game.user?.id && seesTruth() && Suite.enabled("conductor")
    && typeof game.settings.get(SUITE_ID, "stream.streamUserId") === "string", false);
}

export const player = (u) => !!u?.id && u.active === true && !u.isGM && !isStreamLogin(u);
const api = (id) => Suite.enabled(id) ? Suite.get(id)?.api : null;
const name = (s) => typeof s === "string" ? s.trim().slice(0, 120) : "";
const number = (n) => Number.isFinite(n) ? n : 0;
/** @returns {Person} */
const person = (doc) => ({ id: doc.id, name: name(doc.name) });
/** @returns {HP|null} */
const hp = (v) => Number.isFinite(v?.value) && Number.isFinite(v.max) ? { value: v.value, max: v.max } : null;
const health = (actor) => hp(actor?.system?.attributes?.hp);

export function stageView() {
  if (!Suite.enabled("stage")) return null;
  const cast = new Map(Stage.readCast().map((m) => [m.id, person(m)]));
  const state = Stage.readState(), comms = Stage.readComms();
  const on = state.visible ? state.on.filter((m) => !m.masked).map((m) => cast.get(m.id)).filter(Boolean) : [];
  const calls = comms.visible ? comms.calls.filter((c) => cast.has(c.castId))
    .map((c) => ({ ...cast.get(c.castId), callId: c.callId })) : [];
  return {
    stage: {
      visible: state.visible, shot: state.visible ? state.shot : "wide", on,
      focus: on.some((m) => m.id === state.focus) ? state.focus : null,
    },
    comms: { visible: comms.visible, calls, speaking: comms.visible ? comms.speaking : null },
  };
}

function boss(c) {
  if (!Suite.enabled("pf2e-solo") || !isSolo(c.actor)) return null;
  const rail = api("initiative");
  return {
    phase: appliedOf(c.actor).at(-1)?.phase ?? null,
    states: Object.keys(liveOf(c).states).slice(0, 32),
    gauge: hp(rail?.breakGauge?.(c)),
    broken: rail?.guardBroken?.(c) === true,
  };
}

function combatView(scene) {
  const combat = game.combat;
  if (!combat || (combat.scene && combat.scene.id !== scene?.id)) return null;
  const combatants = [...combat.combatants].filter((c) => !c.hidden && !c.token?.hidden
    && !["hidden", "mystery"].includes(c.getFlag?.(SUITE_ID, "init.visibility")))
    .slice(0, 64).map((c) => ({
      ...person(c), hp: health(c.actor), defeated: !!c.defeated, solo: read(() => boss(c)),
    }));
  const current = combatants.find((c) => c.id === combat.combatant?.id)?.id ?? null;
  return { round: number(combat.round), current, combatants };
}

function timerView() {
  const timer = api("timer"), state = timer?.getState();
  if (!state?.active) return null;
  return { remainingMs: number(timer.getRemaining()), running: !!state.running && !state.worldPaused && !state.expired };
}

function clocks() {
  return api("clocks-trackers")?.TrackerStore.all.filter((c) => c.type === "clock" && c.visibleToPlayers === true)
    .slice(0, 64).map((c) => ({ ...person(c), value: number(c.value), max: number(c.slices) }));
}

function tension(scene) {
  if (!scene || !Suite.enabled("clocks-tension") || sceneHidden(scene)) return null;
  const state = readState();
  return { clock: state.active, value: seated(state), max: 6 };
}

function theatre(scene, users) {
  const store = api("theatre")?.store;
  if (!store || !scene || store.scene.id !== scene.id) return null;
  return {
    shot: name(store.onAir?.id) || null, limbo: !!store.inLimbo,
    audience: users.filter((u) => u.viewedScene === scene.id).map((u) => u.id),
  };
}

function cutscene(users) {
  const run = api("cutscene"), c = run?.current;
  if (!c || c.preview || c.ended) return null;
  const recipients = new Set(run.audience);
  return {
    id: name(c.cutsceneId), index: number(c.index), count: number(c.count),
    audience: users.filter((u) => recipients.has(u.id)).map((u) => u.id),
  };
}

/** Only project specific fields. Never spread a document, flag, message or API response.
 * @param {boolean} rehearsal
 * @returns {Snapshot}
 */
export function snapshot(rehearsal) {
  const scene = game.scenes?.active;
  const users = read(() => game.users.filter(player).slice(0, 64), []);
  const stage = read(stageView);
  const pacer = Suite.enabled("stream-pacer");
  const marks = pacer ? read(() => game.settings.get(SUITE_ID, "sp.spotlight").marks, {}) : {};
  return {
    version: 1, rehearsal, scene: scene ? person(scene) : null,
    players: users.map((u) => ({
      ...person(u), character: name(u.character?.name) || null, hp: read(() => health(u.character)),
    })),
    stage: stage?.stage ?? null, comms: stage?.comms ?? null,
    combat: read(() => combatView(scene)),
    hands: pacer ? users.filter((u) => read(() => u.getFlag(SUITE_ID, "spPacer")?.status) === "hand").map((u) => u.id) : [],
    spotlight: pacer ? users.map((u) => ({ id: u.id, marks: Math.max(0, Math.trunc(number(marks[u.id]))) })) : [],
    timer: read(timerView), clocks: read(clocks, []), tension: read(() => tension(scene)),
    theatre: read(() => theatre(scene, users)), cutscene: read(() => cutscene(users)),
  };
}

const outcomes = { criticalFailure: "ล้มเหลวขั้นวิกฤต", failure: "ล้มเหลว", success: "สำเร็จ", criticalSuccess: "สำเร็จขั้นวิกฤต" };

/** @returns {SessionEvent|null} */
export function publicRoll(message) {
  if (message?.blind || message?.whisper?.length || message?.isContentVisible === false || !message?.isRoll) return null;
  const speaker = message.speaker;
  if (speaker?.token) {
    const token = game.scenes.get(speaker.scene)?.tokens?.get(speaker.token);
    if (!token || token.hidden) return null;
  }
  const context = message.flags?.pf2e?.context;
  if (context?.secret || context?.options?.includes?.("secret") || message.token?.hidden) return null;
  if (!Array.isArray(message.rolls) || message.rolls.some((r) => r?.options?.secret)) return null;
  const totals = message.rolls.map((r) => r?.total).filter(Number.isFinite).slice(0, 8);
  if (!totals?.length) return null;
  const outcome = game.pf2e?.settings?.metagame?.results === true && Object.hasOwn(outcomes, context?.outcome)
    ? outcomes[context.outcome] : "";
  const who = player(message.author) ? [message.author.id] : [];
  const kind = message.flags?.[SUITE_ID]?.spotlight ? "spotlight-roll" : "roll";
  return { kind, text: ["ทอยได้", totals.join(", "), outcome].filter(Boolean).join(" "), who };
}

/** @returns {SessionEvent|null} */
export function insightSent(id, targets) {
  if (!Suite.enabled("insight") || !/^insight-[0-9]+-[a-z0-9]{0,4}$/.test(id) || !Array.isArray(targets)) return null;
  const who = targets.filter((key) => player(game.users.get(key))).slice(0, 64);
  return who.length ? { kind: "insight", text: id, who, private: true } : null;
}

/** @param {Snapshot|null} before @param {Snapshot} after @returns {SessionEvent[]} */
export function changes(before, after) {
  if (!before) return [];
  /** @type {SessionEvent[]} */
  const events = [];
  if (before.scene?.id !== after.scene?.id && after.scene) events.push({ kind: "scene", text: after.scene.name });
  for (const id of after.hands) {
    if (!before.hands.includes(id)) events.push({ kind: "hand", text: "ขอพูด", who: [id] });
  }
  for (const { id, marks } of after.spotlight) {
    const old = before.spotlight.find((m) => m.id === id);
    if (old && marks > old.marks) events.push({ kind: "spotlight", text: "ได้รับสปอตไลต์", who: [id] });
  }
  if (before.combat?.round !== after.combat?.round && after.combat?.round) {
    events.push({ kind: "combat", text: `รอบที่ ${after.combat.round}` });
  }
  if (before.timer?.remainingMs > 0 && after.timer?.remainingMs === 0) events.push({ kind: "timer", text: "หมดเวลา" });
  return events;
}
