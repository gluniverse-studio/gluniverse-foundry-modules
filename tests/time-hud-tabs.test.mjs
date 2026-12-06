// The time HUD's event tabs (scripts/features/clocks-tracker/apps/hud-tabs.mjs):
// an event marked "Always show on HUD" (pinned) always gets a tab.
import { test } from "node:test";
import assert from "node:assert/strict";
import { eventTabs, chooseTabs, placeTabs, PLAYER_EVENT_SLOTS } from "../scripts/features/clocks-tracker/apps/hud-tabs.mjs";

const names = (list) => list.map((t) => t.name ?? t.label);

test("a pinned upcoming event gets a tab even when it is not the nearest", () => {
  const tabs = eventTabs({ today: [], next: { name: "Market", days: 2 }, pinned: [{ name: "Festival", days: 30 }] });
  assert.deepEqual(names(tabs), ["Festival", "Market"]);
  const { left, right } = placeTabs(tabs, null);
  assert.deepEqual(names([...left, ...right]), ["Festival", "Market"]);
});

test("the nearest event is not drawn twice when it is the pinned one", () => {
  const tabs = eventTabs({ today: [], next: { name: "Festival", days: 3 }, pinned: [{ name: "Festival", days: 3 }] });
  assert.deepEqual(names(tabs), ["Festival"]);
});

test("a player's full bar drops the nearest event and extra today events, never a pinned one", () => {
  const ev = {
    today: [{ name: "A" }, { name: "B" }, { name: "C" }],
    next: { name: "Market", days: 2 },
    pinned: [{ name: "Festival", days: 30 }]
  };
  const shown = chooseTabs(eventTabs(ev), PLAYER_EVENT_SLOTS);
  assert.deepEqual(names(shown), ["A", "B", "Festival"]);
  const mission = { label: "Reach the pass" };
  const { left, right } = placeTabs(eventTabs(ev), mission);
  assert.deepEqual(names(left), ["A", "B"]);
  assert.deepEqual(names(right), ["Reach the pass", "Festival"]);
});

test("more pinned events than slots: every one is still drawn", () => {
  const pinned = [1, 2, 3, 4].map((d) => ({ name: `P${d}`, days: d * 10 }));
  const { left, right } = placeTabs(eventTabs({ today: [{ name: "T" }], next: { name: "P1", days: 10 }, pinned }), null);
  assert.deepEqual(names([...left, ...right]), ["P1", "P2", "P3", "P4"]);
});

test("the GM's row: the mission, then every pinned event", () => {
  const ev = { today: [{ name: "T" }], next: { name: "Market", days: 2 }, pinned: [{ name: "Festival", days: 30 }] };
  assert.deepEqual(names(placeTabs(eventTabs(ev), { label: "M" }, { truth: true }).right), ["M", "Festival"]);
  // no mission: the first event, then the pinned ones
  assert.deepEqual(names(placeTabs(eventTabs(ev), null, { truth: true }).right), ["T", "Festival"]);
  // a pinned event happening today is drawn once
  const today = { today: [{ name: "Fair", pinned: true }], next: null, pinned: [] };
  assert.deepEqual(names(placeTabs(eventTabs(today), null, { truth: true }).right), ["Fair"]);
});

test("nothing pinned: the old layout (today, the nearest, three slots)", () => {
  const ev = { today: [{ name: "A" }, { name: "B" }, { name: "C" }, { name: "D" }], next: { name: "N", days: 1 }, pinned: [] };
  const { left, right } = placeTabs(eventTabs(ev), null);
  assert.deepEqual(names(left), ["A", "B"]);
  assert.deepEqual(names(right), ["C"]);
});
