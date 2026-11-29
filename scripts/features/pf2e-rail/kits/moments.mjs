/**
 * PF2e HUD — class kits, the moments: what a change of kit state plays.
 *
 * Read off the difference between the kit drawn and the kit about to be
 * drawn, like every rail moment (moments.mjs), so a beat plays once, for the
 * change that caused it, whether the change came from a press on the rail,
 * the sheet, a macro or another client:
 *
 *   load     a round goes into the chamber         (it snaps home in the chamber)
 *   fire     the round is spent                    (the slot reads Empty; quiet)
 *   unload   a round is taken back out             (it is drawn from the chamber)
 *   aim      Aim is taken                          (the tag fills on the mark)
 *   loose    the round is fired while aimed        (the held breath is let go)
 *   deed     One Shot, One Kill is armed           (its slab is struck in)
 *   cut      the deed is spent or put away         (the slab is cut through)
 *   ignite   Panache lights                        (the flame catches)
 *   spend    Panache goes out                      (the flame is cut)
 *   stoke    a brief Panache becomes full          (the wick rides up)
 *   spark    the divine spark moves to an ikon     (the spark travels)
 *   morph    a weapon changes form                 (the wheel turns)
 *   mark     a quarry is marked                    (the cut wipes the slot, the tag stamps)
 *   unmark   the quarry effect is gone             (the reticle lets go)
 *   stance   a stance is taken                     (the sigil strikes)
 *
 * Flurry of Blows is a press, not a state, and plays from its press.
 *
 * Each beat has a sound (`KIT_SOUNDS`, earshot-made WAVs in
 * assets/pf2e-rail/kits/) and a class on the gauge, `is-<beat>`. A beat with
 * steps has a sound for each (`KIT_CUES`): the reload's lock and its settle,
 * timed from the one table the motion is timed from (kits/breech.mjs). A
 * shot is not this module's to stage: when PF2e spends the round the gauge
 * says so, quietly, and that is all.
 *
 * Pure.
 */
import { RELOAD } from "./breech.mjs";
import { panacheCues } from "./panache.mjs";
import { HOLD } from "./hold.mjs";
import { DEED_HERO } from "./deed.mjs";
import { HERO, MARK } from "./mark.mjs";

export const KIT_BEATS = Object.freeze(["load", "fire", "unload", "aim", "loose", "deed", "cut", "ignite", "spend", "stoke", "spark", "morph", "mark", "unmark", "stance", "flurry"]);
/** Sounds that are a step of something rather than a beat: the breech
 *  opening, one row of the rack, a round presented (all three from a
 *  press, kits/act.mjs), the hero's slash, the reload settling; Aim's press presented
 *  (`draw`) and its tag snapping onto the mark (`hold`); a quarry presented in the slot, its
 *  tag stamping, a press that marks nothing, the hero beat's slash
 *  (kits/mark.mjs); and Panache's (kits/panache.mjs): the strike, the
 *  flame catching full or low, the jet, the cut snuffing it, a flame
 *  guttering out. */
export const KIT_STEPS = Object.freeze(["breech", "detent", "feed", "whoosh", "settle", "draw", "hold", "slam", "stamp", "card", "pin", "unpin", "deny", "slash", "strike", "catch", "catch-low", "flare", "snuff", "gutter", "panache-stamp", "finisher"]);
/** Hero beats (RULES §11): played from PF2e's answer on the owner's own rail,
 *  never from a diff, so not in KIT_BEATS. `kill`: One Shot, One Kill spent
 *  (kits/deed.mjs). */
export const KIT_HEROES = Object.freeze(["kill"]);
/** A beat that sounds as one of the steps: a mark is the tag stamping (the
 *  shipped low ping is gone), letting go its release. */
export const KIT_ALIAS = Object.freeze({ mark: "pin", unmark: "unpin" });
export const KIT_SOUNDS = Object.freeze(Object.fromEntries([...KIT_BEATS, ...KIT_STEPS].map((b) => [b, `assets/pf2e-rail/kits/${KIT_ALIAS[b] ?? b}.wav`])));

/** How loud a sound plays against the kits' volume (every WAV is levelled
 *  alike, so the mix is here): the snap is the loudest thing a reload does,
 *  the rest of the reload is under it, and one row of the rack is a
 *  small click. */
export const KIT_LEVELS = Object.freeze({ load: 1, breech: 0.85, settle: 0.7, feed: 0.7, unload: 0.7, whoosh: 0.6, detent: 0.4, draw: 0.45, hold: 0.8, loose: 0.5, deed: 0.75, cut: 0.6, slam: 0.9, stamp: 0.85,
  pin: 0.8, mark: 0.8, card: 0.45, unpin: 0.6, unmark: 0.6, deny: 0.5, slash: 0.6,
  strike: 0.75, catch: 0.9, "catch-low": 0.7, stoke: 0.7, flare: 0.85, snuff: 0.9, gutter: 0.6, "panache-stamp": 0.6, finisher: 0.95 });

/**
 * The sounds of one beat, as `[sound, at]`, `at` a fraction of the beat's
 * length. `long` is the whole reload, played on the open breech; without it
 * the beat is the gauge's short form (the change came from the sheet, a
 * macro or another client, or the breech was put away).
 */
export function kitCues(beat, { long = false, kind = null } = {}) {
  if (beat === "load") return long ? [["whoosh", RELOAD.slash], ["load", RELOAD.lock], ["settle", RELOAD.land]] : [["load", 0]];
  /* the tag's slab snaps at HOLD.snap; from the sheet, the gauge's click */
  if (beat === "aim") return long ? [["hold", HOLD.snap]] : [["aim", 0]];
  /* the deed's hero: the slab lands, is sliced, the second line stamps */
  if (beat === "kill") return [["slam", 0], ["cut", DEED_HERO.slash], ["stamp", DEED_HERO.stamp]];
  if (beat === "mark") return [["pin", MARK.stamp]];
  /* Panache: the instrument's moment (kits/panache.mjs), or the gauge's short beat */
  if (long && kind && ["ignite", "spend", "stoke"].includes(beat)) return panacheCues(kind);
  if (beat === "ignite" && kind === "brief") return [["catch-low", 0]];
  if (beat === "spend" && (kind === "release" || kind === "lost")) return [["snuff", 0]];
  return KIT_SOUNDS[beat] ? [[beat, 0]] : [];
}
/** The table a beat's length is read from (its token and fallback in ms):
 *  Aim's is the hold's, every other the reload's. */
/** The quarry hero beat's sounds, as `[sound, at]` of HERO's length: the slash as
 *  it starts, the stamp as QUARRY lands. The slot's commit after it is silent. */
export const heroCues = () => [["slash", 0], ["pin", HERO.stamp]];
export const kitLength = (beat) => (beat === "aim" ? HOLD : beat === "kill" ? DEED_HERO : beat === "mark" ? MARK : RELOAD);

/** The beats between kit `was` and kit `now` of the same character. `wasForm`
 *  and `nowForm` are the strike rows' form keys (the wheel is the weapon's,
 *  not the kit's). */
export function kitMoments(was, now, { wasForm = null, nowForm = null } = {}) {
  const out = [];
  if (wasForm && nowForm && wasForm !== nowForm) out.push("morph");
  if (!was || !now || was.id !== now.id) return out;
  switch (now.id) {
    case "chamber": {
      const a = was.loaded ? was.remaining : 0, b = now.loaded ? now.remaining : 0;
      /* another kind of round in a chamber that stayed full is a load too;
         a round that left without being spent was taken out, not fired */
      if (b > a || (b > 0 && b === a && was.loaded?.name !== now.loaded?.name)) out.push("load");
      else if (b < a) out.push(now.spent || b > 0 ? "fire" : "unload");
      /* the breath held on the mark is let go by the shot (once per Aim);
         the mark stays until SF2e ends the effect (kits/hold.mjs) */
      if (b < a && now.spent && was.aim?.on && now.aim?.on && !was.aim.loosed && was.aim.effect === now.aim.effect) out.push("loose");
      if (now.aim?.on && (!was.aim?.on || (was.aim.effect && now.aim.effect && was.aim.effect !== now.aim.effect))) out.push("aim");
      if (now.deed && was.deed) { if (now.deed.on && !was.deed.on) out.push("deed"); else if (!now.deed.on && was.deed.on) out.push("cut"); }
      break;
    }
    case "panache":
      if (now.on && !was.on) out.push("ignite"); else if (!now.on && was.on) out.push("spend");
      /* a success over the failed bravado's brief flame makes it full */
      else if (now.on && was.brief && !now.brief) out.push("stoke");
      break;
    case "ikons":
      if (now.spark && was.spark && now.spark !== was.spark) out.push("spark");
      break;
    case "quarry":
      if (now.quarry && (!was.quarry || was.quarry.effect !== now.quarry.effect)) out.push("mark");
      else if (!now.quarry && was.quarry) out.push("unmark");
      break;
    case "monk":
      if (now.stance?.on && !was.stance?.on) out.push("stance");
      break;
  }
  return out;
}

/** The forms the drawn strike rows are in, by strike id. */
export const formKeys = (m) => Object.fromEntries((m?.strikes?.list ?? []).filter((s) => s.form).map((s) => [s.id, s.form.key]));

/** One weapon's form change between two rails, as `kitMoments` takes it. */
export function formChange(was, now) {
  const a = formKeys(was), b = formKeys(now);
  for (const id of Object.keys(b)) if (a[id] && a[id] !== b[id]) return { wasForm: a[id], nowForm: b[id] };
  return {};
}
