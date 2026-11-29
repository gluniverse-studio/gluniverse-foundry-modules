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
 *     own modifiers test, on an effect the character owns.
 * A weapon's form is the one write PF2e has no road for: the form's own
 * fields on the same weapon (kits/read.mjs formPatch), so its id, runes and
 * every rule that points at it (an ikon) survive the change.
 *
 * Costs are spent on the rail's own tally, against the turn the press landed
 * in (host.spend), exactly as the rail's other presses.
 */
import { SUITE_ID, warn } from "../../../core/const.mjs";
import { diceSettled } from "../../../core/dice-wait.mjs";
import { FORMS_FLAG, FORM_FLAG, QUARRY_FLAG, QUARRY_SLUG, chamberOf, formCopies, formOfSource, formPatch, formsOf, kitOf, sparkOf } from "./read.mjs";
import { KIT_LEVELS, KIT_SOUNDS, kitCues } from "./moments.mjs";
import { RELOAD } from "./breech.mjs";
import { SHIFT } from "./shift.mjs";
import { SEAT } from "./spark.mjs";
import { heroModel } from "./hero.mjs";
import * as D from "../drive.mjs";

export const PANACHE_UUID = "Compendium.pf2e.feat-effects.Item.uBJsxCzNhje8m8jj";
export const KIT_VOLUME = "ph.kitVolume";

const list = (v) => (Array.isArray(v) ? v : v ? Array.from(v) : []);
const t = (k, d) => (d ? game.i18n.format(k, d) : game.i18n.localize(k));

/* ── sound ──────────────────────────────────────────────────────── */

/** A beat's sound, on this client, at this client's kit volume. */
export function playKitSound(beat) {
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
  return game.pf2e.rollItemMacro(item.uuid, event);
}

/** Apply the self effect an action names, unless the character has it. */
export async function applySelfEffect(actor, item) {
  const uuid = item?.system?.selfEffect?.uuid;
  if (!uuid) return null;
  const had = list(actor.itemTypes?.effect).find((e) => (e.sourceId ?? e._stats?.compendiumSource) === uuid);
  if (had) return had;
  const src = await fromUuid(uuid);
  if (!src) return null;
  const data = src.toObject();
  delete data._id;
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

/** PF2e seated the round this panel `p` presented: the bolt drives it home
 *  and the breech goes back down. Driven by PF2e's answer to the press, for
 *  that weapon and that round, never by a diff (which cannot say whose round
 *  it was: another client's, a second weapon's). Nothing if `p` is no longer
 *  the open breech or is not presenting. */
export function seatBreech(host, p) {
  if (!p || host.breechOpen !== p || p.stage !== "feed") return;
  playKitSound("load");
  D.breechHand(host.root);
  const r = D.kitBeat(host.root, "load");
  breechSeated(host, r?.wait ?? 0);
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
    host.closeKit();
    D.kitBeat(host.root, "load");
  }, wait + ms * RELOAD.sink);
}

/* ── a weapon's forms (kits/shift.mjs) and the spark (kits/spark.mjs) ──
   Both commit only on PF2e's answer to the press that presented. The forms
   drawer is `host.formsOpen` (the open panel's state: `stage`, `sel`);
   the spark moves on the gauge, and `host.sparkMove` is the move in flight
   (`{ stage, to }`), which the host re-applies over a redraw. */

const lengthOf = (host, table) => D.token(host.root, table.length, table.fallback);
const kitCuesLong = (beat) => kitCues(beat, { long: true });

/** PF2e changed the weapon the forms drawer `p` presented: the slab plays
 *  the shift, and the drawer closes as the strike row takes the new name.
 *  Nothing if `p` is no longer the open drawer or is not presenting. */
export function shiftForms(host, p, form = null) {
  if (!p || host.formsOpen !== p || p.stage !== "present") return;
  p.stage = "shift";
  const ms = lengthOf(host, SHIFT);
  /* the anchor is the strike row the new name lands on, measured before the
     drawer moves */
  const row = host.root?.querySelector(".gph-kform")?.closest(".gph-stk") ?? host.root?.querySelector("[data-forms] .gph-rfslab");
  const r = D.kitBeat(host.root, "morph") ?? {}, wait = r.wait ?? 0;
  /* the hero beat: the merged form stamps out over the rail as the name
     opens out of the bar, and folds back into the strike row */
  if (form) D.kitHero(host.root, heroModel("form", { name: form.name, tag: t("GLRAIL.kit.forms.hero"), num: form.die, tone: "void" }), { anchor: row, burst: host.burst, delay: wait + ms * SHIFT.merge });
  for (const [id, at] of kitCuesLong("morph")) setTimeout(() => playKitSound(id), wait + at * ms);
  setTimeout(() => {
    if (host.formsOpen !== p) return;
    host.closeKit();
    /* the strike row closes on the new name (silent: the lock was heard) */
    D.kitBeat(host.root, "morph");
  }, wait + ms * SHIFT.sink);
}

/** PF2e moved the spark the gauge presented (`mv`, the move in flight):
 *  the diamond runs to the new ikon and seats, and the gauge rests. */
export function seatSpark(host, mv, ikon = null) {
  if (!mv || host.sparkMove !== mv || mv.stage !== "present") return;
  mv.stage = "seat";
  const ms = lengthOf(host, SEAT);
  const r = D.kitBeat(host.root, "spark") ?? {}, wait = r.wait ?? 0;
  /* the hero beat: the ikon the spark seats in stamps out over the gauge as
     the ticks snap, and folds back into it */
  if (ikon) D.kitHero(host.root, heroModel("spark", { name: ikon.name, tag: t("GLRAIL.kit.ikons.hero"), num: ikon.num, tone: "void" }), { anchor: host.root?.querySelector("[data-kitbar] [data-ikon].is-to"), burst: host.burst, delay: wait + ms * SEAT.claws });
  for (const [id, at] of kitCuesLong("spark")) setTimeout(() => playKitSound(id), wait + at * ms);
  setTimeout(() => {
    if (host.sparkMove !== mv) return;
    host.sparkMove = null;
    D.sparkStage(host.root, null);
    host.flushHeld?.();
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
  if (lit) await lit.delete();
  const src = await fromUuid(PANACHE_UUID);
  const data = src ? src.toObject() : { name: "Effect: Panache", type: "effect", system: { slug: "effect-panache" } };
  delete data._id;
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
    /* refused: the round backs out to the drum, heard, and the chamber says so */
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
  if (v === "aim") {
    const item = actor.items.get(k?.aim?.id);
    if (!item) return deny();
    await useItem(item, event);
    await applySelfEffect(actor, item);
    return host.spend(k.aim.cost, false, ctx);
  }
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
    const spent = !!shift && !!game.combat?.started && (shift.system?.frequency?.value ?? 1) <= 0;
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
    const at = (k.ikons ?? []).findIndex((x) => x.value === a);
    seatSpark(host, mv, at >= 0 ? { name: k.ikons[at].name, num: String(at + 1) } : null);
    return loose ? null : host.spend(k.shift?.cost ?? 1, false, ctx);
  }
  if (v === "use") {
    const item = actor.items.get(a);
    if (!item) return deny();
    await useItem(item, event);
    /* a transcendence lets the spark loose: the diamond lifts out of its
       ikon and the gauge says "Move the spark"; the next move is free */
    if (k?.id === "ikons" && list(item.system?.traits?.value).includes("transcendence") && host.sparkLoose) {
      host.sparkLoose.add(actor.id);
      playKitSound("reaper-bell");
      playKitSound("reaper-surge");
      if (host.sparkOpen) host.closeKit();
      D.sparkStage(host.root, "loose");
      /* the biggest beat Reaper has: the transcendence stamps out over the
         rail with the shockwave, and folds back into the loose spark */
      D.kitHero(host.root, heroModel("transcend", { name: item.name, tag: t("GLRAIL.kit.ikons.heroTranscend"), num: "", tone: "void" }), { anchor: host.root?.querySelector("[data-kitbar] [data-ikon].on"), burst: host.burst });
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
    if (p && host.formsOpen === p) shiftForms(host, p, form); else host.closeKit();
    return host.spend(1, false, ctx);
  }
  if (v === "mark") {
    const targets = [...(game.user.targets ?? [])].filter((tk) => tk.actor && tk.actor !== actor);
    if (targets.length !== 1) { ui.notifications?.info(t("GLRAIL.kit.quarry.needTarget")); return deny(); }
    const tk = targets[0];
    const name = host.nameOf(tk) || t("GLRAIL.skill.target");
    const mark = actor.items.get(k?.mark?.id);
    if (mark) await useItem(mark, event);
    await markQuarry(actor, tk, name);
    return k?.mark?.cost != null ? host.spend(k.mark.cost, false, ctx) : null;
  }
  if (v === "unmark") {
    for (const e of list(actor.itemTypes?.effect).filter((x) => x.getFlag?.(SUITE_ID, QUARRY_FLAG) || x.slug === "effect-quarry")) await e.delete();
    return null;
  }
  if (v === "stance") {
    const item = actor.items.get(k?.stance?.id);
    if (!item) return deny();
    await useItem(item, event);
    await applySelfEffect(actor, item);
    return host.spend(k.stance.cost ?? 1, false, ctx);
  }
  if (v === "flurry") return flurry(host, actor, k, event, ctx, button);
  return deny();
}

/** Flurry of Blows: one action, two Strikes, the second at the next MAP
 *  step. Both are rolled with the character's first unarmed Strike (else
 *  their first melee one), as PF2e's own variants price them. */
async function flurry(host, actor, k, event, ctx, button) {
  const strikes = list(actor.system?.actions).filter((s) => s?.type === "strike" && s.ready !== false);
  const s = strikes.find((x) => x.item?.category === "unarmed" || list(x.item?.system?.traits?.value).includes("unarmed")) ?? strikes.find((x) => !x.item?.isRanged) ?? strikes[0];
  const item = actor.items.get(k?.flurry?.id);
  if (!s || !item) return host.deny(button);
  playKitSound("flurry");
  host.beat("flurry");
  await useItem(item, event);
  const map = host.model?.turnbar?.mine ? host.model.turnbar.map ?? 0 : 0;
  await s.variants?.[Math.min(2, map)]?.roll({ event });
  await s.variants?.[Math.min(2, map + 1)]?.roll({ event });
  host.spend(k.flurry.cost ?? 1, true, ctx);
  host.spend(0, true, host.spendCtx());
}

/* ── the watcher ────────────────────────────────────────────────── */

/** The one client that writes for an actor: its first active player owner,
 *  else the active GM. Two clients answering one roll would light Panache
 *  twice. */
export function writesFor(actor) {
  const owners = list(game.users).filter((u) => u.active && !u.isGM && actor.testUserPermission?.(u, "OWNER")).sort((a, b) => a.id.localeCompare(b.id));
  return (owners[0] ?? game.users.activeGM)?.id === game.user.id;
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
export function watchKits({ stream = false } = {}) {
  if (stream) return;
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
