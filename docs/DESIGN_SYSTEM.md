# GLUniverse Suite — Design system implementation

**Use [Ink and Signal](../DESIGN.md) for new and refreshed interfaces.**
This guide covers the implementation inside Foundry. Read the
[feature contract](FEATURE_CONTRACT.md) when porting an adapter and the
[motion guide](MOTION.md) when changing an animation.

| Scope | Contract |
| --- | --- |
| Ink and Signal | Use the family below and [ADR 0012](adr/0012-ink-and-signal-core.md). Keep every alias under the feature's root. |
| Shared infrastructure | Both systems use core fonts, motion, tint channels, Interface Scale, theme listeners and the same lifecycle rules. |
| Legacy Etched Glass | Preserve existing accent, glass and material behaviour where still used. The accent and glow examples below apply to those surfaces. |
| Campaign skin | [Aegis](adr/0001-scoped-skins.md) is confined to initiative and Combat Intro. Preserve saved keys when the visible default changes. |

## Ink and Signal: the `--gl-is-*` family

Declared once on `:root` in `gl-tokens.css`, in the block headed INK AND SIGNAL.
A feature skin never restates one of these values. It aliases them under its own
prefix on its own roots, and reads sizes, cuts and states straight from core:

```css
.gmyth-root {
  --gmyth-ink-2: var(--gl-is-ink-2);
  --gmyth-faint: var(--gl-is-faint);
  --gmyth-bad: var(--gl-is-red);
}
.gmyth-row-key { font-size: var(--gl-is-t-meta); }
.gmyth-btn:disabled { opacity: var(--gl-is-disabled); }
```

| Group | Tokens |
|---|---|
| Ink ramp | `--gl-is-ink-0` … `--gl-is-ink-6` (`#05060a` to `#353846`) |
| Tones | `--gl-is-text`, `-paper`, `-dim`, `-faint`, `-steel`, `-on-slab` |
| Signals | `--gl-is-amber`, `-red`, `-green`, `-ember`, `-info` |
| Hairlines | `--gl-is-line` (0.08), `-line-strong` (0.16), `-shade` |
| States | `--gl-is-hover` (0.05 veil), `-selected` (0.09 veil), `-press` (0.97), `-disabled` (0.32), `-focus-ring`, `-focus-offset` |
| Type | `--gl-is-t-meta` 11px, `-t-body` 12px, `-t-lead` 13px, `-t-title` 15px, `-t-display` 22px; `--gl-is-font`, `--gl-is-num` |
| Shape | `--gl-is-cut-lg` 10px, `-cut` 8px, `-cut-sm` 5px, `-cut-xs` 3px, `-radius` 2px |

Three rules on top of the ones below:

- **Nothing under 11px.** `--gl-is-t-meta` is the floor, labels included. Only
  icon glyphs go smaller.
- **Contrast is per ground.** Faint passes 4.5:1 on `ink-0` to `ink-3`; signals
  and steel as text pass on `ink-0` to `ink-4`; `ink-5` and `ink-6` are fills,
  not text grounds.
- **Paper ground.** `.gl-is-paper` restates every role for a host known to be
  light, hairlines and veils included, because a `var()` resolves where it is
  declared. Put it on an ancestor of the skin's root (or on the root itself) and
  the skin's aliases follow.

The family is `--gl-is-*` rather than `--gl-ink-*` because Etched Glass already
owns `--gl-ink-0` to `-3`. `scripts/core/theme.mjs` mirrors the dark ground's
hex values as `INK_SIGNAL` (`ink0`…`ink6`, the tones and the five signals) for
canvas and WebGL consumers; `node tools/stream-targets-check.mjs` compares the
mirror with `gl-tokens.css` value for value. Hairlines, veils and sizes are not
mirrored; read those with `cssVar()`. The Hexcrawl map reads its chrome from it
too, and `hexcrawl-check` requires every key it reads to be there.

To see every value read back from the shipped CSS, with a contrast grid for both
grounds: `node tools/ink-signal-preview.mjs && node tools/preview-server.mjs`,
then `/.preview/ink-signal.html`.

---

## From tokens to a usable surface

1. Choose the one state or action a player should find first. Give it paper
   or the relevant signal. Keep secondary controls on ink. Verify the visible
   focus ring survives clipped corners and the host's own button rules.
2. Resolve the audience before rendering a thumbnail, tooltip or animation.
   Keep local edits local. A background request can disclose an asset path
   just as easily as a visible label.
3. For painted artwork, compare the settled pose in the editor and in play.
   Use the same crop and palette. The [Signal Iris reference](CRITICAL.md)
   shows the same focus through Canvas, a short WebGL pass and the editor.
4. Check the smallest supported window, Interface Scale and capture size.
   Inspect both light and dark backgrounds and the least animated tier.
   Follow the feature's [specific checks](feature-checks.md).

## Where things live

| File | Owns |
|---|---|
| `styles/gl-fonts.css` | The only `@font-face` declarations in the suite. |
| `styles/gl-tokens.css` | Every canonical `--gl-*` token, plus the shared utility classes. |
| `styles/gl-motion.css` | Every shared `@keyframes` and the `.gl-anim-*` utilities. |
| `scripts/core/theme.mjs` | The JS mirror: palette, colour maths, motion tiers, retheme hook. |
| `styles/<feature>.css` | That feature's own rules — and nothing that belongs above. |

These three stylesheets load first (in that order), so everything downstream can
assume the tokens exist.

---

## The five layers

`gl-tokens.css` is organised as layers. Which layer a value belongs to
determines who may write it.

**L0 — Primitives.** Raw material: the two tint channels, the ink ramp, and the
fixed semantic hues. A retheme rewrites L0.

**L1 — Theme contract.** The short list a theme is *allowed* to override:
`--gl-accent`, the surface mix ratios, `--gl-blur` / `--gl-saturation`, the two
typefaces, the chamfer geometry, and `--gl-motion-scale`.

**L2 — Semantic.** Derived meaning: surfaces, lines, elevation, the motion
vocabulary. **This is what feature CSS consumes.**

**L3 — Scales.** Discrete steps for space, type, radius and z-index.

**L4 — Utilities.** Opt-in classes: `.gl-glass`, `.gl-btn`, `.gl-icon-btn`,
`.gl-field`, `.gl-well`, `.gl-chip`, `.gl-panel-head`, `.gl-rule`, `.gl-empty`,
`.gl-notch`, `.gl-hover-lift`, `.gl-tech-label`, `.gl-scroll`, `.gl-numeric`,
`.gl-type`.

> **Never put a utility that declares `position` — `.gl-glass` above all — in an
> ApplicationV2's `DEFAULT_OPTIONS.classes`.**
>
> Foundry declares `.application { position: absolute }` inside
> `@layer applications`, and every suite stylesheet is **unlayered**. Unlayered
> rules beat *all* layered rules regardless of specificity or source order, so
> `.gl-glass { position: relative }` silently demotes the window frame into
> normal document flow. `setPosition()`'s inline `left`/`top` then read as
> offsets from its static position and the window renders as a clipped strip
> beside the sidebar rather than a floating panel — with no console error.
>
> Frame classes stay feature-prefixed. Apply glass to an element *inside*
> `.window-content`, and scope `--gl-accent` to the frame class so the header
> inherits it. `styles/pf2e-recall.css` shows the shape.

---

## The rules

### 1. Never redeclare a foundation token outside `gl-tokens.css`

A feature stylesheet writing `--gl-cut: 14px` on `:root` changes the chamfer for
*every* feature that loads after it. Custom properties are global and cascading;
there is no module scope. If a feature needs its own value, give it its own name:

```css
/* wrong — silently repaints the rest of the suite */
:root { --gl-cut: 14px; }

/* right */
:root { --glo-cut: 14px; }
```

The one sanctioned exception is remapping the accent channel on a **scoped**
selector — see rule 2.

### 2. Route identity through a scoped tone

In Ink and Signal, set the tone on the state that owns it. For instance,
Critical maps `--gluc-good` to `--gl-is-green` and uses it for `--gluc-tone`
on the PC video frame. Changing the tone updates both video rules.

On **legacy Etched Glass** surfaces one variable carries contextual colour. Remap it on a feature root or a state
selector and every derived surface, glow, rim and focus ring follows:

```css
.my-feature                   { --gl-accent: var(--gl-cyan); }
.my-feature[data-tier="hot"]  { --gl-accent: var(--gl-hazard); }
```

Do not hardcode a hue you could route through the accent. Do not pin
`--gl-accent` to a literal that merely restates the default — that makes your
feature the one surface a retheme cannot move.

### 3. Use a semantic hue when the colour carries meaning

Ink and Signal uses the scoped tones in [the colour guide](../DESIGN.md#colors).
The following legacy Etched Glass hues remain independent of the campaign accent.

`--gl-signal` (ceremony/commit) · `--gl-cyan` (system) · `--gl-hazard` (danger)
· `--gl-peril` (escalation beyond hazard) · `--gl-good` (success) · `--gl-info`
(deferred) · `--gl-warn` (strain) · `--gl-violet` (secret) · `--gl-orchid`
(dying) · `--gl-jade` (conditions) · `--gl-teal` (stabilised) · `--gl-mission`
(objective)

Most have a `-hot` variant for glow and peak states.

### 4. Strike translucent veils from a tint channel

Roughly 1,200 rim-lights, hairlines and inner shadows across the suite are
translucent white or black. There are ~80 distinct alpha values in use, so a
named token per value is not workable. Instead the *colour* is tokenised and the
*alpha* stays inline, where it belongs:

```css
border-top: 1px solid rgb(var(--gl-tint-light) / 0.06);
box-shadow: inset 0 -8px 20px rgb(var(--gl-tint-dark) / 0.42);
```

Prefer a semantic token when one fits — `--gl-hair`, `--gl-edge`,
`--gl-glass-highlight`, `--gl-glass-shade`, `--gl-shadow`, `--gl-scrim` — since
it says what the veil is *for*. Reach for the raw channel only when none does.

Both forms retheme together: a light mode swaps the two channel definitions in
L0 and every veil in the suite inverts.

### 5. Never write a raw duration or easing

Durations all derive through `--gl-motion-scale`, so one number retimes
everything:

```css
transition: opacity var(--gl-d-quick) var(--gl-ease);
animation: gl-cascade var(--gl-d-reveal) var(--gl-ease) both;
```

| Duration | Base | For |
|---|---|---|
| `--gl-d-flash` | 70ms | micro-tick, beat gap |
| `--gl-d-tap` | 120ms | press feedback |
| `--gl-d-quick` | 180ms | hover, tint, focus |
| `--gl-d-brisk` | 260ms | small state change |
| `--gl-d-swift` | 340ms | card / row transition |
| `--gl-d-move` | 420ms | position / layout |
| `--gl-d-glide` | 540ms | long travel, exits |
| `--gl-d-reveal` | 620ms | entrance |
| `--gl-d-splash` | 720ms | full-screen beat |
| `--gl-d-slow` | 920ms | alert cycle, dwell |
| `--gl-d-cinematic` | 1200ms | ceremony |
| `--gl-breathe` / `--gl-dread` / `--gl-drift` | 2.6s / 3.2s / 4.2s | ambient loops with meaning |
| `--gl-loop-sm` … `--gl-loop-xl` | 6s / 12s / 22s / 38s | texture that merely has to move |

The ladder is deliberately fine-grained. It has to be: the features between them
used ~50 distinct literal durations, and a rung gap wide enough to force a
visible rounding error is a gap where literals survive — and **a literal
duration is invisible to `--gl-motion-scale`**, which is to say invisible to
every motion-tier setting the suite ships. Pick the nearest rung and move on;
if nothing is within ~15%, that is worth a second look before adding a rung.

Ambient loop values are not sacred. `9.5s`, `11s`, `12s`, `13s` and `14s` were
five spellings of "a background texture drifts"; they are one token now.

Six easings cover every gesture — pick by gesture, not by feel:
`--gl-ease` (decelerate to rest) · `--gl-snap` (slight overshoot) · `--gl-pop`
(pronounced overshoot) · `--gl-exit` (accelerate away) · `--gl-ease-inout`
(symmetric/reversible) · `--gl-ease-sharp` (decisive) · `--gl-linear` (loops).

### 6. Reuse the motion pool; prefix anything bespoke

`@keyframes` names are **global** — there is no scoping. Two files declaring
`gl-sheen` means the last one loaded wins for the whole suite, silently. So:

- Reuse a `gl-*` keyframe from `gl-motion.css` when one fits.
- A genuinely feature-specific motion gets the feature's prefix (`glinv-shatter`,
  `sp-ticker`), **never** a bare `gl-` name.

Entrances: `gl-fade-in` `gl-cascade` `gl-rise-in` `gl-drop-in` `gl-pop-in`
`gl-stamp` · Exits: `gl-fade-out` `gl-sink-out` `gl-pop-out` · Ambient:
`gl-breathe` `gl-pulse` `gl-glow-pulse` `gl-dread` `gl-float` `gl-drift`
`gl-spin` `gl-blink` · Surface: `gl-sheen` `gl-sweep` `gl-scan` `gl-shimmer`
`gl-wipe-x` `gl-wipe-diag` `gl-signal-flash` `gl-burst` · Emphasis: `gl-shake`
`gl-flash` `gl-bump`.

### 6b. One physical vocabulary for interaction

An element rises slightly toward the cursor and sinks under the click. That is
the whole vocabulary; anything more is a bespoke effect, not an affordance.

```css
.thing:hover  { transform: translateY(var(--gl-lift)); }     /* -1px, small controls */
.card:hover   { transform: translateY(var(--gl-lift-lg)); }  /* -2px, cards + panels */
.thing:active { transform: translateY(var(--gl-press)) scale(var(--gl-press-scale)); }
```

Buttons inside a suite root already get the press for free (see the universal
`:active` rule in `gl-tokens.css`). That rule is written as the **independent
`scale` property**, not `transform: scale()`, precisely so it composes with a
control's existing transform instead of erasing it — the reason no blanket press
rule existed before. If you write a global rule that touches a transform, use
`scale` / `translate` / `rotate` for the same reason.

Keyboard focus is `--gl-focus-outline`, applied by the shared `:focus-visible`
rule to interactive elements inside every root the suite injects. It is an
`outline` and hover is a `box-shadow`, deliberately: half the suite's controls
draw their own border as an inset box-shadow, so a focus box-shadow would delete
a control's edge exactly when it gained focus. Add a new floating root to that
rule's selector list (and to the interface-scale list above it) when you build one.

### 6c. Chamfer sizes

For Ink and Signal use the four [cut tokens](../DESIGN.md#shapes).
The three sizes below apply to legacy geometry.

`--gl-cut` (12px, panels/cards) · `--gl-cut-sm` (6px, buttons/chips) ·
`--gl-cut-xs` (4px, tags/pips/bars). The cut has to stay proportional to the
thing it cuts — 12px reads as a deliberate bevel on a panel and eats half the
edge of a 20px tag — but features had drifted to twelve sizes picked by eye.

`clip-path` cuts the *border* off the notched corner, so the suite's signature
corner is the one edge a panel does not draw by default. `.gl-glass` fixes this
for itself; anything else carrying a chamfer wants `.gl-notch`, or the gradient
directly as a background layer when the pseudo-elements are spoken for:

```css
background:
  var(--gl-chamfer-edge) top right / var(--gl-cut) var(--gl-cut) no-repeat,
  /* …the real background… */;
```

A feature sheet that declares its own `::before` on a `.gl-glass` element
replaces the shared chamfer edge (same specificity, later sheet). That is a
supported opt-out — check for it before adding one.

### 7. Never name a typeface literally

Use `--gl-is-font` for Ink and Signal text and `--gl-is-num` for figures.
Legacy surfaces use `--gl-display` and `--gl-tech`. Core bundles the faces.
Keep `@font-face` declarations in `gl-fonts.css` and avoid network imports.

Thai has its own token, `--gl-thai` (Google Sans, declared for the Thai range
only). It is already inside `--gl-display` and `--gl-tech`. A feature stack that
names a Latin face directly, like the Cormorant serif in Roleplay Chat and the
stream cards, puts `var(--gl-thai)` straight after it. Leave it out and Thai
falls through to the OS font, with a faked slant in every italic.

Foundry styles `h1–h6, button, input, select, textarea, a, label` at element
level, which beats an inherited `font-family`. Any feature root that sets a font
must also carry `.gl-type` (or replicate its reset), or those controls silently
render in Foundry's Signika.

There is one face with no token: **Google Sans Code**, bundled for numerals
engraved on 3D dice. It is declared in `gl-fonts.css` like the others, but
nothing in CSS consumes it — Dice So Nice reads such a face by family *name*
into a `<canvas>`, so a custom property would never reach it. The feature that
used it has been removed; the face stays declared for any future canvas
consumer. Two consequences worth knowing before touching it:

- Its `@font-face` pins `font-weight: 700` on the sole face of the family. The
  canvas shorthand DSN builds (`"<size>pt <family>"`) carries no weight, so this
  is the only way Bold ever renders. Widening that range silently drops the
  suite's dice back to Regular.
- The family is announced to Foundry through `CONFIG.fontDefinitions` with an
  **empty** `fonts` array, which marks it "already provided". Give it real URLs
  there and you get a second, competing `@font-face`; omit the entry entirely
  and DSN calls `FontConfig.loadFont()`, which reaches for Google's CDN.

### 8. Keep JS colour out of features

PIXI, WebGL and `<canvas>` cannot read CSS custom properties, so
`scripts/core/theme.mjs` holds a hand-maintained mirror. Import from it; do not
hardcode a suite colour in JS.

```js
import { INK_SIGNAL, PALETTE, hexToRgbFloat, cssVar, applyMotionTier } from "../../core/theme.mjs";
```

`PALETTE` mirrors L0 · `INK_SIGNAL` mirrors `--gl-is-*` · `hexToInt` / `hexToRgbFloat` for PIXI/GLSL · `mix`,
`lighten`, `darken`, `withAlpha` for derived tones · `cssVar()` reads the *live*
(possibly rethemed) value when an element is in the document — prefer it there.

> **Keep the mirror in sync.** When a hue changes in `gl-tokens.css` it must
> change in `theme.mjs` too. The same applies to the initiative feature's
> `constants.mjs` palettes, whose per-line comments name the token they mirror.

### 9. A backdrop blur follows the glass tokens

Every `backdrop-filter` blur is written against the tokens, never as bare
pixels: `blur(var(--gl-blur)) saturate(var(--gl-saturation))` for the house
glass, or `blur(calc(10px * var(--gl-glass-k)))` for a feature's own radius.
A backdrop blur is re-rendered from the pixels behind it on every frame
anything behind it moves, over the canvas every frame of a pan, so the blur
strength has to stay one knob that scales the whole suite at once. One written
as `blur(10px)` escapes it and looks correct doing it.
`tools/budget-check.mjs` refuses one.

### 10. Every UI follows the Interface Scale

The per-client Interface Scale (`core.uiScale`, `--gl-ui-scale` on `<html>`)
sizes everything the suite puts on screen, and each feature has a factor of its
own on top of it (`core.uiScaleFeatures`, edited in the Interface Scale window
the Control Center opens). A feature is drawn at the global scale times its
factor. A factor this client never set is the feature's default,
`FEATURE_SCALE_DEFAULTS` (1 for every feature). Every surface is listed once, under its owning feature, in
`SCALE_SURFACES` (`scripts/core/ui-scale.mjs`), and it is sized by one of two
roads:

- **HUDs, docks, overlays, menus, toasts**: CSS `zoom`, through the one root
  list in `gl-tokens.css`. A new floating root is added there, to its
  feature's block above that list (which re-declares `--gl-ui-scale` as
  `--gl-ui-scale-global × --gl-ui-scale-f-<featureId>`), and to the feature's
  `roots`. `tests/ui-scale.test.mjs` holds the three together.
- **Windows Foundry positions** (ApplicationV2, suite-skinned DialogV2):
  Foundry's own `position.scale`, from the feature's `ids` or `classes`;
  the window's element also gets its own `--gl-ui-scale`. A new window is
  added there. Never zoom a window: Foundry writes its `left`/`top` in screen
  pixels and drags it by the raw pointer delta, and zoom multiplies an
  element's own insets, so a zoomed window opens off-centre and runs ahead of
  the pointer.

Inside a feature's root `--gl-ui-scale` is that feature's scale, by
inheritance, so a feature's CSS reads it the way it always has. JS must read it
off the feature's own element (`getComputedStyle(root)`; it is registered as a
number), never off `<html>`, which carries only the global value.

Inside a zoomed root, two things are not adjusted by zoom and fail silently at
any scale but 1. A `vw`/`vh` length is not scaled (write
`calc(100vh / var(--gl-ui-scale, 1))`). And a position JS measures on screen
(`getBoundingClientRect`, `clientX`, `innerWidth`) is in screen pixels while a
length written into the zoomed element's style is in its own, so it is divided
by `cssZoom(el)` (`core/util.mjs`) before it is written. The initiative rail
scales its shell with a transform instead, and the same holds there: a drag
offset or gap is divided by the shell's drawn scale, and a card cloned onto the
body is laid out at its own size and scaled into its screen box. Full-screen
cinematics and layers that follow the board are sized from the viewport or the
canvas and are deliberately not scaled.

---

## Retheming

Everything the suite paints resolves from L0 + L1, so a retheme is a short
override sheet — not a fork.

```css
/* Warmer campaign, softer glass, calmer motion. */
:root {
  --gl-accent: #c98f4a;
  --gl-ink-0: #0a0705;  --gl-ink-1: #120d09;
  --gl-ink-2: #16100b;  --gl-ink-3: #2a1f16;
  --gl-blur: 10px;
  --gl-surface-mix: 6%;
  --gl-motion-scale: 0.8;
}
```

Canvas-based features can't observe that, so after changing tokens at runtime:

```js
import { refreshTheme } from "./scripts/core/theme.mjs";
refreshTheme();   // repaints registered PIXI/WebGL consumers
```

A feature with canvas FX registers its repaint path once:

```js
import { onThemeChange } from "../../core/theme.mjs";
onThemeChange(() => { cardFX?.notifyThemeChange?.(); overlay?.render?.(); });
```

### Motion tiers

A feature's "animation intensity" setting sets one number rather than shipping a
duration table:

```js
import { applyMotionTier } from "../../core/theme.mjs";
applyMotionTier("reduced");            // suite-wide
applyMotionTier("cinematic", myRoot);  // scoped to one feature
```

`none`/`off` → 0 · `reduced` → 0.6 · `default`/`full` → 1 · `cinematic` → 1.4.

**A JS timer that shadows a CSS duration must scale with it.** A `setTimeout`
that strips an animation class when the animation ends is a duplicate of a
number living in the stylesheet; once the stylesheet value scales, the two
disagree. At `cinematic` the timer fires *during* the animation and the element
snaps; at `none` it holds the class long after the animation resolved. Pass the
CSS baseline through `scaledMs()`:

```js
import { scaledMs } from "../../core/theme.mjs";
window.setTimeout(() => el.classList.remove("is-entering"), scaledMs(620));
```

Prefer an `animationend` / `transitionend` listener where one is practical.
`scaledMs()` is for the cases where several animations overlap on one element
and there is no single event to wait for. `motionScale()` reads the live
multiplier if you need it directly.

A feature whose tier *clamps* rather than scales (Loot Gen) must name every rung
it caps — anything omitted keeps its full length and the tier leaks.

The suite deliberately does **not** honour the OS `prefers-reduced-motion`
setting — motion is an explicit in-app choice. Do not add
`@media (prefers-reduced-motion)` blocks.

---

## Known hazards

**`#000` and `#fff` inside a mask are alpha, not colour.** In
`mask-image` / `-webkit-mask-image` the black and white stops of a gradient are
the mask's opacity ramp — black hides, white shows. There are ~48 of them in the
suite and they must NOT be routed through a tint channel: they are not veils,
they carry no theme meaning, and a sweep that "tokenizes" them is rewriting a
mask's geometry. Anything scripted over the stylesheets has to skip declarations
whose property matches `mask`.

**Never put `:has()` on `body`, `html` or `:root`.** In live Foundry 14 on
Chromium, one `body:has(…)` rule was enough for ordinary DOM changes to restyle
most of the page, however narrow the rule's subject. Foundry rebuilds the chat
box's menu on each keystroke, so typing went from about 3 ms of style work per
key to 40. Toggle a class on `body` from the
code that knows instead (`glcs-in-panel`). `node tools/budget-check.mjs` checks it.

**Sibling selectors need a class on their left.** Chromium files `legend + *`
under every element, whatever the rule is scoped to. From then on, adding or
removing any node on the page restyles all of its later siblings and everything
inside them. One such rule in a sheet for a closed window made replacing one
initiative card cost 13 ms instead of 4. Write `.block > :not(legend)`, or put a
class before the combinator. The budget check covers this too.

**The game system may also use a `--gl-*` prefix.** A feature sheet may read
`--gl-parch`, `--gl-blood`, `--gl-serif` and friends *from the game system's*
stylesheet to match its chat cards. Those are not ours. They are always read
with a literal fallback (`var(--gl-parch, #f6f1e6)`) so they degrade safely — but
it means the `--gl-` namespace is not exclusively ours at runtime, and a system
defining `--gl-accent` on `:root` could collide. Keep suite tokens specific.

---

## Validating a change

There is no build step or CI. Before committing:

```bash
find scripts -name '*.mjs' -o -name '*.js' | xargs -I{} node --check {}
```

```bash
node -e "const fs=require('fs');for(const f of ['module.json',...fs.readdirSync('lang').map(x=>'lang/'+x)])JSON.parse(fs.readFileSync(f,'utf8'));console.log('JSON OK')"
```

Then confirm every path in `module.json` still resolves, and that a stylesheet
you touched has not reintroduced a raw hex, a network `@import`, a duplicate
`gl-*` keyframe, or a self-referential custom property.

Two greps catch the drift this document exists to prevent — a literal duration
or easing (invisible to every motion tier) and a literal weight or chamfer:

```bash
grep -rhoE '(transition|animation)(-duration|-delay)?:[^;{}]*' styles/*.css \
  | grep -oE '\b[0-9]*\.?[0-9]+(ms|s)\b|\b(ease-in-out|ease-out|ease-in)\b' | sort | uniq -c
```

```bash
grep -rhoE 'font-weight:\s*[0-9]+' styles/*.css | sort | uniq -c
grep -rhoE 'clip-path:[[:space:]]*polygon\([^;]*\)' styles/*.css \
  | grep -oE '(^|[^-0-9.])[0-9]+px' | sort | uniq -c
```

Both should come back empty apart from the handful of documented outliers
(`9px` / `16px` / `24px` chamfers, and `@font-face` weight ranges in
`gl-fonts.css`). A custom property holding a bare duration
(`--x: 640ms`) is the usual way one slips back in — the first grep will not see
it, so check those by eye.
