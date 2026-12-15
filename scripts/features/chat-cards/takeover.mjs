/**
 * Chat Cards — the takeover of one rendered message. DOM only: no `game`, no Foundry.
 *
 * `mountCard(li, markup, card, opts)` puts the card root between Foundry's (hidden) header and
 * `.message-content`, then MOVES Foundry's time-and-delete node and PF2e's buttons into the root's
 * slots. Moving matters: PF2e binds its click listeners to its own buttons, so a redrawn button
 * would be dead. `.message-content` is left in place as the card's body, so other features' strips
 * and Roleplay Chat's text treatment keep working on it. The host and the preview page both call
 * this, so the preview takes over PF2e's real markup exactly as a live client does.
 *
 * A moved button becomes an icon button: an icon and at most a mark ("×2", "20", "USE") in front,
 * a tooltip and an aria-label, and PF2e's own words kept inside it, out of sight. It lands in the
 * card's one `press` slot, which render.mjs puts beside the thing it acts on (the target's row, the
 * "N targets" line, the name of an item with no targets). The press the Degree earned (a Hit's
 * Damage, a Critical Hit's Critical) is the paper one.
 */

/** PF2e's buttons by role. Anything not listed stays where PF2e put it. */
export const PRIMARY_ACTIONS = Object.freeze(["strike-damage", "spell-damage", "spell-attack", "spell-attack-2", "spell-attack-3",
  "consume", "elemental-blast-damage", "spell-counteract", "affliction-save"]);
export const SECONDARY_ACTIONS = Object.freeze(["spell-template", "spell-template-clear", "shieldBlock"]);
export const SAVE_ACTIONS = Object.freeze(["spell-save", "save", "roll-area-save"]);
/** The boxes PF2e draws its buttons in; one left empty by the move is marked so it takes no room. */
export const BUTTON_BOXES = ".message-buttons, .card-buttons, .spell-button, .damage-application";
/** A description longer than this folds to its first two lines. */
export const FOLD_AT = 110;

const PRIMARY = new Set(PRIMARY_ACTIONS);
const SECONDARY = new Set(SECONDARY_ACTIONS);
const SAVE = new Set(SAVE_ACTIONS);

const SHAPE_ICON = Object.freeze({ burst: "fa-circle-dot", emanation: "fa-bullseye", cone: "fa-triangle", line: "fa-ruler-horizontal", cylinder: "fa-circle-dot", square: "fa-square", cube: "fa-square" });

const words = (el) => el.textContent.replace(/\s+/g, " ").trim();
const isStrikeDamage = (action) => action === "strike-damage" || action === "elemental-blast-damage";

/** What a PF2e button shows once it is an icon button: its icon, an optional mark, its tooltip. */
function faceOf(button, card, t) {
  const action = button.dataset.action;
  const said = words(button);
  const healing = /heal/i.test(said) || (card?.identity?.traits ?? []).some((x) => /healing/i.test(typeof x === "string" ? x : x?.label ?? ""));
  switch (action) {
    case "strike-damage":
    case "elemental-blast-damage":
      return /critical/.test(button.dataset.outcome ?? "")
        ? { icon: "fa-burst", mark: "×2", title: t("GLCC.press.critical") }
        : { icon: "fa-burst", title: t("GLCC.press.damage") };
    case "spell-damage": return healing ? { icon: "fa-heart-pulse", title: said || t("GLCC.press.healing") } : { icon: "fa-burst", title: said || t("GLCC.press.damage") };
    case "spell-template": {
      // PF2e's label names the area ("Place 20-foot burst"): its size is the mark, its shape the icon
      const m = /(\d+)[-\s]?(?:foot|feet|ft\.?)\s+(\w+)/i.exec(said);
      return { icon: SHAPE_ICON[m?.[2]?.toLowerCase()] ?? "fa-draw-circle", mark: m ? m[1] : "", title: said || t("GLCC.press.template") };
    }
    case "spell-template-clear": return { icon: "fa-trash", title: said || t("GLCC.press.templateClear") };
    case "shieldBlock": return { icon: "fa-shield", title: t("GLCC.press.shieldBlock") };
    // the one press whose icon does not say its verb carries the verb as its mark
    case "consume": return { icon: "fa-hand-sparkles", mark: t("GLCC.press.useMark"), title: said || t("GLCC.press.use") };
    case "spell-attack": case "spell-attack-2": case "spell-attack-3": return { icon: "fa-wand-sparkles", title: said || t("GLCC.press.spellAttack") };
    case "spell-counteract": return { icon: "fa-ban", title: said || t("GLCC.press.counteract") };
    default: {
      const dc = /DC\s*(\d+)/i.exec(said);
      return { icon: "fa-dice-d20", mark: dc ? dc[1] : "", title: said || t("GLCC.press.roll") };
    }
  }
}

/** Turns a PF2e button into an icon button, in place: its listeners and its words stay on it. */
function face(button, { icon, mark = "", title }) {
  const doc = button.ownerDocument;
  const keep = doc.createElement("span");
  keep.className = "glcc-ib-words";
  keep.append(...button.childNodes);
  const i = doc.createElement("i");
  i.className = `glcc-ico fa-sharp fa-solid ${icon}`;
  i.setAttribute("inert", "");
  button.append(i);
  if (mark) { const b = doc.createElement("b"); b.textContent = mark; button.append(b); }
  button.append(keep);
  button.classList.add("glcc-ib");
  button.title = title;
  button.setAttribute("aria-label", title);
}

/** Whether this is the card's next press: a Strike's damage button the Degree earned, or any other primary. */
function earned(button, card) {
  if (!isStrikeDamage(button.dataset.action)) return true;
  const tone = card?.degree?.tone;
  const crit = /critical/.test(button.dataset.outcome ?? "");
  if (tone === "crit") return crit;
  if (tone === "success") return !crit;
  return false;
}

/** A long description folds to its first two lines; the chevron at their end opens it. */
function foldBody(li, card, t) {
  const content = li.querySelector(".message-content");
  const body = content?.querySelector(".pf2e.chat-card .card-content");
  if (!body || (card?.kind !== "cast" && card?.kind !== "item") || body.textContent.trim().length <= FOLD_AT) return;
  content.classList.add("glcc-clamped");
  // a spell's stat lines (Range, Targets, Duration, Defense) stay above the fold, however many there are
  const stats = body.querySelectorAll(":scope > .item-block-line").length;
  if (stats > 2) content.style.setProperty("--glcc-fold-lines", String(stats));
  const more = li.ownerDocument.createElement("button");
  more.type = "button";
  more.className = "glcc-more";
  more.dataset.glccAction = "body";
  const say = (open) => {
    const label = t(open ? "GLCC.body.less" : "GLCC.body.more");
    more.title = label;
    more.setAttribute("aria-label", label);
    more.setAttribute("aria-expanded", String(open));
  };
  say(false);
  more.innerHTML = '<i class="glcc-chev fa-sharp fa-solid fa-chevron-down" inert></i>';
  more.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    say(content.classList.toggle("glcc-unclamped"));
  });
  content.append(more);
}

/** PF2e's `owner` visibility (UserVisibilityPF2e.process), resolved as PF2e
 *  resolves it: a press is its owner's alone; a note of the speaker's own is
 *  everyone's when a player owns the speaker, else the GM's; one of the
 *  opposer's follows the target's owner. PF2e runs it only AFTER the render
 *  hook this card draws in, so the card resolves it first, from `who` (the
 *  host's: `{ isOwner, hasPlayerOwner, opposer }`, opposer null with no
 *  target); with no `who` an owner note is the GM's. */
export function resolveOwner(scope, who = null) {
  for (const el of scope.querySelectorAll('[data-visibility="owner"]')) {
    if (el.dataset.action) { if (who?.isOwner) delete el.dataset.visibility; else el.remove(); continue; }
    const whose = el.dataset.whose ?? "self";
    if (whose === "self") el.dataset.visibility = who?.hasPlayerOwner ? "all" : "gm";
    else if (whose === "opposer") el.dataset.visibility = who?.opposer ? "all" : "gm";
  }
}

/** A GM-only roll note (a creature's affliction on its Strike) says so in words,
 *  in the header's GM tag (render.mjs), on a line of its own above its title.
 *  Only a viewer who sees the truth still holds one (fillSlots). */
function gmTag(note, t) {
  if (note.querySelector(".glcc-tag")) return;
  const tag = note.ownerDocument.createElement("span");
  tag.className = "glcc-tag";
  tag.innerHTML = '<i class="glcc-ico fa-sharp fa-solid fa-eye-slash" inert></i>';
  tag.append(t("GLCC.gmOnlyNote"));
  note.prepend(tag);
}

/** A GM-only block in a card's body (a description, or part of one, the GM set "GM only" in PF2e's
 *  editor) says so in words too: the GM tag leads its first line, inline, so a folded description
 *  still shows two lines of its text. Only the outermost block is tagged. */
const BODY_BLOCK = new Set(["DIV", "SECTION", "P", "UL", "OL", "BLOCKQUOTE", "TABLE"]);
function gmBodyBlock(block, t) {
  if (!BODY_BLOCK.has(block.tagName) || block.parentElement?.closest('[data-visibility="gm"]')) return;
  block.classList.add("glcc-gm-block");
  if (block.querySelector(".glcc-tag")) return;
  const first = block.firstElementChild;
  const line = first && ["P", "DIV"].includes(first.tagName) && !first.matches('[data-visibility="gm"]') ? first : block;
  const tag = block.ownerDocument.createElement("span");
  tag.className = "glcc-tag";
  tag.innerHTML = '<i class="glcc-ico fa-sharp fa-solid fa-eye-slash" inert></i>';
  tag.append(t("GLCC.gmOnlyNote"));
  line.prepend(tag);
}

// Keep Foundry's expandRoll target, tooltip and viewer-specific text. Each roll
// gets the same identity and steel total as a check without a DC.
function dressRolls(content) {
  for (const row of content.querySelectorAll(".dice-roll > .dice-result")) {
    const formula = row.querySelector(":scope > .dice-formula");
    const total = row.querySelector(":scope > .dice-total");
    if (!formula || !total) continue;
    row.classList.add("glcc-sec", "glcc-sec--line");
    const icon = /^(?:1)?d20\b/i.test(formula.textContent.trim()) ? "fa-dice-d20" : "fa-dice";
    row.insertAdjacentHTML("afterbegin", `<i class="glcc-art glcc-art--glyph"><i class="glcc-ico fa-sharp fa-solid ${icon}" inert></i></i>`
      + '<div class="glcc-id"></div><div class="glcc-unit glcc-unit--bare glcc-unit--inline"><div class="glcc-eq"></div></div>');
    formula.classList.add("glcc-idname");
    total.classList.add("glcc-total", "glcc-total--plate");
    row.querySelector(".glcc-id").append(formula);
    row.querySelector(".glcc-eq").append(total);
  }
}

export function fillSlots(li, root, card, { spent = false, truth = false, owner = null, t = (k) => k } = {}) {
  const slot = (name) => root.querySelector(`[data-glcc-slot="${name}"]`);
  const meta = li.querySelector(".message-header .message-metadata");
  if (meta && slot("meta")) slot("meta").append(meta);
  /* PF2e's roll notes ride the flavor, in the header the card hides: moved,
     never redrawn, so an inline check in one (Stunning Blows' Fortitude save,
     a critical specialization) keeps PF2e's own listener. PF2e removes a
     GM-only note (or a hidden DC in one) only for a non-GM, so the stream
     login still holds them: they go unless this viewer sees the truth. An
     `owner` note is resolved first (resolveOwner): PF2e turns it into a GM
     note only after this hook */
  const notes = li.querySelector(".message-header ul.notes");
  if (notes && slot("rules")) {
    resolveOwner(notes, owner);
    if (!truth) for (const el of notes.querySelectorAll('[data-visibility="gm"]')) el.remove();
    else for (const el of notes.querySelectorAll('li[data-visibility="gm"]')) gmTag(el, t);
    if (notes.querySelector("li")) slot("rules").append(notes);
  }
  const content = li.querySelector(".message-content");
  if (!content) return;
  if (card.kind === "roll" && !card.privacy?.sealed) dressRolls(content);
  /* The body's GM-only marks follow the same rule as the notes': PF2e removes them only for a
     non-GM (after this hook), so the stream login, which holds GM rights and is watched by the
     players, would show a GM-only description. They go unless this viewer sees the truth; for the
     truth a GM-only block says so (gmBodyBlock) */
  for (const body of content.querySelectorAll(".card-content")) {
    resolveOwner(body, owner);
    for (const el of body.querySelectorAll('[data-visibility="gm"]')) {
      if (!truth) el.remove(); else gmBodyBlock(el, t);
    }
    // a description that was all GM-only leaves nothing to read: it takes no room
    if (!truth && !body.textContent?.trim() && !body.querySelector?.("img, button, a")) body.classList?.add("glcc-emptied");
  }
  const rows = (card?.targets?.length ?? 0) > 0;
  const press = slot("press");
  const late = [];
  for (const button of content.querySelectorAll("button[data-action]")) {
    const action = button.dataset.action;
    if (action === "applyDamage") {
      // with Target Rows the rows apply (pressing this button, which stays hidden in the body);
      // without, PF2e's strip applies to the selected tokens
      const strip = !rows && slot("strip");
      if (strip) {
        // PF2e finds which roll a button applies with closest("[data-roll-index]"), which it set on
        // the box this button is leaving: the button carries it along, or every one applies roll 0
        const index = button.closest("[data-roll-index]")?.dataset.rollIndex;
        if (index != null) button.dataset.rollIndex = index;
        const m = button.dataset.multiplier;
        const first = !strip.children.length;
        const total = Number.isFinite(card?.damage?.total) ? String(card.damage.total) : "";
        face(button, {
          icon: m === "-1" ? "fa-heart" : "fa-heart-crack",
          mark: m === "0.5" ? "½" : m === "2" ? "×2" : m === "3" ? "×3" : (first ? total : ""),
          title: words(button) || button.title
        });
        if (first) button.classList.add("glcc-ib--primary", "glcc-ib--amt");
        strip.append(button);
      }
      continue;
    }
    // With Target Rows, a save is rolled from its row; PF2e's button stays (hidden) for the host to press.
    if (SAVE.has(action) && rows) { button.hidden = true; continue; }
    // spell-template-clear is a SECONDARY press: PF2e shows and hides it with its `hidden` class as
    // areas come and go (toggleClearEffectAreaButton), so it is never hidden here
    if (PRIMARY.has(action) || SAVE.has(action)) {
      face(button, faceOf(button, card, t));
      if (!spent && earned(button, card)) button.classList.add("glcc-ib--primary");
      late.push(button);
    } else if (SECONDARY.has(action)) {
      face(button, faceOf(button, card, t));
      button.classList.add("glcc-ib--quiet");
      press?.append(button);
    }
  }
  // quiet presses first, the next press last: the card's right edge is where the next press is
  for (const b of late) press?.append(b);
  foldBody(li, card, t);
  for (const box of content.querySelectorAll(BUTTON_BOXES)) {
    if (!box.querySelector("button:not([hidden]):not(.glcc-ib)")) box.classList.add("glcc-emptied");
  }
}

/** Mounts a card's markup onto a rendered message. Returns the root, or null when the markup is empty. */
export function mountCard(li, markup, card, { pending = false, spent = false, truth = false, owner = null, msgClass = "glcc-msg", t } = {}) {
  const doc = li.ownerDocument;
  const holder = doc.createElement("div");
  holder.innerHTML = String(markup ?? "").trim();
  const root = holder.firstElementChild;
  if (!root) return null;
  li.dataset.glccDone = "1";
  li.classList.add(msgClass);
  root.classList.add(pending ? "glcc-pending" : "glcc-settled");
  const content = li.querySelector(".message-content");
  if (content) li.insertBefore(root, content); else li.append(root);
  fillSlots(li, root, card, { spent, truth, owner, t: t ?? ((k) => k) });
  return root;
}

/**
 * Compact density: the trait row is fitted to one line once the card is in the document, and what
 * does not fit waits behind "+N", which opens the rest in place. Measured, so it needs the card laid
 * out; a row that was never fitted simply wraps (`glcc-traits--fit` is what clamps it).
 */
export function fitTraits(root) {
  for (const row of root.querySelectorAll(".glcc-traits")) {
    row.classList.remove("glcc-traits--fit", "glcc-traits--more");
    const kids = [...row.children].filter((k) => !k.classList.contains("glcc-tmore"));
    for (const k of kids) k.classList.remove("glcc-tover");
    const room = row.clientWidth;
    if (!room) continue;
    const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
    const widths = kids.map((k) => k.getBoundingClientRect().width + gap);
    if (widths.reduce((a, b) => a + b, 0) - gap <= room) continue;
    const press = 30;
    let used = 0;
    let keep = 0;
    while (keep < kids.length && used + widths[keep] <= room - press) used += widths[keep++];
    while (keep > 0 && kids[keep - 1].matches(".glcc-trait-sep")) keep--;
    const over = kids.slice(keep);
    for (const k of over) k.classList.add("glcc-tover");
    const n = over.filter((k) => k.classList.contains("glcc-trait")).length;
    const label = row.querySelector(".glcc-tmore-n");
    if (label) label.textContent = `+${n}`;
    row.classList.add("glcc-traits--fit", "glcc-traits--more");
  }
}
