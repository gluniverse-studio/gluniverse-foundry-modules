# Drop a map in

A GM drops a map picture on the table and gets a Scene whose grid lies on the
printed squares. Feature id `map-drop`, settings `md.`, i18n `GLMD.*`, CSS
`glmd-`. Brought over from the studio's own VTT.

## For the GM

Drop one picture, several, or a whole folder on the map or on the list of Scenes
(a window keeps its own drops). Or press **Map from a picture** in the suite's
scene controls. PNG, JPEG, WebP, AVIF, and WebM or MP4 for a moving map.

Each map is a row in the list that comes up:

| The row says | Because |
| --- | --- |
| 30 × 20, squares lined up | Printed squares were found all over it |
| In amber: a guess, or from the file's name | Nothing is printed on it. `Crypt 30x20.jpg` or `140ppi` in the name helps |

A guess stays a guess until a GM looked: whenever its Scene is opened, the list says
so again, until **It fits** or **Line up the grid** is pressed.

**Line up the grid** is the main button on a guess, and is also in the menu of any
Scene with squares, whoever made it:

- drag a box over a block of printed squares and say how many it is (3 × 3 to start);
- or type how many squares wide the map is;
- arrow keys move the grid by a pixel, Shift by a fifth of one. Two corners are
  shown enlarged: if both line up, everything does.

Tokens, walls and lights on the Scene move along with it.

One dropped map opens for you at once (a setting). Your players stay where they
are: the Scene has no ownership and isn't in their navigation. **Undo** deletes the
Scene; the picture stays in `worlds/<world>/maps`, because Foundry can't delete
files.

**Dropped together:** copies of one map become one (without printed squares if
there is such a copy, lined up by the one that has them). Floors of one place
(`Keep basement`, `Keep level 2`) become one Scene with Levels in Foundry v14, if
their pictures are the same size. By day and by night are two Scenes, and a name
with "night" starts dim. The new Scene has global light on, so a map without walls
or lamps can be seen at once.

**What players can find out:** Foundry sends every Scene to every browser. A
player who opens the console can read a new Scene's name and the address of its
picture.

## How it works

`look/worker.mjs` looks at a copy of at most 2400 px, off the page's thread:

- `look/grid.mjs` adds the picture up along its rows and columns and looks for
  lines that come back at the same distance both ways over the whole of it.
- `look/squares.mjs` weighs that against the name and the usual sizes. Only
  printed lines, or lines the name agrees with, count as sure.
- `look/lining.mjs` `sceneFor` turns them into a Scene. Foundry's squares are a
  whole number of pixels, so the picture is drawn a little larger or smaller (the
  file isn't touched) and shifted (`shiftX` in v14, `background.offsetX` in v13).
  The last line is never more than a pixel off.

In the VTT this was measured on 668 maps, 211 of them with printed squares: 99.5%
right from the picture alone, and never sure and wrong. Without printed squares it
was right on 18.6%, which is why a guess always says so. There is no model that
tells maps from other pictures: what you drop becomes a map.

## Checks

```bash
node tools/map-drop-check.mjs            # made-up maps with known squares
node tools/map-drop-check.mjs ~/maps     # also real ones with `30x20` in their name
```
