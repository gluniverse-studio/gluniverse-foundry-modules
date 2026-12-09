/**
 * PF2e HUD — class kits, the markup: the gauge, the panels, the seat glyph.
 *
 * The gauge is a tab on the vitals plate's top edge, as the turn bar is a
 * tab on the strikes: the one state of the character's class that is read
 * every turn, set at the height of a press, never taller than 30px. It is
 * an object rising from the rail (ADR 0013), never a plate of its own, so
 * nothing on the rail moves when a character has one.
 *
 * Each kit is drawn in the shape of what it holds, in its own signal tone
 * (`data-tone`, one of the Ink and Signal hues; a character may wear
 * another): the chamber is a slot with a round in it, Panache a flame that
 * is lit or is not, the spark a diamond on one of three ikons, the quarry a
 * reticle, the stance a sigil and qi its lights. A press that spends actions
 * carries PF2e's own cost glyph, as every press on the rail does.
 *
 * Panels are drawer bodies (view.mjs DRAWER): the ammunition you load, the
 * forms a shifting weapon takes, the trophy case.
 *
 * Every handle is one attribute, `data-kit`, whose value is the verb and its
 * argument (`load:<ammo id>`, `spark:<ikon>`); kits/act.mjs answers it.
 *
 * Pure strings, like view.mjs.
 */
import { escapeHTML as esc } from "../../../core/util.mjs";
import { costGlyph } from "../icons.mjs";
import { RACK, rackAfter, rackBack, rackPage } from "./breech.mjs";
import { HEAD, STAGE, SEAMS, headOf, headPlates, restFrame } from "./shift.mjs";
import { traitWord } from "./text.mjs";
import { heldOf } from "./exploit.mjs";

const I = (d, cls = "gph-ic") => `<svg class="${cls}" viewBox="0 0 16 16" aria-hidden="true" focusable="false">${d}</svg>`;

export const KICON = Object.freeze({
  round: I('<path d="M5 5.5h6v8H5z"/><path d="M5 5.5C5 3.5 6.5 1.8 8 1.8s3 1.7 3 3.7" /><path d="M5 11.5h6"/>'),
  scope: I('<circle cx="8" cy="8" r="5.6"/><path d="M8 1v3.4M8 11.6V15M1 8h3.4M11.6 8H15"/><circle cx="8" cy="8" r="1" class="f"/>'),
  flame: I('<path d="M8 14.5c-2.8 0-4.6-1.9-4.6-4.4 0-2.6 2-4 2.6-6.6 1.2 1 1.6 2.3 1.6 3.4.9-.7 1.6-2.2 1.5-4.4 2.4 1.6 3.9 4.4 3.9 7.4 0 2.6-2 4.6-5 4.6z"/>'),
  spark: I('<path d="M8 1.5 10 6 14.5 8 10 10 8 14.5 6 10 1.5 8 6 6z" class="f"/>'),
  ikon: I('<path d="M8 2 13 8 8 14 3 8z"/>'),
  reticle: I('<circle cx="8" cy="8" r="5.4"/><path d="M8 .9v3M8 12.1v3M.9 8h3M12.1 8h3"/><path d="M6.4 6.4l3.2 3.2M9.6 6.4l-3.2 3.2"/>'),
  trophy: I('<path d="M4.5 2.5h7v3a3.5 3.5 0 0 1-7 0z"/><path d="M4.5 3.5H2.5c0 2 1 3 2.2 3.2M11.5 3.5h2c0 2-1 3-2.2 3.2"/><path d="M8 9v2.6M5.5 13.5h5"/>'),
  fist: I('<path d="M4 7V4.6a1.2 1.2 0 0 1 2.4 0V7M6.4 6.6V3.8a1.2 1.2 0 0 1 2.4 0v2.8M8.8 6.6V4.4a1.2 1.2 0 0 1 2.4 0v3"/><path d="M4 7c-1 .2-1.6 1-1.6 2 0 2.6 2 4.6 4.8 4.6h1.2c2.4 0 3.9-1.8 3.9-4.2V6.8a1.1 1.1 0 0 0-2.2 0"/>'),
  stance: I('<path d="M8 1.8v12.4M3 4.5l10 7M13 4.5l-10 7"/><circle cx="8" cy="8" r="2.4"/>'),
  stun: I('<path d="M10.6 4.4 14.2 8l-3.6 3.6L7 8z" class="f"/><path d="M1.9 12.6 4 3.6M4.8 12.6 6.9 3.6"/>'),
  wheel: I('<circle cx="8" cy="8" r="5.8"/><circle cx="8" cy="8" r="1.8"/><path d="M8 2.2v4M8 9.8v4M2.2 8h4M9.8 8h4"/>'),
  cross: I('<path d="M6.2 2.5h3.6v3.7h3.7v3.6H9.8v3.7H6.2V9.8H2.5V6.2h3.7z"/>'),
  eject: I('<path d="M3 10.5h10M8 2.5l5 5.5H3z"/>'),
  deed: I('<path d="M8 1.6 9.6 6.2h4.8l-3.9 2.9 1.5 4.6L8 10.8l-4 2.9 1.5-4.6-3.9-2.9h4.8z"/>'),
  finisher: I('<path d="M2.5 13.5 13.5 2.5"/><path d="M9.5 2.5h4v4"/><path d="M2.5 9.5l4 4"/>'),
  reload: I('<path d="M13 8a5 5 0 1 1-1.5-3.6"/><path d="M11.8 1.9v2.8H9"/>'),
  x: I('<path d="M4 4l8 8M12 4l-8 8"/>'),
  /* the thaumaturge (DRAFT): an eye for Exploit Vulnerability, the mirror
     and the dagger as the implements' marks, the empowerment's spark, the
     intensify's doubled chevron */
  eye: I('<path d="M1.5 8C3.4 4.9 5.6 3.6 8 3.6s4.6 1.3 6.5 4.4c-1.9 3.1-4.1 4.4-6.5 4.4S3.4 11.1 1.5 8z"/><circle cx="8" cy="8" r="1.9" class="f"/>'),
  mirror: I('<ellipse cx="8" cy="6" rx="3.8" ry="4.4"/><path d="M8 10.4v4.1M6.2 14.5h3.6"/><path d="M6.4 4.2l1.9-1" />'),
  dagger: I('<path d="M12.8 3.2 6.6 9.4l-.9-.9 6.2-6.2z" class="f"/><path d="M4.4 8.6l3 3M5.9 10.1l-3.4 3.4"/>'),
  empower: I('<path d="M9.2 1.6 4 9h3.6l-1 5.4L12 7H8.4z"/>'),
  intensify: I('<path d="M3 10.5 8 5.5l5 5"/><path d="M3 13.5 8 8.5l5 5" opacity=".55"/><path d="M8 1.5v2.2"/>'),
});

const costKey = (c) => `GLRAIL.cost.${String(c).includes("-") ? "range" : c}`;
const glyph = (c, t) => (c != null ? costGlyph(c, t(costKey(c), { cost: c })) : "");
const attr = (s) => esc(String(s ?? ""));

/* A press on the gauge. `on` lights it in the kit's tone. */
const press = (verb, inner, { on = false, cls = "", title = "", label = "", cost = null, disabled = false, tip = false, data = "", t } = {}) =>
  `<button type="button" class="gph-kp${cls ? ` ${cls}` : ""}${on ? " on" : ""}" data-kit="${attr(verb)}"${data}${cost != null ? ` data-cost="${attr(cost)}"` : ""}${title ? ` title="${attr(title)}"` : ""}${tip ? TIP : ""}${label ? ` aria-label="${attr(label)}"` : ""}${on ? ' aria-pressed="true"' : ""}${disabled ? ' aria-disabled="true"' : ""}>${inner}${cost != null && t ? `<span class="gph-kc">${glyph(cost, t)}</span>` : ""}</button>`;

/* A hover that tells the whole rule (RULES 12): Foundry's tooltip, as plain
   text in lines (`data-tooltip-text`, which host.mjs tips() writes from the
   title), in the kit's tooltip class so its lines stand (white-space) and
   sit left in a wider box. */
const TIP = ' data-tooltip-class="gph-ktip"';
const lines = (...l) => l.filter((x) => x != null && String(x).trim()).join("\n");
const costWord = (c, t) => (c != null ? t(costKey(c), { cost: c }) : "");
const headOfUse = (name, cost, t, freq = null) => [name, costWord(cost, t), freq ? t("GLRAIL.kit.quarry.tipFreq", { left: freq.left, max: freq.max, per: freq.per }) : ""].filter(Boolean).join(" · ");

const tog = (g, on, sub = "") => `tog:${g}:${on ? 1 : 0}${sub ? `:${sub}` : ""}`;

/* ── the chamber ──────────────────────────────────────────────────
   The slot is the gauge's heart: the round sitting in it, named, or a
   hollow slot that says Empty in the kit's tone (the one word to act on).
   Aim is a lens beside it; the deed a chip; Reload carries its cost. Every
   part says its whole rule on hover (RULES 12), in Foundry's tooltip
   (CHAMBER_TIPS): what it is, its numbers, the item's own rules text
   (kits/read.mjs ruleOf) and what a press does and costs. */
const CHAMBER = (k, t) => {
  const full = !!k.loaded && k.remaining > 0;
  return `
  ${k.aim ? press("aim", LENS(k.aim), { on: k.aim.on, cls: `is-lens is-aim${k.aim.loosed ? " is-loosed" : ""}`, title: CHAMBER_TIPS.aim(k, t), tip: true, label: aimSaid(k.aim, t), cost: k.aim.on ? null : k.aim.cost, t }) : ""}
  <button type="button" class="gph-kslot${full ? " is-full" : " is-empty"}" data-kit="open:ammo" title="${attr(CHAMBER_TIPS.breech(k, t))}"${TIP} aria-label="${attr(full ? t("GLRAIL.kit.chamber.loadedSaid", { ammo: k.loaded.name, n: k.remaining, max: k.capacity }) : t("GLRAIL.kit.chamber.emptySaid"))}">
    <span class="gph-kround" aria-hidden="true">${full && k.loaded.img ? `<img src="${attr(k.loaded.img)}" alt="">` : KICON.round}</span>
    <b>${esc(full ? k.loaded.short : t("GLRAIL.kit.chamber.empty"))}</b>
    ${k.capacity > 1 ? `<em>${k.remaining}/${k.capacity}</em>` : ""}
  </button>
  ${press("open:ammo", KICON.reload, { cls: `is-lens is-reload${full ? "" : " is-due"}`, title: CHAMBER_TIPS.breech(k, t), tip: true, label: t("GLRAIL.kit.chamber.reload"), cost: k.reload, t })}
  ${k.deed ? press(tog(k.deed.id, !k.deed.on), DEED, { on: k.deed.on, cls: "is-lens is-deed", title: CHAMBER_TIPS.deed(k, t), tip: true, label: t(k.deed.on ? "GLRAIL.kit.chamber.deedArmed" : "GLRAIL.kit.chamber.deedIdle", { name: k.deed.label }) }) : ""}`;
};

/* What each part of the chamber says on hover, a line per fact: the part,
   its cost and state; its numbers as "label: value"; the item's rules text;
   what a press does. Plain text (Foundry's `data-tooltip-text`). */
const row = (t, k, v) => t("GLRAIL.kit.chamber.tipRow", { k: t(k), v });
export const CHAMBER_TIPS = {
  aim: (k, t) => {
    const a = k.aim, mark = a.at?.name || t("GLRAIL.kit.chamber.theMark");
    return lines(`${headOfUse(t("GLRAIL.kit.chamber.aim"), a.cost, t)} · ${t(a.on ? (a.loosed ? "GLRAIL.kit.chamber.pkLet" : "GLRAIL.kit.chamber.pkHeld") : "GLRAIL.kit.chamber.pkNone")}`,
      ...(a.on ? [row(t, "GLRAIL.kit.chamber.pkMark", mark), row(t, "GLRAIL.kit.chamber.pkLasts", t("GLRAIL.kit.chamber.pkNextTurn")),
        row(t, "GLRAIL.kit.chamber.pkBreath", t(a.loosed ? "GLRAIL.kit.chamber.pkBreathLet" : "GLRAIL.kit.chamber.pkBreathHeld")),
        a.mark ? row(t, "GLRAIL.kit.chamber.pkFirst", t(a.mark.on ? "GLRAIL.kit.chamber.pkReady" : "GLRAIL.kit.chamber.pkSpent")) : ""] : []),
      a.rule, row(t, "GLRAIL.kit.chamber.pkPress", t(a.on ? "GLRAIL.kit.chamber.pkAimAgain" : "GLRAIL.kit.chamber.pkAimPress", { n: a.cost })));
  },
  breech: (k, t) => {
    const full = !!k.loaded && k.remaining > 0;
    const reserve = k.reserve?.reduce((n, r) => n + (r.qty > 0 ? r.qty : 0), 0) ?? 0;
    return lines(`${headOfUse(k.weapon, k.reload, t)} · ${t(full ? "GLRAIL.kit.chamber.loaded" : "GLRAIL.kit.chamber.empty")}`,
      row(t, "GLRAIL.kit.chamber.inSlot", full ? `${k.loaded.name}${k.capacity > 1 ? ` ${k.remaining}/${k.capacity}` : ""}` : t("GLRAIL.kit.chamber.empty")),
      row(t, "GLRAIL.kit.chamber.pkReserve", t("GLRAIL.kit.chamber.pkRounds", { n: reserve })),
      row(t, "GLRAIL.kit.chamber.reload", t("GLRAIL.kit.chamber.pkActions", { n: k.reload })),
      row(t, "GLRAIL.kit.chamber.pkPress", t("GLRAIL.kit.chamber.pkBreechPress")));
  },
  /* one round in the breech's rack: its name and count, its own rules
     text, and what a press does */
  round: (k, r, t) => lines(`${r.name}${r.on ? ` · ${t("GLRAIL.kit.chamber.loaded")}` : ""}`,
    row(t, "GLRAIL.kit.chamber.pkReserve", t("GLRAIL.kit.chamber.pkRounds", { n: r.qty })),
    r.rule, row(t, "GLRAIL.kit.chamber.pkPress", t("GLRAIL.kit.chamber.loadTitle"))),
  deed: (k, t) => {
    const d = k.deed;
    return lines(`${d.label} · ${t(d.on ? "GLRAIL.kit.chamber.pkArmed" : "GLRAIL.kit.chamber.pkIdle")}`,
      row(t, "GLRAIL.kit.chamber.pkSpentBy", t("GLRAIL.kit.chamber.pkSpentHow")),
      d.from && d.from !== d.label ? row(t, "GLRAIL.kit.chamber.pkFrom", d.from) : "",
      d.rule, row(t, "GLRAIL.kit.chamber.pkPress", t(d.on ? "GLRAIL.kit.chamber.pkDeedOff" : "GLRAIL.kit.chamber.pkDeedOn")));
  },
};

/* Aim's lens: the scope mark; while Aim stands it is held in four corner
   ticks in the tone (the breath held), which the shot lets go (`is-loosed`).
   The mark's face is the card's (MARKCARD), not the lens's. */
const LENS = (aim) => `<span class="gph-kmark">${KICON.scope}</span>${aim.on ? '<i class="gph-kticks" aria-hidden="true"></i>' : ""}`;
const aimSaid = (aim, t) => (!aim.on ? t("GLRAIL.kit.chamber.aim")
  : t(aim.loosed ? "GLRAIL.kit.chamber.aimLoosed" : "GLRAIL.kit.chamber.aiming", { name: aim.at?.name || t("GLRAIL.kit.chamber.theMark") }));
/* One Shot, One Kill: one slab, the first shot, topped on the cut. Armed it
   is struck in the tone; spent or put away it is a hollow outline. */
const DEED = I('<path class="gph-kd-top" d="M5 5.6 11 2.6v4.5L5 9.9z"/><path class="gph-kd-bot" d="M5 9.9l6-2.8V14H5z"/><path class="gph-kd-cut" d="M3.2 10.8 12.8 6.2"/>', "gph-ic gph-kdeed");

/* The reticle: four corners in the tone, and the hairlines through its
   centre. One element each, so the stylesheet moves them as one. */
const RETICLE = (p) => `<i class="${p}-x" aria-hidden="true"></i><i class="${p}-ret" aria-hidden="true"></i>`;
const FACE = (img) => (img ? `<img src="${attr(img)}" alt="">` : KICON.scope);

/* ── Aim's mark card (kits/hold.mjs) ─────────────────────────────
   Hung on the gauge's top edge, as the turn bar hangs off the strikes: a
   strip with AIM and the mark's name as this viewer may say it, and at its
   right end the mark's face in the reticle, cut on the 115° cut. The strip
   is the readout at rest (`on`: the AIM slab in the tone; `loosed`: the
   shot let the breath go, hairline, the corners gone). While a press is in
   flight the card is a scope view (`present`: the face large and soft, the
   corners wide and drifting with the breath), and on PF2e's answer
   (`hold`) the focus pulls, the corners lock with the glint, and the view
   settles back down into the strip. Nothing to press: the lens is the
   press; resting on it says Aim's rule, as the lens does (`tip`). */
export const MARKCARD = (h, t, tip = "") => `
<div class="gph-kmc" data-hold data-stage="${attr(h.stage)}"${tip ? ` title="${attr(tip)}"${TIP}` : ""}>
  <span class="gph-kmc-view" aria-hidden="true"><span class="gph-kmc-face">${FACE(h.img)}</span>${RETICLE("gph-kmc")}</span>
  <span class="gph-kmc-strip"><span class="gph-kmc-tag">${esc(t("GLRAIL.kit.chamber.aimTag"))}</span><b>${esc(h.name || t("GLRAIL.kit.chamber.theMark"))}</b><em>${esc(t("GLRAIL.kit.chamber.aimRefused"))}</em></span>
  <i class="gph-kmc-trace" aria-hidden="true"></i>
</div>`;

/** The card the gauge carries: the press in flight, else the aim held. */
const markOf = (k) => (k.hold ? k.hold : k.aim?.on ? { stage: k.aim.loosed ? "loosed" : "on", name: k.aim.at?.name ?? "", img: k.aim.at?.img ?? null } : null);

/* ── One Shot, One Kill's hero (kits/deed.mjs) ───────────────────
   The kill card: the mark card grown into a scope view for one splash
   length over the gauge. The face the hit landed on in the reticle, the
   tracer's CSS line (the scope's WebGL draws the shot where it can), and a
   side slab on the 115° cut with the deed's glyph and name in the rail's
   type and the hit's whole damage in the rail's numerals, rolled up by the
   stylesheet (`--gph-kdmg`), the deed's own precision dice noted small
   under it (`prec`, kits/deed.mjs deedPrecision). Nothing to press. */
export const KILLCARD = ({ label, name = "", img = null, dmg = null, prec = null }, tone, t) => `
<div class="gph-kherow" data-tone="${attr(tone)}" aria-hidden="true"><div class="gph-kkc" data-hero="kill"${dmg != null ? ` style="--gph-kdmg: ${Math.max(0, Math.round(dmg))}"` : ""}>
  <span class="gph-kkc-view"><span class="gph-kkc-face">${FACE(img)}</span>${RETICLE("gph-kkc")}</span>
  <i class="gph-kkc-trace"></i>
  <span class="gph-kkc-side">
    <span class="gph-kkc-deed">${DEED}<b>${esc(label)}</b></span>
    ${dmg != null ? `<span class="gph-kkc-n"><b></b><em>${esc(t("GLRAIL.kit.chamber.dealt"))}</em></span>${prec ? `<span class="gph-kkc-p">${esc(t("GLRAIL.kit.chamber.precision", { die: prec }))}</span>` : ""}` : ""}
    ${name ? `<span class="gph-kkc-at">${esc(name)}</span>` : ""}
  </span>
</div></div>`;


/* ── Panache ──────────────────────────────────────────────────────
   The flame is the press that says it: lit, it burns in ember behind the
   word; out, it is an outline. A press on it is a correction (the kit
   lights it from a bravado roll itself). While it burns the finishers arm
   and Precise Strike reads; out, they wait. The tone is a slab under the
   press, cut on the 115° line (`gph-kfill`): the whole press while Panache
   is full, a stub under the glyph with a tag while it is brief, so the two
   states read apart at rest. Its moments move these parts (kits/panache.mjs,
   kits/flame.mjs); nothing rises off the gauge. */
const PANACHE = (k, t) => `
  ${press("panache", `<i class="gph-kfill" aria-hidden="true"></i>${KICON.flame}<b>${esc(t("GLRAIL.kit.panache.name"))}</b>${k.on && k.brief ? `<i class="gph-kbrief">${esc(t("GLRAIL.kit.panache.briefTag"))}</i>` : ""}`, { on: k.on, cls: `is-flame${k.on && k.brief ? " is-brief" : ""}`, tip: true, title: panacheTip(k, t), label: t("GLRAIL.kit.panache.name") })}
  ${k.precise ? `<span class="gph-kv${k.on ? " on" : ""}" title="${attr(preciseTip(k, t))}"${TIP}><span>${esc(t("GLRAIL.kit.panache.precise"))}</span><b class="gph-kroll"><span>+${k.precise}</span></b></span>` : ""}
  ${finisherChip(k, t)}`;

/* What hovering the flame says, a line per fact (`gph-ktip`): the state
   and how long it lasts, how it is gained, what it gives while it burns at
   this character's level, and what a press does. The rules are PF2e's
   (Player Core 2): a bravado success gives panache until a finisher spends
   it, a failure until the end of the next turn; Precise Strike is the
   character's own number (`preciseStrike`), in d6 on a finisher. A player
   reads the whole of it from the HUD. */
const halfOf = (k) => (k.finisher?.list ?? []).find((f) => f.half) ?? null;
export const panacheTip = (k, t) => lines(
  t(k.on ? (k.brief ? "GLRAIL.kit.panache.tipBrief" : "GLRAIL.kit.panache.tipLit") : "GLRAIL.kit.panache.tipOut"),
  t(k.on ? (k.brief ? "GLRAIL.kit.panache.brief" : "GLRAIL.kit.panache.lit") : "GLRAIL.kit.panache.out"),
  k.precise ? t(k.on ? "GLRAIL.kit.panache.givesTip" : "GLRAIL.kit.panache.wouldGive", { n: k.precise }) : "",
  t(k.on ? "GLRAIL.kit.panache.pressOut" : "GLRAIL.kit.panache.pressIn"),
);
/** Precise Strike's hover: its number at this level, the rule, a finisher's
 *  dice, the half a miss still deals (Confident Finisher), and whether it
 *  applies now. */
export const preciseTip = (k, t) => {
  const half = halfOf(k);
  return lines(
    t(k.level ? "GLRAIL.kit.panache.preciseHeadLevel" : "GLRAIL.kit.panache.preciseHead", { n: k.precise, level: k.level }),
    t("GLRAIL.kit.panache.preciseTitle", { n: k.precise }),
    half ? t("GLRAIL.kit.panache.halfTip", { name: half.name, dice: `${k.precise}d6` }) : "",
    t(k.on ? "GLRAIL.kit.panache.preciseOn" : "GLRAIL.kit.panache.preciseOff"),
  );
};

/** A finisher's extra damage on a hit: Precise Strike in d6 (Player Core 2). */
export const finisherDice = (k) => (k?.precise ? `+${k.precise}d6` : "");

/* The finishers are named in full, never cut short (the owner: full names on
   the HUD, 1080p and 900p), so the gauge holds only their count, lit while
   one is armed, and opens the list as a rail drawer (`finishers`). Its
   tooltip says what a finisher costs the turn and which one is armed. */
const finisherChip = (k, t) => {
  const list = k.finisher?.list ?? [];
  if (!list.length) return "";
  const armed = list.find((f) => f.armed);
  const dice = finisherDice(k);
  const title = lines(armed ? t("GLRAIL.kit.panache.chipArmed", { name: armed.name }) : t("GLRAIL.kit.panache.finishersTitle", { n: list.length }),
    dice ? t("GLRAIL.kit.panache.finisherHits", { dice }) : "", t("GLRAIL.kit.panache.finisherCost"),
    ...list.map((f) => [headOfUse(f.name, f.cost ?? null, t), f.armed ? t("GLRAIL.kit.panache.armedTag") : "", f.gist ?? ""].filter(Boolean).join(" · ")),
    t(k.on ? "GLRAIL.kit.panache.chipPress" : "GLRAIL.kit.panache.chipWait"));
  return press("open:finishers", `${KICON.finisher}<b>${list.length}</b>`, { on: !!armed, cls: `is-chip is-fincount${k.on ? "" : " is-wait"}`, tip: true, title, label: t("GLRAIL.kit.panache.finishers") });
};

/* ── the ikons ────────────────────────────────────────────────────
   Three marks, the spark a diamond on the one that holds it. A press on
   another ikon is Shift Immanence (once a round; the pip says whether it is
   spent). The ikon with the spark offers its transcendence. Every part says
   what it does on hover, from PF2e's own words (kits/text.mjs): an ikon its
   Usage, Immanence and Transcendence and what a press on it will do, the
   spark tag the spark and Shift Immanence's cost and frequency, the
   transcendence what it does and that it lets the spark loose. The tips are
   Foundry's (`data-tooltip-text`, plain text); `gph-ktip` lays them out
   a line per fact. Each ikon carries the parts its moments light: the
   immanence that fills it (`gph-rkimm`), and the ticks. */
const tipLines = (...xs) => xs.flat().filter((x) => x != null && x !== "").join("\n");
/** An ikon's hover. Its first line is the essence: the ikon, and what it is
 *  doing or what a press on it will do; the rest are its rules (what its
 *  immanence grants, its transcendence) and its usage, last. */
export const ikonTip = (k, x, t, { spent = false, loose = false } = {}) => {
  const cost = costWord(k.shift?.cost ?? 1, t);
  const head = x.on ? t(loose ? "GLRAIL.kit.ikons.tip.looseHere" : "GLRAIL.kit.ikons.tip.holds", { name: x.name })
    : t(loose ? "GLRAIL.kit.ikons.tip.pressFree" : spent ? "GLRAIL.kit.ikons.tip.pressSpent" : "GLRAIL.kit.ikons.tip.press", { name: x.name, cost });
  return tipLines(
    head,
    x.immanence ? t("GLRAIL.kit.ikons.tip.immanence", { traits: x.traits ? ` (${x.traits})` : "", text: x.immanence }) : null,
    x.transcend ? t("GLRAIL.kit.ikons.tip.transcend", { name: x.transcend.name, cost: costWord(x.transcend.cost, t), text: x.transcend.text ?? "" }) : null,
    x.usage ? t("GLRAIL.kit.ikons.tip.usage", { usage: x.usage }) : null,
  );
};
/** The spark tag's hover: where the spark is, Shift Immanence's cost and
 *  whether it is spent, the energized spark's damage, what a press opens. */
export const sparkTip = (k, t, { spent = false, loose = false } = {}) => {
  const lit = k.ikons?.find((x) => x.on);
  const cost = k.shift ? costWord(k.shift.cost, t) : "";
  return tipLines(
    loose ? t("GLRAIL.kit.ikons.tip.sparkLoose") : lit ? t("GLRAIL.kit.ikons.tip.sparkIn", { name: lit.name }) : t("GLRAIL.kit.ikons.none"),
    k.shift ? (k.shift.freq ? t("GLRAIL.kit.ikons.tip.shiftState", { cost, state: t(spent ? "GLRAIL.kit.ikons.tip.stateSpent" : "GLRAIL.kit.ikons.tip.stateReady") }) : t("GLRAIL.kit.ikons.tip.shift", { cost })) : null,
    k.energy ? t("GLRAIL.kit.ikons.tip.energy", { type: k.energy }) : null,
    t("GLRAIL.kit.ikons.tip.list"),
  );
};
/** A transcendence's hover: its name and cost first, then what it needs,
 *  what it does, and what it leaves of the spark. */
export const transcendTip = (x, t, { wait = false } = {}) => tipLines(
  t("GLRAIL.kit.ikons.tip.transcendHead", { name: x.transcend.name, cost: costWord(x.transcend.cost, t) }),
  x.transcend.req ? t("GLRAIL.kit.ikons.tip.req", { req: x.transcend.req }) : null,
  x.transcend.text ?? null,
  t(wait ? "GLRAIL.kit.ikons.tip.transcendWait" : "GLRAIL.kit.ikons.tip.transcendLoose", { name: x.name }),
);
const IKONS = (k, t) => {
  const spent = !!(k.shift?.freq && k.shift.freq.left <= 0);
  const lit = k.ikons.find((x) => x.on);
  return `
  <button type="button" class="gph-ktag" data-kit="open:spark" data-tooltip-class="gph-ktip" title="${attr(sparkTip(k, t, { spent }))}" aria-label="${attr(t("GLRAIL.kit.ikons.open"))}">${KICON.spark}${k.shift?.freq ? `<i class="gph-kfreq${spent ? "" : " on"}"></i>` : ""}</button>
  <span class="gph-ktriad" role="group" aria-label="${attr(t("GLRAIL.kit.ikons.label"))}" data-tooltip-class="gph-ktip">${k.ikons.map((x, i) => press(x.on ? "noop" : `spark:${x.value}`,
    `<i class="gph-rkimm" aria-hidden="true"></i>${x.img ? `<img src="${attr(x.img)}" alt="">` : KICON.ikon}${x.on ? `<i class="gph-kspark">${KICON.spark}</i>` : ""}<i class="gph-kiticks" aria-hidden="true"><i></i><i></i><i></i><i></i></i>`, {
      on: x.on, cls: `is-ikon${!x.on && spent ? " is-spent" : ""}`, label: x.name, title: ikonTip(k, x, t, { spent }),
    }).replace('class="gph-kp', `style="--i:${i}" data-ikon="${attr(x.value)}" class="gph-kp`)).join("")}<i class="gph-rkbead" aria-hidden="true">${KICON.spark}</i><i class="gph-rktrail" aria-hidden="true"></i></span>
  <em class="gph-rkstamp" aria-hidden="true" data-spent="${attr(t("GLRAIL.kit.ikons.refused"))}" data-loose="${attr(t("GLRAIL.kit.ikons.loose"))}"></em>
  ${lit?.transcend ? press(`use:${lit.transcend.id}`, `<span>${esc(lit.transcend.name)}</span>`, { cls: "is-chip is-transcend", title: transcendTip(lit, t), cost: lit.transcend.cost, t }).replace('class="gph-kp', 'data-tooltip-class="gph-ktip" class="gph-kp')
    : `<span class="gph-kname">${esc(lit?.name ?? t("GLRAIL.kit.ikons.none"))}</span>`}`;
};

/* ── the hunt ─────────────────────────────────────────────────────
   The quarry slot is an EYE WINDOW: the quarry's eyes in a narrow band,
   held by four corner brackets in the tone (the reticle, as HUD parts), its
   name, and the QUARRY tag; or the empty window that offers Mark Quarry (on
   the target). The trophy case is one press away.

   Marking happens in this slot and nowhere else (kits/mark.mjs). While a
   mark stands, `k.marking` is the host's: `stage` `present` draws the
   target the press was given (its eyes dim and grey, the brackets open wide,
   a tone hairline), `pin` is PF2e's answer (the brackets snap shut, the tag
   stamps), `deny` says the press needs one target, `refused` lets the
   target go. The face is a background over the reticle glyph, so an image
   that fails to load leaves the reticle, never a broken picture; its crop is
   the face locator's where the host has one (`eyes`, kits/mark.mjs withEyes).

   Every part says its whole rule on hover (RULES 12): what it is, what it
   costs, how often, what a press does. */
const BRACKETS = '<i class="gph-kbr" aria-hidden="true"></i>';
const quarryTip = (k, t, m, q) => {
  if (m?.stage === "deny") return t("GLRAIL.kit.quarry.needTarget");
  const rule = lines(headOfUse(k.mark.name || t("GLRAIL.kit.quarry.markName"), k.mark.cost, t), k.mark.rule);
  if (m) return lines(t("GLRAIL.kit.quarry.marked", { name: m.card?.name ?? "" }), rule);
  if (q) return lines(t("GLRAIL.kit.quarry.marked", { name: q.name }), rule, t("GLRAIL.kit.quarry.pressUnmark"));
  return lines(rule, t("GLRAIL.kit.quarry.mark"));
};
const caseTip = (k, t) => {
  const chosen = k.blade?.choices.find((c) => c.on);
  return lines(t("GLRAIL.kit.quarry.case", { n: k.trophies.length }),
    k.blade ? (chosen ? t("GLRAIL.kit.quarry.tipArsenal", { name: chosen.label }) : t("GLRAIL.kit.quarry.choose")) : "",
    t("GLRAIL.kit.quarry.pressCase"));
};
const QUARRY = (k, t) => {
  const m = k.marking ?? null, q = k.quarry ?? null;
  const shown = m ? m.card ?? null : q ? { name: q.name, img: q.img, eyes: q.eyes } : null;
  const name = m?.stage === "deny" ? t("GLRAIL.kit.quarry.oneTarget") : shown ? shown.name : t("GLRAIL.kit.quarry.none");
  const on = !!q && !m;
  return `
  <button type="button" class="gph-kq${on ? " on" : ""}${m ? " is-marking" : ""}" data-kit="${q && !m ? "unmark" : "mark"}"${m ? ` data-stage="${attr(m.stage)}"` : ""} title="${attr(quarryTip(k, t, m, q))}"${TIP}>
    <span class="gph-kret" aria-hidden="true">${shown?.img ? `<span class="gph-kface" style="background-image:url('${attr(shown.img)}')${shown.eyes?.win ? `;${attr(shown.eyes.win)}` : ""}"></span>` : ""}${KICON.reticle}${BRACKETS}</span>
    <b>${esc(name)}</b>${on || m?.stage === "present" || m?.stage === "pin" ? `<i class="gph-kqtag">${esc(t("GLRAIL.kit.quarry.label"))}</i>` : ""}${!q && !m ? `<span class="gph-kc">${glyph(k.mark.cost, t)}</span>` : ""}
    <i class="gph-kwipe" aria-hidden="true"></i>
  </button>
  ${press("open:trophies", `${KICON.trophy}<b>${k.trophies.length}</b>`, { cls: `is-chip is-case${k.blade && !k.blade.chosen ? " is-due" : ""}`, title: caseTip(k, t), tip: true, label: t("GLRAIL.kit.quarry.case", { n: k.trophies.length }) })}`;
};

/* The hero beat of a mark (kits/mark.mjs HERO): the slot's eye window
   unfolded into a quarry card the gauge's width, standing on it. Drawn while
   a press's mark stands and played only when PF2e answers (`is-mark`,
   drive.mjs, which also measures the window the card unfolds from and folds
   back into). The band holds the eyes twice: lit, and over it an unlit copy
   (grey, in the dark) in a sleeve the light runs along the 115° cut,
   uncovering the lit one; the brackets lock on the eyes, a glint crosses
   the eye line, the name is set in the foot with the slot's own tag. The
   ghost is the CSS afterimage of the fold where the WebGL wisp cannot play
   (`data-gl` absent). Faces are backgrounds, so a failed image leaves the
   ink band and the reticle. Never drawn at rest. */
const QHERO = (k, t) => {
  const c = k.marking?.card;
  if (!c || !["present", "pin"].includes(k.marking.stage)) return "";
  const face = (cls) => (c.img ? `<span class="${cls}" style="background-image:url('${attr(c.img)}')${c.eyes?.band ? `;${attr(c.eyes.band)}` : ""}"></span>` : "");
  return `
<div class="gph-kqhero" data-tone="${attr(k.tone)}" aria-hidden="true">
  <div class="gph-kqcard">
    <div class="gph-kqc-band">
      ${KICON.reticle}${face("gph-kqc-face")}
      <span class="gph-kqc-dark">${face("gph-kqc-face is-dark")}</span>
      <i class="gph-kqc-light"></i>
      <i class="gph-kqc-glint"></i>
      <i class="gph-kbr is-lock"></i>
    </div>
    <div class="gph-kqc-foot"><i class="gph-kqtag">${esc(t("GLRAIL.kit.quarry.label"))}</i><b>${esc(c.name)}</b></div>
  </div>
  ${face("gph-kqc-ghost")}
</div>`;
};

/* ── the thaumaturge (DRAFT; kits/exploit.mjs) ─────────────────────
   Two things on the gauge, nothing else (owner, 2026-12-09): Exploit
   Vulnerability and the implement in hand.

   The EV slot is an EYE WINDOW like the quarry's: the creature Spectre
   exploits, its eyes held by four brackets in the tone, the mode's tag
   and the value he learned, in the rail's numerals; the mode's full name
   hangs above the slot on the gauge's top edge (TVMODE), and the mark's
   name is the hover's (cut to fit, it would be abbreviated);
   or the empty window that offers the action (its cost, its once a round).
   While a press stands, `k.exploiting` is the host's: `present` the target
   the press was given, `choose` the module's window is open, `read` the
   answer is playing (the hero card above, TVHERO), `deny` the kit refused
   before the module was asked (`why` says which, in the tone), `refused`
   the module wrote nothing, `botch` a critical failure.

   Then one cell per implement, its mark lit in paper while it is in hand;
   a cell is the press that draws it (the Spectral Dagger's own action, the
   mirror's Interact), and the held mirror's is Mirror's Reflection. While
   the reflection stands the mirror's cell is split on the 115° cut into two
   mirrors, the real one in paper and its reflection in the tone, mirrored:
   in two places at a glance. Its press is then Shatter (the adept benefit;
   Shift shatters Spectre's own space and he takes the reflection's place).
   Implement's Empowerment is a lens lit only while an implement is held and
   PF2e's toggle is on; Intensify Vulnerability (level 9) a lens after it,
   two chips while both implements are in hand (the weapon's, the mirror's).

   Every part says its whole rule on hover (RULES 12). */
const THAUM_MODE = { "mortal-weakness": "GLRAIL.kit.thaum.mode.mortal", "personal-antithesis": "GLRAIL.kit.thaum.mode.antithesis" };
const freqWord = (f, t) => (f ? t("GLRAIL.kit.quarry.tipFreq", { left: f.left, max: f.max, per: f.per }) : "");
const evSpent = (k) => !!(k.ev?.freq && k.ev.freq.left <= 0);
const markName = (k, t) => k.up?.at?.name || t("GLRAIL.kit.thaum.theMark");
export const THAUM_TIPS = {
  ev: (k, t) => {
    const x = k.exploiting, up = k.up;
    if (x?.stage === "deny") return t(`GLRAIL.kit.thaum.deny.${x.why ?? "target"}`);
    const head = headOfUse(k.ev.name || t("GLRAIL.kit.thaum.evName"), k.ev.cost, t, k.ev.freq);
    const state = up ? t(up.mode === "mortal-weakness" ? "GLRAIL.kit.thaum.tip.mortal" : "GLRAIL.kit.thaum.tip.antithesis", { name: markName(k, t), value: up.value ?? "?", type: up.type ?? "" })
      : k.botched ? t("GLRAIL.kit.thaum.tip.botched") : t("GLRAIL.kit.thaum.tip.none");
    const press = !k.ev.module ? t("GLRAIL.kit.thaum.tip.noModule") : evSpent(k) ? t("GLRAIL.kit.thaum.tip.spent") : t(up ? "GLRAIL.kit.thaum.tip.again" : "GLRAIL.kit.thaum.tip.press");
    return lines(head, state, k.ev.rule, press);
  },
  imp: (k, x, t) => {
    const refl = x.key === "mirror" ? k.reflection : null;
    const state = t(x.held ? "GLRAIL.kit.thaum.tip.held" : "GLRAIL.kit.thaum.tip.worn");
    let press;
    if (!x.held) press = x.conjure ? t("GLRAIL.kit.thaum.tip.conjure", { name: x.conjure.name, cost: costWord(x.conjure.cost, t) }) : t("GLRAIL.kit.thaum.tip.draw");
    else if (refl?.up) press = refl.shatter ? lines(t("GLRAIL.kit.thaum.tip.shatter", { dmg: refl.shatter.dmg ?? "?" }), t("GLRAIL.kit.thaum.tip.shatterSelf")) : t("GLRAIL.kit.thaum.tip.twoPlaces");
    else if (refl) press = t("GLRAIL.kit.thaum.tip.reflect", { cost: costWord(refl.cost, t) });
    else press = t("GLRAIL.kit.thaum.tip.inHand");
    return lines(`${x.name} · ${state}${x.adept ? ` · ${t("GLRAIL.kit.thaum.tip.adept")}` : ""}`,
      refl?.up ? t("GLRAIL.kit.thaum.tip.twoPlaces") : "",
      x.rule, refl && x.held ? lines(headOfUse(refl.name, refl.cost, t), refl.rule) : "", refl?.up && refl.shatter ? lines(refl.shatter.name, refl.shatter.rule) : "", press);
  },
  empower: (k, t) => {
    const e = k.empower, lit = e.on && e.held;
    return lines(`${t("GLRAIL.kit.thaum.empowerName")} · ${t(lit ? "GLRAIL.kit.thaum.tip.empOn" : e.on ? "GLRAIL.kit.thaum.tip.empIdle" : "GLRAIL.kit.thaum.tip.empOff")}`,
      e.rule, t(e.held ? (e.on ? "GLRAIL.kit.thaum.tip.empPressOff" : "GLRAIL.kit.thaum.tip.empPressOn") : "GLRAIL.kit.thaum.tip.empNeeds"));
  },
  /* `which`: the chip's implement while both are in hand; else the one held */
  intensify: (k, t, which = null) => {
    const i = k.intensify, held = heldOf(k) ?? [];
    const state = i.on ? t(i.on === "mirror" ? "GLRAIL.kit.thaum.tip.intMirror" : "GLRAIL.kit.thaum.tip.intWeapon", { name: markName(k, t) }) : "";
    const use = which ?? (held.includes("weapon") ? "weapon" : "mirror");
    const press = !k.up ? t("GLRAIL.kit.thaum.tip.intNeedsEv") : !held.length ? t("GLRAIL.kit.thaum.tip.intNeedsImp") : t(use === "weapon" ? "GLRAIL.kit.thaum.tip.intPressWeapon" : "GLRAIL.kit.thaum.tip.intPressMirror");
    return lines(headOfUse(`${i.name}${which ? ` · ${(k.implements ?? []).find((x) => x.key === which)?.name ?? which}` : ""}`, i.cost, t, i.freq), state, i.rule, press);
  },
};
/* the verb a cell presses: draw what is not in hand; in hand the mirror
   reflects, and while it stands Shatter (adept) answers */
const impVerb = (k, x) => {
  if (!x.held) return `draw:${x.key}`;
  if (x.key !== "mirror" || !k.reflection) return "noop";
  if (k.reflection.up) return k.reflection.shatter ? "shatter" : "noop";
  return "reflect";
};
const impCost = (k, x) => (!x.held ? x.conjure?.cost ?? 1 : x.key === "mirror" && k.reflection && !k.reflection.up ? k.reflection.cost : null);
const THAUM = (k, t) => {
  const x = k.exploiting ?? null, up = k.up ?? null;
  const shown = x?.card ? x.card : up && !x ? { name: up.at?.name ?? "", img: up.at?.img ?? null, eyes: up.eyes } : null;
  const on = !!up && !x;
  const word = x?.stage === "deny" ? t(`GLRAIL.kit.thaum.short.${x.why ?? "target"}`) : x?.stage === "choose" ? t("GLRAIL.kit.thaum.choosing")
    : x?.stage === "botch" ? t("GLRAIL.kit.thaum.botch") : x ? shown?.name ?? "" : up ? "" : k.botched ? t("GLRAIL.kit.thaum.botch") : t("GLRAIL.kit.thaum.exploit");
  const imps = (k.implements ?? []).map((m) => {
    const refl = m.key === "mirror" && !!k.reflection?.up;
    const verb = impVerb(k, m), cost = impCost(k, m);
    const glyphs = refl ? `<span class="gph-tvtwin is-real">${KICON.mirror}</span><i class="gph-tvcut" aria-hidden="true"></i><span class="gph-tvtwin is-copy" aria-hidden="true">${KICON.mirror}</span>` : KICON[m.key === "mirror" ? "mirror" : "dagger"];
    return press(verb, glyphs, {
      on: m.held, cls: `is-lens is-imp${refl ? " is-twofold" : ""}${!m.held && x?.why === "held" ? " is-due" : ""}`, tip: true, title: THAUM_TIPS.imp(k, m, t),
      label: m.name, cost: !m.held || verb === "reflect" ? cost : null, t, data: ` data-imp="${attr(m.key)}"` });
  }).join("");
  const emp = k.empower ? press(tog(k.empower.id, !k.empower.on), KICON.empower, { on: k.empower.on && k.empower.held, cls: `is-lens is-empower${k.empower.on && !k.empower.held ? " is-idle" : ""}`, disabled: !k.empower.held,
    tip: true, title: THAUM_TIPS.empower(k, t), label: t("GLRAIL.kit.thaum.empowerName") }) : "";
  /* Intensify: one lens, or a chip per implement while both are in hand */
  const both = (heldOf(k) ?? []).length > 1;
  const intChip = (which) => press(which ? `intensify:${which}` : "intensify", `${KICON.intensify}${which ? `<span class="gph-tvwhich">${KICON[which === "mirror" ? "mirror" : "dagger"]}</span>` : ""}`, {
    on: which ? k.intensify.on === which : !!k.intensify.on, cls: `is-lens is-intensify${which ? " is-chip" : ""}`, disabled: !up || !heldOf(k) || (k.intensify.freq?.left ?? 1) <= 0,
    tip: true, title: THAUM_TIPS.intensify(k, t, which), label: k.intensify.name, cost: k.intensify.on || which ? null : k.intensify.cost, t, data: which ? ` data-int="${attr(which)}"` : "" });
  const intens = k.intensify ? (both ? intChip("weapon") + intChip("mirror") : intChip(null)) : "";
  const mode = x?.reading?.mode ?? up?.mode ?? null;
  return `
  <button type="button" class="gph-tv${on ? " on" : ""}${x ? " is-exploiting" : ""}${k.intensify?.on && up ? ` is-intense` : ""}" data-kit="exploit"${x ? ` data-stage="${attr(x.stage)}"` : ""}${x?.why ? ` data-why="${attr(x.why)}"` : ""}${evSpent(k) && !x ? " data-spent" : ""} title="${attr(THAUM_TIPS.ev(k, t))}"${TIP}>
    <span class="gph-kret" aria-hidden="true">${shown?.img ? `<span class="gph-kface" style="background-image:url(\x27${attr(shown.img)}\x27)${shown.eyes?.win ? `;${attr(shown.eyes.win)}` : ""}"></span>` : ""}${KICON.eye}${BRACKETS}</span>
    ${word ? `<b>${esc(word)}</b>` : ""}${on && mode ? `<em class="gph-tvval">${esc(String(up.value ?? "?"))}</em>` : ""}${!up && !x ? `<span class="gph-kc">${glyph(k.ev.cost, t)}</span>` : ""}
    ${k.ev.freq ? `<i class="gph-kfreq${evSpent(k) ? "" : " on"}" aria-hidden="true"></i>` : ""}
    <i class="gph-kwipe" aria-hidden="true"></i>
  </button>
  ${imps}${emp}${intens}`;
};

/* The mode's full name, hung off the gauge's top edge above the EV slot
   (the slot at level 9 has room for the face, the name and the value, and
   none for "Personal Antithesis"): a slab in the tone for Mortal Weakness,
   the tone's outline for Personal Antithesis. Drawn while an exploit is up
   and once the module's answer is being read (it stamps with the slot,
   drive.mjs); never while a target is only presented. */
const TVMODE = (k, t) => {
  const x = k.exploiting, mode = x ? (x.stage === "read" ? x.reading?.mode : null) : k.up?.mode;
  return mode && THAUM_MODE[mode] ? `<i class="gph-tvtag gph-tvmode" data-tone="${attr(k.tone)}" data-mode="${attr(mode)}" aria-hidden="true">${esc(t(THAUM_MODE[mode]))}</i>` : "";
};

/* The hero beat of an exploit (kits/exploit.mjs READ): the slot's eye window
   unfolded into a reading card the gauge's width, standing on it. Its band
   holds the creature's eyes twice on either side of the 115° cut: the face
   (left, lit) and its reflection (right, mirrored, in the tone's cold
   light), which turns into register as the seam flashes; the brackets lock
   on the eyes. The foot is the reading in the rail's own type: the mode's
   tag, the mark's name, the type and the value, which rolls up into its
   slot. Drawn only while the host's exploit is being read (`read`), played
   by `is-exploit` (drive.mjs), never at rest. */
const TVHERO = (k, t) => {
  const x = k.exploiting, c = x?.card, r = x?.reading;
  if (!c || x.stage !== "read" || !r) return "";
  const face = (cls) => (c.img ? `<span class="${cls}" style="background-image:url(\x27${attr(c.img)}\x27)${c.eyes?.band ? `;${attr(c.eyes.band)}` : ""}"></span>` : "");
  return `
<div class="gph-tvhero" data-tone="${attr(k.tone)}" data-mode="${attr(r.mode)}" aria-hidden="true">
  <div class="gph-tvcard">
    <div class="gph-tvband">
      ${KICON.eye}
      <span class="gph-tvhalf is-true">${face("gph-tvface")}</span>
      <span class="gph-tvhalf is-mirror">${face("gph-tvface")}</span>
      <i class="gph-tvseam"></i>
      <i class="gph-kbr is-lock"></i>
    </div>
    <div class="gph-tvfoot"><i class="gph-tvtag" data-mode="${attr(r.mode)}">${esc(t(THAUM_MODE[r.mode]))}</i>${r.type ? `<em class="gph-tvtype">${esc(r.type)}</em>` : ""}<span class="gph-tvroll"><b>${esc(String(r.value ?? "?"))}</b></span></div>
  </div>
  ${face("gph-kqc-ghost")}
</div>`;
};

/* ── the monk ─────────────────────────────────────────────────────
   The stance's slab (lit while it stands; a press opens the drawer where a
   stance is taken), qi as pips, the Stunning Blows chip (lit while armed;
   a press is the toggle), and Flurry of Blows, the one press that makes
   both Strikes, carrying its two Strike slots (kits/monk.mjs): they arm on
   the press and fill one by one as PF2e answers each Strike. */
const SLOTS = (at, t) => `<span class="gph-kslots" data-flurry="${attr(at ?? "")}" role="img" aria-label="${attr(t(at ? `GLRAIL.kit.monk.slots.${at}` : "GLRAIL.kit.monk.slots.rest"))}"><i></i><i></i></span>`;
/* what a hover tells, per part: the rules, the numbers, what a press does */
export const MONK_TIPS = {
  stance: (x, k, t) => lines(`${t("GLRAIL.kit.monk.heroStance", { name: x.name })} · ${costWord(x.cost, t)}`, x.text,
    t(x.on ? "GLRAIL.kit.monk.tip.held" : k.stance?.on ? "GLRAIL.kit.monk.tip.enterEnds" : "GLRAIL.kit.monk.tip.enter", { held: k.stance?.name ?? "" })),
  sigil: (k, t) => (k.stance?.on ? lines(t("GLRAIL.kit.monk.inStance", { name: k.stance.name }), k.stance.text, t("GLRAIL.kit.monk.tip.open"))
    : lines(t("GLRAIL.kit.monk.tip.noStance"), t("GLRAIL.kit.monk.tip.open"))),
  qi: (k, t) => lines(t("GLRAIL.kit.monk.qi", { n: k.qi[0], max: k.qi[1] }), t("GLRAIL.kit.monk.tip.qi")),
  flurry: (k, t) => lines(`${t("GLRAIL.kit.monk.flurryName")} · ${costWord(k.flurry.cost, t)}`,
    k.flurry.mods?.length > 1 ? t("GLRAIL.kit.monk.tip.flurryMods", { strike: k.flurry.strike, a: k.flurry.mods[0], b: k.flurry.mods[1] }) : t("GLRAIL.kit.monk.flurryTitle"),
    t("GLRAIL.kit.monk.tip.flurryOnce"), k.stun?.on ? t("GLRAIL.kit.monk.tip.flurryStun") : ""),
  stun: (k, t) => lines(`${k.stun.label} · ${t(k.stunAt === "wait" ? "GLRAIL.kit.monk.tip.stunWait" : k.stun.on ? "GLRAIL.kit.monk.tip.stunOn" : "GLRAIL.kit.monk.tip.stunOff")}`,
    t("GLRAIL.kit.monk.tip.stunRule", { dc: k.stun.dc ?? "?" }),
    t(k.stunAt === "wait" ? "GLRAIL.kit.monk.tip.stunWhere" : k.stun.on ? "GLRAIL.kit.monk.tip.stunPressOff" : "GLRAIL.kit.monk.tip.stunPressOn")),
};
/* Stunning Blows: on the gauge a lens (its mark, lit while armed; the
   gauge is as wide as the vitals and a worded chip would push Flurry off
   its edge), in the drawer a chip with its whole name. `data-stun` is
   where it stands (kits/monk.mjs STUN_STATES). */
const STUN = (k, t, { full = false } = {}) => (k.stun ? press(tog(k.stun.id, !k.stun.on), full ? `<i class="gph-kpip"></i><span>${esc(k.stun.label)}</span>` : KICON.stun, {
  on: k.stun.on, cls: full ? "is-chip is-stun" : "is-lens is-stun", title: MONK_TIPS.stun(k, t), label: k.stun.label, tip: true, data: ` data-stun="${attr(k.stunAt ?? "")}"` }) : "");
const MONK = (k, t) => `
  ${k.stance ? press("open:stances", `${KICON.stance}<b>${esc(k.stance.name)}</b>`, { on: k.stance.on, cls: `is-sigil${k.stance.name.length > 8 ? " is-long" : ""}`, title: MONK_TIPS.sigil(k, t), tip: true, cost: k.stance.on ? null : k.stance.cost, t }) : ""}
  ${k.qi ? `<span class="gph-kqi" role="img" aria-label="${attr(t("GLRAIL.kit.monk.qi", { n: k.qi[0], max: k.qi[1] }))}" title="${attr(MONK_TIPS.qi(k, t))}"${TIP}>${Array.from({ length: k.qi[1] }, (_, i) => `<i class="${i < k.qi[0] ? "on" : ""}" style="--i:${i}"></i>`).join("")}</span>` : ""}
  ${STUN(k, t)}
  ${press("flurry", `<b>${esc(t("GLRAIL.kit.monk.flurry"))}</b>${SLOTS(k.flurryAt, t)}`, { cls: "is-flurry", title: MONK_TIPS.flurry(k, t), tip: true, cost: k.flurry.cost, t })}`;

const BODY = { chamber: CHAMBER, panache: PANACHE, ikons: IKONS, quarry: QUARRY, monk: MONK, thaum: THAUM };

/** The gauge over the vitals, and Aim's card on its top edge (a sibling:
 *  the gauge clips to its cut). The card at rest says Aim's tip; in flight
 *  it says nothing (it is a press being answered). */
export const KITBAR = (k, t) => (k && BODY[k.id] ? `
<div class="gph-kit" data-kitbar="${attr(k.id)}" data-tone="${attr(k.tone)}" role="group" aria-label="${attr(t(`GLRAIL.kit.${k.id}.label`))}">${BODY[k.id](k, t)}</div>${k.id === "quarry" ? QHERO(k, t) : ""}${k.id === "thaum" ? TVMODE(k, t) + TVHERO(k, t) : ""}${k.id === "chamber" && markOf(k) ? `<div class="gph-kholdw" data-tone="${attr(k.tone)}">${MARKCARD(markOf(k), t, k.hold ? "" : CHAMBER_TIPS.aim(k, t))}</div>` : ""}` : "");

/* ── the strike row's form cell ───────────────────────────────────
   A weapon that takes other forms carries the wheel beside its name; the
   name already reads the form it is in. */
export const FORMCELL = (s, t) => `<button type="button" class="gph-kform" data-kit="open:forms:${attr(s.id)}" data-tooltip-class="gph-ktip" title="${attr(t("GLRAIL.kit.forms.cellTip", { name: s.name ?? "", n: s.form.n }))}" aria-label="${attr(t("GLRAIL.kit.forms.title", { n: s.form.n }))}">${KICON.wheel}</button>`;

/* ── the panels ───────────────────────────────────────────────────── */

/* ── the breech ───────────────────────────────────────────────────
   The chamber's panel is a rail drawer over the gauge, built from the
   rail's own parts and nothing else of a gun: no barrel, bolt, drum or
   lever (the owner, 2026-11-30). At its head the chamber, a slab with the
   round in it (or Empty, in the kit's tone); under it the rack, one rail
   row per kind of round the character carries, its count at the right
   edge where the eye goes down a column of numbers. An empty stack is a
   hollow row. The chosen row is the paper one, framed by the gate; it is
   the one a press loads (`load:<id>`), every other row is chosen by a
   press (`pick:<id>`). The round in the chamber is itself the press that
   draws it back out (`unload`). drive.mjs `bindBreech` steps the choice
   under the arrow keys and the wheel and moves the two verbs with it.

   A load lifts the chosen row's round (`.gph-bshell`) out of the rack to
   the chamber's mouth and leaves the row hollow, its count still standing;
   PF2e's answer snaps it home, the cut wipes the slab, the tag stamps and
   the count rolls down one.

   `sel` is the chosen round, `stage` where a load stands (`feed`:
   presented at the chamber's mouth, PF2e not yet heard from; `seat`: home),
   `fresh` whether this draw is the drawer rising, `fed` how many ms ago the
   round was presented: a redraw mid-feed (PF2e answers faster than the
   round travels) carries the travel on from there. */
const SHELL = (r) => `<span class="gph-bshell">${r?.img ? `<img src="${attr(r.img)}" alt="">` : KICON.round}<b>${esc(r?.short ?? "")}</b></span>`;

/** The round a breech opens on: the one asked for, else the kind in the
 *  chamber, else the first stack with a round in it. */
export const breechSel = (k, sel = null) => {
  const list = k?.reserve ?? [];
  return (list.find((r) => r.id === sel) ?? list.find((r) => r.on && r.qty > 0) ?? list.find((r) => r.qty > 0) ?? list[0])?.id ?? null;
};

const AMMO = (k, t, { sel = null, stage = null, fresh = false, fed = null } = {}) => {
  const list = k.reserve ?? [], n = list.length;
  const full = !!k.loaded && k.remaining > 0;
  const at = Math.max(0, list.findIndex((r) => r.id === breechSel(k, sel)));
  const cur = list[at] ?? null;
  const page = rackPage(at), pages = Math.ceil(n / RACK.page);
  /* the count a row rolls to when it is the one seated, and the count the
     kind in the chamber rolls back up to when another kind is: written only
     where the number moves (kits/breech.mjs rackAfter, rackBack) */
  const counts = (r) => {
    const next = rackAfter(k, r), back = rackBack(k, r);
    return (next !== r.qty ? ` data-next="×${next}"` : "") + (back !== r.qty ? ` data-back="×${back}"` : "");
  };
  const row = (r, i) => {
    const on = i === at, off = Math.floor(i / RACK.page) !== page;
    return `<button type="button" class="gph-bround${on ? " is-sel" : ""}${r.qty > 0 ? "" : " is-out"}${r.on ? " on" : ""}${off ? " is-off" : ""}" role="option" tabindex="-1" aria-selected="${on}" data-round="${attr(r.id)}" data-kit="${on ? "load" : "pick"}:${attr(r.id)}"${on && !(r.qty > 0) ? ' aria-disabled="true"' : ""} style="--i:${i}" title="${attr(CHAMBER_TIPS.round(k, r, t))}"${TIP} aria-label="${attr(t("GLRAIL.kit.chamber.roundSaid", { ammo: r.name, n: r.qty }))}">${SHELL(r)}<em class="gph-bn"${counts(r)}><span>×${r.qty}</span></em></button>`;
  };
  const fedStyle = stage === "feed" && fed != null ? `;--gph-bfed:${-Math.max(0, Math.round(fed))}ms` : "";
  return `
<div class="gph-kpanel is-ammo gph-breech${fresh ? " is-rising" : ""}${stage === "feed" && fed != null ? " is-fed" : ""}" data-breech data-tone="${attr(k.tone)}" data-hero="${attr(t("GLRAIL.kit.chamber.loaded"))}" data-n="${n}"${cur ? ` data-sel="${attr(cur.id)}"` : ""}${stage ? ` data-stage="${attr(stage)}"` : ""}${pages > 1 ? " data-paged" : ""} style="--gph-bat:${at};--gph-bpage:${page}${fedStyle}">
  <div class="gph-baction">
    <div class="gph-bchamber${full ? " is-full" : ""}${k.spent ? " is-spent" : ""}">${full
      ? `<button type="button" class="gph-bseat" data-kit="unload" title="${attr(t("GLRAIL.kit.chamber.unloadTitle", { ammo: k.loaded.name }))}"${TIP} aria-label="${attr(t("GLRAIL.kit.chamber.unloadTitle", { ammo: k.loaded.name }))}">${SHELL(k.loaded)}</button>`
      : '<span class="gph-bseat"></span>'}<span class="gph-bghost" aria-hidden="true">${SHELL(null)}</span><i class="gph-bflash" aria-hidden="true"></i><em class="gph-bsaid${full ? "" : " is-empty"}" data-refused="${attr(t("GLRAIL.kit.chamber.refused"))}" data-seated="${attr(t("GLRAIL.kit.chamber.loaded"))}"><span>${esc(full ? (k.capacity > 1 ? `${k.remaining}/${k.capacity}` : t("GLRAIL.kit.chamber.label")) : t("GLRAIL.kit.chamber.empty"))}</span></em></div>
    <div class="gph-brack" data-rack tabindex="0" role="listbox" aria-label="${attr(t("GLRAIL.kit.chamber.rack"))}">${n ? `<div class="gph-brows">${list.map(row).join("")}<i class="gph-bgate" aria-hidden="true"></i></div>` : `<p class="gph-dnone">${esc(t("GLRAIL.kit.chamber.noAmmo"))}</p>`}</div>
    ${pages > 1 ? `<span class="gph-bpages" aria-hidden="true">${Array.from({ length: pages }, (_, p) => `<i${p === page ? ' class="on"' : ""}></i>`).join("")}</span>` : ""}
  </div>
  <div class="gph-bkeys">
    <ul class="gph-bread" aria-live="polite">${list.map((r, i) => `<li data-for="${attr(r.id)}"${i === at ? ' class="is-sel"' : ""}><b>${esc(r.name)}</b></li>`).join("")}</ul>
    ${cur ? `<button type="button" class="gph-bload" data-loadpress data-kit="load:${attr(cur.id)}"${cur.qty > 0 ? "" : ' aria-disabled="true"'} title="${attr(t("GLRAIL.kit.chamber.loadTitle"))}"${TIP}><kbd>${esc(t("GLRAIL.kit.chamber.enter"))}</kbd><span>${esc(t("GLRAIL.kit.chamber.load"))}</span><span class="gph-kc">${glyph(k.reload, t)}</span></button>` : ""}
  </div>
</div>`;
};

/* ── the stances (DRAFT) ──────────────────────────────────────────
   The monk's drawer, opened from the gauge's stance slab: a rail drawer like
   the deck's and the party's, never an object. A slab per stance the
   character knows, the one held tagged HELD with the tone on its edge; a
   press on another PRESENTS it (`stance:<id>`; it lifts and its hairline
   draws) and PF2e's answer stamps it (the tone wipes the slab on the cut,
   the tag stamps). Under them the qi, pips and a numeral that rolls, and
   the Flurry row: the press with its two slots and the Stunning Blows chip.

   `st` is where the drawer stands: `sel` the stance presented, `stage`
   its stage (kits/monk.mjs STANCE_STAGES). */
const STANCES = (k, t, { sel = null, stage = null } = {}) => {
  const list = k.stances ?? (k.stance ? [k.stance] : []);
  const row = (x) => `<li><button type="button" class="gph-kst${x.on ? " on" : ""}${x.id === sel && stage ? " is-sel" : ""}" data-stance="${attr(x.id)}" data-kit="${x.on ? "noop" : `stance:${attr(x.id)}`}" title="${attr(MONK_TIPS.stance(x, k, t))}"${TIP} aria-label="${attr(t(x.on ? "GLRAIL.kit.monk.inStance" : "GLRAIL.kit.monk.enter", { name: x.name }))}"${x.on ? ' aria-current="true"' : ""}>
    <i class="gph-kst-m">${KICON.stance}</i><b>${esc(x.name)}</b><i class="gph-tag gph-kheld">${esc(t("GLRAIL.kit.monk.held"))}</i>${x.on ? "" : `<span class="gph-kc">${glyph(x.cost, t)}</span>`}</button></li>`;
  const qi = k.qi ? `
  <p class="gph-dhead">${esc(t("GLRAIL.kit.monk.qiShort"))}</p>
  <div class="gph-kqr" data-qi="${k.qi[0]}" role="img" aria-label="${attr(t("GLRAIL.kit.monk.qi", { n: k.qi[0], max: k.qi[1] }))}" title="${attr(MONK_TIPS.qi(k, t))}"${TIP}><span class="gph-kqr-p">${Array.from({ length: k.qi[1] }, (_, i) => `<i class="${i < k.qi[0] ? "on" : ""}" style="--i:${i}"></i>`).join("")}</span><b class="gph-kqr-n"><span>${k.qi[0]}</span><em>/${k.qi[1]}</em></b></div>` : "";
  return `
<div class="gph-kpanel is-stances" data-tone="${attr(k.tone)}">
  <p class="gph-dhead">${esc(t("GLRAIL.kit.monk.stances"))}</p>
  <ul class="gph-kstl" data-stances${stage ? ` data-stage="${attr(stage)}"` : ""}>${list.map(row).join("")}</ul>${qi}
  <p class="gph-dhead">${esc(t("GLRAIL.kit.monk.flurryName"))}</p>
  <div class="gph-kfr">${press("flurry", `<b>${esc(t("GLRAIL.kit.monk.flurryTwo"))}</b>${SLOTS(k.flurryAt, t)}`, { cls: "is-flurry is-row", title: MONK_TIPS.flurry(k, t), tip: true, cost: k.flurry.cost, t })}${STUN(k, t, { full: true })}</div>
</div>`;
};

/* ── a weapon's forms ─────────────────────────────────────────────
   A rail drawer over the strike row's form cell. On top, the STAGE: one
   slim slab (owner, 2026-11-30: tight, a silhouette, not a drawing) with
   the form in hand as a flat silhouette glyph at its cut end (a stub of
   haft running in from the slab's edge, a tone hairline on its lit edge),
   its name, facts and die beside it. Its shape is the form's own PF2e
   data (kits/shift.mjs headOf: group, damage type, die, reach), so two
   forms are two shapes. The selection lies over it as a hairline ghost of
   its own shape, so a player sees what the weapon will become before they
   press. Under it, one row per captured form, each saying on hover all a
   player needs (damage, group, category, reach, traits, what a press does).

   The arrows, the wheel and a press on a row move the selection
   (drive.mjs bindKitList); Enter, or the selected row pressed again, commits
   (`form:<key>`). Nothing changes until PF2e has changed the weapon: then
   the stage MORPHS (drive.mjs morphForms): the plates part on their seams,
   the shape re-forms from the socket to the tip into the new one, and the
   seams lock.

   `sel` is the selected row, `stage` where a change stands
   (kits/shift.mjs STAGES). */
const GLYPH = (x, cls = "") => {
  const h = headPlates(headOf(x));
  return `<svg class="gph-rfglyph${cls ? ` ${cls}` : ""}" viewBox="0 ${HEAD.cy - HEAD.span} ${HEAD.width} ${HEAD.span * 2}" preserveAspectRatio="xMinYMid meet" aria-hidden="true" focusable="false">${h.plates.map((pl) => `<path style="--i:${pl.i};--n:${h.plates.length};--x:${pl.x}px" d="${pl.d}"/>`).join("")}</svg>`;
};
/* a form's damage type, in the rail's words for the three physical ones */
const TYPE_WORD = new Set(["slashing", "piercing", "bludgeoning"]);
const typeOf = (x, t) => (TYPE_WORD.has(x.type) ? t(`GLRAIL.kit.forms.type.${x.type}`) : String(x.type ?? ""));
const cap = (w) => (w ? w[0].toUpperCase() + w.slice(1) : "");
/* a form's facts in one line: group, category, reach */
const factsOf = (x, t) => [cap(x.group ?? ""), x.category ?? "", x.reach ? t("GLRAIL.kit.forms.reachFt") : ""].filter(Boolean).join(" · ");
/** A form's hover: its name and damage first (and that it is in hand),
 *  then its facts, its traits, and what a press (a shift) does. */
export const formTip = (x, t) => tipLines(
  `${x.name} · ${x.die} ${typeOf(x, t)}${x.on ? ` · ${t("GLRAIL.kit.forms.inHand")}` : ""}`,
  factsOf(x, t),
  x.traits?.length ? t("GLRAIL.kit.forms.tipTraits", { traits: x.traits.map(traitWord).join(", ") }) : null,
  t(x.on ? "GLRAIL.kit.forms.tipInHand" : "GLRAIL.kit.forms.tipPress"),
);
/* a head as the stage's morph reads it back (drive.mjs): profile, mass, reach */
const headAttr = (x) => { const h = headOf(x); return `${h.profile}|${h.mass.toFixed(3)}|${h.reach ? 1 : 0}`; };
const r1 = (v) => Math.round(v * 10) / 10;
const LEAN = 0.4663; /* a seam's lean: the 115° cut */
/* a band on the 115° cut, `w` wide, crossing the centre line at the origin */
const SLANT = (w) => { const ct = LEAN * (HEAD.cy - STAGE.y0), cb = -LEAN * (STAGE.y1 - HEAD.cy); return `${r1(ct - w)},${STAGE.y0} ${r1(ct + w)},${STAGE.y0} ${r1(cb + w)},${STAGE.y1} ${r1(cb - w)},${STAGE.y1}`; };
/* a seam: drawn through the origin, carried to its station by the morph (drive.mjs morphForms) */
const SEAM = (x) => `<line class="gph-rfseam" x1="${r1(LEAN * (HEAD.cy - STAGE.y0))}" y1="${STAGE.y0}" x2="${r1(-LEAN * (STAGE.y1 - HEAD.cy))}" y2="${STAGE.y1}" transform="translate(${r1(x)} 0)"/>`;
const FORMLINE = (x, cls, t) => `<span class="gph-rfline ${cls}" data-line="${attr(x.key)}"><b>${esc(x.name)}</b><span class="gph-rfdie">${esc(x.die)}</span><em>${esc(typeOf(x, t))}${factsOf(x, t) ? ` · ${esc(factsOf(x, t))}` : ""}</em></span>`;

/** The row a forms drawer opens on: the one asked for, else the form in hand. */
export const formSel = (f, sel = null) => (f?.list?.find((x) => x.key === sel) ?? f?.list?.find((x) => x.on) ?? f?.list?.[0])?.key ?? null;

const FORMSHIFT = (f, t, { sel = null, stage = null } = {}) => {
  const list = f.list;
  const cur = list.find((x) => x.on) ?? list[0];
  const gate = list.find((x) => x.key === formSel(f, sel)) ?? cur;
  const commit = (x) => (x.on ? "noop" : `form:${x.key}`);
  const rest = restFrame(headOf(cur));
  const { x0, x1, y0, y1 } = STAGE;
  return `
<div class="gph-kpanel is-forms gph-rfshift" data-forms data-tone="void" data-now="${attr(cur.key)}" data-sel="${attr(gate.key)}"${stage ? ` data-stage="${attr(stage)}"` : ""} style="--n:${list.length}">
  <div class="gph-rfslab gph-rfstage" data-tooltip-class="gph-ktip" title="${attr(formTip(cur, t))}">
    <svg class="gph-rfsvg" viewBox="${x0} ${y0} ${x1 - x0} ${y1 - y0}" preserveAspectRatio="xMinYMid meet" aria-hidden="true" focusable="false" data-head="${attr(headAttr(cur))}">
      <defs><clipPath id="gph-rfclip"><path class="gph-rfclipp" d="${rest.d}"/></clipPath></defs>
      <rect class="gph-rfhaft" x="${x0}" y="61" width="${-x0 + 1}" height="10"/>
      <path class="gph-rfbody" d="${rest.d}"/>
      <g class="gph-rfin" clip-path="url(#gph-rfclip)">
        <g class="gph-rfseams">${rest.seams.map(SEAM).join("")}</g>
        <polygon class="gph-rffront" points="${SLANT(6)}"/>
        <polygon class="gph-rfglint" points="${SLANT(9)}" style="--gx:${r1(rest.len ?? 0)}"/>
      </g>
      <path class="gph-rfedge" d="${rest.edge}"/>
      <g class="gph-rfghosts">${list.filter((x) => !x.on).map((x) => `<path class="gph-rfgp${x.key === gate.key ? " is-sel" : ""}" data-to="${attr(x.key)}" data-head="${attr(headAttr(x))}" d="${restFrame(headOf(x)).d}"/>`).join("")}</g>
    </svg>
    ${FORMLINE(cur, "is-now", t)}
    ${list.filter((x) => !x.on).map((x) => FORMLINE(x, `is-next${x.key === gate.key ? " is-sel" : ""}`, t)).join("")}
    <div class="gph-rfghost" aria-hidden="true">${list.map((x) => `<span class="gph-rfto${x.key === gate.key && !x.on ? " is-sel" : ""}" data-to="${attr(x.key)}">${esc(t("GLRAIL.kit.forms.into", { name: x.name }))}</span>`).join("")}</div>
    <i class="gph-rflock" aria-hidden="true"></i>
  </div>
  <ul class="gph-rflist" data-list tabindex="0" role="listbox" aria-label="${attr(t("GLRAIL.kit.forms.name"))}" data-tooltip-class="gph-ktip">${list.map((x, i) => `
    <li style="--i:${i}"><button type="button" class="gph-rfrow${x.on ? " on" : ""}${x.key === gate.key ? " is-sel" : ""}" role="option" tabindex="-1" aria-selected="${x.key === gate.key}" data-row="${attr(x.key)}" data-pick="pick:${attr(x.key)}" data-commit="${attr(commit(x))}" data-kit="${attr(x.key === gate.key ? commit(x) : `pick:${x.key}`)}"${x.on ? ' aria-current="true"' : ""} title="${attr(formTip(x, t))}">
      ${GLYPH(x)}<b>${esc(x.name)}</b>${x.reach ? `<i class="gph-rfreach"></i>` : ""}<span class="gph-rfdie">${esc(x.die)}</span><em>${esc(typeOf(x, t))}</em></button></li>`).join("")}</ul>
  <div class="gph-rfkeys">
    <em class="gph-rksaid" data-refused="${attr(t("GLRAIL.kit.forms.refused"))}"></em>
    <button type="button" class="gph-rfpress" data-listpress data-kit="${attr(commit(gate))}"${gate.on ? ' aria-disabled="true"' : ""} title="${attr(t("GLRAIL.kit.forms.shiftTitle"))}"><kbd>${esc(t("GLRAIL.kit.chamber.enter"))}</kbd><span>${esc(t("GLRAIL.kit.forms.shift"))}</span><span class="gph-kc">${glyph(1, t)}</span></button>
  </div>
</div>`;
};

/* ── the spark's list ─────────────────────────────────────────────
   Opened from the gauge's spark tag: the ikons as rows, the one with the
   spark lit, each with its transcendence. A press on a row (or Enter on the
   selected one) moves the spark; the move itself plays on the gauge. */
export const sparkSel = (k, sel = null) => (k?.ikons?.find((x) => x.value === sel) ?? k?.ikons?.find((x) => x.on) ?? k?.ikons?.[0])?.value ?? null;

const SPARKLIST = (k, t, { sel = null, loose = false } = {}) => {
  const list = k.ikons ?? [];
  const at = sparkSel(k, sel);
  const spent = !loose && !!(k.shift?.freq && k.shift.freq.left <= 0);
  const verb = (x) => (x.on && !loose ? "noop" : `spark:${x.value}`);
  return `
<div class="gph-kpanel is-spark gph-rsparklist" data-sparklist data-tone="${attr(k.tone)}"${loose ? " data-loose" : ""}>
  <ul class="gph-rflist" data-list tabindex="0" role="listbox" aria-label="${attr(t("GLRAIL.kit.ikons.label"))}" data-tooltip-class="gph-ktip">${list.map((x, i) => `
    <li style="--i:${i}"><button type="button" class="gph-rfrow gph-srow${x.on ? " on" : ""}${x.value === at ? " is-sel" : ""}" role="option" tabindex="-1" aria-selected="${x.value === at}" data-row="${attr(x.value)}" data-pick="${attr(verb(x))}" data-commit="${attr(verb(x))}" data-kit="${attr(verb(x))}"${!x.on && spent ? ' aria-disabled="true"' : ""} title="${attr(ikonTip(k, x, t, { spent, loose }))}">
      <span class="gph-rsmed">${x.img ? `<img src="${attr(x.img)}" alt="">` : KICON.ikon}${x.on ? `<i class="gph-kspark">${KICON.spark}</i>` : ""}</span><b>${esc(x.name)}</b><em>${esc(x.on ? (loose ? t("GLRAIL.kit.ikons.loose") : t("GLRAIL.kit.ikons.holdsShort")) : loose ? t("GLRAIL.kit.ikons.free") : spent ? t("GLRAIL.kit.ikons.spentShort") : "")}</em></button>
      ${x.transcend ? press(`use:${x.transcend.id}`, `<span>${esc(x.transcend.name)}</span>`, { cls: `is-chip is-transcend${x.on && !loose ? "" : " is-wait"}`, disabled: !x.on || loose, title: transcendTip(x, t, { wait: !x.on || loose }), cost: x.transcend.cost, t }) : ""}</li>`).join("")}</ul>
  <div class="gph-rfkeys">
    ${k.shift?.freq ? `<span class="gph-rsfreq${spent ? "" : " on"}"><i></i>${esc(t(spent ? "GLRAIL.kit.ikons.shiftSpent" : loose ? "GLRAIL.kit.ikons.free" : "GLRAIL.kit.ikons.shiftReady"))}</span>` : ""}
    <button type="button" class="gph-rfpress" data-listpress data-kit="${attr(verb(list.find((x) => x.value === at) ?? {}))}"${list.find((x) => x.value === at)?.on && !loose || spent ? ' aria-disabled="true"' : ""} title="${attr(t("GLRAIL.kit.ikons.shiftTitle"))}"><kbd>${esc(t("GLRAIL.kit.chamber.enter"))}</kbd><span>${esc(t("GLRAIL.kit.ikons.shift"))}</span>${loose ? "" : `<span class="gph-kc">${glyph(k.shift?.cost ?? 1, t)}</span>`}</button>
  </div>
</div>`;
};

const TROPHIES = (k, t) => `
<div class="gph-kpanel is-trophies" data-tone="${attr(k.tone)}">
  ${k.blade ? `<div class="gph-kblade"><span>${esc(t(k.blade.chosen ? "GLRAIL.kit.quarry.arsenal" : "GLRAIL.kit.quarry.choose"))}</span>${k.blade.choices.map((c) => press(tog(k.blade.id, true, c.value), `<span>${esc(c.label)}</span>`, { on: c.on, cls: "is-chip", tip: true, title: lines(c.on ? `${c.label} · ${t("GLRAIL.kit.quarry.tipChosen")}` : c.label, k.blade.rule ? (k.blade.name ? `${k.blade.name}: ${k.blade.rule}` : k.blade.rule) : "", c.on ? "" : t("GLRAIL.kit.quarry.pressChoice", { name: c.label })) })).join("")}</div>` : ""}
  <ul class="gph-ktro">${k.trophies.map((x, i) => `
    <li class="gph-ktro-c" style="--i:${i}" title="${attr(lines(x.name, x.traits ? `${t("GLRAIL.kit.quarry.traits")}: ${x.traits}` : "", x.damage ? `${t("GLRAIL.kit.quarry.damage")}: ${x.damage}` : "", x.tradition ? `${t("GLRAIL.kit.quarry.tradition")}: ${x.tradition}` : ""))}"${TIP}>${x.img ? `<img src="${attr(x.img)}" alt="">` : KICON.trophy}<b>${esc(x.name)}</b>
      <dl>${x.traits ? `<dt>${esc(t("GLRAIL.kit.quarry.traits"))}</dt><dd>${esc(x.traits)}</dd>` : ""}${x.damage ? `<dt>${esc(t("GLRAIL.kit.quarry.damage"))}</dt><dd>${esc(x.damage)}</dd>` : ""}${x.tradition ? `<dt>${esc(t("GLRAIL.kit.quarry.tradition"))}</dt><dd>${esc(x.tradition)}</dd>` : ""}</dl></li>`).join("") || `<li class="gph-dnone">${esc(t("GLRAIL.kit.quarry.noTrophies"))}</li>`}</ul>
  <div class="gph-kfoot">${[[k.claim, "GLRAIL.kit.quarry.claim"], [k.reinforce, "GLRAIL.kit.quarry.reinforce"]].map(([x, key]) => (x ? press(`use:${x.id}`, `<span>${esc(t(key))}</span>`, { cls: "is-chip", cost: x.cost, t, tip: true, title: lines(headOfUse(x.name || t(key), x.cost, t, x.freq), x.rule, t("GLRAIL.kit.quarry.pressUse")) }) : "")).join("")}</div>
</div>`;

/* Panache's finishers, in full: one press each arms it (PF2e's own toggle),
   and the armed one says so. Without Panache they wait. Each row carries its
   cost and the first line of its rules, and its tooltip the whole rules text
   and what the press will do; the drawer's lead says what every finisher
   shares (the dice on a hit, the panache spent, no more attacks this turn),
   so the finisher can be chosen and played from the HUD. */
/** One finisher's hover: its name, cost and state, its whole rules text,
 *  what it deals on a hit and (Confident Finisher) on a miss at this
 *  character's Precise Strike, and what a press does. */
export const finisherTip = (k, f, t) => lines(
  [headOfUse(f.name, f.cost ?? null, t), f.armed ? t("GLRAIL.kit.panache.armedTag") : ""].filter(Boolean).join(" · "),
  f.text ?? "",
  k.precise ? t("GLRAIL.kit.panache.finisherHits", { dice: finisherDice(k) }) : "",
  f.half && k.precise ? t("GLRAIL.kit.panache.halfMiss", { dice: `${k.precise}d6` }) : "",
  t("GLRAIL.kit.panache.finisherCost"),
  t(k.on ? (f.armed ? "GLRAIL.kit.panache.armed" : "GLRAIL.kit.panache.arm") : "GLRAIL.kit.panache.needs", { name: f.name }),
);
const FINISHERS = (k, t) => {
  const dice = finisherDice(k);
  return `
<div class="gph-kpanel is-finishers" data-tone="${attr(k.tone)}">
  <p class="gph-klead">${esc(dice ? t("GLRAIL.kit.panache.lead", { dice }) : t("GLRAIL.kit.panache.leadNoDice"))}</p>
  <ul class="gph-kfins">${k.finisher.list.map((f) => `<li>${press(k.finisher.id ? tog(k.finisher.id, !f.armed, f.value ?? "") : "noop", `<span class="gph-kfin-h"><b>${esc(f.name)}</b><em>${esc(t(k.on ? (f.armed ? "GLRAIL.kit.panache.armedTag" : "GLRAIL.kit.panache.armTag") : "GLRAIL.kit.panache.needsTag"))}</em></span>${f.gist ? `<span class="gph-kfin-g">${esc(f.gist)}</span>` : ""}`, {
    on: f.armed, cls: "is-fin", disabled: !k.on, cost: f.cost ?? null, t, tip: true, title: finisherTip(k, f, t) })}</li>`).join("")}</ul>
</div>`;
};

/** A panel's drawer, or null. `forms` is the weapon's wheel (kits/read.mjs
 *  formsOf), which only the forms panel takes; `breech` is where the chamber's
 *  panel stands (its round, its stage). The chamber's is a rail drawer like
 *  the rest, headed by the weapon's name. */
export function KITPANEL(k, panel, t, { forms = null, breech = {}, shift = {}, spark = {}, stances = {} } = {}) {
  if (panel === "forms" && forms) return { title: t("GLRAIL.kit.forms.name"), note: esc(forms.list.find((x) => x.on)?.name ?? ""), body: FORMSHIFT(forms, t, shift) };
  if (!k) return null;
  if (panel === "ammo" && k.id === "chamber") return { title: k.weapon, note: esc(t("GLRAIL.kit.chamber.note", { n: k.remaining, max: k.capacity })), body: AMMO(k, t, breech), close: t("GLRAIL.close") };
  if (panel === "spark" && k.id === "ikons") return { title: t("GLRAIL.kit.ikons.label"), note: esc(k.ikons.find((x) => x.on)?.name ?? ""), body: SPARKLIST(k, t, spark) };
  if (panel === "stances" && k.id === "monk") return { title: t("GLRAIL.kit.monk.label"), note: k.qi ? esc(t("GLRAIL.kit.monk.qi", { n: k.qi[0], max: k.qi[1] })) : "", body: STANCES(k, t, stances) };
  if (panel === "trophies" && k.id === "quarry") return { title: t("GLRAIL.kit.quarry.caseName"), note: String(k.trophies.length), body: TROPHIES(k, t) };
  if (panel === "finishers" && k.id === "panache" && k.finisher?.list?.length) return { title: t("GLRAIL.kit.panache.finishers"), note: String(k.finisher.list.length), body: FINISHERS(k, t) };
  return null;
}

/** A seat's glyph: the kit's mark, lit or not, and its word for a title. */
const SEAT_ICON = { chamber: "round", panache: "flame", ikons: "spark", quarry: "reticle", monk: "stance", thaum: "eye" };
export const SEATKIT = (s, t) => (s?.id ? `<span class="gph-skit${s.on ? " on" : ""}" data-tone="${attr(s.tone)}" title="${attr(t(`GLRAIL.kit.seat.${s.id}.${s.on ? "on" : "off"}`, { word: s.word ?? "" }))}">${KICON[SEAT_ICON[s.id]] ?? ""}</span>` : "");


/* ── Panache's card ───────────────────────────────────────────────
   The moment PF2e answers, the gauge lifts a card off its own top edge
   (RULES 12): a rail plate at the rail's own type, never a poster. Panache
   caught says what the flame now gives (Precise Strike, the finisher's dice)
   and how long it lasts, then folds back into the gauge. A finisher that
   hits is written along the lunge: the finisher's name and its dice, which
   the cut slices in two as Panache is spent (the face is drawn twice, each
   half clipped on the 115° cut). Never pressed (`aria-hidden`): the gauge
   holds the state. `kind` is full, brief or release (kits/panache.mjs
   HERO_KINDS); `was` the kit before, which names the finisher armed. The
   finisher's card is the gauge's width and stands over the gauge, so it
   never covers the strikes a swashbuckler is about to press: its tag and
   dice on one line, the name under them at display size.
   `lost` draws no card: a finisher that still deals half Precise Strike on
   a miss (Confident Finisher, `graze` its dice) leaves a dim ½ where the
   lunge fell short; any other miss draws nothing at all. */
export const PANACHE_HERO = (kind, k, t, { was = null, graze = null } = {}) => {
  const n = k?.precise ?? was?.precise ?? null;
  const tone = attr(k?.tone ?? was?.tone ?? "ember");
  if (kind === "lost") {
    if (!graze) return "";
    return `
<div class="gph-panhero" data-hero="lost" data-tone="${tone}" aria-hidden="true"><span class="gph-pc-graze"><b>½</b><em>${esc(graze)}</em></span></div>`;
  }
  if (kind === "release") {
    const fin = (was?.finisher?.list ?? []).find((f) => f.armed)?.name ?? t("GLRAIL.kit.panache.finisherWord");
    const dice = finisherDice({ precise: n });
    const face = `<i class="gph-pc-edge"></i><span class="gph-pc-top"><span class="gph-pc-tag">${KICON.finisher}<span>${esc(t("GLRAIL.kit.panache.finisherWord"))}</span></span>${dice ? `<span class="gph-pc-dice"><b>${esc(dice)}</b><em>${esc(t("GLRAIL.kit.panache.precision"))}</em></span>` : ""}</span><b class="gph-pc-name">${esc(fin)}</b>`;
    return `
<div class="gph-panhero" data-hero="release" data-tone="${tone}" aria-hidden="true">
  <div class="gph-pcard is-finisher"><div class="gph-pc-half is-a">${face}</div><div class="gph-pc-half is-b">${face}</div><i class="gph-pc-flash"></i><i class="gph-pc-slice"></i></div>
</div>`;
  }
  const rows = [n ? [t("GLRAIL.kit.panache.preciseLong"), `+${n}`] : null, n && kind === "full" ? [t("GLRAIL.kit.panache.finisherWord"), finisherDice({ precise: n })] : null].filter(Boolean);
  return `
<div class="gph-panhero" data-hero="${attr(kind)}" data-tone="${tone}" aria-hidden="true">
  <div class="gph-pcard is-panache"><i class="gph-pc-edge"></i>
    <header><span class="gph-pc-glyph">${KICON.flame}</span><b class="gph-pc-name">${esc(t("GLRAIL.kit.panache.name"))}</b><em class="gph-pc-when">${esc(t(kind === "brief" ? "GLRAIL.kit.panache.untilNext" : "GLRAIL.kit.panache.untilSpent"))}</em></header>
    ${rows.length ? `<dl class="gph-pc-rows">${rows.map(([k2, v], i) => `<div style="--i:${i}"><dt>${esc(k2)}</dt><dd><b><i>${esc(v)}</i></b></dd></div>`).join("")}</dl>` : ""}
    <i class="gph-pc-sheen"></i>
  </div>
</div>`;
};
