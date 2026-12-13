# PF2e Spellglass Areas

Spellglass is the GLUniverse Suite's presentation layer for PF2e Regions,
placed spell areas, token emanations, and live auras. PF2e and Foundry remain
authoritative for geometry, coverage, line of effect, visibility, targeting,
and aura membership.

## Visual contract

PF2e supplies the coverage. The same tactical view stays visible during
placement, casting, inspection and play.

### Compositing

1. `render/outline.mjs` traces covered cells including holes, or follows the
   analytic shape on a gridless map. Blocked cells receive a dark hatch.
2. `render/area.mjs` uses PIXI Graphics to draw a light tint, grid seams and
   a fine boundary. The material selects the colour. The centred source mark
   uses a different set of arcs for each function.
3. Inspection raises the token marks and measurements. GM profile swatches
   show the function motif, colour pair and rim.
4. A slim ink keyline keeps the edge legible on bright and dark maps.
   It follows the grid staircase exactly. Stroke geometry rebuilds past a
   six percent zoom change. Small arcs mark affected tokens at their sides
   and leave HP and portrait space free. The overlay carries no opaque fill.

### Motion and quality

The cast uses the shared animation clock for an edge highlight. The full
footprint is visible from frame one. Motion reduction suppresses the moving
edge and idle alerts. Budget pressure sheds marks, rim animation, idle
motion, secondary marks and glow. Fill, seams and boundary remain visible
at every tier. Static effects stop requesting frames once settled.

## Classification

Automatic classification consumes structured PF2e/Foundry evidence only:

1. explicit presentation data;
2. curated structured slug profiles;
3. item damage instances and traits;
4. origin roll options and resolved originating item data;
5. live aura traits, audience, and events;
6. recognized Region movement behaviors;
7. source type and authoritative area shape.

Description prose is never parsed. Ties are deterministic. Low-confidence
results use neutral visuals and expose **Needs classification** only to GMs.
Placed automatically classified Regions freeze a semantic snapshot when
committed; live auras continue to resolve from their source.

## Stored Region flag

Schema-v2 data is stored at:

```text
flags.gluniverse-foundry-modules.aoe.presentation
```

The normalized shape is:

```js
{
  schema: 2,
  mode: "auto" | "profile" | "custom" | "native",
  profileId: "builtin:..." | "world:...",       // profile mode only
  snapshot: { semantics: {}, confidence: "high", evidenceVersion: 1 },
  overrides: { semantics: {}, appearance: {} },  // sparse
  label: { mode: "inherit" | "custom" | "hidden", value: "" }
}
```

`native` restores Foundry/PF2e presentation for one Region. Scene configuration
also offers a scene-wide native-presentation opt-out.

## Labels and measurements

Inherited identity resolves from the originating spell, action, feat, feature,
item, or reliable aura name, then from the Region name. A Region placed from
Fireball therefore displays **Fireball** automatically. A custom label overrides
it; hidden is an explicit blank and never falls back.

Measurement summaries use Scene grid size, distance, units, and Region shape
data. They appear contextually while a Region is inspected, hovered, or edited:

```text
20 ft • BURST
60 × 5 ft • LINE
20 ft • CONE • 90°
20 ft • EMANATION
20 × 20 ft • SQUARE
```

Unsupported shapes receive identity only; Spellglass never invents dimensions.
Labels use screen-space scaling and bounded collision avoidance.

The label (`render/plate.mjs`) pairs the function’s glyph with the name on
the rules edge. The name holds its baseline while inspection opens a separate
measurement strip above it when measurements are enabled. Both faces are bundled (`Google Sans Flex`, `JetBrains Mono`), and
the host rebuilds labels once the fonts load, so the first frame's fallback
metrics never stick.

## Profiles and authoring

The suite ships 24 immutable built-in profiles covering all twelve functions.
GMs can manage reusable world profiles from Module Settings:

- create, edit, duplicate, import, and export;
- delete only when no Region still references the profile;
- keep Regions linked so edits propagate;
- detach a Region to materialize the profile into custom semantic overrides.

The manager edits a draft: Add, Duplicate, Remove and Import change the page,
and only Save writes the world setting, so nothing typed is lost. Each profile
card carries a colour swatch with a function sample
(`render/swatch.mjs`), repainted as its fields change.

The Region configuration sheet is preset-first and includes automatic evidence,
confidence, advanced semantic axes, optional intensity/treatment/body-palette
overrides, label mode, and native opt-out, with a live swatch of the result.
The dedicated creator offers a row of five shapes, with a width field for
lines and a selection hint for emanations. It uses the same built-in profiles
and swatch. The profile list exposes the function, material and behaviour on
a summary line that opens the editing controls. Adding or duplicating a
profile opens the new entry.

## Geometry and fallback

Square grids use PF2e's covered-cell offsets and line-of-effect collision split.
Gridless circle, cone, emanation, rectangle, and actual-width line primitives
are traced from their analytic shape. Token emanations preserve the source footprint
from Small through Gargantuan and translate their cached mask rigidly during
movement.

Hex, polygon, ring, rotated rectangle, hole, and multi-shape cases that do not
have an exact active backend remain visibly native. A render or presenter
failure restores that Region's native nodes without affecting
other effects.

## Performance settings

- `aoe.motionTier` changes temporal motion only.
- `aoe.intensity` selects subtle, balanced, or cinematic spectacle.
- `aoe.quality` is automatic, low, medium, or high.
- `aoe.maxConcurrent` is the hard client safety ceiling; overflow stays native.

Automatic quality follows the shared frame budget; low and medium set a
minimum shed level. Priorities are inspected Regions,
attached effects, live auras, on-screen effects, then stable creation order.
No tier removes tactical boundaries, covered cells, or settled function marks.

## Migration

Legacy `aoe.style` and `aoe.suppress` flags are converted once by a GM. Before
writing, Spellglass displays affected/warning counts and downloads a JSON backup
containing versions, settings, UUIDs, original flags, converted flags, and a
timestamp. Writes are chunked by Scene and stop on the first failure. Conversion
is deterministic and idempotent; labels, explicit blanks, colors, and native
opt-outs are preserved.

## Public API

Available at `game.modules.get("gluniverse-foundry-modules").api["pf2e-aoe"]`:

```js
classify(source, options)
resolveProfile(regionOrSource, options)
pulse(effectId, options)
registerProfile(namespace, profile)
unregisterProfiles(namespace)
reconfigure()
```

Profile registration is session-scoped. The API rejects unknown semantic IDs
and exposes no remote textures, arbitrary GLSL, visibility override, or
mechanical coverage input.

## Validation and preview

```bash
node tools/pf2e-aoe-check.mjs
node tools/pf2e-aoe-preview.mjs --out=.preview/aoe.html
node tools/preview-server.mjs
```

Serve the preview from the repository root (`/.preview/aoe.html`); a
`file://` page does not run its module. It imports the shipped renderer, look
tables and data adapter and builds its areas from fixture Regions through the
real `regionGeometry()` / `regionCells()`. Query parameters for headless
stills: `sheet=functions|profiles|materials|shapes|ui`, `floor=dark|bright`,
`zoom` (0 fits the sheet), `shed=0..5`, `motion=0`, `inspect=1`, `seek=<ms>`,
`pulse=<ms>` and `release=<ms>` (a beat or a dissipate, seeked);
`window.__aoeSeek(ms)` advances a paused clock. `sheet=ui` renders the shipped
profile manager template, Region config section and creator form with
`styles/pf2e-aoe.css`. Judge on both floors: a pattern that reads on a dark
map can vanish on a bright one.

The check tool covers controlled vocabulary, every semantic axis, deterministic
ties, profile precedence, inherited/custom/hidden labels, migration mapping and
backup shape, PF2e coverage, gridless fallback, line width, token emanation
sizes and movement, aura adaptation, look distinctness, pattern and outline
geometry, renderer purity, the shed gates, and renderer restoration contracts.
