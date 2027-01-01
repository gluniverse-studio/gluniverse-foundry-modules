/**
 * PF2e HUD — the Foundry host.
 *
 * One `.gph` root over the canvas, between Foundry's left and right columns.
 * It reads the subject through read.mjs, draws `RAIL` when the model's shape
 * changes and drives the drawn rail when only values moved (shape.mjs), and
 * answers every press with PF2e's own entry point:
 *
 *   check        actor.perception.roll / actor.saves[x].roll / actor.skills[x].roll
 *   strike       actor.system.actions[i].variants[map].roll, .damage, .critical
 *   blast        new game.pf2e.ElementalBlast(actor).attack / .damage
 *   skill action game.pf2e.actions.get(slug).use({ actors, statistic, multipleAttackPenalty })
 *                (the legacy game.pf2e.actions[camelCase] where 8.7 has no action object)
 *   spell        actor.spellcasting.get(entry).cast(spell, { rank, slotId })
 *   action/feat  game.pf2e.rollItemMacro(uuid) — PF2e's "use": frequency, self-effect
 *   consumable   item.consume()
 *   toggle       actor.toggleRollOption(domain, option, itemId, value)
 *   raise shield game.pf2e.actions.raiseAShield({ actors })
 *   reload       game.pf2eRangedCombat.reload() (PF2e Ranged Combat, when it runs)
 *   rest         game.pf2e.actions.restForTheNight({ actors })
 *   medic        game.pf2e.actions.get("treat-wounds").use with Battle
 *                Medicine's roll option and the patient (medicine.mjs);
 *                Flatfinder rolls it as a competence check while its
 *                healing is on (flatfinder/treat-wounds.mjs, the same seam)
 *   hit points   actor.modifyTokenAttribute("attributes.hp", ±n, true) — PF2e's
 *                applyDamage, as the token HUD's own field does; a typed total
 *                is actor.update
 *
 * No roll dialog of its own, and nothing written but what those calls write,
 * the Hero Points, the Hit Points typed into their field, the exploration
 * activity, and the `ph.` keys (settings.mjs).
 * Every press the view can draw is in presses.mjs; the check tool holds the
 * two to each other, and `onClick` below answers each.
 */
import { SUITE_ID, warn } from "../../core/const.mjs";
import { mountHud } from "../../core/player-initiative.mjs";
import { escapeHTML as esc } from "../../core/util.mjs";
import { Suite } from "../../core/registry.mjs";
import * as V from "./view.mjs";
import * as D from "./drive.mjs";
import * as S from "./shape.mjs";
import { diceSettled } from "../../core/dice-wait.mjs";
import * as K from "./skill-actions.mjs";
import { EXPLORE_PACK, FEATURE_ID, SAVES, STANDARD_EXPLORATION, STD_EXPLORE, TIMING } from "./const.mjs";
import { CALL_LIFE, CALL_MODES, answersCall, callModel, callRecipients, callTargets, dcOf, makeCall, modeOf, outModel, partyChecks, readCall, statisticOf } from "./calls.mjs";
import { DEGREE_KEYS, degreeOf } from "../../core/pf2e-degree.mjs";
import { emitSocket, onSocket } from "../../core/socket.mjs";
import { RailLight } from "./light.mjs";
import { PanacheFlame } from "./kits/flame.mjs";
import { spendCause } from "./kits/panache.mjs";
import { KitBurst } from "./kits/burst.mjs";
import { QuarryScent } from "./kits/scent.mjs";
import { withEyes } from "./kits/mark.mjs";
import { EV_MODULE, exploited, inReach } from "./kits/exploit.mjs";
import { faceLocator } from "../../core/face-frame.mjs";
import { KitScope } from "./kits/scope.mjs";
import { momentsOf, playMoments } from "./moments.mjs";
import { artSrc, costOf, presence, restFrame, readGM, readPlayer, SKILLS, withSkills } from "./read.mjs";
import { Turn, economyOf, turnKey, upNext } from "./turn.mjs";
import { answers, echoOf, echoVisible } from "./echo.mjs";
import { combatOf, isTurnOf, pinKeyOf, subjectOf } from "./subject.mjs";
import { TRAUMA_FEATURE, traumaOf } from "./trauma.mjs";
import { actionPeek, effectRows, inventoryRows, itemPeek, macroSlots, spellPeek, strikePeek } from "./peeks.mjs";
import { FLAGS, SETTINGS, setting } from "./settings.mjs";
import { clearKnowledgeCache, knownStat } from "../pf2e-odds/knowledge.mjs";
import { nameFor, seesTruth } from "../pf2e-odds/view.mjs";
import { mayRead as scaleMayRead, scaleFor, setting as scaleSetting } from "../pf2e-scale/live.mjs";
import { railScale, scalePeek } from "../pf2e-scale/view.mjs";
import { SCALE_HOOK, SETTINGS as SCALE_SETTINGS } from "../pf2e-scale/const.mjs";
import { metagame } from "../pf2e-odds/observe.mjs";
import { exploitAnswer, kitPress, playDeedHero, playKitSound, playLoose, stunSave, stunTurnEnded } from "./kits/act.mjs";
import { KITPANEL } from "./kits/view.mjs";
import { MonkHero } from "./kits/monk-hero.mjs";
import { aimed, chamberOf, formsOf } from "./kits/read.mjs";
import { medicOf, nextRank } from "./medic.mjs";
import { dedicationsAt, dedicationsOf } from "./kits/dedication.mjs";
import { DEDPANEL } from "./kits/dedication-view.mjs";
import { dedPress, dedStagesNow, playThrallBeats, thrallCtx } from "./kits/dedication-act.mjs";
import { risksOf, wordsOf } from "./risks.mjs";
import { actionThing, blastThing, forget as forgetRisks, itemThing, situationOf, skillThing, spellThing, strikeThing } from "./risk-read.mjs";
import { paint as paintRisks } from "./risk-marks.mjs";
import { THRALL_FLAG, thrallBeats } from "./kits/thralls.mjs";
import { actionMod, battleMedicine, patientFace, treatWounds } from "./medicine.mjs";
import { rollTreatCondition } from "./treat-condition.mjs";
import { ffHealingOn } from "../flatfinder/treat-wounds.mjs";
import { bmState, featMatches } from "../../core/pf2e-medicine.mjs";
import { actorInCombat, useHeld } from "../../core/pf2e-frequency.mjs";

/** PF2e Ranged Combat is running and offers its Reload action. */
const rangedCombat = () => !!(game.modules.get("pf2e-ranged-combat")?.active && typeof game.pf2eRangedCombat?.reload === "function");


const list = (v) => (Array.isArray(v) ? v : v ? Array.from(v) : []);
const t = (k, d) => (d ? game.i18n.format(k, d) : game.i18n.localize(k));
const loc = (k) => (typeof k === "string" ? game.i18n.localize(k) : "");
const camel = (slug) => slug.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const str = (v) => (v == null ? "" : String(v));
/* Core's tracker setting: Next Turn passes over the defeated. */
const skipDefeated = () => { try { return !!game.settings.get("core", "combatTrackerConfig")?.skipDefeated; } catch { return false; } };
/* PF2e's reroll (a Hero Point, a mythic point) posts a new message whose
   check context says so; it answers the press the first roll echoed on. */
const isReroll = (m) => !!(m?.flags?.pf2e?.context?.isReroll || m?.rolls?.[0]?.options?.isReroll);
/** It has the attack trait, so it counts towards the multiple attack penalty. */
const hasAttack = (item) => list(item?.system?.traits?.value).includes("attack");
const safeSync = (fn) => { try { return fn(); } catch { return null; } };
const safe = async (fn) => { try { return await fn(); } catch { return null; } };
const range = (r) => (r && Number.isFinite(r.lo) && Number.isFinite(r.hi) ? (r.lo === r.hi ? r.lo : { lo: r.lo, hi: r.hi }) : null);
/** A check's name as PF2e prints it: Perception, a save, a skill. */
const checkName = (check) => {
  if (check === "perception") return loc("PF2E.PerceptionLabel");
  if (SAVES.includes(check)) return loc(CONFIG.PF2E.saves?.[check]) || check;
  const slug = String(check).slice(6);
  return loc(CONFIG.PF2E.skills?.[slug]?.label) || slug;
};
/** What PF2e's skill action is handed for a MAP step: the step itself (it
 *  applies −5 a step), or, where a rule lowered this skill's penalty, the
 *  penalty as a negative number, which PF2e applies unchanged. */
const mapArg = (step, per) => (per == null || per === 5 || !step ? step : -per * step);
/** A drawer the GM works from while picking tokens: it stays open through a
 *  press on the canvas and a change of subject. */
const STAYS = new Set(["statblock", "party"]);
const WORDS = () => [0, 1, 2, 3].map((i) => t(`GLRAIL.degree.${i}`));
/* The cards that peek while the pointer rests on them, and the peeks that
   close when it leaves. */
const HOVER_CARD = "[data-spell], .gph-card[data-item]";
const HOVER_PEEKS = new Set(["spell", "item", "skill", "scale"]);
/* The target chip that carries Creature Scale's read (GM only). */
const SCALE_CHIP = ".gph-tgt[data-scale]";
/** Creature Scale on the rail: that feature's gate, then its rail switch. */
const scaleOn = () => scaleMayRead() && !!scaleSetting(SCALE_SETTINGS.rail, true);
/** The full model of an NPC for the rail, or null. Never stored. */
async function scaleOf(actor) {
  if (!actor || actor.type !== "npc" || !scaleOn()) return null;
  try { return await scaleFor(actor); } catch { return null; }
}
/* Trauma on the rail. Its readers (trauma/vitality.mjs) are loaded lazily and
   only while that feature is enabled, as combat-intro loads its own
   collaborators: with Trauma off nothing of it is imported and the rail reads
   no Trauma. */
let traumaSource = null, traumaLoad = null;
const traumaOn = () => { try { return Suite.enabled(TRAUMA_FEATURE); } catch { return false; } };
async function traumaReaders() {
  if (!traumaOn()) return null;
  traumaLoad ??= import("../trauma/vitality.mjs").then((m) => (traumaSource = m), (e) => { warn("PF2e HUD: Trauma could not be read", e); return null; });
  return traumaSource ?? traumaLoad;
}
/* A skill's key on the rail: rested on, its actions rise over it. */
const SKILL_KEY = ".gph-ck[data-check]";
/* A card or a seat that stands for a token on the canvas. */
const TOKEN_CARD = "[data-foe], [data-seat]";

/** The truth about one defence, read off the actor (GMs, and allies). */
function trueStat(a, stat) {
  if (stat === "ac") return a.armorClass?.value ?? a.system?.attributes?.ac?.value ?? null;
  if (stat === "perception") return a.perception?.dc?.value ?? null;
  if (a.saves?.[stat]) return a.saves[stat].dc?.value ?? null;
  return a.skills?.[stat]?.dc?.value ?? null;
}

export class RailHost {
  constructor({ stream = false } = {}) {
    this.stream = stream;
    this.el = null;
    this.model = null;
    this.prev = null;
    this.subjectKey = null;
    this.turns = new Map();
    this.views = new Map();
    this.cache = new Map();
    this.open = { drawer: null };
    /* the kit panel that is open, the round each character loaded last (the
       breech opens on it), and whether a load is waiting on PF2e */
    this.kitPanel = null;
    /* characters whose spark a transcendence let loose: the next move is
       free (kits/act.mjs); local, never stored */
    this.sparkLoose = new Set();
    /* the spark's move in flight on the gauge ({ stage, to }), or null */
    this.sparkMove = null;
    this.lastRound = new Map();
    /* the DC each character's Battle Medicine is rolled at, once picked (medic.mjs) */
    this.medicPick = new Map();
    this.kitBusy = false;
    /* Aim in flight (kits/hold.mjs), and the Aim effect whose held breath
       a shot let go, by actor id (never stored) */
    this.aimHold = null;
    this.aimLoose = new Map();
    /* the deed's hero beat: until when it holds the redraw, and when it played */
    this.heroUntil = 0;
    this.deedAt = 0;
    /* a mark standing in the quarry slot (kits/mark.mjs) */
    this.marking = null;
    /* an exploit standing in the thaumaturge's EV slot (kits/exploit.mjs) */
    this.exploiting = null;
    /* where the monk's Flurry slots stand (kits/monk.mjs FLURRY_STEPS), or null */
    this.kitFlurry = null;
    /* Stunning Blows waiting on its save (kits/act.mjs stunSave): the
       watch, and where the chip stands (kits/monk.mjs STUN_STATES) */
    this.stunWatch = null;
    this.kitStun = null;
    this.peek = null;
    this.fs = { open: false, query: "", sel: 0, settled: false };
    /* a check the GM calls for (calls.mjs): the GM's DC, how the roll is
       posted, the characters picked (none is everybody) and the call that
       is out; or on a player's client the call that came in. `fresh` is
       the call whose arrival has not been drawn yet. Never stored. */
    this.calls = { dc: "", showDc: false, mode: "public", who: [], out: null, in: null, timer: null, fresh: null };
    this.pending = null;
    /* the press the last roll echoed on: a Hero Point spent on its reroll streaks there */
    this.lastEcho = null;
    /* the turn the GM's screen last read (undefined until the first read) */
    this.gmKey = undefined;
    this.fresh = false;
    this.hooks = [];
    this.gen = 0;
    this.raf = 0;
    this.peekT = 0;
    /* the token a hovered card or seat has lit on the canvas */
    this.hovered = null;
    this.wheelAt = 0;
    this.light = new RailLight();
    /* Panache's instrument on the gauge (kits/flame.mjs): moves for a beat */
    this.panache = new PanacheFlame();
    /* the hero beat's burst (kits/burst.mjs), one canvas per HUD */
    this.burst = new KitBurst();
    /* the quarry's scent (kits/scent.mjs), one canvas per HUD */
    this.scent = new QuarryScent();
    /* the sniper's light (kits/scope.mjs): Aim's glint, the shot's tracer */
    this.scope = new KitScope();
  }

  /* ── lifecycle ──────────────────────────────────────────────── */

  mount() {
    if (this.el) return;
    const el = document.createElement("div");
    el.id = "gph-host";
    Object.assign(el.style, { position: "fixed", top: "0", bottom: "0", left: "0", right: "0", pointerEvents: "none", zIndex: "var(--gl-z-hud)" });
    document.body.append(el);
    this.el = el;
    el.addEventListener("click", (e) => this.onClick(e));
    el.addEventListener("input", (e) => this.onInput(e));
    el.addEventListener("contextmenu", (e) => this.onContext(e));
    el.addEventListener("pointerover", (e) => this.onOver(e));
    el.addEventListener("pointerout", (e) => this.onOut(e));
    el.addEventListener("wheel", (e) => this.onWheel(e), { passive: false });
    this.tipObs = new MutationObserver(() => this.tips());
    this.tipObs.observe(el, { childList: true, subtree: true });
    this.keyH = (e) => this.onKey(e);
    document.addEventListener("keydown", this.keyH, true);
    this.downH = (e) => this.onOutside(e);
    document.addEventListener("pointerdown", this.downH, true);
    this.resizeH = () => this.place();
    window.addEventListener("resize", this.resizeH);
    this.wire();
    this.place();
    this.dock();
    this.schedule();
  }

  unmount() {
    for (const [hook, id] of this.hooks) Hooks.off(hook, id);
    this.hooks = [];
    document.removeEventListener("keydown", this.keyH, true);
    document.removeEventListener("pointerdown", this.downH, true);
    window.removeEventListener("resize", this.resizeH);
    this.tipObs?.disconnect();
    this.hoverToken(null);
    this.light.dispose();
    this.monkHeroes?.dispose();
    clearTimeout(this.stunWatch?.timer);
    this.light = new RailLight();
    this.panache.dispose();
    this.panache = new PanacheFlame();
    this.burst.dispose();
    this.burst = new KitBurst();
    this.scent.dispose();
    this.scent = new QuarryScent();
    this.scope.dispose();
    this.scope = new KitScope();
    this.el?.remove();
    this.el = null;
    this.dock(false);
  }

  on(hook, fn) { this.hooks.push([hook, Hooks.on(hook, fn)]); }

  /** The hooks that move the model, every one throttled to a frame. An
   *  actor's damage formulas and spell sheet data are cached until that
   *  actor (or an item on it) changes. */
  wire() {
    const stale = (doc) => {
      const actor = doc?.documentName === "Actor" ? doc : doc?.parent?.documentName === "Actor" ? doc.parent : doc?.actor ?? null;
      if (actor) this.cache.delete(actor.uuid); else this.cache.clear();
      forgetRisks(actor);
      this.schedule();
    };
    for (const h of ["updateActor", "createItem", "updateItem", "deleteItem", "createActiveEffect", "updateActiveEffect", "deleteActiveEffect"]) this.on(h, stale);
    for (const h of ["updateCombat", "createCombat", "deleteCombat", "combatStart", "createCombatant", "updateCombatant", "deleteCombatant",
      "targetToken", "controlToken", "createToken", "deleteToken", "deleteActor", "canvasReady", "updateWorldTime"]) this.on(h, () => this.schedule());
    this.on("updateToken", (doc, change) => { if (["name", "disposition", "hidden", "actorId", "ring", "texture", "x", "y"].some((k) => k in (change ?? {}))) this.schedule(); });
    /* a token on its way counts from where it stops */
    const soon = (then) => { clearTimeout(this.riskT); this.riskT = setTimeout(then, TIMING.risksAfterMove); };
    this.on("moveToken", (doc) => soon(async () => {
      await Promise.resolve(doc?.object?.movementAnimationPromise).catch(() => {});
      this.marks();
    }));
    this.on("sightRefresh", () => soon(() => this.marks()));
    this.on("updateUser", (user, change) => {
      if (user.id === game.user.id && ("character" in change || "flags" in change)) return this.schedule();
      /* another user's name, colour, role or character moves the stack's presence */
      if (["name", "color", "role", "character"].some((k) => k in (change ?? {}))) this.schedule();
    });
    /* who is online: the seats' dots and the line of everyone else */
    for (const h of ["userConnected", "createUser", "deleteUser"]) this.on(h, () => this.schedule());
    this.on("createChatMessage", (m) => { this.onAnswer(m); this.onMessage(m); });
    /* Stunning Blows stops waiting when the Flurry's turn ends (kits/act.mjs) */
    for (const h of ["updateCombat", "deleteCombat"]) this.on(h, (c) => { if (this.stunWatch) stunTurnEnded(this, c, h === "deleteCombat"); });
    onSocket(FEATURE_ID, (payload, _claimed, meta) => this.onCall(payload, meta?.attested ?? null));
    this.on("pf2eRangedCombatReload", (actor, weapon) => this.onReloaded(actor, weapon));
    this.on("renderHotbar", () => { this.dock(); if (this.open.drawer === "macros" && this.model) this.render(); });
    this.on("renderPlayers", () => this.dock());
    this.on(SCALE_HOOK, () => this.schedule());
    this.on("collapseSidebar", () => requestAnimationFrame(() => this.place()));
    /* What the party knows (PF2e Odds' ledger, a Creaturedex reveal) moves the
       finder's chances, whether or not the Odds feature is on to notice. */
    /* (the first thing ever learnt creates the setting) */
    for (const h of ["createSetting", "updateSetting"]) this.on(h, (setting) => {
      const key = String(setting?.key ?? "");
      if (key.endsWith(".od.ledger") || key.endsWith(".od.partyKnowledge") || key.includes(".dex.")) { clearKnowledgeCache(); forgetRisks(); this.schedule(); }
    });
    this.on("clientSettingChanged", (key) => {
      if (!String(key).startsWith(`${SUITE_ID}.ph.`)) return;
      if (key === `${SUITE_ID}.${SETTINGS.keepOpen}`) this.commandsOpen = false;
      this.dock();
      this.schedule();
    });
  }

  /* ── what could go wrong (risks.mjs) ─────────────────────────── */

  /** What attacks, and what could go wrong with it: { attack, risks }, or null. `now` is where
   *  the character stands (null out of a fight, or with the marks off). */
  riskOf(key, now) {
    const actor = this.subj?.actor;
    const [kind, ...rest] = key.split(":");
    const id = rest.join(":");
    if (!actor) return null;
    let thing = null;
    if (kind === "strike" && id.startsWith("blast:")) {
      const [, element, mr] = id.split(":");
      this.riskBlasts ??= safeSync(() => list(new game.pf2e.ElementalBlast(actor).configs)) ?? [];
      thing = blastThing(this.riskBlasts.find((x) => x.element === element), mr === "m", actor);
    } else if (kind === "strike") thing = strikeThing(list(actor.system?.actions)[+id], actor);
    else if (kind === "spell") { const ref = this.spellRef(id); if (ref.spell && !String(id).includes(".-.")) thing = spellThing(ref.spell); }
    else if (kind === "action") { const it = actor.items?.get(id); if (it) thing = actionThing(it); }
    else if (kind === "item") { const it = actor.items?.get(id); if (it) thing = itemThing(it); }
    else if (kind === "skill") { const a = K.SKILL_ACTIONS.find((x) => x.slug === id); thing = skillThing(id, actor, { attack: !!a?.attack }); }
    return thing ? { attack: thing.traits.has("attack"), risks: now ? risksOf(thing, now) : [] } : null;
  }

  /** Put the marks on the drawn rail. Once per draw and per refresh; a thing is asked once. */
  marks() {
    const root = this.root, m = this.model;
    if (!root || !m) return;
    try {
      this.riskBlasts = null;
      const now = game.combat?.started && setting(SETTINGS.risks, true) ? situationOf(this.subj?.actor, this.subj?.token) : null;
      const asked = new Map();
      this.riskNow = now;
      paintRisks(root, (key) => { if (!asked.has(key)) asked.set(key, this.riskOf(key, now)); return asked.get(key); }, t);
    } catch (e) { warn("PF2e HUD | marks", e); }
  }

  /** One refresh per frame however many hooks fire. A background tab starves
   *  animation frames, so a timer stands behind the frame: whichever comes
   *  first runs, and an alt-tabbed player comes back to a current rail. */
  schedule() {
    if (this.raf || !this.el) return;
    const run = () => {
      if (!this.raf) return;
      cancelAnimationFrame(this.raf); clearTimeout(this.rafT);
      this.raf = 0;
      this.refresh().catch((e) => warn("PF2e HUD |", e));
    };
    this.raf = requestAnimationFrame(run);
    this.rafT = setTimeout(run, TIMING.refreshFallback);
  }

  /** The rail stands in the bottom-left corner, where Foundry's player list
   *  was, and runs to the right column, wherever it is now. A kept player
   *  list keeps its corner, and the rail starts beside it. */
  place() {
    if (!this.el) return;
    const mid = document.getElementById("ui-middle")?.getBoundingClientRect?.();
    const pl = document.getElementById("players");
    const kept = pl && pl.style.display !== "none" ? pl.getBoundingClientRect() : null;
    /* the host is zoomed by the Interface Scale, so its insets are read in
       its own pixels: screen pixels divided by that zoom */
    const z = D.zoomOf(this.el);
    this.el.style.left = `${kept?.width ? Math.round(kept.right / z) : 0}px`;
    this.el.style.right = `${Math.max(0, Math.round(mid ? (innerWidth - mid.right) / z : 0))}px`;
  }

  /** Foundry's hotbar and player list sit where the rail does, so while a
   *  rail is drawn both are hidden (each behind its own setting) and given
   *  back when it is not. The Macros drawer shows the hotbar. */
  dock(drawn = !!this.el && !!this.model) {
    const hide = (id, key) => {
      const el = document.getElementById(id);
      /* the users line's Players press gives Foundry's list back for a while:
         it is the road to User Configuration (colour, character, PF2e's own
         per-user options) and, for a GM, to every other user's */
      const off = drawn && setting(key, true) && !(id === "players" && this.playersShown);
      if (el) el.style.display = off ? "none" : "";
      return off;
    };
    hide("hotbar", SETTINGS.hideHotbar);
    const players = hide("players", SETTINGS.hidePlayers);
    if (players !== this.playersOff) { this.playersOff = players; this.place(); }
  }

  /* ── reading ────────────────────────────────────────────────── */

  subjectNow() {
    const isGM = !!game.user.isGM;
    const sceneTokens = canvas?.tokens?.placeables ?? [];
    const s = subjectOf({
      isGM, controlled: canvas?.tokens?.controlled ?? [], character: game.user.character ?? null,
      owned: (a) => a.isOwner, sceneTokens, pinned: isGM ? this.pinnedNow() : null,
      heldBy: (tk) => this.thrallCaster(tk),
    });
    if (s?.role === "gm" && !setting(SETTINGS.gmRail, true)) return null;
    return s;
  }

  /** A thrall token's caster (its `ph.thrall` owner) and the caster's token
   *  on this scene, or null: Command a Thrall controls the thrall, and the
   *  rail stays on the caster (subject.mjs `heldBy`). */
  thrallCaster(tk) {
    const doc = tk?.document;
    const owner = (doc?.flags?.[SUITE_ID]?.[THRALL_FLAG] ?? doc?.getFlag?.(SUITE_ID, THRALL_FLAG))?.owner;
    if (!owner) return null;
    let actor = null;
    try { actor = fromUuidSync(owner); } catch { actor = null; }
    if (actor?.documentName !== "Actor") return null;
    return { actor, token: actor.getActiveTokens?.(true, true)?.[0] ?? null };
  }

  /** The GM's pin (`ph.pinned`), resolved: a token uuid answers with that
   *  token and its actor, an actor uuid with that actor and its LINKED token
   *  on this scene, if it has one (an unlinked copy is its own actor, and an
   *  edit there would land on the copy). Null when nothing is pinned, the
   *  uuid no longer resolves, or the pin is a creature while this screen has
   *  the GM rail off (the rail then follows the selection again). */
  pinnedNow() {
    const key = setting(SETTINGS.pinned, "");
    if (!key) return null;
    let doc = null;
    try { doc = fromUuidSync(key); } catch { doc = null; }
    if (!doc) return null;
    const pin = doc.documentName === "Token" ? (doc.actor ? { actor: doc.actor, token: doc } : null)
      : doc.documentName === "Actor" ? { actor: doc, token: doc.getActiveTokens?.(true, true)?.[0] ?? null } : null;
    if (pin && pin.actor.type !== "character" && !setting(SETTINGS.gmRail, true)) return null;
    return pin;
  }

  /** Pin the rail's subject to this GM's HUD, or let it go. */
  async toggleHudPin() {
    if (!game.user.isGM) return;
    const s = this.subj;
    const key = s?.pinned ? "" : pinKeyOf(s?.actor, s?.token);
    if (!s?.pinned && !key) return;
    await game.settings.set(SUITE_ID, SETTINGS.pinned, key);
  }

  /** Who is here, in the plain shape read.mjs takes. */
  usersNow() {
    return list(game.users?.contents ?? game.users).map((u) => ({
      id: u.id, name: u.name, active: !!u.active, isGM: !!u.isGM, character: u.character?.id ?? null,
      color: u.color?.css ?? (typeof u.color === "string" ? u.color : null),
      owns: (id) => { const a = game.actors?.get(id); return !!a && a.testUserPermission(u, "OWNER"); },
    }));
  }

  /** The stack's seats with their players, and the users line. */
  seatsWithPresence(self, combat) {
    const party = this.partyOf(self, combat);
    const { seats, others } = presence(party, this.usersNow(), game.user.id);
    /* while the rail hides Foundry's player list, the users line carries the press that shows it */
    const users = setting(SETTINGS.hidePlayers, true) ? { on: [], away: [], ...others, list: { shown: !!this.playersShown } } : others;
    return { party: party.map((p) => ({ ...p, player: seats.get(p.actor.id) ?? null })), users };
  }

  async dataOf(actor) {
    let c = this.cache.get(actor.uuid);
    if (!c) { c = this.load(actor); this.cache.set(actor.uuid, c); }
    return c;
  }

  /** What only an async PF2e call can say: the damage formulas (as PF2e's own
   *  sheet gets them, `getFormula`), the blasts and the spellcasting sheet data. */
  async load(actor) {
    const formulas = new Map();
    const jobs = list(actor.system?.actions).map(async (a, i) => {
      if (a?.type !== "strike") return;
      formulas.set(String(i), { damage: str(await safe(() => a.damage?.({ getFormula: true }))), critical: str(await safe(() => a.critical?.({ getFormula: true }))) });
    });
    let blasts = null;
    const EB = game.pf2e?.ElementalBlast;
    if (EB && list(actor.itemTypes?.action).some((i) => i.slug === "elemental-blast")) {
      try {
        const eb = new EB(actor);
        blasts = list(eb.configs).map((c) => ({ ...c, elementLabel: CONFIG.PF2E.elementTraits?.[c.element] ?? c.element }));
        for (const c of blasts) {
          const damageType = (list(c.damageTypes).find((d) => d.selected) ?? list(c.damageTypes)[0])?.value;
          for (const melee of [true, false]) {
            const id = `blast:${c.element}:${melee ? "m" : "r"}`;
            jobs.push((async () => formulas.set(id, {
              damage: str(await safe(() => eb.damage({ element: c.element, damageType, melee, getFormula: true }))),
              critical: str(await safe(() => eb.damage({ element: c.element, damageType, melee, outcome: "criticalSuccess", getFormula: true }))),
            }))());
          }
        }
      } catch (e) { warn("PF2e HUD | elemental blast", e); }
    }
    const spells = [];
    for (const entry of list(actor.spellcasting?.regular)) {
      const d = await safe(() => entry.getSheetData());
      if (d) spells.push({ id: entry.id, name: entry.name, isPrepared: !!d.isPrepared, isSpontaneous: !!d.isSpontaneous, isFlexible: !!d.isFlexible, isInnate: !!d.isInnate, isFocusPool: !!d.isFocusPool, isRitual: !!d.isRitual, dc: entry.statistic?.dc?.value ?? null, atk: entry.statistic?.check?.mod ?? entry.statistic?.mod ?? null, groups: d.groups });
    }
    await Promise.all(jobs);
    return { formulas, blasts, spells };
  }

  viewOf(actor) {
    if (!this.views.has(actor.uuid)) this.views.set(actor.uuid, { tab: null, rank: null });
    return this.views.get(actor.uuid);
  }

  /** Creature Scale's read of the target, kept for its peek (GM only). */
  async scaleTarget(target) {
    const gen = this.gen;
    this.targetScale = null;
    const model = target?.actor ? await scaleOf(target.actor) : null;
    if (!model || model.unfinished || !target) return;
    /* an older refresh resolving late must not hand the peek its target */
    if (gen === this.gen) this.targetScale = model;
    target.scale = railScale(model, t);
  }

  turnOf(actor) {
    if (!this.turns.has(actor.uuid)) this.turns.set(actor.uuid, new Turn());
    return this.turns.get(actor.uuid);
  }

  pinsOf(actor) { return list(game.user.getFlag(SUITE_ID, FLAGS.pins)?.[actor.id]); }

  targetFor(actor, truth) {
    const tk = list(game.user.targets).find((x) => x.actor && x.actor !== actor);
    if (!tk) return { target: null, know: () => null };
    const a = tk.actor;
    const name = nameFor(tk, a) || t("GLRAIL.skill.target");
    const id = a.identificationDCs;
    const target = { name, img: truth ? a.img : tk.document?.texture?.src ?? a.img, recallSkill: list(id?.skills)[0] ?? null, recallDC: id?.standard?.dc ?? null, actor: a };
    const know = (stat) => {
      if (truth || a.hasPlayerOwner) return trueStat(a, stat);
      try { return range(knownStat(a, stat).range); } catch { return null; }
    };
    return { target, know };
  }

  partyOf(self, combat) {
    const members = list(game.actors?.party?.members).filter((a) => a?.type === "character");
    const pcs = members.length ? members : list(game.actors).filter((a) => a.type === "character" && a.hasPlayerOwner);
    return pcs.filter((a) => a.id !== self?.id).map((a) => ({
      actor: a, observe: game.user.isGM || a.testUserPermission(game.user, "OBSERVER"),
      turn: !!combat?.started && combat.combatant?.actorId === a.id,
      /* the plinth's own art and frame: the token on this scene, else the
         prototype the next one will be made from */
      token: a.getActiveTokens?.(false, true)?.[0] ?? a.prototypeToken ?? null,
      frame: a.getFlag(SUITE_ID, FLAGS.frame) ?? null,
      exploring: !combat,
    }));
  }

  common() {
    return { t, loc, config: CONFIG.PF2E, stamina: !!game.pf2e?.settings?.variants?.stamina, ranged: rangedCombat(), standardExploration: setting(SETTINGS.coreExploration, true) };
  }

  async readNow(subj) {
    const { actor, token } = subj;
    if (subj.role === "gm") {
      const combat = game.combat?.started ? game.combat : null;
      const k = turnKey(combat);
      this.fresh = !!k && this.gmKey !== undefined && k !== this.gmKey;
      this.gmKey = k;
      const { target, know } = this.targetFor(actor, true);
      await this.scaleTarget(target);
      const tokens = canvas?.tokens?.placeables ?? [];
      const data = actor ? await this.dataOf(actor) : { formulas: new Map() };
      const scale = railScale(await scaleOf(actor), t);
      return readGM({
        ...this.common(), actor, token, name: token?.name, formulas: data.formulas, tokens, selected: token?.id ?? null, scale,
        turnTokenId: combat?.combatant?.tokenId ?? null, target, know, ...this.seatsWithPresence(null, combat), pins: actor ? this.pinsOf(actor) : [],
        pin: actor ? { on: !!subj.pinned } : null,
      });
    }
    const combat = combatOf(game.combats?.contents ?? [], actor, token, canvas?.scene?.id);
    const mine = !!combat && isTurnOf(combat.combatant, actor, token);
    const next = !!combat && !mine && upNext(list(combat.turns), combat.turn, (c) => isTurnOf(c, actor, token), { skipDefeated: skipDefeated() });
    const turn = this.turnOf(actor);
    this.fresh = turn.sync(turnKey(combat), mine) && this.subjectKey === `player:${actor.uuid}`;
    const base = economyOf(list(actor.itemTypes?.condition));
    const truth = seesTruth();
    const { target, know } = this.targetFor(actor, truth);
    if (truth) await this.scaleTarget(target);
    const data = await this.dataOf(actor);
    const v = this.viewOf(actor);
    /* Trauma, for a character's own rail. Never on the stream login (the
       rail does not mount there either). */
    const tw = this.stream ? null : await traumaReaders();
    const cb = combat?.combatant;
    const veiled = !truth && !!(cb?.hidden || cb?.token?.hidden);
    const current = cb ? (veiled ? t("GLRAIL.turnbar.someone") : nameFor(cb.token, cb.actor) || t("GLRAIL.skill.target")) : "";
    this.combatNow = combat ?? null;
    const evModule = !!game.pf2eThaumVuln?.exploitVuln;
    const evHideValues = evModule && game.settings.settings?.has(`${EV_MODULE}.mystifyNumbers`) && game.settings.get(EV_MODULE, "mystifyNumbers");
    return readPlayer({
      ...this.common(), actor, token, readonly: !actor.isOwner, mode: combat ? "encounter" : "exploration", inCombat: actorInCombat(actor), evModule, evHideValues,
      turn: combat ? { mine, next, current, round: combat.round } : null, econ: turn.economy(base), map: mine ? turn.map : 0,
      formulas: data.formulas, blasts: data.blasts, spells: data.spells, rank: v.rank, tab: v.tab,
      target, know, truth, ...this.seatsWithPresence(actor, combat), pins: this.pinsOf(actor),
      pin: game.user.isGM ? { on: !!subj.pinned } : null,
      frame: actor.getFlag(SUITE_ID, FLAGS.frame) ?? null, folded: setting(SETTINGS.folded, false),
      trauma: tw ? traumaOf(tw, actor) : null,
      medic: this.medicFor(actor),
      deds: this.stream ? [] : dedicationsOf(actor, { thralls: thrallCtx(this, actor) }),
    });
  }

  /** The Medic (medic.mjs) for a character with Battle Medicine: PF2e's DC
   *  rows, or Flatfinder's competence table while its healing is on; the party
   *  as patients, the user's target as the one the bar treats. */
  medicFor(actor) {
    const target = [...(game.user?.targets ?? [])][0]?.actor ?? null;
    const party = list(game.actors?.party?.members).filter((a) => a?.type === "character");
    return medicOf(actor, { party: party.length ? party : this.partyOf(actor, null).map((p) => p.actor), target, flatfinder: ffHealingOn(), pick: this.medicPick.get(actor.id) ?? null, suite: SUITE_ID, mod: actionMod(actor, "medicine", { battle: true }), face: patientFace });
  }

  /** Open a dedication's drawer (kits/dedication-view.mjs DEDPANEL), or put it away. */
  openDed(id) {
    const same = this.open.drawer === "ded" && this.dedPanel === id;
    this.fs.open = false; this.peek = null;
    this.dedPanel = same ? null : id;
    this.open.drawer = same ? null : "ded";
    return this.render();
  }

  /** A press on the Medic's bar or its drawer (`data-medic`). */
  async pressMedic(verb, button, event) {
    const actor = this.subj?.actor, m = this.model?.medic;
    if (!actor || !m) return;
    const [v, arg] = String(verb).split(":");
    if (v === "rank") {
      const to = arg ? +arg : nextRank(m);
      if (!to || !m.rows?.some((r) => r.rank === to)) return this.deny(button);
      this.medicPick.set(actor.id, to);
      return this.schedule();
    }
    if (button.getAttribute("aria-disabled") === "true") return this.deny(button);
    const ctx = this.spendCtx();
    /* the 2-action Doctor's Visitation arms the drawer: its Stride, then a
       Treat Condition or Administer First Aid, pressed there (medic.mjs visit2) */
    if (v === "visit2") { this.medicVisit = this.medicVisit === actor.id ? null : actor.id; return this.render(); }
    if (v === "tc" || v === "aid") {
      const armed = this.medicVisit === actor.id;
      if (v === "aid" && !armed) return this.deny(button);
      if (v === "tc" && !m.treat?.tools) { ui.notifications?.warn?.(t("GLRAIL.medic.tcNoTools")); return this.deny(button); }
      const [, pid, slug] = String(verb).split(":");
      const row = v === "tc" ? m.patients?.find((p) => p.id === pid) : null;
      const cond = row?.conds?.find((c) => c.slug === slug) ?? null;
      const patient = row ? (game.actors.get(pid) ?? null) : null;
      if (v === "tc" && (!cond || !patient)) return this.deny(button);
      this.expect(button);
      /* the Visitation's own card first (its Stride, its frequency) */
      const visit = armed && m.visit2 ? actor.items.get(m.visit2.id) : null;
      if (visit) await useHeld(visit, () => game.pf2e.rollItemMacro(visit.uuid, event));
      if (v === "tc") await rollTreatCondition({ healer: actor, patient, cond, event });
      else await game.pf2e.actions.get("administer-first-aid")?.use?.({ actors: [actor], event });
      this.spend(armed ? m.visit2.cost : m.treat.cost, false, ctx);
      this.medicVisit = null;
      return this.render();
    }
    if (v === "visit") {
      /* Doctor's Visitation: its own card (PF2e's use: the Stride, its
         frequency), then the Battle Medicine it grants, which costs nothing more */
      const item = m.visit ? actor.items.get(m.visit.id) : null;
      if (!item) return this.deny(button);
      /* the patient first: a Stride spent on a patient Battle Medicine would refuse is an action lost */
      const patient = [...(game.user?.targets ?? [])][0]?.actor ?? null;
      if (!patient) { ui.notifications?.info?.(t("GLRAIL.medic.noPatient")); return this.deny(button); }
      if (bmState(patient, actor, { suite: SUITE_ID }) === "immune") { ui.notifications?.warn?.(t("GLRAIL.medic.immune", { name: patientFace(patient).name, healer: actor.name })); return this.deny(button); }
      await useHeld(item, () => game.pf2e.rollItemMacro(item.uuid, event));
      this.spend(m.visit.cost, false, ctx);
      return battleMedicine({ healer: actor, patient, rank: m.pick, event });
    }
    if (v !== "bm") return;
    /* the target first: an unlinked NPC token's actor shares its id with the
       world actor it was made from, and only the token's own carries its effects */
    const aimed = [...(game.user?.targets ?? [])][0]?.actor ?? null;
    const patient = arg ? (aimed?.id === arg ? aimed : game.actors.get(arg) ?? null) : aimed;
    /* no target: the bar opens the patients, who are each one press */
    if (!patient) { if (this.open.drawer !== "medic") { this.open.drawer = "medic"; this.render(); } return; }
    this.expect(button);
    const res = await battleMedicine({ healer: actor, patient, rank: m.pick, event });
    if (res?.length) this.spend(m.cost, false, ctx);
  }

  async refresh() {
    if (!this.el) return;
    const gen = ++this.gen;
    const subj = this.subjectNow();
    if (!subj) { this.clear(); return; }
    const model = await this.readNow(subj);
    if (gen !== this.gen || !this.el) return;
    if (subj.role === "player") model.keepOpen = setting(SETTINGS.keepOpen, false);
    if (model.kit) model.kit = aimed(model.kit, { markOf: (u) => this.markOf(u), loose: this.aimLoose.get(subj.actor?.id) ?? null });
    const key = `${subj.role}:${subj.actor?.uuid ?? ""}`;
    this.subj = subj;
    if (key !== this.subjectKey || model.turnbar?.mine || model.turnbar?.mode !== "encounter" || model.folded) this.commandsOpen = false;
    if (key !== this.subjectKey) {
      this.subjectKey = key;
      this.fs = { ...this.fs, open: false };
      /* The GM's stat block stays open from creature to creature: reading
         one after another is what it is for. */
      if (!(this.open.drawer === "party" || (this.open.drawer === "statblock" && model.creature))) this.open.drawer = null;
      this.peek = null; this.marking = null; this.exploiting = null;
      /* a dedication's press in flight belongs to the subject that pressed */
      this.dedCancel?.(); this.dedStages = {};
      this.model = model;
      this.render({ arrive: true });
    } else {
      const was = this.model, aimCard = this.root?.querySelector(".gph-kholdw") ?? null;
      this.update(model);
      const mo = momentsOf(was, model, { fresh: this.fresh });
      /* a load in flight on the breech is seated by PF2e's own answer to
         that press (kits/act.mjs), never by a diff that cannot say whose
         round it was; the gauge's beat plays when the breech lands */
      if (this.breechBusy && mo.kit?.length) { const own = this.busyBeats(); mo.kit = mo.kit.filter((b) => !own.has(b)); }
      /* an Aim in flight is settled by PF2e's answer to that press too */
      if (this.aimHold && mo.kit?.length) mo.kit = mo.kit.filter((b) => b !== "aim");
      /* the deed the hero just spent is not cut a second time by the diff */
      if (Date.now() - this.deedAt < 3000 && mo.kit?.length) mo.kit = mo.kit.filter((b) => b !== "cut");
      /* the shot let the held breath go: remembered for this Aim only */
      if (mo.kit?.includes("loose") && model.kit?.aim?.effect) { this.aimLoose.set(subj.actor?.id, model.kit.aim.effect); model.kit.aim.loosed = true; if (!this.held && this.model === model) this.render(); }
      /* so is a mark standing in the quarry slot (kits/act.mjs commitMark) */
      if (this.markBusy && mo.kit?.length) mo.kit = mo.kit.filter((b) => b !== "mark");
      /* …and an exploit standing in the EV slot is committed by the
         effect, which arrives as this diff (kits/act.mjs) */
      if (this.exploiting && mo.kit?.length) mo.kit = exploitAnswer(this, mo.kit, model.kit);
      /* …and a stance presented in the drawer is stamped by PF2e's answer */
      if (this.stancesBusy && mo.kit?.length) mo.kit = mo.kit.filter((b) => b !== "stance");
      playMoments(this.root, mo, { light: this.light, heroAt: () => this.heroAt(), sound: playKitSound, t, ...this.panacheFor(model) });
      /* a dedication tab's thralls: raised, used up, or their minute over (kits/thralls.mjs) */
      const th = (m) => m?.deds?.find((d) => d.id === "thralls") ?? null;
      const tbeats = thrallBeats(th(was), th(model), { spent: this.thrallSpent ?? new Set() });
      if (tbeats.length && this.subj?.role !== "gm") playThrallBeats(this, tbeats);
      /* the shot taken while aimed: its tracer down Aim's card */
      if (mo.kit?.includes("loose")) playLoose(this);
      /* Aim ended: its card lets go of the mark */
      if (mo.kit?.includes("unaim")) D.aimEnds(this.root, aimCard);
      mountHud(this.root, this.subj, this.model);
    }
    this.fresh = false;
    this.marks();
  }

  clear() {
    this.model = this.prev = null; this.subjectKey = null; this.subj = null;
    /* a kit drawer in flight (a reload, a form change) dies with the rail, so
       its queued cues and its landing find no open panel */
    this.open.drawer = null; this.kitPanel = null;
    this.hoverToken(null);
    if (this.el) this.el.innerHTML = "";
    this.dock();
  }

  /* ── drawing (the preview's compose/render/update) ─────────── */

  finder(query = this.fs.query) {
    const m = this.model;
    if (!m?.sk) return null;
    return { ...K.finderModel({ ...m.sk, query, sel: this.fs.sel, mode: m.mode ?? "encounter", map: m.turnbar?.map ?? 0, t }) };
  }

  compose() {
    const m = this.model;
    const o = { ...m, ...(m.util ? { util: { ...m.util, open: this.open.drawer } } : {}), ...(m.medic ? { medic: { ...m.medic, open: this.open.drawer === "medic", visitArmed: !!m.medic.visit2 && this.medicVisit === this.subj?.actor?.id } } : {}) };
    o.commandsOpen = this.commandsOpen;
    if (this.marking && o.kit?.id === "quarry") o.kit = { ...o.kit, marking: this.marking };
    /* the thaumaturge's mark as this viewer may see it, and the exploit standing */
    if (o.kit?.id === "thaum") o.kit = exploited(o.kit, { markOf: (u) => this.markOf(u), exploiting: this.exploiting });
    /* the quarry's eyes, aimed by the face locator where it has the art (kits/mark.mjs) */
    if (o.kit?.id === "quarry" || o.kit?.id === "thaum") o.kit = withEyes(o.kit, (src) => this.faceOf(src), { dpr: globalThis.devicePixelRatio || 1 });
    if (o.deck && m.sk) o.deck = withSkills(o.deck, m.sk, { mode: m.mode ?? "encounter", map: m.turnbar?.map ?? 0, t });
    const call = this.subj?.role !== "gm" && this.subj?.actor?.isOwner ? callModel(this.calls.in, this.subj.actor, { name: checkName, now: Date.now() }) : null;
    /* the arrival plays on the first draw of a call and never on a redraw */
    if (call) { o.call = { ...call, fresh: this.calls.fresh === call.id }; this.calls.fresh = null; }
    const out = this.subj?.role === "gm" ? this.outNow() : null;
    if (out) o.calling = { name: out.name, n: out.n, of: out.of };
    if (this.aimHold && o.kit) o.kit = aimed(o.kit, { hold: this.aimHold });
    if (o.deds?.length) { o.dedStages = dedStagesNow(this); o.deds = dedicationsAt(o.deds, { map: m.turnbar?.mine ? m.turnbar.map ?? 0 : 0, stages: o.dedStages }); }
    if (this.fs.open && m.sk) o.overlay = V.FINDER(this.finder(), t);
    else if (this.open.drawer) { const d = this.drawer(this.open.drawer); if (d) o.overlay = V.DRAWER(d); }
    /* Flurry's slots are drawn where they stand, so a redraw mid-Flurry keeps them */
    if (o.kit?.id === "monk") o.kit = { ...o.kit, flurryAt: this.kitFlurry ?? null, stunAt: this.kitStun ?? null };
    return o;
  }

  get root() { return this.el?.firstElementChild ?? null; }

  /** The view states what a press is in `title`, which a browser shows
   *  after a second and in its own chrome. On Foundry they are Foundry's
   *  tooltips: half the wait, and drawn like every other tooltip on the
   *  screen. `data-tooltip-text` is plain text, never markup. */
  tips() {
    for (const n of this.el?.querySelectorAll("[title]") ?? []) {
      const s = n.getAttribute("title");
      n.removeAttribute("title");
      if (!s) continue;
      n.dataset.tooltipText = s;
      if (!n.hasAttribute("aria-label") && !n.textContent.trim()) n.setAttribute("aria-label", s);
    }
  }

  render({ arrive = false } = {}) {
    if (!this.model || !this.el) return;
    this.held = false;
    /* The press a tooltip stands on is about to be replaced, and so is the
       card that lit a token: neither would ever hear the pointer leave. */
    if (this.el.contains(game.tooltip?.element ?? null)) game.tooltip.deactivate();
    /* …and one still waiting to open would open on a node no longer drawn */
    else if (this.el.querySelector("[data-tooltip-text]:hover")) game.tooltip?.clearPending?.();
    this.hoverToken(null);
    /* Reaper's card still playing is carried over, for the same character only */
    const was = this.root, same = this.drawnSubject === this.subjectKey;
    this.drawnSubject = this.subjectKey;
    const heroes = was && same ? [...was.querySelectorAll(":scope > .gph-rcard")] : [];
    for (const h of heroes) h.remove();
    this.el.innerHTML = V.RAIL(this.compose(), t);
    const root = this.root;
    mountHud(root, this.subj, this.model);
    if (!arrive && same) D.switchCommands(root, was?.dataset.commands);
    if (heroes.length) { const box = document.createElement("div"); box.append(...heroes); D.carryKitCard(box, root); }
    this.light.attach(root);
    this.panache.attach(root);
    this.monkHeroes?.attach(root);
    this.burst.attach(root);
    this.scent.attach(root);
    this.scope.attach(root);
    if (arrive) { root.classList.add("is-arriving"); setTimeout(() => root.classList.remove("is-arriving"), D.token(root, "--gl-d-cinematic", 900)); }
    if (this.open.drawer && !this.fs.open) D.placeDrawer(root);
    this.drawnDrawer = D.drawerAgain(root, this.open.drawer && !this.fs.open ? `${this.open.drawer}:${this.kitPanel?.panel ?? ""}` : null, this.drawnDrawer);
    if (this.breechOpen && !this.fs.open) D.bindBreech(root, { onSel: (id) => { if (this.kitPanel) this.kitPanel.sel = id; }, sound: playKitSound });
    if ((this.formsOpen || this.sparkOpen) && !this.fs.open) D.bindKitList(root, { onSel: (id) => { if (this.kitPanel) this.kitPanel.sel = id; }, sound: playKitSound });
    /* the spark's gauge is redrawn from the model: a move in flight, or a
       spark a transcendence let loose, is put back on it */
    const loose = this.sparkLoose.has(this.subj?.actor?.id);
    if (this.sparkMove) D.sparkStage(root, this.sparkMove.stage === "seat" ? "present" : this.sparkMove.stage, { to: this.sparkMove.to, free: this.sparkMove.free });
    else if (loose) D.sparkStage(root, "loose");
    if (this.fs.open) this.settleFinder();
    /* a peek redrawn under a resting pointer stays where it stood: risen
       again it slides a row down, onto the press beside the one aimed at */
    if (this.peek) {
      /* the scale peek reads the target as it is now, never the one it opened on */
      const again = this.peek.kind === "skill" ? this.flyModel(this.peek.id)
        : this.peek.kind === "scale" ? (this.targetScale && scaleOn() ? scalePeek(this.targetScale, { t }) : null) : this.peek.model;
      if (!again && this.peek.kind === "scale") this.peek = null;
      else this.showPeek(again, root.querySelector(this.peek.anchor), this.peek, { again: true });
    }
    this.prev = this.model;
    this.marks();
    this.dock();
  }

  update(next) {
    const root = this.root;
    if (root && this.prev && S.shapeOf(this.prev) === S.shapeOf(next)) {
      D.drive(root, S.liveOf(next), { raised: t("GLRAIL.shield.raised"), raise: t("GLRAIL.shield.raise") });
      if (S.tookHit(this.prev.vitals ?? this.prev.creature, next.vitals ?? next.creature)) D.flinch(root);
      this.model = this.prev = next;
    } else if (this.markBusy || this.exploiting) {
      /* a mark standing keeps its slot: the rail takes the quarry when it lands */
      this.model = next; this.held = true;
    } else if (this.breechBusy || this.aimHold || Date.now() < this.heroUntil) {
      /* a load in flight keeps its breech: the cartridge on its way to the
         chamber may be the last of its stack, which PF2e is deleting */
      this.model = next; this.held = true;
    } else if (this.stancesBusy) {
      /* a stance presented or stamping: the drawer is not redrawn under it
         (a redraw would restart the stamp) */
      this.model = next; this.held = true;
    } else { this.model = next; this.render(); }
  }

  /** A mark is standing in the quarry slot (presented, committing, refused or denied). */
  get markBusy() { return !!this.marking; }

  /** A kit object's move is in flight: a load on the open breech (fed or
   *  seating), a form change on the forms drawer, the spark's move on the
   *  gauge. The rail's redraw waits for it to land or back out. */
  /** The beats the move in flight answers itself, each against its own move:
   *  a form changed from the sheet during a spark move still plays. */
  busyBeats() {
    const s = this.breechOpen?.stage, f = this.formsOpen?.stage, out = new Set();
    if (s === "feed" || s === "seat") { out.add("load"); out.add("unload"); }
    if (f === "present" || f === "shift") out.add("morph");
    if (this.sparkMove) out.add("spark");
    return out;
  }

  get breechBusy() {
    const s = this.breechOpen?.stage, f = this.formsOpen?.stage;
    return s === "feed" || s === "seat" || f === "present" || f === "shift" || !!this.sparkMove;
  }

  /** Draw what a load in flight held back, once it has landed or backed out. */
  flushHeld() { if (this.held) { this.held = false; this.render(); } }

  /* ── drawers ────────────────────────────────────────────────── */

  drawer(kind) {
    const d = this.drawerOf(kind);
    return d ? { ...d, close: t("GLRAIL.close") } : null;
  }

  drawerOf(kind) {
    const actor = this.subj?.actor, m = this.model;
    if (kind === "rest") return { title: t("GLRAIL.drawer.rest"), body: V.REST(t) };
    if (kind === "macros") {
      const page = ui.hotbar?.page ?? 1;
      return { title: t("GLRAIL.drawer.macros"), body: V.MACROS({ page, slots: macroSlots(game.user.getHotbarMacros(page)) }, t) };
    }
    if (kind === "ranks" && m.deck?.spells) return { title: t("GLRAIL.spell.hand"), note: m.deck.spells.dc != null ? `${t("GLRAIL.skill.dcShort", { dc: m.deck.spells.dc })}` : "", body: V.RANKS(m.deck.spells, t) };
    if (kind === "party") {
      if (!game.user.isGM) return null;
      return { title: t("GLRAIL.call.open"), wide: true, body: this.partyBody() };
    }
    if (kind === "statblock") return m.creature ? { title: m.creature.name, note: t("GLRAIL.drawer.statblock"), wide: true, body: V.STATBLOCK(m.creature, t) } : null;
    if (kind === "foes") return { title: t("GLRAIL.drawer.foes"), note: String(m.foes?.foes?.length ?? 0), body: V.DLIST({ rows: (m.foes?.foes ?? []).map((f) => ({ key: `foe:${f.id}`, act: true, name: f.name, icon: f.img, meta: `${t("GLRAIL.gm.level", { n: f.level })} · ${t(`GLRAIL.disp.${f.disp}`)}`, n: f.hp ? `${f.hp[0]}/${f.hp[1]}` : null })) }, t) };
    if (!actor) return null;
    if (kind === "inventory") return { title: t("GLRAIL.drawer.inventory"), body: V.DLIST({ rows: inventoryRows(actor, t) }, t) };
    if (kind === "effects") return { title: t("GLRAIL.drawer.effects"), body: V.DLIST({ rows: effectRows(actor) }, t) };
    if (kind === "strikes") return { title: t("GLRAIL.drawer.strikes"), body: V.DLIST({ rows: (m.strikes?.list ?? []).map((s) => ({ key: `strike:${s.id}`, act: true, name: s.name, icon: s.img, n: s.variants[m.turnbar?.map ?? 0] ?? s.variants[0], meta: s.damage })) }, t) };
    if (kind === "kit") return this.kitDrawer();
    if (kind === "ded") { const st = dedStagesNow(this); return DEDPANEL(dedicationsAt(m.deds, { map: m.turnbar?.mine ? m.turnbar.map ?? 0 : 0, stages: st }).find((d) => d.id === this.dedPanel) ?? null, t, st[this.dedPanel] ?? {}); }
    if (kind === "medic") return m.medic ? { title: t("GLRAIL.medic.name"), note: esc(t("GLRAIL.medic.note", { mod: `${m.medic.mod < 0 ? "−" : "+"}${Math.abs(m.medic.mod)}` })), body: V.MEDICDRAWER(m.medic, t) } : null;
    if (kind === "explore") return { title: t("GLRAIL.turnbar.chooseActivity"), body: V.DLIST({ rows: (m.turnbar?.activities ?? []).map((a) => ({ key: `explore:${a.id}`, act: true, name: a.name, ...(a.on ? { tag: t("GLRAIL.turnbar.on") } : a.std ? { meta: t("GLRAIL.turnbar.standard") } : {}) })), empty: t("GLRAIL.turnbar.none") }, t) };
    return null;
  }

  /* ── class kits (kits/) ─────────────────────────────────────── */

  /** What playMoments needs to play Panache's instrument: only on the
   *  character's own rail (a player's, never the GM's view of a creature),
   *  with why Panache went out read from the finisher's own chat message,
   *  which this client already holds. */
  panacheFor(model) {
    const actor = this.subj?.actor;
    if (this.subj?.role === "gm" || !actor?.isOwner || model?.kit?.id !== "panache") return {};
    return { panache: this.panache, kit: model.kit, t, cause: () => spendCause(game.messages?.contents?.slice(-8) ?? [], actor.id, { visible: (m) => echoVisible(m, { userId: game.user.id, stream: this.stream }), degreeShown: (m) => this.degreeShown(m) }) };
  }

  /** Open a kit's panel as the drawer: `ammo`, `trophies`, `stances`, or a
   *  weapon's `forms` (with the strike it is on). The chamber's is the
   *  breech, which rises from the gauge with the bolt drawn back. */
  openKit(panel, strike = null, { sel = null, stage = null } = {}) {
    const same = this.open.drawer === "kit" && this.kitPanel?.panel === panel && this.kitPanel?.strike === strike;
    this.fs.open = false; this.peek = null;
    this.kitPanel = same ? null : { panel, strike, fresh: true, stage, sel: sel ?? (panel === "ammo" ? this.lastRound.get(this.subj?.actor?.id) ?? null : null) };
    this.open.drawer = same ? null : "kit";
    /* the breech rises with its own sound; a drawer opens as the rail's do */
    if (!same && panel === "ammo") playKitSound("breech");
    return this.render();
  }

  /** The open-breech key: the chamber of the rail's character, if it has
   *  one. False lets the key fall through to whatever else is bound. */
  openBreech() {
    const actor = this.subj?.actor;
    /* a folded rail draws no drawer: the key is not ours then */
    if (!actor || this.model?.readonly || this.model?.folded || !chamberOf(actor)) return false;
    if (!(this.open.drawer === "kit" && this.kitPanel?.panel === "ammo")) this.openKit("ammo");
    return true;
  }

  closeKit() { if (this.open.drawer === "kit") { this.open.drawer = null; this.kitPanel = null; this.held = false; this.render(); } }

  kitDrawer() {
    const actor = this.subj?.actor, p = this.kitPanel;
    if (!actor || !p) return null;
    if (p.panel === "forms") {
      const weapon = list(actor.system?.actions)[+(p.strike ?? this.model?.kit?.form?.strike)]?.item;
      const forms = weapon ? formsOf(weapon) : null;
      return KITPANEL(this.model?.kit ?? null, "forms", t, { forms, shift: { sel: p.sel, stage: p.stage ?? null } });
    }
    if (p.panel === "spark") return KITPANEL(this.model?.kit ?? null, "spark", t, { spark: { sel: p.sel, loose: this.sparkLoose.has(actor.id) } });
    /* the chamber's panel is the pressed reload weapon's, kit or not */
    if (p.panel === "ammo") {
      const ch = chamberOf(actor, p.strike);
      const breech = { sel: p.sel, stage: p.stage ?? null, fresh: !!p.fresh, fed: p.stage === "feed" && p.fedAt ? Date.now() - p.fedAt : null };
      p.fresh = false;
      return ch ? KITPANEL({ ...ch, tone: this.model?.kit?.id === "chamber" ? this.model.kit.tone : "info" }, "ammo", t, { breech }) : null;
    }
    const kit = this.model?.kit;
    if (p.panel === "stances") return KITPANEL(kit ? { ...kit, flurryAt: this.kitFlurry, stunAt: this.kitStun } : null, "stances", t, { stances: { sel: p.sel, stage: p.stage ?? null } });
    return KITPANEL(kit, p.panel, t);
  }

  /* ── the breech (kits/breech.mjs) ───────────────────────────── */

  get breechOpen() { return this.open.drawer === "kit" && this.kitPanel?.panel === "ammo" ? this.kitPanel : null; }
  /** The open forms drawer, and the open spark list. */
  get formsOpen() { return this.open.drawer === "kit" && this.kitPanel?.panel === "forms" ? this.kitPanel : null; }
  get sparkOpen() { return this.open.drawer === "kit" && this.kitPanel?.panel === "spark" ? this.kitPanel : null; }

  /* ── marking (kits/mark.mjs) ──────────────────────────────── */

  /** Draw the quarry slot in a stage of a mark (`present` with the target's
   *  card, or `deny`); returns the mark, which kits/act.mjs carries on. */
  presentMark({ stage = null, card = null } = {}) {
    if (!this.model?.kit || this.model.readonly || this.model.folded) return null;
    this.marking = { at: Date.now(), stage, card };
    this.render();
    return this.marking;
  }

  /** Draw the EV slot in a stage of an exploit (kits/act.mjs). */
  presentExploit({ stage = null, card = null, why = null } = {}) {
    if (!this.model?.kit || this.model.readonly || this.model.folded) return null;
    this.exploiting = { at: Date.now(), stage, card, ...(why ? { why } : {}) };
    this.render();
    return this.exploiting;
  }

  /** The exploit `p` is over: the slot is the model's again. */
  endExploit(p) { if (p && this.exploiting === p) { this.exploiting = null; this.held = false; this.render(); } }

  /** Mirror's Reflection: one click on the canvas, a space within 15 feet
   *  of `token` the player can see (kits/exploit.mjs inReach), or null on
   *  Escape, a right click or no answer in 30 s. It measures and asks the
   *  canvas; the GM's client decides again. */
  pickSquare(token, range) {
    const stage = canvas?.stage, grid = canvas?.grid;
    if (!token || !stage || !grid) return Promise.resolve(null);
    ui.notifications?.info(t("GLRAIL.kit.thaum.pickSquare"));
    return new Promise((resolve) => {
      let timer = 0;
      const done = (v) => { stage.off("pointerdown", onDown); document.removeEventListener("keydown", onKey, true); clearTimeout(timer); resolve(v); };
      const sq = (pt) => { const o = grid.getOffset(pt); return { col: o.j, row: o.i, o }; };
      const onDown = (e) => {
        if (e.button === 2) return done(null);
        if (e.button !== 0) return;
        const at = sq(e.getLocalPosition(canvas.tokens)), from = sq({ x: token.document.x + 1, y: token.document.y + 1 });
        const c = grid.getCenterPoint(at.o);
        if (!inReach(from, at, { per: Number(canvas.scene?.grid?.distance) || 5, range }) || !canvas.visibility?.testVisibility?.(c, { tolerance: 2 })) { ui.notifications?.warn(t("GLRAIL.kit.thaum.badSquare")); return; }
        e.stopPropagation();
        const tl = grid.getTopLeftPoint(at.o);
        done({ x: tl.x, y: tl.y });
      };
      const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); done(null); } };
      stage.on("pointerdown", onDown);
      document.addEventListener("keydown", onKey, true);
      timer = setTimeout(() => done(null), 30000);
    });
  }

  /** The mark `p` is over: the slot is the model's again. */
  endMark(p) { if (p && this.marking === p) { this.marking = null; this.held = false; this.render(); } }

  /** The face locator's entry for a quarry's art (kits/mark.mjs withEyes),
   *  from its cache, or null. Art not analysed yet is asked for once and
   *  keeps the stylesheet's crop until it lands; the slot is redrawn then
   *  only while nothing is standing or held in the rail. */
  faceOf(src) {
    const e = src ? faceLocator.peek(src) : null;
    if (e !== undefined) return e;
    this.facePending ??= new Set();
    if (!this.facePending.has(src)) {
      this.facePending.add(src);
      faceLocator.request(src).then((found) => {
        if (found && this.root && !this.marking && !this.held && this.model?.kit?.quarry?.img === src) this.render();
      }).catch(() => {});
    }
    return null;
  }

  /* ── the monk's instrument (DRAFT; kits/monk.mjs) ───────────── */

  get stancesOpen() { return this.open.drawer === "kit" && this.kitPanel?.panel === "stances" ? this.kitPanel : null; }
  /** A stance is presented or stamping in the drawer (kits/act.mjs). */
  get stancesBusy() { return !!this.stancesOpen?.stage; }
  /** May this viewer see the roll at all? Foundry's own answer
   *  (`isContentVisible`): a blind roll is hidden from its non-GM author and
   *  a whisper from those it is not sent to, while a GM sees a blind roll
   *  Foundry shows them. Never on the stream login. */
  rollShown(message) { return !this.stream && message?.isContentVisible === true; }
  /** May this viewer see a roll's degree: the roll, and the truth or PF2e's
   *  "show results". */
  degreeShown(message) { return this.rollShown(message) && (seesTruth() || metagame("results")); }
  /** May this viewer see a check's DC (PF2e's own "show DCs", or a DC the
   *  check marks visible)? */
  dcShown(message) { return !this.stream && (seesTruth() || metagame("dcs") || !!message?.flags?.pf2e?.context?.dc?.visible); }

  /** A class kit's hero beat (kits/monk-hero.mjs), on this screen only: never on
   *  the stream login. */
  monkHero(beat, words) { if (this.stream || !this.root) return 0; this.monkHeroes ??= new MonkHero(); return this.monkHeroes.play(this.root, beat, words); }

  /** The Stunning Blows chip waits on its save, or no longer does. */
  kitStunWait(on) { this.kitStun = on ? "wait" : null; D.stunChip(this.root, this.kitStun); }

  /** A saving throw came in: the one Stunning Blows waits for answers the
   *  chip (kits/act.mjs stunSave). Only the watch this rail's own Flurry
   *  armed can match, so another player's save or another rail never does;
   *  never on the stream login (the watcher is not wired there). */
  stunSave(message) { if (this.stream || !this.stunWatch) return; stunSave(this, message).catch((e) => warn("PF2e HUD | stun save", e)); }

  /** A beat played from a press rather than a change of state (Flurry). */
  beat(name) { D.kitBeat(this.root, name); }

  /** One Shot, One Kill was spent by `actor`'s hit: its hero beat, on this
   *  rail only if it is that character's (the watcher is not wired on the
   *  stream login). */
  deedSpent(actor, message = null) {
    if (this.stream || !actor || this.subj?.role === "gm" || this.subj?.actor?.id !== actor.id) return;
    /* a damage roll this viewer may not see does not say it hit */
    if (message && !echoVisible(message, { userId: game.user.id, stream: this.stream })) return;
    playDeedHero(this, this.model?.kit, message);
  }

  /** Aim's mark (and One Shot, One Kill's card) as this viewer may see it:
   *  the token's art and its name as this viewer may say it (the target
   *  plate's rule, targetFor), or null; a token the GM has hidden is
   *  nothing to anyone short of the truth. */
  markOf(uuid) {
    try {
      const doc = fromUuidSync(uuid);
      if (!doc || (doc.hidden && !seesTruth())) return null;
      return { name: nameFor(doc, doc.actor), img: doc.texture?.src ?? doc.actor?.img ?? null };
    } catch { return null; }
  }

  /** A token's name as this viewer may say it. */
  nameOf(tk) { try { return nameFor(tk.document ?? tk, tk.actor); } catch { return ""; } }

  /* ── the finder ─────────────────────────────────────────────── */

  settleFinder() {
    const f = this.root?.querySelector("[data-finder]");
    if (!f) return;
    if (this.fs.settled) f.setAttribute("data-settled", "");
    else setTimeout(() => { this.fs.settled = true; f.setAttribute("data-settled", ""); }, D.token(f, "--gl-d-glide", 900));
    const input = f.querySelector("[data-find]");
    if (input) { input.focus(); const n = input.value.length; input.setSelectionRange(n, n); }
    f.querySelector("[data-k].is-sel")?.scrollIntoView({ block: "nearest" });
  }

  redrawFinder({ slide = false, pinned = null } = {}) {
    const root = this.root, old = root?.querySelector("[data-finder]");
    if (!old) return this.render();
    const from = slide ? old.querySelector("[data-k].is-sel")?.getBoundingClientRect() : null;
    const scroll = old.querySelector(".gph-results")?.scrollTop ?? 0;
    old.insertAdjacentHTML("afterend", V.FINDER(this.finder(), t));
    old.remove();
    const f = root.querySelector("[data-finder]");
    f.querySelector(".gph-results").scrollTop = scroll;
    this.settleFinder();
    this.marks();
    if (from) D.slideSel(f, from);
    if (pinned) for (const b of f.querySelectorAll(`[data-skill-action="${CSS.escape(pinned)}"]`)) b.closest(".gph-fa")?.classList.add("is-pinning");
  }

  openFinder(query = "") {
    if (!this.model?.sk) return;
    this.fs = { ...this.fs, open: true, query, sel: 0, settled: false };
    this.open.drawer = null; this.peek = null;
    this.render();
  }

  closeFinder() {
    const f = this.root?.querySelector("[data-finder]");
    this.fs.open = false;
    if (!f) return;
    f.classList.add("is-closing");
    setTimeout(() => this.render(), D.token(f, "--gl-d-tap", 130));
  }

  async togglePin(id) {
    const actor = this.subj?.actor;
    if (!actor) return;
    const p = new Set(this.pinsOf(actor));
    p.has(id) ? p.delete(id) : p.add(id);
    const pins = [...p];
    this.model = { ...this.model, sk: { ...this.model.sk, pins } };
    this.fs.settled = true;
    this.redrawFinder({ pinned: p.has(id) ? id : null });
    await game.user.setFlag(SUITE_ID, FLAGS.pins, { [actor.id]: pins });
  }

  /* ── peeks ──────────────────────────────────────────────────── */

  showPeek(model, anchor, meta, { again = false } = {}) {
    const root = this.root;
    if (!root || !anchor || !model) return;
    root.querySelector(".gph-peek")?.remove();
    root.querySelectorAll(".is-peek").forEach((x) => x.classList.remove("is-peek"));
    const fly = meta.kind === "skill";
    if (!fly && ["strike", "spell", "action", "item"].includes(meta.kind)) model = { ...model, risks: wordsOf(this.riskOf(`${meta.kind}:${meta.id}`, this.riskNow)?.risks ?? [], t) };
    root.insertAdjacentHTML("beforeend", fly ? V.SKILLFLY(model, t) : V.PEEK(model, t));
    const peek = root.querySelector(".gph-peek");
    if (again) peek.classList.add("is-again");
    (anchor.closest(".gph-held") ?? anchor.closest(".gph-row") ?? anchor).classList.add("is-peek");
    /* a peek says everything its press's tooltip would */
    if (anchor.contains(game.tooltip?.element ?? null)) game.tooltip.deactivate();
    if (fly) D.placeFly(root, anchor, peek); else D.placePeek(root, anchor, peek);
    this.peek = { ...meta, model };
    if (fly) this.marks();
  }

  closePeek() {
    const root = this.root, peek = root?.querySelector(".gph-peek");
    this.peek = null;
    if (!peek) return;
    root.querySelectorAll(".is-peek").forEach((x) => x.classList.remove("is-peek"));
    peek.classList.add("is-closing");
    setTimeout(() => peek.remove(), D.token(peek, "--gl-d-swift", 160));
  }

  enrich(html, item) {
    const TE = foundry.applications?.ux?.TextEditor?.implementation ?? globalThis.TextEditor;
    return safe(() => TE.enrichHTML(html ?? "", { rollData: item?.getRollData?.(), relativeTo: item, secrets: item?.isOwner })).then((s) => s ?? "");
  }

  /** The skill's row of the sheet, as it stands now (the MAP step moves it). */
  flyModel(check) {
    const m = this.model;
    return m?.sk ? K.flyOf(K.finderModel({ ...m.sk, query: "", sel: 0, mode: "exploration", map: m.turnbar?.map ?? 0, t }), check) : null;
  }

  peekSkill(key) {
    if (!key.isConnected || this.fs.open || this.open.drawer) return;
    /* a question the player pressed for (which variant?) is not swapped for
       the key it left the pointer resting on */
    if (this.peek && !HOVER_PEEKS.has(this.peek.kind)) return;
    const check = key.dataset.check;
    this.showPeek(this.flyModel(check), key, { kind: "skill", id: check, anchor: `.gph-ck[data-check="${CSS.escape(check)}"]` });
  }

  /** The target's scale, on rest over its chip in the finder (GM only). */
  peekScale(chip) {
    if (!chip.isConnected || !this.targetScale || !scaleOn()) return;
    const model = scalePeek(this.targetScale, { t });
    if (model) this.showPeek(model, chip, { kind: "scale", id: "target", anchor: SCALE_CHIP });
  }

  async peekStrike(button) {
    const actor = this.subj?.actor, id = button.dataset.strike;
    const row = this.model?.strikes?.list?.find((s) => s.id === id) ?? this.model?.creature?.strikes?.find((s) => s.id === id);
    const strike = id.startsWith("blast:") ? null : list(actor?.system?.actions)[+id];
    const model = strike ? strikePeek(strike, { t, loc, mod: row?.variants?.[0], damage: row?.damage, critical: row?.critical, labels: { weapon: CONFIG.PF2E.weaponTraits } })
      : { name: row?.name ?? "", from: "", lines: [[t("GLRAIL.peek.damage"), row?.damage ?? ""], [t("GLRAIL.peek.critical"), row?.critical ?? ""]].filter(([, v]) => v), actions: [] };
    this.showPeek(model, button, { kind: "strike", id, anchor: `[data-strike="${CSS.escape(id)}"].gph-stn` });
  }

  async peekAction(button) {
    const id = button.dataset.action ?? button.dataset.stance;
    const item = this.subj?.actor?.items?.get(id);
    if (!item) return;
    const text = await this.enrich(item.description ?? item.system?.description?.value, item);
    const attr = button.dataset.stance != null ? "data-stance" : "data-action";
    this.showPeek(actionPeek(item, { t, text }), button, { kind: "action", id, anchor: `[${attr}="${CSS.escape(id)}"]` });
  }

  async peekSpell(card) {
    const ref = this.spellRef(card.dataset.spell);
    if (!ref?.spell) return;
    const text = await this.enrich(ref.spell.description ?? ref.spell.system?.description?.value, ref.spell);
    if (!card.isConnected) return;
    this.showPeek(spellPeek(ref.spell, { t, rank: ref.key, entryName: ref.entry?.name, dc: ref.entry?.statistic?.dc?.value ?? null, text }), card, { kind: "spell", id: card.dataset.spell, anchor: `[data-spell="${CSS.escape(card.dataset.spell)}"]` });
  }

  async peekItem(card) {
    const item = this.subj?.actor?.items?.get(card.dataset.item);
    if (!item) return;
    const text = await this.enrich(item.description ?? item.system?.description?.value, item);
    if (!card.isConnected) return;
    this.showPeek(itemPeek(item, { t, text }), card, { kind: "item", id: item.id, anchor: `.gph-card[data-item="${CSS.escape(item.id)}"]` });
  }

  /* ── presses ────────────────────────────────────────────────── */

  /** `<entry>.<spell>.<rank>.<slot>` → the entry, the spell and where it is cast. */
  spellRef(id) {
    const [entryId, spellId, key, slot] = String(id).split(".");
    const actor = this.subj?.actor;
    const entry = actor?.spellcasting?.get?.(entryId) ?? null;
    const spell = entry?.spells?.get?.(spellId) ?? actor?.items?.get(spellId) ?? null;
    const rank = /^\d+$/.test(key) ? +key : key;
    return { entry, spell, key: rank, slotId: slot === "" || slot == null ? undefined : +slot };
  }

  /** Remember the press a roll answers, so its chat message can echo there. */
  expect(button) {
    const actor = this.subj?.actor;
    if (!actor || !button) return;
    const sel = ["data-strike", "data-variant", "data-dmg", "data-crit", "data-check", "data-skill-action", "data-stat", "data-medic"]
      .filter((a) => button.hasAttribute(a)).map((a) => `[${a}="${CSS.escape(button.getAttribute(a))}"]`).join("");
    this.pending = { actorId: actor.id, at: Date.now(), sel };
  }

  onMessage(message) {
    const now = Date.now(), userId = game.user.id;
    let p = this.pending;
    if (p && answers(message, p, { userId, now })) this.pending = null;
    /* a reroll answers the press its first roll echoed on, for as long as
       a Hero Point may be spent on it */
    else if (isReroll(message) && answers(message, this.lastEcho, { userId, now, within: TIMING.rerollWindow })) p = this.lastEcho;
    else return;
    const e = echoOf(message, { userId, stream: this.stream, degreeShown: seesTruth() || metagame("results"), words: WORDS() });
    if (!e) return;
    /* The message exists seconds before Dice So Nice's dice stop. The press
       is matched now, while it is still the pending one, and the number is
       held until the dice have landed: printed at once it gives the roll
       away under the dice still tumbling. The button is looked up after the
       wait, since the rail may have been redrawn meanwhile. */
    const subject = this.subj?.actor?.id ?? null;
    diceSettled(message).then(() => {
      if ((this.subj?.actor?.id ?? null) !== subject) return;
      const b = p.sel ? this.root?.querySelector(p.sel) : null;
      if (b) { D.echo(b, e); this.lastEcho = { actorId: p.actorId, sel: p.sel, at: Date.now() }; }
    });
  }

  /** The press a Hero Point spent now streaks to: the last roll echoed for
   *  this subject, while a reroll could still answer it. */
  heroAt() {
    const e = this.lastEcho, actor = this.subj?.actor;
    if (!e?.sel || !actor || e.actorId !== actor.id || Date.now() - e.at > TIMING.rerollWindow) return null;
    return this.root?.querySelector(e.sel) ?? null;
  }

/** Who is spending and in which turn, taken when the press lands: PF2e's
   *  dialog may still be open when the subject or the turn moves on. */
  spendCtx() {
    const actor = this.subj?.actor, tb = this.model?.turnbar;
    if (!actor || this.model?.mode !== "encounter" || !tb?.economy) return null;
    const combat = this.combatNow;
    return { actor, combat, turn: this.turnOf(actor), key: turnKey(combat), mine: !!tb.mine, max: tb.economy.max };
  }

  /** A costed press drains the tally; an attack advances the MAP step. A
   *  press that finishes in a later turn spends nothing; one that finishes
   *  after the subject changed spends from its own actor's tally. */
  spend(cost, attack = false, ctx = this.spendCtx()) {
    /* The originating combat, read live: a turn that moved on while PF2e's
       dialog was open has already refilled this tally, and spends nothing. */
    if (!ctx || turnKey(ctx.combat) !== ctx.key) return;
    const before = ctx.turn.map;
    if (!ctx.turn.spend(cost, attack, { mine: ctx.mine, max: ctx.max })) return;
    const tb = this.model?.turnbar;
    if (this.subj?.actor !== ctx.actor || !tb?.economy) return;
    const next = { ...this.model, turnbar: { ...tb, map: tb.mine ? ctx.turn.map : 0, economy: ctx.turn.economy(tb.economy) } };
    /* The skill keys and the finder print attack actions at the MAP step. */
    if (ctx.turn.map !== before && (this.model.deck?.tab === "skills" || this.fs.open)) { this.model = next; this.render(); }
    else this.update(next);
  }

  /** Reload is PF2e Ranged Combat's own action: it takes no weapon, picks
   *  the one to load itself (asking only when several could be), and says
   *  so through its hook when one was. The actions are spent then, against
   *  the turn the press landed in, so a cancelled pick spends nothing. */
  reload(id, b) {
    const s = this.model?.strikes?.list?.find((x) => x.id === id);
    /* PF2e's own ammunition: the chamber's panel, where the round is chosen */
    if (s?.reload?.native) return this.subj?.actor && chamberOf(this.subj.actor, id) ? this.openKit("ammo", id) : this.deny(b);
    if (!s?.reload || !rangedCombat()) return this.deny(b);
    const ctx = this.spendCtx(), actor = this.subj?.actor;
    this.reloading = { ctx, actorId: actor?.id, until: Date.now() + TIMING.rerollWindow };
    return game.pf2eRangedCombat.reload();
  }

  /** The module may load another weapon than the one pressed (it picks), so
   *  the cost is the loaded weapon's own Reload. */
  onReloaded(actor, weapon) {
    const p = this.reloading;
    if (!p || Date.now() > p.until || actor?.id !== p.actorId) return;
    this.reloading = null;
    const n = Number(weapon?.reloadActions ?? actor.items?.get?.(weapon?.id)?.system?.reload?.value);
    if (Number.isInteger(n) && n >= 1 && n <= 3) this.spend(n, false, p.ctx);
  }

  deny(el) { el.classList.remove("is-denied"); void el.offsetWidth; el.classList.add("is-denied"); }

  async onClick(e) {
    const seat = e.target.closest("[data-seat]");
    if (seat && !e.target.closest("button")) return this.pressSeat(seat.dataset.seat);
    const b = e.target.closest("button");
    if (!b || !this.model) return;
    const d = b.dataset, actor = this.subj?.actor, m = this.model;
    if (d.act === "players") { this.playersShown = !this.playersShown; this.dock(); this.schedule(); return; }
    if (m.readonly && !b.matches("[data-drawer],[data-act='fold'],[data-act='close']")) return;
    try {
      if (d.kit) return kitPress(this, d.kit, b, e);
      if (d.medic) return this.pressMedic(d.medic, b, e);
      if (d.ded) return dedPress(this, d.ded, b, e);
      if (d.act === "keep-open") {
        await game.settings.set(SUITE_ID, SETTINGS.keepOpen, !setting(SETTINGS.keepOpen, false));
        return;
      }
      if (d.act === "commands") {
        this.commandsOpen = !this.commandsOpen;
        if (d.page && m.deck.tabs.some((x) => x.key === d.page)) {
          this.viewOf(actor).tab = d.page;
          this.model = { ...m, deck: { ...m.deck, tab: d.page } };
        }
        this.peek = null;
        this.render();
        this.root?.querySelector(d.page ? ".gph-tab.on" : ".gph-reach")?.focus({ preventScroll: true });
        return;
      }
      if (d.act === "fold") { await game.settings.set(SUITE_ID, SETTINGS.folded, !m.folded); return; }
      if (d.act === "close") { if (this.fs.open) this.closeFinder(); else { this.open.drawer = null; this.render(); } return; }
      if (d.act === "frame") return this.frame();
      if (d.act === "pin") return this.toggleHudPin();
      if (d.act === "call-end") return this.endCall();
      if (d.act === "call-all") { this.calls.who = []; return this.redrawParty(); }
      if (d.callWho) { const w = new Set(this.calls.who); if (!w.delete(d.callWho)) w.add(d.callWho); this.calls.who = [...w]; return this.redrawParty(); }
      if (d.callMode) { this.calls.mode = modeOf(d.callMode); return this.redrawParty(); }
      if (d.act === "call-dismiss") { this.calls.in = null; return this.render(); }
      if (d.call) return this.sendCall(d.call);
      if (d.pcheck) return this.secretCheck(d.pcheck, d.actor);
      if (d.answer) {
        const c = this.calls.in?.id === d.answer ? this.calls.in : null;
        /* a player called for two of their characters still owes the other one */
        const rest = (c?.who ?? []).filter((id) => id !== actor?.id);
        this.calls.in = c && rest.length ? { ...c, who: rest } : null;
        const roll = this.check(d.check, e, c?.dc ?? null, c?.mode ?? null); this.render(); return roll;
      }
      if (d.act === "hp") return this.editHp(b);
      if (d.hero) { const n = +d.hero, cur = m.plinth.hero?.[0] ?? 0; return actor.update({ "system.resources.heroPoints.value": cur === n ? n - 1 : n }); }
      if (d.pip != null) { const turn = this.turnOf(actor), tb = m.turnbar; turn.pip(d.pip, tb.economy.max); return this.update({ ...m, turnbar: { ...tb, economy: turn.economy(tb.economy) } }); }
      if (d.explore) return this.explore(d.explore);
      if (d.act === "explore") { this.open.drawer = this.open.drawer === "explore" ? null : "explore"; return this.render(); }
      if (d.act === "raise") { if (b.getAttribute("aria-disabled") === "true") return this.deny(b); const ctx = this.spendCtx(); await game.pf2e.actions.raiseAShield({ actors: [actor], event: e }); return this.spend(1, false, ctx); }
      if (d.tab) { if (d.tab === m.deck.tab) return; const from = m.deck.tabs.findIndex((x) => x.key === m.deck.tab); this.viewOf(actor).tab = d.tab; this.model = { ...m, deck: { ...m.deck, tab: d.tab } }; this.render(); return D.travelTab(this.root, from); }
      if (d.act === "expand") { const tab = m.deck?.tab; if (tab === "skills") return this.openFinder(""); this.open.drawer = tab === "items" ? "inventory" : tab === "spells" ? "ranks" : "effects"; return this.render(); }
      if (d.act === "finder") return this.openFinder("");
      if (d.act === "sheet") return actor?.sheet?.render(true);
      if (d.drawer) { if (d.drawer === "sheet") return actor?.sheet?.render(true); this.fs.open = false; this.open.drawer = this.open.drawer === d.drawer ? null : d.drawer; this.peek = null; return this.render(); }
      if (d.act === "ranks") { this.open.drawer = this.open.drawer === "ranks" ? null : "ranks"; return this.render(); }
      if (d.rankStep) return this.stepRank(+d.rankStep);
      if (d.row) return this.pressRow(d.row, e);
      if (d.foe) return this.controlToken(d.foe);
      if (d.skillAction) return this.useSkillAction(d.skillAction, d.variant != null ? +d.variant : undefined, e, b, null, d.stat ?? null);
      if (d.variant != null && d.strike) {
        if (b.getAttribute("aria-disabled") === "true") return this.deny(b.closest(".gph-stk, .gph-nstk") ?? b);
        this.expect(b);
        const ctx = this.spendCtx();
        await this.strike(d.strike, "attack", +d.variant, e);
        return this.spend(1, true, ctx);
      }
      if (d.dmg) { this.expect(b); return this.strike(d.dmg, "damage", 0, e); }
      if (d.crit) { this.expect(b); return this.strike(d.crit, "critical", 0, e); }
      if (d.act === "peek-strike") return this.peek?.kind === "strike" && this.peek.id === d.strike ? this.closePeek() : this.peekStrike(b);
      if (d.check) { this.expect(b); return this.check(d.check, e); }
      if (d.toggle) { const [domain, option, itemId] = d.toggle.split("|"); const g = m.deck?.actions?.toggles?.find((x) => x.id === d.toggle); return actor.toggleRollOption(domain, option, itemId || null, !g?.on); }
      if (d.reload) return this.reload(d.reload, b);
      if (d.item) { const it = actor.items.get(d.item); if (!it || !(it.system?.quantity > 0)) return this.deny(b); if (this.peek?.kind === "item") this.closePeek(); return it.consume(); }
      if (d.action || d.stance) { const id = d.action ?? d.stance; return this.peek?.kind === "action" && this.peek.id === id ? this.closePeek() : this.peekAction(b); }
      if (d.spell) return this.cast(d.spell, b, e);
      if (d.pa) return this.pressPeek(d.pa, e);
    } catch (err) {
      warn("PF2e HUD | press", err);
      ui.notifications?.warn?.(err?.message ?? String(err));
    }
  }

  /** `dc` is a called check's, where the GM showed it; `mode` is how the
   *  GM asked for a called check to be posted. An open call says so too:
   *  left out, PF2e posts in the player's own chat mode, which may be
   *  private. PF2e reads the event only for its own keys: Ctrl still turns
   *  any roll blind. */
  async check(key, event, dc = null, mode = null) {
    return statisticOf(this.subj?.actor, key)?.roll({ event, ...(dc != null ? { dc: { value: dc, visible: true } } : {}),
      ...(CALL_MODES.includes(mode) ? { messageMode: mode } : {}) });
  }

  /* ── a check the GM calls for (calls.mjs) ───────────────────── */

  /** The call that is out, as the grid and the stack's press draw it. */
  outNow() {
    const out = this.calls.out;
    if (!out || !game.user.isGM) return null;
    const now = Date.now();
    const m = outModel(out, this.partyOf(null, null).map((p) => ({ id: p.actor.id, name: p.actor.name, img: p.actor.img ?? null })), { name: checkName, now });
    for (const x of m.targets) if (x.state === "in" && now - (out.answered.get(x.id)?.seen ?? 0) < 900) x.fresh = true;
    return { ...m, fresh: now - out.at < 900 };
  }

  partyBody() {
    return V.PARTYCHECKS(partyChecks(this.partyOf(null, null), { name: checkName }), t,
      { dc: this.calls.dc, showDc: this.calls.showDc, mode: this.calls.mode, who: this.calls.who, call: this.outNow() });
  }

  /** The grid changed under the GM's hand (a pick, a mode, an answer): its
   *  body is swapped in place. A full draw would rise the drawer again and
   *  lose the scroll, on every press. */
  redrawParty() {
    const body = this.open.drawer === "party" ? this.root?.querySelector("[data-party]")?.parentElement : null;
    if (!body) return this.model ? this.render() : undefined;
    const top = body.scrollTop;
    body.innerHTML = this.partyBody();
    body.scrollTop = top;
    this.tips();
  }

  /** The GM calls for a check. It goes to the players of the called
   *  characters and to nobody else: the server delivers by recipient, each
   *  payload names only that player's own characters, and the stream login
   *  (which holds GM rights) is never one. */
  sendCall(check) {
    if (!game.user.isGM) return;
    const users = game.users.map((u) => ({ id: u.id, active: u.active, isGM: u.isGM, character: u.character?.id ?? null, owns: (id) => !!game.actors.get(id)?.testUserPermission(u, "OWNER") }));
    const targets = callTargets(this.partyOf(null, null), this.calls.who);
    const { to, away } = callRecipients(targets, users);
    const id = foundry.utils.randomID(), at = Date.now(), mode = modeOf(this.calls.mode);
    const payloads = [...to].map(([user, who]) => [user, makeCall({ check, dc: this.calls.dc, showDc: this.calls.showDc, mode, who, id, at })]);
    if (payloads.some(([, call]) => !call)) return;
    if (!payloads.length) return ui.notifications?.info?.(t(targets.length && this.calls.who.length ? "GLRAIL.call.nobodyFor" : "GLRAIL.call.nobody"));
    this.endCall({ quiet: true });
    for (const [user, call] of payloads) emitSocket(FEATURE_ID, call, { recipients: [user] });
    /* the DC is kept as it stood when the call went out: every answer is read against the same number */
    this.calls.out = { id, check, at, mode, dc: dcOf(this.calls.dc), until: at + CALL_LIFE, targets, away, users: [...to.keys()], answered: new Map() };
    this.calls.timer = setTimeout(() => { this.calls.out = null; this.redrawParty(); }, CALL_LIFE);
    this.redrawParty();
  }

  endCall({ quiet = false } = {}) {
    const out = this.calls.out;
    if (!out || !game.user.isGM) return;
    emitSocket(FEATURE_ID, { type: "end", id: out.id }, { recipients: out.users });
    clearTimeout(this.calls.timer);
    this.calls.out = null;
    if (!quiet) this.redrawParty();
  }

  /** A call arrives. It is honoured only from a sender the SERVER names and
   *  who is a GM; the payload's own word for its sender is never read. */
  onCall(payload, attested) {
    if (game.user.isGM || this.stream) return;
    const call = readCall(payload, { fromGM: !!(attested && game.users.get(attested)?.isGM), now: Date.now() });
    if (!call) return;
    if (call.end) { if (this.calls.in?.id !== call.end) return; clearTimeout(this.calls.timer); this.calls.in = null; }
    else {
      clearTimeout(this.calls.timer);
      this.calls.in = call;
      this.calls.fresh = call.id;
      this.calls.timer = setTimeout(() => { this.calls.in = null; if (this.model) this.render(); }, CALL_LIFE);
    }
    if (this.model) this.render();
  }

  /** On the GM's screen: who has rolled the check that was called for, and
   *  what they rolled. The seat is marked as the message arrives; the number
   *  waits for the dice to land, as every result on the rail does. */
  onAnswer(message) {
    const out = this.calls.out;
    if (!out || !game.user.isGM) return;
    const actorId = message.actor?.id ?? message.speaker?.actor ?? null;
    const ctx = message.flags?.pf2e?.context;
    if (!answersCall(out, { actorId, ctx, at: Date.now() }) || out.answered.has(actorId)) return;
    out.answered.set(actorId, { seen: Date.now() });
    this.redrawParty();
    const roll = message.rolls?.[0], total = Number(roll?.total);
    if (!Number.isFinite(total)) return;
    diceSettled(message).then(() => {
      if (this.calls.out !== out) return;
      /* PF2e's own outcome where the roll carried the DC; else the call's DC,
         which never left this screen, by PF2e's rule (core/pf2e-degree). */
      const dc = out.dc, known = DEGREE_KEYS.indexOf(ctx?.outcome);
      const natural = roll.dice?.[0]?.faces === 20 ? Number(roll.dice[0].total) : null;
      const degree = known >= 0 ? known : degreeOf(total, dc, natural) ?? -1;
      out.answered.set(actorId, { seen: Date.now(), total, ...(degree >= 0 ? { degree } : {}) });
      this.redrawParty();
    });
  }

  /** The GM rolls a character's check for them, and nobody else sees it:
   *  PF2e's own GM-only message mode, with no event to turn it public. */
  async secretCheck(check, actorId) {
    if (!game.user.isGM) return;
    const dc = dcOf(this.calls.dc);
    return statisticOf(game.actors.get(actorId), check)?.roll({ messageMode: "gm", ...(dc != null ? { dc: { value: dc } } : {}) });
  }

  async strike(id, what, variant, event) {
    const actor = this.subj?.actor;
    if (id.startsWith("blast:")) {
      const [, element, mr] = id.split(":");
      const eb = new game.pf2e.ElementalBlast(actor);
      const c = list(eb.configs).find((x) => x.element === element);
      const damageType = (list(c?.damageTypes).find((x) => x.selected) ?? list(c?.damageTypes)[0])?.value;
      const melee = mr === "m";
      if (what === "attack") return eb.attack({ element, damageType, melee, mapIncreases: variant, event });
      return eb.damage({ element, damageType, melee, outcome: what === "critical" ? "criticalSuccess" : "success", event });
    }
    const s = list(actor.system?.actions)[+id];
    if (!s) return;
    if (what === "attack") return s.variants?.[variant]?.roll({ event });
    return s[what]?.({ event });
  }

  /** `stat` is the sheet row the press stands in: an action several skills
   *  can roll is rolled with that row's, not with the character's best. */
  async useSkillAction(id, variant, event, button, kind = null, stat = null) {
    /* Every action, whatever the sheet is showing: typing finds an
       exploration action in an encounter, and it must still be pressable. */
    const m = this.model;
    const f = m?.sk ? K.finderModel({ ...m.sk, query: "", sel: 0, mode: "exploration", map: m.turnbar?.map ?? 0, t }) : null;
    const a = (stat ? f?.rows.find((r) => r.key === stat)?.actions.find((x) => x.id === id) : null) ?? f?.actions.find((x) => x.id === id);
    const actor = this.subj?.actor;
    if (!a || !actor) return;
    if (a.locked) { ui.notifications?.info?.(t("GLRAIL.skill.locked", { name: a.name, rank: a.locked })); return; }
    const map = a.attack ? (variant ?? this.model?.turnbar?.map ?? 0) : 0;
    this.expect(button);
    /* Earn Income is PF2e's own dialog, opened for the actor. */
    if (a.slug === "earn-income") return game.pf2e.actions.earnIncome?.(actor);
    const action = game.pf2e.actions.get?.(a.slug);
    /* PF2e refuses to guess between an action's variants (Administer First
       Aid, Create a Diversion, Perform): the press asks which, over itself. */
    const variants = action?.variants ? [...action.variants.values()] : [];
    if (!kind && variants.length > 1) {
      /* pressed in a skill's fly: the question stands where the fly stood */
      const fly = button?.closest?.(".gph-fly");
      if (fly) button = this.root?.querySelector(`.gph-ck[data-check="${CSS.escape(fly.dataset.fly)}"]`) ?? button;
      const anchor = fly ? `.gph-ck[data-check="${CSS.escape(fly.dataset.fly)}"]` : `[data-skill-action="${CSS.escape(a.id)}"]${stat ? `[data-stat="${CSS.escape(stat)}"]` : ""}`;
      return this.showPeek({ name: a.name, from: `${a.skill.name} ${(a.mapMod ?? a.skill.mod) < 0 ? "−" : "+"}${Math.abs(a.mapMod ?? a.skill.mod)}`,
        actions: variants.map((x) => ({ id: `variant:${x.slug}`, label: game.i18n.localize(x.name ?? x.slug), ...(a.cost != null ? { cost: a.cost } : {}) })) },
        button, { kind: "variant", id: a.id, stat, anchor });
    }
    const ctx = this.spendCtx();
    /* Treat Wounds names the targeted patients, so their immunity lands (medicine.mjs) */
    if (a.slug === "treat-wounds" && action) { await treatWounds({ healer: actor, event, statistic: a.skill.slug }); return this.spend(a.cost, false, ctx); }
    if (action) await action.use({ actors: [actor], statistic: a.skill.slug, event, ...(kind ? { variant: kind } : {}), ...(a.attack ? { multipleAttackPenalty: mapArg(map, a.mapStep) } : {}) });
    else {
      const legacy = game.pf2e.actions[camel(a.slug)];
      if (typeof legacy !== "function") { warn(`PF2e HUD | PF2e has no action "${a.slug}"`); return; }
      await legacy({ actors: [actor], skill: a.skill.slug, event });
    }
    this.spend(a.cost, a.attack, ctx);
  }

  async cast(id, card, event) {
    const ref = this.spellRef(id);
    if (!ref.entry || !ref.spell) return;
    if (card.closest(".gph-card.is-spent")) return this.deny(card);
    const ctx = this.spendCtx();
    /* Only a prepared slot is used up by its cast (a prepared cantrip is not);
       every other card stays in
       the hand, so it is played rather than thrown away. */
    await D.castCard(card, { leaves: ref.key !== "c" && ref.slotId != null });
    try {
      await ref.entry.cast(ref.spell, { ...(typeof ref.key === "number" ? { rank: ref.key } : {}), ...(ref.slotId != null ? { slotId: ref.slotId } : {}) });
    } finally {
      /* the hand redraws without a spent card a frame or two later; a cast
         that changed nothing (cancelled, refused) gets its card back */
      setTimeout(() => D.uncastCard(card), TIMING.cardReturn);
    }
    this.spend(card.dataset.cost ?? null, hasAttack(ref.spell), ctx);
  }

  async pressPeek(pa, event) {
    const p = this.peek, actor = this.subj?.actor;
    if (!p || !actor) return;
    if (p.kind === "spell") {
      const ref = this.spellRef(p.id);
      if (pa === "cast") { const card = this.root?.querySelector(p.anchor); this.closePeek(); return card ? this.cast(p.id, card, event) : null; }
      if (pa === "post") { this.closePeek(); return ref.spell?.toMessage(event); }
    }
    if (p.kind === "action") {
      const item = actor.items.get(p.id);
      this.closePeek();
      /* The gauge and the Actions tab share one check and one frequency. */
      if (pa === "use" && item && item.id === this.model?.kit?.ev?.id) {
        return kitPress(this, "exploit", this.root?.querySelector('[data-kit="exploit"]') ?? document.createElement("button"), event);
      }
      /* Battle Medicine goes straight to the check (medicine.mjs), on the target */
      if (pa === "use" && featMatches(item?.slug, "battle-medicine") && this.model?.medic) return this.pressMedic("bm", this.root?.querySelector('[data-medic="bm"]') ?? document.createElement("button"), event);
      if (pa === "use") { const ctx = this.spendCtx(); await useHeld(item, () => game.pf2e.rollItemMacro(item.uuid, event)); return this.spend(costOf(item), hasAttack(item), ctx); }
      if (pa === "post") return item?.toMessage(event);
    }
    if (p.kind === "item") {
      const item = actor.items.get(p.id);
      this.closePeek();
      if (pa === "use") return item && item.system?.quantity > 0 ? item.consume() : null;
      if (pa === "post") return item?.toMessage(event);
    }
    if (p.kind === "variant" && pa.startsWith("variant:")) {
      const button = this.root?.querySelector(p.anchor);
      this.closePeek();
      return this.useSkillAction(p.id, undefined, event, button, pa.slice(8), p.stat ?? null);
    }
    if (p.kind === "strike" && pa === "post") { const s = list(actor.system?.actions)[+p.id]; this.closePeek(); return s?.item?.toMessage(event); }
  }

  async pressRow(row, event) {
    const actor = this.subj?.actor;
    const [kind, ...rest] = row.split(":");
    const id = rest.join(":");
    if (kind === "rank") { this.viewOf(actor).rank = /^\d+$/.test(id) ? +id : id; this.open.drawer = null; return this.schedule(); }
    if (kind === "rest") { this.open.drawer = null; this.render(); return game.pf2e.actions.restForTheNight({ actors: [actor] }); }
    if (kind === "macro") return game.macros.get(id)?.execute();
    /* Foundry's own hotbar pages; its render hook redraws the drawer. */
    if (kind === "page") return ui.hotbar?.cyclePage?.(+id);
    if (kind === "foe") return this.controlToken(id);
    if (kind === "explore") { this.open.drawer = null; return this.explore(id); }
    if (kind === "strike") { const s = this.model?.strikes?.list?.find((x) => x.id === id); this.open.drawer = null; this.render(); const ctx = this.spendCtx(); await this.strike(id, "attack", this.model?.turnbar?.map ?? 0, event); return s ? this.spend(1, true, ctx) : null; }
    if (kind === "i") { const it = actor?.items?.get(id); if (!it) return; return it.type === "consumable" ? it.consume() : it.toMessage(event); }
  }

  stepRank(step) {
    const actor = this.subj?.actor, sp = this.model?.deck?.spells;
    if (!sp) return;
    const i = sp.ranks.findIndex((r) => r.key === sp.rank), j = Math.max(0, Math.min(sp.ranks.length - 1, i + step));
    if (i === j) return;
    this.viewOf(actor).rank = sp.ranks[j].key;
    this.model = { ...this.model, deck: { ...this.model.deck, spells: { ...sp, rank: sp.ranks[j].key } } };
    this.render();
  }

  async explore(id) {
    const actor = this.subj?.actor;
    if (!actor) return;
    if (String(id).startsWith(STD_EXPLORE)) return this.exploreStandard(actor, String(id).slice(STD_EXPLORE.length));
    const now = list(actor.system?.exploration);
    return actor.update({ "system.exploration": now.includes(id) ? [] : [id] });
  }

  /** A standard activity the character does not carry yet: copied from
   *  PF2e's Actions compendium onto the sheet (with its source, as a drag
   *  from the compendium would), then set as what they are doing. */
  async exploreStandard(actor, slug) {
    const std = STANDARD_EXPLORATION.find((x) => x.slug === slug);
    if (!std) return;
    const pack = game.packs.get(EXPLORE_PACK);
    const doc = (await pack?.getDocument(std.id)) ?? (await pack?.getDocuments({ "system.slug": slug }))?.[0] ?? null;
    if (!doc) { warn(`PF2e HUD | no "${slug}" in ${EXPLORE_PACK}`); return; }
    const data = game.items.fromCompendium ? game.items.fromCompendium(doc) : doc.toObject();
    const [made] = await actor.createEmbeddedDocuments("Item", [data]);
    if (made) await actor.update({ "system.exploration": [made.id] });
  }

  controlToken(id) {
    if (!STAYS.has(this.open.drawer)) this.open.drawer = null;
    return this.pick(canvas?.tokens?.get(id));
  }

  /** Take a token in hand from its card. One the screen is not showing is
   *  brought into view, since the card was the only way to find it. */
  pick(tk) {
    if (!tk) return;
    tk.control({ releaseOthers: true });
    const c = tk.center, at = c ? canvas.clientCoordinatesFromCanvas?.(c) : null;
    const mid = document.getElementById("ui-middle")?.getBoundingClientRect?.();
    const box = mid?.width ? mid : { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
    const rail = this.root?.querySelector(".gph-rail")?.getBoundingClientRect?.();
    if (at && (at.x < box.left || at.x > box.right || at.y < box.top || at.y > (rail?.top ?? box.bottom))) canvas.animatePan({ x: c.x, y: c.y });
  }

  /** A card in the GM's hand and a party seat stand for a token: resting on
   *  one lights that token on the canvas, as the combat tracker's rows do. */
  hoverToken(el, event = { buttons: 0 }) {
    let tk = null;
    if (el && canvas?.ready) tk = (el.dataset.foe ? canvas.tokens?.get(el.dataset.foe) : game.actors?.get(el.dataset.seat)?.getActiveTokens?.()[0]) ?? null;
    if (tk && !(tk.visible && tk._canHover?.(game.user, event) !== false)) tk = null;
    if (tk === this.hovered) return;
    const was = this.hovered;
    this.hovered = tk;
    if (was && !was.destroyed) was._onHoverOut?.(event);
    if (tk && !tk.controlled) tk._onHoverIn?.(event, { hoverOutOthers: true });
  }

  /** The Hit Point numeral opens its field. What is typed goes the way the
   *  token HUD's own field goes: a change through PF2e's `applyDamage`
   *  (temporary Hit Points first, dying and wounded after), a total as a
   *  plain update. Refused text shakes the field and stays. */
  editHp(b) {
    const actor = this.subj?.actor, meter = b.closest("[data-meter]");
    if (!actor?.isOwner || !meter) return;
    D.editMeter(meter, {
      label: t("GLRAIL.hp.field"),
      onCommit: (text) => {
        const e = S.hpEntry(text);
        if (!e) return false;
        this.applyHp(actor, e).catch((err) => { warn("PF2e HUD | hit points", err); ui.notifications?.warn?.(err?.message ?? String(err)); });
        return true;
      },
    });
  }

  async applyHp(actor, e) {
    if (e.delta != null) return e.delta ? actor.modifyTokenAttribute("attributes.hp", e.delta, true, true) : null;
    const max = Number(actor.system?.attributes?.hp?.max);
    return actor.update({ "system.attributes.hp.value": Math.max(0, Number.isFinite(max) && max > 0 ? Math.min(max, e.set) : e.set) });
  }

  pressSeat(id) {
    const a = game.actors.get(id);
    if (!a) return;
    if (game.user.isGM) { const tk = a.getActiveTokens?.()[0]; if (tk) return this.pick(tk); }
    if (a.testUserPermission(game.user, "OBSERVER")) return a.sheet?.render(true);
  }

  frame() {
    const actor = this.subj?.actor, p = this.root?.querySelector("[data-plinth]");
    if (!actor || !p) return;
    /* the frame names the picture it was made on (read.mjs `frameFor`) */
    const src = artSrc(this.model.plinth);
    D.framePlinth(p, this.model.plinth.frame, { rest: restFrame(actor, this.subj?.token), onCommit: (f) => actor.setFlag(SUITE_ID, FLAGS.frame, { x: f.x, y: f.y, scale: f.scale, src }) });
  }

  /* ── pointer and keys ───────────────────────────────────────── */

  onInput(e) {
    /* the GM's DC and whether players see it: kept, never redrawn under the caret */
    if (e.target.matches?.("[data-call-dc]")) { this.calls.dc = e.target.value; return; }
    if (e.target.matches?.("[data-call-show]")) { this.calls.showDc = !!e.target.checked; return; }
    const inp = e.target.closest("[data-find]");
    if (!inp) return;
    if (!this.fs.open) return this.openFinder(inp.value);
    this.fs = { ...this.fs, query: inp.value, sel: 0, settled: true };
    this.redrawFinder();
  }

  onContext(e) {
    const c = e.target.closest("[data-finder] .gph-fa");
    if (!c) return;
    e.preventDefault();
    this.togglePin(pressOf(c).dataset.skillAction);
  }

  /** Foundry's tooltip opens beside the press it is about (D.tipSide), never
   *  over the row above it. A direction the markup states (the fly's) wins;
   *  the one written here is marked, so it is decided again where the press
   *  stands now. Every titled press the pointer entered is sided (a pin icon
   *  inside a titled action), since Foundry hears each one's pointerenter. */
  sideTip(e) {
    const SEL = "[data-tooltip-text], [data-tooltip]";
    for (let tip = e.target.closest?.(SEL); tip && this.el?.contains(tip); tip = tip.parentElement?.closest(SEL)) {
      const own = tip.closest("[data-tooltip-direction]");
      if (own && !own.hasAttribute("data-gph-tip")) return;
      tip.dataset.tooltipDirection = D.tipSide(tip.getBoundingClientRect(), window.innerWidth);
      tip.dataset.gphTip = "";
    }
  }

  onOver(e) {
    this.sideTip(e);
    const tc = e.target.closest(TOKEN_CARD);
    if (tc) this.hoverToken(tc, e);
    /* the pointer reached the peek: a card or key it crossed on the way
       does not swap it */
    if (e.target.closest(".gph-peek")) return void clearTimeout(this.peekT);
    const chip = e.pointerType === "touch" ? null : e.target.closest(SCALE_CHIP);
    if (chip) {
      if (this.peek?.kind === "scale") return void clearTimeout(this.peekT);
      clearTimeout(this.peekT);
      this.peekT = setTimeout(() => this.peekScale(chip), TIMING.peekOpen);
      return;
    }
    const c = e.target.closest(HOVER_CARD);
    /* a finger's press is the check; only a pointer that can rest opens the fly */
    const k = c || e.pointerType === "touch" ? null : e.target.closest(SKILL_KEY);
    if (k && !this.fs.open) {
      if (this.peek?.kind === "skill" && this.peek.id === k.dataset.check) return void clearTimeout(this.peekT);
      clearTimeout(this.peekT);
      /* with one fly up, the next key's follows at once: the pointer is reading */
      this.peekT = setTimeout(() => this.peekSkill(k), this.peek?.kind === "skill" ? TIMING.peekOpen : TIMING.flyOpen);
      return;
    }
    if (!c || this.fs.open) return;
    clearTimeout(this.peekT);
    this.peekT = setTimeout(() => (c.dataset.spell ? this.peekSpell(c) : this.peekItem(c)), TIMING.peekOpen);
  }

  onOut(e) {
    if (e.target.closest(TOKEN_CARD) && !e.relatedTarget?.closest?.(TOKEN_CARD)) this.hoverToken(null, e);
    if (!e.target.closest(`${HOVER_CARD}, ${SKILL_KEY}, ${SCALE_CHIP}, .gph-peek`)) return;
    clearTimeout(this.peekT);
    this.peekT = setTimeout(() => { if (HOVER_PEEKS.has(this.peek?.kind) && !this.el?.querySelector(`.gph-peek:hover, :is(${HOVER_CARD}, ${SKILL_KEY}, ${SCALE_CHIP}):hover`)) this.closePeek(); }, TIMING.peekClose);
  }

  /** The wheel over the spell dial or the hand turns the rank, one step a
   *  gesture. Nowhere else on the rail does the wheel mean anything. */
  onWheel(e) {
    if (!e.target.closest?.(".gph-dial, .gph-deck[data-tab='spells'] .gph-fan") || !this.model?.deck?.spells || this.fs.open) return;
    e.preventDefault();
    if (!e.deltaY) return;
    /* A gesture is a run of events with no gap of wheelStep in it: every
       event extends it, and only the first one steps. */
    const now = Date.now(), quiet = now - this.wheelAt >= TIMING.wheelStep;
    this.wheelAt = now;
    if (!quiet) return;
    this.closePeek();
    this.stepRank(e.deltaY > 0 ? 1 : -1);
  }

  /** A press anywhere off the rail puts a drawer or a peek away. The finder
   *  stays: targeting a token on the canvas is part of using it. */
  onOutside(e) {
    if (!this.root || (!this.peek && !this.open.drawer)) return;
    if (e.target?.closest?.("#gph-host :is(.gph-rail, .gph-stack, .gph-drawer, .gph-peek, .gph-finder)")) return;
    this.closePeek();
    /* The stat block is read while the GM picks creatures on the canvas. */
    if (this.open.drawer && !STAYS.has(this.open.drawer)) { this.open.drawer = null; this.render(); }
  }

  onKey(e) {
    if (!this.root || !this.model) return;
    const inField = e.target.closest?.("[data-find]");
    const eat = () => { e.preventDefault(); e.stopPropagation(); };
    if (this.fs.open) {
      /* Every key the sheet draws, in reading order: a row's check, then
         its actions. Left and right step along; up and down change row. */
      const cards = [...this.root.querySelectorAll("[data-finder] [data-k]")];
      const go = (i) => { this.fs.sel = Math.max(0, Math.min(cards.length - 1, i)); this.fs.settled = true; return this.redrawFinder({ slide: true }); };
      if (e.key === "Escape") { eat(); return this.closeFinder(); }
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") { if (inField && e.target.value) return; eat(); return go(this.fs.sel + (e.key === "ArrowRight" ? 1 : -1)); }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        eat();
        const rows = [...this.root.querySelectorAll("[data-finder] .gph-skrow")].filter((r) => r.querySelector("[data-k]"));
        const at = rows.findIndex((r) => r.contains(cards[this.fs.sel]));
        const first = rows[Math.max(0, Math.min(rows.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)))]?.querySelector("[data-k]");
        return first ? go(+first.dataset.k) : undefined;
      }
      const c = cards[this.fs.sel], free = !inField || !e.target.value;
      if (e.key === "Enter") { eat(); if (c) pressOf(c).click(); return; }
      if (/^[123]$/.test(e.key) && free) { const step = c?.querySelector(`[data-variant="${+e.key - 1}"]`); if (step) { eat(); step.click(); } return; }
      if ((e.key === "p" || e.key === "P") && free) { const id = c ? pressOf(c).dataset.skillAction : null; if (id) { eat(); this.togglePin(id); } return; }
      return;
    }
    if (inField) return;
    /* "/" opens the finder only from the canvas: never while somebody types elsewhere. */
    const typing = e.target.closest?.("input, textarea, select, [contenteditable='true'], .editor");
    if (e.key === "/" && !typing && this.model.sk && !e.ctrlKey && !e.metaKey && !e.altKey) { eat(); return this.openFinder(""); }
    /* Escape puts away what is open and stops there: left to Foundry it
       would also release the controlled token, and the rail with it. */
    /* a thrall's square being picked: Escape stops picking, and nothing is spent */
    if (e.key === "Escape" && this.dedCancel) { eat(); this.dedCancel(); return; }
    if (e.key === "Escape" && (this.peek || this.open.drawer)) { eat(); this.closePeek(); if (this.open.drawer) { this.open.drawer = null; this.render(); } }
  }
}

/** A sheet key's own press: the key itself, or — where an attack-trait
 *  action carries its MAP steps beside it — the button with its name. */
const pressOf = (key) => (key.matches("button") ? key : key.querySelector("button"));

/** For the check tool and the docs: the skill catalogue's slugs, and PF2e's
 *  sixteen skills, are what the host addresses PF2e with. */
export const ADDRESSES = Object.freeze({ skills: SKILLS, actions: K.SKILL_ACTIONS.map((a) => a.slug) });
