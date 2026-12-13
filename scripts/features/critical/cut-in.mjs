/** Pure geometry and timing for Signal Iris portraits and native video clips. */
import { CROP_ZOOM } from "../../core/portrait-crop.mjs";
import { clampNumber } from "../../core/util.mjs";

/** Frames 0–36 span the configured duration. The hold never changes crop. */
export const IRIS = Object.freeze({ width: 2040, scale: 1.575, focusX: 810, focusY: -6, hold: 24 });

/** Manual and replicated focus values are normalized to the source image. */
export function irisFraming(value, aspect) {
  // The cropper pans beyond the image. Its zoom limit is measured in image
  // widths, so wait for decoded dimensions before bounding the vertical pan.
  const margin = CROP_ZOOM.max;
  const vertical = aspect > 0 ? margin * aspect : Number.MAX_SAFE_INTEGER;
  const fill = 1600 / (IRIS.width * IRIS.scale);
  return {
    x: clampNumber(value?.x ?? 0.5, -margin, 1 + margin, 0.5),
    y: clampNumber(value?.y ?? 0.32, -vertical, 1 + vertical, 0.32),
    zoom: clampNumber(value?.zoom ?? 1, fill / CROP_ZOOM.max, fill / CROP_ZOOM.min, 1),
    tint: clampNumber(value?.tint ?? 0.82, 0, 1, 0.82)
  };
}

/** Keep about one head width in the center panel, even for full-body art. */
export function irisAuto(entry) {
  if (entry?.k !== "s" || !entry.b?.length) return irisFraming();
  const [x, y, width, height] = entry.b;
  return irisFraming({
    x: entry.e?.[0] ?? x + width / 2,
    y: entry.e?.[1] ?? y + 0.55 * height,
    zoom: 1240 / (IRIS.width * IRIS.scale * width)
  });
}

export function panIris(value, dx, dy, aspect) {
  const width = IRIS.width * IRIS.scale * value.zoom;
  return irisFraming({ ...value, x: value.x - dx / width, y: value.y - dy * aspect / width }, aspect);
}

/** Reduced motion fades the finished frame. Zero motion holds it for the
 * entire duration. Longer durations spend their extra time on the eyes. */
export function irisBeat(elapsed, duration, scale = 1) {
  const ms = clampNumber(elapsed, 0, duration);
  if (ms >= duration) return { frame: 36, opacity: 0, backdrop: 0 };
  if (scale < 1) {
    const edge = Math.min(150 * Math.max(0, scale), duration / 4);
    const opacity = edge ? Math.min(1, ms / edge, (duration - ms) / edge) : 1;
    return { frame: IRIS.hold, opacity, backdrop: 0.78 * opacity };
  }
  const step = Math.min(duration / 36, 1200 * scale / 36);
  const tail = (duration - ms) / step;
  const frame = ms < step * 23 ? ms / step : tail <= 7 ? 36 - tail : IRIS.hold;
  const backdrop = 0.78 * Math.min(1 - (1 - Math.min(1, frame / 4.35)) ** 4, (36 - frame) / 6);
  return { frame, opacity: 1, backdrop };
}

export const VIDEO_EXTENSIONS = Object.freeze(["webm", "mp4", "m4v", "ogv", "ogg", "mov"]);

/** The beat's edges as fractions of the cut-in, at scale 1 (see motion.mjs). */
export const EDGE_FRACTIONS = Object.freeze({ easeIn: 0.15, easeOut: 0.2, bgIn: 0.2, bgOut: 0.28 });

/**
 * Real-time caps on a video's edges. The still runs at most 3s, so its
 * fractions stay short; on a 20s clip the same 15% would be a 3s fade-in.
 */
export const VIDEO_EDGE_MS = Object.freeze({ easeIn: 400, easeOut: 500, bgIn: 500, bgOut: 700 });

/** Backdrop on the overlay root, shared by both kinds of media. */
export const BACKDROP_VAR = "--gluc-backdrop";

/** Does this asset path name a video the cut-in should play rather than blit? */
export function isVideoPath(path) {
  const clean = String(path ?? "").split("?")[0].split("#")[0];
  const dot = clean.lastIndexOf(".");
  if (dot < 0) return false;
  return VIDEO_EXTENSIONS.includes(clean.slice(dot + 1).toLowerCase());
}

/**
 * Aspect-fit a source of `srcW × srcH` into a `sw × sh` screen, centred. An
 * unknown source size fits at scale 1, until metadata arrives.
 */
export function fitBox(srcW, srcH, sw, sh) {
  const w0 = Number(srcW) || 0;
  const h0 = Number(srcH) || 0;
  const scale = w0 > 0 && h0 > 0 ? Math.min(sw / w0, sh / h0) : 1;
  const w = w0 * scale;
  const h = h0 * scale;
  return { scale, w, h, x: (sw - w) / 2, y: (sh - h) / 2 };
}

/** Fade fractions for a video of `durationMs`, each capped to its real-time budget. */
export function videoEdges(durationMs) {
  const span = Math.max(1, Number(durationMs) || 0);
  const cap = (key) => Math.min(EDGE_FRACTIONS[key], VIDEO_EDGE_MS[key] / span);
  return { easeIn: cap("easeIn"), easeOut: cap("easeOut"), bgIn: cap("bgIn"), bgOut: cap("bgOut") };
}

/** Clip the video from its center without cropping the source aspect. */
export function mediaStyle(frame) {
  const wipe = Math.min(1, Math.max(0, Number(frame.wipe) || 0));
  const inset = (1 - wipe) * 50;
  return {
    opacity: String(frame.imgAlpha),
    transform: `translate(-50%, -50%) translateY(${frame.lift}px) scale(${frame.scaleMul})`,
    clipPath: `inset(${inset}% 0% ${inset}% 0%)`,
  };
}

/** The two video edge rules track the visible part of the clip. */
export function bandOf(frame, box, sh) {
  const wipe = Math.min(1, Math.max(0, Number(frame.wipe) || 0));
  const scale = Number(frame.scaleMul) || 1;
  const cy = sh / 2 + (Number(frame.lift) || 0);
  const half = (box.h / 2) * wipe * scale;
  const w = box.w * scale;
  return { x: box.x + (box.w - w) / 2, w, top: cy - half, bottom: cy + half };
}

/** Neither path needs an actor name, including on the stream login. */
export function cutInModel(event) {
  return { tone: event?.isPC === true ? "pc" : "npc" };
}

export function cutInHTML(model) {
  return `<div class="gluc-cut" data-tone="${model.tone === "pc" ? "pc" : "npc"}" aria-hidden="true"><i class="gluc-cut-rule"></i><i class="gluc-cut-rule"></i></div>`;
}

export function chromeStyle(frame, box, sh) {
  const band = bandOf(frame, box, sh);
  return {
    root: { opacity: String(frame.imgAlpha) },
    top: { transform: `translate3d(0, ${(band.top - 1).toFixed(1)}px, 0)` },
    bottom: { transform: `translate3d(0, ${(band.bottom - 1).toFixed(1)}px, 0)` }
  };
}

/**
 * Bind per-frame styles (`{ part: { prop: value } }`, as chromeStyle and
 * mediaStyle produce them) to named nodes (anything with a `.style`). A value
 * is written only when it changed: through the hold the video's clip and
 * opacity, the rules of a full-height band stand still,
 * and re-writing an inline style each frame re-dirties style for nothing.
 */
export function styleWriter(nodes) {
  const last = new Map();
  return (styles) => {
    for (const part in styles) {
      const el = nodes[part];
      const props = styles[part];
      if (!el || !props) continue;
      for (const prop in props) {
        const key = `${part}.${prop}`;
        const value = props[prop];
        if (last.get(key) === value) continue;
        last.set(key, value);
        el.style[prop] = value;
      }
    }
  };
}

/** The duration slider's readout, written at render and on every input. */
export function durationLabel(ms) {
  const n = Math.round(Number(ms));
  return `${Number.isFinite(n) ? n : 0} ms`;
}
