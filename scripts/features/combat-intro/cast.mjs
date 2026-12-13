/** A single cached exposure per side. The same group is visible during
 * every shutter pass, regardless of who is viewing or who owns a roll. */
import { irisPainter, irisPalette } from "../critical/iris.mjs";
import { irisSample } from "../critical/iris-band.mjs";
import { onThemeChange } from "../../core/theme.mjs";

export function castWindows(count, frame) {
  const t = Math.min(1, Math.max(0, (frame - 6) / 4));
  const kick = frame >= 16 ? Math.max(0, (22 - frame) / 6) ** 3 : 0;
  const half = frame < 6 ? 560 : frame < 10 ? 320 + 145 * (1 - (1-t)**4) : 628 - 118 * kick;
  const span = 2 * half / count;
  return Array.from({ length: count }, (_, i) => ({
    x: 800 - half + span * (i + .5), width: span,
    zoom: 1 + .23 * kick + (frame < 6 ? .48 : 0),
  }));
}

export function castBand(host, images, isPC, focus) {
  const surface = host.querySelector("canvas");
  const ctx = surface.getContext("2d");
  if (!ctx || !images.length) return null;
  const strip = host.ownerDocument.createElement("canvas");
  strip.width = 1600;
  strip.height = 560;
  const c = strip.getContext("2d");
  surface.width = 1600;
  surface.height = 900;
  let previous, ready, draw, palette;
  const off = onThemeChange(() => { draw = null; });
  const crops = new Map();
  function expose(f) {
    const { ink, tone, paper } = palette;
    c.fillStyle = ink;
    c.fillRect(0,0,1600,560);
    const windows = castWindows(images.length, f);
    const slope = Math.min(.4663, windows[0].width / 720);
    windows.forEach(({x, width, zoom}, i) => {
      const img = images[i];
      const l = i ? x - width/2 : -140;
      const r = i === images.length - 1 ? 1740 : x + width/2;
      c.save();
      c.translate(0,280);
      c.beginPath();
      c.moveTo(l + slope*280,-280);
      c.lineTo(r + slope*280,-280);
      c.lineTo(r - slope*280,280);
      c.lineTo(l - slope*280,280);
      c.closePath();
      c.clip();
      c.fillStyle = tone + "42";
      c.fillRect(0,-280,1600,560);
      if (img?.naturalWidth > 0) {
        if (!crops.has(img)) {
          const hint = focus?.(img.getAttribute("src"));
          const box = hint?.entry?.b;
          const eye = hint?.entry?.e;
          const tall = img.naturalWidth / img.naturalHeight < .72;
          crops.set(img, {
            x: hint?.manual?.x ?? eye?.[0] ?? (box ? box[0]+box[2]/2 : .5),
            y: hint?.manual?.y ?? eye?.[1] ?? (box ? box[1]+box[3]*.48 : tall ? .145 : .335),
            size: box ? 1 / Math.max(.025, box[2]) : tall ? 4.4 : 1.85,
          });
        }
        const crop = crops.get(img);
        const w = Math.max(width + 235, Math.min(406, width*.99)*crop.size, 550*img.naturalWidth/img.naturalHeight) * zoom;
        const h = w*img.naturalHeight/img.naturalWidth;
        // Keep the eyes aligned. Clamp the outer two images to the end caps.
        const start = Math.min(i ? x-width/2-55 : 0, Math.max(i === images.length-1 ? 1600-w : x+width/2+55-w, x-w*crop.x));
        c.drawImage(img, start, Math.max(265-h,Math.min(-265,-h*crop.y - 22)),w,h);
      } else {
        c.translate(x,0);
        c.rotate(Math.PI/4);
        c.strokeStyle = tone;
        c.lineWidth = 4;
        c.strokeRect(-27,-27,54,54);
      }
      c.restore();
      if (!i) return;
      c.save();
      c.translate(l,280);
      c.transform(1,0,-slope,1,0,0);
      c.fillStyle = ink; c.fillRect(-8,-280,16,560);
      c.fillStyle = tone; c.fillRect(-5,-280,5,560);
      c.fillStyle = paper; c.fillRect(3,-280,2,560);
      for (let k=0;k<6;k++) c.fillRect(-14,138+10*k,8,3);
      c.restore();
    });
    if (f >= 10 && f < 15) {
      c.fillStyle = ink + "99";
      for (let x = 0; x<1600; x+=6) c.fillRect(x,0,2,560);
    }
  }
  return {
    seek(frame) {
      const f = irisSample(frame);
      const loaded = images.reduce((n,img) => n + Number(!!img?.naturalWidth),0);
      if (draw && previous === f && loaded === ready) return;
      if (!draw) {
        palette = irisPalette(host,isPC);
        // Critical's plates, orbit, shutters and exit stay intact. A single
        // precomposed strip feeds its repeated print passes.
        draw = irisPainter(ctx,strip,{},palette,null,(_x,_y,_z,dx) => ctx.drawImage(strip,dx,-280));
      }
      expose(f);
      draw(f);
      previous = f;
      ready = loaded;
    },
    destroy() {
      off();
      surface.width = surface.height = strip.width = strip.height = 1;
      crops.clear();
    },
  };
}
