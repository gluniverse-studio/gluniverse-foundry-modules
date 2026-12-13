// Stream Pacer — the backstage note desk: GM-to-player off-stream text cues.
//
// Notes are live, private state. They are never written to a world setting, a
// User flag or a ChatMessage (all of which can reach a capture login or a
// stream overlay); they ride the suite socket with explicit `recipients`,
// which the SERVER filters, to active non-exempt recipients only.
//
// This class is constructed only on a client that is not note-exempt (not
// bars-exempt, not safety-exempt, and not the GLUniverse Stream capture login).
// A client without one draws no note lane, no composer, plays no note cue and,
// because every sender's recipient list leaves it out, never receives the text.

import { NOTE_MAX_LENGTH, TIMING } from './const.js';

/** Normalize GM-typed note text: collapse whitespace/newlines, trim, cap length. */
export function sanitizeNoteText(raw) {
  return String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NOTE_MAX_LENGTH);
}

export class NoteDesk {
  /**
   * @param {object} o
   * @param {boolean} o.isGM
   * @param {string} o.myId
   * @param {(payload:object, recipients:string[]) => void} o.emit
   * @param {() => string[]} o.gmRecipients      active, non-note-exempt GMs other than me
   * @param {() => string[]} o.playerRecipients  active, non-note-exempt players
   * @param {(id:string) => boolean} o.isExempt  live: is user X note-exempt?
   * @param {(id:string) => boolean} o.isGMUser
   * @param {() => number} o.now
   * @param {() => string} o.randomID
   * @param {() => void} o.refresh
   * @param {(noteId:string) => void} o.onNudge
   */
  constructor(o) {
    Object.assign(this, { o });
    /** @type {{ id: string, text: string, at: number, from: string, targets: string[] | null } | null} */
    this.current = null;
    /** GM board + player's own seen state: userId → { note: string, ack: boolean } */
    this.seen = {};
    /** Note id dismissed locally by this player (does not clear for others). */
    this.dismissedId = null;
    this._nudgeAt = {};
  }

  snapshot() {
    const active = this.current && this.current.id !== this.dismissedId ? this.current : null;
    return {
      show: true,
      current: active,
      seen: this.seen
    };
  }

  /* ── a GM's side ── */

  /** Send a new backstage note to everyone (targets = null) or chosen players. */
  send(rawText, targets = null) {
    if (!this.o.isGM) return false;
    const text = sanitizeNoteText(rawText);
    if (!text) return false;

    const cleanTargets = Array.isArray(targets)
      ? [...new Set(targets.filter((id) => typeof id === 'string' && id && !this.o.isExempt(id) && !this.o.isGMUser(id)))]
      : null;
    if (cleanTargets && !cleanTargets.length) return false;
    const targetList = cleanTargets;

    const note = {
      id: this.o.randomID(),
      text,
      at: this.o.now(),
      from: this.o.myId,
      targets: targetList
    };

    const players = targetList
      ? this.o.playerRecipients().filter((id) => targetList.includes(id))
      : this.o.playerRecipients();
    const to = [...new Set([...players, ...this.o.gmRecipients()])];

    this.current = note;
    this.seen = {};
    this.dismissedId = null;

    if (to.length) this.o.emit({ t: 'note', ...note }, to);
    this.o.refresh();
    return true;
  }

  /** Clear the active note for everyone who may have it. */
  clear() {
    if (!this.o.isGM) return;
    const id = this.current?.id ?? null;
    if (!id) return;
    this.current = null;
    this.seen = {};
    const to = [...new Set([...this.o.playerRecipients(), ...this.o.gmRecipients()])];
    if (to.length) this.o.emit({ t: 'noteClear', id }, to);
    this.o.refresh();
  }

  /** Knock on targeted players who have not seen the current note yet. */
  nudge(userIds) {
    if (!this.o.isGM || !this.current) return [];
    const t = Date.now();
    const active = new Set(this.o.playerRecipients());
    const to = userIds.filter((id) => {
      if (!active.has(id) || this.o.isExempt(id)) return false;
      if (t - (this._nudgeAt[id] ?? 0) < TIMING.nudgeCooldown) return false;
      this._nudgeAt[id] = t;
      return true;
    });
    if (!to.length) return [];
    this.o.emit({ t: 'noteNudge', id: this.current.id }, to);
    return to;
  }

  /** A player joined or reloaded while a note is live; send it only if meant for them. */
  replyHello(userId) {
    if (!this.o.isGM || !this.current) return;
    if (this.o.isExempt(userId)) return;
    if (this.current.targets && !this.current.targets.includes(userId)) return;
    this.o.emit({ t: 'note', ...this.current }, [userId]);
  }

  /* ── a player's side ── */

  /** Mark the current note seen (after dwell) or acknowledged ("Got it"). */
  markSeen(ack = false) {
    if (this.o.isGM || !this.current) return;
    const id = this.current.id;
    const prev = this.seen[this.o.myId];
    if (prev?.note === id && (prev.ack || !ack)) return;
    this.seen[this.o.myId] = { note: id, ack: !!ack };
    const to = this.o.gmRecipients();
    if (to.length) this.o.emit({ t: 'noteSeen', id, ack: !!ack }, to);
    this.o.refresh();
  }

  /** Hide the current note on this player's screen only, after acknowledging it. */
  dismissLocal() {
    if (this.o.isGM || !this.current) return;
    this.markSeen(true);
    this.dismissedId = this.current.id;
    this.o.refresh();
  }

  /** The last GM disconnected: close any orphaned note so it does not hang forever. */
  closeOrphan() {
    if (!this.current) return;
    this.current = null;
    this.seen = {};
    this.dismissedId = null;
    this.o.refresh();
  }

  /* ── the wire ── */

  /** @returns {boolean} whether the payload was a note message */
  receive(p, sender) {
    if (!sender) return false;
    const fromGM = this.o.isGMUser(sender);
    switch (p.t) {
      case 'note': {
        if (!fromGM || typeof p.id !== 'string') return true;
        const text = sanitizeNoteText(p.text);
        if (!text) return true;
        const targets = Array.isArray(p.targets) ? p.targets.filter((id) => typeof id === 'string' && id) : null;
        if (!this.o.isGM && targets && !targets.includes(this.o.myId)) return true;
        const isNew = this.current?.id !== p.id;
        this.current = {
          id: p.id,
          text,
          at: Number(p.at) || this.o.now(),
          from: sender,
          targets: targets && targets.length ? targets : null
        };
        if (isNew) {
          this.seen = {};
          this.dismissedId = null;
        }
        this.o.refresh();
        return true;
      }
      case 'noteClear': {
        if (!fromGM) return true;
        if (!p.id || this.current?.id === p.id) {
          this.current = null;
          this.seen = {};
          this.dismissedId = null;
        }
        this.o.refresh();
        return true;
      }
      case 'noteSeen': {
        if (!this.o.isGM || fromGM || this.o.isExempt(sender)) return true;
        if (!this.current || p.id !== this.current.id) return true;
        const prev = this.seen[sender];
        const ack = p.ack === true || (prev?.note === p.id && prev.ack);
        this.seen[sender] = { note: p.id, ack };
        this.o.refresh();
        return true;
      }
      case 'noteNudge': {
        if (!fromGM || this.o.isGM) return true;
        if (this.current && (!p.id || this.current.id === p.id)) {
          this.dismissedId = null;
          this.o.onNudge?.(this.current.id);
          this.o.refresh();
        }
        return true;
      }
      default:
        return false;
    }
  }
}
