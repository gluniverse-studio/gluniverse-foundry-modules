/** Handouts: a player's own page. Type on it, choose a paper, and it lies on your own Desk. */

import { cleanHandout, cleanSide, newId } from "../model.mjs";
import { act } from "../runtime.mjs";
import { Paper } from "./editor.mjs";
import { btn, h, t } from "./parts.mjs";

/** Papers a player may write on: nothing that could pass for an official document. */
const PAPERS = [["note", "plain"], ["note", "lined"], ["note", "squared"], ["note", "sticky"], ["letter", "fine"], ["letter", "worn"], ["book", "diary"]];
let box = null;

let leave = null;
export function write(old = null) {
  leave?.();
  const draft = old ? structuredClone(old) : cleanHandout({ id: newId(), pages: [{ front: { t: "note", v: "plain" } }] });
  const side = () => draft.pages[0].front;
  const host = h("div.glho-paper");
  const over = h("p.glho-over", { role: "status" });
  const paper = new Paper(host, { onOver: (s) => { over.textContent = s.length ? t("GLHO.maker.tooMuch") : ""; } });
  const close = () => { window.removeEventListener("keydown", keys, true); box?.remove(); box = null; };
  // Esc on the paper leaves the paper (editor.mjs); anywhere else it leaves the page, and only that.
  const keys = (e) => { if (e.key !== "Escape" || e.target?.isContentEditable) return; e.preventDefault(); e.stopPropagation(); close(); };
  const papers = h("div.glho-seg", { role: "group", "aria-label": t("GLHO.write.paper") });
  const draw = () => {
    papers.replaceChildren(...PAPERS.map(([a, v]) => h("button", { "aria-pressed": String(side().t === a && side().v === v), on: { click: () => { draft.pages[0].front = cleanSide({ t: a, v, f: side().f }); draw(); paper.focus(); } } }, t(`GLHO.tpl.${a}.v.${v}`))));
    paper.draw(side());
  };
  box = h("section.glho-write", { role: "dialog", "aria-label": t("GLHO.write.title"), on: { keydown: (e) => { if (e.key !== "Tab") e.stopPropagation(); } } },
    h("header", {}, h("h2", { text: t("GLHO.write.title") }), papers), host, over,
    h("footer", {}, btn(t("GLHO.write.cancel"), close), h("span.glho-grow"), btn(t("GLHO.write.keep"), async () => { const r = await act({ t: "write", handout: draft }); if (!r.error) close(); }, { kind: "main", ico: "check" })));
  window.addEventListener("keydown", keys, true);
  leave = close;
  document.body.append(box);
  draw();
  paper.focus();
}
