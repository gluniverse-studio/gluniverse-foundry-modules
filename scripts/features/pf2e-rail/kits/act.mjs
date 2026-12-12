/**
 * PF2e HUD — class kits, the presses and the watcher. The Foundry half of
 * the kits: every `data-kit` press the gauge and the panels draw, the one
 * thing the kits do without a press (Panache from a bravado roll, spent by a
 * finisher), and the beats' sounds.
 *
 * Every press is PF2e's own entry point, as the rail's are:
 *   - an action is USED through `game.pf2e.rollItemMacro` (PF2e's
 *     `createUseActionMessage`: the card, the frequency spent), and a self
 *     effect it names is applied as the card's own button would;
 *   - a toggle through `actor.toggleRollOption` (with its suboption);
 *   - a round is loaded with `weapon.attach(ammo, { quantity, stack })`, as
 *     PF2e's own reload window does, and unloaded with `subitem.detach()`.
 *     The press only PRESENTS the round on the breech (`breechStage`, "feed");
 *     it is seated by the `load` beat, which PF2e's own change causes, and a
 *     load PF2e refuses backs the round out (`breechStage`, null);
 *   - a quarry is a TokenMark rule (`target:mark:quarry`), which the slayer's
 *     own modifiers test, on an effect the character owns. The press only
 *     PRESENTS the target in the gauge's quarry slot (`presentMark`,
 *     "present"); it is committed once the effect exists (`commitMark`),
 *     and a mark that never lands lets the target go (`refuseMark`).
 * A weapon's form is the one write PF2e has no road for: the form's own
 * fields on the same weapon (kits/read.mjs formPatch), so its id, runes and
 * every rule that points at it (an ikon) survive the change.
 *
 * Costs are spent on the rail's own tally, against the turn the press landed
 * in (host.spend), exactly as the rail's other presses.
 */
import { SUITE_ID, warn } from "../../../core/const.mjs";
import { diceSettled } from "../../../core/dice-wait.mjs";
import { FORMS_FLAG, FORM_FLAG, QUARRY_FLAG, QUARRY_SLUG, chamberOf, deedSpends, formCopies, formOfSource, formPatch, formsOf, flurryStrike, kitOf, sparkOf } from "./read.mjs";
import { KIT_LEVELS, KIT_SOUNDS, heroCues, kitCues, readCues } from "./moments.mjs";
import { CHOOSE_POLL, CHOOSE_SETTLE, CHOOSE_WAIT, DENY as EV_DENY, EV_FLAG, EV_MARK, EV_MODULE, EV_SOURCES, EXPLOIT, INTENSIFY_FLAG, PRESENT as EV_PRESENT, READ, REFLECTION_FLAG, REFLECT_RANGE, WISP, heldOf, inReach, shatterFormula } from "./exploit.mjs";
import { esotericCheck, exploitDC, exploitEffect, readingFor } from "./ev-rules.mjs";
import { chooseExploit } from "./ev-choice.mjs";
import { authorityGM, isAuthority } from "../../../core/gm-authority.mjs";
import { emitSocket, onSocket } from "../../../core/socket.mjs";
import { escapeHTML as esc } from "../../../core/util.mjs";
import { RELOAD } from "./breech.mjs";
import { HOLD } from "./hold.mjs";
import { DEED_HERO, deedDamage, deedPrecision, deedTarget } from "./deed.mjs";
import { KILLCARD } from "./view.mjs";
import { DENY, HERO, MARK, PRESENT, SCENT } from "./mark.mjs";
import { MONK, STUN_WATCH } from "./monk.mjs";
import { SHIFT } from "./shift.mjs";
import { SEAT, TRANSCEND } from "./spark.mjs";
import { turnKey } from "../turn.mjs";
import { actorInCombat, freqLeft, useHeld } from "../../../core/pf2e-frequency.mjs";
import { seesTruth } from "../../pf2e-odds/view.mjs";
import { cardModel } from "./card.mjs";
import { costGlyph } from "../icons.mjs";
import { armOneShot, stealthInitiative } from "../../../core/pf2e-osok.mjs";
import * as D from "../drive.mjs";

export const PANACHE_UUID = "Compendium.pf2e.feat-effects.Item.uBJsxCzNhje8m8jj";
export const KIT_VOLUME = "ph.kitVolume";

const list = (v) => (Array.isArray(v) ? v : v ? Array.from(v) : []);
const t = (k, d) => (d ? game.i18n.format(k, d) : game.i18n.localize(k));

/* ── sound ──────────────────────────────────────────────────────── */

/* The kits are silent for now: the owner found the sounds distracting at
   the table. The cues, assets and volume setting stay; flip this to bring
   them back. */
export const KIT_SFX = false;

/** A beat's sound, on this client, at this client's kit volume. */
export function playKitSound(beat) {
  if (!KIT_SFX) return;
  const src = KIT_SOUNDS[beat];
  let volume = 0.5;
  try { volume = Number(game.settings.get(SUITE_ID, KIT_VOLUME)); } catch { /* unregistered: the default */ }
  volume = Math.min(1, volume * (KIT_LEVELS[beat] ?? 1));
  if (!src || !(volume > 0)) return;
  try {
    const AH = foundry.audio?.AudioHelper ?? globalThis.AudioHelper;
    AH?.play?.({ src: `modules/${SUITE_ID}/${src}`, volume, autoplay: true, loop: false }, false);
  } catch (e) { warn("PF2e HUD | kit sound", e); }
}

/* ── shared moves ───────────────────────────────────────────────── */

/** Use an action or feat as the sheet does: its card, its frequency. */
export async function useItem(item, event) {
  if (!item) return null;
  /* out of combat a turn or round frequency spends nothing (core/pf2e-frequency.mjs) */
  return useHeld(item, () => game.pf2e.rollItemMacro(item.uuid, event));
}

/** Apply the self effect an action names, unless the character has it. */
export async function applySelfEffect(actor, item, { renew = false, mark = null } = {}) {
  const uuid = item?.system?.selfEffect?.uuid;
  if (!uuid) return null;
  const had = list(actor.itemTypes?.effect).find((e) => (e.sourceId ?? e._stats?.compendiumSource) === uuid);
  /* Aim marks one creature at a time: a new Aim replaces the old mark */
  if (had && !renew) return had;
  if (had) await had.delete();
  const src = await fromUuid(uuid);
  if (!src) return null;
  const data = src.toObject();
  delete data._id;
  /* a TokenMark the effect leaves open names the creature aimed at */
  if (mark) for (const r of list(data.system?.rules)) if (r?.key === "TokenMark" && !r.uuid) r.uuid = mark;
  return (await actor.createEmbeddedDocuments("Item", [data]))?.[0] ?? null;
}

const splitToggle = (id) => { const [domain, option, itemId] = String(id).split("|"); return { domain, option, itemId: itemId || null }; };
export const setToggle = (actor, id, on, sub) => {
  const { domain, option, itemId } = splitToggle(id);
  return sub ? actor.toggleRollOption(domain, option, itemId, on, sub) : actor.toggleRollOption(domain, option, itemId, on);
};

/* ── the chamber ────────────────────────────────────────────────── */

const loadedOf = (weapon) => list(weapon?.subitems?.contents ?? weapon?.subitems).filter((s) => s?.type === "ammo" || s?.isAmmoFor?.(weapon));

/** Load one round of `ammo` into `weapon`, emptying a full chamber first,
 *  and post PF2e's Interact (Reload) line in an encounter. */
export async function loadRound(actor, weapon, ammo) {
  if (!weapon || !ammo || !(ammo.quantity > 0)) return false;
  const capacity = weapon.system?.ammo?.capacity ?? 1;
  const strike = list(actor.system?.actions).find((s) => s?.item?.id === weapon.id);
  /* PF2e's `remaining` is the room left in the chamber, not the rounds */
  const room = strike?.ammunition?.remaining ?? capacity;
  const loaded = loadedOf(weapon);
  /* a full chamber, or one holding another kind of round, is emptied first
     (detach puts unspent rounds back in the pack) */
  if (loaded.length && (room <= 0 || loaded.some((s) => s.name !== ammo.name))) for (const s of loaded) await s.detach({ skipConfirm: true });
  const took = await weapon.attach(ammo, { quantity: 1, stack: true });
  /* seated is what the weapon now holds, not what was asked for: PF2e can
     answer false, or resolve having attached nothing */
  const now = actor.items?.get?.(weapon.id) ?? weapon;
  if (took === false || !loadedOf(now).some((s) => s.name === ammo.name && (s.quantity ?? 0) > 0)) return false;
  /* the line in chat is told apart: a round already in the weapon stays seated */
  if (game.combat) {
    try {
      const token = actor.getActiveTokens(false, true).shift();
      await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor, token }),
        content: `<p>${t("GLRAIL.kit.chamber.reloadedChat", { actor: actor.name, weapon: weapon.name, ammo: ammo.name })}</p>`,
        style: CONST.CHAT_MESSAGE_STYLES.EMOTE,
      });
    } catch (e) { warn("PF2e HUD | reload line", e); }
  }
  return true;
}

/* ── the breech (kits/breech.mjs) ───────────────────────────────────
   Where a load stands on the open breech. `host` is the RailHost, or the
   preview's stand-in for it: `root`, `breechOpen` (the open ammo panel's
   state, or null), `closeKit()`, `lastRound` (a Map by actor id). */

const reloadMs = (host) => D.token(host.root, RELOAD.length, RELOAD.fallback);

/** Put the open breech in a stage of the load, or back out of it (`null`).
 *  The stage is the panel's own state, so a redraw mid-load draws it where
 *  it stands. */
export function breechStage(host, stage, id = null) {
  const p = host.breechOpen;
  if (!p) return;
  p.stage = stage;
  p.fedAt = stage === "feed" ? Date.now() : null;
  if (id) p.sel = id;
  D.breechStage(host.root, stage);
  if (stage === "feed") playKitSound("feed");
  /* backed out: what the rail held back while the round was in flight */
  if (!stage) host.flushHeld?.();
}

/** PF2e seated the round this panel `p` presented: it snaps home
 *  and the breech goes back down. Driven by PF2e's answer to the press, for
 *  that weapon and that round, never by a diff (which cannot say whose round
 *  it was: another client's, a second weapon's). Nothing if `p` is no longer
 *  the open breech or is not presenting. */
export function seatBreech(host, p) {
  if (!p || host.breechOpen !== p || p.stage !== "feed") return;
  D.breechHand(host.root);
  const r = D.kitBeat(host.root, "load"), wait = r?.wait ?? 0, ms = r?.ms ?? reloadMs(host);
  /* a breech closed or replaced before the snap is silent from then on;
     the settle is heard once the seated breech has gone down (p.landed) */
  const cue = (id) => { if (host.breechOpen === p || p.landed) playKitSound(id); };
  for (const [id, at] of kitCues("load", { long: true })) { if (wait + at * ms > 0) setTimeout(() => cue(id), wait + at * ms); else cue(id); }
  /* the lock catches the light: the scope's glint on the round's end,
     measured as it stands then, only while that breech is still up */
  setTimeout(() => {
    if (host.breechOpen !== p) return;
    const tip = D.breechTip(host.root), panel = host.root?.querySelector?.(".gph-breech");
    if (tip && host.scope?.play(host.root, "seat", { ...tip, tone: toneOf(panel) })) panel.dataset.gl = "";
  }, wait + ms * RELOAD.lock);
  breechSeated(host, wait);
}

/** The `load` beat played on the open breech (drive.mjs kitBeat, `long`):
 *  the round is home, and the breech goes back down into the gauge, which
 *  takes the round as it lands. `wait` is what was left of the feed when
 *  PF2e answered (drive.mjs breechWait). Timers, never frames. */
export function breechSeated(host, wait = 0) {
  const p = host.breechOpen;
  if (!p) return;
  p.stage = "seat";
  const ms = reloadMs(host);
  setTimeout(async () => {
    if (host.breechOpen !== p) return;
    await D.sinkBreech(host.root, ms * (RELOAD.land - RELOAD.sink));
    if (host.breechOpen !== p) return;
    p.landed = true;
    host.closeKit();
    D.kitBeat(host.root, "load");
  }, wait + ms * RELOAD.sink);
}

/* ── Aim's card (kits/hold.mjs) ─────────────────────────────────────
   Aim in flight. `host.aimHold` is the press's own state ({ stage, name,
   img, fresh }), drawn on the gauge by the view (kits/read.mjs aimed),
   and the rail's redraw is held while it stands (as the breech's). */

const holdMs = (host) => D.token(host.root, HOLD.length, HOLD.fallback);

/** Aim at the one targeted creature: the tag stands presented, with the
 *  mark's name, while PF2e is asked; it fills only on PF2e's answer (the
 *  effect is on the character), and shakes off if there is none.
 *  Aiming again, at a new mark, replaces the effect (one mark at a time). */
async function takeAim(host, actor, k, event, ctx, deny) {
  const item = actor.items.get(k?.aim?.id);
  if (!item || host.kitBusy || host.aimHold) return deny();
  const targets = [...(game.user.targets ?? [])].filter((tk) => tk.actor && tk.actor !== actor);
  if (targets.length !== 1) { ui.notifications?.info(t("GLRAIL.kit.chamber.needTarget")); return deny(); }
  const tk = targets[0];
  /* the mark as this viewer may see it (host.markOf, the target plate's
     rule): a token the GM hid is a faceless card */
  const seen = host.markOf?.(tk.document?.uuid) ?? null;
  const hold = { stage: "present", name: seen?.name ?? "", img: seen?.img ?? null, fresh: true };
  host.aimHold = hold;
  host.render();
  hold.fresh = false;
  playKitSound("draw");
  host.kitBusy = true;
  let fx = null;
  try {
    await useItem(item, event);
    fx = await applySelfEffect(actor, item, { renew: true, mark: tk.document?.uuid ?? null });
  } catch (e) { warn("PF2e HUD | aim", e); } finally { host.kitBusy = false; }
  if (host.aimHold !== hold) return null;
  if (!fx) { refuseHold(host, hold); return deny(); }
  commitHold(host, hold);
  return host.spend(k.aim.cost, false, ctx);
}

/** PF2e has the mark: the focus pulls, the corners lock with the glint
 *  (kits/scope.mjs, on HOLD.lock, measured on the card as it stands then),
 *  and the card settles into its strip. Timers, never frames (a background
 *  tab starves them). */
export function commitHold(host, hold) {
  if (host.aimHold !== hold) return;
  const ms = holdMs(host);
  D.kitBeat(host.root, "aim");
  hold.stage = "hold";
  setTimeout(() => {
    if (host.aimHold !== hold) return;
    playKitSound("hold");
    const card = host.root?.querySelector?.(".gph-kmc[data-stage=\"hold\"]");
    if (card && host.scope?.play(host.root, "glint", { box: card.getBoundingClientRect(), to: centreOf(card.querySelector(".gph-kmc-ret")), tone: toneOf(card) })) card.dataset.gl = "";
  }, ms * HOLD.lock);
  setTimeout(() => {
    if (host.aimHold !== hold) return;
    host.aimHold = null;
    host.held = false;
    host.render();
    D.kitBeat(host.root, "aim");
  }, ms * HOLD.land);
}

/** PF2e put nothing on the character: the card shakes off, heard. */
export function refuseHold(host, hold) {
  playKitSound("loose");
  D.holdRefused(host.root).then(() => { if (host.aimHold !== hold) return; host.aimHold = null; host.held = false; host.render(); });
}

/* a viewport point: an element's centre */
const centreOf = (el) => { const r = el?.getBoundingClientRect?.(); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; };
/* the kit's tone as the element resolves it (any CSS colour) */
const toneOf = (el) => (el && globalThis.getComputedStyle ? getComputedStyle(el).getPropertyValue("--gph-kt").trim() : "") || "white";

/** The round fired while aimed let the held breath go (the `loose` beat,
 *  after the card is drawn loosed): the tracer runs down the card's strip
 *  into the face, landing on LOOSE_HIT of the gauge's beat, where the
 *  stylesheet kicks the corners off. The CSS line stands in where WebGL
 *  cannot play. */
export const LOOSE_HIT = 0.3;
export function playLoose(host) {
  const card = host.root?.querySelector?.(".gph-kmc");
  if (!card) return false;
  const r = card.getBoundingClientRect(), to = centreOf(card.querySelector(".gph-kmc-ret"));
  const ms = D.token(host.root, "--gl-d-move", 420);
  const ok = host.scope?.play(host.root, "shot", { box: r, from: { x: r.left + 4, y: to?.y ?? r.top + r.height / 2 }, to, tone: toneOf(card), impactAt: ms * LOOSE_HIT });
  if (ok) card.dataset.gl = "";
  return !!ok;
}

/* ── the deed's hero beat (kits/deed.mjs) ───────────────────────── */

/** One Shot, One Kill spent by `message` (the hit's damage): the kill card
 *  over `host`'s gauge, on the face the hit landed on as this viewer may
 *  see it (faceless when it is hidden from them; the mark only when the hit
 *  names no creature, never in place of a hidden one), the
 *  shot crossing it on DEED_HERO.shot so it lands on `impact`; its sounds on
 *  its steps, the rail's redraw held while it plays (`host.heroUntil`) so
 *  the toggle going off cannot take it down mid-beat, then drawn. */
export function playDeedHero(host, kit, message = null) {
  if (kit?.id !== "chamber" || !kit.deed) return 0;
  const at = deedTarget(message);
  const face = (at ? host.markOf?.(at) : kit.aim?.on ? kit.aim.at : null) ?? null;
  const hero = D.deedHero(host.root, KILLCARD({ label: kit.deed.label, name: face?.name ?? "", img: face?.img ?? null, dmg: deedDamage(message), prec: deedPrecision(message) }, kit.tone, t));
  if (!hero) return 0;
  const { card, ms } = hero;
  host.heroUntil = Date.now() + ms;
  host.deedAt = Date.now();
  /* measured once the card has risen (`rise`): it is at its full size then */
  setTimeout(() => {
    if (!card?.isConnected) return;
    const r = card.getBoundingClientRect(), side = card.querySelector(".gph-kkc-side")?.getBoundingClientRect(), to = centreOf(card.querySelector(".gph-kkc-ret"));
    if (to && host.scope?.play(host.root, "kill", { box: r, from: { x: (side?.right ?? r.left) + 2, y: to.y }, to, tone: toneOf(card), impactAt: ms * (DEED_HERO.impact - DEED_HERO.rise) })) card.dataset.gl = "";
  }, ms * DEED_HERO.rise);
  for (const [id, at2] of kitCues("kill")) { if (at2 > 0) setTimeout(() => playKitSound(id), at2 * ms); else playKitSound(id); }
  setTimeout(() => { host.heroUntil = 0; host.flushHeld?.(); }, ms + 80);
  return ms;
}

/* ── the monk's instrument (DRAFT; kits/monk.mjs) ───────────────────
   `host` is the RailHost, or the preview's stand-in for it: `root`,
   `stancesOpen` (the open stances drawer's state, or null), `kitFlurry`
   (where Flurry's slots stand; the view draws them from it, so a redraw
   mid-Flurry draws them where they are), `held`/`flushHeld()`, and
   `degreeShown(message)` (the echo's rule: may this viewer see the roll's
   degree). */

const ms = (host, name, fallback) => D.token(host.root, name, fallback);
const pause = (n) => new Promise((r) => setTimeout(r, n));

/** PF2e applied the stance the drawer `p` presented: the slab stamps
 *  HELD, then the drawer is drawn as it now stands. Driven by PF2e's answer
 *  to the press, never by a diff. */
export function stampStance(host, p) {
  if (!p || host.stancesOpen !== p || p.stage !== "present") return;
  const r = D.kitBeat(host.root, "stance");
  if (!r?.long) return;
  p.stage = "stamp";
  setTimeout(() => playKitSound("stance-stamp"), r.ms * MONK.stamp.stamp);
  /* the gauge's stance slab re-forms under the new name (kits/monk-hero.mjs);
     when it does, that IS the gauge's beat, and the gauge's short form is
     not played after it (a second beat under the ghost's hand-over) */
  const st = (host.model?.kit?.stances ?? []).find((x) => x.id === p.sel);
  const reformed = st ? host.monkHero?.("stance", { word: st.name }) ?? 0 : 0;
  setTimeout(() => {
    if (host.stancesOpen !== p) return;
    p.stage = null; p.sel = null;
    if (host.held) host.flushHeld(); else D.stanceStage(host.root, null);
    if (!reformed) D.kitBeat(host.root, "stance");
  }, r.ms * MONK.stamp.settle + 30);
}

/** Roll one Strike variant and hand back the message PF2e posted for it
 *  (its own callback), or null when the roll was let go (a dialog closed). */
export async function strikeMessage(variant, event) {
  if (!variant?.roll) return null;
  let message = null;
  const roll = await variant.roll({ event, callback: (_roll, _outcome, m) => { message = m ?? null; } });
  return roll ? message ?? { rolls: [roll], flags: {} } : null;
}

const hit = (m) => ["success", "criticalSuccess"].includes(m?.flags?.pf2e?.context?.outcome);
/** A Strike hit, and this viewer may see that it did (the echo's rule). */
const shownHit = (host, m) => hit(m) && !!host.degreeShown?.(m);
const targetOf = (m) => m?.flags?.pf2e?.context?.target?.token ?? m?.flags?.pf2e?.context?.target?.actor ?? null;

/** Did this Flurry threaten Stunning Blows? PF2e's rule: both Strikes
 *  at one creature, and EITHER hits (and deals damage, which the damage
 *  roll decides; the save is on that roll's card). `shown` is whether this
 *  viewer may see a hit (the echo's rule): a Flurry whose degrees are hidden
 *  still waits for the save, quietly. The kit reads the monk's own two
 *  rolls and nothing of the creature they hit. */
export function stunThreat(host, first, second) {
  if (!first || !second) return null;
  const a = targetOf(first), b = targetOf(second);
  /* both Strikes name the one creature: a Flurry with no target, or one
     Strike's target missing, waits for no save */
  if (!a || !b || a !== b) return null;
  if (!hit(first) && !hit(second)) return null;
  return { target: a, shown: shownHit(host, first) || shownHit(host, second) };
}

/** Is `message` the Fortitude save against Stunning Blows that `watch`
 *  waits for? A saving throw PF2e rolled from the stock note on the monk's
 *  damage card (`@Check[fortitude|against:monk|traits:incapacitation|…]`:
 *  its origin is the monk, its DC's slug the note's `monk`, its roll
 *  options the note's incapacitation), by the creature the Flurry struck,
 *  while the watch lasts. Pure. */
export function isStunSave(watch, message, now = Date.now()) {
  const ctx = message?.flags?.pf2e?.context;
  if (!watch || ctx?.type !== "saving-throw" || now - watch.at > watch.ttl) return false;
  if ((ctx.origin?.actor ?? null) !== watch.actor) return false;
  const fort = list(ctx.domains).includes("fortitude") || ctx.statistic === "fortitude";
  /* the note's identity: PF2e's inline check hands `against:monk` to the save
     as its DC's slug (context.dc.slug). A DC that only equals his class DC
     in number is another save (a critical specialization's is `class`) */
  const noteDc = ctx.dc?.slug === "monk";
  /* the note's check is `traits:incapacitation`, which PF2e hands a save as
     roll options only (a save's context.traits is empty) */
  const stun = list(ctx.options).some((o) => o === "incapacitation" || o === "item:trait:incapacitation");
  /* the creature struck, by full uuid (PF2e stores the save's roller as the
     check's target): a bare token id can name a token on another scene */
  const who = [ctx.target?.token, ctx.target?.actor].filter((u) => typeof u === "string" && u);
  const same = !!watch.target && who.includes(watch.target);
  return fort && noteDc && stun && same;
}

/** The save Stunning Blows waits on has come in (kits/act.mjs flurry armed
 *  `host.stunWatch`): once its dice land the chip answers on this rail, as
 *  far as PF2e would show this viewer the save:
 *
 *    degree and DC shown   a failure opens the chip into its card, "Landed"
 *                          over "Fortitude failed against DC 21"; a made
 *                          save is a quiet "Resisted"
 *    degree shown only     the same, with no line: the DC is not named
 *    degree hidden         a quiet "Save rolled", and nothing else
 *    roll hidden           nothing: the watch keeps waiting (a blind save,
 *                          a whisper this viewer is not in)
 *
 *  Nothing of the creature is kept: the watch is spent and the chip is
 *  armed again. */
export async function stunSave(host, message) {
  const w = host.stunWatch;
  /* a blind save, or a whisper this viewer is not in, is not heard at all:
     even "Save rolled" would say a private save happened */
  if (!isStunSave(w, message) || !host.rollShown?.(message)) return false;
  host.stunWatch = null;
  clearTimeout(w.timer);
  await diceSettled(message);
  host.kitStunWait?.(false);
  if (!host.degreeShown?.(message)) { host.monkHero?.("resist", { tag: t("GLRAIL.kit.monk.stunRolled") }); return true; }
  const out = message.flags.pf2e.context.outcome, k = host.model?.kit;
  if (out === "failure" || out === "criticalFailure") {
    const crit = out === "criticalFailure";
    const line = w.dc != null && host.dcShown?.(message) ? t(crit ? "GLRAIL.kit.monk.stunLineCrit" : "GLRAIL.kit.monk.stunLine", { dc: w.dc }) : "";
    D.kitBeat(host.root, "stun");
    host.monkHero?.("stun", { eyebrow: k?.stun?.label ?? "", word: t("GLRAIL.kit.monk.stunLanded"), line, crit });
    playKitSound("stun");
  } else if (out === "success" || out === "criticalSuccess") host.monkHero?.("resist", { tag: t("GLRAIL.kit.monk.stunResisted") });
  return true;
}

/** The turn the Flurry was made in has ended (or its encounter is gone):
 *  Stunning Blows stops waiting, quietly. A watch armed outside an
 *  encounter has no turn and keeps its time limit instead. */
export function stunTurnEnded(host, combat, gone = false) {
  const w = host.stunWatch;
  if (!w?.key || !combat || combat.id !== w.combat) return false;
  if (!gone && turnKey(combat) === w.key) return false;
  host.stunWatch = null;
  clearTimeout(w.timer);
  host.kitStunWait?.(false);
  return true;
}

/** Flurry's slots to a step (`null`: empty), on the host and the drawn rail. */
function slots(host, step) {
  host.kitFlurry = step;
  D.flurrySlots(host.root, step);
}

/* ── a weapon's forms (kits/shift.mjs) and the spark (kits/spark.mjs) ──
   Both commit only on PF2e's answer to the press that presented. The forms
   drawer is `host.formsOpen` (the open panel's state: `stage`, `sel`);
   the spark moves on the gauge, and `host.sparkMove` is the move in flight
   (`{ stage, to }`), which the host re-applies over a redraw. */

const lengthOf = (host, table) => D.token(host.root, table.length, table.fallback);
const kitCuesLong = (beat) => kitCues(beat, { long: true });

/** PF2e changed the weapon the forms drawer `p` presented: the stage
 *  morphs the shape in hand into the new form's (drive.mjs morphForms, with
 *  the forge's light off its front), and the drawer closes as the strike row
 *  takes the new name. Nothing if `p` is no longer the open drawer or is
 *  not presenting. */
export function shiftForms(host, p, form = null) {
  if (!p || host.formsOpen !== p || p.stage !== "present") return;
  p.stage = "shift";
  const ms = lengthOf(host, SHIFT);
  const r = D.kitBeat(host.root, "morph", { light: host.burst, to: form?.key ?? p.sel }) ?? {}, wait = r.wait ?? 0;
  for (const [id, at] of kitCuesLong("morph")) setTimeout(() => playKitSound(id), wait + at * ms);
  setTimeout(() => {
    if (host.formsOpen !== p) return;
    host.closeKit();
    /* the strike row closes on the new name (silent: the lock was heard) */
    D.kitBeat(host.root, "morph");
  }, wait + ms * SHIFT.sink);
}

/** PF2e moved the spark the gauge presented (`mv`, the move in flight):
 *  the old ikon draws it in, it arcs over the gauge into the new one, the
 *  immanence fills it (kits/spark.mjs SEAT, with the soul's light), and the
 *  immanence card slides up out of the gauge with what the ikon now grants
 *  (kits/card.mjs). `ikon` is the kit's row for the new ikon. */
export function seatSpark(host, mv, ikon = null) {
  if (!mv || host.sparkMove !== mv || mv.stage !== "present") return;
  mv.stage = "seat";
  const ms = lengthOf(host, SEAT);
  const r = D.kitBeat(host.root, "spark", { light: host.burst }) ?? {}, wait = r.wait ?? 0;
  if (ikon) D.kitCard(host.root, cardModel("immanence", { name: ikon.name, tag: t("GLRAIL.kit.ikons.card.immanence"), img: ikon.img ?? null, text: ikon.immanence ?? "", tone: "void" }),
    { anchor: host.root?.querySelector('[data-kitbar="ikons"]'), delay: wait + ms * SEAT.fill });
  for (const [id, at] of kitCuesLong("spark")) setTimeout(() => playKitSound(id), wait + at * ms);
  setTimeout(() => {
    if (host.sparkMove !== mv) return;
    host.sparkMove = null;
    D.sparkStage(host.root, null);
    host.flushHeld?.();
    D.kitChipIn(host.root);
  }, wait + ms * SEAT.land);
}

/** A press backed out: the forms drawer's row returns, or the gauge's
 *  ticks spring open, and the instrument says why for a moment. */
function backOut(host, where, p) {
  if (where === "forms") {
    if (!p || host.formsOpen !== p) return;
    p.stage = null;
    D.formsStage(host.root, null);
  } else {
    if (host.sparkMove !== p) return;
    host.sparkMove = null;
    D.sparkStage(host.root, host.sparkLoose?.has(host.subj?.actor?.id) ? "loose" : null);
  }
  D.kitRefused(host.root, where);
  host.flushHeld?.();
}

/* ── Panache ────────────────────────────────────────────────────── */

const panacheOf = (actor) => list(actor.itemTypes?.effect).find((e) => e.slug === "effect-panache") ?? null;

/** Light Panache (`brief`: until the end of the character's next turn, the
 *  failed bravado's), or put it out. */
export async function setPanache(actor, on, { brief = false } = {}) {
  const lit = panacheOf(actor);
  if (!on) return lit ? lit.delete() : null;
  /* a success upgrades the failed bravado's brief flame to the full one */
  if (lit && (brief || lit.system?.duration?.unit !== "rounds")) return lit;
  const src = await fromUuid(PANACHE_UUID);
  const data = src ? src.toObject() : { name: "Effect: Panache", type: "effect", system: { slug: "effect-panache" } };
  delete data._id;
  if (lit) { await lit.update({ "system.duration": data.system?.duration ?? { value: -1, unit: "unlimited", expiry: null, sustained: false } }); return lit; }
  if (brief) data.system = { ...data.system, duration: { value: 1, unit: "rounds", expiry: "turn-end", sustained: false } };
  return (await actor.createEmbeddedDocuments("Item", [data]))?.[0] ?? null;
}

/* ── forms ──────────────────────────────────────────────────────── */

/** Capture a weapon's forms from the copies a player made of it: the weapon
 *  and its copies, all in the order the sheet sorts them (the wheel's order). A GM's capture also
 *  files the copies in a world folder and takes them off the character, so
 *  one weapon is left with all its forms; a player's only captures. */
export async function captureForms(actor, weapon, { archive = game.user.isGM } = {}) {
  const copies = formCopies(actor, weapon);
  if (!copies.length) return null;
  const all = [weapon, ...copies].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
  const table = all.map((w) => formOfSource(w.toObject()));
  const own = formOfSource(weapon.toObject()).key;
  await weapon.update({ [`flags.${SUITE_ID}.${FORMS_FLAG}`]: table, [`flags.${SUITE_ID}.${FORM_FLAG}`]: own });
  if (archive) {
    const name = t("GLRAIL.kit.forms.folder", { name: actor.name });
    const folder = game.folders.find((f) => f.type === "Item" && f.name === name) ?? await Folder.create({ name, type: "Item" });
    await Item.createDocuments(copies.map((c) => { const d = c.toObject(); delete d._id; return { ...d, folder: folder.id }; }));
    await actor.deleteEmbeddedDocuments("Item", copies.map((c) => c.id));
  }
  return table;
}

/** Put a weapon into one of its captured forms. */
export async function shiftForm(actor, weapon, key) {
  const f = list(weapon?.getFlag?.(SUITE_ID, FORMS_FLAG)).find((x) => x.key === key);
  if (!f) return false;
  await weapon.update(formPatch(f, { traits: weapon._source?.system?.traits?.value }));
  return true;
}

/* ── the quarry ─────────────────────────────────────────────────── */

/** Mark the one targeted creature as the quarry: an effect with PF2e's own
 *  TokenMark, named as this player may name it. */
export async function markQuarry(actor, token, name) {
  for (const e of list(actor.itemTypes?.effect).filter((x) => x.getFlag?.(SUITE_ID, QUARRY_FLAG))) await e.delete();
  const img = token.document?.texture?.src ?? token.actor?.img ?? null;
  const data = {
    name: t("GLRAIL.kit.quarry.effect", { name }), type: "effect", img: img ?? "icons/svg/target.svg",
    system: { slug: "effect-quarry", rules: [{ key: "TokenMark", slug: QUARRY_SLUG, uuid: token.document.uuid }], duration: { value: -1, unit: "unlimited", expiry: null, sustained: false }, tokenIcon: { show: true } },
    flags: { [SUITE_ID]: { [QUARRY_FLAG]: { name, img } } },
  };
  return (await actor.createEmbeddedDocuments("Item", [data]))?.[0] ?? null;
}

/* ── marking (kits/mark.mjs) ──────────────────────────────────────
   Where a mark stands in the quarry slot. `host` is the RailHost, or the
   preview's stand-in for it: `root`, `marking` (the mark standing, or
   null), `presentMark({ stage, card })` (draws the slot in that stage and
   returns the mark, or null where the gauge is not drawn), `endMark(p)`
   (the slot is the model's again). Timers, never frames. */

const markMs = (host, T) => D.token(host.root, T.length, T.fallback);

/** No single target: the slot says so, then is the model's again. */
export function denyMark(host) {
  const p = host.presentMark?.({ stage: "deny" }) ?? null;
  if (!p) return false;
  playKitSound("deny");
  setTimeout(() => host.endMark(p), markMs(host, DENY));
  return true;
}

/** PF2e has the mark this slot `p` presented: the hero beat breaks out
 *  above the gauge and collapses into the slot (kits/mark.mjs HERO), then
 *  the cut wipes the slot, the reticle closes and the tag stamps (the
 *  `mark` beat), and the slot is the model's, which now holds the quarry,
 *  as it lands. Driven by the answer
 *  to the press, never by a diff. Waits out what is left of the presenting. */
export function commitMark(host, p) {
  if (!p || host.marking !== p || p.stage !== "present") return;
  p.stage = "pin";
  const wait = Math.max(0, markMs(host, PRESENT) - (Date.now() - (p.at ?? 0)));
  const r = D.kitBeat(host.root, "mark", { wait }) ?? {};
  const ms = r.ms ?? markMs(host, MARK), at0 = r.wait ?? wait;
  /* the hero's slash and stamp are the beat's sounds; the slot's commit
     after it is heard only when there was no hero to hear */
  const cues = r.heroMs ? heroCues().map(([id, at]) => [id, r.heroWait + at * r.heroMs]) : kitCues("mark", { long: true }).map(([id, at]) => [id, at0 + at * ms]);
  for (const [id, t0] of cues) setTimeout(() => playKitSound(id), t0);
  /* the wisp trails the card's fold into the window (kits/scent.mjs); where
     it cannot play, the hero keeps its CSS afterimage */
  if (r.scent && r.heroMs) {
    const hero = host.root?.querySelector?.(".gph-kqhero");
    const played = hero && host.scent?.play(host.root, { ...r.scent, tone: getComputedStyle(hero).color, ms: markMs(host, SCENT), delay: r.heroWait + r.heroMs * HERO.fold });
    if (played) hero.dataset.gl = "";
  }
  setTimeout(() => host.endMark(p), at0 + ms * MARK.land);
}

/** The mark never landed: the presented target goes, the slot is the model's. */
export function refuseMark(host, p) {
  if (!p || host.marking !== p) return;
  p.stage = "refused";
  D.markStage(host.root, "refused");
  playKitSound("deny");
  setTimeout(() => host.endMark(p), markMs(host, PRESENT));
}

/* ── the thaumaturge (kits/exploit.mjs) ──────────────────────
   Without pf2e-thaum-vuln, roll the owner's Esoteric Lore directly and
   create one self effect. The module, when available, owns the entire
   roll and its target writes. Only that road needs a GM or token control.

   The press PRESENTS the target in the slot; the answer (its
   self effect, read off the diff by the host, `exploitAnswer`) commits it
   with the hero beat, on this rail only. Where a stand is a host's:
   `exploiting` (the stand, or null), `presentExploit({ stage, card, why })`,
   `endExploit(p)`. Timers, never frames. */

export const THAUM_SOCKET = "pf2e-rail.thaum";
const evMs = (host, T) => D.token(host.root, T.length, T.fallback);
const ownToken = (actor) => list(actor?.getActiveTokens?.(true, false) ?? actor?.getActiveTokens?.()).find((tk) => !tk.document?.getFlag?.(SUITE_ID, REFLECTION_FLAG)) ?? null;

/** Why the kit refuses an exploit before the roll, or null. */
export function evGuard(actor, k) {
  const external = !!game.pf2eThaumVuln?.exploitVuln;
  const targets = [...(game.user?.targets ?? [])].filter((tk) => tk.actor && tk.actor !== actor && tk.isVisible !== false && tk.actor.isOfType?.("creature") !== false);
  if (targets.length !== 1 || (game.user?.targets?.size ?? targets.length) !== 1) return "target";
  if (!external && exploitDC(targets[0].actor.level) == null) return "target";
  if (!ownToken(actor)) return "token";
  let enforce = true;
  if (external) try { enforce = game.settings.get(EV_MODULE, "enforceHeldImplement") !== false; } catch { /* the module's default */ }
  if (enforce && !(k?.implements ?? []).some((x) => x.held)) return "held";
  if (external && !authorityGM()) return "gm";
  if (k?.ev?.freq && k.ev.freq.left <= 0) return "spent";
  if (!external && !esotericCheck(actor)) return "lore";
  return null;
}

/** The ids of the messages this client holds, before the module is asked. */
export const messageIds = () => new Set(list(game.messages?.contents ?? game.messages).map((m) => m.id));

/** Was Exploit Vulnerability's check rolled by `actor` in a message that is
 *  not in `before` (`messageIds()`)? Never by time: a message's timestamp
 *  is the server's clock, and a player's may run ahead of it. The module's
 *  check carries its own DC slug; a dialog cancelled posts none. */
export function evRolled(actor, before) {
  return list(game.messages?.contents ?? game.messages).some((m) => !before.has(m.id) && (m.actor?.id ?? m.speaker?.actor) === actor.id
    && m.flags?.pf2e?.context?.dc?.slug === "exploit-vulnerability");
}

/** Spend one use of the action's frequency, as PF2e's createUseActionMessage
 *  does (`frequency.value - 1`); out of combat the HUD's use is held. */
export async function spendFrequency(item) {
  const f = item?.system?.frequency;
  if (!f || !(Number(f.max) > 0)) return false;
  const v = Number(f.value ?? f.max);
  await useHeld(item, () => item.update({ "system.frequency.value": Math.max(0, v - 1) }));
  return true;
}

/** The kit refused: the slot says why, then is the model's again. */
export function denyExploit(host, why) {
  const p = host.presentExploit?.({ stage: "deny", why }) ?? null;
  if (!p) return false;
  playKitSound("deny");
  setTimeout(() => host.endExploit(p), evMs(host, EV_DENY));
  return true;
}

/** The actor received the self effect this slot's `p` presented: the hero
 *  beat reads it (kits/exploit.mjs READ) and folds into the slot, whose own
 *  commit stamps the tag; then the slot is the model's. `reading` is the
 *  mode, value and type, from the kit as PF2e now holds it. */
export function commitExploit(host, p, reading) {
  if (!p || host.exploiting !== p || !["present", "choose"].includes(p.stage)) return;
  p.stage = "read";
  p.reading = reading ?? null;
  host.render?.();
  const wait = Math.max(0, evMs(host, EV_PRESENT) - (Date.now() - (p.at ?? 0)));
  const r = D.kitBeat(host.root, "exploit", { wait }) ?? {};
  const ms = r.ms ?? evMs(host, EXPLOIT), at0 = r.wait ?? wait;
  const cues = r.heroMs ? readCues().map(([id, at]) => [id, r.heroWait + at * r.heroMs]) : kitCues("exploit").map(([id, at]) => [id, at0 + at * ms]);
  for (const [id, t0] of cues) setTimeout(() => playKitSound(id), t0);
  /* the spectral wisp trails the fold (kits/scent.mjs, the quarry's) */
  if (r.scent && r.heroMs) {
    const hero = host.root?.querySelector?.(".gph-tvhero");
    const played = hero && host.scent?.play(host.root, { ...r.scent, tone: getComputedStyle(hero).color, ms: evMs(host, WISP), delay: r.heroWait + r.heroMs * READ.fold });
    if (played) hero.dataset.gl = "";
  }
  setTimeout(() => host.endExploit(p), at0 + ms * EXPLOIT.land);
}

/** Nothing landed for `p` (a dialog cancelled, its window closed
 *  with no choice, no answer in time), or a critical failure (`botch`):
 *  the presented target goes, the slot is the model's. */
export function refuseExploit(host, p, stage = "refused") {
  if (!p || host.exploiting !== p || !["present", "choose"].includes(p.stage)) return;
  p.stage = stage;
  D.evStage(host.root, stage);
  playKitSound("deny");
  setTimeout(() => host.endExploit(p), evMs(host, stage === "botch" ? EV_DENY : EV_PRESENT));
}

/** The host's diff while a stand is up: the effect commits it
 *  (`exploit`), a critical failure lets it go (`botch`), and the lapse of
 *  the previous exploit is not played. Returns the beats
 *  left for the rail to play. Never commits a stand it did not present. */
export function exploitAnswer(host, beats, kit) {
  const p = host.exploiting;
  if (!p || !beats?.length) return beats;
  let out = beats.filter((b) => b !== "lapse");
  if (p.stage === "read" || p.stage === "botch") return out.filter((b) => b !== "exploit" && b !== "botch");
  if (["present", "choose"].includes(p.stage) && out.includes("exploit")) {
    out = out.filter((b) => b !== "exploit");
    const up = kit?.up ?? {};
    commitExploit(host, p, { mode: up.mode, value: up.value ?? null, type: up.type ?? null });
  } else if (["present", "choose"].includes(p.stage) && out.includes("botch")) {
    out = out.filter((b) => b !== "botch");
    refuseExploit(host, p, "botch");
  }
  return out;
}

async function clearExploit(actor, k) {
  for (const fx of list(actor.itemTypes.effect)) {
    const previous = k?.up && k.up.effect === fx.id && fx.sourceId === EV_SOURCES[k.up.mode];
    if (previous || fx.getFlag?.(SUITE_ID, EV_FLAG) || fx.getFlag?.(SUITE_ID, INTENSIFY_FLAG)) await fx.delete();
  }
}

async function nativeExploit(host, { actor, k, item, own, tk, name, p, event, ctx, button }) {
  try {
    const target = tk.actor;
    // PF2e returns the degree even to the player who made a blind GM roll.
    let visible = false;
    const roll = await esotericCheck(actor).roll({
      event, item, token: own.document, target, title: item.name, action: EV_MARK,
      callback: (_roll, _outcome, message) => { visible = !!message?.isContentVisible; },
      traits: item.system.traits.value, extraRollOptions: ["action:exploit-vulnerability"],
      dc: { slug: EV_MARK, value: exploitDC(target.level, game.pf2e.settings?.variants?.pwol?.enabled) },
    });
    if (!roll) { refuseExploit(host, p); return host.deny(button); }
    host.spend(k.ev.cost ?? 1, false, ctx);
    await spendFrequency(actor.items.get(item.id) ?? item);
    // Cancelling PF2e's roll leaves the previous mark intact. Once rolled,
    // even declining the choice ends that mark and spends the action.
    await clearExploit(actor, k);
    if (!visible) {
      ui.notifications?.info(t("GLRAIL.kit.thaum.blind"));
      return refuseExploit(host, p);
    }
    const degree = roll.degreeOfSuccess;
    if (![0, 1, 2, 3].includes(degree)) throw Error("Missing Exploit Vulnerability degree");
    let weak = null;
    if (degree >= 2) {
      if (p && host.exploiting === p) { p.stage = "choose"; host.render?.(); }
      const choice = await (host.chooseExploit ?? chooseExploit)({ name, ...readingFor(actor, target, degree) }, t);
      if (!choice) return refuseExploit(host, p);
      weak = choice.weak;
    }
    if (degree && (tk.destroyed || tk.document.object === null || tk.actor !== target || !target.signature)) throw Error("Target unavailable");
    const peers = (globalThis.canvas?.tokens?.placeables ?? []).filter((x) => x.isVisible && x.actor?.isOfType("creature")).map((x) => x.actor);
    const data = exploitEffect({ actor, token: tk, item, degree, weak, peers, damageTypes: Object.keys(CONFIG.PF2E.damageTypes), t });
    const [effect] = await actor.createEmbeddedDocuments("Item", [data]);
    if (!effect) throw Error("Exploit effect was not created");
    // Read the effect into the rail before playing its beat. A repeated
    // botch can coalesce without a diff, so finish any outstanding stand.
    if (p && host.exploiting === p) await host.refresh?.();
    if (!degree) refuseExploit(host, p, "botch");
    else commitExploit(host, p, data.flags[SUITE_ID][EV_FLAG]);
  } catch (e) {
    warn("PF2e HUD | exploit vulnerability", e);
    ui.notifications?.warn?.(t("GLRAIL.kit.thaum.failed"));
    refuseExploit(host, p);
  } finally { host.kitBusy = false; }
  return null;
}

async function exploit(host, actor, k, event, ctx, button) {
  /* one exploit at a time */
  if (host.kitBusy || host.exploiting) return null;
  const item = actor.items.get(k?.ev?.id);
  if (!item || actor.isOwner === false) return host.deny(button);
  const why = evGuard(actor, k);
  if (why) { if (!denyExploit(host, why)) ui.notifications?.info(t(`GLRAIL.kit.thaum.deny.${why}`)); return host.deny(button); }
  /* Only the external API reads the controlled token. */
  const own = ownToken(actor);
  const external = !!game.pf2eThaumVuln?.exploitVuln;
  if (external) try { own?.control?.({ releaseOthers: true }); } catch { /* a token not on this canvas */ }
  const tk = [...game.user.targets][0];
  const name = host.nameOf(tk) || t("GLRAIL.skill.target");
  const img = tk.document?.texture?.src ?? tk.actor?.img ?? null;
  const p = host.presentExploit?.({ stage: "present", card: { name, img } }) ?? null;
  if (p) playKitSound("card");
  host.kitBusy = true;
  if (!external) return nativeExploit(host, { actor, k, item, own, tk, name, p, event, ctx, button });
  const before = messageIds();
  try { await game.pf2eThaumVuln.exploitVuln(); } catch (e) { /* PF2e's check dialog cancelled throws */ warn("PF2e HUD | exploit vulnerability", e); } finally { host.kitBusy = false; }
  if (!evRolled(actor, before)) { refuseExploit(host, p); return host.deny(button); }
  /* rolled: the action and its once a round are spent, whatever came of it */
  await spendFrequency(actor.items.get(item.id) ?? item);
  host.spend(k.ev.cost ?? 1, false, ctx);
  await clearExploit(actor, null); // retire a native mark if the table just enabled the module
  /* the answer: a failure writes Personal Antithesis at once, a success
     waits on the module's own window, a critical failure is Off-Guard; the
     host commits the first two off the diff. Here only a window left with
     no choice, or no answer at all, lets the target go. */
  if (!p) return null;
  /* the module writes its answer after its window has closed (its buttons
     await nothing) and a failure's after the call returns: a window gone,
     or never seen, lets the target go only once CHOOSE_SETTLE has passed
     with no answer, which the diff commits the moment it lands */
  const until = Date.now() + CHOOSE_WAIT;
  let gone = 0;
  const look = () => {
    if (host.exploiting !== p || !["present", "choose"].includes(p.stage)) return;
    const open = !!globalThis.foundry?.applications?.instances?.get?.("ev-dialog");
    /* the slot's word is drawn by the view (Choose…), so the stage is a
       render, not only the slot's data-stage */
    if (open && p.stage !== "choose") { p.stage = "choose"; if (typeof host.render === "function") host.render(); D.evStage(host.root, "choose"); }
    gone = open ? 0 : gone || Date.now();
    if ((gone && Date.now() - gone >= CHOOSE_SETTLE) || Date.now() > until) return refuseExploit(host, p);
    setTimeout(look, CHOOSE_POLL);
  };
  setTimeout(look, CHOOSE_POLL);
  return null;
}

/* ── the implements ──────────────────────────────────────────────── */

/** PF2e's own Draw, where PF2e has one: the strike's Interact auxiliary
 *  action (`WeaponAuxiliaryAction#execute`), which changes the carry type
 *  and, in an encounter, posts PF2e's Interact card. */
const drawAction = (actor, item) => list(actor?.system?.actions).find((s) => s?.item?.id === item?.id)?.auxiliaryActions
  ?.find?.((a) => a?.action === "interact" && a.carryType === "held" && a.hands === 1) ?? null;

/** PF2e's Interact card for a draw PF2e has no auxiliary action for (the
 *  mirror is equipment): the same templates, title, trait and words that
 *  `WeaponAuxiliaryAction#execute` posts, and only in an encounter, as it
 *  does. The sheet's carry change posts nothing (PF2e 8.7), so without it
 *  the table never sees the action. */
export async function postDraw(actor, item) {
  const render = globalThis.foundry?.applications?.handlebars?.renderTemplate;
  const Msg = globalThis.ChatMessage?.implementation ?? globalThis.ChatMessage;
  if (!game.combat || !render || !Msg?.create) return null;
  const label = globalThis.CONFIG?.PF2E?.actionTraits?.manipulate ?? "manipulate";
  const flavor = await render("systems/pf2e/templates/chat/action/flavor.hbs", {
    action: { title: "PF2E.Actions.Interact.Title", subtitle: "PF2E.Actions.Interact.Draw1H.Title", glyph: "1" },
    traits: [{ name: "manipulate", label, description: globalThis.CONFIG?.PF2E?.traitsDescriptions?.manipulate ?? null }],
  });
  const content = await render("systems/pf2e/templates/chat/action/content.hbs", {
    imgPath: item.img, message: game.i18n.format("PF2E.Actions.Interact.Draw1H.Description", { actor: actor.name, weapon: item.name }),
  });
  const token = actor.getActiveTokens?.(false, true)?.find?.((tk) => !tk.getFlag?.(SUITE_ID, REFLECTION_FLAG)) ?? null;
  return Msg.create({ content, flavor, speaker: Msg.getSpeaker({ actor, token }), style: CONST.CHAT_MESSAGE_STYLES.EMOTE });
}

/** Draw an implement into the hand: the weapon an action conjures by that
 *  action (its card), a weapon by PF2e's own Draw (its auxiliary action),
 *  the mirror by PF2e's carry change, as the sheet's draw does, with the
 *  Interact card PF2e's own Draw posts. Held is what PF2e then says, never
 *  what was asked for. */
async function drawImplement(host, actor, k, key, event, ctx, button) {
  const x = (k?.implements ?? []).find((i) => i.key === key);
  if (!x || x.held || host.kitBusy) return x?.held ? host.deny(button) : null;
  const item = actor.items.get(x.id);
  if (!item) return host.deny(button);
  host.kitBusy = true;
  let ok = false;
  try {
    const aux = x.conjure ? null : drawAction(actor, item);
    if (x.conjure) {
      await useItem(actor.items.get(x.conjure.id), event);
      await actor.changeCarryType(item, { carryType: "held", handsHeld: 1, inSlot: false });
    } else if (aux) await aux.execute();
    else {
      await actor.changeCarryType(item, { carryType: "held", handsHeld: 1, inSlot: false });
      await postDraw(actor, item).catch((e) => warn("PF2e HUD | draw card", e));
    }
    const now = actor.items.get(x.id) ?? item;
    ok = now.isHeld === true || now.system?.equipped?.carryType === "held";
  } catch (e) { warn("PF2e HUD | draw implement", e); } finally { host.kitBusy = false; }
  if (!ok) return host.deny(button);
  return host.spend(x.conjure?.cost ?? 1, false, ctx);
}

/** Ask the GM for a reflection write (the host's stand-in in the preview). */
const askMirror = (host, payload) => {
  if (typeof host.askMirror === "function") return host.askMirror(payload);
  const gm = authorityGM();
  if (!gm) return false;
  emitSocket(THAUM_SOCKET, payload, { recipients: [gm.id] });
  return true;
};

/** Mirror's Reflection: the player clicks a space within 15 feet they can
 *  see (`host.pickSquare`), the action's card is posted, and the GM's
 *  client stands a second token of Spectre's own actor there (installMirror). */
async function reflect(host, actor, k, event, ctx, button) {
  const r = k?.reflection, mirror = (k?.implements ?? []).find((x) => x.key === "mirror");
  if (!r || !mirror?.held || r.up || host.kitBusy) return host.deny(button);
  const own = ownToken(actor);
  if (!own && !host.askMirror) return host.deny(button);
  if (!authorityGM() && !host.askMirror) { ui.notifications?.info(t("GLRAIL.kit.thaum.deny.gm")); return host.deny(button); }
  host.kitBusy = true;
  try {
    const at = await host.pickSquare?.(own, REFLECT_RANGE);
    if (!at) return host.deny(button);
    await useItem(actor.items.get(r.id), event);
    askMirror(host, { op: "reflect", actor: actor.uuid, token: own?.document?.uuid ?? null, x: at.x, y: at.y });
  } finally { host.kitBusy = false; }
  return host.spend(r.cost ?? 1, false, ctx);
}

/** Shatter (Adept Benefit, Mirror): one self explodes. PF2e's own damage
 *  roll, an area (`area-damage`), then the GM ends the reflection. A press
 *  shatters the reflection; a Shift-press shatters Spectre's own space, and
 *  his token takes the reflection's place (the self beside the attacker
 *  explodes, the other is the real one). The lower of this and the
 *  triggering damage is the table's to apply.
 *  The card is the one PF2e posts for the adept benefit's own `@Damage`
 *  link (`DamagePF2e.roll`): its origin is the Adept Benefit (Mirror) item,
 *  so a card that reads its item by the origin (Chat Cards) is titled by it,
 *  and its flavor is PF2e's header and trait row, the item's action traits. */
export async function rollShatter(actor, k, { self = false } = {}) {
  const DamageRoll = globalThis.CONFIG?.Dice?.rolls?.find?.((R) => R.name === "DamageRoll");
  if (!DamageRoll) return null;
  const item = actor.items?.get?.(k.reflection.shatter.id) ?? null;
  const name = String(item?.name ?? k.reflection.shatter.name ?? "");
  const known = globalThis.CONFIG?.PF2E?.actionTraits ?? {}, about = globalThis.CONFIG?.PF2E?.traitsDescriptions ?? {};
  const traits = list(item?.system?.traits?.value).filter((x) => x in known);
  const render = globalThis.foundry?.applications?.handlebars?.renderTemplate;
  const head = render ? await render("systems/pf2e/templates/chat/action/header.hbs", { title: name, subtitle: "PF2E.Damage.Kind.Damage.Roll.Noun" }) : `<h4 class="action"><strong>${esc(name)}</strong></h4>`;
  const tags = traits.map((x) => ({ x, label: t(known[x]) })).sort((a, b) => a.label.localeCompare(b.label))
    .map(({ x, label }) => `<span class="tag" data-trait="${esc(x)}"${about[x] ? ` data-tooltip="${esc(about[x])}"` : ""}>${esc(label)}</span>`).join("");
  const flavor = head + (tags ? `<div class="tags" data-tooltip-class="pf2e">${tags}</div><hr />` : "")
    + `<p>${esc(t(self ? "GLRAIL.kit.thaum.shatterSelfFlavor" : "GLRAIL.kit.thaum.shatterFlavor"))}</p>`;
  const token = actor.getActiveTokens?.(false, true)?.find?.((tk) => !tk.getFlag?.(SUITE_ID, REFLECTION_FLAG)) ?? null;
  const roll = new DamageRoll(shatterFormula(k.level), {}, { rollerId: game.user.id });
  return roll.toMessage({ speaker: ChatMessage.getSpeaker({ actor, token }), flavor,
    flags: { pf2e: { context: { type: "damage-roll", actor: actor.id, token: token?.id ?? null, domains: ["damage"], options: ["area-damage", "action:shatter"], traits },
      ...(item?.getOriginData ? { origin: item.getOriginData() } : {}) } } });
}
async function shatter(host, actor, k, event, button) {
  const r = k?.reflection, self = !!event?.shiftKey;
  if (!r?.up || !r.shatter || host.kitBusy) return host.deny(button);
  host.kitBusy = true;
  try {
    await (host.rollShatter ?? rollShatter)(actor, k, { self });
    askMirror(host, { op: "end", actor: actor.uuid, ...(self ? { swap: true } : {}) });
  } catch (e) { warn("PF2e HUD | shatter", e); } finally { host.kitBusy = false; }
  return null;
}

/** Intensify Vulnerability (level 9): the action's card (its once a round),
 *  then the implement's benefit: the weapon's through the module's own
 *  press when available or +2 status against the mark. The mirror's
 *  concealment lasts until the start of the next turn. PF2e cannot
 *  model that per creature, so the mirror effect is a reminder. */
async function intensify(host, actor, k, which, event, ctx, button) {
  const i = k?.intensify, held = heldOf(k) ?? [];
  /* the chip's implement while both are in hand, else the one held (the weapon first) */
  const use = which || (held.includes("weapon") ? "weapon" : "mirror");
  if (!i || !k.up || !held.includes(use) || host.kitBusy || (i.freq && i.freq.left <= 0)) return host.deny(button);
  host.kitBusy = true;
  try {
    await useItem(actor.items.get(i.id), event);
    if (use === "weapon" && game.pf2eThaumVuln?.intensifyImplement) await game.pf2eThaumVuln.intensifyImplement(actor);
    else {
      for (const e of list(actor.itemTypes?.effect).filter((x) => x.getFlag?.(SUITE_ID, INTENSIFY_FLAG))) await e.delete();
      await actor.createEmbeddedDocuments("Item", [{
        name: use === "weapon" ? i.name : t("GLRAIL.kit.thaum.intensifyEffect"), type: "effect", img: actor.items.get(i.id)?.img ?? "icons/svg/invisible.svg",
        system: { slug: `intensify-vulnerability-${use}`, rules: use === "weapon" ? [
          { key: "FlatModifier", selector: "attack-roll", type: "status", value: 2, predicate: [`target:mark:${EV_MARK}`] },
        ] : [], duration: { value: 1, unit: "rounds", expiry: "turn-start", sustained: false }, tokenIcon: { show: true } },
        flags: { [SUITE_ID]: { [INTENSIFY_FLAG]: use, "ph.intensifyMark": k.up.at?.uuid ?? null } },
      }]);
    }
  } catch (e) { warn("PF2e HUD | intensify vulnerability", e); } finally { host.kitBusy = false; }
  return host.spend(i.cost ?? 1, false, ctx);
}

/* ── the reflection, the GM's half ──────────────────────────────────
   A reflection is a second token of Spectre's own linked actor, so a hit
   on it is a hit on him, and a self effect that says it stands (every
   client reads it; the stream camera may too). Only the authority GM
   writes; it re-derives everything from the documents and the attested
   sender, never from the payload's claims. It goes at the start of
   Spectre's next turn, when either self moves (the one that moved is
   the real one: the original token is moved there, so its combatant
   stays), when its effect is deleted, and on Shatter. */

const reflectionOf = (actor) => list(actor?.itemTypes?.effect).find((e) => e.getFlag?.(SUITE_ID, REFLECTION_FLAG)) ?? null;

/** End `actor`'s reflection: its token and its effect. The original stays
 *  where it is, unless it is sent `to` a point (the reflection moved) or
 *  `swap`s into the reflection's place (a Shatter of Spectre's own space). */
export async function endReflection(actor, { to = null, swap = false } = {}) {
  const fx = reflectionOf(actor);
  const tokenUuid = fx?.getFlag?.(SUITE_ID, REFLECTION_FLAG)?.token ?? null;
  const tok = tokenUuid ? await fromUuid(tokenUuid).catch(() => null) : null;
  if (swap && tok) to = { x: tok.x, y: tok.y };
  /* the effect first: the original's move below is then no longer a
     reflection's, and its updateToken ends nothing a second time */
  if (fx) await fx.delete().catch(() => null);
  if (to && tok) { const orig = tok.parent?.tokens?.get?.(tok.getFlag(SUITE_ID, REFLECTION_FLAG)?.of); await orig?.update?.({ x: to.x, y: to.y }, { animate: false }); }
  if (tok) await tok.delete().catch(() => null);
}

async function onMirrorAsk(payload, _claimed, meta) {
  if (!isAuthority() || !payload?.op) return;
  const user = game.users.get(meta?.attested ?? "");
  const actor = await fromUuid(String(payload.actor ?? "")).catch(() => null);
  if (!user || !actor || actor.type !== "character" || !actor.testUserPermission?.(user, "OWNER")) return;
  const k = kitOf(actor);
  if (k?.id !== "thaum" || !k.reflection) return;
  if (payload.op === "end") { if (k.reflection.up && k.reflection.shatter) await endReflection(actor, { swap: payload.swap === true }); return; }
  if (payload.op !== "reflect" || k.reflection.up || !(k.implements ?? []).some((x) => x.key === "mirror" && x.held)) return;
  const doc = await fromUuid(String(payload.token ?? "")).catch(() => null);
  const scene = doc?.parent;
  if (!doc || doc.actor?.id !== actor.id || !scene) return;
  const x = Number(payload.x), y = Number(payload.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  /* within 15 feet, re-measured from the documents */
  const grid = scene.grid ?? canvas.grid;
  const at = (px, py) => { const o = grid.getOffset({ x: px + 1, y: py + 1 }); return { col: o.j, row: o.i }; };
  if (!inReach(at(doc.x, doc.y), at(x, y), { per: Number(scene.grid?.distance) || 5 })) return;
  const data = doc.toObject();
  delete data._id;
  Object.assign(data, { x, y, alpha: 0.55 });
  /* a stand-in, not a second Spectre: no sight of its own (a vision source
     beside his would show the table what he cannot see from his real
     space), no light of its own */
  foundry.utils.setProperty(data, "sight.enabled", false);
  foundry.utils.setProperty(data, "light.dim", 0);
  foundry.utils.setProperty(data, "light.bright", 0);
  foundry.utils.setProperty(data, `flags.${SUITE_ID}.${REFLECTION_FLAG}`, { of: doc.id });
  const [made] = await scene.createEmbeddedDocuments("Token", [data]);
  if (!made) return;
  await actor.createEmbeddedDocuments("Item", [{
    name: t("GLRAIL.kit.thaum.reflectionEffect"), type: "effect", img: actor.items.get(k.reflection.id)?.img ?? "icons/svg/mystery-man.svg",
    system: { slug: "effect-mirrors-reflection", rules: [], duration: { value: 1, unit: "rounds", expiry: "turn-start", sustained: false }, tokenIcon: { show: true } },
    flags: { [SUITE_ID]: { [REFLECTION_FLAG]: { token: made.uuid } } },
  }]);
}

/** The GM's half of Mirror's Reflection, from the feature's onReady (every
 *  client listens; only the authority acts). Nothing at import. */
export function installMirror() {
  onSocket(THAUM_SOCKET, (p, c, m) => onMirrorAsk(p, c, m).catch((e) => warn("PF2e HUD | reflection", e)));
  const mine = () => isAuthority();
  /* either self moving ends it; the self that moved is the real one */
  /* where a token went is `changes` / `_source`: under v14's movement API the
     prepared x/y in this hook is still the animated position, where it was */
  Hooks.on("updateToken", (doc, changes) => {
    if (!mine() || !("x" in changes || "y" in changes)) return;
    const actor = doc.actor, fx = reflectionOf(actor);
    if (!fx) return;
    const isRefl = !!doc.getFlag?.(SUITE_ID, REFLECTION_FLAG);
    endReflection(actor, { to: isRefl ? { x: changes.x ?? doc._source.x, y: changes.y ?? doc._source.y } : null }).catch((e) => warn("PF2e HUD | reflection", e));
  });
  /* the start of Spectre's next turn */
  Hooks.on("combatTurnChange", (combat) => {
    const actor = combat?.combatant?.actor;
    if (mine() && actor && reflectionOf(actor)) endReflection(actor).catch((e) => warn("PF2e HUD | reflection", e));
  });
  /* the effect gone (expired, deleted by hand): its token goes with it */
  Hooks.on("deleteItem", (item) => {
    const of = item?.getFlag?.(SUITE_ID, REFLECTION_FLAG);
    if (!mine() || !of?.token) return;
    fromUuid(of.token).then((tok) => tok?.delete()).catch(() => null);
  });
}

/* ── the press ──────────────────────────────────────────────────── */

/** Answer one `data-kit` press on `host` (the RailHost). */
export async function kitPress(host, verb, button, event) {
  const actor = host.subj?.actor, m = host.model, k = m?.kit ?? null;
  if (!actor || !verb || verb === "noop") return;
  const [v, a, b, c] = String(verb).split(":");
  const deny = () => host.deny(button);
  if (button.getAttribute("aria-disabled") === "true") return deny();
  const ctx = host.spendCtx();

  if (v === "open") return host.openKit(a, b ?? null);
  if (v === "tog") return setToggle(actor, a, b === "1", c);

  if (v === "pick") {
    if (host.breechOpen) return host.breechOpen.stage ? null : D.turnBreech(host.root, a);
    if (host.formsOpen) return host.formsOpen.stage ? null : D.turnKitList(host.root, a);
    return null;
  }
  if (v === "load") {
    /* one reload at a time: a second press while PF2e is still answering
       the first would detach the round that press is about to seat */
    /* nor a press on a breech whose round is still on its way home */
    const p = host.breechOpen;
    if (host.kitBusy || p?.stage) return null;
    const ch = chamberOf(actor, host.kitPanel?.strike ?? null);
    const weapon = ch ? actor.items.get(list(actor.system?.actions)[+ch.strike]?.item?.id) : null;
    const ammo = actor.items.get(a);
    if (!weapon || !ammo) return deny();
    host.kitBusy = true;
    /* the round is PRESENTED at the chamber's mouth and no further: it is
       seated only once PF2e says the weapon holds it */
    if (p) breechStage(host, "feed", a);
    let ok = false;
    try { ok = await loadRound(actor, weapon, ammo); } catch (e) { warn("PF2e HUD | reload", e); } finally { host.kitBusy = false; }
    /* the answer belongs to the panel that asked: one closed (or replaced)
       meanwhile is left alone */
    const here = !!p && host.breechOpen === p;
    /* refused: the round backs out to its row, heard, and the chamber says so */
    if (!ok) { if (here) { breechStage(host, null); D.breechRefused(host.root); } playKitSound("unload"); return deny(); }
    host.lastRound?.set(actor.id, a);
    if (here) seatBreech(host, p);
    return host.spend(ch.reload, false, ctx);
  }
  if (v === "unload") {
    const ch = chamberOf(actor, host.kitPanel?.strike ?? null);
    const weapon = ch ? list(actor.system?.actions)[+ch.strike]?.item : null;
    if (!weapon || host.kitBusy || host.breechOpen?.stage) return deny();
    host.kitBusy = true;
    try { for (const s of loadedOf(weapon)) await s.detach({ skipConfirm: true }); } finally { host.kitBusy = false; }
    return null;
  }
  if (v === "aim") return takeAim(host, actor, k, event, ctx, deny);
  if (v === "panache") return setPanache(actor, !k?.on);
  if (v === "spark") {
    if (!k || k.id !== "ikons") return deny();
    /* a transcendence let the spark loose: this move is free (the ikon's
       own rule) and spends no Shift Immanence */
    const loose = !!host.sparkLoose?.has(actor.id);
    if (a === k.spark && !loose) return deny();
    /* one move at a time, and none while the last is still seating */
    if (host.kitBusy || host.sparkMove) return null;
    /* the list chose; the move plays on the gauge, the instrument */
    if (host.sparkOpen) host.closeKit();
    const shift = loose ? null : actor.items.get(k.shift?.id);
    /* spent only in an encounter: out of combat there are no rounds */
    const spent = !!shift && (freqLeft(shift.system?.frequency, actorInCombat(actor)) ?? 1) <= 0;
    /* the press PRESENTS: the ticks close on the target, nothing moves yet */
    const mv = host.sparkMove = { stage: "present", to: a, free: loose };
    D.sparkStage(host.root, "present", { to: a, free: loose });
    if (spent) { playKitSound("reaper-notch"); backOut(host, "spark", mv); return deny(); }
    playKitSound("reaper-reach");
    host.kitBusy = true;
    let ok = false;
    try {
      if (shift) await useItem(shift, event);
      await setToggle(actor, k.toggle, true, a);
      /* moved is where PF2e's toggle now stands, not what was asked for */
      ok = sparkOf(actor) === a;
    } catch (e) { warn("PF2e HUD | shift immanence", e); } finally { host.kitBusy = false; }
    if (!ok) { backOut(host, "spark", mv); return deny(); }
    host.sparkLoose?.delete(actor.id);
    seatSpark(host, mv, (k.ikons ?? []).find((x) => x.value === a) ?? null);
    return loose ? null : host.spend(k.shift?.cost ?? 1, false, ctx);
  }
  if (v === "use") {
    const item = actor.items.get(a);
    if (!item) return deny();
    /* one of Reaper's moments at a time: a transcendence pressed again while
       the spark is still moving or the last transcendence still plays; and
       none while the spark is loose (it is in no ikon to transcend from) */
    const transcends = k?.id === "ikons" && list(item.system?.traits?.value).includes("transcendence");
    if (transcends && (host.kitBusy || host.sparkMove || host.sparkLoose?.has(actor.id) || host.root?.querySelector?.('[data-kitbar="ikons"]:is([data-stage="seat"], [data-stage="transcend"])'))) return null;
    if (transcends) host.kitBusy = true;
    try { await useItem(item, event); } finally { if (transcends) host.kitBusy = false; }
    /* a transcendence lets the spark loose: the diamond lifts out of its
       ikon and the gauge says "Move the spark"; the next move is free */
    if (k?.id === "ikons" && list(item.system?.traits?.value).includes("transcendence") && host.sparkLoose) {
      host.sparkLoose.add(actor.id);
      playKitSound("reaper-bell");
      playKitSound("reaper-surge");
      if (host.sparkOpen) host.closeKit();
      /* the biggest moment Reaper has (kits/spark.mjs TRANSCEND): a column
         of the soul's light goes up out of the ikon, which is left hollow,
         and the spark comes back down to hang loose over it; the
         transcendence card slides up out of the gauge as it erupts */
      const lit = (k.ikons ?? []).find((x) => x.on && x.transcend?.id === item.id) ?? (k.ikons ?? []).find((x) => x.on);
      const ms = D.sparkTranscend(host.root, { light: host.burst });
      D.kitCard(host.root, cardModel("transcend", { name: item.name, tag: t("GLRAIL.kit.ikons.card.transcend"), img: lit?.img ?? null, text: lit?.transcend?.text ?? "", foot: t("GLRAIL.kit.ikons.card.loose"),
        cost: lit?.transcend?.cost != null ? costGlyph(lit.transcend.cost, "") : "", tone: "void" }), { anchor: host.root?.querySelector('[data-kitbar="ikons"]'), delay: ms * TRANSCEND.crest });
      setTimeout(() => { if (host.sparkLoose?.has(actor.id) && !host.sparkMove) D.sparkStage(host.root, "loose"); }, ms * TRANSCEND.land);
    }
    const cost = item.system?.actionType?.value === "action" ? item.system?.actions?.value ?? 1 : item.system?.actionType?.value === "reaction" ? "r" : null;
    return cost != null ? host.spend(cost, false, ctx) : null;
  }
  if (v === "form") {
    const p = host.formsOpen;
    /* one change at a time, and none while the last is still playing */
    if (host.kitBusy || p?.stage) return null;
    const strike = host.kitPanel?.strike ?? k?.form?.strike;
    const weapon = list(actor.system?.actions)[+strike]?.item;
    if (!weapon || !formsOf(weapon) || formsOf(weapon).key === a) return deny();
    host.kitBusy = true;
    /* the form is PRESENTED (its row held in paper, the slab's ghost) and
       nothing changes until PF2e says the weapon is in it */
    if (p) { p.stage = "present"; p.sel = a; D.formsStage(host.root, "present"); playKitSound("reaper-unlock"); }
    let ok = false;
    try {
      const activation = list(actor.itemTypes?.action).find((i) => i.slug === "activation-shift-weapon");
      if (activation) await useItem(activation, event);
      ok = await shiftForm(actor, weapon, a);
      /* changed is what the weapon now says, not what was asked for */
      ok = ok && formsOf(actor.items?.get?.(weapon.id) ?? weapon)?.key === a;
    } catch (e) { warn("PF2e HUD | shift weapon", e); } finally { host.kitBusy = false; }
    if (!ok) { backOut(host, "forms", p); return deny(); }
    const form = formsOf(actor.items?.get?.(weapon.id) ?? weapon)?.list.find((f) => f.key === a) ?? null;
    if (p && host.formsOpen === p) shiftForms(host, p, form);
    return host.spend(1, false, ctx);
  }
  if (v === "mark") {
    /* one mark at a time */
    if (host.kitBusy || host.marking) return null;
    const targets = [...(game.user.targets ?? [])].filter((tk) => tk.actor && tk.actor !== actor);
    if (targets.length !== 1) { if (!denyMark(host)) ui.notifications?.info(t("GLRAIL.kit.quarry.needTarget")); return deny(); }
    const tk = targets[0];
    const name = host.nameOf(tk) || t("GLRAIL.skill.target");
    const img = tk.document?.texture?.src ?? tk.actor?.img ?? null;
    /* the target is PRESENTED in the slot and no further: it is committed
       only once the character has the effect */
    const p = host.presentMark?.({ stage: "present", card: { name, img } }) ?? null;
    if (p) playKitSound("card");
    host.kitBusy = true;
    let fx = null;
    try {
      const mark = actor.items.get(k?.mark?.id);
      if (mark) await useItem(mark, event);
      fx = await markQuarry(actor, tk, name);
    } catch (e) { warn("PF2e HUD | mark quarry", e); } finally { host.kitBusy = false; }
    /* the answer belongs to the mark that asked */
    const here = !!p && host.marking === p;
    if (!fx) { if (here) refuseMark(host, p); return deny(); }
    if (here) commitMark(host, p);
    return k?.mark?.cost != null ? host.spend(k.mark.cost, false, ctx) : null;
  }
  if (v === "unmark") {
    for (const e of list(actor.itemTypes?.effect).filter((x) => x.getFlag?.(SUITE_ID, QUARRY_FLAG) || x.slug === "effect-quarry")) await e.delete();
    return null;
  }
  if (v === "stance") {
    /* the stance is PRESENTED (its slab lifts) and no further: it stamps
       HELD only once PF2e has applied it */
    const p = host.stancesOpen;
    if (host.kitBusy || p?.stage) return null;
    const st = (k?.stances ?? []).find((x) => x.id === a) ?? k?.stance;
    const item = actor.items.get(st?.id);
    if (!item) return deny();
    host.kitBusy = true;
    if (p) { p.stage = "present"; p.sel = item.id; D.stanceStage(host.root, "present", item.id); playKitSound("detent"); }
    let fx = null;
    try { await useItem(item, event); fx = await applySelfEffect(actor, item); } catch (e) { warn("PF2e HUD | stance", e); } finally { host.kitBusy = false; }
    const here = !!p && host.stancesOpen === p;
    if (!fx) { if (here) { p.stage = null; p.sel = null; D.stanceStage(host.root, null); host.flushHeld?.(); } return deny(); }
    if (here) stampStance(host, p);
    return host.spend(st.cost ?? 1, false, ctx);
  }
  if (v === "flurry") return flurry(host, actor, k, event, ctx, button);
  /* the thaumaturge (kits/exploit.mjs) */
  if (v === "exploit") return exploit(host, actor, k, event, ctx, button);
  if (v === "draw") return drawImplement(host, actor, k, a, event, ctx, button);
  if (v === "reflect") return reflect(host, actor, k, event, ctx, button);
  if (v === "shatter") return shatter(host, actor, k, event, button);
  if (v === "intensify") return intensify(host, actor, k, a === "weapon" || a === "mirror" ? a : null, event, ctx, button);
  return deny();
}

/** Flurry of Blows: one action, two Strikes, the second at the next MAP
 *  step. Both are rolled with the character's first unarmed Strike (else
 *  their first melee one), as PF2e's own variants price them.
 *
 *  The press arms both slots at once (on the gauge and in the drawer); each
 *  fills only once its own Strike's message has been posted and its dice
 *  have landed, so a dialog left open leaves a slot armed, and a Strike let
 *  go clears them quietly. With Stunning Blows armed, a Flurry that lands it
 *  (both hits, one creature, degrees this viewer may see) stamps the chip.
 *  Then the slots clear. */
async function flurry(host, actor, k, event, ctx, button) {
  const s = flurryStrike(actor);
  const item = actor.items.get(k?.flurry?.id);
  if (!s || !item || host.kitFlurry) return host.deny(button);
  slots(host, "arm");
  playKitSound("flurry");
  host.beat("flurry");
  await useItem(item, event);
  const map = host.model?.turnbar?.mine ? host.model.turnbar.map ?? 0 : 0;
  const first = await strikeMessage(s.variants?.[Math.min(2, map)], event);
  if (!first) return slots(host, null);
  await diceSettled(first);
  host.spend(k.flurry.cost ?? 1, true, ctx);
  slots(host, "one"); playKitSound("knock");
  host.monkHero?.("strike", { n: 1, hit: shownHit(host, first) }); playKitSound("strike-slash");
  const second = await strikeMessage(s.variants?.[Math.min(2, map + 1)], event);
  if (!second) { await pause(ms(host, MONK.fill, 140)); return slots(host, null); }
  host.spend(0, true, ctx);
  await diceSettled(second);
  slots(host, "two"); playKitSound("knock-2");
  host.monkHero?.("strike", { n: 2, hit: shownHit(host, second) }); playKitSound("strike-slash");
  if (shownHit(host, first) && shownHit(host, second)) {
    /* both hit: the slots fuse through the press */
    await pause(ms(host, MONK.fill, 140));
    host.monkHero?.("flurry", { tag: t("GLRAIL.kit.monk.twoHits") });
    playKitSound("flurry-hit");
  }
  /* Stunning Blows armed and threatened: the chip waits for the save,
     which PF2e puts on the damage card (the feat's note) */
  const threat = k?.stun?.on ? stunThreat(host, first, second) : null;
  /* the originating turn, read live: one that ended while the second
     Strike's dialog or dice were up has already passed stunTurnEnded, and
     a watch armed for it would never be let go */
  if (threat && (!ctx?.key || turnKey(ctx.combat) === ctx.key)) {
    clearTimeout(host.stunWatch?.timer);
    /* in an encounter it waits until the turn ends (stunTurnEnded);
       outside one, for STUN_WATCH */
    const key = ctx?.key ?? null;
    const watch = { actor: actor.uuid, target: threat.target, dc: k.stun.dc ?? null, at: Date.now(), ttl: key ? Infinity : STUN_WATCH, combat: key ? ctx.combat?.id ?? null : null, key };
    if (!key) watch.timer = setTimeout(() => { if (host.stunWatch === watch) { host.stunWatch = null; host.kitStunWait?.(false); } }, STUN_WATCH);
    host.stunWatch = watch;
    if (threat.shown) host.kitStunWait?.(true);
  }
  await pause(ms(host, MONK.linger, 420));
  if (host.kitFlurry === "two") slots(host, null);
}

/* ── the watcher ────────────────────────────────────────────────── */

/** The one client that writes for an actor: its first active player owner,
 *  else the active GM, never the stream login (it holds GM rights, and its
 *  watcher is off: chosen, nothing would be written). Two clients answering
 *  one roll would light Panache twice. */
export function writesFor(actor) {
  const users = list(game.users), byId = (a, b) => a.id.localeCompare(b.id);
  const owners = users.filter((u) => u.active && !u.isGM && actor.testUserPermission?.(u, "OWNER")).sort(byId);
  const gms = users.filter((u) => u.active && seesTruth(u)).sort(byId);
  const gm = gms.includes(game.users.activeGM) ? game.users.activeGM : gms[0];
  return (owners[0] ?? gm)?.id === game.user.id;
}

const traitsOfMessage = (m) => {
  const ctx = m.flags?.pf2e?.context ?? {};
  const out = new Set(list(ctx.traits).map((x) => (typeof x === "string" ? x : x?.name)).filter(Boolean));
  for (const o of list(ctx.options)) { const t2 = /^(?:item:)?trait:(.+)$/.exec(o)?.[1]; if (t2) out.add(t2); }
  return out;
};

/**
 * Bravado: a success gives Panache, a failure gives it until the end of the
 * character's next turn, a critical failure nothing (Player Core 2,
 * "Bravado"). A finisher spends it: on its damage roll, or on an attack that
 * will roll none (a miss). Read after the dice land, so a flame never lights
 * under dice still tumbling.
 */
export function watchKits({ stream = false, onDeedSpent = null, onSave = null } = {}) {
  if (stream) return;
  /* a saving throw may be the one Stunning Blows waits for (the host's
     own watch decides; kits/act.mjs isStunSave) */
  Hooks.on("createChatMessage", (message) => {
    if (message.flags?.pf2e?.context?.type !== "saving-throw") return;
    try { onSave?.(message); } catch (e) { warn("PF2e HUD | stun save", e); }
  });
  /* One Shot, One Kill's trigger, "You roll Stealth for initiative": any
     such roll (the sheet, the tracker, Combat Intro's posted card) turns the
     toggle on, on the one writing client; a toggle already on is left alone
     (core/pf2e-osok.mjs) */
  Hooks.on("createChatMessage", (message) => {
    const actor = message.actor;
    if (!actor || actor.type !== "character" || !stealthInitiative(message.flags?.pf2e?.context) || !writesFor(actor)) return;
    armOneShot(actor).catch((e) => warn("PF2e HUD | one shot, one kill", e));
  });
  /* One Shot, One Kill: the first hit's damage spends the deed. Once the
     dice have landed every client hears it (`onDeedSpent`: the hero beat,
     on the owner's own rail), and PF2e leaves its toggle on, so the one
     writing client turns it off. */
  Hooks.on("createChatMessage", (message) => {
    const actor = message.actor, ctx = message.flags?.pf2e?.context;
    if (!actor || actor.type !== "character" || !deedSpends(ctx)) return;
    const deed = kitOf(actor)?.deed;
    if (!deed?.on) return;
    diceSettled(message).then(async () => {
      try { onDeedSpent?.(actor, message); } catch (e) { warn("PF2e HUD | deed hero", e); }
      if (writesFor(actor)) await setToggle(actor, deed.id, false);
    }).catch((e) => warn("PF2e HUD | deed", e));
  });
  Hooks.on("createChatMessage", (message) => {
    const actor = message.actor;
    if (!actor || actor.type !== "character" || !list(actor.itemTypes?.feat).some((f) => f.slug === "panache") || !writesFor(actor)) return;
    const kit = kitOf(actor);
    if (kit?.id !== "panache") return;
    const ctx = message.flags?.pf2e?.context;
    if (!ctx) return;
    const traits = traitsOfMessage(message);
    const options = new Set(list(ctx.options));
    /* the finisher toggle is an `all` option: it rides every roll while
       armed, so only a Strike's attack or damage is the finisher */
    const strike = ctx.type === "attack-roll" || (ctx.type === "damage-roll" && list(ctx.domains).includes("strike-damage"));
    const finisher = strike && (traits.has("finisher") || [...options].some((o) => o === "finisher" || o.startsWith("finisher:")));
    diceSettled(message).then(async () => {
      try {
        if (finisher && kit.on) {
          if (ctx.type === "damage-roll" || ["failure", "criticalFailure"].includes(ctx.outcome)) await setPanache(actor, false);
          return;
        }
        if (!traits.has("bravado") || ctx.type === "damage-roll") return;
        if (ctx.outcome === "success" || ctx.outcome === "criticalSuccess") await setPanache(actor, true);
        else if (ctx.outcome === "failure" && !kit.on) await setPanache(actor, true, { brief: true });
      } catch (e) { warn("PF2e HUD | panache", e); }
    });
  });
}

export { chamberOf };
