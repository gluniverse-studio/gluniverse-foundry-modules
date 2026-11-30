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
 *
 * Merge and Split (merge.mjs) are the only writes to the log itself: Merge creates one message from
 * two damage rolls and deletes them; Split recreates the sources a merge kept and deletes it. Both
 * are offered only to the GM or the author of every message they touch, and Merge's test is run
 * again at the press.
 */

import { SUITE_ID, log, warn } from "../../core/const.mjs";
import { diceSettled, hasDice } from "../../core/dice-wait.mjs";
import { frameImages } from "../../core/face-frame.mjs";
import { DAMAGE_ONLY_COLORS, MATERIAL_COLORS } from "../pf2e-aoe/render/look.mjs";
import { CSS, FLAGS, ownFlag } from "./constants.mjs";
import { readCard } from "./read.mjs";
import { renderCard } from "./render.mjs";
import { areaLinks, summarize, turnGroups } from "./groups.mjs";
import { density, targetRowsOn } from "./settings.mjs";
import { itemOf, rpModeFor, speakerOf, targetsFor, usersOf, viewerOf } from "./env.mjs";
import { APPLIED_FLAG, appliedFor, applyToToken, isFoldedApply, tagApplied, undoApplied } from "./apply.mjs";
import { mountCard } from "./takeover.mjs";
import { mergeOffer, mergedMessageData, sourcesOf, splitData } from "./merge.mjs";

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

const RECORDED = new Set(["attack-roll", "spell-attack-roll", "damage-roll", "spell-cast", "skill-check", "check"]);

export function onPreCreate(doc, data, options, userId) {
  tagApplied(doc, data, options, userId);
  if (userId !== game.user?.id) return;
  const type = data?.flags?.pf2e?.context?.type ?? doc?.flags?.pf2e?.context?.type ?? null;
  const update = {};
  const carried = (key) => ownFlag(data, SUITE_ID, key) != null;
  if (RECORDED.has(type) && !carried(FLAGS.targets)) {
    const targets = [...(game.user.targets ?? [])].map((tok) => ({ token: tok.document?.uuid, actor: tok.actor?.uuid ?? null })).filter((x) => x.token);
    if (targets.length) update[`flags.${SUITE_ID}.${FLAGS.targets}`] = targets;
  }
  const combat = game.combat;
  if (combat?.started && !carried(FLAGS.turn)) update[`flags.${SUITE_ID}.${FLAGS.turn}`] = { combat: combat.id, round: combat.round, turn: combat.turn };
  if (Object.keys(update).length) doc.updateSource(update);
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
  const env = { viewer, users: usersOf(), speaker: speakerOf(message), item, rpMode: rpModeFor(message), round: Number.isInteger(turn?.round) ? turn.round : null };
  // a PF2e Toolbelt merge stores no type: it is a damage roll all the same
  const type = message.flags?.pf2e?.context?.type ?? (sourcesOf(message) ? "damage-roll" : null);
  if (targetRowsOn() && (type === "spell-cast" || type === "damage-roll" || type === "attack-roll" || type === "spell-attack-roll")) {
    const links = areaLinks(sums);
    const castId = type === "spell-cast" ? message.id : links.of[message.id];
    const linked = castId ? links.casts[castId] : null;
    env.targets = targetsFor(message, viewer, { linked, applied: type === "damage-roll" ? appliedFor(message.id) : {} });
    env.basic = !!item?.basic;
    env.saveDefense = !!item?.save;
    // A cast's rows fold to its tally once its damage is rolled: the damage card holds the rows then.
    env.tally = type === "spell-cast" && (linked?.damages?.length ?? 0) > 0;
  }
  return env;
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
    env.canSplit = mayRewrite(message);
    const card = readCard(data, env);
    const pending = fresh.has(message.id) && !landed.has(message.id) && hasDice(message);
    const markup = renderCard(card, { t, colors: COLORS, state: { pending }, tally: !!env.tally, said: saidAbove(message.id, sums) });
    const root = mountCard(html, markup, card, { pending, spent: primarySpent(message, sums), msgClass: CSS.msg, t });
    if (!root) return;
    bindActions(root, message, card);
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
  const button = li?.querySelector?.('button[data-action="spell-save"], button[data-action="save"]');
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
      case "fold": {
        const open = root.classList.toggle("glcc-open");
        for (const b of root.querySelectorAll('[data-glcc-action="fold"]')) b.setAttribute("aria-expanded", String(open));
        return;
      }
      case "dismiss-error": el.closest('[data-glcc-slot="error"]')?.setAttribute("hidden", ""); return;
      case "roll-save": {
        const tok = tokenFrom(key);
        if (!tok || !rollSaves(castLi(message), [tok])) setError(root, loc("GLCC.error.noSave"));
        return;
      }
      case "roll-all-saves": {
        const toks = card.targets.filter((r) => r.canRoll).map((r) => tokenFrom(r.key)).filter(Boolean);
        if (!rollSaves(castLi(message), toks)) setError(root, loc("GLCC.error.noSave"));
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

/**
 * Merges this damage message with the earlier one it is offered with: the merged message is
 * created first, then the two are deleted, so a refused create loses nothing. The offer's test is
 * run again here, on the log as it is now.
 */
async function mergeWithPartner(message) {
  const older = mergePartner(message);
  if (!older) return false;
  const data = mergedMessageData(older.toObject(), message.toObject(), {
    names: [sourceName(older), sourceName(message)],
    label: loc("PF2E.DamageRoll"),
    outcomeLabel: (k) => loc(`PF2E.Check.Result.Degree.Attack.${k}`)
  });
  if (!data) return false;
  const Message = getDocumentClass("ChatMessage");
  const created = await Message.create(data);
  if (!created) return false;
  await Message.deleteDocuments([older.id, message.id]);
  return true;
}

/** Splits a merged message (ours or PF2e Toolbelt's) back into the rolls it was made of. */
async function splitMerged(message) {
  if (!mayRewrite(message)) return false;
  const sources = splitData(message.toObject());
  if (!sources?.length) return false;
  const Message = getDocumentClass("ChatMessage");
  for (const source of sources) await Message.create(source);
  await message.delete();
  return true;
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

/** Re-draws a message wherever it is shown, so a card follows what happened after it. */
function redraw(id) {
  const m = game.messages?.get(id);
  if (!m) return;
  try { ui.chat?.updateMessage?.(m); } catch (e) { log("Chat Cards | redraw", e); }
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
  redrawLinked(message);
  if (!hasDice(message)) { landed.add(message.id); return; }
  await diceSettled(message);
  landed.add(message.id);
  for (const li of document.querySelectorAll(`li.chat-message[data-message-id="${message.id}"] .glcc-card.glcc-pending`)) {
    li.classList.remove("glcc-pending");
    li.classList.add("glcc-landed");
  }
}

export function onUpdate(message) {
  const applied = ownFlag(message, SUITE_ID, APPLIED_FLAG);
  if (applied?.message) redraw(applied.message);
}

export function onDelete(message) {
  fresh.delete(message.id);
  landed.delete(message.id);
  redrawLinked(message);
  // a deleted damage roll (a merge's source, a split's merge) changes the merge offer on its
  // speaker's other damage cards; it is no longer in the log, so its Turn Group cannot be read
  const gone = summarize(message.toObject());
  if (gone.type === "damage-roll") {
    for (const s of visibleSummaries()) if (s.type === "damage-roll" && s.speaker === gone.speaker) redraw(s.id);
  }
  scheduleRegroup();
}

export function applyDensity(value = density()) {
  document.body.classList.toggle(CSS.compact, value === "compact");
}
