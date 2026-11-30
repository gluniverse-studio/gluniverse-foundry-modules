/**
 * Chat Cards — weakness, resistance and immunity on a Target Row. Pure: no `game`, no DOM.
 *
 * After Apply, the row says what the creature really took and why. Every number is PF2e's:
 *   - what made it through is the `damageTaken` PF2e passes to its own actor update (after IWR,
 *     hardness, a shield block and temporary Hit Points; never capped at the HP the creature had),
 *     caught on the applying client and stored on our tag (`cc.appliedFrom.taken`);
 *   - why is the list PF2e's `applyIWR` returned, which PF2e writes into its applied-damage message
 *     as `<span class="iwr" data-applications="…" data-visibility="all|gm">` and nowhere else;
 *   - the visibility is PF2e's: `all` when the creature has a player owner, `gm` otherwise.
 * Nothing here works out an adjustment: a lookalike of `applyIWR` would drift from PF2e's own.
 *
 * Before Apply, the GM gets a hint only: which of the creature's weaknesses, resistances and
 * immunities PF2e's own `test()` says match this damage. Which one wins and by how much is PF2e's to
 * work out when Apply is pressed, so a hint carries no number.
 */

/**
 * The categories PF2e's `applyIWR` writes, and the tone each wears: an immunity (or a type that
 * does not affect the creature) is steel, whatever it took off; a weakness adds, the rest take off.
 */
export const IWR_CATEGORIES = Object.freeze({
  unaffected: "none",
  immunity: "none",
  weakness: "up",
  resistance: "down",
  reduction: "down"
});

const ENTITIES = { quot: '"', amp: "&", lt: "<", gt: ">", apos: "'", nbsp: " " };

/** HTML attribute text back to its characters (Handlebars escapes `" & < > ' = \``). */
export function decodeAttr(text) {
  return String(text ?? "").replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** One application as PF2e wrote it, or null when it is not one (the same test PF2e's listener makes). */
function applicationOf(a) {
  if (!a || typeof a !== "object" || typeof a.category !== "string" || typeof a.type !== "string" || typeof a.adjustment !== "number") return null;
  if (!Number.isFinite(a.adjustment)) return null;
  return {
    category: a.category,
    type: a.type,
    adjustment: a.adjustment,
    ignored: !!a.ignored,
    redirect: typeof a.redirect === "string" ? a.redirect : null
  };
}

/**
 * What PF2e's applied-damage message says, from its stored content and flags:
 * `{ applications, visibility, canUndo, shield }`. An unreadable list reads as none.
 */
export function readAppliedMessage(message) {
  const content = String(message?.content ?? "");
  const span = /<span\b[^>]*\bclass="[^"]*\biwr\b[^"]*"[^>]*>/i.exec(content)?.[0] ?? "";
  const attr = (name) => {
    const m = new RegExp(`\\b${name}="([^"]*)"`, "i").exec(span);
    return m ? decodeAttr(m[1]) : null;
  };
  let applications = [];
  const raw = attr("data-applications");
  if (raw) {
    try {
      const list = JSON.parse(raw);
      if (Array.isArray(list)) applications = list.map(applicationOf).filter(Boolean);
    } catch { applications = []; }
  }
  const vis = attr("data-visibility");
  const applied = message?.flags?.pf2e?.appliedDamage ?? null;
  return {
    applications,
    visibility: vis === "all" ? "all" : vis ? "gm" : null,
    canUndo: !!applied && !applied.isReverted,
    shield: !!applied?.shield
  };
}

/**
 * What a row shows once applied: `{ offered, taken, tone, reasons }`.
 *   offered   what the row promised (our amount, before PF2e's IWR)
 *   taken     what got through: PF2e's own `damageTaken` when the tag carries it; otherwise the
 *             offer moved by PF2e's adjustments (a tag written before this existed)
 *   tone      "up" | "down" | "none" (nothing got through) | null (it took what it was offered)
 *   reasons   PF2e's applications, plus a shield block, plus anything else PF2e took off
 *             (a damage-received modifier) as one "other" line, so the reasons add up
 * Healing: `taken` is what was healed (positive) and nothing else is said.
 */
export function appliedView({ offered = null, taken = null, applications = [], shield = false, healing = false } = {}) {
  const offer = Number.isFinite(offered) ? offered : null;
  if (healing) {
    const healed = Number.isFinite(taken) ? Math.abs(taken) : offer;
    return { offered: offer, taken: healed, tone: null, reasons: [] };
  }
  const reasons = applications.map((a) => ({ ...a }));
  const adjust = reasons.reduce((sum, a) => sum + a.adjustment, 0);
  // PF2e floors the IWR result at 0 before hardness: an immune creature's hardness takes nothing more
  const iwr = reasons.filter((a) => a.category !== "reduction").reduce((sum, a) => sum + a.adjustment, 0);
  const reduction = adjust - iwr;
  const expected = offer == null ? null : Math.max(0, Math.max(0, offer + iwr) + reduction);
  const got = Number.isFinite(taken) ? taken : expected;
  if (offer != null && Number.isFinite(got) && expected != null && got !== expected) {
    const gap = got - expected;
    if (shield && gap < 0) reasons.push({ category: "shield", type: "", adjustment: gap, ignored: false, redirect: null });
    else reasons.push({ category: "other", type: "", adjustment: gap, ignored: false, redirect: null });
  }
  let tone = null;
  if (offer != null && Number.isFinite(got)) {
    if (got <= 0 && offer > 0) tone = "none";
    else if (got > offer) tone = "up";
    else if (got < offer) tone = "down";
  }
  return { offered: offer, taken: Number.isFinite(got) ? got : null, tone, reasons };
}

/** The direction one reason moves the damage. */
export function reasonTone(r) {
  if (r.ignored) return "none";
  if (r.category === "unaffected") return "none";
  if (r.category === "other" || r.category === "shield") return r.adjustment > 0 ? "up" : "down";
  return IWR_CATEGORIES[r.category] ?? (r.adjustment > 0 ? "up" : "down");
}

/**
 * The pre-apply hint: which of a creature's defences PF2e's own predicates match on this damage.
 *
 * `instances` are the damage roll's instances: `{ type, description }`, `description` being PF2e's
 * `formalDescription` (the roll options the instance answers to). `options` are the message's roll
 * options. `defences` holds the creature's own `{ immunities, weaknesses, resistances }` (PF2e's
 * IWR objects: `type`, `label`, `test(options)`), and `affected(type)` is `actor.isAffectedBy`.
 * PF2e calls the same `test()` inside `applyIWR`; the hint calls nothing else.
 *
 * Answers `{ kind, items: [{ category, type, label }] }` with `kind` "none" (immune to all of it),
 * "up", "down" or "mixed", or null when nothing matches. Immunity to critical hits counts only on a
 * critical, and precision only on damage that has a precision part, as in `applyIWR`.
 */
export function iwrHint({ instances = [], options = [], defences = {}, affected = null, critical = false } = {}) {
  const items = [];
  const seen = new Set();
  const add = (category, entry) => {
    const type = String(entry?.type ?? "");
    const key = `${category}:${type}`;
    if (seen.has(key)) return;
    seen.add(key);
    // a hint carries no number: PF2e's label without the value
    items.push({ category, type, label: String(entry?.applicationLabel ?? entry?.typeLabel ?? entry?.label ?? type) });
  };
  const safe = (entry, opts) => { try { return !!entry?.test?.(opts); } catch { return false; } };
  let immuneAll = instances.length > 0;
  for (const inst of instances) {
    const opts = [...(inst.description ?? []), ...options];
    if (affected && affected(inst.type) === false) { add("unaffected", { type: inst.type, label: inst.type }); continue; }
    const precision = opts.includes("damage:component:precision");
    const immune = (defences.immunities ?? []).filter((e) => {
      if (e?.type === "critical-hits") return critical && safe(e, opts);
      if (e?.type === "precision") return precision && safe(e, opts);
      return safe(e, opts);
    });
    for (const e of immune) add("immunity", e);
    if (!immune.some((e) => e.type !== "critical-hits" && e.type !== "precision")) immuneAll = false;
    for (const e of defences.weaknesses ?? []) {
      if (e?.type === "precision" && !precision) continue;
      if (safe(e, opts)) add("weakness", e);
    }
    for (const e of defences.resistances ?? []) {
      if (e?.type === "critical-hits" && !critical) continue;
      if (e?.type === "precision" && !precision) continue;
      if (safe(e, opts)) add("resistance", e);
    }
  }
  if (!items.length) return null;
  const up = items.some((i) => i.category === "weakness");
  const down = items.some((i) => i.category !== "weakness");
  const kind = immuneAll ? "none" : up && down ? "mixed" : up ? "up" : "down";
  return { kind, items };
}

/**
 * Whether this viewer may read why a creature took what it took: the truth always; anyone when
 * PF2e shows it to all (a creature with a player owner); a player whose party has learned the
 * creature's Defense section in the Creaturedex.
 */
export const reasonsShown = ({ truth = false, visibility = null, dexDefense = false } = {}) =>
  !!truth || visibility === "all" || !!dexDefense;
