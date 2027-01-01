/** Emotes: in the chat log. The ones in a line, the answers under it, and the button that answers. */
import { emoteHTML, emoteName, hasEmotes, loneEmote, wordsHTML } from "../../core/emotes.mjs";
import { escapeHTML as esc } from "../../core/util.mjs";
import { isStreamLogin } from "../../core/gm-authority.mjs";
import { answersOf, grouped, mayAnswer } from "./model.mjs";
import { faceOf } from "./who.mjs";
import { answer } from "./runtime.mjs";

/** `:joy:` in what was typed. Only text nodes are touched, so what an enricher bound to the line stays. */
export function drawIn(el) {
  if (!hasEmotes(el.textContent)) return;
  const lone = loneEmote(el.textContent);
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), nodes = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (hasEmotes(n.textContent) && !n.parentElement?.closest("a, code, pre, button, input, textarea")) nodes.push(n);
  for (const n of nodes) {
    const t = document.createElement("template");
    t.innerHTML = lone ? emoteHTML(lone, { cls: "is-lone", size: 128 }) : wordsHTML(n.textContent);
    n.replaceWith(t.content);
  }
}

function answersHTML(message) {
  return grouped(answersOf(message.flags)).map(({ s, by }) => {
    const faces = by.map((a) => faceOf(a, game.users.get(a.user)));
    const mine = by.some((a) => a.user === game.user.id);
    const tip = game.i18n.format("GLEM.answeredBy", { name: emoteName(s), who: faces.map((f) => f.name).join(", ") });
    return `<button type="button" class="glem-answer" data-glem-answer="${s}" aria-pressed="${mine}" aria-label="${esc(tip)}" data-tooltip="${esc(tip)}">${emoteHTML(s)}${faces.slice(0, 6).map((f) => (f.img ? `<img class="glem-face" src="${esc(f.img)}" alt="">` : "")).join("")}${faces.length > 6 ? `<small>+${faces.length - 6}</small>` : ""}</button>`;
  }).join("");
}

export function onMessage(message, html) {
  if (!(html instanceof HTMLElement) || !message?.isContentVisible) return;
  const body = html.querySelector(".message-content");
  if (body) drawIn(body);
  // The stream has the line, and never who answered it.
  if (isStreamLogin(game.user) || html.querySelector(":scope > .glem-row")) return;
  if (!game.messages.has(message.id) || !mayAnswer({ whisper: (message.whisper ?? []).map((u) => u?.id ?? u), blind: message.blind, authorId: message.author?.id }, game.user)) return;
  const row = document.createElement("div");
  row.className = "glem-row gl-type";
  const label = esc(game.i18n.localize("GLEM.answer"));
  const answers = answersHTML(message);
  row.toggleAttribute("data-empty", !answers);
  row.innerHTML = `${answers}<button type="button" class="glem-react" data-glem-react aria-label="${label}" data-tooltip="${label}"><i class="fa-regular fa-face-smile" aria-hidden="true"></i></button>`;
  row.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    if (b.dataset.glemAnswer) answer(message.id, b.dataset.glemAnswer);
    else (await import("./picker.mjs")).open({ line: message.id });
  });
  html.append(row);
}
