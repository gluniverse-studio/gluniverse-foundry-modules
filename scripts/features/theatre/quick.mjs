/**
 * Theatre — the viewed Reel in the suite's quick palette
 * (core/quick-palette.mjs). GM only, and only while Theatre runs on the scene.
 *
 * Enter plays the entry (cuts to a Shot, or goes to a Prepared Hold) in its own
 * style; Shift+Enter cues it in the Theatre window without playing it;
 * Ctrl+Enter opens it in the window to edit. An empty query lists what is on
 * screen and what follows it, which is what a GM reaching for the palette
 * mid-scene most often wants.
 */

import { warn } from "../../core/const.mjs";
import { foldText, matchScore } from "../../core/util.mjs";
import { anchorId, entryLabel, isHold, isVideo, searchText } from "./model.mjs";
import { TheatreStore } from "./store.mjs";
import { openWindow } from "./controls.mjs";

/** Rows the palette shows for this scene. */
const LIMIT = 12;

function L(key, data) {
  const i18n = globalThis.game?.i18n;
  if (!i18n) return key;
  return data ? i18n.format(key, data) : i18n.localize(key);
}

function item(store, entry, folderName, live) {
  const hold = isHold(entry);
  const title = entryLabel(entry, L("GLTH.app.untitled"));
  const sub = [hold ? L("GLTH.kind.hold") : (entry.title ? entry.eyebrow : ""), folderName].filter(Boolean).join(" · ");
  const video = isVideo(entry.src);
  return {
    key: `th:${entry.id}`,
    title,
    sub,
    img: entry.src && !video ? entry.src : null,
    icon: hold ? "fa-solid fa-moon" : video ? "fa-solid fa-video" : "fa-regular fa-image",
    badge: live ? L(hold ? "GLTH.deck.inLimbo" : "GLTH.deck.onAir") : null,
    actions: [
      { id: "go", label: L("GLTH.quick.go"), icon: "fa-solid fa-play", mod: "" },
      { id: "cue", label: L("GLTH.quick.cue"), icon: "fa-solid fa-film", mod: "shift" },
      { id: "edit", label: L("GLTH.quick.edit"), icon: "fa-solid fa-pen-ruler", mod: "ctrl" },
    ],
    async run(action) {
      if (action === "go") return store.play(entry.id);
      if (action === "cue") return openWindow({ shotId: entry.id });
      if (action === "edit") return openWindow({ shotId: entry.id, edit: true });
      return null;
    },
  };
}

export const quickProvider = Object.freeze({
  id: "theatre",
  order: 0,
  label: "GLTH.quick.group",
  icon: "fa-solid fa-clapperboard",
  available: () => !!game.user?.isGM && !!TheatreStore.current,
  search(query) {
    const store = TheatreStore.current;
    if (!store) return [];
    try {
      const shots = store.shots;
      const live = anchorId(store.state);
      const folderName = (s) => store.folder(s.folder)?.name ?? "";
      if (!foldText(query)) {
        const from = Math.max(0, store.indexOf(live));
        return shots.slice(from, from + LIMIT).map((s) => item(store, s, folderName(s), s.id === live));
      }
      return shots
        .map((s, i) => ({ s, i, score: matchScore(entryLabel(s, ""), searchText(s, folderName(s)), query) }))
        .filter((r) => r.score > 0)
        .sort((a, b) => b.score - a.score || a.i - b.i)
        .slice(0, LIMIT)
        .map(({ s }) => item(store, s, folderName(s), s.id === live));
    } catch (e) {
      warn("theatre | quick search failed", e);
      return [];
    }
  },
});
