/** Spellglass. A small plate names the area. Inspecting it folds a second
 * ribbon out above the name, keeping the baseline anchored to the rules edge.
 * The title and measurements are supplied by the caller's visibility gates. */
import { INK_SIGNAL } from "../../../core/theme.mjs";
import { INK } from "./look.mjs";

export const PLATE_FONTS = Object.freeze({
  title: "\"Google Sans Flex\", \"Google Sans\", \"Segoe UI\", sans-serif",
  detail: "\"JetBrains Mono\", Consolas, monospace",
});

const hexInt = (hex) => Number.parseInt(String(hex).replace(/^#/, "").slice(0, 6), 16) || 0;
const PAPER = hexInt(INK_SIGNAL.paper);
export const plateFontSize = (grid) => Math.min(16, Math.max(12, Math.round(grid * 0.14)));

/** Each mark is a set of connected strokes in a ten-unit square. */
const MARKS = {
  harm: [[1, 9, 8, 1, 7, 4, 9, 3, 1, 9], [1, 5, 5, 9]],
  restore: [[5, 0, 5, 10], [0, 5, 10, 5]],
  support: [[1, 5, 5, 1, 9, 5], [1, 9, 5, 5, 9, 9]],
  protect: [[1, 1, 9, 1, 8, 7, 5, 10, 2, 7, 1, 1]],
  hinder: [[1, 1, 5, 5, 9, 1], [1, 5, 5, 9, 9, 5]],
  control: [[0, 3, 10, 3], [0, 7, 10, 7], [3, 0, 3, 10], [7, 0, 7, 10]],
  conceal: [[0, 5, 10, 5], [1, 2, 7, 2], [3, 8, 9, 8]],
  terrain: [[0, 9, 4, 2, 8, 9, 0, 9], [6, 5, 8, 2, 10, 6]],
  detect: [[0, 5, 5, 1, 10, 5, 5, 9, 0, 5], [5, 4, 5, 6]],
  summon: [[5, 0, 7, 3, 10, 5, 7, 7, 5, 10, 3, 7, 0, 5, 3, 3, 5, 0]],
  hazard: [[5, 0, 5, 6], [5, 8, 5, 10]],
  neutral: [[5, 0, 10, 5, 5, 10, 0, 5, 5, 0]],
};

function ribbon(PIXI, text, { fs, tone, fn, secondary, resolution }) {
  const group = new PIXI.Container();
  const label = new PIXI.Text(text, {
    fontFamily: secondary ? PLATE_FONTS.detail : PLATE_FONTS.title,
    fontSize: fs, fontWeight: secondary ? "550" : "700",
    fill: secondary ? tone : PAPER,
    wordWrap: true, breakWords: true, wordWrapWidth: 300, align: "center", padding: 2,
  });
  label.resolution = resolution;
  const h = Math.ceil(label.height + (secondary ? 4 : 6));
  const mark = secondary ? 0 : h;
  const w = Math.ceil(label.width + mark + 20);
  const x = -w / 2;
  const g = new PIXI.Graphics();
  g.beginFill(INK, 0.91);
  g.drawRect(x, -h, w, h);
  g.endFill();
  if (!secondary) {
    const k = fs / 12, cx = x + mark / 2 + 2, cy = -h / 2;
    g.beginFill(tone);
    g.drawRect(x, -1, w, 1);
    g.endFill();
    g.lineStyle(1.55 * k, tone);
    for (const path of MARKS[fn] ?? MARKS.neutral) {
      g.moveTo(cx + (path[0] - 5) * k, cy + (path[1] - 5) * k);
      for (let j = 2; j < path.length; j += 2) g.lineTo(cx + (path[j] - 5) * k, cy + (path[j + 1] - 5) * k);
    }
  }
  label.anchor.set(0.5);
  label.position.set(Math.round(mark / 2), -Math.round(h / 2));
  group.addChild(g, label);
  return group;
}

export function buildPlate(PIXI, { title = "", detail = "", tone = INK_SIGNAL.paper, fn = "neutral", grid = 100, resolution = 2 } = {}) {
  const root = new PIXI.Container();
  root.eventMode = "none";
  const fs = plateFontSize(grid);
  const name = String(title ?? "").trim(), summary = String(detail ?? "").trim();
  const opts = { tone: hexInt(tone), resolution, fn, fs };
  const first = ribbon(PIXI, name || summary, opts);
  first.y = -7;
  root.addChild(first);
  const second = name && summary ? ribbon(PIXI, summary, { ...opts, secondary: true, fs: Math.max(11, fs - 2) }) : null;
  if (second) {
    second.y = first.y - first.height;
    root.addChild(second);
  }
  root.glAoeDetail = second;
  root.glAoeSummary = summary;
  root.setInspected = (inspected) => {
    if (!name) root.visible = Boolean(inspected && summary);
    if (second) second.visible = Boolean(inspected);
  };
  root.setInspected(false);
  return root;
}
