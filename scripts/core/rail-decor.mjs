/**
 * The initiative rail's decoration slot.
 *
 * A feature that has something to say about one combatant on its rail card
 * (today: Solo Monsters' weak points, legendary actions and recharges)
 * registers a provider here from its own onInit. The rail asks every provider
 * while it builds a card and draws what comes back; it never imports the
 * feature, and the feature never reaches into the rail's markup.
 *
 * A provider is `(combatant) => decor | null`, where decor is
 *
 *   {
 *     size:    "boss" | null,   // draw the row at the boss card's size
 *     classes: string[],        // extra classes on the card
 *     kicker:  string,          // HTML: tags hung on the card's kicker
 *     strip:   string,          // HTML: a row drawn under the card, in flow
 *   }
 *
 * Every string a provider returns is markup it has already escaped, and is
 * already what THIS viewer may see: the rail asks no privacy question of it.
 * The rail never asks for a masked (mystery) or ad hoc card, so a provider is
 * never in a position to leak what the mask hides.
 *
 * Pure and dependency-free, so the check tools and previews can import it.
 */

const PROVIDERS = new Map();

/** Register (or replace) one feature's provider. */
export function registerRailDecor(id, provider) {
  if (typeof id !== "string" || !id || typeof provider !== "function") return;
  PROVIDERS.set(id, provider);
}

export function unregisterRailDecor(id) {
  PROVIDERS.delete(id);
}

const CLASS_RE = /^[a-z][a-z0-9_-]*$/i;

/**
 * Every provider's answer for one combatant, merged. Null when none has
 * anything to say. A provider that throws is skipped, never the card.
 */
export function railDecorFor(combatant) {
  if (!PROVIDERS.size || !combatant) return null;
  const out = { size: null, classes: [], kicker: "", strip: "" };
  let any = false;
  for (const [id, provider] of PROVIDERS) {
    let decor = null;
    try {
      decor = provider(combatant);
    } catch (error) {
      console.warn(`gluniverse-foundry-modules | rail decor "${id}" failed`, error);
      continue;
    }
    if (!decor || typeof decor !== "object") continue;
    any = true;
    if (decor.size === "boss") out.size = "boss";
    for (const c of Array.isArray(decor.classes) ? decor.classes : []) if (typeof c === "string" && CLASS_RE.test(c)) out.classes.push(c);
    if (typeof decor.kicker === "string") out.kicker += decor.kicker;
    if (typeof decor.strip === "string") out.strip += decor.strip;
  }
  return any ? out : null;
}
