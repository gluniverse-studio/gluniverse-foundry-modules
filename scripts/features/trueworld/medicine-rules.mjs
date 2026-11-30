/**
 * Trueworld PF2e v2.0 — Treat Wounds and Battle Medicine as Trueworld numbers them (pure).
 *
 * The Player's Guide (Healing Spells, Potions & Medicine) gives one table:
 * Treat Wounds (DC 14/18/22/26): 2d6 / 2d6+6 / 3d6+12 / 4d6+20, a critical
 * success doubling the dice only. Legendary here is 4d6+26, not the printed
 * +20, by the owner's ruling: at DC 26 the printed number healed no more on
 * average than Master at DC 22, so Legendary only added variance. The book
 * says nothing of Medic Dedication's "5 HP at DC 20, 10 HP at DC 30, or 15 HP
 * at DC 40", so this module carries the bonus the way the table carries
 * PF2e's own: at each rank Trueworld's added Hit Points are a fixed share of
 * PF2e's (+6 of +10, +12 of +30, +26 of +50), and the Medic bonus takes that
 * same share (+3 / +4 / +8; the +8 follows the +26 ruling), rounded
 * half up as the rulebook rounds (`rhu`). That is a judgement call, made
 * here once; `pc-automation.mjs` (the healing roll) and Breath and Blood
 * (its own window, under Trueworld's PC rules) both read it.
 *
 * Also here: PF2e's Treat Wounds dialog relabelled at render time. PF2e
 * prints "Expert DC 20, +10 Healing"; while Trueworld is live the check is
 * rolled at its DC (checks.mjs `applyWorldLadderDCs`) and healed on its table
 * (pc-automation.mjs), so the options say those numbers. Only the labels
 * change: every option keeps its value, so the dialog submits what it always
 * did and the DC mapping downstream still applies. Ranks above the
 * healer's proficiency in the chosen skill are hidden (PF2e lists all four and
 * quietly rolls the highest one held).
 *
 * The plan is pure (`treatPromptPlan`); `applyTreatPrompt` writes it into a
 * dialog's element (DOM only, no game); the render hook that calls them is
 * medicine.mjs `installTreatPrompt`, installed from the feature's `onReady`.
 * Breath and Blood's rules read this file, so it imports only pure modules.
 */

import { RANKS, hasFeat, medicineRank, pf2eTreatRows } from "../../core/pf2e-medicine.mjs";
import { lvt, rhu, TREAT_WOUNDS_TABLE } from "./rules.mjs";
import { TREAT_WOUNDS_VANILLA_BONUS, treatWoundsFormula } from "./pc-rules.mjs";

/** PF2e's printed Medic Dedication bonus at a rank key. */
const PF2E_MEDIC = Object.freeze({ trained: 0, expert: 5, master: 10, legendary: 15 });
const flatOf = (key) => Number(/\+(\d+)$/.exec(TREAT_WOUNDS_TABLE[key]?.formula ?? "")?.[1] ?? 0);

/** Medic Dedication's bonus on Trueworld's table at a rank key (or rank 1-4): 0 / 3 / 4 / 8. */
export function twMedicBonus(rank) {
  const key = typeof rank === "number" ? RANKS[rank] : rank;
  const pf2e = PF2E_MEDIC[key] ?? 0, add = TREAT_WOUNDS_VANILLA_BONUS[key] ?? 0;
  return pf2e && add ? rhu((pf2e * flatOf(key)) / add) : 0;
}

/**
 * Trueworld's Treat Wounds rows, one per rank the healer holds (1 to `rank`):
 * `{ rank, key, dc, formula, critical }`, with Medic Dedication's bonus (on
 * Trueworld's share) and Magic Hands' Level Bonus added to the flat part.
 */
export function twTreatRows({ rank = 1, medic = false, magicHands = false, level = 0 } = {}) {
  const top = Math.max(0, Math.min(4, Math.trunc(Number(rank) || 0)));
  return Array.from({ length: top }, (_, i) => {
    const r = i + 1, key = RANKS[r];
    const extra = (medic ? twMedicBonus(key) : 0) + (magicHands ? lvt(level) : 0);
    return { rank: r, key, dc: TREAT_WOUNDS_TABLE[key].dc, formula: treatWoundsFormula(key, { extra }), critical: treatWoundsFormula(key, { critical: true, extra }) };
  });
}

/** What a healer brings to the table's rows. */
export const healerTreat = (actor, rank = medicineRank(actor)) => ({
  rank, medic: hasFeat(actor, "medic-dedication"), magicHands: hasFeat(actor, "magic-hands"), level: Math.max(0, Math.trunc(Number(actor?.level ?? actor?.system?.details?.level?.value) || 0)),
});

/**
 * The relabelled options of PF2e's Treat Wounds dialog: one per PF2e rank key
 * (`trained` … `legendary`, the select's values), each `{ value, label,
 * hidden }`. `rank` is the healer's proficiency in the chosen skill; `heal`
 * false when Trueworld's PC rules are off (its DCs still apply, PF2e heals).
 */
export function treatPromptPlan({ rank = 1, medic = false, magicHands = false, level = 0, heal = true, battle = false, t = (k, d) => `${k}${d ? JSON.stringify(d) : ""}` } = {}) {
  const tw = twTreatRows({ rank: 4, medic, magicHands, level });
  const pf = pf2eTreatRows({ rank: 4, medic, magicHands, level });
  const options = RANKS.slice(1).map((value, i) => {
    const r = tw[i], dc = r.dc;
    const label = heal
      ? t("GLTW.treat.option", { rank: t(`GLTW.treat.rank.${value}`), dc, formula: r.formula, critical: r.critical })
      : t("GLTW.treat.optionPf2e", { rank: t(`GLTW.treat.rank.${value}`), dc, formula: pf[i].formula });
    return { value, label, hidden: i + 1 > Math.max(1, rank) };
  });
  return { options, note: t(heal ? (battle ? "GLTW.treat.noteBattle" : "GLTW.treat.note") : "GLTW.treat.noteDcOnly"), title: battle ? t("GLTW.treat.battleTitle") : null };
}

/**
 * Write a plan into PF2e's dialog element: the rank select's labels and the
 * hidden ranks (a hidden option is also disabled, so the keyboard cannot pick
 * it), plus one note under it. Values are never touched. Pure DOM, no game.
 */
export function applyTreatPrompt(root, plan) {
  const select = root?.querySelector?.('select[name="rank"]');
  if (!select) return false;
  const byValue = new Map(plan.options.map((o) => [o.value, o]));
  let firstVisible = null;
  for (const opt of Array.from(select.options ?? select.querySelectorAll("option"))) {
    const p = byValue.get(opt.value);
    if (!p) continue;
    opt.textContent = p.label;
    opt.hidden = !!p.hidden;
    opt.disabled = !!p.hidden;
    if (!p.hidden && firstVisible == null) firstVisible = opt.value;
  }
  const chosen = Array.from(select.options ?? []).find((o) => o.value === select.value);
  if (chosen?.hidden && firstVisible != null) select.value = firstVisible;
  const group = select.closest?.(".form-group") ?? select.parentElement;
  let note = root.querySelector?.(".gltw-treat-note");
  if (!note && group && root.ownerDocument) {
    note = root.ownerDocument.createElement("p");
    note.className = "hint gltw-treat-note";
    group.after?.(note);
  }
  if (note) note.textContent = plan.note;
  return true;
}

