/*
 * Finding the squares that are printed on a picture. A printed grid is faint, thin and broken by
 * furniture, but it goes on at the same distance over the entire picture, in both directions. So
 * the picture is added up along its rows and its columns, and what repeats is looked for there.
 *
 * From the studio's own VTT (`apps/web/src/dropped/look/grid.ts`).
 *
 * `grey` is { width, height, data }, a byte for each pixel. What is found: `square` and `corner` in
 * its pixels, `strength` (how far the lines stand out from everything else that repeats), `spread`
 * (the part of the picture where they are really there) and `slack`.
 */
const stripCount = 24;
/** The smallest square that can be told from the picture's own grain. */
const fewestPixels = 9;
/** A map has at least this many lines each way. */
const fewestLines = 4;
const beside = 2;
/** Squares over this many pixels are looked for in half as many places. */
const bySmall = 40;
export function findGrid(grey) {
  // Thick lines are only found on a picture half the size.
  const fine = findAt(grey);
  const small = findAt(halved(grey));
  if (!small) return fine;
  const twice = ([x, y]) => [x * 2, y * 2];
  const rough = { ...small, square: twice(small.square), corner: twice(small.corner) };
  if (!fine || rough.strength > fine.strength * 1.15) return rough;
  // Tiles as large as half a square hide the grid that lies on every other one of their edges.
  const isEveryOther = Math.abs(rough.square[0] / fine.square[0] - 2) < 0.02;
  return isEveryOther && rough.strength > fine.strength * 0.6 ? rough : fine;
}
export function halved({ width, height, data }) {
  const [across, down] = [width >> 1, height >> 1];
  const half = new Uint8Array(across * down);
  for (let y = 0; y < down; y++) {
    let from = y * 2 * width;
    const to = y * across;
    for (let x = 0; x < across; x++, from += 2) {
      const sum = data[from] + data[from + 1] + data[from + width] + data[from + width + 1];
      half[to + x] = (sum + 2) >> 2;
    }
  }
  return { width: across, height: down, data: half };
}
function findAt(grey) {
  const { width, height } = grey;
  const most = Math.min(width, height) / fewestLines;
  if (most < fewestPixels * 1.5) return undefined;
  const clip = usualDifference(grey);
  const profiles = [profileOf(grey, "across", clip), profileOf(grey, "down", clip)];
  let best;
  for (const tone of [-1, 1]) {
    const [x, y] = profiles.map((one) => linesOnly(one.sum, tone));
    // Large squares are looked for in half as many places, which is as good and much faster.
    const searches = [
      { lines: [x, y], from: fewestPixels, to: Math.min(most, bySmall), times: 1 },
      { lines: [pooled(x), pooled(y)], from: bySmall / 2, to: most / 2, times: 2 },
    ];
    for (const { lines, from, to, times } of searches) {
      const sides = sidesToTry(from, to, Math.max(width, height) / times);
      const [first, second] = lines.map((one) => strengths(one, sides));
      for (let i = 0; i < sides.length; i++) {
        const [across, down] = [near(first, i), near(second, i)];
        const least = Math.min(across, down);
        // Lines one way only are floorboards, however strong they are.
        const strength = Math.min(Math.hypot(across, down) / Math.SQRT2, least * 1.5);
        if (strength > (best?.strength ?? 0)) {
          best = { side: sides[i] * times, strength };
        }
      }
    }
  }
  if (!best) return undefined;
  const side = best.side * timesApart(profiles, best.side);
  const [x, y] = profiles.map((one) => fit(one, side));
  return {
    square: [x.side, y.side],
    corner: [x.first, y.first],
    strength: best.strength,
    spread: Math.min(spreadOf(profiles[0], x), spreadOf(profiles[1], y)),
    slack: Math.max(x.slack, y.slack),
  };
}
/** How much a place stands out as the middle of a dark line, or of a light one. */
const lineAt = ({ sum, length }, x, tone) => {
  if (x < 0 || x >= length) return 0;
  const own = sum[x];
  // Beside a dark line it is lighter than usual, which isn't a light line.
  return tone * (own - ((sum[x - beside] ?? 0) + (sum[x + beside] ?? 0)) / 2);
};
/**
 * Half a square fits all lines too, with nothing under every other one. Gives by how much the
 * side has to be larger.
 */
function timesApart(profiles, side) {
  const under = profiles.map((profile) => {
    const { side: exact, first, tone } = fit(profile, side).strongest;
    return (every) => {
      const sums = Array.from({ length: every }, () => [0, 0]);
      for (let k = 0; first + k * exact < profile.length; k++) {
        const x = Math.round(first + k * exact);
        const all = sums[k % every];
        all[0] += Math.max(...[-1, 0, 1].map((by) => lineAt(profile, x + by, tone)));
        all[1]++;
      }
      const means = sums.map(([sum, count]) => sum / Math.max(1, count)).sort((a, b) => b - a);
      return (means[1] ?? 0) / Math.max(0.01, means[0] ?? 0);
    };
  });
  const isEmpty = (every, most) => under.every((shareOf) => shareOf(every) < most);
  // Printed lines are all as strong, so every other one being weaker is enough.
  return [4, 3].find((every) => isEmpty(every, 0.45)) ?? (isEmpty(2, 0.65) ? 2 : 1);
}
const near = (list, i) => Math.max(list[i - 1] ?? 0, list[i] ?? 0, list[i + 1] ?? 0);
function linesOnly(sum, tone) {
  return measured(Float32Array.from(sum, (value) => Math.max(0, value * tone)));
}
const pooled = ({ values }) =>
  measured(
    Float32Array.from({ length: values.length >> 1 }, (_, i) => Math.max(values[i * 2], values[i * 2 + 1])),
  );
function measured(values) {
  const middle = values.reduce((all, value) => all + value, 0) / values.length;
  const squares = values.reduce((all, value) => all + (value - middle) ** 2, 0);
  return { values, middle, noise: Math.sqrt(squares / values.length) || 1 };
}
/** How different a place usually is from what is beside it. More than this counts as this. */
function usualDifference({ width, height, data }) {
  const counts = new Uint32Array(256);
  let all = 0;
  for (let y = 3; y < height; y += 7) {
    const row = y * width;
    for (let x = beside; x < width - beside; x += 3) {
      const own = data[row + x];
      const sides = data[row + x - beside] + data[row + x + beside];
      const by = Math.abs(own * 2 - sides) >> 1;
      // Empty parts, such as the black around a dungeon, say nothing.
      if (by === 0) continue;
      counts[by] = counts[by] + 1;
      all++;
    }
  }
  let seen = 0;
  for (let by = 0; by < 256; by++) {
    seen += counts[by];
    if (seen > all / 2) return Math.max(2, by * 1.5);
  }
  return 2;
}
function profileOf(grey, way, clip) {
  const { width, height, data } = grey;
  const length = way === "across" ? width : height;
  const strips = new Float32Array(stripCount * length);
  // Twice the difference, so that it stays whole.
  const most = Math.round(clip * 2);
  if (way === "across") {
    for (let y = 0; y < height; y++) {
      const strip = Math.floor((y * stripCount) / height) * length;
      const row = y * width;
      for (let x = beside; x < width - beside; x++) {
        const at = row + x;
        const by = 2 * data[at] - data[at - beside] - data[at + beside];
        strips[strip + x] = strips[strip + x] + (by > most ? most : by < -most ? -most : by);
      }
    }
  } else {
    const off = beside * width;
    const stripAt = Int32Array.from(
      { length: width },
      (_, x) => Math.floor((x * stripCount) / width) * length,
    );
    for (let y = beside; y < height - beside; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const at = row + x;
        const by = 2 * data[at] - data[at - off] - data[at + off];
        const to = stripAt[x] + y;
        strips[to] = strips[to] + (by > most ? most : by < -most ? -most : by);
      }
    }
  }
  const deep = (way === "across" ? height : width) / stripCount;
  const sum = new Float32Array(length);
  for (let i = 0; i < strips.length; i++) {
    strips[i] = strips[i] / deep;
    sum[i % length] = sum[i % length] + strips[i] / stripCount;
  }
  return { length, raw: sum, sum: evened(sum), strips };
}
/** Takes the middle out, and keeps a single strong wall from counting more than a line does. */
function evened(sum) {
  const sorted = Float32Array.from(sum).sort();
  const middle = sorted[sorted.length >> 1];
  const off = Float32Array.from(sum, (value) => Math.abs(value - middle)).sort();
  const most = Math.max(0.02, off[off.length >> 1] * 1.48) * 8;
  return Float32Array.from(sum, (value) => Math.max(-most, Math.min(most, value - middle)));
}
/** Sizes so close together that the last line is never more than half a pixel off. */
function sidesToTry(from, to, length) {
  const sides = [];
  for (let side = from; side <= to; side *= 1 + 1 / length) sides.push(side);
  return sides;
}
/** For each size, how far its lines stand out from the rest, wherever they begin. */
function strengths({ values, middle, noise }, sides) {
  const found = new Float32Array(sides.length);
  const total = new Float32Array(Math.ceil((sides.at(-1) ?? 0) + 2));
  for (let i = 0; i < sides.length; i++) {
    const side = sides[i];
    const bins = Math.ceil(side);
    total.fill(0, 0, bins);
    const step = bins / side;
    let at = 0;
    for (let x = 0; x < values.length; x++) {
      const bin = at | 0;
      total[bin] = total[bin] + values[x];
      at += step;
      if (at >= bins) at -= bins;
    }
    let most = 0;
    let before = total[bins - 1];
    for (let bin = 0; bin < bins; bin++) {
      const own = total[bin];
      if (own + before > most) most = own + before;
      before = own;
    }
    const count = (values.length / bins) * 2;
    found[i] = (most / count - middle) * Math.sqrt(count);
  }
  return found.map((one) => one / noise);
}
/** The size and the first line as exactly as all lines together say it. */
function fit(profile, about) {
  const { length, sum, raw } = profile;
  // The place and the size with the most under their lines.
  let [first, side, most, tone] = [0, about, Number.NEGATIVE_INFINITY, -1];
  const lineCount = length / about;
  for (const one of [-1, 1]) {
    const thin = Float32Array.from(sum, (_, x) => lineAt(profile, x, one));
    // A line of a few pixels has its middle where it is strongest, and not at its edges.
    const lines = thin.map((own, x) => own + ((thin[x - 1] ?? 0) + (thin[x + 1] ?? 0)) * 0.7);
    for (let off = -4; off <= 4; off += 0.25) {
      const size = about + off / lineCount;
      for (let from = 0; from < size; from += 0.5) {
        let all = 0;
        for (let x = from; x < length - 1; x += size) {
          const low = x | 0;
          const own = lines[low];
          all += own + (lines[low + 1] - own) * (x - low);
        }
        if (all > most) [first, side, most, tone] = [from, size, all, one];
      }
    }
  }
  const usual = most / lineCount;
  let slack = 1;
  for (const reach of [2.5, 2, 2, 1.5]) {
    const lines = [];
    for (let k = 0; first + k * side < length; k++) {
      const middle = first + k * side;
      // The middle of what is dark here, and not its darkest pixel: a line can be a few wide.
      let [heavy, moved] = [0, 0];
      for (let x = Math.ceil(middle - reach); x <= middle + reach; x++) {
        const value = x < 0 || x >= length ? 0 : Math.max(0, tone * raw[x]);
        heavy += value;
        moved += value * x;
      }
      // A wall counts no more than a line does.
      if (heavy > usual * 0.2) lines.push({ k, x: moved / heavy, heavy: Math.min(heavy, usual * 2) });
    }
    const line = throughThem(lines);
    if (!line) break;
    side = line.side;
    first = line.first;
    slack = line.off / side;
  }
  const strongest = { side, first, tone };
  // Some lines are a dark one with a light edge on both sides. All of it together is the line,
  // and the two ends of the picture may each have held on to another part of it.
  const half = Math.max(1, Math.floor((length - first) / side / 2));
  const [early, late] = [
    middleOf(profile, { side, first }, 0, half),
    middleOf(profile, { side, first }, half, half * 2),
  ];
  if (Math.max(Math.abs(early), Math.abs(late)) > 0.5) {
    side += (late - early) / half;
    first += early - ((late - early) * (half - 1)) / 2 / half;
  }
  // The middle of a pixel is half a pixel on.
  first += 0.5;
  first -= Math.floor(first / side + 0.06) * side;
  return { side, first, slack, strongest };
}
/** How far the middle of some lines is from where they were thought to be. */
function middleOf({ sum, length }, { side, first }, from, to) {
  const reach = Math.min(9, Math.floor(side * 0.18));
  const section = Float32Array.from({ length: reach * 4 + 1 }, (_, i) => {
    let all = 0;
    for (let k = from; k < to; k++) {
      const x = first + k * side + i / 2 - reach;
      const low = Math.floor(x);
      if (low < 0 || low + 1 >= length) continue;
      all += sum[low] * (low + 1 - x) + sum[low + 1] * (x - low);
    }
    return all * all;
  });
  const usual = Float32Array.from(section).sort()[section.length >> 1];
  let middle = 0;
  for (let round = 0; round < 4; round++) {
    let [heavy, moved] = [0, 0];
    for (let i = 0; i < section.length; i++) {
      const by = i / 2 - reach;
      if (Math.abs(by - middle) > reach * 0.75) continue;
      const value = Math.max(0, section[i] - usual);
      heavy += value;
      moved += value * by;
    }
    if (heavy === 0) return 0;
    middle = moved / heavy;
  }
  return middle;
}
/** The straight line through all places, where the few that are far off count little. */
function throughThem(lines) {
  if (lines.length < 3) return undefined;
  let found;
  for (let round = 0; round < 3; round++) {
    let [weight, sumK, sumX, sumKK, sumKX, off] = [0, 0, 0, 0, 0, 0];
    for (const { k, x, heavy } of lines) {
      const by = found ? Math.abs(found.first + k * found.side - x) : 0;
      const counts = heavy / (1 + (by / Math.max(0.1, found?.off ?? 1)) ** 2);
      off += counts * by * by;
      weight += counts;
      sumK += counts * k;
      sumX += counts * x;
      sumKK += counts * k * k;
      sumKX += counts * k * x;
    }
    const under = weight * sumKK - sumK * sumK;
    if (under <= 0) return found;
    const side = (weight * sumKX - sumK * sumX) / under;
    found = { side, first: (sumX - side * sumK) / weight, off: found ? Math.sqrt(off / weight) : 1 };
  }
  return found;
}
/** In how much of the picture the lines are there. */
function spreadOf({ length, strips }, { strongest }) {
  const { side, first, tone } = strongest;
  const parts = 8;
  let [there, all] = [0, 0];
  for (let part = 0; part < parts; part++) {
    for (let strip = 0; strip < stripCount; strip += stripCount / parts) {
      let [on, onCount, off, offSquares, offCount] = [0, 0, 0, 0, 0];
      const [from, to] = [(part * length) / parts, ((part + 1) * length) / parts];
      for (let x = Math.ceil(from); x < to; x++) {
        const phase = (((x - first) / side) % 1) + 1;
        const away = Math.abs((phase % 1) - Math.round(phase % 1)) * side;
        let value = 0;
        for (let i = 0; i < stripCount / parts; i++) {
          value += strips[(strip + i) * length + x];
        }
        if (away <= 1.2) {
          on += value * tone;
          onCount++;
        } else if (away > 2.5) {
          off += value * tone;
          offSquares += value * value;
          offCount++;
        }
      }
      if (onCount === 0 || offCount < 4) continue;
      const usual = off / offCount;
      const noise = Math.sqrt(Math.max(0, offSquares / offCount - usual * usual));
      // Nothing is drawn here at all.
      if (noise < 0.05 && Math.abs(on / onCount) < 0.05) continue;
      all++;
      if ((on / onCount - usual) * Math.sqrt(onCount) > noise * 1.5) there++;
    }
  }
  return all < 6 ? 0 : there / all;
}
