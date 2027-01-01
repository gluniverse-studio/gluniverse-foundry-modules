/**
 * Handouts: the Vault, where everything that isn't everybody's is kept (docs/adr/0034).
 *
 * Foundry sends every world document, flag and setting to every client, and answers a read of a
 * "GM only" compendium from any player's console. What its server does enforce is who may list a
 * folder that was made private. So the Vault is files in one such folder, under names nobody could
 * guess: a GM finds them by listing it, a player is refused the list, and learns the name of a
 * picture only when they are given it.
 *
 * All of them are `.json`, pictures too. The one other way to list a private folder is a token's
 * wildcard art, which anybody who owns an actor can ask for, and it only finds images and video.
 */

import { warn } from "../../core/const.mjs";
import { LIMITS } from "./constants.mjs";
import { cleanState, emptyState, newId } from "./model.mjs";

const FP = () => globalThis.CONFIG?.ux?.FilePicker ?? foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
export const folder = () => `worlds/${game.world.id}/handouts-private`;
const url = (name) => foundry.utils.getRoute(`${folder()}/${name}`);

/** Make the folder, and make it private. Returns whether the server says it is. */
async function prepare() {
  const P = FP();
  try { await P.browse("data", folder(), { extensions: [".json"] }); } catch { await P.createDirectory("data", folder(), {}).catch((e) => warn("handouts | could not make the folder", e)); }
  // Asked every time: a world copied to another server leaves the setting behind.
  await P.configurePath("data", folder(), { private: true }).catch((e) => warn("handouts | could not make the folder private", e));
  const seen = await P.browse("data", folder(), { extensions: [".json"] });
  return { files: seen.files ?? [], secret: seen.private === true };
}

async function write(name, data) {
  const file = new File([JSON.stringify(data)], name, { type: "application/json" });
  const r = await FP().upload("data", folder(), file, {}, { notify: false });
  if (!r?.path) throw new Error(`could not write ${name}`);
}

async function read(name) {
  const r = await fetch(`${url(name)}?t=${Date.now()}`, { cache: "no-store" });
  if (!r.ok) throw new Error(`${r.status} for ${name}`);
  const words = await r.text();
  // Cut short while it was written: the other of the two is whole.
  try { return JSON.parse(words); } catch (e) { warn(`handouts | ${name}`, e); return null; }
}

/* ── the state: two files in turn, so a write cut short never loses it ─── */

let base = null;
let turn = 0;
let secret = true;

/**
 * Read it back. Throws when a Vault is there and can't be read: never start an empty one over it,
 * and never the older of the two because the newer one didn't arrive.
 */
export async function load() {
  const got = await prepare();
  secret = got.secret;
  const names = got.files.map((f) => decodeURIComponent(f.split("/").pop())).filter((n) => /^vault-[A-Za-z0-9]{32}-[ab]\.json$/.test(n)).sort();
  if (!names.length) { base = `vault-${newId(32)}`; turn = 0; return { state: emptyState(), secret, fresh: true }; }
  const read_ = await Promise.all(names.map(async (n) => ({ n, d: await read(n) })));
  const best = read_.filter((r) => r?.d?.v === 1).sort((a, b) => (b.d.seq ?? 0) - (a.d.seq ?? 0))[0];
  if (!best) throw new Error("the Vault is there but cannot be read");
  base = best.n.slice(0, -7);
  turn = best.n.endsWith("-a.json") ? 1 : 0;
  return { state: cleanState(best.d), secret, fresh: false };
}

let pending = null;
let timer = 0;
let chain = Promise.resolve();
let failed = false;
let writing = 0;

const put = () => {
  clearTimeout(timer); timer = 0;
  const state = pending;
  pending = null;
  if (!state || !base) return chain;
  writing++;
  chain = chain.then(async () => {
    const name = `${base}-${turn ? "b" : "a"}.json`;
    try { await write(name, state); turn ^= 1; failed = false; } catch (e) {
      warn("handouts | saving failed", e);
      if (!failed) ui.notifications.error("GLHO.error.vault", { localize: true });
      failed = true;
      pending ??= state;
      timer ||= setTimeout(put, 8000);
    } finally { writing--; }
  });
  return chain;
};

/** Keep this state. Quick changes one after the other are one write. */
export function save(state, wait = 500) {
  pending = state;
  if (!timer) timer = setTimeout(put, wait);
}
export const flush = () => put();
export const unsaved = () => !!pending || writing > 0;

/* ── pictures ──────────────────────────────────────────────────────────── */

async function bitmap(blob) {
  try { return await createImageBitmap(blob); } catch { /* an SVG, or a format this browser only draws in an <img> */ }
  const src = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    return img;
  } finally { setTimeout(() => URL.revokeObjectURL(src), 1000); }
}

/** Make a picture ours: smaller if it is huge, and under a name that says nothing. GM only. */
export async function addPicture(blob) {
  const src = await bitmap(blob);
  const w0 = src.naturalWidth || src.width || 1024, h0 = src.naturalHeight || src.height || 1024;
  const k = Math.min(1, LIMITS.picture / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, w, h);
  src.close?.();
  // See-through at the edge? Then it is a thing cut out of its background.
  const probe = ctx.getImageData(0, 0, w, 1).data;
  let clear = 0;
  for (let i = 3; i < probe.length; i += 4) if (probe[i] < 16) clear++;
  const out = await new Promise((r) => canvas.toBlob(r, "image/webp", 0.88));
  const data = await new Promise((r, x) => { const f = new FileReader(); f.onload = () => r(f.result); f.onerror = x; f.readAsDataURL(out); });
  canvas.width = canvas.height = 0;
  const file = `${newId(32)}.json`;
  await write(file, { v: 1, picture: data });
  return { file, w, h, x: 0.5, y: 0.5, z: 1, cutout: clear > w * 0.5 };
}

const shown = new Map();
const KEEP = 80;

/** Pictures this client was told the names of, as object URLs. */
export const pictures = {
  now: (file) => shown.get(file)?.url ?? null,
  get(file) {
    const known = shown.get(file);
    if (known) { shown.delete(file); shown.set(file, known); return known.job; }
    const entry = { url: null, job: null };
    entry.job = (async () => {
      const r = await fetch(url(file));
      if (!r.ok) throw new Error(`${r.status}`);
      const { picture } = await r.json();
      if (!/^data:image\/(webp|png|jpeg);base64,/.test(picture ?? "")) throw new Error("not a picture");
      const blob = await (await fetch(picture)).blob();
      entry.url = URL.createObjectURL(blob);
      return entry.url;
    })();
    entry.job.catch(() => shown.delete(file));
    shown.set(file, entry);
    while (shown.size > KEEP) {
      const [old, e] = shown.entries().next().value;
      shown.delete(old);
      // Something may still be showing it.
      if (e.url && ![...document.images].some((i) => i.src === e.url)) URL.revokeObjectURL(e.url);
    }
    return entry.job;
  },
};
