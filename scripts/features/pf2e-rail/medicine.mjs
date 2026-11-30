/**
 * PF2e HUD — Battle Medicine and Treat Wounds, the glue that writes.
 *
 * One road for Battle Medicine, whoever presses it: the HUD's Battle
 * Medicine bar and its patients drawer, the Actions deck's Battle Medicine
 * (its peek's Use), and the `[[/act treat-wounds]]` link on Battle Medicine's
 * own chat card. `battleMedicine()` rolls it through PF2e's own entry point,
 * `game.pf2e.actions.get("treat-wounds").use`, with `action:battle-medicine`
 * in the roll options and the patient as the check's target, so PF2e (its
 * modifiers, its healing card, its Apply Healing buttons) and Trueworld (its
 * DC and its table) both read it as Battle Medicine. A press that already
 * says which rank to roll skips PF2e's dialog (`selection`); the card's link
 * opens it, as PF2e would.
 *
 * When it resolves, the immunity is written — the step PF2e leaves to a drag:
 * PF2e's own effect (feat-effects 2XEYQNZTCGpdkyR6), on the patient, after
 * any attempt (the feat's "The target is then immune to your Battle Medicine
 * for 1 day" follows the check whatever its result), for 1 day or the hour
 * Godless Healing / Robust Health grant, marked with the healer so the next
 * healer is not refused. A Medic Dedication healer treating an immune patient
 * spends their once-a-day (once-an-hour at master) instead, marked on
 * themselves. A healer with Shielded Recovery and a shield in hand gives the
 * ally its effect too (+1 AC and Reflex until their next turn). Treat Wounds writes PF2e's Treat Wounds immunity the same way
 * on the patients a HUD press named (10 minutes with Continual Recovery); a
 * Treat Wounds rolled from the sheet names no patient and writes nothing.
 *
 * Who writes: the presser, when they may update the patient; otherwise the
 * authority GM, asked on the suite socket and honoured only when the
 * server-attested sender owns the healer and the check message is theirs,
 * recent, Battle Medicine or Treat Wounds by that healer, and not already
 * spent on an immunity (core/socket.mjs `meta.attested`).
 *
 * Breath and Blood, while it redirects PF2e's medicine, owns all of this: the
 * press opens its window (kind "battle") and it marks its own immunity.
 *
 * Installed from the feature's onReady (`installMedicine`); nothing at import.
 */

import { SUITE_ID, warn } from "../../core/const.mjs";
import { Suite } from "../../core/registry.mjs";
import { emitSocket, onSocket } from "../../core/socket.mjs";
import { isAuthority, authorityGM, seesTruth } from "../../core/gm-authority.mjs";
import * as M from "../../core/pf2e-medicine.mjs";
import { installTreatSeam, onTreatWounds } from "../../core/pf2e-treat-seam.mjs";

export const MED_SOCKET = "pf2e-rail.medicine";
const BAB = "breath-and-blood";
const BAB_REDIRECT = "bab.redirectSystemActions";
/** How old a check may be when a GM is asked to write its immunity. */
const ASK_WINDOW_MS = 10 * 60 * 1000;

const t = (k, d) => (d ? game.i18n.format(k, d) : game.i18n.localize(k));
const list = (v) => (Array.isArray(v) ? v : v ? Array.from(v) : []);

/**
 * Breath and Blood takes Treat Wounds and Battle Medicine over while it runs
 * and redirects PF2e's (its own gate: actions.mjs installRedirects). Running
 * means its init has run, which is when its api gains `openTreatWounds`: ticked
 * on and not yet reloaded, it redirects nothing, and the numbers stay
 * Trueworld's or PF2e's. Every surface asks this one question, so the HUD
 * never shows two owners' numbers whichever feature was switched on first.
 */
export function medicineOwner() {
  try {
    if (!Suite.enabled(BAB) || typeof Suite.get(BAB)?.api?.openTreatWounds !== "function") return null;
    return game.settings.get(SUITE_ID, BAB_REDIRECT) !== false ? BAB : null;
  } catch { return null; }
}

/**
 * The modifier PF2e will roll a Treat Wounds or Battle Medicine with: the
 * skill's modifiers tested against the action's roll options, so the
 * Healer's Toolkit (+1 item, predicated on the action) and feats like Folk
 * Healer count, as they do on the check. PF2e's own StatisticModifier does
 * the stacking. The skill's bare modifier when that cannot be read.
 */
export function actionMod(actor, skill = "medicine", { battle = false } = {}) {
  const st = actor?.skills?.[skill];
  const SM = game.pf2e?.StatisticModifier;
  try {
    if (!st?.modifiers || !SM) return st?.mod ?? null;
    const opts = new Set([...(actor.getRollOptions?.(["all", "skill-check", skill]) ?? []), "action:treat-wounds", ...(battle ? ["action:battle-medicine"] : [])]);
    return new SM(`gl-${skill}`, st.modifiers.map((m) => m.clone()), opts).totalModifier;
  } catch { return st?.mod ?? null; }
}

/** The token a patient stands on in this scene, or null. */
const tokenOf = (actor) => actor?.getActiveTokens?.(true, false)?.[0] ?? actor?.getActiveTokens?.()?.[0] ?? null;

/** Battle Medicine's patient when nobody named one: the user's first target. */
export const targetPatient = () => [...(game.user?.targets ?? [])][0]?.actor ?? null;

/**
 * A patient as this viewer may see them: a character as itself; any other
 * creature as its token shows it, and as "Unknown creature" with the token's
 * art (never the actor's portrait) while its name is hidden from players
 * (PF2e's playersCanSeeName), as pf2e-odds' nameFor reads it.
 */
export function patientFace(patient) {
  if (!patient) return { name: "", img: null };
  if (patient.type === "character" || patient.hasPlayerOwner) return { name: patient.name ?? "", img: patient.img ?? null };
  const doc = tokenOf(patient)?.document ?? null;
  const hidden = !seesTruth() && (doc ? doc.playersCanSeeName === false : true);
  if (hidden) return { name: t("GLRAIL.medic.unknown"), img: doc?.texture?.src ?? null, hidden: true };
  return { name: doc?.name ?? patient.name ?? "", img: doc?.texture?.src ?? patient.img ?? null };
}

const canWrite = (actor) => !!actor?.canUserModify?.(game.user, "update");

/* ── the immunities ─────────────────────────────────────────────── */

async function effectSource(uuid, { name, duration, flags }) {
  const src = (await fromUuid(uuid))?.toObject?.();
  if (!src) return null;
  delete src._id;
  src.name = name ?? src.name;
  src.system = { ...src.system, duration: { ...(src.system?.duration ?? {}), ...duration } };
  src.flags = foundry.utils.mergeObject(src.flags ?? {}, flags ?? {});
  return src;
}

/** Write Battle Medicine's immunity on `patient` for `healer`, unless they already carry one from them. */
export async function writeBmImmunity(patient, healer, messageId = null) {
  if (!patient || !healer || M.bmImmunity(patient, healer, { suite: SUITE_ID })) return null;
  const src = await effectSource(M.BM_EFFECT.uuid, {
    name: `${t("GLRAIL.medic.immunityName")} (${healer.name})`,
    duration: M.bmDuration(patient),
    flags: { [SUITE_ID]: { [M.MED_FLAG]: { healer: healer.id, uuid: healer.uuid, message: messageId } } },
  });
  if (!src) return null;
  src.system.context = { ...(src.system.context ?? {}), origin: { actor: healer.uuid, token: tokenOf(healer)?.document?.uuid ?? null, item: null, spellcasting: null, rollOptions: [] } };
  return patient.createEmbeddedDocuments("Item", [src]);
}

/** Shielded Recovery's +1 to AC and Reflex on the ally, until the start of the healer's next turn (the effect's own duration). */
async function writeShieldedRecovery(patient, healer, messageId = null) {
  const has = list(patient?.itemTypes?.effect).some((e) => (e.slug ?? e.system?.slug) === M.SR_EFFECT.slug && e.system?.context?.origin?.actor === healer.uuid);
  if (has) return null;
  const src = await effectSource(M.SR_EFFECT.uuid, { duration: {}, flags: { [SUITE_ID]: { [M.MED_FLAG]: { healer: healer.id, message: messageId, kind: "shielded-recovery" } } } });
  if (!src) return null;
  src.system.context = { ...(src.system.context ?? {}), origin: { actor: healer.uuid, token: tokenOf(healer)?.document?.uuid ?? null, item: null, spellcasting: null, rollOptions: [] } };
  return patient.createEmbeddedDocuments("Item", [src]);
}

/** Everything a Battle Medicine attempt leaves on its patient: the immunity, and Shielded Recovery's bonus when it applies. */
async function writeBattle(patient, healer, messageId) {
  await writeBmImmunity(patient, healer, messageId);
  if (M.shieldedRecovery(healer, patient)) await writeShieldedRecovery(patient, healer, messageId);
}

/** Write Treat Wounds' immunity on `patient` (anyone's Treat Wounds), unless they carry one. */
export async function writeTwImmunity(patient, healer, messageId = null) {
  if (!patient || M.twImmunity(patient)) return null;
  const src = await effectSource(M.TW_EFFECT.uuid, { duration: M.twDuration(healer), flags: { [SUITE_ID]: { [M.MED_FLAG]: { healer: healer?.id ?? null, message: messageId } } } });
  return src ? patient.createEmbeddedDocuments("Item", [src]) : null;
}

/** Mark a Medic Dedication healer's once-a-day (or once-an-hour) treatment of an immune patient. */
async function writeBypass(healer) {
  const by = M.medicBypass(healer);
  if (!by) return null;
  return healer.createEmbeddedDocuments("Item", [{
    type: "effect", name: t(by.per === "hour" ? "GLRAIL.medic.bypassHour" : "GLRAIL.medic.bypassDay"),
    img: "systems/pf2e/icons/features/feats/treat-wounds.webp",
    system: { slug: M.BYPASS_SLUG, duration: { ...M.bypassDuration(by), sustained: false, expiry: "turn-start" }, tokenIcon: { show: false }, rules: [] },
  }]);
}

/** Has a check message been spent on an immunity already (any patient's effect names it)? */
const spent = (patient, messageId) => !!messageId && list(patient?.itemTypes?.effect).some((e) => M.medMark(e, SUITE_ID)?.message === messageId);

/** How many patients one check may leave an immunity on: Battle Medicine one, Treat Wounds its cap. */
const capOf = (kind, healer) => (kind === "battle" ? 1 : M.treatCap(healer));

/** Write what an attempt leaves, here or on the authority GM's client. */
async function settle(kind, healer, patients, messageId) {
  for (const patient of patients.slice(0, capOf(kind, healer))) {
    if (!patient || spent(patient, messageId)) continue;
    if (canWrite(patient)) {
      await (kind === "battle" ? writeBattle(patient, healer, messageId) : writeTwImmunity(patient, healer, messageId));
      continue;
    }
    const gm = authorityGM();
    if (!gm) { ui.notifications?.warn?.(t("GLRAIL.medic.noGM", { name: patientFace(patient).name })); continue; }
    emitSocket(MED_SOCKET, { op: "immunity", kind, healer: healer.uuid, patient: patient.uuid, message: messageId }, { recipients: [gm.id] });
  }
}

/** Every creature carrying an immunity a check message wrote (world actors and this scene's unlinked tokens). */
function markedBy(messageId) {
  const seen = new Set();
  const actors = [...list(game.actors), ...list(globalThis.canvas?.tokens?.placeables).map((tk) => tk.actor)];
  for (const a of actors) if (a?.uuid && !seen.has(a.uuid) && spent(a, messageId)) seen.add(a.uuid);
  return seen;
}
/* patients the GM is still writing for a message, so two asks arriving together cannot both pass the count */
const granting = new Map();

/** Did the check `message` carries aim at `patient`? Its own target, else the user's targets, else a party member with no token here. */
function aimedAt(message, patient, user) {
  const target = message.flags?.pf2e?.context?.target?.actor ?? null;
  if (target) return target === patient.uuid;
  const token = tokenOf(patient);
  if (token) return list(user.targets).some((tk) => tk === token || (tk?.document?.uuid && tk.document.uuid === token.document?.uuid));
  return !!list(game.actors?.party?.members).some((m) => m?.uuid === patient.uuid);
}

/** The authority GM's half: re-derive everything from the documents, never from the payload. */
async function onAsk(payload, _claimed, meta) {
  if (!isAuthority() || payload?.op !== "immunity") return;
  const user = game.users.get(meta?.attested ?? "");
  const healer = await fromUuid(String(payload.healer ?? "")).catch(() => null);
  const patient = await fromUuid(String(payload.patient ?? "")).catch(() => null);
  const message = game.messages.get(String(payload.message ?? ""));
  if (!user || !healer || !patient || !message) return;
  if (!healer.testUserPermission?.(user, "OWNER")) return;
  if (message.author?.id !== user.id || Date.now() - (message.timestamp ?? 0) > ASK_WINDOW_MS) return;
  const ctx = message.flags?.pf2e?.context ?? {};
  if (ctx.actor && ctx.actor !== healer.id) return;
  const opts = list(ctx.options);
  const kind = M.isBattleMedicine(opts) ? "battle" : opts.includes("action:treat-wounds") ? "treat" : null;
  if (!kind || kind !== payload.kind || spent(patient, message.id)) return;
  /* one check is one patient (Battle Medicine) or the healer's cap (Treat
     Wounds, Ward Medic), and only ones it aimed at: a player who may ask for
     one immunity may not spread a check over every creature in the world */
  if (!aimedAt(message, patient, user)) return;
  const held = granting.get(message.id) ?? new Set();
  const done = new Set([...markedBy(message.id), ...held]);
  if (done.has(patient.uuid) || done.size >= capOf(kind, healer)) return;
  held.add(patient.uuid);
  granting.set(message.id, held);
  try {
    await (kind === "battle" ? writeBattle(patient, healer, message.id) : writeTwImmunity(patient, healer, message.id));
  } finally {
    /* written: the effect itself counts from here (markedBy) */
    held.delete(patient.uuid);
    if (!held.size && granting.get(message.id) === held) granting.delete(message.id);
  }
}

/** The seam's listener: every Treat Wounds that resolved, wherever it was pressed. */
async function afterTreat(ctx, results) {
  const healer = ctx.actor;
  const message = results.find((r) => r?.message)?.message ?? null;
  if (!healer || !message) return; /* the dialog was closed: no attempt */
  /* only the patients a suite road named, or the Treat Wounds window showed and
     the player rolled for; PF2e's own prompt (the HUD off) names nobody, and
     the user's targets then are a guess this will not make */
  const patients = list(ctx.medicine?.patients).filter(Boolean);
  if (!patients.length) return;
  if (ctx.kind === "battle" && ctx.medicine?.bypass) await writeBypass(healer);
  await settle(ctx.kind, healer, patients, message.id);
}

/* ── the road ───────────────────────────────────────────────────── */

/**
 * Battle Medicine by `healer` on `patient`. `rank` (1-4) rolls at that DC
 * with no dialog; null opens PF2e's. Refuses an immune patient unless the
 * healer's Medic Dedication can treat them. Resolves to PF2e's results, or
 * null when nothing was rolled.
 */
export async function battleMedicine({ healer, patient = null, rank = null, event = null } = {}) {
  if (!healer) return null;
  if (medicineOwner()) {
    const api = Suite.get(BAB)?.api;
    if (typeof api?.openTreatWounds === "function") return api.openTreatWounds("battle", { healer }), null;
  }
  patient ??= targetPatient();
  if (!patient) { ui.notifications?.info?.(t("GLRAIL.medic.noPatient")); return null; }
  const state = M.bmState(patient, healer, { suite: SUITE_ID });
  if (state === "immune") { ui.notifications?.warn?.(t("GLRAIL.medic.immune", { name: patientFace(patient).name, healer: healer.name })); return null; }
  const action = game.pf2e?.actions?.get?.("treat-wounds");
  if (!action) return null;
  const token = tokenOf(patient);
  /* the healing card's Apply buttons and Chat Cards' target row read the user's targets */
  if (token && !game.user.targets.has(token)) token.setTarget(true, { releaseOthers: true, groupSelection: false });
  const top = M.medicineRank(healer);
  const selection = rank ? { skill: "medicine", rank: M.RANKS[Math.max(1, Math.min(top, rank))], modifier: 0, feats: {} } : undefined;
  return action.use({
    actors: [healer], event: event ?? undefined, rollOptions: ["action:battle-medicine"],
    ...(token ? { target: token } : {}), ...(selection ? { selection } : {}),
    medicine: { patients: [patient], bypass: state === "bypass" },
  });
}

/** Is this click on Battle Medicine's own card's `[[/act treat-wounds]]`? Then it is Battle Medicine. */
function cardLink(event) {
  const link = event.target?.closest?.('[data-pf2-action="treat-wounds"]');
  if (!link) return null;
  const li = link.closest("[data-message-id]");
  const message = li ? game.messages.get(li.dataset.messageId) : null;
  const item = message?.item ?? null;
  if (!message || !M.featMatches(item?.slug ?? item?.system?.slug, "battle-medicine")) return null;
  return { message, item };
}

let installed = false;
/** Install the seam's listener, the GM's half and the card link. Called once from onReady. */
export function installMedicine() {
  if (installed) return;
  installed = true;
  installTreatSeam();
  onTreatWounds(afterTreat);
  onSocket(MED_SOCKET, onAsk);
  /* capture: ahead of PF2e's own listener on the link */
  document.addEventListener("click", (event) => {
    const hit = cardLink(event);
    if (!hit) return;
    const healer = hit.message.actor?.isOwner ? hit.message.actor : (game.user.getActiveTokens?.()[0]?.actor ?? game.user.character ?? null);
    if (!healer) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    battleMedicine({ healer, event }).catch((e) => warn("PF2e HUD | Battle Medicine", e));
  }, true);
}

/**
 * Treat Wounds by `healer` from the HUD, on the targeted patients: PF2e's own
 * action (its dialog, relabelled under Trueworld), the patients handed to the
 * seam so the immunity lands on them. Breath and Blood's window while it owns it.
 */
export async function treatWounds({ healer, event = null, statistic = null } = {}) {
  if (!healer) return null;
  const action = game.pf2e?.actions?.get?.("treat-wounds");
  if (!action) return null;
  const patients = [...(game.user?.targets ?? [])].map((tk) => tk.actor).filter(Boolean);
  return action.use({ actors: [healer], event: event ?? undefined, ...(statistic ? { statistic } : {}), ...(patients.length ? { medicine: { patients } } : {}) });
}
