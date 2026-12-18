import { SUITE_ID } from "../../core/const.mjs";
import { seesTruth } from "../../core/gm-authority.mjs";
import { escapeHTML } from "../../core/util.mjs";
import { combine, durationOf, fold, L, rulesOf, signature, validate } from "./model.mjs";

export const LIBRARY = "cs.library";
const ACTIVE = "cs.active";
const AUTHORED = "cs.authored";
export const library = () => game.settings.get(SUITE_ID, LIBRARY) ?? [];
export const statusOf = item => item?.getFlag?.(SUITE_ID, ACTIVE);
export const authored = actor => actor?.getFlag?.(SUITE_ID, AUTHORED) ?? [];
export const effects = actor => (actor.itemTypes?.effect ?? []).filter(e => !e.isExpired && statusOf(e));
const queues = new Map();

function serial(key, operation) {
  const task = (queues.get(key) ?? Promise.resolve()).catch(() => {}).then(operation);
  queues.set(key, task);
  return task.finally(() => { if (queues.get(key) === task) queues.delete(key); });
}

function requireGM() {
  if (!seesTruth()) throw new Error(L("gmOnly"));
}

export function remember(definition, { edit = false } = {}) {
  return serial(LIBRARY, async () => {
    requireGM();
    const rows = library();
    const { start, ...d } = definition;
    const problem = validate(d);
    if (problem) throw new Error(L(problem));
    const match = rows.find(r => signature(r) === signature(d));
    d.id = (edit ? d.id : match?.id ?? d.id) || foundry.utils.randomID();
    if (rows.some(r => r.id !== d.id && fold(r.name) === fold(d.name) && signature(d) !== signature(r))) {
      ui.notifications.warn(L("collision", { name: d.name }));
    }
    await game.settings.set(SUITE_ID, LIBRARY, [d, ...rows.filter(r => r.id !== d.id)]);
    return d;
  });
}

export function sourceOf(d, count, starting) {
  return {
    type: "effect", name: d.name, img: "systems/pf2e/icons/default-icons/effect.svg",
    flags: { [SUITE_ID]: { cs: { active: { definition: d, starting } } } },
    system: {
      slug: "glcs-" + d.id.toLowerCase(), level: { value: 0 },
      description: { value: escapeHTML(d.note).replaceAll("\n", "<br>"), gm: "" },
      duration: durationOf(d.duration), rules: rulesOf(d), unidentified: d.hidden,
      tokenIcon: { show: false }, fromSpell: false,
      badge: count == null ? null : { type: "counter", min: 1, max: d.cap, value: count, loop: false, labels: null },
    },
  };
}

// Let the installed system validate advanced rules against their actual host
// before a replacement can remove an existing effect.
export function preflight(actor, d) {
  const problem = validate(d);
  if (problem) throw new Error(L(problem));
  const RuleElements = game.pf2e?.RuleElements;
  if (!RuleElements?.fromOwnedItem || !(d.rules.length || d.modifiers.length)) return;
  const source = sourceOf({ ...d, id: d.id ?? "preview" }, d.count, false);
  const item = new CONFIG.Item.documentClass(source, { parent: actor });
  const rules = RuleElements.fromOwnedItem({ parent: item, suppressWarnings: false });
  if (rules.length !== source.system.rules.length || rules.some(rule => rule.invalid || rule.validationFailures?.joint)) {
    throw new Error(L("badRule"));
  }
}

async function chooseRevision(name) {
  return foundry.applications.api.DialogV2.wait({
    window: { title: L("different") }, rejectClose: false, modal: true,
    content: "<p>" + escapeHTML(L("version", { name })) + "</p>",
    buttons: [
      { action: "keep", label: L("keep"), default: true, callback: () => "keep" },
      { action: "replace", label: L("replaceDef"), callback: () => "replace" },
      { action: "cancel", label: L("cancel"), callback: () => null },
    ],
  });
}

export function applyStatus(actor, incoming, amount = incoming.count, { starting = false } = {}) {
  return serial(actor.uuid, async () => {
    requireGM();
    let d = incoming;
    const current = effects(actor).find(e => statusOf(e).definition.id === d.id);
    const active = statusOf(current);
    if (active && starting && !active.starting) {
      ui.notifications.warn(L("manual", { name: d.name }));
      return;
    }
    if (active && !starting && signature(active.definition) !== signature(d)) {
      const choice = await chooseRevision(d.name);
      if (choice !== "keep" && choice !== "replace") return;
      if (choice === "keep") d = active.definition;
    }
    preflight(actor, d);
    const count = combine(d, starting ? null : current?.system.badge?.value, amount);
    if (current && signature(active.definition) === signature(d)) {
      const start = { value: game.time.worldTime, initiative: actor.combatant?.initiative ?? game.combat?.combatant?.initiative ?? null };
      return current.update({ "system.start": start, ...(count == null ? {} : { "system.badge.value": count }) });
    }
    const source = sourceOf(d, count, starting || !!active?.starting);
    const [created] = await actor.createEmbeddedDocuments("Item", [source]);
    if (!created) throw new Error(L("failed"));
    if (current) await current.delete();
    return created;
  });
}

export function adjust(actor, id, step) {
  return serial(actor.uuid, async () => {
    requireGM();
    const item = effects(actor).find(e => e.id === id);
    if (!item) return;
    if (!step) return item.delete();
    if (item.system.badge) return step > 0 ? item.increase() : item.decrease();
  });
}

export async function importSetup(actor, definitions, mode) {
  requireGM();
  const old = authored(actor);
  const next = mode === "replaceAll" ? [] : [...old];
  const starts = [];
  for (const d of definitions) preflight(actor, d);
  for (const d of definitions) {
    const index = next.findIndex(r => fold(r.name) === fold(d.name));
    if (mode === "appendOnly" && index >= 0) continue;
    const entry = { ...await remember(d), start: d.start };
    if (index >= 0) next[index] = entry;
    else next.push(entry);
    if (entry.start) starts.push(entry);
  }
  if (!old.length && !next.length) return;
  const removed = effects(actor).filter(item => {
    const { definition, starting } = statusOf(item);
    return starting && !next.some(d => d.start && d.id === definition.id);
  });
  if (removed.length) await actor.deleteEmbeddedDocuments("Item", removed.map(i => i.id));
  await actor.setFlag(SUITE_ID, AUTHORED, next);
  for (const d of starts) await applyStatus(actor, d, d.count, { starting: true });
}
