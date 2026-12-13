---
name: GLUniverse Suite
description: Ink and Signal. Black chrome that sits on any campaign's art, paper text, and hue only where it means something.
colors:
  ink-0: "#05060a"
  ink-1: "#0a0b11"
  ink-2: "#0f1017"
  ink-3: "#15171f"
  ink-4: "#1c1e28"
  ink-5: "#272a36"
  ink-6: "#353846"
  text: "#f4f4f7"
  paper: "#ecedf2"
  dim: "#b3b5c2"
  faint: "#7f8291"
  steel: "#8e91a0"
  on-slab: "#05060a"
  signal-amber: "#ffb020"
  signal-red: "#ff4d5a"
  signal-green: "#2fb672"
  signal-ember: "#ff8a3d"
  signal-info: "#4aa3ff"
typography:
  display:
    fontFamily: "Google Sans Flex, Google Sans, Segoe UI, system-ui, sans-serif"
    fontSize: "22px"
    fontWeight: 750
    lineHeight: 1.1
    letterSpacing: "-0.01em"
  title:
    fontFamily: "Google Sans Flex, Google Sans, Segoe UI, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 700
    lineHeight: 1.2
  lead:
    fontFamily: "Google Sans Flex, Google Sans, Segoe UI, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: 1.35
  body:
    fontFamily: "Google Sans Flex, Google Sans, Segoe UI, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: 1.4
  control:
    fontFamily: "Google Sans Flex, Google Sans, Segoe UI, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 600
    lineHeight: 1.1
  label:
    fontFamily: "Google Sans Flex, Google Sans, Segoe UI, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.1em"
  number:
    fontFamily: "Bahnschrift, JetBrains Mono, Google Sans, Share Tech Mono, Consolas, monospace"
    fontWeight: 500
    fontFeature: "tnum"
rounded:
  hairline: "2px"
  dot: "50%"
spacing:
  cut-lg: "10px"
  cut: "8px"
  cut-sm: "5px"
  cut-xs: "3px"
components:
  button:
    backgroundColor: "{colors.ink-3}"
    textColor: "{colors.text}"
    typography: "{typography.control}"
    padding: "0 12px"
    height: "32px"
  button-hover:
    backgroundColor: "{colors.ink-4}"
    textColor: "{colors.text}"
  button-primary:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.on-slab}"
    typography: "{typography.control}"
  plate:
    backgroundColor: "{colors.ink-2}"
    textColor: "{colors.text}"
    padding: "12px 14px 12px 16px"
  panel:
    backgroundColor: "{colors.ink-1}"
    textColor: "{colors.text}"
  field:
    backgroundColor: "{colors.ink-0}"
    textColor: "{colors.text}"
    typography: "{typography.body}"
    height: "32px"
  label:
    textColor: "{colors.faint}"
    typography: "{typography.label}"
---

# Design System: GLUniverse Suite

## Overview

**Creative North Star: "Ink and Signal"**

The map and the characters set the world. The interface gives the table a clear place to look. Black ink carries the controls, paper marks the next action, and a small amount of colour tells the player what changed. The same panel should feel at home over a candlelit dungeon, a bright parchment map or a space station.

Match the amount of motion to the time the viewer has. A GM working through a list needs rows that stay put. A player checking the initiative rail needs a turn they can find at a glance. A critical hit can take the centre of the screen for a moment, then give it back. Design the still view first. At the loudest point of an effect the important part should be easier to see.

**Key Characteristics:**

- Seven ink steps, paper text and one meaningful tone per element.
- Compact controls with visible focus, a cut corner and a predictable next action.
- An 11px text floor, tabular numbers and room for localisation.
- Detail at the edges of artwork, a clear focal point and a deliberate pause.
- The same information boundaries for the GM, players and stream across previews, motion and settled views.

### Start here

Use [the product brief](PRODUCT.md) for audiences, [the token and scale contract](docs/DESIGN_SYSTEM.md) for implementation and [the motion guide](docs/MOTION.md) for timing and cleanup. [Feature checks](docs/feature-checks.md) pair the production code with its preview and tests.

| If you are making… | Study this shipped example | Carry forward |
| --- | --- | --- |
| A tool a GM keeps open | [Time Tracker weather editor](docs/TIME_TRACKER.md#editing-weather) | Keep the current selection and its consequence together. Preserve the surrounding context when a layer changes. |
| A dense player HUD | [PF2e HUD](docs/PF2E_RAIL.md) and [Cutline](docs/adr/0019-initiative-cutline.md) | A stable character anchor, one active row and an unmistakable next action. |
| A roll or result | [Chat Cards](docs/CHAT_CARDS.md) | Put the verdict and the action it earned first. Make the reasoning available to the right viewer. |
| A persistent effect | [Tension Clock](docs/TENSION_CLOCK.md) and [Time Tracker sky](docs/TIME_TRACKER.md#look) | Tie light to state. Protect the readout even at peak intensity. |
| A short cinematic | [Signal Iris, with ten reference frames](docs/CRITICAL.md) | One subject, a brief change in texture, a still hold and a clean return to play. |

**New work uses Ink and Signal.** [ADR 0012](docs/adr/0012-ink-and-signal-core.md) puts the palette in core. Etched Glass remains in older surfaces. Preserve saved identifiers such as the initiative rail's `etched` setting even where the default look has changed. [Aegis](docs/adr/0001-scoped-skins.md) stays scoped to its initiative rail and Combat Intro.

## Colors

### Primary

Use `--gl-is-text` for readable body copy and `--gl-is-paper` to direct attention. A block of paper can mark the active combatant, the next action on a card or the primary button in a form. Put `--gl-is-on-slab` on filled paper and signal slabs. Keep competing actions on ink.

### Secondary

| Signal | Usual job | Example |
| --- | --- | --- |
| Call Amber · `--gl-is-amber` | Attention or an approaching event | A countdown or a table-wide call |
| Alarm Red · `--gl-is-red` | Danger or failure | A hazardous condition or an NPC critical |
| Clear Green · `--gl-is-green` | Success or a live cue | A PC critical |

### Tertiary

Ember (`--gl-is-ember`) shows rising heat. Info Blue (`--gl-is-info`) marks a neutral change, such as temporary HP. Steel (`--gl-is-steel`) is a quiet neutral. A feature can have a more specific vocabulary. Keep the system's proficiency colours confined to ranks, for example. Colour in character art, weather or a material belongs to the subject.

### Neutral

| Ground | Use | Text on the dark palette |
| --- | --- | --- |
| Void → Night → Slate Plate (`ink-0`…`ink-2`) | Field, window, section | Bright text, dim secondary copy, faint metadata |
| Raised Slate → Lit Slate (`ink-3`…`ink-4`) | Resting and hovered controls | Switch faint to dim at `ink-4`. Steel and signal text work through `ink-4`. |
| Rule Slate → Edge Slate (`ink-5`…`ink-6`) | Tracks and neutral fills | Keep labels on a separate readable ground. |

Use `.gl-is-paper` on a known light host. It supplies the matching foreground, signal, line and veil values. Check contrast on that ground separately. On unknown chat or map backgrounds give text its own ink behind it. A thin outline around type cannot rescue a moving, high-contrast background.

### Named Rules

**The Signal Rule.** Give each hue a job. For actionable state, pair it with a word, position, shape or icon that survives loss of colour.

**The One Tone Rule.** Set one scoped `--<prefix>-tone` or equivalent per element. Its edge, fill and marks should change together.

**The No Violet Rule.** Keep violet, cyan and holographic accents out of general chrome. Respect documented system colours within the feature that owns them.

**The Alias Rule.** Alias `--gl-is-*` under the feature's prefix on its own roots. [Core CSS](styles/gl-tokens.css) owns the values. Canvas and WebGL read the mounted theme through `cssVar()` with [`INK_SIGNAL`](scripts/core/theme.mjs) as the dark fallback. Repaint on theme changes.

## Typography

Google Sans Flex carries labels, text and controls through `--gl-is-font`. Keep the Google Sans fallback for Thai. Use `--gl-is-num` with tabular figures for changing quantities so neighbours stay still when a timer ticks or a die lands.

| Role | Token | Baseline | Use |
| --- | --- | --- | --- |
| Display | `--gl-is-t-display` | 22px / 750 | The one name or answer that leads a panel |
| Title | `--gl-is-t-title` | 15px / 700 | Window and section headers |
| Lead | `--gl-is-t-lead` | 13px / 600 | Row identities |
| Body | `--gl-is-t-body` | 12px / 500 | Instructions and results. Use 600 for controls. |
| Meta | `--gl-is-t-meta` | 11px | Labels, counts and timestamps. Reserve tracked capitals for short labels. |

**The Size-It-Yourself Rule.** Declare each control's size in its feature sheet. Foundry's default button metrics vary by host. Allow long actions to wrap or reflow without pushing the required action off-screen.

**The Floor Rule.** Keep all text at least 11px before Interface Scale. Icon glyphs may be smaller. Use larger feature-specific numerals where a turn, resource or countdown needs to be seen across the table.

## Layout

Begin with what the viewer can see and do. A GM can inspect causes and private details. A player needs the action they can take now. A stream viewer needs the public outcome. Decide visibility before building markup or sending an event. Check names, tooltips, image URLs, hidden fields and replay paths as well as visible text.

- **Editors** keep the selected item, its preview and relevant controls together. Preserve selection, scroll position and keyboard focus through updates. Distinguish a local test, a broadcast and a saved change.
- **HUDs** stay near a screen edge and preserve map access. Keep the current turn, key number and primary action in stable positions. When space contracts, move secondary detail behind disclosure before shrinking essential text.
- **Cinematics** can briefly occupy the centre. Keep the map visible around a cut-in, let input through a passive overlay and give the screen back completely on exit. An authored full-screen [Cutscene](docs/CUTSCENE.md) has its own audience and dismissal rules.

Test the actual window width, sidebar, narrow layout, zoom and 1080p stream view. Register floating roots and Foundry windows in [Interface Scale](docs/DESIGN_SYSTEM.md#10-every-ui-follows-the-interface-scale). Use Foundry's `position.scale` for positioned windows. Applying CSS zoom there breaks drag alignment. Keep fixed-aspect artwork proportional on tall and ultrawide screens.

## Elevation & Depth

Raise a surface by one ink step. Separate groups with spacing, a rule or a change of ground. Repeated cards inside cards hide the relationship between a label and its control.

| Treatment | Application |
| --- | --- |
| 1px inset `--gl-is-line` | Plate or control at rest |
| 1px inset `--gl-is-line-strong` | Field, selection or stronger separation |
| 2px inset tone edge | A row with meaningful state |
| `0 24px 64px var(--gl-is-shade)` | A detached popover or floating surface |

**The No Glow Rule.** Keep resting controls free of glow. Light can communicate [heat in the Tension Clock](docs/adr/0023-tension-heat-light.md), weather or the instant of impact. In a portrait reveal put the moving glint on the seam and let it disappear before the hold.

## Shapes

The signature is one cut on the bottom-right corner. Use `--gl-is-cut-lg` (10px) for a large slab, `--gl-is-cut` (8px) for a plate, `--gl-is-cut-sm` (5px) for a control and `--gl-is-cut-xs` (3px) for a tag. The small radius is `--gl-is-radius` (2px). Circles have a purpose in pips, portraits and dials.

The 115° wedge joins a tag to its edge. Cutline uses it across a combatant's slab. Signal Iris uses it inside a level strip. Preserve the axis that lets a viewer read the subject. Clip the decorative layer if clipping the whole control would cut off its focus ring.

## Components

### Controls and feedback

| Component | Resting view | Interaction |
| --- | --- | --- |
| Button | Raised Slate, inset line, control cut. Start at 32px tall with 12px side padding. | Paper for the primary action. Keep alternative and destructive actions distinguishable. |
| Field | Void, strong inset line, visible label | Keep the value legible while focused. Report a bad value beside its control and preserve the draft. |
| Tabs and segments | Flat adjacent cells | Mark selection by a tone edge and a step up in ink. Keep active and keyboard focus distinct. |
| Plate or row | Slate Plate with about 14–16px inner space on a standard panel | Group related actions. Use a tag or a single edge to communicate state. |
| Tag | Meta text with a wedge or a tone edge | Keep its shape stable when the value changes. |

Use `--gl-is-hover` or a step up in ink for hover. Use `--gl-is-selected` and a persistent edge for selection, `--gl-is-press` for press and `--gl-is-disabled` with no lift for disabled controls. Keep the 2px `--gl-is-focus-ring` and `--gl-is-focus-offset` visible. Give icon buttons accessible names and every drag action a keyboard path. Localise labels, tooltips and errors.

### Motion and artwork

**Start with the settled frame.** Judge it without sound, at playing size. A signal band needs a readable call. A portrait needs a clear expression. A tool needs a visible change of state without shifting the user's next target.

For controls, use the [shared duration and easing tokens](docs/DESIGN_SYSTEM.md#5-never-write-a-raw-duration-or-easing). For a cinematic, give each movement a purpose. Establish the point of interest, change the framing or texture, let the subject settle and remove the effect. Spend fine detail on a boundary that moves. A ring, engraved tick or paper flash should help the eye follow that movement. Leave the final reading area still.

[Signal Iris](docs/CRITICAL.md) shows how much can come from one ordinary portrait. Its print resolves into colour over the same eyes. The editor uses that same settled crop. Apply the continuity and quality checks to other effects. Critical pairs a level eye strip with PC/NPC tones and a 1.2-second default.

The [Tension Clock](docs/TENSION_CLOCK.md#the-hud) gives the same broken diamond a different job. On the cut-in it opens and closes the image. On the clock it connects the hub to the next empty Socket. Each seated die lights its part of the rim. That information still reads on the collapsed disc and in a still frame. Before borrowing a mark, identify what it will help the viewer find.

## Do's and Don'ts

### Do:

- **Do** compare the production preview at normal speed, paused at the most crowded transition and at rest. Check on bright and dark maps.
- **Do** test the player, GM and stream views with hidden information, long translations, keyboard input and Interface Scale.
- **Do** honour in-app motion tiers. Keep the result legible at zero motion and when WebGL is unavailable.
- **Do** verify the second activation, cancellation and cleanup. Run the affected [feature checks](docs/feature-checks.md) and record what still needs a live world.

### Don't:

- **Don't** introduce a private copy of the palette, a remote font or a feature rule on `:root`.
- **Don't** mix Etched Glass effects into new ink controls or spread Aegis beyond its scoped surfaces.
- **Don't** let decorative type, particles or continuous motion compete with a face, a number or the next action.
- **Don't** replace a feature's in-app motion choice with an OS media query or make game state depend on a rendered frame.
- **Don't** change saved keys, feature prefixes or the audience of an event during a visual refresh.
