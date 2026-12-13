/** Spellglass. Tactical fields, under the tokens, clipped by
 * PF2e's coverage. Only the exact boundary and the token marks go above
 * the actors. Geometry is rebuilt on a zoom step, never for an idle frame. */
import { alertLevel } from "../anim.mjs";
import { SHAPE } from "../constants.mjs";
import { INK } from "./look.mjs";
import { areaOutline, dashes, partialLoops } from "./outline.mjs";
const TAU = Math.PI * 2;
const unit = (x) => Math.max(0, Math.min(1, x));
function ink(g, paths, w, color, alpha) {
  g.lineStyle({ width: w, color, alpha, join: "round", cap: "round" });
  for (const p of paths) {
    if (p.length < 4) continue;
    g.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
  }
}

const HATCH = { dashed: 0.62, dotted: 0.11, chain: 0.38, tape: 0.78 };

/** Function-specific divisions of the small source mark. */
export const DIVISIONS = Object.freeze({
  shards: [3, 0.16],
  cross: [4, 0.08],
  chevron: [3, 0.28],
  scales: [6, 0.065],
  zigzag: [5, 0.32],
  net: [8, 0.14],
  fog: [2, 0.27],
  cobble: [4, 0.21],
  scan: [2, 0.4],
  sigil: [7, 0.08],
  tape: [12, 0.33],
  dots: [1, 0.1],
});

function sourceMark(PIXI, profile, tint) {
  const g = new PIXI.Graphics();
  const [n, gap] = DIVISIONS[profile] ?? DIVISIONS.dots;
  for (const [width, color, alpha] of [
    [3.8, INK, 0.8],
    [1.5, tint, 1],
  ]) {
    g.lineStyle(width, color, alpha);
    for (let i = 0; i < n; i++) {
      const start = ((i + 0.5 * gap) * TAU) / n,
        end = ((i + 1 - 0.5 * gap) * TAU) / n;
      g.moveTo(34 * Math.cos(start), 34 * Math.sin(start));
      g.arc(0, 0, 34, start, end);
    }
    for (let i = 0; i < 4; i++) {
      const a = (i * TAU) / 4;
      g.moveTo(8 * Math.cos(a), 8 * Math.sin(a));
      g.lineTo(24 * Math.cos(a), 24 * Math.sin(a));
    }
  }
  g.lineStyle(0);
  g.beginFill(tint);
  g.drawCircle(0, 0, 2.5);
  g.endFill();
  return g;
}

export class AreaView {
  constructor(PIXI, { geometry, cells, look, zoom = 1 }) {
    this.PIXI = PIXI;
    this.geometry = geometry;
    this.look = look;
    this.outline = areaOutline(geometry, cells);
    this.zoom = zoom > 0 ? zoom : 1;
    this.offset = { x: 0, y: 0 };
    this.markRects = [];
    const container = () => new PIXI.Container();
    const graphic = () => new PIXI.Graphics();
    this.ground = container();
    this.overlay = container();
    this.ground.eventMode = this.overlay.eventMode = "none";
    this.ground.name = "gl-aoe-area-ground";
    this.overlay.name = "gl-aoe-area-overlay";
    const { loops, blocked, lattice, rects } = this.outline;
    this.boundary = loops.map((p) => [...p.flat(), ...p[0]]);
    this.mask = graphic();
    this.mask.beginFill(0xffffff);
    if (lattice) for (const box of rects) this.mask.drawRect(...box);
    else for (const p of loops) this.mask.drawPolygon(p.flat());
    this.mask.endFill();
    this.field = container();
    this.field.mask = this.mask;
    this.seal = container();
    this.under = graphic();
    this.lip = graphic();
    this.seams = graphic();
    this.blocked = graphic();
    this.under.beginFill(INK, look.veil * 0.78);
    const box = this.outline.box ?? geometry.bounds;
    this.under.drawRect(box.x, box.y, box.width, box.height);
    this.under.endFill();
    this.under.beginFill(look.bodyInt, look.fill * 0.73);
    this.under.drawRect(box.x, box.y, box.width, box.height);
    this.under.endFill();
    this.shadow = graphic();
    this.edge = graphic();
    this.pen = graphic();
    this.marks = graphic();
    this.ground.addChild(this.shadow, this.mask, this.field, this.blocked);
    this.overlay.addChild(this.edge, this.pen, this.marks);
    this.field.addChild(this.under, this.lip, this.seal, this.seams);
    this.line = geometry.shapeId === SHAPE.line;
    this.disc = sourceMark(PIXI, look.pattern, look.hotInt);
    this.accent = look.secondary ? sourceMark(PIXI, look.secondary.pattern, look.secondary.colorInt) : null;
    if (this.accent) this.seal.addChild(this.accent);
    this.seal.addChild(this.disc);
    const { origin, direction, shapeId } = geometry;
    this.cone = shapeId === SHAPE.cone;
    this.seal.position.set(origin.x, origin.y);
    this.seal.rotation = this.line || this.cone ? direction : 0;
    this.blockedPaths = blocked.loops.map((loop) => [...loop.flat(), ...loop[0]]);
    this.buildStrokes();
  }

  get labelAnchor() {
    const b = this.outline.box;
    return b ? { x: b.x + b.width / 2, y: b.y } : { ...this.geometry.labelAt };
  }

  get animated() {
    return this.look.pace > 0 && this.look.alert !== "none";
  }

  buildStrokes() {
    const k = 1 / this.zoom,
      L = this.look,
      grid = this.geometry.grid;
    const { loops, blocked, seams } = this.outline;
    for (const g of [this.lip, this.edge, this.shadow, this.blocked]) g.clear();
    // Thin continuous proof of the affected cells. The bright falloff is
    // inside the coverage mask. A dark outside edge survives pale paper.
    ink(this.shadow, this.boundary, 4.6 * k, INK, 0.74);
    ink(this.shadow, this.boundary, 8 * k, INK, 0.19);
    for (let i = 12; i >= 1; i--) {
      const width = i * Math.min(grid * 0.046, 4.5 * k);
      ink(this.lip, this.boundary, width, L.bodyInt, (0.024 + 0.065 * (1 - i / 12)) * L.glow);
    }
    this.seams.clear();
    ink(this.seams, seams, 0.82 * k, L.hotInt, 0.18);
    ink(this.edge, this.boundary, Math.max(1.5, L.rimPx * 0.85) * k, L.bodyInt, 0.97);
    const dash = HATCH[L.rim];
    const paths = dash
      ? loops.flatMap((loop) => dashes(loop, Math.max(11 * k, this.outline.perimeter / 380), dash))
      : this.boundary;
    ink(this.edge, paths, 0.88 * k, L.hotInt, 0.96);
    if (L.rim === "double") {
      ink(this.lip, this.boundary, 7 * k, L.hotInt, 0.32);
      ink(this.lip, this.boundary, 5 * k, INK, 0.54);
    }
    const g = this.blocked;
    g.beginFill(INK, 0.36);
    for (const r of blocked.rects) g.drawRect(...r);
    g.endFill();
    if (blocked.rects.length) {
      const lines = [];
      const pitch = Math.max(grid * 0.12, 6 * k);
      for (const [x, y, w, h] of blocked.rects) {
        for (let i = pitch; i < w + h; i += pitch)
          lines.push([x + Math.max(0, i - h), y + Math.min(h, i), x + Math.min(i, w), y + Math.max(0, i - w)]);
      }
      ink(g, lines, 0.85 * k, L.hotInt, 0.32);
      ink(g, this.blockedPaths, k, INK, 0.92);
    }
    this.drawMarks();
    this.penAt = -1;
  }

  setTokenMarks(rects) {
    this.markRects = (rects ?? []).map((r) => [...r]);
    this.drawMarks();
  }

  drawMarks() {
    const g = this.marks,
      k = 1 / this.zoom;
    g.clear();
    // Short arcs outside the base leave the portrait and HP strip clear.
    for (const [width, color, alpha] of [
      [4, INK, 0.85],
      [1.7, this.look.hotInt, 1],
    ]) {
      g.lineStyle(width * k, color, alpha);
      for (const [x, y, w, h] of this.markRects) {
        const r = Math.min(w, h) * 0.53;
        for (const a of [0, Math.PI]) {
          g.moveTo(x + w / 2 + r * Math.cos(a - 0.43), y + h / 2 + r * Math.sin(a - 0.43));
          g.arc(x + w / 2, y + h / 2, r, a - 0.43, a + 0.43);
        }
      }
    }
  }

  translate(dx, dy) {
    this.offset = { x: dx, y: dy };
    this.ground.position.set(dx, dy);
    this.overlay.position.set(dx, dy);
    this.marks.position.set(-dx, -dy);
  }

  update({
    time = 0,
    enter = 1,
    eased = 1,
    settle = 0,
    presence = 1,
    shock = 0,
    zoom = this.zoom,
    shed = 0,
    still = false,
    motionScale = 1,
    inspected = false,
  } = {}) {
    if (zoom > 0 && Math.abs(zoom / this.zoom - 1) > 0.06) {
      this.zoom = zoom;
      this.buildStrokes();
    }
    const L = this.look;
    const reduced = motionScale < 1;
    const phase = !still && !reduced && shed < 3 && L.pace > 0;
    const breath = phase ? alertLevel(L.alert, time, L.period) : 0;
    const accent = still || reduced || shed >= 2 ? 0 : Math.max(shock, settle * 0.5);
    this.ground.alpha = presence * presence;
    this.overlay.alpha = presence;
    this.under.alpha = 1;
    this.lip.visible = shed < 5;
    this.lip.alpha = unit(0.85 + accent * 0.15 + breath * 0.06);
    this.edge.alpha = L.rimAlpha;
    this.shadow.alpha = 0.85;
    this.marks.visible = shed < 1;
    this.marks.alpha = inspected ? 1 : 0.68;
    this.disc.alpha = inspected ? 1 : 0.92;
    this.disc.scale.set(Math.min(this.geometry.grid * 0.009, 0.77 / this.zoom));
    this.disc.visible = !this.line && !this.cone;
    if (this.accent) {
      this.accent.visible = this.disc.visible && shed < 4;
      this.accent.scale.set(this.disc.scale.x * 1.42);
      this.accent.alpha = 0.72;
    }
    this.pen.visible = !still && !reduced && shed < 2 && L.enter === "draw" && enter < 1;
    if (this.pen.visible && Math.abs(eased - this.penAt) > 0.004) {
      this.pen.clear();
      ink(this.pen, partialLoops(this.outline.loops, eased), 2.6 / this.zoom, L.hotInt, 1);
      this.penAt = eased;
    }
  }

  destroy() {
    for (const layer of [this.ground, this.overlay]) {
      if (!layer.destroyed) layer.destroy({ children: true, texture: false, baseTexture: false });
    }
  }
}
