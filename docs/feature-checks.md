# GLUniverse Suite architecture and feature checks

Search for the feature name or its path to find the checks that apply.

## What this is

**GLUniverse Suite** (`gluniverse-foundry-modules`) is a single Foundry VTT package
(v13+, verified v14) that bundles ~17 former standalone GLUniverse modules as
individually toggleable **features**. [Ink and Signal](../DESIGN.md) is the
design system for new UI. There is no build step or bundler. The repo *is* the installed
module. Foundry loads `scripts/main.mjs` (native ES modules) and the CSS/lang
files listed in `module.json` directly.

## Architecture

One installed package, a small core framework, and one self-registering adapter
per feature.

```
scripts/
  main.mjs                  Entry point: init → ready lifecycle (see below)
  core/
    const.mjs               SUITE_ID, SOCKET, path helpers, log/warn/err
    registry.mjs            Suite.register / enable resolution / system+dep gating
    settings.mjs            Core settings registration
    catalog.mjs             Hides suite settings from Foundry's native sheet
    suite-config-app.mjs    The "Control Center" — single grouped settings UI
    socket.mjs              One multiplexed socket channel (payloads feature-tagged)
    migration.mjs           One-time import from the old standalone modules
    legacy-variants.mjs     Once, on the active GM: puts back the printed numbers
                            Trueworld and Level Ground (removed) had rewritten
    theme.mjs               JS side of the design system: palette mirror, colour
                            maths, motion tiers, retheme hook (canvas/PIXI only)
    util.mjs                Shared pure helpers (clamp/toInt/hex6/escapeHTML/…)
    budget.mjs              The one frame clock; every SHED_ORDER binds here
    gl-surfaces.mjs         Pause/release lifecycle for suite WebGL contexts
    face-frame.mjs          Shared head locator for portrait framing (docs/FACE_FRAME.md)
    face-frame-math.mjs     Its pure crop/placement geometry
    dice-wait.mjs           When a message's Dice So Nice dice have landed
    quick-palette.mjs       Ctrl+K GM search; features add results with
                            registerQuickProvider() from their onInit
    rail-decor.mjs          A feature hands the initiative rail a card's size,
                            classes and strip (Solo Monsters); the rail never
                            imports the feature
    sheet-tools.mjs         One "GLUniverse" title-bar menu on AppV1 sheets: a
                            feature's header button is marked with sheetTool()
                            and filed there, never left in the title bar
  features/
    index.mjs               Imports every adapter (import order = UI order)
    <featureId>/index.mjs   Adapter: Suite.register({...}) + the ported code
styles/
  gl-fonts.css              The ONLY @font-face declarations in the suite
  gl-tokens.css             CANONICAL design system: tokens + utilities
  gl-motion.css             CANONICAL keyframe pool + .gl-anim-* utilities
  <featureId>.css           Per-feature styles (may be several per feature)
lang/
  en.json + <featureId>.en.json   Merged by Foundry; keep namespaces distinct
templates/<featureId>/      Handlebars templates
assets/fonts/               Bundled typefaces (Oxanium, JetBrains Mono,
                            Google Sans Code — the 3D dice numerals)
assets/<featureId>/         Images, sounds
docs/DESIGN_SYSTEM.md       The token pool, the theme contract, retheming
docs/FEATURE_CONTRACT.md    Binding contract for porting/adding a feature
docs/PORTING_GUIDE.md       How a standalone module was migrated in
```

The three `gl-*.css` files load first, in that order, so every feature sheet can
assume the tokens exist.

### Lifecycle (`scripts/main.mjs`)

- **init** → `registerCoreSettings()`, then `Suite.registerAllSettings()` (every
  feature registers ALL its settings/menus unconditionally so toggles exist even
  when disabled), then `buildCatalog()`, then `onInit` for enabled+available
  features.
- **ready** → wire the shared socket, run one-time migrations, then `onReady` for
  enabled+available features, then expose `game.modules.get(SUITE_ID).api`.

### Why everything is namespaced onto one id

Foundry only lets a package register settings/flags/sockets under *its own* id.
So every former per-module namespace collapses onto `SUITE_ID`, and isolation is
achieved by **key-prefixing** (settings + flags) and **payload-tagging**
(sockets). Per-feature prefixes: `ct.`, `init.`, `ff.`, `dd.`, `stage.`, `lg.`,
etc. (full matrix in `docs/FEATURE_CONTRACT.md`).

## Conventions (read before editing)

- **Adding/porting a feature** → follow `docs/FEATURE_CONTRACT.md` exactly. The
  adapter must NOT register Hooks or open UI at import time; only inside
  `onInit`/`onReady` so disabled features stay inert.
- **Localization** — all UI strings go through `game.i18n.localize/format`. Keep
  each module's existing key namespace (`GLCT.*`, `GLS.*`, `GLLG.*`, `GLSBI.*`,
  `GLUNI.*`, etc.) — they don't collide. **Watch dynamic keys**: code
  that builds a key at runtime (e.g. `` `GLCT.weather.arch.${a}` ``) breaks
  silently when a value's key is missing. When you add to an enum/archetype set,
  add the matching lang keys. Do NOT localize stored data values or
  parse/format vocabulary (e.g. statsblock parsing tokens).
- **CSS** — [Ink and Signal](../DESIGN.md) is the default for new work
  ([ADR 0012](adr/0012-ink-and-signal-core.md)). Check the feature's
  [decisions](adr/) for local exceptions, especially [Aegis](adr/0001-scoped-skins.md).
  Follow [the implementation guide](DESIGN_SYSTEM.md) for scope and scale.
  Core owns tokens in `styles/gl-tokens.css` and keyframes in `styles/gl-motion.css`.
  - Never redeclare a foundation token outside `gl-tokens.css`. Custom
    properties are global — a feature setting `--gl-cut` on `:root` repaints
    every feature loaded after it. Give feature-local values a feature prefix.
  - Alias `--gl-is-*` under the feature's own prefix and roots. Only legacy
    Etched Glass surfaces route contextual colour through `--gl-accent`.
  - Veils come from a tint channel (`rgb(var(--gl-tint-light) / 0.06)`) or a
    semantic token — never a raw `rgba(255,255,255,…)`.
  - No raw durations or easings; no `@font-face`; no network `@import`.
  - `@keyframes` names are GLOBAL. Reuse the pool, or prefix your own —
    a bare `gl-` name silently overrides another feature's animation.
  - Keep each feature's existing unique class prefix.
- **Motion** — follow [the motion guide](MOTION.md). Use the in-app tier via
  `core/theme.mjs` independently of OS settings. Check the settled state at
  zero motion as well as the default animation.
- **Colour in JS** — PIXI/WebGL/canvas can't read CSS variables, so
  `scripts/core/theme.mjs` holds the palette mirror plus colour maths
  (`hexToRgbFloat`, `mix`, `withAlpha`, `cssVar`). Import from it; never
  hardcode a suite colour in JS. Keep the mirror in sync with `gl-tokens.css`.
- **Shared helpers** — reach for `scripts/core/util.mjs` before re-declaring
  clamp/integer-coercion/hex-validation/HTML-escape. Keep that module
  dependency-free and side-effect-free.
- **Sockets** — never call `game.socket` directly; use `emitSocket`/`onSocket`
  from `core/socket.mjs`.

## Validation

Validate source and manifests with Node before committing.

```bash
find scripts -name '*.mjs' -o -name '*.js' | xargs -I{} node --check {}
```

```bash
node -e "const fs=require('fs');for(const f of ['module.json',...fs.readdirSync('lang').map(x=>'lang/'+x)])JSON.parse(fs.readFileSync(f,'utf8'));console.log('JSON OK')"
```

Every path listed in `module.json` must still resolve:

```bash
node -e "const fs=require('fs'),m=require('./module.json');let n=0;for(const p of [...m.styles,...m.esmodules,...m.languages.map(l=>l.path)])if(!fs.existsSync(p)){console.log('MISSING '+p);n++}console.log(n?n+' missing':'all paths OK')"
```

When touching localization, also sanity-check that referenced keys resolve —
especially keys built dynamically at runtime.

**When touching the stat block parser** (`features/statsblock-import/`), re-check
the two Load Sample payloads (the format's only in-app documentation) plus the
description-rendering round trip, all of which `--samples` covers:

```bash
node tools/parse-check.mjs --samples
```

Zero errors required. The same tool checks a file directly
(`node tools/parse-check.mjs foo.md`). See `docs/STATBLOCK_FORMAT.md` for the
export/import symmetry rules and the `ult.*` cross-feature flag contract.

**When touching Stage** (`features/stage/`, `styles/stage*.css`,
`templates/stage/`), re-run its check. Almost everything there fails silently:
a uniform declared and never written holds the driver's initial value; a frame
field the renderer reads and the director never writes draws every figure at 0;
a shed name missing from `SHED_ORDER` never degrades; a pure module that reads
the world breaks the preview, which then flatters a copy nobody ships:

```bash
node tools/stage-check.mjs
node --test tests/stage-direction.test.mjs
```

Zero problems required. Four things are worth knowing before you change it.

**`store.mjs` is the only reader and writer.** Every value comes back through a
normalizer, and the scene light (`stage.light` flag) is a forced replacement —
a plain nested update merges, so a dial the GM cleared survives. Theatre writes
it through the api in the same update as `th.state`, with the relight timing in
the update options (`TWEEN_OPTION`); the api keeps the old grade names
(`gradeUpdateData`, `gradeFromSrc`, `readSceneGrade`) because that is what
`theatre/stage-bridge.mjs` calls.

**Neutral is exact.** `mood: off` and `strength: 0` resolve to `identityRig()`,
and the check holds them to it. Tints are hue only (`tintOf` renormalises to unit
luminance), so a tint never changes how bright a character is.

**Hairlines are screen pixels.** The outline is dilated by `uStrokePx` (device
px) and the rims step in px, never in art units: an art-sized stroke is a slab on
a close-up and vanishes on a small figure. Every art read is `textureLod` at a
level chosen from the art's size on screen.

**The cast must be pixel-readable** (same origin, or CORS headers). A tainted
image is left off the lit stage with one warning, never drawn unlit over a lit
room.

The check cannot compile GLSL, and a program that fails to compile leaves the
host on the lite renderer with only a console warning. After touching
`render/shaders.mjs`, serve the preview and look at it:

```bash
node tools/stage-preview.mjs --assets=<dir of portraits and backdrops> && node tools/preview-server.mjs
```

(`/.preview/stage.html`; `view=1..5` are the shader's debug views.) See
`docs/STAGE.md` for the light dials, the frame's passes and the choreography.

The Director has no template: `apps/director-view.mjs` is pure and returns its
markup as a string, which `node tools/director-preview.mjs` draws over the
shipped sheet (`/.preview/director.html?tab=…`). Every `data-action` it draws
needs a handler in `director-app.mjs`, and `stage-check` pins that. Its console
skin is shared with Theatre's apps (docs/adr/0008-stage-theatre-console.md).

**When touching calendar events** (`features/clocks-tracker/calendar/events.js`,
`apps/events-editor.js`, `apps/calendar-view.js`), re-run the identity check.
Every GM control on an event resolves its row by the event's `id`, so an event
with a missing, blank or duplicated id renders perfectly and then ignores edit,
delete, pin and visibility alike — silently. Read events through
`readEvents()`/`findEvent()` and write them through `writeEvents()`; never reach
for the `ct.events` setting directly from a UI:

```bash
node tools/calendar-events-check.mjs
```

Zero failures required. Minted ids must stay **deterministic** — the id a row
renders with has to be the id its click resolves, including on a client that
never wrote the repair back.

**This folder ships two independently switchable features, and everything about
that seam fails silently.** `clocks-tracker` is the time engine — a campaign that
tracks no in-game time turns it off in the Control Center and the calendar, the
time HUD and the weather walk go with it. `clocks-trackers` (Resource
Trackers) does **not** go with it: the dock, its store and the PF2e sheet tab
import nothing from the calendar, the time HUD or TimeEngine, so a table that
wants GM clocks, points and pools without an in-game clock runs it alone.

Four things hold that split up, none of which reports anything when it breaks.
The registry runs a feature's **own** lifecycle and nothing else, so Resource
Trackers carries its own `onInit`/`onReady` — a sub-feature wired from its
parent's resolves on, shows a live toggle and never initialises. The engine gate
in `Features.on` must **exempt promoted nodes** (`!(top in PROMOTED)`), or the
dock goes dark in a trackers-only world while the Control Center still shows the
feature switched on. Weather must **keep** `requiresFeature`: a weather walk is
stepped by the engine's `updateWorldTime` hook and drawn inside the time HUD, so
ungating it leaves it enabled with nothing walking. And the scene-control group, the chat tagging and the
keybindings are **shared**, so `wireShared()` in `module.js` latches them to one
pass however many halves are enabled and in whichever order —
`game.keybindings.register` throws on a duplicate key, which would abort the
second half's init.

Inside that shared hook, every branch asks `Features.on(...)` and never a store's
own `enabled` getter. `WeatherStore.enabled` reads `ct.weatherEnabled`
directly, which a GM who switched the engine off never touched — so in a
trackers-only world they still say yes and put a weather button on the scene
controls for a feature that is not running, opening a Hex Flower nothing is
stepping.

`sub-features.mjs` must stay importable under plain Node — the check tools load
it to drive the registry, and `module.js` reaches `foundry.applications.api` at
module scope through the HUDs. That is why Resource Trackers' lifecycle is
**injected** by the adapter (`registerSubFeatures({ onTrackersInit,
onTrackersReady })`) rather than imported there; the same trap is documented for
`pf2e-variant-rules` below.

Restoring `core: true` on the adapter is
not an error: the Control Center just draws a "Core" tag where the checkbox was,
and the feature is undisableable again with nothing said. And `registerSettings()`
runs disabled or not, with side-effecting onChange handlers behind several of
those keys — the engine's internal `timeHud` node is a `ct.moduleConfig` key
rather than one of the promoted sub-features, so nothing but the gate in
`Features.on` (`features.js`) resolves it through the registry. Without it, a GM
opening Module Configuration in a world that turned the engine off flips
`timeHud`, `applyModuleConfig()` opens a time HUD, and that HUD has no calendar
installed behind it and no runtime hooks feeding it. The gate fails **open** on
an unregistered roster (a check tool importing these modules directly), and
`Features.self()` is deliberately *not* gated, because that is what the Module
Configuration editor draws its rows from:

```bash
node tools/clocks-tracker-toggle-check.mjs
```

Zero failures required. It drives the real registry and the real bridge rather
than reading them, and also pins that switching off writes no `ct.*` data — a
world that turns the engine back on finds its calendar, trackers and weather
exactly as they were. Its second half executes `module.js` itself in a `vm` with
the imports stripped and the collaborators injected (the technique
`tools/clocks-pacer-motion-check.mjs` uses on this same feature), because none
of the wiring above can be proved by reading the file: it drives a trackers-only
world, then both halves in **both orders**, and asks what was actually wired.

Resource Trackers' own internals have a check of their own:

```bash
node tools/resource-trackers-check.mjs
```

Zero problems required. Read and write trackers only through `TrackerStore` /
`ActorTrackerStore`: reads repair missing or duplicate ids deterministically
(every row control resolves by id), and writes are queued so two quick clicks
are two steps. A pool result is persisted by the GM only when its faces fit the
pool as it stands (`verifyPoolResult`), never from the count a message carries.
Delving mode is gone (ADR 0017); its resources become pools once, in
`trackers/delve-conversion.js`, from Resource Trackers' own `onReady` on the
active GM's client. It writes through `TrackerStore`, sets
`ct.trackersDelveConverted` so it never runs twice, and writes nothing at all
(not even the marker) in a world with no delve resources; `ct.delving` stays
registered, with no default, only so it can be read.
The model, view and renderer are pure, which is what
`node tools/trackers-preview.mjs` drives. The skin is
`styles/clocks-tracker-trackers.css`, independent of the time HUD's sheet. See
`docs/RESOURCE_TRACKERS.md`.

**When touching the day** (`features/clocks-tracker/time-math.js`, `WATCHES` in
`const.js`, `watch-migration.js`, the HUD's Watch cells and dial), re-run its
check. The day is six Watches of four hours, two of each Light, Dawn 04–08
through Midnight 00–04 (docs/adr/0027-watches-paired-by-light.md), and a boundary an
hour off still names a Watch, just the wrong one:

```bash
node tools/time-watches-check.mjs
```

Zero problems required. It also pins that the one-time move from the old four
shifts runs once, by the active GM only, and never touches `worldTime`.

**When touching the Tension Clock** (`features/clocks-tracker/tension/`,
`apps/hud.js`, `apps/tension-tables.js`, `templates/clocks-tracker/hud.hbs`,
`styles/clocks-tracker-{hud,tension}.css`, `assets/tension-clock/`,
`scripts/vendor/rapier/`), re-run its checks, plus `time-watches-check`,
`clocks-tracker-toggle-check` and `budget-check`:

```bash
node tools/tension-clock-check.mjs
node tools/tension-dice-check.mjs
```

Zero problems required. The first drives the rules, the dial, the sound player
and the dice's bridge to the HUD; the second drives the 3D dice themselves
(`tension/dice/`: the tracks, Rapier's pre-run under Node, the faces, the shed
ladder, the vendored engine). The clocks are the Hour Clock and the Day Clock
(stored as `hourly` and `daily`). Four things fail silently there. **The rules are
`model.mjs`**, pure and handed a die (`draw`): Risky on an empty clock keeps
nothing, and both clocks are read from the time (docs/adr/0025). `advance` takes
any change of the time, either way, and only seats dice or takes them off; a
rewind must take off exactly what the advance seated at every step size, and
Take back is only `game.time.advance(-rewind)`. **A Full Clock waits**
(docs/adr/0024): the sixth die throws nothing, `clearing` is the GM's press
(`risky` on a Full Clock is that Clearing), and a Full Day Clock is
`daily.fullAt`. `advance` must never throw a Clearing: another module moving
the time would then roll for the table. **Only the
active GM writes**: `tension.state` through `store.mjs`, every throw from a
Foundry `Roll` on that client, other GMs sending an intent; a socket batch is
honoured only on `meta.attested` from a GM. **Who sees the truth is
`seesTruth()`**, never `isGM`: the stream login holds GM rights and is watched
by the players, so it gets no minutes, no odds, no *Roll the Clearing*, no
Hostility switch, no secret-roll eye (`gmSwitches()`) and, under the secret
roll, no faces (the state stores none then; the GMs who saw them keep them, matched
by the roll id in `state.secret` through `M.keptFacesFor`, and a GM missing them asks
another on the socket). The secret roll is read once, where
a roll is committed, and travels with it to its Severity: the eye decides the
next roll only. **The seams are one constant and one slot**:
every beat fires a `TENSION_HOOKS` hook and plays through `playBeat`, which
prefers a registered renderer (#205's dice) over the HUD's 2D fallback; a beat
that bypasses either is missing from the sound and the dice.

**The chat cards are `tension/chat-card.mjs`** (pure), and each takes over its
whole entry (`gltn-msg`, tagged in `module.js`). Foundry's server strips SVG
from a message's content, so a stored die is an empty span named for its face
and `hydrateCard` draws it on render; an SVG written into the content arrives as
an empty dice row with nothing reported. The stream login never authors a
whisper: it hands the GM's lines to a GM who sees the truth.

**A Complication's Severity is a roll of its own**: 2d6 on the region's
Hostility (`M.severityFor`, Angry's Basic Adventure Complication Table), thrown
small at the HUD as a `severity` beat after the dice that brought it rest: two
dice on the hub, no band or veil, the answer in the small call-out for 45 s,
landing on `severitySound` (`safe` or `one`). `tension.severityRoll` says who throws it (auto, gm, player); a
hand-rolled one waits in `state.pending` and the overlay's prompt is the press.
Three things fail silently. The 2d6 is still a `Roll` on the active GM's
client: a player's press is the one non-GM message the socket honours, and only
from the server-attested player in `pending.roller`. A Severity roll is
recomputed from its two faces wherever it is read (`normalizeSeverityRoll`), so
a payload cannot claim a band its dice did not make. And under the secret roll
the `severity` event is filtered out of the sealed batch and thrown at once: a
prompt or a reveal on a player's screen would tell them a Complication came.
Severe is stored as `major` (the key world settings already hold).

**The heat is light** (docs/adr/0023-tension-heat-light.md): a seated die lights
its stretch through `tension/heat.mjs`'s shader, drawn by `tension/heat-host.mjs` on the
weather's shared WebGL2 context (`SharedFx`, never a context of its own) into a canvas the dial
seats in a `<foreignObject>` over its ground and under everything structural
(`dialSvg` `heat: "gl"`); without WebGL the dial draws the same plate still (`heat: "svg"`).
It is a black body (`HEAT_RAMP`, the rung's typed `--gltn-heat*` colours; from three dice the
body is `--gltn-tone`), calm at rest and loud only through the stir (`HEAT_STIR`, one value a
stretch: the plate a pour runs on, every plate at five dice and full). The Day Clock face's lit lip
and edge arcs are SVG strokes on the plate's own gradient, in both heat modes. The frame budget
reads a steady 30 fps as a slow client and sheds the flow, so a stepped capture must hold the
ladder open or it records a still plate.
Three things fail silently: a uniform the host never writes (a black plate, or one that never
pours), a stretch the dial leaves clear with no layer under it (a hole), and a rate on `uPhase`
that is not a whole number of turns. `tension-clock-check` pins all three; it cannot compile
GLSL, so look at `/.preview/time.html` after touching the shader.

**The 3D dice meet the HUD in one file**, `tension/dice-host.mjs`, and four
more things fail silently at that seam. **A die counts at CONTACT**, not when
its beat starts: the bridge holds the dial at its old count
(`viewWithSeated`) until the dice say it landed, and a state drawn as it stands
goes through `sync()` → `setSeated`, never a move, or a reload replays and
sounds. **A sealed roll hands the dice no faces** (0: the die wears the seal, frosted with no mark on any side, never a face), and the
verdict's text and sound come from the controller's payload, never from the
faces the dice were given; a `one` played from the dice's own result tells a
player what the secret roll hid. **Nothing fixed lives inside the HUD's
element**, which is transformed: the band, the dice and the call-outs are page
layers stacked by `TN_LAYERS`. **Sounds are local**: `sound.mjs` plays on this
client from the beats it draws, at this client's `tension.volume`, and a
flushed move is silent. The dice and three.js load with a dynamic `import()`
only while the clock runs, and the bridge settles the frame budget once after
that load (a 60 Hz client cannot recover from it by itself). The faces are
`dice/faces.mjs`; the 2D die wears the same marks (`faceGlyph`), so the 1 is
the hazard plate with or without WebGL.

To see it:
`node tools/time-tracker-preview.mjs && node tools/preview-server.mjs`, then
`/.preview/time.html?face=hourly&n=3&play=risky&delay=2500` (the shipped HUD
with the 3D dice on it; `n=6` for a Full Clock, `play=sixth|clearing|severity`,
`scenehost=`, `stream=1`, `nogl=1` for the 2D dice, `lose=4000` to lose the
context, sounds listed in `window.__sounds`). The dice alone, on a stand-in
HUD: `node tools/tension-dice-preview.mjs`, then `/.preview/tension-dice.html`.
Neither check can compile GLSL, so look at one of them after touching
`dice/block.mjs`, `dice/look.mjs` or `dice/faces.mjs`. Check `?n=6&vals=152346`
at rest, then add `&act=risky&faces=152346&seek=1.45&hold=3500` for the lit plate.
With `?n=6&vals=000000`, every face should show only the seal. See `docs/TENSION_CLOCK.md`.

**When touching the time HUD's weather effects**
(`features/clocks-tracker/weather/effects.js`, `weather/fx/`,
`styles/clocks-tracker-{hud,weather}.css`), re-run its check:

```bash
node tools/weather-fx-check.mjs
```

Zero problems required. The weather check covers legacy hexes, sanitized
overlay stacks, localized dynamic keys, per-layer timing, in-place preview
edits and ambient pause/resume. Check the editor with a three-overlay preset,
then mute the base and reorder layers. Confirm the composition survives a
climate export and import. Every surface (the bar's weather layer, the weather
window's hero, the editors' previews) draws through **one** WebGL2 context on a
detached canvas (`fx/renderer.mjs`) and copies its corner onto its own 2D canvas
in the same task, so four strips never cost four of the browser's contexts. Each archetype maps to a look in `fx/looks.mjs`, and a few kinds draw a
richer look of their own only while the hex still uses that kind's archetype.
Four things fail silently: an archetype with no entry draws "clear"; a uniform a
look declares and the renderer never writes holds the driver's value; a rate on
`uPhase` that is not `turns(k)` steps once every 64 s loop; and a CSS
`background` on `.bar-wx` paints one tinted pane over every look.
`fx/` stays pure (no `game`, no `core/`), which is what the gallery drives:
`node tools/weather-fx-preview.mjs && node tools/preview-server.mjs`, then
`/.preview/weather.html` (`?seek=12` for stills, `?impl=old` beside `--old`). The
whole HUD runs in `/.preview/time.html` (`tools/time-tracker-preview.mjs`;
`wx`, `arch`, `recipe`, `h`, `watchview`, `collapsed`, `gm`, `seek`). The check cannot compile GLSL: a look
that fails warns once and draws nothing, so look at the gallery after touching
any shader module in `fx/`. See `docs/TIME_TRACKER.md`.

**When touching Stream Pacer** (`features/stream-pacer/`, `styles/stream-pacer.css`,
`templates/stream-pacer/`, `assets/stream-pacer/`), re-run its check. Two of its
failures happen on somebody else's screen: a safety signal that reaches the
capture login is on the recording, and a call that never reaches a player who is
away from the tab is the exact problem the feature exists for.

```bash
node tools/stream-pacer-check.mjs
```

Zero problems required. Four things are worth knowing before you change it.

**The whole safety tool is one object.** `SafetyDesk` is constructed only inside
`if (!isSafetySurfaceExempt)` in `onReady`; without it the snapshot says
`safety: { show: false }`, and the model draws no safety lane, check-in, lamp,
row light, cue or red frame from that. Lights are never stored: they ride the
socket with `recipients` read live (`safeGMs()`, `isSafetyExempt`), and a GM files
one under `meta.attested` only. The check drives every fixture with the desk off.

**State lives where every client converges.** A player's hand, hold, seen and
answer are one undotted User flag (`flags[SUITE_ID].spPacer`), always written
whole; the GM's call, the mood and the spotlight marks are world settings.
Presence, nudges, lights and check-ins are the socket's. So a reload or a late
join draws the truth, and `arrivals()` keeps it quiet when the item is older than
`TIMING.lateQuiet`. The table resets only on `updateScene` with
`changes.active === true`, by `game.users.activeGM`. Hands and holds count only
players who are online.

**The model and the renderer are pure.** `model.js`, `render.js` and `const.js`
reach no world and no DOM; text leaves the model as `{ k, d }` refs so the check
can resolve every key, including the runtime-built families (`Band.Call.*`,
`Band.SafetyLight.*`, `State.*`, `Light.*`, `Status.*`, `Notify.*`). `band.js`,
`hud.js` and `peril-field.js` (the Dire Peril splash's WebGL backdrop, a
`Surfaces` context shed through `SHED_ORDER`) touch the DOM and no `game`. The
splash's beats are CSS keyframes sharing one length, `--sp-peril-stage`, which
`playPerilSplash` writes from `TIMING.perilStage` and unmounts at; a beat timed
on anything else drifts from the unmount. That is what the preview drives:
`node tools/pacer-preview.mjs && node tools/preview-server.mjs`, then
`/.preview/pacer.html?scene=gm|ready|player|checkin|peril|calm`.

**The band is keyed.** A lane that keeps its key keeps its element, so its
arrival never replays; a changed `stamp` flares it; a missing key plays its exit.
A fresh lane must be inserted even when its slot is last (`nextElementSibling`
is null for an element that is not in the list yet), which
`clocks-pacer-browser-check` pins. The skin is scoped to the feature's roots
(docs/adr/0003-stream-pacer-skin.md). See `docs/STREAM_PACER.md`.

**When touching Timer** (`features/timer/`, `styles/timer.css`,
`templates/timer/`), re-run its check:

```bash
node tools/timer-check.mjs
node tools/critical-timer-motion-check.mjs
```

Zero problems required. What to draw is `view.mjs` (pure: digits, tier, the one
tone, the tag, the drain, the markup); `hud.mjs` reads the world and the clock.
The skin is Ink and Signal under `--gltimer-*` on its own roots, and speaks
Stream Pacer's countdown language: a knock a second in the last ten, a hit at
zero, time up as a solid slab. Three things fail silently. The loop wakes only
when the digits can change (once a second above a minute, every
`FINE_TICK_MS` below, never while held), so a local pause has to wake it
(`TimerHUD.wake()` on `pauseGame`). The drain is one fixed keyframe entered by a
negative delay; a keyframe that reads a `var()` drains on the main thread every
frame. The face is `contain: strict` with its own size, so a digit lays out only
itself. To see it: `node tools/timer-preview.mjs && node tools/preview-server.mjs`,
then `/.preview/timer.html` (`scene=sheet|calm|urgent|critical|paused|expired|gm|panel|moments`,
`freeze=1` for stills). The browser half is `tools/timer-browser-check.mjs` in
the motion workshop.

**When touching Reflavor** (`features/statsblock-import/reflavor*.js`,
`styles/statsblock-import-reflavor.css`), re-run its consistency check. The payload
*teaches* the importer's grammar section by section, so a field renamed in
`importer.js` and not there trains the model on a field the parser no longer
accepts — which breaks every reflavour at once and reads to the GM as the model
getting worse. It also pins the things that cannot be seen in a diff: benchmark
rows must come from `Benchmarks.rawRow()` (never `resolve()`, which subtracts
level under PWoL and would disagree with the un-flattened numbers printed beside
it), rung 4 must never reach a hazard (no hazard tables exist in this repo), and
the single-fence output contract must survive, because `parseTopLevelField`
reads `Key: value` under *any* heading and one line of commentary inside the
fence silently rewrites the creature:

```bash
node tools/reflavor-check.mjs
```

Zero problems required. See `docs/REFLAVOR.md` for the rung ladder and the
hand-off contract.

**When touching Recall Knowledge** (`features/pf2e-recall/`, `styles/pf2e-recall.css`,
`skills/pf2e-recall/`), re-run its consistency check. Everything it covers fails
*silently*: a grammar that drifts between the prompt emitter and the parser
reads to the GM as "the model got it wrong" rather than as an error; a
competence band with no delivery mode falls through to the default; two bands
coming back with the same paragraph means two rolls that play identically, which
is the exact failure the band model exists to remove and which renders perfectly
happily; `BAND_KEYS` silently disagreeing with Flatfinder's own band list or
order; the two **dynamic** i18n families (`GLRK.mode.*`,
`GLRK.parse.warn.emptyBand.*`, `GLRK.presentation.*`) are built at runtime, so
nothing else catches a missing key; a presentation row missing one of its fields
renders as `undefined` in the GM's clipboard and cannot be fixed from inside
Foundry; a second presentation quietly permitting numbers turns the feature back
into the stat readout it exists to replace; the cumulative-carry warning either
crying wolf on a good ladder or never firing on a fragmented one; a word budget
whose top band runs so much longer than its bottom one that the length of what
the GM reads aloud tells the table how well somebody rolled (and the same
budgets restated in `skills/pf2e-recall/SKILL.md`, which nothing else reads);
the inline-markdown renderer either leaving a marker unrendered — so the GM
reads asterisks aloud — or letting a tag through, since the panel, the
`privateNotes` mirror and Insight all print its output unescaped; a
`SUBJECT_TYPES` entry with no extractor or no payload kind word behind it, which
is a live menu item that answers "that document type cannot be summarised"; an
Insight hand-off carrying the band, the mode or a title, each of which gives the
player their die result in words and none of which the GM can see from their own
side of the screen; and if the `privateNotes` mirror heading ever equals
`statsblock-import`'s, that module's exporter scrapes this feature's paragraphs
and round-trips them back out as DC-keyed entries — silent corruption of a
documented format:

```bash
node tools/recall-check.mjs
```

Zero problems required. Note that this feature deliberately computes **no DCs**:
under PWoL the level-based DC collapses to a seven-point band and rarity
dominates it, and `pf2e-flatten` applies PWoL as an `"all"`-selector modifier
without setting `game.pf2e.settings.variants.pwol.enabled`, so the system's own
`identificationDCs` are un-flattened in these worlds. See
`docs/RECALL_KNOWLEDGE.md` for the tier model and the band mapping.

**When touching the resource bars** (`features/resource-bars/`), re-run the
consistency check. Everything it covers fails *silently*: a shader that will not
compile degrades to a static fallback rather than erroring; a uniform declared
and never written holds its initial value forever; a duration written as a
literal ignores the user's motion tier; the OKLab ramp mirrors `gl-tokens.css`
by hand and can drift from it; an animated behaviour missing from
`SHED_ORDER` never degrades under load; and a numeric readout drawn outside the
`displayBars` gate leaks a hostile's hit points while looking entirely correct:

```bash
node tools/resource-bar-check.mjs
```

Zero problems required. It also pins the seam with the initiative tracker: the
guard-break fracture is that feature's crack, run from the *shared* field in
`scripts/core/fx-glsl.mjs` rather than a lookalike, and everything holding the
two together fails silently — the flag key drifting (a fracture that never
appears), the gold drifting (one creature cracking in two golds), the field being
forked, or the extraction ceasing to be an identity for `FX_FRAG_BREAK`, which
changes the token and the card while nothing in the bars is even running. If you
touch `core/fx-glsl.mjs`, that shader is consumed by three features; the pin only
proves the *call* is unchanged, so re-render before you trust it.

Two more pins are worth knowing about before you touch this.

Anything meant to read as a hairline must be sized in **device pixels** (`px`),
never in the shader's geometry units — a fixed value is ~2px on a HiDPI display
and sub-pixel on an ordinary one, where `rbDetail` deletes it, so the detail
silently vanishes for every player without a retina monitor and no preview you
run yourself will show you that. The division gap is the one deliberate
exception, and it keeps the rule's intent: it is world-sized so it scales with
zoom, *floored* in device pixels so it can never shrink under one.

Visibility is decided in exactly one place, the `refreshToken` hook, because
`token.bars.visible` is only current after Foundry's `_refreshState` pass. Asked
from `hoverToken`/`controlToken` it is one event stale (that inverted Hover-mode
bars), and during `draw()` `token.visible` is forced false. Bars are hidden, never
destroyed, when permission or sight removes them, and drag previews — clones that
carry the real token's id — are refused by every hook.

Names ride the same pass (`name.mjs`, `mystify.mjs`). Foundry's nameplate is
suppressed with `nameplate.renderable`, never `visible` — `nameplate.visible` is
the Display Name answer the label reads — and the label is decided inside
`applyVisibility`. Its row is reserved whenever a label is *possible*, never only
while one is drawn, or the bar jumps under the cursor. Damage and healing
amounts share the HP centre line and stay inside the bar. Under PF2e a creature whose name is hidden from players shows them a
cipher, and three rules keep it from leaking: a player's decision carries
`text: null`, so nothing downstream can draw, rasterise or decode the name; the
cipher is seeded from the token id alone (a length that followed the name lets
players count letters) and holds no letters, digits, `+ - / %` or `§`; and a
decode only ever runs cipher → name. `CreaturedexApp.mayView` is resolved with a
lazy `import()` and fails closed, because `app.mjs` touches
`foundry.applications` at module scope. Label motion is anime.js seeked from the
host's clock, never autoplayed and never touching the shared engine, with every
duration in `NAME_TIMING`. `resource-bar-check` pins all of it.

A third: `PIXI.Filter` defaults its `resolution` to **1**, not to the
renderer's, and the filter system sizes its intermediate textures from the
filter. Left alone, the whole bar container renders at half the device pixels on
any HiDPI display and is scaled back up. Nothing errors; the bars are just soft,
and softer the harder you zoom. `syncFilterResolution()` in `host.mjs` is the
only thing standing between that and a blurry feature, and no preview you run at
dpr 1 will show you it is missing.

And the bar container's `zIndex` is load-bearing. `canvas.interface` sorts its
children and every Foundry layer declares one; left at the default the bars sort
under the tokens layer, so the hover border draws over them — correct in every
other respect, wrong only while a token is hovered.

The primary bar is filled with a **liquid** — ink, mercury or lava, the world
setting `rb.liquid` — and each liquid is its own program, assembled by
`fragmentShader(liquid)` so a bar only pays for the material it draws. Every
check runs per variant: a uniform only one liquid reads is optimised out of the
other two and silently holds its initial value there. Four more things it pins
that no diff shows. The fill always ends in a **straight, sharp vertical edge**
exactly at the value — a function of x and the value only, one device pixel of
antialiasing — and nothing in a liquid (its flow, its bloodied look, its surge)
may bend or move it. The liquid is **never darker than its ramp colour**: a
liquid chunk may shade `base` only through `rbShade` inside its `LIQUID_SHADE`
range (never below `LIQUID_FLOOR`), and otherwise only lighten (`rbLighten`) or
move towards or away from an equal-luma grey (`rbSoften` / `rbSaturate`) — plus,
in lava alone, one amber lean (`rbWarm` at `LAVA_WARMTH`, bounded 0.2–0.4) that
deliberately biases the health colour and whose worst luminance loss is budgeted
against lava's shade floor; the check evaluates those helpers and ranges numerically and refuses INK or black
mixes, darkening writes and sub-floor multipliers inside the chunks. Each
liquid's identity therefore lives in how its light *moves* — ink's drifting
plumes, mercury's gliding sheen, lava's pulsing pools — at a feature scale that
survives a 19px bar; bloodied is slower, paler and gentler, never darker, and
lava *calms* under a guard break (`LAVA_BREAK_CALM`) rather than dimming. The trough, dividers and fracture seams are not the liquid and keep
their dark. The ceiling is pinned as hard as the floor: a liquid's brightest
*resting* light is a lighter tint of it, never white — every peak magnitude is a
named constant (`LIQUID_PEAK`, `HEAD_GLOW`), the head glow is screened on rather
than added, and the check evaluates each liquid's brightest resting pixel and
fails if a channel reaches 1.0 or it keeps too little of its colour's
saturation; mercury's *body* (`LIQUID_BODY`) is held to a floor too, hale and
bloodied, because a tinted peak on a near-white body still reads as white
liquid. Transients (waves, impacts, the heal bloom) stay bright. Every idle term turns a whole number of times in the 64s idle loop,
through `rbPhase(k)` / `rbDrift(k, period)` with integer `k`, or the liquid steps
once a minute when the clock wraps. And the **only spring** in the feature is the
`surge` through the liquid's texture and light after a change: no length — fill,
chip trail, readout — may spring or overshoot, and the check drives the model to
prove it rather than trusting the easing names.

The animation model runs on **anime.js, sought rather than played**. Every tween
is built with `autoplay: false` and moved with `.seek()` on the model's own clock
(the PIXI ticker's `step(dt)`); nothing touches the engine, its speed or its main
loop, because that engine is shared with Insight, the initiative tracker and the
rest of the suite. A played animation would run on the engine's own frame loop,
where the hitstop, the off-screen freeze and motion "none" cannot reach it — and
it schedules `setImmediate` under Node, so the check tool also proves a process
driving the model exits on its own.

Under PF2e the **Dying** condition takes the primary bar over as the dying
ticker, and death as the flatline, and the check pins what fails silently there.
The readers are `core/pf2e-dying.mjs`, shared with the initiative tracker: PF2e's
`dying.max` already has doomed taken off, and subtracting it again — which the
tracker once did — says death comes a step early on every doomed creature; and
`readPf2eDead` counts 0 HP as death for NPCs and familiars only, because PF2e
applies damage and adds dying in two operations and a PC read between them would
flatline on every knock-out. Both are read beside the break, outside
`sameReading`, because they arrive as a condition item or a status effect with no
hit points moving — and the dead status is an ActiveEffect, which is why
`main.mjs` listens for those. The words are rasterised once per string by
`ticker.mjs` and sampled by the bar shader, cut dark into the liquid and lit in
the trough; the ticker's value is gated on `canViewNumbers` *before* it is laid
out ("on hover" read as "always"), so it never reaches a raster it may not, and it
is never shed. The veins are
`FX_GLSL_DYING_FIELD`, and `FX_FRAG_DYING` must keep calling it with its old
linear drift or the tracker card changes while no bar is dying; the bar
orbits the drift instead, on its own clock `uDyingT`, read only inside `dyPhase`
with whole turns, and the heartbeat's `DYING_BEATS` are whole beats per loop
crossfaded by level — a fractional rate steps once a minute; the words run on the
same clock at a speed that follows the beat, their offset wrapped inside one
repetition of the strip. Dying and death outrank the break
(`uBreak × (1 − max(dying, dead))`); the dying block only lightens the liquid, to
`DYING_PEAK`'s tint, except the letters' own body; hairlines — the doomed hatch
and the flatline — are device pixels; the dying clock follows the motion tier and
freezes off screen or under `dyingFlow`, keeping the words; the numeric readout is
always hit points and fades out under both (`BarAnim#readout`); and the flatline
drains the fill as a length change, draws its line and DEAD in steel with no hue,
and writes nothing to the creature.

Trauma seals the top of a character's primary bar (`trauma.mjs`), and five
things there fail silently. **The numbers are the Trauma feature's**: the bar
loads `trauma/vitality.mjs` lazily, only while `Suite.enabled("trauma")`,
and restates no formula; a static import loads the feature into a world that
switched it off. It also asks `live()`: the toggle reads on from the GM's tick,
and nothing holds the ceiling until the reload. **Under a seal the bar is read on the whole maximum**
(`readToken`'s `seal`), because PF2e's prepared `hp.max` is then the ceiling
and moves with every Trauma; read on that, each Trauma replays as a heal. The
verdicts (ramp, bloodied, low) still read Hit Points over the ceiling
(`uFrac / uCeil`). **The seal is behind the readout's gate** (`sealFor`, with
"on hover" read as "always"): it prints a maximum, and a refused viewer gets
the old scale with nothing sealed (`sealScale`). The answer is held while the
bar fades out, when `bars.visible` is already false. **The plate is always hatched**, steel at
rest and the tone from Trauma 3: an unhatched plate reads as Hit Points merely
lost, most of all with dividers off, which is how the table plays. **A Severe
Blow is a moment** (`BarAnim#strike`, shed as `blow`), fired once from
the character's Trauma event log on an event that follows the last one seen
(`traumaEventIsNew`, by the log's order and never an event's time, which is
the writing client's clock), never on the first reading, and it never sets the
guard broken. `resource-bar-check` pins
all of it; `/.preview/bars.html?sheet=trauma` draws it.

To see it, `node tools/resource-bar-preview.mjs --out=.preview/bars.html` writes
a page that compiles all three liquids' real shaders in a real WebGL2 context and
drives them with the real animation model, which it **imports** from the repo.
**Serve it** from the repository root (`node tools/preview-server.mjs`, then
`/.preview/bars.html?liquid=lava`) — a `file://` page does not execute its module
script, and a server rooted anywhere else cannot resolve the imports.
`--artifact=` inlines the model and anime.js through a small import linker
instead, for a page with no server behind it. Without Playwright the check tool
cannot compile GLSL, but headless Chrome can: `chrome --headless=new
--use-angle=swiftshader --enable-unsafe-swiftshader --virtual-time-budget=5000
--dump-dom <served page>` prints the page's `.err` panel if any program fails.
See `docs/RESOURCE_BARS.md` for the pipeline, the liquids, the unit convention
and the permission contract.

**When touching the initiative rail** (`features/initiative/`,
`styles/initiative.css`, `styles/initiative-aegis.css`), re-run its checks:

```bash
node --test tests/initiative-cutline.test.mjs
node tools/pf2e-variant-rules-check.mjs && node tools/combat-intro-check.mjs
```

plus `tools/stage-initiative-motion-check.mjs`, which runs in a browser from the
motion workshop page (`tools/templates/motion-preview.html`, served). The rail
uses the same **Cutline** renderer as Combat Intro's landing. Check a panoramic
turn, an upcoming eye strip and a later face in both edge positions. Tab into
a later turn to reveal its permitted details without moving its neighbours.

**Three places state the card's boxes and must agree**: `CARD_BOX` and
`STRIP_BLEED` in the pure `cutline.mjs` (what the eye framing composes for),
`styles/initiative.css`, and the magic move. The lengths inside a slab are
`GEOMETRY_VARS` (`--gluni-numx`, `--gluni-pad`, `--gluni-med`,
`--gluni-strip`, `--gluni-foot`, …), stated as plain px per state on `.gluni-card` so the move
can read them as numbers and tween them; a `calc()` there reads as NaN and the
card jumps. The test pins the boxes.

**The cut is measured in `cqh`, and Chrome resolves `cqh` from a definite
height only.** The surface is the size container, and every slab height is
stated twice (`min-height`, which `pf2e-variant-rules-check` reads, and
`height`). With `min-height` alone `cqh` is 0 and every slab is a square-ended
box with nothing reported.

**The eye band is `eyeFrames()`**, from a face-frame entry: `cropFor(...,
{ eyes: true })` at `EYE_FRAMES`, widened rather than enlarged past
`MAX_UPSCALE`, and run on into the strip's bleed. A hand-set `init.portraitFrame`
flag still wins. The same two numbers on every row are what keep the eye line
level down the rail, and they only do that when the band is composed for the box
the row is really drawn in: `stripBoxes(card)` picks the row's resting and
acting boxes (a boss by tier, the dock, a struck row, in `cardKind`'s order) and
`eyeFrames` takes them with the rail's `edge`. On a left rail the bleed and the
cut swap sides and the art is never mirrored, so the crop moves instead. A
boss's mask centre is stated before the portrait's `scale()`, where the sheet
applies it; stated as drawn it lands `scale` times too far and fades the face.
The sheet keeps `cardKind`'s order too: a delayed or fallen boss takes that
row's box (the `:is()` block after the boss rules), and the test pins it.

**Hit points are read through `hpReading()`**, and a viewer who may not have
them is handed `{ hidden: true }` with no number in it: a GM, an Observer, or a
token whose Display Bars already shows them to anyone who can see it. A masked
card never reads them at all.

**Text and art are never mirrored on a left rail.** The geometry mirrors through
`direction: rtl` on the surface, and a logical inset follows the *element's*
direction, so anything that sets `direction: ltr` for its text (the numeral, the
tags, the bars, the controls) is placed with physical sides and an explicit
`.gluni-initiative--left` rule.

In the turn change (`animateTurnChange` and the magic-move helpers), keep
the layers separate. The rail is rebuilt from markup, so the card taking the
turn is a new element already at its active size; scaling that element from its
old box (the obvious FLIP) squashes the eyes and the type and reads as a
cross-fade. Instead the row is locked at its final height, the surface is lifted
out of flow and its real width, height and offset are tweened, the eye crop is
its own variables (`--gluni-portrait-x/-y/-scale`, primed and tweened on the
art itself: on the card they restyle the whole slab every frame), the slab's inner lengths
are `GEOMETRY_VARS`, and type is tweened as a font size (`MAGIC_FONT_PARTS`).
The beats are one cue list, `TURN_BEATS`, every duration a row of `BEAT`: the
active chrome (TURN tag, top rule, slashes) draws through `--gluni-draw`, and
the tag carries the move's only overshoot. The acting slab is paper with ink
type on it (`--gluni-turn-*`, ADR 0019); the move floods it from the cut
through `--gluni-flood` under the flash. The active name and disposition share a line
below the portrait. The six-frame print returns to natural colour.
Snapshots pair by key and then by
combatant id, because keys carry the round offset and the card that just acted
always comes back under a new one. That card is the one exception to the morph:
when the turn advances (stepping back only slides it down a slot) it leaves
through the nearest screen edge, out before the next card rises into its slot,
and re-enters at its new slot, and every card that joins or leaves the rail does
the same, so a card only ever appears or disappears at the edge of the screen.
A card coming back from the dock goes round through the edge the same way,
never up across the stack. The rail's fit (`--gluni-fit`) is written on the
fresh shell before the move plans, or every card of a fitted rail starts from
the wrong box; it is registered non-inherited (`@property`), so that write
restyles the shell alone.
Cleanup restores the primed inline values and flushes them *before* dropping
`gluni-card--morphing` (or `gluni-anime-motion`), or the surface's own
`min-height` transition replays from the primed 0 and a card kept by the next
render slides a second time.
**A render keeps the cards it can** (`rail-patch.mjs`): a card stays only when it
is node for node what the markup asks for, at rest, and not under the pointer
or the focus. So anything the rail puts on a card at runtime must come off again,
or that card is rebuilt every render. A card that only changes slot is carried
whole (`sameSize`) instead of morphed. The motion check pins both.
To watch the move, `node tools/initiative-preview.mjs` and serve it
(`node tools/preview-server.mjs`). The page exposes `__initiativeSeek(fraction)`,
which pauses the live move so a frame can be inspected; the Browser pane
throttles animation frames, so judge timing there by seeking, not by waiting.
For headless stills it takes `states=all`, `gm=1`, `edge=left`, `skin=aegis`,
`count=10`, `delayed=1` and `step=1&seek=<0..1>`; `--cast=<file.json>` draws a
cast kept outside the repo.

Four more things on the rail fail silently. **Every header rule is scoped to
`.gluni-initiative`**: Stat Block Import styles a `.gluni-header` of its own in
a later sheet, and a bare selector here loses to it on order, which turns the
header into that sheet's grid and squeezes a GM's round block to a sliver.
**Where an undragged rail sits is measured** (`measurePlacement`): it steps
inside Foundry's scene controls on the left edge and drops under the Resource
Trackers dock, which hangs in the same corner by default; the answer is cached,
and `refit()` (the window's resize, the dock moving or growing) measures it and
the fit again without a render. A drag saves both axes, so a position with no
`x` has never been dragged. **A delay of the active combatant arrives as two
writes** (its flag, then the turn); `holdForDelay` waits out the gap so they
land as one move, and the active card gets no flash ghost. And a card coming in
from the edge sets off only once the slots have cleared (`SLOT_CLEAR`). The
motion check and `tests/initiative-cutline.test.mjs` pin the first two. The break splash sends combatant
ids, never a name: each client resolves the name through its own view, so a
masked creature breaks as Unknown on a player's screen. And the rail is placed
by one measured pass (`measureFloatingControls`): delayed cards dock under the
stack, the turn controls ride the header, and a stack taller than the screen is
scaled to fit (`--gluni-fit`, never below `FIT_MIN`), so a long order never
puts a combatant off the bottom of the screen. The motion check pins all three.

**When touching the PF2e areas** (`features/pf2e-aoe/`), re-run its consistency
check. It covers the closed semantic vocabulary, classification ties, profile
precedence, PF2e coverage (the 5/10/5 diagonal, half-grid cone origins, blocked
cells, emanation footprints), that every function draws its own pattern and
every material its own colour pair (held apart in OKLab — a new entry that
lands on top of an old one is two meanings a player cannot tell apart), that
every alert actually beats, the lattice outline, the shed gates, and that the
renderer stays pure and shader-free:

```bash
node tools/pf2e-aoe-check.mjs
```

Zero failures required. Spellglass draws with **PIXI primitives only** — Graphics
under a mask of the covered squares. Check the cast at `seek=400`, the
resting view at `seek=1200` and measurements at `inspect=1`. All three
keep a clear tactical floor. Run the preview locally with

```bash
node tools/pf2e-aoe-preview.mjs && node tools/preview-server.mjs
```

then `/.preview/aoe.html` (`sheet=functions|profiles|materials|shapes`,
`floor=bright`, `zoom`, `shed`, `seek` for headless stills). Judge every change
on **both floors**: a pale pattern that reads on a dark map washes out on
parchment, so the exact boundary gets a dark keyline. Three
things are invisible in a diff. The outline is PF2e's staircase traced from the
rules cells (`render/outline.mjs`), never the smooth shape. Every line is sized
in screen pixels and divided by the stage zoom, so strokes rebuild past a 6%
zoom change — a width in world units is a slab zoomed in and gone zoomed out.
And a look that does not move (`view.animated` false, motion "none", or a
static behaviour) asks for no frames once it has landed; the host's ticker
stops. Two more fail silently. Nothing blends additively: ADD over parchment
clips to white, so the look is ink under light and the check refuses ADD or
SCREEN in `render/area.mjs`. And Foundry destroys a Region's placeable before
`deleteRegion` fires, so the dissipate starts at `destroyRegion`
(`host.remove(id, { release: true })`), and a destroyed Region is never
rebuilt; wait for `deleteRegion` and every area just vanishes. `sheet=ui`
renders the shipped GM forms. See `docs/PF2E_AOE.md` for the look tables and
the layers.

**When touching Insight** (`features/insight/`, `styles/insight.css`,
`templates/insight/`), re-run its consistency check. An Insight arrival is four
beats (edge, cut, card, words) on ONE anime.js timeline in `notification.mjs`,
over a stylesheet that only states resting values and hides every animated node
until its beat (`.insight-stage:not(.insight-settled) :is(...)`). Nothing there
throws when it breaks: a beat just never happens, on a player's screen, once,
while the GM's own screen looks correct. The check pins every element the
renderer reaches for against the template and every styled class against the
markup, both ways; that the nodes CSS hides are exactly the nodes the timeline
reveals (hidden and never revealed never appears, revealed and not hidden
flashes in early); that the preview plays the shipped renderer and prints the
shipped `TIMINGS`, so its clock cannot drift; that every setting the renderer
reads is registered; that every edge-intensity tier names a class the CSS
defines, since one that resolves to nothing renders as "full". Insight stays
silent even with values in the hidden legacy sound settings. A preset sets only `PRESET_VARS` (the
tone `--insight-tone`, the edge correction and the body style), with a tone
that is one of core's Ink and Signal hues (`registerTheme` enforces the same at
runtime, and reads a legacy `--gl-accent` as the tone); that the skin reads no
Etched Glass colour token, no undeclared `--insight-*`, no raw hex and no text
under 11px; and that every duration the renderer passes is tier-scaled:

```bash
node tools/insight-check.mjs
```

Zero problems required. Two more are about who sees what, and both were wrong
until the remake. **An Insight is private, so it rides `recipients`**, which
the server filters; it used to be broadcast with a `target` field each client
checked itself, which put every whisper in every player's socket traffic. And
**only a server-attested GM may put a card on a screen** (`accepts()` in
`socket.mjs`, on `meta.attested`): the body prints through a triple-stache, so
before that any player could put markup on anyone's screen. The body is reduced
to a bare-tag allow-list on the RECEIVING side (`body.mjs` `safeBody`), and the
check proves Recall Knowledge's hand-off passes through it byte for byte.

Two older rules are there because this feature got both wrong on the way in.

`--gl-glow`, `--gl-bloom`, `--gl-accent-soft` and `--gl-accent-faint` are
declared at `:root` **against the `:root` accent**, so they do not follow a
scoped remap — a custom property's `var()` is substituted where it is declared,
and descendants inherit the already-resolved value. Reading one inside an amber
card paints the suite's default blue, and only on the elements that happen to
use it. Every tone-derived value in `styles/insight.css` is struck inline with
`color-mix()` against `--insight-tone` for that reason; the check refuses the
four.

And **an accent that covers a whole viewport has to be corrected per hue.**
Over a cool map amber (and white) carries far further than a luminance-matched
cool hue would predict: on the shared burn the
Fantasy preset washed the entire frame yellow instead of lighting its edges,
and looked deliberate in every file involved. That is why a preset may set
`--insight-burn` and `--insight-reach-*` at all — the edge is the one place a
preset's hue is spread across the whole screen, so it is the one place the
preset carries its own correction.

It cannot show you how any of this looks, and a still cannot either — the
arrival *is* the feature. For that, `node tools/insight-preview.mjs` writes a
page that plays the shipped renderer over the real stylesheets and templates
across five simulated 1200×675 desktops (one on parchment), the card at 1:1 and
the compose window (`?only=a,f&speed=fast&zoom=2`). **Serve it**
(`node tools/preview-server.mjs`): a `file://` page loads the CSS but not the
module script, so every card stays hidden and the reveal looks broken. Add
`--artifact=<path>` for a settled-state copy that opens anywhere. The lifecycle
checks are `node tools/insight-destiny-motion-check.mjs` and the motion
workshop's in-browser suite (`tools/templates/motion-preview.html`). See
`docs/INSIGHT.md`.

**When touching the PF2e variant rules** (`features/pf2e-variant-rules/`), re-run
its consistency check. Everything it covers fails *silently*.

The load-bearing one is the dent → item-HP reflection. Dents live in a flag, but
PF2e derives `isBroken` / `isDestroyed` straight off HP (`hp.value === 0` is
destroyed, `hp.value <= floor(max / 2)` is broken) and shields read those getters
to decide whether they still grant an AC bonus — so the reflection is the only
thing making "broken" mean anything. It **must** round down: on an item with odd
max HP, rounding 15 × 0.5 up to 8 leaves a two-dent item one point above PF2e's
threshold of 7 and it never reads as broken. Even-HP items are fine, which is
exactly how that survives a play session.

That reflection is a *consequence* of a dent count, never a precondition for
one. PF2e authors item HP on shields and on virtually nothing else: the
`physical` template in `template.json` ships every item at
`hp: { value: 0, max: 0 }` with `hardness: 0`, and both `isBroken` and
`isDestroyed` begin `max > 0`. Requiring item HP before drawing a dent track
therefore reads as a careful guard and silences the whole rule — no panel on any
weapon, any suit of armour or any pack in a real world, which is indistinguishable
from the feature being switched off, and which is exactly how it first shipped.
Which items carry dents is `DENT_TYPES` in `constants.mjs` filtered by the
table's own `types` config; item HP is only written back where it exists. The
check tool refuses a `tracksDents` that consults HP or Hardness.

**The dent thresholds are a GM-editable config**, because "does a potion dent"
and "how much does adamantine buy you" are rulings rather than facts about the
data model. `DEFAULT_DENT_CONFIG` ships the printed rule and nothing else — 2/4,
doubled on a sturdy shield, on the gear the rule is written for, every grade and
material row at zero — so a table that never opens the sheet plays the book. Two
things there fail silently. Foundry's form parser builds a nested object only
from a **dotted** `name`: a flat `name="weapon"` saves a config with no `types`
key, `dentConfig()` merges the defaults back over the hole, and the GM's edit is
discarded while the form submits happily. And the sheet must be reachable — a
registered Object setting with no `registerMenu` in front of it is a config a GM
can only reach through the console. The check tool pins both, along with the
threshold invariant across every combination the sheet can produce: a destroyed
rung at or below the broken one deletes the broken state entirely, so an item
goes from working to gone in one hit and every number involved still renders.

**Hardness is the whole input to the rule, and PF2e supplies none.** Damage at
or below Hardness does nothing, above it is one dent, above twice it is two — so
an item at Hardness 0 takes the *maximum* two dents from every hit that lands and
is destroyed in two blows. `ShieldPF2e#prepareBaseData` is the only place in the
entire system that ever writes a real Hardness; every other physical item ships
from `template.json` at 0 and stays there. A resolver that simply reads
`system.hardness` is therefore one where a solid adamantine greatsword shatters
as fast as a wooden spoon, and nothing reports it. `hardness.mjs` is the ladder
down: the GM's per-item override, then `system.hardness` where PF2e or a rule
element actually set one (which keeps a shield's reinforcing runes and grade
improvements — recomputing from the material alone would silently throw them
away), then the material's own Hardness at its grade from **PF2e's own table**,
then the table's per-type default, which ships at 0. The panel prints where the
number came from, because a GM looking at a 10 otherwise has no way to tell
adamantine from a default they set months ago except by changing it.

**TABLE: OBJECT DENTS is keyed on possession, not on size.** The same paragraph
(p. 48) that gives Tiny 1/2 through Gargantuan 16/32 for objects pins anything
"carried, held, or wielded" at 2/4 *however large it is*. So implementing
"infer dents from size" by reading `system.size` — the obvious reading — quietly
makes every Large weapon in the world four times as durable, which renders
perfectly and is not the rule. `optionsFor` derives `carried` from the owning
actor's type (a creature is carrying it; a loot actor standing in for a chest or
a door, or no actor at all, is scenery) and the check tool asserts both
directions of that table.

`dent-config.mjs` builds its ApplicationV2 subclass in a **memoised factory**,
not at module scope. `settings.mjs` is imported transitively by pure modules the
check tools load under plain Node, where `foundry` does not exist, so a
top-level `const { ApplicationV2 } = foundry.applications.api` takes the tooling
down rather than the feature.

One more that is invisible in a diff and in any preview built on the suite's own
panels: **`.gl-btn` declares no font-size**. It states its padding in `em` and
takes its type from the host, so a button dropped into a chat card renders at
14px and one on a PF2e sheet larger still, beside labels this feature strikes at
9–11px — and because the padding is proportional it inflates with the type until
the label crowds its own border. Every button a feature ships has to be sized by
that feature, either on its own class or through one `<surface> .gl-btn` rule;
the check tool walks the emitted buttons and requires it.

It also pins that chip damage fires on a miss but **not** on a critical miss (the
book excludes every degree past the first that deals no damage, so getting this
wrong doubles the rule's frequency); that an applicable resistance *negates* chip
damage rather than reducing it; that a spell's rank beats its level and a level-0
effect clamps to 1 rather than chipping for nothing; that the healing penalty
stays negative, since a positive value would silently *increase* healing; that
every sub-feature prefix is strictly longer than the parent's `vr.` catch-all,
or the catalog's longest-first sort hands the child's keys to the parent and its
settings group renders empty; and the two runtime-built i18n families
(`GLVR.dents.state.*`, and the settings labels derived by slicing `vr.` off a
key, plus `GLVR.dents.source.*`, `GLVR.dents.hardnessFrom.*` and
`GLVR.dents.size.*`), which nothing else checks; that the material table has not
drifted from PF2e's own numbers, since a wrong value there is a silent lie about
the system's data; that a blank field in the per-item override *clears* rather
than storing a zero, which would make an item arrive already destroyed; and that
the dent nudge controls carry a size of their own rather than the panel's, since
a `+` and a `-` left at the surface default come out several times the height of
the rung they adjust:

```bash
node tools/pf2e-variant-rules-check.mjs
```

Zero problems required. Nothing there can show you a panel. For that:

```bash
node tools/variant-rules-preview.mjs --out=.preview/vr.html && node tools/preview-server.mjs 8954
```

**Serve it.** It draws the dent track in a 16px host and the chat cards in a 14px
one, because the type a button inherits is the whole bug, and it renders the dent
config sheet at its real window size, where a footer clipped by a stray
`height: 100%` is visible and in a diff is not.

Three things about this feature are worth knowing before
you change it.

**Chip Damage and Dents run in assist mode on purpose.** PF2e exposes no hook on
damage application and nothing else in this suite has ever written into that
pipeline; the GM presses a button and the module never silently changes a number.
`applyFlatDamage` in `apply.mjs` is the single place damage is written, and it
passes `damage` as a bare **number** with `final: true` — the number branch skips
`applyIWR` entirely and `final` additionally zeroes hardness and the shield-block
prompt, so the actor loses exactly what the card promised. `applyDamage` consumes
its `token` argument unguarded, so an actor with no token on the active scene has
to be refused up front rather than allowed to throw.

**Careful Consumption never calls PF2e's `consume()`.** That function takes only a
quantity, fires no hook, and builds a bare `DamageRoll(...).toMessage()` that
bypasses every synthetic in the system — there is nothing to hook. Because the
path is thin we simply do not use it: the same `(formula)[type,kind]` string is
rebuilt, evaluated with `maximize: true`, and posted, so PF2e's own apply buttons
still work and nothing was patched.

**Lasting Wounds has two limits that are PF2e's, not ours.** `applyDamage` skips
every modifier when called with `final: true`, which is what dragging a token's
HP bar does — so bar-dragged healing ignores the penalty while chat-card healing
honours it. And Treat Wounds rolls against a plain numeric DC, so
`StatisticCheck#roll` takes its un-targeted branch and the message carries **no**
`context.target` and no `target:*` roll options; the patient is resolved from the
user's own target or selection instead. The healing penalty itself is a custom
modifier on the `healing-received` selector — `prepareSynthetics` pushes every
key of `system.customModifiers` into `synthetics.modifiers` with no allow-list,
so that works without an effect item or a rule element. `addCustomModifier`
refuses a duplicate *label*, so changing the value means remove-then-add.

**Two seams with PF2e that this feature got wrong on the way in.** There is no
"largest possible total" property on a Foundry `Roll` — the one the chat-card
button originally read exists nowhere in core, so it was always `undefined`, the
guard in front of it always tripped, and the button never rendered on any card
while every other part of the feature looked correct. The maximum is produced by
`evaluateSync({ maximize: true })` on a fresh copy of the same formula now, which
is the same operation the pre-roll path performs, so the two routes agree by
construction. And a consumable carries **no action cost at all** in PF2e:
`system.uses.value` is the dose count, and reading it as one disqualified every
multi-dose elixir for the crime of having doses left. Doses and `quantity` are
also different counters, so spending a use decrements `system.uses.value` exactly
as `ConsumablePF2e#consume` does; spending quantity first destroys a part-used
elixir at the first sip. The check pins all four.

**Three more seams, all of which shipped wrong once.** `Check.roll(check, context)`
sums `check.modifiers`; the context's own `modifiers` array is copied into
`context.origin` as metadata about the roller and is never added to anything, so
the Medicine penalty written there was recorded, displayed nowhere and changed no
result. It goes on the check now, through `StatisticModifier#push`, which dedupes
by slug so a reroll cannot stack a second copy. Second, a dent readout gated on
`isGM` looks perfectly correct on the GM's screen and is simply absent on every
other one, which is the failure nobody at the table can report: reading and
writing are separate questions here, and the two sheet passes reach
`game.user.isGM` only through `canEdit()`. Third, the Careful Consumption button
lives where a player is standing when they decide to drink something, which is
PF2e's inventory summary and the item's own chat card, not the item sheet's
Details tab. `ItemSummaryRenderer#toggleSummary` fires no hook, so the sheet is
watched with a MutationObserver that is re-entrant exactly once. The check pins
all of it.

**Boss Creatures adds a sixth rule and three new seams**, all of which fail
silently. The load-bearing one is that a boss's level bump (+2 Greater, +4
Supreme) must **never** be written to `system.details.level.value`. pf2e-flatten
implements Proficiency-without-Level by adding a custom modifier equal to minus
the actor's stored level and re-flattening whenever that level changes, so
storing the bump makes it subtract that much a second time from every check and
DC the boss makes: a Supreme boss comes out four points *worse* than the creature
it was built from, in PWoL worlds only, with every number on its sheet looking
ordinary. That is the same trap Flatfinder's own `adjustments.js` is written to
avoid for Elite/Weak. The level lives in a flag and is read back out for
incapacitation only.

Second, the Boss DC is a **static** number computed from the level table, so
nothing in pf2e-flatten can reach it. In a PWoL world the PCs' saves are
flattened by their own level and this DC would not be, leaving every save against
the boss about a level too hard while each number involved looks right on its
own; `bossDc()` takes the actor's own flattening offset for that reason. Third,
the level bump and the XP multiplier must reach Flatfinder by *different* routes:
`threatXp` already derives XP from the level difference, so a boss level fed into
that lookup on top of the ×2/×3 factor counts the boss twice.

Two more. The book's turn rotations ("the boss's second turn typically occurs
after 2 members of the party have acted") are stated **for a party of four**;
stored literally they place two boss turns back to back at a table of five, which
the same page forbids outright, so `turnOffsets()` re-derives them as fractions of
the real party and `planTurns()` clamps an overflowing offset to the bottom of the
round rather than letting it wrap above the boss's own initiative. And the two
Downfall locks are **different locks** — one Downfall per boss *turn*, and a
specific trigger spent until the boss's next *initial* turn — which matters
because a Supreme boss takes three turns between initial turns, so collapsing them
lets one critical hit disrupt it twice in a round.

An extra turn is a real Combatant carrying the boss's **own actor and token**, so
it answers yes to every "is this a boss?" test in the feature. Sync one and it is
given extras of its own, each of which fires `createCombatant` and syncs again,
so the encounter doubles its boss entries per pass — in a live world that reached
~1800 combatants and hung the client inside a minute. The hook filter and
`syncBossTurns` both refuse an extra turn, and the check tool requires both,
because one guard is one edit away from being the only one.

On the rail the boss effect is the one card effect drawn **under** the portrait,
and two rules have to agree for it to exist at all. The canvas is parked below
the portrait layer, and the boss portrait is masked so the creature dissolves
into the liquid at its edges. Break, dying and scramble are things happening *to*
a creature and belong over its face; a boss's miasma is what it is standing in, and
laid over the art it is just a coloured film on somebody. Without the mask the
canvas is behind a full-bleed opaque cover image and can never be seen, which
looks exactly like WebGL being unavailable — and a mask on a portrait reads as a
cosmetic vignette, so it is the half that will be deleted. The check tool
requires both.

A boss card is also **bigger** than the cards around it, which is the only cue
that survives a glance, and that has to be restated inside the `@media
(max-width: 720px)` block: the narrow layout sets the height at
`.gluni-card .gluni-card-surface`, tying the boss rules on specificity and
beating them on order, so a boss below 720px came out exactly the size of the
creatures it towers over while the desktop rail looked correct. The check tool
measures both layouts.

The boss panel is on **its own sheet tab**, and that tab is this feature's, not
PF2e's. AppV1 binds a sheet's `Tabs` inside `activateListeners`, which runs
*before* the render hook, so a nav link injected from a module is invisible to it
and the page has to be activated by hand. Two consequences are load-bearing:
Foundry's `Tabs` must never be handed this tab's name (its `active` has to keep
naming one of the sheet's real tabs, or the next render restores nothing and the
body comes back blank), and *leaving* the tab has to be done by hand too, since
Foundry still believes the tab being clicked is the active one and its handler
no-ops.

Multi-turn initiative has one implementation. Nothing in the suite wraps
`Combat#setupTurns`, subclasses `Combatant`, or mutates `combat.turns`, so a boss
gets N−1 extra real Combatant documents flagged as its Nth turn. The rail once
had a card mode that modelled multi-turn through a per-actor `init.cardConfig`
flag; it was removed, and stale `cardConfig`/`cardDeal` flags in old worlds have
no reader. Do not bring a second mechanism back: a boss carrying both was dealt
nine turns a round.

Two PF2e data-model facts this feature depends on. An NPC has **no DataModel**
(`CONFIG.Actor.dataModels` covers army/familiar/hazard/loot/party/vehicle only),
so `system.attributes.hp.max` is an unvalidated `_source` field and an
`actor.update()` on it persists — but `CreaturePF2e#_preUpdate` clamps an incoming
`hp.value` against the maximum the actor has *at that moment*, so max and value
must be written in two updates or the boss gains its Hit Points and immediately
sits at half of them. And PF2e's trait field is a tagify widget built with
`enforceWhitelist`, so a trait the system has no entry for survives an
`update()` and is then dropped the first time a GM touches the traits on that
item; the book's own new traits (`boss`, `telegraph`) therefore live in
`bookTraits` and are printed in the description instead of becoming trait chips.
See `docs/BOSS_RULES.md`.

A fifth rule from the same book section, **Belts**, deliberately ships no code —
a PF2e container with `system.stowing = false` already holds four items at full
Bulk. The check tool fails if a `belt.mjs` ever appears, so that decision is not
quietly reversed.

**When touching the Creaturedex** (`features/pf2e-creaturedex/`), re-run its
consistency check. Everything it covers fails *silently*.

A section key is **data**: it is written into world knowledge the moment a GM
reveals anything, so renaming one does not throw — it forgets every creature the
party has ever learned, on the next load, with nothing reported. The book prints
an exact field list per section and the check is the only place that list is
compared against the code; a field in *two* sections is worse than a field in
none, because the player buys one section and silently receives part of another.
PF2e's own `system.category` (`interaction` / `defensive` / `offensive`) is the
book's three headings under other names, so an ability routes itself — but the
field's schema default is `null`, PF2e's own NPC sheet never reads it (it groups
by action cost instead) and its only consumer anywhere in the system is a
compendium-browser filter, so most bestiary abilities arrive **untagged**. A
guess from the action cost gets a majority right and the rest *leak*: an
offensive ability filed under Defense hands a player exactly what they did not
buy, and the stat block still looks ordinary. So an untagged ability routes
nowhere and is **deferred to completion**, where there is nothing left to leak.
`abilitySection` returning null is what makes that possible, and the check
refuses a fallback that guesses.

**The reveal is the GM's click, and the absence of a roll hook is pinned.** The
book's trigger is a Recall Knowledge check; the module's is a button, because
knowledge gets granted at a real table for reasons a roll does not cover — a
check made out of character, a creature nobody targeted, a correction after a
misclick. Wiring it back to a chat card is a change that reads as an improvement
in its own diff and puts a *player's click on the write path of a world setting*,
which then needs a socket that re-derives every claim it is handed because a raw
Foundry socket carries no attested identity. `chat.mjs`, `reveal.mjs`, a
chat-card hook, a socket and any read of `context.outcome` are all refused
outright for that reason.

The load-bearing one now is that **the store holds rendered snapshots, not
pointers.** Foundry hands every client the full Actor document, so a player who
holds no permission on a creature can still read `actor.system` from the console.
A dex that stored "Seri knows Defense" and rendered it out of the live actor
would be drawing a lock on the player's own screen over data one line away —
theatre, with every screen looking correct. A section is rendered by the GM's
client at reveal time and the *result* is stored, so the store contains exactly
what was handed over; redacting the last holder drops the snapshot with it, which
is that guarantee's other half. Snapshots are taken **post-flatten**, since
`pf2e-flatten` rewrites NPC numbers and the player should see what will really
apply at their table, and a section is therefore a memory rather than a live
view — which is why there is a Refresh action.

Two more. Identity is the creature's **kind**: the compendium source where there
is one, else a normalised name-and-level slug. One goblin warrior exists as the
compendium entry, a world duplicate and a `statsblock-import` creation all at
once, so keying on `actor.uuid` files three monsters and completes none of them;
the level is in the slug because a hand-built elite should not have the ordinary
goblin's AC answer for it. And a false section is stored beside the true ones and
rendered **identically** to its holder, marked only in the GM's view — a lie a
player can see is not a lie.

The doctoring pass that generates a lie has two rules a diff cannot show. A drift
is **never zero**, or the one row a player checks comes back as the truth while
the GM cannot tell from the dialog. And **immunities are never altered in either
direction**: removing one empties the poison rogue's whole kit into something
that was never going to care, and inventing one stops them trying at all. That
one is pinned twice — behaviourally, and structurally on the switch — because a
PF2e immunity list is words with no digits in it, so routing it into the numeric
drift changes nothing, passes every value assertion, and leaves the source saying
immunities are fair game for the next row shape that carries a number.

```bash
node tools/creaturedex-check.mjs
```

Zero problems required. Reads and writes are `ledger.mjs`, what each viewer sees
is `model.mjs` and the markup is `render.mjs`, all pure, so the check drives the
real writes and draws the real window. It holds three things that only show on
somebody else's screen: a lie draws byte for byte what the truth draws for its
holder and posts the same notice (`afterHandover` is the one road to chat, for
both); a player's model carries no `false` state; and the held-back abilities
are stored only while someone is truly complete, since the store is a world
setting every client reads. An open dex redraws on `updateSetting`, which is
also the GM's only redraw after a write. The skin is scoped
(docs/adr/0005-creaturedex-skin.md). It cannot show you how any of it looks, and
the sealed plate can only be judged beside a revealed section:

```bash
node tools/creaturedex-preview.mjs --out=.preview/dex.html && node tools/preview-server.mjs 8953
```

**Serve it.** The page puts the player view next to the GM view, draws the
reveal notice at a real chat log's 14px (the only size at which an unsized button
looks wrong) and shows the Falsify dialog, which is the last screen a lie passes
before a player sees it. See `docs/CREATUREDEX.md`.

Two more things it pins, both of which are silent. A whole-party reveal is a
**fan-out**, one row per member, never a shared `party` row: Party Knowledge is a
*read* — a union over the owners — so that a table can turn it off mid-campaign
without inventing or destroying a fact, and a shared row would read back only
while it was on. And every road in — the scene control, the `K` keybinding, the token
HUD button, the actor-directory right-click, an open window following the target
— has to ask `mayView` first. An
unknown creature's entry prints its **actor** name and portrait, and a GM who hid
a token's name did so on purpose, so a window that opens anyway quietly
identifies the thing the party is looking at. Knowing a *lie* counts as knowing
something there: a player told one cannot see that it is false, so refusing to
open is the module losing the only thing they were given.

**When touching PF2e Odds** (`features/pf2e-odds/`, `core/pf2e-odds.mjs`,
`styles/pf2e-odds*.css`, `templates/pf2e-odds/`), re-run its check. Everything
it covers fails silently: a wrong degree band is a plausible percentage; a proof
one DC too tight puts a player's odds on a number the creature does not have,
and every later roll then "contradicts" it; a renamed `STATS` key forgets the
party's whole ledger; a GM field in a player's model prints the truth where ???
belongs:

```bash
node tools/pf2e-odds-check.mjs
```

Zero problems required. Three things are worth knowing before you change it.
**The engine is PF2e's rule, not an approximation** — it is driven against a
brute-force restatement for every modifier, DC and face, and `boundsFromRoll`
must be both sound (the true DC is inside) and tight (no DC inside would have
produced a different card). **Every surface builds its model through
`modelFromProbe`**, and "does this viewer see the truth" is `seesTruth()`,
never `isGM`: the stream login holds GM rights and is watched by the players.
**Knowledge is the bare stat**: observations are filed with the visible status
and circumstance modifiers (and MAP) taken off, and a ledger write is the
active GM's alone. **The tag sits on the line the canvas draws**: it is placed
on `stream-targets`' own path for the same two tokens through the pure
`line-place.mjs`, which the preview places through too, so a lookalike path in
`line-badges.mjs` would put every tag beside its line with nothing reported. The
skin is scoped (ADR 0006): a `--glod-*` read with no declaration falls back to
nothing, and the check refuses one. To see it: `node tools/target-line-preview.mjs
&& node tools/pf2e-odds-preview.mjs && node tools/preview-server.mjs`, then
`/.preview/odds.html` (`?freeze=1` stops the narrowing loop) or
`/.preview/target-lines.html?odds=1` for the odds on the real line. See
`docs/PF2E_ODDS.md`.

**When touching Flatfinder** (`features/flatfinder/`, `styles/flatfinder.css`,
`lang/flatfinder.en.json`), re-run its check, plus `recall-check` (Recall
Knowledge's `BAND_KEYS` copies the competence bands) and
`pf2e-variant-rules-check` (the boss seams):

```bash
node tools/flatfinder-check.mjs
```

Zero problems required. It drives the real rules against PF2e's own bundle when
one is installed. Four things fail silently there. **Elite/Weak and a boss's
level are never written to the actor**: pf2e-flatten subtracts the stored level,
so Flatfinder's ±2 counts from `details.level.base` and lives only in its maths.
**A boss reaches the budget through `bossXpFactor` alone**, never its level
bump, and **counts once**: its extra turns are real Combatants with its own
actor, so `combatParticipants` refuses `isExtraTurn` and de-duplicates by uuid.
**The rating is the mildest budget that holds the XP** (PF2e's
`calculateEncounterRating`). **PWoL is pf2e-flatten's modifier**, never PF2e's
`variants.pwol`. `rules.mjs`, `competence-model.mjs`, `encounter-model.mjs`,
`view.mjs` and `planner-store.mjs` stay pure; `computeEncounter` keeps `severity`, `totalXp`
and `budget[severity]` for Combat Intro. To see it:
`node tools/flatfinder-preview.mjs && node tools/preview-server.mjs 8982`, then
`/.preview/flatfinder.html`. See `docs/FLATFINDER.md`.

**Treat Wounds and Battle Medicine are Flatfinder's while `ff.healing` is on**
(`healing.mjs` pure, `treat-wounds.mjs` the glue; `flatfinder-check` holds
every row to v2.2, `tests/pf2e-medicine.test.mjs` the road). Three things fail
silently. **The roll rides the one Treat Wounds seam** (`setTreatRoller`) and
PF2e's own `SingleCheckActionVariant#use` with no DC, so it stays a skill
check; a road around it rolls PF2e's DCs. **PF2e's `risky-surgery` roll
option is never added** (its +2 and degree step are the printed feat), and an
Assurance check reads the usual table. **The result posts as PF2e's own
follow-up** (`pf2e.origin.messageId`, through `afterTreatCheck`), or the hold,
Chat Cards and Critical read it as a new roll; Wounded is written after it, by
the GM's re-derivation (`readTreatCheck`) for a patient the poster cannot update.

**The competence band is drawn in one of two places, never both.** With Chat
Cards off it is Flatfinder's badge on PF2e's card (`competence.js`); with Chat
Cards drawing the log (`body.glcc-on`) the badge stands down and the band is a
section of the Chat Card, which Chat Cards' reader puts in the model only where
it shows the total (below). Both read `competence-model.mjs`. The band keys
(`disastrous` … `phenomenal`) are data Recall Knowledge stores under; the names
shown are Flatfinder v2.2's (Unbelievably bad … Extraordinary), in
`lang/flatfinder.en.json` and `GLRK.band.*`, and the check pins both.

**When touching Spotlight Roll** (`features/spotlight-roll/`, `styles/spotlight-roll*.css`,
`templates/spotlight-roll/`, `core/pf2e-degree.mjs`), re-run its check. Everything it
covers fails silently:

```bash
node tools/spotlight-roll-check.mjs
node --test tests/roll-cinematics.test.mjs
```

Zero problems required. Four things are worth knowing before you change it.

**The GM rolls everything, and only the GM's client ever holds a result a
player may not see.** The world setting `dr.active` reaches every client, so it
carries the request, the chips and when each slot was thrown, and never a total,
a degree or a hidden DC (`normalizeRequest` drops them). Results ride the suite
socket with `recipients`, which the SERVER filters; a result emitted without
them hands a blind roll to every player's console while every screen looks
right. Intents from players are honoured only on `meta.attested`, the sender id
Foundry v14's server appends to custom socket events (`core/socket.mjs`).

**The die must land exactly on its face, from any idle pose, for any seed.**
`tumble.mjs` composes the orientation instead of simulating it (two body axes
spun down to zero at the landing, then a windowed rock), and the check samples
it at 120 Hz for exactness and continuity. A die a hair off its face reads a
different number to every player.

**PF2e decides the degree.** Roll through `Statistic#roll` with
`createMessage: false`, hold the card, post it at the degree beat with
`flags.dice-so-nice.skip` (or DSN rolls again on the board) and the suite's
`spotlight` flag (Critical stands down for it). Chip toggles are applied by the
`Check.roll` wrapper after PF2e's own `calculateTotal` pass, never before:
`Modifier#test()` resets `ignored`. PF2e 8.4 has no `rollMode` argument.

**The overlay, director, backdrop and models are pure.** The preview
(`node tools/spotlight-roll-preview.mjs && node tools/preview-server.mjs`, then
`/.preview/spotlight.html`) drives the shipped modules with a three.js stand-in
for the dice; the check imports them under Node. `dsn-host.mjs` is the only
file that reaches into Dice So Nice's internals (DiceScene under its own
renderer cache key, never DiceBox; shared geometry is never disposed), and only
a live v14 session can prove it. The backdrop warm-up polls shader completion on
a timer, not animation frames: a background tab starves rAF, and a warm-up that
waits on it holds the whole spotlight. See `docs/SPOTLIGHT_ROLL.md`.

<a id="critical-reference"></a>

**When touching Critical** (`scripts/features/critical/`, `styles/critical.css`,
`templates/critical/`), re-run its check:

```bash
node tools/critical-check.mjs
node tools/critical-timer-motion-check.mjs
node --test tests/critical-iris.test.mjs tests/stream-capture-live.test.mjs
```

Compare with the [approved frames and review checklist](CRITICAL.md). The
early RPG and Endfield studies document experiments, including discarded layouts.

Zero problems required. Critical uses Ink and Signal on the overlay and
configuration windows. Signal Iris draws a level, text-free strip from one
portrait. PC accents are green and NPC accents are red. Neither the packet
nor the artwork needs a character name. The shared face locator supplies
cached eyes, with a head or fixed crop as fallback. The hand-set crop in
`crit.iris` wins only for its matching image. Critical Cinematic and Portrait
Framing must agree on the same crop and preserve the tint.

`cut-in.mjs` owns the clock and geometry. `iris.mjs` draws the frame in
Canvas 2D. `iris-print.mjs` adds six WebGL print frames when available.
Verify the 2D fallback, the stationary low-motion frame, the exit and the
empty host at rest. Native video keeps its own aspect, edge rules, audio
and duration. The live checks are a local test before saving, a GM
broadcast to a player and the stream login, and a video with its own audio.

Run `node tools/critical-preview.mjs` to generate `/.preview/critical.html`.
Use `only=pc-hold|print|npc-hold|live|video|actor-pc` to isolate one study,
`seek` for milliseconds, `focus` for a selector or `bench` for the video path.

**When touching Combat Intro** (`features/combat-intro/`, `styles/combat-intro*.css`,
`styles/initiative-aegis.css`, the rail's Start button and arrival), re-run its
check. Everything it covers fails silently:

```bash
node tools/combat-intro-check.mjs
node --test tests/roll-cinematics.test.mjs
```

Zero problems required. On the intro clock, seek to 1440, 1510, 1580,
1639 and 1640 ms. Check pale print, signal, opening seam and the exact
transition to colour. Repeat backwards from 3300 ms. Neither the title nor
the rating should persist into the print. On Spotlight's full-motion throw
clock the same transition ends at 2850 ms. At reduced motion the crop holds
in colour throughout.

Four things are worth knowing before you change it.

**The flag is read by every player.** `ci.state` sits on the Combat and is read
only through `normalizeState`, which drops any total, natural or degree and
every NPC modifier: an NPC's modifiers give its total away as surely as the
total does. Results ride the socket with `recipients` — full to `entitled`
users (GMs; everyone for a PC), sealed to the rest — and intents are honoured
only on `meta.attested`. Every conductor write goes through `mutate`, which
re-reads the flag first; two rolls landing together otherwise clobber each
other's throw stamps and the sort never becomes ready.

**PF2e's initiative is a domain, not a skill.** Rolling `actor.skills.stealth`
drops Scout and Incredible Initiative while every number still looks right. A
fresh `ActorInitiative` is built per slot from `actor.initiative.constructor`
and its `statistic.roll()` called with `createMessage: false`;
`ActorInitiative#roll` writes the tracker at once and would put an NPC's total
on every screen before the sort. Values commit in ONE `setMultipleInitiatives`
(PF2e's tie-break flags), and the sort plays `combat.turns` read back after it.
Toggles ride Spotlight Roll's `Check.roll` wrapper through `pendCheck`:
libWrapper allows one wrapper per package per target.

**One timeline, two skins.** `timeline.mjs` is the only statement of when
anything happens; a skin changes how a beat looks and never when it lands. A
skin's uniforms must all be written by its `write` and all be declared — the
check drives `write` on every phase and both ladder states. The skin is the
INITIATIVE feature's setting `init.skin`; this feature never registers its own,
and the rail never imports this feature (it asks the suite API for
`canStart`/`start`/`running` and re-renders on `gluniverse.combatIntro.ready`;
while `running` it stays down, so the sort never shows its cards beside a GM's
staging rail).

**The skins are scoped** (ADR 0001). Every Aegis rule sits under
`.glci[data-skin="aegis"]` or the rail's `[data-gl-skin="aegis"]` roots; the
four `:root`-resolved accent derivations are struck with `color-mix()`;
danger moves to amber with a hazard hatch, and the check measures it against the
red accent in OKLCH hue. WebGL reads its palette from the skinned root's
computed `--glci-*` colours, never from `:root`.

**The sort is the rail.** Its cards are the rail's own (initiative
`presentCards`), and the rail's arrival snapshots those exact nodes, so the
handoff has nothing to turn into. Two things fail silently there: the presented
layer must outlive the overlay until `gluniverse.initiative.arrived` (dropping it
at the flag's removal leaves a frame with no cards), and a boss's extra turns
must exist before the sort reads `combat.turns` (`settleBossTurns`), or the
column is missing the turns the rail then shows.

To see it: `node tools/combat-intro-preview.mjs && node tools/preview-server.mjs`,
then `/.preview/combat-intro.html` (`skin`, `phase`, `seek`, `view`, `late`).
Nothing there proves Dice So Nice's own dice or the PF2e roll; only a live
session does. See `docs/COMBAT_INTRO.md`.

**When touching the stream features** (`features/stream/`, `features/stream-cards/`,
`features/stream-targets/`), re-run their consistency check. The standalone
`gluniverse-stream` module became three features, and almost everything that
seam can get wrong fails *silently*:

```bash
node tools/stream-check.mjs
```

Zero problems required, plus `node --test tests/*.test.mjs` (Node's directory
mode is not supported here, so name the glob). The targeting line has its own
check, `node tools/stream-targets-check.mjs`: no filter pass, no loop, a motion
claim while it moves, device-pixel hairlines, every timing read, and
`linesChanged` announced only when the set changes, since PF2e Odds and Diorama
both redraw on it.

Eight things are worth knowing before you change any of it.

**A director's authority is useless unless every road in opens for one**, and
every road failed *silently* on the way in — the GM's own screen was correct in
all of them. The channel itself rides flags whose keys contain a dot
(`stream.request`, `stream.command`), and Foundry does not agree with itself
about the shape such a key takes: `setFlag` sends the literal dotted key inside
`flags[scope]`, while `getFlag` reads it with `getProperty` and `unsetFlag`
deletes it at the nested path. Bracketing the dotted key off an `updateUser`
change therefore matches under one shape and matches *nothing* under the other,
which is the entire feature doing nothing with no error anywhere. The change is
only used to decide that the flag moved now; the value is read back off the
document, which also fixes the second half — a change is a **diff**, so pressing
the same button twice carries `at` and no `command` at all.
`tests/stream-director-auth.test.mjs` drives both shapes and the partial diff.
Around it: the Control Center shows a non-GM no editors and no world settings, so
the scene control is a director's only way in, and a `button` tool resolves
through `onChange`, which fires only when the active tool *changes* — without
`bindSuiteToolClicks` it opens once per session at best; the control-room
settings menu's `type` must be a real ApplicationV2 subclass, because
`registerMenu` rejects anything else and `Suite.registerAllSettings` catches the
throw, leaving a Control Center section with no settings (every key here is
`config: false`) and no button; the token-HUD tracking button is a *director's*,
since tracked tokens are a scene flag with a delegated write path of its own; and
appointing one has to re-render the appointee's scene controls, which were built
while they were not a director. `stream-check` pins all of it.

**A panel that cannot save has to say so and stop pretending.** `canEdit` was
computed and used nowhere, so a director whose delegated channel Foundry refused
— or who is simply alone in the world, the common case, which had no message at
all — got a full panel of live-looking controls that discarded every edit. The
form is wrapped in one `fieldset` now. The sections `stream-cards` and
`stream-targets` contribute are the same failure one level down: their setters
return the stored value for a non-GM rather than throwing, so a section declares
`gmOnly` and the panel disables it rather than widening the attested channel to
carry a child's keys.

**`stream` must never import its children.** The chat overlay reaches roll
cards through a slot in `extensions.mjs` that `stream-cards` fills, and the
children reach back for pure modules only. Restore the direct import and the
three-way split becomes a cycle. The slot is also why the feed factories are
registered from `stream-cards`' **onInit**, not onReady: `stream` builds its
`ChatOverlay` during its own onReady and the overlay asks for a feed in the
constructor, so one phase later is forever — the overlay clones chat cards for
the rest of the session with nothing reported. The slot keeps one factory per
system id (`registerCardFeed(system, factory)`; PF2e and `gluniverse-daggerheart`
today) and the overlay asks for `game.system.id`'s, so a system that is in the
adapter's `system` list with no factory behind it clones chat cards while the
Control Center says Roll Cards is on.

**The anime.js engine is not yours.** The standalone module set
`engine.useDefaultMainLoop = false` and re-hosted anime's main loop on the PIXI
ticker so canvas work could not drift a frame. In the suite that engine is
shared with a dozen features, so the takeover would re-clock all of them and
stall every one whenever no canvas exists. Canvas synchronisation is a ticker
callback (`onCanvasFrame`) that reads tween state; the engine runs its own loop.
Two anime modules (`utils/target.js`, `waapi/composition.js`) were added to the
vendored closure so `remove` and `createTimer` come from the suite's single copy.

**A director's authority comes from a User document, never from a payload.** The
standalone module emitted `{userId, key, value}` over its own socket and a GM's
client wrote it — forgeable, because Foundry's module sockets carry no attested
identity, and `trustedDirectorUserIds` was itself in the allowlist, so one forged
message made the forger a permanent director. Requests ride a flag on the
requester's own User document now and the GM re-derives the author from the
document it arrived on. `streamUserId` and `trustedDirectorUserIds` are never
delegable. It fails closed: a refused self-flag write disables delegation rather
than falling back to something weaker. Commands were forgeable the same way and
travel the same channel.

**The crit crack is composed from `core/fx-glsl.mjs`, not forked.** The
standalone module shipped a verbatim fork — its own header said so — to make
`dense`/`reach` uniforms and drop the circular clip. It needed neither:
`gluBreakField` already takes both as arguments, and the clip is a branch a
wrapper simply does not write. Gold lives in `FX_BREAK_COLORS` in core beside the
shader, because a creature's Broken card, its ground marker and a stream
critical have to be the same gold and three copies of a number that must agree
is three chances to drift while every file looks right on its own.

**A status card must never announce a creature no player can see.** A roll card
exists because somebody posted to chat, so its audience test is the message's own.
A condition carries no message: it is a document change every client is told
about, GM-hidden token or not, so a card about the ambusher nobody has seen yet
looks completely ordinary on the GM's own screen. `read-status.js` decides it
once and fails closed — a player-owned actor always, anything else only while it
has a token on the scene that is not hidden — and that test is deliberately *not*
a panel switch, because it is not a preference. It is also deliberately not a
sight test: vision is per-player and per-token, so the stream's answer would
depend on which login happened to be connected. The gates that *are* settings
(conditions, effects, value moves, endings, players, visible creatures) are read
before a model is built, so a row that is off costs nothing, and the check tool
requires every row to have a reader, a control and a label — a row missing any
one of the three is respectively a switch that does nothing, a setting reachable
only from the console, and `undefined` in the GM's panel.

The **previous** value of a condition has to be remembered. Foundry's
`updateItem` hands over new values only, and `preUpdateItem` fires solely on the
client that made the change, which is never the stream client — so a frightened 2
ticking to 1 cannot be told from one rising to 2, and every tick reads as an
arrival with an arrow that may point the wrong way. The feed keeps the values and
primes them when stream mode starts. Its hooks belong to the *feature*, not to a
feed instance: the overlay is rebuilt on every stream-mode toggle, so listeners
owned by a feed accumulate one set per toggle.

**The degree of success is not gated on a DC.** PF2e records the outcome it
resolved on the message and on the roll; where it puts the DC is its own
business, and a flat check is where the two part company. Requiring
`context.dc` left every flat check on the stream with no Success and no Failure
on it — the one thing a flat check has to say — while the card rendered
perfectly. Deriving a degree from a comparison is for flat checks *alone*, which
have no critical degrees; every other type's ±10 bands and natural-20 shift are
the system's to apply, and a guess here puts a degree on the stream that the
player's own chat card does not carry.

**In a PF2e or Daggerheart world the overlay clones nothing.** `usesRollCards()` routes every new
message to the feed, so a message this reader returns null for reaches the stream
as nothing at all — which looks exactly like the overlay being switched off, not
like a message being filtered. That is why a plain `/r 2d6+3` and a line somebody
typed are card kinds of their own (`roll`, `text`). Four things there fail
silently. Chat cards are keyed on Foundry's chat **style**, and style OTHER is
refused: OTHER is the default every ChatMessage carries, so accepting it puts
every roll, every PF2e item card and every module's status summary on the stream
at roll-card weight. The plain roll's d20 is drawn only when the roll has exactly
one d20 rolling exactly once — any other shape has no natural, and a die showing
one of ten results is a lie about the roll that renders perfectly. A message body
is arbitrary markup from any client in the world, so it is flattened in the pure
reader and set through `textContent`, never `innerHTML`. And **what reaches the
stream is one statement**: `stream/chat-filter.mjs` (the `stream.chatFilter`
setting, edited on the Chat Filter page) lists every content type, switched per
author (player / GM; for status rows, whose creature it is). The cloned-card
path (`classifyMessage`), the roll-card reader (`rowOf`) and the status reader
all ask it, so a row means the same on every kind of world. Its sanitizer is
total, and an absent filter (the fixtures, the check tools) reads as the shipped
defaults rather than as rows of `undefined`. Whispers and other players' blind
rolls are not rows and must never become one. The old `basicCards` and the
per-kind rows of `statusUpdates` were folded into it once by
`migrateLegacyChatFilter`. A row tagged with `systems` is offered only in those
worlds (`rowAppliesTo`), and every tag must name a system in `ROLL_CARD_SYSTEMS`.

**PF2e is read through Chat Cards' reader, and the attack or cast is the card**
(docs/adr/0023-roll-cards-read-through-chat-cards.md). `stream-cards/pf2e/read-card.mjs`
runs `readCard` as the stream login (no truth) and only maps its model onto the
card's view (`cards/view-model.mjs`); a rule decided there instead of in
`chat-cards/read.mjs` is a second reader, and two readers of one message
disagree on the stream while the GM's chat looks right. Four things fail
silently. **Saves and damage fold into their attack or cast** through
`roll-card-feed.js` `homeFor` (Chat Cards' `areaLinks` for saves; `originKeyOf`
for damage), only while that card is up; a fold that misses posts a second card
and the stack runs six deep for one Fireball. **The card's beats are one queue**
(`RollCard#run`): a beat that awaits another beat from inside `run` deadlocks
the card on its pending Plate (`refresh` calls `landNow`, never `land`). **The
card's names are fitted after it is in the document** (`cards/fit.mjs`, from
`render`, `enter` and `settle`): measured on a detached card the fit does
nothing and a long name is cut. And **Target Rows need the author's targets**,
which only the creating client can record (`core/pf2e-message-flags.mjs`, bound
by both features). The gallery draws every state from Chat Cards' captured world
through the shipped reader: `node tools/roll-cards-preview.mjs && node
tools/preview-server.mjs 8979`, then `/.preview/roll-cards.html` (`play`,
`scale`, `only`). `tests/pf2e-read-card.test.mjs` and
`tests/stream-card-fit.test.mjs` pin the reader and the fit. Stream Cards and Pacer
ship without playback or preloading. `tests/stream-card-sound.test.mjs`
also checks that the legacy settings remain registered and hidden.

**Daggerheart has its own reader, and its messages change after they post.**
`stream-cards/daggerheart/read-message.js` is pure (the world is
`daggerheart/snapshot.js`'s) and reads the plate the `gluniverse-daggerheart`
system stores on every roll (`flags["gluniverse-daggerheart"]`); it never
re-derives a number the plate already decided. Four things there fail silently.
The system never replaces a message: the GM's Fear (`claimed.fear`) and a reroll
are written onto the one it posted, so they arrive as `updateChatMessage` and the
feed's optional `handleUpdate` must keep rewriting the card in place; the feed
also reads the message again after the dice wait, or a claim that lands while
the dice tumble never shows. Damage names no attack, so it merges by actor into
the latest card that offered "Roll damage" (`nextAct`). Every kind the system
posts is either a card or deliberately nothing (`rest`, an adversary reaction,
which the system whispers), because a null reads as the overlay being off. And
the Difficulty is the GM's number unless it is on a player's roll or is a player
character's own Evasion, which the snapshot proves by name and fails closed on.
`stream-check` and `tests/daggerheart-read-message.test.mjs` pin all of it. See
`docs/STREAM.md`.

The stream camera is the only thing that may move the capture client's view:
`camera/pan-guard.js` refuses Foundry's own `Token#panCanvas` and
`Canvas#animatePan` while stream mode owns the shot (a controlled token moving
pulled the camera to it in Scene mode), and the camera's "in combat" is
`getRunningSceneCombat()` — an encounter that has *started*, never a prepared one.

Two smaller ones. Hook names are built in one place per feature: under the suite
id an un-namespaced `${MODULE_ID}.settingsChanged` is a name any feature could
raise, and an emitter drifting from its listener just stops the camera reframing
while every frame still draws. And `stream.card` must stay strictly longer than
`stream.`, or the catalog's longest-first sort hands the child's keys to the
parent and its Control Center group renders empty.

Two more that are invisible in a diff. A status card is the **damage row's**
size, not the roll card's: a consequence drawn at the weight of its cause reads
as a second roll and the two compete for one glance, so `stream-check` measures
both strips. And its thumbnail must place `squareFocus(focus)`, never the card's
own focus — that focus is struck for the 13:6 eye band, and in a square it shows
a face pushed left and a lot of shoulder, which reads as the framing being broken
rather than as the wrong box.

The view has a scoped black skin (docs/adr/0007-stream-view-skin.md): `--glus-*`
tokens on the stream's own roots, `glus-` keyframes, and every duration a row of
`CARD_MOTION` or `OVERLAY_MOTION` read through the tier-scaled lookup, never a
literal. `audience.mjs`, `chat-settings.mjs` and `room-model.mjs` are pure so the
check, the tests and the preview can load them; `director-app.js` cannot be
imported anywhere, so anything the room decides goes in `room-model.mjs`. A
whisper to anyone, or a blind roll, never reaches the cloned-card path. To see
the overlay, the Control Room and the Chat Filter: `node tools/stream-preview.mjs
&& node tools/preview-server.mjs`, then `/.preview/stream.html?view=overlay|room|filter`.

See `docs/STREAM.md` for the camera modes, the Control Room, the targeting
audiences, the status cards and the migration.

**When touching the hexcrawl** (`features/hexcrawl/`, `styles/hexcrawl*.css`,
`templates/hexcrawl/`), re-run its check. Everything it covers fails silently:

```bash
node tools/hexcrawl-check.mjs
```

Zero problems required. The load-bearing ones:

**`viewFor()` is the only thing between a masked hex and a player.** The
renderer, the tooltip and anything else a player sees must ask it with
`asGM: isGM && !store.viewAsPlayers` and print only what comes back; a field
read straight off `map.hexes`/`map.regions` for a player renders perfectly on
the GM's screen and names the masked hex on every other one. The check walks
every state × mask preset × rumour-known combination. It is still not a
secrecy boundary — scene flags reach every client — so the docs say so.

**A landmark's `seen` is a claim about the player's screen, made on the GM's.**
The GM view marks every landmark with whether the party can see that badge right
now, and draws the ones they cannot hatched behind a dashed rim (the hex hatch's
own language); the tooltip and the hex editor tag the same answer. All three
must take it from the model — `landmarksShown()` / `landmarkSeen()` — and the
check compares the GM's flags landmark for landmark against what a player's
`viewFor` actually returns, because a hint that drifts from the truth is worse
than no hint: the GM stops checking. A landmark also carries its own `color` and
`size`, and all three are DRAWN, so all three ride `badgeSig` into the chunk
signature and the icon layer's — an unsigned recolour keeps the old badge on
every hex sharing that stamp, forever, with nothing reported. Badges are placed
by one function from their radii (`landmarkLayout`), so sizes can never make two
overlap or push a row past its hex.

**Border is "not map", and every road onto a hex has to agree.** A border hex is
flat black for everyone — the GM included, because drawing the ground under it
to the one person who marked it hides the only thing the mark says — and the
party can neither see into it nor enter it. It comes from two places and
`model.isBorder()` is the only reading of either: the map's **extent**
(`map.bounds`, which is why the frame of padding hexes a scene carries around an
imported map is black with nothing written per hex), and the hex's own `bd`,
which wins in **both** directions so a GM can carve a chasm out of the map or
bring one padding hex back into play. `borderFlagFor()` is the only writer, so
no flag is ever stored saying what the extent already says. `shiftKeys` must
carry `bounds` with the hexes — left behind it puts the map outside its own
bounds and blacks out everything that just moved. `lookFor` answers "border"
before it looks at `asGMFull`; `autoRevealPatch` writes no border hex, entered
or seen; the movement guards sit on both clients (a player is refused, a GM's
drag reveals, costs and records nothing); and the sight ring is re-cut against
the views, so bordering a hex the party is standing next to pulls the boundary
in. The check drives all of it, including that every hex of the padded frame an
import produces is border and no hex of the map is.

**Every map write is a FORCED replacement.** A plain nested scene update
*merges*, so a hex that loses `bl`, a region that loses its colour or a config
that loses a key keeps the old value forever, while the write "succeeds". Write
through `store.mjs` (`hexPatchUpdate` / `forceSet` / `forceDelete`: v14
`foundry.data.operators`, v13 `==`/`-=` keys), never `model.patchToUpdate()` or a
bare `scene.update`. The check runs the store against a fake Scene that merges
like Foundry does, and requires undo to unwind to the exact starting map. Read
the map back off the document after `updateScene`, never out of the diff.

**Auto-reveal only raises; move undo only clears `vs`.** Nothing on the travel
path may lower a state — a GM's hand-revealed hex re-hidden by a party walking
past is the bug. The active GM (`game.users.activeGM`) is the single writer for
anything a token move triggers; the moving client only tags the update
(`options.glhex = { travel, from, undo }`), because it is the only client that
still has the old position.

**A token's hex comes from `_source`, never `doc.x`/`doc.y`.** Under v14's
movement API the prepared position is the *animated* one, so inside the very
`updateToken` hook that moved the party it still names the hex being left: the
move reveals nothing, records nothing and posts no card, with no error anywhere.
`party.mjs` `tokenCenter()` is the one place positions are read; found only in a
live session, and pinned structurally by the check.

**Import coordinates are not Foundry offsets.** Foundry centres the higher class
of columns (rows, for pointy grids) *on* the canvas edge, so row 0 of that class
is half off a padding-less scene. `hex-math` `gridOrigin()` finds the first
whole hex — moving the shifted axis only by an even amount, or an "odd-q" map
lands on an even-q grid — and `hexSceneDims()` sizes a new scene around it. The
import dialog adds the origin, export subtracts it; `pureAdapter` lays the grid
out exactly as Foundry's `getCenterPoint` does, which the check compares
formula for formula. Only whole hexes are map (`keysInRect`, `inBounds`).

**Art arrives asynchronously.** Region textures and image icons load after
the first draw, so a hex's signature (`_sig`) must carry its art state, or a
texture that lands never thins the fill and an icon that fails never gives the
glyph back — the map simply looks untextured. Art visibility is `visualFor()`
(a silhouette shows no texture: it would name the place); paths resolve only
through `resolveAsset()` (`glhex:` = the module's assets, relative = the map's
`assetBase`, e.g. an S3 bucket). A fit texture is laid over the region's WHOLE
bounding box from `map.hexes`, not the visible hexes, or it slides as the party
reveals more. Blight is a Mesh + shader layer (`render/blight.mjs`), never a
filter; the check pins its uniforms and layer order.

**Layering.** The map is a container in `canvas.primary` at `TILES − 1` with the
background's elevation (beneath tiles and token art); the paint capture is in
`canvas.interface` at a high zIndex (above token hit-testing). Swap them and
either the map covers the tokens or a paint stroke drags one.

Also pinned: renderer purity (no `game`/`canvas`/`foundry`/`ui`/`Hooks` under
`render/`, or the preview page reimplements it), apps and every runtime module
importable under plain Node, no literal durations in the renderer or apps
(`TIMING`), every dynamic i18n family (`GLHEX.terrain/rating/state/mask/field/
unit/truth/tool/render/glyph/landmarkVis.*`) and every literal key, the `hex.`
setting prefix, the WAV assets (`node tools/gen-hexcrawl-sounds.mjs`), the chat
card sizing its `.gl-btn`, and the JSON import round trip — the import format is
documented in `docs/HEXCRAWL_IMPORT.md` and parsed by `import.mjs`. To see the
renderer: `node tools/hexcrawl-preview.mjs --out=.preview/hexcrawl.html && node
tools/preview-server.mjs` (serve it; `file://` does not run the module). The
windows, tooltip and chat cards are drawn from the shipped apps and templates over
Foundry's own CSS by `node tools/hexcrawl-ui-preview.mjs`
(`/.preview/hexcrawl-ui.html`). The skin is Ink and Signal (`--glhex-*` aliased
from `--gl-is-*` on the feature's roots), and the check refuses an Etched Glass
token or utility class creeping back. Nothing
here proves the token-move pipeline, posting the chat card or the canvas layering; those
need a live session — a scratch data folder holding only this module (junction),
one system and a throwaway `world.json`, launched with `node main.mjs
--dataPath=<scratch> --port=30017 --world=<id>`, is enough, and keeps a broken
unrelated package in the real data folder from stopping the server. See
`docs/HEXCRAWL.md`.

**When touching Theatre** (`features/theatre/`, `styles/theatre*.css`,
`lang/theatre*.en.json`, Stage's `limbo` light, the stream's Shot framing),
re-run its check, plus `stage-check` if the light moved. Everything it covers
fails silently:

```bash
node tools/theatre-check.mjs
```

Zero problems required. A Cut makes a Shot's picture the scene's own
background (docs/adr/0028-theatre-cuts-the-scene-background.md); a Hold rests
the screen in Limbo. The load-bearing ones:

**A Cut is two halves around a cover, and the reveal waits for the GM.**
`timeline.mjs` is the only statement of when anything happens: `outHalf` covers
the screen (black, closed bars, or a freeze-frame still of each client's own
canvas), the GM lays the scene out at the cover and writes `th.state.drawn =
seq`, and each client reveals only once the cue is drawn, its canvas is ready
and not loading, and its cover has landed. A reveal that skips any of the three
shows Foundry redrawing the canvas; a relight outside the cover relights the
cast in view. The still is captured in the same task the canvas renders, or it
is blank.

**A cue is ONE scene update.** `th.state` and Stage's light travel together,
with the relight timing in the update **options** (`TWEEN_OPTION`); every map is
a forced replacement; only `store.mjs` and `scene-setup.mjs` write the scene.
Cues carry **server** time (`game.time.serverTime + TIMING.cueLead`). Start and
Stop keep and give back the scene's background, size, padding, grid and token
vision (`th.restore`).

**Limbo is Stage's too.** The cover layer (`overlay/cover.mjs`, the still and
Limbo) sits under Stage's canvas; the title overlay sits over it and rises over
Foundry's UI only while a cue plays. In Limbo the light carries `limbo` and no
picture, so Stage draws no backdrop and Limbo shows through behind the cast;
a light that still carries `src` there draws the departed picture behind a cast
standing in the dark.

**The stream holds the Shot framing; nobody else is locked.** The stream
camera reads Theatre's flags (never imports it) and holds the on-air Shot about
its focus point until a director takes the camera, and every cue frames it
again. Players keep a free camera.

The model, timeline, layout, overlay and cover are pure (the check imports them
under Node), every dynamic family (`GLTH.style/face/cue/kind.*`) resolves, and
an older world is moved once by the active GM (`migrateScene`). To see the
player side: `node tools/theatre-preview.mjs && node tools/preview-server.mjs`,
then `/.preview/theatre.html` (`scene=cut|hold|return|limbo|rest`, `style`, `t`
for headless stills). The Theatre window is a pure view too
(`apps/window-view.mjs`), drawn by `node tools/theatre-apps-preview.mjs` at
`/.preview/theatre-apps.html`; every `data-action` needs a handler in
`apps/window.mjs`. See `docs/THEATRE.md`.

**When touching Handouts** (`features/handouts/`, `styles/handouts*.css`, the
`GLHO` faces in `styles/gl-fonts.css`, `lang/handouts.en.json`,
`assets/handouts/`), re-run its check. Everything it covers fails silently:

```bash
node tools/handouts-check.mjs
node tools/handouts-preview.mjs && node tools/preview-server.mjs   # /.preview/handouts.html
```

Zero problems required. The preview draws every template with the shipped
renderer (`family=`, `t=`, `w=`, `wear=`, `edit=1`, `thai=1`, `bg=`), and lists
in `window.over` what runs out of room. Look at it after any change to
`handouts-things.css`.

**What has not been given never goes in a document, a flag or a setting.**
Foundry sends every one of those to every browser. State lives in the Vault
(`vault.mjs`) and travels by socket with `recipients`; only the party's Desk and
the marks on the map are world settings. A new field on a Handout must be added
to `readable()` on purpose, or it reaches nobody. A word in `||bars||` is
replaced before it leaves the GM's browser, not when it is drawn. A name made
from its words (`nameOf`) is asked of `readable(h)` when it goes to anybody else.

**An operation is judged by who the server says sent it** (`meta.attested`),
in `model.mjs` `apply`, on the authority's browser. Never by a name in the
message. The stream login is a GM to Foundry and never one here.

**With two players and the stream login, by hand:** slip one to a player and
look for a word of it in another's console (`game.settings`, the socket,
`localStorage`); pick one up from the map; reload with it in hand; give, undo,
take back; the same in a fight, where nothing may come up by itself. See
`docs/HANDOUTS.md` and `docs/adr/0034-handouts-live-in-a-vault.md`.

**When touching Cutscene** (`features/cutscene/`, `styles/cutscene*.css`,
`lang/cutscene.en.json`), re-run its check. Everything it covers fails
silently:

```bash
node tools/cutscene-check.mjs
```

Zero problems required. A Cutscene plays OVER the scene to an Audience and writes
nothing to it (docs/adr/0031-cutscene-plays-over-the-scene.md). Four things are
worth knowing before you change it.

**A Vision is private on the wire, not in storage.** The library is the world
setting `cut.library`, which every client can read. A Run (its pictures
and sound) travels only with `recipients`, and players get it with no
audience list (`runPayload`). An emit without recipients puts a private Vision
in every player's socket traffic while every screen looks right. The panic
(`end { all }`) is the one exception.

**Authority is `seesTruth`, never `isGM`.** The stream login is a GM, and it is only
ever Audience, chosen by its own Stream switch. `resolveAudience` never lets a GM
or the stream in by id. run, step and end are honoured only from an attested
truth GM.

**The clock is `(index, at)` in server time, read by every client**
(`clockAt`). A Hold never ends on its own, and a new panel is a Hold. The
safety nets are load-bearing on a live stream:
- the owner's `sessionStorage` copy, so a GM reload does not strand a Hold;
- the 20 s no-GM failsafe on audience clients;
- Clear all screens.

**The overlay is sized in container units.** The Monitor mounts the shipped
player in a 1920×1080 box scaled down, so a vh/vw length draws the miniature
for the GM's screen. The wipe's shapes keep their point count (WAAPI
interpolates, never snaps) and lean like the brand's tags. A panel is its
picture only: no caption, no counter, no camera move (the owner, 2026-12-08);
the check refuses one creeping back.

The overlay sits at z 100002 (over the stream overlay and the crit cut-in) and
the Monitor at 100003. Every `data-action` the builder or Monitor draws needs a
`case` in `builder.mjs` or `runtime.mjs`.

To see it: `node tools/cutscene-preview.mjs && node tools/preview-server.mjs`,
then `/.preview/cutscene.html`:
- `view=overlay|monitor|builder`;
- `panel=N` for stills;
- `k=8` for slow motion.

The socket, the capture page and the sound need a live session. See
`docs/CUTSCENE.md`.

**When touching Roleplay Chat** (`features/roleplay-chat/`, `core/rp-mode.mjs`,
`stream-cards/text/read-text.js`, `styles/roleplay-chat.css`), re-run its check,
and `stream-check` too if the reader or the chat filter moved. Everything it
covers fails silently:

```bash
node tools/roleplay-chat-check.mjs
```

Zero problems required. Four things are worth knowing before you change it.

**Privacy is the message's, never the feature's.** A bubble, a caption or a
restyled log head is drawn only for a viewer who can read the message
(`model.canView`), and a head is never added over a body Foundry has already
swapped for its placeholder: it would name the speaker of a line that viewer was
not sent. A hidden name is decided once, by `speakerNameHidden` in
`read-text.js`, for the log, the bubble and the stream alike.

**The mode is a flag, and the flag wins.** `rp.mode` is read and written only
through `core/rp-mode.mjs`. Think and Narrator are posted as IC, so anything that
reads the style alone (the stream's filter, its reader) files a thought as speech;
the RP rows in `chat-filter.mjs` (`RP_MODE_ROWS`) and `read-text.js` (`RP_TEXT`)
must agree, and the check holds them to `RP_MODES`. A Do line is stored without
the name at its front and every renderer puts it back.

**Only the chat box is intercepted.** `chatMessage` also fires for chat macros, so
the hook acts only while an Enter in the box has armed it. Lines are created with
`chatBubble: false`, or Foundry draws its own bubble beside this one, for viewers
this feature refused. `/think` is a real `CHAT_COMMANDS` entry so a macro can use
it. The typing indicator (`typing.mjs`) carries a scene and a token id only, and
is drawn only on the server's attested sender owning that token (or being a GM);
a whisper, a hidden token and the Narrator announce nothing. `*asides*` in a Say
line are one rule in `core/rp-mode.mjs` (`splitAsides` / `asideRuns`) shared with
the stream card, which builds them from text nodes, never markup.

**Who is speaking is the GM's, on the server's word.** `speaking.mjs` sends ids and a
level only, every receiver checks the attested sender is a GM (`acceptSpeaking`), and
the typing pill and the marker share `socket.mjs`, because a second `onSocket` for the
feature would silently replace the first. A hidden token never shows a marker; the
key, the HUD button and the composer pin are GM only. The stream camera reads the
speaker through the api (`node --test tests/stream-camera.test.mjs`). The mic cannot
be exercised without a device: in a live world, turn on **Mic moves the speaking
tag** on localhost and watch the fans follow your voice, outward from the name.

**The bar must read over anything.** A collapsed sidebar moves the box into
`#chat-notifications`, a grid with no background, over the canvas; the bar
carries its own glass (on `::before`, so its clip never clips the picker), and the
grid rule gives it a row. It repaints only when its markup changes, or every hook
storm replays the tone slab's slide. Model and markup
are pure (`model.mjs`, `render.mjs`), which is what the preview drives:
`node tools/roleplay-chat-preview.mjs && node tools/preview-server.mjs`, then
`/.preview/roleplay-chat.html`. Foundry's own log and box need a live session.
See `docs/ROLEPLAY_CHAT.md`.

**When touching Chat Cards** (`features/chat-cards/`, `styles/chat-cards.css`,
`lang/chat-cards.en.json`), re-run its check, plus `roleplay-chat-check` and
`stream-check` if the head of a Roleplay Chat line or the stored content moved.
Everything it covers fails silently:

```bash
node tools/chat-cards-check.mjs
```

Zero problems required. Five things are worth knowing before you change it.

**Taken over at draw time, never rewritten** (docs/adr/0021-chat-cards.md). The
card root goes before `.message-content` and PF2e's own buttons are moved into
its slots, because PF2e binds its listeners to its own elements; nothing stored
changes, so the stream still reads the stored content. Privacy is `read.mjs`'s
alone: a field the viewer may not see is not in the model.

**A Target Row presses PF2e's own button** with `game.user.getActiveTokens`
answering that row's **TokenDocument** (`UserPF2e` answers with documents, and a
placeable throws inside `applyDamageFromMessage`). PF2e reads the selection
before its first await; the check pins both in PF2e's bundle.

**Every suite flag is read through `ownFlag`.** `cc.targets`, `cc.turn` and
`cc.appliedFrom` are written through update paths, which store a dotted key
nested; a bare `flags[SUITE_ID]["cc.targets"]` reads nothing and every card
draws without its rows. The check refuses one.

**Nothing is drawn before `ready`**: the env is partial then and
`ui.chat.render()` does not redraw a message, so `onReady` redraws the log
(`redrawAll`). A feature's strip on a PF2e card ships its section form under
`.glcc-card` (docs/adr/0020-chat-cards-sections.md).

**Flatfinder's competence band says the total**, so `read.mjs` puts
`card.competence` in the model only beside `card.roll` (a sealed card has
neither, the stream login's included), and a natural's chip only where the die
is shown. The host passes the badge setting (`env.competence`) and nothing
else; the renderer calls Flatfinder's pure `competenceSectionHTML`, and the
section's rules are Flatfinder's, under `.glcc-card`. Beside a Degree the band
is a section under it; with no Degree to show (no DC: a competence check,
Treat Wounds) the stamp says the band, on steel. It is hidden while the card
is pending and moves only under `.glcc-landed`; the check pins all of it.

**Merge and Split are the only writes to the log** (`merge.mjs`, docs/adr/0022-chat-cards-merge.md).
A merged message is one DamageRoll with one instance per type (persistent apart, its larger
formula kept) and its sources stored whole in `cc.merged`; a PF2e Toolbelt merge reads the same.
The offer is retested at the press. Both writes delete first (the server's all-or-nothing batch is
the lock against a double merge) and put the originals back by id if the create fails. A merge
keeps `degreeOfSuccess` (critical-hit immunity reads it) and its sources' roll notes, once each (PF2e stores
them only in the flavour, and Stunning Blows' save is one), never widens an audience, and is refused
for rolls `mergeConflict` names (different bypass; a critical beside a hit with precision). To see it:
`node tools/chat-cards-preview.mjs && node tools/preview-server.mjs`, then
`/.preview/chat-cards.html` (`as=gm|player|stream`, `w`, `compact`, `pending`, `merged`,
`comp=all&bands=1` for the competence cases).
Apply, Roll save, Undo, Merge and Split need a live session.

**How a roll was made is read off what PF2e stored when it was made** (`working.mjs`): the trait
row from the flavor's `.tags.traits` or an item card's header (never `context.traits`, which holds
the action's traits alone), the modifiers from `flags.pf2e.modifiers`, a damage roll's parts from
its `options.damage`, and the opposed DC's modifiers from `cc.dc`, which core records from PF2e's
`Check.roll` at creation (docs/adr/0026-chat-cards-dc-modifiers-at-creation.md; PF2e stores only
the DC's number) and carries across a PF2e reroll. A Decisive Modifier (circumstance, status or
untyped; never ability, proficiency, item, the NPC lump `base` or
pf2e-flatten's Flattened Level Proficiency) is tested re-stacked as PF2e
stacks, and it and the DC's modifiers are in the model only where the margin is shown: naming one
tells how close the roll came. A modifier's `type` is not a damage type (a part's is `dtype`).

**What a row took and why is PF2e's** (`iwr.mjs`). The number is the `damageTaken` PF2e passes
to its own actor update, caught in `preUpdateActor` and stored on the `cc.appliedFrom` tag; the why
is the IWR list PF2e writes into its applied message (`.iwr[data-applications]`) and nowhere else,
shown to a player only where PF2e's `data-visibility` says all or their party truly knows the
creature's Creaturedex Defense section. Nothing restates `applyIWR`; the GM's pre-apply hint only
asks PF2e's own `test()`, so it carries no number. Saves link to whatever called for them (a cast,
an action card's inline save link, or the damage itself), and beside PF2e Toolbelt the rows read its
flag (`toolbelt.mjs`): its saves post no message. See `docs/CHAT_CARDS.md`.

**When touching Diorama** (`features/diorama/`, `styles/diorama*.css`,
`templates/diorama/`, `vendor/three/`), re-run its check. Everything it covers
fails silently:

```bash
node tools/diorama-check.mjs
```

Zero problems required. Four things are worth knowing before you change it.

**The 2D canvas is the truth.** The view never decides who sees what. Token
visibility is `token.isVisible`, and light and vision are baked in world space
from Foundry's own polygons (its render textures are screen-space and cannot be
projected). Height occludes sight because `HeightSweepPolygon` replaces the
sight and light backends and wraps `DetectionMode#_testLOS`
(docs/adr/0002-height-sight-backend.md); it stands down if another module
already owns a backend.

**Elevation is written, cover is not.** A token's elevation is the ground under
its footprint plus its `dio.altitude`, written per waypoint in the same move. A
cliff above the step height costs Infinity for `walk` and is allowed for
`climb`. Falls and cover are shown, never applied.

**Terrain is one forced replacement.** `dio.terrain` is keyed by Level id and
written only through `TerrainStore.write`; a plain nested update merges and a
cleared cell survives. Read it through `liveTerrain()`. Difficult terrain is a
native `modifyMovementCost` Region, written on Save.

**The renderer is pure.** `render/` reaches no `game`, `canvas` or `foundry`,
renders on demand, binds `Budget.ladder("diorama", SHED_ORDER)` and registers
its context with `Surfaces`. That is what the preview drives:
`node tools/diorama-preview.mjs && node tools/preview-server.mjs`, then
`/.preview/diorama.html`. The sight backend, movement and the editor need a live
v14 session. See `docs/DIORAMA.md`.

**The view redraws two other features, and draws only what they decided.**
Target lines are the ones `stream-targets` announces on
`TARGETS_HOOKS.linesChanged`, in the colour it announces. The listener is wired
at init, because lines are announced when targets change, not when the view
opens. Conditions ring the base (`dio.effects` "halo") the way PF2e Effects
Halo rings a 2D token, so PF2e effects that show on the token join them there.
Bars are the 2D canvas's own (`view/bar-layer.mjs`): Resource Bars' projected
host when that feature is on, Foundry's `token.bars` graphics when it is off,
and who sees one is `token.bars.visible` with the 3D hover bridged to the 2D
token. Never draw a bar in the plate or the snapshot; a lookalike drifts from
the 2D rules silently. Nothing of the view is pinned on the board: its way in
and its tools are Token Controls tools (`VIEW_TOOLS`), and the stream's 2D/3D
switch rides stream's extension slots (`stream-bridge.mjs`). Occluders open
around figures through `dioSeeThrough`, called first in every occluder's
`main()`; a new occluder program without it hides figures again, and the check
pins the list.
Before touching `render/`, load the `diorama-craft` skill: one sun, contact
shadow first, hairlines in device px, damped motion, no runtime program
variants.

**When touching Mythic GME** (`features/mythic-gme/`, `styles/mythic-gme.css`,
`lang/mythic-gme.en.json`), re-run its check. Everything it covers fails
silently: a Fate Chart cell one band off is a plausible answer, a Random Event
rule that misses 99 never says so, a runtime-built key prints itself:

```bash
node tools/mythic-gme-check.mjs
```

Zero problems required. Three things are worth knowing. **The bundled meaning
columns are misnamed** (`MEANING.action1` is Actions Table 2, `descriptor2` is
Locations, Actions Table 1 is absent); `catalog.mjs` is their only reader, and
Table 1 comes only from a GM-linked RollTable. **Rolls never leave the client**
until the GM posts a card through `chat.mjs`, whose whisper leaves the stream
login off; the log and the lists are client settings. **Log entries store dice
and keys**, and pre-remake string entries are kept as `legacy`. The model and
markup are pure: `node tools/mythic-gme-preview.mjs && node
tools/preview-server.mjs 8983`, then `/.preview/mythic.html`. See
`docs/MYTHIC_GME.md`.

**When touching Destiny Dice** (`features/destiny-dice/`, `styles/destiny-dice.css`),
re-run its checks. Everything they cover fails silently:

```bash
node tools/destiny-dice-check.mjs
node tools/insight-destiny-motion-check.mjs
```

Zero problems required. Three things are worth knowing before you change it.
**There is one road to a fate**, `applyFate()` in `apply.mjs`: the dialog
switch only adds a roll option, and nothing patches `Check.roll`,
`rerollFromMessage` or hooks `pf2e.reroll` (each was a second die on one
check). **The die is baked from the face table**: `glyphs.mjs` is one geometry
for the chat SVG and the DSN raster, the bump map is DSN glass's transmission
mask, and Die Glow 0 sends no emissive, since DSN ignores an intensity of 0.
**The Animation Style scales the reveal only**; it never writes
`--gl-motion-scale`. To see it: `node tools/destiny-dice-preview.mjs && node
tools/preview-server.mjs 8981`, then `/.preview/destiny.html` (`view`,
`preset`, `tier`, `glow`, `checks=1`). See `docs/DESTINY_DICE.md`.

**When touching Spellsprite** (`features/pf2e-fx/`, `styles/pf2e-fx.css`,
`diorama/integrations/spellsprite.mjs`), re-run its checks. Everything they
cover fails silently:

```bash
node tools/fx-check.mjs
node tools/fx-semantics-check.mjs
```

Zero problems required, plus `diorama-check` if the mirror or the sims' shape
moved, and `node tools/fx-coverage.mjs` after any change to `semantics.mjs`
(it rewrites `docs/SPELLSPRITE_COVERAGE.md`). Four things are worth knowing.
**Privacy is `read.mjs`'s alone**, with pf2e-odds' `seesTruth`,
`reachedPlayers` and `metagame` imported, never restated: a message the viewer
cannot read plays nothing, and without the truth every impact is the neutral
`hit`, because a crit's frames tell the table the result. **Everything else is
pure and seeded** (no `game`, `canvas`, `foundry`, `ui`, `Hooks`, `PIXI` or
`Math.random`), seeded by message id, so every client draws one fireball.
**Areas are a wave, not particles** (`area.mjs`): per-pixel timing from the
area's own metric, a 4×4 scar grain, never fine dither. **The 2D canvas
texture is resized through `base.resource.update()` with its frame parked at
1×1 first**, or a shrinking canvas throws. To see it: `node
tools/fx-canvas-preview.mjs && node tools/preview-server.mjs`, then
`/.preview/fx-canvas.html` (judge stills with `seek`; headless Chrome starves
animation frames). See `docs/SPELLSPRITE.md`. Before drawing, resizing or
reviewing an effect, load the `spellsprite-craft` skill: effects read big and
JRPG, and are benchmarked against the pixelfx reference with
`node tools/fx-reference.mjs` (fetched locally, never shipped).

**When touching Creature Scale** (`features/pf2e-scale/`, `styles/pf2e-scale.css`,
`lang/pf2e-scale.en.json`, the benchmark tables in `statsblock-import/benchmarks.js`, or
its seams in `pf2e-rail/host.mjs` and `pf2e-creaturedex/app.mjs`), re-run its check, plus
`pf2e-rail-check`, `creaturedex-check` and `reflavor-check`.
Everything it covers fails silently: a wrong band is a plausible band.

```bash
node tools/pf2e-scale-check.mjs
```

Zero problems required. Three things are worth knowing before you change it.

**One gate, and it is not `isGM`.** Every surface asks `mayRead()` in `live.mjs`: the
feature is on and `seesTruth()` (the stream login holds GM rights and the players watch
it). It writes nothing at all — client settings only, no flag, no world setting, no
socket, no chat, nothing in the Creaturedex ledger — so a player cannot find the scale
in data. The dex's `ledger`, `sections`, `model`, `render` and `store` import nothing
of it; the plate is injected by `app.mjs` after render, from the live actor.

**Printed, not prepared.** `snapshot.mjs` is the only reader of an actor and reads
`_source` plus the Elite/Weak step (+2 on d20 numbers, PF2e's own HP step on the base
level), at `actor.level`. A frightened creature must not drop a band. Damage is PF2e's
own `damage({ getFormula: true })`, averaged by the pure `damage.mjs` (persistent ×1.5).
There is one ruler, the book's (pf2e-flatten keeps numbers printed on disk); marks are
read with `Benchmarks.rawRow()`, never `resolve()`, which flattens under PWoL.

**Two channels.** Lit segments are the band; the tone is how hard it is on the party,
and a weakness never wears amber or red. The book's reasons are quoted verbatim only
where the book has a sentence (`QUOTED` in `view.mjs`). To see it:
`node tools/pf2e-scale-preview.mjs && node tools/preview-server.mjs`, then
`/.preview/scale.html`. See `docs/PF2E_SCALE.md`.

**When touching the PF2e HUD** (`features/pf2e-rail/`, `styles/pf2e-rail.css`,
`lang/pf2e-rail.en.json`), re-run its check. Everything it covers fails
silently:

```bash
node tools/pf2e-rail-check.mjs
```

Zero problems required. Four things are worth knowing before you change it.

**The fixtures are the model contract.** `tools/pf2e-rail-fixtures.mjs` is the
shape the settled view draws, and the readers in `read.mjs` are held to it path
for path; a field the reader drops renders as nothing. The MAP step and the
action economy are **driven** values (`drive.mjs`), so the skill suggestions
that follow MAP join the deck in the host's `compose()`, never in
`readPlayer` — there they make every attack a re-render. The economy is stored
nowhere: a local tally per actor, refilled on a new `id:round:turn` key.

**Every roll uses PF2e's own entry point** (see `docs/PF2E_RAIL.md`).
The HUD supplies the Treat Wounds prompt and the built-in Exploit
Vulnerability choice after a success. `presses.mjs`
lists every handle the view draws; a handle with no branch in `onClick` is a
button that does nothing, so the check walks the markup and the bundle's
action slugs. **The echo obeys the message**: never on the stream login, never
for a blind roll, never for a whisper the viewer is not in; the degree only
under `seesTruth()` or PF2e's metagame results.

**Three host habits that fail without a word.** A `title` becomes Foundry's
tooltip as `data-tooltip-text`, never `data-tooltip`, which renders HTML (item
and macro names are a player's). An Escape that closes a peek or a drawer is
eaten, or Foundry also releases the token and the rail with it. And the Hit
Point field reads a bare number as the new total, never as damage
(`hpEntry`); a change goes through `modifyTokenAttribute`, PF2e's
`applyDamage`.

**Four PF2e facts only a live session showed.** Disposition is
`token.document.disposition` (the placeable's reads as neutral for every
token); an actor with no `flags.pf2e.kineticist.elementalBlast` gets PF2e's
fallback blast with empty MAP labels; PF2e files Chalk and Rations as
consumables, so an item tile needs the `consumable` trait; a hazard's Disable
text is inline syntax (`inlineText`). And a background tab starves
`requestAnimationFrame`, so the refresh carries a timer fallback.

**A call is the GM's sentence, never data** (`calls.mjs`, pure). The GM's Party
checks grid rolls a character's check in secret (`messageMode: "gm"`, no
event) or calls for one: a message on the suite socket to the connected
players, drawn as one press on each rail. It is honoured only when the
server-attested sender is a GM, `readCall` is total, a hidden DC never leaves
the GM's client, and nothing is stored. A call for some of the party is sent to
those characters' players alone (`callRecipients`, one message per player
naming only their own characters), and it is rolled in the mode the GM chose
(`CALL_MODES`: public, gm, blind) through PF2e's `messageMode`. Every skill must stay one press on a
900p screen: a narrow deck's checks rise as a block, never scroll or abbreviate.

**The lang file dies whole.** Foundry expands each language file with
`expandObject`, and a key that is also the head of another (`GLRAIL.deck` beside
`GLRAIL.deck.label`) throws and drops *every* key in it; the check refuses
one. The skin is scoped (docs/adr/0013-pf2e-rail-skin.md), the rail never
mounts on the stream login or beside pf2e-hud, and it hides `#hotbar` and the
player list only while a rail is drawn, from the bottom-left corner. The turn's light (`light.mjs`) is one WebGL2 canvas
stacked *under* `.gph-rail`, which is what keeps its smoke behind the figure
and the cards; it is a pass, never a state, and the check pins its uniforms
and the stacking but cannot compile it, so after touching the shader look at
`/.preview/pf2e-rail.html?light=in&lt=0.3` (and `light=home`). Every moment —
the turn's start and end, going down, on deck, a Hero Point, a dying bead, a
creature's turn on the GM's screen — is decided once, by the pure
`momentsOf(was, now)` in `moments.mjs`, which the host and the preview both
call; never decide one in the host alone. Headless Chrome runs slowly enough
that the frame budget sheds the light, so a live capture there shows nothing
unless the probe overrides `light.ladder.allows`. To see it: `node tools/pf2e-rail-preview.mjs && node
tools/preview-server.mjs`. See `docs/PF2E_RAIL.md`.

**Trauma rides the Hit Points** (`trauma.mjs`, `vitals.tw`), only while
`Suite.enabled("trauma")`: the host loads `trauma/vitality.mjs` lazily and
hands its reading to the pure reader, which restates no rule. Under a ceiling
the numeral is over the whole maximum and `vitals.hp.cap` is the ceiling, so
low is read against the cap. The newest Trauma event is kept out of
`shapeOf`: a Severe Blow's beat must land on the rail the Trauma just redrew.
It is new when it follows the last rail's event in the log (`after`), never by
its time. `playMoments` needs `t` from the host for the tag's words. Its
fixtures (`TRAUMA_CASES`) are held to the shipped Trauma readers by the check.

**Battle Medicine and Treat Wounds** (`core/pf2e-medicine.mjs`,
`core/pf2e-treat-seam.mjs`, `pf2e-rail/medic.mjs`, `pf2e-rail/medicine.mjs`,
`pf2e-rail/treat-*.mjs`, `flatfinder/healing.mjs`, `flatfinder/treat-wounds.mjs`)
are pinned by `node --test tests/pf2e-medicine.test.mjs`.
Three things fail silently. **Every road is PF2e's `treat-wounds` action**,
wrapped once on its variant's prototype: a press that calls anything else
skips the immunity and Flatfinder's competence check. **The immunity is per healer**
(the `med.immunity` flag, matched by the healer's uuid: two unlinked tokens of
one creature share an id), and only the patients a suite road names get one;
guessing from targets on a sheet roll writes it on the wrong creature. The GM
writes for a player only on a patient the check aimed at, and only as many as
it treats (`onAsk`): one message is one immunity, or Ward Medic's cap.
**Every surface asks `ffHealingOn()`** for Flatfinder's table (the Medic's
`m.ff`, the window's `flatfinder`), or it prints DCs Flatfinder never rolls. While the HUD
runs its own Treat Wounds window answers in PF2e's prompt's place
(`setTreatPrompt`); its answer must stay PF2e's `selection` shape, or PF2e
rolls nothing and says nothing. Battle Medicine is the rail's own (any
character with the feat), never a class kit.

**When touching the PF2e HUD's class kits** (`features/pf2e-rail/kits/`,
the CLASS KITS section of `styles/pf2e-rail.css`, `assets/pf2e-rail/kits/`),
re-run their check and the rail's:

```bash
node tools/pf2e-kits-check.mjs
```

Zero problems required. Three things fail silently. **PF2e's
`ammunition.remaining` is the room left, not the rounds**: the chamber counts
the loaded rows, and a fired round stays attached at quantity 0. **A form
shift writes only `FORM_FIELDS`**: the weapon keeps its id, runes and every
rule bound to it, so never replace the weapon with a copy. **Panache is
written by one client** (`writesFor`), after `diceSettled`, never from the
stream login. **Exploit Vulnerability** uses pf2e-thaum-vuln when its API
is present. Only that path requires a GM. The built-in path writes one
`ph.exploit` effect on the owner. Test the original target after retargeting,
the Strike and recipient predicates, all four degrees of success, and
cancellation before and after the roll. Both paths run `evGuard` before
rolling and spend frequency only after a check. A reflection is written by the authority GM alone, who
re-derives the owner, the mirror and the reach. Every `data-kit` verb needs a branch in `kitPress`. To see
them: `/.preview/pf2e-rail.html?kit=…`. See `docs/PF2E_RAIL.md`.

Dedication tabs (`kits/dedication*.mjs`, the thralls in `kits/thralls.mjs`)
sit beside a kit, never inside it, and `pf2e-kits-check` pins them
(`tools/pf2e-dedications-pins.mjs`). Two things fail silently. **A thrall is
written by the authority GM alone**, from the attested sender, re-checking
ownership, range and the square; a write anywhere else is a player placing
tokens. **The thrall NPC carries only the trait's fixed statistics**
(`THRALL_TRAIT`: level −1, 1 HP, Speed 15 ft, its immunities; no AC or saves,
since it fails every check): Strike and Escape are the caster's spell attack
rolls with MAP (`thrallStrike`), so nothing of a campaign ships in this public
package.

A running Foundry server rewrites `packs/flatfinder`'s LevelDB files; never
commit those.

**When touching Trauma** (`features/trauma/`, `styles/trauma.css`,
`lang/trauma.en.json`, or the Trauma seams in `resource-bars/trauma.mjs` and
`pf2e-rail/trauma.mjs`), re-run its check, plus `resource-bar-check` and
`pf2e-rail-check`. Everything it covers fails silently: a ceiling a tenth off
is a plausible number.

```bash
node tools/trauma-check.mjs
```

Zero problems required. Four things are worth knowing before you change it.
**`rules.mjs` is the rule** (pure); the glue never decides a number. **The
flags keep Trueworld's keys** (`tw.trauma`, `tw.eventLog`): the live campaign
stored its counts there, and a renamed key forgets them all; settings are
`trauma.`. **Only the authority writes** (`isAuthority()`, a GM who sees the
truth): the client that applies damage only tags PF2e's own update
(`options.glTrauma`, from the `applyDamage` wrapper and `preUpdateActor`), and
the authority decides in `updateActor` on PF2e's `damageTaken`, from its own
record of the Hit Points before. A player's critical is re-derived from the
chat message the tag names (fresh, naming this character, one Severe Blow per
message per character), never taken from the tag. **The ceiling is prepared
data**: `vitality.mjs` `sealPrepared` records PF2e's maximum, then sets
`hp.max` to the ceiling (so PF2e's own healing and `_preUpdate` stop there)
and lowers `dying.max` by what Trauma-Doomed adds; a write that raises the
ceiling writes the Hit Points in a second update. To see the strip, the cards
and the rest window: `node tools/trauma-preview.mjs && node
tools/preview-server.mjs`, then `/.preview/trauma.html`. See `docs/TRAUMA.md`.

**When touching Solo Monsters** (`features/pf2e-solo/`, `styles/pf2e-solo.css`,
`lang/pf2e-solo.en.json`, `core/rail-decor.mjs`, the rail's `railApi`, or the
solo seams in `statsblock-import/importer.js` and `flatfinder/encounter.js`),
re-run its check, plus `parse-check --samples`, `flatfinder-check` and
`node --test tests/initiative-cutline.test.mjs`. Everything it covers fails
silently: a pip too generous is a plausible fight, and a hidden weak point
named in a player's markup is a spoiler nobody reports.

```bash
node tools/pf2e-solo-check.mjs
```

Zero problems required. Four things are worth knowing before you change it.
**The gauge and Broken are the rail's**: the feature writes `init.breakGauge`
only through the rail's api (`setBreakGauge`, `applyGuardBreak`,
`clearGuardBreak`), and a phase that resizes the gauge never clears Broken.
**The rail never imports the feature**: a solo reaches its card through
`registerRailDecor` (size, classes, kicker, strip), asked per card and never
for a mystery or ad hoc one. **The cap is per action**: one action or effect
takes at most one pip (two on a critical), keyed by the message the Strike and
its damage share; a condition within `EFFECT_FOLLOWS_MS` of a hit on the same
weak point is that hit's effect. **Privacy is the models'** (`view.mjs`): a
player's or the stream's strip model carries no name, icon or hint of an
unfound weak point, no private state and no recharge, and every surface asks
`seesTruth()`. Only the authority writes (`isAuthority()`); damage is read as
Trauma reads it (a tag on PF2e's own update, decided on `updateActor`), and
every phase records its inverse in `solo.applied` so Undo and Reset restore it.
The grammar is one parser (`grammar.mjs`) for the importer, the profile window
and the check. Boss Creatures is legacy (docs/adr/0032-solo-monsters.md); a
creature marked both counts the larger XP factor once. To see it:
`node tools/pf2e-solo-preview.mjs && node tools/preview-server.mjs`, then
`/.preview/solo.html` (`as=player|gm|stream`, `panel=console|prompt|profile`).
See `docs/SOLO.md`.

**When touching the shared frame budget or any feature's shedding**
(`core/budget.mjs`, `core/gl-surfaces.mjs`, `core/pan.mjs`, any `SHED_ORDER`,
any suite WebGL context, any backdrop blur), re-run its check. Everything it
covers fails silently:

```bash
node tools/budget-check.mjs
```

Zero problems required. Three things are worth knowing before you change any of it.

**There is one frame clock.** Shedding is `Budget.ladder(id, SHED_ORDER)` in
`core/budget.mjs`, never a private rolling average. A second clock sheds on its
own schedule while every other ladder says the table is fine, and the check
refuses `x = x * 0.9 + dt * 0.1` in any feature. The budget is always imported
and always works, running the shipped 22/15 ms policy (`LOCAL_POLICY`). Never
make a feature branch on whether something has changed the policy.

**A feature that animates on the canvas without input claims motion.** It calls
`Budget.claimMotion(id, true)` while it does (resource bars and PF2e areas
already do), so anything that lowers the idle rate can tell the canvas is not
idle.

**A WebGL context the suite owns is registered with `Surfaces`,** and the
feature calls `use()` before each draw so a context released while idle is
rebuilt first. A lost context stays lost on its canvas, so a rebuild needs a new
canvas. Every backdrop blur is written against `--gl-blur` / `--gl-glass-k`
(DESIGN_SYSTEM.md rule 9), never bare pixels. The check requires both.

**When a feature shows what a roll came to** (a total, a degree, damage taken off
a bar, a chance that narrows), it waits for `diceSettled(message)` in
`core/dice-wait.mjs` first. Foundry announces a message seconds before Dice So
Nice's dice stop, so anything drawn from `createChatMessage` at once gives the
roll away. Never call `waitFor3DAnimationByMessageID` directly: asked from a
hook that runs before Dice So Nice's own it answers "nothing is rolling", and its
promise can fail to settle, which is why the helper yields a task first and
races a timeout. `pf2e-rail-check` drives the helper and pins its four callers
(the PF2e HUD's echo, chip damage, the Odds ledger, Critical).

**When touching CSS**, additionally confirm you have not reintroduced any of the
drift this design system exists to prevent — a raw hex that duplicates a token,
a raw `rgba(255,255,255,…)` veil, a network `@import`, a second `@font-face`, a
duplicate `gl-*` `@keyframes`, a foundation token redeclared outside
`gl-tokens.css`, or a self-referential custom property (`--x: var(--x)`, which
is invalid and silently does nothing):

```bash
grep -rnE "^\s*@(import url\(['\"]?http|font-face)" styles/ | grep -v gl-fonts.css
```

```bash
grep -rhoE '@keyframes\s+gl-[A-Za-z0-9_-]+' styles/ | sort | uniq -d
```

## Don't

- Don't add a build step, bundler, or transpile — Foundry consumes the source.
- Don't register anything under an id other than `gluniverse-foundry-modules`.
- Don't rename existing i18n keys or CSS class prefixes (breaks migration/world data).
- Don't move side effects to import time in feature adapters.

## Agent skills

Shared agent skills (the mattpocock set, impeccable and its agents, animation, three.js) come from the
studio home repo `~/gluniverse-home` (gluniverse-studio/gluniverse-home), linked user-wide by its
`scripts/link-skills.sh`. Skills about this repo (`diorama-*`, `spellsprite-craft`) stay in `.claude/skills`.

### Issue tracker

Issues live as GitHub issues on `gluniverse-studio/gluniverse-foundry-modules`, via the
`gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical roles, each label string equal to its name (`needs-triage`,
`needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See
`docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` plus `docs/adr/` at the repo root, read alongside
this file and the per-feature `docs/*.md`. See `docs/agents/domain.md`.

**When touching PF2e Custom Statuses** (`features/pf2e-status/`, the importer
integration or the picker), run:

```bash
node --test tests/pf2e-status.test.mjs
node tools/parse-check.mjs --samples
node tools/reflavor-check.mjs
node tools/pf2e-solo-check.mjs
```

In PF2e, import the basic sample and target an unlinked creature. Apply
Breath Weapon from the sheet and chat. Check both recipients and AC, then
change counts and remove the effect from the top-right panel. Verify one
colored badge per status with and without PF2e Effects Halo. Check that a
hidden effect stays out of player and stream views, and that export still
contains Heat 3 after spending it.

**When touching Faster PF2e** (`features/pf2e-speed/`), or after a PF2e
update, run:

```bash
node --test tests/pf2e-speed.test.mjs
```

It was written against PF2e 8.7.2. Compare `EncounterPF2e#resetActors` and
`#_onUpdate`, `ActorPF2e.updateDocuments` and `generateItemName` with that
version first: each wrapper repeats part of what they do. Then advance a turn
in a fight of ten or more. The new and previous combatants must have
`self:participant:own-turn` right at once, and a second later every
combatant's roll options must equal what `actor.reset()` gives. Close a sheet
after typing in a field, and the change must save.
