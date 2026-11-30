/**
 * PF2e HUD — class kits, rules text read off PF2e's own descriptions (draft,
 * 2026-11-30).
 *
 * The kits say what a part does on hover (RULES 12: a player can play the
 * whole character from the HUD), and the words come from the item itself, so
 * they cannot disagree with the sheet. A description is markup with PF2e's
 * inline syntax in it; Foundry's tooltip takes plain text only
 * (`data-tooltip-text`), so this turns one into the other:
 *
 *   @UUID[…]{Label}, @Check[…]{Label}, [[/r …]]{Label}   the label
 *   @Damage[(ceil(@actor.level/2))d8[healing]|…]           3d8 at level 5
 *   @UUID[…] with no label, @Embed[…], @Template[…]        nothing
 *
 * An ikon's feat carries its Usage, its Immanence and a pointer to its
 * Transcendence in separate paragraphs (`ikonText`); a transcendence action
 * carries a Requirements line and its Effect (`actionText`).
 *
 * Pure.
 */

const ENTITIES = { "&nbsp;": " ", "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": "\"", "&#39;": "'", "&rsquo;": "’", "&lsquo;": "‘", "&ldquo;": "“", "&rdquo;": "”", "&mdash;": "—", "&ndash;": "–" };

/* the end of a bracket opened at `i` (s[i] === "["), nesting counted */
function closeOf(s, i) {
  let d = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === "[") d++;
    else if (s[j] === "]" && --d === 0) return j;
  }
  return -1;
}

/* a formula with the actor's level read: ceil/floor of a level fraction, or
   the level itself, as a whole number; anything else is left as written */
function formula(f, level) {
  let s = String(f).replace(/\[[^\]]*\]/g, "").trim();
  if (level != null) {
    s = s.replace(/(ceil|floor)\(@actor\.level\s*\/\s*(\d+)\)/g, (_, fn, d) => String(Math[fn](level / +d)))
      .replace(/@actor\.level/g, String(level))
      .replace(/\((\d+)\)/g, "$1");
  }
  return s.replace(/@actor\./g, "");
}

/** A description as plain text: one line per paragraph, inline syntax read. */
export function plainText(html, { level = null } = {}) {
  let s = String(html ?? "");
  /* the inline syntax, bracket by bracket (a @Damage nests its types) */
  let out = "", i = 0;
  while (i < s.length) {
    const m = /@(UUID|Check|Damage|Template|Embed|Localize)\[|\[\[/.exec(s.slice(i));
    if (!m) { out += s.slice(i); break; }
    const at = i + m.index;
    out += s.slice(i, at);
    if (m[0] === "[[") {
      const end = s.indexOf("]]", at);
      if (end < 0) { out += s.slice(at); break; }
      const roll = s.slice(at + 2, end).replace(/^\/\w+\s*/, "").replace(/#.*$/, "").trim();
      i = end + 2;
      const lab = /^\{([^}]*)\}/.exec(s.slice(i));
      if (lab) { out += lab[1]; i += lab[0].length; } else out += formula(roll, level);
      continue;
    }
    const open = at + m[0].length - 1, end = closeOf(s, open);
    if (end < 0) { out += s.slice(at); break; }
    const inner = s.slice(open + 1, end);
    i = end + 1;
    const lab = /^\{([^}]*)\}/.exec(s.slice(i));
    if (lab) { out += lab[1]; i += lab[0].length; continue; }
    if (m[1] === "Damage") out += formula(inner.split("|")[0], level);
    else if (m[1] === "Check") out += inner.split("|")[0].replace(/^type:/, "");
  }
  s = out
    .replace(/<\s*(br|hr)\s*\/?>/gi, "\n")
    .replace(/<\/\s*(p|li|h\d|div)\s*>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&[#a-z0-9]+;/gi, (e) => ENTITIES[e] ?? " ");
  return s.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
}

/* the paragraph that starts with `label`, the label (and a dash after it) taken off */
const para = (lines, label) => {
  const re = new RegExp(`^${label}\\b\\s*[—–:-]?\\s*`, "i");
  const l = lines.find((x) => re.test(x));
  return l ? l.replace(re, "").trim() : "";
};

/** An ikon's words: what it is worn as (`usage`), its Immanence (`immanence`,
 *  with its traits in `traits` when it names some), and nothing of its
 *  Transcendence (that is the action's own, `actionText`). */
export function ikonText(feat, { level = null } = {}) {
  const lines = plainText(feat?.system?.description?.value, { level }).split("\n");
  let immanence = para(lines, "Immanence"), traits = "";
  const t = /^\(([^)]+)\)\s*/.exec(immanence);
  if (t) { traits = t[1]; immanence = immanence.slice(t[0].length); }
  return { usage: para(lines, "Usage"), immanence, traits };
}

/** A transcendence's (or any action's) words: its Requirements, and what it
 *  does, with a paragraph that is only a link to an effect left off. */
export function actionText(item, { level = null } = {}) {
  const html = String(item?.system?.description?.value ?? "");
  const lines = plainText(html, { level }).split("\n");
  const req = para(lines, "Requirements?");
  /* a paragraph that is one bare effect link ("Effect: One Moment till Glory") */
  const links = new Set([...html.matchAll(/<p>\s*@UUID\[[^\]]*\]\{([^}]*)\}\s*<\/p>/g)].map((m) => m[1].trim()));
  const body = lines.filter((l) => !/^(Requirements?|Frequency|Trigger)\b/i.test(l) && !links.has(l)).map((l) => l.replace(/^Effect\s*/i, "")).join(" ");
  return { req, text: body.trim() };
}

/** The first sentences of `text`, up to `max` characters, cut on a sentence
 *  (or a word, with an ellipsis, when one sentence is already too long). */
export function firstWords(text, max = 140) {
  const s = String(text ?? "").trim();
  if (s.length <= max) return s;
  const parts = s.match(/[^.!?]+[.!?]+(\s|$)/g) ?? [];
  let out = "";
  for (const p of parts) { if ((out + p).trim().length > max) break; out += p; }
  if (out.trim()) return out.trim();
  return `${s.slice(0, max).replace(/\s+\S*$/, "")}…`;
}

/** The rule in a paragraph before its colour: the sentences that carry a
 *  number or a game term, in their order, up to `max` characters; the
 *  first sentences when none does. What a card prints. */
const RULE = /\d|\b(bonus|penalty|damage|Hit Points|saving throw|resistance|weakness|Strike|regain|action|aura|emanation|condition|feat)\b/i;
export function ruleWords(text, max = 140) {
  const s = String(text ?? "").trim();
  const parts = (s.match(/[^.!?]+[.!?]+(\s|$)/g) ?? [s]).map((x) => x.trim());
  const rules = parts.filter((x) => RULE.test(x));
  if (!rules.length) return firstWords(s, max);
  let out = "";
  for (const p of rules) { if (out && (`${out} ${p}`).length > max) break; out = out ? `${out} ${p}` : p; }
  return out.length > max ? firstWords(out, max) : out;
}

/** A PF2e trait slug in words: `versatile-p` is "versatile P", `deadly-d10`
 *  "deadly d10". */
export const traitWord = (slug) => String(slug ?? "").replace(/-(d\d+|[a-z])$/, (_, x) => ` ${x.length === 1 ? x.toUpperCase() : x}`).replace(/-/g, " ");
