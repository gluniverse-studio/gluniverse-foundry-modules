/**
 * Chat Cards — what one card says to one viewer. Pure: no `game`, no DOM, no Foundry.
 *
 * `readCard(message, env)` takes a stored message (`message.toObject()`, the same JSON the
 * fixtures hold) and the facts the host looked up for this viewer, and returns the card model the
 * renderer draws. Every privacy decision is made here, once: a field the viewer may not see is not
 * in the model, so nothing downstream can draw it.
 *
 * The env (all optional; a missing fact reads as "not known", never as "allowed"):
 *   viewer   { id, isGM, truth, metagame: { results, dcs, breakdowns } }
 *            `truth` is pf2e-odds' `seesTruth()`: a GM who is not the stream login.
 *   users    { [id]: { name, isGM } }
 *   speaker  { name, img, kind, owned }   the speaker as this viewer may see it (host applies
 *            PF2e's `playersCanSeeName`); `kind` is a medallion kind (constants MEDAL_KINDS).
 *   item     { name, img, type, actions, rank, level, traits, traitTags }   the origin item, when
 *            resolvable. `traitTags` are its traits as PF2e labels them (`working.mjs` traitsIn's
 *            shape), read only where the message stores none: a save's "vs" row.
 *   opposer  { name }   the other side of a check (whose AC or DC it was) named as this viewer may see it.
 *   targets  [{ key, name, img, kind, owned, gone, save?, applied?, hint?, dexDefense? }]
 *            `save`: `{ outcome, total, unadjusted?, label?, natural?, dc?, breakdown? }`, the save
 *            message's outcome and total, and what `degreeSteps` needs to say what moved it.
 *            `gone`: the token has left the scene; the row stays, struck, with no controls.
 *            `applied`: what PF2e applied from this card (apply.mjs `appliedFor`): `{ amount,
 *            taken, applications, visibility, canUndo, shield }`. `hint`: the GM's pre-apply
 *            IWR hint (iwr.mjs `iwrHint`). `dexDefense`: the viewer's party has learned the
 *            creature's Defense section in the Creaturedex.
 *            the card's targets in order, already resolved and visibility-filtered by the host.
 *   basic    true when the origin is a basic save (`item:defense:basic`).
 *   opposerOwned  true when the check's other side (whose AC or DC it was) is a creature a player
 *            owns: PF2e prints that DC to its players (env.mjs `opposerOwnedOf`).
 *   rpMode   Roleplay Chat's mode for this line ("say" | "do" | "think" | "narrator" | null).
 *   round    the encounter round the message was created in (`cc.turn`), or null.
 *   merge    { name, total }: the earlier damage card this one may merge with (merge.mjs
 *            `mergeOffer`), already tested against the log and the viewer's rights; or absent.
 *   canSplit true when this viewer may split a merged card (the GM, or its author).
 *   competence  { mode }: Flatfinder is on and its badge setting is "skills" or "all" (env.mjs
 *            `competenceOf`). The band a skill check's total lands in is then in the model
 *            (`card.competence`) exactly where the total is, since the band says the total.
 */

import { ATTACK_TYPES, BASIC_SAVE_MULTIPLIER, CHECK_TYPES, DAMAGE_TYPES, DEGREE_ORDER, DEGREES } from "./constants.mjs";
import { readCheck, readDamage, resultAdjustment, rollClass } from "./rolls.mjs";
import { baseDegree, degreeOf } from "../../core/pf2e-degree.mjs";
import { sourcesOf } from "./merge.mjs";
import { appliedView, reasonsShown } from "./iwr.mjs";
import { countedOnly, damagePartsOf, decisiveOf, modifiersOf, rerollOf, rollTwiceOf, substitutionOf, traitsIn, worthBreaking } from "./working.mjs";
import { SUITE_ID } from "../../core/const.mjs";
import { FLAGS, ownFlag } from "./constants.mjs";
import { competenceModel, competenceOf } from "../flatfinder/competence-model.mjs";

const STYLE_OOC = 1;

const textOf = (html) => String(html ?? "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

/**
 * PF2e's check title split for a narrow card: `{ name, aside, actions }`. PF2e writes either plain
 * text ("Fortitude Saving Throw", "Initiative: Perception", "Arcana Check") or an action header
 * (`<h4 class="action"><strong>Demoralize</strong><span class="action-glyph">1</span>
 * <span class="subtitle">(Intimidation Check)</span></h4>`). The trailing "Saving Throw" / "Check"
 * is dropped because the card's own kind word says it; a title in another language that does not
 * end in them keeps its full text, which is only longer, never wrong.
 */
export function headingOf(title) {
  const raw = String(title ?? "");
  if (!raw.trim()) return null;
  const trim = (x) => x.replace(/\s+(Saving Throw|Check)$/i, "").trim();
  if (/<strong[\s>]/i.test(raw)) {
    const name = textOf(raw.match(/<strong[^>]*>([\s\S]*?)<\/strong>/i)?.[1]);
    const glyph = textOf(raw.match(/class="[^"]*action-glyph[^"]*"[^>]*>([\s\S]*?)<\/span>/i)?.[1]);
    const sub = textOf(raw.match(/class="[^"]*subtitle[^"]*"[^>]*>([\s\S]*?)<\/span>\s*(?:<\/span>)?/i)?.[1]).replace(/^\(|\)$/g, "").trim();
    return { name: name || textOf(raw), aside: sub ? trim(sub) : null, actions: /^[123]$/.test(glyph) ? Number(glyph) : null };
  }
  const text = textOf(raw);
  const colon = text.indexOf(": ");
  if (colon > 0) return { name: text.slice(0, colon).trim(), aside: trim(text.slice(colon + 2)), actions: null };
  return { name: trim(text) || text, aside: null, actions: null };
}

/** The degree key PF2e stored for this roll, or null. */
function outcomeKey(context, check) {
  const key = context?.outcome;
  if (key && DEGREES[key]) return key;
  if (Number.isInteger(check?.degree)) return DEGREE_ORDER[3 - check.degree] ?? null;
  return null;
}

/** Whether the viewer may read this message's content at all (Foundry already hid what it hides). */
function privacyOf(message, viewer, users) {
  const whisper = Array.isArray(message.whisper) ? message.whisper : [];
  const truth = !!viewer?.truth;
  const blind = !!message.blind;
  const allGM = whisper.length > 0 && whisper.every((id) => users?.[id]?.isGM);
  // A blind roll is sealed for anyone who is not the truth; its author included (Foundry hides it too).
  // A whispered roll reaches everyone (ChatMessage#visible) with its content hidden from anyone who is
  // neither a recipient nor its author (#isContentVisible), a GM included: a player's Self Roll is sealed
  // for the rest of the table, its Degree and what moved it too.
  const author = typeof message.author === "object" ? message.author?._id ?? message.author?.id : message.author;
  const recipient = !whisper.length || (!!viewer?.id && (whisper.includes(viewer.id) || author === viewer.id));
  const sealed = (blind && !truth) || !recipient;
  const gmOnly = !sealed && (blind || allGM);
  const toNames = !gmOnly && whisper.length > 0
    ? whisper.map((id) => users?.[id]?.name).filter(Boolean)
    : null;
  return { sealed, gmOnly, whisperTo: toNames && toNames.length ? toNames : null };
}

/**
 * Whether the viewer could read a merged message's source as the message it was: the truth always;
 * otherwise not a blind roll, and not a whisper to somebody else (its author reads their own).
 */
function sourceReadable(source, viewer) {
  if (viewer?.truth) return true;
  const data = source?.source;
  if (!data || typeof data !== "object") return true;
  if (data.blind) return false;
  const whisper = Array.isArray(data.whisper) ? data.whisper : [];
  if (!whisper.length) return true;
  const author = typeof data.author === "object" ? data.author?._id : data.author;
  return !!viewer?.id && (whisper.includes(viewer.id) || author === viewer.id);
}

/**
 * The Degree as this viewer may see it: always for the truth, otherwise only under PF2e's
 * "show results" metagame setting. PF2e decides a DC-less check has no degree, and so do we.
 */
function degreeFor(key, viewer) {
  if (!key) return null;
  if (!viewer?.truth && !viewer?.metagame?.results) return null;
  return { key, ...DEGREES[key] };
}

/**
 * The roll line: natural, modifier, total. A viewer short of the truth sees the natural and the
 * modifier only when PF2e shows the roll's breakdown to them (`showBreakdown`, the "show
 * breakdowns" metagame setting for NPC rolls); the total alone otherwise, since natural plus total
 * gives the modifier away.
 */
function rollLine(check, viewer, context = null) {
  if (!check) return null;
  const open = !!viewer?.truth || check.breakdown;
  const natural = open ? check.natural : null;
  // fortune or misfortune: the d20 PF2e set aside, beside the one it kept
  const twice = rollTwiceOf(context);
  const aside = open && twice && Number.isInteger(natural) ? (check.rolled ?? []).find((r) => !r.kept)?.result ?? null : null;
  return {
    total: check.total,
    natural,
    modifier: open ? check.modifier : null,
    nat: natural === 20 ? "nat20" : natural === 1 ? "nat1" : null,
    twice: Number.isInteger(aside) ? { mode: twice, other: aside } : null
  };
}

/**
 * Every step that moved a Degree past the total against the DC, in the order PF2e applies them:
 * first a natural 20 or 1 (`{ cause: "natural", natural, from, to }`; needs the DC and the natural
 * shown to this viewer), then PF2e's degree adjustment (`{ cause: "adjust", label, from, to }`: an
 * ability such as Evasion or Juggernaut, or incapacitation). `up` says which way each step went.
 * `adjusted` is what PF2e's result line says (rolls.mjs `resultAdjustment`; null when the flavor
 * has none): a reroll rewrites that line and the outcome but keeps the first roll's
 * `unadjustedOutcome`, so the line decides whether there was an adjustment, and when it says so the
 * Degree before it is worked out as PF2e does (the bands, then the natural) wherever the die, total
 * and DC are stored. Without the line, PF2e's `unadjustedOutcome` is taken as stored. The caller shows the steps only beside a Degree
 * this viewer may see, as PF2e's own result line does.
 */
export function degreeSteps({ outcome, unadjusted = null, total = null, natural = null, face = natural, dc = null, adjusted = null, label = null, naturalShown = false } = {}) {
  if (!outcome || !DEGREES[outcome]) return [];
  const known = Number.isFinite(total) && Number.isFinite(dc);
  // `face` is PF2e's naturalResult (rolls.mjs readCheck): a fixed-value check (Assurance) has no d20
  const worked = known && Number.isInteger(face) ? DEGREE_ORDER[3 - degreeOf(total, dc, face)] : null;
  const stored = unadjusted && DEGREES[unadjusted] ? unadjusted : outcome;
  const pre = adjusted === false ? outcome : adjusted === true ? (worked ?? stored) : stored;
  const step = (cause, from, to, extra) => ({ cause, from, to, up: DEGREES[to].rank > DEGREES[from].rank, ...extra });
  const steps = [];
  if (naturalShown && (natural === 20 || natural === 1) && Number.isFinite(dc) && Number.isFinite(total)) {
    const base = baseDegree(total, dc);
    const from = Number.isInteger(base) ? DEGREE_ORDER[3 - base] : null;
    if (from && from !== pre) steps.push(step("natural", from, pre, { natural }));
  }
  if (pre !== outcome) steps.push(step("adjust", pre, outcome, { label: label ? String(label) : null }));
  return steps;
}

/**
 * A save message as a Target Row reads it (env `targets[].save`): its outcome and total, and what
 * `degreeSteps` needs to say what moved its Degree. Takes the stored message or the live document.
 */
export function saveFacts(message) {
  const context = message?.flags?.pf2e?.context ?? null;
  const check = readCheck((message?.rolls ?? [])[0]);
  const outcome = outcomeKey(context, check);
  return {
    outcome,
    total: check?.total ?? null,
    unadjusted: DEGREES[context?.unadjustedOutcome] ? context.unadjustedOutcome : null,
    ...(resultAdjustment(message?.flavor) ?? {}),
    natural: check?.natural ?? null,
    face: check?.face ?? null,
    dc: Number.isFinite(Number(context?.dc?.value)) ? Number(context.dc.value) : null,
    breakdown: !!check?.breakdown
  };
}

/**
 * The DC, shown wherever PF2e's own result line shows it to this viewer: to the truth, under the
 * "show DCs" metagame setting, when the check itself says so (`dc.visible`, an inline check's
 * showDC), and when the other side is a creature a player owns (a PC's own AC or DC is no secret
 * to its table; env `opposerOwned`).
 */
function dcFor(context, viewer, env = {}) {
  const value = Number(context?.dc?.value);
  if (!Number.isFinite(value)) return null;
  const shown = !!viewer?.truth || !!viewer?.metagame?.dcs || context?.dc?.visible === true || env.opposerOwned === true;
  return { value, shown, slug: context?.dc?.slug ?? null };
}

/** The modifiers PF2e applied, for the folded "why". Disabled and ignored ones are left out. */
function countedOf(flags) {
  const mods = Array.isArray(flags?.pf2e?.modifiers) ? flags.pf2e.modifiers : [];
  return mods
    .filter((m) => m && m.enabled !== false && !m.ignored && Number.isFinite(Number(m.modifier)))
    .map((m) => ({ label: String(m.label ?? m.slug ?? ""), value: Number(m.modifier), type: m.type ?? null }));
}

const mapOf = (context) => {
  const opt = (context?.options ?? []).find((o) => /^map:increases:\d$/.test(o));
  const n = opt ? Number(opt.split(":")[2]) : 0;
  return n > 0 ? n : 0;
};

/** One damage instance as the chip row draws it. */
function chipOf(inst) {
  const meta = DAMAGE_TYPES[inst.type] ?? DAMAGE_TYPES.untyped;
  return {
    type: DAMAGE_TYPES[inst.type] ? inst.type : "untyped",
    icon: meta.icon,
    material: meta.material,
    total: inst.total,
    persistent: inst.persistent,
    splash: inst.splash,
    precision: inst.precision,
    formula: inst.persistent ? inst.formula.replace(/\[[^\]]*\]/g, "").replace(/[{}()]/g, "").trim() : null,
    dice: inst.dice
  };
}

/**
 * How much one target takes from this damage, by its save on a basic save. PF2e applies the
 * multiplier per damage instance (`DamageRoll#alter` multiplies each instance's head) and each
 * instance rounds down on its own, so a halved 7 fire + 1 splash is 3, not 4. This is the number
 * printed on the row; the apply itself hands PF2e the multiplier, never this number.
 */
export function rowAmount(damage, saveOutcome, basic) {
  const total = damage?.total;
  if (!Number.isFinite(total)) return null;
  const multiplier = basic && saveOutcome ? (BASIC_SAVE_MULTIPLIER[saveOutcome] ?? 1) : 1;
  if (multiplier === 1) return { multiplier, amount: total };
  const parts = (damage.chips ?? []).map((c) => c.total).filter(Number.isFinite);
  const amount = parts.length
    ? parts.reduce((sum, t) => sum + Math.floor(t * multiplier), 0)
    : Math.floor(total * multiplier);
  return { multiplier, amount };
}

/**
 * What an applied row says to this viewer: what it took, against what it was offered, and why. The
 * why (PF2e's weakness, resistance and immunity list) is a creature's secret: it is in the model
 * only for the truth, for a creature PF2e shows it to all for (a player owner), or for a party
 * that has learned its Defense section in the Creaturedex. The number is PF2e's "takes 23 damage",
 * which its own message prints to everyone who may read it.
 */
function appliedOf(a, t, ctx) {
  const healing = !!ctx.damage?.healing;
  const view = appliedView({
    offered: Number.isFinite(a.amount) ? a.amount : null,
    taken: Number.isFinite(a.taken) ? a.taken : null,
    applications: Array.isArray(a.applications) ? a.applications : [],
    shield: !!a.shield,
    healing
  });
  const open = reasonsShown({ truth: !!ctx.viewer?.truth, visibility: a.visibility ?? null, dexDefense: !!t.dexDefense });
  return {
    amount: view.taken,
    offered: view.offered,
    tone: view.tone,
    reasons: open ? view.reasons : [],
    canUndo: a.canUndo !== false
  };
}

/** A target row as this viewer may see it. */
function targetRow(t, ctx) {
  const save = t.save ?? null;
  const degreeShown = save?.outcome ? degreeFor(save.outcome, ctx.viewer) : null;
  const row = {
    key: t.key,
    name: t.name ?? "",
    img: t.img ?? null,
    kind: t.kind ?? "neutral",
    owned: !!t.owned,
    gone: !!t.gone,
    state: t.applied ? "applied" : save ? "rolled" : ctx.wantsSave ? "pending" : "ready",
    // a save's Degree, and what moved it (a natural, an ability such as Evasion) wherever it is shown
    save: save ? {
      degree: degreeShown,
      total: Number.isFinite(save.total) ? save.total : null,
      shifts: degreeShown ? degreeSteps({ ...save, naturalShown: !!ctx.viewer?.truth || !!save.breakdown }) : []
    } : null,
    applied: t.applied ? appliedOf(t.applied, t, ctx) : null,
    // the GM's hint before Apply: which defences PF2e's own tests match (never a number)
    hint: !t.applied && ctx.viewer?.truth && ctx.damage && !ctx.damage.healing && t.hint?.items?.length ? t.hint : null,
    amount: null,
    multiplier: null,
    canRoll: false,
    canApply: false
  };
  if (ctx.damage) {
    const r = rowAmount(ctx.damage, save?.outcome ?? null, ctx.basic);
    if (r) { row.amount = r.amount; row.multiplier = r.multiplier; }
    row.canApply = !t.applied && !row.gone && (ctx.viewer?.isGM || row.owned) && (!ctx.wantsSave || !!save);
  }
  row.canRoll = ctx.wantsSave && !save && !t.pendingSave && !row.gone && (ctx.viewer?.isGM || row.owned);
  return row;
}

/**
 * A roll that carries a check's context it did not make: PF2e's Treat Wounds posts its healing
 * (and Risky Surgery's damage) with the check message's own flags copied over, plus
 * `pf2e.origin.messageId`, so the context still says "skill-check" over a DamageRoll. The roll
 * decides what the card is; the copied outcome is the check's, not this roll's.
 */
export function borrowedContext(message, context) {
  const type = context?.type ?? null;
  if (!type || !CHECK_TYPES.includes(type)) return false;
  if (!message?.flags?.pf2e?.origin?.messageId) return false;
  const rolls = message.rolls ?? [];
  return rolls.length > 0 && rollClass(rolls[0]) === "DamageRoll";
}

/**
 * The card's trait row, as PF2e wrote it when the roll was made: a check's or a damage roll's
 * flavor, an item card's header. A save stores none of its own: it shows the traits of what it
 * resists, from its origin, marked `vs` (they are what "+2 vs fear" keys on).
 */
function traitsOf(message, context, env, kind) {
  if (kind === "text" || kind === "roll") return null;
  const own = traitsIn(message?.flavor);
  if (own.length) return { list: own, vs: false };
  const card = traitsIn(String(message?.content ?? "").match(/<header\b[\s\S]*?<\/header>/i)?.[0]);
  if (card.length) return { list: card, vs: false };
  // only a save reads the live item: what a card stored is the whole of it (an unidentified item's header is empty on purpose)
  if (context?.type !== "saving-throw") return null;
  const tags = Array.isArray(env.item?.traitTags) ? env.item.traitTags.filter((x) => x && (x.sep || x.label)) : [];
  return tags.length ? { list: tags, vs: true } : null;
}

/** The card's kind, from what PF2e stored. */
function kindOf(message, context) {
  const type = context?.type ?? null;
  if (type === "damage-roll" || type === "damage-taken") return "damage";
  if (type === "spell-cast") return "cast";
  if (borrowedContext(message, context)) return "damage";
  if (type && CHECK_TYPES.includes(type)) return "check";
  const rolls = message.rolls ?? [];
  if (rolls.length && rollClass(rolls[0]) === "DamageRoll") return "damage";
  if (rolls.length && rollClass(rolls[0]) === "CheckRoll") return "check";
  if (message.flags?.pf2e?.origin?.type) return "item";
  if (rolls.length) return "roll";
  return "text";
}

/**
 * The card model for one message and one viewer. Never throws on partial data: a field PF2e did
 * not store is simply absent from the card.
 */
export function readCard(message, env = {}) {
  const viewer = env.viewer ?? {};
  const flags = message?.flags ?? {};
  const context = flags.pf2e?.context ?? null;
  const kind = kindOf(message ?? {}, context);
  const privacy = privacyOf(message ?? {}, viewer, env.users ?? {});
  const speaker = env.speaker ?? { name: String(message?.speaker?.alias ?? ""), img: null, kind: "neutral", owned: false };
  const authorName = env.users?.[message?.author]?.name ?? null;

  const card = {
    id: message?._id ?? message?.id ?? null,
    kind,
    type: context?.type ?? null,
    // an Escape rolls an attack modifier (an unarmed attack, a thrall's spell attack) and is no Strike
    attack: ATTACK_TYPES.includes(context?.type) && !(context?.options ?? []).includes("action:escape"),
    privacy,
    speaker,
    author: authorName,
    ooc: message?.style === STYLE_OOC,
    round: Number.isInteger(env.round) ? env.round : null,
    rpMode: env.rpMode ?? null,
    identity: env.item ? {
      name: env.item.name ?? "",
      img: env.item.img ?? null,
      type: env.item.type ?? null,
      actions: env.item.actions ?? null,
      rank: Number.isFinite(env.item.rank) ? env.item.rank : null,
      traits: Array.isArray(env.item.traits) ? env.item.traits : []
    } : null,
    title: context?.title ?? null,
    heading: headingOf(context?.title),
    degree: null,
    roll: null,
    shifts: [],
    dc: null,
    map: 0,
    fold: { modifiers: [], traits: Array.isArray(context?.traits) ? context.traits : [] },
    traits: null,
    working: null,
    substitution: null,
    reroll: null,
    decisive: [],
    competence: null,
    damage: null,
    merged: null,
    merge: null,
    canSplit: false,
    targets: [],
    text: null
  };

  if (privacy.sealed) return card;

  if (kind === "check") {
    const check = readCheck((message.rolls ?? [])[0]);
    const key = outcomeKey(context, check);
    const dc = dcFor(context, viewer, env);
    card.degree = degreeFor(key, viewer);
    card.roll = rollLine(check, viewer, context);
    /* Flatfinder's competence band. It is a function of the total (and of the d20, by one step), so
       it is in the model only beside a total this viewer reads: a sealed card returned above with
       neither. A natural's chip needs the die shown to this viewer; the band is the result either way. */
    if (env.competence?.mode && Number.isFinite(card.roll?.total)) {
      card.competence = competenceModel(
        competenceOf({ context, total: check.total, natural: check.natural }, env.competence.mode),
        { naturalShown: card.roll.natural != null }
      );
    }
    // a fixed-value check (Assurance) has no die to show: it says what it was rolled with instead
    card.substitution = substitutionOf(context);
    // a reroll's other result, struck, where this viewer may see the Degree (it says how it changed)
    const reroll = rerollOf(message);
    card.reroll = reroll && Number.isFinite(check?.total) ? reroll : null;
    card.dc = dc;
    card.map = mapOf(context);
    // What moved the Degree, beside the Degree only: a natural's step needs the natural shown, and
    // PF2e's adjustment (Evasion, Juggernaut, incapacitation) is read off what it stored. A GM roll
    // reaches every GM, the stream login too: on a GM-only card only the truth reads what moved it.
    card.shifts = card.degree && (viewer.truth || !privacy.gmOnly) ? degreeSteps({
      outcome: key,
      unadjusted: DEGREES[context?.unadjustedOutcome] ? context.unadjustedOutcome : null,
      total: check?.total,
      natural: check?.natural,
      face: check?.face,
      dc: dc?.value,
      ...resultAdjustment(message?.flavor),
      naturalShown: card.roll?.natural != null
    }) : [];
    const open = !!viewer.truth || !!check?.breakdown;
    card.fold.modifiers = open ? countedOf(flags) : [];
    /* How it was made. The roller's modifiers wherever the breakdown is open; the DC's own only where
       the margin is (they say how far the roll was from it), and the Decisive Modifiers only where
       both sides they name may be read: naming one tells how close the roll came. */
    // a GM-only roll reaches every GM, the stream login too: there only the truth reads the margin's working
    const margin = !!dc?.shown && !!card.degree && Number.isFinite(check?.total) && (!!viewer.truth || !privacy.gmOnly);
    const roller = open ? modifiersOf(flags.pf2e?.modifiers) : [];
    const rec = ownFlag(message, SUITE_ID, FLAGS.dc);
    const dcMods = margin && Array.isArray(rec?.mods) ? modifiersOf(rec.mods) : [];
    const dcShown = countedOnly(dcMods);
    card.working = {
      roller: worthBreaking(roller) ? countedOnly(roller) : null,
      dc: dcShown.length ? { name: String(env.opposer?.name ?? ""), mods: dcShown } : null,
      parts: null
    };
    card.decisive = margin ? decisiveOf({
      roller: open ? roller : [],
      dc: dcMods,
      total: check.total,
      dcValue: dc.value,
      face: check.face,
      adjustments: context?.dosAdjustments ?? null
    }) : [];
  }

  if (kind === "damage") {
    // a roll under a Treat Wounds check is named by its own flavour ("Healing Roll: Treat Wounds",
    // "Risky Surgery"), else for the action, never "Treat Wounds (Medicine Check)"
    if (borrowedContext(message, context)) {
      const own = textOf(/<strong[^>]*>([\s\S]*?)<\/strong>/i.exec(String(message.flavor ?? ""))?.[1]).replace(/^[^:]*:\s*/, "");
      if (own || card.heading?.name) card.title = own || card.heading.name;
    }
    const dmg = readDamage((message.rolls ?? [])[0]);
    if (dmg) {
      const open = !!viewer.truth || dmg.breakdown;
      card.damage = {
        total: dmg.total,
        healing: dmg.healing,
        // A critical hit's damage: PF2e stores the attack's degree on the damage roll and its context.
        critical: dmg.degree === 3 || (context?.outcome === "criticalSuccess" && !borrowedContext(message, context)),
        critRule: dmg.critRule,
        chips: dmg.instances.map((i) => {
          const chip = chipOf(i);
          if (!open) chip.dice = [];
          return chip;
        })
      };
      // the roll's parts as PF2e's damage dialog built them, open exactly where its dice are
      const raw = (message.rolls ?? [])[0];
      const roll = typeof raw === "string" ? (() => { try { return JSON.parse(raw); } catch { return null; } })() : raw;
      const parts = open ? damagePartsOf(roll?.options, { critical: card.damage.critical, degree: Number.isInteger(dmg.degree) ? dmg.degree : null }) : [];
      card.working = { roller: null, dc: null, parts: worthBreaking(parts) ? countedOnly(parts) : null };
    }
    // a merge (ours or PF2e Toolbelt's): what it was made of, each source's Degree as this viewer may see it
    const sources = sourcesOf(message);
    if (sources && card.damage) {
      // a source this viewer could not read on its own (blind, or whispered to others) says nothing here
      // either: a merge made in public must not hand out a secret roll's item, total or Degree
      card.merged = { sources: sources.map((x) => (sourceReadable(x, viewer)
        ? { name: x.name || "", total: Number.isFinite(x.total) ? x.total : null, degree: degreeFor(x.outcome, viewer) }
        : { name: "", total: null, degree: null, sealed: true })) };
      card.damage.critical = false;
      card.canSplit = !!env.canSplit;
    } else if (card.damage && env.merge && Number.isFinite(env.merge.total)) {
      card.merge = { name: String(env.merge.name ?? ""), total: env.merge.total };
    }
  }

  if (kind === "roll") {
    // A plain roll (`/r 2d6+3`): its total, and the faces when the breakdown is open to this viewer.
    const raw = (message.rolls ?? [])[0];
    const roll = typeof raw === "string" ? (() => { try { return JSON.parse(raw); } catch { return null; } })() : raw;
    const total = Number(roll?.total);
    card.roll = Number.isFinite(total) ? { total, natural: null, modifier: null, nat: null, formula: String(roll?.formula ?? "") } : null;
  }

  if (kind === "text" || kind === "item") card.text = textOf(message?.content).slice(0, 400);

  card.traits = traitsOf(message, context, env, kind);

  // A save card waits on its targets' saves; so does the damage of an effect that is resisted by one.
  const wantsSave = (kind === "cast" && !!env.saveDefense) || (kind === "damage" && context?.sourceType === "save");
  const ctx = { viewer, damage: card.damage, basic: !!env.basic, wantsSave };
  if (kind === "damage" || kind === "check" || wantsSave) {
    card.targets = (env.targets ?? []).map((t) => targetRow(t, ctx));
  }
  return card;
}
