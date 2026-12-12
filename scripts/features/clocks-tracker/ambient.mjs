import { motionScale } from "../../core/theme.mjs";

/** Ambient fields have no end time to scale. Slow them at Reduced and stop
 *  at None. Observe tier changes even while the frame loop is asleep. */
export function followAmbientTier(element, change) {
  let previous;
  const read = () => {
    const rate = Math.min(1, motionScale(element));
    if (rate === previous) return;
    previous = rate;
    change(rate);
  };
  read();
  if (typeof MutationObserver !== "function") return;
  const observer = new MutationObserver(read);
  for (const root of new Set([document.body, element.closest(".application")])) {
    if (root) observer.observe(root, { attributes: true, attributeFilter: ["style", "class"] });
  }
  return () => observer.disconnect();
}
