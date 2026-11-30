/**
 * PF2e HUD — class kits, the breech: the reload's rack and its timing.
 *
 * The chamber's panel is a rail drawer (kits/view.mjs AMMO): the chamber as
 * a slab at its head, the rounds the character carries as rail rows under
 * it, one row per kind with its count. A load lifts the chosen row's round
 * out of the rack to the chamber's mouth, and PF2e's answer snaps it home.
 * No drum, no bolt, no lever: HUD parts that move (owner, 2026-11-30). Two
 * things about it are stated here once, because two files have to agree on
 * each:
 *
 *   the rack    which row is chosen as the selection steps. The view draws
 *               the panel on one row, drive.mjs steps it under the keys and
 *               the wheel; the stylesheet places the rows on `RACK.pitch`.
 *   the reload  when each step of a load lands, as fractions of one length
 *               (`RELOAD.length`, a motion token, so the tier scales it). The
 *               stylesheet plays the steps from `--gph-klock`, which drive.mjs
 *               writes from this table; kits/moments.mjs times the sounds
 *               from it and the host the drawer's return to the gauge.
 *
 * Pure.
 */

/** The rack: the px from one row's top to the next (a 28px rail row and a
 *  2px gap, as `.gph-dlist` lays out; the stylesheet's `--gph-bpitch`), and
 *  how many rows stand at once (`--gph-bpagen`). Past that the rack pages
 *  by whole pages, so every row still stands on the pitch. */
export const RACK = Object.freeze({ pitch: 30, page: 7 });

/** The row a step of `dir` rows from row `at` lands on, in a rack of `n`:
 *  the rack has ends, it does not wrap. A step of a page is `dir` ±page. */
export function rackStep(at, dir, n) {
  if (!(n > 0)) return 0;
  return Math.max(0, Math.min(n - 1, Math.round(at) + Math.round(dir)));
}

/** The page row `at` stands on. */
export const rackPage = (at) => Math.floor(Math.max(0, Math.round(at)) / RACK.page);

/** What row `r`'s count reads once a round of it is seated, from kit `k`
 *  as it stands (`remaining` the rounds in the chamber, `capacity`). A round
 *  of the kind already in a full chamber goes in only after the chamber is
 *  emptied back into the pack (kits/act.mjs loadRound), so the count comes
 *  back up by what was in it before it goes down by one: on a one-round
 *  chamber it does not move at all. */
export function rackAfter(k, r) {
  const rounds = k?.loaded ? Math.max(0, k.remaining ?? 0) : 0, room = (k?.capacity ?? 1) - rounds;
  return Math.max(0, (r?.qty ?? 0) - 1 + (r?.on && room <= 0 ? rounds : 0));
}

/** What the kind in the chamber reads when ANOTHER kind is seated: the
 *  chamber is emptied back into its stack first. */
export const rackBack = (k, r) => (r?.qty ?? 0) + (r?.on && k?.loaded ? Math.max(0, k.remaining ?? 0) : 0);

/**
 * The load, once PF2e has seated the round. `length` is the token one
 * length is read from; the rest are fractions of it:
 *
 *   lock   the round snaps home past its seat and settles back on it (a
 *          detent), a light runs the chamber's lip and the scope's glint
 *          catches the round's end; the cut wipes the chamber, the tag
 *          stamps and the row's count rolls
 *   sink   the drawer starts back down into the gauge, on the snap's
 *          rebound (a loaded weapon is not looked at), and the round drops
 *          out of the chamber into the gauge's slot
 *   land   the gauge has it: the slot takes the round's name
 *
 * Before any of it, on the press, the round is only PRESENTED at the
 * chamber's mouth (the `feed` stage): nothing is seated until PF2e says so,
 * and a load PF2e refuses backs out from there.
 */
export const RELOAD = Object.freeze({ length: "--gl-d-slow", fallback: 920, lock: 0.42, sink: 0.62, land: 0.9 });

/** The stages a breech is drawn in (`data-stage`); none is the open breech. */
export const STAGES = Object.freeze(["feed", "seat"]);
