/**
 * PF2e HUD — the Treat Wounds window, opened in place of PF2e's own prompt.
 *
 * Every Treat Wounds (the sheet's skill action, an inline `[[/act
 * treat-wounds]]`, Battle Medicine's card, a macro, the HUD) runs through
 * PF2e's `TreatWoundsActionVariant#use`, and the one seam on it
 * (core/pf2e-treat-seam.mjs) asks this window for the answer PF2e's prompt
 * would give: `{ skill, rank, modifier, feats }`. PF2e takes it as its own
 * `selection`, so the check is still PF2e's (its Statistic, its modifiers,
 * Risky Surgery and Mortal Healing as PF2e applies them) and so is the
 * healing card with its Apply buttons. Closing the window is cancelling:
 * nothing is rolled, as with PF2e's. The patients it lists (the ones a road
 * named, else the user's targets) are the ones it treats: rolling hands them
 * to the seam, so their immunity is written whichever road opened it.
 *
 * Installed with the HUD (`installTreatDialog`, from the feature's onReady):
 * while the HUD is off, PF2e's prompt opens as it always did (relabelled by
 * Trueworld while that runs). Breath and Blood, while it redirects PF2e's
 * medicine, opens its own window before PF2e is reached, so this never shows.
 * Markup and model: treat-view.mjs (pure).
 */

import { SUITE_ID, warn } from "../../core/const.mjs";
import { Suite } from "../../core/registry.mjs";
import * as M from "../../core/pf2e-medicine.mjs";
import { setTreatPrompt } from "../../core/pf2e-treat-seam.mjs";
import { actionMod, patientFace } from "./medicine.mjs";
import { treatHTML, treatModel, treatPatient } from "./treat-view.mjs";

const t = (k, d) => (d ? game.i18n.format(k, d) : game.i18n.localize(k));
const list = (v) => (Array.isArray(v) ? v : v ? Array.from(v) : []);

/* Trueworld's numbers, read as the HUD reads them: its module is loaded only
   while it is enabled, and its rows are used only once it runs (`live`). */
let twLoad = null;
async function trueworld() {
  try { if (!Suite.enabled("trueworld")) return null; } catch { return null; }
  twLoad ??= import("../trueworld/vitality.mjs").catch((e) => { warn("PF2e HUD: Trueworld's Treat Wounds could not be read", e); return null; });
  const tw = await twLoad;
  return tw?.live?.() ? tw : null;
}

/** The rows a healer holds at a rank: Trueworld's while it runs, else PF2e's. */
function rowsAtFor(actor, tw) {
  const base = { medic: M.hasFeat(actor, "medic-dedication"), magicHands: M.hasFeat(actor, "magic-hands"), level: Math.max(0, Math.trunc(Number(actor?.level) || 0)) };
  return (rank) => (tw && typeof tw.treatWoundsFor === "function" ? tw.treatWoundsFor(actor, rank) : M.pf2eTreatRows({ ...base, rank }));
}

let open = null;

/**
 * Ask for a Treat Wounds through the window. Resolves to PF2e's `selection`,
 * or null when it was closed. `ctx` is the seam's: `{ actor, kind, medicine }`.
 */
export async function openTreatDialog(ctx) {
  const actor = ctx?.actor;
  if (!actor) return undefined;
  const tw = await trueworld();
  const kind = ctx.kind === "battle" ? "battle" : "treat";
  const rowsAt = rowsAtFor(actor, tw);
  const named = list(ctx.medicine?.patients).filter(Boolean);
  /* one patient for Battle Medicine, the healer's cap for Treat Wounds (Ward Medic) */
  const aimed = named.length ? named : [...(game.user?.targets ?? [])].map((tk) => tk.actor).filter(Boolean).slice(0, kind === "battle" ? 1 : M.treatCap(actor));
  const patients = aimed.map((p) => treatPatient(p, actor, { kind, suite: SUITE_ID, face: patientFace }));
  /* Trueworld's table heals only under its PC rules (treatWoundsAt answers null without them) */
  const pc = !!tw?.treatWoundsAt?.(1);
  const note = tw ? t(pc ? (kind === "battle" ? "GLTW.treat.noteBattle" : "GLTW.treat.note") : "GLTW.treat.noteDcOnly") : null;
  const state = { skill: null, rank: null, modifier: 0, feats: null };
  const mods = new Map();
  const modOf = (skill) => { if (!mods.has(skill)) mods.set(skill, actionMod(actor, skill, { battle: kind === "battle" })); return mods.get(skill); };
  const model = () => treatModel({ actor, kind, rowsAt, patients, state, note, modOf });
  if (!model()) return undefined; /* no skill to Treat Wounds with: PF2e says why */

  open?.close(null);
  return new Promise((resolve) => {
    const root = document.createElement("div");
    root.className = "gph-trw";
    root.dataset.kind = kind;
    let done = false;
    const close = (value) => {
      if (done) return;
      done = true;
      window.removeEventListener("keydown", onKey, true);
      root.classList.add("is-leaving");
      setTimeout(() => root.remove(), 160);
      if (open?.root === root) open = null;
      resolve(value);
    };
    const draw = () => {
      const m = model();
      root.innerHTML = treatHTML(m, t);
      return m;
    };
    const roll = () => {
      const m = model();
      /* the patients the window showed are the ones it treats: the seam's
         listener writes their immunity, as it does for a HUD press */
      if (m?.blocked) { ui.notifications?.warn?.(t("GLRAIL.medic.immune", { name: patients[0]?.name ?? "", healer: actor.name })); return; }
      if (m && !named.length && aimed.length) ctx.medicine = { ...(ctx.medicine ?? {}), patients: aimed, ...(kind === "battle" && patients[0]?.state === "bypass" ? { bypass: true } : {}) };
      close(m ? m.selection : null);
    };
    const onKey = (e) => {
      if (done) return;
      const tag = e.target?.tagName;
      if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); return close(null); }
      if (e.key === "Enter" && tag !== "BUTTON") { e.preventDefault(); e.stopImmediatePropagation(); return roll(); }
      if (/^[1-4]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey && tag !== "INPUT") {
        const m = model();
        if (m?.rows.some((r) => r.rank === +e.key)) { e.preventDefault(); e.stopImmediatePropagation(); state.rank = +e.key; draw(); root.querySelector(`[data-twd-rank="${e.key}"]`)?.focus(); }
      }
    };
    root.addEventListener("click", (e) => {
      const b = e.target.closest?.("[data-twd-cancel], [data-twd-roll], [data-twd-rank], [data-twd-skill], [data-twd-mod], [data-twd-feat]");
      if (!b || done) return;
      const d = b.dataset;
      if ("twdCancel" in d) return close(null);
      if ("twdRoll" in d) return roll();
      if (d.twdRank) state.rank = +d.twdRank;
      if (d.twdSkill) { state.skill = d.twdSkill; state.rank = null; }
      if (d.twdMod) state.modifier = Math.max(-20, Math.min(20, (state.modifier ?? 0) + +d.twdMod));
      if (d.twdFeat) { const m = model(); state.feats = { ...m.selection.feats, [d.twdFeat]: !m.selection.feats[d.twdFeat] }; }
      const key = Object.keys(d).find((k) => k.startsWith("twd"));
      draw();
      root.querySelector(`[data-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}="${d[key]}"]`)?.focus();
    });
    /* on the window, ahead of every document listener (the HUD eats Escape for its drawers) */
    window.addEventListener("keydown", onKey, true);
    draw();
    document.body.append(root);
    requestAnimationFrame(() => root.classList.add("is-in"));
    root.querySelector(".gph-trw-roll")?.focus();
    open = { root, close };
  });
}

let installed = false;
/** Put the window in front of every Treat Wounds. Called from the HUD's onReady. */
export function installTreatDialog() {
  if (installed) return;
  installed = true;
  setTreatPrompt((ctx) => openTreatDialog(ctx).catch((e) => { warn("PF2e HUD | the Treat Wounds window failed; PF2e's prompt opens instead", e); return undefined; }));
}
