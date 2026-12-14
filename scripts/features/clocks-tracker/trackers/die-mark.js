// A tiny orthographic solid. Cache the face planes, never a renderer or frame loop.
const planes = new Map();
const signs = [-1, 1];
const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const unit = (a) => a.map((v) => v / Math.hypot(...a));
const cross = ([x,y,z], [u,v,w]) => [y*w-z*v, z*u-x*w, x*v-y*u];

function vertices(size) {
  const points = [];
  const phi = (1 + Math.sqrt(5)) / 2;
  if (size === 10) {
    // Pentagonal trapezohedron. Alternate the belt heights so each kite is planar.
    const h = Math.tan(Math.PI / 10) ** 2;
    for (let i = 0; i < 10; i++) {
      const a = i * Math.PI / 5;
      points.push([Math.cos(a), Math.sin(a), i % 2 ? -h : h]);
    }
    return [...points, [0,0,1], [0,0,-1]];
  }
  for (const x of signs) {
    if (size === 8) points.push([x,0,0], [0,x,0], [0,0,x]);
    for (const y of signs) {
      if (size === 4) points.push([x,y,x*y]);
      if (size === 12) for (const z of signs) points.push([x,y,z]);
      if (size === 12 || size === 20) {
        const a = size === 12 ? x / phi : x, b = y * phi;
        points.push([0,a,b], [a,b,0], [b,0,a]);
      }
    }
  }
  return points.map(unit);
}

// Each supporting plane gives one convex face. Project its vertices into
// local coordinates for clip-path, then place the face back in 3D space.
export function diePlanes(size) {
  if (![4,8,10,12,20].includes(size)) size = 20;
  if (planes.has(size)) return planes.get(size);
  const points = vertices(size), faces = new Map();
  for (const [i, p] of points.entries()) {
    for (let j = i + 1; j < points.length; j++) {
      const u = unit(sub(points[j], p));
      for (let k = j + 1; k < points.length; k++) {
        let n = unit(cross(u, sub(points[k], p)));
        if (dot(n, p) < 0) n = n.map((x) => -x);
        const depth = dot(n, p);
        if (points.some((q) => dot(n, q) > depth + 1e-6)) continue;
        const key = n.map((x) => Math.round(x * 1000)).join();
        if (faces.has(key)) continue;
        const v = cross(n, u);
        const xy = points.filter((q) => Math.abs(dot(n, q) - depth) < 1e-6)
          .map((q) => [dot(q,u), dot(q,v)])
          .sort(([a,b], [c,d]) => Math.atan2(b,a) - Math.atan2(d,c));
        faces.set(key, {
          clip: "polygon(" + xy.map(([x,y]) => (50+50*x) + "% " + (50+50*y) + "%").join() + ")",
          matrix: "matrix3d(" + [...u,0,...v,0,...n,0,0,0,0,1].join() + ")",
          depth, light: Math.round(57 + 40 * dot(n, [-0.3,-0.8,0.5])),
        });
      }
    }
  }
  planes.set(size, [...faces.values()]);
  return planes.get(size);
}

export function paintDie(host, size) {
  if (host.dataset.size === String(size)) return;
  host.dataset.size = size;
  // The six-sided strip is rendered from the Tension Clock's real mesh
  // and material by tools/tracker-d6.mjs. Other dice retain their geometry.
  if (size === 6) {
    host.replaceChildren();
    return;
  }
  host.replaceChildren(...diePlanes(size || 4).map(({ clip, matrix, depth, light }, i) => {
    const face = document.createElement("span");
    face.style.clipPath = clip;
    // A convex die needs only its front-facing planes. Rotate each in the
    // same coordinate system to avoid split edges in software compositors.
    face.style.setProperty("--trk-plane", matrix + " translateZ(calc(var(--trk-diameter) * " + depth / 2 + "))");
    face.style.setProperty("--trk-light", light + "%");
    if ([4,8,10,12,20].includes(size)) {
      const number = document.createElement("b");
      number.textContent = String(i + 1);
      face.append(number);
    }
    return face;
  }));
}
