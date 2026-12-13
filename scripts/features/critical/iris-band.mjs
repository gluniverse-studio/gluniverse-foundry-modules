/**
 * A seekable portrait layer for the two dice directors. Reuse Critical's
 * painter and score without mounting a second overlay or starting a clock.
 * Only the image already permitted in this viewer's markup is ever drawn.
 */
import { irisPainter, irisPalette } from "./iris.mjs";
import { irisAuto, irisFraming, IRIS } from "./cut-in.mjs";
import { onThemeChange } from "../../core/theme.mjs";

// Never sample the next exposure before contact. Half frames retain the
// shutter motion on a 60 Hz display, while the held crop draws just once.
export function irisSample(frame) {
  return frame >= 23 && frame < 29 ? IRIS.hold : Math.floor(frame * 2 + 1e-6) / 2;
}

export function irisBand(host, image, { isPC = true, focus } = {}) {
  const surface = host?.querySelector("canvas");
  const ctx = image && surface?.getContext("2d");
  if (!ctx) return null;
  let draw, previous, framing, screen;
  // A tiled pen screen keeps the two-colour print legible without extra
  // GL contexts, texture uploads or cross-origin pixel reads.
  function halftone() {
    const tile = host.ownerDocument.createElement("canvas");
    tile.width = tile.height = 8;
    const g = tile.getContext("2d");
    // The mask uses the current ink, including a campaign override.
    g.fillStyle = irisPalette(host, isPC).ink;
    g.fillRect(1,1,3,3);
    g.fillRect(5,5,3,3);
    return ctx.createPattern(tile,"repeat");
  }
  const off = onThemeChange(() => { draw = screen = null; });
  return {
    seek(frame) {
      if (!image.complete || !image.naturalWidth || !image.naturalHeight) return;
      if (!draw) {
        // Freeze the crop on first use. A late detector result belongs to
        // the next cue. Tall character sheets get a higher default focus.
        const aspect = image.naturalWidth / image.naturalHeight;
        const hint = focus?.(image.getAttribute("src"));
        framing ??= hint?.manual ? irisFraming(hint.manual, aspect)
          : hint?.entry?.b ? irisAuto(hint.entry)
          : irisFraming({ y: aspect < .72 ? .145 : .33, zoom: aspect < .72 ? 1.18 : .65 }, aspect);
        surface.width = 1600;
        surface.height = 900;
        draw = irisPainter(ctx, image, framing, irisPalette(host, isPC));
        previous = null;
      }
      const f = irisSample(frame);
      if (previous === f) return;
      draw(f);
      if (f >= 10 && f < 15) {
        ctx.save();
        ctx.globalCompositeOperation = "source-atop";
        ctx.globalAlpha = f < 12 ? .36 : .52;
        ctx.fillStyle = screen ??= halftone();
        ctx.fillRect(0, 240, 1600, 420);
        ctx.restore();
      }
      previous = f;
      host.dataset.painted = "1";
    },
    destroy() {
      off();
      draw = null;
      surface.width = surface.height = 1;
    },
  };
}
