import { escapeHTML } from "../../core/util.mjs";
import { faceLocator } from "../../core/face-frame.mjs";
import { onThemeChange } from "../../core/theme.mjs";
import { IRIS, irisAuto, irisFraming, isVideoPath, panIris } from "./cut-in.mjs";
import { irisColor, irisPainter, irisPalette } from "./iris.mjs";
import { loadPortrait } from "./iris-overlay.mjs";

/** Resolve on the originating client. No model work blocks a roll and a
 * late detection never moves a playing portrait. */
export function portraitFrame(src, stored, { shared = false } = {}) {
  if (stored?.src === src) return irisFraming(stored);
  const entry = faceLocator.peek(src);
  if (shared && entry === undefined) void faceLocator.request(src);
  return irisAuto(entry);
}

/** Actor sheet editor. Only Save writes a flag, and only for this picture. */
export function editPortrait(root, { defaultSrc, savedSrc, stored, isPC, pickerName = "portraitOverride", inherited, color, defaultColor }) {
  const panel = root.querySelector(".gluc-framing");
  const canvas = panel.querySelector("canvas");
  const zoom = panel.querySelector('[name="irisZoom"]');
  const tint = panel.querySelector('[name="irisTint"]');
  const error = panel.querySelector(".gluc-frame-error");
  const picker = root.querySelector(`[name="${pickerName}"]`);
  const ctx = canvas.getContext("2d");
  const swatch = root.querySelector('[name="irisColor"]');
  const resetColor = root.querySelector(".gluc-color-reset");
  let custom = irisColor(color);
  function updateColor(value) {
    custom = irisColor(value);
    swatch.value = irisPalette(root, isPC, custom || defaultColor).tone;
    resetColor.disabled = !custom;
    if (art) draw();
  }
  swatch.oninput = () => updateColor(swatch.value);
  resetColor.onclick = () => updateColor("");
  const source = () => picker.value?.trim() || defaultSrc;
  let art,
    frame,
    drag,
    src,
    revision = 0;
  function draw() {
    zoom.min = Math.min(0.35, frame.zoom);
    zoom.max = Math.max(5, frame.zoom);
    zoom.value = frame.zoom;
    tint.value = frame.tint;
    if (!art) return;
    irisPainter(ctx, art, frame, irisPalette(root, isPC, custom || defaultColor))(IRIS.hold);
  }
  async function refresh() {
    const id = ++revision;
    src = source();
    drag = art = null;
    panel.hidden = !src || isVideoPath(src);
    const note = root.querySelector(".gluc-video-note");
    if (note) note.hidden = !panel.hidden;
    const active = stored?.src === src ? stored : !picker.value?.trim() ? inherited : null;
    if (panel.hidden) return;
    ctx.clearRect(0, 0, 1600, 900);
    error.hidden = true;
    frame = portraitFrame(src, active);
    draw();
    const loaded = await loadPortrait(src);
    if (id !== revision) return;
    art = loaded;
    error.hidden = !!art;
    // Recheck after decoding. A detection can finish while the image loads.
    // Shared requests expose the URL, so drafts only read existing results.
    frame = portraitFrame(src, active);
    draw();
    if (art && src === savedSrc && active?.src !== src && faceLocator.peek(src) === undefined) {
      const entry = await faceLocator.request(src);
      if (entry && id === revision && stored?.src !== src) {
        frame = irisAuto(entry);
        draw();
      }
    }
  }
  function change(next) {
    frame = irisFraming(next);
    stored = { src, ...frame };
    draw();
  }
  function pan(start, dx, dy) {
    if (!art) return;
    change(panIris(start, dx, dy, art.naturalWidth / art.naturalHeight));
  }
  ctx.setTransform(canvas.width / 1600, 0, 0, canvas.height / 900, 0, 0);
  canvas.onpointerdown = (event) => {
    if (!art || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    drag = { frame, x: event.clientX, y: event.clientY, unit: 1600 / canvas.getBoundingClientRect().width };
  };
  canvas.onpointermove = (event) => {
    if (drag) pan(drag.frame, (event.clientX - drag.x) * drag.unit, (event.clientY - drag.y) * drag.unit);
  };
  canvas.onlostpointercapture = () => {
    drag = null;
  };
  canvas.onkeydown = (event) => {
    const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!delta) return;
    event.preventDefault();
    const step = event.shiftKey ? 32 : 4;
    pan(frame, delta[0] * step, delta[1] * step);
  };
  zoom.oninput = () => change({ ...frame, zoom: zoom.value });
  tint.oninput = () => change({ ...frame, tint: tint.value });
  panel.querySelector(".gluc-frame-reset").onclick = () => {
    stored = null;
    void refresh();
  };
  picker.addEventListener("change", refresh);
  updateColor(custom);
  const off = onThemeChange(() => updateColor(custom));
  void refresh();
  return {
    color: () => custom,
    stored: () => (stored?.src === source() && !isVideoPath(source()) ? stored : null),
    close() {
      revision++;
      off();
      picker.removeEventListener("change", refresh);
    }
  };
}

/** The shared cropper models the open 1600 × 420 band, without the rings
 * outside it. Its guide is exactly where the painter places the eye point. */
const guide = { x: IRIS.focusX / 1600, y: 0.5 + IRIS.focusY / 420 };
function toCrop(frame, img) {
  const w = img.w * 1600 / (IRIS.width * IRIS.scale * frame.zoom);
  const h = w * 420 / 1600;
  return { x: frame.x * img.w - guide.x * w, y: frame.y * img.h - guide.y * h, w, h };
}
function fromCrop(crop, img, tint) {
  return irisFraming({
    x: (crop.x + crop.w * guide.x) / img.w,
    y: (crop.y + crop.h * guide.y) / img.h,
    zoom: img.w * 1600 / (IRIS.width * IRIS.scale * crop.w),
    tint
  });
}

export function irisPanel(subject, save, canConfigure) {
  return {
    id: "critical",
    label: "GLUC.Actor.HeaderButton",
    applies(actor) {
      return canConfigure(actor) && !isVideoPath(subject(actor).src);
    },
    surfaces(actor) {
      return [{ key: "eyes", label: "GLUC.Actor.EyeStrip", src: subject(actor).src, box: { w: 320, h: 84 }, guide }];
    },
    start(actor, key, img) {
      const { src, stored, inherited } = subject(actor);
      const set = stored?.src === src;
      return { crop: toCrop(portraitFrame(src, set ? stored : inherited, { shared: true }), img), set };
    },
    async auto(actor, key, img, { detect = false } = {}) {
      const { src, inherited } = subject(actor);
      if (inherited?.src === src) return toCrop(irisFraming(inherited), img);
      if (detect) await faceLocator.forget(src);
      return toCrop(irisAuto(await faceLocator.request(src)), img);
    },
    preview(actor) {
      const { src, stored, isPC, inherited, color } = subject(actor);
      const tint = irisFraming(stored?.src === src ? stored : inherited).tint;
      return `<img hidden alt="" src="${escapeHTML(src)}"><canvas class="gluc-frame-preview" width="640" height="360" data-pc="${!!isPC}" data-color="${irisColor(color)}" data-tint="${tint}"></canvas>`;
    },
    paint(el, key, crop, img) {
      const canvas = el.querySelector("canvas");
      const art = el.querySelector("img");
      const draw = () => {
        const ctx = canvas.getContext("2d");
        ctx.setTransform(0.4, 0, 0, 0.4, 0, 0);
        const frame = fromCrop(crop, img, canvas.dataset.tint);
        irisPainter(ctx, art, frame, irisPalette(canvas, canvas.dataset.pc === "true", canvas.dataset.color))(IRIS.hold);
      };
      if (art.naturalWidth) draw();
      else art.onload = draw;
    },
    async save(actor, { eyes }) {
      if (!eyes?.touched || !canConfigure(actor)) return;
      const { src, stored, inherited } = subject(actor);
      if (src !== eyes.src) return;
      const tint = stored?.src === src ? stored.tint : inherited?.tint;
      await save(actor, eyes.auto ? null : { src, ...fromCrop(eyes.crop, eyes.img, tint) });
    }
  };
}
