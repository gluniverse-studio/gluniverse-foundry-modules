/**
 * PF2e HUD — the Treat Wounds window: its model and its markup (pure).
 *
 * PF2e asks for a Treat Wounds in a classic dialog: a skill select, a DC
 * select listing all four ranks whatever the healer holds, a number field and
 * two checkboxes. This window asks the same questions in the HUD's own skin
 * (ADR 0013), with the answers in front of the player: one card per DC the
 * healer can attempt, each saying the DC, the healing (a critical's too) and
 * the chance to meet it, the patients and where they stand, and one press
 * that names what it rolls. Its answer is PF2e's own `selection`
 * (`{ skill, rank, modifier, feats }`), which `TreatWoundsActionVariant#use`
 * takes instead of opening its prompt: PF2e still rolls the check through the
 * Statistic, posts the healing with its Apply buttons and runs every feat it
 * knows. The glue that opens it is treat-dialog.mjs.
 *
 * The numbers are PF2e's own rows (core/pf2e-medicine.mjs), or, while
 * Flatfinder decides the healing (`flatfinder`), its competence table: no DC
 * and no DC modifier, the healer's Base Healing for the skill chosen, every
 * band with its chance at the modifier (Mortal Healing's +4 counted when it is
 * on), Risky Surgery's table when that switch is on, and a press that rolls
 * the check (flatfinder/healing.mjs). Battle Medicine under Flatfinder is
 * Medicine with no switches: v2.2 words both feats for Treat Wounds.
 */

import { escapeHTML as esc } from "../../core/util.mjs";
import * as M from "../../core/pf2e-medicine.mjs";
import { healingTable } from "../flatfinder/healing.mjs";
import { ffEffect, ffRange } from "./medic.mjs";
import { ICON } from "./icons.mjs";

/** The skills PF2e lets a healer Treat Wounds with, and the feat that opens each (PF2e's `promptForTreatWounds`). */
export const TREAT_SKILLS = Object.freeze([
  { skill: "medicine", feat: null },
  { skill: "nature", feat: "natural-medicine" },
  { skill: "crafting", feat: "chirurgeon" },
  { skill: "occultism", feat: "three-pecks-of-dew" },
]);
/** The feats PF2e's prompt offers as switches, and whether each starts on. */
const TREAT_FEATS = Object.freeze([
  { slug: "risky-surgery", on: (actor) => !!actor?.getRollOptions?.(["medicine"])?.includes?.("risky-surgery") },
  { slug: "mortal-healing", on: () => true },
]);

const int = (v, d = 0) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) ? n : d; };
const sign = (n) => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);
const pct = (c) => `${Math.round((c ?? 0) * 100)}%`;
const statOf = (actor, skill) => actor?.skills?.[skill] ?? null;

/** The skills this healer may use: proficient in it, and holding the feat that opens it.
 *  `modOf(skill)`: the modifier PF2e rolls the action with (the glue's actionMod), else the skill's own. */
export function treatSkills(actor, modOf = null) {
  return TREAT_SKILLS.filter((s) => !s.feat || M.hasFeat(actor, s.feat)).map((s) => {
    const st = statOf(actor, s.skill);
    return { skill: s.skill, label: st?.label ?? s.skill, rank: int(st?.rank), mod: int(modOf?.(s.skill) ?? st?.mod ?? st?.totalModifier) };
  }).filter((s) => s.rank >= 1);
}

/**
 * What the window draws, from the healer, the rows a rank holds and the
 * choices made so far (`state`: `{ skill, rank, modifier, feats }`).
 *   rowsAt(rank)  the rows (`[{ rank, key, dc, formula, critical }]`) for a
 *                 healer at that proficiency in the chosen skill.
 * Null when the healer has no skill to Treat Wounds with.
 */
export function treatModel({ actor, kind = "treat", rowsAt, patients = [], state = {}, note = null, modOf = null, flatfinder = false } = {}) {
  const skills = treatSkills(actor, modOf).filter((s) => !(flatfinder && kind === "battle") || s.skill === "medicine");
  if (!skills.length) return null;
  const sk = skills.find((s) => s.skill === state.skill) ?? skills.find((s) => s.skill === "medicine") ?? skills[0];
  if (flatfinder) return ffModel({ actor, kind, skills, sk, patients, state, note });
  const modifier = Math.max(-20, Math.min(20, int(state.modifier)));
  const rows = (rowsAt?.(sk.rank) ?? []).filter((r) => r && r.rank <= sk.rank).map((r) => {
    const dc = r.dc + modifier;
    return { rank: r.rank, key: r.key ?? M.RANKS[r.rank], dc, formula: r.formula, critical: r.critical, chance: M.successChance(sk.mod, dc) };
  });
  if (!rows.length) return null;
  const pick = rows.find((r) => r.rank === state.rank)?.rank ?? M.pickRank(rows, sk.mod);
  const row = rows.find((r) => r.rank === pick);
  const feats = TREAT_FEATS.filter((f) => M.hasFeat(actor, f.slug)).map((f) => ({ slug: f.slug, on: state.feats && f.slug in state.feats ? !!state.feats[f.slug] : f.on(actor) }));
  return {
    kind, battle: kind === "battle",
    healer: { name: actor?.name ?? "", img: actor?.img ?? null },
    skills: skills.map((s) => ({ ...s, on: s.skill === sk.skill })),
    skill: sk, rows: rows.map((r) => ({ ...r, on: r.rank === pick })), row, modifier,
    feats, patients, note,
    /* Battle Medicine on a patient already immune to this healer (and no Medic Dedication to spend): nothing to roll */
    blocked: kind === "battle" && patients.length > 0 && patients.every((p) => p.state === "immune"),
    selection: { skill: sk.skill, rank: row.key, modifier, feats: Object.fromEntries(feats.map((f) => [f.slug, f.on])) },
  };
}

/** The window under Flatfinder: one competence table, no DC. */
function ffModel({ actor, kind, skills, sk, patients, state, note }) {
  const battle = kind === "battle";
  const feats = battle ? [] : TREAT_FEATS.filter((f) => M.hasFeat(actor, f.slug)).map((f) => ({ slug: f.slug, on: state.feats && f.slug in state.feats ? !!state.feats[f.slug] : f.on(actor) }));
  const on = (slug) => feats.some((f) => f.slug === slug && f.on);
  /* Mortal Healing is +4 circumstance to the check in v2.2 */
  const mod = sk.mod + (on("mortal-healing") ? 4 : 0);
  const level = Math.max(0, int(actor?.level ?? actor?.system?.details?.level?.value));
  const ff = healingTable({ rank: sk.rank, level, medic: M.hasFeat(actor, "medic-dedication"), mod, risky: on("risky-surgery"), battle });
  if (!ff) return null;
  return {
    kind, battle, ff,
    healer: { name: actor?.name ?? "", img: actor?.img ?? null },
    skills: skills.map((s) => ({ ...s, on: s.skill === sk.skill })),
    skill: { ...sk, mod }, rows: [], row: null, modifier: 0,
    feats, patients, note,
    blocked: battle && patients.length > 0 && patients.every((p) => p.state === "immune"),
    /* PF2e's selection shape, so the seam and PF2e read it; Flatfinder ignores the rank and the DC modifier */
    selection: { skill: sk.skill, rank: M.RANKS[Math.max(1, Math.min(4, sk.rank))], modifier: 0, feats: Object.fromEntries(feats.map((f) => [f.slug, f.on])) },
  };
}

/** A patient as the window lists them: where they stand with this healer, and their own feats' healing. */
export function treatPatient(patient, healer, { kind = "treat", suite, face = null } = {}) {
  const opts = suite ? { suite } : {};
  const bonus = M.healingBonus(patient, { battle: kind === "battle" });
  const immune = kind === "battle" ? M.bmState(patient, healer, opts) : (M.twImmunity(patient) ? "immune" : "ready");
  const f = face?.(patient);
  return { id: patient.id, name: f?.name ?? patient.name ?? "", img: f ? f.img ?? null : patient.img ?? null, state: immune, ...(bonus ? { bonus } : {}), ...(patient.id === healer?.id ? { self: true } : {}) };
}

const RANKCARD = (r, t) => `
      <button type="button" class="gph-trw-rk${r.on ? " on" : ""}" data-twd-rank="${r.rank}" role="radio" aria-checked="${r.on}">
        <span class="gph-trw-rkh"><i class="gph-trw-badge" data-rank="${r.rank}">${esc(t(`GLRAIL.prof.${r.rank}Short`))}</i><b>${esc(t(`GLRAIL.prof.${r.rank}`))}</b><kbd>${r.rank}</kbd></span>
        <span class="gph-trw-dc">${esc(t("GLRAIL.skill.dcShort", { dc: r.dc }))}</span>
        <span class="gph-trw-heal">${esc(r.formula)}</span>
        <span class="gph-trw-crit">${esc(t("GLRAIL.treat.crit", { formula: r.critical }))}</span>
        <span class="gph-trw-odds"><i style="--p:${Math.round((r.chance ?? 0) * 100)}%"></i><em>${pct(r.chance)}</em></span>
      </button>`;

const PATIENT = (p, t) => `<li class="gph-trw-pat" data-state="${esc(p.state)}">${p.img ? `<img src="${esc(p.img)}" alt="">` : "<i></i>"}<b>${esc(p.self ? t("GLRAIL.medic.self", { name: p.name }) : p.name)}</b>${
  p.bonus ? `<i class="gph-trw-plus" title="${esc(t("GLRAIL.medic.bonusTip", { value: p.bonus.value, from: p.bonus.labels.join(", ") }))}">+${esc(p.bonus.value)}</i>` : ""}<em>${esc(t(`GLRAIL.treat.patient.${p.state}`))}</em></li>`;

/* Flatfinder's table: one row per band, the chance, what it does */
const FFTABLE = (m, t) => `
  <div class="gph-trw-ff" role="table" aria-label="${esc(t("GLRAIL.ff.table"))}">
    <p class="gph-trw-ffh"><b>${esc(t("GLRAIL.ff.baseLong", { base: m.ff.base }))}</b><span>${esc(t(m.ff.risky ? "GLRAIL.ff.risky" : "GLRAIL.ff.competence"))}</span></p>${m.ff.rows.map((r) => `
    <div class="gph-trw-ffr" role="row" data-kind="${esc(r.kind)}"${r.index >= 4 && r.kind === "heal" ? " data-full" : ""}>
      <span class="gph-trw-ffn">${esc(ffRange(r, t))}</span><b>${esc(t(r.label))}</b><em>${esc(ffEffect(r, t))}</em><span class="gph-trw-ffp"><i style="--p:${Math.round(r.chance * 100)}%"></i>${pct(r.chance)}</span>
    </div>`).join("")}
  </div>`;

/** The window's markup. */
export function treatHTML(m, t) {
  const title = t(m.battle ? "GLRAIL.medic.name" : "GLRAIL.treat.title");
  const r = m.row;
  return `
<div class="gph-trw-scrim" data-twd-cancel></div>
<section class="gph-trw-win" role="dialog" aria-modal="true" aria-label="${esc(title)}" data-tone="green">
  <header class="gph-trw-head">
    ${m.healer.img ? `<img class="gph-trw-face" src="${esc(m.healer.img)}" alt="">` : ""}
    <div class="gph-trw-who"><span class="gph-trw-kicker">${ICON.cross}${esc(title)}</span><b>${esc(m.healer.name)}</b><span class="gph-trw-mod">${esc(m.skill.label)} <em>${esc(sign(m.skill.mod))}</em></span></div>
    <button type="button" class="gph-trw-x" data-twd-cancel aria-label="${esc(t("GLRAIL.close"))}">${ICON.close}</button>
  </header>
  ${m.skills.length > 1 ? `<div class="gph-trw-skills" role="radiogroup" aria-label="${esc(t("GLRAIL.treat.skill"))}">${m.skills.map((s) => `
    <button type="button" class="gph-trw-sk${s.on ? " on" : ""}" data-twd-skill="${esc(s.skill)}" role="radio" aria-checked="${s.on}"><b>${esc(s.label)}</b><em>${esc(sign(s.mod))}</em></button>`).join("")}</div>` : ""}
  ${m.ff ? FFTABLE(m, t) : `<div class="gph-trw-ranks" role="radiogroup" aria-label="${esc(t("GLRAIL.medic.dc"))}" style="--n:${m.rows.length}">${m.rows.map((x) => RANKCARD(x, t)).join("")}</div>`}
  ${m.ff && !m.feats.length ? "" : `<div class="gph-trw-opts">
    ${m.ff ? "" : `<div class="gph-trw-step" role="group" aria-label="${esc(t("GLRAIL.treat.modifier"))}"><span>${esc(t("GLRAIL.treat.modifier"))}</span>
      <button type="button" class="gph-trw-sb" data-twd-mod="-1" aria-label="${esc(t("GLRAIL.treat.lower"))}">−</button><b>${esc(m.modifier ? sign(m.modifier) : "0")}</b><button type="button" class="gph-trw-sb" data-twd-mod="1" aria-label="${esc(t("GLRAIL.treat.raise"))}">+</button></div>`}
    ${m.feats.map((f) => `<button type="button" class="gph-trw-feat${f.on ? " on" : ""}" data-twd-feat="${esc(f.slug)}" role="switch" aria-checked="${f.on}"><i></i>${esc(t(`GLRAIL.treat.feat.${f.slug}`))}</button>`).join("")}
  </div>`}
  ${m.patients.length ? `<ul class="gph-trw-pats" aria-label="${esc(t("GLRAIL.medic.patients"))}">${m.patients.map((p) => PATIENT(p, t)).join("")}</ul>` : `<p class="gph-trw-none">${esc(t(m.battle ? "GLRAIL.treat.noPatientBattle" : "GLRAIL.treat.noPatient"))}</p>`}
  ${m.ff ? `<p class="gph-trw-note">${esc(t(m.battle ? "GLRAIL.ff.noteBattle" : "GLRAIL.ff.note"))}</p>` : ""}
  ${m.note ? `<p class="gph-trw-note">${esc(m.note)}</p>` : ""}
  <footer class="gph-trw-foot">
    <button type="button" class="gph-trw-cancel" data-twd-cancel>${esc(t("GLRAIL.treat.cancel"))}<kbd>Esc</kbd></button>
    <button type="button" class="gph-trw-roll" data-twd-roll${m.blocked ? ' aria-disabled="true"' : ""}>${m.ff ? `<span>${esc(t("GLRAIL.ff.roll", { skill: m.skill.label, mod: sign(m.skill.mod) }))}</span><em>${esc(t("GLRAIL.ff.rollHeals", { min: m.ff.fullMin, base: m.ff.fullAmount, full: pct(m.ff.full), harm: pct(m.ff.harm) }))}</em>`
      : `<span>${esc(t("GLRAIL.treat.roll", { skill: m.skill.label, mod: sign(m.skill.mod), dc: r.dc }))}</span><em>${esc(t("GLRAIL.treat.rollHeals", { formula: r.formula, chance: pct(r.chance) }))}</em>`}<kbd>↵</kbd></button>
  </footer>
</section>`;
}
