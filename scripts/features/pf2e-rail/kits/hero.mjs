/**
 * PF2e HUD — class kits, the hero beat (draft, 2026-11-30).
 *
 * At rest a kit is the rail's own readout (RULES 10). The moment PF2e
 * answers a kit's big press, the answer is a HERO BEAT (RULES 11, design-system
 * ADR 0002: Persona 3 Reload's motion on Arknights: Endfield's structure): for
 * one short length the readout's own parts break out of the rail, scaled up,
 * and fold back into the slot they land as.
 *
 *   slash  a tone slab sheared on the 115° cut, wiped across behind the type
 *   slab   an ink slab on the cut, the answer's name in display type, a tag
 *          above it (what happened) and a hairline rule in the tone
 *   num    a large numeral stamped on the slab's cut end, a tone chip (the
 *          form's die, the ikon's place); it rolls up inside the slab
 *   burst  a small WebGL ring at the anchor (kits/burst.mjs), dying well
 *          inside the length; a CSS ring where there is no WebGL
 *
 * The beat is scaled to the moment (`HERO_KINDS`): the spark seating is the
 * smallest, the form merge is bigger, a transcendence is Reaper's biggest
 * (the widest slab, a full wipe, the shockwave).
 *
 * It plays only on the HUD's own screen, from the press that asked (the rail
 * never mounts on the stream login), and draws only what the press already
 * named: nothing here reads a world.
 *
 * Stated here once: when each step lands, as fractions of the kind's length
 * (a motion token, so the tier scales it). The stylesheet plays the steps
 * from `--gph-khero`; kits/act.mjs times the sound from it.
 *
 * Pure.
 */
import { escapeHTML } from "../../../core/util.mjs";

/**
 * The beat's steps, fractions of its length:
 *
 *   slash  the tone slab has wiped across
 *   stamp  the type slab has stamped on the cut (overshoot, then rest)
 *   fold   the hold ends: the parts start to fold back towards the anchor
 *   gone   nothing of the beat is left; the readout stands
 */
export const RHERO = Object.freeze({ slash: 0.18, stamp: 0.26, fold: 0.7, gone: 1 });

/** Each beat's size, scaled to the moment: its length (a motion token, all
 *  inside 400-900 ms), the type's scale over the rail's display size, and
 *  the burst it fires (`burst.mjs` BURSTS). */
export const HERO_KINDS = Object.freeze({
  spark: Object.freeze({ length: "--gl-d-reveal", fallback: 620, scale: 1.5, burst: "spark" }),
  form: Object.freeze({ length: "--gl-d-splash", fallback: 720, scale: 2, burst: "ring" }),
  transcend: Object.freeze({ length: "--gl-d-splash", fallback: 720, scale: 2.6, burst: "shock" }),
});

/**
 * What a beat says, from what the press named: `name` (the new form, the
 * ikon, the transcendence), `tag` (the eyebrow, already localised), `num`
 * (the numeral: a die such as "d12", or a place such as "2"), and `tone`.
 * Null when there is nothing to say.
 */
export function heroModel(kind, { name = "", tag = "", num = "", tone = "void" } = {}) {
  const k = HERO_KINDS[kind];
  const n = String(name ?? "").trim();
  if (!k || !n) return null;
  return { kind, name: n, tag: String(tag ?? ""), num: String(num ?? ""), tone: String(tone || "void"), burst: k.burst, scale: k.scale };
}

/** The beat's markup: one page layer the drive places at the anchor. */
export function heroMarkup(m) {
  if (!m) return "";
  const e = escapeHTML;
  return `<div class="gph-rhero" data-hero="${e(m.kind)}" data-tone="${e(m.tone)}" aria-hidden="true" style="--gph-hk:${m.scale}">`
    + `<i class="gph-rhslash"></i>`
    + `<i class="gph-rhring"></i>`
    + `<div class="gph-rhgrp"><div class="gph-rhslab"><span class="gph-rhtxt">`
    + (m.tag ? `<em class="gph-rhtag">${e(m.tag)}</em>` : "")
    + `<b class="gph-rhname">${e(m.name)}</b>`
    + `<i class="gph-rhrule"></i>`
    + `</span>`
    /* the numeral is stamped INSIDE the slab, on its cut end, so the beat
       never lays loose type over a panel it has nothing to do with */
    + (m.num ? `<span class="gph-rhnum">${e(m.num)}</span>` : "")
    + `</div></div></div>`;
}
