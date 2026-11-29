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
import { HERO, MARK } from "./mark.mjs";

export const KIT_BEATS = Object.freeze(["load", "fire", "unload", "aim", "ignite", "spend", "spark", "morph", "mark", "unmark", "stance", "flurry"]);
/** Sounds that are a step of something rather than a beat: the breech
 *  opening, one place of the drum, a round presented (all three from a
 *  press, kits/act.mjs), the reload settling; a quarry presented in the slot, its
 *  tag stamping, a press that marks nothing, the hero beat's slash
 *  (kits/mark.mjs). */
export const KIT_STEPS = Object.freeze(["breech", "detent", "feed", "settle", "card", "pin", "unpin", "deny", "slash"]);
/** A beat that sounds as one of the steps: a mark is the tag stamping (the
 *  shipped low ping is gone), letting go its release. */
export const KIT_ALIAS = Object.freeze({ mark: "pin", unmark: "unpin" });
export const KIT_SOUNDS = Object.freeze(Object.fromEntries([...KIT_BEATS, ...KIT_STEPS].map((b) => [b, `assets/pf2e-rail/kits/${KIT_ALIAS[b] ?? b}.wav`])));

/** How loud a sound plays against the kits' volume (every WAV is levelled
 *  alike, so the mix is here): the lock is the loudest thing a reload does,
 *  the rest of the mechanism is under it, and one place of the drum is a
 *  small click. On the quarry slot the stamp is the loudest, the
 *  presenting and a refusal quiet. */
export const KIT_LEVELS = Object.freeze({ load: 1, breech: 0.85, settle: 0.7, feed: 0.7, unload: 0.7, detent: 0.4,
  pin: 0.8, mark: 0.8, card: 0.45, unpin: 0.6, unmark: 0.6, deny: 0.5, slash: 0.6 });

/**
 * The sounds of one beat, as `[sound, at]`, `at` a fraction of the beat's
 * length. `long` is the whole reload, played on the open breech; without it
 * the beat is the gauge's short form (the change came from the sheet, a
 * macro or another client, or the breech was put away).
 */
export function kitCues(beat, { long = false } = {}) {
  if (beat === "load") return long ? [["load", RELOAD.lock], ["settle", RELOAD.land]] : [["load", 0]];
  if (beat === "mark") return [["pin", MARK.stamp]];
  return KIT_SOUNDS[beat] ? [[beat, 0]] : [];
}
/** The hero beat's sounds, as `[sound, at]` of HERO's length: the slash as
 *  it starts, the stamp as QUARRY lands. The slot's commit after it is silent. */
export const heroCues = () => [["slash", 0], ["pin", HERO.stamp]];

/** The token a beat's length is read from, and its fallback in ms: a mark
 *  is the quarry slot's, the rest the chamber's. */
export const kitLength = (beat) => (beat === "mark" ? MARK : RELOAD);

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
