/**
 * Solo Monsters — what each viewer sees, as models and markup. Pure.
 *
 *   railModel / railHTML       the strip under the solo's rail card
 *   consoleModel / consoleHTML the GM's console window
 *   promptModel / promptHTML   the GM's legendary-action prompt
 *   profileHTML                the profile window (the grammar, edited)
 *
 * Privacy is decided in the models, never in the markup: a player's (or the
 * stream login's) rail model carries no name, icon or hint of a weak point
 * they have not found, no hidden state, no recharge, and no GM note. The
 * markup only prints what the model holds. `t(key, data)` is the
 * localizer, injected so the check tool can resolve every key.
 */

import { escapeHTML as esc } from "../../core/util.mjs";
import { ICONS } from "./constants.mjs";
import { effectiveDie, legendaryState, phaseThreshold, roundsLeft } from "./rules.mjs";

/** How long a weak point flashes after it is hit (the strip redraws on every flag change). */
export const HIT_FLASH_MS = 2200;

const icon = (key) => `fa-solid ${ICONS[key] ?? ICONS.star}`;

/* ── The rail strip ──────────────────────────────────────────────────── */

/**
 * @param {object} o
 * @param {object} o.profile   normalized profile
 * @param {object} o.live      normalized live state
 * @param {Set<string>} o.known found weak point ids
 * @param {object[]} o.applied entered phases (normalizeApplied)
 * @param {boolean} o.truth    a GM who sees the truth (never the stream login)
 * @param {boolean} o.showLegendary  the pool is public
 * @param {boolean} o.broken   the rail's Broken
 * @param {string[]} o.conditions  PF2e condition slugs on the creature
 * @param {number} o.round
 * @param {number} o.now
 */
export function railModel({ profile, live, known = new Set(), applied = [], truth = false, showLegendary = true, broken = false, conditions = [], round = 0, now = Date.now() }) {
  const lastPhase = [...applied].reverse().map((e) => profile.phases.find((p) => p.id === e.phase)).find(Boolean) ?? null;
  const recent = new Map();
  for (const e of live.log) if (now - e.at < HIT_FLASH_MS && e.pips > 0) recent.set(e.wp, true);
  const weakPoints = profile.weakPoints.map((w) => {
    const found = known.has(w.id);
    if (!found && !truth) return { id: null, found: false, hit: false };
    return { id: w.id, found, name: w.name, icon: w.icon, hint: found || truth ? w.hint : "", hit: recent.has(w.id) };
  });
  const states = profile.states
    .filter((s) => live.states[s.id] && (s.public || truth))
    .map((s) => ({ id: s.id, name: s.name, hidden: !s.public }));
  const leg = legendaryState(profile, live, { broken, conditions });
  const legendary = leg && (showLegendary || truth) ? leg : null;
  const recharges = truth
    ? Object.entries(live.recharge).map(([id, e]) => ({ id, name: profile.abilities.find((a) => a.id === id)?.name ?? id, left: roundsLeft(e, round) }))
    : [];
  return {
    phase: lastPhase ? { id: lastPhase.id, name: lastPhase.name } : null,
    states, weakPoints, legendary, recharges, truth,
    hasAnything: !!(lastPhase || states.length || weakPoints.length || legendary || recharges.length),
  };
}

export function railHTML(m, t) {
  if (!m?.hasAnything) return "";
  const tags = [];
  if (m.phase) tags.push(`<span class="glsolo-tag glsolo-tag--phase">${esc(m.phase.name)}</span>`);
  for (const s of m.states) {
    tags.push(`<span class="glsolo-tag glsolo-tag--state${s.hidden ? " glsolo-tag--gm" : ""}"${s.hidden ? ` data-tooltip-text="${esc(t("GLSOLO.rail.gmOnly"))}"` : ""}>${esc(s.name)}</span>`);
  }
  for (const r of m.recharges) {
    tags.push(`<span class="glsolo-tag glsolo-tag--recharge glsolo-tag--gm" data-tooltip-text="${esc(t("GLSOLO.rail.recharging", { name: r.name, n: r.left }))}">${esc(r.name)} <b>${r.left}</b></span>`);
  }
  const wps = m.weakPoints.map((w) => {
    if (!w.found && !w.id) {
      return `<span class="glsolo-wp glsolo-wp--hidden" data-tooltip-text="${esc(t("GLSOLO.rail.unknown"))}" aria-label="${esc(t("GLSOLO.rail.unknown"))}">?</span>`;
    }
    const tip = w.found ? `${w.name}${w.hint ? ` · ${w.hint}` : ""}` : t("GLSOLO.rail.gmHidden", { name: w.name });
    // Only a GM who sees the truth reaches here with an unfound weak point: it
    // draws dimmed, its name in the tooltip, never on a player's screen.
    const cls = ["glsolo-wp", w.found ? "glsolo-wp--found" : "glsolo-wp--hidden glsolo-wp--gm", w.hit ? "glsolo-wp--hit" : ""].filter(Boolean).join(" ");
    return `<span class="${cls}" data-wp="${esc(w.id)}" data-tooltip-text="${esc(tip)}" aria-label="${esc(w.found ? w.name : t("GLSOLO.rail.unknown"))}"><i class="${icon(w.icon)}" aria-hidden="true"></i></span>`;
  }).join("");
  let leg = "";
  if (m.legendary) {
    const { pool, left, blockedBy } = m.legendary;
    const pips = Array.from({ length: pool }, (_, i) => `<i class="glsolo-pip${i < left ? " is-on" : ""}"></i>`).join("");
    const tip = blockedBy ? t("GLSOLO.rail.legendaryBlocked", { left, pool, why: t(`GLSOLO.blocker.${blockedBy}`) }) : t("GLSOLO.rail.legendary", { left, pool });
    leg = `<span class="glsolo-leg${blockedBy ? " is-blocked" : ""}" role="img" aria-label="${esc(tip)}" data-tooltip-text="${esc(tip)}"><span class="glsolo-leg-label">${esc(t("GLSOLO.rail.legendaryShort"))}</span>${pips}</span>`;
  }
  return `<div class="glsolo-strip" data-glsolo-strip>
    ${tags.length ? `<div class="glsolo-strip-tags">${tags.join("")}</div>` : ""}
    <div class="glsolo-strip-row">${wps ? `<span class="glsolo-wps">${wps}</span>` : ""}${leg}</div>
  </div>`;
}

/* ── The console ─────────────────────────────────────────────────────── */

const triggerLabel = (tr, t) => (tr.kind === "manual" ? t("GLSOLO.trigger.manual") : t(`GLSOLO.trigger.${tr.kind}`, { value: tr.value.replace(/-/g, " ") }));

export function consoleModel({ actor, combatant, profile, live, known, applied, gauge, broken, conditions = [], round = 0, inCombat = false }) {
  const entered = new Set(applied.map((e) => e.phase));
  const maxHp = actor?.hp?.max ?? 0;
  return {
    name: actor?.name ?? "",
    img: actor?.img ?? "",
    hp: actor?.hp ?? null,
    inCombat,
    combatantId: combatant?.id ?? null,
    gauge: gauge ? { ...gauge, broken } : null,
    pips: profile.gauge?.pips ?? 0,
    weakPoints: profile.weakPoints.map((w) => ({
      id: w.id, name: w.name, icon: w.icon, hint: w.hint, reveal: w.reveal, known: known.has(w.id),
      triggers: w.triggers, while: w.while.map((s) => profile.states.find((x) => x.id === s)?.name ?? s),
      manual: w.triggers.every((tr) => tr.kind === "manual"),
    })),
    states: profile.states.map((s) => ({ id: s.id, name: s.name, on: !!live.states[s.id], public: s.public, ends: s.ends })),
    recharges: profile.abilities.filter((a) => a.recharge).map((a) => {
      const e = live.recharge[a.id];
      return { id: a.id, name: a.name, die: effectiveDie(profile, applied, a.id), left: e ? roundsLeft(e, round) : 0, rolled: e?.rolled ?? 0 };
    }),
    legendary: profile.legendary ? { ...legendaryState(profile, live, { broken, conditions }), options: profile.legendary.options } : null,
    phases: profile.phases.map((p) => ({
      id: p.id, name: p.name, at: p.at, threshold: phaseThreshold(p, maxHp), entered: entered.has(p.id),
      last: applied.length ? applied[applied.length - 1].phase === p.id : false,
    })),
    log: [...live.log].reverse().slice(0, 8).map((e) => ({ ...e, name: profile.weakPoints.find((w) => w.id === e.wp)?.name ?? e.wp })),
  };
}

const btn = (action, label, data = {}, extra = "") => {
  const attrs = Object.entries(data).map(([k, v]) => ` data-${k}="${esc(v)}"`).join("");
  return `<button type="button" class="glsolo-btn ${extra}" data-action="${action}"${attrs}>${label}</button>`;
};

export function consoleHTML(m, t) {
  const sec = (title, body, extra = "") => `<section class="glsolo-sec ${extra}"><h3 class="glsolo-sec-title">${esc(title)}</h3>${body}</section>`;
  const head = `<header class="glsolo-head">
    ${m.img ? `<img class="glsolo-head-img" src="${esc(m.img)}" alt="">` : ""}
    <div class="glsolo-head-text"><h2 class="glsolo-name">${esc(m.name)}</h2>
    <span class="glsolo-meta">${m.hp ? esc(t("GLSOLO.console.hp", { value: m.hp.value, max: m.hp.max })) : ""}${m.inCombat ? "" : ` · ${esc(t("GLSOLO.console.outOfCombat"))}`}</span></div>
    ${btn("open-profile", `<i class="fa-solid fa-pen" aria-hidden="true"></i> ${esc(t("GLSOLO.console.profile"))}`)}
  </header>`;

  let gauge = "";
  if (m.gauge) {
    const segs = Array.from({ length: m.gauge.max }, (_, i) => `<i class="glsolo-seg${i < m.gauge.value ? " is-on" : ""}"></i>`).join("");
    gauge = sec(t("GLSOLO.console.gauge"), `<div class="glsolo-gauge${m.gauge.broken ? " is-broken" : ""}">
      <div class="glsolo-segs">${segs}</div><span class="glsolo-num">${m.gauge.value}/${m.gauge.max}</span>
      ${m.gauge.broken ? `<span class="glsolo-chip glsolo-chip--warn">${esc(t("GLSOLO.console.broken"))}</span>` : ""}
    </div>
    <div class="glsolo-row">${btn("gauge", "−1", { delta: 1 })}${btn("gauge", "−2", { delta: 2 })}${btn("gauge", "+1", { delta: -1 })}
      ${m.gauge.broken ? btn("clear-break", esc(t("GLSOLO.console.clearBreak"))) : btn("break-now", esc(t("GLSOLO.console.breakNow")), {}, "glsolo-btn--warn")}</div>`);
  } else if (m.pips) {
    gauge = sec(t("GLSOLO.console.gauge"), `<p class="glsolo-note">${esc(t(m.inCombat ? "GLSOLO.console.noGauge" : "GLSOLO.console.gaugeOutOfCombat", { pips: m.pips }))}</p>${m.inCombat ? `<div class="glsolo-row">${btn("seed-gauge", esc(t("GLSOLO.console.seedGauge")))}</div>` : ""}`);
  }

  const wps = m.weakPoints.length ? sec(t("GLSOLO.console.weakPoints"), m.weakPoints.map((w) => `<div class="glsolo-item${w.known ? " is-known" : ""}">
      <span class="glsolo-wp-icon"><i class="${icon(w.icon)}" aria-hidden="true"></i></span>
      <div class="glsolo-item-text"><strong>${esc(w.name)}</strong>
        <span class="glsolo-meta">${esc(w.triggers.map((tr) => triggerLabel(tr, t)).join(" · "))}${w.while.length ? ` · ${esc(t("GLSOLO.console.while", { states: w.while.join(", ") }))}` : ""}</span>
        ${w.reveal ? `<span class="glsolo-meta">${esc(t("GLSOLO.console.revealedBy", { rk: w.reveal }))}</span>` : ""}</div>
      <div class="glsolo-item-actions">
        ${m.gauge ? `${btn("hit", "−1", { wp: w.id, pips: 1 })}${btn("hit", "−2", { wp: w.id, pips: 2 })}${w.manual ? btn("hit", "−3", { wp: w.id, pips: 3 }) : ""}` : ""}
        ${w.known
          ? btn("hide", `<i class="fa-solid fa-eye-slash" aria-hidden="true"></i>`, { wp: w.id }, "glsolo-btn--icon")
          : btn("reveal", esc(t("GLSOLO.console.reveal")), { wp: w.id })}
        ${btn("tell", `<i class="fa-solid fa-comment-dots" aria-hidden="true"></i>`, { wp: w.id }, "glsolo-btn--icon")}
      </div></div>`).join("")) : "";

  const states = m.states.length ? sec(t("GLSOLO.console.states"), `<div class="glsolo-row glsolo-row--wrap">${m.states.map((s) => `<label class="glsolo-check${s.on ? " is-on" : ""}">
      <input type="checkbox" data-action="state" data-state="${esc(s.id)}"${s.on ? " checked" : ""}${m.inCombat ? "" : " disabled"}>
      <span>${esc(s.name)}</span><span class="glsolo-meta">${esc(t(`GLSOLO.ends.${s.ends}`))}${s.public ? "" : ` · ${esc(t("GLSOLO.rail.gmOnly"))}`}</span></label>`).join("")}</div>`) : "";

  const recharges = m.recharges.length ? sec(t("GLSOLO.console.recharges"), m.recharges.map((r) => `<div class="glsolo-item">
      <div class="glsolo-item-text"><strong>${esc(r.name)}</strong><span class="glsolo-meta">${esc(r.die)}</span></div>
      <span class="glsolo-chip ${r.left ? "glsolo-chip--info" : "glsolo-chip--good"}">${esc(r.left ? t("GLSOLO.console.rechargeLeft", { n: r.left, rolled: r.rolled }) : t("GLSOLO.console.ready"))}</span>
      <div class="glsolo-item-actions">${m.inCombat ? (r.left ? btn("recharge-clear", esc(t("GLSOLO.console.makeReady")), { ability: r.id }) : btn("recharge-roll", esc(t("GLSOLO.console.rollRecharge")), { ability: r.id })) : ""}</div>
    </div>`).join("")) : "";

  let legendary = "";
  if (m.legendary) {
    const L = m.legendary;
    const pips = Array.from({ length: L.pool }, (_, i) => `<i class="glsolo-pip${i < L.left ? " is-on" : ""}"></i>`).join("");
    legendary = sec(t("GLSOLO.console.legendary"), `<div class="glsolo-row"><span class="glsolo-leg">${pips}</span><span class="glsolo-num">${L.left}/${L.pool}</span>
      ${L.blockedBy ? `<span class="glsolo-chip glsolo-chip--warn">${esc(t(`GLSOLO.blocker.${L.blockedBy}`))}</span>` : ""}
      ${m.inCombat ? btn("leg-adjust", "−1", { delta: -1 }) + btn("leg-adjust", "+1", { delta: 1 }) + btn("leg-prompt", esc(t("GLSOLO.console.legendaryNow"))) : ""}</div>`);
  }

  const phases = m.phases.length ? sec(t("GLSOLO.console.phases"), m.phases.map((p) => `<div class="glsolo-item${p.entered ? " is-on" : ""}">
      <div class="glsolo-item-text"><strong>${esc(p.name)}</strong>
        <span class="glsolo-meta">${esc(p.at.kind === "manual" ? t("GLSOLO.at.manual") : t("GLSOLO.at.hp", { hp: p.threshold ?? p.at.value }))}${p.entered ? ` · ${esc(t("GLSOLO.console.entered"))}` : ""}</span></div>
      <div class="glsolo-item-actions">${p.entered
        ? (p.last ? btn("phase-undo", esc(t("GLSOLO.console.undo")), { phase: p.id }) : "")
        : btn("phase-enter", esc(t("GLSOLO.console.enter")), { phase: p.id })}</div>
    </div>`).join("")) : "";

  const log = m.log.length ? sec(t("GLSOLO.console.log"), m.log.map((e) => `<div class="glsolo-log">
      <span>${esc(e.pips > 0 ? t("GLSOLO.log.hit", { name: e.name, n: e.pips }) : t("GLSOLO.log.back", { name: e.name, n: -e.pips }))}</span>
      <span class="glsolo-meta">${esc(e.by === "gm" ? t("GLSOLO.log.gm") : e.note || t("GLSOLO.log.auto"))}</span>
      ${m.inCombat ? btn("log-undo", `<i class="fa-solid fa-rotate-left" aria-hidden="true"></i>`, { entry: e.id }, "glsolo-btn--icon") : ""}
    </div>`).join("")) : "";

  const foot = `<footer class="glsolo-foot">${btn("reset", esc(t("GLSOLO.console.reset")), {}, "glsolo-btn--quiet")}</footer>`;
  return `<div class="glsolo glsolo-console">${head}<div class="glsolo-body">${gauge}${wps}${states}${recharges}${legendary}${phases}${log}</div>${foot}</div>`;
}

/* ── The legendary prompt ────────────────────────────────────────────── */

/**
 * One prompt per solo that may act at the end of the turn that just ended.
 * `check` is canSpendLegendary's answer; a blocked prompt still shows, with
 * its reason, so the GM knows why the creature did nothing.
 */
export function promptModel({ combatantId, name, img, profile, check, endedName, endedKey }) {
  const leg = profile.legendary;
  if (!leg || check.reason === "none" || check.reason === "own-turn" || check.reason === "spent") return null;
  return {
    combatantId, name, img, endedName, endedKey,
    pool: leg.pool, left: check.ok ? check.left : 0, blockedBy: check.ok ? null : check.reason,
    options: leg.options.map((o) => ({ id: o.id, kind: o.kind, label: o.label, penalty: o.penalty })),
  };
}

export function promptHTML(prompts, t) {
  if (!prompts.length) return "";
  return prompts.map((p) => {
    const pips = Array.from({ length: p.pool }, (_, i) => `<i class="glsolo-pip${i < p.left ? " is-on" : ""}"></i>`).join("");
    const why = p.blockedBy ? `<p class="glsolo-note glsolo-note--warn">${esc(t(p.blockedBy === "empty" ? "GLSOLO.prompt.empty" : "GLSOLO.prompt.blocked", { why: t(`GLSOLO.blocker.${p.blockedBy}`) }))}</p>` : "";
    const opts = p.blockedBy ? "" : `<div class="glsolo-prompt-options">${p.options.map((o) => btn("leg-spend",
      `${esc(o.label)}${o.kind === "strike" ? ` <span class="glsolo-num">${o.penalty}</span>` : ""}`,
      { combatant: p.combatantId, option: o.id, ended: p.endedKey })).join("")}</div>`;
    return `<article class="glsolo-prompt" data-combatant="${esc(p.combatantId)}">
      <header class="glsolo-prompt-head">
        ${p.img ? `<img class="glsolo-head-img" src="${esc(p.img)}" alt="">` : ""}
        <div class="glsolo-head-text"><span class="glsolo-label">${esc(t("GLSOLO.prompt.title"))}</span>
        <strong>${esc(p.name)}</strong><span class="glsolo-meta">${esc(t("GLSOLO.prompt.after", { name: p.endedName }))}</span></div>
        <span class="glsolo-leg">${pips}</span>
      </header>${why}${opts}
      <footer class="glsolo-row">${btn("leg-pass", esc(t("GLSOLO.prompt.pass")), { combatant: p.combatantId, ended: p.endedKey }, "glsolo-btn--quiet")}</footer>
    </article>`;
  }).join("");
}

/* ── The profile window ──────────────────────────────────────────────── */

export function profileSummary(profile, t) {
  const p = profile;
  const parts = [];
  if (p.gauge) parts.push(t("GLSOLO.summary.gauge", { pips: p.gauge.pips }));
  if (p.weakPoints.length) parts.push(t("GLSOLO.summary.weakPoints", { n: p.weakPoints.length }));
  if (p.states.length) parts.push(t("GLSOLO.summary.states", { n: p.states.length }));
  const rech = p.abilities.filter((a) => a.recharge).length;
  if (rech) parts.push(t("GLSOLO.summary.recharges", { n: rech }));
  if (p.legendary) parts.push(t("GLSOLO.summary.legendary", { n: p.legendary.pool }));
  if (p.phases.length) parts.push(t("GLSOLO.summary.phases", { n: p.phases.length }));
  if (p.xpFactor > 1) parts.push(t("GLSOLO.summary.xp", { n: p.xpFactor }));
  return parts;
}

export function profileHTML({ name, text, profile, warnings, hasImport }, t) {
  const summary = profileSummary(profile, t);
  return `<div class="glsolo glsolo-profile">
    <p class="glsolo-note">${esc(t("GLSOLO.profile.intro", { name }))}</p>
    <textarea class="glsolo-text" name="text" spellcheck="false" rows="22">${esc(text)}</textarea>
    <div class="glsolo-summary">${summary.length ? summary.map((s) => `<span class="glsolo-chip">${esc(s)}</span>`).join("") : `<span class="glsolo-meta">${esc(t("GLSOLO.profile.empty"))}</span>`}</div>
    ${warnings.length ? `<ul class="glsolo-warnings">${warnings.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>` : ""}
    <footer class="glsolo-foot">
      ${hasImport ? btn("load-import", esc(t("GLSOLO.profile.loadImport")), {}, "glsolo-btn--quiet") : ""}
      ${btn("check", esc(t("GLSOLO.profile.check")))}
      ${btn("clear", esc(t("GLSOLO.profile.clear")), {}, "glsolo-btn--quiet")}
      ${btn("save", esc(t("GLSOLO.profile.save")), {}, "glsolo-btn--primary")}
    </footer>
  </div>`;
}
