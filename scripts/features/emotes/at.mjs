/**
 * Emotes: at people, on this screen. Each viewer decides where: at the token they see, at their own
 * hero in the HUD, or with a face at the foot of the screen for one of the party who isn't there.
 */
import { SUITE_ID } from "../../core/const.mjs";
import { escapeHTML as esc } from "../../core/util.mjs";
import { emoteName } from "../../core/emotes.mjs";
import { motionScale, scaledMs } from "../../core/theme.mjs";
import { SIZE, TIMES } from "./constants.mjs";
import { movingHTML } from "./draw.mjs";
import { placeOf } from "./model.mjs";
import { actorOf, faceOf } from "./who.mjs";

const LEAVE = 120; // --gl-d-tap
let layer = null, foot = null, ticking = null, raf = 0;
const up = new Map(); // who → { el, token, timer }

const parse = (html) => { const t = document.createElement("template"); t.innerHTML = html; return t.content.firstElementChild; };
const diorama = () => { try { const d = game.modules.get(SUITE_ID)?.api?.features?.diorama; return d?.isOpen?.() ? d : null; } catch { return null; } };
const still = () => motionScale() < 1;

function mount() {
  if (layer?.isConnected) return;
  layer = Object.assign(document.createElement("div"), { id: "glem-layer" });
  foot = Object.assign(document.createElement("div"), { id: "glem-foot" });
  foot.setAttribute("role", "log");
  foot.setAttribute("aria-live", "polite");
  document.body.append(layer, foot);
}

/** The upper right corner of a token on the screen, and how large a scene pixel is there; or null. */
function corner(token) {
  const dio = diorama();
  if (dio) {
    try {
      const p = dio.tokenAnchor?.(token.id);
      return p && Number.isFinite(p.x) ? { x: p.x + 20, y: p.y, k: 1 } : null;
    } catch { return null; }
  }
  const rect = canvas.app?.view?.getBoundingClientRect?.();
  if (!rect) return null;
  const p = canvas.stage.worldTransform.apply({ x: token.x + (token.w ?? 0), y: token.y });
  return { x: rect.left + p.x, y: rect.top + p.y, k: canvas.stage.scale?.x ?? 1 };
}
const inView = (p) => !!p && p.x > 10 && p.y > 0 && p.x < innerWidth - 10 && p.y < innerHeight - 10;

function place() {
  for (const one of up.values()) {
    if (!one.token) continue;
    const token = canvas?.tokens?.get(one.token);
    const p = token?.visible ? corner(token) : null;
    one.el.style.visibility = inView(p) ? "" : "hidden";
    if (!p) continue;
    // Its middle on the token's edge, and mostly under the top: what the token says stands over it.
    const k = Math.min(1.15, Math.max(0.62, 0.55 + p.k * 0.45));
    one.el.style.translate = `${Math.round(p.x)}px ${Math.round(p.y + SIZE.token * k * 0.3)}px`;
    one.el.style.scale = k.toFixed(3);
  }
}
function follow() {
  const need = [...up.values()].some((o) => o.token);
  const ticker = canvas?.app?.ticker;
  if (need && !ticking && ticker) { ticking = () => { if (!diorama()) place(); }; ticker.add(ticking); } else if (!need && ticking) { ticker?.remove(ticking); ticking = null; }
  if (need && diorama()) raf ||= requestAnimationFrame(() => { raf = 0; place(); follow(); });
}

function go(who, now = false) {
  const one = up.get(who);
  if (!one) return;
  clearTimeout(one.timer);
  up.delete(who);
  one.el.classList.add("is-leaving");
  if (now) one.el.remove(); else setTimeout(() => one.el.remove(), scaledMs(LEAVE, layer, 16));
  follow();
}
export function clear() { for (const who of [...up.keys()]) go(who, true); }

/** Over whatever stands at the foot of the screen: the hotbar, or the PF2e HUD. */
function placeFoot() {
  const mid = innerWidth / 2;
  const tops = ["#hotbar", "#gph-host .gph-body", "#glrp-lane"].map((s) => document.querySelector(s)?.getBoundingClientRect())
    .filter((r) => r && r.width > 0 && r.height > 0 && r.left < mid + 90 && r.right > mid - 90 && r.top > innerHeight / 2).map((r) => r.top);
  foot.style.bottom = `${Math.round(innerHeight - Math.min(innerHeight - 24, ...tops) + 10)}px`;
}

/** Show it: `w` is { scene, token, actor }, already found to be true of `user`. */
export function show(w, slug, user) {
  const actor = actorOf(w);
  const token = canvas?.ready && canvas.scene?.id === w.scene ? canvas.tokens?.get(w.token) ?? null : null;
  const hud = actor && actor.id === game.user.character?.id ? document.querySelector("#gph-host .gph-plinth")?.getBoundingClientRect() : null;
  const where = placeOf({ visible: !!token?.visible, onScreen: !!token?.visible && inView(corner(token)), hero: !!hud?.width, party: !!actor?.hasPlayerOwner });
  if (!where) return;
  mount();
  const key = w.token ?? w.actor;
  go(key, true);
  const face = faceOf(w, user), label = `${face.name}: ${emoteName(slug)}`, moves = !still();
  let el;
  if (where === "foot") {
    el = parse(`<div class="glem-plate gl-type"><img src="${esc(face.img ?? "")}" alt=""><b>${esc(face.name)}</b>${movingHTML(slug, SIZE.foot, { moves, label: emoteName(slug) })}</div>`);
    placeFoot();
    foot.append(el);
  } else {
    el = parse(`<div class="glem-at">${movingHTML(slug, where === "hero" ? SIZE.hero : SIZE.token, { moves, label })}</div>`);
    if (where === "hero") el.style.translate = `${Math.round(hud.right - 20)}px ${Math.round(hud.top + 24)}px`;
    layer.append(el);
  }
  up.set(key, { el, token: where === "token" ? w.token : null, timer: setTimeout(() => go(key), TIMES.shown) });
  place();
  follow();
}
