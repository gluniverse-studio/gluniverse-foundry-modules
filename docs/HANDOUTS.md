# Handouts and the Desk

Things from the world of the game that a player can hold: letters, wanted bills,
field orders, dossiers, maps, photographs, carved stones, or any picture of your
own. The GM makes one in a minute, and shows it to everyone, slips it to somebody
or leaves it on the map. What the party has lies on the Desk.

Feature id `handouts`, settings `ho.`, i18n `GLHO.*`, CSS `glho-`. Words are in
`GLOSSARY.md` (Handouts). The storage decision is
`docs/adr/0034-handouts-live-in-a-vault.md`.

## For the GM

**Handouts** in the suite's scene controls, or Shift+J.

- **Make one**: pick a template and type on the paper. Empty places are not drawn
  on the finished thing. Words get smaller as a place fills up, and the window
  says when something no longer fits.
- **Your own picture**: drop a file anywhere on the window. That is all. PNGs with
  a transparent ground become a cut-out. Put it in a white border or on old paper
  with one press. Drop it on a picture's place to put it there instead.
- **Marks in the words**: `*slanted*`, `**bold**`, `__underlined__`, `~~struck~~`,
  and `||blacked out||`, which never leaves your browser.
- **Look**: variation, wear (clean, handled, ruined), emblem, and a typeface for
  headings and words.
- **Pages** and **a back** for each. Players turn it over by dragging it.
- **Plain text** is for a picture with words in it: what it says, for whoever
  can't read it there.

Everything is saved as you go. When two GMs change the same handout at once, the
second goes on as a copy, so neither is lost.

**Give it:**

- **Show everyone**: it comes up on every player's screen and lies on the party's
  Desk afterwards. The stream sees the front of its first page for six seconds.
- **Slip it**: a small card asks that player alone. Nobody else is told, and
  nothing shows on the stream.
- **Leave it on the map**: press the map where it should lie. Drag to move it. Or
  drag a handout from the list onto the map. Who picks it up decides: the party's
  Desk, their own, or back. The others read that somebody picked something up.

**Undo** and **Put it away for all** are there for a few seconds. **Take it back**
always works, and warns when somebody has read it. Ctrl+K finds handouts by name.

**In a fight** nothing comes up by itself: players get a card, and what they open
stays beside the map.

## For players

**The Desk** is the button at the left edge (drag it up or down), or J. What the
party found is on one side, what is just yours on the other. Drag things about:
on the party's side they move for everybody. `/` finds by any word in them.

Hold one up, turn it over (drag, or ←/→), page with Page Up and Page Down, make
it larger, read it as plain text, show it to everyone or give it to somebody.
**Write a page** makes one of your own; until somebody else has it you can
change it or throw it away.

Without the GM you can read what you have; nothing changes hands.

## Typefaces

Twenty families come with the suite (`assets/handouts/fonts`, subsets, SIL Open
Font License; Special Elite is Apache 2.0), each with a Thai companion. Fonts
added in Foundry's font settings are listed too.

With the **GLUniverse Google Fonts** module the lists offer two dozen Google
fonts that suit handouts, and **Another Google font…** takes any name or
fonts.google.com address. It is added to that module's list and every browser
fetches it when it is first needed, without a reload. Players' browsers then ask
Google for it; the fonts that come with the suite ask nobody.

## What a player can find out

What the interface doesn't show them, from the console: that something lies at a
spot on a scene and its kind (letter, picture, map, object); nothing else. They
can pick up only from the scene they are on, and with token vision only where a
token of theirs is. How far away it lies is not checked: agree on that at the
table. Who has the same handout is told to each of them on purpose ("You and
Mira have this"). Read "What remains" in
the ADR for the limits of Foundry itself. If Foundry can't confirm that the folder
is private, the GM is told.

## Adding a template

1. `templates.mjs`: id, family, kind, size, variants, slots, `draw`.
2. `lang/handouts.en.json`, `GLHO.tpl.<id>`: `name`, `hint`, `v.<variant>`,
   `def.<slot>` (printed until changed), `sample.<slot>` (the gallery).
   Samples are invented: no campaign's names or plot. This repository is public.
3. `styles/handouts-things.css`: `.glho-t-<id>` and `.glho-v-<variant>`.

A sheet is a neutral grey texture over `--paper` with `hard-light`, so one texture
serves every colour. Its outline is a mask (`--out`). Emblems are masks tinted
with the ink. The sheets, objects, emblems and pictures were generated for the
suite and cleaned up with `tools/handouts-art.py`; laid paper, the ink mask and
the paper clip are computed there.

## How it works

`runtime.mjs` is the one place that changes anything: `act(op)` runs on the
authority's browser (`core/gm-authority.mjs`) or is sent to it. `model.mjs`
(pure) says what may happen and who is told. `vault.mjs` keeps it.
One window writes, also when the same GM has two open. What a reload would lose is
in that window's `sessionStorage` until it is back. A save names the `rev` it was
made from. `ui/news.mjs` decides what comes up on a screen.

The marks on the map are drawn on `canvas.interface` in the 2D map. The Diorama
view doesn't draw them, so a player there has to go back to the 2D map to pick
something up. A mark belongs to a scene, not to one of its levels.

## Checks

```bash
node tools/handouts-check.mjs
node tools/handouts-preview.mjs && node tools/preview-server.mjs   # /.preview/handouts.html
```
