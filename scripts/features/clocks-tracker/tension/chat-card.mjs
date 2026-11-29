/**
 * The Tension Clock's chat cards: pure markup, no world (the check and the
 * preview import it under Node).
 *
 * A card takes over its whole chat entry: the module tags the message
 * (`gltn-msg`, from the `tension` flag) and the sheet drops Foundry's own
 * frame, so the card is the entry and Foundry's header is reduced to the
 * time and the delete control floating in its corner.
 *
 * Two cards, each the call-out the HUD plays, held still:
 *   the table's card  the throw everyone saw: the call, the dice as they
 *                     landed and the verdict. Under the secret roll the dice
 *                     are blank and the verdict is "rolled in secret".
 *   the GM's card     whispered to the GMs who see the truth: the faces, the
 *                     Severity and the table's answer.
 *
 * Foundry's server strips SVG out of a message's content, so a die is stored
 * as an empty span whose class names its face (`f1`–`f6`, or `is-sealed`), and
 * `hydrateCard` draws it, from the dial's own glyph, when the message renders.
 *
 * Every string comes in through `t(key, data)`; every value is escaped here,
 * except `result`, which is the Complication table's own text (already
 * escaped where it was built, its description being the GM's own markup).
 */

import { escapeHTML } from "../../../core/util.mjs";
import { dieGlyph } from "./dial.mjs";

/** A card die's edge, px. */
export const CARD_DIE = 26;

const SEVERITY_KEYS = new Set(["trivial", "minor", "moderate", "major"]);

/** One die as it landed (`face` 1–6), or blank (`0`/null: sealed): the stored span. */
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
 * @param {boolean} [m.gm]            the GM's card (faces, Severity, the table)
 * @param {string}  m.call            risky | dangerous | clearing
 * @param {string}  m.clock           hourly | daily
 * @param {number}  m.count           dice thrown
 * @param {number[]|null} m.faces     the faces (null: sealed)
 * @param {boolean} [m.sealed]        rolled in secret (the table's card)
 * @param {boolean|null} m.complication
 * @param {string|null}  m.severity
 * @param {boolean} [m.single]        an empty clock's one die, not kept
 * @param {string|null} [m.result]    the GM's card: the table's answer (markup), "" for none linked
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
  // The Severity is the GM's to narrate: it is on the GM's card only.
  const sev = gm && bad && SEVERITY_KEYS.has(m.severity) ? t(`GLTN.severity.${m.severity}`) : "";
  const meta = [t(`GLTN.call.${call}`), t(count === 1 ? "GLTN.chat.die" : "GLTN.chat.dice", { n: count }), t(`GLTN.clock.${clock}`)];

  let out = `<section class="gltn-card ${tone}${gm ? " is-gm" : ""} c-${call}">`;
  out += `<header class="gltn-card-head"><b class="gltn-card-tick"></b>`
    + `<span class="gltn-card-name">${escapeHTML(t("GLTN.name"))}</span>`
    + (gm ? `<span class="gltn-card-tag">${escapeHTML(t("GLTN.chat.gmOnly"))}</span>` : "")
    + `</header>`;
  out += `<div class="gltn-card-call">${meta.map((s) => `<span>${escapeHTML(s)}</span>`).join("")}</div>`;
  out += `<div class="gltn-card-verdict"><span class="gltn-card-slab">${escapeHTML(verdict)}</span>`
    + (sev ? `<span class="gltn-card-sev">${escapeHTML(sev)}</span>` : "") + `</div>`;
  out += `<div class="gltn-card-dice">${dice}`
    + (m.single ? `<span class="gltn-card-aside">${escapeHTML(t("GLTN.chat.notKept"))}</span>` : "")
    + (ones ? `<span class="gltn-card-ones">${escapeHTML(t(ones === 1 ? "GLTN.chat.one" : "GLTN.chat.ones", { n: ones }))}</span>` : "")
    + `</div>`;
  if (gm && bad && call === "dangerous") out += `<p class="gltn-card-note">${escapeHTML(t("GLTN.verdict.worse"))}</p>`;
  if (gm && bad) {
    out += m.result
      ? `<div class="gltn-card-result">${m.result}</div>`
      : `<div class="gltn-card-result is-empty">${escapeHTML(t("GLTN.chat.narrate"))}</div>`;
  }
  return out + `</section>`;
}
