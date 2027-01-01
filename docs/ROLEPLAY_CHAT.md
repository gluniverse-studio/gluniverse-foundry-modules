# Roleplay Chat

Feature id `roleplay-chat`, settings prefix `rp.`, i18n `GLRP.*`, CSS prefix `glrp-`.
Any system, Foundry v14 only (it speaks v14's chat API), off by default.

At a real table you hear who is speaking, see who they are looking at, and know
when somebody steps out of the scene to ask for the crisps. Online, all of that
collapses into one chat log. This feature gives it back, and adds two things a
physical table cannot do: a line hangs over the character who said it, and a
thought can be shown without anyone saying it aloud.

## What the player sees

**The look.** Ink and Signal (DESIGN.md): solid black ink plates with paper type
and the suite's chamfer on the lower right corner, quiet enough for any campaign.
Every value is an alias of the core `--gl-is-*` family under `--glrp-*` on the
feature's own roots. The only colour is the tone of the line: Say is paper, Do
amber, Think info blue, the Narrator dim and table talk steel.
The composer portrait opens the speaker picker. Its tooltip gives the full
name and source. The log carries the same portrait, with quotes, a pen nib
or three dots for speech, action or thought. The editor keeps the matching
solid, heavy or dashed edge.

**The switch.** One row above the chat box holds the speaker and mode icons.
The modes are `OOC | Say | Do | Think` for a character and `OOC | Narrate`
for the Narrator. Someone without a speaker sees OOC and the reason. The
pressed tab sits on a slab of its tone, and when the mode changes the slab slides
from the old tab to the new one, carrying its colour across. Out of character the
chip steps back. The keys are on each tab's tooltip; there is no hint line under
the box any more, which gives the sidebar's log that row back.

**The box** reads like the line it will become, so the mode shows without colour
too:

| Mode | Box |
| --- | --- |
| Say | A solid spine, the line between quotation marks |
| Do | A heavier amber spine, the speaker's bold name in front, the narrated serif |
| Think | A dashed spine, the narrated serif in a blue-tinted paper |
| Narrator | A dim spine, the narrated serif |
| OOC | No spine, only the box's hairline |

In character, a header inside the box names who is speaking and how ("SERI VALEN
· SAYS"), and the box sets the line the way the log will print it: Say between
quotation marks, Do after the speaker's bold name, Do and Think in the narrated
upright serif. Nothing is drawn while the box is empty, so the marks never sit
beside Foundry's placeholder. The header and the name are custom properties the
composer sets on the box (`--glrp-head`, `--glrp-speaker`).

**Asides.** Inside a Say line, `*draws her blade*` is an action rather than
words: "Hold the line! *draws her blade* Run!" prints as “Hold the line!” *draws
her blade* “Run!”, with the aside in the narrated voice and the Do hue. It works
in the log, on the bubble, in the caption lane and on the stream card. The rule is
`splitAsides` / `asideRuns` in `core/rp-mode.mjs`: a star pair holding at least
one non-space character, no newline and no markup; `**` is never an aside, and a
star touching a Latin letter or digit on its outside is arithmetic ("2*3*4").
Thai beside a star still counts, because Thai runs words together. Stars in a
thought or a Do line are left as typed. The message stores the stars, so nothing
is lost on a client without the feature.

**Typing.** While a player writes an in-character line, a small "…" pill sits on
their token's top-right corner for everyone who can see that token, and leaves
when the line arrives. See [Privacy](#privacy) for what it carries.

| Key | Does |
| --- | --- |
| Alt+Q | Out of character / in character |
| Alt+W | Say, Do, Think, in turn |

Both are Foundry keybindings (`rp.toggleIc`, `rp.cycleMode`) and can be rebound.
Foundry does not run keybindings while a text field has focus, so the box carries
a keydown listener of its own that matches the *configured* bindings; a rebound
key works in the box too.

**Slash commands** post one line without moving the switch: `/ooc`, `/ic`,
`/em`, `/emote`, `/me`, `/think`. `/w` and every other Foundry command are left
alone. `/think` is registered in `ChatLog.CHAT_COMMANDS` so it also works from a
macro.

**The speaker.** A player speaks as their assigned character, or picks another
actor they own from the chip. A GM's chip follows the selected token (`AUTO`),
or is pinned (`PINNED`) to any token on the viewed scene or to the **Narrator**.
A pin survives a scene change and is listed as off scene; its lines go to the
caption lane. While the Narrator speaks, Say/Do/Think are hidden and every
in-character line is narration.

**Over the canvas.**

| Mode | Drawn as |
| --- | --- |
| Say | Ink lettering on paper with a tail pointing to the speaker |
| Do | A caption under the token, in upright serif, led by the name in amber |
| Think | A blue-tinted thought with three dots and two trailing beads, in upright serif |
| Narrator | A film subtitle in the caption lane above the hotbar |
| OOC | Nothing. The log only |

On the map, a portrait opens through a brief ink tint beside the speech or thought.
Consecutive lines from the same speaker share one portrait and signature.
Speech shifts inward near the screen edges, with the tail following the
token. A stack can switch sides when it would run off screen, provided
the other side is free. Both the canvas and Diorama use this placement.
Action captions and narration keep a dark ground on bright maps.

A line whose token is not on the viewed scene, is hidden, cannot be seen, or is
off screen goes to the caption lane instead, with the speaker's portrait. A line
lives 4 s plus 60 ms per character, capped at 12 s. Up to two lines stack on a
token and three in the lane; an older line dims, the oldest leaves.

Bubbles scale with the square root of the canvas zoom, clamped to 0.8 to 1.15, so
they stay legible zoomed out and do not swamp the map zoomed in. Nothing here
carries a backdrop blur, the lane and the switch included: every plate is solid
ink, and a blur under a plate over the map is redrawn on every frame of a pan.
That cost sits on the GPU and does not show in a preview's frame intervals
(measured on the preview: about 4.2 ms per uncapped frame with or without it),
so the check refuses a `backdrop-filter` outright. A resize observer caches each bubble’s dimensions so the ticker need not measure them. The lane is centred over the hotbar, never under an open
sidebar (`laneBox`), and follows the suite's Interface Scale.

**The chat log.** An in-character entry keeps Foundry's element (timestamp,
delete button, anything another module added) and swaps the sender line for a
portrait, name and delivery (Says, Does, Thinks). Say is quoted, Do and Think are in the narrated voice, the Narrator is
centred between hairlines like a line of a book, with no spine. A Do line's name
is put in front as nodes, inside the line's first paragraph when it has one, so
the body Foundry rendered is never re-parsed. An out-of-character entry keeps Foundry's look
and gains an OOC tag beside the name.

## Who is speaking

Over a top-down map with a dozen NPCs on it, nobody can tell which one the GM is
voicing. The GM marks it, and every client puts a tag over that token with its name
between two live voice meters.

**The key** is **Alt+E** (`rp.speak`, GM only, rebindable). A tap latches the
token under the pointer, or the selected one when the pointer is over nothing. A
hold is push-to-talk: the marker ends when the key comes up. Pressing the latched
speaker keeps the marker up until the key comes up, then stops it, tap or hold. A
tap with nothing under the pointer or selected stops it too. Tapping
another token hands over in one press. The key works while typing in the chat box,
and the release is heard on the window, so a push-to-talk ends even when the key
comes up somewhere Foundry runs no keybinding (Foundry's own key-up is not used,
because it fires when a text box takes focus). The release watched is the physical
key that went down, so universal keybindings, where a binding's letter may sit on
another key, cannot leave it stuck. In the chat box the keys are matched the way
Foundry does, by the typed letter first and the physical key only when no letter matches. Alt-tabbing away counts as letting go. The token HUD has a microphone button that latches or stops the same way. A
hidden token cannot be marked. The rules are `speakDown`, `speakUp` and
`speakToggle` in `model.mjs`.

**The look.** A narrow ink tag stands over the token's top edge, at the token's
screen scale. The name sits between two fans of three bars in Say's paper, tallest
beside the name, and name and bars stand together on a paper rule that runs on into
the wedge pointing down at the token: one paper mark. The name is 700 rather than
Lead's 600, because the tag is read across a map and on a compressed stream. A long
name loses its middle and keeps a short last word (`speakerTagName`), so "Goblin
Skirmisher 3" and "Goblin Skirmisher 4" stay apart; a hidden name is set as an
uppercase label, so "UNKNOWN" reads as a state and not as somebody of that name.
Arriving is one movement: the rule is struck from the middle, the slab lifts off it,
the name and then the fans rise outward, and the wedge drops onto the token last.
When the GM switches to someone else, the previous speaker's tag turns steel with its
fans at rest for 6 s (`SPEAKING.last`). Stopping runs the arrival backwards and
quicker. While a balloon is drawn over the speaker, the tag folds to its two fans,
which meet as one, and stands on top of the balloon, because the line already names
them.

**The mic.** With **Mic moves the speaking tag** on (`rp.mic`, a GM's client
setting, off by default), the GM's microphone moves the fans. Each reading (0 to 1,
lifted gently as `level^0.75` so a murmur still stands off the rule) goes in beside
the name and the two before it move outward, so a syllable leaves the name on both
sides (`--glrp-v0..2`, written by `overlay.mjs`). The mic
never starts or stops a marker, because it cannot tell a line in character from
narration. It is open for as long as the setting is on, so the first syllable is not
lost to a warm-up. Only a smoothed loudness level leaves the browser, at 10 Hz, as
whole hundredths. **Mic sensitivity** (`rp.micGate`) is the room's noise floor. The
device is picked in the Control Room. Browsers open a mic only on https or
localhost; anywhere else, or when refused, the GM is told once and the tag stops
following the voice. A mic only counts while its track is live and its audio is
running: unplugging it, revoking it, or a browser that has not woken its audio yet
sends every tag back to its rest, and the marker stays up. With no mic the fans rest
at half height under one regular pulse that runs out from the name, plainly not a
voice; at the suite's zero motion tier they hold still near full.

**Off screen.** A viewer for whom the speaker is on another scene, out of their
sight or off their screen gets a **Speaking** plate in the caption lane with the
portrait and name. When the token is visible and only off screen, a paper chevron
on the screen's edge points toward it (`edgePoint`). `speakingRoute` decides tag,
lane or nothing, frame by frame as the view moves.

**The chat box.** Marking a token pins the composer to it, so a line typed meanwhile
comes from that speaker, and a paper badge with the meter sits beside the chip
(ON MIC, in its name and tooltip). The marker never writes the saved pin: it holds
the speaker in memory over it, so stopping, or reloading, leaves the pin the GM chose.
Picking someone in the chip while a marker is up drops that hold, and the pick wins.

**What ends it.** The key, the HUD button, the token being deleted or hidden, the GM
moving to another scene, the setting being turned off (every client drops it at
once, steel tags too, and ignores starts while it is off), and the GM leaving the
game, or being made a player (read with a player's rights, a hidden name would show).
Combat does not. Two windows under one GM login hand the marker between them like two GMs. The
window voicing a speaker says so again every 15 s (`SPEAKING.renew`), and a marker
nobody has heard about for 50 s ends by itself (`SPEAKING.expire`): a window closed
while the same login stays connected in another sends no stop, and the server
reports no departure. A client that loses its connection lets go of what it shows
and, a GM, of what it holds; on the way back it asks again. The speak key does
nothing while the connection is down, since a start sent then would go out late.

**The stream.** The stream login draws the marker whatever **Bubbles on the
stream** says: the cards show a line, and nothing else shows who is talking. The
stream camera takes the speaker into its group shots (see
[STREAM.md](STREAM.md#camera-modes)); `rp.speakingCamera` turns that off.

**The wire.** A start carries a scene id, a token id, an order stamp (the server's
clock, as Foundry keeps it in step on every client) and whether a mic drives the level; a stop carries the ids and the stamp; a level carries the ids
and a whole number. With two GMs, every client keeps the start with the later stamp
(ties go to the higher user id), and a stop counts only from the GM who holds that
token, so all clients settle on the same speaker (`speakSupersedes`). The order of the
last message taken is kept after a stop, so a start delayed past a later start and
stop stays out. Turning the
mic on or off re-sends the start, so viewers know whether to follow a level. No name, no art: each
viewer reads the name as they read a line from that token, so a hidden name is
"Unknown" here too. Every receiver honours it only from a GM the server attests
(`acceptSpeaking`), and drops anything that is not the right shape (`validSpeak`). A
client that loads late asks once (`speakQuery`, which anyone may send), and the GM
who is voicing someone answers that client alone. The typing pill and the marker
share one socket handler (`socket.mjs`), because the suite keeps one per feature.

## Emotes

While the [Emotes](EMOTES.md) feature is on, a smile beside the chip opens its
picker, the emote is shown by the speaker the chip names, and `:joy:` in any line
is drawn in the log, the bubbles, the lane and on the stream. An emote shown
within six seconds of a Say, Do or Narrator line stays on it as an answer.

## What it posts

| Mode | Style | Flag | Speaker |
| --- | --- | --- | --- |
| Say | IC | `rp.mode: "say"` | the actor / token |
| Do | EMOTE | `rp.mode: "do"` | the actor / token |
| Think | IC | `rp.mode: "think"` | the actor / token |
| Narrator | IC | `rp.mode: "narrator"` | alias "Narrator", no actor, no token |
| OOC | OOC | `rp.mode: "ooc"` | none |

The flag is `flags["gluniverse-foundry-modules"].rp.mode`, read and written only
through `core/rp-mode.mjs` (`rpModeOf`, `rpModeFlags`), which accepts both the
nested and the dotted shape. A Do line is stored **without** the speaker's name
at its front (typing "Seri draws her blade" stores "draws her blade"); the name
is put back by every renderer, so it is never doubled. Thai runs words together,
so a Thai name typed straight onto a Thai line ("น้ำฝนหยิบแผนที่") is cut too. The
limit is a short Thai name that is also the start of a longer word: a speaker
named "น้ำ" writing "น้ำฝนตก" loses "น้ำ".

Every message is created with `chatBubble: false`. Foundry otherwise draws its
own bubble for an IC message from the client that receives it, which would put
two bubbles over the token and draw one for a viewer this feature has refused.

## Privacy

Visibility follows the message exactly. Nothing is drawn over the canvas, and no
log entry is restyled, for a viewer who cannot read the message
(`model.canView`: whisper recipients, the author and GMs; a blind roll only for
GMs). A head is never added over a body Foundry has already replaced, because it
would name the speaker of a line the viewer was not sent.

Typed text follows Foundry's own message mode (Public, Private GM, Blind, Self),
so a whispered Do is a whispered Do. A slash command always posts publicly, as
Foundry's own `/ic` and `/emote` do. Foundry's "In character" message mode button
is hidden while the feature runs, because the switch is the in-character control
and two would disagree; a client left on it is reset to Public.

A speaker whose name players may not read is "Unknown" to them, in the log, on
the bubble and on the stream, and keeps their portrait. The rule is one function,
`speakerNameHidden` in `stream-cards/text/read-text.js`. On PF2e it reads the
token's `playersCanSeeName` and the system's name visibility setting. Elsewhere
it reads the token's display name: Hover and Always are readable, anything else
is hidden. GMs always see the real name, with a small mark beside it.

**The typing indicator** carries a scene id and a token id over the suite socket
and nothing else: no text, no name. It is still a claim about somebody, so a
receiver draws it only when the server's attested sender (`meta.attested`) is a
GM or owns the token's actor, and only over a token that viewer can see
(`acceptTyping`). A writer announces nothing for a whisper or a blind line, a
hidden token, the Narrator, OOC or a slash command (`shouldAnnounceTyping`). It
pings at most every 2.5 s while text is in the box and says it stopped when the
box empties, the line is sent or the mode leaves character; a receiver drops a
pill after 6.5 s without a ping, so a client that closes mid-sentence leaves
nothing behind. It follows the same switches as bubbles (the client's own
**Bubbles and captions**, and the stream login's suppression), and the world
setting **Typing indicator** (`rp.typing`, on by default) turns it off for
everyone.

## The stream

A line from this feature becomes a stream chat card through the shared reader,
`stream-cards/text/read-text.js`, described in [STREAM.md](STREAM.md#plain-rolls-and-chat-text).
Say is speech, Do an emote, Think its own `thought` row, Narrator a narration
card on the speech row, OOC out of character (off by default). The card takes the
mode's tone colour from `styles/roleplay-chat.css`. A spoken line's asides ride
the card model as `text.runs` and are built as `.glus-rc-aside` spans through
text nodes, never markup.

**Thai.** The suite bundles the Thai subset of Google Sans (`--gl-thai`, see
DESIGN_SYSTEM.md rule 7) and every stack here names it straight after its Latin
face. Cormorant has no Thai, so a Thai word in a serif line comes from Google
Sans, brought level with the serif's x-height by `font-size-adjust: ex-height
from-font`. That property is reset by the `font` shorthand, so its rules sit after
the ones that set the font. Names that clip (`overflow: hidden` on a tight line
box) are given room for Thai tone marks above the line. On the stream, a short
line is set larger (`quoteSize`), counting Thai stacked marks as no width.

On the stream login itself, bubbles and captions are **off** unless the GM turns
on **Bubbles on the stream** (`rp.streamBubbles`, a world setting, in the Control
Room under Roleplay Chat). The roll cards already show the line, and a capture
with both shows it twice. The section is GM only.

## Files

```
scripts/core/rp-mode.mjs                 the mode flag and the aside rule
scripts/features/roleplay-chat/
  index.mjs        adapter and lifecycle
  constants.mjs    ids, setting keys, hooks, CSS names
  model.mjs        PURE: modes, composer state, slash parsing, message data,
                   speakers, privacy, routing, timing, zoom, key matching, i18n
  render.mjs       PURE: every piece of markup, escaped
  settings.mjs     settings and keybindings
  speaker.mjs      who is speaking, the picker
  identity.mjs     a message's shown name and art, hidden-name rule
  composer.mjs     the bar, the box's keys, the picker's keys
  send.mjs         intercepting a typed line, /think
  log.mjs          the chat log entry
  overlay.mjs      bubbles, captions, the lane, the typing pill, the speaking tag
  typing.mjs       the typing indicator's socket, both ends
  speaking.mjs     who the GM is voicing: the key, the HUD button, the wire, the pin
  mic.mjs          the GM's microphone, as a level
  socket.mjs       the one socket handler, routing typing and speaking
  panel.mjs        the Control Room section
scripts/features/stream-cards/text/read-text.js   PURE: the shared text reader
styles/roleplay-chat.css
templates/roleplay-chat/section.hbs
lang/roleplay-chat.en.json
```

## Seams that fail silently

**A typed line is intercepted only when the chat box sent it.** Foundry calls
`ChatLog#processMessage` for the box and for every chat macro. The `chatMessage`
hook therefore acts only while the box is *armed* by an Enter keydown in it,
cleared on the next task. Without that, a macro that posts "/r 1d20" in a player's
name would be rewritten as their character saying it.

**The hook returns false only when it handled the line.** Returning false tells
Foundry the message was dealt with, and Foundry clears the box and files the line
in history. A user with nobody to speak as is out of character, so their plain
text posts as OOC; `/ic`, `/em` or `/think` with no speaker returns nothing, so
Foundry's own error is what they see and their text stays in the box rather than
being silently eaten.

**The notification area is a grid.** With the sidebar collapsed, Foundry moves the
chat box into `#chat-notifications`, a two-row grid. The bar is given a row of its
own there (`#chat-notifications:has(> .glrp-bar)`); without it it lands in the
message row and pushes the box off screen. The bar carries its own solid ink for
the same reason: there is no sidebar behind it, and several systems make the
sidebar transparent anyway. The ink and the chamfer are on the bar's `::before`,
because a clip-path on the bar itself would clip the picker that opens above it.

**`renderChatInput` fires every time the box moves** (sidebar, popout,
notifications). The bar is a single element, moved to sit before whichever box
Foundry just rendered.

**The bar repaints only when its markup changes.** A dozen hooks ask for a render.
Rebuilding on every one reset the picker's scroll, dropped the hover and would
replay the slab's slide for a mode that never moved. When the pressed tab does
move, `composer.mjs` hands the new slab the old position and tone (`--glrp-from`,
`--glrp-from-tone`) and `glrp-ink-slide` takes it there; the label it is heading
for keeps its tone until the slab arrives (`glrp-tab-on`), or it would be ink on
black for a moment.

**Foundry's message mode is a client setting.** It fires `clientSettingChanged`,
not `updateSetting`. A writer who switches to a whisper mid-sentence takes the
"…" down there and then (`refreshTyping`), rather than at the next keystroke.

**A stack replaced by another shape still has an element.** A Think arriving over
a token whose Say is still leaving builds a new stack under the same key; the old
one's element is removed when its last line has left, map or no map.

**Bubbles are placed on the PIXI ticker** from `canvas.stage.worldTransform`, the
pattern pf2e-odds' line badges use. They are DOM, so they stay crisp at any zoom
and take the suite's type, but they must be re-placed every frame the canvas
moves; a token that becomes hidden hides its bubble on the next frame.

**The 3D view covers the board.** While Diorama's view is open, the stage
transform names a spot on a board nobody can see, so bubbles are placed from
Diorama's api (`api.features.diorama`: `isOpen`, `tokenAnchor`, `project`)
instead. Say and Think hang over the standee's head, Do sits at its feet on the
3D ground (the token's centre projected at its elevation), the typing pill beside
the head. The scale is the view's screen px per scene px around the token, fed
through the same `overlayScale` clamp. Placement runs on animation frames while
the view is open and something is up, because the 3D camera and a hopping standee
move with no canvas frame behind them; each loop notices the view opening or
closing and hands over. A token Foundry hides from the viewer, or one with no
standee on their board (`tokenAnchor` null), gets no bubble and no pill, and a new
line for it goes to the caption lane. The bubble layer is `--gl-z-sticky`, above
the view's `--gl-z-base`. Every access is guarded, so the feature runs the same
with Diorama off or absent.

**The leave animation is timed in JS.** A line is removed `LEAVE_MS` after it
starts leaving, which must cover `--gl-d-glide`. The check compares the two.

**Foundry clips the chat box.** `#chat-message` is `overflow: hidden` at a fixed
height, so the Say tail and the Think puffs are drawn inside the box's own bottom
padding, not hung below it. The box's content is absolutely placed inside its
container, so the header moves it down with `top`, never padding: a padded line
would scroll under the header.

**An empty box is `<p><br></p>`.** The in-box quotes and Do name are drawn only
when the box is not that, or they sit beside Foundry's placeholder, and a mark
drawn after the paragraph's break lands on a line of its own.

**The typing pill is placed by its own transform.** `.glrp-enter`'s rising
entrance animates `transform`, which would overwrite it; the pill fades in
instead.

**`font-size-adjust` is inherited as a number.** An aside's adjust is computed
from the serif and inherited by its quote marks, which shrinks them on the sans;
the marks reset it.

## Validation

```bash
node tools/roleplay-chat-check.mjs
```

Zero problems required. It imports the pure modules under Node and pins: purity
and nothing at import; the styles, flags and filter rows agreeing across
`rp-mode`, the model, `read-text` and the chat filter; message building, slash
parsing, the composer cycle and speaker resolution; privacy and routing; timing,
stacking and `LEAVE_MS`; key matching; Thai names on Do lines; the aside rule
and its quote edges; the composer's header, icons and in-box marks; the typing
indicator's announce and accept rules and its socket shape; the speak key's tap, hold, switch
and stop, the mic level curve, the speaking message's shape and who may send it, the
tag-or-lane route, the edge chevron and the tag's name cut; that every markup string is escaped and
every class it emits has a rule; the CSS rules of the design system, including
Ink and Signal's (every `--glrp-*` ramp step an alias of `--gl-is-*`, no Etched
Glass token, Think on the core info hue, nothing under 11px, the core focus,
disabled and press states); every
literal and dynamic `GLRP.*` key; and the wiring (`module.json`, the feature
index, the GM-only panel section, off by default).

The stream side is covered by `node tools/stream-check.mjs` and
`node --test tests/stream-text-reader.test.mjs tests/stream-chat-filter.test.mjs tests/pf2e-basic-cards.test.mjs`.

To see it:

```bash
node tools/roleplay-chat-preview.mjs && node tools/preview-server.mjs
```

then `/.preview/roleplay-chat.html` (`?only=1|2|3|4` for one section). It draws the
shipped markup, model and stream cards: a player's screen with every mode, the
switch in each state, the stream cards, and the speaking marker on a dark and a
bright map looping through arrive, a voice, a switch and a stop (`?still=1` for a
settled frame). It cannot show Foundry's own chat
log or box; only a live session does.
