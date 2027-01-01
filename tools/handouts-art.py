#!/usr/bin/env python3
"""Turns the Handouts' source pictures into what ships in assets/handouts.

  uv run --with numpy --with pillow --with scipy tools/handouts-art.py <raw folder>

The sources (2027-01-01) were generated for this feature with the studio's own OpenAI account and
are not in the repo; the brief is in docs/HANDOUTS.md. Two things are computed here instead: laid
paper, and the mask of ink that didn't take everywhere.

  tex/<name>.webp   a sheet as neutral grey. The stylesheet lays it over a flat paper colour with
                    `hard-light`, where 50% grey changes nothing, so one sheet gives every colour.
  tex/burn, stain   in colour on white, laid on with `multiply`. rust is see-through.
  mask/<name>.webp  the outline of a sheet.    mark/, obj/, pics/  cut out or trimmed.
"""
import os
import sys
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

RAW = sys.argv[1]
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets", "handouts")
W, H = 840, 1260


def load(name, size=None, mode="RGB"):
    im = Image.open(os.path.join(RAW, name + ".png")).convert(mode)
    if size:
        im = im.resize(size, Image.LANCZOS)
    return np.asarray(im).astype(np.float32) / 255


def save(folder, name, a, q=82, **kw):
    os.makedirs(os.path.join(ROOT, folder), exist_ok=True)
    a = (np.clip(a, 0, 1) * 255 + 0.5).astype("uint8")
    Image.fromarray(a).save(os.path.join(ROOT, folder, name + ".webp"), quality=q, method=6, **kw)


def lum(a):
    return a[..., 0] * 0.3 + a[..., 1] * 0.59 + a[..., 2] * 0.11


def alpha(mask, rgb=0.0):
    out = np.zeros(mask.shape + (4,), np.float32) + rgb
    out[..., 3] = mask
    return out


def sheet(name, gain, keep=0.6, out=None, q=80):
    """Neutral grey. The widest light is flattened (`keep` of it stays), so it takes any size."""
    l = lum(load("sheet-" + name, (W, H)))
    wide = ndi.gaussian_filter(l, 130, mode="nearest")
    l = l - wide * (1 - keep)
    l = l - l.mean()
    v = np.clip(0.5 + l * gain, 0.02, 0.98)
    save("tex", out or name, np.dstack([v] * 3), q)


def laid():
    rng = np.random.default_rng(1947)
    y, x = np.mgrid[0:H, 0:W].astype(np.float32)
    soft = lambda s: (lambda n: n / n.std())(ndi.gaussian_filter(rng.standard_normal((H, W)), s, mode="wrap"))
    wires = np.sin(y * 2 * np.pi / 5.25 + soft(30) * 0.5)
    chain = np.exp(-(((x + soft(60) * 1.2) % 92 - 46) ** 2) / 6)
    v = 0.5 + wires * 0.008 - chain * 0.010 + soft(1.1) * 0.008
    save("tex", "laid", np.dstack([v] * 3), 78)


def ink():
    rng = np.random.default_rng(7)
    n = lambda s: (lambda a: a / a.std())(ndi.gaussian_filter(rng.standard_normal((520, 520)), s, mode="wrap"))
    a = np.clip((n(1.0) * 0.45 + n(7) * 0.5 + 1.35) * 1.1, 0, 1)
    save("mask", "ink", alpha(a), 50, alpha_quality=55)


def stain():
    a = load("sheet-stains", (W, H))
    a = np.clip((a - 0.10) / (np.percentile(a, 60, axis=(0, 1)) - 0.10), 0, 1)
    a = np.where(a > 0.965, 1, a / 0.965)
    save("tex", "stain", a, 82)


def rust():
    a = load("sheet-rust", (W, H))
    warm = np.clip((a[..., 0] - a[..., 2] - 0.06) / 0.14, 0, 1)
    m = np.clip(ndi.gaussian_filter(warm, 0.7), 0, 1)
    out = np.dstack([a, m])
    save("tex", "rust", out, 80, alpha_quality=80)


def edge(name):
    a = load("edge-" + name)
    l = lum(a)
    body = ndi.binary_fill_holes(ndi.binary_opening(l > 0.16, iterations=2))
    lab, n = ndi.label(body)
    if n > 1:
        body = lab == (np.argmax(ndi.sum(body, lab, range(1, n + 1))) + 1)
    ys, xs = np.where(body)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    crop = lambda q: Image.fromarray((np.clip(q, 0, 1) * 255).astype("uint8")).crop((x0, y0, x1, y1)).resize((W, H), Image.LANCZOS)
    m = np.asarray(crop(ndi.gaussian_filter(body.astype(np.float32), 0.9))).astype(np.float32) / 255
    save("mask", name, alpha(np.clip((m - 0.25) * 2, 0, 1)), 60, alpha_quality=85)
    c = np.asarray(crop(a)).astype(np.float32) / 255
    white = np.percentile(c[H // 4: H // 2, W // 4: W // 2], 60, axis=(0, 1))
    if name == "burnt":
        # Only the scorch is kept: the sheet itself is white, so it takes any colour.
        c = np.clip(c / white, 0, 1)
        scorch = np.clip((1 - lum(c)) * 2.2 + (c[..., 0] - c[..., 2]) * 3 - 0.14, 0, 1)
        scorch = ndi.gaussian_filter(scorch, 1.0)[..., None]
        inner = np.where(m[..., None] > 0.5, c, [0.07, 0.045, 0.03])
        save("tex", "burn", 1 - (1 - inner) * np.clip(scorch * 1.5, 0, 1), 82)
    if name == "tablet":
        l = lum(c)
        l = l - ndi.gaussian_filter(l, 120, mode="nearest") * 0.6
        inside = l[m > 0.9]
        v = np.clip(0.5 + (l - inside.mean()) * 1.2, 0.02, 0.98)
        # Only its chipped rim: the face is slate's or sandstone's own.
        d = ndi.distance_transform_edt(m > 0.5)
        k = np.exp(-np.clip(d - 6, 0, None) / 22)
        save("tex", "chips", np.dstack([0.5 + (v - 0.5) * k] * 3), 80)


def cut(name, w, grey=False, key=(0, 1, 0)):
    """An object off its green ground, trimmed, `w` wide."""
    a = load("obj-" + name)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    spill = np.clip(g - np.maximum(r, b), 0, 1)
    m = np.clip(1 - (spill - 0.06) / 0.5, 0, 1)
    m = np.clip((ndi.gaussian_filter(m, 0.8) - 0.3) / 0.55, 0, 1)
    a = np.dstack([r, np.minimum(g, np.maximum(r, b)), b])
    lab, n = ndi.label(m > 0.5)
    if n > 1:
        big = np.argmax(ndi.sum(m > 0.5, lab, range(1, n + 1))) + 1
        m = m * ndi.binary_dilation(lab == big, iterations=3)
    ys, xs = np.where(m > 0.4)
    box = (xs.min() - 2, ys.min() - 2, xs.max() + 3, ys.max() + 3)
    if grey:
        l = lum(a)
        l = 0.5 + (l - l[m > 0.9].mean()) * 1.15
        a = np.dstack([l] * 3)
    im = Image.fromarray((np.clip(np.dstack([a, m]), 0, 1) * 255).astype("uint8")).crop(box)
    # Resized with its colour carried under the edge, or the rim goes dark.
    h = round(im.height * w / im.width)
    p = np.asarray(im).astype(np.float32) / 255
    pre = np.dstack([p[..., :3] * p[..., 3:], p[..., 3]])
    pre = np.dstack([np.asarray(Image.fromarray(pre[..., i]).resize((w, h), Image.LANCZOS)) for i in range(4)])
    al = np.clip(pre[..., 3:], 1e-4, 1)
    save("obj", name, np.dstack([pre[..., :3] / al, pre[..., 3]]), 88)


def clip():
    """A paper clip: one wire, bent three times. Drawn here; the generated ones had loose ends."""
    from PIL import ImageDraw
    w, h, s = 72, 200, 6
    path = [(54, 62), (54, 160)]
    arc = lambda cx, cy, r, a0, a1: path.extend((cx + r * np.cos(q), cy + r * np.sin(q)) for q in np.linspace(a0, a1, 80))
    arc(35, 160, 19, 0, np.pi)
    path.append((16, 30))
    arc(31, 30, 15, np.pi, 2 * np.pi)
    path.append((46, 138))
    arc(36, 138, 10, 0, np.pi)
    path.append((26, 58))
    im = Image.new("L", (w * s, h * s), 0)
    d = ImageDraw.Draw(im)
    r = 2.1 * s
    pts = []
    for (x0, y0), (x1, y1) in zip(path, path[1:]):
        n = max(1, int(np.hypot(x1 - x0, y1 - y0) * 2))
        pts += [(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n) for i in range(n)]
    for x, y in pts:
        d.ellipse([x * s - r, y * s - r, x * s + r, y * s + r], fill=255)
    m = np.asarray(im).astype(np.float32) / 255
    dist = ndi.distance_transform_edt(m > 0.5) / r
    z = ndi.gaussian_filter(np.sqrt(np.clip(1 - (1 - np.clip(dist, 0, 1)) ** 2, 0, 1)) * r, 1.5)
    gy, gx = np.gradient(z)
    n = np.sqrt(gx**2 + gy**2 + 1)
    l = (gx * 0.45 + gy * 0.55 + 0.7) / n
    v = np.clip(0.16 + l * 0.62 + np.clip(l, 0, 1) ** 18 * 0.35, 0.08, 1)
    small = lambda q: np.asarray(Image.fromarray((np.clip(q, 0, 1) * 255).astype("uint8")).resize((w * 2, h * 2), Image.LANCZOS)).astype(np.float32) / 255
    save("obj", "clip", np.dstack([small(v) * 0.97, small(v) * 0.99, small(v), small(m)]), 88)


def mark(name, w=300, folder="mark", out=None, src=None):
    """Black on white, as a mask: the ink takes the colour of the template."""
    l = lum(load(src or "mark-" + name))
    m = np.clip((0.82 - l) / 0.64, 0, 1)
    ys, xs = np.where(m > 0.5)
    m = m[ys.min(): ys.max() + 1, xs.min(): xs.max() + 1]
    s = w / max(m.shape)
    im = Image.fromarray((m * 255).astype("uint8")).resize((round(m.shape[1] * s), round(m.shape[0] * s)), Image.LANCZOS)
    save(folder, out or name, alpha(np.asarray(im).astype(np.float32) / 255), 60, alpha_quality=90)


def pic(name, w, line=False):
    a = load("pic-" + name)
    h = round(a.shape[0] * w / a.shape[1])
    a = np.asarray(Image.fromarray((a * 255).astype("uint8")).resize((w, h), Image.LANCZOS)).astype(np.float32) / 255
    if line:
        save("pics", name, alpha(np.clip((0.90 - lum(a)) / 0.78, 0, 1)), 60, alpha_quality=88)
    else:
        save("pics", name, a, 80)


JOBS = [
    lambda: laid(), lambda: ink(), lambda: stain(), lambda: rust(),
    lambda: sheet("parchment", 1.7), lambda: sheet("folded", 1.0, 0.9), lambda: sheet("crumpled", 0.95),
    lambda: sheet("card", 0.9, 0.3), lambda: sheet("slate", 1.35), lambda: sheet("sandstone", 1.5), lambda: sheet("steel", 1.25, 0.9),
    *[(lambda n: lambda: edge(n))(n) for n in ("worn", "torn", "burnt", "tablet")],
    lambda: cut("seal", 260, grey=True), lambda: clip(), lambda: cut("nail", 64),
    *[(lambda n: lambda: mark(n))(n) for n in ("stag", "crown", "sun", "eye", "gear", "wings", "tower", "skull", "compass")],
    *[(lambda n: lambda: mark(n, 1000, "pics", "poster-" + n, "poster-" + n))(n) for n in ("worker", "soldier", "airship")],
    lambda: pic("woman", 640), lambda: pic("man", 640), lambda: pic("refinery", 960), lambda: pic("street", 960), lambda: pic("harbour", 1100),
    lambda: pic("machine", 1200, True), lambda: pic("beast", 800, True), lambda: pic("coast", 1400, True), lambda: pic("rogue", 700, True),
]

if __name__ == "__main__":
    def run(j):
        try:
            j()
        except FileNotFoundError as e:
            return str(e)
    with ThreadPoolExecutor(8) as ex:
        for r in ex.map(run, JOBS):
            if r:
                print("missing:", r)
