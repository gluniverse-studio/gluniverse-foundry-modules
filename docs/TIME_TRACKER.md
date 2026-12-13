# Time tracker: the HUD and the weather effects

The time engine (`clocks-tracker`) draws one bar at the top of the screen, cut
round a dial: the date and the weather on the left wing, the Watch and its Light
on the right, and the dial between them. One weather field spans both wings.
The collapsed clock shows the same condition in its hub. The Tension Clock
(docs/TENSION_CLOCK.md) has six sockets, seated dice and a GM-only hand. With
Tension switched off, six broad Watch plates fill the dial and the sockets and
sixth-die warning disappear.
A campaign that does not use the Tension Clock can switch that day dial off too
(Module Configuration, Time HUD → Day dial, `timeHud.dial`): the bite closes and
the HUD is the bar alone, which cannot collapse. The switch is read only while
the Tension Clock is off; its dial is always drawn while it runs
(`GlctHud#hasDial`). Preview: `/.preview/time.html?tension=0&dial=0`.

Who sees what: the GM reads the minutes, the dice and the odds and has the
controls under the bar (Time Passes, Risky, Dangerous, the Hour/Day toggle and a
menu with the steps, next Watch, set time, the mission, the calendar, the glitch,
the scene's default clock, hiding the HUD on this scene, the scene's
Complication tables and Take back). Players and the stream login see the date,
the weather, the Watch, the Watch to come, the dial and the tabs (today's
events, the next one, the mission as a Watch or a day count), never a time or
the odds. The old `ct.hudVisibleToPlayers` switch is no longer read: the HUD is
on every screen, and a GM hides it per scene from the menu.

Delving mode (a turn counter with degrading resources and a delve atmosphere on
the right of the bar) was removed with the Tension Clock
(docs/adr/0017-tension-clock-replaces-delving.md). Its resources are converted
once into Resource Trackers pools (docs/RESOURCE_TRACKERS.md).

## The day

Six Watches of four hours, two of each Light, mirrored about noon
(docs/adr/0016-six-watches-day.md, docs/adr/0027-watches-paired-by-light.md),
in `WATCHES` (`const.js`) and `time-math.js`:

| Watch | Hours | Light |
| --- | --- | --- |
| Dawn | 04–08 | Twilight |
| Morning | 08–12 | Daylight |
| Afternoon | 12–16 | Daylight |
| Dusk | 16–20 | Twilight |
| Night | 20–00 | Darkness |
| Midnight | 00–04 | Darkness |

The day starts at Dawn, 04:00, so a Watch's stretches count from its own start,
not from midnight. The stretch (10 minutes) and the hour stay; the GM steps a
stretch, an hour, a Watch or a day, and *next Watch* jumps to the next boundary.
The HUD names the Watch and its Light on every screen. The dial puts noon at
the top, between Morning and Afternoon, and runs clockwise. The scene tint (opt-in) follows
the Watch: Dawn cool blue-grey, Dusk warm amber, Night and Midnight deep blue,
Daylight clear. The Watch Names menu renames the six; a blank name keeps the default.

The move from the old four-shift day runs once, on the active GM's client, in
`watch-migration.js`: custom names for the four shifts (`ct.shiftNames`) are
dropped with one notice, and a weather walk stepping every shift becomes every
Watch, its period counters re-seeded so the new length is not read as missed
steps. `worldTime` is never touched. `node tools/time-watches-check.mjs` pins
the boundaries, the Light, next Watch, the state and the migration.

## Look

Every surface is Ink and Signal (docs/adr/0012-ink-and-signal-core.md). The
tokens are aliased as `--glct-*` on the feature's own roots in
`clocks-tracker-hud.css` (the bar, the weather window, the framed apps, the chat
cards), never on `:root`. The weather sheet reads those aliases.

At default scale the 728 × 68 px strip wraps a 160 px dial. Extra pinned events
extend the rows below it. On narrow screens the wings stack beside the dial.
Double-click the grip or dial, or focus the dial and press Enter, to switch to
the disc and back. Without Tension, Next Watch and Set time sit beside the steps.
The menu opens upward near the bottom of the screen and Escape closes it.

A diamond moves along a six-step rule to mark the public Watch. Its light and the condition's glow
tint the sky even when WebGL2 is unavailable. Dark ink behind the date and
Watch protects the text during a strike. The red skull marks hazardous weather.
The GM's precise time and odds stay off player and stream views.

## Editing weather

Select a season and hex in the Weather Editor. Pick a base kind or change its
archetype. The base determines the condition's identity, icon tint and hazard
flag. **Layer preset** replaces the overlays while keeping that base. Choose
**Add weather layer** to build your own. Layers draw in numbered order, with
the last layer closest to the viewer. Open a layer to move, duplicate or remove it.
Changes appear in the pinned preview. Save to update the world.

Each hex keeps its existing `effect` object. Optional `effect.layers` contains
up to three flat overlays. Each overlay has an archetype, drift, particle and
glow colours, and a blend mode. Normal covers the layer below, Screen brightens
it, and Add light sums the colour channels. All layers including the base have
the following controls.

| Control | Range | Effect |
| --- | --- | --- |
| Intensity | 0–100% | Material-specific strength or density |
| Speed | 0–200% | Motion rate, with zero holding a still frame |
| Effect scale | 50–200% | Size of features in the field |
| Opacity | 0–100% | Contribution to the stack, with zero skipping the pass |

Speed, scale and opacity default to 100%. Legacy weather data needs no migration.
Presets save as editable layers and travel with the climate JSON. Overlay edits
leave navigation, dice, forecast, temperature and hazard rules alone.

## Rendering

`weather/effects.js` manages surfaces and the frame clock. The modules in
`weather/fx/` are independent of Foundry.

- `looks.mjs` resolves each layer to a shader and uniforms. A library kind can
  use a specialized material while it retains its original archetype.
  `recipes.mjs` contains the six overlay presets.
- `shaders.mjs` supplies noise, lanes, antialiasing and premultiplied colour
  to `skies.mjs`, `precipitation.mjs`, `phenomena.mjs` and `optics.mjs`.
- `renderer.mjs` composites the passes in one WebGL2 context shared with the
  clock's heat. Each surface copies the finished image once. Live condition
  changes fade from one snapshot while only the new sky continues rendering.
- The budget sheds frame rate (60 to 30 fps), far detail, haze, resolution
  and finally motion. Each visible authored layer remains in the still.
  Surfaces pause off screen and release their claims when idle.
- Each layer loops after 64 seconds of its own elapsed time. All storm layers
  on one surface share a strike timer independent of playback speed. Reduced
  motion slows the field and disables strikes and transitions. None holds
  still while retaining updates to the Watch and weather.

See `.claude/skills/weather-fx-craft/SKILL.md` for material and preset authoring.

## Fixed along the way

- A weather change that landed while a player's tab was hidden left the
  layer switched off until the next change, because the paint gated on
  `document.hidden` and nothing repainted on return. The frame loop is
  `requestAnimationFrame`, which a hidden tab does not run, so the gate was
  removed.
- A range event that wraps past the end of the year (last month into the first)
  never matched the days in between, and the calendar view drew its band edges
  wrong at the month boundary.
- A long condition name broke mid-word ("Thunde/rstorm").
- The hex clip path was declared on `:root`; it now sits on the elements that use
  it.

## Previews

- `node tools/weather-fx-preview.mjs [--old]`, then `/.preview/weather.html`:
  every kind, remaining archetype and layer preset at strip and chip size. `?impl=old` shows origin/main's
  renderer, `?seek=12` freezes a frame.
- `node tools/time-tracker-preview.mjs [--old]`, then `/.preview/time.html`: the
  shipped `GlctHud` and the real Tension Clock playback against stubs.
  `?wx=storm`, `arch=frost`, `recipe=omen`, `view=wxeditor`, `collapsed=1`, `gm=0`, `h=19.5` (the hour), `seek=11`,
  `impl=old`, `view=watchnames`; for the clock `face=hourly`, `n=4`,
  `locked=1`, `tension=0`, `secret=1` and `play=seat|risky|single|clearing`
  (`ones=1` forces a 1, `dangerous=1`).

Serve both with `node tools/preview-server.mjs`; a `file://` page does not run
module scripts.

## What only a live session proves

The real HUD inside Foundry (its own sheet resets and the canvas behind the bar),
the weather walk stepping on `updateWorldTime`, the Surfaces release after the
idle period with a real policy, and the GLSL compiling on each player's GPU.
