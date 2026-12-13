/**
 * Portrait Framing: one window, on one sheet-header button, for every place
 * the suite draws an actor's portrait (the initiative cards, the PF2e HUD,
 * the stream's roll cards; core/portrait-panels.mjs).
 *
 * The canvas holds the surface's frame still in its middle and moves the art
 * under it, with the art outside the frame dimmed rather than hidden, so the
 * GM always sees what is about to come into the shot. The art is never held to
 * the frame: it can be dragged anywhere and zoomed out past its own edges.
 * Every gesture is linear in the crop (core/portrait-crop.mjs): a drag moves
 * the art with the cursor at any zoom, the wheel zooms about the cursor, and
 * the slider and the keys zoom about the surface's eye line, so a portrait
 * framed on its eyes stays on them while it zooms.
 *
 * Nothing is written until Save; each panel stores its own frames.
 */
import { SUITE_ID } from "./const.mjs";
import { escapeHTML as esc } from "./util.mjs";
import { portraitPanels } from "./portrait-panels.mjs";
import { sheetTool } from "./sheet-tools.mjs";
import { faceLocator } from "./face-frame.mjs";
import { CROP_ZOOM, fillCrop, fitCrop, holdZoom, panBy, placePoint, sameCrop, zoomAbout } from "./portrait-crop.mjs";

/** The tool's class (AppV1) and action (AppV2 header controls). One word: Foundry matches it with classList. */
export const CROPPER_ACTION = "gl-portrait-framing";
/** The frame's share of the canvas: the rest is the art around the shot. */
const FRAME_FILL = 0.66;
/** Wheel: zoom per pixel of scroll, and per line where a wheel scrolls in lines. */
const WHEEL_PX = 0.0018;
const WHEEL_LINE = 0.06;
/** One press of + / − or a key. */
const STEP = 1.15;

const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));

/* ── the sheet's button ─────────────────────────────────────────────────── */

const V2_HOOKS = ["getHeaderControlsApplicationV2", "getHeaderControlsDocumentSheetV2", "getHeaderControlsActorSheetV2"];

const actorOf = (app) => {
  const doc = app?.actor ?? app?.document ?? app?.object;
  return doc?.documentName === "Actor" ? doc : null;
};

const canFrame = (actor) => !!actor && portraitPanels(actor).length > 0;

/**
 * One "Portrait Framing" entry on every actor sheet with something to frame,
 * whichever features draw the portrait. Called from `ready` before
 * `wireSheetTools()`, so the AppV1 button is collapsed into the suite's menu.
 */
export function wirePortraitCropper() {
  Hooks.on("getActorSheetHeaderButtons", (app, buttons) => {
    const actor = actorOf(app);
    if (!Array.isArray(buttons) || !canFrame(actor) || buttons.some((b) => b?.class === CROPPER_ACTION)) return;
    buttons.unshift(sheetTool({
      class: CROPPER_ACTION,
      icon: "fa-solid fa-crop-simple",
      label: L("GLS.cropper.button"),
      onclick: (event) => { event?.preventDefault?.(); openPortraitCropper(actor); },
    }));
  });
  for (const hook of V2_HOOKS) {
    Hooks.on(hook, (app, controls) => {
      const actor = actorOf(app);
      if (!Array.isArray(controls) || !canFrame(actor) || controls.some((c) => c?.action === CROPPER_ACTION)) return;
      // The control's own onClick: Foundry calls it from the header menu.
      controls.unshift({
        action: CROPPER_ACTION,
        icon: "fa-solid fa-crop-simple",
        label: "GLS.cropper.button",
        visible: true,
        onClick: (event) => { event?.preventDefault?.(); openPortraitCropper(actor); },
      });
    });
  }
}

/* ── the window ─────────────────────────────────────────────────────────── */

const open = new Map();

export function openPortraitCropper(actor) {
  if (!canFrame(actor)) return null;
  const existing = open.get(actor.uuid);
  if (existing) { existing.bringToFront?.(); return existing; }
  const App = cropperClass();
  const app = new App(actor);
  open.set(actor.uuid, app);
  app.render({ force: true });
  return app;
}

let Cls = null;

/** Built on first use: ApplicationV2 is not there when this module is imported under Node. */
function cropperClass() {
  if (Cls) return Cls;
  const { ApplicationV2 } = foundry.applications.api;
  Cls = class PortraitCropper extends ApplicationV2 {
    static DEFAULT_OPTIONS = {
      classes: ["gl-portrait-cropper"],
      window: { icon: "fa-solid fa-crop-simple", resizable: true },
      position: { width: 1080, height: 720 },
    };

    constructor(actor) {
      super({ id: `${SUITE_ID}-portrait-framing-${actor.uuid.replace(/[^\w-]/g, "-")}` });
      this.actor = actor;
      this.items = [];
      this.current = null;
      this.view = null;
      // Loading, Automatic, Reset all and Look again are asynchronous; Save
      // waits for them, or it writes a half-reset window.
      this.busy = 0;
    }

    /** Run `fn` with Save held until it settles. */
    async hold(fn) {
      this.busy++;
      this.syncSave();
      try { return await fn(); } finally { this.busy--; this.syncSave(); }
    }

    syncSave() {
      const save = this.root?.querySelector('[data-do="save"]');
      if (save) save.disabled = this.busy > 0;
    }

    get title() {
      return L("GLS.cropper.title", { name: this.actor.name });
    }

    async _renderHTML() {
      this.items = [];
      const panels = portraitPanels(this.actor);
      const groups = [];
      for (const panel of panels) {
        let surfaces = [];
        try { surfaces = panel.surfaces(this.actor) ?? []; } catch (error) { console.warn(`${SUITE_ID} | portrait panel ${panel.id}`, error); }
        const rows = [];
        for (const surface of surfaces) {
          const item = { id: `${panel.id}:${surface.key}`, panel, surface, img: null, crop: null, open: null, auto: false, touched: false, set: false };
          this.items.push(item);
          let preview = "";
          try { preview = panel.preview(this.actor, surface.key) ?? ""; } catch (error) { console.warn(`${SUITE_ID} | portrait panel ${panel.id}`, error); }
          rows.push(surfaceRow(item, preview));
        }
        if (rows.length) groups.push(`<section class="glpc-group"><h3>${esc(L(panel.label))}</h3>${rows.join("")}</section>`);
      }
      const root = document.createElement("div");
      root.className = "glpc";
      root.innerHTML = `
        <section class="glpc-stage">
          <header class="glpc-bar">
            <span class="glpc-bar-name"><b data-name></b><small data-sub></small></span>
            <span class="glpc-chip" data-state></span>
            <span class="glpc-bar-tools">
              ${tool("fill", "fa-solid fa-expand", "GLS.cropper.fill")}
              ${tool("fit", "fa-solid fa-compress", "GLS.cropper.fit")}
              ${tool("eyes", "fa-solid fa-eye", "GLS.cropper.eyes")}
              ${tool("auto", "fa-solid fa-wand-magic-sparkles", "GLS.cropper.auto")}
              ${tool("detect", "fa-solid fa-arrows-rotate", "GLS.cropper.detect")}
            </span>
          </header>
          <div class="glpc-canvas" tabindex="0" data-canvas aria-label="${esc(L("GLS.cropper.canvas"))}">
            <img class="glpc-art" alt="" draggable="false" data-art>
            <div class="glpc-frame" data-frame><i class="glpc-bleed" data-bleed></i><i class="glpc-guide" data-guide></i></div>
            <i class="glpc-eye" data-eye hidden></i>
          </div>
          <footer class="glpc-zoom">
            ${tool("out", "fa-solid fa-minus", "GLS.cropper.zoomOut")}
            <input type="range" min="0" max="1000" step="1" data-zoom aria-label="${esc(L("GLS.cropper.zoom"))}">
            ${tool("in", "fa-solid fa-plus", "GLS.cropper.zoomIn")}
            <output data-zoom-out>100%</output>
            <span class="glpc-hint">${esc(L("GLS.cropper.hint"))}</span>
          </footer>
        </section>
        <aside class="glpc-list" data-list>${groups.join("") || `<p class="glpc-empty">${esc(L("GLS.cropper.empty"))}</p>`}</aside>
        <footer class="glpc-foot">
          <button type="button" data-do="reset-all"><i class="fa-solid fa-rotate-left"></i> ${esc(L("GLS.cropper.resetAll"))}</button>
          <span class="glpc-foot-gap"></span>
          <button type="button" data-do="cancel">${esc(L("GLS.cropper.cancel"))}</button>
          <button type="button" class="glpc-primary" data-do="save"><i class="fa-solid fa-check"></i> ${esc(L("GLS.cropper.save"))}</button>
        </footer>`;
      return root;
    }

    _replaceHTML(result, content) {
      content.replaceChildren(result);
      this.root = result;
      this.bind(result);
      this.hold(() => this.load()).catch((error) => console.error(`${SUITE_ID} | portrait framing`, error));
    }

    _onClose(options) {
      open.delete(this.actor.uuid);
      this.resize?.disconnect();
      super._onClose?.(options);
    }

    /* the starting crop of every surface, then the first one on the canvas */
    async load() {
      for (const item of this.items) {
        item.img = await naturalSize(item.surface.src);
        try {
          const { crop, set } = await item.panel.start(this.actor, item.surface.key, item.img);
          item.crop = crop ?? fillCrop(item.img, aspectOf(item));
          item.set = !!set;
          item.auto = !set;
        } catch (error) {
          console.warn(`${SUITE_ID} | portrait panel ${item.panel.id}`, error);
          item.crop = fillCrop(item.img, aspectOf(item));
          item.auto = true;
        }
        item.open = { ...item.crop };
        this.paint(item);
      }
      if (this.items.length) this.select(this.items[0].id);
    }

    bind(root) {
      root.querySelector("[data-list]")?.addEventListener("click", (event) => {
        const row = event.target.closest("[data-item]");
        if (row) this.select(row.dataset.item);
      });
      root.querySelector("[data-list]")?.addEventListener("keydown", (event) => {
        const row = event.target.closest("[data-item]");
        if (row && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); this.select(row.dataset.item); }
      });
      root.addEventListener("click", (event) => {
        const button = event.target.closest("[data-do]");
        if (!button || button.disabled) return;
        this.act(button.dataset.do);
      });

      const canvas = root.querySelector("[data-canvas]");
      let drag = null;
      canvas.addEventListener("pointerdown", (event) => {
        if (!this.current?.crop || (event.button !== 0 && event.button !== 1)) return;
        event.preventDefault();
        canvas.focus({ preventScroll: true });
        drag = { id: event.pointerId, x: event.clientX, y: event.clientY, crop: { ...this.current.crop }, k: this.view.k * this.view.dpr };
        canvas.setPointerCapture(event.pointerId);
        canvas.classList.add("is-dragging");
      });
      canvas.addEventListener("pointermove", (event) => {
        if (!drag || event.pointerId !== drag.id) return;
        this.edit(panBy(drag.crop, -(event.clientX - drag.x) / drag.k, -(event.clientY - drag.y) / drag.k));
      });
      const end = (event) => {
        if (!drag || event.pointerId !== drag.id) return;
        drag = null;
        canvas.classList.remove("is-dragging");
        if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      };
      canvas.addEventListener("pointerup", end);
      canvas.addEventListener("pointercancel", end);
      canvas.addEventListener("wheel", (event) => {
        if (!this.current?.crop) return;
        event.preventDefault();
        const step = event.deltaMode === 1 ? WHEEL_LINE : WHEEL_PX;
        const factor = Math.exp(-Math.max(-240, Math.min(240, event.deltaY)) * step);
        const at = this.imagePoint(event.clientX, event.clientY);
        this.edit(zoomAbout(this.current.crop, factor, at.u, at.v, this.current.img));
      }, { passive: false });
      canvas.addEventListener("dblclick", (event) => { event.preventDefault(); this.act("auto"); });
      canvas.addEventListener("keydown", (event) => {
        if (!this.current?.crop) return;
        const k = this.view.k;
        const n = (event.shiftKey ? 10 : 1) / k;
        const moves = { ArrowLeft: [n, 0], ArrowRight: [-n, 0], ArrowUp: [0, n], ArrowDown: [0, -n] };
        if (moves[event.key]) { event.preventDefault(); this.edit(panBy(this.current.crop, ...moves[event.key])); }
        else if (event.key === "+" || event.key === "=") { event.preventDefault(); this.act("in"); }
        else if (event.key === "-" || event.key === "_") { event.preventDefault(); this.act("out"); }
        else if (event.key === "0") { event.preventDefault(); this.act("fill"); }
      });

      root.querySelector("[data-zoom]")?.addEventListener("input", (event) => {
        const item = this.current;
        if (!item?.crop) return;
        const w = sliderWidth(Number(event.target.value), item);
        this.zoomAtGuide(item.crop.w / w);
      });

      this.resize = new ResizeObserver(() => this.draw());
      this.resize.observe(canvas);
    }

    select(id) {
      const item = this.items.find((i) => i.id === id);
      if (!item) return;
      this.current = item;
      for (const row of this.root.querySelectorAll("[data-item]")) row.classList.toggle("is-current", row.dataset.item === id);
      const art = this.root.querySelector("[data-art]");
      if (art.getAttribute("src") !== item.surface.src) art.src = item.surface.src;
      this.root.querySelector("[data-name]").textContent = L(item.surface.label);
      this.root.querySelector("[data-sub]").textContent = item.surface.sub ? L(item.surface.sub) : "";
      this.draw();
    }

    /** Where the frame sits in the canvas, and the canvas's pixels per image pixel. */
    layout() {
      const item = this.current;
      const canvas = this.root?.querySelector("[data-canvas]");
      if (!item?.crop || !canvas) return null;
      const cw = canvas.clientWidth, ch = canvas.clientHeight;
      if (!(cw > 0 && ch > 0)) return null;
      const aspect = aspectOf(item);
      const fw = Math.min(cw * FRAME_FILL, ch * FRAME_FILL * aspect);
      const fh = fw / aspect;
      const rect = canvas.getBoundingClientRect();
      return { cw, ch, fw, fh, fx: (cw - fw) / 2, fy: (ch - fh) / 2, k: fw / item.crop.w, rect, dpr: rect.width / cw || 1 };
    }

    /** The image point under a client position. */
    imagePoint(clientX, clientY) {
      const v = this.view, c = this.current.crop;
      // Measured now: the window may have moved since the last draw.
      const rect = this.root.querySelector("[data-canvas]").getBoundingClientRect();
      const x = (clientX - rect.left) / v.dpr, y = (clientY - rect.top) / v.dpr;
      return { u: c.x + (x - v.fx) / v.k, v: c.y + (y - v.fy) / v.k };
    }

    /** The image point under the surface's eye line (the frame's middle without one). */
    guidePoint() {
      const c = this.current.crop, g = this.current.surface.guide;
      return { u: c.x + (g?.x ?? 0.5) * c.w, v: c.y + (g?.y ?? 0.5) * c.h };
    }

    zoomAtGuide(factor) {
      const at = this.guidePoint();
      this.edit(zoomAbout(this.current.crop, factor, at.u, at.v, this.current.img));
    }

    edit(crop) {
      const item = this.current;
      // Nothing moves while Save, a reset or the load is in flight.
      if (!item || this.busy > 0) return;
      item.crop = crop;
      item.auto = false;
      item.touched = true;
      this.draw();
    }

    draw() {
      const item = this.current;
      const v = this.layout();
      this.view = v;
      if (!item || !v) return;
      const root = this.root;
      const art = root.querySelector("[data-art]");
      const c = item.crop;
      art.style.width = `${item.img.w * v.k}px`;
      art.style.height = `${item.img.h * v.k}px`;
      art.style.transform = `translate(${v.fx - c.x * v.k}px, ${v.fy - c.y * v.k}px)`;
      const frame = root.querySelector("[data-frame]");
      Object.assign(frame.style, { left: `${v.fx}px`, top: `${v.fy}px`, width: `${v.fw}px`, height: `${v.fh}px` });
      const bleed = root.querySelector("[data-bleed]");
      bleed.classList.toggle("is-left", !!item.surface.bleedLeft);
      bleed.hidden = !(item.surface.bleed > 0);
      if (!bleed.hidden) bleed.style.width = `${item.surface.bleed * 100}%`;
      const guide = root.querySelector("[data-guide]");
      guide.hidden = !item.surface.guide;
      if (item.surface.guide) Object.assign(guide.style, { left: `${item.surface.guide.x * 100}%`, top: `${item.surface.guide.y * 100}%` });
      const eyes = eyesOf(item);
      const eye = root.querySelector("[data-eye]");
      eye.hidden = !eyes;
      if (eyes) eye.style.transform = `translate(${v.fx + (eyes.u - c.x) * v.k}px, ${v.fy + (eyes.v - c.y) * v.k}px)`;
      root.querySelector('[data-do="eyes"]').disabled = !eyes || !item.surface.guide;

      const fill = fillCrop(item.img, aspectOf(item));
      const zoom = root.querySelector("[data-zoom]");
      if (document.activeElement !== zoom) zoom.value = String(sliderValue(c.w, item));
      root.querySelector("[data-zoom-out]").textContent = `${Math.round((fill.w / c.w) * 100)}%`;
      const state = root.querySelector("[data-state]");
      state.textContent = L(stateKey(item));
      state.dataset.state = stateOf(item);
      this.paint(item);
    }

    /** The surface's own preview, and its row's state. */
    paint(item) {
      const row = this.root?.querySelector(`[data-item="${CSS.escape(item.id)}"]`);
      if (!row || !item.crop) return;
      try { item.panel.paint(row.querySelector("[data-preview]"), item.surface.key, item.crop, item.img); } catch (error) { console.warn(`${SUITE_ID} | portrait panel ${item.panel.id}`, error); }
      const chip = row.querySelector("[data-row-state]");
      chip.textContent = L(stateKey(item));
      chip.dataset.state = stateOf(item);
    }

    async act(what) {
      const item = this.current;
      if (what === "cancel") return this.close();
      // One thing at a time: nothing starts while the art loads, a reset runs
      // or Save is writing.
      if (this.busy > 0) return;
      if (what === "save") return this.save();
      if (what === "reset-all") {
        await this.hold(async () => { for (const each of this.items) await this.toAuto(each); });
        return this.draw();
      }
      if (!item?.crop) return;
      const aspect = aspectOf(item);
      if (what === "in") return this.zoomAtGuide(STEP);
      if (what === "out") return this.zoomAtGuide(1 / STEP);
      if (what === "fill") return this.edit(fillCrop(item.img, aspect));
      if (what === "fit") return this.edit(holdZoom(fitCrop(item.img, aspect), item.img));
      if (what === "eyes") {
        const eyes = eyesOf(item), g = item.surface.guide;
        if (eyes && g) this.edit(placePoint(item.crop, eyes.u, eyes.v, g.x, g.y));
        return;
      }
      if (what === "auto") { await this.hold(() => this.toAuto(item)); return this.draw(); }
      if (what === "detect") {
        // This surface only: another that shows the same picture keeps its frame.
        ui.notifications?.info(L("GLS.cropper.detecting"));
        await this.hold(() => this.toAuto(item, true));
        this.draw();
      }
    }

    async toAuto(item, detect = false) {
      try {
        const crop = await item.panel.auto(this.actor, item.surface.key, item.img, { detect });
        item.crop = crop ?? fillCrop(item.img, aspectOf(item));
      } catch (error) {
        console.warn(`${SUITE_ID} | portrait panel ${item.panel.id}`, error);
        item.crop = fillCrop(item.img, aspectOf(item));
      }
      item.auto = true;
      item.touched = true;
      this.paint(item);
    }

    async save() {
      if (this.busy > 0) return;
      await this.hold(() => this.write());
      await this.close();
    }

    async write() {
      const byPanel = new Map();
      for (const item of this.items) {
        if (!item.crop) continue;
        const states = byPanel.get(item.panel) ?? {};
        // A crop the GM moved back to where it opened is not an edit.
        const touched = item.touched && !(item.auto === !item.set && sameCrop(item.crop, item.open, item.img));
        states[item.surface.key] = { crop: item.crop, auto: item.auto, touched, set: item.set, img: item.img, src: item.surface.src };
        byPanel.set(item.panel, states);
      }
      for (const [panel, states] of byPanel) {
        if (!Object.values(states).some((s) => s.touched)) continue;
        try { await panel.save(this.actor, states); } catch (error) {
          console.error(`${SUITE_ID} | portrait panel ${panel.id}`, error);
          ui.notifications?.error(L("GLS.cropper.failed", { panel: L(panel.label) }));
        }
      }
    }
  };
  return Cls;
}

/* ── pieces ─────────────────────────────────────────────────────────────── */

const tool = (action, icon, key) =>
  `<button type="button" class="glpc-tool" data-do="${action}" data-tooltip-text="${esc(L(key))}" aria-label="${esc(L(key))}"><i class="${icon}"></i></button>`;

const surfaceRow = (item, preview) => `
  <div class="glpc-surface" role="button" tabindex="0" data-item="${esc(item.id)}">
    <span class="glpc-surface-head"><b>${esc(L(item.surface.label))}</b><em class="glpc-chip" data-row-state></em></span>
    ${item.surface.sub ? `<small>${esc(L(item.surface.sub))}</small>` : ""}
    <div class="glpc-preview" data-preview>${preview}</div>
  </div>`;

const aspectOf = (item) => item.surface.box.w / item.surface.box.h;

const stateOf = (item) => (item.auto ? "auto" : item.touched ? "edited" : "set");
const stateKey = (item) => `GLS.cropper.state.${stateOf(item)}`;

/** The slider runs on a log scale from the widest crop CROP_ZOOM allows to the closest. */
function sliderValue(w, item) {
  const lo = Math.log(item.img.w * CROP_ZOOM.min), hi = Math.log(item.img.w * CROP_ZOOM.max);
  return Math.round(((hi - Math.log(w)) / (hi - lo)) * 1000);
}
function sliderWidth(value, item) {
  const lo = Math.log(item.img.w * CROP_ZOOM.min), hi = Math.log(item.img.w * CROP_ZOOM.max);
  return Math.exp(hi - (value / 1000) * (hi - lo));
}

/** The eyes the face locator found in this picture, in its pixels. */
function eyesOf(item) {
  try {
    const entry = faceLocator.peek(item.surface.src);
    const e = entry?.e;
    if (!Array.isArray(e) || !(entry.w > 0)) return null;
    // The entry measures the image it analysed; scale it onto this one.
    return { u: e[0] * item.img.w, v: e[1] * item.img.h };
  } catch { return null; }
}

const sizes = new Map();

/** A picture's natural size; a square stand-in when it cannot be loaded. */
function naturalSize(src) {
  if (!src) return Promise.resolve({ w: 512, h: 512 });
  if (sizes.has(src)) return sizes.get(src);
  const promise = new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image.naturalWidth > 0 ? { w: image.naturalWidth, h: image.naturalHeight } : { w: 512, h: 512 });
    image.onerror = () => resolve({ w: 512, h: 512 });
    image.src = src;
  });
  sizes.set(src, promise);
  return promise;
}
