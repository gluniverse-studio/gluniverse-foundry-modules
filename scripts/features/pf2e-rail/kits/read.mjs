/**
 * PF2e HUD — class kits, the readers: a PF2e character → the one mechanic
 * their class plays every turn, in the shape kits/view.mjs draws.
 *
 * A kit is keyed on the MECHANIC, never on a character: any character with a
 * reload weapon gets the chamber, any swashbuckler the Panache flame, any
 * exemplar the ikons, any slayer the quarry, any monk the stance and qi. The
 * first kit whose test holds is the character's (`KITS` order); the rest of
 * what they own stays where the rail already draws it.
 *
 * Every kit shows what PF2e already tracks and adds nothing PF2e lacks
 * except where the kit has to (a shifting weapon's forms, the quarry mark):
 *
 *   chamber   the round in a reload weapon (PF2e's own ammunition: the
 *             weapon's sub-items, `strike.ammunition`), the reserve, Aim
 *             (an `aim` action with a self effect) and the deed toggles
 *   panache   `effect-panache`, Precise Strike, and the finishers PF2e arms
 *             through its `finisher` toggle (disabled without Panache)
 *   ikons     the `divine-spark` toggle's three suboptions (where the spark
 *             is), Shift Immanence's once-a-round frequency, each ikon's
 *             transcendence action (granted by that ikon's feat)
 *   quarry    Mark Quarry as a TokenMark (`target:mark:quarry`, which the
 *             slayer's own modifiers already test), the trophy case, the
 *             Bloodseeking Blade's arsenal choice
 *   monk      the stance (a `stance` item and its `stance-<slug>` effect),
 *             qi (the focus pool), Flurry of Blows, Stunning Blows
 *   thaum     Exploit Vulnerability from the rail or pf2e-thaum-vuln
 *             (its self effect and flags), the implement in hand, Implement's
 *             Empowerment, Mirror's Reflection and Intensify Vulnerability
 *
 * A weapon's forms (`formsOf`) are separate from every kit: any weapon whose
 * forms were captured carries them, so the wheel is the strike row's, and a
 * kit only shows the current form when its own character owns one.
 *
 * Pure: no world, canvas, UI or system config. The host hands the
 * actor and the check tool drives these with fake actors. Battle Medicine is
 * no kit's: any character with it gets the Medic (pf2e-rail/medic.mjs).
 */

import { SUITE_ID as SUITE } from "../../../core/const.mjs";
import { actionText, ikonText } from "./text.mjs";
import { freqLeft } from "../../../core/pf2e-frequency.mjs";
import { EV_FLAG, EV_MARK, EV_SLUGS, EV_SOURCES, INTENSIFY_FLAG, REFLECTION_FLAG } from "./exploit.mjs";
export { SUITE };
/** The flag a weapon's captured forms live in, and its current form. */
export const FORMS_FLAG = "ph.forms";
export const FORM_FLAG = "ph.form";
/** A character's own kit tone, one of TONES (never a colour). */
export const TONE_FLAG = "ph.kitTone";
/** The effect Mark Quarry writes carries this flag (and a TokenMark rule). */
export const QUARRY_FLAG = "ph.quarry";
export const QUARRY_SLUG = "quarry";

export const TONES = Object.freeze(["info", "ember", "void", "red", "green", "paper"]);
export const KIT_TONE = Object.freeze({ chamber: "info", panache: "ember", ikons: "void", quarry: "red", monk: "green", thaum: "red" });

const num = (v, d = null) => (v === null || v === undefined || v === "" || !Number.isFinite(+v) ? d : +v);
const list = (v) => (Array.isArray(v) ? v : v ? Array.from(v) : []);
const traitsOf = (item) => new Set(list(item?.system?.traits?.value));
const flag = (doc, key) => doc?.flags?.[SUITE]?.[key] ?? doc?.getFlag?.(SUITE, key) ?? null;
const effects = (actor) => list(actor?.itemTypes?.effect ?? actor?.items?.filter?.((i) => i.type === "effect"));
const actionsOf = (actor) => [...list(actor?.itemTypes?.action), ...list(actor?.itemTypes?.feat)];
const bySlug = (actor, slug) => actionsOf(actor).find((i) => i.slug === slug || i.system?.slug === slug) ?? null;
const sourceOf = (e) => e?.sourceId ?? e?._stats?.compendiumSource ?? e?.flags?.core?.sourceId ?? null;
const toggleOf = (actor, option, domain = null) => {
  const t = actor?.synthetics?.toggles ?? {};
  if (domain) return t[domain]?.[option] ? { domain, ...t[domain][option] } : null;
  for (const [d, opts] of Object.entries(t)) if (opts?.[option]) return { domain: d, ...opts[option] };
  return null;
};
const toggleId = (g, option) => `${g.domain}|${option}|${g.itemId ?? ""}`;
/* PF2e hands some labels over as i18n keys; the host's `loc` reads them. */
let L = (x) => x;
/** An item's rules text as plain words for a hover tip (kits/view.mjs
 *  CHAMBER_TIPS): tags dropped, inline links and rolls read as their labels,
 *  cut at a sentence near `max` characters. Null where it has none. */
export function ruleOf(item, max = 320) {
  const html = item?.system?.description?.value ?? "";
  if (typeof html !== "string" || !html.trim()) return null;
  let s = html.replace(/<\/(p|li|h\d)>/gi, " ").replace(/<br\s*\/?>/gi, " ").replace(/<[^>]*>/g, "")
    .replace(/@\w+\[[^\]]*\]\{([^}]*)\}/g, "$1").replace(/@\w+\[[^\]]*\]/g, "")
    .replace(/\[\[[^\]]*\]\]\{([^}]*)\}/g, "$1").replace(/\[\[\/\w+\s+([^\]]*)\]\]/g, "$1")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
    .replace(/\s+/g, " ").trim();
  if (!s) return null;
  if (s.length > max) { const cut = s.lastIndexOf(". ", max); s = cut > max * 0.5 ? s.slice(0, cut + 1) : `${s.slice(0, max).replace(/\s+\S*$/, "")}…`; }
  return s;
}
const word = (x) => (typeof x === "string" && /^[A-Z][A-Za-z0-9]*\.[A-Za-z0-9.]+$/.test(x) ? L(x) : x);
export const costOf = (item) => {
  const type = item?.system?.actionType?.value;
  if (type === "reaction") return "r";
  if (type === "free") return "f";
  if (type === "action") return num(item.system?.actions?.value, 1);
  return null;
};
/* a turn or round frequency is full out of combat (core/pf2e-frequency.mjs);
   kitOf sets FIGHT from its ctx, as it sets L */
let FIGHT = true;
const freqOf = (item) => {
  const f = item?.system?.frequency;
  return f && num(f.max) ? { left: freqLeft(f, FIGHT) ?? num(f.max), max: num(f.max), per: String(f.per ?? "") } : null;
};
const effectFrom = (actor, item) => {
  const uuid = item?.system?.selfEffect?.uuid;
  if (!uuid) return null;
  const slug = String(item.system.selfEffect.name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return effects(actor).find((e) => sourceOf(e) === uuid || (slug && e.slug === slug)) ?? null;
};

/* ── words ──────────────────────────────────────────────────────── */

/** An item's rules as one plain-text paragraph for a hover (the tooltip is
 *  text, never markup): enrichers become their labels, tags go, and it is
 *  cut at a sentence near `max` characters. Empty where there is none. */
export function ruleText(item, max = 300) {
  const raw = String(item?.system?.description?.value ?? "");
  if (!raw) return "";
  const text = raw
    .replace(/@\w+\[[^\]]*\]\{([^}]*)\}/g, "$1")
    .replace(/@\w+\[([^\]]*)\]/g, (_, p) => String(p).split(/[.|]/).pop())
    .replace(/\[\[[^\]]*\]\]\{([^}]*)\}/g, "$1")
    .replace(/\[\[\/\w+\s+([^\]]*)\]\]/g, "$1")
    .replace(/<\/(p|li|h\d)>/gi, " ").replace(/<hr[^>]*>/gi, " ").replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&rsquo;/g, "’")
    .replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max), end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("; "));
  return end > max * 0.45 ? cut.slice(0, end + 1) : `${cut.replace(/\s+\S*$/, "")}…`;
}

const GRADES = new Set(["lesser", "moderate", "greater", "major", "minor", "true", "commercial", "tactical", "advanced", "superior", "elite", "ultimate", "standard"]);

/** An ammunition's name as the chamber prints it: "Elemental Ammunition
 *  (Moderate, Fire)" → "Elemental Fire", "Life Shot (Lesser)" → "Life Shot",
 *  "Projectile Ammo" → "Projectile". */
export function ammoShort(name) {
  const s = String(name ?? "");
  const paren = /\(([^)]*)\)/.exec(s)?.[1] ?? "";
  const base = s.replace(/\([^)]*\)/g, "").replace(/\b(ammunition|ammo|rounds?)\b/gi, "").replace(/\s+/g, " ").trim();
  const extra = paren.split(",").map((w) => w.trim()).filter((w) => w && !GRADES.has(w.toLowerCase()));
  return [base, ...extra].filter(Boolean).join(" ") || s;
}

/** A trophy's facts, read off its description: "Traits: … Damage Type: …
 *  Tradition: …" in whatever markup the owner wrote them. */
export function trophyOf(item) {
  const text = String(item?.system?.description?.value ?? "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
  const field = (label) => {
    const m = new RegExp(`${label}\\s*:\\s*(.*?)(?=\\s+(?:Traits|Damage Type|Tradition|Claimed from|Appearance)\\s*:|$)`, "i").exec(text);
    return m ? m[1].trim().replace(/[.;]$/, "") : null;
  };
  return {
    id: item.id, name: String(item.name ?? "").replace(/^trophy\s*:\s*/i, ""), img: item.img ?? null,
    ...(field("Traits") ? { traits: field("Traits") } : {}),
    ...(field("Damage Type") ? { damage: field("Damage Type") } : {}),
    ...(field("Tradition") ? { tradition: field("Tradition") } : {}),
  };
}

/* ── a weapon's forms ───────────────────────────────────────────── */

/** The fields a form owns. Everything else on the weapon — its id, runes,
 *  rules, ikon bindings, bulk, how it is held — stays the weapon's. */
export const FORM_FIELDS = Object.freeze(["name", "img", "baseItem", "group", "category", "damage", "traits", "range"]);

const slugify = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** One form, as captured from a weapon's source data. */
export function formOfSource(src) {
  const sys = src?.system ?? {};
  return {
    key: slugify(sys.baseItem || src?.name), name: String(src?.name ?? ""), img: src?.img ?? null,
    baseItem: sys.baseItem ?? null, group: sys.group ?? null, category: sys.category ?? null,
    damage: { dice: num(sys.damage?.dice, 1), die: sys.damage?.die ?? null, damageType: sys.damage?.damageType ?? null },
    traits: list(sys.traits?.value).filter((t) => t !== "magical"), range: num(sys.range),
  };
}

/** The update that puts a weapon into a form: only the form's own fields,
 *  each traits list a whole replacement (the weapon's other traits are the
 *  form's), the current form recorded beside the table. */
export function formPatch(form, current = {}) {
  const keep = list(current.traits).filter((t) => t === "magical");
  return {
    name: form.name, ...(form.img ? { img: form.img } : {}),
    "system.baseItem": form.baseItem, "system.group": form.group, ...(form.category ? { "system.category": form.category } : {}),
    "system.damage.dice": form.damage?.dice ?? 1, "system.damage.die": form.damage?.die ?? null, "system.damage.damageType": form.damage?.damageType ?? null,
    "system.traits.value": [...new Set([...form.traits, ...keep])], "system.range": form.range ?? null,
    [`flags.${SUITE}.${FORM_FLAG}`]: form.key,
  };
}

/** A weapon's captured forms and the one it is in, or null. */
export function formsOf(weapon) {
  const table = list(flag(weapon, FORMS_FLAG)).filter((f) => f && f.key && f.name);
  if (table.length < 2) return null;
  const at = flag(weapon, FORM_FLAG);
  const key = table.some((f) => f.key === at) ? at : table[0].key;
  return {
    weapon: weapon.id, key,
    list: table.map((f) => ({ key: f.key, name: f.name, img: f.img ?? null, die: f.damage?.die ? `${f.damage.dice ?? 1}${f.damage.die}` : "", type: f.damage?.damageType ?? "", group: f.group ?? null,
      category: f.category ?? null, range: num(f.range), reach: list(f.traits).includes("reach"), traits: list(f.traits).filter((t) => t !== "magical"), on: f.key === key })),
  };
}

/** The copies of a weapon a player made to stand for its forms: the same
 *  hands, a different base item, carried alongside it, in the order the
 *  sheet sorts them. */
export function formCopies(actor, weapon) {
  const hands = String(weapon?.system?.usage?.value ?? "");
  const melee = (w) => !num(w.system?.range);
  const copies = list(actor?.itemTypes?.weapon).filter((w) => w.id !== weapon.id && melee(w) && String(w.system?.usage?.value ?? "") === hands
    && w.system?.baseItem && w.system.baseItem !== weapon.system?.baseItem);
  return copies.sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
}

/* ── the kits ───────────────────────────────────────────────────── */

/** The strike of a weapon that must be reloaded: the one named (a row's
 *  Reload press, held or not), else the first held one. */
function reloadStrike(actor, at = null) {
  const reloads = (a) => a?.type === "strike" && a.visible !== false && a.item?.type === "weapon" && ["1", "2", "3"].includes(String(a.item.system?.reload?.value ?? "").trim());
  const rows = list(actor?.system?.actions).map((a, i) => ({ a, i }));
  if (at != null) return rows.find(({ i, a }) => String(i) === String(at) && reloads(a)) ?? null;
  return rows.find(({ a }) => reloads(a) && a.ready !== false) ?? null;
}

function chamber(actor, at = null) {
  const hit = reloadStrike(actor, at);
  if (!hit) return null;
  const { a, i } = hit, w = a.item;
  const am = a.ammunition ?? null;
  /* PF2e's `remaining` is the ROOM left (capacity less what is loaded), not
     the rounds; the rounds are the loaded rows' own `quantity` (PF2e puts a
     magazine's uses there), and a fired round stays attached at quantity 0. */
  const loadedRows = list(am?.loaded).filter((r) => num(r.quantity, 0) > 0);
  const subs = list(w.subitems?.contents ?? w.subitems).filter((s) => s?.type === "ammo" || s?.isAmmoFor?.(w));
  const loadedSub = loadedRows[0] ?? subs.find((s) => num(s.quantity ?? s.system?.quantity, 0) > 0) ?? null;
  const capacity = num(am?.capacity, num(w.system?.ammo?.capacity, 1));
  const remaining = am ? loadedRows.reduce((n, r) => n + num(r.quantity, 0), 0) : (loadedSub ? 1 : 0);
  const compat = new Set(list(am?.compatible).map((c) => c.id));
  const reserve = list(actor.itemTypes?.ammo ?? actor.itemTypes?.consumable?.filter?.((c) => c.system?.category === "ammo"))
    .filter((x) => !x.system?.containerId || x.system.containerId !== w.id)
    .filter((x) => (compat.size ? compat.has(x.id) : x.isAmmoFor ? x.isAmmoFor(w) : true))
    .map((x) => ({ id: x.id, name: x.name, short: ammoShort(x.name), img: x.img ?? null, qty: num(x.quantity ?? x.system?.quantity, 0), ...(ruleOf(x) ? { rule: ruleOf(x) } : {}) }))
    .sort((x, y) => (y.qty > 0) - (x.qty > 0));
  const loadedName = loadedSub?.name ?? null;
  const m = {
    id: "chamber", strike: String(i), weapon: w.name, img: w.img ?? null,
    capacity, remaining, reload: num(w.system?.reload?.value, 1),
    ...(loadedSub && remaining > 0 ? { loaded: { name: loadedName, short: ammoShort(loadedName), img: loadedSub.img ?? null } } : {}),
    /* a fired round stays attached at quantity 0: the chamber is empty and
       holds a spent casing, which is how a shot is told from an unload */
    ...(remaining <= 0 && (list(am?.loaded).some((r) => num(r.quantity, 0) <= 0) || (!am && subs.length)) ? { spent: true } : {}),
    reserve: reserve.map((r) => ({ ...r, ...(loadedName && r.name === loadedName ? { on: true } : {}) })),
  };
  const aim = bySlug(actor, "aim");
  if (aim) {
    const first = toggleOf(actor, "sniper-first-mark-strike");
    /* SF2e's Effect: Aim marks one creature (`target:mark:aim`): its
       TokenMark names the token, which the host resolves to a face and a
       name it may say (kits/hold.mjs). Aim takes a target, so a mark
       with no token is still a mark, drawn faceless. */
    const fx = effectFrom(actor, aim);
    const tm = list(fx?.system?.rules).find((r) => r?.key === "TokenMark" && (r.slug === "aim" || !r.slug));
    m.aim = {
      id: aim.id, cost: costOf(aim) ?? 1, on: !!fx, ...(ruleOf(aim) ? { rule: ruleOf(aim) } : {}), ...(fx ? { effect: fx.id, ...(tm?.uuid ? { at: { uuid: tm.uuid } } : {}) } : {}),
      ...(first ? { mark: { id: toggleId(first, "sniper-first-mark-strike"), on: !!first.checked && first.enabled !== false } } : {}),
    };
  }
  const deed = toggleOf(actor, "one-shot-one-kill");
  if (deed && !deed.alwaysActive) {
    const feat = deed.itemId ? actor.items?.get?.(deed.itemId) : null;
    m.deed = { id: toggleId(deed, "one-shot-one-kill"), label: word(deed.label) ?? "One Shot, One Kill", on: !!deed.checked, ...(ruleOf(feat) ? { rule: ruleOf(feat), from: feat.name } : {}) };
  }
  return m;
}

/* An item's rules as the plain words a tooltip can carry: no markup, PF2e's
   inline syntax read as its label (a link's label, a roll's formula), cut at
   a sentence near `max`. `gist` is its first sentence, for a row. */
const RULE_MAX = 520;
export function rulesText(html, max = RULE_MAX) {
  const s = String(html ?? "")
    .replace(/<strong>(Requirements|Trigger|Frequency|Cost|Effect)<\/strong>/gi, "$1:").replace(/<\/(p|li|h\d)>/gi, " ").replace(/<hr\s*\/?>/gi, " ").replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/@\w+\[[^\]]*\]\{([^}]*)\}/g, "$1").replace(/@\w+\[(?:[^\[\]]|\[[^\]]*\])*\]/g, "")
    .replace(/\[\[\/(?:b?r|gmr|pr)\s+((?:[^\[\]]|\[[^\]]*\])*?)\]\](?:\{([^}]*)\})?/g, (_, f, label) => label ?? f.replace(/\[[^\]]*\]/g, "").replace(/#.*$/, "").trim())
    .replace(/<\/strong>\s*(?=\S)/gi, "").replace(/\s+([,.;:])/g, "$1").replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max), end = cut.lastIndexOf(". ");
  return `${end > max * 0.5 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, "")}…`;
}
/* the line a row shows: what the action does, not what it needs or how it
   reads. The effect is what follows PF2e's rule (`<hr>`) after its
   Requirements or Trigger; a sentence with nothing to play by (flavour, or
   the bare "Make a Strike.") is passed over. */
const PLAYS = /\b(hit|miss|damage|target|DC|bonus|penalty|check|save|saving|persistent|flat-footed|off-guard|prone|frightened|Speed|reaction|free action)\b/i;
export function gistOf(html) {
  const parts = String(html ?? "").split(/<hr\s*\/?>/i);
  const text = rulesText(parts[parts.length - 1], 2000);
  const lines = text.match(/[^.!?]+[.!?]+/g)?.map((x) => x.trim()) ?? [text];
  const pick = lines.find((x) => PLAYS.test(x) && !/^Make an? (?:[\w-]+ )*Strike\.$/i.test(x)) ?? lines[0] ?? "";
  return pick.length > 170 ? rulesText(pick, 160) : pick;
}

/* a finisher that still deals half Precise Strike on a miss (Confident
   Finisher, Player Core 2: "Failure You deal half your precise strike
   damage"), read from its own rules so a homebrew one says so too */
const HALF_ON_MISS = /\b(?:fail(?:s|ure)?|miss(?:es)?)\b[^.]*\bhalf (?:of )?(?:your |the )?precise strike damage/i;
function panache(actor) {
  const lit = effects(actor).find((e) => e.slug === "effect-panache") ?? null;
  if (!bySlug(actor, "panache") && !lit) return null;
  const g = toggleOf(actor, "finisher", "all");
  const subs = list(g?.suboptions);
  const finishers = actionsOf(actor).filter((i) => traitsOf(i).has("finisher") && i.system?.actionType?.value !== "passive");
  /* each finisher with what a player needs to choose it from the HUD: its
     cost, the first line of its rules and the whole of them */
  const detail = (item) => {
    if (!item) return {};
    const text = rulesText(item.system?.description?.value);
    return { ...(costOf(item) != null ? { cost: costOf(item) } : {}), ...(text ? { text, gist: gistOf(item.system?.description?.value) } : {}), ...(HALF_ON_MISS.test(text) ? { half: true } : {}) };
  };
  const findFin = (s) => finishers.find((f) => slugify(f.name).startsWith(String(s.value)) || slugify(f.name) === `${s.value}-finisher`) ?? null;
  const rows = subs.length
    ? subs.map((s) => { const item = findFin(s); return { value: s.value, name: item?.name ?? word(s.label) ?? s.value, armed: !!g?.checked && !!s.selected, ...detail(item) }; })
    : finishers.map((f) => ({ value: null, name: f.name, armed: !!g?.checked, ...detail(f) }));
  const flags = actor.flags?.pf2e?.swashbuckler ?? {};
  const level = num(actor.level ?? actor.system?.details?.level?.value);
  return {
    id: "panache", on: !!lit, ...(lit && lit.system?.duration?.unit === "rounds" ? { brief: true } : {}),
    ...(num(flags.preciseStrike) ? { precise: num(flags.preciseStrike) } : {}), ...(level ? { level } : {}),
    ...(g ? { finisher: { id: toggleId(g, "finisher"), list: rows } } : rows.length ? { finisher: { id: null, list: rows } } : {}),
  };
}

function ikons(actor) {
  const g = toggleOf(actor, "divine-spark");
  if (!g) return null;
  const feats = list(actor.itemTypes?.feat);
  const level = num(actor.level ?? actor.system?.details?.level?.value);
  const transcend = actionsOf(actor).filter((i) => traitsOf(i).has("transcendence"));
  const seen = new Set();
  const rows = list(g.suboptions).filter((s) => (seen.has(s.value) ? false : seen.add(s.value))).map((s) => {
    const feat = feats.find((f) => f.slug === s.value && transcend.some((x) => x.flags?.pf2e?.grantedBy?.id === f.id))
      ?? feats.find((f) => f.slug === s.value);
    const tr = transcend.find((x) => feat && x.flags?.pf2e?.grantedBy?.id === feat.id);
    /* the words the gauge says on hover and the card says on a move: the
       ikon's Usage and Immanence, its transcendence's Requirements and Effect */
    const words = feat ? ikonText(feat, { level }) : null, act = tr ? actionText(tr, { level }) : null;
    return {
      value: s.value, name: s.label && !/^\{/.test(s.label) ? s.label : feat?.name ?? s.value, on: !!s.selected,
      ...(feat?.img ? { img: feat.img } : {}),
      ...(words?.immanence ? { immanence: words.immanence } : {}), ...(words?.usage ? { usage: words.usage } : {}), ...(words?.traits ? { traits: words.traits } : {}),
      ...(tr ? { transcend: { id: tr.id, name: tr.name, cost: costOf(tr), ...(act?.text ? { text: act.text } : {}), ...(act?.req ? { req: act.req } : {}) } } : {}),
    };
  });
  const shift = bySlug(actor, "shift-immanence");
  const spark = rows.find((r) => r.on)?.value ?? null;
  const energy = toggleOf(actor, "energized-spark-damage");
  const sel = list(energy?.suboptions).find((s) => s.selected);
  return {
    id: "ikons", toggle: toggleId(g, "divine-spark"), spark, ikons: rows,
    ...(shift ? { shift: { id: shift.id, cost: costOf(shift) ?? 1, ...(freqOf(shift) ? { freq: freqOf(shift) } : {}) } } : {}),
    ...(sel ? { energy: String(word(sel.label) ?? sel.value) } : {}),
  };
}

/** The ikon the divine spark is in, as PF2e's toggle says it now. */
export function sparkOf(actor) {
  return list(toggleOf(actor, "divine-spark")?.suboptions).find((s) => s.selected)?.value ?? null;
}

function quarry(actor) {
  const mark = bySlug(actor, "mark-quarry");
  if (!mark) return null;
  const fx = effects(actor).find((e) => flag(e, QUARRY_FLAG) || list(e.system?.rules).some((r) => r?.key === "TokenMark" && r.slug === QUARRY_SLUG));
  const rule = list(fx?.system?.rules).find((r) => r?.key === "TokenMark" && r.slug === QUARRY_SLUG);
  const q = fx ? flag(fx, QUARRY_FLAG) ?? {} : null;
  const trophies = list(actor.itemTypes?.treasure).concat(list(actor.itemTypes?.equipment)).filter((i) => /^trophy\b/i.test(String(i.name ?? ""))).map(trophyOf);
  const blade = toggleOf(actor, "bloodseeking-blade-specialized-arsenal");
  const m = {
    id: "quarry", mark: { id: mark.id, name: String(mark.name ?? ""), cost: costOf(mark), rule: ruleText(mark) },
    ...(fx ? { quarry: { effect: fx.id, name: q.name ?? String(fx.name ?? "").replace(/^quarry\s*:\s*/i, ""), img: q.img ?? fx.img ?? null, ...(rule?.uuid ? { uuid: rule.uuid } : {}) } } : {}),
    trophies,
  };
  const claim = bySlug(actor, "claim-trophy"), reinforce = bySlug(actor, "reinforce-arsenal") ?? actionsOf(actor).find((i) => /^reinforce arsenal$/i.test(i.name)) ?? null;
  const use = (i) => ({ id: i.id, name: String(i.name ?? ""), cost: costOf(i), rule: ruleText(i), ...(freqOf(i) ? { freq: freqOf(i) } : {}) });
  if (claim) m.claim = use(claim);
  if (reinforce) m.reinforce = use(reinforce);
  if (blade && list(blade.suboptions).length) {
    const picked = list(blade.suboptions).find((s) => s.selected && blade.checked);
    const holder = blade.itemId ? actor.items?.get?.(blade.itemId) ?? null : null;
    m.blade = { id: toggleId(blade, "bloodseeking-blade-specialized-arsenal"), name: String(holder?.name ?? ""), rule: ruleText(holder), ...(picked ? { chosen: picked.value } : {}), choices: list(blade.suboptions).map((s) => ({ value: s.value, label: word(s.label) ?? s.value, on: !!picked && picked.value === s.value })) };
  }
  return m;
}

/** A rules text as one plain paragraph for a tooltip: enrichers read as
 *  their labels, markup gone, cut at a sentence near `max`. Pure. */
export function plainRules(html, max = 260) {
  let s = String(html ?? "")
    .replace(/<strong>\s*(Requirements?|Trigger|Frequency|Effect|Cost)\s*<\/strong>\s*/gi, "$1: ")
    .replace(/@\w+\[[^\]]*\]\{([^}]*)\}/g, "$1")
    .replace(/@(?:Check|Damage|Template)\[([^\]|]*)[^\]]*\]/g, (_, w) => w.replace(/^\w/, (c) => c.toUpperCase()))
    .replace(/\[\[\/[a-z]+ ([^\]]*)\]\](?:\{([^}]*)\})?/gi, (_, f, w) => w ?? f)
    .replace(/<\/(p|li|h\d)>/gi, " ").replace(/<br\s*\/?>/gi, " ").replace(/<hr[^>]*>/gi, " ").replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'")
    .replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max), at = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("; "));
  return at > max * 0.5 ? cut.slice(0, at + 1) : `${cut.replace(/\s+\S*$/, "")}…`;
}

/** The Strike Flurry of Blows rolls (kits/act.mjs flurry): the character's
 *  first unarmed Strike, else their first melee one. */
export function flurryStrike(actor) {
  const strikes = list(actor?.system?.actions).filter((s) => s?.type === "strike" && s.ready !== false);
  return strikes.find((x) => x.item?.category === "unarmed" || list(x.item?.system?.traits?.value).includes("unarmed")) ?? strikes.find((x) => !x.item?.isRanged) ?? strikes[0] ?? null;
}

function monk(actor, ctx = {}) {
  const flurry = bySlug(actor, "flurry-of-blows");
  if (!flurry) return null;
  const fx = new Set(effects(actor).map((e) => e.slug));
  const stances = actionsOf(actor).filter((i) => traitsOf(i).has("stance") && i.system?.actionType?.value !== "passive");
  const on = stances.find((s) => fx.has(`stance-${s.slug}`) || effectFrom(actor, s));
  const st = on ?? stances[0] ?? null;
  const focus = actor.system?.resources?.focus;
  const stun = toggleOf(actor, "stunning-blows");
  /* what a hover tells: each stance's rules, the two Strikes' bonuses at
     the MAP steps Flurry rolls them, and the class DC the save is against */
  const strike = flurryStrike(actor);
  const mods = list(strike?.variants).slice(0, 3).map((v) => String(v?.label ?? "")).filter(Boolean);
  const dc = num(actor.classDC?.dc?.value ?? actor.system?.attributes?.classDC?.value);
  const rules = (i) => plainRules(i?.description ?? i?.system?.description?.value);
  const m = {
    id: "monk", flurry: { id: flurry.id, cost: costOf(flurry) ?? 1, ...(strike ? { strike: String(strike.label ?? strike.item?.name ?? ""), mods } : {}), ...(freqOf(flurry) ? { freq: freqOf(flurry) } : {}) },
    ...(st ? { stance: { id: st.id, name: st.name.replace(/\s+stance$/i, ""), on: !!on, cost: costOf(st), text: rules(st) } } : {}),
    /* every stance the character knows, a slab each in the drawer */
    ...(stances.length ? { stances: stances.map((s) => ({ id: s.id, name: s.name.replace(/\s+stance$/i, ""), on: s === on, cost: costOf(s), text: rules(s) })) } : {}),
    ...(focus && num(focus.max) ? { qi: [Math.min(num(focus.value, 0), num(focus.max)), num(focus.max)] } : {}),
    ...(stun && !stun.alwaysActive ? { stun: { id: toggleId(stun, "stunning-blows"), label: word(stun.label) ?? "Stunning Blows", on: !!stun.checked, ...(dc != null ? { dc } : {}) } } : {}),
  };
  /* Battle Medicine is not the monk's: any character with the feat gets the
     Medic (pf2e-rail/medic.mjs), so the kit carries none of it */
  return m;
}

/* ── the thaumaturge (kits/exploit.mjs) ─────────────────────
   Exploit Vulnerability from the rail or pf2e-thaum-vuln (PF2e 8.7
   models none of it): the self effect, Mortal Weakness or Personal
   Antithesis, whose TokenMark names the creature; the effect or module flags give the
   value Spectre learned. The implements as PF2e holds them: the items whose
   RollOption says `implement:<x>:equipped` (keyed on the thaumaturge-implement
   tag, never a generic slug) and the weapon implement PF2e records in
   `flags.pf2e.thaumaturge.weaponImplement`; held is the item's carry type.
   The rest of the class (Esoteric Lore, Instructive Strike, the skills) stays
   where the rail already draws it. */
const IMPLEMENT_OPT = /^implement:([a-z-]+):equipped$/;
const heldItem = (i) => !!i && (i.isHeld === true || i.system?.equipped?.carryType === "held");
function implementKey(item) {
  for (const r of list(item?.system?.rules)) { const m = r?.key === "RollOption" ? IMPLEMENT_OPT.exec(String(r.option ?? "")) : null; if (m) return m[1]; }
  return list(item?.system?.traits?.otherTags).includes("thaumaturge-implement") ? slugify(String(item.slug ?? item.name ?? "").replace(/-?implement$/, "")) : null;
}
function thaum(actor, ctx = {}) {
  /* keyed on the ACTION (the class feature of the same slug grants it) */
  const action = list(actor.itemTypes?.action).find((a) => a.slug === "exploit-vulnerability" || a.system?.slug === "exploit-vulnerability");
  if (!action) return null;
  const level = num(actor.level ?? actor.system?.details?.level?.value);
  /* the whole rule, Requirements and all, as a hover can carry it */
  const rules = (i) => plainRules(i?.system?.description?.value, 360);
  const use = (i) => (i ? { id: i.id, name: String(i.name ?? ""), cost: costOf(i), rule: rules(i), ...(freqOf(i) ? { freq: freqOf(i) } : {}) } : null);
  const m = { id: "thaum", ...(level ? { level } : {}), ev: { ...use(action), module: ctx.evModule !== false } };
  /* A native reading lives entirely on its effect. Never mix in old module flags. */
  const mods = actor.flags?.["pf2e-thaum-vuln"] ?? {};
  const src = (e) => sourceOf(e);
  const SRC = Object.fromEntries(Object.entries(EV_SOURCES).filter(([k]) => k !== "botch").map(([k, v]) => [v, k]));
  const SLUG = Object.fromEntries(Object.entries(EV_SLUGS).map(([k, v]) => [v, k]));
  const fx = effects(actor).find((e) => SRC[src(e)] || SLUG[e.slug ?? e.system?.slug]);
  if (fx) {
    const mode = SRC[src(fx)] ?? SLUG[fx.slug ?? fx.system?.slug];
    const tm = list(fx.system?.rules).find((r) => r?.key === "TokenMark" && (r.slug === EV_MARK || !r.slug));
    const adj = list(fx.system?.rules).find((r) => r?.key === "AdjustStrike" && /^mortal-weakness-/.test(String(r.slug ?? "")));
    const native = flag(fx, EV_FLAG);
    const hidden = !native && ctx.evHideValues && mode === "mortal-weakness";
    const value = hidden ? null : num(native ? native.value : mods.EVValue);
    const type = native ? native.type : adj?.value;
    m.up = { mode, effect: fx.id, ...(tm?.uuid ? { at: { uuid: tm.uuid } } : {}), ...(value != null ? { value } : {}), ...(type ? { type: String(type) } : {}) };
  }
  /* a critical failure: Off-Guard on Spectre himself */
  const botch = effects(actor).find((e) => flag(e, EV_FLAG)?.mode === "botch" || src(e) === EV_SOURCES.botch || /\(EV Critical Failure\)/i.test(String(e.name ?? "")));
  if (botch) m.botched = { effect: botch.id };
  /* the implements, mirror first (the order the character took them) */
  const weaponId = actor.flags?.pf2e?.thaumaturge?.weaponImplement ?? null;
  const items = [...list(actor.itemTypes?.equipment), ...list(actor.itemTypes?.weapon)];
  const imps = [];
  for (const i of items) {
    const key = i.id === weaponId ? "weapon" : implementKey(i);
    if (!key || imps.some((x) => x.key === key)) continue;
    const imp = { key, id: i.id, name: String(i.name ?? ""), held: heldItem(i), ...(i.img ? { img: i.img } : {}) };
    /* a weapon some action conjures (Spectral Dagger) is drawn by that action */
    const from = i.flags?.pf2e?.grantedBy?.id ? actor.items?.get?.(i.flags.pf2e.grantedBy.id) : null;
    if (from && from.system?.actionType?.value === "action") imp.conjure = use(from);
    const feat = list(actor.itemTypes?.feat).find((f) => f.slug === key);
    if (feat) imp.rule = rules(feat);
    imp.adept = list(actor.itemTypes?.feat).some((f) => f.slug === `adept-benefit-${key}`);
    imps.push(imp);
  }
  if (weaponId && !imps.some((x) => x.key === "weapon")) { const w = actor.items?.get?.(weaponId); if (w) imps.push({ key: "weapon", id: w.id, name: String(w.name ?? ""), held: heldItem(w), adept: false }); }
  imps.sort((a, b) => (a.key === "mirror" ? -1 : b.key === "mirror" ? 1 : 0));
  m.implements = imps;
  const emp = toggleOf(actor, "implements-empowerment");
  if (emp) {
    const feat = emp.itemId ? actor.items?.get?.(emp.itemId) : null;
    m.empower = { id: toggleId(emp, "implements-empowerment"), on: !!emp.checked, held: imps.some((x) => x.held), ...(feat ? { rule: rules(feat) } : {}) };
  }
  /* Mirror's Reflection, its stand, and Shatter (the mirror's adept benefit) */
  const refl = bySlug(actor, "mirrors-reflection");
  if (refl) {
    const up = effects(actor).find((e) => flag(e, REFLECTION_FLAG));
    const adept = list(actor.itemTypes?.feat).find((f) => f.slug === "adept-benefit-mirror");
    m.reflection = { ...use(refl), ...(up ? { up: { effect: up.id, ...(flag(up, REFLECTION_FLAG)?.token ? { token: flag(up, REFLECTION_FLAG).token } : {}) } } : {}),
      ...(adept ? { shatter: { id: adept.id, name: String(adept.name ?? ""), rule: rules(adept), ...(level ? { dmg: 2 + Math.floor(level / 2) } : {}) } } : {}) };
  }
  /* Intensify Vulnerability (level 9), from either engine. */
  const intens = list(actor.itemTypes?.action).find((a) => a.slug === "intensify-vulnerability") ?? bySlug(actor, "intensify-vulnerability");
  if (intens) {
    const on = effects(actor).find((e) => /^intensify-vulnerability-(mirror|weapon)$/.test(String(e.slug ?? e.system?.slug ?? "")) || flag(e, INTENSIFY_FLAG));
    const kind = on ? (flag(on, INTENSIFY_FLAG) ?? /^intensify-vulnerability-(\w+)$/.exec(String(on.slug ?? on.system?.slug))?.[1] ?? null) : null;
    m.intensify = { ...use(intens), ...(kind ? { on: kind, effect: on.id } : {}) };
  }
  return m;
}

/** The chamber of a reload weapon, kit or not: the strike at `at`, else
 *  the character's first held one. */
export const chamberOf = (actor, at = null) => chamber(actor, at);

/** Most specific first: a gunslinger monk is a monk at the table. */
export const KITS = Object.freeze([["ikons", ikons], ["panache", panache], ["quarry", quarry], ["monk", monk], ["thaum", thaum], ["chamber", (a) => chamber(a)]]);
export const KIT_IDS = Object.freeze(KITS.map(([k]) => k));

/** The character's kit, or null. A form the character's weapon is in rides along. */
export function kitOf(actor, ctx = {}) {
  if (actor?.type !== "character") return null;
  L = typeof ctx.loc === "function" ? ctx.loc : (x) => x;
  FIGHT = ctx.inCombat !== false;
  for (const [, read] of KITS) {
    const m = read(actor, ctx);
    if (!m) continue;
    const own = flag(actor, TONE_FLAG);
    m.tone = TONES.includes(own) ? own : KIT_TONE[m.id];
    const fw = list(actor.system?.actions).map((a, i) => ({ a, i })).find(({ a }) => a?.type === "strike" && a.ready !== false && a.item && formsOf(a.item));
    if (fw) { const f = formsOf(fw.a.item); m.form = { strike: String(fw.i), name: f.list.find((x) => x.on)?.name ?? "", n: f.list.length }; }
    return m;
  }
  return null;
}

/** The chamber as the gauge draws it: Aim's mark resolved to the face and
 *  name this viewer may see (`markOf(uuid)`, the host's), whether the
 *  breath on it was let go by a shot (`loose`, the host's per-effect
 *  memory), and the press in flight on Aim's tag
 *  (`hold`, kits/hold.mjs). Any other kit is handed back as it is. */
export function aimed(kit, { markOf = null, loose = null, hold = null } = {}) {
  if (kit?.id !== "chamber" || !kit.aim) return kit;
  const aim = { ...kit.aim };
  if (aim.on && aim.at?.uuid && markOf) { const m = markOf(aim.at.uuid); if (m) aim.at = { ...aim.at, ...(m.name ? { name: m.name } : {}), ...(m.img ? { img: m.img } : {}) }; }
  if (aim.on && loose && loose === aim.effect) aim.loosed = true;
  return { ...kit, aim, ...(hold ? { hold } : {}) };
}

/** Whether a chat message spends One Shot, One Kill: the damage of a Strike
 *  that carried the deed's option. Damage is rolled only for a Strike that
 *  hit, and the deed is "your first successful Strike" (Guns & Gears); PF2e
 *  leaves the toggle on, so the kit turns it off once the dice have landed.
 *  `ctx` is the message's `flags.pf2e.context`. */
export function deedSpends(ctx) {
  if (!ctx || ctx.type !== "damage-roll" || !list(ctx.domains).includes("strike-damage")) return false;
  return list(ctx.options).includes("one-shot-one-kill");
}

/** What a seat says about a kit: one glyph, lit or not, and the word for
 *  its title (the round, the ikon, the stance). No numbers and no names: a
 *  quarry's name is the GM's to give. */
export function seatKitOf(kit) {
  if (!kit) return null;
  const on = { chamber: !!kit.loaded, panache: !!kit.on, ikons: !!kit.spark, quarry: !!kit.quarry, monk: !!kit.stance?.on, thaum: !!kit.up }[kit.id];
  /* the thaumaturge's seat says the implement in hand, never the mark or the value */
  const word = { chamber: kit.loaded?.short, ikons: kit.ikons?.find((x) => x.on)?.name, monk: kit.stance?.name, thaum: (kit.implements ?? []).filter((x) => x.held).map((x) => x.name).join(", ") || undefined }[kit.id];
  return { id: kit.id, tone: kit.tone, on: !!on, ...(word ? { word } : {}) };
}
