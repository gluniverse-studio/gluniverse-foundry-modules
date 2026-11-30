/**
 * PF2e HUD — the rail's moments: what a change of state plays, decided once.
 *
 * A moment is never a state. Each one is read off the difference between the
 * rail that was drawn and the rail about to be drawn, plays once, and leaves
 * the rail as the model says it is:
 *
 *   - the turn comes round: the ignition and the light ("in");
 *   - the turn ends: the light goes home, dimmer and quicker ("home");
 *   - you go down: the lights go out ("out"); you get up: they come back;
 *   - you are up next: the turn bar knocks once (the on-deck tag and its
 *     breathing edge are the model's, `turnbar.next`, and stay while true);
 *   - a Hero Point is spent: the gem cracks, and where a roll was just echoed
 *     its light streaks to that press, the one a reroll answers;
 *   - a dying bead moves: one put out exhales, one lit burns red and the
 *     rail's edges flicker;
 *   - Trueworld gives a Trauma: the pip that lit burns in, the span it sealed
 *     flashes shut on the bar, and the row says so for a beat; when it was a
 *     Severe Blow the row says that instead, a cut crosses the plate and the
 *     rail's edges flicker;
 *   - on the GM's screen, a creature's turn: the light in its disposition's
 *     colour, and its card rises;
 *   - a class kit changes (kits/moments.mjs): a round goes in or out, Aim,
 *     Panache lights or is spent, the spark moves, a weapon changes form, a
 *     quarry is marked, a stance is taken — each a beat on the gauge and
 *     its sound.
 *
 * `momentsOf` is pure (the check drives its table); `playMoments` is DOM and
 * core, no `game`, so the preview plays exactly what the host plays.
 */
import * as D from "./drive.mjs";
import { formChange, kitCues, kitMoments } from "./kits/moments.mjs";
import { panacheKind } from "./kits/panache.mjs";

/** "dying" / "dead" while a player's own rail is down, else "". */
export const downOf = (m) => (m && m.role !== "gm" && (m.plinth?.dead || m.plinth?.dying) ? (m.plinth.dead ? "dead" : "dying") : "");

/** What a change of down plays: going down puts the lights out, coming back
 *  lights them again; dying to dead is still down and plays nothing. */
export const relight = (was, now) => (!was && now ? "out" : was && !now ? "in" : null);

const NONE = Object.freeze({ light: null, tone: null, ignite: false, card: null, call: false, hero: null, dying: null, trauma: null, severe: false, kit: Object.freeze([]) });

/** Where the recoverable ceiling stands on a vitals plate, as a share of the
 *  whole maximum (1 with nothing sealed, or with no ceiling drawn). */
const capOf = (v) => (v?.hp?.cap != null && v.hp.max > 0 ? Math.min(1, v.hp.cap / v.hp.max) : 1);

/**
 * What plays between rail `was` and rail `now` of the same subject. `fresh`
 * is the host's answer to "did a new turn start for this subject just now"
 * (a player's own turn; on the GM's screen, anyone's).
 */
export function momentsOf(was, now, { fresh = false } = {}) {
  if (!was || !now || was.role !== now.role) return NONE;
  const out = { ...NONE };
  if (now.role === "gm") {
    if (fresh) {
      const f = (now.foes?.foes ?? []).find((x) => x.turn);
      if (f) { out.light = "in"; out.tone = f.disp ?? "neutral"; out.card = f.id; }
    }
    return out;
  }
  const tbWas = was.turnbar?.mode === "encounter" ? was.turnbar : null;
  const tbNow = now.turnbar?.mode === "encounter" ? now.turnbar : null;
  const pass = relight(downOf(was), downOf(now));
  if (pass) out.light = pass;
  else if (fresh) out.light = "in";
  else if (tbWas?.mine && !tbNow?.mine && !downOf(now)) out.light = "home";
  out.ignite = !!fresh;
  out.call = !!tbNow?.next && !tbWas?.next && !tbNow.mine;
  const h0 = was.plinth?.hero?.[0], h1 = now.plinth?.hero?.[0];
  if (Number.isFinite(h0) && Number.isFinite(h1) && h1 < h0) out.hero = { from: h0, to: h1 };
  const d0 = was.plinth?.dying?.value, d1 = now.plinth?.dying?.value;
  if (Number.isFinite(d0) && Number.isFinite(d1) && d0 !== d1 && !now.plinth?.dead) out.dying = { from: d0, to: d1 };
  /* Trueworld's Trauma (vitals.tw, drawn only while that feature is on). A
     Trauma is the count rising, or a sixth landing as Doomed; clearing one
     plays nothing. A Severe Blow is its newest logged event being one, read
     off the event and not the count: Trueworld writes the log after the
     Trauma, so it may arrive on the next rail. It is new when it follows the
     event the last rail held in Trueworld's own log (`after`): an Undo prunes
     the log back to an older event, which does not, and no clock is compared
     (an event's time is the writing client's). */
  const t0 = was.vitals?.tw, t1 = now.vitals?.tw;
  if (t0 && t1) {
    if (t1.trauma > t0.trauma || (t1.doomed ?? 0) > (t0.doomed ?? 0)) out.trauma = { from: t0.trauma, to: t1.trauma, capFrom: capOf(was.vitals), capTo: capOf(now.vitals) };
    const e0 = t0.event, e1 = t1.event;
    out.severe = !!e1?.severe && e1.id !== e0?.id && (!e0 || (e1.after ?? []).includes(e0.id));
  }
  out.kit = kitMoments(was.kit, now.kit, formChange(was, now));
  if (out.kit?.length) out.kitWas = was.kit ?? null;
  return out;
}

/**
 * Play what `momentsOf` returned over the drawn rail. `light` is the rail's
 * `RailLight`; `heroAt` the press a Hero Point's light streaks to (the last
 * echoed roll), or a function that finds it — asked only when a point was
 * spent, so a refresh that moved nothing queries nothing. `sound` plays a
 * kit beat's sound (the host's; the preview's logs it).
 *
 * `panache` is the gauge's Panache instrument (kits/flame.mjs), handed in only
 * on the character's own rail, never the GM's or the stream's. `kit` is the
 * kit now drawn (the one before rides `mo.kitWas`), `t` the localizer, `cause` why Panache went out (kits/panache.mjs spendCause;
 * asked only on a spend). When the instrument plays the beat it is the long
 * form; otherwise the gauge plays its short beat.
 */
export function playMoments(root, mo, { light = null, heroAt = null, sound = null, panache = null, kit = null, t = (k) => k, cause = null } = {}) {
  if (!root || !mo) return;
  if (mo.ignite) D.ignite(root);
  if (mo.light) light?.play(root, mo.light, { tone: mo.tone });
  if (mo.card) D.callCard(root, mo.card);
  if (mo.call) D.callUp(root);
  if (mo.hero) D.spendHero(root, mo.hero, typeof heroAt === "function" ? heroAt() : heroAt);
  if (mo.dying) D.dyingBeat(root, mo.dying);
  if (mo.trauma || mo.severe) D.traumaBeat(root, { ...(mo.trauma ?? {}), severe: !!mo.severe }, { trauma: t("GLRAIL.trauma.tag"), severe: t("GLRAIL.trauma.severeTag") });
  /* a kit beat's steps sound when they land: timers, never frames, so a
     reload heard from a background tab is still in time */
  for (const beat of mo.kit ?? []) {
    const why = kit?.id === "panache" && beat === "spend" ? (typeof cause === "function" ? cause() : cause) ?? "gutter" : null;
    const kind = kit?.id === "panache" ? panacheKind(beat, kit, why) : null;
    const up = kind && panache ? panache.play(root, kind, { kit, was: mo.kitWas ?? null, t, cause: why }) : null;
    const { long = false, ms = 0, wait = 0 } = up ? { long: true, ms: up.ms } : D.kitBeat(root, beat) ?? {};
    for (const [id, at] of kitCues(beat, { long, kind })) { if (wait + at * ms > 0) setTimeout(() => sound?.(id), wait + at * ms); else sound?.(id); }
  }
}
