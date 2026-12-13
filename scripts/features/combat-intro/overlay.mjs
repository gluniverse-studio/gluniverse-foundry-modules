/**
 * Combat Intro — the DOM skeleton.
 *
 * Builds the markup docs/COMBAT_INTRO.md pins as a contract with both skins'
 * stylesheets, and nothing else: it never animates and never listens. The
 * director owns the clock and the event delegation; this file only answers
 * "what does the state look like as DOM".
 *
 * Pure: no `game`, `canvas`, `foundry`, `ui` or `Hooks`. Every interpolated
 * string goes through escapeHTML, because names and image paths come from
 * actors any player may have authored.
 *
 * Where things go (the layers are the director's):
 *   layers.front   .glci-intro            (nothing 3D is on screen during it)
 *   layers.back    .glci-table, .glci-sort (behind the dice canvas, so a die
 *                                           floats over its own card)
 *   layers.gm      button.glci-gm-btn     (GM only)
 */
import { dieRose } from "../critical/die-rose.mjs";
import { castBand } from "./cast.mjs";
import { escapeHTML as esc } from "../../core/util.mjs";
import { INTRO_LINES, BOSS_TIERS, SEVERITIES } from "./constants.mjs";
import { npcGroups } from "./state-model.mjs";

/** An NPC carries no stat values, so its picker draws from this list. Labels: GLCI.stat.<slug>. */
export const NPC_STATS = Object.freeze([
  "perception", "acrobatics", "arcana", "athletics", "crafting", "deception", "diplomacy", "intimidation",
  "medicine", "nature", "occultism", "performance", "religion", "society", "stealth", "survival", "thievery",
]);

/** Runtime-built i18n families this file reaches (the check tool walks them). */
export const I18N_DYNAMIC = Object.freeze({
  "GLCI.stat": NPC_STATS,
  "GLCI.intro.etched": INTRO_LINES.etched,
  "GLCI.intro.aegis": INTRO_LINES.aegis,
  "GLCI.boss.tier": BOSS_TIERS,
});

/** The boss plate: tier and how many turns a round it takes. Empty for anything else. */
function bossMark(b, t, f) {
  if (!b) return "";
  return `<span class="glci-boss" data-tier="${esc(b.tier)}"><b>${esc(t("GLCI.boss.tag"))}</b><span>${esc(t(`GLCI.boss.tier.${b.tier}`))}</span>${b.turns > 1 ? `<span>${esc(f("GLCI.boss.turns", { n: b.turns }))}</span>` : ""}</span>`;
}

const signed = (n) => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);
const pad2 = (n) => String(n).padStart(2, "0");

/**
 * The root and its six layers, for main.mjs and the preview. The director
 * never creates its own root: it is handed one.
 */
export function createRoot(doc = globalThis.document) {
  const root = doc.createElement("div");
  root.className = "glci gl-type";
  root.innerHTML = `<canvas class="glci-bg"></canvas><div class="glci-cssbg"></div><div class="glci-back"></div><div class="glci-dice"></div><div class="glci-front"></div><div class="glci-gm"></div><button type="button" class="glci-close" data-close><span aria-hidden="true">×</span></button>`;
  const q = (s) => root.querySelector(s);
  return { root, close: q(".glci-close"), layers: { bg: q(".glci-bg"), cssbg: q(".glci-cssbg"), back: q(".glci-back"), dice: q(".glci-dice"), front: q(".glci-front"), gm: q(".glci-gm") } };
}

/* ── pieces ─────────────────────────────────────────────────────────────── */

function chip(slug, label, value, pressed, disabled, deed = null) {
  return `<button type="button" class="glci-chip${deed ? " has-deed" : ""}" data-stat="${esc(slug)}" aria-pressed="${pressed ? "true" : "false"}"${disabled ? " disabled" : ""}${deed ? ` data-tooltip-text="${esc(deed)}"` : ""}>`
    + `<span class="glci-chip-l">${esc(label)}</span>${value == null ? "" : `<span class="glci-chip-v">${esc(signed(value))}</span>`}${deed ? '<i class="glci-chip-deed" aria-hidden="true"></i>' : ""}</button>`;
}

function statLabel(slot, slug, t) {
  const s = slot.stats?.find((x) => x.slug === slug);
  if (s?.label) return s.label;
  return NPC_STATS.includes(slug) ? t(`GLCI.stat.${slug}`) : slug;
}

function choice(slot, t) {
  const skill = slot.stats.find(s => s.slug === slot.statistic);
  return statLabel(slot, slot.statistic, t) + (skill ? " " + signed(skill.mod) : "");
}

function modifierButtons(slot) {
  return slot.mods.map(m => `<button type="button" class="glci-chip" data-mod="${esc(m.slug)}" aria-pressed="${!!m.enabled}"><span>${esc(m.label)}</span><b>${signed(m.value)}</b></button>`).join("");
}

// The controls sit above the dice surface. Switching controlled actors
// only changes this strip, never the size or order of a portrait.
function commands(slot, i, ctx, group = null) {
  const { t, f } = ctx.i18n;
  const gm = ctx.viewer?.role === "gm";
  if (!gm && (group || ctx.viewer?.role === "spectator" || !ctx.mayAct(slot))) return "";
  const locked = slot.locked && !gm;
  const pool = group ? NPC_STATS.map(slug => ({ slug })) : slot.stats;
  const title = group ? statLabel(slot,slot.statistic,t) : choice(slot,t);
  const skills = [...pool].sort((a,b) => {
    const rank = s => s.slug === "perception" ? 0 : s.slug === "stealth" ? 1 : 2;
    return rank(a) - rank(b) || statLabel(slot,a.slug,t).localeCompare(statLabel(slot,b.slug,t));
  }).map(s => chip(s.slug, statLabel(slot,s.slug,t), s.mod, s.slug === slot.statistic, locked, s.deed ? t("GLCI.card.osok") : null));
  return `<div class="glci-commands" data-index="${i}" data-slot="${esc(slot.id)}" ${group ? `data-slots="${esc(group.slotIds.join(" "))}"` : ""} hidden>
    <b class="glci-command-name">${esc(group?.name ?? slot.name)}</b>
    <details class="glci-more" ${locked ? 'data-locked="1"' : ""}>
      <summary aria-label="${esc(t("GLCI.stat.choose"))}" title="${esc(t("GLCI.stat.choose"))}"><small>${esc(t("GLCI.stat.choose"))}</small><span class="glci-stat-choice">${esc(title)}</span></summary>
      <div class="glci-more-list"><strong>${esc(t("GLCI.stat.choose"))}</strong><div class="glci-stats">${skills.join("")}</div></div>
    </details>
    ${group ? "" : `<details class="glci-adjust" ${slot.mods.length ? "" : "hidden"}>
      <summary>${esc(t("GLCI.card.adjust"))}</summary><div class="glci-mods">${modifierButtons(slot)}</div></details>`}
    ${group ? `<button type="button" class="glci-volley-throw" data-gm="volley" data-group="${esc(group.group)}">${esc(t("GLCI.gm.volley"))}</button>`
      : gm ? `<button type="button" class="glci-lock" data-gm="lock" aria-pressed="${!!slot.locked}" title="${esc(t(slot.locked ? "GLCI.gm.unlock" : "GLCI.gm.lock"))}"><svg width="15" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M2 7H14V15H2Z"/><path class="glci-shackle" d="M4 7V5a4 4 0 0 1 8 0v2"/></svg></button>
        <button type="button" class="glci-rollfor" data-gm="rollFor" aria-label="${esc(f("GLCI.gm.rollFor",{name:slot.name}))}">${esc(t("GLCI.card.roll"))}</button>`
      : `<button type="button" class="glci-roll" data-action="throw">${esc(t("GLCI.card.roll"))}</button>`}
  </div>`;
}

function pcCard(slot, i, ctx) {
  const may = ctx.viewer?.role !== "spectator" && ctx.mayAct(slot);
  return `<article class="glci-card" data-slot="${esc(slot.id)}" data-state="waiting" data-side="party" data-may-act="${may ? 1 : 0}">
    <button type="button" class="glci-pick" data-pick="${i}" aria-pressed="false" ${may ? "" : "disabled"}>
      <span class="glci-card-art">${slot.img ? `<img src="${esc(slot.img)}" alt="" draggable="false">` : ""}</span>
      <span class="glci-card-head"><b class="glci-card-name">${esc(slot.name)}</b>
        <span class="glci-card-stat">${esc(choice(slot,ctx.i18n.t))}</span></span>
      <span class="glci-card-tag" aria-hidden="true">${pad2(i+1)}</span>
    </button>
    <div class="glci-flares" aria-hidden="true"><i></i><i></i></div>
    <div class="glci-orbit" aria-hidden="true"><canvas class="glci-rose"></canvas>
      <div class="glci-card-die"></div><b class="glci-card-total-v"></b></div>
    <div class="glci-card-total" aria-live="polite"><i aria-hidden="true"></i><span class="glci-card-total-k"></span><span class="glci-card-nat"></span></div>
  </article>`;
}

function volleyCard(g, i, ctx) {
  const { t, f } = ctx.i18n;
  return `<article class="glci-volley" data-group="${esc(g.group)}" data-side="${esc(g.side ?? "hostile")}" data-state="waiting">
    <button type="button" class="glci-pick" data-pick="${i}" aria-pressed="false" ${ctx.viewer?.role === "gm" ? "" : "disabled"}>
      <span class="glci-volley-art">${g.img ? `<img src="${esc(g.img)}" alt="">` : ""}</span>
      <span class="glci-volley-name">${bossMark(g.boss,t,f)}${esc(g.name)}
        ${g.slotIds.length>1 ? `<b class="glci-volley-count">×${g.slotIds.length}</b>` : ""}</span>
    </button>
    <div class="glci-volley-dice">${g.slotIds.map(id=>`<span class="glci-mini-die" data-slot="${esc(id)}" data-state="waiting"><b class="glci-mini-total"></b></span>`).join("")}</div>
  </article>`;
}

// Two matching half-marks approach on the portrait clock. They briefly
// interlock in the centre before recoiling to frame the title.
function countermark(side) {
  return `<div class="glci-quill" data-side="${side}" aria-hidden="true">
    <svg viewBox="0 -60 320 120" focusable="false">
      <path fill="currentColor" d="M0 -2H221L240 -9H256L244 0L256 9H240L221 2H0Z"/>
      <path fill="var(--glci-hot)" d="M116 -5H178L207 -10H228L213 -5H202L183 -3H116Z M248 0L279 -31L310 0L279 31Z"/>
      <path fill="var(--glci-ink)" d="M253 0L279 -26L305 0L279 26Z"/>
      <path fill="currentColor" d="M261 0L279 -18L297 0L279 18Z M227 -39L258 -23L246 -24Z M227 39L258 23L246 24Z"/>
      <path fill="var(--glci-hot)" d="M271 0L279 -8L287 0L279 8Z M309 -5L314 0L309 5L304 0Z"/>
      <path fill="none" stroke="currentColor" stroke-width="2" d="M245 -29Q280 -63 315 -29 M245 29Q280 63 315 29"/>
      <path fill="none" stroke="var(--glci-hot)" stroke-width="4" stroke-dasharray="1.6 5" d="M245 -34Q280 -68 315 -34 M245 34Q280 68 315 34"/>
    </svg><i></i></div>`;
}

// A pair of sweeping engravings behind the turn order. They leave with
// the score, before the live initiative rail takes ownership.
function orderArt() {
  return `<div class="glci-order-art" aria-hidden="true">
    <svg viewBox="-400 -400 800 800" fill="none">
      <g class="glci-chapter" stroke="currentColor">
        <circle r="360" stroke-width="1"/>
        <circle r="353" stroke-dasharray="1 5" stroke-width="7"/>
        <circle r="348" pathLength="100" stroke-dasharray=".13 1.87" stroke-width="20"/>
        <circle r="335" stroke-width="2"/>
        <circle r="302" stroke-width="1"/>
      </g>
      <g class="glci-poles">
        ${Array.from({length: 10}, (_,i) => `<g transform="rotate(${i * 36})">
          <path d="M-88 -314 Q0 -341 88 -314" stroke="currentColor" stroke-width="2"/>
          <path fill="currentColor" d="M0 -347L10 -324L0 -307L-10 -324ZM-4 -362L0 -367L4 -362L0 -357Z"/>
          <path fill="var(--glci-ink)" d="M0 -334L5 -324L0 -316L-5 -324Z"/>
          <path d="M-61 -367L-32 -371M32 -371L61 -367" stroke="currentColor" stroke-width="4"/>
        </g>`).join("")}
      </g>
    </svg>
    ${countermark("party")}${countermark("hostile")}
  </div>`;
}

function introMarkup(state, ctx) {
  const { t, f } = ctx.i18n;
  const skin = INTRO_LINES[state.skin] ? state.skin : "etched";
  const k = (line) => `GLCI.intro.${skin}.${line}`;
  const intro = state.intro;
  const side = (name, list) => {
    return `<div class="glci-roster-side" data-side="${name}">
      ${list.map((p) => `<div class="glci-roster-item" data-side="${esc(p.side ?? (name === "party" ? "party" : "hostile"))}"${p.boss ? ` data-boss="${esc(p.boss.tier)}"` : ""}>
        ${p.img ? `<img src="${esc(p.img)}" alt="" draggable="false">` : `<i aria-hidden="true">${esc(Array.from(p.name)[0])}</i>`}
        <div class="glci-ident">${bossMark(p.boss, t, f)}<span class="glci-roster-name">${esc(p.name)}</span>
        ${p.count > 1 ? `<span class="glci-roster-count">×${p.count}</span>` : ""}</div>
      </div>`).join("")}
    </div>`;
  };
  const sev = intro.threat?.severity;
  const steps = SEVERITIES.indexOf(sev);
  return `<div class="glci-intro">
    <div class="glci-duel" aria-hidden="true">
      <div class="glci-lens" data-side="party"><canvas width="1" height="1"></canvas></div>
      <div class="glci-lens" data-side="hostile"><canvas width="1" height="1"></canvas></div>
    </div>
    <div class="glci-roster">${side("party", intro.party)}${side("hostiles", intro.hostiles)}</div>
    <div class="glci-crossing">${countermark("party")}${countermark("hostile")}</div>
    <div class="glci-intro-head"${intro.title?.length > 42 ? ' data-long="1"' : ""}>
      <span class="glci-intro-eyebrow">${esc(t(k("eyebrow")))}</span>
      <h1 class="glci-intro-title">${esc(intro.title || t("GLCI.intro.untitled"))}</h1>
      ${sev ? `<div class="glci-threat" data-severity="${esc(sev)}">
        <div aria-hidden="true">${SEVERITIES.map((_, i) => `<i class="${i <= steps ? "is-lit" : ""}"></i>`).join("")}</div>
        <span>${esc(t(k("threat")))}</span> <b>${esc(t(`GLCI.threat.${sev}`))}</b>
        ${intro.threat.budget ? `<span class="glci-threat-xp">${esc(f("GLCI.threat.xp", { xp: intro.threat.xp, budget: intro.threat.budget }))}</span>` : ""}
      </div>` : ""}
    </div>
    ${INTRO_LINES[skin].includes("motto") ? `<div class="glci-intro-motto">${esc(t(k("motto")))}</div>` : ""}
  </div>`;
}

/* ── the contract ───────────────────────────────────────────────────────── */

/**
 * Build everything for one state.
 * @param {object} ctx { layers, state, i18n, viewer, mayAct }
 * @returns {{ intro, table, sort, gm, cards: Map<slotId, Element>, minis: Map<slotId, Element>, volleys: Map<group, Element> }}
 */
function build(ctx) {
  const { layers, state } = ctx;
  const { t } = ctx.i18n;
  for (const k of ["back", "front", "gm"]) layers[k].replaceChildren();
  const late = !!state.late;
  const close = layers.front.parentElement.querySelector(".glci-close");
  close?.setAttribute("aria-label", t("GLCI.close"));
  const pcs = state.slots.filter((s) => s.kind === "pc");   // a late sequence holds only its reinforcements
  const groups = npcGroups(state.slots);
  const byId = new Map(state.slots.map((s) => [s.id, s]));

  if (!late) layers.front.insertAdjacentHTML("beforeend", introMarkup(state, ctx));
  const title = late ? t("GLCI.late.title") : state.intro?.title || t("GLCI.intro.untitled");
  layers.back.insertAdjacentHTML("beforeend", `
    <div class="glci-table" style="--glci-count:${Math.max(pcs.length,1)}">
      <header class="glci-table-title"><span>${esc(title)}</span><b>${esc(t("GLCI.card.total"))}</b><output></output></header>
      <div class="glci-party">${pcs.map((s,i) => pcCard(s,i,ctx)).join("")}</div>
      <div class="glci-hostiles">${groups.map((g,i) => volleyCard(g,pcs.length+i,ctx)).join("")}</div>
    </div>${orderArt()}<div class="glci-sort"></div>`);
  layers.front.insertAdjacentHTML("beforeend", `<div class="glci-console">
    ${pcs.map((s,i)=>commands(s,i,ctx)).join("")}
    ${groups.map((g,i)=>commands(byId.get(g.slotIds[0]),pcs.length+i,ctx,g)).join("")}
  </div>`);
  const entries = [...layers.back.querySelectorAll(".glci-card,.glci-volley")].map((panel,i) => ({
    panel, pick: panel.querySelector(".glci-pick"),
    dice: panel.querySelector(".glci-card-die,.glci-volley-dice"),
    rose: dieRose(panel.querySelector(".glci-rose"), true),
    controls: layers.front.querySelector(`[data-index="${i}"]`),
  }));
  let selected = -1;
  function select(index) {
    const next = entries[index];
    if (index === selected || !next?.controls || next.panel.dataset.state !== "waiting") return;
    const old = entries[selected];
    if (old) {
      old.pick.setAttribute("aria-pressed","false");
      old.controls.hidden = true;
      old.controls.querySelectorAll("details").forEach(d => { d.open = false; });
    }
    selected = index;
    next.pick.setAttribute("aria-pressed","true");
    next.controls.hidden = false;
  }
  select(entries.findIndex(e=>e.controls));
  if (ctx.viewer?.role === "gm") {
    layers.gm.innerHTML = ["skip", "rest", "cancel"].map((a) => {
      const key = a === "rest" ? "GLCI.gm.rollRemaining" : `GLCI.gm.${a}`;
      return `<button type="button" class="glci-gm-btn" data-gm="${a}">${esc(t(key))}</button>`;
    }).join("");
  }
  const q = (el, s) => [...el.querySelectorAll(s)];
  // Compose each band exclusively from the public, masked roster.
  const lenses = q(layers.front, ".glci-lens").map((host, i) => {
    const cast = layers.front.querySelectorAll(".glci-roster-side")[i];
    return castBand(host, [...cast.children].map(cell => cell.querySelector("img")), !i, ctx.focus);
  });
  return {
    lenses, select, entries, get selected() { return selected; },
    progress: layers.back.querySelector(".glci-table-title output"),
    party: layers.back.querySelector(".glci-party"),
    hostiles: layers.back.querySelector(".glci-hostiles"),
    console: layers.front.querySelector(".glci-console"),
    intro: layers.front.querySelector(".glci-intro"),
    table: layers.back.querySelector(".glci-table"),
    sort: layers.back.querySelector(".glci-sort"),
    gm: layers.gm,
    cards: new Map(q(layers.back, ".glci-card").map((el) => [el.dataset.slot, el])),
    minis: new Map(q(layers.back, ".glci-mini-die").map((el) => [el.dataset.slot, el])),
    volleys: new Map(q(layers.back, ".glci-volley").map((el) => [el.dataset.group, el])),
  };
}

/**
 * Bring an already built skeleton up to a new state without rebuilding it:
 * the pressed chip, the lock, the toggled modifiers, who may act.
 */
function sync(refs, ctx) {
  const { t } = ctx.i18n;
  const gm = ctx.viewer?.role === "gm";
  for (const { panel, controls } of refs.entries) {
    const slot = ctx.state.slots.find(s => panel.dataset.slot ? s.id === panel.dataset.slot : s.group === panel.dataset.group);
    if (!slot) continue;
    const pc = slot.kind === "pc";
    const label = pc ? choice(slot,t) : statLabel(slot,slot.statistic,t);
    const stat = panel.querySelector(".glci-card-stat");
    if (stat && stat.textContent !== label) stat.textContent = label;
    if (!controls) continue;
    const locked = slot.locked && !gm;
    const more = controls.querySelector(".glci-more");
    more.dataset.locked = locked ? "1" : "0";
    if (locked) more.open = false;
    const value = controls.querySelector(".glci-stat-choice");
    if (value.textContent !== label) value.textContent = label;
    for (const c of controls.querySelectorAll("[data-stat]")) {
      c.setAttribute("aria-pressed",String(c.dataset.stat === slot.statistic));
      c.disabled = locked;
    }
    const mods = controls.querySelector(".glci-mods");
    if (mods) {
      const markup = modifierButtons(slot);
      if (mods.dataset.signature !== markup) {
        const focus = mods.ownerDocument.activeElement;
        const slug = mods.contains(focus) ? focus.dataset.mod : null;
        mods.innerHTML = markup;
        mods.dataset.signature = markup;
        mods.parentElement.hidden = !slot.mods.length;
        if (!slot.mods.length) mods.parentElement.open = false;
        if (slug) [...mods.children].find(b=>b.dataset.mod === slug)?.focus({preventScroll:true});
      }
    }
    const lock = controls.querySelector(".glci-lock");
    if (lock) { lock.setAttribute("aria-pressed",String(!!slot.locked)); lock.title = t(slot.locked ? "GLCI.gm.unlock" : "GLCI.gm.lock"); }
  }
}

/** One sort tile. The director positions it; `.glci-rank-total` is filled at the hold beat. */
function rank(slot, n) {
  return `<div class="glci-rank" data-slot="${esc(slot.id)}" data-kind="${slot.kind}" data-side="${esc(slot.side ?? (slot.kind === "pc" ? "party" : "hostile"))}"${slot.boss ? ` data-boss="${esc(slot.boss.tier)}"` : ""}>
    <span class="glci-rank-n">${pad2(n + 1)}</span>
    <span class="glci-rank-art">${slot.img ? `<img src="${esc(slot.img)}" alt="" draggable="false">` : ""}</span>
    <span class="glci-rank-name">${esc(slot.name)}</span>
    <b class="glci-rank-total">—</b>
  </div>`;
}

export default { createRoot, build, sync, rank, NPC_STATS, I18N_DYNAMIC };
