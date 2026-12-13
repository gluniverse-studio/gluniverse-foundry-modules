/** The die occupies centre stage until it lands. The tally takes its
 * place, then a compact result leaves the board clear during the hold. */
import { dieRose, rosePose } from "../../critical/die-rose.mjs";
import { irisBand } from "../../critical/iris-band.mjs";
import { DEGREES, portraitScore } from "../timeline.mjs";
import { FRAGMENT } from "./fragment.mjs";

export const I18N_DYNAMIC = [
  ...DEGREES.flatMap((key) => [`GLSR.degree.${key}`, `GLSR.defender.${key}`]),
  "GLSR.fortune.fortune", "GLSR.fortune.misfortune",
];

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const signed = (n) => (n < 0 ? "−" : "+") + Math.abs(n);
const clamp = (v) => Math.min(1, Math.max(0, v));
const write = (el, value) => { if (el.textContent !== String(value)) el.textContent = String(value); };

function portrait(actor) {
  return actor.img ? `<img src="${esc(actor.img)}" alt="" draggable="false">` : "";
}

function lane(m, i, { t }, defender, solo) {
  const a = m.actor;
  const roll = esc(t("GLSR.action.roll"));
  return `<article class="glsr-lane" data-roll="${i}" aria-label="${esc(a.name)}">
    <div class="glsr-portrait">${portrait(a)}${solo && a.img ? '<canvas width="1" height="1" aria-hidden="true"></canvas>' : ""}</div>
    <div class="glsr-actor"><b>${esc(a.name)}</b><span>${esc(a.title)}</span></div>
    ${defender ? `<div class="glsr-defender">${portrait(defender.actor)}<span>${esc(t("GLSR.label.against"))} <b>${esc(defender.actor.name)}</b> · ${esc(defender.statistic)}</span></div>` : ""}
    <div class="glsr-arithmetic">
      ${solo ? '<div class="glsr-wings" aria-hidden="true"><i></i><i></i></div><canvas class="glsr-rose" aria-hidden="true"></canvas>' : ""}
      <div class="glsr-bearing"><div class="glsr-anchor"></div>
        <button type="button" tabindex="-1" aria-label="${roll}" class="glsr-pick-die" data-action="throw"></button>
      </div>
      <div class="glsr-figures"><span class="glsr-caption"></span><strong></strong></div>
      <div class="glsr-threshold"><span>${esc(t("GLSR.dc"))}</span><b></b></div>
      <div class="glsr-ruler" aria-hidden="true"><i></i></div>
    </div>
    <div class="glsr-result" role="status"><div class="glsr-decision"></div><div class="glsr-margin"></div></div>
    <div class="glsr-tray">
      <details class="glsr-adjust"><summary>${esc(t("GLSR.label.adjust"))}</summary><div class="glsr-mods"></div></details>
      <span class="glsr-step"></span>
      <button type="button" data-action="throw">${roll}</button>
      <button type="button" data-action="reroll" hidden>${esc(t("GLSR.action.reroll"))}</button>
    </div>
  </article>`;
}

/** Project only the beats already reached. The same projection handles a
 * backward seek, a late packet and a replacement Hero Point throw. */
export function readout(m, ms, beats, running) {
  const landed = ms >= beats.land;
  const done = ms >= beats.degree;
  const sealed = !!m.sealed;
  const known = m.dc.mode === "shown" || (!sealed && m.dc.mode === "hidden" && ms >= beats.dcReveal);
  const dc = known ? m.dc.value : null;
  const total = !sealed && landed ? (done ? m.roll.total ?? running : running) : null;
  return {
    dc, total, sealed: sealed && landed,
    natural: landed && !sealed ? m.roll.natural : null,
    dropped: !sealed && ms >= beats.fortune ? m.roll.dropped : null,
    degree: done && !sealed ? m.degree : null,
    margin: done && total != null && dc != null ? total - dc : null,
    reroll: done && !sealed && !!m.canReroll && ms < beats.out,
  };
}

// The number and die trade places after the natural is readable. Give
// the verdict its own beat before reducing the result to a single line.
export function composition(ms, beats, motion) {
  const span = motion || 1;
  const progress = (when, length) => {
    if (motion < 1) return Number(ms >= when);
    const x = clamp((ms - when) / (length * span));
    return x * x * (3 - 2 * x);
  };
  return {
    seat: progress(beats.land + 180 * span, 410),
    fold: progress(beats.hold + 700 * span, 460),
  };
}

function mount(ctx) {
  const { request, back, anime, i18n, motion } = ctx;
  const { t, f } = i18n;
  const { rolls, defender } = request;
  const check = rolls[0].request;
  const title = check.title || check.check || check.kind;
  const meta = [...new Set([check.check, check.kind, ...(check.traits ?? []), rolls[0].formula])].filter((v) => v && v !== title);
  back.innerHTML = `<section class="glsr-stage" style="--glsr-rows:${rolls.length}">
    <div class="glsr-heading"><b>${esc(title)}</b>
      <span>${esc(meta.join(" · "))}</span>
      <strong role="status"></strong></div>
    ${rolls.map((m, i) => lane(m, i, i18n, defender, rolls.length === 1)).join("")}
  </section>`;
  const stage = back.firstElementChild;
  const solo = rolls.length === 1;
  stage.dataset.solo = solo ? "1" : "0";
  const subject = stage.querySelector(".glsr-portrait");
  const rose = dieRose(stage.querySelector(".glsr-rose"), ctx.iris?.isPC !== false);
  const iris = irisBand(subject, subject.querySelector("img"), ctx.iris);
  const resize = new ResizeObserver(() => stage.toggleAttribute("data-overflow", stage.offsetHeight + 100 > back.clientHeight));
  resize.observe(stage);
  resize.observe(back);
  const summary = stage.querySelector(".glsr-heading strong");
  function closeModifiers(event) {
    for (const row of rows) if (row.adjust.open && !row.adjust.contains(event.target)) row.adjust.open = false;
  }
  function closeOnEscape(event) {
    if (event.key !== "Escape") return;
    for (const row of rows) {
      if (!row.adjust.open) continue;
      event.stopPropagation();
      row.adjust.open = false;
      row.adjust.querySelector("summary").focus();
    }
  }
  const rows = [...stage.querySelectorAll(".glsr-lane")].map((el) => {
    const q = (s) => el.querySelector(s);
    return {
      el, anchor: q(".glsr-anchor"), adjust: q(".glsr-adjust"), dieButton: q(".glsr-pick-die"),
      caption: q(".glsr-caption"), value: q(".glsr-figures strong"),
      threshold: q(".glsr-threshold"), dc: q(".glsr-threshold b"), ruler: q(".glsr-ruler"),
      decision: q(".glsr-decision"), detail: q(".glsr-margin"), mods: q(".glsr-mods"), tally: q(".glsr-step"),
      roll: q('.glsr-tray [data-action="throw"]'), reroll: q('[data-action="reroll"]'),
    };
  });

  function modifiers(row, m) {
    row.adjust.hidden = !m.mods.length;
    const active = row.mods.ownerDocument.activeElement;
    const index = row.mods.contains(active) ? active.dataset.mod : null;
    const top = row.mods.scrollTop;
    row.mods.innerHTML = m.mods.map((mod, i) =>
      `<button type="button" data-mod="${i}" aria-pressed="${!!mod.enabled}" ${mod.optional === false ? "disabled" : ""}>
        <span>${esc(mod.label)}</span><b>${signed(mod.value)}</b></button>`).join("");
    row.mods.scrollTop = top;
    if (index != null) row.mods.children[index]?.focus({ preventScroll: true });
  }

  function paint(row, m, view, step, pending) {
    const { natural, dropped, degree, total, dc, sealed, margin } = view;
    const key = DEGREES[degree];
    const fortune = m.roll.fortune;
    const showDc = m.dc.mode === "shown" || m.dc.mode === "hidden";
    row.threshold.hidden = !showDc || (sealed && dc == null);
    write(row.dc, dc ?? "?");
    write(row.caption, sealed ? t("GLSR.sealed.title") : t(total == null ? "GLSR.label.modifier" : "GLSR.label.total"));
    write(row.value, sealed ? "?" : total ?? signed(m.modTotal));
    row.ruler.hidden = dc == null || total == null;
    // Centre notch = DC. The two ends are the ±10 degree boundaries.
    row.ruler.style.setProperty("--glsr-progress", (total == null ? 0 : clamp((total - dc + 10) / 20)) * 100 + "%");
    row.el.toggleAttribute("data-landed", total != null || sealed);
    row.el.toggleAttribute("data-verdict", !!key);
    row.el.toggleAttribute("data-pending", pending);
    if (!pending) row.adjust.open = false;
    let label = "";
    if (sealed) label = t("GLSR.sealed.note");
    else if (key) label = t(`GLSR.degree.${key}`);
    else if (natural != null) label = f("GLSR.natural", { n: natural });
    else if (fortune) label = t(`GLSR.fortune.${fortune}`);
    else if (!showDc && m.dc.mode === "none") label = t("GLSR.label.noDc");
    write(row.decision, label);
    const detail = [];
    if (key && natural != null) {
      detail.push(f("GLSR.natural", { n: natural }));
      if (m.modTotal) detail.push(signed(m.modTotal));
    }
    if (dropped != null) detail.push(f("GLSR.dice.dropped", { n: dropped }));
    if (margin != null) detail.push(margin === 0 ? t("GLSR.margin.met") : f(margin < 0 ? "GLSR.margin.short" : "GLSR.margin.by", { n: Math.abs(margin) }));
    if (defender && key) detail.push(t(`GLSR.defender.${key}`));
    write(row.detail, detail.join(" · "));
    row.dieButton.hidden = row.roll.hidden = !pending;
    row.reroll.hidden = !view.reroll;
    let tally = "";
    let n = 0;
    [...row.mods.children].forEach((btn, i) => {
      const mod = m.mods[i];
      if (mod.enabled && mod.value !== 0) n++;
      const counted = mod.enabled && mod.value !== 0 && n <= step;
      btn.disabled = !pending || mod.optional === false;
      btn.classList.toggle("is-counted", counted);
      if (counted && n === step) tally = mod.label + " " + signed(mod.value);
    });
    write(row.tally, sealed || key ? "" : tally);
    row.view = view;
  }

  function update(m, i) {
    const row = rows[i];
    modifiers(row, m);
    paint(row, m, { dc: m.dc.mode === "shown" ? m.dc.value : null }, 0, true);
  }
  rolls.forEach(update);
  const doc = stage.ownerDocument;
  doc.addEventListener("pointerdown", closeModifiers, true);
  doc.addEventListener("keydown", closeOnEscape, true);
  if (ctx.iris?.isPC === false) stage.dataset.npc = "1";
  let previousFold;
  // Interpolate the visible parts between the two real layouts. Measure
  // once when the shutter closes, never during the stationary hold.
  let moves = [];
  function foldSolo(fold) {
    const compact = fold > .32;
    const wasCompact = stage.classList.contains("is-settled");
    const progress = clamp((fold - .32) / .68);
    if (compact !== wasCompact || (compact && progress < 1 && !moves.length)) {
      for (const { el } of moves) {
        el.style.removeProperty("translate");
        el.style.removeProperty("scale");
      }
      moves = [];
      const els = [...stage.querySelectorAll(".glsr-figures,.glsr-threshold,.glsr-anchor")];
      if (compact && progress < 1) stage.classList.remove("is-settled");
      const from = compact && progress < 1 ? els.map(el => el.getBoundingClientRect()) : [];
      stage.classList.toggle("is-settled", compact);
      moves = from.flatMap((a, i) => {
        const el = els[i], b = el.getBoundingClientRect();
        if (!a.width || !b.width) return [];
        return [{ el, dx: a.x - b.x + (a.width - b.width) / 2, dy: a.y - b.y + (a.height - b.height) / 2,
          scale: a.width / b.width, centred: el.matches(".glsr-figures,.glsr-threshold") }];
      });
    }
    for (const { el, dx, dy, scale, centred } of moves) {
      const k = 1 - progress;
      const origin = centred ? "-50%" : "0%";
      el.style.translate = `calc(${origin} + ${dx * k}px) calc(${origin} + ${dy * k}px)`;
      el.style.scale = String(1 + (scale - 1) * k);
    }
    if (progress === 1) {
      for (const { el } of moves) {
        el.style.removeProperty("translate");
        el.style.removeProperty("scale");
      }
      moves = [];
    }
  }
  const arrive = anime.createTimeline({ autoplay: false });
  if (motion > 0) {
    arrive.add(stage, { opacity: [0, 1], duration: 360, ease: "outQuad" }, 0);
    if (motion >= 1) rows.forEach(({ el }, i) => {
      if (rows.length > 1) {
        arrive.add(el, { translateX: [-48, 0], opacity: [0, 1], duration: 460, ease: "outExpo" }, i * 62);
        return;
      }
      const controls = el.querySelectorAll(".glsr-arithmetic,.glsr-tray,.glsr-result");
      const actor = el.querySelector(".glsr-actor");
      arrive.add(actor, { opacity: [0,1], translateX: [66,0], duration: 300, ease: "outExpo" }, 410);
      el.querySelectorAll(".glsr-wings i").forEach((wing, side) => {
        arrive.add(wing, { scaleX: [0,1], duration: 335, ease: "outQuart" }, 605 + side * 33);
      });
      arrive.set(controls, { opacity: 0 }, 0)
        .add(controls, { opacity: [0,1], translateY: [18,0], duration: 400, ease: "outExpo" }, 490);
      arrive.add(stage.querySelector(".glsr-heading"), { opacity: [0,1], translateX: [-66,0], duration: 300 }, 360);
    });
  }

  return {
    arrive: {
      seek(ms) {
        arrive.seek(ms);
        rose?.seek(rosePose(ms - 480, 450, ms - 590, motion));
        iris?.seek(motion < 1 ? 24 : Math.min(24, ms * .03));
      },
      revert() { arrive.revert(); },
    },
    update,
    destroy() {
      doc.removeEventListener("pointerdown", closeModifiers, true);
      doc.removeEventListener("keydown", closeOnEscape, true);
      iris?.destroy();
      rose?.destroy();
      resize.disconnect();
      ctx.root.style.removeProperty("--glsr-fold");
    },
    dieAnchor(i) {
      const seat = rows[i].anchor;
      const { x, y, width, height } = seat.getBoundingClientRect();
      if (rows[i].adjust.open || y + height < 0 || y > back.clientHeight) return { x: -999, y: -999, size: 1 };
      const m = rolls[i];
      const many = m.roll.fortune || m.diceSpec?.length > 1;
      return { x: x + width / 2, y: y + height / 2, size: Math.min(width, height) * (many ? 0.48 : 0.93) };
    },
    throwTimeline(b, m, i) {
      const row = rows[i];
      row.last = null;
      modifiers(row, m);
      const tl = anime.createTimeline({ autoplay: false });
      if (motion >= 1) {
        const duration = Math.round(360 * motion);
        if (solo) {
          // Pull the portrait into a narrow exposure while the die climbs.
          // Release it just before the six-frame print and the contact.
          const art = row.el.querySelector(".glsr-portrait canvas");
          if (art) {
            tl.add(art, { clipPath: ["inset(0% 0%)","inset(31% 0%)"], duration, ease: "inOutQuart" }, 0)
              .add(art, { clipPath: ["inset(31% 0%)","inset(0% 0%)"], duration: duration * .55, ease: "outExpo" }, b.land - duration * .74);
          }
          if (b.dcReveal != null) tl.add(row.dc, { translateY: [-13,0], opacity: [0,1], duration: duration * .6 }, b.dcReveal);
        }
        for (const beat of b.tally) tl.add(row.value, { translateY: [6, 0], duration: duration * 0.8, ease: "outExpo" }, beat);
        tl.add(row.decision, { scale: [1.36, 1], duration, ease: "outExpo" }, b.degree);
        tl.add(row.value, { scale: [1.19, 1], duration: duration * .8, ease: "outExpo" }, b.degree);
        const wings = row.el.querySelectorAll(".glsr-wings i");
        if (wings.length) {
          for (const hit of [b.land, b.degree]) {
            tl.add(wings, { scaleX: [1.13,1], duration: duration * .78, ease: "outExpo" }, hit);
          }
        }
        tl.add(row.el.querySelector(".glsr-result"), {
          clipPath: ["inset(0% 50% 0% 50%)", "inset(0% 0% 0% 0%)"], duration: 6 * 1000 / 30 * motion, ease: "outExpo"
        }, b.degree);
      }
      if (motion) tl.add(row.el, { opacity: [1, 0], duration: b.end - b.out, ease: "inQuad" }, b.out);
      return tl;
    },
    frame(ms, { model, beats, index, running, step }) {
      const row = rows[index];
      const pose = composition(ms, beats, motion);
      iris?.seek(pose.fold > 0 && motion >= 1 ? Math.min(36, 29 + pose.fold * 22) : portraitScore(ms, beats, motion));
      if (rose) {
        const landed = ms >= beats.land && !model.sealed;
        const degree = ms >= beats.degree && landed ? model.degree : null;
        const contact = degree == null ? beats.land : beats.degree;
        const beat = rosePose(ms, beats.land, ms - contact, motion);
        rose.seek(beat, landed ? model.roll.natural : 0, degree);
        if (row.flash !== beat.flash) {
          row.el.style.setProperty("--glsr-strike", String(beat.flash));
          row.flash = beat.flash;
        }
      }
      row.fold = pose.fold;
      if (row.seat !== pose.seat) {
        row.el.style.setProperty("--glsr-seat", pose.seat);
        row.el.style.setProperty("--glsr-lift", Math.sin(pose.seat * Math.PI));
        row.seat = pose.seat;
      }
      const stamp = [step, ...[beats.land, beats.fortune, beats.dcReveal, beats.degree, beats.out].map((at) => ms >= at)].join();
      if (stamp === row.last) return;
      row.last = stamp;
      paint(row, model, readout(model, ms, beats, running), step, false);
    },
    after() {
      // Collapse the whole cast together. A player still choosing a modifier
      // keeps their buttons in place while somebody else resolves.
      // Derive the contraction from the last roll's reveal, including
      // after a seek. Never let the dice follow a separate CSS clock.
      const fold = Math.min(...rows.map((row) => row.fold ?? 0));
      if (fold !== previousFold) {
        ctx.root.style.setProperty("--glsr-fold", String(fold));
        if (solo) foldSolo(fold);
        else stage.classList.toggle("is-settled", fold === 1);
        previousFold = fold;
      }
      if (rows.length < 2) return;
      const known = rows.filter((r) => r.view.degree != null);
      const sealed = rows.filter((r) => r.view.sealed);
      const n = rows.length;
      write(summary, known.length === n ? f("GLSR.summary.succeed", { ok: known.filter((r) => r.view.degree >= 2).length, n })
        : sealed.length ? f("GLSR.summary.sealed", { n: sealed.length }) : "");
    },
  };
}

export default { mount, fragment: FRAGMENT };
