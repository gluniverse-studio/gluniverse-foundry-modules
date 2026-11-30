import { RollCard } from "../cards/roll-card.js";
import { liveLabel } from "../cards/labels.mjs";
import { foldDamage } from "../cards/view-model.mjs";
import { waitForDiceAnimation } from "../../stream/dice-wait.js";
import { getChatSettings } from "../../stream/settings.js";
import { getDefaultRollArt, liveCardSound } from "../settings.js";
import { portraitFramer } from "../framing/portrait-framer.js";
import { DAMAGE_ONLY_COLORS, MATERIAL_COLORS } from "../../pf2e-aoe/render/look.mjs";
import { artFor } from "../read-shared.mjs";
import { SUITE_ID } from "../../../core/const.mjs";
import { ownFlag } from "../../chat-cards/constants.mjs";
import { APPLIED_FLAG } from "../../chat-cards/apply.mjs";
import { readStreamCard } from "./read-card.mjs";
import { linksNow, streamEnvOf } from "./env.js";
import { snapshotMessage } from "./snapshot.js";
import { StatusCardFeed } from "./status-feed.js";
import { bindStatusSink } from "./status-watch.js";

/** Damage folds into the card its attack made, if that card is this recent and still up. */
export const MERGE_WINDOW_MS = 60_000;
/**
 * PF2e rerolls by deleting the old message and posting a new one with the same flags, and a Chat
 * Cards merge deletes its sources before it posts the merged roll. A deleted card (or folded damage)
 * waits this long for its replacement before it goes.
 */
const REPLACE_GRACE_MS = 2_000;

/** Damage chips wear PF2e Areas' colours, the ones the same fireball wears on the map. */
const COLORS = Object.freeze({ ...MATERIAL_COLORS, ...DAMAGE_ONLY_COLORS });

/**
 * Turns new PF2e chat messages into Roll Cards on the stream and keeps them in step
 * (docs/adr/0023). The attack or cast is the card:
 *
 *   - a card arrives the moment its message posts, sealed while its dice tumble, and lands at
 *     `diceSettled` (the view is read again then, so a claim made meanwhile is on it);
 *   - a save Chat Cards links to a cast or action that is still up folds into that card as its
 *     Target Row, stamped when the save's own dice land; it gets no card of its own;
 *   - damage folds into the cast it is linked to, or into the attack card of the same item; it
 *     arrives sealed and lands with its dice;
 *   - a card waits while any of its rows still wait on a save, up to twice its lifetime, then says
 *     "No save" for those and goes; a save or damage that comes after its card has gone gets a card
 *     of its own;
 *   - a reroll rewrites its card in place, and a merged damage roll replaces the damage it merged.
 *
 * Every view is built by `readStreamCard` from the message as it stands, through Chat Cards' reader,
 * as the stream login: what a card says is what that login's Chat Card says. Cards share the chat
 * overlay's stack, so `maxVisible` and removal cover them like any other card.
 */
export class RollCardFeed {
  /**
   * @param {object} overlay  the stream's ChatOverlay
   * @param {object} [deps]   seams for the tests, which drive the feed under plain Node with no DOM
   */
  constructor(overlay, {
    Card = RollCard,
    snapshot = snapshotMessage,
    read = readStreamCard,
    envOf = streamEnvOf,
    links = linksNow,
    waitForDice = waitForDiceAnimation,
    chatSettings = getChatSettings,
    messages = () => globalThis.game?.messages,
    status = null,
    sound = liveCardSound,
    actorOfToken = (uuid) => {
      try { return globalThis.fromUuidSync?.(uuid)?.actor?.uuid ?? null; } catch { return null; }
    }
  } = {}) {
    this.actorOfToken = actorOfToken;
    this.overlay = overlay;
    this.Card = Card;
    this.sound = sound;
    this.snapshot = snapshot;
    this.readView = read;
    this.envOf = envOf;
    this.links = links;
    this.waitForDice = waitForDice;
    this.chatSettings = chatSettings;
    this.messages = messages;
    /**
     * Condition and effect cards for this overlay. It is owned here rather than beside the roll cards
     * in `stream` because the overlay reaches this feature through one slot: a second slot would be a
     * second thing for `stream` to know about a child it must not import.
     */
    this.status = status ?? new StatusCardFeed(overlay);
    if (!status) bindStatusSink(this.status);
    /** messageId -> record, for every message a card shows (its own, its saves, its damage). */
    this.byMessageId = new Map();
    /** rerollKey -> record, for check cards whose message was just deleted. */
    this.awaitingReroll = new Map();
    /** Messages whose dice are still tumbling: nothing of their result is drawn yet. */
    this.tumbling = new Set();
  }

  message(id) {
    return this.messages()?.get?.(id) ?? null;
  }

  /** The view for one message as it stands, or null; sealed while its dice tumble. */
  viewOf(message, links) {
    if (!message) return null;
    return this.readView(this.snapshot(message), this.envOf(message, links), { pending: this.tumbling.has(message.id) });
  }

  /** The whole card for a record: its own message, its damage folded in, rows of tumbling saves held. */
  recordView(record, links = this.links()) {
    let view = this.viewOf(this.message(record.messageId), links);
    if (!view) return null;
    if (record.damageId) {
      const damage = this.viewOf(this.message(record.damageId), links);
      if (damage?.damage) view = foldDamage(view, damage);
    }
    return this.holdTumblingRows(view, record, links);
  }

  /** A row whose save is still rolling waits: its Degree lands with its own dice. */
  holdTumblingRows(view, record, links) {
    const castId = record.castId;
    const saves = castId ? links.casts?.[castId]?.saves ?? [] : [];
    // Row keys are the target's full token uuid, the same uuid the link records. A save that names
    // only its actor is matched as Chat Cards matches it: through the row token's actor.
    const tumbling = saves.filter((s) => this.tumbling.has(s.message));
    const tokens = new Set(tumbling.filter((s) => s.token).map((s) => String(s.token)));
    const actors = new Set(tumbling.filter((s) => !s.token && s.actor).map((s) => String(s.actor)));
    if ((!tokens.size && !actors.size) || !view.rows?.length) return view;
    const rolling = (key) => tokens.has(key) || (actors.size > 0 && actors.has(String(this.actorOfToken(key) ?? "")));
    return {
      ...view,
      rows: view.rows.map((r) => (rolling(String(r.key)) ? { ...r, state: "waiting", degree: null, total: null, amount: null, mult: null } : r))
    };
  }

  async handleCreate(message) {
    // PF2e's "damage taken" message is no card: it is news for the card whose row it fills.
    if (this.redrawApplied(message)) return;
    const snap = this.snapshot(message);
    const links = this.links();
    const type = snap.raw.flags?.pf2e?.context?.type ?? null;
    this.tumbling.add(message.id);
    try {
      const first = this.readView(snap, this.envOf(message, links), { pending: true });
      if (!first) return;
      const rerollKey = rerollKeyOf(snap);
      const originKey = originKeyOf(snap);
      // Claim a rerolled card before the dice wait, so its grace timer cannot remove it meanwhile.
      let rerolled = snap.derived.isReroll ? this.claimReroll(rerollKey) : null;
      if (rerolled && (rerolled.exiting || rerolled.card?.destroyed)) rerolled = null;

      const home = rerolled ? null : this.homeFor(message.id, first, type, originKey, links);
      let record;
      if (rerolled) {
        record = rerolled;
        this.adopt(record, message.id);
        record.rerollKey = rerollKey ?? record.rerollKey;
        this.touch(record);
        const view = this.recordView(record, links);
        if (view) record.card.update(view, { reroll: true });
      } else if (home) {
        record = home.record;
        record.messageIds.add(message.id);
        this.byMessageId.set(message.id, record);
        if (home.as === "damage") {
          this.replaceGrace(record);
          record.damageId = message.id;
        }
        if (home.as === "attack") this.adopt(record, message.id);
        this.touch(record);
        this.redraw(record, links);
      } else {
        record = this.show(message.id, first, { rerollKey, originKey, castId: type === "spell-cast" || first.kind === "action" ? message.id : null });
      }

      await this.waitForDice(message);
      this.tumbling.delete(message.id);
      if (!this.overlay.streamMode.active || !this.message(message.id)) return;
      if (record.exiting || record.card?.destroyed) return;
      this.redraw(record);
    } finally {
      this.tumbling.delete(message.id);
    }
  }

  /**
   * The card a new message belongs on, or null for a card of its own: a save into the cast it
   * answers, damage into its cast or its attack, a spell attack into its cast.
   */
  homeFor(messageId, view, type, originKey, links) {
    const castId = links.of?.[messageId] ?? null;
    if (type === "saving-throw") {
      // Only a cast draws Target Rows; a save folded into an action card would vanish.
      const record = castId ? this.live(this.byMessageId.get(castId)) : null;
      return record?.kind === "cast" ? { record, as: "save" } : null;
    }
    if (view.kind === "damage") {
      const cast = castId ? this.live(this.byMessageId.get(castId)) : null;
      if (cast) return { record: cast, as: "damage" };
      const attack = this.latest((r) => r.originKey && r.originKey === originKey && (r.kind === "check" || r.kind === "cast"));
      return attack ? { record: attack, as: "damage" } : null;
    }
    if (view.kind === "check" && (type === "spell-attack-roll" || type === "attack-roll")) {
      // A spell attack becomes its cast card: the cast's DC gives way to the attack's Plate.
      const cast = this.latest((r) => r.kind === "cast" && r.originKey && r.originKey === originKey);
      return cast ? { record: cast, as: "attack" } : null;
    }
    return null;
  }

  live(record) {
    return record && !record.exiting && !record.card?.destroyed ? record : null;
  }

  latest(test) {
    const now = Date.now();
    let best = null;
    for (const record of new Set(this.byMessageId.values())) {
      if (!this.live(record) || now - record.touchedAt > MERGE_WINDOW_MS || !test(record)) continue;
      if (!best || record.touchedAt > best.touchedAt) best = record;
    }
    return best;
  }

  /** Reads the record's whole card again and hands it to the card, which redraws what changed. */
  redraw(record, links) {
    if (!this.live(record)) return;
    const view = this.recordView(record, links);
    if (!view) return this.retire(record);
    record.kind = view.kind;
    record.view = view;
    record.card.refresh(view);
  }

  /**
   * A message changed after it posted: damage applied to a row (PF2e writes the applied message,
   * Chat Cards tags it), a save's result, a reroll by a module that rewrites. Every card that shows
   * or links to it reads again; the card decides what, if anything, changed.
   */
  async handleUpdate(message) {
    const links = this.links();
    const touched = new Set();
    const direct = this.byMessageId.get(message?.id);
    if (direct) touched.add(direct);
    const castId = links.of?.[message?.id];
    const cast = castId ? this.byMessageId.get(castId) : null;
    if (cast) touched.add(cast);
    for (const record of touched) this.redraw(record, links);
    this.redrawApplied(message, links);
  }

  /**
   * A "damage taken" message (tagged by Chat Cards' `cc.appliedFrom`, read through `ownFlag`: the
   * key is dotted) names the roll it came from; that card's rows say what was taken, or, once PF2e
   * reverts it, no longer do. True when the message was one.
   */
  redrawApplied(message, links) {
    const tag = message ? ownFlag(message, SUITE_ID, APPLIED_FLAG) : null;
    if (!tag?.message) return false;
    const record = this.live(this.byMessageId.get(tag.message));
    if (record) this.redraw(record, links);
    return true;
  }

  handleDelete(message) {
    const id = message?.id;
    const record = this.byMessageId.get(id);
    this.tumbling.delete(id);
    if (!record) return false;
    this.byMessageId.delete(id);
    record.messageIds.delete(id);
    if (id === record.damageId) {
      // A merge deletes before it posts: hold the damage a moment for the merged roll to replace it.
      record.damageGone = window.setTimeout(() => {
        record.damageGone = null;
        if (record.damageId !== id) return;
        record.damageId = null;
        this.redraw(record);
      }, REPLACE_GRACE_MS);
      return true;
    }
    if (id === record.messageId) {
      if (record.kind === "check" && record.rerollKey) {
        this.awaitingReroll.set(record.rerollKey, record);
        record.rerollTimer = window.setTimeout(() => {
          if (this.awaitingReroll.get(record.rerollKey) === record) this.awaitingReroll.delete(record.rerollKey);
          this.retire(record);
        }, REPLACE_GRACE_MS);
        return true;
      }
      this.retire(record);
      return true;
    }
    // A save the card folded in: its row goes back to waiting.
    this.redraw(record);
    return true;
  }

  replaceGrace(record) {
    window.clearTimeout(record.damageGone);
    record.damageGone = null;
  }

  claimReroll(rerollKey) {
    const record = rerollKey ? this.awaitingReroll.get(rerollKey) : null;
    if (!record) return null;
    this.awaitingReroll.delete(rerollKey);
    window.clearTimeout(record.rerollTimer);
    return record;
  }

  show(messageId, view, { rerollKey, originKey, castId }) {
    const overlay = this.overlay;
    overlay.applySettings();
    const card = new this.Card(view, { label: liveLabel, colors: COLORS, framer: portraitFramer, sound: this.sound });
    const record = {
      element: card.element,
      card,
      view,
      kind: view.kind,
      messageId,
      messageIds: new Set([messageId]),
      castId,
      damageId: null,
      originKey,
      rerollKey,
      born: Date.now(),
      touchedAt: 0,
      timeout: null,
      exiting: false
    };
    card.element.dataset.streamMessageId = messageId;
    overlay.streamMode.getChatRoot().append(card.element);
    overlay.cards.push(record);
    this.byMessageId.set(messageId, record);
    this.touch(record);
    overlay.enforceMaxVisible();
    card.enter();
    return record;
  }

  /** Points the card at a new message of its own (a reroll, a spell attack after its cast). */
  adopt(record, messageId) {
    record.messageIds.add(messageId);
    this.byMessageId.set(messageId, record);
    record.messageId = messageId;
    record.element.dataset.streamMessageId = messageId;
  }

  /** The card's lifetime from now. Crit and fumble cards stay up longer. */
  lifetimeOf(record) {
    const settings = this.chatSettings();
    const lifetime = Math.max(0, Number(settings.lifetimeMs) || 0);
    const fx = record.view?.fx;
    const multiplier = fx === "gold" || fx === "red" ? Math.max(1, Number(settings.critLifetimeMultiplier) || 1) : 1;
    return lifetime * multiplier;
  }

  /** Restarts the card's lifetime. */
  touch(record) {
    record.touchedAt = Date.now();
    window.clearTimeout(record.timeout);
    record.timeout = window.setTimeout(() => this.expire(record), this.lifetimeOf(record));
  }

  /**
   * The lifetime ran out. A card still waiting on saves stays, up to twice its lifetime from when it
   * arrived; then the rows that never got one say "No save" and the card goes.
   */
  expire(record) {
    if (!this.live(record)) return;
    const waiting = (record.view?.rows ?? []).some((r) => r.state === "waiting");
    const cap = record.born + 2 * this.lifetimeOf(record);
    const now = Date.now();
    if (waiting && now < cap) {
      record.timeout = window.setTimeout(() => this.expire(record), Math.min(1000, cap - now));
      return;
    }
    record.card.closeRows?.();
    this.retire(record);
  }

  /** Removes the card through the overlay, which owns the stack. */
  retire(record) {
    this.overlay.removeCard(record.element);
  }

  /**
   * Called by the overlay once one of this feature's cards leaves the stack, however it left. Status
   * cards travel the same path — the overlay holds one feed, so this is where they are handed on.
   */
  forget(record) {
    if (record.statusKey !== undefined) return this.status.forget(record);
    record.exiting = true;
    window.clearTimeout(record.timeout);
    window.clearTimeout(record.rerollTimer);
    window.clearTimeout(record.damageGone);
    for (const id of record.messageIds) {
      if (this.byMessageId.get(id) === record) this.byMessageId.delete(id);
    }
    if (record.rerollKey && this.awaitingReroll.get(record.rerollKey) === record) this.awaitingReroll.delete(record.rerollKey);
  }

  /**
   * Frames the art of everyone likely to roll before they do: the party, each player's character, the
   * current combatants and the world's default GM roll art. Uses the same art choice as the cards.
   */
  prescan() {
    const sources = [getDefaultRollArt().src];
    const add = (actor, token, preferToken) => sources.push(artFor(actor?.img, token?.texture?.src, preferToken));
    for (const user of game.users ?? []) if (user.character) add(user.character, user.character.prototypeToken, false);
    for (const member of game.actors?.party?.members ?? []) add(member, member.prototypeToken, false);
    for (const combatant of game.combat?.combatants ?? []) {
      const actor = combatant.actor;
      add(actor, combatant.token, !actor?.hasPlayerOwner);
    }
    portraitFramer.prescan(sources.filter(Boolean));
    this.status.prime();
  }

  clear() {
    for (const record of this.awaitingReroll.values()) window.clearTimeout(record.rerollTimer);
    this.awaitingReroll.clear();
    this.byMessageId.clear();
    this.tumbling.clear();
    this.status.clear();
  }
}

/** A check and its reroll share speaker, check type and statistic: PF2e copies the flags across. */
export function rerollKeyOf(snapshot) {
  const pf2e = snapshot.raw.flags?.pf2e ?? {};
  const context = pf2e.context;
  if (!context?.type) return null;
  const speaker = snapshot.raw.speaker ?? {};
  return [speaker.token ?? speaker.actor ?? "", context.type, context.identifier ?? pf2e.modifierName ?? ""].join("|");
}

/** The item a message came from, by who used it: an attack and its damage share it. */
export function originKeyOf(snapshot) {
  const origin = snapshot.raw.flags?.pf2e?.origin?.uuid ?? null;
  if (!origin) return null;
  const speaker = snapshot.raw.speaker ?? {};
  return `${speaker.token ?? speaker.actor ?? ""}|${origin}`;
}
