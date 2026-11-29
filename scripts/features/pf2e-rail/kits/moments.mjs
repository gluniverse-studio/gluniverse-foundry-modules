/**
 * PF2e HUD — class kits, the moments: what a change of kit state plays.
 *
 * Read off the difference between the kit drawn and the kit about to be
 * drawn, like every rail moment (moments.mjs), so a beat plays once, for the
 * change that caused it, whether the change came from a press on the rail,
 * the sheet, a macro or another client:
 *
 *   load     a round goes into the chamber         (the bolt drives it home)
 *   fire     the round is spent                    (the slot reads Empty; quiet)
 *   unload   a round is taken back out             (it is drawn from the chamber)
 *   aim      Aim is taken                          (the lens draws in)
 *   ignite   Panache lights                        (the flame catches)
 *   spend    Panache goes out                      (the flame is cut)
 *   spark    the divine spark moves to an ikon     (the spark travels)
 *   morph    a weapon changes form                 (the wheel turns)
 *   mark     a quarry is marked                    (the reticle closes)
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
import { SHIFT } from "./shift.mjs";
import { SEAT } from "./spark.mjs";

export const KIT_BEATS = Object.freeze(["load", "fire", "unload", "aim", "ignite", "spend", "spark", "morph", "mark", "stance", "flurry"]);
/** Sounds that are a step of something rather than a beat: the breech
 *  opening, one place of the drum, a round presented (all three from a
 *  press, kits/act.mjs), the reload settling. A form shift's: one place
 *  of the list, the form presented, the cut, the draw, the lock. The
 *  spark's: the ticks closing on a target, the diamond seated and its four
 *  ticks snapping, the bell of a transcendence. */
export const KIT_STEPS = Object.freeze(["breech", "detent", "feed", "settle", "reaper-notch", "reaper-unlock", "reaper-fold", "reaper-draw", "reaper-lock", "reaper-reach", "reaper-seat", "reaper-bell", "reaper-surge"]);
export const KIT_SOUNDS = Object.freeze(Object.fromEntries([...KIT_BEATS, ...KIT_STEPS].map((b) => [b, `assets/pf2e-rail/kits/${b}.wav`])));

/** How loud a sound plays against the kits' volume (every WAV is levelled
 *  alike, so the mix is here): the lock is the loudest thing a reload does,
 *  the rest of the mechanism is under it, and one place of the drum is a
 *  small click. */
export const KIT_LEVELS = Object.freeze({ load: 1, breech: 0.85, settle: 0.7, feed: 0.7, unload: 0.7, detent: 0.4,
  "reaper-notch": 0.45, "reaper-unlock": 0.6, "reaper-fold": 0.7, "reaper-draw": 0.65, "reaper-lock": 0.95, "reaper-reach": 0.55, "reaper-seat": 0.9, "reaper-bell": 0.6, "reaper-surge": 0.7 });

/**
 * The sounds of one beat, as `[sound, at]`, `at` a fraction of the beat's
 * length. `long` is the whole reload, played on the open breech; without it
 * the beat is the gauge's short form (the change came from the sheet, a
 * macro or another client, or the breech was put away).
 */
export function kitCues(beat, { long = false } = {}) {
  if (beat === "load") return long ? [["load", RELOAD.lock], ["settle", RELOAD.land]] : [["load", 0]];
  /* a form shift: the cut, the draw, the lock and the settle, on the
     shift's table; from elsewhere the strike row's name closes on a lock */
  if (beat === "morph") return long ? [["reaper-fold", 0], ["reaper-draw", SHIFT.merge], ["reaper-lock", SHIFT.lock], ["settle", SHIFT.land]] : [["reaper-lock", 0]];
  /* the spark: the diamond drops in (the WAV's drop is 0.1 s in, its four
     ticks follow the ticks' own stagger), then the settle */
  if (beat === "spark") return long ? [["reaper-seat", SEAT.claws - 0.11], ["settle", SEAT.land]] : [["spark", 0]];
  return KIT_SOUNDS[beat] ? [[beat, 0]] : [];
}
/** The token a beat's length is read from, and its fallback in ms: the
 *  shift's for a form change, the seat's for the spark, else the reload's. */
export const kitLength = (beat) => (beat === "morph" ? SHIFT : beat === "spark" ? SEAT : RELOAD);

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
      if (now.aim?.on && !was.aim?.on) out.push("aim");
      break;
    }
    case "panache":
      if (now.on && !was.on) out.push("ignite"); else if (!now.on && was.on) out.push("spend");
      break;
    case "ikons":
      if (now.spark && was.spark && now.spark !== was.spark) out.push("spark");
      break;
    case "quarry":
      if (now.quarry && (!was.quarry || was.quarry.effect !== now.quarry.effect)) out.push("mark");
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
