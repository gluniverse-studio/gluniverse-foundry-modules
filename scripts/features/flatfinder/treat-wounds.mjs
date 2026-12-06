/**
 * Flatfinder — Treat Wounds and Battle Medicine at the table (the glue).
 *
 * Every Treat Wounds in PF2e 8.7 — the sheet's skill action, an inline
 * `[[/act treat-wounds]]` (Battle Medicine's own card), `game.pf2e.actions`,
 * the PF2e HUD's Medic and its Treat Wounds window — runs through one seam on
 * PF2e's `TreatWoundsActionVariant#use` (core/pf2e-treat-seam.mjs). While the
 * feature is on and `ff.healing` is ticked, this rolls in PF2e's place
 * (`setTreatRoller`): the action's own SingleCheckActionVariant#use, the
 * healer's Medicine (or the skill a feat allows) through PF2e's Statistic with
 * the action's roll options and NO DC. So PF2e's modifiers, Assurance and the
 * check dialog still apply, and the message is an ordinary skill check that
 * the competence badge and Chat Cards read.
 *
 * Once the check's dice have landed (`afterTreatCheck`), the result is posted
 * the way PF2e posts its own Treat Wounds follow-up: a DamageRoll carrying the
 * check's flags plus `pf2e.origin.messageId`, so its Apply buttons and Chat
 * Cards work. Healing is `[healing]`; the usual table's damage is untyped, as
 * PF2e's critical failure is; Risky Surgery's is slashing, as PF2e's Risky
 * Surgery is. Then Wounded is written on the patients the road named (or the
 * check's target): Wounded 1 on a negative total (never lowering a higher
 * value), and Treat Wounds that restores Hit Points ends it. Battle Medicine
 * never ends Wounded (its own text). A patient the poster cannot update is
 * asked of the authority GM, who re-derives everything from the check message.
 *
 * The rules are healing.mjs (pure). Installed from the feature's onReady.
 */

import { SUITE_ID, warn } from "../../core/const.mjs";
import { Suite } from "../../core/registry.mjs";
import { emitSocket, onSocket } from "../../core/socket.mjs";
import { authorityGM, isAuthority } from "../../core/gm-authority.mjs";
import { hasFeat, medicineRank, treatCap } from "../../core/pf2e-medicine.mjs";
import { TREAT_HELD, afterTreatCheck, installTreatSeam, setTreatRoller } from "../../core/pf2e-treat-seam.mjs";
import { COMPETENCE_BANDS, ffKey } from "./constants.js";
import { FF_RISKY_OPTION, FF_TREAT_OPTION, baseHealing, degreeOf, healingResult, naturalOf, readTreatCheck, substituted } from "./healing.mjs";

export const FF_HEAL_SOCKET = "flatfinder.healing";
/** The check message's record of the patients its Wounded was settled on. */
const DONE_FLAG = "ff.treated";
const PATIENTS_FLAG = "ff.patients";
const ASK_WINDOW_MS = 10 * 60 * 1000;

const t = (k, d) => (d ? game.i18n.format(k, d) : game.i18n.localize(k));
const list = (v) => (Array.isArray(v) ? v : v ? Array.from(v) : []);

/** Is Flatfinder deciding Treat Wounds and Battle Medicine now? The feature, and its `ff.healing` switch. */
export function ffHealingOn() {
  try {
    return Suite.enabled("flatfinder") && game.settings.get(SUITE_ID, ffKey("healing")) !== false;
  } catch { return false; }
}

/** The skills PF2e lets a healer Treat Wounds with, and the feat that opens each. */
const SKILLS = [
  { skill: "medicine", feat: null },
  { skill: "nature", feat: "natural-medicine" },
  { skill: "crafting", feat: "chirurgeon" },
  { skill: "occultism", feat: "three-pecks-of-dew" },
];

/** The skills this healer may Treat Wounds with (Battle Medicine is Medicine). */
export function ffSkills(actor, { battle = false } = {}) {
  return SKILLS.filter((s) => (!battle || s.skill === "medicine") && (!s.feat || hasFeat(actor, s.feat)) && actor?.skills?.[s.skill]?.proficient !== false && (actor?.skills?.[s.skill]?.rank ?? 0) >= 1);
}

/** A healer's Base Healing with a skill (its rank there, the healer's level, Medic Dedication). */
export function ffBaseOf(actor, skill = "medicine") {
  const rank = skill === "medicine" ? medicineRank(actor) : Math.trunc(Number(actor?.skills?.[skill]?.rank) || 0);
  return baseHealing({ rank, level: Number(actor?.level ?? actor?.system?.details?.level?.value) || 0, medic: hasFeat(actor, "medic-dedication") });
}

/**
 * The selection when no window gave one (the PF2e HUD off): the skill and the
 * switches, asked only when there is a choice. Battle Medicine asks nothing.
 */
async function askSelection(actor, { battle }) {
  const skills = ffSkills(actor, { battle });
  const feats = battle ? [] : ["risky-surgery", "mortal-healing"].filter((f) => hasFeat(actor, f));
  if (!skills.length) return { skill: "medicine", feats: {} };
  if (skills.length < 2 && !feats.length) return { skill: skills[0].skill, feats: {} };
  const label = (s) => game.i18n.localize(CONFIG.PF2E?.skills?.[s]?.label ?? s);
  const content = `<p>${t("PF2E-FLATFINDER.Healing.Prompt", { base: ffBaseOf(actor, skills[0].skill) ?? "—" })}</p>
    ${skills.length > 1 ? `<div class="form-group"><label>${t("PF2E-FLATFINDER.Healing.Skill")}</label><select name="skill">${skills.map((s) => `<option value="${s.skill}">${label(s.skill)}</option>`).join("")}</select></div>` : ""}
    ${feats.map((f) => `<div class="form-group"><label>${t(`PF2E-FLATFINDER.Healing.Feat.${f}`)}</label><input type="checkbox" name="${f}"${f === "mortal-healing" ? " checked" : ""}></div>`).join("")}`;
  const data = await foundry.applications.api.DialogV2.input({
    window: { title: t("PF2E-FLATFINDER.Healing.Title") }, content,
    ok: { label: t("PF2E-FLATFINDER.Healing.Roll") },
  }).catch(() => null);
  if (!data) return null;
  return { skill: data.skill ?? skills[0].skill, feats: Object.fromEntries(feats.map((f) => [f, !!data[f]])) };
}

/** The patients a check treats: the ones the road named, else the check's own target; at most its cap. */
async function patientsOf(ctx, message, healer) {
  const named = list(ctx.medicine?.patients).filter(Boolean);
  const cap = ctx.kind === "battle" ? 1 : treatCap(healer);
  if (named.length) return named.slice(0, cap);
  const target = message?.flags?.pf2e?.context?.target?.actor ?? null;
  const a = target ? await fromUuid(target).catch(() => null) : null;
  return a ? [a] : [];
}

/** The healer's roll, in PF2e's place. Undefined while Flatfinder healing is off: PF2e rolls. */
async function roll(ctx, { rollCheck }) {
  if (!ffHealingOn()) return undefined;
  const healer = ctx.actor, opts = ctx.options ?? {};
  if (!healer?.isOfType?.("creature")) return undefined; /* PF2e says why */
  const battle = ctx.kind === "battle";
  const sel = opts.selection ?? (await askSelection(healer, { battle }));
  if (!sel) return [];
  const skill = battle ? "medicine" : sel.skill ?? "medicine";
  const stat = healer.skills?.[skill];
  if (!stat?.proficient || !(stat.rank >= 1)) {
    ui.notifications?.warn?.(t("PF2E-FLATFINDER.Healing.Untrained", { name: healer.name, skill: stat?.label ?? skill }));
    return [];
  }
  /* Risky Surgery and Mortal Healing are Treat Wounds feats in v2.2 */
  const risky = !battle && !!sel.feats?.["risky-surgery"] && hasFeat(healer, "risky-surgery");
  const mortal = !battle && !!sel.feats?.["mortal-healing"] && hasFeat(healer, "mortal-healing");
  const Modifier = game.pf2e?.Modifier;
  const mortalItem = mortal ? list(healer.itemTypes?.feat).find((i) => (i.slug ?? i.system?.slug)?.startsWith("mortal-healing")) : null;
  const modifiers = mortal && Modifier ? [new Modifier({ slug: "mortal-healing", label: mortalItem?.name ?? t("PF2E-FLATFINDER.Healing.Feat.mortal-healing"), modifier: 4, type: "circumstance" })] : [];
  const { selection: _sel, difficultyClass: _dc, ...rest } = opts;
  /* PF2e's own Risky Surgery option is NOT added: its +2 and its degree step are the printed feat, which v2.2 replaces */
  const rollOptions = [...list(opts.rollOptions), FF_TREAT_OPTION, ...(risky ? [FF_RISKY_OPTION] : [])];
  const results = list(await rollCheck({ ...rest, actors: [healer], statistic: skill, rollOptions, modifiers }));
  const base = ffBaseOf(healer, skill);
  for (const r of results) {
    const message = r?.message;
    if (!message) continue;
    const opts2 = list(message.flags?.pf2e?.context?.options);
    const check = r.roll ?? message.rolls?.[0];
    const res = healingResult({ total: check?.total, natural: naturalOf(check), base, risky: risky && !substituted(opts2), battle });
    if (!res) continue;
    r.outcome = degreeOf(res);
    r.flatfinder = res;
    afterTreatCheck(message.id, () => postResult({ healer, message, res, assuranceDropped: risky && !res.risky }))
      .then(async () => settleWounded(healer, await patientsOf(ctx, message, healer), message, res))
      .catch((error) => warn("Flatfinder | Treat Wounds: the result could not be posted", error));
  }
  return results;
}

/** Post the result as PF2e posts its own Treat Wounds follow-up. Nothing for a result with no effect. */
async function postResult({ healer, message, res, assuranceDropped = false }) {
  if (!game.messages.get(message.id)) return null; /* the check was deleted meanwhile (a reroll) */
  if (res.kind === "none") return null;
  const DamageRoll = CONFIG.Dice.rolls.find((R) => R.name === "DamageRoll");
  if (!DamageRoll) return null;
  const formula = res.kind === "heal" ? `{(${res.amount})[healing]}` : res.risky ? `{(${res.formula})[slashing]}` : `{(${res.formula})}`;
  const roll = await new DamageRoll(formula).evaluate();
  const band = t(COMPETENCE_BANDS[res.index]?.label ?? "");
  const title = t(res.battle ? "PF2E-FLATFINDER.Healing.BattleMedicine" : res.kind === "heal" ? "PF2E-FLATFINDER.Healing.TreatWounds" : "PF2E-FLATFINDER.Healing.Harm");
  const notes = [
    res.kind === "heal" && res.index >= 4 ? t("PF2E-FLATFINDER.Healing.Base", { base: res.base }) : null,
    res.risky ? t("PF2E-FLATFINDER.Healing.Risky") : null,
    assuranceDropped ? t("PF2E-FLATFINDER.Healing.AssuranceNoRisky") : null,
    res.wounded ? t("PF2E-FLATFINDER.Healing.Wounded", { value: res.wounded }) : null,
    res.clearsWounded ? t("PF2E-FLATFINDER.Healing.EndsWounded") : null,
  ].filter(Boolean);
  const flags = foundry.utils.mergeObject(message.toObject().flags, { pf2e: { origin: { messageId: message.id } }, [SUITE_ID]: { ff: { heal: { index: res.index, kind: res.kind, wounded: res.wounded, clears: res.clearsWounded } } } });
  return ChatMessage.implementation.create({
    flags, speaker: ChatMessage.getSpeaker({ actor: healer }),
    flavor: `<strong>${title}</strong> (${band})${notes.length ? `<br>${notes.join(" · ")}` : ""}`,
    rolls: [roll.toJSON()],
    ...(message.whisper?.length ? { whisper: [...message.whisper] } : {}), ...(message.blind ? { blind: true } : {}),
  }, { [TREAT_HELD]: true });
}

/* ── Wounded ─────────────────────────────────────────────────────── */

const canWrite = (actor) => !!actor?.canUserModify?.(game.user, "update");
const hpOf = (a) => a?.hitPoints ?? a?.system?.attributes?.hp ?? null;
const doneOn = (message) => list(message?.getFlag?.(SUITE_ID, DONE_FLAG));

/** The Wounded change a result makes on a patient: "gain", "end" or null. */
export function woundedChange(res, patient) {
  if (!res || !patient) return null;
  const has = !!patient.hasCondition?.("wounded");
  if (res.wounded > 0) return has ? null : "gain";
  /* "If the target regains HP thanks to Treat Wounds": a patient at full HP regains none */
  const hp = hpOf(patient);
  if (res.clearsWounded && has && !(hp && hp.value >= hp.max)) return "end";
  return null;
}

async function writeWounded(patient, change) {
  if (change === "gain") return patient.increaseCondition("wounded", { value: 1 });
  if (change === "end") return patient.decreaseCondition("wounded", { forceRemove: true });
  return null;
}

/** After the result is posted: write each patient's Wounded here, or ask the authority GM. */
async function settleWounded(healer, patients, message, res) {
  if (!res.wounded && !res.clearsWounded) return;
  const done = new Set(doneOn(message));
  /* PF2e records one target per check; Ward Medic treats more, so the check names them for the GM's re-derivation */
  if (patients.length > 1 && patients.some((p) => !canWrite(p)) && message.canUserModify?.(game.user, "update")) {
    await message.setFlag(SUITE_ID, PATIENTS_FLAG, patients.map((p) => p.uuid).filter(Boolean)).catch(() => null);
  }
  for (const patient of patients) {
    if (!patient?.uuid || done.has(patient.uuid)) continue;
    const change = woundedChange(res, patient);
    if (!change) continue;
    if (canWrite(patient)) {
      await writeWounded(patient, change);
      done.add(patient.uuid);
      if (message.canUserModify?.(game.user, "update")) await message.setFlag(SUITE_ID, DONE_FLAG, [...done]).catch(() => null);
      continue;
    }
    const gm = authorityGM();
    if (!gm) { ui.notifications?.warn?.(t("PF2E-FLATFINDER.Healing.NoGM", { name: patient.name })); continue; }
    emitSocket(FF_HEAL_SOCKET, { op: "wounded", message: message.id, patient: patient.uuid }, { recipients: [gm.id] });
  }
}

/** Did the check aim at `patient`? Its own target, else the user's targets, else a party member with no token here. */
function aimedAt(message, patient, user) {
  /* the patients the check named (Ward Medic); the cap is still the GM's count */
  if (list(message.getFlag?.(SUITE_ID, PATIENTS_FLAG)).includes(patient.uuid)) return true;
  const target = message.flags?.pf2e?.context?.target?.actor ?? null;
  if (target) return target === patient.uuid;
  const token = patient.getActiveTokens?.(true, false)?.[0] ?? null;
  if (token) return list(user.targets).some((tk) => tk === token || (tk?.document?.uuid && tk.document.uuid === token.document?.uuid));
  return list(game.actors?.party?.members).some((m) => m?.uuid === patient.uuid);
}

/* patients the GM is writing for a message, so two asks arriving together cannot both pass the count */
const granting = new Map();

/** The authority GM's half: re-derive everything from the documents, never from the payload. */
async function onAsk(payload, _claimed, meta) {
  if (!isAuthority() || payload?.op !== "wounded" || !ffHealingOn()) return;
  const user = game.users.get(meta?.attested ?? "");
  const message = game.messages.get(String(payload.message ?? ""));
  const patient = await fromUuid(String(payload.patient ?? "")).catch(() => null);
  if (!user || !message || !patient) return;
  if (message.author?.id !== user.id || Date.now() - (message.timestamp ?? 0) > ASK_WINDOW_MS) return;
  const healer = message.actor;
  if (!healer?.testUserPermission?.(user, "OWNER")) return;
  const res = readTreatCheck(message.toObject());
  if (!res || !aimedAt(message, patient, user)) return;
  const held = granting.get(message.id) ?? new Set();
  const done = new Set([...doneOn(message), ...held]);
  if (done.has(patient.uuid) || done.size >= (res.battle ? 1 : treatCap(healer))) return;
  const change = woundedChange(res, patient);
  if (!change) return;
  held.add(patient.uuid);
  granting.set(message.id, held);
  try {
    await writeWounded(patient, change);
    await message.setFlag(SUITE_ID, DONE_FLAG, [...doneOn(message), patient.uuid]);
  } finally {
    held.delete(patient.uuid);
    if (!held.size && granting.get(message.id) === held) granting.delete(message.id);
  }
}

/* ── PF2e's reroll ───────────────────────────────────────────────── */

/**
 * A Hero Point reroll (`CheckPF2e.rerollFromMessage`) deletes the check and
 * posts a new one with its flags, and calls nothing of ours: the old result
 * leaves with its check (as PF2e's own Treat Wounds follow-ups do), and the
 * kept result is posted for the new one. Both on the rerolling client only.
 */
/* the patients of a check PF2e just deleted, by healer, for the reroll that replaces it */
const REROLLED = new Map();

function onTreatCheckDeleted(message, _options, userId) {
  if (userId !== game.user.id || !readTreatCheck(message.toObject())) return;
  const named = list(message.getFlag?.(SUITE_ID, PATIENTS_FLAG));
  const target = message.flags?.pf2e?.context?.target?.actor ?? null;
  if (message.actor?.uuid) REROLLED.set(message.actor.uuid, named.length ? named : target ? [target] : []);
  for (const m of game.messages.contents.slice(-25)) {
    if (m.flags?.pf2e?.origin?.messageId === message.id && m.flags?.[SUITE_ID]?.ff?.heal) m.delete().catch(() => null);
  }
}

function onTreatCheckRerolled(message, _options, userId) {
  if (userId !== game.user.id || !ffHealingOn() || !message.isCheckRoll) return;
  const ctx = message.flags?.pf2e?.context ?? null;
  if (!list(ctx?.options).includes("check:reroll")) return;
  const healer = message.actor;
  if (!healer || !readTreatCheck(message.toObject())) return;
  const carried = REROLLED.get(healer.uuid) ?? [];
  REROLLED.delete(healer.uuid);
  const battle = list(ctx.options).includes("action:battle-medicine");
  const skill = ffSkills(healer, { battle }).map((s) => s.skill).find((s) => list(ctx.domains).includes(s)) ?? "medicine";
  const res = readTreatCheck(message.toObject(), { base: ffBaseOf(healer, skill) });
  if (!res) return;
  afterTreatCheck(message.id, () => postResult({ healer, message, res }))
    .then(async () => {
      const patients = (await Promise.all(carried.map((u) => fromUuid(u).catch(() => null)))).filter(Boolean);
      return settleWounded(healer, await patientsOf({ kind: battle ? "battle" : "treat", medicine: { patients } }, message, healer), message, res);
    })
    .catch((error) => warn("Flatfinder | Treat Wounds: the rerolled result could not be posted", error));
}

let installed = false;
/** Roll every Treat Wounds through Flatfinder while its healing is on. Called once from onReady. */
export function installFlatfinderHealing() {
  if (installed) return;
  installed = true;
  installTreatSeam();
  setTreatRoller(roll);
  onSocket(FF_HEAL_SOCKET, onAsk);
  Hooks.on("deleteChatMessage", onTreatCheckDeleted);
  Hooks.on("createChatMessage", onTreatCheckRerolled);
}
