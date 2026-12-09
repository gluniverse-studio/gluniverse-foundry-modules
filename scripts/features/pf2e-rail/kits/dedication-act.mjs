/**
 * PF2e HUD — dedication tabs, the presses and the GM's half.
 * The Foundry side of kits/dedication.mjs.
 *
 * The thralls:
 *   - a press only PRESENTS: Raise or Create Thrall puts the tab in `place`
 *     (it asks for a square), and a square clicked on the canvas (Medium, or
 *     Small on a Shift-click) is sent to the authority GM (`DED_SOCKET`, op
 *     `raise`). The thrall exists only once
 *     the GM's client has made its token; the tab's pip seats on that change
 *     (kits/thralls.mjs thrallBeats), the long form only for this rail's own
 *     press. A refused square is said on the tab and nothing is spent.
 *   - the GM re-derives everything (core/socket.mjs `meta.attested`): the
 *     sender owns the caster, the caster's token is on that scene, the square
 *     is within 30 feet and free. Thralls are tokens of ONE world NPC per
 *     caster ("Thrall (<name>)", in the `THRALL_FOLDER` folder), made on first
 *     use with the thrall trait's fixed statistics (`THRALL_TRAIT`) and
 *     nothing that follows the caster, owned by the caster's owners so the
 *     player moves them.
 *   - Muscle Barrier: the tab asks for the thrall (within 30 feet), then the
 *     willing creature within 15 feet of it (the caster is one press); then
 *     PF2e's cast (the card, the Focus Point), and the GM, re-checking both
 *     distances, takes the thrall off and puts PF2e's own Spell Effect:
 *     Muscle Barrier (temporary Hit Points `@item.level * 10`) on that
 *     creature at the spell's rank (op `spend`).
 *   - Command a Thrall is one of seven verbs. Strike and Escape are the
 *     caster's own roll (the spellcasting entry's spell attack, with the turn
 *     bar's MAP step as PF2e's `multiple-attack-penalty` modifier); the
 *     Strike's damage is a separate press in the type the player picks. The
 *     other five post PF2e's action card for the caster, and the chosen
 *     thrall is controlled to move.
 *   - a thrall's minute is world time: the authority GM sweeps the tokens
 *     whose minute is over (`updateWorldTime`, `updateCombat`).
 */
import { SUITE_ID, warn } from "../../../core/const.mjs";
import { emitSocket, onSocket } from "../../../core/socket.mjs";
import { authorityGM, isAuthority } from "../../../core/gm-authority.mjs";
import { useHeld } from "../../../core/pf2e-frequency.mjs";
import { turnKey } from "../turn.mjs";
import * as D from "../drive.mjs";
import { dedVerb, dedicationsAt } from "./dedication.mjs";
import { BARRIER_EFFECT, BARRIER_REACH, COMMAND_VERBS, MAP_STEP, MINUTE, RAISE_RANGE, ROLLED_VERBS, STRIKE_TYPES, THRALL_BEAT, THRALL_FLAG, THRALL_FOLDER, THRALL_OF, THRALL_SIZES, THRALL_TRAIT, barrierAllowed, barrierPick, casterOf, raiseAllowed, strikeFormula, withinFeet } from "./thralls.mjs";

export const DED_SOCKET = "pf2e-rail.thralls";

const list = (v) => (Array.isArray(v) ? v : v ? Array.from(v) : []);
const t = (k, d) => (d ? game.i18n.format(k, d) : game.i18n.localize(k));
const flagOf = (doc, key) => doc?.flags?.[SUITE_ID]?.[key] ?? doc?.getFlag?.(SUITE_ID, key) ?? null;

/* ── what the host reads ────────────────────────────────────────── */

/** The caster's live thralls on `scene` as plain rows for kits/thralls.mjs. */
export function thrallTokensOf(actor, scene = globalThis.canvas?.scene) {
  if (!actor || !scene) return [];
  return list(scene.tokens).filter((d) => flagOf(d, THRALL_FLAG)?.owner === actor.uuid).map((d) => ({ id: d.id, name: d.name, flag: flagOf(d, THRALL_FLAG) }));
}

/** The ctx kits/dedication.mjs hands the thralls' reader. */
export function thrallCtx(host, actor) {
  const combat = host.combatNow ?? null;
  const key = turnKey(combat);
  return { tokens: thrallTokensOf(actor), now: game.time?.worldTime ?? 0, inCombat: !!combat, raisedThisTurn: !!key && host.thrallTurn?.get(actor.id) === key, dtype: host.dedStages?.thralls?.dtype ?? null };
}

/* ── the stage (the press in flight) ────────────────────────────── */

/** The tab's stage for one dedication: `place`, `raise`, `barrier`, or none. */
export function dedStage(host, id, stage = null, o = {}) {
  host.dedStages ??= {};
  const prev = host.dedStages[id] ?? {};
  /* what the player chose (a thrall row, a damage type) outlives every stage */
  const keep = { sel: prev.sel ?? null, dtype: prev.dtype ?? null };
  if (!stage) host.dedStages[id] = keep;
  else host.dedStages[id] = { ...keep, ...o, stage, at: Date.now() };
  host.render?.();
  return host.dedStages[id];
}

/** The stages as the view draws them: each with how long it has played. */
export function dedStagesNow(host, now = Date.now()) {
  const out = {};
  for (const [id, s] of Object.entries(host.dedStages ?? {})) out[id] = { ...s, ...(s.at ? { ago: now - s.at } : {}) };
  return out;
}

/** A beat that ends by itself (`raise`, `barrier`): the stage is dropped
 *  when its length is over, and the redraw lands on the readout. */
function playStage(host, id, stage, o = {}) {
  const beat = THRALL_BEAT[stage];
  const s = dedStage(host, id, stage, o);
  const ms = msOf(host, beat?.token, beat?.ms ?? 600);
  clearTimeout(host.dedTimer?.[id]);
  (host.dedTimer ??= {})[id] = setTimeout(() => { if (host.dedStages?.[id] === s) dedStage(host, id, null); }, ms);
  return ms;
}

/** A motion token's length on this screen (the motion tier scales it). */
const msOf = (host, name, fallback) => (name ? D.token(host.root ?? null, name, fallback) : fallback);

/* ── the canvas: one click at a time ───────────────────────────── */

/** Wait for a click on the canvas (left button), eaten so the board does
 *  not also act on it. Resolves { p, shift } (the point in canvas
 *  coordinates), a value handed to `host.dedResolve` (a press on the tab,
 *  such as "yourself"), or null when the wait is cancelled
 *  (`host.dedCancel`). */
function pickPoint(host) {
  const board = document.getElementById("board");
  if (!board || !globalThis.canvas?.ready) return Promise.resolve(null);
  return new Promise((done) => {
    /* #board IS the canvas PIXI listens on, so a capture listener on it runs
       after PIXI's own (same element, registration order): a click on a
       token selected it, the rail's subject changed and the pick was
       cancelled. The window's capture phase runs before anything on the
       board; the press is eaten there, and its pointerup with it. */
    let eat = false;
    const down = (e) => {
      if (e.target !== board || e.button !== 0) return;
      e.preventDefault(); e.stopImmediatePropagation();
      eat = true;
      const p = canvas.canvasCoordinatesFromClient?.({ x: e.clientX, y: e.clientY }) ?? null;
      finish(p ? { p, shift: !!e.shiftKey } : null);
    };
    const up = (e) => { if (!eat || e.button !== 0) return; eat = false; e.preventDefault(); e.stopImmediatePropagation(); window.removeEventListener("pointerup", up, { capture: true }); };
    const finish = (v) => { window.removeEventListener("pointerdown", down, { capture: true }); if (!eat) window.removeEventListener("pointerup", up, { capture: true }); board.style.cursor = ""; host.dedCancel = null; host.dedResolve = null; done(v); };
    window.addEventListener("pointerdown", down, { capture: true });
    window.addEventListener("pointerup", up, { capture: true });
    board.style.cursor = "crosshair";
    host.dedCancel = () => finish(null);
    host.dedResolve = (v) => finish(v);
  });
}

/** The grid offset of a canvas point, and the centre of that square. */
const squareOf = (p) => {
  const g = canvas.grid;
  const off = g.getOffset?.(p) ?? { i: Math.floor(p.y / g.size), j: Math.floor(p.x / g.size) };
  const c = g.getCenterPoint?.(off) ?? { x: (off.j + 0.5) * g.size, y: (off.i + 0.5) * g.size };
  return { off, center: c };
};

/** The token under a canvas point (the topmost visible one), or null. */
function tokenAt(p) {
  const size = canvas.grid?.size ?? 100;
  const hit = (tk) => {
    if (tk.bounds?.contains) return tk.bounds.contains(p.x, p.y);
    const d = tk.document ?? tk;
    return p.x >= d.x && p.x < d.x + (d.width ?? 1) * size && p.y >= d.y && p.y < d.y + (d.height ?? 1) * size;
  };
  return [...list(canvas.tokens?.placeables)].reverse().find((tk) => tk.visible !== false && hit(tk)) ?? null;
}

/** A placeable token's square (its centre's grid offset). */
const offsetOf = (tk) => {
  const size = canvas.grid?.size ?? 100, d = tk?.document ?? tk;
  const c = tk?.center ?? (d ? { x: d.x + ((d.width ?? 1) * size) / 2, y: d.y + ((d.height ?? 1) * size) / 2 } : null);
  return c ? canvas.grid.getOffset?.(c) ?? { i: Math.floor(c.y / size), j: Math.floor(c.x / size) } : null;
};

/* ── the presses ────────────────────────────────────────────────── */

/** A press on a dedication tab or its drawer (`data-ded`). */
export async function dedPress(host, value, button, event) {
  const actor = host.subj?.actor;
  const { ded, verb, arg } = dedVerb(value);
  /* the model as the tab draws it: the turn bar's MAP step and the damage
     type picked are applied by dedicationsAt, never stored in host.model */
  const tb = host.model?.turnbar;
  const m = dedicationsAt(host.model?.deds ?? [], { map: tb?.mine ? tb.map ?? 0 : 0, stages: dedStagesNow(host) }).find((d) => d.id === ded) ?? null;
  if (!actor || !m) return host.deny(button);
  if (verb === "open") return host.openDed(ded);
  if (verb === "cancel") { host.dedCancel?.(); return dedStage(host, ded, null); }
  if (verb === "pick") { host.dedStages ??= {}; host.dedStages[ded] = { ...(host.dedStages[ded] ?? {}), sel: arg }; return host.render(); }
  if (verb === "dtype") { if (!STRIKE_TYPES.includes(arg)) return host.deny(button); host.dedStages ??= {}; host.dedStages[ded] = { ...(host.dedStages[ded] ?? {}), dtype: arg }; return host.render(); }
  if (verb === "self") { if (!host.dedResolve) return host.deny(button); return void host.dedResolve({ self: true }); }
  if (button.getAttribute("aria-disabled") === "true") return host.deny(button);
  if (ded !== "thralls") return host.deny(button);
  const ctx = host.spendCtx();
  if (verb === "raise" || verb === "create") return raise(host, actor, m, verb, event, ctx, button);
  if (verb === "command") return command(host, actor, m, arg, event, ctx, button);
  if (verb === "damage") return damage(host, actor, m, arg === "crit", button);
  if (verb === "barrier") return barrier(host, actor, m, event, ctx, button);
  return host.deny(button);
}

/** Raise (the dedication's action: one thrall, once per turn) or Create
 *  Thrall (the cantrip: two). The tab asks for the squares; the first one
 *  picked casts (so a raise put away costs nothing), each is sent to the GM. */
async function raise(host, actor, m, verb, event, ctx, button) {
  if (host.dedStages?.thralls?.stage === "place") return null;
  const gm = authorityGM();
  if (!gm) { ui.notifications?.warn?.(t("GLRAIL.ded.thralls.noGM")); return host.deny(button); }
  const token = actor.getActiveTokens?.(true, true)?.[0] ?? null;
  if (!token || token.parent?.id !== canvas.scene?.id) { ui.notifications?.info?.(t("GLRAIL.ded.thralls.noToken")); return host.deny(button); }
  const via = verb === "create" ? "spell" : "ded";
  let left = verb === "create" ? m.create?.n ?? 2 : 1;
  if (host.open.drawer === "ded") { host.open.drawer = null; }
  dedStage(host, "thralls", "place", { left, via });
  let cast = false;
  while (left > 0) {
    const pick = await pickPoint(host);
    if (!pick?.p) break;
    const sq = squareOf(pick.p);
    const size = pick.shift ? "sm" : "med";
    const from = canvas.grid.getOffset?.(token.object?.center ?? { x: token.x, y: token.y }) ?? null;
    if (!withinFeet(from, sq.off, RAISE_RANGE, canvas.scene.grid?.distance ?? 5)) { ui.notifications?.info?.(t("GLRAIL.ded.thralls.outOfRange", { range: RAISE_RANGE })); continue; }
    /* the GM's own rule for a taken square, asked here first: refused there, the cast would be spent for nothing.
       Only tokens this player can see: a hidden one is the GM's silent refusal, never a message */
    const gs = canvas.scene.grid?.size ?? canvas.grid.size;
    if (list(canvas.scene.tokens).some((d) => !d.hidden && d.object?.visible !== false && Math.floor((d.y + 1) / gs) === sq.off.i && Math.floor((d.x + 1) / gs) === sq.off.j)) { ui.notifications?.info?.(t("GLRAIL.ded.thralls.occupied")); continue; }
    if (!cast) {
      cast = true;
      try {
        if (via === "spell") await castSpell(actor, m.create);
        else { const feat = actor.items.get(m.raise?.id); if (feat) await useHeld(feat, () => game.pf2e.rollItemMacro(feat.uuid, event)); }
      } catch (e) { warn("PF2e HUD | raise thrall", e); }
      host.spend(1, false, ctx);
      if (via === "ded" && ctx?.key) (host.thrallTurn ??= new Map()).set(actor.id, ctx.key);
    }
    host.thrallAsk = { at: Date.now(), via };
    ask(gm, { op: "raise", caster: actor.uuid, scene: canvas.scene.id, x: sq.center.x, y: sq.center.y, via, size });
    left -= 1;
    if (left > 0) dedStage(host, "thralls", "place", { left, via });
  }
  if (host.dedStages?.thralls?.stage === "place") dedStage(host, "thralls", null);
  return null;
}

/** Ask the authority GM: over the socket, or here when this client is it
 *  (a socket event never comes back to its sender). */
function ask(gm, payload) {
  if (gm.isSelf) return void onAsk(payload, null, { attested: game.user.id }).catch((e) => warn("PF2e HUD | thralls", e));
  emitSocket(DED_SOCKET, payload, { recipients: [gm.id] });
}

/** Cast a spell through PF2e (its card, its slot or Focus Point). */
async function castSpell(actor, s) {
  const spell = actor.items.get(s?.id);
  const entry = spell ? actor.items.get(s.entry ?? spell.system?.location?.value) ?? spell.spellcasting : null;
  if (!spell) return false;
  if (entry?.cast) { await entry.cast(spell, { rank: s.rank ?? undefined }); return true; }
  await spell.toMessage?.();
  return true;
}

/** PF2e's DamageRoll class (CONFIG lists it; the system does not export it). */
const damageRollClass = () => list(globalThis.CONFIG?.Dice?.rolls).find((r) => r?.name === "DamageRoll") ?? globalThis.Roll ?? null;

/** Command a Thrall, one of its seven verbs. Strike and Escape roll from the
 *  caster: the spell attack, at the turn bar's MAP step; they count as the
 *  caster's attack. The others post PF2e's own action card for the caster.
 *  Each is the Command's one action; the chosen thrall is put in hand. */
async function command(host, actor, m, verb, event, ctx, button) {
  const row = COMMAND_VERBS.find(([v]) => v === verb);
  if (!row || !m.thralls.length) return host.deny(button);
  const id = barrierPick(m, host.dedStages?.thralls?.sel);
  const rolled = ROLLED_VERBS.includes(verb);
  if (rolled) {
    const s = m.strike;
    const stat = s ? actor.items.get(s.entry)?.statistic ?? null : null;
    const check = stat?.check ?? stat;
    if (!check?.roll) return host.deny(button);
    const Modifier = game.pf2e?.Modifier;
    const modifiers = s.step > 0 && Modifier ? [new Modifier({ slug: "multiple-attack-penalty", label: "PF2E.MultipleAttackPenalty", modifier: -MAP_STEP * s.step, type: "untyped" })] : [];
    const label = t(verb === "strike" ? "GLRAIL.ded.thralls.strikeLabel" : "GLRAIL.ded.thralls.escapeLabel");
    host.expect?.(button);
    try {
      await check.roll({
        event, label, title: label, modifiers,
        traits: verb === "strike" ? ["attack", "unarmed"] : ["attack"],
        extraRollOptions: ["thrall", "action:command-a-thrall", `action:${verb}`, ...(verb === "strike" ? ["item:category:unarmed", "item:melee"] : [])],
        ...(verb === "strike" ? { dc: { slug: "ac" } } : {}),
      });
    } catch (e) { warn(`PF2e HUD | thrall ${verb}`, e); return host.deny(button); }
    host.spend(m.command.cost ?? 1, true, ctx);
  } else {
    const src = await fromUuid(row[1]).catch(() => null);
    const Item = globalThis.CONFIG?.Item?.documentClass;
    /* the actions pack's own item, posted as the caster's (it is not on the
       sheet). Its origin names the pack's item: an origin inside the caster
       resolves to nothing, and a chat card that reads its item by it (Chat
       Cards) then says "Item" where the verb belongs. */
    if (src && Item) {
      try {
        const temp = await new Item(src.toObject(), { parent: actor }).toMessage?.(event, { create: false });
        const data = temp?.toObject?.();
        if (data) {
          if (data.flags?.pf2e?.origin) data.flags.pf2e.origin.uuid = row[1];
          const Msg = globalThis.ChatMessage?.implementation ?? globalThis.ChatMessage;
          await Msg.create(data);
        }
      } catch (e) { warn("PF2e HUD | command a thrall", e); }
    }
    host.spend(m.command.cost ?? 1, false, ctx);
  }
  const tk = canvas.tokens?.get?.(id);
  if (tk?.isOwner) tk.control({ releaseOthers: true });
  return null;
}

/** The thrall Strike's damage, in the type the player picked; a critical
 *  doubles it. PF2e's own DamageRoll, so its apply buttons work. Free: the
 *  Strike was the action. */
async function damage(host, actor, m, crit, button) {
  const s = m.strike;
  const DR = damageRollClass();
  if (!s || !DR) return host.deny(button);
  const type = STRIKE_TYPES.includes(s.dtype) ? s.dtype : STRIKE_TYPES[0];
  try {
    const roll = new DR(strikeFormula(s.dice, type, crit));
    await roll.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor: t("GLRAIL.ded.thralls.damageFlavor", { type: t(`GLRAIL.ded.thralls.dtype.${type}`) }) });
  } catch (e) { warn("PF2e HUD | thrall damage", e); return host.deny(button); }
  return null;
}

/** Muscle Barrier: pick the thrall (within 30 feet), then the willing
 *  creature within 15 feet of it (the caster is one press on the tab); then
 *  PF2e's cast (the card, the Focus Point), and the GM takes the thrall and
 *  puts the effect on that creature. The tab plays the barrier beat on this
 *  rail once the thrall is gone. */
async function barrier(host, actor, m, event, ctx, button) {
  if (!m.thralls.length || !m.barrier || m.barrier.focus[0] < 1) return host.deny(button);
  if (host.dedStages?.thralls?.stage && host.dedStages.thralls.stage !== "raise" && host.dedStages.thralls.stage !== "barrier") return null;
  const gm = authorityGM();
  if (!gm) { ui.notifications?.warn?.(t("GLRAIL.ded.thralls.noGM")); return host.deny(button); }
  const ctok = actor.getActiveTokens?.(false, false)?.[0] ?? null;
  if (!ctok) { ui.notifications?.info?.(t("GLRAIL.ded.thralls.noToken")); return host.deny(button); }
  const feet = canvas.scene?.grid?.distance ?? 5;
  if (host.open.drawer === "ded") host.open.drawer = null;
  const done = () => { if (["bthrall", "btarget"].includes(host.dedStages?.thralls?.stage)) dedStage(host, "thralls", null); return null; };
  /* the thrall */
  dedStage(host, "thralls", "bthrall");
  let thrall = null;
  while (!thrall) {
    const pick = await pickPoint(host);
    if (!pick?.p) return done();
    const tk = tokenAt(pick.p);
    if (!tk || !m.thralls.some((x) => x.id === tk.id)) { ui.notifications?.info?.(t("GLRAIL.ded.thralls.notThrall")); continue; }
    if (!withinFeet(offsetOf(ctok), offsetOf(tk), RAISE_RANGE, feet)) { ui.notifications?.info?.(t("GLRAIL.ded.thralls.thrallRange", { range: RAISE_RANGE })); continue; }
    thrall = tk;
  }
  /* the willing creature: a token within 15 feet of the thrall, or the caster */
  dedStage(host, "thralls", "btarget", { thrall: thrall.id, casterName: actor.name });
  let who = null;
  while (!who) {
    const pick = await pickPoint(host);
    if (!pick) return done();
    const tk = pick.self ? ctok : tokenAt(pick.p);
    if (!tk || tk.id === thrall.id) continue;
    if (!withinFeet(offsetOf(thrall), offsetOf(tk), BARRIER_REACH, feet)) { ui.notifications?.info?.(t("GLRAIL.ded.thralls.outOfReach", { reach: BARRIER_REACH })); continue; }
    who = tk;
  }
  done();
  try { await castSpell(actor, m.barrier); } catch (e) { warn("PF2e HUD | muscle barrier", e); return host.deny(button); }
  host.spend(m.barrier.cost ?? 2, false, ctx);
  (host.thrallSpent ??= new Set()).add(thrall.id);
  host.thrallBarrier = { id: thrall.id, who: host.nameOf?.(who) || who.name, temp: m.barrier.temp, at: Date.now() };
  const target = who.document?.uuid ?? who.actor?.uuid ?? null;
  ask(gm, { op: "spend", caster: actor.uuid, scene: canvas.scene?.id, token: thrall.id, target });
  return null;
}

/* ── the moments ────────────────────────────────────────────────── */

/** Play what the thrall model's change says, on this rail (kits/thralls.mjs
 *  thrallBeats). The long form only answers this rail's own press. */
export function playThrallBeats(host, beats) {
  for (const b of beats ?? []) {
    if (b.beat === "raise") {
      const own = host.thrallAsk && Date.now() - host.thrallAsk.at < 8000;
      if (own) { host.thrallAsk = null; playStage(host, "thralls", "raise", { ids: b.ids }); }
      else shortBeat(host, "seat");
    }
    if (b.beat === "spend") {
      const own = host.thrallBarrier && b.ids.includes(host.thrallBarrier.id);
      if (own) { const { who, temp } = host.thrallBarrier; host.thrallBarrier = null; playStage(host, "thralls", "barrier", { gone: b.ids.map((id) => ({ id, how: "spend" })), who, temp }); }
      else shortBeat(host, "spend");
      for (const id of b.ids) host.thrallSpent?.delete(id);
    }
    if (b.beat === "end") shortBeat(host, "end");
  }
}

/** The gauge's short form: a class on the tab for one beat's length. */
function shortBeat(host, beat) {
  const el = host.root?.querySelector('[data-ded-tab="thralls"]');
  if (!el) return;
  el.classList.remove(`is-${beat}`); void el.offsetWidth; el.classList.add(`is-${beat}`);
  setTimeout(() => el.classList.remove(`is-${beat}`), msOf(host, THRALL_BEAT[beat]?.token, THRALL_BEAT[beat]?.ms ?? 400));
}

/* ── the GM's half ──────────────────────────────────────────────── */

/** The world NPC a caster's thralls are tokens of: made on first use, in
 *  the suite folder, owned by the caster's owners, with the thrall trait's
 *  fixed statistics (`THRALL_TRAIT`: level −1, 1 Hit Point, Speed 15 feet,
 *  its immunities) and nothing else. A thrall fails every check and every
 *  check against it succeeds, so it has no AC or saves that mean anything,
 *  and nothing on it follows the caster: its Strike and Escape are the
 *  caster's rolls. */
export async function ensureThrallActor(caster) {
  const has = list(game.actors).find((a) => a.type === "npc" && flagOf(a, THRALL_OF) === caster.uuid) ?? null;
  if (has) return has;
  const ownership = { default: 0 };
  for (const u of list(game.users)) if (!u.isGM && caster.testUserPermission?.(u, "OWNER")) ownership[u.id] = 3;
  let folder = list(game.folders).find((f) => f.type === "Actor" && f.name === THRALL_FOLDER) ?? null;
  if (!folder) folder = await Folder.create({ name: THRALL_FOLDER, type: "Actor" });
  const Actor = CONFIG.Actor.documentClass;
  const name = game.i18n.format("GLRAIL.ded.thralls.actorName", { name: caster.name });
  return Actor.create({
    name, type: "npc", img: "icons/svg/skull.svg", folder: folder?.id ?? null, ownership,
    system: {
      details: { level: { value: THRALL_TRAIT.level }, publicNotes: `<p>${game.i18n.localize("GLRAIL.ded.thralls.actorNotes")}</p>` },
      attributes: {
        hp: { value: THRALL_TRAIT.hp, max: THRALL_TRAIT.hp },
        speed: { value: THRALL_TRAIT.speed, otherSpeeds: [] },
        immunities: THRALL_TRAIT.immune.map((type) => ({ type })),
      },
      traits: { value: [...THRALL_TRAIT.traits], rarity: "common", size: { value: "med" } },
    },
    prototypeToken: { actorLink: false, disposition: 1, name, texture: { src: "icons/svg/skull.svg" } },
    flags: { [SUITE_ID]: { [THRALL_OF]: caster.uuid } },
  });
}

/** The authority GM's answer: re-derive everything from the documents. */
export async function onAsk(payload, _claimed, meta) {
  if (!isAuthority()) return;
  const user = game.users.get(meta?.attested ?? "");
  const caster = await fromUuid(String(payload?.caster ?? "")).catch(() => null);
  const scene = game.scenes.get(String(payload?.scene ?? ""));
  if (!user || !caster || caster.type !== "character") return;
  const owns = !!caster.testUserPermission?.(user, "OWNER");
  if (payload.op === "raise") {
    const ctoken = scene ? list(scene.tokens).find((d) => d.actorId === caster.id || d.actor?.uuid === caster.uuid) : null;
    const size = scene?.grid?.size ?? canvas.grid?.size ?? 100;
    const p = { x: +payload.x, y: +payload.y };
    const off = { i: Math.floor(p.y / size), j: Math.floor(p.x / size) };
    const from = ctoken ? { i: Math.floor((ctoken.y + size / 2) / size), j: Math.floor((ctoken.x + size / 2) / size) } : null;
    const occupied = !!scene && list(scene.tokens).some((d) => Math.floor((d.y + 1) / size) === off.i && Math.floor((d.x + 1) / size) === off.j);
    const why = raiseAllowed({ owns, scene: !!scene && !!ctoken, inRange: withinFeet(from, off, RAISE_RANGE, scene?.grid?.distance ?? 5), occupied });
    if (why) return void warn(`PF2e HUD | thrall refused (${why})`);
    const npc = await ensureThrallActor(caster);
    if (!npc) return;
    const now = game.time.worldTime;
    const tsize = payload.size === "sm" ? "sm" : "med";
    const data = (await npc.getTokenDocument({ x: off.j * size, y: off.i * size, hidden: false, width: 1, height: 1 })).toObject();
    /* Small or Medium per token (one NPC): the token's own scale, PF2e's size link off */
    foundry.utils.setProperty(data, "texture.scaleX", THRALL_SIZES[tsize].scale);
    foundry.utils.setProperty(data, "texture.scaleY", THRALL_SIZES[tsize].scale);
    foundry.utils.setProperty(data, "flags.pf2e.linkToActorSize", false);
    foundry.utils.setProperty(data, `flags.${SUITE_ID}.${THRALL_FLAG}`, { owner: caster.uuid, at: now, until: now + MINUTE, via: payload.via === "spell" ? "spell" : "ded", size: tsize });
    await scene.createEmbeddedDocuments("Token", [data]);
    return;
  }
  if (payload.op === "spend") {
    if (!scene) return;
    const tok = scene.tokens.get(String(payload.token ?? ""));
    if (!tok || flagOf(tok, THRALL_FLAG)?.owner !== caster.uuid) return;
    /* the willing creature: a token (its uuid), else an actor's token on the scene */
    const target = await fromUuid(String(payload.target ?? "")).catch(() => null);
    const tTok = target?.documentName === "Token" ? (target.parent?.id === scene.id ? target : null) : target ? list(scene.tokens).find((d) => d.actor?.uuid === target.uuid || d.actorId === target.id) ?? null : null;
    const tActor = tTok?.actor ?? null;
    const ctoken = list(scene.tokens).find((d) => d.actorId === caster.id || d.actor?.uuid === caster.uuid) ?? null;
    const size = scene.grid?.size ?? 100;
    const sq = (d) => (d ? { i: Math.floor((d.y + size / 2) / size), j: Math.floor((d.x + size / 2) / size) } : null);
    const why = barrierAllowed({ owns, caster: sq(ctoken), thrall: sq(tok), target: sq(tTok), size: scene.grid?.distance ?? 5 });
    if (why || !tActor) return void warn(`PF2e HUD | muscle barrier refused (${why ?? "target"})`);
    await tok.delete();
    const src = await fromUuid(BARRIER_EFFECT).catch(() => null);
    if (src) {
      const fx = src.toObject(); delete fx._id;
      /* a focus spell's rank, from the caster: never a rank the ask names */
      foundry.utils.setProperty(fx, "system.level.value", Math.max(1, Math.ceil(casterOf(caster).level / 2)));
      await tActor.createEmbeddedDocuments("Item", [fx]);
    }
  }
}

/** The authority GM takes off every thrall whose minute is over. */
export async function sweepThralls(scene = globalThis.canvas?.scene) {
  if (!isAuthority() || !scene) return;
  const now = game.time.worldTime;
  const over = list(scene.tokens).filter((d) => { const f = flagOf(d, THRALL_FLAG); return f && Number.isFinite(+f.until) && +f.until <= now; }).map((d) => d.id);
  if (over.length) await scene.deleteEmbeddedDocuments("Token", over);
}

/** Wire the socket and the sweep (every client; only the authority acts). */
export function installThralls() {
  onSocket(DED_SOCKET, (payload, claimed, meta) => { onAsk(payload, claimed, meta).catch((e) => warn("PF2e HUD | thralls", e)); });
  Hooks.on("updateWorldTime", () => { sweepThralls().catch((e) => warn("PF2e HUD | thrall sweep", e)); });
  Hooks.on("updateCombat", () => { sweepThralls().catch((e) => warn("PF2e HUD | thrall sweep", e)); });
}
