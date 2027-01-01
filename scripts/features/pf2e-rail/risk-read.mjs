/**
 * PF2e HUD — what stands on the map, as THIS viewer knows it, for risks.mjs.
 *
 * A player's marks are made of what they have learnt, and of nothing else:
 *   - a foe's reactions, immunities, resistances and reach come from the Creaturedex snapshot
 *     that was handed to them, a false one included (they believe it);
 *   - a foe they can't see, or that is undetected, isn't there;
 *   - what they have not learnt is left out without a word. The HUD looks the same for a foe
 *     that has no reaction and for one whose reaction nobody has found out.
 * The GM sees what is true. Conditions are on the token for everybody to see.
 */
import { dexKey } from "../pf2e-creaturedex/identity.mjs";
import { FEATURE_ID as DEX_ID, PARTY_KEY } from "../pf2e-creaturedex/constants.mjs";
import { falseSections, knownSections, partyMode, trueSnapshot } from "../pf2e-creaturedex/store.mjs";
import { charactersOf } from "../pf2e-odds/knowledge.mjs";
import { nameFor, seesTruth } from "../pf2e-odds/view.mjs";
import { Suite } from "../../core/registry.mjs";
import { triggerOf } from "./risks.mjs";

const list = (v) => (Array.isArray(v) ? v : v ? Array.from(v) : []);
const has = (actor, slug) => !!actor?.hasCondition?.(slug);
const num = (v) => (Number.isFinite(+v) ? +v : 0);
/** PF2e's glossary texts are one `@Localize[key]`: read what they say. */
const said = (html) => String(html ?? "").replace(/@Localize\[([^\]]+)\]/g, (_, k) => { const s = game.i18n.localize(k); return s === k ? "" : s; });
const dexOn = () => { try { return Suite.enabled(DEX_ID); } catch { return false; } };

/* Read once, until the actor or what is known changes (forget). */
let cache = new WeakMap();
let learnt = new Map();
export function forget(actor = null) { if (actor) cache.delete(actor); else { cache = new WeakMap(); learnt = new Map(); } }

const CANT = ["unconscious", "paralyzed", "petrified", "stunned", "confused", "dead"];
const canReact = (actor) => !CANT.some((c) => has(actor, c)) && num(actor.system?.attributes?.hp?.value) > 0;

/** An actor's reactions as they are. */
function trueReactions(actor) {
  return list(actor.itemTypes?.action).concat(list(actor.itemTypes?.feat)).filter((i) => i.system?.actionType?.value === "reaction")
    .map((i) => ({ slug: i.slug, t: triggerOf(i.name, said(i.system?.description?.value)) })).filter((r) => r.t)
    .map((r) => ({ ...r.t, ...(r.slug === "shield-block" ? { shield: true } : {}) }));
}
function truthOf(actor) {
  if (!cache.has(actor)) {
    const a = actor.system?.attributes ?? {};
    cache.set(actor, {
      reactions: trueReactions(actor),
      immune: list(a.immunities).map((x) => x.type),
      resist: list(a.resistances).map((x) => ({ type: x.type, text: x.label ?? `${x.type} ${x.value}` })),
    });
  }
  const got = cache.get(actor);
  const up = !!actor.heldShield?.isRaised && !actor.heldShield?.isBroken;
  return { ...got, reactions: got.reactions.filter((r) => !r.shield || up), reach: actor.getReach?.({ action: "attack" }) ?? 5 };
}

/** A player reads a foe's reach off its size, which the map shows; its statblock may say otherwise. */
const REACH_OF = Object.freeze({ lg: 10, huge: 15, grg: 20 });

/** The same, as far as this player has been told. */
function knownOf(actor) {
  const none = { reactions: [], immune: [], resist: [], reach: 5 };
  if (!dexOn()) return none;
  const kind = dexKey(actor);
  if (!kind) return none;
  if (!learnt.has(kind)) {
    const owners = partyMode() ? [PARTY_KEY] : charactersOf().map((c) => c.id);
    const parts = new Map();
    for (const o of owners) for (const l of falseSections(kind, o)) if (!parts.has(l.section)) parts.set(l.section, l.snapshot);
    for (const o of owners) for (const k of knownSections(kind, o)) parts.set(k, trueSnapshot(kind, k));
    const sections = [...parts.values()].filter(Boolean);
    const abilities = sections.flatMap((s) => list(s.abilities));
    const row = (key) => String(sections.flatMap((s) => list(s.rows)).find((r) => r.key === key)?.value ?? "");
    const split = (s) => s.split(/,(?![^(]*\))/).map((x) => x.trim()).filter(Boolean);
    const reaches = sections.flatMap((s) => list(s.strikes?.melee)).flatMap((m) => list(m.traits)).map((x) => /^reach-(\d+)$/.exec(x)?.[1]).filter(Boolean).map(Number);
    learnt.set(kind, {
      reactions: abilities.filter((a) => a.cost === "reaction").map((a) => triggerOf(a.name, said(a.html))).filter(Boolean),
      immune: split(row("immunities")).map((x) => x.replace(/\s*\(.*$/, "")),
      resist: split(row("resistances")).map((x) => ({ type: x.replace(/\s+\d+.*$/, ""), text: x })),
      reaches,
    });
  }
  const got = learnt.get(kind);
  return { ...got, reach: Math.max(REACH_OF[actor.size] ?? 5, ...got.reaches) };
}

/** What a viewer knows of a creature: one whose sheet they may read, they read whole. */
const factsOf = (actor, truth) => (truth || actor.testUserPermission(game.user, "OBSERVER") ? truthOf(actor) : knownOf(actor));

/** Where the actor stands: who could react, and the target. Null when nothing of it can be said. */
export function situationOf(actor, token) {
  const me = token?.object ?? token;
  if (!actor || !me || !globalThis.canvas?.ready || me.document?.parent !== canvas.scene) return null;
  const truth = seesTruth();
  const seen = (tk) => tk.actor && (truth || (tk.visible && !tk.document.hidden && !has(tk.actor, "undetected") && !has(tk.actor, "unnoticed")));
  const face = (tk) => ({ id: tk.id, name: nameFor(tk.document, tk.actor) || game.i18n.localize("GLRAIL.turnbar.someone"), img: tk.document.texture?.src ?? tk.actor.img, side: tk.actor.alliance ?? null });
  const foes = list(canvas.tokens?.placeables).filter((tk) => tk !== me && seen(tk) && tk.actor.isOfType?.("creature") && tk.actor.isEnemyOf?.(actor) && canReact(tk.actor)).map((tk) => {
    const f = factsOf(tk.actor, truth);
    return f.reactions.length ? { ...face(tk), distance: me.distanceTo(tk, { reach: f.reach }), reach: f.reach, reactions: f.reactions } : null;
  }).filter(Boolean);
  const aim = list(game.user.targets).find((tk) => tk.actor && tk.actor !== actor && seen(tk));
  let target = null;
  if (aim) {
    const a = aim.actor, f = factsOf(a, truth);
    const checks = [];
    if (has(a, "hidden") || has(a, "invisible")) checks.push({ why: "hidden", dc: 11 });
    else if (has(a, "concealed")) checks.push({ why: "concealed", dc: 5 });
    /* Somebody who sees with nothing but their eyes */
    const other = list(actor.system?.perception?.senses).some((s) => s.acuity === "precise" && !/vision/.test(s.type ?? ""));
    if (!other && has(actor, "blinded")) checks.push({ why: "blinded", dc: 11 });
    else if (!other && has(actor, "dazzled")) checks.push({ why: "dazzled", dc: 5 });
    target = { ...face(aim), distance: me.distanceTo(aim), at: (reach) => me.distanceTo(aim, { reach }), checks, immune: f.immune, resist: f.resist };
  }
  const st = list(actor.itemTypes?.condition).find((c) => c.slug === "stupefied");
  return { own: { grabbed: has(actor, "grabbed"), deafened: has(actor, "deafened"), stupefied: st ? num(st.value ?? 1) || 1 : 0 }, foes, target };
}

/* ── the things on the rail ────────────────────────────────────────── */

const setOf = (...v) => new Set(v.flatMap(list).map((x) => (typeof x === "string" ? x : x?.slug ?? x?.name)).filter(Boolean));
const feetIn = (s) => { const m = /(\d+)\s*(?:feet|ft)/i.exec(String(s ?? "")); return m ? +m[1] : /^touch/i.test(String(s ?? "").trim()) ? 5 : null; };
/** "You make a Strike": its flat check is this thing's too. */
const MAKES = /\b(?:make|attempt)s? (?:a|an|one|two|three|another)\b[^.]{0,48}\bStrikes?\b/i;
/** The skill actions that are done to one creature, which has to be found first. Seek and Hide are not. */
const AT_ONE = new Set(["feint", "demoralize", "steal", "sense-motive", "bon-mot"]);
const MANEUVERS = new Set(["grapple", "trip", "shove", "disarm", "reposition"]);

export function strikeThing(strike, actor) {
  const item = strike?.item;
  if (!item) return null;
  const ranged = !!(item.isRanged || item.isThrown);
  const d = item.system?.damage?.damageType, rolls = Object.values(item.system?.damageRolls ?? {}).map((r) => r?.damageType);
  return {
    traits: setOf("attack", strike.traits, item.system?.traits?.value), material: item.system?.material?.type ?? null, ranged, strikes: true, aims: true,
    ...(ranged ? { range: item.range ?? null } : { reach: actor.getReach?.({ action: "attack", weapon: item }) ?? 5 }),
    types: [...new Set([d, ...rolls].filter(Boolean))],
  };
}
export const blastThing = (config, melee, actor) => ({
  traits: setOf("attack", "impulse"), ranged: !melee, strikes: true, aims: true,
  ...(melee ? { reach: actor.getReach?.({ action: "attack" }) ?? 5 } : { range: { max: num(config?.range?.max) || null, increment: null } }),
  types: list(config?.damageTypes).filter((x) => x.selected).map((x) => x.value),
});
export function spellThing(spell) {
  const s = spell?.system ?? {};
  const to = String(s.target?.value ?? "");
  const aims = !!to && !s.area?.value && !/^(?:you|self)\b/i.test(to);
  const far = aims ? feetIn(s.range?.value) : null;
  return { traits: setOf(s.traits?.value), cast: true, ranged: aims && far !== 5, aims, ...(far ? { range: { max: far, increment: null } } : {}), types: [...new Set(Object.values(s.damage ?? {}).filter((d) => !list(d?.kinds).includes?.("healing")).map((d) => d?.type).filter(Boolean))] };
}
export function actionThing(item) {
  const traits = setOf(item?.system?.traits?.value);
  const strikes = MAKES.test(said(item?.system?.description?.value).replace(/<[^>]*>/g, " ").replace(/@\w+\[[^\]]*\]\{([^}]*)\}/g, "$1"));
  return { traits, strikes, aims: strikes || traits.has("attack") };
}
export function itemThing(item) {
  const traits = setOf(item?.system?.traits?.value);
  if (["potion", "elixir", "oil", "bomb", "scroll", "wand", "talisman", "snare"].some((x) => traits.has(x) || item?.system?.category === x)) traits.add("manipulate");
  return { traits, cast: ["scroll", "wand"].includes(item?.system?.category) };
}
export function skillThing(slug, actor, { attack = false } = {}) {
  const a = game.pf2e?.actions?.get?.(slug);
  const traits = setOf(a?.traits, attack ? "attack" : null);
  return { traits, aims: AT_ONE.has(slug) || MANEUVERS.has(slug), ...(MANEUVERS.has(slug) ? { reach: actor.getReach?.({ action: "attack" }) ?? 5 } : {}) };
}
