/**
 * The Tension Clock's chat cards: pure markup, no world (the check and the
 * preview import it under Node).
 *
 * A card takes over its whole chat entry: the module tags the message
 * (`gltn-msg`, from the `tension` flag) and the sheet drops Foundry's own
 * frame, so the card is the entry and Foundry's header is reduced to the
 * time and the delete control floating in its corner.
 *
 * Three cards, each the call-out the HUD plays, held still:
 *   the table's card    the throw everyone saw: the call, the dice as they
 *                       landed and the verdict. Under the secret roll the dice
 *                       wear the seal and the verdict is "rolled in secret".
 *   the GM's card       under the secret roll, whispered to the GMs who see
 *                       the truth: the faces.
 *   the Severity card   a Complication's 2d6: the hostility it was read on,
 *                       the Severity, what it brings and the table's answer.
 *                       Public when the roll was open, else whispered.
 *
 * Foundry's server strips SVG out of a message's content, so a die is stored
 * as an empty span whose class names its face (`f1`–`f6`, or `is-sealed`), and
 * `hydrateCard` draws it, from the dial's own glyph, when the message renders.
 *
 * Every string comes in through `t(key, data)`; every value is escaped here,
 * except a table result's description, which is the GM's own markup.
 */

import { escapeHTML } from "../../../core/util.mjs";
import { dieGlyph } from "./dial.mjs";

/** A card die's edge, px. */
export const CARD_DIE = 26;

const SEVERITY_KEYS = new Set(["trivial", "minor", "moderate", "major"]);
const HOSTILITY_KEYS = new Set(["low", "normal", "high"]);
const ENCOUNTER_KEYS = new Set(["none", "veryEasy", "easy", "average"]);

/** One die as it landed (`face` 1–6), or sealed (`0`/null: drawn as the seal): the stored span. */
export function cardDie(face) {
  const v = Number(face);
  const known = Number.isInteger(v) && v >= 1 && v <= 6;
  return `<span class="gltn-card-die${known ? ` f${v}` : " is-sealed"}${v === 1 ? " is-lit" : ""}"></span>`;
}

/** The die's drawing, for the span's class. */
export function dieSvg(cls, size = CARD_DIE) {
  const m = /(?:^|\s)f([1-6])(?:\s|$)/.exec(String(cls ?? ""));
  const h = size / 2;
  return `<svg viewBox="${-h} ${-h} ${size} ${size}" width="${size}" height="${size}" aria-hidden="true">${dieGlyph(m ? Number(m[1]) : 0, size)}</svg>`;
}

/** Draw every stored die under `root` (a rendered message); a drawn one is left alone. */
export function hydrateCard(root) {
  for (const el of root?.querySelectorAll?.(".gltn-card-die") ?? []) {
    if (!el.firstElementChild) el.innerHTML = dieSvg(el.className);
  }
}

/**
 * The card's markup.
 * @param {object} m
 * @param {boolean} [m.gm]            the GM's card (the faces of a secret roll)
 * @param {string}  m.call            risky | dangerous | clearing
 * @param {string}  m.clock           hourly | daily
 * @param {number}  m.count           dice thrown
 * @param {number[]|null} m.faces     the faces (null: sealed)
 * @param {boolean} [m.sealed]        rolled in secret (the table's card)
 * @param {boolean|null} m.complication
 * @param {boolean} [m.single]        an empty clock's one die, not kept
 * @param {(key: string, data?: object) => string} t
 */
export function chatCardHtml(m, t) {
  const gm = !!m.gm;
  const sealed = !gm && !!m.sealed;
  const count = Math.max(1, Math.floor(Number(m.count) || 0));
  const faces = !sealed && Array.isArray(m.faces) && m.faces.length ? m.faces : null;
  const bad = !sealed && !!m.complication;
  const tone = sealed ? "is-sealed" : bad ? "is-complication" : "is-safe";
  const call = ["risky", "dangerous", "clearing"].includes(m.call) ? m.call : "risky";
  const clock = m.clock === "daily" ? "daily" : "hourly";

  const dice = (faces ?? Array.from({ length: count }, () => 0)).map((f) => cardDie(f)).join("");
  const ones = faces ? faces.filter((f) => f === 1).length : 0;
  const verdict = sealed ? t("GLTN.verdict.secret") : bad ? t("GLTN.verdict.complication") : t("GLTN.verdict.safe");
  const meta = [t(`GLTN.call.${call}`), t(count === 1 ? "GLTN.chat.die" : "GLTN.chat.dice", { n: count }), t(`GLTN.clock.${clock}`)];

  let out = `<section class="gltn-card ${tone}${gm ? " is-gm" : ""} c-${call}">`;
  out += `<header class="gltn-card-head"><b class="gltn-card-tick"></b>`
    + `<span class="gltn-card-name">${escapeHTML(t("GLTN.name"))}</span>`
    + (gm ? `<span class="gltn-card-tag">${escapeHTML(t("GLTN.chat.gmOnly"))}</span>` : "")
    + `</header>`;
  out += `<div class="gltn-card-call">${meta.map((s) => `<span>${escapeHTML(s)}</span>`).join("")}</div>`;
  out += `<div class="gltn-card-verdict"><span class="gltn-card-slab">${escapeHTML(verdict)}</span>`
    + (bad ? `<span class="gltn-card-sev">${escapeHTML(t("GLTN.verdict.severityNext"))}</span>` : "") + `</div>`;
  out += `<div class="gltn-card-dice">${dice}`
    + (m.single ? `<span class="gltn-card-aside">${escapeHTML(t("GLTN.chat.notKept"))}</span>` : "")
    + (ones ? `<span class="gltn-card-ones">${escapeHTML(t(ones === 1 ? "GLTN.chat.one" : "GLTN.chat.ones", { n: ones }))}</span>` : "")
    + `</div>`;
  return out + `</section>`;
}

/**
 * The Severity card: a Complication's 2d6 on the region's hostility.
 * @param {object} s  a normalized Severity roll (model `normalizeSeverityRoll`)
 *   plus `gm` (whispered: tagged GM only) and `byName` (the player who threw it, or "")
 * @param {(key: string, data?: object) => string} t
 */
export function severityCardHtml(s, t) {
  const sevKey = SEVERITY_KEYS.has(s?.severity) ? s.severity : "trivial";
  const call = ["risky", "dangerous", "clearing"].includes(s?.call) ? s.call : "risky";
  const host = HOSTILITY_KEYS.has(s?.hostility) ? s.hostility : "normal";
  const enc = ENCOUNTER_KEYS.has(s?.encounter) ? s.encounter : "none";
  const faces = Array.isArray(s?.faces) ? s.faces.slice(0, 2) : [];
  const total = faces.reduce((a, f) => a + (Number(f) || 0), 0);
  let out = `<section class="gltn-card is-severity sev-${sevKey}${s?.gm ? " is-gm" : ""} c-${call}">`;
  out += `<header class="gltn-card-head"><b class="gltn-card-tick"></b>`
    + `<span class="gltn-card-name">${escapeHTML(t("GLTN.severity.title"))}</span>`
    + (s?.gm ? `<span class="gltn-card-tag">${escapeHTML(t("GLTN.chat.gmOnly"))}</span>` : "")
    + `</header>`;
  const meta = [t(`GLTN.call.${call}`), t(`GLTN.hostility.${host}`)];
  if (s?.byName) meta.push(t("GLTN.severity.byName", { name: s.byName }));
  out += `<div class="gltn-card-call">${meta.map((x) => `<span>${escapeHTML(x)}</span>`).join("")}</div>`;
  out += `<div class="gltn-card-verdict"><span class="gltn-card-slab">${escapeHTML(t(`GLTN.severity.${sevKey}`))}</span>`
    + `<span class="gltn-card-sev">${escapeHTML(t(`GLTN.encounter.${enc}`))}</span></div>`;
  out += `<div class="gltn-card-dice">${faces.map((f) => cardDie(f)).join("")}`
    + `<span class="gltn-card-total">${escapeHTML(t("GLTN.severity.total", { n: total }))}</span></div>`;
  if (s?.worse && SEVERITY_KEYS.has(s?.base)) out += `<p class="gltn-card-note">${escapeHTML(t("GLTN.severity.worse", { from: t(`GLTN.severity.${s.base}`) }))}</p>`;
  const d = s?.draw;
  out += d && (d.name || d.table)
    ? `<div class="gltn-card-result">${d.table ? `<span class="gltn-card-table">${escapeHTML(d.table)}</span>` : ""}${d.name ? `<b class="gltn-card-draw">${escapeHTML(d.name)}</b>` : ""}${d.desc ? `<div class="gltn-card-desc">${d.desc}</div>` : ""}</div>`
    : `<div class="gltn-card-result is-empty">${escapeHTML(t("GLTN.chat.narrate"))}</div>`;
  return out + `</section>`;
}
