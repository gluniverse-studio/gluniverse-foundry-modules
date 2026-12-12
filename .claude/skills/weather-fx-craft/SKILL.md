---
name: weather-fx-craft
description: "Use when making, retuning or reviewing the GLUniverse time HUD's procedural weather, Weather Editor layers, Hex Flower conditions, or collapsed Tension Clock weather. Covers authoring recipes, adding shader looks, motion, performance and visual checks."
---

# Weather FX craft

Read `docs/TIME_TRACKER.md` and the weather section of `docs/feature-checks.md`.
Work in `scripts/features/clocks-tracker/`. Keep the HUD focused on the sky,
air and precipitation. Leave terrain, scenery, maps and combat effects out.

## Compose a condition

Start with one identifying motion. Rain should read from the slope, broken
streaks and splash timing, even in grayscale. A blizzard should have gusts
that obscure the far flakes. Check the silhouette at chip size first, then
use the bar's width for slower swells, shafts of light or distant particles.
Keep the two text areas legible at peak brightness and the central dial clear.

1. Start from a library kind in `weather/presets.js`. Keep its saved key,
   archetype, label and hazard semantics. Overlay changes are visual only.
2. For a reusable stack, add an array in `weather/fx/recipes.mjs` and a
   matching `GLCT.weather.recipe.<key>` in `lang/clocks-tracker.en.json`.
   Recipes replace the overlays. Existing hexes own their saved values.
3. Order up to three overlays from back to front. Use normal for coverage,
   screen for light on textured air, and add sparingly for tiny hot details.
   Separate their scales, speeds and depths. Tune against both daylight and
   darkness. Keep at least one recognizable shape in a still frame.
4. Check `FX_RANGES`, `BLENDS` and `normalizeLayers` in `weather/fx/looks.mjs`.
   A speed of zero freezes a layer. Zero opacity skips its draw. Use six-digit
   hex tints. Avoid nested layers and per-frame random numbers.

For example, put these overlays over fog for a cold night with sparse lights.

```json
[
  { "archetype": "frost", "intensity": 0.6, "opacity": 0.55, "blend": "screen", "tintParticle": "#c6eeff", "tintGlow": "#579ccf" },
  { "archetype": "fireflies", "drift": "rise", "speed": 0.55, "scale": 0.8, "intensity": 0.2, "blend": "add", "tintParticle": "#ffe2ac", "tintGlow": "#d38446" }
]
```

## Build a new material

- Add the stored name to `WEATHER_ARCHETYPES` in `const.js`, its localized
  `GLCT.weather.arch.<name>`, and an `ARCHETYPE_LOOK` entry. Use `KIND_LOOK`
  for a library variant. Retargeting its archetype must override the variant.
- Supply `vec4 weather(vec2 p)` in `skies`, `precipitation`, `phenomena` or
  `optics` under `weather/fx/`. Coordinates start at top left in scaled CSS
  pixels. Use `H` for host-relative shapes, `px` for antialiasing, and
  `ink` and `over` for premultiplied colour. The final shader applies opacity.
- Animate with `cycle` and `wave`. Use whole repeats of the eight-cell noise
  lattice or the 16-cell particle lanes. Check every octave at the loop seam.
  Gate expensive secondary work with `depth` or `haze`. Preserve the main
  shape as quality drops. Keep lightning on the shared storm envelope.
- Keep `fx/` independent of Foundry. Use the existing surface, frame loop and
  WebGL2 context. Restore blend state for the clock's heat. Use only the public
  Watch for lighting. Respect the in-app motion tier and ambient pause.

## Verify

Run `node tools/weather-fx-check.mjs` and the relevant clock and budget checks
in `docs/feature-checks.md`. Generate the local fixtures with
`node tools/weather-fx-preview.mjs` and `node tools/time-tracker-preview.mjs`.
Inspect real WebGL output, including the console, because Node checks source
and model behavior only.

- Inspect `/.preview/weather.html?only=fog,frost,ice&seek=12` at both sizes.
- Compare `/.preview/time.html?wx=fog&recipe=ice&h=22` with `h=6`, `gm=0`,
  `collapsed=1`, `motion=0` and `nogl=1`. Remove `seek` to judge pacing.
- In `view=wxeditor`, apply a preset, edit a nested slider, change order,
  mute and duplicate layers. Check the live canvas and the saved JSON.
