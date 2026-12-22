import { seesTruth } from "../../core/gm-authority.mjs";
import { cssVar, INK_SIGNAL, onThemeChange } from "../../core/theme.mjs";
import { registerWrapper } from "../../core/wrapper.mjs";
import { resolveIcon } from "../hexcrawl/icons.mjs";
import { L } from "./model.mjs";
import { adjust, effects, statusOf } from "./store.mjs";

export function visibleBadges(actor, gm) {
  return effects(actor).flatMap(item => {
    const d = statusOf(item).definition;
    if (!gm && (d.hidden || item.system.unidentified)) return [];
    return [{ icon: d.icon, color: d.color, count: item.system.badge?.value }];
  });
}

const ownBadge = Symbol("glcs");
let revision = 0;

function spriteFor({ icon, color, count }) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d");
  const ink = cssVar("--gl-is-ink-0", INK_SIGNAL.ink0);
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.arc(64, 64, 63, 0, 2 * Math.PI);
  ctx.fill();
  ctx.fillStyle = color;
  const font = resolveIcon("fa-solid fa-" + icon) ?? resolveIcon("fa-solid fa-star");
  ctx.font = `${font?.fontWeight ?? "900"} 78px ${font?.fontFamily ?? "sans-serif"}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(font?.char ?? "?", count == null ? 64 : 55, count == null ? 64 : 52, 90);
  if (count != null) {
    ctx.font = "bold 62px sans-serif";
    ctx.textAlign = "right";
    ctx.strokeStyle = ink;
    ctx.lineWidth = 12;
    ctx.lineJoin = "round";
    ctx.fillStyle = cssVar("--gl-is-text", INK_SIGNAL.text);
    ctx.strokeText(String(count), 120, 98, 104);
    ctx.fillText(String(count), 120, 98, 104);
  }
  const texture = PIXI.Texture.from(canvas);
  const sprite = new PIXI.Sprite(texture);
  sprite.once("destroyed", () => texture.destroy(true));
  return sprite;
}

// Both Foundry and Effects Halo lay out sprites in token.effects. Insert
// ours before layout so neither needs a second draw or a private API.
function syncSprites(token) {
  const gm = seesTruth();
  const badges = token.actor && (gm || !(token.document.hidden || token.document.isSecret))
    ? visibleBadges(token.actor, gm) : [];
  const current = token.effects.children.filter(child => child[ownBadge]);
  const keys = badges.map(b => JSON.stringify([revision, b]));
  if (current.length === keys.length && current.every((child, i) => child[ownBadge] === keys[i])) return;
  for (const sprite of current) sprite.destroy();
  badges.forEach((badge, i) => {
    const sprite = spriteFor(badge);
    sprite[ownBadge] = keys[i];
    token.effects.addChild(sprite);
  });
}

function decoratePanel(_app, html, { actor }) {
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (actor) decorateRows(root, actor);
  // The default Resource Trackers dock steps aside for this
  // (`clocks-tracker-trackers.css`). The panel re-renders with no actor when it empties.
  document.body.classList.toggle("glcs-in-panel", Boolean(root?.querySelector(".glcs-face")));
}

function decorateRows(root, actor) {
  for (const row of root?.querySelectorAll(".effect-item[data-item-id]") ?? []) {
    const item = actor.items.get(row.dataset.itemId);
    const d = statusOf(item)?.definition;
    const face = row.querySelector(".icon");
    if (!d || !face || face.classList.contains("glcs-face")) continue;
    if (!seesTruth() && (d.hidden || item.system.unidentified)) {
      row.remove();
      continue;
    }
    face.classList.add("glcs-face");
    face.style.backgroundImage = "none";
    const glyph = document.createElement("i");
    glyph.className = "fa-solid fa-" + d.icon;
    glyph.style.color = d.color;
    face.prepend(glyph);
    // Retain the panel's native left/right clicks and duration tooltip.
    if (!seesTruth() || item.isLocked || item.isExpired) continue;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "glcs-clear";
    button.title = L("removeName", { name: item.name });
    button.setAttribute("aria-label", button.title);
    button.innerHTML = '<i class="fa-solid fa-xmark"></i>';
    button.addEventListener("contextmenu", event => { event.stopPropagation(); event.preventDefault(); });
    button.addEventListener("click", event => {
      event.stopPropagation();
      adjust(actor, item.id, 0).catch(error => ui.notifications.error(error.message));
    });
    face.append(button);
  }
}

export function installBadges() {
  registerWrapper("foundry.canvas.placeables.Token.prototype._refreshEffects", function (wrapped, ...args) {
    syncSprites(this);
    return wrapped(...args);
  });
  const refresh = token => token.renderFlags?.set({ refreshEffects: true });
  const redraw = () => globalThis.canvas?.tokens?.placeables?.forEach(refresh);
  for (const hook of ["createItem", "updateItem", "deleteItem"]) {
    Hooks.on(hook, item => {
      if (statusOf(item)) item.actor?.getActiveTokens(false, false)?.forEach(refresh);
    });
  }
  Hooks.on("renderEffectsPanel", decoratePanel);
  Hooks.on("closeEffectsPanel", () => document.body.classList.remove("glcs-in-panel"));
  Hooks.on("updateWorldTime", redraw);
  Hooks.on("updateCombat", redraw);
  const repaint = () => { revision++; redraw(); };
  Hooks.on("canvasReady", () => document.fonts.ready.then(repaint));
  onThemeChange(repaint);
}
