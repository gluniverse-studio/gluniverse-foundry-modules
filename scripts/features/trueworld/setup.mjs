/**
 * Trueworld PF2e v2.0 — world readiness, PWL check and conflict guards.
 *
 * Trueworld builds on PF2e's native Proficiency Without Level setting
 * (`-2 / +2 / +4 / +6 / +8`) and warns the active GM if overlapping suite
 * variant rules (`level-ground`, `breath-and-blood`, `vr-lasting-wounds`,
 * `vr-boss-creatures`) are enabled simultaneously.
 */

import { Suite } from "../../core/registry.mjs";
import { CONFLICTS, PWOL } from "./constants.mjs";
import { countLegacyFlattenActors, migrateLegacyFlattenModifiers, unconvertedWorldActors } from "./actors.mjs";
import { collectEventLog } from "./damage.mjs";
import { isAuthority, seesTruth } from "../../core/gm-authority.mjs";

const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));

const pf2eSetting = (key) => {
  try {
    return game.settings.get("pf2e", key);
  } catch {
    return undefined;
  }
};

const RANK_NAMES = ["untrained", "trained", "expert", "master", "legendary"];

/** What a conflict does at the table, where the bare warning would leave the GM guessing.
 *  Breath and Blood takes Treat Wounds and Battle Medicine over (its own window, Resolve
 *  Points), so Trueworld's medicine reaches the table only through that window. */
const CONFLICT_DETAIL = Object.freeze({ "breath-and-blood": "GLTW.setup.conflictMedicine" });

export function setupModel() {
  const enabled = pf2eSetting(PWOL.enabled) === true;
  const modifiers = PWOL.modifiers.map(([key, want], i) => {
    const value = Number(pf2eSetting(key));
    return { key, rank: RANK_NAMES[i], value, want, ok: value === want };
  });
  const pwolOk = enabled && modifiers.every((m) => m.ok);
  const conflicts = CONFLICTS.filter((id) => {
    try {
      return Suite.enabled(id);
    } catch {
      return false;
    }
  }).map((id) => ({ id, title: t(Suite.get(id)?.title ?? id), ...(CONFLICT_DETAIL[id] ? { detail: t(CONFLICT_DETAIL[id]) } : {}) }));

  const unconverted = unconvertedWorldActors().length;
  const legacyFlattenCount = countLegacyFlattenActors();
  const events = collectEventLog();

  return {
    pwol: { enabled, modifiers, ok: pwolOk },
    conflicts,
    unconverted,
    legacyFlattenCount,
    events,
    problems: !pwolOk || conflicts.length > 0,
  };
}

export async function enablePwl() {
  if (!game.user?.isGM) return;
  // Migrate any legacy pf2e-flatten modifiers before enabling native PWL so level is never subtracted twice.
  await migrateLegacyFlattenModifiers();
  await game.settings.set("pf2e", PWOL.enabled, true);
  for (const [key, value] of PWOL.modifiers) {
    if (Number(pf2eSetting(key)) !== value) {
      await game.settings.set("pf2e", key, value);
    }
  }
  ui.notifications?.info(t("GLTW.setup.pwlEnabled"));
}

export async function promptSetup(openWindow) {
  if (!isAuthority()) return;
  // Always clean up legacy pf2e-flatten modifiers on ready even if PWL is already configured (S1).
  await migrateLegacyFlattenModifiers();
  // The warnings and the dialog are the GM's, never the broadcast: the stream
  // login can be the authority when it is the only GM online, and still shows none.
  if (!seesTruth()) return;
  const model = setupModel();
  if (!model.problems) return;

  for (const c of model.conflicts) {
    ui.notifications?.warn(`${t("GLTW.setup.conflictWarn", { feature: c.title })}${c.detail ? ` ${c.detail}` : ""}`, { permanent: true });
  }

  const lines = [];
  if (!model.pwol.ok) lines.push(`<p>${t("GLTW.setup.pwlOff")}</p>`);
  for (const c of model.conflicts) lines.push(`<p>${t("GLTW.setup.conflictWarn", { feature: c.title })}${c.detail ? ` ${c.detail}` : ""}</p>`);

  const DialogV2 = foundry.applications?.api?.DialogV2;
  if (!DialogV2) return;
  const buttons = [];
  if (!model.pwol.ok) {
    buttons.push({ action: "enable", label: t("GLTW.setup.enablePwl"), icon: "fa-solid fa-wrench", default: true });
  }
  buttons.push({ action: "open", label: t("GLTW.setup.openSetup"), icon: "fa-solid fa-compass" });
  buttons.push({ action: "later", label: t("GLTW.setup.later") });

  const choice = await DialogV2.wait({
    window: { title: t("GLTW.setup.promptTitle"), icon: "fa-solid fa-compass" },
    classes: ["gltw-dialog-frame"],
    content: `<div class="gltw-dialog-note">${lines.join("")}</div>`,
    buttons,
    rejectClose: false,
  });
  if (choice === "enable") await enablePwl();
  if (choice === "open") openWindow?.("setup");
}
