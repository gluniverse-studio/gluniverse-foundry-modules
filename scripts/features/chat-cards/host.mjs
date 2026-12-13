/**
 * Chat Cards — the host: Foundry's hooks, the chat log's DOM, and nothing a card decides.
 *
 * A message is taken over at draw time (`renderChatMessageHTML`): the card root `render.mjs` draws
 * goes between Foundry's (hidden) header and `.message-content`, Foundry's time and delete node and
 * PF2e's buttons are MOVED into its slots (PF2e binds its listeners to its own elements, so a
 * redrawn button would be dead), and `.message-content` stays where it is as the card's body, so
 * every other feature's strip and Roleplay Chat's text treatment keep working on it. Nothing stored
 * is ever rewritten: the stream's roll cards read the stored content.
 *
 * Two things are written at creation, both flags on the creating user's own message: the targets
 * they had (`cc.targets`; PF2e keeps one) and the encounter turn (`cc.turn`, for Turn Groups).
 * Core writes them (pf2e-message-flags.mjs) while this feature or the stream's Roll Cards is on.
 *
 * Merge and Split (merge.mjs) are the only writes to the log itself: Merge creates one message from
 * two damage rolls and deletes them; Split recreates the sources a merge kept and deletes it. Both
 * are offered only to the GM or the author of every message they touch, and Merge's test is run
 * again at the press.
 */

import { SUITE_ID, err, log, warn } from "../../core/const.mjs";
import { diceSettled, hasDice } from "../../core/dice-wait.mjs";
import { frameImages } from "../../core/face-frame.mjs";
import { DAMAGE_ONLY_COLORS, MATERIAL_COLORS } from "../pf2e-aoe/render/look.mjs";
import { CSS, FLAGS, ownFlag } from "./constants.mjs";
import { readCard } from "./read.mjs";
import { renderCard } from "./render.mjs";
import { areaLinks, saveSpecOf, summarize, turnGroups } from "./groups.mjs";
import { density, targetRowsOn } from "./settings.mjs";
import { basicLinkIn, competenceEnv, itemOf, opposerOf, opposerOwnedOf, rpModeFor, speakerOf, targetsFor, toolbeltFor, usersOf, viewerOf } from "./env.mjs";
import { APPLIED_FLAG, appliedFor, applyToToken, isFoldedApply, tagApplied, undoApplied } from "./apply.mjs";
import { fitTraits, mountCard } from "./takeover.mjs";
import { mergeOffer, mergedMessageData, sourcesOf, splitData } from "./merge.mjs";
import { viewsAsAudience } from "../roleplay-chat/identity.mjs";
import { KNOWLEDGE_SETTING } from "../pf2e-creaturedex/store.mjs";

const COLORS = Object.freeze({ ...MATERIAL_COLORS, ...DAMAGE_ONLY_COLORS });

/** The eye band's frame, in face-frame terms (the Cutline rail's resting band). */
const EYE_BAND = Object.freeze({ aspect: 3.2, headRatio: 3.0, eyeLine: 0.48 });


/** Messages created on this client since ready: only these play the Degree beat. */
const fresh = new Set();
/** Messages whose dice have landed on this client. */
const landed = new Set();

const loc = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const t = (key, data) => loc(key, data);

/** Cards that take over their own whole entry: left alone, and never grouped. */
function isTakeover(message) {
  if (["tension.line", "ct.poolRoll", "ct.weatherCard"].some((k) => ownFlag(message, SUITE_ID, k))) return true;
  const content = String(message?.content ?? "");
  return /class="[^"]*\b(gllg-card|glct-chatcard|gltn-card)\b/.test(content);
}

/** Whether Dorako UI owns the chat log on this client (the feature stands down beside it). */
export const dorakoActive = () => !!game.modules?.get("pf2e-dorako-ui")?.active;

/* ── creation: targets, turn, applies ─────────────────────────────────── */

/**
 * The targets and the encounter turn are recorded by core (pf2e-message-flags.mjs), bound from
 * onInit beside this hook: the stream's Roll Cards read them too, with this feature off.
 */
export function onPreCreate(doc, data, options, userId) {
  tagApplied(doc, data, options, userId);
}

/* ── the takeover ─────────────────────────────────────────────────────── */

/** The messages this viewer can see, in log order. */
function visibleMessages() {
  return (game.messages?.contents ?? []).filter((m) => m.visible !== false && !isFoldedApply(m));
}

/** The messages this viewer can see, in log order, summarised for the relations. */
function visibleSummaries(messages = visibleMessages()) {
  return messages.map((m) => summarize(m.toObject(), { takeover: isTakeover(m) }));
}

/** The item a damage source is called by on a merged card: its item, else PF2e's flavour heading. */
function sourceName(message) {
  const item = itemOf(message);
  if (item?.name) return item.name;
  const head = /<strong[^>]*>([\s\S]*?)<\/strong>/i.exec(String(message?.flavor ?? ""))?.[1] ?? "";
  return head.replace(/<[^>]*>/g, "").replace(/^[^:]*:\s*/, "").trim();
}

/** Whether this user may rewrite these messages: the GM, or their author. */
const mayRewrite = (...messages) => game.user?.isGM || messages.every((m) => m?.isAuthor);

const hasApplied = (id) => Object.keys(appliedFor(id) ?? {}).length > 0;

/**
 * The earlier damage message this one would merge with, for this user, or null. Only this card's
 * own Turn Group is read in full: a merge never reaches outside it.
 */
function mergePartner(message, messages = visibleMessages(), sums = visibleSummaries(messages)) {
  if (!mayRewrite(message) || summarize(message.toObject()).type !== "damage-roll") return null;
  const groups = turnGroups(sums);
  const group = groups[message.id]?.group;
  if (!group || groups[message.id].head) return null;
  const members = messages.filter((m) => groups[m.id]?.group === group);
  const log = members.map((m) => m.toObject());
  const id = mergeOffer(log, message.id, groups, hasApplied);
  const older = id ? game.messages?.get(id) : null;
  return older && mayRewrite(older) ? older : null;
}

/** Whether a later damage card already answers this card's primary (its damage was rolled). */
function primarySpent(message, sums) {
  const origin = message?.flags?.pf2e?.origin?.uuid;
  const type = message?.flags?.pf2e?.context?.type;
  if (!origin || !["attack-roll", "spell-attack-roll", "spell-cast"].includes(type)) return false;
  const at = sums.findIndex((s) => s.id === message.id);
  if (at < 0) return false;
  for (const s of sums.slice(at + 1)) {
    if (s.type === "damage-roll" && (s.origin === origin || s.origins?.includes(origin))) return true;
    if (s.origin === origin && (s.type === "attack-roll" || s.type === "spell-cast")) return false;
  }
  return false;
}

function envFor(message, sums) {
  const viewer = viewerOf();
  const item = itemOf(message);
  const turn = ownFlag(message, SUITE_ID, FLAGS.turn);
  const env = { viewer, users: usersOf(), speaker: speakerOf(message), item, rpMode: rpModeFor(message), round: Number.isInteger(turn?.round) ? turn.round : null, opposerOwned: opposerOwnedOf(message), opposer: opposerOf(message, viewer), competence: competenceEnv() };
  // a PF2e Toolbelt merge stores no type: it is a damage roll all the same
  const type = message.flags?.pf2e?.context?.type ?? (sourcesOf(message) ? "damage-roll" : null);
  if (targetRowsOn() && (type === "spell-cast" || type === "damage-roll" || type === "attack-roll" || type === "spell-attack-roll")) {
    // An already visible cast or damage card can be redrawn by a different
    // save while this one is still rolling. Its row must wait as well.
    const links = areaLinks(sums);
    const castId = type === "spell-cast" ? message.id : links.of[message.id];
    const linked = castId ? links.casts[castId] : null;
    const toolbelt = type === "damage-roll" ? toolbeltFor(message) : null;
    env.targets = targetsFor(message, viewer, { linked, isPending: id => fresh.has(id) && !landed.has(id), applied: type === "damage-roll" ? appliedFor(message.id) : {}, toolbelt });
    // a spell says basic on itself; a creature's action says it on its save link, Toolbelt in its flag
    const anchor = linked?.kind === "action" ? game.messages?.get(castId) : null;
    env.basic = !!item?.basic || !!toolbelt?.basic || (anchor ? basicLinkIn(anchor, linked.save?.statistic) : false);
    env.saveDefense = !!item?.save;
    // A cast's rows fold to its tally once its damage is rolled: the damage card holds the rows then.
    env.tally = type === "spell-cast" && (linked?.damages?.length ?? 0) > 0;
  }
  return env;
}

/** Who PF2e's `owner` visibility asks about (UserVisibilityPF2e.process): the
 *  speaker's actor, else the message, and the message's target for an
 *  opposer's note. The stream login holds GM rights over every NPC, but an
 *  owner-only press is never its: the audience owns nothing. */
function ownerOf(message) {
  const doc = message.speakerActor ?? message;
  const opp = message.target?.actor ?? null;
  return { isOwner: !!doc?.isOwner && !viewsAsAudience(), hasPlayerOwner: !!doc?.hasPlayerOwner, opposer: opp ? !!opp.hasPlayerOwner : null };
}

export function onRender(message, html) {
  if (!(html instanceof HTMLElement) || html.dataset.glccDone) return;
  if (game.system?.id !== "pf2e" || dorakoActive()) return;
  // Before ready the env is partial (a GM reads as the audience, settings are unreadable), and
  // a card drawn from it keeps its wrong rows: the log's first draw stays PF2e's, and onReady
  // redraws every message through redrawAll().
  if (!game.ready) return;
  if (isFoldedApply(message)) { html.classList.add("glcc-folded"); return; }
  if (isTakeover(message)) return;
  try {
    const messages = visibleMessages();
    const sums = visibleSummaries(messages);
    const env = envFor(message, sums);
    const data = message.toObject();
    const partner = sourcesOf(data) ? null : mergePartner(message, messages, sums);
    if (partner) env.merge = { name: sourceName(partner), total: partner.rolls?.[0]?.total };
    // Split is refused while applied damage stands: its Undo is recorded against this message
    env.canSplit = mayRewrite(message) && !hasApplied(message.id);
    const card = readCard(data, env);
    const pending = fresh.has(message.id) && !landed.has(message.id) && hasDice(message);
    const compact = density() === "compact";
    const spent = primarySpent(message, sums);
    const markup = renderCard(card, { t, spent, colors: COLORS, state: { pending }, tally: !!env.tally, said: saidAbove(message.id, sums), compact });
    const root = mountCard(html, markup, card, { pending, spent, truth: !!env.viewer?.truth, owner: ownerOf(message), msgClass: CSS.msg, t });
    if (!root) return;
    bindActions(root, message, card);
    if (compact) whenPlaced(html, () => fitTraits(root));
    frameImages(root, ".glcc-eye img", EYE_BAND);
    scheduleRegroup();
  } catch (e) {
    warn("Chat Cards | could not draw a card", message?.id, e);
  }
}

/**
 * Whether a damage card sits right under its own Strike or cast in one Turn Group: then the name
 * has been said, and the card draws no title line.
 */
function saidAbove(id, sums) {
  const at = sums.findIndex((s) => s.id === id);
  const me = sums[at];
  const prev = sums[at - 1];
  if (!me || !prev || me.type !== "damage-roll" || !me.origin || prev.origin !== me.origin) return false;
  const groups = turnGroups(sums);
  return !!groups[id] && !groups[id].head && groups[prev.id]?.group === groups[id].group;
}

/* ── row and card actions ─────────────────────────────────────────────── */

const tokenFrom = (uuid) => { try { const d = fromUuidSync(uuid); return d?.documentName === "Token" ? d : null; } catch { return null; } };

function setError(root, text) {
  const box = root.querySelector('[data-glcc-slot="error"]');
  if (!box) { ui.notifications?.warn(text); return; }
  const line = box.querySelector("[data-glcc-error-text]");
  if (line) line.textContent = text; else box.textContent = text;
  box.hidden = false;
}

/**
 * Presses PF2e's own save button for these tokens (it reads the selection once, synchronously).
 * `tokens` are TokenDocuments: PF2e's `UserPF2e#getActiveTokens` answers with documents, and its
 * callers read document fields (`flags.pf2e`), so a placeable here throws inside PF2e.
 */
function rollSaves(li, tokens) {
  // a spell's cast card has PF2e's save button; a creature's action has its one inline save link,
  // whose handler (InlineRollLinks, delegated from the document) reads the same selection
  const button = li?.querySelector?.('button[data-action="spell-save"], button[data-action="save"]')
    ?? (() => {
      const links = [...(li?.querySelectorAll?.('a.inline-check[data-pf2-check="fortitude"], a.inline-check[data-pf2-check="reflex"], a.inline-check[data-pf2-check="will"]') ?? [])];
      return links.length === 1 ? links[0] : null;
    })();
  if (!button || !tokens.length) return false;
  const user = game.user;
  const own = Object.prototype.hasOwnProperty.call(user, "getActiveTokens");
  const before = user.getActiveTokens;
  const hidden = button.hidden;
  try {
    user.getActiveTokens = () => tokens;
    button.hidden = false;
    button.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  } finally {
    if (own) user.getActiveTokens = before; else delete user.getActiveTokens;
    button.hidden = hidden;
  }
  return true;
}

/**
 * With no card of its own to roll from (the action's card is not in this log), a damage card PF2e
 * Toolbelt tracks rolls through Toolbelt's own rows, which stay in its markup though the sheet hides
 * them, so the result lands in Toolbelt's flag where the rows read it. Toolbelt's rows carry no token
 * id: a row is found by the name it prints, and only when exactly one row with that name offers a
 * roll. The GM's "all" also presses Toolbelt's own NPC roll.
 */
function rollThroughToolbelt(message, tokens, { all = false } = {}) {
  if (!toolbeltFor(message)) return false;
  const li = document.querySelector(`#chat li[data-message-id="${message.id}"]`);
  const rows = [...(li?.querySelectorAll(".pf2e-toolbelt-target-targetRows .target-row") ?? [])];
  let pressed = false;
  if (all) {
    const npcs = li?.querySelector('[data-action="roll-saves"]');
    if (npcs) { npcs.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); pressed = true; }
  }
  for (const tok of tokens) {
    if (all && !tok.actor?.hasPlayerOwner && pressed) continue;
    const named = rows.filter((r) => r.querySelector(".target-header .name")?.textContent.trim() === tok.name);
    const press = named.length === 1 ? named[0].querySelector('[data-action="roll-save"]') : null;
    if (!press) continue;
    press.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    pressed = true;
  }
  return pressed;
}

/**
 * The last road: no card to press and no Toolbelt row (damage from a sheet's inline `@Damage`). The
 * origin item's own text names the save (`@Check[reflex|dc:36|basic]`, groups.mjs `saveSpecOf`),
 * and each token rolls it through PF2e's own Statistic, with the item and its actor as the origin,
 * which is what PF2e's inline link passes; the save carries the item as its origin, so it links.
 */
function rollFromItem(message, tokens) {
  let item = null;
  try { item = message.item ?? fromUuidSync(message.flags?.pf2e?.origin?.uuid ?? ""); } catch { item = null; }
  const spec = item && item.type !== "spell" ? saveSpecOf(item.system?.description?.value) : null;
  if (!spec || !Number.isFinite(spec.dc)) return false;
  let rolled = false;
  for (const tok of tokens) {
    const statistic = tok.actor?.getStatistic?.(spec.statistic);
    if (!statistic) continue;
    const slug = item.slug ?? item.name?.slugify?.() ?? null;
    statistic.roll({
      dc: { value: spec.dc },
      item,
      origin: item.actor ?? null,
      extraRollOptions: [...spec.options, ...(slug ? [`origin:action:slug:${slug}`] : [])],
      skipDialog: tokens.length > 1
    });
    rolled = true;
  }
  return rolled;
}

/** The cast card a damage or save card belongs to, for rolling saves from the damage card. */
function castLi(message) {
  const links = areaLinks(visibleSummaries());
  const castId = message.flags?.pf2e?.context?.type === "spell-cast" ? message.id : links.of[message.id];
  return castId ? document.querySelector(`#chat [data-message-id="${castId}"]`) : null;
}

function bindActions(root, message, card) {
  root.addEventListener("click", async (event) => {
    const el = event.target.closest?.("[data-glcc-action]");
    if (!el || !root.contains(el)) return;
    event.preventDefault();
    event.stopPropagation();
    const action = el.dataset.glccAction;
    const key = el.dataset.glccKey ?? null;
    const row = key ? card.targets.find((r) => r.key === key) : null;
    switch (action) {
      case "targets": {
        el.setAttribute("aria-expanded", String(el.getAttribute("aria-expanded") !== "true"));
        return;
      }
      case "fold": {
        const open = root.classList.toggle("glcc-open");
        for (const b of root.querySelectorAll('[data-glcc-action="fold"]')) b.setAttribute("aria-expanded", String(open));
        return;
      }
      case "traits": {
        const row = el.closest(".glcc-traits");
        if (row) el.setAttribute("aria-expanded", String(row.classList.toggle("glcc-traits--open")));
        return;
      }
      case "dismiss-error": el.closest('[data-glcc-slot="error"]')?.setAttribute("hidden", ""); return;
      case "roll-save":
      case "roll-all-saves": {
        // A queued chat redraw can leave stale buttons on screen for
        // a tick. Recheck this cast before dispatching even a single save.
        const targets = envFor(message, visibleSummaries()).targets ?? [];
        const eligible = new Set(targets.filter(t => !t.pendingSave && !t.save).map(t => t.key));
        const all = action === "roll-all-saves";
        const toks = card.targets.filter(r => r.canRoll && (all || r.key === key) && eligible.has(r.key)).map(r => tokenFrom(r.key)).filter(Boolean);
        if (!toks.length) return;
        const bulk = all && !targets.some(t => t.pendingSave);
        if (!(rollSaves(castLi(message), toks) || rollThroughToolbelt(message, toks, { all: bulk }) || rollFromItem(message, toks))) setError(root, loc("GLCC.error.noSave"));
        return;
      }
      case "apply":
      case "apply-all": {
        const rows = action === "apply" ? (row ? [row] : []) : card.targets.filter((r) => r.canApply);
        el.disabled = true;
        for (const r of rows) {
          const doc = tokenFrom(r.key);
          if (!doc?.object) { setError(root, loc("GLCC.error.tokenGone", { name: r.name })); continue; }
          const sign = card.damage?.healing ? -1 : 1;
          const res = await applyToToken(message, doc, { multiplier: sign * (r.multiplier ?? 1), amount: r.amount, key: r.key });
          if (!res.ok) setError(root, loc("GLCC.error.notApplied", { name: r.name }));
        }
        el.disabled = false;
        return;
      }
      case "merge": {
        el.disabled = true;
        try { if (!(await mergeWithPartner(message))) setError(root, loc("GLCC.error.notMerged")); }
        catch (e) { warn("Chat Cards | merge", e); setError(root, loc("GLCC.error.notMerged")); }
        el.disabled = false;
        return;
      }
      case "split": {
        el.disabled = true;
        try { if (!(await splitMerged(message))) setError(root, loc("GLCC.error.notSplit")); }
        catch (e) { warn("Chat Cards | split", e); setError(root, loc("GLCC.error.notSplit")); }
        el.disabled = false;
        return;
      }
      case "undo":
      case "undo-all": {
        const applied = appliedFor(message.id);
        const keys = action === "undo" ? [key] : Object.keys(applied);
        for (const k of keys) if (applied[k]) await undoApplied(applied[k].appliedMessage);
        return;
      }
      default: return;
    }
  });
}

/* ── merge and split: the only writes to the log ───────────────────────── */

/** Message ids a merge or a split on this client is rewriting right now: a second press waits its turn. */
const rewriting = new Set();

/** Runs a rewrite of these messages unless one is already running on any of them. */
async function exclusive(ids, run) {
  if (ids.some((id) => rewriting.has(id))) return false;
  for (const id of ids) rewriting.add(id);
  try { return await run(); } finally { for (const id of ids) rewriting.delete(id); }
}

/** Whether this user may create a message as it was stored: a GM always, a player only as its author. */
const mayRecreate = (data) => game.user?.isGM || (data?.author ?? null) === game.user?.id;

/**
 * Merges this damage message with the earlier one it is offered with. The offer's test is run
 * again here, on the log as it is now. The two are deleted FIRST, in one request: Foundry's server
 * deletes a batch all or nothing and refuses it whole when either message is already gone, so a
 * second client merging the same pair (or a double press) gets a refusal instead of a second copy
 * of the damage. The merged message is created after; if that is refused, the two come back
 * exactly as they were (their own ids, so anything recorded against them still finds them).
 */
function mergeWithPartner(message) {
  const older = mergePartner(message);
  if (!older) return false;
  return exclusive([older.id, message.id], async () => {
    if (!mergePartner(message)) return false;
    const originals = [older.toObject(), message.toObject()];
    const data = mergedMessageData(originals[0], originals[1], {
      names: [sourceName(older), sourceName(message)],
      label: loc("PF2E.DamageRoll"),
      outcomeLabel: (k) => loc(`PF2E.Check.Result.Degree.Attack.${k}`)
    });
    if (!data) return false;
    const Message = getDocumentClass("ChatMessage");
    const gone = await Message.deleteDocuments(originals.map((m) => m._id)).catch((e) => { warn("Chat Cards | merge refused", e); return []; });
    if (gone.length !== originals.length) return false;
    const created = await Message.create(data).catch((e) => { warn("Chat Cards | merged message refused", e); return null; });
    if (created) return true;
    await Message.createDocuments(originals, { keepId: true }).catch((e) => err("Chat Cards | merge could not be undone", e, originals));
    return false;
  });
}

/**
 * Splits a merged message (ours or PF2e Toolbelt's) back into the rolls it was made of. Refused
 * while damage applied from it stands (its Undo lives on this message), and when this user could
 * not recreate every source as it was. The merged message is deleted first (the server is the
 * lock, as for a merge), the sources are created in one request, and if any is refused the ones
 * that were made are removed and the merged message comes back with its own id.
 */
function splitMerged(message) {
  if (!mayRewrite(message) || hasApplied(message.id)) return false;
  const sources = splitData(message.toObject());
  if (!sources?.length || !sources.every(mayRecreate)) return false;
  return exclusive([message.id], async () => {
    const original = message.toObject();
    const Message = getDocumentClass("ChatMessage");
    const gone = await Message.deleteDocuments([original._id]).catch((e) => { warn("Chat Cards | split refused", e); return []; });
    if (gone.length !== 1) return false;
    const made = await Message.createDocuments(sources).catch((e) => { warn("Chat Cards | split sources refused", e); return []; });
    if (made.length === sources.length) return true;
    if (made.length) await Message.deleteDocuments(made.map((m) => m.id)).catch((e) => warn("Chat Cards | split cleanup", e));
    await Message.create(original, { keepId: true }).catch((e) => err("Chat Cards | split could not be undone", e, original));
    return false;
  });
}

/* ── Turn Groups, the beat, and keeping linked cards current ──────────── */

let regroupQueued = false;
export function scheduleRegroup() {
  if (regroupQueued) return;
  regroupQueued = true;
  requestAnimationFrame(() => { regroupQueued = false; regroup(); });
  // A background tab starves animation frames; group anyway.
  setTimeout(() => { if (regroupQueued) { regroupQueued = false; regroup(); } }, 250);
}

function regroup() {
  const sums = visibleSummaries();
  const groups = turnGroups(sums);
  for (const log of document.querySelectorAll("#chat .chat-log, .chat-popout .chat-log, #chat-notifications")) {
    for (const li of log.querySelectorAll("li.chat-message.glcc-msg")) {
      const g = groups[li.dataset.messageId];
      li.classList.toggle("glcc-cont", !!g && !g.head);
      li.classList.toggle("glcc-tail-no", !!g && !g.tail);
    }
  }
}

const redrawQueued = new Set();

/**
 * Re-draws a message wherever it is shown, so a card follows what happened after it. Redraws are
 * gathered and run a task later, and only for a message still in the log and still drawn there.
 * Foundry queues `updateMessage` and, when it finds no element for the message by the time it runs,
 * POSTS the message as new: a redraw asked for during a batch delete (a merge deletes two, and each
 * one's hook redraws the other) would put a deleted card back in the log for good.
 */
function redraw(id) {
  if (!id) return;
  if (!redrawQueued.size) setTimeout(flushRedraws, 0);
  redrawQueued.add(id);
}

function flushRedraws() {
  const ids = [...redrawQueued];
  redrawQueued.clear();
  for (const id of ids) {
    const m = game.messages?.get(id);
    if (!m || !document.querySelector(`li.chat-message[data-message-id="${id}"]`)) continue;
    try { ui.chat?.updateMessage?.(m); } catch (e) { log("Chat Cards | redraw", e); }
  }
}

/**
 * `updateSetting`: when the Creaturedex hands the party a section, a damage card's rows may now say
 * why a creature took what it took (env.mjs `dexDefenseKnown`): those cards are drawn again.
 */
export function onSettingChange(setting) {
  if (setting?.key !== `${SUITE_ID}.${KNOWLEDGE_SETTING}`) return;
  for (const m of visibleMessages()) if (m.flags?.pf2e?.context?.type === "damage-roll" || sourcesOf(m)) redraw(m.id);
}

/** Every message already in a log (the sidebar, a popout) drawn again: the first draw at ready. */
export function redrawAll() {
  const ids = new Set();
  for (const li of document.querySelectorAll("li.chat-message[data-message-id]")) ids.add(li.dataset.messageId);
  for (const id of ids) redraw(id);
}

/** A new save, damage card or applied damage changes the cards it belongs to. */
function redrawLinked(message) {
  const applied = ownFlag(message, SUITE_ID, APPLIED_FLAG);
  const sums = visibleSummaries();
  if (applied?.message) { redraw(applied.message); redrawGroupAfter(applied.message, sums); }
  const links = areaLinks(sums);
  const castId = links.of[message.id];
  if (castId) {
    redraw(castId);
    for (const d of links.casts[castId]?.damages ?? []) if (d !== message.id) redraw(d);
  }
  const own = summarize(message.toObject());
  if (own.type === "damage-roll") {
    // the Strikes this damage answers: its own origin, or every source's when it is a merge
    const at = sums.findIndex((s) => s.id === message.id);
    for (const origin of new Set([own.origin, ...own.origins].filter(Boolean))) {
      for (let i = (at < 0 ? sums.length : at) - 1; i >= 0; i--) {
        if (sums[i].origin !== origin) continue;
        if (["attack-roll", "spell-attack-roll", "spell-cast"].includes(sums[i].type)) { redraw(sums[i].id); break; }
      }
    }
    // a damage card's merge offer reads the damage card above it
    redrawGroupAfter(message.id, sums);
  }
}

/** Re-draws the damage cards after this message in its Turn Group (their merge offer reads it). */
function redrawGroupAfter(id, sums) {
  const groups = turnGroups(sums);
  const group = groups[id]?.group;
  const at = sums.findIndex((s) => s.id === id);
  if (!group || at < 0) return;
  for (const s of sums.slice(at + 1)) {
    if (groups[s.id]?.group !== group) break;
    if (s.type === "damage-roll") redraw(s.id);
  }
}

export async function onCreate(message) {
  fresh.add(message.id);
  if (!hasDice(message)) { landed.add(message.id); redrawLinked(message); return; }
  if (message.flags?.pf2e?.context?.type === "saving-throw") redrawLinked(message);
  await diceSettled(message);
  if (!fresh.has(message.id)) return; // deleted mid-throw
  landed.add(message.id);
  redrawLinked(message);
  for (const li of document.querySelectorAll(`li.chat-message[data-message-id="${message.id}"] .glcc-card.glcc-pending`)) {
    li.classList.remove("glcc-pending");
    li.classList.add("glcc-landed");
  }
}

export function onUpdate(message, changes = {}) {
  const applied = ownFlag(message, SUITE_ID, APPLIED_FLAG);
  if (applied?.message) redraw(applied.message);
  // Conceal or Reveal changes who may read a save, and so what its Target Rows may say of it
  if (changes && ("whisper" in changes || "blind" in changes)) redrawLinked(message);
}

export function onDelete(message) {
  fresh.delete(message.id);
  landed.delete(message.id);
  redrawLinked(message);
  // a deleted damage roll (a merge's source, a split's merge) changes the merge offer on its
  // speaker's other damage cards; it is no longer in the log, so its Turn Group cannot be read
  const gone = summarize(message.toObject());
  if (gone.type === "saving-throw") {
    // The deleted message can no longer be found through links.of.
    for (const [id, cast] of Object.entries(areaLinks(visibleSummaries()).casts)) {
      if (cast.origin !== gone.origin) continue;
      redraw(id);
      for (const damage of cast.damages) redraw(damage);
    }
  }
  if (gone.type === "damage-roll") {
    for (const s of visibleSummaries()) if (s.type === "damage-roll" && s.speaker === gone.speaker) redraw(s.id);
  }
  scheduleRegroup();
}

export function applyDensity(value = density()) {
  document.body.classList.toggle(CSS.compact, value === "compact");
  // the working folds behind the die only in compact: the cards are drawn for one density
  if (game.ready) redrawAll();
}

/** Run once the card is in the document and laid out (a render hook hands it over detached). */
function whenPlaced(el, fn, tries = 20) {
  // a timer, not an animation frame: a background tab starves those
  setTimeout(() => {
    if (el.isConnected && el.offsetParent !== null) fn();
    else if (tries > 0) whenPlaced(el, fn, tries - 1);
  }, 50);
}
