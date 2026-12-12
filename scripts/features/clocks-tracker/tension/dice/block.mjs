/**
 * The graphite casting. One indexed shell shared by all dice and all states.
 * The outer profile matches the Rapier roundCuboid. The plate and its milled
 * reveal sit inside that envelope, with the same section on all six sides.
 */
import * as THREE from "./three.mjs";
import { FACE_NORMAL } from "./math.mjs";

const RADIUS = 0.06;
const FLAT = 0.5 - RADIUS;
const STEPS = 6;
// Half width, depth, slope of the normal in degrees, polish, occlusion.
// The corner centres stay fixed as the tool moves out across the groove.
const SECTION = [
  [0.392, 0.005, 0, 0, 1],
  [0.398, 0.005, 7, 0.32, 1],
  [0.403, 0.009, 48, 0.62, 0.68],
  [0.406, 0.012, 0, 0.05, 0.26],
  [0.409, 0.009, -56, 0.12, 0.47],
  [0.414, 0.002, -31, 0.92, 0.94],
  [0.419, 0, 0, 0.55, 1]
];

export function graphiteBlock() {
  const positions = [], normals = [], finish = [], indices = [];
  const q = new THREE.Quaternion(), axis = new THREE.Vector3(0, 0, 1), tmp = new THREE.Vector3();
  function vertex(x, y, z, nx, ny, nz, gloss, ao) {
    const i = positions.length / 3;
    tmp.set(x, y, z).applyQuaternion(q).toArray(positions, i * 3);
    tmp.set(nx, ny, nz).applyQuaternion(q).toArray(normals, i * 3);
    finish.push(gloss, ao);
    return i;
  }
  const quad = (a, b, c, d) => indices.push(a, b, c, a, c, d);

  // Each face owns half the edge and one third of the spherical corner.
  // The same angular samples meet at the bisectors with matching normals.
  const span = [];
  for (let i = 0; i <= STEPS; i++) span.push(FLAT + RADIUS * Math.tan(i / STEPS * Math.PI / 4));
  span.unshift(...span.map(t => -t).reverse());
  const clamp = t => Math.sign(t) * FLAT;
  for (let v = 1; v <= 6; v++) {
    q.setFromUnitVectors(axis, FACE_NORMAL[v]);
    const grid = span.map(y => span.map(x => {
      const dx = x - clamp(x), dy = y - clamp(y);
      const length = Math.hypot(dx, dy, RADIUS);
      const nx = dx / length, ny = dy / length, nz = RADIUS / length;
      return vertex(clamp(x) + RADIUS * nx, clamp(y) + RADIUS * ny, FLAT + RADIUS * nz, nx, ny, nz, 0.55, 1);
    }));
    for (let j = 0; j < span.length - 1; j++) for (let i = 0; i < span.length - 1; i++) {
      if (i === STEPS && j === STEPS) continue;
      quad(grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]);
    }

    const centre = vertex(0, 0, 0.5 - SECTION[0][1], 0, 0, 1, 0, 1);
    const a = STEPS, b = a + 1;
    const corners = [grid[b][b], grid[b][a], grid[a][a], grid[a][b]];
    let prev;
    for (const [width, depth, degrees, gloss, ao] of SECTION) {
      const ring = [], tilt = degrees * Math.PI / 180, r = width - 0.354;
      for (let c = 0; c < 4; c++) for (let j = 0; j <= STEPS; j++) {
        const angle = (c + j / STEPS) * Math.PI / 2;
        const u = Math.cos(angle), w = Math.sin(angle);
        ring.push(vertex((c === 0 || c === 3 ? 0.354 : -0.354) + u * r,
          (c < 2 ? 0.354 : -0.354) + w * r, 0.5 - depth,
          u * Math.sin(tilt), w * Math.sin(tilt), Math.cos(tilt), gloss, ao));
      }
      for (let i = 0; i < ring.length; i++) {
        const j = (i + 1) % ring.length;
        if (prev) quad(prev[i], ring[i], ring[j], prev[j]);
        else indices.push(centre, ring[i], ring[j]);
      }
      prev = ring;
    }
    for (let i = 0; i < prev.length; i++) {
      const j = (i + 1) % prev.length;
      const x = corners[Math.floor(i / (STEPS + 1))], y = corners[Math.floor(j / (STEPS + 1))];
      if (x === y) indices.push(prev[i], x, prev[j]);
      else quad(prev[i], x, y, prev[j]);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("finish", new THREE.Float32BufferAttribute(finish, 2));
  geo.setIndex(indices);
  return geo;
}
