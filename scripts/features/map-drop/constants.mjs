/** Drop a map in: ids, settings and limits (docs/MAP_DROP.md). */
export const FEATURE_ID = "map-drop";
export const PREFIX = "md.";
export const SETTINGS = Object.freeze({
  /** Client. Open a new Scene at once when one map was dropped. */
  open: "md.open",
});
/** Scene flag: how its squares are known, so "is a guess" is still there tomorrow. */
export const FLAG = "mapDrop";
export const MOST_FILES = 60;
/** How long the list stays when there is nothing left to check. */
export const CLOSES_AFTER = 20000;
export const MAP_FILE = /^(image\/(png|jpe?g|webp|avif|gif|bmp|svg\+xml)|video\/(webm|mp4))$/;
