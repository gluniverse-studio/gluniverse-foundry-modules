/**
 * Chat Cards — the facts `readCard` needs, looked up in the world for this viewer.
 *
 * This is the only file that turns Foundry documents into the plain env `read.mjs` takes. Names go
 * through Roleplay Chat's `identityOf`, which is the stream roll cards' rule, so a creature whose name
 * the table cannot see is "Unknown" on a Chat Card exactly as it is in a bubble and on the stream.
 */

import { SUITE_ID } from "../../core/const.mjs";
import { rpModeOf } from "../../core/rp-mode.mjs";
import { seesTruth } from "../pf2e-odds/view.mjs";
import { metagame } from "../pf2e-odds/observe.mjs";
import { identityOf, viewsAsAudience } from "../roleplay-chat/identity.mjs";
import { isBoss } from "../pf2e-variant-rules/boss/profile.mjs";
import { FLAGS, ownFlag } from "./constants.mjs";
import { iwrHint } from "./iwr.mjs";
import { toolbeltSaves } from "./toolbelt.mjs";
import { saveSpecOf } from "./groups.mjs";
import { TOOLBELT_ID } from "./merge.mjs";
import { saveFacts } from "./read.mjs";
import { Suite } from "../../core/registry.mjs";
import { get as dexSetting, knownSections, partyMode } from "../pf2e-creaturedex/store.mjs";
import { dexKey } from "../pf2e-creaturedex/identity.mjs";
import { PARTY_KEY, SETTINGS as DEX_SETTINGS } from "../pf2e-creaturedex/constants.mjs";
import { COMPETENCE_MODES } from "../flatfinder/competence-model.mjs";

const D = () => globalThis.CONST?.TOKEN_DISPOSITIONS ?? { SECRET: -2, HOSTILE: -1, NEUTRAL: 0, FRIENDLY: 1 };

/** The viewer: the truth is a GM who is not the stream login (pf2e-odds' rule, never `isGM`). */
export function viewerOf(user = game.user) {
  return {
    id: user?.id ?? null,
    isGM: !!user?.isGM && !viewsAsAudience(),
    truth: seesTruth(user),
    metagame: { results: metagame("results"), dcs: metagame("dcs"), breakdowns: metagame("breakdowns") }
  };
}

export function usersOf() {
  const out = {};
  for (const u of game.users ?? []) out[u.id] = { name: u.name, isGM: !!u.isGM };
  return out;
}

/** A medallion kind for a token: the Cutline rail's set. */
export function medalKind(tokenDoc, actor, { unknown = false } = {}) {
  if (unknown) return "secret";
  try { if (actor && isBoss(actor)) return "boss"; } catch { /* the variant rules may be absent */ }
  const d = tokenDoc?.disposition ?? (actor?.hasPlayerOwner ? D().FRIENDLY : null);
  if (d === D().SECRET) return "secret";
  if (d === D().FRIENDLY) return "friendly";
  if (d === D().HOSTILE) return "hostile";
  return "neutral";
}

const tokenImg = (tokenDoc, actor) => tokenDoc?.texture?.src || actor?.prototypeToken?.texture?.src || actor?.img || null;

/** The speaker as this viewer may see them. */
export function speakerOf(message) {
  const who = identityOf(message);
  const actor = who.tokenDoc?.actor ?? message?.actor ?? null;
  return {
    name: who.name,
    img: who.narrator ? null : (tokenImg(who.tokenDoc, actor) ?? who.img),
    kind: who.narrator ? "neutral" : medalKind(who.tokenDoc, actor, { unknown: who.unknown }),
    owned: !!actor?.isOwner,
    narrator: !!who.narrator
  };
}

/** PF2e's action cost as the identity line prints it: 1–3, "reaction", "free" or null. */
function actionsOf(item) {
  const sys = item?.system ?? {};
  const type = sys.actionType?.value;
  if (type === "reaction" || type === "free") return type;
  const cast = sys.time?.value;
  if (typeof cast === "string") {
    if (/^[123]$/.test(cast)) return Number(cast);
    if (cast === "reaction" || cast === "free") return cast;
  }
  const n = Number(sys.actions?.value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * An item's traits as PF2e's own chat card labels them: its rarity first when it is not common, each
 * trait's label from PF2e's trait tables and its rules text as the tooltip key. Read only where a
 * message stores no trait row of its own (a save's "vs" row).
 */
function traitTagsOf(item, traits) {
  const cfg = globalThis.CONFIG?.PF2E ?? {};
  const tables = [cfg[`${item.type}Traits`], cfg.actionTraits, cfg.spellTraits, cfg.featTraits, cfg.weaponTraits, cfg.equipmentTraits, cfg.consumableTraits].filter(Boolean);
  const labelOf = (slug) => {
    for (const table of tables) if (table[slug]) return game.i18n.localize(table[slug]);
    return slug;
  };
  const out = [];
  const rarity = item.system?.traits?.rarity;
  if (rarity && rarity !== "common") out.push({ label: game.i18n.localize(cfg.rarityTraits?.[rarity] ?? rarity), slug: rarity, tip: cfg.traitsDescriptions?.[rarity] ?? null, rarity });
  for (const slug of traits) out.push({ label: labelOf(slug), slug, tip: cfg.traitsDescriptions?.[slug] ?? null, rarity: null });
  return out;
}

/** The message's origin item, resolved. */
export function itemOf(message) {
  let item = null;
  try { item = message?.item ?? null; } catch { item = null; }
  if (!item) {
    const uuid = message?.flags?.pf2e?.origin?.uuid;
    try { item = uuid ? fromUuidSync(uuid) : null; } catch { item = null; }
  }
  if (!item) return null;
  const traits = [...(item.system?.traits?.value ?? [])];
  const traitTags = traitTagsOf(item, traits);
  const rank = Number.isFinite(Number(message?.flags?.pf2e?.origin?.castRank)) ? Number(message.flags.pf2e.origin.castRank)
    : item.type === "spell" ? (item.rank ?? null) : null;
  // a spell states its save; a creature's action, a feat or a consumable writes it into its text
  const spec = item.type === "spell" ? null : saveSpecOf(item.system?.description?.value);
  return {
    name: item.name ?? "",
    img: item.img ?? null,
    type: item.type ?? null,
    actions: actionsOf(item),
    rank,
    level: item.level ?? null,
    traits,
    traitTags,
    basic: !!item.system?.defense?.save?.basic || !!spec?.basic,
    save: item.system?.defense?.save?.statistic ?? null,
    saveSpec: spec
  };
}

/** A token document from a uuid, if it still exists. */
function tokenFrom(uuid) {
  try { const doc = uuid ? fromUuidSync(uuid) : null; return doc?.documentName === "Token" ? doc : null; } catch { return null; }
}

/** May this viewer see this token on the map? A hidden token is the GM's alone. */
function visibleTo(tokenDoc, viewer) {
  if (!tokenDoc) return false;
  if (viewer.truth) return true;
  return !tokenDoc.hidden;
}

/** One Target Row's facts for a token, as this viewer may see them. */
export function targetOf(tokenDoc, viewer) {
  const actor = tokenDoc.actor ?? null;
  const pseudo = { speaker: { token: tokenDoc.id, scene: tokenDoc.parent?.id, actor: actor?.id, alias: tokenDoc.name }, author: game.user, flags: {} };
  let name = tokenDoc.name;
  let unknown = false;
  try {
    const who = identityOf({ ...pseudo, author: game.users?.activeGM ?? game.user });
    name = who.name;
    unknown = who.unknown;
  } catch { /* keep the token name */ }
  if (!viewer.truth && game.system?.id === "pf2e" && tokenDoc.playersCanSeeName === false && !actor?.hasPlayerOwner) {
    name = game.i18n.localize("GLRP.unknown");
    unknown = true;
  }
  return {
    key: tokenDoc.uuid,
    name,
    img: tokenImg(tokenDoc, actor),
    kind: medalKind(tokenDoc, actor, { unknown }),
    owned: !!actor?.isOwner,
    actorUuid: actor?.uuid ?? null,
    gone: !tokenDoc.parent || tokenDoc.parent.id !== canvas?.scene?.id
  };
}

/**
 * Whether this player's party has truly learned a creature's Defense section in the Creaturedex
 * (its weaknesses, resistances and immunities). A section held as a lie does not count: the
 * reasons PF2e gives are the truth, and they would give the lie away. Off with the feature, with
 * players kept out of the dex, and for hazards (whose sections are not a creature's).
 */
function dexDefenseKnown(actor, viewer) {
  if (!actor || viewer.truth || actor.hasPlayerOwner || actor.type === "hazard") return false;
  try {
    if (!Suite.enabled("pf2e-creaturedex") || !dexSetting(DEX_SETTINGS.playerAccess, true)) return false;
    const subject = dexKey(actor);
    if (!subject) return false;
    if (partyMode()) return knownSections(subject, PARTY_KEY).includes("defense");
    const mine = (game.actors ?? []).filter((a) => a.type === "character" && a.testUserPermission?.(game.user, "OWNER"));
    if (game.user?.character && !mine.includes(game.user.character)) mine.push(game.user.character);
    return mine.some((pc) => knownSections(subject, pc.id).includes("defense"));
  } catch { return false; }
}

/**
 * The GM's hint before Apply: which of the target's defences PF2e's own `test()` matches on this
 * damage roll (iwr.mjs `iwrHint`). The options are the ones `applyDamageFromMessage` starts from.
 */
function hintFor(message, actor) {
  const roll = message?.rolls?.[0];
  const attrs = actor?.attributes;
  if (!roll?.instances || !attrs || game.pf2e?.settings?.iwr === false) return null;
  try {
    if (roll.total < 0 || roll.kinds?.has?.("healing") && !roll.kinds?.has?.("damage")) return null;
    const options = (message.flags?.pf2e?.context?.options ?? []).filter((o) => !/^(?:self|target)(?::|$)/.test(o));
    const instances = roll.instances.map((inst) => {
      const description = [...(inst.formalDescription ?? [])];
      if (inst.componentTotal?.("precision") > 0) description.push("damage:component:precision");
      if (inst.componentTotal?.("splash") > 0) description.push("damage:component:splash");
      return { type: inst.type, description };
    });
    return iwrHint({
      instances,
      options,
      defences: { immunities: attrs.immunities ?? [], weaknesses: attrs.weaknesses ?? [], resistances: attrs.resistances ?? [] },
      affected: typeof actor.isAffectedBy === "function" ? (type) => actor.isAffectedBy(type) : null,
      critical: roll.options?.degreeOfSuccess === 3
    });
  } catch { return null; }
}

/** The targets recorded on a message: our flag first, PF2e's single context target as a fallback. */
export function recordedTargets(message) {
  const own = ownFlag(message, SUITE_ID, FLAGS.targets);
  if (Array.isArray(own) && own.length) return own.map((t) => t?.token).filter(Boolean);
  const one = message?.flags?.pf2e?.context?.target?.token;
  return one ? [one] : [];
}

/**
 * The Target Rows for a card. `linked` is the area's saves (`groups.mjs` areaLinks) when the card is
 * part of one, `applied` the damage already applied from this card by row key, `toolbelt` what PF2e
 * Toolbelt's Target Helper says about the card (toolbelt.mjs), whose saves post no message.
 */
export function targetsFor(message, viewer, { linked = null, applied = {}, toolbelt = null, isPending = null } = {}) {
  const damage = message?.flags?.pf2e?.context?.type === "damage-roll" || !!message?.isDamageRoll;
  const uuids = new Set(recordedTargets(message));
  for (const s of linked?.saves ?? []) if (s.token) uuids.add(s.token);
  for (const u of toolbelt?.targets ?? []) uuids.add(u);
  const rows = [];
  for (const uuid of uuids) {
    const tokenDoc = tokenFrom(uuid);
    if (!tokenDoc || !visibleTo(tokenDoc, viewer)) continue;
    const row = targetOf(tokenDoc, viewer);
    const save = linked?.saves?.find((s) => s.token === uuid || (!s.token && s.actor && s.actor === tokenDoc.actor?.uuid)) ?? null;
    const tbSave = toolbelt?.saves?.[tokenDoc.id] ?? null;
    if (save && isPending?.(save.message)) {
      row.pendingSave = true;
    } else if (save) {
      const msg = game.messages?.get(save.message);
      // the summary's outcome (the latest reroll's), and what moved it from the message, but only from
      // a save this viewer may read as it is: the truth, or a public save, their own, or one whispered
      // to them as a player. A GM roll whispers to every GM, the stream login too, so being one of its
      // GMs is not enough, and a blind roll never is.
      // The truth reads it only where Foundry shows it to them too: a player's Self Roll is not theirs.
      const whisper = Array.isArray(msg?.whisper) ? msg.whisper : [];
      const asGM = !!game.users?.get(viewer.id)?.isGM; // viewer.isGM is false for the stream login
      const reads = !whisper.length || msg?.author?.id === viewer.id || (whisper.includes(viewer.id) && (viewer.truth || !asGM));
      const open = !!msg && reads && (!msg.blind || viewer.truth);
      row.save = open ? { ...saveFacts(msg), outcome: save.outcome }
        : { outcome: save.outcome, total: Number.isFinite(msg?.rolls?.[0]?.total) ? msg.rolls[0].total : null };
    } else if (tbSave) {
      // a save Toolbelt rolled privately is the GM's and its owner's; anyone else sees only that it was rolled
      const open = !tbSave.private || viewer.truth || !!tokenDoc.actor?.isOwner;
      row.save = open ? { outcome: tbSave.outcome, total: tbSave.total } : { outcome: null, total: null };
    }
    if (applied[uuid]) row.applied = applied[uuid];
    const actor = tokenDoc.actor ?? null;
    row.dexDefense = dexDefenseKnown(actor, viewer);
    if (viewer.truth && damage && !row.applied) row.hint = hintFor(message, actor);
    rows.push(row);
  }
  return rows;
}

export const rpModeFor = (message) => rpModeOf(message?.flags);

/**
 * Whether the other side of a check (whose AC or DC it was rolled against) is a creature a player
 * owns, resolved the way PF2e's reroll path does from the flags: the origin when the roller is the
 * context's target (a save against a spell), the target otherwise (a Strike).
 */
export function opposerOwnedOf(message) {
  const context = message?.flags?.pf2e?.context;
  if (!context) return false;
  let roller = null;
  try { roller = message.actor?.uuid ?? null; } catch { roller = null; }
  const ref = roller && context.target?.actor === roller ? context.origin : context.target;
  if (!ref?.actor) return false;
  try { return !!fromUuidSync(ref.actor)?.hasPlayerOwner; } catch { return false; }
}

/**
 * The other side of a check (whose AC or DC it was), named as this viewer may see it: the token the
 * DC's modifiers were recorded from (`cc.dc`), else the context's target or origin as
 * `opposerOwnedOf` resolves it. A token whose name the table cannot see is "Unknown".
 */
export function opposerOf(message, viewer) {
  const context = message?.flags?.pf2e?.context;
  if (!context) return null;
  const rec = ownFlag(message, SUITE_ID, FLAGS.dc);
  let roller = null;
  try { roller = message.actor?.uuid ?? null; } catch { roller = null; }
  const ref = roller && context.target?.actor === roller ? context.origin : context.target;
  const tokenDoc = tokenFrom(rec?.token ?? ref?.token ?? null);
  if (tokenDoc) return { name: targetOf(tokenDoc, viewer).name };
  let actor = null;
  try { actor = fromUuidSync(rec?.actor ?? ref?.actor ?? "") ?? null; } catch { actor = null; }
  if (!actor) return null;
  return { name: viewer.truth || actor.hasPlayerOwner ? actor.name : game.i18n.localize("GLRP.unknown") };
}

/** Toolbelt's Target Helper on a message, while Toolbelt is on in this world. */
export function toolbeltFor(message) {
  if (!game.modules?.get(TOOLBELT_ID)?.active) return null;
  try { return toolbeltSaves(message); } catch { return null; }
}

/**
 * Whether an action card's save link says "basic" (PF2e writes it into the link's label only, in
 * the world's language: `PF2E.InlineCheck.BasicWithSave`).
 */
export function basicLinkIn(message, statistic) {
  if (!message || !statistic) return false;
  const html = String(message.content ?? "");
  const link = html.match(new RegExp(`<a\\b[^>]*data-pf2-check="${statistic}"[^>]*>[\\s\\S]*?</a>`))?.[0];
  if (!link) return false;
  const label = link.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  const save = game.i18n.localize(CONFIG.PF2E?.saves?.[statistic] ?? statistic);
  const basic = game.i18n.format("PF2E.InlineCheck.BasicWithSave", { save });
  return !!basic && label.toLowerCase().includes(basic.toLowerCase());
}

/**
 * Flatfinder's competence band, when that feature is on and its badge setting draws one
 * ("skills" or "all"): `{ mode }`, or null. Who then sees a band is `readCard`'s decision.
 */
export function competenceEnv() {
  try {
    if (!Suite.enabled("flatfinder")) return null;
    const mode = game.settings.get(SUITE_ID, "ff.competenceBadge");
    return COMPETENCE_MODES.includes(mode) ? { mode } : null;
  } catch {
    return null;
  }
}
