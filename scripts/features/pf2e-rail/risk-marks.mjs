/**
 * PF2e HUD — the marks of what could go wrong, and the red light of what attacks.
 *
 * Painted onto the drawn rail and never part of its model: a target picked or a token moved
 * changes marks, and must not redraw the hand. Amber warns, red attacks: nothing that warns is
 * red. The red foot is CSS over `data-map`, so an attack landed dims it without a word here.
 */
import { escapeHTML as esc } from "../../core/util.mjs";
import { partsOf, wordsOf } from "./risks.mjs";

/* A way to go, a ruler, a shield: what the small signs say, in the rail's stroke. */
const SIGNS = Object.freeze({
  reach: '<circle cx="9" cy="3.2" r="1.7"/><path d="M9 6 7.4 10l2.8 2-.6 3.4M7.4 10l-3 5.2M9 6l3 2.6M9 6 5.6 7.4"/>',
  range: '<path d="M1.5 5.5h13v5h-13zM4.5 5.5v2M7.5 5.5v3M10.5 5.5v2"/>',
  defense: '<path d="M8 1.8 13.5 4v4c0 3-2.2 5.2-5.5 6.4C4.7 13.2 2.5 11 2.5 8V4z"/>',
});
const sign = (k) => `<svg class="gph-rksign" data-sign="${k}" viewBox="0 0 16 16" aria-hidden="true">${SIGNS[k]}</svg>`;
const url = (s) => `url('${String(s ?? "").replace(/['"()\\\n]/g, (c) => `%${c.charCodeAt(0).toString(16).padStart(2, "0")}`)}')`;

/** The marks of one thing. `check` off leaves the flat check to the line that says it for all.
 *  `one` is for a row, which has room for its name and a single mark: who could react, else the
 *  check, else a sign. Its lit edge, its dashes and its peek say the rest. */
export function marksHTML(risks, t, { check = true, one = false } = {}) {
  const p = partsOf(risks);
  const out = [];
  if (p.reactions.length) out.push(`<span class="gph-rkface"><i style="background-image:${esc(url(p.reactions[0].img))}"></i><b>${p.reactions.length > 1 ? `+${p.reactions.length - 1}` : "!"}</b></span>`);
  if (check && p.lost) out.push(`<span class="gph-rkflat"><b>${p.lost}%</b> <span>${esc(t("GLRAIL.risk.fails"))}</span></span>`);
  out.push(...p.signs.map(sign));
  return (one ? out.slice(0, 1) : out).join("");
}

const WHERE = ".gph-stk, .gph-nstk, .gph-card[data-spell], .gph-card[data-item], .gph-row[data-action], .gph-row[data-stance], .gph-move[data-action], .gph-key, .gph-fa";

/** What a drawn thing is asked under, or null: "strike:3", "spell:…", "skill:trip". */
export function keyOf(node) {
  const d = node.dataset;
  if (node.matches(".gph-stk, .gph-nstk")) { const s = node.querySelector(".gph-stn")?.dataset.strike; return s != null ? `strike:${s}` : null; }
  if (d.spell) return `spell:${d.spell}`;
  if (d.item) return `item:${d.item}`;
  if (d.action ?? d.stance) return `action:${d.action ?? d.stance}`;
  const skill = d.skillAction ?? node.querySelector("[data-skill-action]")?.dataset.skillAction;
  return skill ? `skill:${skill}` : null;
}

/**
 * Put the marks on everything drawn. `of(key)` answers { attack, risks } (or null). Only what
 * differs from what it wears is touched.
 */
export function paint(root, of, t) {
  if (!root) return;
  for (const node of root.querySelectorAll(WHERE)) {
    const key = keyOf(node);
    const got = key ? of(key) : null;
    const risks = got?.risks ?? [];
    const isStrike = !!key?.startsWith("strike:");
    node.toggleAttribute("data-atk", !!got?.attack);
    const words = wordsOf(risks, t).map((w) => w.text).join(". ");
    if ((node._gphRisk ?? "") === words) continue;
    node._gphRisk = words;
    node.querySelector(":scope .gph-rks")?.remove();
    node.querySelector(":scope > .gph-rkl")?.remove();
    const p = partsOf(risks);
    node.toggleAttribute("data-react", p.reactions.length > 0);
    node.toggleAttribute("data-flat", p.lost > 0);
    const press = isStrike ? node.querySelector(".gph-stn") : node.matches("button") ? node : node.querySelector("button");
    if (press) {
      if (press._gphSaid === undefined) press._gphSaid = press.getAttribute("aria-label") ?? "";
      const base = press._gphSaid || press.textContent.trim();
      if (words) press.setAttribute("aria-label", `${base}. ${words}`); else if (press._gphSaid) press.setAttribute("aria-label", press._gphSaid); else press.removeAttribute("aria-label");
      /* a skill action has no peek: its tooltip says it */
      if (key.startsWith("skill:") && press.dataset.tooltipText != null) {
        press._gphTip ??= press.dataset.tooltipText;
        press.dataset.tooltipText = words ? `${press._gphTip} · ${words}` : press._gphTip;
      }
    }
    if (!words) continue;
    const light = document.createElement("i");
    light.className = "gph-rkl";
    node.append(light);
    const html = marksHTML(risks, t, { check: !isStrike, one: !node.matches(".gph-card") });
    if (!html) continue;
    const marks = document.createElement("span");
    marks.className = "gph-rks";
    marks.setAttribute("aria-hidden", "true");
    marks.innerHTML = html;
    if (isStrike) press.prepend(marks); else node.append(marks);
  }
  strikeLine(root, of, t);
}

/** Every Strike at one target needs the same flat check: one line at the plate's foot says it. */
function strikeLine(root, of, t) {
  const plate = root.querySelector(".gph-strikes, .gph-moves");
  if (!plate) return;
  const flats = [...plate.querySelectorAll(".gph-stk, .gph-nstk")].map((n) => (of(keyOf(n) ?? "")?.risks ?? []).filter((r) => r.kind === "flat")).find((l) => l.length);
  const said = flats ? `${flats.map((r) => t(`GLRAIL.risk.why.${r.why}`)).join(", ")}: ${partsOf(flats).lost}% ${t("GLRAIL.risk.fails")}` : "";
  /* beside the plate, not in it: a plate is cut to its own shape */
  const over = plate.closest(".gph-pl"), old = over.parentElement.querySelector(":scope > .gph-rkline");
  const shown = said && over.offsetWidth > 0 ? said : ""; // stowed Commands have no Strikes to stand under
  if ((old?.textContent ?? "") === shown) return;
  old?.remove();
  if (!shown) return;
  const line = document.createElement("span");
  line.className = "gph-rkline";
  line.setAttribute("role", "status");
  line.textContent = said;
  line.style.left = `${over.offsetLeft + over.offsetWidth - 8}px`;
  over.parentElement.append(line);
}
