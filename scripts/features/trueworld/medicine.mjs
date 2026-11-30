/**
 * Trueworld PF2e v2.0 — PF2e's Treat Wounds dialog, relabelled at render time
 * to the DCs and healing Trueworld rolls (the numbers: medicine-rules.mjs).
 * Installed from the feature's `onReady`; nothing at import.
 */

import { warn } from "../../core/const.mjs";
import { currentTreatWounds, installTreatSeam } from "../../core/pf2e-treat-seam.mjs";
import { applyTreatPrompt, healerTreat, treatPromptPlan } from "./medicine-rules.mjs";

/** The healer's proficiency in the skill the dialog has chosen (Medicine unless Natural Medicine & co. picked another). */
const skillRank = (actor, skill) => Math.trunc(Number(actor?.skills?.[skill || "medicine"]?.rank ?? actor?.system?.skills?.[skill || "medicine"]?.rank) || 0);

/**
 * Install the relabel on PF2e's Treat Wounds dialog. `live()` is Trueworld on;
 * `heals()` its PC rules on. Called from the feature's onReady.
 */
export function installTreatPrompt({ live, heals, t }) {
  installTreatSeam();
  Hooks.on("renderDialogV2", (app, element) => {
    try {
      if (!live()) return;
      const ctx = currentTreatWounds();
      if (!ctx?.actor || !String(app?.id ?? "").startsWith("treat-wounds")) return;
      const root = element instanceof HTMLElement ? element : app.element;
      const draw = () => {
        const skill = root.querySelector('select[name="skill"]')?.value ?? "medicine";
        const base = healerTreat(ctx.actor, skillRank(ctx.actor, skill));
        const plan = treatPromptPlan({ ...base, heal: heals(), battle: ctx.kind === "battle", t });
        applyTreatPrompt(root, plan);
        if (plan.title) { const h = root.querySelector(".window-title"); if (h) h.textContent = plan.title; }
      };
      draw();
      root.querySelector('select[name="skill"]')?.addEventListener("change", draw);
    } catch (error) {
      warn("trueworld | Treat Wounds dialog relabel failed", error);
    }
  });
}
