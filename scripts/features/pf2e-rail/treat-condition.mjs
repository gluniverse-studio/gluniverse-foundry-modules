/**
 * PF2e HUD — Treat Condition, from the Medic's drawer.
 *
 * Player Core 2's Treat Condition (2 actions, healing, manipulate; healer's
 * tools): "Attempt a counteract check against the condition using your
 * Medicine modifier as your counteract modifier and the condition's source
 * to determine the DC." Critical success reduces the condition by 2, success
 * by 1, critical failure increases it by 1. PF2e automates none of it, and
 * the source's DC and counteract rank are only the GM's to know.
 *
 * So the HUD rolls the check and writes nothing: it rolls Medicine through
 * PF2e's own Statistic (`action:treat-condition`, `counteract`), tags the
 * message with what was treated (`TC_FLAG`: patient, condition, its value
 * then), and the GM's copy of that chat card carries a strip (`tcStrip`)
 * with the four answers. The GM compares the check with the source and
 * presses one; the HUD applies it with PF2e's own `decreaseCondition` /
 * `increaseCondition` and stamps the strip done, once.
 *
 * `tcStrip` is pure; the rest touches Foundry.
 */
import { SUITE_ID, warn } from "../../core/const.mjs";
import { escapeHTML as esc } from "../../core/util.mjs";
import { seesTruth } from "../../core/gm-authority.mjs";
import { TREATABLE } from "./medic.mjs";

export const TC_FLAG = "med.tc";
export const TC_DONE = "med.tcDone";
/** The GM's answers, and what each does to the condition's value. */
export const TC_ANSWERS = Object.freeze([["crit", -2], ["success", -1], ["none", 0], ["critFail", 1]]);

const t = (k, d) => (d ? game.i18n.format(k, d) : game.i18n.localize(k));

/** Roll Treat Condition as the healer, on `patient`'s `cond` ({ slug, name,
 *  value }). Returns the message, or null. */
export async function rollTreatCondition({ healer, patient, cond, event = null } = {}) {
  const stat = healer?.skills?.medicine;
  if (!stat?.roll || !patient || !cond) return null;
  const label = t("GLRAIL.medic.tcLabel", { name: cond.name, value: cond.value ?? "", patient: patient.name });
  let message = null;
  await stat.roll({
    event, label, title: label, traits: ["healing", "manipulate"],
    extraRollOptions: ["action:treat-condition", "counteract", `treat-condition:${cond.slug}`],
    callback: (_roll, _outcome, msg) => { message = msg ?? null; },
  });
  if (message?.setFlag) {
    try { await message.setFlag(SUITE_ID, TC_FLAG, { healer: healer.uuid, patient: patient.uuid, slug: cond.slug, name: cond.name, value: cond.value ?? null }); }
    catch (e) { warn("PF2e HUD | treat condition flag", e); }
  }
  return message;
}

/** The flag is written by the healer's client: the condition is named from
 *  its slug, one of TREATABLE, never from the words the flag carries, so the
 *  strip says what a press will change. */
const treatable = (flag) => TREATABLE.includes(flag?.slug);
const condName = (slug) => slug.charAt(0).toUpperCase() + slug.slice(1);

/** The GM's strip on the roll's card: the four answers, or what was applied. */
export function tcStrip(flag, done, tr) {
  if (!treatable(flag)) return "";
  const head = tr("GLRAIL.medic.tcGmHead", { name: condName(flag.slug), value: flag.value ?? "", patient: flag.patientName ?? "" });
  if (done) return `<div class="gph-tcgm is-done"><b>${esc(head)}</b><span>${esc(tr("GLRAIL.medic.tcGmDone", { what: tr(`GLRAIL.medic.tcGm.${done}`) }))}</span></div>`;
  return `<div class="gph-tcgm"><b>${esc(head)}</b><span>${esc(tr("GLRAIL.medic.tcGmHint"))}</span><div class="gph-tcgm-b">${TC_ANSWERS.map(([k]) => `<button type="button" data-tc-apply="${k}">${esc(tr(`GLRAIL.medic.tcGm.${k}`))}</button>`).join("")}</div></div>`;
}

/** Messages whose answer is being applied on this client: TC_DONE lands
 *  only after the condition's update, so a second press in between would
 *  pass the check and apply the answer twice. */
const applying = new Set();

/** Apply a GM's answer to the patient's condition, once. */
async function apply(message, key) {
  const flag = message.getFlag(SUITE_ID, TC_FLAG);
  if (!treatable(flag) || message.getFlag(SUITE_ID, TC_DONE) || applying.has(message.id)) return;
  applying.add(message.id);
  try {
    const patient = await fromUuid(flag.patient).catch(() => null);
    const actor = patient?.actor ?? patient;
    const step = TC_ANSWERS.find(([k]) => k === key)?.[1] ?? 0;
    if (actor && step < 0) for (let i = 0; i < -step; i++) await actor.decreaseCondition?.(flag.slug);
    if (actor && step > 0) await actor.increaseCondition?.(flag.slug);
    await message.setFlag(SUITE_ID, TC_DONE, key);
  } finally { applying.delete(message.id); }
}

/** The strip on the GM's copy of a Treat Condition card (never the stream login's). */
export function installTreatCondition() {
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const flag = message?.getFlag?.(SUITE_ID, TC_FLAG);
    if (!flag || !seesTruth()) return;
    const el = html instanceof HTMLElement ? html : html?.[0];
    if (!el || el.querySelector(".gph-tcgm")) return;
    const box = document.createElement("div");
    box.innerHTML = tcStrip({ ...flag, patientName: fromUuidSync?.(flag.patient)?.name ?? "" }, message.getFlag(SUITE_ID, TC_DONE), t);
    const strip = box.firstElementChild;
    if (!strip) return;
    strip.addEventListener("click", (e) => {
      const b = e.target.closest("[data-tc-apply]");
      if (b) apply(message, b.dataset.tcApply).catch((err) => warn("PF2e HUD | treat condition", err));
    });
    (el.querySelector(".message-content") ?? el).append(strip);
  });
}
