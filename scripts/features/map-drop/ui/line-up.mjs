/**
 * Drop a map in: lining the grid up by hand. Drag a box over a block of printed squares and say
 * how many it is; the grid follows over the entire picture. Two corners are shown enlarged: if
 * both line up, everything does.
 */

import { cssVar } from "../../../core/theme.mjs";
import { fitted, gridAcross, gridFromBox, squaresOn } from "../look/lining.mjs";
import { lineUp, pictureOf, squaresNow } from "../maps.mjs";
import { btn, h, t } from "./parts.mjs";

/** Line an existing Scene up. Resolves to its squares in the picture's pixels, or null. */
export async function lineUpScene(scene) {
  const src = pictureOf(scene);
  if (!src) { ui.notifications.warn(t("GLMD.line.noPicture")); return null; }
  let picture;
  try { picture = await load(foundry.utils.getRoute(src)); } catch { ui.notifications.error(t("GLMD.row.broken")); return null; }
  const size = { width: picture.videoWidth || picture.naturalWidth, height: picture.videoHeight || picture.naturalHeight };
  const got = await new Promise((resolve) => new LineUp(picture, size, squaresNow(scene, size), scene.name, resolve));
  if (!got) return null;
  await lineUp(scene, size, got);
  return got;
}
async function load(url) {
  if (/\.(webm|mp4|m4v)(\?|$)/i.test(url)) { const v = document.createElement("video"); v.muted = true; v.preload = "auto"; v.src = url; await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = no; }); return v; }
  const i = new Image(); i.src = url; await i.decode(); return i;
}

class LineUp {
  constructor(picture, size, grid, name, done) {
    Object.assign(this, { picture, size, grid, done, count: [3, 3], stretch: false, box: null, at: null });
    this.view = h("canvas", { tabindex: "0", "aria-label": t("GLMD.line.picture") });
    const number = (value, min, max, fn, label) => h("input.glmd-field", { type: "number", min, max, value, "aria-label": label, on: { input: (e) => { const n = Math.round(+e.target.value); if (n >= min && n <= max) fn(n); } } });
    this.across = number("", 1, 300, (n) => this.set(gridAcross(size, n)), t("GLMD.line.across"));
    this.side = h("input.glmd-field.is-side", { type: "number", step: 0.1, min: 4, "aria-label": t("GLMD.line.side"), on: { input: (e) => { const s = +e.target.value; if (s >= 4) this.set({ square: this.stretch ? [s, s * (this.grid.square[1] / this.grid.square[0])] : [s, s], corner: this.grid.corner }); } } });
    this.says = h("b.glmd-count", { role: "status" });
    this.near = [h("canvas.glmd-near"), h("canvas.glmd-near")];
    this.root = h("section.glmd-line", { id: "glmd-line", role: "dialog", "aria-modal": "true", "aria-label": t("GLMD.line.title", { name }) }, this.view,
      h("div.glmd-nears", {}, h("figure", {}, this.near[0], h("figcaption", { text: t("GLMD.line.first") })), h("figure", {}, this.near[1], h("figcaption", { text: t("GLMD.line.last") }))),
      h("div.glmd-line-bar", {},
        h("div.glmd-line-says", {}, h("h2", { text: t("GLMD.line.title", { name }) }), this.says),
        h("label", {}, h("span", { text: t("GLMD.line.box") }), number(3, 1, 20, (n) => { this.count[0] = n; this.fromBox(); }, t("GLMD.line.boxAcross")), h("span", { text: "×" }), number(3, 1, 20, (n) => { this.count[1] = n; this.fromBox(); }, t("GLMD.line.boxDown"))),
        h("label", {}, h("span", { text: t("GLMD.line.across") }), this.across),
        h("label", {}, h("span", { text: t("GLMD.line.side") }), this.side),
        h("label.glmd-check", {}, h("input", { type: "checkbox", on: { change: (e) => { this.stretch = e.target.checked; this.fromBox(); } } }), h("span", { text: t("GLMD.line.stretch") })),
        h("span.glmd-grow"), h("small", { text: t("GLMD.line.keys") }),
        btn(t("GLMD.line.cancel"), () => this.end(null)), btn(t("GLMD.line.use"), () => this.end(this.grid), { main: true, ico: "check" })));
    document.body.append(this.root);
    this.ctx = this.view.getContext("2d");
    this.resize = () => this.fit();
    window.addEventListener("resize", this.resize);
    this.keys = (e) => this.key(e);
    window.addEventListener("keydown", this.keys, true);
    this.view.addEventListener("pointerdown", (e) => this.press(e));
    this.view.addEventListener("wheel", (e) => { e.preventDefault(); this.zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX, e.clientY); }, { passive: false });
    this.view.addEventListener("contextmenu", (e) => e.preventDefault());
    this.fit();
    this.set(grid);
    this.view.focus();
  }

  end(value) {
    window.removeEventListener("resize", this.resize);
    window.removeEventListener("keydown", this.keys, true);
    cancelAnimationFrame(this.raf);
    this.root.remove();
    this.done(value);
  }

  /* ── the grid ── */
  set(grid, from = null) {
    this.grid = grid;
    const n = squaresOn(this.size, grid);
    this.says.textContent = t("GLMD.row.count", { across: n.across, down: n.down });
    if (document.activeElement !== this.across) this.across.value = n.across;
    if (document.activeElement !== this.side) this.side.value = Math.round(grid.square[0] * 10) / 10;
    if (!from) this.box = null;
    this.draw();
  }
  fromBox() {
    if (!this.box) return;
    const [x, y, w, h_] = this.box;
    if (w < 8 || h_ < 8) return;
    this.set(fitted(this.size, gridFromBox(this.box, this.count, this.stretch), Math.min(0.03, Math.max(0.004, 4 / this.at.k / Math.min(w, h_)))), "box");
  }
  nudge(dx, dy) {
    const { square, corner } = this.grid;
    const into = (v, s) => ((v % s) + s) % s;
    this.set({ square, corner: [into(corner[0] + dx, square[0]), into(corner[1] + dy, square[1])] });
  }

  /* ── hands ── */
  key(e) {
    if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); this.end(null); return; }
    e.stopImmediatePropagation();
    if (e.target?.closest?.("input, button")) return;
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (by) { e.preventDefault(); this.nudge(by[0] * (e.shiftKey ? 0.2 : 1), by[1] * (e.shiftKey ? 0.2 : 1)); }
    if (e.key === "Enter") { e.preventDefault(); this.end(this.grid); }
  }
  spot(e) { return [(e.clientX - this.at.x) / this.at.k, (e.clientY - this.at.y) / this.at.k]; }
  press(e) {
    e.preventDefault();
    this.view.focus();
    this.view.setPointerCapture(e.pointerId);
    const from = this.spot(e), x0 = e.clientX, y0 = e.clientY, at = { ...this.at };
    const pans = e.button !== 0;
    const move = (m) => {
      if (pans) { this.at = { ...at, x: at.x + m.clientX - x0, y: at.y + m.clientY - y0 }; this.draw(); return; }
      if (Math.hypot(m.clientX - x0, m.clientY - y0) < 5) return;
      const to = this.spot(m);
      this.box = [Math.min(from[0], to[0]), Math.min(from[1], to[1]), Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1])];
      this.fromBox();
    };
    const up = () => { this.view.removeEventListener("pointermove", move); this.view.removeEventListener("pointerup", up); this.view.removeEventListener("pointercancel", up); };
    this.view.addEventListener("pointermove", move); this.view.addEventListener("pointerup", up); this.view.addEventListener("pointercancel", up);
  }
  zoom(by, x, y) {
    const k = Math.min(8, Math.max(this.least * 0.8, this.at.k * by));
    const r = k / this.at.k;
    this.at = { k, x: x - (x - this.at.x) * r, y: y - (y - this.at.y) * r };
    this.draw();
  }

  /* ── the picture ── */
  fit() {
    const d = devicePixelRatio || 1;
    this.view.width = innerWidth * d; this.view.height = innerHeight * d;
    const bar = this.root.querySelector(".glmd-line-bar").getBoundingClientRect().height;
    const W = innerWidth, H = innerHeight - bar;
    const k = this.least = Math.min((W - 40) / this.size.width, (H - 40) / this.size.height);
    this.at = { k, x: (W - this.size.width * k) / 2, y: (H - this.size.height * k) / 2 };
    this.draw();
  }
  draw() { cancelAnimationFrame(this.raf); this.raf = requestAnimationFrame(() => this.paint()); }
  paint() {
    const { ctx: c, at, size } = this;
    const d = devicePixelRatio || 1;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = cssVar("--gl-is-ink-0", "#05060a");
    c.fillRect(0, 0, this.view.width, this.view.height);
    c.setTransform(at.k * d, 0, 0, at.k * d, at.x * d, at.y * d);
    c.drawImage(this.picture, 0, 0);
    c.setTransform(d, 0, 0, d, 0, 0);
    this.lines(c, at, [at.x, at.y, size.width * at.k, size.height * at.k]);
    if (this.box) {
      const [x, y, w, h_] = this.box;
      c.fillStyle = "rgb(255 176 32 / 0.16)"; c.strokeStyle = cssVar("--gl-is-amber", "#ffb020"); c.lineWidth = 2;
      c.fillRect(at.x + x * at.k, at.y + y * at.k, w * at.k, h_ * at.k); c.strokeRect(at.x + x * at.k, at.y + y * at.k, w * at.k, h_ * at.k);
    }
    // The first corner of a square and the last, three squares wide each.
    const { square, corner } = this.grid, n = squaresOn(size, this.grid);
    const spots = [[corner[0] + square[0], corner[1] + square[1]], [corner[0] + (n.across - 1) * square[0], corner[1] + (n.down - 1) * square[1]]];
    this.near.forEach((v, i) => {
      const S = 168;
      v.width = v.height = S * d;
      const k = S / (Math.max(...square) * 2.2), x = S / 2 - spots[i][0] * k, y = S / 2 - spots[i][1] * k;
      const q = v.getContext("2d");
      q.setTransform(k * d, 0, 0, k * d, x * d, y * d); q.drawImage(this.picture, 0, 0);
      q.setTransform(d, 0, 0, d, 0, 0); this.lines(q, { k, x, y }, [0, 0, S, S]);
    });
  }
  lines(c, { k, x, y }, [left, top, w, h_]) {
    const { square: [a, b], corner: [u, v] } = this.grid;
    c.save(); c.beginPath(); c.rect(left, top, w, h_); c.clip(); c.beginPath();
    for (let at = x + (u - a * Math.ceil(u / a)) * k; at <= left + w; at += a * k) if (at >= left) { c.moveTo(at, top); c.lineTo(at, top + h_); }
    for (let at = y + (v - b * Math.ceil(v / b)) * k; at <= top + h_; at += b * k) if (at >= top) { c.moveTo(left, at); c.lineTo(left + w, at); }
    // Dark under light, so it shows on any picture.
    c.strokeStyle = "rgb(0 0 0 / 0.55)"; c.lineWidth = 2.6; c.stroke();
    c.strokeStyle = "rgb(94 234 255 / 0.95)"; c.lineWidth = 1; c.stroke();
    c.restore();
  }
}
