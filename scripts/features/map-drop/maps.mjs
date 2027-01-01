/**
 * Drop a map in: from files to Scenes. The pictures are looked at in a worker in this browser and
 * go nowhere but to this world's own folder.
 */

import { SUITE_ID, warn } from "../../core/const.mjs";
import { FLAG, MAP_FILE, MOST_FILES } from "./constants.mjs";
import { sceneFor, squaresOfScene, squaresOn } from "./look/lining.mjs";
import { titleOf } from "./look/names.mjs";
import { floorsIn, sameMaps } from "./look/together.mjs";

const FP = () => CONFIG.ux?.FilePicker ?? foundry.applications.apps.FilePicker.implementation;
const V14 = () => game.release.generation >= 14;
const folder = () => `worlds/${game.world.id}/maps`;

/* ── looking ───────────────────────────────────────────────────────────── */

let worker = null;
const waiting = new Map();
let asked = 0;
function lookers() {
  if (worker) return worker;
  worker = new Worker(new URL("./look/worker.mjs", import.meta.url), { type: "module" });
  worker.onmessage = ({ data }) => { waiting.get(data.id)?.(data); waiting.delete(data.id); };
  worker.onerror = (e) => { warn("map-drop | worker", e.message); for (const [id, done] of waiting) done({ id, broken: e.message }); waiting.clear(); worker = null; };
  return worker;
}
/** What is on a picture: { size, name, isPrinted, squares, picture } or { broken }. */
export async function look(file, path) {
  const id = ++asked;
  let msg = { id, path }, pass = [];
  try {
    // A worker can't open a video, and not every browser's can open an SVG.
    if (/^video\//.test(file.type) || file.type === "image/svg+xml") { msg.bitmap = await still(file); pass = [msg.bitmap]; } else msg.file = file;
  } catch (e) { return { id, broken: String(e) }; }
  return new Promise((resolve) => { waiting.set(id, resolve); lookers().postMessage(msg, pass); });
}
/** One picture out of a video, or a drawing as pixels. */
async function still(file) {
  const url = URL.createObjectURL(file);
  try {
    if (!file.type.startsWith("video/")) { const i = new Image(); i.src = url; await i.decode(); return await createImageBitmap(i); }
    const v = document.createElement("video");
    v.muted = true; v.preload = "auto"; v.src = url;
    await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(new Error("This video can't be read")); });
    return await createImageBitmap(v);
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

/* ── files ─────────────────────────────────────────────────────────────── */

export const isMap = (file) => MAP_FILE.test(file.type);
/** What was dropped, whole folders too: [{ file, path }], sorted by name with 2 before 10. */
export async function filesIn(transfer) {
  const out = [];
  const entries = [...(transfer.items ?? [])].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  const walk = async (entry, at) => {
    if (out.length >= MOST_FILES * 3) return;
    if (entry.isFile) { const file = await new Promise((ok, no) => entry.file(ok, no)).catch(() => null); if (file) out.push({ file, path: at + file.name }); return; }
    const reader = entry.createReader();
    for (;;) { const some = await new Promise((ok) => reader.readEntries(ok, () => ok([]))); if (!some.length) break; for (const e of some) await walk(e, `${at}${entry.name}/`); }
  };
  if (entries.length) for (const e of entries) await walk(e, "");
  else for (const file of transfer.files ?? []) out.push({ file, path: file.name });
  return sorted(out.filter(({ file }) => isMap(file)));
}
export const sorted = (list) => list.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true })).slice(0, MOST_FILES);

/** Names that are safe in an address and on every disk, and never an old file's. One after the other, or two would take the same. */
let keeping = Promise.resolve();
const taken = new Set();
const keep = (file, name) => { const job = keeping.then(() => put(file, name)); keeping = job.catch(() => {}); return job; };
async function put(file, name) {
  const P = FP(), dir = folder();
  await P.createDirectory("data", dir).catch(() => {});
  const seen = await P.browse("data", dir).catch(() => null);
  const there = new Set((seen?.files ?? []).map((f) => decodeURIComponent(f.split("/").pop()).toLowerCase()));
  const ext = (/\.[a-z0-9]{2,5}$/i.exec(file.name)?.[0] ?? `.${file.type.split("/")[1]}`).toLowerCase();
  const base = name.normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").toLowerCase().slice(0, 60) || "map";
  // What is there can't be read: a name that nothing has.
  const own = seen ? base : `${base}-${foundry.utils.randomID(6).toLowerCase()}`;
  let as = own + ext;
  for (let n = 2; there.has(as) || taken.has(as); n++) as = `${own}-${n}${ext}`;
  taken.add(as);
  const r = await P.upload("data", dir, new File([file], as, { type: file.type }), {}, { notify: false });
  if (!r?.path) throw new Error("upload");
  return r.path;
}

/* ── Scenes ────────────────────────────────────────────────────────────── */

/** Which maps to make of what was looked at. Each: { looks: [look…], title, floors }. */
export function plan(looks) {
  const good = looks.filter((l) => !l.broken);
  const ones = good.map((l) => ({ id: l.id, ...l.size, name: l.name, isPrinted: l.isPrinted }));
  const byId = new Map(good.map((l) => [l.id, l]));
  const maps = sameMaps(ones);
  const out = [], done = new Set();
  const one = (id, map) => {
    const l = byId.get(id), from = byId.get(map.squaresFrom);
    // Its squares may be read from a copy of another size that has them printed.
    const use = from !== l && from.squares.isSure && !l.squares.isSure;
    const by = [l.size.width / from.size.width, l.size.height / from.size.height];
    const squares = use ? { ...from.squares, square: from.squares.square.map((n, i) => n * by[i]), corner: from.squares.corner.map((n, i) => n * by[i]) } : l.squares;
    return { ...l, squares, spare: map.spare.length };
  };
  const all = maps.flatMap((map) => (map.times.length ? map.times.map((t) => t.id) : [map.best]).map((id) => one(id, map)));
  for (const { ids } of V14() ? floorsIn(ones, maps) : []) {
    const floors = ids.map((id) => all.find((m) => m.id === id)).filter(Boolean);
    // One Scene has one grid, so its floors have to be the same picture size and squares.
    const [first] = floors;
    const alike = floors.length > 1 && floors.every((f) => f.size.width === first.size.width && f.size.height === first.size.height && Math.abs(f.squares.square[0] / first.squares.square[0] - 1) < 0.01);
    if (!alike) continue;
    for (const f of floors) done.add(f.id);
    const sure = floors.find((f) => f.squares.isSure) ?? first;
    out.push({ ...first, squares: sure.squares, isPrinted: sure.isPrinted, floors, title: placeName(first) });
  }
  for (const m of all) if (!done.has(m.id)) out.push({ ...m, floors: null, title: titleOf(m.path) });
  return out.sort((a, b) => looks.indexOf(byId.get(a.id)) - looks.indexOf(byId.get(b.id)));
}
const placeName = (l) => { const s = l.name.stem; return s ? s.charAt(0).toUpperCase() + s.slice(1) : titleOf(l.path); };

const flagOf = (squares, size) => ({ from: squares.from, sure: !!squares.isSure, width: size.width, height: size.height });

/** Make the Scene. Nobody but the GMs sees it in the lists until they are let in. */
export async function create(map) {
  const { grid, width, height, shiftX, shiftY, padding } = sceneFor(map.size, map.squares);
  const src = async (m) => m.src ?? keep(m.file, titleOf(m.path));
  const data = {
    name: map.title, width, height, padding, navigation: false, ownership: { default: 0 }, tokenVision: true,
    // Lines that are printed already aren't drawn twice.
    grid: { type: CONST.GRID_TYPES.SQUARE, size: grid, alpha: map.isPrinted ? 0 : 0.2 },
    environment: { globalLight: { enabled: true }, darknessLevel: map.name.time === "night" ? 0.5 : 0 },
    flags: { [SUITE_ID]: { [FLAG]: flagOf(map.squares, map.size) } },
  };
  if (V14()) {
    Object.assign(data, { shiftX, shiftY });
    const floors = map.floors ?? [map];
    const ground = Math.max(0, floors.findIndex((f) => (f.name.floor ?? 1) >= 1));
    data.levels = [];
    for (const [i, f] of floors.entries()) {
      const id = foundry.utils.randomID();
      if (i === ground) data.initialLevel = id;
      data.levels.push({ _id: id, name: floors.length > 1 ? titleOf(f.path) : foundry.documents.Level.defaultName({ parent: new Scene({ name: "x" }) }), background: { src: await src(f), color: "#0a0b11" }, ...(floors.length > 1 ? { elevation: { bottom: (i - ground) * 10, top: (i - ground + 1) * 10 } } : {}), sort: i * 1000 });
    }
  } else data.background = { src: await src(map), offsetX: shiftX, offsetY: shiftY };
  const scene = await Scene.create(data);
  scene.createThumbnail().then((t) => scene.update({ thumb: t.thumb })).catch((e) => warn("map-drop | thumbnail", e));
  return scene;
}

/** The picture a Scene is drawn on. */
export const pictureOf = (scene) => (scene.initialLevel?.background?.src ?? scene.firstLevel?.background?.src ?? scene.levels?.contents?.[0]?.background?.src ?? scene.background?.src) || null;

/** The squares a Scene has now, in the pixels of its picture. */
export const squaresNow = (scene, size) => squaresOfScene(size, { grid: scene.grid.size, width: scene.width, height: scene.height, shiftX: V14() ? scene.shiftX : scene.background?.offsetX, shiftY: V14() ? scene.shiftY : scene.background?.offsetY });

/** A guess somebody made, as the Scene remembers it: { title, size, squares, thumb }, or null once it was put right. */
export function guessOn(scene) {
  const f = scene?.getFlag(SUITE_ID, FLAG);
  if (!f || f.sure || !(f.width > 0) || !(f.height > 0)) return null;
  const size = { width: f.width, height: f.height };
  return { title: scene.name, size, squares: { ...squaresNow(scene, size), from: f.from }, thumb: scene.thumb };
}
/** The GM looked, and the guess was right. */
export const isRight = (scene) => scene.setFlag(SUITE_ID, FLAG, { ...scene.getFlag(SUITE_ID, FLAG), sure: true });

/** Put its squares where the GM put them. What stands on it goes along. */
export async function lineUp(scene, size, squares) {
  const { grid, width, height, shiftX, shiftY, padding } = sceneFor(size, squares);
  await scene.update({
    width, height, padding: Math.max(padding, scene.padding), "grid.size": grid,
    ...(V14() ? { shiftX, shiftY } : { "background.offsetX": shiftX, "background.offsetY": shiftY }),
    [`flags.${SUITE_ID}.${FLAG}`]: flagOf({ from: "hand", isSure: true }, size),
  }, { autoReposition: true });
  return squaresOn(size, squares);
}
