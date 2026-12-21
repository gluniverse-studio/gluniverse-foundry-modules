import { SUITE_ID, warn } from "./const.mjs";
import { defaultStatistic, statisticsOf } from "./pf2e-initiative.mjs";

const t = key => game.i18n.localize("GLUNI.Player." + key);
const busy = new Map();
const signed = n => n >= 0 ? "+" + n : String(n);

export function eligible(c) {
  const mode = c.getFlag(SUITE_ID, "init.visibility");
  return c.actor?.isOwner && c.actor.initiative && !c.defeated && !c.hidden && !c.token?.hidden &&
    mode !== "hidden" && mode !== "mystery" && !c.getFlag(SUITE_ID, "vr.bossTurn");
}

export function participant(combat, actor, token) {
  const matches = Array.from(combat?.combatants ?? []).filter(c => c.actor === actor &&
    (!token?.id || !c.tokenId || c.tokenId === token.id) && eligible(c));
  return matches.length === 1 ? matches[0] : null;
}

const inIntro = combat => !!combat?.getFlag(SUITE_ID, "ci.state");
const allowed = actor => game.system.id === "pf2e" && !game.user.isGM && actor?.isOwner && actor.initiative;

// PF2e's default roll starts the write without awaiting it. Own that last step
// so both surfaces stay locked until the encounter has accepted the result.
export async function act(actor, combat, c, event, slug) {
  const valid = () => allowed(actor) && game.combat === combat &&
    (!c || (combat?.combatants.get(c.id) === c && c.actor === actor && eligible(c) && c.initiative == null));
  if (!valid() || inIntro(combat) || (!slug && !c)) return;
  const active = busy.get(actor.uuid);
  if (active) {
    // A closed native select sends a change for each arrow key. Keep the
    // latest choice while the previous update is travelling to Foundry.
    if (slug && active.selecting) active.next = slug;
    return;
  }
  const job = { selecting: !!slug, next: slug };
  busy.set(actor.uuid, job);
  refresh(actor);
  try {
    if (slug) {
      while (job.next && valid() && !inIntro(combat)) {
        const choice = job.next;
        job.next = null;
        if (choice === "perception" || Object.hasOwn(actor.skills, choice)) {
          await actor.update({ "system.initiative.statistic": choice });
        }
      }
      return;
    }
    const init = actor.initiative;
    const result = await init.roll({ combatant: c, event, updateTracker: false });
    // A dialog opened before the intro may finish while its slot is still waiting.
    const intro = combat.getFlag(SUITE_ID, "ci.state");
    const waiting = intro?.slots?.some(s => s.combatantId === c.id && !s.throw);
    if (result && valid() && (!intro || (waiting && ["intro", "rolling"].includes(intro.phase)))) {
      await combat.setInitiative(c.id, result.roll.total, init.statistic.base?.slug);
    }
  } catch (error) {
    warn("Player initiative", error);
    ui.notifications.warn(t("Error"));
  } finally {
    busy.delete(actor.uuid);
    refresh(actor);
  }
}

function refresh(actor) {
  for (const el of document.querySelectorAll(".glpi")) {
    if (el.dataset.actor === actor.uuid) el.sync?.();
  }
}

// Five columns per glyph, one hexadecimal byte for each row.
const glyphs = ["0e11131519110e","040c040404040e","0e11010204081f","1e01010e01011e",
  "02060a121f0202","1f10101e01011e","0e10101e11110e","1f010204080808","0e11110e11110e",
  "0e11110f01010e","0004041f040400","0000001f000000"];
function matrix(value) {
  const width = value.length * 24 - 4;
  let dots = "";
  for (const [i, ch] of [...value].entries()) {
    const glyph = glyphs["0123456789+-".indexOf(ch)];
    if (!glyph) return value;
    for (let y = 0; y < 7; y++) {
      const row = parseInt(glyph.slice(2*y, 2*y+2), 16);
      for (let x = 0; x < 5; x++) if (row & (16 >> x)) {
        dots += '<circle cx="' + (2+i*24+x*4) + '" cy="' + (2+y*4) + '" r="1.55"/>';
      }
    }
  }
  return '<svg width="' + width + '" height="28" viewBox="0 0 ' + width + ' 28" fill="currentColor">' + dots + '</svg>';
}

function control(actor, combat, c, tracker, previous) {
  if (previous?.matchesRoll?.(actor, combat, c)) {
    previous.sync();
    return previous;
  }
  const el = document.createElement("div");
  el.matchesRoll = (a, encounter, entry) => a === actor && combat === encounter && entry === c;
  el.className = "glpi";
  el.dataset.actor = actor.uuid;
  el.innerHTML = '<div class="glpi-head"><strong></strong><span></span></div>' +
    '<div class="glpi-line"><label><span></span><b></b><select></select></label>' +
    '<button type="button"><i class="fa-solid fa-dice-d20"></i><span></span></button></div>';
  const select = el.querySelector("select"), button = el.querySelector("button");
  el.querySelector("strong").textContent = t("Title");
  select.ariaLabel = t("Skill");
  function choices() {
    if (select.length > 1) return;
    const stats = statisticsOf(actor);
    select.replaceChildren(...stats.map(s => new Option(s.label + " " + signed(s.mod), s.slug)));
    select.value = defaultStatistic(actor);
  }
  select.onfocus = select.onpointerdown = select.onkeydown = choices;
  select.onchange = e => act(actor, combat, c, e, select.value);
  button.onclick = e => act(actor, combat, c, e);
  el.onclick = e => e.stopPropagation();
  let lastInit, lastState;
  el.sync = () => {
    const done = Number.isFinite(c?.initiative), pending = busy.get(actor.uuid);
    const label = actor.initiative.statistic.label;
    const value = done ? String(c.initiative) : signed(actor.initiative.mod);
    const state = JSON.stringify([pending?.selecting, done, label, value, c?.name, defaultStatistic(actor)]);
    if (state === lastState && lastInit === actor.initiative) return;
    lastState = state;
    lastInit = actor.initiative;
    el.classList.toggle("is-set", done);
    el.classList.toggle("is-busy", !!pending && !pending.selecting && !done);
    select.disabled = (!!pending && !pending.selecting) || done;
    button.disabled = !!pending || done || !c;
    if (select !== document.activeElement || done) select.replaceChildren(new Option(label, defaultStatistic(actor)));
    else if (!pending) select.value = defaultStatistic(actor);
    el.querySelector(".glpi-head span").textContent = tracker ? c.name : !c ? t("Outside") : "";
    el.querySelector("label span").textContent = label;
    el.querySelector("b").innerHTML = matrix(value);
    button.querySelector("span").textContent = done ? t("Set") : t("Roll");
    button.querySelector("i").className = done ? "fa-solid fa-check" : "fa-solid fa-dice-d20";
    button.ariaLabel = [c?.name ?? actor.name, t("Title"), label, value].join(" ");
    el.title = button.ariaLabel;
  };
  el.sync();
  return el;
}

export function mountHud(root, subject, model) {
  const body = root?.querySelector(".gph-body");
  if (!body) return;
  const previous = body.querySelector(".glpi");
  const actor = subject?.actor, combat = game.combat;
  if (model.readonly || model.folded || !allowed(actor) || inIntro(combat)) return previous?.remove();
  const c = participant(combat, actor, subject.token);
  if (combat?.started && (!c || c.initiative != null)) return previous?.remove();
  const next = control(actor, combat, c, false, previous);
  if (next !== previous) {
    previous?.remove();
    body.append(next);
  }
}

export function mountTracker(overlay, combat, edge) {
  const enabled = combat && game.system.id === "pf2e" && !game.user.isGM && overlay.enabled && !inIntro(combat);
  const entries = enabled ? Array.from(combat.combatants).filter(c => eligible(c) && (!combat.started || c.initiative == null)) : [];
  if (!entries.length) {
    overlay.playerRolls?.remove();
    overlay.playerRolls = null;
    return;
  }
  const box = overlay.playerRolls ?? document.createElement("div");
  box.className = "glpi-dock";
  const { inset, top, reach } = overlay.measurePlacement(edge);
  box.style[edge === "left" ? "right" : "left"] = "";
  box.style[edge] = (inset + (combat.started ? reach : 0)) + "px";
  box.style.top = top + "px";
  const old = Array.from(box.children);
  const next = entries.map(c => control(c.actor, combat, c, true, old.find(el => el.matchesRoll(c.actor, combat, c))));
  for (const el of old) if (!next.includes(el)) el.remove();
  for (const [i, el] of next.entries()) if (box.children[i] !== el) box.insertBefore(el, box.children[i] ?? null);
  if (!box.isConnected) overlay.root.after(box);
  overlay.playerRolls = box;
}
