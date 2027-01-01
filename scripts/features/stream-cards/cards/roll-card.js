import { remove } from "../../stream/motion/engine.js";
import { crackRenderer } from "../fx/crack-renderer.js";
import { isFocus, placement } from "../framing/focus-math.js";
import { quoteSize } from "../text/read-text.js";
import { wordNodes } from "../../../core/emotes.mjs";
import { fitType, floorOf } from "./fit.mjs";
import { defaultLabel } from "./labels.mjs";
import { damagePart, platePart, rowPart, rowsPart, sayWith, whoPart, whyPart } from "./view.mjs";
import {
  BAND_CLOSED,
  CSS_EASE_OUT,
  CSS_UNFOLD,
  EASE_EXIT,
  EASE_OUT,
  EASE_POP,
  EASE_SNAP,
  PLATE_CLIP,
  PLATE_CLIP_FOLDED,
  collapse,
  countUp,
  el,
  sideOf,
  timing,
  tween,
  waapi,
  wait
} from "./card-motion.js";

/**
 * The stream's Roll Card (docs/adr/0023).
 *
 * It draws a RollCardView (`cards/view-model.mjs`) and owns its own motion. It never reads Foundry
 * documents: PF2e's reader (`pf2e/read-card.mjs`, through Chat Cards' `readCard`) or Daggerheart's
 * (`daggerheart/read-message.js`, through `fromLegacy`) builds the view, and the feed hands each new
 * view to the card that is already up.
 *
 * The card is a persistent shell: the portrait and the parts (who, plate, why, damage, rows), each
 * a slot `view.mjs` fills. A change redraws only the part that changed, so the art never reloads
 * and a row landing never replays the Plate.
 *
 * The beats, every length a row of CARD_MOTION:
 *   enter    the card arrives the moment its message is posted: slab, rule, eye band, who and what.
 *            While the dice tumble the view is sealed (`sealPending`): the stamp is a hatched ghost,
 *            the die a blank that turns, nothing of the result on screen.
 *   land     the dice stop (`diceSettled`): the die spins onto its face, the stamp strikes in from the
 *            cut with the total counting up, the Degree in words follows, then the DC;
 *            a critical's light and crack come last, behind the stamp.
 *   refresh  news about the same attack or cast: a Target Row stamping its save, the damage folding
 *            in under the Plate, a chip (the GM's Fear) rising beside the name.
 *   update   a reroll: the Plate lands again.
 *
 * The stream client owns the motion tier. The sealed card stays still at zero motion.
 *
 * Motion runs on the module's anime.js engine. The Web Animations API is used only where anime.js
 * cannot help: clip-path shapes with calc(), and the endless tumble and hatch while pending.
 */

const STRIP_CLIP = PLATE_CLIP;
const STRIP_CLIP_FOLDED = PLATE_CLIP_FOLDED;

/**
 * The card's fracture: shorter and finer than the core default, because it runs out from the stamp
 * behind the type rather than across a strip that holds nothing but the total.
 */
const CRACK_SHAPE = Object.freeze({ reach: 1.6, dense: 0.4, thick: 0.045 });

/** The smallest a character's name is set, as a share of its 1.9u: the legibility floor. */
export const NAME_FIT_MIN = floorOf(1.45);
/** A Target Row's name is 1.45u. */
const ROW_FIT_MIN = floorOf(1.45);
/** The player tag gives way to the name, down to this many units (about three letters). */
const TAG_FIT_MIN = 3.2;

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export class RollCard {
  /**
   * @param {import("./view-model.mjs").RollCardView} view
   * @param {object} [options]
   * @param {(key: string, data?: object) => string} [options.label]  Localises a key; English by default.
   * @param {Record<string, [string, string]>} [options.colors]  Damage material → [body, hot] (PF2e Areas).
   * @param {{peek: Function, request: Function, watch?: Function}} [options.framer]  Finds the eyes in the art.
   */
  constructor(view, { label, colors, framer } = {}) {
    this.label = typeof label === "function" ? (key, data) => label(key, data) ?? defaultLabel(key, data) : defaultLabel;
    this.say = sayWith(this.label);
    this.colors = colors ?? {};
    this.framer = framer ?? null;
    this.view = view;
    this.version = 0;
    this.destroyed = false;
    this.crack = null;
    this.loops = [];
    /** Every beat runs after the one before it, so a row landing never races the Plate's stamp. */
    this.queue = Promise.resolve();
    this.element = this.buildShell();
    this.render(view);
    // A web font that lands after the first fit changes every width the fit measured.
    globalThis.document?.fonts?.ready?.then(() => this.fitName());
  }

  buildShell() {
    const root = el("div", "glus-rc");
    const main = el("div", "glus-rc-main");
    const band = el("span", "glus-rc-band");
    const art = el("img", "glus-rc-art");
    art.alt = "";
    art.decoding = "async";
    band.append(art, el("span", "glus-rc-mono"), el("i", "glus-rc-print"));
    this.slots = {};
    for (const [part, cls] of [["who", "glus-rc-who"], ["plate", "glus-rc-res"], ["why", "glus-rc-why"], ["damage", "glus-rc-dmg"], ["rows", "glus-rc-rows"]]) {
      const slot = el("div", cls);
      slot.dataset.part = part;
      this.slots[part] = slot;
    }
    main.append(band, this.slots.who, this.slots.plate, this.slots.why, this.slots.damage, this.slots.rows, el("canvas", "glus-rc-fx"), el("i", "glus-rc-glow"), el("i", "glus-rc-hair"));
    root.append(main);
    this.main = main;
    return root;
  }

  q(selector) {
    return this.element.querySelector(selector);
  }

  /** Pixels per design unit (1% of a 1920px frame at the current card scale). */
  unit() {
    return (this.element.getBoundingClientRect().width || 364.8) / 38;
  }

  /* ── drawing ─────────────────────────────────────────────────────────── */

  render(view) {
    this.view = view;
    const root = this.element;
    root.dataset.kind = view.kind;
    root.dataset.tone = view.tone ?? "none";
    root.toggleAttribute("data-pending", !!view.pending);
    root.toggleAttribute("data-npc", !!view.who?.npc);
    this.renderBand(view);
    for (const part of ["who", "plate", "why", "damage", "rows"]) this.renderPart(part, view);
    this.renderQuote(view);
    this.fitName();
  }

  /**
   * Fits the names to their room. The character's name shares its line with the player tag and the
   * chips. The tag gives way first, down to TAG_FIT_MIN, then the
   * name's type steps down to NAME_FIT_MIN; a line still too crowded at that sends its chips down to
   * the action line and fits again. A Target Row's name steps down in its own cell, then takes a
   * second line, which the row's height already holds. A name of under
   * 20 characters is never cut. Measured, so it runs only once the card is in the document.
   */
  fitName() {
    if (!this.element.isConnected) return;
    this.fitHead();
    for (const row of this.element.querySelectorAll(".glus-rc-rname")) {
      delete row.dataset.wrap;
      // Still too wide at the floor: two lines at that size sit inside the row's own 3.1u.
      if (fitType(row, row.clientWidth, ROW_FIT_MIN, "--glus-rc-name-k") > row.clientWidth + 0.5) row.dataset.wrap = "";
    }
  }

  fitHead(dropped = false) {
    const line = this.q(".glus-rc-line");
    const name = line?.querySelector(".glus-rc-name");
    if (!name) return;
    const tag = line.querySelector(".glus-rc-tag");
    delete line.dataset.wrap;
    name.style.removeProperty("--glus-rc-name-k");
    name.style.maxWidth = "";
    if (tag) tag.style.maxWidth = "";
    const room = line.clientWidth;
    const natural = name.scrollWidth;
    const gap = parseFloat(getComputedStyle(line).columnGap) || 0;
    const others = [...line.children].filter((c) => c !== name);
    const gaps = gap * others.length;
    const chipNodes = others.filter((c) => c !== tag);
    const chips = chipNodes.reduce((sum, c) => sum + c.offsetWidth, 0);
    const tagWidth = tag?.offsetWidth ?? 0;
    if (!room || natural + tagWidth + chips + gaps <= room + 0.5) return;
    const tagMin = tag ? Math.min(tagWidth, TAG_FIT_MIN * this.unit()) : 0;
    const free = room - chips - gaps - tagMin;
    const width = fitType(name, free, NAME_FIT_MIN, "--glus-rc-name-k");
    if (width > free && chipNodes.length && !dropped) {
      // Still cut at the floor: the chips (blind, a reroll, the Fear) read as well beside the action.
      const what = this.q(".glus-rc-what") ?? line.insertAdjacentElement("afterend", Object.assign(document.createElement("div"), { className: "glus-rc-what" }));
      what.prepend(...chipNodes);
      return this.fitHead(true);
    }
    if (width > free + 0.5 && name.textContent.length < 20) {
      // A long speaker has priority over a single-line score. The tag can
      // take a new line and the rest of the lower third grows with it.
      line.dataset.wrap = "";
      if (tag) tag.style.maxWidth = "100%";
      return;
    }
    name.style.maxWidth = Math.max(0, free) + "px";
    if (tag) tag.style.maxWidth = Math.max(tagMin, room - chips - gaps - Math.min(free, width)) + "px";
  }

  renderPart(part, view = this.view) {
    const slot = this.slots[part];
    if (part === "who") slot.innerHTML = whoPart(view, this.say);
    else if (part === "plate") slot.innerHTML = platePart(view, this.say);
    else if (part === "why") slot.innerHTML = whyPart(view, this.say);
    else if (part === "damage") slot.innerHTML = damagePart(view, this.say, this.colors);
    else if (part === "rows") slot.innerHTML = rowsPart(view, this.say);
  }

  renderBand(view) {
    const who = view.who ?? {};
    const art = this.q(".glus-rc-art");
    const img = !who.narrator && typeof who.img === "string" && who.img && !/^\s*javascript:/i.test(who.img) ? who.img : null;
    if (img && art.getAttribute("src") !== img) art.src = img;
    else if (!img) art.removeAttribute("src");
    this.q(".glus-rc-band").dataset.kind = who.imgKind === "token" ? "token" : "portrait";
    // No usable art (a default icon, a hidden name, the narrator): a faint initial holds the band.
    this.element.toggleAttribute("data-no-art", !img);
    const name = who.name ?? this.say({ k: who.nameKey ?? "Unknown" });
    this.q(".glus-rc-mono").textContent = String(name).trim().charAt(0).toUpperCase() || "?";
    if (img !== this.artSrc || !same(who.focus, this.artFocus)) this.frameArt(img, who.focus);
  }

  /** A typed line, set as words and our own emotes (`core/emotes.mjs`): a message body never becomes markup. */
  renderQuote(view) {
    this.q(".glus-rc-quote")?.remove();
    const text = view.text;
    if (!text) return;
    const quote = el("div", "glus-rc-quote");
    quote.dataset.style = text.style ?? "speech";
    quote.dataset.size = quoteSize(text.body);
    const runs = Array.isArray(text.runs) ? text.runs : null;
    if (!runs) quote.append(wordNodes(text.body ?? "", true));
    else {
      // A spoken line with `*asides*`: the words stay quoted, each aside sits between the marks.
      for (const run of runs) {
        if (!run.aside) {
          quote.append(wordNodes(run.text));
          continue;
        }
        const aside = el("span", "glus-rc-aside");
        aside.append(wordNodes(run.text));
        if (run.closes) aside.dataset.closes = "";
        if (run.opens) aside.dataset.opens = "";
        quote.append(aside);
      }
      if (runs[0]?.aside) quote.dataset.open = "aside";
      if (runs[runs.length - 1]?.aside) quote.dataset.close = "aside";
    }
    this.slots.rows.after(quote);
  }

  frameArt(img, manual) {
    this.unwatchArt?.();
    this.unwatchArt = null;
    this.artSrc = img ?? null;
    this.artFocus = manual ?? null;
    if (!img) return this.applyFocus(null);
    if (isFocus(manual)) return this.applyFocus(manual);
    const update = (focus) => {
      if (!this.destroyed && this.artSrc === img && !isFocus(this.view.who?.focus)) this.applyFocus(focus);
    };
    // A fallback framing, cached or not, can be replaced by a late head result.
    this.unwatchArt = this.framer?.watch?.(img, update) ?? null;
    const known = this.framer?.peek(img);
    if (known !== undefined) return this.applyFocus(known);
    this.applyFocus(null);
    this.framer?.request(img).then(update);
  }

  applyFocus(focus) {
    const band = this.q(".glus-rc-band");
    const art = this.q(".glus-rc-art");
    if (!isFocus(focus)) {
      band.removeAttribute("data-framed");
      return;
    }
    const { scale, left, top } = placement(focus);
    art.style.setProperty("--glus-rc-art-scale", scale);
    art.style.setProperty("--glus-rc-art-left", left);
    art.style.setProperty("--glus-rc-art-top", top);
    band.setAttribute("data-framed", "");
  }

  /* ── beats ───────────────────────────────────────────────────────────── */

  /**
   * The live stack has a single foreground action. Incoming damage, a save
   * or a reroll can bring a prior attack back without replaying its entrance.
   * Keep independent gallery cells and a different capture root independent.
   */
  bringForward() {
    const slot = this.element.parentElement;
    if (!slot) return;
    for (const other of slot.querySelectorAll(":scope > .glus-rc[data-current]")) {
      if (other !== this.element) other.removeAttribute("data-current");
    }
    this.element.setAttribute("data-current", "");
  }

  /** Runs `fn` after every beat already queued; resolves when it has. */
  run(fn) {
    // From the moment the card starts to leave, nothing queued behind it may draw on it again.
    const next = this.queue.then(() => (this.destroyed || this.exiting ? null : fn())).catch((error) => console.warn("stream cards | roll card beat failed", error));
    this.queue = next;
    return next;
  }

  alive(version) {
    return !this.destroyed && this.version === version && this.element.isConnected;
  }

  /** Draws the card at rest with no motion (the gallery's stills); a critical still cracks. */
  settle() {
    this.bringForward();
    this.fitName();
    this.stopLoops();
    if (!this.view.pending) this.climax({ quiet: true });
  }

  /**
   * The arrival. A pending card keeps turning its die and its hatched stamp until `land`; a card
   * that arrives landed (a line of chat, a cast, an action) plays its outcome straight after.
   */
  enter() {
    return this.run(async () => {
      const version = ++this.version;
      const root = this.element;
      const main = this.main;
      this.bringForward();
      this.fitName();
      const u = this.unit();
      const d = timing(root);
      // In from the edge the stack hugs: a card in a right-hand corner arrives from the right.
      const side = sideOf(root);

      tween(root, { opacity: [0, 1], translateX: [side * 1.2 * u, 0], duration: d("cardIn"), ease: EASE_OUT });
      tween(this.q(".glus-rc-hair"), { scaleX: [0, 1], duration: d("ruleIn"), ease: EASE_SNAP });
      main.style.clipPath = STRIP_CLIP_FOLDED;
      await wait(d("stripDelay"));
      if (!this.alive(version)) return;

      waapi(main, [{ clipPath: STRIP_CLIP_FOLDED }, { clipPath: STRIP_CLIP }], { duration: d("unfold"), easing: CSS_UNFOLD }).then(() => {
        main.style.clipPath = "";
        main.getAnimations?.().forEach((a) => a.cancel());
      });
      // Open toward the verdict across the same eyes the settled frame shows.
      // The shutter clips the band, leaving the actor's chosen crop untouched.
      const band = this.q(".glus-rc-band");
      const seam = getComputedStyle(band).clipPath;
      waapi(band, [
        { clipPath: BAND_CLOSED },
        { clipPath: seam }
      ], { duration: d("artIn"), delay: d("artDelay"), easing: CSS_UNFOLD, fill: "backwards" });
      // A single tint impression splits on the seam. The original art
      // stays fixed, so a manually framed eye doesn't drift during the cut.
      if (d("artIn")) waapi(this.q(".glus-rc-print"), [
        { opacity: 0.95, clipPath: "inset(0 0 0 0)" },
        { opacity: 0.78, clipPath: "inset(0 0 0 0)", offset: 0.34 },
        { opacity: 0, clipPath: "inset(0 0 0 100%)" }
      ], { duration: d("artIn"), delay: d("artDelay"), easing: CSS_UNFOLD, fill: "none" });
      tween(this.q(".glus-rc-name"), { opacity: [0, 1], translateY: [0.4 * u, 0], duration: d("nameIn"), delay: d("nameDelay"), ease: EASE_OUT });
      tween(this.q(".glus-rc-line")?.querySelectorAll(".glus-rc-tag, .glus-rc-chip"), { opacity: [0, 1], translateX: [-0.4 * u, 0], duration: d("playerIn"), delay: d("playerDelay"), ease: EASE_OUT });
      tween(this.q(".glus-rc-what"), { opacity: [0, 1], translateY: [0.35 * u, 0], duration: d("actionIn"), delay: d("actionDelay"), ease: EASE_OUT });
      for (const part of ["plate", "damage", "rows"]) {
        const slot = this.slots[part];
        if (slot.childElementCount) tween(slot, { opacity: [0, 1], duration: d("partIn"), delay: d("partDelay"), ease: EASE_OUT });
      }
      tween(this.q(".glus-rc-quote"), { opacity: [0, 1], translateY: [0.4 * u, 0], duration: d("quoteIn"), delay: d("quoteDelay"), ease: EASE_OUT });

      if (this.view.pending) {
        this.startLoops();
        return;
      }
      await wait(d("landedHold"));
      if (!this.alive(version)) return;
      await this.strike(version, { first: true });
    });
  }

  /** The dice have landed: the sealed Plate is replaced by the real one, and struck. */
  land(view) {
    return this.run(() => this.landNow(view));
  }

  async landNow(view) {
    const version = ++this.version;
    this.stopLoops();
    this.bringForward();
    this.render({ ...view, pending: false });
    await this.strike(version, { first: true });
  }

  /**
   * The stamp beat: the die spins onto its face, the stamp strikes in from the cut, the total
   * counts up, the Degree in words follows, then the DC, then the light.
   */
  async strike(version, { first = false } = {}) {
    const v = this.view;
    const u = this.unit();
    const d = timing(this.element);
    const die = this.q(".glus-rc-die");
    if (die) {
      tween(die, {
        opacity: [0, 1],
        rotate: [{ from: -180, to: 10, duration: d("dieSpin") }, { to: 0, duration: d("dieSettle") }],
        scale: [{ from: 0.4, to: 1.08, duration: d("dieSpin") }, { to: 1, duration: d("dieSettle") }],
        ease: EASE_OUT
      });
      for (const face of die.querySelectorAll(".glus-rc-die-n, .glus-rc-dd-n")) this.spinFace(face, d);
    }
    const stamp = this.q(".glus-rc-stamp");
    if (stamp) {
      const delay = die ? d("stampDelay") : 0;
      waapi(stamp, [
        { clipPath: "inset(0 100% 0 0)", transform: `translateX(${-0.5 * u}px)` },
        { clipPath: "inset(0 0 0 0)", transform: "none" }
      ], { duration: d("stampIn"), delay, easing: CSS_UNFOLD }).then(() => stamp.getAnimations?.().forEach((a) => a.cancel()));
      const wheel = stamp.querySelector(".glus-rc-wheel");
      const point = stamp.querySelector(".glus-rc-point");
      if (wheel && point && d("stampIn")) {
        // The rim opens in opposition to the point, settling before the DC.
        waapi(wheel, [{ transform: "rotate(-72deg)" }, { transform: "rotate(0deg)" }],
          { duration: d("stampHold"), delay, easing: CSS_EASE_OUT, fill: "none" });
        waapi(point, [{ transform: "rotate(35deg) scale(1.32)" }, { transform: "none" }],
          { duration: d("stampIn"), delay, easing: CSS_EASE_OUT, fill: "none" });
      }
      const n = stamp.querySelector(".glus-rc-n");
      const value = typeof v.plate?.n === "number" ? v.plate.n : null;
      if (n && value != null && value >= 0 && d("count")) {
        // Reserve the landed width so the word stays still as the total counts.
        n.style.minWidth = n.offsetWidth + "px";
        n.textContent = "0";
        setTimeout(() => this.alive(version) && countUp(n, value, d("count")), delay);
      }
      tween(stamp.querySelector(".glus-rc-word"), { opacity: [0, 1], translateX: [-0.5 * u, 0], duration: d("wordIn"), delay: delay + d("wordDelay"), ease: EASE_OUT });
      tween(stamp.querySelector(".glus-rc-lead"), { opacity: [0, 1], duration: d("wordIn"), delay, ease: EASE_OUT });
      tween(this.q(".glus-rc-res")?.querySelectorAll(".glus-rc-dc, .glus-rc-formula"), { opacity: [0, 1], translateX: [0.5 * u, 0], duration: d("dcIn"), delay: delay + d("dcDelay"), ease: EASE_OUT });
      // what decided it follows the DC it was measured against
      tween(this.slots.why?.querySelectorAll(".glus-rc-why-line"), { opacity: [0, 1], translateX: [-0.4 * u, 0], duration: d("dcIn"), delay: delay + d("dcDelay") + d("dcIn") / 2, ease: EASE_OUT });
    }
    // The rule takes the tone now; a gradient cannot transition, so the new colour fades up instead.
    tween(this.q(".glus-rc-hair"), { opacity: [0.3, 1], duration: d("ruleTone"), ease: EASE_OUT });
    if (first) {
      this.stampDamage(d);
      this.stampRows([...this.slots.rows.querySelectorAll(".glus-rc-row")], d, stamp ? d("rowsDelay") : 0);
    }
    await wait(stamp ? d("stampHold") : d("partIn"));
    if (!this.alive(version)) return;
    this.climax();
  }

  /** The damage plate counting up, its chips rising one after another. */
  stampDamage(d, delay = 0) {
    const slot = this.slots.damage;
    if (!slot.childElementCount) return;
    const u = this.unit();
    const n = slot.querySelector(".glus-rc-dn");
    const total = this.view.damage?.total;
    if (n && typeof total === "number" && d("damageCount")) {
      const prefix = this.view.damage.tone === "heal" ? "+" : "";
      n.style.minWidth = n.offsetWidth + "px";
      n.textContent = prefix + "0";
      setTimeout(() => !this.destroyed && countUp(n, total, d("damageCount"), prefix), delay);
    }
    tween(slot.querySelector(".glus-rc-dplate"), { opacity: [0, 1], translateX: [-0.6 * u, 0], duration: d("damagePartIn"), delay, ease: EASE_OUT });
    [...slot.querySelectorAll(".glus-rc-dchip")].forEach((chip, i) =>
      tween(chip, { opacity: [0, 1], translateY: [0.3 * u, 0], duration: d("damagePartIn"), delay: delay + (i + 1) * d("damagePartStagger"), ease: EASE_OUT })
    );
  }

  /** Each row's answer strikes in from the right, one after another. */
  stampRows(rows, d, delay = 0) {
    const u = this.unit();
    rows.forEach((row, i) => {
      const at = delay + i * d("rowStagger");
      tween(row.querySelectorAll(".glus-rc-mini, .glus-rc-saved, .glus-rc-mult"), { opacity: [0, 1], translateX: [0.6 * u, 0], duration: d("rowStamp"), delay: at, ease: EASE_OUT });
      const amt = row.querySelector(".glus-rc-amt");
      if (amt) tween(amt, { opacity: [0, 1], scale: [1.3, 1], duration: d("rowStamp"), delay: at + d("rowAmountDelay"), ease: EASE_POP });
    });
  }

  /** A critical's light: the crack behind the stamp, the glow, the pop; a fumble also shakes. */
  climax({ quiet = false } = {}) {
    const v = this.view;
    const stamp = this.q(".glus-rc-stamp") ?? this.q(".glus-rc-dplate");
    const glow = this.q(".glus-rc-glow");
    const u = this.unit();
    const d = timing(this.element);
    crackRenderer.remove(this.crack);
    this.crack = null;
    if (v.fx === "gold" || v.fx === "red") {
      // A blind roll cracks in info blue, its own tone, so the crack cannot say which way it went.
      const color = v.tone === "blind" ? "info" : v.fx;
      this.crack = crackRenderer.add(this.q(".glus-rc-fx"), { color, impact: this.impactAt(stamp), ...CRACK_SHAPE });
      if (quiet) return;
      // The light is the beat, not the card: it flares and goes, and the crack is what stays.
      tween(glow, { opacity: [{ from: 0, to: 1, duration: d("glowIn") }, { to: 0, duration: d("glowRest") }], ease: EASE_OUT });
      tween(stamp, { scale: [1.18, 1], filter: ["brightness(1.6)", "brightness(1)"], duration: d("critPop"), ease: EASE_POP });
      if (v.fx === "red") {
        tween(this.main, {
          translateX: [
            { from: 0, to: 0.22 * u, duration: d("shakeStep") },
            { to: -0.18 * u, duration: d("shakeStep") },
            { to: 0.08 * u, duration: d("shakeStep") },
            { to: 0, duration: d("shakeStep") }
          ],
          ease: "linear"
        });
      }
    } else if (v.fx === "pop" && !quiet) {
      tween(stamp, { scale: [1.2, 1], filter: ["brightness(1.8)", "brightness(1)"], duration: d("pop"), ease: EASE_POP });
      tween(glow, { opacity: [{ from: 0, to: 0.8, duration: d("popGlowIn") }, { to: 0, duration: d("popGlowOut") }], ease: EASE_OUT });
    }
  }

  /** Where the crack starts: the stamp's centre, in the crack canvas's own 0–1 frame. */
  impactAt(node) {
    const box = this.q(".glus-rc-fx").getBoundingClientRect();
    const at = node?.getBoundingClientRect();
    if (!at || !box.width || !box.height) return [0.3, 0.6];
    return [(at.left + at.width * 0.62 - box.left) / box.width, (at.top + at.height / 2 - box.top) / box.height];
  }

  /** Flickers a die's numeral through random faces, then settles it on the face it rolled. */
  spinFace(node, d) {
    const natural = node.textContent;
    if (!natural) return;
    const faces = node.closest(".glus-rc-dd") ? 12 : 20;
    const id = (node._spin = (node._spin ?? 0) + 1);
    const t0 = performance.now();
    const flicker = d("dieFlicker");
    const step = Math.max(1, d("dieFlickerStep"));
    let last = -1;
    const frame = (now) => {
      if (node._spin !== id) return;
      const elapsed = now - t0;
      if (elapsed >= flicker) {
        node.textContent = natural;
        return;
      }
      const at = Math.floor(elapsed / step);
      if (at !== last) {
        last = at;
        node.textContent = 1 + Math.floor(Math.random() * faces);
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    // A background tab runs no frames; the face it rolled lands on a timer regardless.
    setTimeout(() => {
      if (node._spin === id) node.textContent = natural;
    }, flicker + d("settleSlack"));
  }

  /** While the dice tumble: the blank die turns and the stamp's hatch drifts. Both end at `land`. */
  startLoops() {
    this.stopLoops();
    const d = timing(this.element);
    if (!d("dieTumble")) return;
    const die = this.q(".glus-rc-die");
    const stamp = this.q(".glus-rc-stamp");
    try {
      if (die?.animate) this.loops.push(die.animate([{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }], { duration: d("dieTumble"), iterations: Infinity }));
      if (stamp?.animate) this.loops.push(stamp.animate([{ backgroundPosition: "0 0" }, { backgroundPosition: "12px 0" }], { duration: d("hatchDrift"), iterations: Infinity }));
    } catch (_error) {
      // No Web Animations: the ghost simply holds still.
    }
  }

  stopLoops() {
    for (const loop of this.loops) loop.cancel?.();
    this.loops = [];
  }

  /**
   * News about the card's own attack or cast: rows landing, damage folding in, chips. Only the parts
   * that changed are redrawn; what is new strikes in, and nothing that already landed replays.
   */
  refresh(view) {
    return this.run(async () => {
      if (view.pending && !this.view.pending) view = { ...view, pending: false };
      if (this.view.pending && !view.pending) return this.landNow(view);
      const was = this.view;
      if (!same(was, view)) this.bringForward();
      const d = timing(this.element);
      const u = this.unit();
      this.view = view;
      this.element.dataset.tone = view.tone ?? "none";
      if (!same(was.who, view.who) || !same(was.chips, view.chips) || !same(was.head, view.head)) {
        const before = new Set([...this.slots.who.querySelectorAll("[data-chip]")].map((c) => c.dataset.chip));
        this.renderPart("who", view);
        if (!same(was.who?.img, view.who?.img) || !same(was.who?.focus, view.who?.focus)) this.renderBand(view);
        for (const chip of this.slots.who.querySelectorAll("[data-chip]")) {
          if (!before.has(chip.dataset.chip)) tween(chip, { opacity: [0, 1], translateY: [0.3 * u, 0], duration: d("chipIn"), ease: EASE_OUT });
        }
      }
      if (!same(was.plate, view.plate)) this.renderPart("plate", view);
      if (!same(was.damage, view.damage)) {
        const grew = !this.slots.damage.childElementCount;
        await this.reshape(() => this.renderPart("damage", view), d);
        if (this.destroyed || this.exiting) return;
        if (view.damage) this.stampDamage(d, grew ? d("damageDrop") / 2 : 0);
      }
      if (!same(was.rows, view.rows) || was.more !== view.more) {
        const old = new Map([...this.slots.rows.querySelectorAll(".glus-rc-row")].map((r) => [r.dataset.key, r]));
        const prior = new Map((was.rows ?? []).map((r) => [r.key, r]));
        const changed = [];
        await this.reshape(() => {
          const rows = view.rows ?? [];
          const frag = document.createDocumentFragment();
          for (const row of rows) {
            const kept = old.get(String(row.key));
            if (kept && same(prior.get(row.key), row)) frag.append(kept);
            else {
              const holder = document.createElement("div");
              holder.innerHTML = rowPart(row, this.say);
              const node = holder.firstElementChild;
              frag.append(node);
              if (row.state !== "waiting") changed.push(node);
            }
          }
          if (view.more > 0) {
            const holder = document.createElement("div");
            holder.innerHTML = rowsPart({ rows: [{ key: "_", state: "waiting" }], more: view.more }, this.say);
            frag.append(holder.lastElementChild);
          }
          this.slots.rows.replaceChildren(frag);
        }, d);
        if (this.destroyed || this.exiting) return;
        this.stampRows(changed, d);
      }
      if (!same(was.text, view.text)) this.renderQuote(view);
      // A new head or new rows are new names: fit them as render does.
      this.fitName();
      if (was.fx !== view.fx && view.fx) this.climax();
    });
  }

  /** Chips only: a claim written onto the message after it posted (the GM's Fear). */
  setChips(view) {
    return this.refresh({ ...this.view, chips: view?.chips ?? [] });
  }

  /**
   * Runs a redraw that may change the card's height, and eases the card from its old height to the
   * new one, so a damage line folding in moves the stack once instead of jumping it.
   */
  async reshape(redraw, d) {
    const root = this.element;
    const before = root.getBoundingClientRect().height;
    redraw();
    const after = root.getBoundingClientRect().height;
    if (!root.isConnected || Math.abs(after - before) < 1) return;
    root.style.overflow = "hidden";
    await waapi(root, [{ height: `${before}px` }, { height: `${after}px` }], { duration: d("reshape"), easing: CSS_UNFOLD, fill: "none" });
    root.style.overflow = "";
  }

  /** A reroll: the card is rewritten in place and its Plate lands again. */
  update(view, { reroll = false } = {}) {
    return this.run(async () => {
      const version = ++this.version;
      const u = this.unit();
      const d = timing(this.element);
      this.stopLoops();
      crackRenderer.remove(this.crack);
      this.crack = null;
      await tween(this.slots.plate, { opacity: [1, 0], translateY: [0, -0.4 * u], duration: d("updateOut"), ease: EASE_EXIT });
      if (!this.alive(version)) return;
      const chips = reroll && !(view.chips ?? []).some((c) => c.id === "reroll") ? [...(view.chips ?? []), { id: "reroll", labelKey: "Reroll" }] : view.chips;
      this.bringForward();
      this.render({ ...view, chips });
      tween(this.q(".glus-rc-hair"), { scaleX: [0, 1], duration: d("updateRuleIn"), ease: EASE_SNAP });
      tween(this.slots.plate, { opacity: [0, 1], translateY: [0.4 * u, 0], duration: d("updateIn"), ease: EASE_OUT });
      if (view.pending) {
        this.startLoops();
        return;
      }
      await this.strike(version, { first: true });
    });
  }

  /** Rows still waiting when the card goes say so: their save never came. */
  closeRows() {
    const rows = this.view.rows ?? [];
    if (!rows.some((r) => r.state === "waiting")) return;
    this.view = { ...this.view, rows: rows.map((r) => (r.state === "waiting" ? { ...r, state: "nosave" } : r)) };
    this.renderPart("rows");
  }

  /**
   * Slides the card out toward the edge its stack hugs, then closes the gap it leaves: its height and
   * its share of the stack's spacing together, so the cards behind it move once and never jump.
   * Resolves once it is gone.
   */
  async exit() {
    this.exiting = true;
    this.version++;
    this.stopLoops();
    const root = this.element;
    if (!root.isConnected) return this.destroy();
    const u = this.unit();
    const d = timing(root);
    await tween(root, { opacity: [1, 0], translateX: [0, sideOf(root) * 1.6 * u], duration: d("exitSlide"), ease: EASE_EXIT });
    await collapse(root, d("exitCollapse"));
    this.destroy();
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.unwatchArt?.();
    this.version++;
    this.stopLoops();
    crackRenderer.remove(this.crack);
    this.crack = null;
    try {
      remove(this.element.querySelectorAll("*"));
      remove(this.element);
    } catch (_error) {
      // Nothing was animating.
    }
    this.element.remove();
  }
}
