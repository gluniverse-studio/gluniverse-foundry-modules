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
 *   aim      Aim is taken                          (the card locks on the mark)
 *   unaim    Aim ends                              (the card lets go of the mark)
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
 *   stance   a stance is taken                     (its slab stamps HELD)
 *   qi       the focus pool changes                (a pip seats or empties)
 *   exploit  Exploit Vulnerability lands on a creature (the slot's brackets snap, the tag stamps)
 *   lapse    Exploit Vulnerability ends             (the brackets let go)
 *   botch    a critical failure leaves you off-guard (the slot shakes, greys)
 *   wield    an implement is drawn into the hand   (its cell fills on the cut)
 *   stow     an implement leaves the hand          (its cell drains)
 *   reflect  Mirror's Reflection stands             (the mirror's mark doubles)
 *   shatter  the reflection is gone                (the double breaks off)
 *   intensify Intensify Vulnerability is taken     (the brackets close a second time)
 *
 * Flurry of Blows and the Stunning Blows that lands with it are presses,
 * not states, and play from the press (kits/act.mjs): `flurry` the slots
 * arming, `stun` the Stunning Blows chip stamping.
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
import { MONK } from "./monk.mjs";
import { SHIFT } from "./shift.mjs";
import { SEAT } from "./spark.mjs";
import { DRAW, EXPLOIT, MIRROR, READ } from "./exploit.mjs";

export const KIT_BEATS = Object.freeze(["load", "fire", "unload", "aim", "unaim", "loose", "deed", "cut", "ignite", "spend", "stoke", "spark", "morph", "mark", "unmark", "stance", "flurry", "qi", "stun", "exploit", "lapse", "botch", "wield", "stow", "reflect", "shatter", "intensify"]);
/** Sounds that are a step of something rather than a beat: the breech
 *  opening, one row of the rack, a round presented (all three from a
 *  press, kits/act.mjs), the hero's slash, the reload settling; Aim's press presented
 *  (`draw`) and its card locking on the mark (`hold`); a quarry presented in the slot, its
 *  tag stamping, a press that marks nothing, the hero beat's card, lock and fold
 *  (kits/mark.mjs); Panache's (kits/panache.mjs): the strike, the
 *  flame catching full or low, the jet, the cut snuffing it, a flame
 *  guttering out; a form shift's (kits/shift.mjs): one place of the list, the
 *  form presented, the cut, the draw, the lock; the spark's (kits/spark.mjs):
 *  the ticks closing on a target, the diamond seated, the bell of a
 *  transcendence and its surge; and the monk's (kits/monk.mjs): the stance stamp, the
 *  slots arming, a Strike's knocks, the stun's ring, a qi bead, the hero's
 *  slash and hit. */
export const KIT_STEPS = Object.freeze(["breech", "detent", "feed", "whoosh", "settle", "draw", "hold", "slam", "stamp", "card", "pin", "unpin", "deny", "slash", "strike", "catch", "catch-low", "flare", "snuff", "gutter", "panache-stamp", "finisher",
  "stance-stamp", "arm", "knock", "knock-2", "ring", "bead", "strike-slash", "flurry-hit",
  "reaper-notch", "reaper-unlock", "reaper-fold", "reaper-draw", "reaper-lock", "reaper-reach", "reaper-seat", "reaper-bell", "reaper-surge"]);
/** Hero beats (RULES §11): played from PF2e's answer on the owner's own rail,
 *  never from a diff, so not in KIT_BEATS. `kill`: One Shot, One Kill spent
 *  (kits/deed.mjs). */
export const KIT_HEROES = Object.freeze(["kill"]);
/** A beat that sounds as one of the steps: a mark is the tag stamping (the
 *  shipped low ping is gone), letting go its release; the monk's beats are
 *  the instrument's own steps (a stance the stamp, Flurry the slots arming,
 *  a landed Stunning Blows the ring, qi a bead). */
export const KIT_ALIAS = Object.freeze({ unaim: "unpin", mark: "pin", unmark: "unpin", stance: "stance-stamp", flurry: "arm", stun: "ring", qi: "bead",
  /* the thaumaturge (DRAFT) makes no sounds of its own (sounds are off,
     owner 2026-11-30): every beat borrows a shipped step */
  exploit: "pin", lapse: "unpin", botch: "deny", wield: "draw", stow: "unload", reflect: "card", shatter: "snuff", intensify: "stamp" });
export const KIT_SOUNDS = Object.freeze(Object.fromEntries([...KIT_BEATS, ...KIT_STEPS].map((b) => [b, `assets/pf2e-rail/kits/${KIT_ALIAS[b] ?? b}.wav`])));

/** How loud a sound plays against the kits' volume (every WAV is levelled
 *  alike, so the mix is here): the snap is the loudest thing a reload does,
 *  the rest of the reload is under it, and one row of the rack is a
 *  small click. */
export const KIT_LEVELS = Object.freeze({ load: 1, breech: 0.85, settle: 0.7, feed: 0.7, unload: 0.7, whoosh: 0.6, detent: 0.4, draw: 0.45, hold: 0.8, unaim: 0.45, loose: 0.5, deed: 0.75, cut: 0.6, slam: 0.9, stamp: 0.85,
  pin: 0.8, mark: 0.8, card: 0.45, unpin: 0.6, unmark: 0.6, deny: 0.5, slash: 0.6,
  strike: 0.75, catch: 0.9, "catch-low": 0.7, stoke: 0.7, flare: 0.85, snuff: 0.9, gutter: 0.6, "panache-stamp": 0.6, finisher: 0.95,
  "stance-stamp": 0.95, stance: 0.95, arm: 0.6, flurry: 0.6, knock: 0.85, "knock-2": 0.85, ring: 0.55, stun: 0.55, bead: 0.5, qi: 0.5, "strike-slash": 0.5, "flurry-hit": 0.8,
  "reaper-notch": 0.45, "reaper-unlock": 0.6, "reaper-fold": 0.7, "reaper-draw": 0.65, "reaper-lock": 0.95, "reaper-reach": 0.55, "reaper-seat": 0.9, "reaper-bell": 0.6, "reaper-surge": 0.7,
  exploit: 0.8, lapse: 0.6, botch: 0.5, wield: 0.45, stow: 0.5, reflect: 0.45, shatter: 0.7, intensify: 0.75 });

/**
 * The sounds of one beat, as `[sound, at]`, `at` a fraction of the beat's
 * length. `long` is the whole reload, played on the open breech; without it
 * the beat is the gauge's short form (the change came from the sheet, a
 * macro or another client, or the breech was put away).
 */
export function kitCues(beat, { long = false, kind = null } = {}) {
  if (beat === "load") return long ? [["load", RELOAD.lock], ["settle", RELOAD.land]] : [["load", 0]];
  /* the card's corners lock at HOLD.lock; from the sheet, the gauge's click */
  if (beat === "aim") return long ? [["hold", HOLD.lock]] : [["aim", 0]];
  /* the deed's hero: the breath is held, the shot lands, the damage rolls up */
  if (beat === "kill") return [["hold", DEED_HERO.still], ["slam", DEED_HERO.impact], ["stamp", DEED_HERO.tally]];
  /* a form shift: the cut, the draw, the lock and the settle, on the
     shift's table; from elsewhere the strike row's name closes on a lock */
  if (beat === "morph") return long ? [["reaper-fold", SHIFT.unlock], ["reaper-draw", SHIFT.wave], ["reaper-lock", SHIFT.lock], ["settle", SHIFT.land]] : [["reaper-lock", 0]];
  /* the spark: it seats as it arrives (the WAV's drop is 0.1 s in), then
     the settle */
  if (beat === "spark") return long ? [["reaper-seat", SEAT.arrive - 0.09], ["settle", SEAT.land]] : [["spark", 0]];
  if (beat === "mark") return [["pin", MARK.stamp]];
  if (beat === "exploit") return [["exploit", EXPLOIT.stamp]];
  if (beat === "wield") return [["wield", DRAW.seat]];
  if (beat === "stance") return long ? [["stance-stamp", MONK.stamp.stamp]] : [["stance-stamp", 0]];
  /* Panache: the instrument's moment (kits/panache.mjs), or the gauge's short beat */
  if (long && kind && ["ignite", "spend", "stoke"].includes(beat)) return panacheCues(kind);
  if (beat === "ignite" && kind === "brief") return [["catch-low", 0]];
  if (beat === "spend" && (kind === "release" || kind === "lost")) return [["snuff", 0]];
  return KIT_SOUNDS[beat] ? [[beat, 0]] : [];
}
/** The quarry hero beat's sounds, as `[sound, at]` of HERO's length: the card
 *  as the window unfolds, the pin as the brackets lock on the eyes, the
 *  whoosh as it folds back. The slot's commit after it is silent. */
export const heroCues = () => [["card", 0], ["pin", HERO.lock], ["whoosh", HERO.fold]];
/** The exploit's hero (kits/exploit.mjs READ), as `[sound, at]` of its length:
 *  the card as the window unfolds, the stamp as the reflection meets the
 *  face, the whoosh as it folds back. */
export const readCues = () => [["card", 0], ["pin", READ.meet], ["stamp", READ.read], ["whoosh", READ.fold]];
/** The table a beat's length is read from (its token and fallback in ms):
 *  Aim's is the hold's, the deed's its hero's, a mark's the slot's, a
 *  stance's the stamp's, a form change's the shift's, the spark's the seat's,
 *  every other the reload's. */
export const kitLength = (beat) => (beat === "aim" ? HOLD : beat === "kill" ? DEED_HERO : beat === "mark" ? MARK : beat === "stance" ? MONK.stamp : beat === "morph" ? SHIFT : beat === "spark" ? SEAT
  : beat === "exploit" || beat === "intensify" || beat === "lapse" || beat === "botch" ? EXPLOIT : beat === "wield" || beat === "stow" ? DRAW : beat === "reflect" || beat === "shatter" ? MIRROR : RELOAD);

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
      /* Aim ended: the card lets go of the mark (drive.mjs aimEnds) */
      else if (was.aim?.on && !now.aim?.on) out.push("unaim");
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
    case "thaum": {
      /* a new exploit (another creature, or the other mode) lands; one that
         goes with no other in its place lapses */
      if (now.up && (!was.up || was.up.effect !== now.up.effect)) out.push("exploit");
      else if (!now.up && was.up) out.push("lapse");
      if (now.botched && !was.botched) out.push("botch");
      const held = (k) => new Set((k.implements ?? []).filter((x) => x.held).map((x) => x.key));
      const a = held(was), b = held(now);
      if ([...b].some((x) => !a.has(x))) out.push("wield"); else if ([...a].some((x) => !b.has(x))) out.push("stow");
      if (now.reflection?.up && !was.reflection?.up) out.push("reflect"); else if (!now.reflection?.up && was.reflection?.up) out.push("shatter");
      if (now.intensify?.on && !was.intensify?.on) out.push("intensify");
      break;
    }
    case "monk":
      /* a stance taken, or another stance taken over the one held */
      if (now.stance?.on && (!was.stance?.on || was.stance.id !== now.stance.id)) out.push("stance");
      if (now.qi && was.qi && now.qi[0] !== was.qi[0]) out.push("qi");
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
