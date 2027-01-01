/** Emotes: `:la` in the chat box offers Laughing. Tab or Enter takes it. */
import { emoteName, emoteSrc, findEmotes } from "../../core/emotes.mjs";
import { cssZoom, escapeHTML as esc } from "../../core/util.mjs";

let box = null, list = [], at = 0, input = null;
const wired = new WeakSet();

/** What is being typed before the caret, if it can be an emote: { node, from, to, word } */
function typed() {
  if (input instanceof HTMLTextAreaElement) {
    const to = input.selectionStart, m = /(?:^|[\s(*])(:([^\s:*]{2,20}))$/.exec(input.value.slice(0, to));
    return m ? { node: null, from: to - m[1].length, to, word: m[2] } : null;
  }
  const sel = getSelection();
  const node = sel?.isCollapsed ? sel.anchorNode : null;
  if (node?.nodeType !== Node.TEXT_NODE || !input?.contains(node)) return null;
  const to = sel.anchorOffset, m = /(?:^|[\s(*])(:([^\s:*]{2,20}))$/.exec(node.textContent.slice(0, to));
  return m ? { node, from: to - m[1].length, to, word: m[2] } : null;
}

function hide() { box?.remove(); box = null; list = []; }
function draw() {
  const now = typed();
  list = now ? findEmotes(now.word, emoteName).slice(0, 5) : [];
  if (!list.length) return hide();
  at = Math.min(at, list.length - 1);
  if (!box) {
    box = document.createElement("div");
    box.className = "glem-offer gl-type";
    box.setAttribute("role", "listbox");
    box.addEventListener("mousedown", (e) => { e.preventDefault(); const b = e.target.closest("[data-n]"); if (b) { at = +b.dataset.n; take(); } });
    document.body.append(box);
  }
  box.innerHTML = list.map((s, i) => `<div role="option" data-n="${i}" aria-selected="${i === at}"><img src="${emoteSrc(s, 48)}" alt="">${esc(emoteName(s))}<small>:${s}:</small></div>`).join("");
  const r = input.getBoundingClientRect(), k = cssZoom(box);
  box.style.left = `${Math.round(r.left / k)}px`;
  box.style.bottom = `${Math.round((innerHeight - r.top + 4) / k)}px`;
}
function take() {
  const now = typed(), slug = list[at];
  hide();
  if (!now || !slug) return;
  const words = `:${slug}: `;
  if (!now.node) { input.setRangeText(words, now.from, now.to, "end"); input.dispatchEvent(new Event("input", { bubbles: true })); return; }
  const range = document.createRange();
  range.setStart(now.node, now.from); range.setEnd(now.node, now.to);
  const sel = getSelection();
  sel.removeAllRanges(); sel.addRange(range);
  // The one way in that the editor hears as typing, so undo and its own state stay right.
  document.execCommand("insertText", false, words);
}
function onKey(e) {
  if (!box || !input?.contains(e.target)) return;
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (!step && !["Tab", "Enter", "Escape"].includes(e.key)) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (step) { at = (at + step + list.length) % list.length; draw(); } else if (e.key === "Escape") hide(); else take();
}

export function mount(el) {
  if (!(el instanceof HTMLElement)) return;
  if (input !== el) hide();
  input = el;
  if (wired.has(el)) return;
  wired.add(el);
  el.addEventListener("input", () => { at = 0; setTimeout(draw, 0); });
  el.addEventListener("focusout", () => setTimeout(() => { if (!input.contains(document.activeElement)) hide(); }, 0));
}
/** Before the box hears a key itself: Enter takes what is offered and sends nothing. */
export const start = () => addEventListener("keydown", onKey, true);
