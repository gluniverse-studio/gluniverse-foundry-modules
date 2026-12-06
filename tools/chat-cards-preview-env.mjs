/**
 * tools/chat-cards-preview-env.mjs — the env a live client looks up in the world, read off the
 * captured fixtures instead. Preview only: the shipped env is `scripts/features/chat-cards/env.mjs`.
 *
 * The fixtures hold what PF2e stored and drew, not the world's documents, so a speaker's portrait
 * comes from the portrait PF2e drew in that message's header, and the few item icons a card shows
 * come from this small table of PF2e's own art (linked under `.preview/systems/pf2e`, never copied).
 */

const PCS = new Set(["Valeros", "Ezren", "Kyra"]);
const GM_ID = "8UB9mKQki6GwgMyL";

/** PF2e's own icons for the items the captured world used (its item images were Foundry core icons). */
const ITEM_ART = {
  "+1 Striking Longsword": "systems/pf2e/icons/equipment/weapons/longsword.webp",
  Fireball: "systems/pf2e/icons/spells/fireball.webp",
  Heal: "systems/pf2e/icons/spells/heal.webp",
  "Telekinetic Projectile": "systems/pf2e/icons/spells/telekinetic-projectile.webp",
  "Reactive Strike": "systems/pf2e/icons/features/classes/attack-of-opportunity.webp",
  "Healing Potion (Lesser)": "systems/pf2e/icons/equipment/consumables/potions/healing-potion.webp"
};
const SPELLS = {
  Fireball: { rank: 3, actions: 2, traits: ["arcane", "concentrate", "fire", "manipulate"], basic: true, save: "reflex" },
  Heal: { rank: 3, actions: 2, traits: ["healing", "vitality"], basic: false, save: null },
  "Telekinetic Projectile": { rank: 3, actions: 2, traits: ["cantrip", "concentrate", "manipulate"], basic: false, save: null }
};

const VIEWERS = {
  gm: { id: GM_ID, isGM: true, truth: true, metagame: { results: true, dcs: false, breakdowns: false } },
  stream: { id: "stream", isGM: false, truth: false, metagame: { results: true, dcs: false, breakdowns: false } },
  player: { id: "player", isGM: false, truth: false, metagame: { results: true, dcs: false, breakdowns: false } }
};

const doc = (html) => new DOMParser().parseFromString(html ?? "", "text/html");
const kindOf = (alias) => (PCS.has(alias) ? "friendly" : alias === "Gamemaster" || !alias ? "neutral" : "hostile");

/** Every token the fixtures show a portrait for, by token id: its name and its art. */
function tokenTable(messages) {
  const out = {};
  for (const m of messages) {
    const sp = m.raw.speaker ?? {};
    if (!sp.token || out[sp.token]) continue;
    const img = doc(m.html).querySelector(".message-header .portrait img")?.getAttribute("src") ?? null;
    out[sp.token] = { name: sp.alias, img, kind: kindOf(sp.alias), owned: PCS.has(sp.alias) };
  }
  return out;
}

const idOf = (uuid) => String(uuid ?? "").split(".").pop();

/** The item a card is about, as far as the stored data names it. */
function itemFor(m) {
  const pf2e = m.raw.flags?.pf2e ?? {};
  const title = pf2e.context?.title ?? "";
  const d = doc(m.raw.content);
  let name = d.querySelector(".card-header h3")?.childNodes[0]?.textContent?.trim()
    || (title.includes(":") ? title.split(":").slice(1).join(":").trim() : null)
    || doc(m.raw.flavor).querySelector("h4.action strong")?.textContent?.replace(/^Damage Roll:\s*/, "").trim()
    || null;
  if (!name && pf2e.origin?.type === "spell") name = doc(m.raw.flavor).querySelector("h4, strong")?.textContent?.trim() ?? null;
  if (!name || !pf2e.origin?.type) return null;
  const base = Object.keys(SPELLS).find((s) => name.startsWith(s));
  const spell = base ? SPELLS[base] : null;
  return {
    name: base && pf2e.origin.type === "spell" ? base : name,
    img: ITEM_ART[base ?? name] ?? d.querySelector(".card-header img")?.getAttribute("src") ?? null,
    type: pf2e.origin.type,
    actions: spell?.actions ?? null,
    rank: pf2e.origin.castRank ?? spell?.rank ?? null,
    traits: spell?.traits ?? pf2e.context?.traits ?? [],
    // as the live env labels them (env.mjs traitTagsOf): PF2e's own words and tooltip keys
    traitTags: (spell?.traits ?? []).map((slug) => ({ label: slug[0].toUpperCase() + slug.slice(1), slug, tip: `PF2E.TraitDescription${slug[0].toUpperCase() + slug.slice(1)}`, rarity: null })),
    basic: !!spell?.basic,
    save: spell?.save ?? null
  };
}

/** A save names the spell it answers: the live env reads the origin item, this one finds the cast. */
function originItem(m, messages) {
  const origin = m.raw.flags?.pf2e?.origin?.uuid;
  if (!origin || m.raw.flags?.pf2e?.context?.type !== "saving-throw") return itemFor(m);
  const cast = messages.find((x) => x.raw.flags?.pf2e?.origin?.uuid === origin && x.raw.flags?.pf2e?.context?.type === "spell-cast");
  return cast ? itemFor(cast) : itemFor(m);
}

export function envFor(m, { as = "gm", messages, links }) {
  const viewer = VIEWERS[as] ?? VIEWERS.gm;
  const tokens = tokenTable(messages);
  const users = { [GM_ID]: { name: "Gamemaster", isGM: true } };
  for (const x of messages) if (x.raw.author && x.raw.author !== GM_ID) users[x.raw.author] = { name: "Player", isGM: false };
  const sp = m.raw.speaker ?? {};
  const tok = tokens[sp.token];
  const speaker = { name: sp.alias ?? "", img: tok?.img ?? null, kind: kindOf(sp.alias), owned: as !== "gm" ? PCS.has(sp.alias) : true };
  const item = originItem(m, messages);
  const env = { viewer, users, speaker, item };
  const type = m.raw.flags?.pf2e?.context?.type;
  if (["spell-cast", "damage-roll", "attack-roll", "spell-attack-roll"].includes(type)) {
    const castId = type === "spell-cast" ? m.id : links.of[m.id];
    const linked = castId ? links.casts[castId] : null;
    const ids = [];
    const target = m.raw.flags?.pf2e?.context?.target?.token;
    if (target) ids.push(idOf(target));
    for (const s of linked?.saves ?? []) if (!ids.includes(idOf(s.token))) ids.push(idOf(s.token));
    env.targets = ids.map((id) => {
      const t = tokens[id] ?? { name: id, img: null, kind: "neutral", owned: false };
      const save = linked?.saves?.find((s) => idOf(s.token) === id);
      const msg = save ? messages.find((x) => x.id === save.message) : null;
      const total = msg ? JSON.parse(msg.raw.rolls[0]).total : null;
      return { key: id, name: t.name, img: t.img, kind: t.kind, owned: as !== "gm" && t.owned, save: save ? { outcome: save.outcome, total } : undefined };
    });
    env.basic = !!item?.basic;
    env.saveDefense = !!item?.save;
    env.tally = type === "spell-cast" && (linked?.damages?.length ?? 0) > 0;
  }
  return env;
}

/** The host's "spent" rule, on the fixtures: a later damage card from the same origin answers this one. */
export function spent(m, sums) {
  const origin = m.raw.flags?.pf2e?.origin?.uuid;
  const type = m.raw.flags?.pf2e?.context?.type;
  if (!origin || !["attack-roll", "spell-attack-roll", "spell-cast"].includes(type)) return false;
  const at = sums.findIndex((s) => s.id === m.id);
  for (const s of sums.slice(at + 1)) {
    if (s.type === "damage-roll" && (s.origin === origin || s.origins?.includes(origin))) return true;
    if (s.origin === origin && (s.type === "attack-roll" || s.type === "spell-cast")) return false;
  }
  return false;
}

/** The host's "said once" rule: a damage card right under its own Strike or cast in one Turn Group. */
export function said(m, sums, groups) {
  const at = sums.findIndex((s) => s.id === m.id);
  const me = sums[at];
  const prev = sums[at - 1];
  if (!me || !prev || me.type !== "damage-roll" || !me.origin || prev.origin !== me.origin) return false;
  return !!groups[m.id] && !groups[m.id].head && groups[prev.id]?.group === groups[m.id].group;
}

/* ── Flatfinder's competence checks ───────────────────────────────────── */

const DEGREE_KEYS = ["criticalFailure", "failure", "success", "criticalSuccess"];
const DEGREE_WORDS = { criticalFailure: "Critical Failure", failure: "Failure", success: "Success", criticalSuccess: "Critical Success" };

/** PF2e's degree for a total against a DC, with the natural's step. */
function degreeIndex(total, dc, natural) {
  let d = total >= dc + 10 ? 3 : total >= dc ? 2 : total > dc - 10 ? 1 : 0;
  if (natural === 20) d = Math.min(3, d + 1);
  if (natural === 1) d = Math.max(0, d - 1);
  return d;
}

/**
 * Skill checks for the competence section, made from one captured skill check (Ezren's Arcana):
 * the same stored shape with another die, modifier, DC, domain or audience. `d20 + mod` is the
 * total; no `dc` is a check PF2e resolved no Degree for (a competence check proper, and what Treat
 * Wounds and Battle Medicine post under Flatfinder's healing rules).
 */
export const COMPETENCE_CASES = Object.freeze([
  { id: "ffcompDc000000001", name: "Arcana", slug: "arcana", d20: 16, mod: 13, dc: 20 },
  { id: "ffcompDcFail00002", name: "Athletics", slug: "athletics", d20: 4, mod: 7, dc: 18 },
  { id: "ffcompDcCrit00003", name: "Warfare Lore", slug: "warfare-lore", d20: 20, mod: 9, dc: 22 },
  { id: "ffcompNoDcNeg0004", name: "Thievery", slug: "thievery", d20: 2, mod: -4 },
  { id: "ffcompNoDcGross05", name: "Acrobatics", slug: "acrobatics", d20: 3, mod: 0 },
  { id: "ffcompNoDcDecent6", name: "Society", slug: "society", d20: 6, mod: 6 },
  { id: "ffcompNoDcSolid07", name: "Diplomacy", slug: "diplomacy", d20: 9, mod: 8 },
  { id: "ffcompNoDcAmaz008", name: "Performance", slug: "performance", d20: 15, mod: 12 },
  { id: "ffcompNoDcExtra09", name: "Crafting", slug: "crafting", d20: 18, mod: 14 },
  { id: "ffcompLore0000010", name: "Sailing Lore", slug: "sailing-lore", d20: 7, mod: 5 },
  { id: "ffcompNat20000011", name: "Nature", slug: "nature", d20: 20, mod: 4 },
  { id: "ffcompNat10000012", name: "Survival", slug: "survival", d20: 1, mod: 5 },
  { id: "ffcompTreat000013", name: "Medicine", slug: "medicine", d20: 11, mod: 9, action: "treat-wounds", actionName: "Treat Wounds" },
  { id: "ffcompBattle00014", name: "Medicine", slug: "medicine", d20: 13, mod: 9, action: "battle-medicine", actionName: "Battle Medicine", glyph: 1 },
  { id: "ffcompBlind000015", name: "Stealth", slug: "stealth", d20: 14, mod: 8, blind: true },
  { id: "ffcompPercept0016", name: "Perception", slug: "perception", d20: 10, mod: 7, type: "perception-check" }
]);

/** The fixture-shaped messages (`{ id, raw, html }`) for `COMPETENCE_CASES`, from the captured log. */
export function competenceCases(messages, cases = COMPETENCE_CASES) {
  const base = messages.find((m) => m.raw.flags?.pf2e?.context?.type === "skill-check" && m.raw.flags.pf2e.context.dc && !m.raw.flags.pf2e.context.target && !m.raw.blind);
  if (!base) return [];
  return cases.map((c) => {
    const raw = structuredClone(base.raw);
    const total = c.d20 + c.mod;
    const type = c.type ?? "skill-check";
    const ctx = raw.flags.pf2e.context;
    const roll = JSON.parse(raw.rolls[0]);
    const domains = type === "perception-check" ? ["perception", "all", "wis-based", "check"] : [c.slug, "skill-check", "all", "check", `${c.slug}-check`];
    const degree = Number.isFinite(c.dc) ? degreeIndex(total, c.dc, c.d20) : null;
    roll.options = { ...roll.options, type, domains, totalModifier: c.mod, degreeOfSuccess: degree ?? undefined };
    if (degree == null) delete roll.options.degreeOfSuccess;
    roll.formula = `1d20 ${c.mod < 0 ? "-" : "+"} ${Math.abs(c.mod)}`;
    roll.terms = [
      { ...roll.terms[0], results: [{ result: c.d20, active: true }] },
      { ...roll.terms[1], operator: c.mod < 0 ? "-" : "+" },
      { ...roll.terms[2], number: Math.abs(c.mod) }
    ];
    roll.total = total;
    raw._id = c.id;
    raw.rolls = [JSON.stringify(roll)];
    raw.blind = !!c.blind;
    raw.whisper = c.blind ? [GM_ID] : [];
    ctx.type = type;
    ctx.domains = domains;
    ctx.options = [...(ctx.options ?? []).filter((o) => !/^(check:|action:)/.test(o)), `check:statistic:${c.slug}`, ...(c.action ? [`action:${c.action}`] : [])];
    if (degree == null) { delete ctx.dc; ctx.outcome = null; ctx.unadjustedOutcome = null; }
    else { ctx.dc = { value: c.dc }; ctx.outcome = DEGREE_KEYS[degree]; ctx.unadjustedOutcome = DEGREE_KEYS[degree]; }
    const head = c.action
      ? `<h4 class="action"><strong>${c.actionName}</strong>${c.glyph ? `<span class="action-glyph">${c.glyph}</span>` : ""}<span class="subtitle">(${c.name} Check)</span></h4>`
      : `<h4 class="action"><strong>${c.name} Check</strong></h4>`;
    ctx.title = c.action ? head : `${c.name} Check`;
    raw.flags.pf2e.modifiers = [{ slug: "proficiency", label: "Trained", modifier: c.mod, type: "proficiency", enabled: true, ignored: false }];
    const result = degree == null ? "" : `<div class="target-dc-result"><div class="target-dc" data-visibility="gm"><span data-visibility="gm" data-whose="opposer">DC ${c.dc}</span></div>`
      + `<div class="result degree-of-success">Result: <span class="${DEGREE_KEYS[degree]}">${DEGREE_WORDS[DEGREE_KEYS[degree]]}</span></div></div>`;
    raw.flavor = `${head}${result}<hr><div class="tags modifiers"><span class="tag tag_transparent" data-slug="proficiency">Trained ${c.mod < 0 ? "−" : "+"}${Math.abs(c.mod)}</span></div>`;
    // the markup PF2e drew, for the page; the check reads the stored message alone
    if (typeof DOMParser === "undefined") return { id: c.id, raw, html: "" };
    const li = doc(base.html).querySelector("li");
    li.dataset.messageId = c.id;
    const fl = li.querySelector(".flavor-text");
    if (fl) fl.innerHTML = raw.flavor;
    return { id: c.id, raw, html: li.outerHTML };
  });
}
