/** Handouts and the Desk: ids, settings, limits and timings (pure; docs/HANDOUTS.md). */

export const FEATURE_ID = "handouts";
export const PREFIX = "ho.";

export const SETTINGS = Object.freeze({
  /** World. What lies on the party's Desk: every player may read it, so it may be a setting. */
  party: "ho.party",
  /** World. Where each piece lies there. */
  layout: "ho.layout",
  /** World. What lies on a map, waiting to be picked up: a place and a kind, never a name or a word. */
  lying: "ho.lying",
  /** Client. */
  tab: "ho.tab",
  tabAt: "ho.tabAt",
  plain: "ho.plain",
});

/** Fired on this client when what it may see has changed, and when something happened to it. */
export const HOOK_VIEW = "gluniverse.handouts.view";

export const LIMITS = Object.freeze({
  name: 40, from: 60, slot: 400, body: 4000, plain: 6000, pages: 20, pagesByPlayer: 50, lying: 12,
  /** The long side of a picture, in pixels, after it was made smaller. */
  picture: 2560,
  vault: 2000,
});

export const TIMES = Object.freeze({
  undo: 8000, held: 180000, gone: 30000, read: 2000, streamShow: 6000, streamCard: 4000, line: 4200,
});

/** What a thing is, for its name while it has none and for the mark on the map. */
export const KINDS = Object.freeze(["letter", "picture", "map", "object"]);
