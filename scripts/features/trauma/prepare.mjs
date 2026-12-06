/**
 * Trauma — data preparation on PF2e characters.
 *
 * One wrapper on `CharacterPF2e#prepareDerivedData`:
 *   - before PF2e builds its statistics, the Trauma 3+ penalties go in as real
 *     synthetic modifiers (−1 on `ac` and `saving-throw`, −5 on `all-speeds`),
 *     so AC, every save and every Speed carry them as PF2e's own modifiers;
 *   - after, `sealPrepared` (vitality.mjs) puts the ceiling on the prepared
 *     Hit Points and Trauma-Doomed on the dying maximum.
 *
 * Prepared data only: nothing here writes a document. Because PF2e's prepared
 * `hp.max` is then the ceiling, PF2e's own healing (`calculateHealthDelta`)
 * and `CreaturePF2e#_preUpdate` already stop Hit Points there.
 */

import { warn } from "../../core/const.mjs";
import { MIXED, registerWrapper } from "../../core/wrapper.mjs";
import { PENALTY_SLUG, SPEED_SLUG } from "./constants.mjs";
import { penaltiesOf, readState } from "./rules.mjs";
import { sealPrepared } from "./vitality.mjs";

export const PREPARE_TARGET = "CONFIG.PF2E.Actor.documentClasses.character.prototype.prepareDerivedData";

const t = (key) => globalThis.game?.i18n?.localize?.(key) ?? key;

function push(actor, selector, data) {
  const mods = actor?.synthetics?.modifiers;
  if (!mods) return;
  const list = (mods[selector] ??= []);
  if (list.some((fn) => fn?.glTrauma === data.slug)) return;
  const Mod = globalThis.game?.pf2e?.Modifier;
  const factory = () => (Mod ? new Mod(data) : { ...data, enabled: true, ignored: false });
  factory.glTrauma = data.slug;
  list.push(factory);
}

/** The Trauma 3+ penalties as PF2e synthetics. Exported for the check tool. */
export function injectPenalties(actor) {
  if (actor?.type !== "character") return false;
  const p = penaltiesOf(readState(actor.flags).trauma);
  if (!p.on) return false;
  const label = t("GLTR.penalty.label");
  for (const sel of ["ac", "saving-throw"]) push(actor, sel, { slug: PENALTY_SLUG, label, modifier: p.acSave, type: "untyped" });
  push(actor, "all-speeds", { slug: SPEED_SLUG, label, modifier: p.speed, type: "untyped" });
  return true;
}

function prepareDerivedWrapper(wrapped, ...args) {
  try {
    injectPenalties(this);
  } catch (error) {
    warn("trauma | could not add the Trauma penalties", error);
  }
  const res = wrapped(...args);
  try {
    sealPrepared(this);
  } catch (error) {
    warn("trauma | could not put the ceiling on Hit Points", error);
  }
  return res;
}

/** Install the wrapper. True when it took. */
export function installPrepare() {
  try {
    registerWrapper(PREPARE_TARGET, prepareDerivedWrapper, MIXED);
    return true;
  } catch (error) {
    warn("trauma | could not wrap CharacterPF2e#prepareDerivedData", error);
    return false;
  }
}

