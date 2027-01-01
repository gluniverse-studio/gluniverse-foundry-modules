/**
 * PF2e HUD — what could go wrong with a press, before anybody presses it (pure).
 *
 * A foe could react to it, a flat check could lose it, the target is too far away or doesn't
 * mind it. `risk-read.mjs` says what stands on the map and what THIS viewer knows of it;
 * nothing here can tell that something was left out, and nothing that reads this may say so.
 * It warns and never refuses.
 *
 * A thing (a strike, a spell, an action, an item, a skill action):
 *   { traits: Set, ranged?, strikes?, aims?, self?, cast?, reach?, range?: {increment, max}, types?: [damage types] }
 * Where it stands (`now`):
 *   { own: { grabbed, stupefied, deafened }, foes: [{ id, name, img, distance, reach, reactions: [trigger] }],
 *     target: { id, name, distance, checks: [{ why, dc }], immune: [words], resist: [{ type, text }] } | null }
 */

/** A d20 flat check passes on its DC or more. */
export const fails = (dc) => Math.min(1, Math.max(0, (dc - 1) / 20));

/* ── what sets a reaction off ──────────────────────────────────────── */

/** "Veshumirix is targeted", "the sneak is hit": a creature by its own name, never one of its friends or foes. */
const ITSELF = /(?:\b[Tt]he (?!target|enemy|foe|attacker|ally|creature|opponent)[\w-]+(?: [\w-]+)?|\b[A-Z][\w-]{2,}) (?:is|would be) (?:the target|targeted|hit|struck|damaged)\b/;
const plain = (html) => String(html ?? "").replace(/<[^>]*>/g, " ").replace(/@\w+\[[^\]]*\](?:\{([^}]*)\})?/g, "$1").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
/** PF2e prints these from its own glossary, and a translated world names them otherwise. */
const NAMED = [[/^(reactive strike|attack of opportunity)\b/i, { on: ["manipulate", "move", "ranged"], within: "reach" }]];

/**
 * The trigger of a reaction, read from its text: { name, on: [what sets it off], within }, or null
 * when it answers nothing that a press here can be. `on` holds "manipulate", "move",
 * "concentrate", "ranged", "cast" (by whoever acts near them), "attacked" (it goes at them) and
 * "ally" (it goes at a friend of theirs). `within` is "reach", a distance in feet, or null.
 */
export function triggerOf(name, html) {
  const label = String(name ?? "").trim();
  for (const [re, known] of NAMED) if (re.test(label)) return { name: label, ...known };
  const m = /\bTrigger\b:?\s*(.+?)(?=\b(?:Effect|Requirements?|Frequency)\b|$)/i.exec(plain(html));
  if (!m) return null;
  const s = m[1];
  const on = [];
  const they = /\b(creature|enemy|foe|opponent|target)\b/i.test(s);
  if (they && /\bmanipulate\b/i.test(s)) on.push("manipulate");
  if (they && /\bmove action|leaves a square\b/i.test(s)) on.push("move");
  if (they && /\bconcentrate\b/i.test(s)) on.push("concentrate");
  if (they && /\branged (?:attack|strike)\b/i.test(s) && !/\b(?:targets?|hits?|against) (?:you|the (?:monster|creature))\b/i.test(s)) on.push("ranged");
  if (they && /\bcasts? a spell\b/i.test(s)) on.push("cast");
  const ally = /\b(?:your|an|one of your|the (?:monster|creature)'s) all(?:y|ies)\b/i.test(s) && /\b(?:attacks?|damages?|hits?|strikes?|targets?)\b/i.test(s);
  if (ally) on.push("ally");
  else if (/\b(?:(?:targets?|hits?|damages?|attacks?|strikes?) (?:you|the (?:monster|creature))\b|(?:you|the (?:monster|creature)) (?:(?:is|are) (?:the )?(?:target|hit)|would (?:take|be hit)))/i.test(s) && /\b(?:attack|strike|hit|damage)/i.test(s)) on.push("attacked");
  else if (ITSELF.test(s) && /\b(?:attack|strike)/i.test(s)) on.push("attacked");
  if (!on.length) return null;
  const feet = /\bwithin (\d+) feet\b/i.exec(s);
  return { name: label, on, within: /\breach\b/i.test(s) ? "reach" : feet ? +feet[1] : /\badjacent\b/i.test(s) ? 5 : null };
}

/** Does this trigger answer that thing, done here, at that target? */
function answersTo(trigger, thing, foe, target) {
  const near = trigger.within == null || foe.distance == null ? trigger.within == null : foe.distance <= (trigger.within === "reach" ? foe.reach ?? 5 : trigger.within);
  if (!near) return false;
  const attack = thing.traits.has("attack") || !!thing.strikes;
  return trigger.on.some((w) => {
    if (w === "attacked") return attack && !!target && target.id === foe.id;
    if (w === "ally") return attack && !!target && target.id !== foe.id && target.side === foe.side;
    if (w === "ranged") return !!thing.ranged && attack;
    if (w === "cast") return !!thing.cast;
    return thing.traits.has(w);
  });
}

/* ── the risks of one thing ────────────────────────────────────────── */

const PHYSICAL = new Set(["bludgeoning", "piercing", "slashing", "bleed"]);

/** "physical 5 (except silver)", and this is silver. */
function excepted(text, thing) {
  const m = /\bexcept ([^)]+)/i.exec(String(text ?? ""));
  return !!m && m[1].toLowerCase().split(/,|\bor\b|\band\b/).map((w) => w.trim()).some((w) => w && (thing.traits.has(w) || thing.material === w || (thing.types ?? []).includes(w)));
}

/** Everything that could go wrong with it: [{ kind, … }], what loses it first. */
export function risksOf(thing, now) {
  const out = [];
  const own = now.own ?? {}, target = thing.aims ? now.target : null;
  const foes = [...(now.foes ?? [])].sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));
  for (const foe of foes) {
    const first = foe.reactions.find((r) => answersTo(r, thing, foe, target));
    if (first) out.push({ kind: "reaction", id: foe.id, who: foe.name, img: foe.img, name: first.name });
  }
  if (own.grabbed && thing.traits.has("manipulate")) out.push({ kind: "flat", why: "grabbed", dc: 5 });
  if (own.stupefied && thing.cast) out.push({ kind: "flat", why: "stupefied", dc: 5 + own.stupefied });
  if (own.deafened && thing.traits.has("auditory")) out.push({ kind: "flat", why: "deafened", dc: 5 });
  if (target) {
    const worst = [...(target.checks ?? [])].sort((a, b) => b.dc - a.dc)[0];
    if (worst) out.push({ kind: "flat", why: worst.why, dc: worst.dc, who: target.name });
    /* a 10-foot reach counts two diagonals as 10 feet */
    const d = (!thing.range && thing.reach != null ? target.at?.(thing.reach) : null) ?? target.distance;
    if (d != null) {
      const most = thing.range ? thing.range.max ?? null : thing.reach ?? null;
      if (most != null && d > most) out.push({ kind: "reach", by: Math.ceil((d - most) / 5) * 5 });
      else if (thing.range?.increment && d > thing.range.increment) out.push({ kind: "range", penalty: 2 * (Math.ceil(d / thing.range.increment) - 1) });
    }
    const types = thing.types ?? [];
    const has = (word, type) => word === type || (word === "physical" && PHYSICAL.has(type)) || word === "all-damage";
    const immune = (target.immune ?? []).find((w) => (types.length && types.every((x) => has(w, x))) || (!types.length && thing.traits.has(w.replace(/-effects$/, ""))) || (types.length === 0 && w === "fear-effects" && thing.traits.has("fear")));
    if (immune) out.push({ kind: "defense", how: "immune", what: immune });
    else {
      const resist = (target.resist ?? []).find((r) => types.length && types.every((x) => has(r.type, x)) && !excepted(r.text, thing));
      if (resist) out.push({ kind: "defense", how: "resist", what: resist.text });
    }
  }
  return out;
}

/** More marks than these say no more at a glance. */
const MOST = 3;

/**
 * What is drawn of it: the foes who could react (nearest first), how likely a flat check loses it
 * in percent (0 for none), and one small sign for each other kind.
 */
export function partsOf(risks) {
  const reactions = risks.filter((r) => r.kind === "reaction");
  const pass = risks.filter((r) => r.kind === "flat").reduce((p, r) => p * (1 - fails(r.dc)), 1);
  const lost = Math.round((1 - pass) * 100);
  const signs = [...new Set(risks.filter((r) => r.kind !== "reaction" && r.kind !== "flat").map((r) => r.kind))];
  return { reactions, lost, signs: signs.slice(0, MOST - (reactions.length ? 1 : 0) - (lost ? 1 : 0)) };
}

/** In words, a line for each. */
export function wordsOf(risks, t) {
  const feet = (n) => t("GLRAIL.risk.feet", { n });
  const lines = risks.map((r) => ({
    kind: r.kind,
    ...(r.img ? { img: r.img } : {}),
    text: r.kind === "reaction" ? t("GLRAIL.risk.reaction", { who: r.who, name: r.name })
      : r.kind === "flat" ? t("GLRAIL.risk.flat", { why: t(`GLRAIL.risk.why.${r.why}`), dc: r.dc, n: Math.round(fails(r.dc) * 100) })
      : r.kind === "reach" ? t("GLRAIL.risk.reach", { n: feet(r.by) })
      : r.kind === "range" ? t("GLRAIL.risk.range", { n: r.penalty })
      : t(`GLRAIL.risk.${r.how}`, { what: r.what }),
  }));
  const flats = risks.filter((r) => r.kind === "flat");
  if (flats.length > 1) lines.push({ kind: "flat", text: t("GLRAIL.risk.all", { n: partsOf(risks).lost }) });
  return lines;
}
