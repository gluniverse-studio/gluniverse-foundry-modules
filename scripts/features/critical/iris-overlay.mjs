import { Budget } from "../../core/budget.mjs";
import { Surfaces } from "../../core/gl-surfaces.mjs";
import { motionScale, onThemeChange } from "../../core/theme.mjs";
import { irisBeat, styleWriter } from "./cut-in.mjs";
import { irisPainter, irisPalette } from "./iris.mjs";
import { createIrisPrint } from "./iris-print.mjs";

/** Bound decoding separately, so a late response cannot start a stale beat. */
export async function loadPortrait(src) {
  if (!src) return null;
  const art = new Image();
  art.decoding = "async";
  art.src = src;
  let timer;
  try {
    return await Promise.race([
      art.decode().then(() => (art.naturalWidth && art.naturalHeight ? art : null)),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(null), 8000);
      })
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Mount the actual transparent effect. The review tool also seeks this layer. */
export function mountIris(host, art, event, print = null) {
  const layer = document.createElement("div");
  layer.className = "gluc-iris";
  layer.setAttribute("aria-hidden", "true");
  const backdrop = document.createElement("div");
  backdrop.className = "gluc-iris-backdrop";
  const strip = document.createElement("canvas");
  layer.append(backdrop, strip);
  host.append(layer);
  const ctx = strip.getContext("2d");
  const scale = motionScale(host);
  const pass = scale >= 1 && print?.upload(art) ? print : null;
  // Composite the print directly over the aperture. Copying it through the
  // 2D renderer forces a synchronous GPU readback on some clients.
  if (pass) layer.append(pass.buffer);
  const write = styleWriter({ backdrop, strip, print: pass?.buffer });
  let paint,
    last,
    elapsed = 0;

  function repaint() {
    const palette = irisPalette(host, event.isPC, event.color);
    pass?.palette(palette);
    paint = irisPainter(ctx, art, event.framing, palette, pass);
    last = null;
    seek(elapsed);
  }
  function resize() {
    // Preserve the design aspect on wide and tall screens. Cap both DPR and
    // buffer area, even on 4K capture clients.
    const ratio = Math.min(
      1.35,
      Math.max(0.5, (strip.clientWidth * Math.min(2, Math.max(1.5, window.devicePixelRatio || 1))) / 1600)
    );
    strip.width = Math.round(ratio * 1600);
    strip.height = Math.round(ratio * 900);
    ctx.setTransform(strip.width / 1600, 0, 0, strip.height / 900, 0, 0);
    ctx.imageSmoothingQuality = "high";
    repaint();
  }
  function seek(ms) {
    elapsed = ms;
    const beat = irisBeat(ms, event.durationMs, scale);
    const printing = pass && !pass.lost && beat.frame >= 10 && beat.frame < 16;
    write({
      backdrop: { opacity: String(beat.backdrop) },
      strip: { opacity: String(beat.opacity) },
      print: { visibility: printing ? "visible" : "hidden" }
    });
    if (last === beat.frame) return;
    paint(beat.frame);
    last = beat.frame;
  }
  const off = onThemeChange(repaint);
  function remove() {
    window.removeEventListener("resize", resize);
    off();
    layer.remove();
    pass?.buffer.remove();
    pass?.clear();
  }
  try {
    resize();
    window.addEventListener("resize", resize);
    return { seek, remove };
  } catch (error) {
    remove();
    throw error;
  }
}

/** One idle-releasable print buffer. Simultaneous manual tests can share
 * the overlay but never overwrite another beat's portrait texture. */
export function createIrisPlayer(host) {
  let print = null;
  let active = 0;
  const surface = Surfaces.register({
    id: "critical.overlay",
    element: () => host,
    holds: () => active > 0,
    release() {
      print?.destroy();
      print = null;
    },
    restore: warm
  });
  function warm() {
    if (print?.lost) {
      print.destroy();
      print = null;
    }
    if (print || motionScale(host) < 1) return;
    try {
      print = createIrisPrint();
    } catch (err) {
      console.warn("Critical | Using Canvas for the portrait print", err);
    }
  }
  async function play(art, event, sound) {
    surface.use();
    if (!active) warm();
    const layer = mountIris(host, art, event, active ? null : print);
    active++;
    let timer, raf;
    try {
      sound();
      const start = performance.now();
      await new Promise((resolve, reject) => {
        const tick = Budget.measure("critical", () => {
          try {
            const elapsed = performance.now() - start;
            if (elapsed >= event.durationMs) return resolve();
            if (surface.visible) layer.seek(elapsed);
            raf = requestAnimationFrame(tick);
          } catch (error) {
            reject(error);
          }
        });
        // Background tabs may stop delivering frames entirely.
        timer = setTimeout(resolve, event.durationMs + 2000);
        raf = requestAnimationFrame(tick);
      });
    } finally {
      clearTimeout(timer);
      cancelAnimationFrame(raf);
      active--;
      surface.touch();
      layer.remove();
    }
  }
  return { warm, play };
}
