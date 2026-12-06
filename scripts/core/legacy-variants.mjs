/**
 * GLUniverse Suite — puts back what the retired variant features rewrote.
 *
 * Trueworld and Level Ground (both removed in v2.30) wrote creatures' stored
 * numbers and kept the printed ones beside them:
 *
 *   - Trueworld's conversion: `tw.state` `{ sourceState, rawBackup }`, with
 *     every converted item marked `tw.itemConverted` and its printed values in
 *     `rawBackup.items`. Converting also took pf2e-flatten's modifier off and
 *     kept it in `rawBackup.legacyFlattenAll`.
 *   - Level Ground's Strip: `lvg.strip` `{ level, printed: { actor: [[path,
 *     value]], items: [[id, path, value]] } }`; its roles: `lvg.role`
 *     `{ role, printedMax }` plus marker items flagged `lvg.roleMarker`; and
 *     three rewrites of items as they arrived on an actor, each keeping what
 *     it replaced: `lvg.levelProf` `{ printed: [[ruleIndex, value]] }`,
 *     `lvg.battleForm` `{ printed: rules }`, `lvg.itemDC` `{ printed: html }`.
 *
 * Left alone, Flatfinder and Flatten Proficiency would take the level off
 * those numbers a second time. `restoreVariantData()` runs once, on the
 * authority GM's client at ready (`variantRestore` in the migration ledger), puts
 * every value back from those records, removes the records, and whispers the
 * GM what it did. World actors first, then unlinked tokens: a token whose
 * record was only inherited from its actor no longer carries it once the actor
 * is restored, so only a token converted on its own is written.
 *
 * The plans are pure (`twRevertPlan`, `lvgUnstripPlan`, `lvgItemRestore`);
 * tests/legacy-variants.test.mjs drives them. Nothing at import time.
 */

import { SUITE_ID, SETTING_MIGRATION, log, warn } from "./const.mjs";
import { isAuthority } from "./gm-authority.mjs";

const RESTORE_VERSION = 1;

/** Read a suite flag that may be stored nested (`tw: { state }`) or as a literal dotted key. */
export function readSuiteFlag(flags, key) {
  const scope = flags?.[SUITE_ID];
  if (!scope || typeof scope !== "object") return undefined;
  if (key in scope) return scope[key];
  return key.split(".").reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), scope);
}

/** Remove a suite flag through Foundry's own `unsetFlag`, as the features that wrote it did. */
async function unset(doc, key) {
  if (readSuiteFlag(doc?.flags, key) === undefined) return;
  await doc.unsetFlag(SUITE_ID, key);
}

/* ── pure plans ─────────────────────────────────────────────────────── */

const TW_ITEM_MARK = `flags.${SUITE_ID}.tw.itemConverted`;

/**
 * Trueworld's revert plan from a stored `rawBackup` (its `buildActorRevertPlan`,
 * kept verbatim in what it writes). `{ actorUpdate, itemUpdates }`, or null.
 */
export function twRevertPlan(rawBackup) {
  if (!rawBackup || typeof rawBackup !== "object") return null;
  const actorUpdate = {};
  if (rawBackup.hp) {
    actorUpdate["system.attributes.hp.max"] = rawBackup.hp.max;
    actorUpdate["system.attributes.hp.value"] = rawBackup.hp.value;
    if (rawBackup.hp.hardness != null) actorUpdate[rawBackup.hp.hardnessPath ?? "system.attributes.hardness"] = rawBackup.hp.hardness;
    if (rawBackup.hp.brokenThreshold != null) actorUpdate["system.attributes.hp.brokenThreshold"] = rawBackup.hp.brokenThreshold;
  }
  if (rawBackup.resistances) actorUpdate["system.attributes.resistances"] = rawBackup.resistances.map((r) => ({ ...r }));
  if (rawBackup.weaknesses) actorUpdate["system.attributes.weaknesses"] = rawBackup.weaknesses.map((w) => ({ ...w }));
  // `d20` was written with dotted keys and reads back expanded: flatten it to
  // paths, or its one `system` key would replace every other path here.
  const flat = (obj, prefix) => Object.entries(obj ?? {}).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" && !Array.isArray(v) ? flat(v, path) : [[path, v]];
  });
  for (const [path, val] of flat(rawBackup.d20, "")) {
    actorUpdate[path] = Array.isArray(val) ? val.map((v) => (v && typeof v === "object" ? { ...v } : v)) : val;
  }
  if (rawBackup.legacyFlattenAll) actorUpdate["system.customModifiers.all"] = rawBackup.legacyFlattenAll.map((m) => ({ ...m }));
  const itemUpdates = (rawBackup.items ?? []).filter((e) => e?._id).map((entry) => {
    const out = { _id: entry._id };
    if (entry.damageRolls) out["system.damageRolls"] = entry.damageRolls;
    if (entry.description !== undefined) out["system.description.value"] = entry.description;
    if (entry.bonus !== undefined) out["system.bonus.value"] = entry.bonus;
    if (entry.mod !== undefined) out["system.mod.value"] = entry.mod;
    if (entry.spellAtk !== undefined) out["system.spelldc.value"] = entry.spellAtk;
    if (entry.spellDc !== undefined) out["system.spelldc.dc"] = entry.spellDc;
    out[TW_ITEM_MARK] = false;
    return out;
  });
  return { actorUpdate, itemUpdates };
}

/** Level Ground's Unstrip plan from its `lvg.strip` record: `{ actor, items }`. */
export function lvgUnstripPlan(record) {
  const actor = {};
  for (const [path, value] of record?.printed?.actor ?? []) if (typeof path === "string") actor[path] = value;
  const byId = new Map();
  for (const [id, path, value] of record?.printed?.items ?? []) {
    if (typeof id !== "string" || typeof path !== "string") continue;
    const u = byId.get(id) ?? { _id: id };
    u[path] = value;
    byId.set(id, u);
  }
  return { actor, items: [...byId.values()] };
}

/**
 * What puts one item's Level Ground rewrites back, from its own flags and
 * stored data: `{ "system.rules"?, "system.description.value"?, flags: [keys] }`,
 * or null when the item carries none.
 */
export function lvgItemRestore(itemData) {
  const flags = itemData?.flags;
  const out = {};
  const keys = [];
  let rules = null;
  const lp = readSuiteFlag(flags, "lvg.levelProf");
  if (lp) {
    keys.push("lvg.levelProf");
    rules = (itemData.system?.rules ?? []).map((r) => (r && typeof r === "object" ? { ...r } : r));
    for (const [i, value] of Array.isArray(lp.printed) ? lp.printed : []) {
      if (Number.isInteger(i) && rules[i] && typeof rules[i] === "object") rules[i].value = value;
    }
  }
  const bf = readSuiteFlag(flags, "lvg.battleForm");
  if (bf) {
    keys.push("lvg.battleForm");
    if (Array.isArray(bf.printed)) rules = bf.printed.map((r) => (r && typeof r === "object" ? { ...r } : r));
  }
  if (rules) out["system.rules"] = rules;
  const dc = readSuiteFlag(flags, "lvg.itemDC");
  if (dc) {
    keys.push("lvg.itemDC");
    if (typeof dc.printed === "string") out["system.description.value"] = dc.printed;
  }
  if (!keys.length) return null;
  return { ...out, flags: keys };
}

/* ── the world ──────────────────────────────────────────────────────── */

/** Put one actor back. Returns the list of what it restored (empty when nothing). */
async function restoreActor(actor) {
  const done = [];
  const opts = {};

  // Both a Trueworld conversion and a Level Ground Strip: each record's "printed"
  // numbers are whatever the other left, and which ran first is not recorded.
  // Nothing is touched and both records are kept; the GM is told to check it.
  const tw = readSuiteFlag(actor.flags, "tw.state");
  const stripped = readSuiteFlag(actor.flags, "lvg.strip");
  if (tw && typeof tw === "object" && tw.rawBackup && stripped && typeof stripped === "object") return ["held"];

  // Trueworld's conversion.
  if (tw && typeof tw === "object") {
    const plan = (tw.sourceState === "converted" || tw.sourceState === "converting") ? twRevertPlan(tw.rawBackup) : null;
    if (plan) {
      const first = { ...plan.actorUpdate };
      const value = first["system.attributes.hp.value"];
      delete first["system.attributes.hp.value"];
      if (Object.keys(first).length) await actor.update(first, opts);
      // PF2e clamps an incoming value against the maximum the actor has at that
      // moment, so the value goes in a second update, after the maximum.
      if (value !== undefined) await actor.update({ "system.attributes.hp.value": value }, { ...opts, allowHPOverage: true });
      const items = plan.itemUpdates.filter((u) => actor.items?.has?.(u._id));
      if (items.length) await actor.updateEmbeddedDocuments("Item", items, opts);
      done.push("trueworld");
    }
    await unset(actor, "tw.state");
  }

  // Level Ground's role: the printed maximum back, the markers gone.
  const role = readSuiteFlag(actor.flags, "lvg.role");
  if (role && typeof role === "object") {
    const max = Number(role.printedMax);
    if (Number.isFinite(max) && max > 0) {
      const hp = actor.system?.attributes?.hp ?? {};
      const wasFull = Number(hp.value) >= Number(hp.max);
      await actor.update({ "system.attributes.hp.max": max }, opts);
      const now = Number(actor.system?.attributes?.hp?.max) || max;
      await actor.update({ "system.attributes.hp.value": wasFull ? now : Math.min(Number(hp.value) || 0, now) }, { ...opts, allowHPOverage: true });
    }
    await unset(actor, "lvg.role");
    done.push("role");
  }
  const markers = (actor.items?.contents ?? []).filter((i) => readSuiteFlag(i.flags, "lvg.roleMarker") != null);
  if (markers.length) await actor.deleteEmbeddedDocuments("Item", markers.map((i) => i.id), opts);

  // Level Ground's Strip.
  if (stripped && typeof stripped === "object") {
    const plan = lvgUnstripPlan(stripped);
    if (Object.keys(plan.actor).length) await actor.update(plan.actor, opts);
    const items = plan.items.filter((u) => actor.items?.has?.(u._id));
    if (items.length) await actor.updateEmbeddedDocuments("Item", items, opts);
    await unset(actor, "lvg.strip");
    done.push("strip");
  }

  // Level Ground's item rewrites (on any actor, characters included).
  const itemUpdates = [];
  const flagged = [];
  for (const item of actor.items?.contents ?? []) {
    const r = lvgItemRestore(item.toObject ? item.toObject() : item);
    if (!r) continue;
    const { flags, ...paths } = r;
    if (Object.keys(paths).length) itemUpdates.push({ _id: item.id, ...paths });
    flagged.push([item, flags]);
  }
  if (itemUpdates.length) await actor.updateEmbeddedDocuments("Item", itemUpdates, opts);
  for (const [item, keys] of flagged) for (const k of keys) await unset(item, k);
  if (flagged.length) done.push("items");
  return done;
}

/** PF2e's own Proficiency without Level, which Trueworld and Level Ground switched on. */
function nativePwol() {
  try { return game.settings.get("pf2e", "proficiencyVariant") === true; } catch { return false; }
}

/** Every unlinked token's synthetic actor, scene by scene. */
function syntheticActors() {
  const out = [];
  for (const scene of game.scenes?.contents ?? []) {
    for (const token of scene.tokens?.contents ?? []) {
      if (token.actorLink || !token.actor) continue;
      out.push(token.actor);
    }
  }
  return out;
}

const touched = (actor) =>
  readSuiteFlag(actor.flags, "tw.state") != null || readSuiteFlag(actor.flags, "lvg.strip") != null ||
  readSuiteFlag(actor.flags, "lvg.role") != null ||
  (actor.items?.contents ?? []).some((i) => ["lvg.levelProf", "lvg.battleForm", "lvg.itemDC", "lvg.roleMarker"].some((k) => readSuiteFlag(i.flags, k) != null));

/**
 * Restore every actor the retired variants rewrote. Runs once per world on the
 * active GM's client (`force` runs it again, from the api). Resolves to the
 * number of actors written.
 */
export async function restoreVariantData({ force = false } = {}) {
  /* the authority GM, never the stream login: the whisper below is the GM's to read */
  if (!game.user?.isGM || !isAuthority()) return 0;
  const ledger = game.settings.get(SUITE_ID, SETTING_MIGRATION) ?? {};
  if (!force && (ledger.variantRestore ?? 0) >= RESTORE_VERSION) return 0;

  const rows = [];
  let failed = false;
  for (const actor of [...(game.actors?.contents ?? []), ...syntheticActors()]) {
    if (!touched(actor)) continue;
    try {
      const done = await restoreActor(actor);
      if (done.length) rows.push({ name: actor.token ? `${actor.name} (${actor.token.parent?.name ?? "token"})` : actor.name, done });
    } catch (e) {
      failed = true;
      warn(`legacy restore: ${actor.name} could not be restored`, e);
    }
  }
  if (!failed) await game.settings.set(SUITE_ID, SETTING_MIGRATION, { ...ledger, variantRestore: RESTORE_VERSION });
  const held = rows.filter((r) => r.done.includes("held"));
  const restored = rows.filter((r) => !r.done.includes("held"));
  if (rows.length) {
    log(`Restored ${restored.length} actor(s) from Trueworld / Level Ground records; ${held.length} held for the GM.`);
    const t = (k, d) => (d ? game.i18n.format(k, d) : game.i18n.localize(k));
    const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    const list = (rs) => `<ul>${rs.map((r) => `<li>${esc(r.name)} <em>${esc(r.done.map((d) => t(`GLS.legacyRestore.kind.${d}`)).join(", "))}</em></li>`).join("")}</ul>`;
    await ChatMessage.create({
      content: `<p><strong>${esc(t("GLS.legacyRestore.title"))}</strong></p>${restored.length ? `<p>${esc(t("GLS.legacyRestore.body", { n: restored.length }))}</p>${list(restored)}` : ""}${held.length ? `<p>${esc(t("GLS.legacyRestore.heldBody", { n: held.length }))}</p>${list(held)}` : ""}<p>${esc(t("GLS.legacyRestore.flatten"))}</p>${nativePwol() ? `<p>${esc(t("GLS.legacyRestore.nativePwol"))}</p>` : ""}`,
      whisper: [game.user.id],
      speaker: { alias: "GLUniverse Suite" },
    });
  }
  return restored.length;
}
