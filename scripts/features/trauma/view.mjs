/**
 * Trauma — every surface it draws, as markup strings. Pure.
 *
 * The sheet strip, the chat cards and the rest window are drawn here from
 * plain models; panel.mjs, chat.mjs and rest-app.mjs read the world into the
 * models and bind the clicks, and tools/trauma-preview.mjs draws the same
 * functions. `t(key, data)` is the only way text reaches the markup, and every
 * string goes through `escapeHTML`. Every root carries `.gltr`, which the skin
 * (styles/trauma.css, docs/adr/0030-trauma-skin.md) is scoped to.
 */

import { escapeHTML } from "../../core/util.mjs";
import { REASON_KEYS, REST_SITES, SURGERY_DEGREES, TRAUMA_MAX } from "./constants.mjs";
import { TRAUMA_TRACK, traumaTone } from "./rules.mjs";

const e = escapeHTML;
const int = (v) => Math.max(0, Math.trunc(Number(v) || 0));

/** Every runtime-built key family; tools/trauma-check.mjs resolves every member. */
export const DYNAMIC_KEYS = Object.freeze({
  reason: REASON_KEYS.map((k) => `GLTR.card.reason.${k}`),
  site: REST_SITES.map((k) => `GLTR.rest.site.${k}`),
  siteHint: REST_SITES.map((k) => `GLTR.rest.hint.${k}`),
  restTitle: REST_SITES.map((k) => `GLTR.card.rest.${k}`),
  degree: SURGERY_DEGREES.map((k) => `GLTR.rest.degree.${k}`),
});

/** The five pips, the penalty zone set apart. */
export function pipsHTML(trauma, t, { big = false } = {}) {
  const n = Math.min(TRAUMA_MAX, int(trauma));
  const pips = TRAUMA_TRACK.map((p) => `<i class="${[p.n <= n ? "on" : "", p.zone ? "z" : ""].filter(Boolean).join(" ")}"></i>`).join("");
  return `<span class="gltr-pips${big ? " is-big" : ""}" role="img" aria-label="${e(t("GLTR.said", { n, max: TRAUMA_MAX }))}">${pips}</span>`;
}

/* ── The sheet strip ─────────────────────────────────────────────────────── */

/**
 * A character's Trauma on its sheet. Model: `{ actorId, controls, trauma,
 * traumaDoomed, penalty, base, ceiling }` (`controls` only for a GM who sees
 * the truth). Players read the count; the stream login reads it with no button.
 */
export function stripHTML(m, t) {
  if (!m) return "";
  const n = Math.min(TRAUMA_MAX, int(m.trauma));
  const td = int(m.traumaDoomed);
  const closed = int(m.ceiling) < int(m.base);
  const title = [t("GLTR.said", { n, max: TRAUMA_MAX }),
    closed ? t("GLTR.strip.heals", { ceiling: int(m.ceiling), base: int(m.base) }) : "",
    m.penalty ? t("GLTR.strip.penalty") : "", td ? t("GLTR.strip.doomed", { n: td }) : ""].filter(Boolean).join(" · ");
  const controls = m.controls
    ? `<span class="gltr-step"><button type="button" data-gltr="remove" title="${e(t("GLTR.strip.remove"))}" aria-label="${e(t("GLTR.strip.remove"))}"${n || td ? "" : " disabled"}>−</button><button type="button" data-gltr="add" title="${e(t("GLTR.strip.add"))}" aria-label="${e(t("GLTR.strip.add"))}">+</button></span>`
    : "";
  return `<section class="gltr gltr-strip" data-actor-id="${e(m.actorId ?? "")}" data-tone="${traumaTone(n)}"${m.penalty ? " data-wound" : ""} title="${e(title)}">
<span class="gltr-k">${e(t("GLTR.strip.label"))}</span>${pipsHTML(n, t)}<b class="gltr-n">${n}<small>/${TRAUMA_MAX}</small></b>${td ? `<span class="gltr-tag" data-tone="red">${e(t("GLTR.strip.doomedShort", { n: td }))}</span>` : ""}${m.penalty ? `<span class="gltr-tag" data-tone="ember">${e(t("GLTR.strip.penaltyShort"))}</span>` : ""}
${closed ? `<span class="gltr-heals">${e(t("GLTR.strip.healsShort", { ceiling: int(m.ceiling), base: int(m.base) }))}</span>` : ""}${controls}
</section>`;
}

/* ── Chat cards ──────────────────────────────────────────────────────────── */

const card = (kind, tone, icon, title, body) =>
  `<div class="gltr gltr-card" data-card="${kind}" data-tone="${tone}"><header class="gltr-card-head"><i class="${icon}"></i><span>${e(title)}</span></header><div class="gltr-card-body">${body}</div></div>`;

/**
 * A Trauma gained or cleared. Model: `{ name, reason, trauma, traumaDoomed,
 * overflow, ceiling, base, effectiveDoomed, cleared }`.
 */
export function traumaCardHTML(m, t) {
  const n = Math.min(TRAUMA_MAX, int(m.trauma));
  const reason = REASON_KEYS.includes(m.reason) ? m.reason : "gm";
  const tone = m.cleared ? "steel" : traumaTone(n);
  const line = m.cleared
    ? t("GLTR.card.cleared", { name: m.name, trauma: n, ceiling: int(m.ceiling) })
    : m.overflow
      ? t("GLTR.card.overflow", { name: m.name, doomed: int(m.effectiveDoomed) })
      : t("GLTR.card.gained", { name: m.name, trauma: n, ceiling: int(m.ceiling) });
  const body = `<div class="gltr-card-hero"><span class="gltr-card-name">${e(m.name)}</span>${m.cleared ? "" : `<span class="gltr-tag" data-tone="${reason === "severeBlow" ? "paper" : "red"}">${e(t(`GLTR.card.reason.${reason}`))}</span>`}</div>
<div class="gltr-card-meter" data-tone="${traumaTone(n)}">${pipsHTML(n, t, { big: true })}<b class="gltr-n">${n}<small>/${TRAUMA_MAX}</small></b>${int(m.traumaDoomed) ? `<span class="gltr-tag" data-tone="red">${e(t("GLTR.strip.doomedShort", { n: int(m.traumaDoomed) }))}</span>` : ""}<span class="gltr-chip">${e(t("GLTR.card.ceiling", { ceiling: int(m.ceiling), base: int(m.base) }))}</span></div>
<p class="gltr-card-line${m.overflow ? " is-bad" : ""}">${e(line)}</p>${n >= 3 && !m.cleared ? `<p class="gltr-card-small">${e(t("GLTR.strip.penalty"))}</p>` : ""}`;
  return card(m.cleared ? "cleared" : "trauma", tone, m.cleared ? "fa-solid fa-heart-circle-check" : "fa-solid fa-heart-crack",
    t(m.cleared ? "GLTR.card.clearedTitle" : "GLTR.card.title"), body);
}

/**
 * A rest. Model: `{ site, rows: [{ name, from, to, tdFrom, tdTo, hp, ceiling, surgery }] }`.
 */
export function restCardHTML(m, t) {
  const site = REST_SITES.includes(m.site) ? m.site : "camp";
  const rows = (m.rows ?? []).map((r) => {
    const moved = int(r.from) !== int(r.to) || int(r.tdFrom) !== int(r.tdTo);
    const surgery = SURGERY_DEGREES.includes(r.surgery) && r.surgery !== "none" ? `<small class="gltr-card-note">${e(t(`GLTR.rest.degree.${r.surgery}`))}</small>` : "";
    return `<li class="gltr-card-row" data-tone="${traumaTone(r.to)}"><span class="gltr-card-who">${e(r.name)}</span>${pipsHTML(r.to, t)}<b class="gltr-n">${moved ? `<s>${int(r.from)}</s>→` : ""}${int(r.to)}<small>/${TRAUMA_MAX}</small></b>${int(r.tdTo) ? `<span class="gltr-tag" data-tone="red">${e(t("GLTR.strip.doomedShort", { n: int(r.tdTo) }))}</span>` : ""}<span class="gltr-hp">${int(r.hp)}<small>/${int(r.ceiling)}</small></span>${surgery}</li>`;
  }).join("");
  return card("rest", site === "haven" ? "green" : "steel", site === "haven" ? "fa-solid fa-house-chimney" : "fa-solid fa-campground",
    t(`GLTR.card.rest.${site}`), `<ul class="gltr-card-rows">${rows}</ul><p class="gltr-card-small">${e(t(`GLTR.rest.hint.${site}`))}</p>`);
}

/* ── The rest window ─────────────────────────────────────────────────────── */

/**
 * Model: `{ site, patient, degree, pcs: [{ id, name, img, trauma,
 * traumaDoomed, hp, ceiling, base, rest, after: { trauma, traumaDoomed } }] }`.
 * `after` is restOutcome's answer for that character, so the window shows
 * what the rest will do before it is pressed.
 */
export function restHTML(m, t) {
  const site = REST_SITES.includes(m.site) ? m.site : "camp";
  const sites = REST_SITES.map((k) => `<label class="gltr-site" data-site="${k}"><input type="radio" name="site" value="${k}"${k === site ? " checked" : ""}><i class="${k === "haven" ? "fa-solid fa-house-chimney" : "fa-solid fa-campground"}"></i><span class="gltr-site-name">${e(t(`GLTR.rest.site.${k}`))}</span><span class="gltr-site-hint">${e(t(`GLTR.rest.hint.${k}`))}</span></label>`).join("");
  const rows = (m.pcs ?? []).map((p) => {
    const moved = p.after && (int(p.after.trauma) !== int(p.trauma) || int(p.after.traumaDoomed) !== int(p.traumaDoomed));
    return `<label class="gltr-pc${p.rest ? "" : " is-off"}" data-tone="${traumaTone(p.trauma)}" data-actor-id="${e(p.id)}">
<input type="checkbox" name="rest.${e(p.id)}"${p.rest ? " checked" : ""}>
${p.img ? `<img src="${e(p.img)}" alt="">` : `<span class="gltr-pc-img"></span>`}<span class="gltr-pc-name">${e(p.name)}</span>
${pipsHTML(p.trauma, t)}<b class="gltr-n">${int(p.trauma)}${moved ? `<span class="gltr-to">→${int(p.after.trauma)}</span>` : ""}<small>/${TRAUMA_MAX}</small></b>${int(p.traumaDoomed) ? `<span class="gltr-tag" data-tone="red">${e(t("GLTR.strip.doomedShort", { n: p.after && int(p.after.traumaDoomed) !== int(p.traumaDoomed) ? `${int(p.traumaDoomed)}→${int(p.after.traumaDoomed)}` : int(p.traumaDoomed) }))}</span>` : ""}
<span class="gltr-hp" title="${e(t("GLTR.rest.hpTitle"))}">${int(p.hp)}<small>/${int(p.ceiling)}</small></span>
</label>`;
  }).join("");
  const patients = [`<option value="">${e(t("GLTR.rest.nobody"))}</option>`, ...(m.pcs ?? []).filter((p) => p.rest).map((p) => `<option value="${e(p.id)}"${p.id === m.patient ? " selected" : ""}>${e(p.name)}</option>`)].join("");
  const degrees = SURGERY_DEGREES.filter((k) => k !== "none").map((k) => `<option value="${k}"${k === m.degree ? " selected" : ""}>${e(t(`GLTR.rest.degree.${k}`))}</option>`).join("");
  const count = (m.pcs ?? []).filter((p) => p.rest).length;
  return `<div class="gltr gltr-rest" data-site="${site}">
<fieldset class="gltr-sites"><legend>${e(t("GLTR.rest.where"))}</legend>${sites}</fieldset>
<section class="gltr-party"><h3>${e(t("GLTR.rest.who"))}</h3>${rows || `<p class="gltr-empty">${e(t("GLTR.rest.none"))}</p>`}</section>
<fieldset class="gltr-surgery"${site === "camp" ? "" : " disabled"}><legend>${e(t("GLTR.rest.surgery"))}</legend>
<label><span>${e(t("GLTR.rest.patient"))}</span><select name="patient">${patients}</select></label>
<label><span>${e(t("GLTR.rest.result"))}</span><select name="degree">${degrees}</select></label>
</fieldset>
<footer class="gltr-rest-foot"><p>${e(t("GLTR.rest.note"))}</p><button type="submit" class="gltr-go"${count ? "" : " disabled"}><i class="fa-solid fa-bed"></i><span>${e(t("GLTR.rest.go", { n: count }))}</span></button></footer>
</div>`;
}
