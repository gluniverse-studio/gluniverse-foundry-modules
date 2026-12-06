/**
 * The time HUD's event tabs: which of the viewer's events get a tab, and on
 * which side of the bar. Pure (no `game`, no DOM), so tests/time-hud-tabs.test.mjs drives it.
 *
 * An event the GM marked "Always show on HUD" (`pinned`) always gets a tab:
 * it is never dropped for today's events or the nearest upcoming one, however
 * many there are. Everything else fills the slots left over.
 */

/** Event tabs a player's bar holds besides the mission (two left, one right). */
export const PLAYER_EVENT_SLOTS = 3;

/** Two events are the same tab when they share a name and a distance. */
const same = (a, b) => a.name === b.name && a.days === b.days;

/**
 * Every tab the viewer's events ask for, in display order: today's events,
 * then the pinned upcoming ones (nearest first), then the nearest upcoming
 * one unless it is already there as a pinned tab.
 * `ev` is `TimeEngine.resolveEvents()`'s answer: `{ today, next, pinned }`.
 */
export function eventTabs(ev = {}) {
  const tabs = [];
  for (const e of ev.today ?? []) tabs.push({ name: e.name, today: true, pinned: !!e.pinned });
  const pinned = ev.pinned ?? [];
  for (const p of pinned) tabs.push({ name: p.name, days: p.days, pinned: true });
  if (ev.next && !pinned.some((p) => same(p, ev.next))) tabs.push({ name: ev.next.name, days: ev.next.days, next: true });
  return tabs;
}

/**
 * Keep every pinned tab, then fill up to `slots` with the rest in order.
 * Display order is kept.
 */
export function chooseTabs(tabs, slots) {
  const room = Math.max(0, slots - tabs.filter((t) => t.pinned).length);
  let free = room;
  return tabs.filter((t) => t.pinned || (free-- > 0));
}

/**
 * Where the tabs go. A player's bar: two on the left under the date, the
 * mission and the rest on the right. The GM's row holds its controls, so one
 * tab hangs under them (the mission, else the first event), followed by every
 * pinned event.
 * Returns `{ left, right }`, arrays of the tabs (mission included) to draw.
 */
export function placeTabs(tabs, mission, { truth = false, slots = PLAYER_EVENT_SLOTS } = {}) {
  if (truth) {
    const first = mission ?? tabs[0];
    const rest = tabs.filter((t) => t.pinned && t !== first);
    return { left: [], right: [first, ...rest].filter(Boolean) };
  }
  const shown = chooseTabs(tabs, slots);
  return { left: shown.slice(0, 2), right: [mission, ...shown.slice(2)].filter(Boolean) };
}
