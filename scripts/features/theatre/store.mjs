/**
 * Theatre — the store. The one road the GM UI takes to the world.
 *
 * It owns no truth: every read is normalised straight off the Scene document,
 * so what a getter returns after an `await` is what the server accepted, never
 * an assembly of the `updateScene` diff (whose shape for dotted keys is not the
 * shape the document ends up with).
 *
 * Every write is ONE scene.update and every value in it is a FORCED replacement
 * (v14 `ForcedReplacement`, v13 `==key`): Foundry merges a nested update, so an
 * entry that lost a field or a config key the GM cleared would otherwise keep
 * the old value forever. Only a GM writes; a player's call resolves to null/false.
 *
 * A cue is a write of `th.state` stamped `at = serverTime + TIMING.cueLead`, so
 * every client starts it together on its own clock. When Stage is running, the
 * same update writes Stage's light (the Shot's picture, or Limbo) and carries
 * the relight timing as an update OPTION, so it lands behind the cover on every
 * client (timeline.mjs `outHalf`).
 *
 * A cut that changes the picture has a second half: at the cover the GM lays
 * the scene out (writeShotLayout) and then writes `th.state.drawn = seq`, which
 * is what tells every client its canvas may be revealed. A cut overtaken before
 * its cover lands writes nothing.
 */

import { SUITE_ID, warn } from "../../core/const.mjs";
import { motionScale } from "../../core/theme.mjs";
import { DEFAULT_FACE, FACES, FLAGS, SETTINGS, TIMING } from "./constants.mjs";
import {
  anchorId, cutLineMarkup, hasTitle, isHold, isShot, newFolderId, newShotId, normalizeConfig, normalizeFolder,
  normalizeFolders, normalizeShot, normalizeShots, normalizeState, orderShots, resolveStyle, storedState,
} from "./model.mjs";
import { outHalf, scaleHalf } from "./timeline.mjs";
import { measureSource } from "./layout.mjs";
import {
  bgRead, forceDelete, forceSet, isTheatreScene, migrateScene, PATHS, startTheatre, stopTheatre, writeShotLayout,
} from "./scene-setup.mjs";
import {
  currentGrade, dialsOf, gradeFragment, limboLight, sampleGrade, shotLight, showsPicture, stageEnabled, tweenOptions,
} from "./stage-bridge.mjs";

export { forceDelete, forceSet, isTheatreScene, PATHS };

/** Fired as Hooks.callAll(HOOK_CHANGED, store|null, detail) on every change the viewed scene's Theatre data goes through. */
export const HOOK_CHANGED = "gluniverse.theatre.changed";

/* ── Reads ──────────────────────────────────────────────────────────────── */

export const readShots = (scene) => normalizeShots(scene?.getFlag?.(SUITE_ID, FLAGS.shots));
export const readFolders = (scene) => normalizeFolders(scene?.getFlag?.(SUITE_ID, FLAGS.folders));
export const readConfig = (scene) => normalizeConfig(scene?.getFlag?.(SUITE_ID, FLAGS.config));
export const readState = (scene) => normalizeState(scene?.getFlag?.(SUITE_ID, FLAGS.state));

/** Plain-object flatten (Foundry's own is used when present). */
function flatten(obj, prefix = "", out = {}) {
  for (const [k, v] of Object.entries(obj ?? {})) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype && Object.keys(v).length) flatten(v, key, out);
    else out[key] = v;
  }
  return out;
}

/** Did an updateScene change touch any th.* flag? (on the flattened diff) */
export function touchedKeys(changes) {
  const keys = ["enabled", "shots", "folders", "config", "state", "restore"];
  const out = { enabled: false, shots: false, folders: false, config: false, state: false, restore: false, any: false };
  if (!changes) return out;
  const flat = globalThis.foundry?.utils?.flattenObject?.(changes) ?? flatten(changes);
  const root = `flags.${SUITE_ID}`;
  const strip = (k) => k.replace(/(^|\.)(==|-=)/g, "$1");
  for (const raw of Object.keys(flat)) {
    const k = strip(raw);
    if (k === `${root}.th` || k === root) { for (const key of Object.keys(out)) out[key] = true; break; }
    for (const key of keys) {
      if (k === PATHS[key] || k.startsWith(`${PATHS[key]}.`)) { out[key] = true; out.any = true; }
    }
  }
  return out;
}

const chatOnCut = () => {
  try { return !!game.settings.get(SUITE_ID, SETTINGS.chatOnCut); } catch { return false; }
};

/** The GM's default title typeface (world setting): what a Reel that picks none of its own uses. */
export function defaultFace() {
  try {
    const v = game.settings.get(SUITE_ID, SETTINGS.defaultFace);
    return Object.hasOwn(FACES, v) ? v : DEFAULT_FACE;
  } catch { return DEFAULT_FACE; }
}

/** Resolve within `ms`, else null: a hue that is slow to read never holds a Hold. */
const within = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))]);

/* ── The store ──────────────────────────────────────────────────────────── */

let _cached = null;

export class TheatreStore {
  /** The store for canvas.scene when Theatre is running on it, else null. */
  static get current() {
    const scene = globalThis.canvas?.scene ?? null;
    if (!scene || !isTheatreScene(scene)) return null;
    if (_cached?.scene !== scene) _cached = new TheatreStore(scene);
    return _cached;
  }

  /** A store for any scene. */
  static for(scene) {
    if (!scene) return null;
    if (_cached?.scene === scene) return _cached;
    return new TheatreStore(scene);
  }

  /** Start Theatre on `scene` (the Theatre window's Start). */
  static start(scene) { return startTheatre(scene); }

  constructor(scene) {
    this.scene = scene;
    this._queue = Promise.resolve();
  }

  /* ── Reading (always off the document) ── */

  get isGM() { return !!globalThis.game?.user?.isGM; }
  get enabled() { return isTheatreScene(this.scene); }
  /** The Reel in play order (folder order, then unfiled). Every index the store speaks is into this list. */
  get shots() { return orderShots(readShots(this.scene), this.folders); }
  get folders() { return readFolders(this.scene); }
  folder(id) { return id ? this.folders.find((f) => f.id === id) ?? null : null; }
  get config() { return readConfig(this.scene); }
  /** The Reel's title typeface: its own, else the GM's default. */
  get face() { return this.config.face ?? defaultFace(); }
  get state() { return readState(this.scene); }

  shot(id) { return id ? this.shots.find((s) => s.id === id) ?? null : null; }
  indexOf(id) { return id ? this.shots.findIndex((s) => s.id === id) : -1; }

  /** The Shot on air (null in Limbo). */
  get onAir() { const s = this.shot(this.state.shotId); return isShot(s) ? s : null; }
  /** Limbo, while a Hold rests, else null. */
  get limbo() { return this.state.limbo; }
  get inLimbo() { return !!this.state.limbo; }
  /** The Shot a Return goes back to: the one left when the Hold began. */
  get returnShot() { const s = this.shot(this.state.limbo?.from); return isShot(s) ? s : null; }
  /** The Shot whose picture is the scene: on air, or under Limbo, the one left. */
  get currentShotId() { return this.state.shotId ?? this.state.limbo?.from ?? null; }
  get currentShot() { return this.shot(this.currentShotId); }

  /* ── Writing ── */

  /**
   * Serialise writes: two quick PageDowns must each read the state the other
   * wrote, or both compute the same next entry and the same seq.
   */
  _write(fn) {
    if (!this.isGM) return Promise.resolve(null);
    const run = this._queue.then(fn, fn);
    this._queue = run.catch(() => {});
    return run.catch((e) => { warn("theatre | write failed", e); throw e; });
  }

  /**
   * Write the Reel in play order. With `folders`, the folder list is written in
   * the same update and the entries are ordered (and orphans unfiled) against
   * it. `extra` is merged into the same update.
   */
  async _writeShots(shots, folders = null, extra = null) {
    const upd = {};
    const list = folders ? normalizeFolders(folders) : this.folders;
    forceSet(upd, PATHS.shots, orderShots(normalizeShots(shots), list));
    if (folders) forceSet(upd, PATHS.folders, list);
    if (extra) Object.assign(upd, extra);
    await this.scene.update(upd);
  }

  /**
   * Stage's light for the entry on screen, re-stated after it changed under it,
   * or null. Without it Stage keeps drawing the old picture or the old Limbo
   * light behind the cast until the next cue.
   */
  _relightOnScreen(entry) {
    const st = this.state;
    if (!entry) return null;
    if (st.limbo && st.limbo.holdId === entry.id) return gradeFragment(limboLight(st.limbo.hue, entry));
    // Stage keeps the picture that is up: a new one waits for its Cut.
    if (entry.id === st.shotId && isShot(entry)) return gradeFragment(shotLight({ ...entry, src: bgRead(this.scene).src }, this.scene));
    return null;
  }

  /** A folder id that exists in this scene, else null (unfiled). */
  _folderOrNull(id) {
    return typeof id === "string" && this.folders.some((f) => f.id === id) ? id : null;
  }

  /**
   * Add entries (partial objects; `{ kind: "hold", line }` for a Prepared Hold)
   * at `at` (default: the end of their folder). `folder` files every new entry
   * that does not name its own. Returns the new ids.
   */
  addShots(partialShots, { at = null, folder = undefined } = {}) {
    return this._write(async () => {
      const list = (Array.isArray(partialShots) ? partialShots : [partialShots]).filter(Boolean);
      if (!list.length) return [];
      const sampling = stageEnabled();
      const fresh = await Promise.all(list.map(async (p) => {
        const shot = normalizeShot({ ...p, id: newShotId() });
        shot.folder = this._folderOrNull("folder" in p ? p.folder : folder);
        if (sampling && isShot(shot) && shot.src && !shot.grade && !("grade" in p)) shot.grade = await sampleGrade(shot.src);
        return shot;
      }));
      const shots = this.shots;
      const index = Number.isInteger(at) ? Math.max(0, Math.min(shots.length, at)) : shots.length;
      shots.splice(index, 0, ...fresh);
      await this._writeShots(shots);
      return fresh.map((s) => s.id);
    });
  }

  /** A Prepared Hold with `line`, at `at` (default: the end of its folder). Returns its id. */
  async addHold({ line = "", folder = undefined, at = null } = {}) {
    const ids = await this.addShots([{ kind: "hold", line, ...(folder !== undefined ? { folder } : {}) }], { at });
    return ids?.[0] ?? null;
  }

  /** Deep-merge `patch` into an entry and write the whole Reel back. `grade` is replaced, never merged. */
  updateShot(id, patch = {}) {
    return this._write(async () => {
      const shots = this.shots;
      const i = shots.findIndex((s) => s.id === id);
      if (i < 0) return false;
      const { grade, id: _ignored, kind: _kind, ...rest } = patch ?? {};
      const merged = foundry.utils.mergeObject(foundry.utils.deepClone(shots[i]), rest, { inplace: false, insertKeys: true, insertValues: true });
      if ("grade" in (patch ?? {})) merged.grade = grade ?? null;
      merged.id = id;
      merged.kind = shots[i].kind;
      shots[i] = normalizeShot(merged, i);
      // A new picture waits for the next cut (a background write is a canvas
      // redraw); a new crop or light relights Stage now.
      const looks = ["focus", "grade"].some((k) => k in (patch ?? {}));
      const upd = {};
      if (looks) Object.assign(upd, this._relightOnScreen(shots[i]) ?? {});
      // A line edited on the Hold that is resting shows at once.
      const st = this.state;
      if (isHold(shots[i]) && st.limbo?.holdId === id && "line" in (patch ?? {}) && shots[i].line !== st.limbo.line) {
        Object.assign(upd, this._lineUpdate(shots[i].line));
      }
      await this._writeShots(shots, null, Object.keys(upd).length ? upd : null);
      return true;
    });
  }

  removeShot(id) {
    return this._write(async () => {
      const shots = this.shots;
      const next = shots.filter((s) => s.id !== id);
      if (next.length === shots.length) return false;
      await this._writeShots(next);
      return true;
    });
  }

  /**
   * Move an entry to `toIndex` in the play order (after it is lifted out). With
   * `folder` (an id, or null for unfiled) it is refiled too; a null `toIndex`
   * puts it at the end of its (new) folder.
   */
  moveShot(id, toIndex, { folder = undefined } = {}) {
    return this._write(async () => {
      const shots = this.shots;
      const from = shots.findIndex((s) => s.id === id);
      if (from < 0) return false;
      const [shot] = shots.splice(from, 1);
      const refile = folder !== undefined && this._folderOrNull(folder) !== shot.folder;
      if (folder !== undefined) shot.folder = this._folderOrNull(folder);
      const to = toIndex == null ? shots.length : Math.max(0, Math.min(shots.length, Math.trunc(Number(toIndex)) || 0));
      shots.splice(to, 0, shot);
      if (to === from && !refile) return true;
      await this._writeShots(shots);
      return true;
    });
  }

  /* ── Folders ── */

  /** Add a folder at the end (or at `at`). `shotIds` are filed into it in the same write. Returns its id. */
  addFolder({ name = "", color = null } = {}, { at = null, shotIds = [] } = {}) {
    return this._write(async () => {
      const folders = this.folders;
      const folder = normalizeFolder({ id: newFolderId(), name, color });
      const index = Number.isInteger(at) ? Math.max(0, Math.min(folders.length, at)) : folders.length;
      folders.splice(index, 0, folder);
      const move = new Set(shotIds ?? []);
      const shots = this.shots.map((s) => (move.has(s.id) ? { ...s, folder: folder.id } : s));
      await this._writeShots(shots, folders);
      return folder.id;
    });
  }

  /** Rename / recolour a folder. */
  updateFolder(id, patch = {}) {
    return this._write(async () => {
      const folders = this.folders;
      const i = folders.findIndex((f) => f.id === id);
      if (i < 0) return false;
      folders[i] = normalizeFolder({ ...folders[i], ...(patch ?? {}), id }, i);
      const upd = {};
      forceSet(upd, PATHS.folders, normalizeFolders(folders));
      await this.scene.update(upd);
      return true;
    });
  }

  /** Delete a folder. Its entries are kept and become unfiled, in the same write. */
  removeFolder(id) {
    return this._write(async () => {
      const folders = this.folders;
      const next = folders.filter((f) => f.id !== id);
      if (next.length === folders.length) return false;
      await this._writeShots(this.shots, next);
      return true;
    });
  }

  /** Move a folder (and so its entries' place in the play order) to `toIndex` in the folder list. */
  moveFolder(id, toIndex) {
    return this._write(async () => {
      const folders = this.folders;
      const from = folders.findIndex((f) => f.id === id);
      if (from < 0) return false;
      const [folder] = folders.splice(from, 1);
      const to = Math.max(0, Math.min(folders.length, Math.trunc(Number(toIndex)) || 0));
      folders.splice(to, 0, folder);
      if (to === from) return true;
      await this._writeShots(this.shots, folders);
      return true;
    });
  }

  /** Copy an entry in after itself. Returns the copy's id. */
  duplicateShot(id) {
    return this._write(async () => {
      const shots = this.shots;
      const i = shots.findIndex((s) => s.id === id);
      if (i < 0) return null;
      const copy = { ...foundry.utils.deepClone(shots[i]), id: newShotId() };
      shots.splice(i + 1, 0, copy);
      await this._writeShots(shots);
      return copy.id;
    });
  }

  setConfig(patch = {}) {
    return this._write(async () => {
      const next = normalizeConfig({ ...this.config, ...(patch ?? {}) });
      const upd = {};
      forceSet(upd, PATHS.config, next);
      await this.scene.update(upd);
      return true;
    });
  }

  /** Stop Theatre on this scene: the scene is given back as Start found it, the Reel is kept. */
  stop() {
    return this._write(() => stopTheatre(this.scene));
  }

  /** Move a scene saved by an older build (active GM only; once). */
  migrate() {
    return this._write(() => migrateScene(this.scene));
  }

  /* ── Cues ── */

  /**
   * The one cue path. kind ∈ CUE_KINDS:
   *   shot   cut to the Shot `shotId` with `style` (default: its own); from Limbo too
   *   title  re-announce the title of the Shot on air
   *   hold   go to Limbo: the Prepared Hold `holdId`, or on the spot when null
   *   line   write `text` over Limbo (live)
   * Resolves the written cue, or null when refused.
   */
  cue(args = {}) {
    return this._write(() => this._cue(args));
  }

  /** The cue body, run inside the write queue. */
  async _cue({ kind = "shot", shotId = null, holdId = null, style = null, text = "" } = {}) {
    const shots = this.shots;
    const config = this.config;
    const prev = this.state;
    const seq = prev.seq + 1;
    const at = game.time.serverTime + TIMING.cueLead;
    const fromLimbo = !!prev.limbo;
    const base = { seq, at, kind, shotId: null, holdId: null, style: config.style, text: "", fromLimbo, draws: false };
    let state = null;
    let light = null;
    let shot = null;
    let chat = null;

    switch (kind) {
      case "shot": {
        shot = shots.find((s) => s.id === shotId && isShot(s)) ?? null;
        if (!shot) return null;
        const draws = !!shot.src && bgRead(this.scene).src !== shot.src;
        // Nothing to cut to: the Shot on air again, outside Limbo, on the picture already up (or on its way up).
        if (!fromLimbo && shot.id === prev.shotId && (!draws || prev.drawn !== prev.seq)) return null;
        const cue = { ...base, shotId: shot.id, style: style ?? resolveStyle(shot, config), draws };
        state = { shotId: shot.id, limbo: null, cue, drawn: draws ? prev.drawn : seq };
        // Leaving Limbo, a Shot with no light of its own gets back the dials the Hold was entered on.
        // Back to the Shot the Hold left: the light the GM had on it then, even over the Shot's stored one.
        const back = fromLimbo && shot.id === prev.limbo?.from ? prev.limbo?.dials : null;
        light = shotLight(back ? { ...shot, grade: back } : shot, this.scene, fromLimbo ? prev.limbo?.dials : null);
        if (hasTitle(shot)) chat = shot;
        if (shot.src) measureSource(shot.src, { warn: (...a) => warn("theatre |", ...a) });   // warm it during the cover
        break;
      }
      case "title": {
        shot = this.onAir;
        // Not while a cut is still being drawn: this cue would take its place and the picture would never go up.
        if (!shot || fromLimbo || prev.drawn !== prev.seq) return null;
        state = { ...prev, cue: { ...base, shotId: shot.id, style: style ?? resolveStyle(shot, config) }, drawn: seq };
        break;
      }
      case "hold": {
        const hold = holdId ? shots.find((s) => s.id === holdId && isHold(s)) ?? null : null;
        if (holdId && !hold) return null;
        if (fromLimbo) {
          // Hold to Hold: Limbo stays, only its line (and the Hold's own light) changes.
          if (!hold && !prev.limbo.holdId) return null;
          const limbo = { ...prev.limbo, holdId: hold?.id ?? null, line: hold?.line ?? "" };
          state = { shotId: null, limbo, cue: { ...base, holdId: limbo.holdId, text: limbo.line, style: prev.cue?.style ?? config.style }, drawn: seq };
          light = limboLight(limbo.hue, hold);
        } else {
          const left = this.onAir;
          const m = left?.src ? await within(measureSource(left.src, { warn: (...a) => warn("theatre |", ...a) }), 1500) : null;
          const limbo = { from: left?.id ?? null, holdId: hold?.id ?? null, line: hold?.line ?? "", hue: m?.hue ?? null, dials: dialsOf(currentGrade(this.scene)) };
          const cueStyle = style ?? (hold?.style ?? (left ? resolveStyle(left, config) : config.style));
          state = { shotId: null, limbo, cue: { ...base, holdId: limbo.holdId, text: limbo.line, style: cueStyle }, drawn: seq };
          light = limboLight(limbo.hue, hold);
        }
        if (hold?.line) chat = hold;
        break;
      }
      case "line": {
        if (!fromLimbo) return null;
        const line = String(text ?? "");
        state = { ...prev, limbo: { ...prev.limbo, line }, cue: { ...base, holdId: prev.limbo.holdId, text: line, style: prev.cue?.style ?? config.style }, drawn: seq };
        break;
      }
      default:
        return null;
    }

    const normalized = normalizeState(state);
    const cue = normalized.cue;
    const upd = {};
    forceSet(upd, PATHS.state, storedState(normalized));
    let options = {};

    // The cue relights the cast in the same write, timed to land behind the cover.
    const frag = light ? gradeFragment(light) : null;
    if (frag) {
      Object.assign(upd, frag);
      const out = scaleHalf(outHalf(cue.style, { fromLimbo }), motionScale());
      // Hold to Hold has no cover: the Hold's own light settles in place.
      const relight = kind === "hold" && fromLimbo ? { at: 0, dur: TIMING.lineCross } : out.relight;
      // Pinned to the clock, not to any client's redraw: every client relights together.
      options = tweenOptions({ at, delayMs: relight.at, durationMs: relight.dur });
    }

    await this.scene.update(upd, options);
    if (cue.draws) this._drawAtCover(cue, shot);
    if (chat && chatOnCut()) postCutLine(this.scene, chat);
    return cue;
  }

  /** The update that writes `line` over the Limbo resting now, as a live line cue. */
  _lineUpdate(line) {
    const prev = this.state;
    if (!prev.limbo) return {};
    const seq = prev.seq + 1;
    const at = game.time.serverTime + TIMING.cueLead;
    const cue = { seq, at, kind: "line", shotId: null, holdId: prev.limbo.holdId, style: prev.cue?.style ?? this.config.style, text: line, fromLimbo: true, draws: false };
    const upd = {};
    forceSet(upd, PATHS.state, storedState({ ...prev, limbo: { ...prev.limbo, line }, cue, drawn: seq }));
    return upd;
  }

  /**
   * The GM's second half of a cut: once the cover is up on every client, lay
   * the scene out for the Shot, then mark the cue drawn. Runs in the write
   * queue; a cut overtaken by a newer cue writes nothing. A picture that cannot
   * be loaded still marks the cue drawn, so no client waits for it.
   */
  _drawAtCover(cue, shot) {
    const out = outHalf(cue.style, { fromLimbo: cue.fromLimbo });
    const wait = Math.max(0, cue.at + out.cover * motionScale() - game.time.serverTime);
    setTimeout(() => {
      this._write(async () => {
        if (!this.enabled || this.state.cue?.seq !== cue.seq) return;
        try { await writeShotLayout(this.scene, shot); } catch (e) { warn("theatre | could not lay out the Shot", e); }
        const st = this.state;
        if (st.cue?.seq !== cue.seq) return;
        const upd = {};
        forceSet(upd, PATHS.state, storedState({ ...st, drawn: cue.seq }));
        await this.scene.update(upd);
      }).catch(() => {});
    }, wait);
  }

  /** The entry after the anchor in play order (a Shot or a Prepared Hold), or the first. */
  _neighbour(step) {
    const shots = this.shots;
    const i = this.indexOf(anchorId(this.state));
    if (i < 0) return step > 0 ? shots[0] ?? null : null;
    return shots[i + step] ?? null;
  }

  /** Play an entry: cut to a Shot, or go to a Prepared Hold. */
  _play(entry, style = null) {
    if (!entry) return null;
    return isHold(entry) ? this._cue({ kind: "hold", holdId: entry.id, style }) : this._cue({ kind: "shot", shotId: entry.id, style });
  }

  /** Play any entry of the Reel (the Deck's Go). */
  play(id, { style = null } = {}) {
    return this._write(() => this._play(this.shot(id), style));
  }

  /** Play the next entry in order. */
  next() { return this._write(() => this._play(this._neighbour(1))); }

  /** Play the previous entry in order. */
  prev() { return this._write(() => this._play(this._neighbour(-1))); }

  reannounce() { return this.cue({ kind: "title" }); }
  /** Hold on the spot (or a Prepared Hold). */
  hold(holdId = null, { style = null } = {}) { return this.cue({ kind: "hold", holdId, style }); }
  /** Back to the Shot that was on air before the Hold. */
  ret({ style = null } = {}) {
    return this._write(() => {
      const shot = this.returnShot;
      return shot && this.inLimbo ? this._cue({ kind: "shot", shotId: shot.id, style }) : null;
    });
  }
  /** Hold if a Shot is on air, Return if resting in Limbo (the Hold key). */
  toggleHold() { return this.inLimbo ? this.ret() : this.hold(); }
  /** Write a line over Limbo, live. */
  line(text) { return this.cue({ kind: "line", text }); }

  /* ── Stage light on an entry ── */

  /**
   * Bring Stage's light into line with what is on screen, when it is not. Only
   * a cue (or an edit of the entry on screen) writes the light, so a Reel whose
   * Shot went up before Stage was switched on would leave Stage on the wrong
   * picture. Run on attach by the active GM only, so one client writes; the
   * dials are kept.
   */
  async syncStageLight() {
    if (!this.isGM || !stageEnabled()) return false;
    const active = game.users?.activeGM;
    if (active && !active.isSelf) return false;
    const st = this.state;
    let want = null;
    if (st.limbo) {
      const hold = this.shot(st.limbo.holdId);
      want = limboLight(st.limbo.hue, isHold(hold) ? hold : null);
    } else {
      const shot = this.onAir;
      if (!shot) return false;
      want = shotLight({ ...shot, src: bgRead(this.scene).src }, this.scene);
    }
    if (!want || showsPicture(currentGrade(this.scene), want)) return false;
    const frag = gradeFragment(want);
    if (!frag) return false;
    await this._write(() => this.scene.update(frag));
    return true;
  }

  /** Store the scene's light as it is right now on an entry (its dials: the picture is the cut's). */
  async captureStageGrade(id) {
    if (!this.isGM) return false;
    const grade = dialsOf(currentGrade(this.scene));
    if (!grade) return false;
    return this.updateShot(id, { grade });
  }

  /** Propose a fresh light from a Shot's own picture. */
  async resampleStageGrade(id) {
    if (!this.isGM) return false;
    const shot = this.shot(id);
    if (!isShot(shot) || !shot.src) return false;
    const grade = await sampleGrade(shot.src);
    if (!grade) return false;
    return this.updateShot(id, { grade });
  }
}

/* ── Chat line on a cut (th.chatOnCut) ──────────────────────────────────── */

function postCutLine(scene, entry) {
  const content = cutLineMarkup(entry);
  const data = { content, speaker: { scene: scene.id, alias: scene.navName || scene.name } };
  const styles = globalThis.CONST?.CHAT_MESSAGE_STYLES;
  if (styles?.OOC !== undefined) data.style = styles.OOC;
  Promise.resolve(globalThis.ChatMessage?.create?.(data)).catch((e) => warn("theatre | chat line failed", e));
}
