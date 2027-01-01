/**
 * Handouts: typefaces beyond the ones that come with the suite.
 *
 * Any family Foundry knows works (Foundry's own font settings). With the GLUniverse Google Fonts
 * module a GM picks one from a short list, or names any other, and it is in the world at once:
 * the family goes into that module's list, and every browser fetches it when a handout first
 * needs it, without a reload. Only families on that list are ever fetched.
 */

import { warn } from "../../../core/const.mjs";
import { FACES } from "../templates.mjs";
import { wanted } from "../thing.mjs";

const MODULE = "gluniverse-google-font";
const LIST = `${MODULE}.families`;
export const hasGoogle = () => !!game.modules.get(MODULE)?.active && game.settings.settings.has(LIST);
const families = () => (hasGoogle() ? game.settings.get(MODULE, "families") ?? [] : []);
const lib = () => import(foundry.utils.getRoute(`modules/${MODULE}/scripts/google-fonts.js`));

/** Google fonts that suit a handout, by what they are for. */
export const SUGGESTED = Object.freeze({
  script: ["Tangerine", "Jim Nightshade", "Mrs Saint Delafield", "Homemade Apple", "Reenie Beanie", "Charm"],
  old: ["MedievalSharp", "Metamorphous", "Almendra", "Macondo", "New Rocker", "Eagle Lake"],
  print: ["Sancreek", "Ewert", "Abril Fatface", "Limelight", "Bungee Shade", "Chonburi"],
  machine: ["Cutive Mono", "Stardos Stencil", "Black Ops One", "Share Tech Mono", "Silkscreen", "Sarpanch"],
});

/** Families in this world that did not come with the suite. */
export function worldFaces() {
  const own = new Set(Object.values(FACES));
  const all = new Set([...Object.keys(CONFIG.fontDefinitions ?? {}), ...families()]);
  return [...all].filter((f) => !own.has(f) && !/^(Font ?Awesome|Foundry|Google Sans Code|Pathfinder2eActions)/i.test(f)).sort((a, b) => a.localeCompare(b));
}

const asked = new Map();
/** Have a family of the world's list ready on this browser. */
function need(family) {
  if (CONFIG.fontDefinitions?.[family] || !families().includes(family)) return null;
  if (!asked.has(family)) asked.set(family, lib().then((m) => m.registerGoogleFonts([family], ["latin", "thai"])).catch((e) => { warn("handouts | font", e); asked.delete(family); }));
  return asked.get(family);
}
wanted.face = need;

/** Add one by name or by its Google Fonts address. Resolves to the family, or null if there is none like it. */
export async function addFace(input) {
  const m = await lib();
  const family = m.normalizeFamily(input);
  if (!family) return null;
  try { await m.fetchFontCss(family); } catch { return null; }
  if (!families().includes(family)) await game.settings.set(MODULE, "families", [...families(), family]);
  await need(family);
  return family;
}
