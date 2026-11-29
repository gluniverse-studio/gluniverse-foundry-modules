/**
 * GLUniverse Suite — the face locator's detection runtime.
 *
 * Everything that turns an image URL into a cache entry: fetching and decoding the art,
 * loading onnxruntime-web, the two head detectors and the eye detector, and running them. It needs no DOM
 * and no Foundry global, so the same code runs in `face-frame-worker.mjs` (the normal path,
 * off the main thread) and, where a module worker with OffscreenCanvas is unavailable, on
 * the main thread through `pause` hooks that yield between stages.
 *
 * Both paths produce the entry through `compactResult` and `withEyes`, so their results are
 * identical.
 *
 * The eye pass: after the head pass picks the subject's head, one eye detector runs on that
 * head box (padded, see `eyeWindow`) and `pickEyes` turns its boxes into an eye line. It
 * needs the head box only, so an entry from before the eye pass is upgraded without running
 * the head detectors again (`prior` in analyseUrl).
 */

import * as lib from "../vendor/face-frame/face-frame.mjs";
import { compactResult, eyeWindow, headBox, pickEyes, withEyes } from "./face-frame-math.mjs";

/** Keep equal to the bundled onnxruntime-web (see scripts/vendor/face-frame/README.md). */
export const ORT_VERSION = "1.30.0";
const ORT_PROBE = "ort-wasm-simd-threaded.asyncify.wasm";
const ORT_MODULE = new URL("../vendor/face-frame/ort.webgpu.min.mjs", import.meta.url).href;

/**
 * The eye detectors: deepghs anime_eye_detection v1.0, YOLOv8 n and s, one class each, run
 * together and merged like the two head detectors (each finds eyes the other misses). Same
 * layout and sources as the head detectors (`Data/face-frame-models/<path>`, then Hugging
 * Face). Thresholds are the models' own F1-optimal ones; `pickEyes` asks for more.
 */
const eyeModel = (variant, threshold) => Object.freeze({
  id: `anime_eye_detection/${variant}`,
  file: {
    path: `anime_eye_detection/${variant}/model.onnx`,
    url: `https://huggingface.co/deepghs/anime_eye_detection/resolve/main/${variant}/model.onnx`
  },
  threshold
});
export const EYE_MODELS = Object.freeze([eyeModel("eye_detect_v1.0_n", 0.258), eyeModel("eye_detect_v1.0_s", 0.228)]);

/**
 * @typedef {object} FramerConfig
 * @property {string} modelsUrl  Absolute URL of `Data/face-frame-models` (no trailing slash).
 * @property {boolean} creatures Whether the OWLv2 creature pass may run (it still needs WebGPU).
 */

/**
 * Builds a framer for `config`. `pause` (optional) is awaited before and after every model
 * run and before each session is created, so a main-thread caller can yield to rendering.
 * @param {FramerConfig} config
 * @param {{pause?: () => Promise<void>}} [hooks]
 */
export async function createFramer(config, { pause } = {}) {
  const wasmPaths = await resolveWasmPaths(`${config.modelsUrl}/ort/`);
  const adapter = await gpuAdapter();
  const sources = [lib.localSource(config.modelsUrl), lib.remoteSource];
  // Probing for an adapter (not just `navigator.gpu`) keeps a GPU-less browser from
  // failing a WebGPU session per model before falling back to WebAssembly.
  const devices = adapter ? ["webgpu", "wasm"] : ["wasm"];
  let ort;
  const runtime = () => (ort ??= loadOrt(wasmPaths, adapter, pause));
  const heads = lib.createWebFramer({
    sources,
    wasmPaths,
    devices,
    loadOrt: runtime,
    // Creatures need OWLv2, which is only practical on WebGPU; the library keeps it off otherwise.
    ...(config.creatures && adapter ? {} : { tier2: false })
  });
  let eyes;
  let eyesFailed = false;
  const eyeDetector = () => (eyes ??= (async () => {
    const rt = await runtime();
    const models = [];
    for (const spec of EYE_MODELS) {
      const session = await createSession(rt, await lib.fetchModel(spec.file, sources), devices);
      models.push({ id: spec.id, session, threshold: spec.threshold });
    }
    return new lib.Tier1Detector(rt, models);
  })());
  return {
    detect: px => heads.detect(px),
    /**
     * The subject's eye line for the head box `head` (image pixels): `{x, y, pair}`, null
     * when the pass found none, or undefined when the eye detector cannot load (offline
     * without its file) or its inference throws on this image, which leaves the entry to be tried again in a later session.
     */
    async findEyes(px, head) {
      let detector;
      try {
        detector = await eyeDetector();
      } catch (error) {
        if (!eyesFailed) console.warn("GLUniverse | face framing: eye detector unavailable; eyes fall back to the head box", error);
        eyesFailed = true;
        return undefined;
      }
      const win = eyeWindow(head, px.width, px.height);
      let found;
      try {
        found = await detector.runAll(lib.cropPixels(px, win.x, win.y, win.width, win.height));
      } catch (error) {
        // One image's inference failing must not lose the head the head pass already found:
        // keep the entry without `ep`, so a later session tries the eyes again.
        console.warn("GLUniverse | face framing: eye pass failed on one image; keeping its head", error);
        return undefined;
      }
      const detections = found.map(d => ({ score: d.score, box: { ...d.box, x: d.box.x + win.x, y: d.box.y + win.y } }));
      return pickEyes(detections, head);
    }
  };
}

/**
 * Fetches, decodes and analyses one image. Resolves with a FaceEntry (without its mode).
 * `prior`: a cached "s" entry for this image from before the current eye pass; when the art
 * still has its size, its head is kept and only the eye pass runs.
 */
export async function analyseUrl(framer, url, { pause, prior } = {}) {
  const px = await loadPixels(url);
  await pause?.();
  const entry = reusableHead(prior, px) ?? compactResult(await framer.detect(px));
  if (entry.k !== "s") return entry;
  const eye = await framer.findEyes(px, headBox(entry));
  return eye === undefined ? entry : withEyes(entry, eye);
}

/** The head-pass fields of `prior` when they still describe `px`, else null. */
function reusableHead(prior, px) {
  if (prior?.k !== "s" || prior.w !== px.width || prior.h !== px.height || !Array.isArray(prior.b)) return null;
  const { k, w, h, a, t, b, tier } = prior;
  return { k, w, h, ...(a ? { a } : {}), ...(t ? { t } : {}), b, ...(tier ? { tier } : {}) };
}

/** As the library's own: the first device that can open the model. */
async function createSession(ort, bytes, devices) {
  let lastError;
  for (const device of devices) {
    try {
      return await ort.InferenceSession.create(new Uint8Array(bytes), { executionProviders: [device] });
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

/** True where this context can decode art off-DOM (always needed in the worker). */
export function canDecodeOffscreen() {
  return typeof OffscreenCanvas === "function" && typeof createImageBitmap === "function";
}

/**
 * The library's decoder (fetch with CORS, `createImageBitmap` without premultiplying or
 * colour conversion, one `getImageData`), with a DOM canvas standing in for OffscreenCanvas
 * on a main thread that lacks it. Both give the same pixels.
 */
async function loadPixels(url) {
  if (canDecodeOffscreen() || typeof document === "undefined") return lib.loadPixels(url);
  const res = await fetch(url, { mode: "cors" }).catch(() => fetch(url, { mode: "cors", cache: "reload" }));
  if (!res.ok) throw new Error(`face-frame: ${url} returned HTTP ${res.status}`);
  const bitmap = await createImageBitmap(await res.blob(), { premultiplyAlpha: "none", colorSpaceConversion: "none" });
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0);
    return { data: ctx.getImageData(0, 0, bitmap.width, bitmap.height).data, width: bitmap.width, height: bitmap.height };
  } finally {
    bitmap.close();
  }
}

/** onnxruntime's WebAssembly from the local models folder when it is there, else the CDN. */
export async function resolveWasmPaths(local) {
  try {
    const res = await fetch(`${local}${ORT_PROBE}`, { method: "HEAD" });
    if (res.ok) return local;
  } catch {
    // Not served locally.
  }
  return `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/`;
}

async function gpuAdapter() {
  try {
    return (await globalThis.navigator?.gpu?.requestAdapter()) ?? null;
  } catch {
    return null;
  }
}

/**
 * Threads need SharedArrayBuffer, i.e. a cross-origin isolated context; Foundry is normally
 * not one. When it is, use half the cores (at most 4), leaving the rest to the page.
 */
function wasmThreads() {
  if (!globalThis.crossOriginIsolated) return 1;
  const cores = globalThis.navigator?.hardwareConcurrency || 2;
  return Math.min(4, Math.max(1, Math.ceil(cores / 2)));
}

async function loadOrt(wasmPaths, adapter, pause) {
  const ort = await import(ORT_MODULE);
  ort.env.wasm.wasmPaths = wasmPaths;
  ort.env.wasm.numThreads = wasmThreads();
  // Already off the main thread in the worker; the main-thread fallback yields instead.
  ort.env.wasm.proxy = false;
  if (adapter) ort.env.webgpu.adapter = adapter;
  return pause ? yieldingOrt(ort, pause) : ort;
}

/**
 * The parts of onnxruntime the library uses (`env`, `Tensor`, `InferenceSession.create`,
 * `session.run/inputNames/outputNames`), with `pause` awaited around each heavy step, so a
 * main-thread detection is several shorter tasks instead of one long one.
 */
function yieldingOrt(ort, pause) {
  return {
    env: ort.env,
    Tensor: ort.Tensor,
    InferenceSession: {
      async create(...args) {
        await pause();
        const session = await ort.InferenceSession.create(...args);
        await pause();
        return {
          get inputNames() { return session.inputNames; },
          get outputNames() { return session.outputNames; },
          release: () => session.release(),
          async run(...runArgs) {
            await pause();
            const out = await session.run(...runArgs);
            await pause();
            return out;
          }
        };
      }
    }
  };
}
