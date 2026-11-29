/**
 * The Tension Clock's screen overlay: everything a roll draws that is not the
 * HUD and not a die.
 *
 * Two fixed, click-through layers on the page (`TN_LAYERS` in const.mjs):
 *
 *   under the HUD   the veil that dims the table, the band a Clearing is
 *                   thrown on, and the Clearing's call-out on the band's left;
 *   over the dice   the small call-out a Risky roll lands with, under the dial.
 *
 * The HUD is between them and the 3D dice just above it, so the dice leap out
 * of the dial, over the band, and the small call-out is never under a die.
 * Nothing here is inside the HUD's own element: that element is transformed,
 * which would make it the containing block of anything `position: fixed`.
 *
 * Everything moves on this module's own clock (requestAnimationFrame and
 * `performance.now`), never a CSS animation, so a call-out stays in step with
 * the dice that caused it at any motion scale. The band is drawn in 1080-high
 * units and scaled to the viewport, as the dice's own band is.
 *
 * DOM only: no `game`, no settings, no hooks. Text is handed in, already
 * localized. Styles: styles/clocks-tracker-tension.css (root `.gltn-fx`).
 */

import { TN_LAYERS } from "./const.mjs";

/** The veil's opacity at each stage of a Clearing, and the band's cut (tan 25°). */
const VEIL = Object.freeze({ lift: 0.18, band: 0.42, thrown: 0.62 });
const CUT = 0.466;
/** How long each piece takes (ms, before the motion scale). */
export const OVERLAY_TIMING = Object.freeze({
  veilIn: 300,        // the table dims as the dice lift
  bandIn: 420,        // the band cuts in from the right
  resultIn: 260,      // the Clearing's verdict replaces "Clearing"
  bandOut: 500,       // the band leaves with the dice
  miniIn: 200,        // the small call-out
  miniOut: 250
});

const smooth = (u) => u * u * (3 - 2 * u), cubicOut = (u) => 1 - (1 - u) ** 3, cubicIn = (u) => u ** 3;

function callEl(doc, cls) {
  const el = doc.createElement("div");
  el.className = `gltn-callout ${cls}`;
  el.innerHTML = '<div class="gltn-callout-eyebrow"><b></b><span></span></div><div class="gltn-callout-slab"></div><div class="gltn-callout-sub"></div>';
  return el;
}

/**
 * Make the overlay. `motion()` is the suite's motion scale for the HUD (0 =
 * everything lands at once). `ghost` is the word written across the band.
 */
export function createTensionOverlay({ doc = document, motion = () => 1, ghost = "" } = {}) {
  const win = doc.defaultView;
  const under = doc.createElement("div");
  under.className = "gltn-fx gltn-fx-under";
  under.style.zIndex = String(TN_LAYERS.under);
  under.innerHTML = '<div class="gltn-veil"></div><div class="gltn-fxscale"><div class="gltn-band"><div class="gltn-band-ghost"></div></div></div>';
  const veilEl = under.querySelector(".gltn-veil"), scaleEl = under.querySelector(".gltn-fxscale"), bandEl = under.querySelector(".gltn-band");
  under.querySelector(".gltn-band-ghost").textContent = ghost;
  const big = callEl(doc, "is-big");
  scaleEl.appendChild(big);

  const over = doc.createElement("div");
  over.className = "gltn-fx gltn-fx-over";
  over.style.zIndex = String(TN_LAYERS.over);
  const mini = callEl(doc, "is-mini");
  over.appendChild(mini);
  doc.body.append(under, over);

  let K = 1, bandH = 340, floor = [0, 0], miniScale = 1, destroyed = false, raf = 0, miniT = 0;
  const anims = new Set();
  const k = () => { let v = 1; try { v = Number(motion?.() ?? 1); } catch { v = 1; } return Number.isFinite(v) ? Math.max(0, Math.min(4, v)) : 1; };

  /* ── the clock ── */
  function pump() {
    if (raf || !anims.size || destroyed) return;
    raf = win.requestAnimationFrame(() => {
      raf = 0;
      const now = win.performance.now();
      for (const a of [...anims]) {
        const u = a.dur <= 0 ? 1 : Math.min(1, (now - a.t0) / a.dur);
        try { a.fn?.(u); } catch (e) { console.warn("Tension Clock | overlay", e); }
        if (u >= 1) { anims.delete(a); a.done?.(); }
      }
      pump();
    });
  }
  /** Run `fn(u)` over `ms` (already scaled). `tag` lets a later move drop it. */
  function tween(ms, fn, done, tag = "") {
    if (destroyed) return;
    if (ms <= 0) { fn?.(1); done?.(); return; }
    anims.add({ t0: win.performance.now(), dur: ms, fn, done, tag }); pump();
  }
  const after = (ms, done, tag) => tween(ms, null, done, tag);
  const drop = (tag) => { for (const a of [...anims]) if (a.tag === tag) anims.delete(a); };

  /* ── the pieces ── */
  const veil = (o) => { veilEl.style.opacity = String(o); };
  const applyScale = () => { scaleEl.style.transform = `${floor[0] || floor[1] ? `translate(${floor[0]}px,${floor[1]}px) ` : ""}scale(${K})`; };
  const bandIn = (u) => { const from = (1 - u) * (win.innerWidth / K + 170); bandEl.style.opacity = "1"; bandEl.style.clipPath = `polygon(${from}px 0, 100% 0, 100% 100%, ${from - bandH * CUT}px 100%)`; };
  const bandOut = (u) => { const to = (1 - u) * (win.innerWidth / K + 170); bandEl.style.clipPath = `polygon(0 0, ${to}px 0, ${to - bandH * CUT}px 100%, 0 100%)`; };
  function setCall(el, { eyebrow = "", text = "", red = false, sub = "" } = {}) {
    el.querySelector(".gltn-callout-eyebrow span").textContent = eyebrow;
    el.querySelector(".gltn-callout-slab").textContent = text;
    el.querySelector(".gltn-callout-sub").textContent = sub;
    el.classList.toggle("is-red", !!red);
    el.style.visibility = "visible";
  }
  const miniBase = () => `translateX(-50%) scale(${miniScale})`;
  const callIn = (el, u, small) => {
    const e = cubicOut(u);
    el.style.opacity = String(Math.min(1, u * 4));
    el.style.clipPath = `inset(-20px ${(1 - e) * 100}% -20px -20px)`;
    el.style.transform = small ? `${miniBase()} translateX(${(1 - e) * -14}px)` : `translateX(${(1 - e) * -30}px)`;
  };
  const callOut = (el, u, small) => {
    el.style.opacity = String(1 - u);
    el.style.transform = small ? `${miniBase()} translateX(${u * -10}px)` : `translateX(${u * -24}px)`;
    if (u >= 1) el.style.visibility = "hidden";
  };

  /** Where the band is (`createTensionDice().band()`, viewport CSS px), or the approved default. */
  function layout(band = null) {
    K = win.innerHeight / 1080;
    const b = band ?? { top: (0.525 * 1080 - 170) * K, height: 340 * K, centreY: 0.525 * 1080 * K };
    bandH = b.height / K;
    scaleEl.style.width = `${win.innerWidth / K}px`;
    Object.assign(bandEl.style, { top: `${b.top / K}px`, height: `${bandH}px` });
    Object.assign(big.style, { left: "150px", top: `${b.centreY / K - 62}px` });
    applyScale();
  }
  /** Take the Clearing's 2D away at once. */
  function resetBand() {
    drop("band");
    veil(0); bandEl.style.opacity = "0"; bandEl.style.clipPath = "none"; big.style.visibility = "hidden";
  }

  function miniOut(done = null) {
    drop("mini"); win.clearTimeout(miniT);
    if (mini.style.visibility === "hidden") { done?.(); return; }
    tween(OVERLAY_TIMING.miniOut * k(), (u) => callOut(mini, u, true), () => done?.(), "mini");
  }

  layout();
  resetBand();
  mini.style.visibility = "hidden";

  return {
    layout,
    /** The band shakes with the dice on it (the dice's RECOIL `floorX`, `floorY`). */
    recoil(x = 0, y = 0) { if (x === floor[0] && y === floor[1]) return; floor = [x, y]; applyScale(); },

    /**
     * A Clearing lifts: the table dims, then the band cuts in with its name.
     * `bandAt` is when the dice clear the HUD (ms from now, the dice's own schedule).
     */
    clearingLift({ band = null, bandAt = 340, call = {} } = {}) {
      const m = k();
      resetBand(); layout(band);
      tween(OVERLAY_TIMING.veilIn * m, (u) => veil(VEIL.lift * smooth(u)), null, "band");
      after(bandAt, () => {
        setCall(big, call);
        tween(OVERLAY_TIMING.bandIn * m, (u) => { bandIn(cubicOut(u)); veil(VEIL.lift + (VEIL.band - VEIL.lift) * u); callIn(big, Math.max(0, u * 1.5 - 0.5), false); }, null, "band");
      }, "band");
    },
    /** The dice are in the air over the band: the table dims further until they rest (`ms` from now). */
    clearingThrow(ms = 0) { tween(Math.max(0, ms), (u) => veil(VEIL.band + (VEIL.thrown - VEIL.band) * u), null, "band"); },
    /** The dice are at rest: the verdict takes the call-out. */
    clearingResult(call = {}) {
      setCall(big, call);
      tween(OVERLAY_TIMING.resultIn * k(), (u) => callIn(big, u, false), null, "band");
    },
    /** The dice leave: the band, the veil and the call-out go with them. */
    clearingExit() {
      const v0 = Number(veilEl.style.opacity) || 0;
      drop("band");
      tween(OVERLAY_TIMING.bandOut * k(), (u) => { bandOut(cubicIn(u)); veil(v0 * (1 - u)); callOut(big, Math.min(1, u * 2), false); }, resetBand, "band");
    },
    resetBand,

    /**
     * The small call-out, centred under the point (x, y) (viewport CSS px) at
     * `scale`. With `hold` (ms, not scaled: it is reading time) it leaves by
     * itself and the returned promise resolves when it has; without, it stays
     * until `miniOut()`.
     */
    mini(call = {}, { x = win.innerWidth / 2, y = 0, scale = 1, hold = null } = {}) {
      drop("mini"); win.clearTimeout(miniT);
      miniScale = scale;
      Object.assign(mini.style, { left: `${x}px`, top: `${y}px` });
      setCall(mini, call);
      callIn(mini, 0, true);
      tween(OVERLAY_TIMING.miniIn * k(), (u) => callIn(mini, u, true), null, "mini");
      if (hold == null) return Promise.resolve();
      return new Promise((resolve) => { miniT = win.setTimeout(() => miniOut(resolve), Math.max(0, hold)); });
    },
    miniOut,

    /** The GM hid the clock from this viewer: nothing of it is drawn. */
    setHidden(hidden) { under.classList.toggle("is-off", !!hidden); over.classList.toggle("is-off", !!hidden); },
    /** Whether anything is on screen or on its way. */
    get busy() { return anims.size > 0; },
    elements: { under, over, band: bandEl, big, mini, veil: veilEl },
    destroy() {
      destroyed = true;
      win.cancelAnimationFrame(raf); win.clearTimeout(miniT); anims.clear();
      under.remove(); over.remove();
    }
  };
}
