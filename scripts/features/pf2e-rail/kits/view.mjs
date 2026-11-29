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
 * forms a shifting weapon takes, the trophy case, the medic's patients.
 *
 * Every handle is one attribute, `data-kit`, whose value is the verb and its
 * argument (`load:<ammo id>`, `spark:<ikon>`); kits/act.mjs answers it.
 *
 * Pure strings, like view.mjs.
 */
import { escapeHTML as esc } from "../../../core/util.mjs";
import { costGlyph } from "../icons.mjs";
import { drumPose } from "./breech.mjs";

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
  wheel: I('<circle cx="8" cy="8" r="5.8"/><circle cx="8" cy="8" r="1.8"/><path d="M8 2.2v4M8 9.8v4M2.2 8h4M9.8 8h4"/>'),
  cross: I('<path d="M6.2 2.5h3.6v3.7h3.7v3.6H9.8v3.7H6.2V9.8H2.5V6.2h3.7z"/>'),
  eject: I('<path d="M3 10.5h10M8 2.5l5 5.5H3z"/>'),
  deed: I('<path d="M8 1.6 9.6 6.2h4.8l-3.9 2.9 1.5 4.6L8 10.8l-4 2.9 1.5-4.6-3.9-2.9h4.8z"/>'),
  finisher: I('<path d="M2.5 13.5 13.5 2.5"/><path d="M9.5 2.5h4v4"/><path d="M2.5 9.5l4 4"/>'),
  reload: I('<path d="M13 8a5 5 0 1 1-1.5-3.6"/><path d="M11.8 1.9v2.8H9"/>'),
  x: I('<path d="M4 4l8 8M12 4l-8 8"/>'),
});

const costKey = (c) => `GLRAIL.cost.${String(c).includes("-") ? "range" : c}`;
const glyph = (c, t) => (c != null ? costGlyph(c, t(costKey(c), { cost: c })) : "");
const attr = (s) => esc(String(s ?? ""));

/* A press on the gauge. `on` lights it in the kit's tone. */
const press = (verb, inner, { on = false, cls = "", title = "", label = "", cost = null, disabled = false, t } = {}) =>
  `<button type="button" class="gph-kp${cls ? ` ${cls}` : ""}${on ? " on" : ""}" data-kit="${attr(verb)}"${cost != null ? ` data-cost="${attr(cost)}"` : ""}${title ? ` title="${attr(title)}"` : ""}${label ? ` aria-label="${attr(label)}"` : ""}${on ? ' aria-pressed="true"' : ""}${disabled ? ' aria-disabled="true"' : ""}>${inner}${cost != null && t ? `<span class="gph-kc">${glyph(cost, t)}</span>` : ""}</button>`;

const tog = (g, on, sub = "") => `tog:${g}:${on ? 1 : 0}${sub ? `:${sub}` : ""}`;

/* ── the chamber ──────────────────────────────────────────────────
   The slot is the gauge's heart: the round sitting in it, named, or a
   hollow slot that says Empty in the kit's tone (the one word to act on).
   Aim is a lens beside it; the deed a chip; Reload carries its cost. */
const CHAMBER = (k, t) => {
  const full = !!k.loaded && k.remaining > 0;
  const reserve = k.reserve?.reduce((n, r) => n + (r.qty > 0 ? r.qty : 0), 0) ?? 0;
  return `
  ${k.aim ? press("aim", KICON.scope, { on: k.aim.on, cls: "is-lens", title: t(k.aim.on ? "GLRAIL.kit.chamber.aiming" : "GLRAIL.kit.chamber.aim"), label: t("GLRAIL.kit.chamber.aim"), cost: k.aim.on ? null : k.aim.cost, t }) : ""}
  <button type="button" class="gph-kslot${full ? " is-full" : " is-empty"}" data-kit="open:ammo" title="${attr(t("GLRAIL.kit.chamber.slotTitle", { weapon: k.weapon }))}" aria-label="${attr(full ? t("GLRAIL.kit.chamber.loadedSaid", { ammo: k.loaded.name, n: k.remaining, max: k.capacity }) : t("GLRAIL.kit.chamber.emptySaid"))}">
    <span class="gph-kround" aria-hidden="true">${full && k.loaded.img ? `<img src="${attr(k.loaded.img)}" alt="">` : KICON.round}</span>
    <b>${esc(full ? k.loaded.short : t("GLRAIL.kit.chamber.empty"))}</b>
    ${k.capacity > 1 ? `<em>${k.remaining}/${k.capacity}</em>` : ""}
  </button>
  ${press("open:ammo", KICON.reload, { cls: `is-lens is-reload${full ? "" : " is-due"}`, title: t("GLRAIL.kit.chamber.reloadTitle", { n: reserve }), label: t("GLRAIL.kit.chamber.reload"), cost: k.reload, t })}
  ${k.deed ? press(tog(k.deed.id, !k.deed.on), KICON.deed, { on: k.deed.on, cls: "is-lens", title: `${t("GLRAIL.kit.chamber.deed")}: ${k.deed.label}`, label: k.deed.label }) : ""}`;
};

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
  ${press("panache", `<i class="gph-kfill" aria-hidden="true"></i>${KICON.flame}<b>${esc(t("GLRAIL.kit.panache.name"))}</b>${k.on && k.brief ? `<i class="gph-kbrief">${esc(t("GLRAIL.kit.panache.briefTag"))}</i>` : ""}`, { on: k.on, cls: `is-flame${k.on && k.brief ? " is-brief" : ""}`, title: t(k.on ? (k.brief ? "GLRAIL.kit.panache.brief" : "GLRAIL.kit.panache.lit") : "GLRAIL.kit.panache.out"), label: t("GLRAIL.kit.panache.name") })}
  ${k.precise ? `<span class="gph-kv${k.on ? " on" : ""}" title="${attr(t("GLRAIL.kit.panache.preciseTitle", { n: k.precise }))}"><span>${esc(t("GLRAIL.kit.panache.precise"))}</span><b class="gph-kroll"><span>+${k.precise}</span></b></span>` : ""}
  ${finisherChip(k, t)}`;

/* The finishers are named in full, never cut short (the owner: full names on
   the HUD, 1080p and 900p), so the gauge holds only their count, lit while
   one is armed, and opens the list as a rail drawer (`finishers`). */
const finisherChip = (k, t) => {
  const list = k.finisher?.list ?? [];
  if (!list.length) return "";
  const armed = list.find((f) => f.armed);
  return press("open:finishers", `${KICON.finisher}<b>${list.length}</b>`, { on: !!armed, cls: `is-chip is-fincount${k.on ? "" : " is-wait"}`,
    title: armed ? t("GLRAIL.kit.panache.armed", { name: armed.name }) : t("GLRAIL.kit.panache.finishersTitle", { n: list.length }), label: t("GLRAIL.kit.panache.finishers") });
};

/* ── the ikons ────────────────────────────────────────────────────
   Three marks, the spark a diamond on the one that holds it. A press on
   another ikon is Shift Immanence (once a round; the pip says whether it is
   spent). The ikon with the spark offers its transcendence. */
const IKONS = (k, t) => {
  const spent = k.shift?.freq && k.shift.freq.left <= 0;
  const lit = k.ikons.find((x) => x.on);
  return `
  <span class="gph-ktag" title="${attr(t("GLRAIL.kit.ikons.spark"))}">${KICON.spark}${k.shift?.freq ? `<i class="gph-kfreq${spent ? "" : " on"}" title="${attr(t(spent ? "GLRAIL.kit.ikons.shiftSpent" : "GLRAIL.kit.ikons.shiftReady"))}"></i>` : ""}</span>
  <span class="gph-ktriad" role="group" aria-label="${attr(t("GLRAIL.kit.ikons.label"))}">${k.ikons.map((x, i) => press(x.on ? "noop" : `spark:${x.value}`,
    `${x.img ? `<img src="${attr(x.img)}" alt="">` : KICON.ikon}${x.on ? `<i class="gph-kspark">${KICON.spark}</i>` : ""}`, {
      on: x.on, cls: "is-ikon", disabled: !x.on && spent, label: x.name,
      title: x.on ? t("GLRAIL.kit.ikons.holds", { name: x.name }) + (k.energy ? ` · ${k.energy}` : "") : t(spent ? "GLRAIL.kit.ikons.shiftSpentTo" : "GLRAIL.kit.ikons.shiftTo", { name: x.name }),
    }).replace('class="gph-kp', `style="--i:${i}" class="gph-kp`)).join("")}</span>
  ${lit?.transcend ? press(`use:${lit.transcend.id}`, `<span>${esc(lit.transcend.name)}</span>`, { cls: "is-chip is-transcend", title: t("GLRAIL.kit.ikons.transcend", { name: lit.transcend.name }), cost: lit.transcend.cost, t })
    : `<span class="gph-kname">${esc(lit?.name ?? t("GLRAIL.kit.ikons.none"))}</span>`}`;
};

/* ── the hunt ─────────────────────────────────────────────────────
   The reticle over the quarry's face, or an empty reticle that offers Mark
   Quarry (on the target). The trophy case is one press away. */
const QUARRY = (k, t) => `
  <button type="button" class="gph-kq${k.quarry ? " on" : ""}" data-kit="${k.quarry ? "unmark" : "mark"}" title="${attr(k.quarry ? t("GLRAIL.kit.quarry.marked", { name: k.quarry.name }) : t("GLRAIL.kit.quarry.mark"))}">
    <span class="gph-kret" aria-hidden="true">${k.quarry?.img ? `<span class="gph-kface" style="background-image:url('${attr(k.quarry.img)}')"></span>` : ""}${KICON.reticle}</span>
    <b>${esc(k.quarry ? k.quarry.name : t("GLRAIL.kit.quarry.none"))}</b>${k.quarry ? "" : `<span class="gph-kc">${glyph(k.mark.cost, t)}</span>`}
  </button>
  ${press("open:trophies", `${KICON.trophy}<b>${k.trophies.length}</b>`, { cls: `is-chip is-case${k.blade && !k.blade.chosen ? " is-due" : ""}`, title: t(k.blade && !k.blade.chosen ? "GLRAIL.kit.quarry.choose" : "GLRAIL.kit.quarry.case", { n: k.trophies.length }), label: t("GLRAIL.kit.quarry.case", { n: k.trophies.length }) })}`;

/* ── the monk ─────────────────────────────────────────────────────
   The stance's sigil (lit while it stands; a press takes it), qi as lights,
   Flurry of Blows as the one press that makes both Strikes. */
const MONK = (k, t) => `
  ${k.stance ? press(k.stance.on ? "noop" : "stance", `${KICON.stance}<b>${esc(k.stance.name)}</b>`, { on: k.stance.on, cls: "is-sigil", title: t(k.stance.on ? "GLRAIL.kit.monk.inStance" : "GLRAIL.kit.monk.enter", { name: k.stance.name }), cost: k.stance.on ? null : k.stance.cost, t }) : ""}
  ${k.qi ? `<span class="gph-kqi" role="img" aria-label="${attr(t("GLRAIL.kit.monk.qi", { n: k.qi[0], max: k.qi[1] }))}"><span>${esc(t("GLRAIL.kit.monk.qiShort"))}</span>${Array.from({ length: k.qi[1] }, (_, i) => `<i class="${i < k.qi[0] ? "on" : ""}" style="--i:${i}"></i>`).join("")}</span>` : ""}
  ${press("flurry", `${KICON.fist}<b>${esc(t("GLRAIL.kit.monk.flurry"))}</b>`, { cls: "is-flurry", title: t("GLRAIL.kit.monk.flurryTitle"), cost: k.flurry.cost, t })}
  ${k.medic ? press("open:medic", KICON.cross, { cls: "is-lens", title: t("GLRAIL.kit.monk.medic"), label: t("GLRAIL.kit.monk.medic") }) : ""}`;

const BODY = { chamber: CHAMBER, panache: PANACHE, ikons: IKONS, quarry: QUARRY, monk: MONK };

/** The gauge over the vitals. */
export const KITBAR = (k, t) => (k && BODY[k.id] ? `
<div class="gph-kit" data-kitbar="${attr(k.id)}" data-tone="${attr(k.tone)}" role="group" aria-label="${attr(t(`GLRAIL.kit.${k.id}.label`))}">${BODY[k.id](k, t)}</div>` : "");

/* ── the strike row's form cell ───────────────────────────────────
   A weapon that takes other forms carries the wheel beside its name; the
   name already reads the form it is in. */
export const FORMCELL = (s, t) => `<button type="button" class="gph-kform" data-kit="open:forms:${attr(s.id)}" title="${attr(t("GLRAIL.kit.forms.title", { n: s.form.n }))}" aria-label="${attr(t("GLRAIL.kit.forms.title", { n: s.form.n }))}">${KICON.wheel}</button>`;

/* ── the panels ───────────────────────────────────────────────────── */

/* ── the breech ───────────────────────────────────────────────────
   The chamber's panel is a breech, risen out of the gauge, and nothing else
   of a gun: no barrel, no stock, no silhouette of any one weapon (the
   character's may be anything that takes a reload). From the left: the bolt
   drawn back with its lock lever up, a drum of cartridges turning through
   the feed way, and the chamber block with the weapon's name stamped on it.
   There is no title bar and no footer: the object is the interface. Each
   kind of round the character carries is one cartridge on the drum, its
   name and its count stamped on the case; an empty stack is a hollow case.
   The one in the feed way is the one a press loads (`load:<id>`); any other
   is brought round (`pick:<id>`). The round in the chamber is itself the
   press that draws it back out (`unload`). drive.mjs `bindBreech` turns the
   drum under the wheel, a drag and the arrow keys, and moves the two verbs
   with it.

   `sel` is the round in the feed way, `stage` where a load stands (`feed`:
   presented at the chamber's mouth, PF2e not yet heard from; `seat`: home,
   the bolt shut), `fresh` whether this draw is the breech rising, `fed` how
   many ms ago the round was presented: a redraw mid-feed (PF2e answers
   faster than the bolt travels) carries the travel on from there. */
const SHELL = (r, { count = true } = {}) => `<span class="gph-bshell"><i class="gph-brim"></i><span class="gph-bcase">${r?.img ? `<img src="${attr(r.img)}" alt="">` : KICON.round}${r ? `<b>${esc(r.short)}</b>` : ""}${r && count ? `<em>×${r.qty}</em>` : ""}</span><i class="gph-bneck"></i><i class="gph-btip"></i></span>`;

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
  const round = (r, i) => {
    const p = drumPose(i, at, n), on = i === at;
    return `<button type="button" class="gph-bround${on ? " is-sel" : ""}${r.qty > 0 ? "" : " is-out"}${r.on ? " on" : ""}" role="option" tabindex="-1" aria-selected="${on}" data-round="${attr(r.id)}" data-kit="${on ? "load" : "pick"}:${attr(r.id)}"${on && !(r.qty > 0) ? ' aria-disabled="true"' : ""} title="${attr(r.name)}" aria-label="${attr(t("GLRAIL.kit.chamber.roundSaid", { ammo: r.name, n: r.qty }))}" style="transform:${p.transform};opacity:${p.opacity};z-index:${p.z}${p.opacity > 0 ? "" : ";pointer-events:none"}">${SHELL(r)}</button>`;
  };
  return `
<div class="gph-kpanel is-ammo gph-breech${fresh ? " is-rising" : ""}${stage === "feed" && fed != null ? " is-fed" : ""}" data-breech data-tone="${attr(k.tone)}" data-n="${n}"${cur ? ` data-sel="${attr(cur.id)}"` : ""}${stage ? ` data-stage="${attr(stage)}"` : ""}${stage === "feed" && fed != null ? ` style="--gph-bfed:${-Math.max(0, Math.round(fed))}ms"` : ""}>
  <div class="gph-baction">
    <div class="gph-bchamber${full ? " is-full" : ""}${k.spent ? " is-spent" : ""}"><b class="gph-bstamp">${esc(k.weapon)}</b>${full
      ? `<button type="button" class="gph-bseat" data-kit="unload" title="${attr(t("GLRAIL.kit.chamber.unloadTitle", { ammo: k.loaded.name }))}" aria-label="${attr(t("GLRAIL.kit.chamber.unloadTitle", { ammo: k.loaded.name }))}">${SHELL({ ...k.loaded, qty: k.remaining }, { count: k.capacity > 1 })}</button>`
      : '<span class="gph-bseat"></span>'}<span class="gph-bghost" aria-hidden="true">${SHELL(null)}</span><i class="gph-bflash" aria-hidden="true"></i></div>
    <em class="gph-bsaid${full ? "" : " is-empty"}" data-refused="${attr(t("GLRAIL.kit.chamber.refused"))}"><span>${esc(full ? t("GLRAIL.kit.chamber.inSlot") : t("GLRAIL.kit.chamber.empty"))}</span></em>
    <div class="gph-bdrum" data-drum tabindex="0" role="listbox" aria-orientation="vertical" aria-label="${attr(t("GLRAIL.kit.chamber.drum"))}">${n ? list.map(round).join("") : `<p class="gph-dnone">${esc(t("GLRAIL.kit.chamber.noAmmo"))}</p>`}<i class="gph-bgate" aria-hidden="true"></i></div>
    <div class="gph-bbolt" aria-hidden="true"><i class="gph-bhandle"></i></div>
  </div>
  <div class="gph-bkeys">
    <ul class="gph-bread" aria-live="polite">${list.map((r, i) => `<li data-for="${attr(r.id)}"${i === at ? ' class="is-sel"' : ""}><b>${esc(r.name)}</b><em class="${r.qty > 0 ? "" : "is-out"}">${esc(r.qty > 0 ? t("GLRAIL.kit.chamber.reserve", { n: r.qty }) : t("GLRAIL.kit.chamber.out"))}</em></li>`).join("")}</ul>
    ${cur ? `<button type="button" class="gph-bload" data-loadpress data-kit="load:${attr(cur.id)}"${cur.qty > 0 ? "" : ' aria-disabled="true"'} title="${attr(t("GLRAIL.kit.chamber.loadTitle"))}"><kbd>${esc(t("GLRAIL.kit.chamber.enter"))}</kbd><span>${esc(t("GLRAIL.kit.chamber.load"))}</span><span class="gph-kc">${glyph(k.reload, t)}</span></button>` : ""}
    <button type="button" class="gph-kp is-lens gph-bx" data-act="close" aria-label="${attr(t("GLRAIL.close"))}">${KICON.x}</button>
  </div>
</div>`;
};

const FORMS = (f, t) => `
<div class="gph-kpanel is-forms" style="--n:${f.list.length}">
  <p class="gph-klead">${esc(t("GLRAIL.kit.forms.lead"))}</p>
  <ul class="gph-kwheel">${f.list.map((x, i) => `
    <li style="--i:${i}"><button type="button" class="gph-kform-c${x.on ? " on" : ""}" data-kit="${x.on ? "noop" : `form:${attr(x.key)}`}"${x.on ? ' aria-current="true"' : ""} title="${attr([x.name, x.traits.join(", ")].filter(Boolean).join(" · "))}">
      <span class="gph-kform-i">${x.img ? `<img src="${attr(x.img)}" alt="">` : KICON.wheel}</span><b>${esc(x.name)}</b><em>${esc([x.die, x.type].filter(Boolean).join(" "))}</em></button></li>`).join("")}</ul>
</div>`;

const TROPHIES = (k, t) => `
<div class="gph-kpanel is-trophies" data-tone="${attr(k.tone)}">
  ${k.blade ? `<div class="gph-kblade"><span>${esc(t(k.blade.chosen ? "GLRAIL.kit.quarry.arsenal" : "GLRAIL.kit.quarry.choose"))}</span>${k.blade.choices.map((c) => press(tog(k.blade.id, true, c.value), `<span>${esc(c.label)}</span>`, { on: c.on, cls: "is-chip" })).join("")}</div>` : ""}
  <ul class="gph-ktro">${k.trophies.map((x, i) => `
    <li class="gph-ktro-c" style="--i:${i}">${x.img ? `<img src="${attr(x.img)}" alt="">` : KICON.trophy}<b>${esc(x.name)}</b>
      <dl>${x.traits ? `<dt>${esc(t("GLRAIL.kit.quarry.traits"))}</dt><dd>${esc(x.traits)}</dd>` : ""}${x.damage ? `<dt>${esc(t("GLRAIL.kit.quarry.damage"))}</dt><dd>${esc(x.damage)}</dd>` : ""}${x.tradition ? `<dt>${esc(t("GLRAIL.kit.quarry.tradition"))}</dt><dd>${esc(x.tradition)}</dd>` : ""}</dl></li>`).join("") || `<li class="gph-dnone">${esc(t("GLRAIL.kit.quarry.noTrophies"))}</li>`}</ul>
  <div class="gph-kfoot">${k.claim ? press(`use:${k.claim.id}`, `<span>${esc(t("GLRAIL.kit.quarry.claim"))}</span>`, { cls: "is-chip" }) : ""}${k.reinforce ? press(`use:${k.reinforce.id}`, `<span>${esc(t("GLRAIL.kit.quarry.reinforce"))}</span>`, { cls: "is-chip" }) : ""}</div>
</div>`;

/* Panache's finishers, in full: one press each arms it (PF2e's own toggle),
   and the armed one says so. Without Panache they wait. */
const FINISHERS = (k, t) => `
<div class="gph-kpanel is-finishers" data-tone="${attr(k.tone)}">
  <ul class="gph-kfins">${k.finisher.list.map((f) => `<li>${press(k.finisher.id ? tog(k.finisher.id, !f.armed, f.value ?? "") : "noop", `<b>${esc(f.name)}</b><em>${esc(t(k.on ? (f.armed ? "GLRAIL.kit.panache.armedTag" : "GLRAIL.kit.panache.armTag") : "GLRAIL.kit.panache.needsTag"))}</em>`, {
    on: f.armed, cls: "is-fin", disabled: !k.on, title: t(k.on ? (f.armed ? "GLRAIL.kit.panache.armed" : "GLRAIL.kit.panache.arm") : "GLRAIL.kit.panache.needs", { name: f.name }) })}</li>`).join("")}</ul>
</div>`;

const MEDIC = (k, t) => `
<div class="gph-kpanel is-medic" data-tone="${attr(k.tone)}">
  <p class="gph-klead">${esc(t("GLRAIL.kit.monk.medicLead"))}</p>
  <ul class="gph-kpat">${k.medic.list.map((p) => `<li${p.immune ? ' class="is-immune"' : ""}>${p.img ? `<img src="${attr(p.img)}" alt="">` : ""}<b>${esc(p.name)}</b><em>${esc(t(p.immune ? "GLRAIL.kit.monk.immune" : "GLRAIL.kit.monk.ready"))}</em></li>`).join("")}</ul>
  <div class="gph-kfoot">${press(`use:${k.medic.id}`, `<span>${esc(t("GLRAIL.kit.monk.battleMedicine"))}</span>`, { cls: "is-chip", cost: k.medic.cost, t })}</div>
</div>`;

/** A panel's drawer, or null. `forms` is the weapon's wheel (kits/read.mjs
 *  formsOf), which only the forms panel takes; `breech` is where the chamber's
 *  panel stands (its round, its stage). The chamber's is `bare`: an object
 *  over the gauge, not a window. */
export function KITPANEL(k, panel, t, { forms = null, breech = {} } = {}) {
  if (panel === "forms" && forms) return { title: t("GLRAIL.kit.forms.name"), note: esc(forms.list.find((x) => x.on)?.name ?? ""), body: FORMS(forms, t) };
  if (!k) return null;
  if (panel === "ammo" && k.id === "chamber") return { title: k.weapon, note: esc(t("GLRAIL.kit.chamber.note", { n: k.remaining, max: k.capacity })), body: AMMO(k, t, breech), bare: true };
  if (panel === "trophies" && k.id === "quarry") return { title: t("GLRAIL.kit.quarry.caseName"), note: String(k.trophies.length), body: TROPHIES(k, t) };
  if (panel === "finishers" && k.id === "panache" && k.finisher?.list?.length) return { title: t("GLRAIL.kit.panache.finishers"), note: String(k.finisher.list.length), body: FINISHERS(k, t) };
  if (panel === "medic" && k.medic) return { title: t("GLRAIL.kit.monk.medic"), body: MEDIC(k, t) };
  return null;
}

/** A seat's glyph: the kit's mark, lit or not, and its word for a title. */
const SEAT_ICON = { chamber: "round", panache: "flame", ikons: "spark", quarry: "reticle", monk: "stance" };
export const SEATKIT = (s, t) => (s?.id ? `<span class="gph-skit${s.on ? " on" : ""}" data-tone="${attr(s.tone)}" title="${attr(t(`GLRAIL.kit.seat.${s.id}.${s.on ? "on" : "off"}`, { word: s.word ?? "" }))}">${KICON[SEAT_ICON[s.id]] ?? ""}</span>` : "");


/* ── Panache's hero beat ──────────────────────────────────────────
   For under a second a Panache moment breaks out of the rail (RULES 11) as
   the gauge's own parts scaled up, then collapses back into it: a type slab
   stamped on the 115° cut, Precise Strike's numeral at size, and on a
   finisher that lands a tone slash across the rail, the word FINISHER and the
   finisher's full name. Never a prop, never at rest, and never pressed
   (`aria-hidden`): the gauge holds the state. `kind` is full, brief or
   release (kits/panache.mjs HERO_KINDS); `was` the kit before, which names
   the finisher that was armed. The flame at size is kits/flame.mjs's canvas,
   aimed at `.gph-panhwick`. */
export const PANACHE_HERO = (kind, k, t, { was = null } = {}) => {
  const fin = kind === "release" ? (was?.finisher?.list ?? []).find((f) => f.armed)?.name ?? null : null;
  const word = kind === "release" ? t("GLRAIL.kit.panache.finisherWord") : t("GLRAIL.kit.panache.name");
  const precise = k?.precise ?? was?.precise ?? null;
  return `
<div class="gph-panhero" data-hero="${attr(kind)}" data-tone="${attr(k?.tone ?? "ember")}" aria-hidden="true">
  <div class="gph-panhin">
    ${kind === "release" ? '<i class="gph-panhslash"></i><i class="gph-panhslash is-thin"></i>' : ""}
    <div class="gph-panhslab"><i class="gph-panhwick"></i><b class="gph-panhword">${esc(word)}</b>${kind === "brief" ? `<em class="gph-panhturn"><b>1</b><span>${esc(t("GLRAIL.kit.panache.turnWord"))}</span></em>` : ""}</div>
    ${fin ? `<span class="gph-panhname">${esc(fin)}</span>` : ""}
    ${precise && kind !== "brief" ? `<span class="gph-panhnum"><span>${esc(t("GLRAIL.kit.panache.precise"))}</span><b><i>+${precise}</i></b></span>` : ""}
  </div>
</div>`;
};
