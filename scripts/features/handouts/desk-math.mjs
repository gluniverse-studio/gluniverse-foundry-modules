/** Handouts: where pieces lie on the Desk (pure). */

const LABEL = 24, GAP = 18;

/** Rows of pieces at scale `s` inside W × H: spots as centres, or null if they don't fit. */
export function rows(sizes, W, H, s) {
  const out = [];
  let x = 0, y = 0, rowH = 0, row = [];
  const lines = [];
  const close = () => { if (row.length) lines.push({ row, w: x - GAP, h: rowH }); row = []; x = 0; rowH = 0; };
  sizes.forEach((z, i) => {
    const w = Math.max(z.w * s, 74), h = z.h * s + LABEL;
    if (x + w > W && row.length) close();
    row.push({ i, x, w, h });
    x += w + GAP;
    rowH = Math.max(rowH, h);
  });
  close();
  const total = lines.reduce((a, l) => a + l.h, 0) + GAP * (lines.length - 1);
  if (total > H || lines.some((l) => l.w > W)) return null;
  // A few things lie in the middle; many fill the Desk.
  const air = Math.min(34, (H - total) / (lines.length + 1));
  y = (H - total - air * (lines.length - 1)) / 2;
  for (const l of lines) {
    const left = (W - l.w) / 2;
    for (const p of l.row) out[p.i] = { x: (left + p.x + p.w / 2) / W, y: (y + (l.h - LABEL) / 2) / H };
    y += l.h + GAP + air;
  }
  return out;
}

/** The largest scale at which every piece has a place of its own, from 0.56 down. */
export function fitScale(sizes, W, H) {
  if (!sizes.length) return { s: 0.56, spots: [] };
  for (let s = 0.56; s >= 0.1; s -= 0.02) { const spots = rows(sizes, W, H, s); if (spots) return { s, spots }; }
  return { s: 0.1, spots: sizes.map((_, i) => ({ x: ((i * 37) % 90) / 100 + 0.05, y: ((i * 53) % 80) / 100 + 0.1 })) };
}

/** The first of `spots` nothing lies on yet, or the front edge. */
export function freeSpot(taken, spots, size, W, H) {
  const hit = (a, b) => Math.abs(a.x - b.x) * W < (a.w + b.w) / 2 && Math.abs(a.y - b.y) * H < (a.h + b.h) / 2;
  for (const p of spots) if (!taken.some((q) => hit({ ...p, ...size }, q))) return p;
  return { x: 0.5, y: 0.86 };
}
