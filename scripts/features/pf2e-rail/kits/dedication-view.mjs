/**
 * PF2e HUD — dedication tabs, the markup. Pure strings.
 *
 * A dedication's tab is a 26px rail tab stacked on the class kit's gauge at
 * the vitals' left edge (the gauge is the class's; the tab sits on it, never
 * in it), in the dedication's own tone, with a drawer of its presses
 * (kits/dedication.mjs). Built from the rail's parts only: a press, a slab,
 * pips, a numeral, the 115° cut, tone hairlines (RULES 10). Nothing moves at
 * rest. Every part says its rule on hover through Foundry's tooltip
 * (`title`, which the host turns into `data-tooltip-text`, in `gph-ktip`).
 *
 * Every handle is `data-ded="<dedication>.<verb>[:<arg>]"`
 * (kits/dedication.mjs DED_VERBS, answered by kits/dedication-act.mjs).
 *
 * The thralls: the tab says how many stand (a pip each, its minute draining
 * in it) and the minute of the one that leaves first, in rounds. Its press
 * opens the drawer: the thralls as rows (one chosen, for Command and Muscle
 * Barrier) and the four presses, Raise (the dedication's own action, once
 * per turn), Create Thrall (two) and Muscle Barrier, then Command a Thrall's
 * seven verbs (Strike and Escape rolled from the caster, the Strike's damage
 * in the type the player picks).
 *
 * `o.stage` is the host's (the press in flight): `place` waits for a square
 * on the canvas (Shift for a Small thrall), `bthrall` / `btarget` for
 * Muscle Barrier's thrall and then its willing creature (the caster is one
 * press), `raise` / `barrier` the hero beat PF2e's answer plays (the
 * tab lifts a card, at the rail's own type, and folds it back in), with
 * `o.ids` the pips it is about and `o.ago` how many ms it has been playing,
 * so a redraw mid-beat carries it on (kits/thrall-beat.mjs).
 */
import { escapeHTML as esc } from "../../../core/util.mjs";
import { costGlyph } from "../icons.mjs";
import { BARRIER_REACH, barrierPick } from "./thralls.mjs";

const attr = (s) => esc(String(s ?? ""));
const TIP = ' data-tooltip-class="gph-ktip"';
const lines = (...l) => l.flat().filter((x) => x != null && String(x).trim()).join("\n");
const costKey = (c) => `GLRAIL.cost.${String(c).includes("-") ? "range" : c}`;
const glyph = (c, t) => (c != null ? costGlyph(c, t(costKey(c), { cost: c })) : "");
const costWord = (c, t) => (c != null ? t(costKey(c), { cost: c }) : "");
const I = (d) => `<svg class="gph-ic" viewBox="0 0 16 16" aria-hidden="true" focusable="false">${d}</svg>`;

export const DICON = Object.freeze({
  /* a thrall: a figure rising through the floor line, on the cut */
  thrall: I('<path d="M8 2.2a2 2 0 1 1 0 4 2 2 0 0 1 0-4z"/><path d="M4.6 13.8 6 7.6h4l1.4 6.2"/><path d="M2 13.8h12"/><path d="M5.2 10.2 3.4 8.4M10.8 10.2l1.8-1.8"/>'),
  raise: I('<path d="M8 13.5V3.5M4 7.5l4-4 4 4"/><path d="M2.5 13.5h11"/>'),
  command: I('<path d="M3 8h8.5M8.5 4.5 12 8l-3.5 3.5"/><circle cx="3" cy="8" r="1.4" class="f"/>'),
  barrier: I('<path d="M8 1.8 13.2 4v4c0 3-2.3 5.2-5.2 6.2C5.1 13.2 2.8 11 2.8 8V4z"/><path d="M5.4 8.4 7.2 10l3.4-3.8"/>'),
  x: I('<path d="M4 4l8 8M12 4l-8 8"/>'),
  self: I('<circle cx="8" cy="5" r="2.6"/><path d="M3 14c.6-3 2.6-4.6 5-4.6s4.4 1.6 5 4.6"/>'),
});

/* a pip: one thrall, its minute draining in it (`--gph-tfrac`); hollow, a
   place no thrall stands. Rising and leaving pips carry their beat. */
const PIP = (x, o = {}) => {
  if (!x) return '<i class="gph-tpip is-hollow" aria-hidden="true"></i>';
  const cls = [o.rising?.has(x.id) ? "is-rising" : "", o.gone ? `is-gone is-${o.gone}` : "", o.sel === x.id ? "is-sel" : ""].filter(Boolean).join(" ");
  return `<i class="gph-tpip${cls ? ` ${cls}` : ""}" data-thrall="${attr(x.id)}" style="--gph-tfrac:${x.frac != null ? x.frac.toFixed(3) : 1}${o.ago != null ? `;--gph-tago:-${Math.round(o.ago)}ms` : ""}" aria-hidden="true"><i></i></i>`;
};

/** The pips the tab draws: every standing thrall, then hollow places up to
 *  two (Create Thrall's pair), then the thralls leaving this beat. */
const PIPS = (m, o) => {
  const live = m.thralls ?? [];
  const rising = new Set(o.stage === "raise" ? o.ids ?? [] : []);
  const gone = (o.gone ?? []).map((g) => PIP({ id: g.id, frac: g.frac ?? 0 }, { gone: g.how, ago: o.ago }));
  const hollow = Math.max(0, 2 - live.length - gone.length);
  return `${live.map((x) => PIP(x, { rising, ago: rising.has(x.id) ? o.ago : null, sel: o.sel })).join("")}${gone.join("")}${Array.from({ length: hollow }, () => PIP(null)).join("")}`;
};

/* ── the words a hover says ───────────────────────────────────── */

const signed = (n) => `${n < 0 ? "−" : "+"}${Math.abs(n)}`;
/** The thrall trait's fixed numbers, and the Strike the caster rolls for it. */
export const factsLine = (m, t) => [
  t("GLRAIL.ded.thralls.facts", { level: signed(m.trait.level).replace("+", ""), hp: m.trait.hp, speed: m.trait.speed }),
  m.strike ? t("GLRAIL.ded.thralls.strikeFacts", { mod: signed(m.strike.attack), dice: m.strike.dice }) : null,
].filter(Boolean).join(" · ");

export const THRALL_TIPS = {
  tab: (m, t) => lines(
    t("GLRAIL.ded.thralls.name"),
    m.thralls.length ? t(m.thralls.length === 1 ? "GLRAIL.ded.thralls.standing1" : "GLRAIL.ded.thralls.standingN", { n: m.thralls.length }) : t("GLRAIL.ded.thralls.none"),
    m.soonest != null ? t("GLRAIL.ded.thralls.soonest", { n: m.soonest }) : null,
    factsLine(m, t),
    t("GLRAIL.ded.thralls.traitRule"),
    t("GLRAIL.ded.thralls.pressOpen"),
  ),
  raise: (m, t) => lines(
    `${t("GLRAIL.ded.thralls.raise")} · ${costWord(m.raise.cost, t)} · ${t("GLRAIL.ded.thralls.oncePerTurn")}${m.raise.spent ? ` · ${t("GLRAIL.ded.thralls.spentTag")}` : ""}`,
    t("GLRAIL.ded.thralls.raiseRule", { range: m.range }),
    t(m.raise.spent ? "GLRAIL.ded.thralls.raiseSpent" : "GLRAIL.ded.thralls.pressPlace", { n: 1, range: m.range }),
  ),
  create: (m, t) => lines(
    `${t("GLRAIL.ded.thralls.create")} · ${costWord(m.create.cost, t)} · ${t("GLRAIL.ded.thralls.cantrip")}`,
    t("GLRAIL.ded.thralls.createRule", { range: m.range }),
    t("GLRAIL.ded.thralls.pressPlace", { n: 2, range: m.range }),
  ),
  command: (m, t) => lines(
    `${t("GLRAIL.ded.thralls.command")} · ${costWord(m.command.cost, t)}`,
    t("GLRAIL.ded.thralls.commandRule"),
    m.thralls.length ? t("GLRAIL.ded.thralls.pressCommand") : t("GLRAIL.ded.thralls.needThrall"),
  ),
  verb: (m, v, t) => lines(
    `${t("GLRAIL.ded.thralls.command")}: ${t(`GLRAIL.ded.thralls.verb.${v}`)} · ${costWord(m.command.cost, t)}`,
    t(`GLRAIL.ded.thralls.verbRule.${v}`, { mod: m.strike ? signed(m.strike.mod) : "", dice: m.strike?.dice ?? 1 }),
    m.thralls.length ? null : t("GLRAIL.ded.thralls.needThrall"),
  ),
  damage: (m, crit, t) => lines(
    t(crit ? "GLRAIL.ded.thralls.critical" : "GLRAIL.ded.thralls.damage"),
    t("GLRAIL.ded.thralls.damageRule", { dice: m.strike.dice, type: t(`GLRAIL.ded.thralls.dtype.${m.strike.dtype}`) }),
  ),
  barrier: (m, t) => lines(
    `${t("GLRAIL.ded.thralls.barrier")} · ${costWord(m.barrier.cost, t)} · ${t("GLRAIL.ded.thralls.focusCost", { n: m.barrier.focus[0], max: m.barrier.focus[1] })}`,
    t("GLRAIL.ded.thralls.barrierRule", { temp: m.barrier.temp, rank: m.barrier.rank, reach: BARRIER_REACH }),
    !m.thralls.length ? t("GLRAIL.ded.thralls.needThrall") : m.barrier.focus[0] < 1 ? t("GLRAIL.ded.thralls.needFocus") : t("GLRAIL.ded.thralls.pressBarrier", { temp: m.barrier.temp, reach: BARRIER_REACH, range: m.range }),
  ),
  row: (m, x, i, t) => lines(
    t("GLRAIL.ded.thralls.rowName", { n: i + 1 }),
    t(`GLRAIL.ded.thralls.size.${x.size}`),
    x.rounds != null ? t("GLRAIL.ded.thralls.rowLeft", { n: x.rounds }) : null,
    t(x.via === "spell" ? "GLRAIL.ded.thralls.viaSpell" : "GLRAIL.ded.thralls.viaDed"),
    t("GLRAIL.ded.thralls.pressPick"),
  ),
};

/* ── the tab ──────────────────────────────────────────────────────── */

/** What the tab asks for while a press waits on the canvas. */
const ASKS = {
  place: (m, t, o) => ({ word: t("GLRAIL.ded.thralls.place", { n: o.left ?? 1 }), hint: t("GLRAIL.ded.thralls.placeSize"), tip: t("GLRAIL.ded.thralls.placeTip", { range: m.range }) }),
  bthrall: (m, t) => ({ word: t("GLRAIL.ded.thralls.pickThrall"), hint: null, tip: t("GLRAIL.ded.thralls.pickThrallTip", { range: m.range }) }),
  btarget: (m, t) => ({ word: t("GLRAIL.ded.thralls.pickTarget", { reach: BARRIER_REACH }), hint: null, tip: t("GLRAIL.ded.thralls.pickTargetTip", { reach: BARRIER_REACH }) }),
};

const THRALL_TAB = (m, t, o = {}) => {
  const ask = ASKS[o.stage]?.(m, t, o) ?? null;
  const word = ask ? ask.word : t("GLRAIL.ded.thralls.name");
  return `
  <button type="button" class="gph-dp is-open" data-ded="${ask ? "thralls.cancel" : "thralls.open"}" title="${attr(ask ? ask.tip : THRALL_TIPS.tab(m, t))}"${TIP} aria-label="${attr(ask ? ask.word : t("GLRAIL.ded.thralls.name"))}">
    ${DICON.thrall}<b>${esc(word)}</b>${ask?.hint ? `<em class="gph-dhint">${esc(ask.hint)}</em>` : ""}${ask ? `<span class="gph-dx">${DICON.x}</span>` : `<span class="gph-tpips" role="img" aria-label="${attr(t("GLRAIL.ded.thralls.standingN", { n: m.thralls.length }))}">${PIPS(m, o)}</span>`}
  </button>
  ${o.stage === "btarget" ? `<button type="button" class="gph-dp is-self" data-ded="thralls.self" title="${attr(t("GLRAIL.ded.thralls.selfTip"))}"${TIP}>${DICON.self}<b>${esc(o.casterName ?? t("GLRAIL.ded.thralls.selfName"))}</b></button>` : ""}
  ${!ask && m.soonest != null ? `<span class="gph-tmin" title="${attr(t("GLRAIL.ded.thralls.soonest", { n: m.soonest }))}"${TIP}><b>${m.soonest}</b><em>${esc(t("GLRAIL.ded.thralls.rd"))}</em></span>` : ""}
  ${!ask && m.raise ? `<button type="button" class="gph-dp is-raise${m.raise.spent ? " is-spent" : ""}" data-ded="thralls.raise" data-cost="${attr(m.raise.cost)}"${m.raise.spent ? ' aria-disabled="true"' : ""} title="${attr(THRALL_TIPS.raise(m, t))}"${TIP} aria-label="${attr(t("GLRAIL.ded.thralls.raise"))}">${DICON.raise}<span class="gph-kc">${glyph(m.raise.cost, t)}</span></button>` : ""}`;
};

/* The card the tab lifts on PF2e's answer to this rail's own press: the
   tab's width, standing on it, at the rail's type (RULES 12: the instrument
   moves, never a poster). Never pressed. */
export const THRALL_CARD = (m, t, o = {}) => {
  if (o.stage === "raise") {
    const n = (o.ids ?? []).length || 1;
    return `<div class="gph-tcard is-raise" aria-hidden="true"${o.ago != null ? ` style="--gph-tago:-${Math.round(o.ago)}ms"` : ""}><i class="gph-tc-edge"></i>
    <span class="gph-tc-head">${DICON.thrall}<b>${esc(t(n === 1 ? "GLRAIL.ded.thralls.raised1" : "GLRAIL.ded.thralls.raisedN", { n }))}</b><em>${esc(t("GLRAIL.ded.thralls.minuteRounds"))}</em></span>
    <span class="gph-tc-rows">${esc(factsLine(m, t))}</span><i class="gph-tc-sheen"></i></div>`;
  }
  if (o.stage === "barrier") {
    return `<div class="gph-tcard is-barrier" aria-hidden="true"${o.ago != null ? ` style="--gph-tago:-${Math.round(o.ago)}ms"` : ""}><i class="gph-tc-edge"></i>
    <span class="gph-tc-head">${DICON.barrier}<b>${esc(t("GLRAIL.ded.thralls.barrier"))}</b><em>${esc(o.who ?? "")}</em></span>
    <span class="gph-tc-rows"><span class="gph-tc-temp"><b>+${esc(o.temp ?? m.barrier?.temp ?? "")}</b><em>${esc(t("GLRAIL.ded.thralls.tempHp"))}</em></span><span>${esc(t("GLRAIL.ded.thralls.athletics"))}</span></span><i class="gph-tc-sheen"></i></div>`;
  }
  return "";
};

const TAB = { thralls: THRALL_TAB };
const CARD = { thralls: THRALL_CARD };

/** The dedication tabs, stacked on the kit's gauge. `stages` is the host's
 *  { [id]: { stage, ids, ago, gone, sel, left, who, temp, casterName } }. */
export const DEDTABS = (deds, t, stages = {}) => (deds?.length ? `
<div class="gph-deds" role="group" aria-label="${attr(t("GLRAIL.ded.label"))}">${deds.map((d) => {
  const o = stages[d.id] ?? {};
  return TAB[d.id] ? `<div class="gph-ded" data-ded-tab="${attr(d.id)}" data-tone="${attr(d.tone)}"${o.stage ? ` data-stage="${attr(o.stage)}"` : ""}>${TAB[d.id](d, t, o)}${CARD[d.id]?.(d, t, o) ?? ""}</div>` : "";
}).join("")}</div>` : "");

/* ── the drawer ─────────────────────────────────────────────────── */

const ACT = (verb, icon, name, sub, { cost = null, title = "", disabled = false, spent = false, t } = {}) =>
  `<button type="button" class="gph-dact${spent ? " is-spent" : ""}" data-ded="${attr(verb)}"${cost != null ? ` data-cost="${attr(cost)}"` : ""}${disabled ? ' aria-disabled="true"' : ""} title="${attr(title)}"${TIP}>
    <span class="gph-dact-i">${icon}</span><b>${esc(name)}</b><em>${esc(sub)}</em>${cost != null ? `<span class="gph-kc">${glyph(cost, t)}</span>` : ""}</button>`;

/** Command a Thrall: the seven verbs (Strike with the caster's attack at the
 *  turn's MAP step), and the Strike's damage in the type the player picks. */
const COMMAND = (m, t) => {
  const none = !m.thralls.length;
  const verb = (v) => `<button type="button" class="gph-tverb${v === "strike" || v === "escape" ? " is-roll" : ""}" data-ded="thralls.command:${attr(v)}" data-cost="${attr(m.command.cost)}"${none || ((v === "strike" || v === "escape") && !m.strike) ? ' aria-disabled="true"' : ""} title="${attr(THRALL_TIPS.verb(m, v, t))}"${TIP}><b>${esc(t(`GLRAIL.ded.thralls.verb.${v}`))}</b>${(v === "strike" || v === "escape") && m.strike ? `<em>${esc(signed(m.strike.mod))}</em>` : ""}</button>`;
  const s = m.strike;
  return `
  <section class="gph-tcmd" aria-label="${attr(t("GLRAIL.ded.thralls.command"))}">
    <header title="${attr(THRALL_TIPS.command(m, t))}"${TIP}>${DICON.command}<b>${esc(t("GLRAIL.ded.thralls.command"))}</b><span class="gph-kc">${glyph(m.command.cost, t)}</span><em>${esc(s ? t("GLRAIL.ded.thralls.mapStep", { mod: signed(s.mod), step: s.step + 1 }) : "")}</em></header>
    <div class="gph-tverbs">${m.command.verbs.map(verb).join("")}</div>
    ${s ? `<div class="gph-tdmg" role="group" aria-label="${attr(t("GLRAIL.ded.thralls.damage"))}">
      <div class="gph-ttypes">${s.types.map((ty) => `<button type="button" class="gph-ttype" data-ded="thralls.dtype:${attr(ty)}" aria-pressed="${ty === s.dtype}">${esc(t(`GLRAIL.ded.thralls.dtype.${ty}`))}</button>`).join("")}</div>
      <button type="button" class="gph-tdroll" data-ded="thralls.damage" title="${attr(THRALL_TIPS.damage(m, false, t))}"${TIP}><b>${esc(t("GLRAIL.ded.thralls.damage"))}</b><em>${esc(`${s.dice}d6`)}</em></button>
      <button type="button" class="gph-tdroll" data-ded="thralls.damage:crit" title="${attr(THRALL_TIPS.damage(m, true, t))}"${TIP}><b>${esc(t("GLRAIL.ded.thralls.critical"))}</b><em>${esc(t("GLRAIL.ded.thralls.critDice", { dice: s.dice }))}</em></button>
    </div>` : ""}
  </section>`;
};

const THRALLS = (m, t, o = {}) => {
  const sel = barrierPick(m, o.sel);
  return `
<div class="gph-kpanel is-thralls" data-tone="${attr(m.tone)}">
  <p class="gph-klead">${esc(t("GLRAIL.ded.thralls.lead", { range: m.range }))} <span class="gph-tstats">${esc(factsLine(m, t))}</span></p>
  <ul class="gph-trows" role="listbox" aria-label="${attr(t("GLRAIL.ded.thralls.name"))}">${m.thralls.length ? m.thralls.map((x, i) => `
    <li style="--i:${i}"><button type="button" class="gph-trow${x.id === sel ? " is-sel" : ""}" role="option" aria-selected="${x.id === sel}" data-ded="thralls.pick:${attr(x.id)}" title="${attr(THRALL_TIPS.row(m, x, i, t))}"${TIP}>
      ${PIP(x)}<b>${esc(t("GLRAIL.ded.thralls.rowName", { n: i + 1 }))}</b><em>${esc(t(`GLRAIL.ded.thralls.size.${x.size}`))} · ${esc(t(x.via === "spell" ? "GLRAIL.ded.thralls.viaSpellShort" : "GLRAIL.ded.thralls.viaDedShort"))}</em><span class="gph-trow-n">${x.rounds != null ? `<b>${x.rounds}</b><i>${esc(t("GLRAIL.ded.thralls.rd"))}</i>` : ""}</span></button></li>`).join("")
    : `<li class="gph-dnone">${esc(t("GLRAIL.ded.thralls.none"))}</li>`}</ul>
  <div class="gph-dacts">
    ${m.raise ? ACT("thralls.raise", DICON.raise, t("GLRAIL.ded.thralls.raise"), t(m.raise.spent ? "GLRAIL.ded.thralls.spentTag" : "GLRAIL.ded.thralls.raiseSub"), { cost: m.raise.cost, title: THRALL_TIPS.raise(m, t), disabled: m.raise.spent, spent: m.raise.spent, t }) : ""}
    ${m.create ? ACT("thralls.create", DICON.thrall, t("GLRAIL.ded.thralls.create"), t("GLRAIL.ded.thralls.createSub"), { cost: m.create.cost, title: THRALL_TIPS.create(m, t), t }) : ""}
    ${m.barrier ? ACT("thralls.barrier", DICON.barrier, t("GLRAIL.ded.thralls.barrier"), t("GLRAIL.ded.thralls.barrierSub", { temp: m.barrier.temp, n: m.barrier.focus[0], max: m.barrier.focus[1] }), { cost: m.barrier.cost, title: THRALL_TIPS.barrier(m, t), disabled: !m.thralls.length || m.barrier.focus[0] < 1, t }) : ""}
  </div>
  ${COMMAND(m, t)}
</div>`;
};

const PANEL = { thralls: THRALLS };

/** A dedication's drawer, or null. */
export function DEDPANEL(d, t, o = {}) {
  if (!d || !PANEL[d.id]) return null;
  if (d.id === "thralls") return { title: t("GLRAIL.ded.thralls.name"), note: esc(t("GLRAIL.ded.thralls.note", { n: d.thralls.length })), body: THRALLS(d, t, o), close: t("GLRAIL.close") };
  return null;
}
