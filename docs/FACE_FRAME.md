# Portrait Face Framing

Portraits across the suite are framed on the character's head instead of a fixed
crop. One shared locator (`scripts/core/face-frame.mjs`) finds the head, then
the eyes inside it. Each feature maps the result to its own frame.

| Where | Shot | How it is applied |
|---|---|---|
| Initiative cards | band across the eyes, brow to nose (resting: headRatio 3.0, eye line at 48%), brow to mouth (active: headRatio 1.55, eye line at 41%) | `cropFor(entry, frame, { eyes: true })`, so the band sits on the detected eyes; `--gluni-portrait-*` x/y/scale, plus `--gluni-portrait-*-mask-x/y` for the boss mask |
| Critical | Horizontal eye strip | The roller sends a snapshot of the saved or cached framing. A detection that finishes later applies to future rolls. |
| Stage comms card | 3:4 bust | `--gp-auto-pos` / `--gp-auto-scale` under the GM's framing transform |
| Stage GM panel thumbnails | 3:4 bust, 28px head | `frameImage()` |
| Stream chat avatar | head | `frameImage()` |
| Stream roll cards | the card's own shot (`CARD_HEAD_FRAME`) | first of three passes, before MediaPipe and smartcrop |

Hand-set framing always wins: the initiative `init.portraitFrame` flag, the comms
scale/offsets (applied on top), and the roll cards' `portraitFocus`. The cards,
the PF2e HUD and the roll cards are framed by hand in one window
([PORTRAIT_FRAMING.md](PORTRAIT_FRAMING.md)).

## Setting

**Portrait Face Framing** (`core.faceFrame`, world): *Off*, *Character heads*
(default) or *Character and creature heads*. Heads use two YOLOv11 detectors, one
for anime and one for realistic art (about 80 MB, downloaded once per browser).
Creatures add OWLv2 (about 310 MB), which only runs on WebGPU; without WebGPU
the creature pass stays off. Every mode with heads also runs the eye pass (two
more models, 57 MB, below).

## Eye pass

A head box says where the head is, not where the eyes are: on tall-haired
anime art the eyes sit anywhere from 0.55 to 0.75 of the box, which is fine for
a bust and useless for a band a third of a head tall. So once the head pass has
chosen the subject's head, the runtime runs two eye detectors on that head
(deepghs `anime_eye_detection` v1.0, YOLOv8 n and s, merged like the two head
detectors because each finds eyes the other misses) and stores the eye line.

- The detectors see only the head box padded by half its larger side
  (`EYE_WINDOW_PAD`), clamped to the image, so it is cheap and every eye found
  belongs to the subject. The extra context matters: on a tight crop the small
  model mistakes a shadowed nose bridge for an eye.
- `pickEyes` (pure, in `face-frame-math.mjs`) takes the best side-by-side pair
  inside the head (both at least 0.3, centres at least ~one eye width and at most
  75% of the head width apart, tilt at most 0.4, similar heights) and stores its
  midpoint. With no pair, one eye alone is used, its centre for both x and y,
  only when it is the only eye found and scores at least 0.6: that is a profile,
  an eye patch, or hair over the other eye. Anything else stores no eye: a wrong
  eye point is worse than the head-box guess.
- Entries gain `e: [x, y]` (the eye point, as fractions of the image) when the
  pass was sure, and `ep` (the eye pass version, `EYE_PASS_VERSION`) whenever it
  ran on a head, found or not.
- `cropFor(entry, frame)` is unchanged: the head box and the preset's
  `eyeInHead` (0.55). `cropFor(entry, frame, { eyes: true })` places the crop on
  `e` instead (centred on it, the eye line at the frame's `eyeLine`), still
  scaled by the head box, and falls back to the head box when `e` is absent.
  Only the initiative rail opts in; Stage, the stream cards and Combat Intro
  keep head framing.
- Cost per image, after the models load: about 50 ms on WebGPU, 0.5 to 0.8 s on
  single-threaded WASM, in the worker (measured on eleven stand-in portraits,
  RTX 4090 and the same machine with the GPU off). Measured against hand-marked
  eyes, a stored eye line was within 2% of the head height on seven of the eight
  portraits that got one (5.5% on a single eye beside an eye patch), against 3.5
  to 13.5% for the 0.55 guess.
- What gets no `e`: eyes hidden under hair, art with no eyes in the head box
  (a fish in a diving helmet), creatures whose eyes the anime model does not
  read, and every "f"/"n" entry. Callers must expect it to be absent.

## Caching and who runs the models

- Results are keyed by image path. A GM client writes its results to the hidden
  world setting `core.faceFrameCache` (batched, capped at 800 images), so every
  client reuses them.
- A player's client that needs an image sends `request` to the active GM over
  the suite socket. The GM answers every request with `result` (its entry, or
  null if its analysis failed) and makes sure the world cache has it. The player
  analyses locally only when no GM is online, the GM failed, or no answer comes
  within 45 s.
- The GM only analyses art that an actor, prototype token or placed token in the
  world uses: socket senders are not attested, so a player must not be able to
  make the GM's browser fetch arbitrary URLs. A forged `result` can at worst
  misframe a portrait on the client that asked, for one session.
- GM writes are batched: a result after a quiet spell is written at once, then
  later results wait for 3 s of quiet (12 s at most).
- Each browser also keeps its own results in `localStorage`, written after 2 s
  of quiet (10 s at most) and flushed when the page is hidden. Failures
  (network, CORS, models) are kept for the session only.
- Entries record the mode they were found in. After switching to creatures,
  art where the head pass found nothing is analysed again.
- A head entry without `ep` (cached before the eye pass), or with an older
  version, is not current: the next request re-analyses it once, exactly like
  the creature case (the GM does it for players, through the same socket
  messages). Only the eye pass runs: the cached head box is handed to the
  runtime (`prior`), so the head models are not even loaded, and the upgraded
  entry replaces the old one in the world cache and in `localStorage`. Until
  then `peek` returns undefined, so those portraits show their default framing
  for the few seconds the upgrade takes.
- If the eye models cannot load (offline without them), the head entry comes
  back without `ep`. It is served for the rest of the session on the client
  that analysed it and on players the GM answered, never written to the world
  cache, and analysed again in the next session.
- Turning the setting off drops queued work without caching anything.
- Art replaced under the same path keeps its old framing until
  `faceLocator.forget(src)`; the roll cards' **Detect** button does this. On a
  player it hides the world entry locally and asks the GM to analyse again.
- The roll cards give the locator 2.5 s, then frame with MediaPipe/smartcrop; a
  head that arrives later replaces that framing on the cards showing it.

## Threading

Fetching, decoding and inference run in a module worker
(`scripts/core/face-frame-worker.mjs`), so a burst of new portraits at combat
start does not block the canvas. The worker and the main thread share
`scripts/core/face-frame-runtime.mjs`, which resolves onnxruntime's paths from
`import.meta.url` and builds the result entry, so both paths return identical
entries. If a worker or `OffscreenCanvas` is unavailable, the locator falls back
to the main thread for the session, running in idle time and yielding between
stages; a single WASM model run still blocks there. The worker must never be
listed in `module.json`'s `esmodules`, or Foundry runs it on the main thread.

## Offline worlds

The locator loads models and onnxruntime's WebAssembly from
`Data/face-frame-models/` first, then from Hugging Face and jsDelivr. To run
offline, run `pnpm models` in the face-frame repo and copy its `models/` folder
there (it includes `ort/`), plus the two eye models, which that script does not
fetch: `anime_eye_detection/eye_detect_v1.0_n/model.onnx` and
`anime_eye_detection/eye_detect_v1.0_s/model.onnx` from
`huggingface.co/deepghs/anime_eye_detection` (see
`scripts/vendor/face-frame/README.md`). The roll cards still have MediaPipe, which is
bundled, when the locator cannot load.

## Geometry

`scripts/core/face-frame-math.mjs` is pure and covered by
`tests/face-frame-math.test.mjs`; the GM/player protocol is covered by
`tests/face-frame-locator.test.mjs`. `cropFor` asks the library for a crop that
never leaves the image (with `{ eyes: true }`, through `computeCrop`'s
`override` on the eye point); `coverPlacement` solves for the `object-position` /
`transform-origin` and `scale()` that show that crop in a cover-fitted element
(only the box's aspect matters). `frameImage` uses `object-view-box` so the
image's parent need not clip, and falls back to `object-position` alone in
browsers without it.
