/**
 * PF2e HUD — class kits, Reaper's card (draft rework, 2026-11-30).
 *
 * The answer to a move of the spark, or to a transcendence, is not a poster
 * (RULES 12: no big shouty slabs stamping words). It is a card in the
 * suite's card language (Critical's cut-in, the initiative rail's slabs, the
 * Chat Cards plate): a slim ink slab that slides up out of the gauge on the
 * 115° cut, the ikon's art bled into its cut end, and what the ikon now does
 * in the rail's own type at the rail's own sizes, then slides back down into
 * the gauge. It informs; the instrument and its light are the spectacle.
 *
 *   immanence   the spark seated: IMMANENCE, the ikon, what it grants
 *   transcend   a transcendence: TRANSCENDENCE, its name and cost, what it
 *               did, and that the spark is loose (its next move is free)
 *
 * It plays only on the HUD's own screen, from the press that asked (the
 * rail never mounts on the stream login), and draws only what the press
 * already named: nothing here reads a world.
 *
 * It never lies over the party's seats or the turn bar (drive.mjs kitCard
 * places it clear of both), and it is gone in under two seconds.
 *
 * Stated here once: when each step lands, as fractions of the card's
 * length (`span` times a motion token, so the tier scales it). The
 * stylesheet plays the steps from `--gph-kcard`.
 *
 * Pure.
 */
import { escapeHTML } from "../../../core/util.mjs";
import { ruleWords } from "./text.mjs";

/**
 * The card's steps, fractions of its length:
 *
 *   rise   it has slid up out of the gauge (its cut end first)
 *   words  its lines have landed, one after another
 *   sink   it starts back down into the gauge
 *   gone   nothing of it is left
 */
export const CARD = Object.freeze({ length: "--gl-d-cinematic", fallback: 1200, span: 1.6, rise: 0.09, words: 0.16, sink: 0.84, gone: 1 });

/** Each card's kind: how wide it is (CSS px) and how many characters of
 *  rules text it carries (cut on a sentence; the hover has the rest). */
export const CARD_KINDS = Object.freeze({
  immanence: Object.freeze({ width: 340, words: 150 }),
  transcend: Object.freeze({ width: 380, words: 150 }),
});

/**
 * What a card says, from what the press named: `name`, `tag` (the eyebrow,
 * already localised), `img` (the ikon's art), `text` (its rules), `foot`
 * (one line under it, in the tone), `cost` (the action's glyph markup,
 * already built), `tone`. Null when there is nothing to say.
 */
export function cardModel(kind, { name = "", tag = "", img = null, text = "", foot = "", cost = "", tone = "void" } = {}) {
  const k = CARD_KINDS[kind];
  const n = String(name ?? "").trim();
  if (!k || !n) return null;
  return { kind, name: n, tag: String(tag ?? ""), img: img ? String(img) : null, text: ruleWords(text, k.words), foot: String(foot ?? ""), cost: String(cost ?? ""), tone: String(tone || "void"), width: k.width };
}

/** The card's markup: one page layer the drive places over the gauge. `cost`
 *  is the one field that is markup (PF2e's action glyph, built by icons.mjs). */
export function cardMarkup(m) {
  if (!m) return "";
  const e = escapeHTML;
  return `<div class="gph-rcard" data-card="${e(m.kind)}" data-tone="${e(m.tone)}" aria-hidden="true" style="--gph-cw:${m.width}px">`
    + `<div class="gph-rcbody">`
    + `<span class="gph-rcart">${m.img ? `<img src="${e(m.img)}" alt="">` : ""}<i class="gph-rcsheen"></i></span>`
    + `<span class="gph-rcwords">`
    + `<em class="gph-rctag" style="--k:0">${e(m.tag)}</em>`
    + `<b class="gph-rcname" style="--k:1">${e(m.name)}${m.cost ? `<span class="gph-rccost">${m.cost}</span>` : ""}</b>`
    + (m.text ? `<span class="gph-rctext" style="--k:2">${e(m.text)}</span>` : "")
    + (m.foot ? `<span class="gph-rcfoot" style="--k:3"><i></i>${e(m.foot)}</span>` : "")
    + `</span></div><i class="gph-rcrule"></i></div>`;
}
