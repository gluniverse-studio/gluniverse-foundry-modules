/**
 * Roleplay Chat — bubbles over tokens and the caption lane.
 *
 * Every client draws its own copy of every line, decided on its own screen: whether this viewer may
 * read the message at all, whether the speaker's token is on the scene they are looking at, visible to
 * them, and on their screen. A line with no token to hang from goes to the caption lane at the bottom
 * of the screen instead, so a line is never lost because the speaker could not be drawn. The rules are
 * `routeLine` and `canView` in `model.mjs`.
 *
 * Bubbles are DOM in one fixed layer over the canvas, under Foundry's interface, placed on the PIXI
 * ticker from the stage transform so they follow a moving token and every pan and zoom. The ticker
 * callback exists only while something is up.
 *
 * While Diorama's 3D view covers the board, the stage transform names a spot on a board nobody can
 * see, so bubbles are placed from the view instead (`tokenAnchor`, `project`) on animation frames,
 * which follow its camera and a hopping standee. The bubble layer stacks above the view (z sticky
 * over the view's z base). A token with no standee on this viewer's board gets no bubble.
 */

import { SUITE_ID } from "../../core/const.mjs";
import { Features } from "../../core/registry.mjs";
import { rpModeOf } from "../../core/rp-mode.mjs";
import { isConfiguredStreamUser } from "../stream/settings.js";
import { CSS } from "./constants.mjs";
import { motionScale, scaledMs } from "../../core/theme.mjs";
import {
  SPEAKING,
  STACK,
  TYPING,
  edgePoint,
  bubblePlacement,
  canView,
  isInCharacter,
  laneBox,
  lifetimeMs,
  onScreen,
  overlayScale,
  pushStack,
  routeLine,
  speakingRoute,
  textOf
} from "./model.mjs";
import { bubbleLineHTML, bubbleTailHTML, laneLineHTML, speakingEdgeHTML, speakingHTML, speakingLaneHTML, speakingNameHTML, typingHTML } from "./render.mjs";
import { identityOf, viewsAsAudience } from "./identity.mjs";
import { overlaysOn, streamBubblesOn } from "./settings.mjs";

/** How long a line takes to leave, matching `--gl-d-glide` in the stylesheet. */
const LEAVE_MS = 540;
/** How long a speaking tag takes to draw itself in, matching `--gl-d-reveal` in the stylesheet. */
const SPEAKING_ARRIVE_MS = 620;
/**
 * Where the fans rest when no mic drives them: half height, with the stylesheet's regular pulse over
 * it (plainly not a voice). At zero motion they hold near full instead, still.
 */
const FAN_REST = 0.6;
const FAN_STILL = 0.8;
/** The tag's height with its wedge and the gap under it, before `--glrp-scale`: room it needs above a token. */
const TAG_HEIGHT = 40;


const parse = (html) => {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
};

/**
 * Diorama's api while its 3D view is open on this client, else null (feature off, absent, closed).
 * Every access is guarded: this feature never depends on Diorama being there.
 */
function diorama() {
  try {
    const api = game.modules.get(SUITE_ID)?.api?.features?.diorama;
    return api?.isOpen?.() ? api : null;
  } catch {
    return null;
  }
}

const finitePoint = (p) => (p && Number.isFinite(p.x) && Number.isFinite(p.y) ? p : null);

class Overlay {
  layer = null;
  lane = null;
  /** `${tokenId}:${place}` → { tokenId, place, mode, el, stackEl, lines: [{ id, el, timer }] } */
  stacks = new Map();
  /** tokenId → { el, timer }: the "…" over a token whose player is writing. */
  typers = new Map();
  laneLines = [];
  /**
   * tokenId → { el, scene, token, last, timer }: the speaking ring on a token. One is live; the speaker
   * before a switch keeps a steel ring for `SPEAKING.last`.
   */
  speakers = new Map();
  /** The live speaker as this viewer shows it: `{ scene, token, name, img, level }`, or null. */
  #speak = null;
  /** The plate in the caption lane, and the chevron on the screen's edge, for a speaker off screen. */
  #speakLane = null;
  #speakEdge = null;
  /** The PIXI ticker callback (the 2D board). */
  #tick = null;
  /** The animation frame placing bubbles over Diorama's 3D view, while it is open. */
  #raf = 0;

  /* ── a new line ─────────────────────────────────────────────────────── */

  show(message) {
    const mode = rpModeOf(message?.flags);
    if (!isInCharacter(mode)) return;
    // The line has arrived: the "…" that announced it has done its job.
    if (message.speaker?.token) this.typing(message.speaker.token, false);
    const canRead = canView({
      whisper: message.whisper,
      blind: message.blind,
      authorId: message.author?.id ?? null,
      viewerId: game.user?.id ?? null,
      viewerIsGM: Boolean(game.user?.isGM),
      audience: viewsAsAudience()
    });
    const token = this.#tokenFor(message);
    const route = routeLine({
      mode,
      canRead,
      overlaysOn: overlaysOn(),
      suppressed: Features.on("stream") && isConfiguredStreamUser() && !streamBubblesOn(),
      token: token ? this.#tokenFacts(token) : null
    });
    if (!route) return;
    const who = identityOf(message);
    const text = textOf(message.content);
    if (!text) return;
    const line = { id: message.id, mode, name: who.name, img: who.img, text, life: lifetimeMs(text) };
    this.#mount();
    if (route === "caption") this.#pushLane(line);
    else this.#pushToken(token, route === "under" ? "below" : "above", line);
  }

  /** A deleted message takes its line with it, wherever it is. */
  forget(messageId) {
    for (const stack of this.stacks.values()) {
      for (const line of stack.lines.filter((l) => l.id === messageId)) this.#dropTokenLine(stack, line);
    }
    for (const line of this.laneLines.filter((l) => l.id === messageId)) this.#dropLaneLine(line);
  }

  /**
   * The "…" over a token, up or down. Whoever sent it has already been checked (`typing.mjs`); every
   * ping restarts the expiry, so a writer who vanishes mid-sentence takes theirs down by themselves.
   */
  typing(tokenId, on) {
    const current = this.typers.get(tokenId);
    if (!on) {
      if (!current) return;
      clearTimeout(current.timer);
      this.typers.delete(tokenId);
      this.#leave(current.el);
      this.#listen();
      return;
    }
    if (current) {
      clearTimeout(current.timer);
      current.timer = setTimeout(() => this.typing(tokenId, false), TYPING.expire);
      return;
    }
    this.#mount();
    const el = parse(typingHTML());
    el.classList.add("glrp-enter");
    this.layer.append(el);
    this.typers.set(tokenId, { el, timer: setTimeout(() => this.typing(tokenId, false), TYPING.expire) });
    this.#listen();
    this.#place();
  }

  /** The canvas went away (scene change, teardown): tokens' lines go with it. The lane stays. */
  clearTokens() {
    for (const stack of [...this.stacks.values()]) {
      for (const line of [...stack.lines]) clearTimeout(line.timer);
      stack.observer.disconnect();
      stack.el.remove();
    }
    this.stacks.clear();
    for (const typer of this.typers.values()) {
      clearTimeout(typer.timer);
      typer.el.remove();
    }
    this.typers.clear();
    // The rings belong to the board that went; the speaker is redrawn on the next (`speaking.refresh`).
    for (const ring of this.speakers.values()) {
      clearTimeout(ring.timer);
      ring.observer?.disconnect();
      ring.el.remove();
    }
    this.speakers.clear();
    this.#speak = null;
    this.#speakEdge?.remove();
    this.#speakEdge = null;
    this.#speakLane?.remove();
    this.#speakLane = null;
    this.#watchLane();
    this.#listen();
  }

  destroy() {
    this.clearTokens();
    for (const line of this.laneLines) clearTimeout(line.timer);
    this.laneLines = [];
    this.#watchLane();
    this.layer?.remove();
    this.lane?.remove();
    this.layer = this.lane = null;
  }

  /* ── who is speaking ────────────────────────────────────────────────── */

  /**
   * Show `next` as the speaker (`{ scene, token, name, img, unknown, mic, level }`), or nobody. The
   * speaker it replaces keeps a steel tag for a moment when somebody else takes over, and leaves at once
   * when nobody does. Whether each is a tag or a lane plate is decided frame by frame (`#routeSpeaker`).
   */
  speaking(next) {
    const cur = this.#speak;
    const same = Boolean(next && cur && next.scene === cur.scene && next.token === cur.token);
    if (!same && cur) {
      const ring = this.speakers.get(cur.token);
      if (ring) {
        if (next) this.#lastSpoke(ring);
        else this.#dropRing(ring);
      }
    }
    this.#speak = next ? { ...next } : null;
    if (next) {
      this.#mount();
      let ring = this.speakers.get(next.token);
      if (ring && (ring.scene !== next.scene || ring.leaving)) {
        this.#dropRing(ring, true);
        ring = null;
      }
      if (!ring) {
        const el = parse(speakingHTML({ name: next.name, unknown: next.unknown }));
        el.classList.add("glrp-speak--arrive");
        el.style.visibility = "hidden";
        this.layer.append(el);
        ring = { el, scene: next.scene, token: next.token, last: false, timer: 0, fan: [0, 0, 0], session: null, label: null, width: 0 };
        // The tag's own width, for keeping it on screen: cached, so the ticker never measures it.
        ring.observer = new ResizeObserver(([entry]) => { ring.width = entry.contentRect.width; });
        ring.observer.observe(el);
        this.speakers.set(next.token, ring);
        ring.timer = setTimeout(() => el.classList.remove("glrp-speak--arrive"), scaledMs(SPEAKING_ARRIVE_MS, this.layer, 16));
      } else if (ring.last) {
        // Back to the one who just spoke: their ring lights again where it is.
        clearTimeout(ring.timer);
        ring.last = false;
        ring.el.classList.remove("glrp-speak--last");
      }
      ring.from = next.from ?? null;
      this.#label(ring, next.name, next.unknown);
      ring.el.classList.toggle("glrp-speak--mic", Boolean(next.mic));
      this.#laneFor(next);
      this.#settleFan(ring, next);
    } else {
      this.#hideSpeakLane();
      if (this.#speakEdge) this.#speakEdge.style.visibility = "hidden";
    }
    this.#listen();
    this.#routeSpeaker();
    this.#place();
  }

  /** The marker switched off for the world: the speaker and every steel ring leave together. */
  speakingOff() {
    this.speaking(null);
    for (const ring of [...this.speakers.values()]) this.#dropRing(ring);
  }

  /**
   * A reading of the live speaker's voice, 0 to 1, as it arrives (10 Hz at most). Only a reading moves
   * the fans: the newest stands beside the name and the two before it further out, so a syllable leaves
   * the name outward on both sides. With no mic driving it, or at zero motion, the fans rest instead.
   */
  speakingLevel(level) {
    if (!this.#speak) return;
    const still = this.#still(true);
    const mic = Boolean(this.#speak.mic) && !still;
    const value = mic ? Math.max(0, Math.min(1, Number(level) || 0)) : 1;
    this.#speak.level = value;
    const ring = this.speakers.get(this.#speak.token);
    // A gentle lift (value^0.75) so a murmur still stands up off the rule; silence stays flat.
    if (ring && mic) this.#fan(ring, [value ** 0.75, ring.fan[0], ring.fan[1]]);
    else if (ring) this.#settleFan(ring, this.#speak);
    this.#speakLane?.style.setProperty("--glrp-level", value.toFixed(2));
  }

  /**
   * The fans for what the speaker is now, without inventing a reading. A new speaking session (another
   * GM, a new start) or a change of mic starts from silence; no mic, or zero motion, rests them.
   */
  #settleFan(ring, next) {
    const still = this.#still(true);
    ring.el.classList.toggle("glrp-speak--still", still);
    const mic = Boolean(next.mic) && !still;
    const session = `${next.from ?? ""}:${next.at ?? ""}:${mic ? "mic" : "rest"}`;
    if (!mic) this.#fan(ring, Array(3).fill(still ? FAN_STILL : FAN_REST));
    else if (ring.session !== session) this.#fan(ring, [0, 0, 0]);
    ring.session = session;
    this.#speakLane?.style.setProperty("--glrp-level", mic ? (Number(next.level) || 0).toFixed(2) : "1");
  }

  /** The tag's name, redrawn only when it changes. */
  #label(ring, name, unknown) {
    const key = `${unknown ? 1 : 0}:${name}`;
    if (ring.label === key) return;
    ring.label = key;
    const el = ring.el.querySelector(".glrp-speak-name");
    if (!el) return;
    el.innerHTML = speakingNameHTML(name);
    el.classList.toggle("glrp-speak-name--unknown", Boolean(unknown));
  }

  /**
   * Read every steel tag's name again (who may read it can change while it waits out its moment), or
   * take it down at once. `resolve(ring)` gives `{ name, unknown }`, or null for a tag that must go.
   */
  relabelPast(resolve) {
    for (const ring of [...this.speakers.values()]) {
      if (!ring.last || ring.leaving) continue;
      const who = resolve(ring);
      if (who) this.#label(ring, who.name, who.unknown);
      else this.#dropRing(ring, true);
    }
  }

  /**
   * Whether the suite's motion tier is zero, read at most once a second (a tier can change at any time
   * and has no event): at zero the tag holds still and skips its arrival and exit.
   */
  #still(now = false) {
    const t = performance.now();
    if (now || t - (this.#stillAt ?? -1e9) > 1000) {
      this.#stillAt = t;
      this.#stillMemo = motionScale(this.layer) === 0;
    }
    return this.#stillMemo;
  }
  #stillAt = null;
  #stillMemo = false;

  /** Write a tag's three readings, nearest the name first. Only these three properties change. */
  #fan(ring, values) {
    ring.fan = values;
    values.forEach((v, i) => ring.el.style.setProperty(`--glrp-v${i}`, v.toFixed(2)));
  }

  #lastSpoke(ring) {
    clearTimeout(ring.timer);
    ring.last = true;
    this.#fan(ring, [0, 0, 0]);
    ring.el.classList.remove("glrp-speak--arrive");
    ring.el.classList.add("glrp-speak--last");
    ring.timer = setTimeout(() => this.#dropRing(ring), SPEAKING.last);
  }

  #dropRing(ring, now = false) {
    clearTimeout(ring.timer);
    ring.observer?.disconnect();
    if (this.speakers.get(ring.token) === ring) this.speakers.delete(ring.token);
    if (now) {
      ring.el.remove();
      return this.#listen();
    }
    ring.leaving = true;
    // A steel ring leaves steel: dropping `--last` first would flash it back to paper on its way out.
    ring.el.classList.remove("glrp-speak--arrive");
    ring.el.classList.add("glrp-speak--gone");
    setTimeout(() => {
      ring.el.remove();
      this.#listen();
    }, scaledMs(LEAVE_MS, this.layer, 16));
  }

  /** The lane plate for this speaker, built once and renamed in place. */
  #laneFor(next) {
    const label = game.i18n.localize("GLRP.speaking.label");
    const html = speakingLaneHTML({ name: next.name, img: next.img, label });
    if (this.#speakLane?.dataset.glrpFor !== `${next.scene}:${next.token}:${next.name}`) {
      const wasShown = this.#speakLane?.classList.contains("glrp-speak-lane--on");
      this.#speakLane?.remove();
      this.#speakLane = parse(html);
      this.#speakLane.dataset.glrpFor = `${next.scene}:${next.token}:${next.name}`;
      if (wasShown) this.#speakLane.classList.add("glrp-speak-lane--on");
      this.lane.prepend(this.#speakLane);
    }
    if (!this.#speakEdge?.isConnected) {
      this.#speakEdge = parse(speakingEdgeHTML());
      this.#speakEdge.style.visibility = "hidden";
      this.layer.append(this.#speakEdge);
    }
  }

  #showSpeakLane(on) {
    const plate = this.#speakLane;
    if (!plate) return;
    if (plate.classList.contains("glrp-speak-lane--on") === on) return;
    plate.classList.toggle("glrp-speak-lane--on", on);
    if (on) this.#placeLane();
    this.#watchLane();
  }

  #hideSpeakLane() {
    const plate = this.#speakLane;
    if (!plate) return;
    this.#speakLane = null;
    plate.classList.remove("glrp-speak-lane--on");
    setTimeout(() => plate.remove(), scaledMs(LEAVE_MS, this.layer, 16));
    this.#watchLane();
  }

  /**
   * Ring, lane plate or nothing for the live speaker, on this viewer's screen right now, and the edge
   * chevron toward a token they can see that is off their screen. Returns the token's screen point
   * when it is drawn as a ring, for placement.
   */
  #routeSpeaker(dio = diorama()) {
    const s = this.#speak;
    if (!s) return null;
    const doc = game.scenes?.get(s.scene)?.tokens?.get(s.token) ?? null;
    const onScene = Boolean(canvas?.ready && canvas.scene?.id === s.scene);
    const token = onScene ? canvas.tokens?.get(s.token) ?? null : null;
    let point = null;
    let viewport = null;
    if (token?.visible) {
      if (dio) {
        point = this.#point3d(dio, token, "below");
        viewport = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
      } else {
        const rect = canvas.app?.view?.getBoundingClientRect?.();
        if (rect) {
          const c = token.center ?? { x: token.x, y: token.y };
          const p = canvas.stage.worldTransform.apply(c);
          point = { x: rect.left + p.x, y: rect.top + p.y };
          viewport = { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
        }
      }
    }
    const route = speakingRoute({
      speaking: true,
      overlaysOn: overlaysOn(),
      token: doc ? { exists: true, hidden: Boolean(doc.hidden), onScene, visible: Boolean(token?.visible), onScreen: onScreen(point, viewport, 0) } : null
    });
    this.#showSpeakLane(route === "lane");
    const edge = route === "lane" && point ? edgePoint(point, viewport) : null;
    if (this.#speakEdge) {
      if (edge) {
        this.#speakEdge.style.visibility = "";
        this.#speakEdge.style.translate = `${Math.round(edge.x)}px ${Math.round(edge.y)}px`;
        this.#speakEdge.style.rotate = `${edge.angle.toFixed(1)}deg`;
      } else this.#speakEdge.style.visibility = "hidden";
    }
    const ring = this.speakers.get(s.token);
    if (ring && route !== "ring") ring.el.style.visibility = "hidden";
    return route === "ring" ? point : null;
  }

  /**
   * Every speaking tag over its token's top edge (a standee's head in Diorama), at the token's screen
   * scale. A balloon over the token names them already: the tag folds to its fans and stands on top of
   * the balloon instead. Runs after the balloons are placed, so it reads where they went this frame.
   */
  #placeRings(dio) {
    const live = this.#speak?.token ?? null;
    const livePoint = this.#routeSpeaker(dio);
    const rect = dio ? null : canvas?.app?.view?.getBoundingClientRect?.();
    const view = rect ? { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom } : { left: 0, right: innerWidth, top: 0, bottom: innerHeight };
    const still = this.#still();
    for (const ring of this.speakers.values()) {
      const token = canvas?.ready && canvas.scene?.id === ring.scene ? canvas.tokens?.get(ring.token) : null;
      const isLive = ring.token === live && !ring.leaving;
      const at = (place) => (dio ? this.#point3d(dio, token, place) : rect ? this.#screenPoint(token, place, rect) : null);
      let point = null;
      let scale = 1;
      // The live speaker is drawn only where its route says tag; the others wherever their token shows.
      if (token?.visible && !token.document?.hidden && overlaysOn() && (!isLive || livePoint)) {
        point = at("above");
        scale = overlayScale(dio ? this.#scale3d(dio, token) : canvas.stage.scale?.x ?? 1);
        // One who spoke before and is now off screen has no tag: the clamp below is for the live one,
        // whose route already said it is on screen, and would pin a steel tag over somebody else's.
        if (!isLive && !onScreen(point, view, 0)) point = null;
      }
      if (!point) {
        ring.el.style.visibility = "hidden";
        continue;
      }
      // A balloon drawn over the token names them already: the tag folds and stands on it.
      const stacks = [this.stacks.get(`${ring.token}:above`), this.stacks.get(`${ring.token}:below`)];
      const over = stacks.find((stack) => stack?.box?.over);
      const under = stacks.find((stack) => stack?.box && !stack.box.over);
      let attached = Boolean(over);
      if (over) point = { x: over.box.x, y: over.box.top };
      // No room above the token (or its balloon): hang the tag under it instead, under a caption there
      // if there is one, pointing up; with no room there either, keep it on screen at the top.
      let flipped = false;
      const height = TAG_HEIGHT * scale;
      if (point.y - height < view.top) {
        const below = under ? { x: under.box.x, y: under.box.bottom } : at("below");
        if (below && below.y + height <= view.bottom) {
          point = below;
          flipped = true;
          attached = Boolean(under);
        } else point = { x: point.x, y: view.top + height };
      }
      // Kept inside the view sideways, as a balloon is; the wedge leans back toward the token.
      const half = (ring.width * scale) / 2 + 8;
      const left = view.left + half;
      const right = view.right - half;
      const x = left > right ? (left + right) / 2 : Math.min(right, Math.max(left, point.x));
      const reach = Math.max(0, ring.width / 2 - 12);
      const lean = Math.max(-reach, Math.min(reach, (point.x - x) / scale));
      ring.el.style.visibility = "";
      ring.el.style.translate = `${Math.round(x)}px ${Math.round(point.y)}px`;
      ring.el.style.setProperty("--glrp-scale", scale.toFixed(3));
      ring.el.style.setProperty("--glrp-wedge-x", `${Math.round(lean)}px`);
      ring.el.classList.toggle("glrp-speak--under", flipped);
      ring.el.classList.toggle("glrp-speak--bubbled", attached);
      ring.el.classList.toggle("glrp-speak--still", still);
    }
  }

  /* ── tokens ─────────────────────────────────────────────────────────── */

  #tokenFor(message) {
    const speaker = message?.speaker;
    if (!canvas?.ready || !speaker?.token || speaker.scene !== canvas.scene?.id) return null;
    return canvas.tokens?.get(speaker.token) ?? null;
  }

  #tokenFacts(token) {
    const dio = diorama();
    if (dio) {
      // The view covers the window; a token with no standee there is not on screen.
      const point = token.visible ? this.#point3d(dio, token, "above") : null;
      const viewport = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
      return { onScene: true, visible: Boolean(token.visible), onScreen: onScreen(point, viewport) };
    }
    const rect = canvas.app?.view?.getBoundingClientRect?.();
    const point = rect ? this.#screenPoint(token, "above", rect) : null;
    const viewport = rect ? { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom } : null;
    return { onScene: true, visible: Boolean(token.visible), onScreen: onScreen(point, viewport) };
  }

  /**
   * Where a token's line hangs in the 3D view, client px, or null when its token has no standee on
   * this viewer's board. "above" is over the standee's head; "below" is its feet on the 3D ground.
   */
  #point3d(dio, token, place) {
    let head = null;
    try {
      head = finitePoint(dio.tokenAnchor?.(token.id));
    } catch {
      return null;
    }
    if (!head || place === "above") return head;
    const c = token.center ?? { x: token.x, y: token.y };
    try {
      return finitePoint(dio.project?.(c.x, c.y, Number(token.document?.elevation) || 0));
    } catch {
      return null;
    }
  }

  /** Screen px per scene px around a token in the 3D view: the stage scale's equivalent. */
  #scale3d(dio, token) {
    const size = canvas?.grid?.size || canvas?.dimensions?.size || 100;
    const c = token.center ?? { x: token.x, y: token.y };
    const e = Number(token.document?.elevation) || 0;
    try {
      const o = finitePoint(dio.project?.(c.x, c.y, e));
      const ax = finitePoint(dio.project?.(c.x + size, c.y, e));
      const ay = finitePoint(dio.project?.(c.x, c.y + size, e));
      if (!o || !ax || !ay) return 1;
      return (Math.hypot(ax.x - o.x, ax.y - o.y) + Math.hypot(ay.x - o.x, ay.y - o.y)) / 2 / size;
    } catch {
      return 1;
    }
  }

  #screenPoint(token, place, rect) {
    const c = token.center ?? { x: token.x, y: token.y };
    const h = token.h ?? 0;
    const p = canvas.stage.worldTransform.apply({ x: c.x, y: place === "above" ? token.y : token.y + h });
    return { x: rect.left + p.x, y: rect.top + p.y };
  }

  #pushToken(token, place, line) {
    const key = `${token.id}:${place}`;
    let stack = this.stacks.get(key);
    if (!stack || stack.mode !== (place === "below" ? "do" : line.mode)) {
      // A stack is one shape: a Say balloon and a Think cloud over the same token do not share a tail.
      if (stack) for (const old of [...stack.lines]) this.#dropTokenLine(stack, old);
      stack = this.#buildStack(token.id, place, place === "below" ? "do" : line.mode);
      this.stacks.set(key, stack);
    }
    // A line arriving while the last one is leaving keeps the stack (and its tail) up.
    stack.el.classList.remove("glrp-leaving");
    line.el = parse(bubbleLineHTML(line));
    line.el.classList.add("glrp-enter");
    stack.stackEl.append(line.el);
    const { list, evicted } = pushStack(stack.lines, line, STACK.token);
    stack.lines = list;
    for (const old of evicted) this.#dropTokenLine(stack, old, { keepInList: true });
    this.#markOld(stack.lines);
    line.timer = setTimeout(() => this.#dropTokenLine(stack, line), line.life);
    this.#listen();
    this.#place();
  }

  #buildStack(tokenId, place, mode) {
    const el = document.createElement("div");
    el.className = `glrp-bub glrp-bub--${place}`;
    el.dataset.glrpMode = mode;
    const stackEl = document.createElement("div");
    stackEl.className = "glrp-bub-stack";
    el.append(stackEl);
    const tail = bubbleTailHTML(mode);
    if (tail) el.append(parse(tail));
    this.layer.append(el);
    // The ticker only reads cached dimensions, even with several speakers.
    const stack = { key: `${tokenId}:${place}`, tokenId, place, mode, el, stackEl, lines: [], width: 0, height: 0 };
    stack.observer = new ResizeObserver(([entry]) => {
      stack.width = entry.contentRect.width;
      stack.height = entry.contentRect.height;
    });
    stack.observer.observe(el);
    return stack;
  }

  #dropTokenLine(stack, line, { keepInList = false } = {}) {
    clearTimeout(line.timer);
    if (!keepInList) stack.lines = stack.lines.filter((l) => l !== line);
    this.#leave(line.el, () => {
      if (stack.lines.length) return;
      // A stack replaced by one of another shape (a Think over a token whose Say is still leaving) is no
      // longer in the map, but its element is still in the layer: it goes too, or every switch between
      // Say and Think over one token left an invisible husk behind for the rest of the session.
      stack.observer.disconnect();
      stack.el.remove();
      if (this.stacks.get(stack.key) !== stack) return;
      this.stacks.delete(stack.key);
      this.#listen();
    });
    if (!keepInList) this.#markOld(stack.lines);
    if (!stack.lines.length) stack.el.classList.add("glrp-leaving");
  }

  /* ── the caption lane ───────────────────────────────────────────────── */

  #pushLane(line) {
    line.el = parse(laneLineHTML(line));
    line.el.dataset.glrpMode = line.mode;
    line.el.classList.add("glrp-enter");
    this.lane.append(line.el);
    const { list, evicted } = pushStack(this.laneLines, line, STACK.lane);
    this.laneLines = list;
    for (const old of evicted) this.#dropLaneLine(old, { keepInList: true });
    this.#markOld(this.laneLines);
    line.timer = setTimeout(() => this.#dropLaneLine(line), line.life);
    this.#placeLane();
    this.#watchLane();
  }

  #dropLaneLine(line, { keepInList = false } = {}) {
    clearTimeout(line.timer);
    if (!keepInList) this.laneLines = this.laneLines.filter((l) => l !== line);
    this.#leave(line.el);
    if (!keepInList) this.#markOld(this.laneLines);
    this.#watchLane();
  }

  /**
   * While a caption is up, a window resize or the sidebar opening, closing or sliding re-places the
   * lane, so a line never sits off centre or under the sidebar until the next one arrives. The observer
   * sees every size the sidebar passes through on its transition, the last one included.
   */
  #laneWatch = null;
  #watchLane() {
    const plate = this.#speakLane?.classList.contains("glrp-speak-lane--on");
    const want = (this.laneLines.length > 0 || Boolean(plate)) && Boolean(this.lane);
    if (want === Boolean(this.#laneWatch)) return;
    if (!want) {
      this.#laneWatch.observer?.disconnect();
      removeEventListener("resize", this.#laneWatch.place);
      this.#laneWatch = null;
      return;
    }
    const place = () => this.lane && this.#placeLane();
    const sidebar = document.getElementById("sidebar");
    const observer = sidebar && typeof ResizeObserver === "function" ? new ResizeObserver(place) : null;
    observer?.observe(sidebar);
    addEventListener("resize", place);
    this.#laneWatch = { place, observer };
  }

  /**
   * Over the hotbar and clear of it, centred where the hotbar is centred (the space left of the
   * sidebar), never under the sidebar. Foundry moves the hotbar when the chat notifications open and
   * the sidebar when it collapses, so this is measured on every new line (`laneBox`).
   */
  #placeLane() {
    const rect = (id) => {
      const r = document.getElementById(id)?.getBoundingClientRect?.();
      return r && r.width > 0 && r.height > 0 ? r : null;
    };
    const hotbar = rect("hotbar");
    const sidebar = rect("sidebar");
    const box = laneBox({ width: innerWidth, height: innerHeight, hotbar, sidebarLeft: sidebar ? sidebar.left : null });
    this.lane.style.left = `${box.center}px`;
    this.lane.style.width = `${box.width}px`;
    this.lane.style.bottom = `${box.bottom}px`;
  }

  /* ── shared ─────────────────────────────────────────────────────────── */

  /** Every line but the newest is dimmed. */
  #markOld(lines) {
    lines.forEach((line, i) => {
      line.el?.classList.toggle("glrp-old", i < lines.length - 1);
      if (line.el?.classList.contains("glrp-balloon")) {
        line.el.classList.toggle("glrp-continuation", line.name === lines[i + 1]?.name);
      }
    });
  }

  #leave(el, done) {
    if (!el || el.classList.contains("glrp-leaving")) return done?.();
    el.classList.remove("glrp-enter");
    el.classList.add("glrp-leaving");
    const finish = () => {
      el.remove();
      done?.();
    };
    el.addEventListener("animationend", finish, { once: true });
    setTimeout(finish, LEAVE_MS + 100);
  }

  #mount() {
    if (!this.layer?.isConnected) {
      this.layer = document.createElement("div");
      this.layer.id = CSS.layer;
      this.layer.className = `${CSS.layer} gl-type`;
      this.layer.setAttribute("aria-hidden", "true");
      document.body.append(this.layer);
    }
    if (!this.lane?.isConnected) {
      this.lane = document.createElement("div");
      this.lane.id = CSS.lane;
      this.lane.className = `${CSS.lane} gl-type`;
      this.lane.setAttribute("role", "log");
      this.lane.setAttribute("aria-live", "polite");
      document.body.append(this.lane);
    }
  }

  /**
   * Run placement while anything is up: the PIXI ticker for the board, and animation frames while
   * Diorama's 3D view is open (its camera and standees move with no canvas frame behind them). Each
   * loop notices the view opening or closing and hands over, re-placing at once.
   */
  #listen() {
    const ticker = canvas?.app?.ticker;
    const busy = this.stacks.size > 0 || this.typers.size > 0 || this.speakers.size > 0;
    if (busy && !this.#tick && ticker) {
      this.#tick = () => {
        if (diorama()) this.#listen();
        else this.#place();
      };
      ticker.add(this.#tick);
    } else if (!busy && this.#tick) {
      ticker?.remove(this.#tick);
      this.#tick = null;
    }
    const over3d = busy && Boolean(diorama());
    if (over3d && !this.#raf) this.#raf = requestAnimationFrame(this.#frame3d);
    else if (!over3d && this.#raf) {
      cancelAnimationFrame(this.#raf);
      this.#raf = 0;
    }
  }

  #frame3d = () => {
    this.#raf = 0;
    this.#place();
    this.#listen();
  };

  #placeBubble(stack, point, scale, viewport, project) {
    const { el, width, height, place, tokenId } = stack;
    if (!onScreen(point, viewport, 0)) {
      el.style.visibility = "hidden";
      stack.box = null;
      return;
    }
    const other = place === "above" ? "below" : "above";
    const space = place === "above" ? point.y - viewport.top : viewport.bottom - point.y;
    const opposite = space < height * scale + 8 && !this.stacks.has(`${tokenId}:${other}`) ? project(other) : null;
    const { x, y, tailX, flip } = bubblePlacement({ point, opposite, place, width, height, scale, viewport });
    el.classList.toggle("glrp-flip", flip);
    el.style.visibility = "";
    el.style.translate = `${Math.round(x)}px ${Math.round(y)}px`;
    el.style.setProperty("--glrp-scale", scale.toFixed(3));
    el.style.setProperty("--glrp-tail-x", `${Math.round(tailX)}px`);
    // Where the balloon ends, for the speaking tag to stand on, or hang under (`#placeRings`).
    const over = (stack.place === "above") !== flip;
    stack.box = { over, x, top: y - 6 - height * scale, bottom: y + 4 + height * scale };
  }

  #place() {
    const dio = diorama();
    if (dio) return this.#place3d(dio);
    const rect = canvas?.app?.view?.getBoundingClientRect?.();
    if (!rect || !canvas.stage) return this.#routeSpeaker(null);
    const scale = overlayScale(canvas.stage.scale?.x ?? 1);
    for (const stack of this.stacks.values()) {
      const token = canvas.tokens?.get(stack.tokenId);
      // A token that went out of this viewer's sight takes its bubble out of sight with it.
      if (!token || !token.visible) {
        stack.el.style.visibility = "hidden";
        stack.box = null;
        continue;
      }
      const p = this.#screenPoint(token, stack.place, rect);
      this.#placeBubble(stack, p, scale, rect, place => this.#screenPoint(token, place, rect));
    }
    this.#placeRings(null);
    for (const [tokenId, typer] of this.typers) {
      const token = canvas.tokens?.get(tokenId);
      // Over the token's top-right corner, clear of the balloon that will replace it.
      if (!token || !token.visible) {
        typer.el.style.visibility = "hidden";
        continue;
      }
      const p = canvas.stage.worldTransform.apply({ x: token.x + (token.w ?? 0), y: token.y });
      typer.el.style.visibility = "";
      typer.el.style.translate = `${Math.round(rect.left + p.x)}px ${Math.round(rect.top + p.y)}px`;
      typer.el.style.setProperty("--glrp-scale", scale.toFixed(3));
    }
  }

  /**
   * Placement over Diorama's 3D view. A token Foundry hides from this viewer, or one with no standee
   * on their board, gets no bubble and no pill: hiding here is privacy as much as layout.
   */
  #place3d(dio) {
    const hide = (el) => {
      el.style.visibility = "hidden";
    };
    for (const stack of this.stacks.values()) {
      const token = canvas?.tokens?.get(stack.tokenId);
      const p = token?.visible ? this.#point3d(dio, token, stack.place) : null;
      if (!p) {
        hide(stack.el);
        stack.box = null;
        continue;
      }
      const viewport = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
      this.#placeBubble(stack, p, overlayScale(this.#scale3d(dio, token)), viewport, place => this.#point3d(dio, token, place));
    }
    this.#placeRings(dio);
    for (const [tokenId, typer] of this.typers) {
      const token = canvas?.tokens?.get(tokenId);
      const head = token?.visible ? this.#point3d(dio, token, "above") : null;
      if (!head) {
        hide(typer.el);
        continue;
      }
      // Beside the standee's head, where the board puts it at the token's top-right corner.
      const px = this.#scale3d(dio, token);
      const x = head.x + ((token.w ?? 0) / 2) * px;
      typer.el.style.visibility = "";
      typer.el.style.translate = `${Math.round(x)}px ${Math.round(head.y)}px`;
      typer.el.style.setProperty("--glrp-scale", overlayScale(px).toFixed(3));
    }
  }
}

export const overlay = new Overlay();
