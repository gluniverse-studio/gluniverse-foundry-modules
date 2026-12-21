/**
 * Combat Intro — the director: one sequence, on one screen, on one clock.
 *
 * Everything on screen is a function of server time. The phase clock is
 * `serverNow - state.at` (timeline.mjs), each die's tumble is
 * `serverNow - slot.throw.at`, and the DOM beats are anime.js timelines built
 * with `autoplay: false` and SOUGHT from that clock every frame — never played,
 * so a late client, a background tab coming back and a preview seek all land
 * on the same frame as everyone else, and nothing touches the shared engine.
 *
 * Pure: no game/canvas/foundry/ui/Hooks. main.mjs injects the Foundry half
 * (clocks, intents, the DSN host); the preview injects a three.js stand-in.
 *
 * Frame order matters for layout cost: every timeline seek (writes) first,
 * then text and row states, then all anchor rects in one layout.
 */
import { rosePose } from "../critical/die-rose.mjs";
import { createTimeline } from "../../core/motion.mjs";
import { createTumble, idlePose } from "../spotlight-roll/tumble.mjs";
import { INTRO, ROLL, SORT, HANDOFF, INTRO_MS, beatAt, beatStart, portraitScore, phaseClock } from "./timeline.mjs";
import { SEVERITIES } from "./constants.mjs";
import { npcGroups } from "./state-model.mjs";
import { MAX_ANCHORS } from "./backdrop.mjs";
import { SKIN_MODULES } from "./skins/index.mjs";

/** This feature's own sheddable extras, most expensive first: the portrait print, then the sort trails. */
export const OWN_SHED = Object.freeze(["print", "trails"]);

/** The ladder order for one skin: own extras, the skin's, and the whole WebGL backdrop last. */
export function shedOrderFor(skin) {
  return Object.freeze([...new Set([...OWN_SHED, ...(skin?.SHED_ORDER ?? [])]), "backdrop"]);
}

/** The feature's ladder: own extras, every skin's names (deduped), "backdrop" last. */
export const SHED_ORDER = Object.freeze([...new Set([...OWN_SHED, ...Object.values(SKIN_MODULES).flatMap((s) => s?.SHED_ORDER ?? [])]), "backdrop"]);

/** The die fits the roll phase's tumble beat exactly: flight + settle = ROLL.tumble. */
export const TUMBLE_PARAMS = Object.freeze({
  duration: (ROLL.tumble / 1000) * 0.76,
  settle: (ROLL.tumble / 1000) * 0.24,
  spinPeak: 17, spinCross: 7, arrival: 2.2, rockHz: 1.8, rockDecay: 5.6, lift: 0.3, liftScale: 0.12,
});

const PHASE_INDEX = { intro: 0, rolling: 1, sorting: 2, handoff: 3 };
const DAY_S = 86400;

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const outCubic = (t) => 1 - (1 - t) ** 3;
const outBack = (t, s = 1.6) => 1 + (s + 1) * (t - 1) ** 3 + s * (t - 1) ** 2;
const toHex = (c) => "#" + (c ?? [1, 1, 1]).map((x) => Math.round(clamp01(x) * 255).toString(16).padStart(2, "0")).join("");
const idleSec = (serverMs) => (serverMs / 1000) % DAY_S;

export class Director {
  /** @param {object} o  see docs/COMBAT_INTRO.md › Director */
  constructor(o) {
    Object.assign(this, {
      backdrop: null, ladder: null, motion: 1, railRect: () => null,
      now: () => performance.now(), serverNow: () => Date.now(),
      viewer: { userId: null, isGM: false, role: "spectator" }, mayAct: () => false,
      onIntent: () => {}, onGm: () => {}, palette: () => ({}), cssOnly: false,
      // present(combatantIds) → the rail's own cards ({layer, cards, width, scale}) or null;
      // frameArt(layers) frames every portrait on its head. Both are optional.
      present: null, frameArt: null,
    }, o);
    this.state = null;
    this.refs = null;
    this.results = new Map();
    this.totals = new Map();
    this.local = new Map();       // slotId → { die, tumble, key, label, chargeAt }
    this.written = new Map();     // cache of text / attribute writes
    this.frozen = null;
    this.timelines = {};
    this.destroyed = false;
  }

  /* ── lifecycle ─────────────────────────────────────────────────────── */

  /** Build the DOM for `state.skin`, compile its backdrop if needed, create every die. */
  async mount(state) {
    this._teardown();
    this.destroyed = false;
    this.state = state;
    this.skinModule = SKIN_MODULES[state.skin] ?? this.skin ?? SKIN_MODULES.etched;
    const r = this.root.dataset;
    r.skin = state.skin;
    r.phase = state.phase;
    r.role = this.viewer?.role ?? "spectator";
    if (state.late) r.late = "1"; else delete r.late;
    this.root.style.setProperty("--glci-motion", String(this.motion ?? 1));
    this.pal = this.palette?.() ?? {};
    if (this.backdrop && this.backdrop.skin !== this.skinModule && this.backdrop.gl) {
      await this.backdrop.compile(this.skinModule);
    }
    this.refs = this.overlay.build({ focus: this.focus, layers: this.layers, state, i18n: this.i18n, viewer: this.viewer, mayAct: this.mayAct });
    this.frameArt?.(this.layers);
    this._wire();
    const shown = this._shown();
    const rows = await this.dice.createDice(shown.map((s) => [{ faces: 20, userId: s.appearanceUserId, actorUuid: s.actorUuid, small: s.kind === "npc" }]));
    if (this.destroyed || this.state !== state) { this.dice.clear?.(); return this; }
    shown.forEach((s, i) => this.local.set(s.id, { die: rows[i]?.[0] ?? null, tumble: null, key: null, label: null, chargeAt: null }));
    this.timelines.intro = state.late ? null : this._introTimeline();
    this.timelines.deal = this._dealTimeline();
    this.mounted = true;
    return this;
  }

  /** A new flag value. `totals` (slotId → number) arrives once the GM has committed. */
  setState(state, { totals = null } = {}) {
    if (!state) return null;
    if (totals) for (const [k, v] of totals) this.totals.set(k, v);
    const prev = this.state;
    const known = new Set(this.local.keys());
    const need = state.slots.length !== known.size || state.slots.some((s) => !known.has(s.id));
    if (!prev || prev.id !== state.id || prev.skin !== state.skin || prev.late !== state.late || need) {
      const keep = { results: this.results, totals: this.totals };
      return this.mount(state).then((d) => { this.results = keep.results; this.totals = keep.totals; return d; });
    }
    this.state = state;
    if (prev.phase !== state.phase) {
      if (state.phase !== "sorting" && state.phase !== "handoff") this._dropTimeline("sort");
      if (state.phase !== "handoff") this._dropTimeline("handoff");
    } else if (state.phase === "sorting" && String(prev.order) !== String(state.order)) this._dropTimeline("sort");
    this.overlay.sync(this.refs, { state, i18n: this.i18n, viewer: this.viewer, mayAct: this.mayAct });
    return null;
  }

  /** A normalized result, full or sealed. `localAt` is when this client received the result. */
  applyResult(result, localAt = this.now()) {
    if (!result?.slotId) return;
    const prev = this.results.get(result.slotId);
    if (prev && !prev.sealed && result.sealed) return;   // never downgrade a full result
    this.results.set(result.slotId, { ...result, localAt });
  }

  /** The palette changed (a retheme, a skin switch on the same root). */
  refreshPalette() { this.pal = this.palette?.() ?? {}; }

  /** Freeze the sequence `ms` into its current phase (preview, headless frames). */
  seek(ms) { this.frozen = Math.max(0, Number(ms) || 0); }
  play() { this.frozen = null; }

  /**
   * Where each card ended after the collapse, for the rail's arrival. With the
   * rail's own cards on screen each entry also carries the card NODE: the rail
   * snapshots it and morphs its real card out of exactly what is there.
   */
  handoffRects() {
    if (this._present) {
      return this._present.cards.map((c) => {
        const r = c.card.getBoundingClientRect();
        return { combatantId: c.combatantId, node: c.card, rect: { left: r.left, top: r.top, width: r.width, height: r.height } };
      });
    }
    const plan = this._handoffPlan ?? this._planHandoff(this._order());
    return plan.map((p) => ({ combatantId: p.combatantId, rect: { ...p.rect } }));
  }

  /**
   * Hand the presented cards over: they keep their last pose (no revert) and the
   * director forgets them, so its teardown cannot snap or remove them. The caller
   * retires the layer once the rail has taken over.
   */
  releasePresentation() {
    if (!this._present) return null;
    const p = this._present;
    this._present = null;
    this.timelines.sort = null;
    this.timelines.handoff = null;
    return p;
  }

  destroy() {
    this._teardown();
    this.destroyed = true;
    for (const k of ["back", "front", "gm"]) this.layers[k]?.replaceChildren();
    for (const k of ["phase", "beat", "render", "late", "lite"]) delete this.root.dataset[k];
  }

  _teardown() {
    this.refs?.entries.forEach(e => e.rose?.destroy());
    this.refs?.lenses?.forEach((lens) => lens?.destroy());
    for (const k of Object.keys(this.timelines)) this._dropTimeline(k);
    this._unwire?.();
    this._unwire = null;
    this.dice?.clear?.();
    this.local.clear();
    this.written.clear();
    this.refs = null;
    this.mounted = false;
    this._handoffPlan = null;
    this._sortPlan = null;
  }

  _dropTimeline(k) {
    try { this.timelines[k]?.revert?.(); } catch { /* already gone */ }
    this.timelines[k] = null;
    if (k === "sort") {
      this._sortPlan = null;
      this.refs?.sort?.replaceChildren();
      this._present?.layer?.remove();
      this._present = null;
    }
    if (k === "handoff") this._handoffPlan = null;
  }

  /* ── input ─────────────────────────────────────────────────────────── */

  _wire() {
    const onClick = (e) => {
      const details = e.target?.closest?.("details");
      for (const menu of this.refs.console.querySelectorAll("details[open]")) {
        if (menu !== details) menu.open = false;
      }
      if (details?.dataset.locked === "1") { e.preventDefault(); return; }
      const el = e.target?.closest?.("button");
      if (!el || !this.root.contains(el) || el.disabled) return;
      if (el.dataset.pick != null) {
        this.refs.select(Number(el.dataset.pick));
        return;
      }
      const st = this.state;
      const card = el.closest(".glci-commands");
      const slotId = card?.dataset.slot ?? null;
      if (el.dataset.gm) {
        const a = el.dataset.gm;
        if (a === "rollFor" || a === "lock") this.onGm(a, { slotId });
        else if (a === "volley") this.onGm("volley", { group: el.dataset.group });
        else this.onGm(a, {});
        return;
      }
      if (el.dataset.stat) {
        const statistic = el.dataset.stat;
        if (!card) return;
        el.closest("details")?.removeAttribute("open");
        card.querySelector("summary").focus({preventScroll:true});
        const ids = card.dataset.slots ? card.dataset.slots.split(" ").filter(Boolean) : [slotId];
        for (const id of ids) this.onIntent({ op: "stat", seqId: st.id, slotId: id, statistic });
        return;
      }
      if (el.dataset.mod && slotId) {
        const on = el.getAttribute("aria-pressed") !== "true";
        el.setAttribute("aria-pressed", on ? "true" : "false");
        this.onIntent({ op: "toggle", seqId: st.id, slotId, slug: el.dataset.mod, on });
        return;
      }
      if (el.dataset.action === "throw" && slotId) {
        const l = this.local.get(slotId);
        if (l && l.chargeAt == null) l.chargeAt = this.now();
        this.onIntent({ op: "throw", seqId: st.id, slotId });
      }
    };
    const onKey = (event) => {
      if (event.key === "Escape") {
        const menu = this.refs.console.querySelector("details[open]");
        if (menu) {
          menu.open = false;
          menu.querySelector("summary").focus();
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
      const from = event.target.closest?.("[data-pick]");
      const step = { ArrowUp: -1, ArrowLeft: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
      if (!from || !step || event.altKey || event.metaKey || event.ctrlKey) return;
      const { entries, select } = this.refs;
      let index = Number(from.dataset.pick);
      do { index = (index + step + entries.length) % entries.length; }
      while (entries[index].pick.disabled && index !== Number(from.dataset.pick));
      event.preventDefault();
      event.stopPropagation();
      select(index);
      entries[index].pick.focus();
    };
    this.root.addEventListener("click", onClick);
    this.root.addEventListener("keydown", onKey);
    this._unwire = () => {
      this.root.removeEventListener("click", onClick);
      this.root.removeEventListener("keydown", onKey);
    };
  }

  /* ── what is on screen ─────────────────────────────────────────────── */

  _shown() {
    const st = this.state;
    if (!st) return [];
    // A late sequence holds only its reinforcements, so every slot is shown.
    const list = st.slots;
    // Party first, then hostiles in volley order: the anchor order the backdrop sees.
    const pcs = list.filter((s) => s.kind === "pc");
    const byId = new Map(list.map((s) => [s.id, s]));
    const npcs = npcGroups(list).flatMap((g) => g.slotIds.map((id) => byId.get(id)));
    return [...pcs, ...npcs];
  }

  _order() {
    const shown = this._shown().map((s) => s.id);
    const order = (this.state?.order ?? []).filter((id) => shown.includes(id));
    for (const id of shown) if (!order.includes(id)) order.push(id);
    return order;
  }

  _throwAt(slot) {
    const at = slot.throw?.at ?? this.results.get(slot.id)?.at;
    return Number.isFinite(at) ? at : null;
  }

  _serverTime() {
    return this.frozen != null ? (Number(this.state?.at) || 0) + this.frozen : this.serverNow();
  }

  _allows(name) { return this.ladder ? this.ladder.allows(name) : true; }

  /* ── the DOM beats ─────────────────────────────────────────────────── */

  _introTimeline() {
    const el = this.refs.intro;
    if (!el) return null;
    const q = (s) => [...el.querySelectorAll(s)];
    const tl = createTimeline({ autoplay: false, defaults: { ease: "outQuart" } });
    const at = (name) => beatStart(INTRO, name);
    const strips = q(".glci-roster-side");
    const head = q(".glci-intro-head");
    const title = q(".glci-intro-title");
    const threat = q(".glci-threat");
    const end = at("out");
    // Quiet clients share the same clock and cuts without the moving mask.
    if (this.motion < 1) {
      if (this.motion) tl.add(el, { opacity: [0, 1], duration: 240 }, 0)
        .add(el, { opacity: [1, 0], duration: 240 }, end);
      return tl;
    }
    const unit = 1000 / 30;
    const r = at("roster"), hit = at("title");
    const open = "inset(0% 0% 0% 0%)";
    const seam = "inset(48% 0% 48% 0%)";
    tl.set([...title, ...threat, ...q(".glci-intro-eyebrow"), ...q(".glci-roster-item")], { opacity: 0 }, 0);
    // Move the paintings on opposing cuts, then let the title land in
    // the clear space between them. No perpetual movement on the hold.
    q(".glci-lens").forEach((lens, i) => {
      tl.add(lens, { translateX: [i ? 75 : -75, 0], duration: 12 * unit }, 4 * unit * i);
    });
    q(".glci-quill").forEach((mark, i) => {
      const d = i ? -1 : 1;
      const light = mark.querySelector("i");
      tl.set(mark, { opacity: 0 }, 0)
        .set(light, { opacity: 0 }, 0)
        .add(mark, { opacity: [0,1], translateX: [`${-75*d}%`, "0%"], duration: unit*7 }, r)
        .add(mark, { translateX: ["0%",`${d*225}%`], duration: unit*8, ease: "inQuart" }, hit-8*unit)
        .add(mark, { translateX: [`${d*225}%`,"0%"], duration: unit*10, ease: "outExpo" }, hit + unit)
        .add(light, { opacity: [1,0], scaleX: [2.2,.25], duration: 11*unit }, hit)
        .add(mark, { translateX: ["0%",`${d*225}%`], duration: unit*7, ease: "inCubic" }, end)
        .add(mark, { scaleX: [1,0], opacity: [1,0], duration: unit*6 }, end+7*unit);
    });
    tl.add(q(".glci-intro-eyebrow"), { opacity: [0,1], duration: 4 * unit }, r)
      .add(q(".glci-intro-eyebrow"), { opacity: [1,0], duration: 2 * unit }, hit - 8 * unit);
    strips.forEach((strip, i) => {
      const cells = [...strip.children];
      if (i) cells.reverse();
      cells.forEach((cell, j) => {
        const delay = j * Math.min(2 * unit, 450 / cells.length);
        tl.add(cell, { opacity: [0,1], translateX: [i ? 16 : -16,0], duration: 6 * unit }, r + delay)
          .add(cell, { filter: ["grayscale(1) contrast(1.35)", "grayscale(0) contrast(1)"], duration: 2 * unit }, hit + j * unit);
      });
      tl.add(strip, { opacity: [1,0], duration: 4 * unit }, end);
    });
    tl.add(title, { clipPath: [seam,open], opacity: [0,1], duration: 6 * unit, ease: "outExpo" }, hit + unit * 2)
      .add(title, { scale: [1.32,1], duration: 12 * unit, ease: "outExpo" }, hit + unit * 2);
    if (threat.length) {
      tl.add(threat, { opacity: [0,1], duration: 4 * unit }, at("threat"));
      q(".glci-threat .is-lit").forEach((tooth, i) => tl.add(tooth,
        { scaleY: [0,1], duration: 3 * unit }, at("threat") + 2 * unit * i));
    }
    tl.add([...head, ...q(".glci-intro-motto")], { opacity: [1,0], duration: 5 * unit }, end);
    return tl;
  }

  _dealTimeline() {
    const table = this.refs.table;
    const tl = createTimeline({ autoplay: false, defaults: { ease: "outExpo" } });
    if (this.motion === 0) return tl;
    tl.add(table, { opacity: [0, 1], duration: 220 }, 0);
    if (this.motion < 1) return tl;
    const unit = 1000 / 30;
    tl.add(table.querySelector(".glci-table-title"), { translateY:[-35,0], opacity:[0,1], duration:320 }, 0);
    const cards = [...table.querySelectorAll(".glci-card")];
    cards.forEach((card,i) => {
      // A travelling cut into full-colour portraits. The
      // actor order and timing do not depend on the viewer.
      const at = i * Math.min(unit * 1.5, 220 / cards.length);
      const art = card.querySelector(".glci-card-art");
      tl.add(art, { clipPath:["inset(44% 0% 52% 0%)","inset(0% 0% 0% 0%)"],duration:unit*8 }, at)
        .add(art, { filter:["grayscale(1) contrast(1.45)","grayscale(0) contrast(1)"],duration:unit*3 }, at+unit*5)
        .add(card.querySelector(".glci-card-head"), { translateY:[-24,0], opacity:[0,1], duration:unit*7 }, at+unit*4)
        .add(card.querySelector(".glci-orbit"), { scale:[.3,1], opacity:[0,1], duration:unit*9 }, at+unit*6);
    });
    const volleys = table.querySelectorAll(".glci-volley");
    if (volleys.length) tl.add(volleys, { translateY:[30,0], opacity:[0,1], duration:350 }, 320);
    tl.add(this.refs.console, { opacity:[0,1], translateY:[18,0], duration:260 }, 510);
    return tl;
  }

  /** A local rail for a disabled or unavailable tracker. Never show a
   * different sorting convention when the destination cannot be read. */
  _rankLayout(n, W, H) {
    const h = Math.min(52, H * .78 / Math.max(1, n));
    const w = Math.min(W * .8, 320);
    return Array.from({ length: n }, (_, i) => ({
      left: (W - w) / 2, top: (H - h * n) / 2 + i * h, width: w, height: h * .94,
    }));
  }

  _sourceRect(slotId) {
    const el = this.refs.cards.get(slotId) ?? this.refs.minis.get(slotId);
    const r = el?.getBoundingClientRect?.();
    return r && r.width ? { left: r.left, top: r.top, width: r.width, height: r.height } : null;
  }

  /**
   * The rail's own cards, stacked in turn order in the middle of the screen: the
   * sort IS the rail, only bigger, so the handoff has nothing to turn into. Each
   * card flies out of the roll-table card (or die) that rolled it; a boss's extra
   * turns fly out of the boss. Uniform scale only, so nothing is ever squashed.
   */
  _presentSort() {
    const st = this.state;
    const ids = st.rail ?? this._order().map((id) => st.slots.find((s) => s.id === id)?.combatantId).filter(Boolean);
    const p = ids.length ? this.present?.(ids) : null;
    if (!p?.cards?.length) { p?.layer?.remove(); return null; }
    this._present = p;
    const W = globalThis.innerWidth ?? 1600, H = globalThis.innerHeight ?? 900;
    const n = p.cards.length;
    const hs = p.cards.map((c) => c.ghost.offsetHeight || 34);
    const widths = p.cards.map((c) => c.ghost.offsetWidth || p.width);
    const width = Math.max(...widths);
    const direction = p.edge === "left" ? -1 : 1;
    this._presentWidth = width;
    this._presentEdge = direction;
    const gap = 4;
    const colH = (list) => list.reduce((a, h) => a + h, 0) + gap * Math.max(0, list.length - 1);
    // Two columns only when one would leave the cards smaller than the rail's own.
    let cols = 1;
    let room = Math.min((H * 0.84) / colH(hs), (W * 0.76) / width);
    if (room < .9 && n > 5 && W > 760) {
      cols = 2;
      const per = Math.ceil(n / 2);
      room = Math.min((H * 0.84) / Math.max(colH(hs.slice(0, per)), colH(hs.slice(per))), (W * 0.44 - 28) / width);
    }
    // Never smaller than the rail draws its cards, unless the rail's own scale
    // would not fit the screen (a large Interface Scale): then the sort fits,
    // and the rail's arrival takes the cards the rest of the way.
    const Z = Math.min(1.6, room);
    this._presentRoom = room;
    this._presentZ = Z;
    const per = Math.ceil(n / cols);
    this._presentCols = { cols, per };
    const slots = this._columnLayout(hs, { cols, per, Z, W, H, width, gap, widths, direction });
    const byCombatant = new Map(st.slots.map((s) => [s.combatantId, s]));
    const tl = createTimeline({ autoplay: false, defaults: { ease: "outQuart" } });
    const move = beatStart(SORT, "move");
    const stag = Math.min(60, 380 / Math.max(1, n));
    const doc = this.root.ownerDocument;
    tl.add(this.refs.table, { opacity: [1, 0], duration: 360, ease: "outQuad" }, 60);
    this._presentPlan = p.cards.map((c, i) => {
      const d = slots[i];
      const slot = byCombatant.get(c.combatantId) ?? byCombatant.get(c.owner);
      const src = (slot && this._sourceRect(slot.id)) ?? { left: d.cx - 40, top: H + 40, width: 80, height: 80 };
      Object.assign(c.ghost.style, { left: `${d.cx - widths[i] / 2}px`, top: `${d.cy - hs[i] / 2}px` });
      c.ghost.dataset.side = slot?.side ?? "";
      const dx = src.left + src.width / 2 - d.cx, dy = src.top + src.height / 2 - d.cy;
      const k0 = Math.max(0.3, Math.min(Z, src.width / widths[i], src.height / hs[i]));
      tl.set(c.ghost, { translateX: dx, translateY: dy, scale: k0, opacity: 0 }, 0);
      tl.add(c.ghost, { opacity: [0, 1], duration: 190, ease: "outQuad" }, 200 + Math.min(i * 22, 190));
      tl.add(c.ghost, { translateX: [dx, 0], translateY: [dy, 0], scale: [k0, Z], duration: 740, ease: "inOutCubic" }, move + i * stag);
      // The motion trails live in the overlay, under the cards.
      const trail = doc.createElement("i");
      trail.className = "glci-rank-trail glci-rank-trail--rail";
      if (slot?.side) trail.dataset.side = slot.side;
      const len = Math.hypot(dx, dy);
      Object.assign(trail.style, { left: `${d.cx}px`, top: `${d.cy}px`, width: `${len}px`, rotate: `${Math.atan2(dy, dx)}rad` });
      this.refs.sort.append(trail);
      tl.set(trail, { opacity: 0, scaleX: 0 }, 0);
      tl.add(trail, { scaleX: [0, 1], opacity: [0, 0.85], duration: 600, ease: "inOutCubic" }, move + i * stag + 40);
      tl.add(trail, { opacity: [0.85, 0], duration: 360, ease: "outQuad" }, move + i * stag + 620);
      return { id: slot?.id ?? null, combatantId: c.combatantId, ghost: c.ghost, card: c.card, h: hs[i], w: widths[i], slot: d };
    });
    return tl;
  }

  /** Centres of a column (or two) of cards of these layout heights at scale Z. */
  _columnLayout(hs, { cols, per, Z, W, H, width, gap, widths, direction }) {
    const out = [];
    for (let c = 0; c < cols; c++) {
      const list = hs.slice(c * per, (c + 1) * per);
      const colH = (list.reduce((a, h) => a + h, 0) + gap * Math.max(0, list.length - 1)) * Z;
      const cx = W / 2 + (c - (cols - 1) / 2) * (width * Z + 56);
      let y = H / 2 - colH / 2;
      for (const h of list) {
        const shift = direction * (width - widths[out.length]) * Z / 2;
        out.push({ cx: cx + shift, cy: y + h * Z / 2 });
        y += (h + gap) * Z;
      }
    }
    return out;
  }

  /**
   * The presented cards shrink to exactly the rail's size, re-stacked at that
   * size, so the rail's arrival only has to move them.
   */
  _presentHandoff() {
    const p = this._present;
    this.timelines.sort?.seek(beatStart(SORT, "settle") + SORT.at(-1)[1]);
    const W = globalThis.innerWidth ?? 1600, H = globalThis.innerHeight ?? 900;
    const plan = this._presentPlan ?? [];
    // The rail's size, held to the screen the same way the sort was.
    const s = Math.min(p.scale || 1, this._presentRoom ?? Infinity);
    const { cols, per } = this._presentCols ?? { cols: 1, per: plan.length };
    const width = this._presentWidth, direction = this._presentEdge;
    const end = this._columnLayout(plan.map((e) => e.h), { cols, per, Z: s, W, H, width, gap: 4,
      widths: plan.map((e) => e.w), direction });
    // Carry the ordered column to the active rail's edge before giving
    // the very same nodes to the live tracker for the last adjustment.
    const travel = direction * Math.max(0, (W - width * s * cols - (cols - 1) * 56) / 2 - 18);
    const tl = createTimeline({ autoplay: false, defaults: { ease: "inOutQuart" } });
    const len = HANDOFF.find(([k]) => k === "collapse")[1];
    const stag = Math.min(30, 200 / Math.max(1, plan.length));
    plan.forEach((e, i) => {
      const dx = end[i].cx + travel - e.slot.cx, dy = end[i].cy - e.slot.cy;
      tl.add(e.ghost, { translateX: [0, dx], translateY: [0, dy], scale: [this._presentZ ?? s, s], duration: len - stag * Math.min(i, 6), ease: "inOutQuart" }, i * stag * 0.5);
    });
    return tl;
  }

  _sortTimeline() {
    const presented = this.present ? this._presentSort() : null;
    if (presented) return presented;
    const st = this.state;
    const order = this._order();
    const byId = new Map(st.slots.map((s) => [s.id, s]));
    const full = st.order ?? order;
    const W = globalThis.innerWidth ?? 1600, H = globalThis.innerHeight ?? 900;
    this.timelines.deal?.seek?.(ROLL.deal);
    const srcs = order.map((id) => this._sourceRect(id));
    const dst = this._rankLayout(order.length, W, H);
    const box = this.refs.sort;
    box.innerHTML = order.map((id) => this.overlay.rank(byId.get(id), Math.max(0, full.indexOf(id)))).join("");
    const tiles = [...box.querySelectorAll(".glci-rank")];
    const tl = createTimeline({ autoplay: false, defaults: { ease: "outQuart" } });
    const move = beatStart(SORT, "move");
    const stag = Math.min(70, 360 / Math.max(1, tiles.length));
    tl.set(tiles, { opacity: 0 }, 0);
    tl.add(this.refs.table, { opacity: [1, 0], duration: 360, ease: "outQuad" }, 60);
    tiles.forEach((tile, i) => {
      const d = dst[i], s = srcs[i] ?? { left: d.left, top: H + 40, width: d.width, height: d.height };
      Object.assign(tile.style, { left: `${d.left}px`, top: `${d.top}px`, width: `${d.width}px`, height: `${d.height}px` });
      const dx = s.left + s.width / 2 - (d.left + d.width / 2), dy = s.top + s.height / 2 - (d.top + d.height / 2);
      const k = Math.max(0.3, Math.min(1.6, Math.min(s.width / d.width, s.height / d.height)));
      tl.set(tile, { translateX: dx, translateY: dy, scale: k }, 0);
      tl.add(tile, { opacity: [0, 1], duration: 190, ease: "outQuad" }, 200 + Math.min(i * 22, 190));
      tl.add(tile, { translateX: [dx, 0], translateY: [dy, 0], scale: [k, 1], duration: 860, ease: "inOutCubic" }, move + i * stag);
      const trail = box.ownerDocument.createElement("i");
      trail.className = "glci-rank-trail";
      const len = Math.hypot(dx, dy);
      trail.style.width = `${len}px`;
      trail.style.rotate = `${Math.atan2(dy, dx)}rad`;
      tile.prepend(trail);
      // The comet tail points back at the source and grows with the distance covered.
      tl.set(trail, { opacity: 0, scaleX: 0 }, 0);
      tl.add(trail, { scaleX: [0, 1], opacity: [0, 0.85], duration: 600, ease: "inOutCubic" }, move + i * stag + 40);
      tl.add(trail, { opacity: [0.85, 0], duration: 360, ease: "outQuad" }, move + i * stag + 620);
      const n = tile.querySelector(".glci-rank-n");
      tl.set(n, { opacity: 0 }, 0);
      tl.add(n, { opacity: [0, 1], scale: [1.8, 1], duration: 300, ease: "outBack(2)" }, move + i * stag + 760);
    });
    this._sortPlan = order.map((id, i) => ({ id, combatantId: byId.get(id)?.combatantId ?? id, rect: dst[i], tile: tiles[i] }));
    return tl;
  }

  /** Where each tile collapses to: the rail's slots, or a row along the top when there is no rail. */
  _planHandoff(order) {
    const W = globalThis.innerWidth ?? 1600;
    const rail = this.railRect?.() ?? null;
    const n = Math.max(1, order.length);
    const byId = new Map((this.state?.slots ?? []).map((s) => [s.id, s]));
    const tileW = this._sortPlan?.[0]?.rect.width ?? 150, tileH = this._sortPlan?.[0]?.rect.height ?? 204;
    let slots;
    if (rail && rail.width > 0 && rail.height > 0) {
      if (rail.height >= rail.width) {
        const h = Math.min(rail.height / n, rail.width * 0.9);
        slots = order.map((_, i) => ({ left: rail.left, top: rail.top + i * h, width: rail.width, height: h }));
      } else {
        const w = Math.min(rail.width / n, rail.height * 0.9);
        slots = order.map((_, i) => ({ left: rail.left + i * w, top: rail.top, width: w, height: rail.height }));
      }
    } else {
      const height = Math.min(tileH, 38), width = Math.min(W * .8, 242);
      slots = order.map((_, i) => ({ left: W - width - 18, top: 48 + i * height, width, height }));
    }
    // A uniform scale keeps the art upright; the reported rect is what is really drawn.
    return order.map((id, i) => {
      const t = slots[i], k = Math.min(t.width / tileW, t.height / tileH);
      const w = tileW * k, h = tileH * k;
      return { id, combatantId: byId.get(id)?.combatantId ?? id, k, rect: { left: t.left + (t.width - w) / 2, top: t.top + (t.height - h) / 2, width: w, height: h } };
    });
  }

  _handoffTimeline() {
    if (!this.timelines.sort) this.timelines.sort = this._sortTimeline();
    if (this._present) return this._presentHandoff();
    this.timelines.sort.seek(beatStart(SORT, "settle") + SORT.at(-1)[1]);
    const plan = this._planHandoff(this._order());
    this._handoffPlan = plan;
    const tl = createTimeline({ autoplay: false, defaults: { ease: "inOutQuart" } });
    const dock = beatStart(HANDOFF, "dock");
    const stag = Math.min(40, 240 / Math.max(1, plan.length));
    plan.forEach((p, i) => {
      const src = this._sortPlan?.find((s) => s.id === p.id);
      if (!src?.tile) return;
      const d = src.rect;
      const dx = p.rect.left + p.rect.width / 2 - (d.left + d.width / 2), dy = p.rect.top + p.rect.height / 2 - (d.top + d.height / 2);
      tl.add(src.tile, { translateX: [0, dx], translateY: [0, dy], scale: [1, p.k], duration: 620, ease: "inOutQuart" }, i * stag);
      tl.add(src.tile, { opacity: [1, 0], duration: 360, ease: "inQuad" }, dock + 120 + i * 18);
    });
    return tl;
  }

  /* ── the clock → curves every renderer reads ──────────────────────── */

  static curves(phase, ms, landPulse, state) {
    const c = { boot: 1, roster: 0, title: 0, flash: 0, threat: 0, out: 0, deal: 1, table: 0, hold: 0, move: 0, streak: 0, collapse: 0, dock: 0, intensity: 1, sweep: -1, land: landPulse };
    const sev = state?.intro?.threat?.severity;
    if (phase === "intro") {
      const b = (n) => beatStart(INTRO, n);
      const len = (n) => INTRO.find(([k]) => k === n)[1];
      const tIn = (n, from = 0, to = 1) => clamp01((ms - b(n) - from * len(n)) / ((to - from) * len(n)));
      const outT = tIn("out");
      c.boot = outCubic(tIn("boot"));
      c.intensity = outCubic(clamp01(ms / (len("boot") * 0.6)));
      c.sweep = ms < b("roster") ? outCubic(tIn("boot")) : -1;
      c.roster = outCubic(tIn("roster", 0, 0.5)) * (1 - outT);
      c.title = outCubic(tIn("title", 0, 0.45)) * (1 - outT);
      c.flash = ms >= b("title") ? Math.exp(-(ms - b("title")) / 240) : 0;
      c.threat = sev ? outCubic(tIn("threat", 0, 0.5)) * (1 - outT) : 0;
      c.out = outT;
      c.deal = 0;
    } else if (phase === "rolling") {
      c.deal = clamp01(ms / ROLL.deal);
      c.table = outCubic(c.deal);
      c.sweep = c.deal < 1 ? outCubic(c.deal) : -1;
      // A reinforcement is a beat inside a fight already running: the board stays readable.
      if (state?.late) c.intensity = 0.6 * outCubic(c.deal);
    } else if (phase === "sorting") {
      if (state?.late) c.intensity = 0.6;
      const b = beatAt(SORT, ms);
      const moveStart = beatStart(SORT, "move"), moveLen = SORT.find(([k]) => k === "move")[1];
      c.hold = b.beat === "hold" ? b.t : 1;
      c.move = clamp01((ms - moveStart) / moveLen);
      c.streak = Math.sin(Math.PI * c.move);
      c.table = 1 - outCubic(clamp01(ms / 500));
    } else if (phase === "handoff") {
      const b = beatAt(HANDOFF, ms);
      c.collapse = b.beat === "collapse" ? b.t : 1;
      c.dock = b.beat === "dock" ? b.t : 0;
      c.intensity = (state?.late ? 0.6 : 1) * (1 - outCubic(c.dock));
      c.move = 1;
    }
    return c;
  }

  _write(key, el, fn, value) {
    if (!el || this.written.get(key) === value) return;
    this.written.set(key, value);
    fn(el, value);
  }

  /* ── one frame ─────────────────────────────────────────────────────── */

  frame({ width, height, dpr = 1 } = {}) {
    const st = this.state;
    if (!st || !this.refs || this.destroyed || !this.mounted) return;
    const sNow = this._serverTime();
    const { phase, ms } = phaseClock(st, sNow);
    const root = this.root;
    const tl = this.timelines;
    const T = (k, v) => { if (root.dataset[k] !== v) root.dataset[k] = v; };
    T("phase", phase);

    // 1 ── seek every DOM beat (writes)
    let beat = "", beatK = 0, beatT = 0, phaseT = 0;
    if (phase === "intro") {
      const b = beatAt(INTRO, ms); beat = b.beat; beatK = b.k; beatT = b.t; phaseT = clamp01(ms / INTRO_MS);
      // A backward seek can skip both ends of a very short anime.js
      // tween. Replay from the initial keyframe before sampling the cut.
      if (ms < tl.intro?.currentTime) tl.intro.reset();
      tl.intro?.seek(ms);
      this.refs.lenses?.forEach((lens, i) => lens?.seek(portraitScore(ms, i, this.motion)));
      tl.deal?.seek(0);
    } else {
      tl.intro?.seek(INTRO_MS);
      if (phase === "rolling") { tl.deal?.seek(Math.min(ms, ROLL.deal)); beat = ms < ROLL.deal ? "deal" : "table"; beatK = ms < ROLL.deal ? 0 : 1; beatT = clamp01(ms / ROLL.deal); }
      else tl.deal?.seek(ROLL.deal);
      if (phase === "sorting") {
        if (!tl.sort) tl.sort = this._sortTimeline();
        const b = beatAt(SORT, ms); beat = b.beat; beatK = b.k; beatT = b.t; phaseT = clamp01(ms / (beatStart(SORT, "settle") + SORT.at(-1)[1]));
        tl.sort.seek(this.motion >= 1 ? ms : beatStart(SORT, "settle") + SORT.at(-1)[1]);
      } else if (phase === "handoff") {
        if (!tl.handoff) tl.handoff = this._handoffTimeline();
        const b = beatAt(HANDOFF, ms); beat = b.beat; beatK = b.k; beatT = b.t; phaseT = clamp01(ms / (beatStart(HANDOFF, "dock") + HANDOFF.at(-1)[1]));
        tl.handoff.seek(this.motion >= 1 ? ms : beatStart(HANDOFF, "dock"));
      }
    }
    T("beat", beat);

    // Stamp every row before measuring. When a row folds on landing
    // all the dice beneath it move in the very same exposure.
    const shown = this._shown();
    const { t, f } = this.i18n;
    const still = this.motion < 1;
    const volleyStates = new Map();

    const slots = shown.map((s) => {
      const res = this.results.get(s.id) ?? null;
      const full = res && !res.sealed ? res : null;
      const at = this._throwAt(s);
      const el = at == null ? null : sNow - at;
      const state = el == null || el < 0 ? "waiting" : el < ROLL.tumble ? "thrown" : "landed";
      const sealed = !full;
      // the card
      const revealT = state !== "landed" ? 0 : still ? 1 : clamp01((el - ROLL.tumble) / ROLL.reveal);
      if (s.kind === "pc") {
        const card = this.refs.cards.get(s.id);
        this._write(`st:${s.id}`, card, (e, v) => { e.dataset.state = v; }, state);
        const nat = full?.natural ?? null;
        this._write(`nat:${s.id}`, card, (e, v) => { if (v) e.dataset.nat = v; else delete e.dataset.nat; }, state === "landed" && (nat === 20 || nat === 1) ? String(nat) : "");
        const total = full?.total ?? this.totals.get(s.id) ?? null;
        const text = state !== "landed" ? "—" : total == null ? "?" : String(Math.round(total * outCubic(revealT)));
        this._write(`tv:${s.id}`, card?.querySelector(".glci-card-total-v"), (e, v) => { e.textContent = v; }, text);
        const k = state === "waiting" ? t("GLCI.card.waiting") : state === "thrown" ? t("GLCI.card.rolling") : t("GLCI.card.total");
        this._write(`tk:${s.id}`, card?.querySelector(".glci-card-total-k"), (e, v) => { e.textContent = v; }, k);
        this._write(`tn:${s.id}`, card?.querySelector(".glci-card-nat"), (e, v) => { e.textContent = v; }, state === "landed" && nat ? f("GLCI.card.natural", { n: nat }) : "");
      } else {
        const mini = this.refs.minis.get(s.id);
        this._write(`st:${s.id}`, mini, (e, v) => { e.dataset.state = v; }, state);
        const total = full?.total ?? null;
        this._write(`mt:${s.id}`, mini?.querySelector(".glci-mini-total"), (e, v) => { e.textContent = v; }, state === "landed" && total != null && revealT > 0.2 ? String(total) : "");
        const g = volleyStates.get(s.group) ?? [];
        g.push(state);
        volleyStates.set(s.group, g);
      }
      return { s, res, full, at, el, state, sealed };
    });
    for (const [group, states] of volleyStates) {
      const v = states.every((x) => x === "landed") ? "landed" : states.some((x) => x !== "waiting") ? "thrown" : "waiting";
      this._write(`vs:${group}`, this.refs.volleys.get(group), (e, val) => { e.dataset.state = val; }, v);
    }

    const finished = slots.reduce((n, slot) => n + Number(slot.state === "landed"), 0);
    this._write("progress", this.refs.progress, (el, v) => {
      el.textContent = v;
      el.parentElement.style.setProperty("--glci-done", (finished / Math.max(1, slots.length) * 100) + "%");
    }, `${finished} / ${slots.length}`);
    const entries = this.refs.entries;
    const waiting = e => e?.controls && e.panel.dataset.state === "waiting";
    if (phase === "rolling" && !waiting(entries[this.refs.selected])) this.refs.select(entries.findIndex(waiting));
    for (const [i, entry] of entries.entries()) {
      const { panel, controls, pick, rose } = entry;
      const canPick = !!waiting(entry);
      if (pick.disabled !== !canPick) pick.disabled = !canPick;
      if (controls) {
        const hide = i !== this.refs.selected || !canPick;
        if (controls.hidden !== hide) controls.hidden = hide;
      }
      if (!rose || phase !== "rolling") continue;
      const { el, state, full } = slots[i];
      const pose = state === "waiting" ? rosePose(ms, 550, ms - 280, this.motion)
        : rosePose(el, ROLL.tumble, el - ROLL.tumble, this.motion);
      rose.seek(pose, state === "landed" ? full?.natural : 0);
      const land = state === "landed" ? still ? 1 : outCubic(clamp01((el - ROLL.tumble)/420)) : 0;
      // Each roll has its own two-frame white exposure, green print and
      // travelling edge. A neighbour can still be choosing a skill.
      const contact = state === "waiting" || still ? -1000 : el - ROLL.tumble;
      const print = !this._allows("print") || contact < -200 || contact >= 0 ? "" : contact < -133 ? "paper" : "ink";
      this._write(`print:${i}`, panel, (e,v) => { e.dataset.print = v; }, print);
      const strike = contact < 0 || contact >= 460 ? 0 : (1 - contact / 460) ** 2;
      this._write(`strike:${i}`, panel, (e,v) => e.style.setProperty("--glci-strike",v),String(strike));
      this._write(`land:${i}`, panel, (e,v) => e.style.setProperty("--glci-reveal",v), String(land));
    }

    // 2 ── read every anchor once after the writes
    const party = this.refs.party.getBoundingClientRect();
    const hostiles = this.refs.hostiles.getBoundingClientRect();
    const anchors = shown.map((s, i) => {
      const el = s.kind === "pc" ? entries[i].dice : this.refs.minis.get(s.id);
      const bounds = s.kind === "pc" ? party : hostiles;
      const r = el?.getBoundingClientRect?.();
      const visible = r && r.width > 0 && r.left >= bounds.left - 1 && r.right <= bounds.right + 1 && r.top >= bounds.top - 1 && r.bottom <= bounds.bottom + 1;
      return visible ? { x: r.left + r.width / 2, y: r.top + r.height / 2, size: Math.max(1, Math.min(r.width, r.height)) } : { x: -999, y: -999, size: 1 };
    });

    // 3 ── place the dice
    const idleT = still ? 0 : idleSec(sNow);
    const U = new Float32Array(MAX_ANCHORS * 4);
    const FX = new Float32Array(MAX_ANCHORS * 4).fill(-1);
    let landPulse = 0, anyCharge = false;
    const dealT = phase === "rolling" ? clamp01(ms / ROLL.deal) : phase === "intro" ? 0 : 1;
    const sortHide = phase === "sorting" && !still ? 1 - outCubic(clamp01((ms - 120) / 320))
      : Number(phase === "rolling");

    slots.forEach(({ s, res, full, at, el, state, sealed }, i) => {
      const l = this.local.get(s.id);
      const a = anchors[i];
      const seed = s.throw?.seed ?? res?.seed ?? 1;
      const sealedFace = 1 + (Math.abs(Math.floor(seed)) % 20);
      const face = full?.natural ?? sealedFace;

      // the die
      let pose, lift = 0, scale = 1;
      if (state === "waiting") {
        const p = idlePose(idleT, 1307 + i * 3);
        const crouch = still || l?.chargeAt == null ? 0 : outCubic(clamp01((this.now() - l.chargeAt) / 260));
        if (crouch > 0) anyCharge = true;
        pose = p.q; lift = p.lift - crouch * 0.06; scale = 1 - crouch * 0.08;
      } else {
        const key = `${at}|${face}`;
        if (l && l.die && (!l.tumble || l.at !== at)) {
          const from = idlePose(idleSec(at), 1307 + i * 3).q;
          l.tumble = createTumble({ target: l.die.targetFor(face), from, seed: seed * 104729 + i * 7919, params: TUMBLE_PARAMS });
          l.key = key; l.at = at; l.face = face; l.label = null;
        }
        const p = still && state === "thrown" ? idlePose(0, 1307 + i * 3)
          : l?.tumble?.at(el / 1000) ?? { q: [0, 0, 0, 1], lift: 0, scale: 1 };
        pose = p.q; lift = p.lift; scale = p.scale;
        if (state === "landed" && l?.die) {
          // A sealed die lands on a face nobody can read into; a full result that
          // arrived after the throw began relabels the face the die is showing.
          const want = sealed ? "?" : l.face === full.natural && !l.label ? null : String(full.natural ?? "?");
          if (want != null && l.label !== want) { l.die.relabel?.(l.face, want, false); l.label = want; }
        }
        if (state === "landed" && s.kind === "pc") scale *= still ? 0 : 1 - outCubic(clamp01((el - ROLL.tumble)/325));
        if (l) l.chargeAt = null;
      }
      const stagger = Math.min(.28, i * .04);
      const appear = still ? Number(dealT > 0)
        : phase === "rolling" ? clamp01((dealT - 0.25 - stagger) / 0.45) : dealT;
      const vis = s.throw?.at === 0 ? 0 : (appear >= 1 ? 1 : Math.max(0, outBack(appear))) * sortHide;
      if (l?.die) {
        l.die.setPose?.(pose);
        this.dice.place(l.die, { x: a.x, y: a.y, size: a.size * (s.kind === "pc" ? 0.84 : 1.0) }, lift, Math.max(0.0001, scale * vis));
      }

      // the anchor the backdrop lights
      if (i < MAX_ANCHORS) {
        U.set([a.x * dpr, a.y * dpr, a.size * dpr * (vis > 0.01 ? 1 : 0), state === "waiting" ? 0 : state === "thrown" ? 1 : 2], i * 4);
        const landS = el == null ? -1 : (el - ROLL.tumble) / 1000;
        FX.set([el == null || el < 0 ? -1 : el / 1000, landS >= 0 ? landS : -1, sealed ? 1 : 0, 0], i * 4);
        if (landS >= 0) landPulse = Math.max(landPulse, Math.exp(-landS * 4));
      }

    });

    // the rail's cards: their initiative counts up as the seals break
    if ((phase === "sorting" || phase === "handoff") && this._present && this._presentPlan) {
      const reveal = still || phase === "handoff" ? 1 : clamp01((ms - 150) / 520);
      for (const e of this._presentPlan) {
        const badge = e.card.querySelector(".gluni-initiative-badge > span") ?? e.card.querySelector(".gluni-initiative-badge");
        if (!badge) continue;
        badge.dataset.final ??= badge.textContent;
        const final = Number(badge.dataset.final);
        const v = !Number.isFinite(final) ? badge.dataset.final : reveal <= 0 ? "—" : reveal >= 1 ? badge.dataset.final : String(Math.round(final * outCubic(reveal)));
        this._write(`rb:${e.combatantId}`, badge, (el, val) => { el.textContent = val; }, v);
      }
    }
    // sort tiles: totals read at the hold beat (NPC seals break here)
    if ((phase === "sorting" || phase === "handoff") && this._sortPlan) {
      const reveal = still || phase === "handoff" ? 1 : clamp01((ms - 150) / 300);
      for (const p of this._sortPlan) {
        const r = this.results.get(p.id);
        const total = r && !r.sealed ? r.total : this.totals.get(p.id);
        const v = total == null ? "—" : reveal <= 0 ? "—" : String(Math.round(total * outCubic(reveal)));
        this._write(`rk:${p.id}`, p.tile?.querySelector(".glci-rank-total"), (e, val) => { e.textContent = val; }, v);
      }
    }

    // GM bar: each control only in the phase it means anything
    if (this.refs.gm) for (const b of this.refs.gm.querySelectorAll("[data-gm]")) {
      const a = b.dataset.gm;
      const show = a === "cancel" || (a === "skip" && phase === "intro") || (a === "rest" && phase === "rolling");
      if (b.hidden === show) b.hidden = !show;
    }

    // curves → CSS (the fallback reads these) and the backdrop
    const c = Director.curves(phase, ms, landPulse, st);
    if (still) {
      c.intensity = st.late ? 0.6 : 1;
      c.collapse = Number(phase === "handoff");
      c.move = 1;
    }
    for (const k of ["boot", "roster", "title", "flash", "threat", "table", "collapse", "intensity", "land", "move"]) {
      const v = Math.round(c[k] * 1000) / 1000;
      this._write(`css:${k}`, root, (e, val) => e.style.setProperty(`--glci-${k}`, String(val)), v);
    }
    this._write("css:sweep", root, (e, val) => e.style.setProperty("--glci-sweep", String(val)), c.sweep < 0 ? -1 : Math.round(c.sweep * 1000) / 1000);
    const lite = OWN_SHED.filter((n) => !this._allows(n)).join(" ");
    if ((root.dataset.lite ?? "") !== lite) { if (lite) root.dataset.lite = lite; else delete root.dataset.lite; }

    const gl = this.motion >= 1 && !!this.backdrop?.ok && this._allows("backdrop") && !this.cssOnly;
    T("render", gl ? "webgl" : "css");
    if (gl) {
      const P = this.pal ?? {};
      this.backdrop.resize(width, height, dpr);
      const sevI = SEVERITIES.indexOf(st.intro?.threat?.severity);
      const u = {
        uRes: [this.backdrop.canvas.width, this.backdrop.canvas.height],
        uTime: (sNow / 1000) % 64,
        uPhase: PHASE_INDEX[phase] ?? 0, uBeat: beatK, uBeatT: beatT, uPhaseT: phaseT,
        uAnchors: U, uAnchorN: Math.min(MAX_ANCHORS, shown.length),
        uAccent: P.accent ?? [0.42, 0.6, 1], uHot: P.hot ?? [0.85, 0.92, 1], uInk: P.ink ?? [0.02, 0.03, 0.05], uWarn: P.warn ?? [1, 0.7, 0.2],
        uShed: this.ladder?.level ?? 0, uIntensity: c.intensity,
      };
      this.skinModule?.write?.(u, {
        phase, beat: beatK, beatT, phaseT, time: u.uTime, anchors: U, allows: (n) => this._allows(n), palette: P,
        dpr, width: u.uRes[0], height: u.uRes[1], beatName: phase === "rolling" ? "" : beat, severity: sevI, curves: c, anchorFx: FX,
      });
      this.backdrop.frame(u);
    }

    this.dice.resize?.(width, height);
    this.dice.setLights?.({ rim: toHex(this.pal?.accent), rimI: 6 + (still ? 0 : landPulse * 10), fillI: 0.6 + (anyCharge ? 0.5 : 0), keyI: 1.6 });
    this.dice.render?.();
  }
}
