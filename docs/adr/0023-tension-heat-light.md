# 0023 · The Tension Clock's heat is light

Status: accepted (2026-11-30). Scoped to the Tension Clock's dial.

## Context

The Tension Clock (docs/TENSION_CLOCK.md) is the time HUD's centrepiece, on every screen and the
stream. Its heat was drawn as flat slabs of the heat tone: a passed Hourly stretch filled solid, a
seated Daily Watch's rim filled solid. The owner judged it cheap, and from a draft of four
treatments chose "lit core" (each seated die lights its own stretch) and asked for it pushed
further, with WebGL allowed.

DESIGN.md's No Glow Rule says nothing glows at rest. A lit core glows, and the clock sits at rest
with dice in it for hours.

## Decision

- **The heat is light, and the light is the signal.** A seated die lights its stretch as a black
  body: white only at the lip by its Socket, a hot step, the saturated body, then cooling to near
  black at the far end, so the hub and the hand stand on dark metal and the colour never washes
  out. Every plate of the wheel is swept 3.5° (the cuts lean, an echo of the 115° cut); a lit
  Hourly plate is machined, with three grooves that stop short of one edge, each shorter than the
  one inside it, fading where the metal is hot and as the clock fills (six plates must never
  close into a bullseye), the cut's 25° grain, a white lip on its Socket edge and a shade on the
  hub side. A fuller clock burns further out by bending the ramp, never scaling it, so the hub end
  stays near black at every rung. On the Hourly face the die also lights the ground round its
  Socket; on the Daily face the lit rim falls off the same way toward each plate's ends, and so
  do its lines: a lit Watch's lip and its arc of the edge carry the plate's own light over a dark
  line, and the ticks are cut for their ground. The rim reads as dice burning, not as a ring. The No Glow Rule stands for every
  other surface: the exception is this dial's heat alone, because here the glow is the thing the
  clock is saying (how close the Complication is), not decoration on a panel.
- **Calm at rest, loud at the moment.** A clock sitting with one to four dice barely moves: the
  heat drifts two slow turns a loop (`HEAT_FLOW.drift`; measured, a lit plate changes about half
  a percent on average over 5 s), with no filaments and no embers. The loud motion is the stir
  (`HEAT_STIR`), one value a stretch: a pour or a drain stirs the plate it runs on (a faster run,
  filaments drawn along the flow, embers, a hotter plate, its grain and machining melted) and that
  plate settles over 2.6 s while the others keep their rung's; one step from the Clearing every
  plate simmers and throbs, a heartbeat; full, they burn. An ember's core is floored in device
  pixels, so it holds on an ordinary display.
- **WebGL draws it, on the context the HUD already has.** The shader (`tension/heat.mjs`, pure)
  draws through the weather's shared WebGL2 context (`weather/effects.js` `SharedFx`, the
  renderer's `drawProgram`) and copies each frame onto a 2D canvas, so lighting the clock opens
  no new browser context. The canvas sits in a `<foreignObject>` the dial seats over its ground
  and under its ticks, segments, Sockets and hand, so it turns, recoils and dims with the dial,
  and everything structural stays crisp SVG. The strikes (paper for the hitstop) still paint
  over it.
- **The SVG draws the same plate where WebGL cannot.** `dialSvg(..., { heat: "svg" })` draws the
  plate as a gradient from the Socket with the same ramp (`HEAT_RAMP`, `HEAT_REACH`, `heatNear`
  in `dial.mjs`), held still. A layer that cannot get a context or compile its program hands the
  dial back its SVG plate for the session.
- **It moves only while there is something to show.** The flow runs at 30 fps while ambient motion
  is allowed, sheds through `Budget.ladder("clocks-tension-heat", SHED_ORDER)` (the full rate,
  then the flow, then resolution), holds still while combat locks the clock, and is a registered
  `Surfaces` surface. The pour and the drain are the layer's own tweens at full rate.

## Consequences

- `tools/tension-clock-check.mjs` pins the uniform list against the shader and the host's writes,
  whole turns on every rate, the shed order, the shared context, the slot's place in the dial,
  the plates in the SVG path, and the HUD's wiring. It cannot compile GLSL: after touching
  `heat.mjs`, look at `/.preview/time.html` (`node tools/time-tracker-preview.mjs`).
- From three dice up the plate's body is the rung's own `--gltn-tone`, so the chrome (edge, lips,
  wells, wash) and the plate are one colour.
- The colours are read from the dial box's computed `--gltn-heat`, `--gltn-heat-hot`,
  `--gltn-heat-white`, `--gltn-ink-0` and `--gltn-ink-4` through a 1×1 canvas. The three heat
  colours are typed and stated per rung in the sheet (steel on paper for one and two dice, the
  ember, then red whose hot side runs to the ember, never to pink), so the light glides with the
  rung and never restates a core value. The warm white is derived (the amber 26% into paper), not
  a new core token.
