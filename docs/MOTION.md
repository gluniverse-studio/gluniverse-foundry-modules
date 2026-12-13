# Suite motion

The suite uses local Anime.js 4.5.0 for authored presentation sequences. Shared CSS motion remains in `styles/gl-motion.css`; PIXI/WebGL renderers keep their own frame clocks. The vendored files are unmodified upstream ESM modules with the MIT license and package integrity recorded in `scripts/vendor/animejs/README.md`. Foundry loads them directly, without a build or CDN.

Import animation APIs through `scripts/core/motion.mjs`. Resolve decorative duration with `motionDuration(ms, root)` so it follows the existing suite/feature motion scale. For detached markup, resolve inherited settings from its eventual mounted scope. Feature-specific timing multipliers still belong to the feature.

Use `createMotionOwner()` for a disposable root, or explicit named channels where one element has independent layout/content/visibility work. Register timelines with `autoplay: false`, finish building and tracking them, then play. This also makes zero-duration callbacks safe. Clear/revert before replacing DOM or closing UI. Reversion does not remove external event listeners, stop sound/media, destroy GPU resources, or settle a queue; the feature must do that explicitly. Keep final-state and cancellation handlers idempotent.

One system must own a given element/property while it animates. Suppress conflicting CSS transitions/keyframes only on the animated targets. Keep positioning transforms separate from decorative motion, or animate the complete transform consistently. Remove temporary clipping when a panel's depth layers need to overflow after arrival.

| Feature | Motion ownership |
| --- | --- |
| Insight | Edge, engraved eye, opening band and message share one silent timeline. Acknowledging freezes the reveal, preserves centering and releases the queue once. |
| Theatre | The cue clock gates the cover, scene change and title. The compass and paper print settle before the title hold. Reduced motion fades the text and leaves Limbo still. |
| Stage | The director samples the fade through black, focus and framing from one clock. A two-shot reframes each face without changing marks. Reduced and zero motion skip the dip, idle effects and camera travel. |
| Initiative | Rail movement uses existing FLIP variables and round continuity; collect ghosts and per-kind splashes own cleanup. |
| Clocks Tracker | HUD width animation releases intrinsic sizing after settling. |
| Stream Pacer | Each band lane owns its arrival (drop, wipe, sweep), flare and exit; a kept lane never replays its arrival. The Dire Peril splash is CSS keyframes sharing one length (`--sp-peril-stage`, from `TIMING.perilStage`) and one owner for its fade that ends once, by running out or by the peril ending under it. Running text and the countdown hairline are CSS on the compositor. |
| [Critical](CRITICAL.md) | The seekable 36-frame Signal Iris score drives still portraits. Reduced motion fades the settled pose and zero motion holds it. Video uses the paused Anime.js timeline. Both paths have hidden-tab watchdogs. |
| Spotlight Roll | The request and throw clocks seek the Signal Iris band. The twenty engraved marks light only for a disclosed natural. The die yields its place to the total. The held result folds to the bottom edge. A group contracts at the last reveal. |
| Combat Intro | Two portrait clocks start four frames apart. The opposing marks meet for a frame on the title beat and recoil as colour returns. Each side shares an equal-width portrait montage. Each actor’s throw drives a separate print and a twenty-part dial. Changing the command strip leaves every die in place. Ranked cards move to the tracker edge. Only the server clock advances a phase. |
| Destiny Dice | Fresh results reveal once; repeat/historical renders remain static, with body motion tiers available before chat DOM attachment. |
| Timer | The arrival wipe, the tier flare, the knock in the last ten and the hit at zero are decorative (`TIMER_MOTION`), the same moments as Stream Pacer's countdown lane. The drain is CSS on the compositor. Remaining time, pause and expiry continue to derive from authoritative state. |

Do not use animation progress to compute game state, determine dice results, enforce permissions, or time network operations. Do not add OS motion preference checks; retain the suite's explicit in-app settings.

## Reviewing an animation

| Surface | Protect | Test |
| --- | --- | --- |
| Control or editor | The pointer target, selected item, focus and draft | Activate again mid-transition. Change selection before the first preview finishes loading. |
| HUD or clock | The value and label while the material moves | Compare idle, the strongest change, a quiet tier and a hidden tab restored. Time still comes from game state. |
| One-shot reveal | The subject, outcome and return to play | Watch muted at normal speed. Seek to either side of the cut, the settled pose and the first clear frame. Trigger twice. |

For a reveal, describe **what changes and what stays fixed** at each cut.
A [Signal Iris print](CRITICAL.md#timing-reference) changes texture for six
score units around a stable eye point. The returning colour supplies the hit.
The frame then holds still. On the [Tension Clock](TENSION_CLOCK.md#the-hud)
the Socket stays in place while the die strikes and the segment lights up. Carry that continuity into reduced and zero motion.

Use elapsed time for seekable effects. A missed frame may skip a flourish.
It must still land on the correct result. Keep expensive passes as short and
local as their job allows. Check an unavailable context, an oversized texture
and a late image. A fallback should keep the same composition and timing.
On exit verify that sound, input, listeners, pending work and resources have
the intended owners. A reusable idle buffer and a live animation are different.

## Verification

Run the normal repository syntax and JSON/manifest checks, then:

```sh
node tools/clocks-pacer-motion-check.mjs
node tools/critical-timer-motion-check.mjs
node tools/critical-check.mjs
node tools/critical-preview.mjs
node tools/insight-destiny-motion-check.mjs
node tools/stream-pacer-check.mjs
node tools/insight-preview.mjs
node tools/preview-server.mjs 8937
```

Open `http://127.0.0.1:8937/tools/templates/motion-preview.html` and select **Run browser checks**. These import the production classes and actual Anime.js modules to exercise replacement, interruption, zero motion, outcomes, endpoint styles and cleanup. The workshop also offers Timer, Peril and Critical presentation controls. The Insight link opens a multi-preset preview using production rendering.

For the portrait sequence use `/.preview/critical.html?only=live` and
[the timed comparison](CRITICAL.md#timing-reference). The motion workshop
alone does not exercise the entire portrait renderer.

The workshop supplies lightweight Foundry fixtures. It verifies browser presentation, not live multiplayer synchronization, Dice So Nice playback, GPU performance, or every Foundry window layout. Before release, smoke-test those integrations in a world with the eight features enabled, including long localized labels, rapid turns, repeated reveals and scene changes. No frame-rate improvement is claimed from the library migration alone.

`tools/insight-preview.mjs --artifact=<path>` exports a portable **static settled-state reference**, explicitly labeled as such. Animation previews require the local server and production modules.
