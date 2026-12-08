/**
 * Solo Monsters — the turn order.
 *
 *   AUTHORITY, on every forward turn change: states that end at a solo's turn
 *     boundary switch off, the legendary pool refreshes at the start of its
 *     turn, recharges that came back are announced to the GMs, and a solo
 *     joining a combat gets its gauge on the rail.
 *   EVERY GM WHO SEES THE TRUTH: at the end of each other creature's turn,
 *     the legendary prompt (prompt.mjs). The prompt writes nothing until the
 *     GM presses an option, and the press re-checks the pool from the stored
 *     state, so two GMs pressing at once spend one action, not two.
 *   AUTHORITY, at combat end: ask whether to undo the phases a solo entered.
 */

import { SUITE_ID, warn } from "../../core/const.mjs";
import { escapeHTML } from "../../core/util.mjs";
import { isAuthority, seesTruth } from "../../core/gm-authority.mjs";
import { SETTINGS } from "./constants.mjs";
import { canSpendLegendary, rechargesAtTurnStart, refreshLegendary, spendLegendary, statesAtBoundary, turnKeyOf } from "./rules.mjs";
import {
  appliedOf, conditionsOf, ensureGauge, hpOf, isSolo, liveOf, mutateLive, profileOf, rail, resetEncounter, soloCombatants, whisperGMs,
} from "./store.mjs";
import { promptModel } from "./view.mjs";
import { clearPrompts, showPrompts } from "./prompt.mjs";

const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const setting = (key, d) => { try { return game.settings.get(SUITE_ID, key); } catch { return d; } };

let _active = () => false;

function brokenOf(combatant) {
  try { return !!rail()?.guardBroken(combatant); } catch { return false; }
}

async function authorityTurn(combat, changed, options) {
  if (!isAuthority() || options?.direction < 0) return;
  const prev = combat.previous ?? {};
  const roundAdvanced = typeof changed.round === "number" && changed.round > (prev.round ?? 0);
  for (const s of soloCombatants(combat)) {
    const profile = profileOf(s.actor);
    await mutateLive(s, async (live) => {
      let next = live;
      let dirty = false;
      if (prev.combatantId === s.id) {
        const r = statesAtBoundary(profile, next, "turn-end", turnKeyOf(prev.round, s.id));
        if (r) { next = r; dirty = true; }
      }
      if (roundAdvanced) {
        const r = statesAtBoundary(profile, next, "round-end");
        if (r) { next = r; dirty = true; }
      }
      if (combat.combatant?.id === s.id) {
        const key = turnKeyOf(combat.round, s.id);
        const a = statesAtBoundary(profile, next, "turn-start", key);
        if (a) { next = a; dirty = true; }
        const b = refreshLegendary(profile, next, key);
        if (b) { next = b; dirty = true; }
        const c = rechargesAtTurnStart(next, combat.round);
        if (c) {
          next = c.live;
          dirty = true;
          const names = c.ready.map((id) => profile.abilities.find((x) => x.id === id)?.name ?? id);
          await whisperGMs(s.actor, L("GLSOLO.chat.ready", { names: names.join(", ") }));
        }
      }
      return dirty ? next : null;
    });
  }
}

/** The prompts for the turn that just ended, on this GM's screen. */
function promptsFor(combat) {
  const prev = combat.previous ?? {};
  if (!prev.combatantId) return [];
  const ended = combat.combatants.get(prev.combatantId);
  const endedKey = turnKeyOf(prev.round, prev.combatantId);
  const out = [];
  for (const s of soloCombatants(combat)) {
    if (s.defeated || (hpOf(s.actor)?.value ?? 1) <= 0) continue;
    const profile = profileOf(s.actor);
    if (!profile.legendary) continue;
    const check = canSpendLegendary(profile, liveOf(s), {
      endedKey, endedIsSelf: prev.combatantId === s.id, ownTurnNow: combat.combatant?.id === s.id,
      broken: brokenOf(s), conditions: conditionsOf(s.actor),
    });
    const m = promptModel({ combatantId: s.id, name: s.name, img: s.img ?? s.actor.img, profile, check, endedName: ended?.name ?? "", endedKey });
    if (m) out.push(m);
  }
  return out;
}

function onUpdateCombat(combat, changed, options) {
  if (!_active() || !combat?.started) return;
  if (!("turn" in changed) && !("round" in changed)) return;
  authorityTurn(combat, changed, options).catch((e) => warn("pf2e-solo | turn", e));
  if (!seesTruth()) return;
  if (options?.direction < 0) { clearPrompts(); return; }
  showPrompts(promptsFor(combat));
}

/* ── Spending one ────────────────────────────────────────────────────── */

const norm = (s) => String(s ?? "").trim().toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Do the option: a movement is announced, a Strike rolled at its penalty, an ability posted. */
async function perform(combatant, option) {
  const actor = combatant.actor;
  if (option.kind === "strike") {
    const strike = (actor.system?.actions ?? []).find((a) => norm(a.item?.name ?? a.label) === norm(option.ref));
    if (!strike?.variants?.[0]?.roll) { ui.notifications?.warn(L("GLSOLO.notify.noStrike", { name: option.ref })); return false; }
    const Modifier = game.pf2e?.Modifier;
    const modifiers = Modifier && option.penalty ? [new Modifier({ slug: "legendary-action", label: L("GLSOLO.legendary.modifier"), modifier: option.penalty, type: "untyped" })] : [];
    await strike.variants[0].roll({ modifiers });
    return true;
  }
  if (option.kind === "item") {
    const item = actor.items.find((i) => norm(i.name) === norm(option.ref));
    if (!item) { ui.notifications?.warn(L("GLSOLO.notify.noItem", { name: option.ref })); return false; }
    const ability = profileOf(actor).abilities.find((a) => a.id === norm(option.ref));
    if (ability?.recharge && liveOf(combatant).recharge[ability.id]) {
      ui.notifications?.warn(L("GLSOLO.notify.notReadyShort", { name: item.name }));
      return false;
    }
    await item.toMessage?.(undefined, { create: true });
    return true;
  }
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor, token: combatant.token }),
    content: `<p class="glsolo-chat">${L("GLSOLO.chat.legendaryMove", { name: escapeHTML(combatant.name), action: escapeHTML(option.label) })}</p>`,
  });
  return true;
}

export async function spendFromPrompt(combatantId, optionId, endedKey) {
  const combat = game.combat;
  const s = combat?.combatants?.get(combatantId);
  if (!s || !seesTruth()) return false;
  const profile = profileOf(s.actor);
  const option = profile.legendary?.options.find((o) => o.id === optionId);
  if (!option) return false;
  const check = canSpendLegendary(profile, liveOf(s), {
    endedKey, endedIsSelf: endedKey.endsWith(`:${s.id}`), ownTurnNow: combat.combatant?.id === s.id,
    broken: brokenOf(s), conditions: conditionsOf(s.actor),
  });
  if (!check.ok) { ui.notifications?.warn(L(`GLSOLO.blocker.${check.reason}`)); return false; }
  const done = await perform(s, option);
  if (!done) return false;
  await mutateLive(s, (live) => {
    const again = canSpendLegendary(profile, live, { endedKey, ownTurnNow: combat.combatant?.id === s.id });
    return again.ok ? spendLegendary(profile, live, { endedKey, fromCarry: again.fromCarry }) : null;
  });
  rail()?.refresh?.();
  return true;
}

/** The console's −1/+1: a GM correcting the pool by hand. */
export function adjustLegendary(combatant, delta) {
  const profile = profileOf(combatant.actor);
  if (!profile.legendary) return null;
  return mutateLive(combatant, (live) => {
    const left = live.legendary.left === null ? profile.legendary.pool : live.legendary.left;
    return { ...live, legendary: { ...live.legendary, left: Math.max(0, Math.min(profile.legendary.pool, left + delta)) } };
  });
}

/** The console's "Legendary action now": the prompt for the turn in progress, on demand. */
export function promptNow(combatant) {
  const combat = combatant.combat;
  if (!combat) return;
  const profile = profileOf(combatant.actor);
  const endedKey = turnKeyOf(combat.round, combat.combatant?.id);
  const check = canSpendLegendary(profile, liveOf(combatant), {
    endedKey, endedIsSelf: combat.combatant?.id === combatant.id, broken: brokenOf(combatant), conditions: conditionsOf(combatant.actor),
  });
  const m = promptModel({ combatantId: combatant.id, name: combatant.name, img: combatant.img ?? combatant.actor.img, profile, check, endedName: combat.combatant?.name ?? "", endedKey });
  if (m) showPrompts([m], { append: true });
  else ui.notifications?.info(L(`GLSOLO.blocker.${check.reason ?? "none"}`));
}

/* ── Joining and leaving ─────────────────────────────────────────────── */

function onCreateCombatant(combatant) {
  if (!_active() || !isAuthority() || !combatant?.actor || !isSolo(combatant.actor)) return;
  ensureGauge(combatant).catch((e) => warn("pf2e-solo | gauge", e));
}

function onCombatStart(combat) {
  if (!_active() || !isAuthority()) return;
  for (const s of soloCombatants(combat)) ensureGauge(s).catch((e) => warn("pf2e-solo | gauge", e));
}

async function onDeleteCombat(combat) {
  clearPrompts();
  if (!_active() || !isAuthority() || setting(SETTINGS.resetPrompt, true) === false) return;
  const actors = [...new Map(soloCombatants(combat).map((c) => [c.actor.uuid, c.actor])).values()].filter((a) => appliedOf(a).length);
  for (const actor of actors) {
    const DialogV2 = foundry.applications?.api?.DialogV2;
    if (!DialogV2) return;
    const names = appliedOf(actor).map((e) => profileOf(actor).phases.find((p) => p.id === e.phase)?.name ?? e.phase).join(", ");
    const reset = await DialogV2.confirm({
      window: { title: L("GLSOLO.reset.title", { name: actor.name }) },
      content: `<p>${L("GLSOLO.reset.body", { name: escapeHTML(actor.name), phases: escapeHTML(names) })}</p>`,
      yes: { label: L("GLSOLO.reset.reset") },
      no: { label: L("GLSOLO.reset.keep"), default: true },
      rejectClose: false,
    }).catch(() => false);
    if (reset) await resetEncounter(actor);
  }
}

export function installTurns({ active }) {
  _active = active;
  Hooks.on("updateCombat", onUpdateCombat);
  Hooks.on("createCombatant", onCreateCombatant);
  Hooks.on("combatStart", onCombatStart);
  Hooks.on("deleteCombat", (c) => { onDeleteCombat(c).catch((e) => warn("pf2e-solo | combat end", e)); });
}
