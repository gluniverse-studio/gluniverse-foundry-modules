/**
 * Handouts: the GM's window. What was made on the left, the thing itself in the middle (typed on
 * in place), its look on the right, and giving it along the foot.
 *
 * The shell is drawn once and its parts are replaced one by one: a whole re-render would take the
 * caret out of the paper.
 */

import { warn } from "../../../core/const.mjs";
import { seesTruth } from "../../../core/gm-authority.mjs";
import { escapeHTML, foldText } from "../../../core/util.mjs";
import { HOOK_VIEW, LIMITS } from "../constants.mjs";
import { cleanHandout, cleanSide, holders, isGiven, newId, readBy } from "../model.mjs";
import { act, nameList, nameOfUser, playerUsers, titleOf, view } from "../runtime.mjs";
import { FACES, FAMILIES, MARKS, PICTURES, POSTERS, TEMPLATES, templateOf } from "../templates.mjs";
import { ownPicture, scaled, settle, sideEl } from "../thing.mjs";
import { addPicture, pictures } from "../vault.mjs";
import { Paper } from "./editor.mjs";
import { SUGGESTED, addFace, hasGoogle, worldFaces } from "./faces.mjs";
import { card, dropCard, hold } from "./hand.mjs";
import { placeOnMap } from "./lying.mjs";
import { btn, h, icon, measure, searchText, t, thing, words } from "./parts.mjs";

/** Select a picture on this computer. */
const pickFile = () => new Promise((resolve) => {
  const i = h("input", { type: "file", accept: "image/*", on: { change: () => resolve(i.files[0] ?? null), cancel: () => resolve(null) } });
  i.click();
});
/** Select a picture from Foundry's files: read, and kept as a copy under a name of its own. */
const pickFoundry = () => new Promise((resolve) => {
  const P = CONFIG.ux?.FilePicker ?? foundry.applications.apps.FilePicker.implementation;
  new P({ type: "image", callback: async (path) => resolve(await (await fetch(foundry.utils.getRoute?.(path) ?? path)).blob()) }).render(true);
});

/* ── giving ────────────────────────────────────────────────────────────── */

/** What was given a moment ago from the window, while it can be undone. */
let lastGiven = null;

/** Give it one way or another, with Undo for a few seconds. Used by the window and the palette. */
export async function give(id, how, users = []) {
  const d = view.state?.handouts[id];
  if (!d) return;
  const name = titleOf(d);
  lastGiven = null;
  let res;
  if (how === "leave") {
    const at = await placeOnMap(d);
    if (!at) return;
    res = await act({ t: "leave", id, ...at });
  } else res = await act(how === "show" ? { t: "show", id } : { t: "slip", id, users });
  if (res.error) return;
  const was = res.undo;
  const ms = how === "show" ? 20000 : 8000;
  // With the window open on it, Undo is where it was given; anywhere else a card says so.
  if (app?.rendered && !app.minimized && app.draft?.id === id) {
    const mine = lastGiven = { id, was, how };
    app.drawGive();
    setTimeout(() => { if (lastGiven === mine) { lastGiven = null; app?.rendered && app.drawGive(); } }, ms);
    return;
  }
  const key = `give-${id}`;
  const acts = [];
  if (was) acts.push({ label: t("GLHO.give.undo"), fn: () => act({ t: "restore", id, was }) });
  if (how === "show") acts.unshift({ label: t("GLHO.give.away"), main: true, fn: () => act({ t: "away", id }) });
  card({
    key, handout: d, over: t("GLHO.give.title"), acts, ms,
    title: how === "show" ? t("GLHO.give.shown", { name }) : how === "slip" ? t("GLHO.give.slipped", { name, who: nameList(users) }) : t("GLHO.give.left", { name }),
  });
}

/* ── the window ────────────────────────────────────────────────────────── */

let App = null;
let app = null;

function makerClass() {
  if (App) return App;
  const { ApplicationV2 } = foundry.applications.api;
  App = class HandoutsMaker extends ApplicationV2 {
    static DEFAULT_OPTIONS = {
      id: "glho-maker", classes: ["glho-app"], tag: "section",
      window: { title: "GLHO.maker.title", icon: "fa-solid fa-scroll", resizable: true },
      position: { width: 1180, height: 780 },
    };

    draft = null;      // the Handout on the table, edited here and saved as you go
    page = 0;
    back = false;
    choosing = false;  // the gallery is up
    family = "fantasy";
    query = "";
    slipTo = new Set();

    async _renderHTML() { return null; }
    _replaceHTML(_r, content) {
      this.parts = {
        list: h("aside.glho-list"), stage: h("main.glho-stage"), look: h("aside.glho-look"), give: h("footer.glho-give"),
      };
      content.replaceChildren(h("div.glho-maker", {}, this.parts.list, h("div.glho-middle", {}, this.parts.stage, this.parts.give), this.parts.look));
      if (!this.draft && !Object.keys(view.state?.handouts ?? {}).length) this.choosing = true;
      this.drawAll();
    }

    async _onFirstRender(c, o) {
      await super._onFirstRender(c, o);
      this.hook = Hooks.on(HOOK_VIEW, () => this.changed());
      this.sized = new ResizeObserver(() => { clearTimeout(this.sizing); this.sizing = setTimeout(() => this.rendered && !this.choosing && this.paper?.resize(), 120); });
      this.sized.observe(this.parts.stage);
      const el = this.element;
      el.addEventListener("dragover", (e) => { if ([...e.dataTransfer.types].includes("Files")) { e.preventDefault(); el.classList.add("is-drop"); } });
      el.addEventListener("dragleave", (e) => { if (!el.contains(e.relatedTarget)) el.classList.remove("is-drop"); });
      el.addEventListener("drop", (e) => {
        el.classList.remove("is-drop");
        const file = [...(e.dataTransfer.files ?? [])].find((f) => f.type.startsWith("image/"));
        if (!file) return;
        e.preventDefault(); e.stopPropagation();
        const onPlace = e.target.closest?.(".glho-p");
        if (onPlace && this.side) this.putPicture(file); else this.pictureHandout(file);
      });
    }

    async close(o) { await this.keep(); return super.close(o); }
    _onClose(o) {
      super._onClose(o);
      Hooks.off(HOOK_VIEW, this.hook);
      this.sized?.disconnect();
      if (app === this) app = null;
    }

    get side() { const p = this.draft?.pages[this.page]; return p ? (this.back ? p.back : p.front) : null; }

    /* ── keeping it ── */

    touch(wait = 600) {
      this.dirty = true;
      this.mark("GLHO.maker.saving");
      clearTimeout(this.saving);
      this.saving = setTimeout(() => this.keep(), wait);
    }
    async keep() {
      clearTimeout(this.saving);
      if (!this.dirty || !this.draft) return;
      this.dirty = false;
      this.draft = Object.assign(this.draft, { pages: this.draft.pages });
      const res = await act({ t: "save", handout: this.draft });
      this.mark(res.error ? "GLHO.error.vault" : "GLHO.maker.saved");
    }
    mark(key) { const n = this.element?.querySelector(".glho-saved"); if (n) n.textContent = t(key); }

    /** Something changed in the world: another GM's edit, or who has what. */
    changed() {
      if (!this.rendered) return;
      const d = this.draft && view.state?.handouts[this.draft.id];
      if (this.draft && !d && !this.dirty) { this.draft = null; this.drawAll(); return; }
      if (d && !this.dirty && JSON.stringify(d.pages) !== JSON.stringify(this.draft.pages) && !this.parts.stage.contains(document.activeElement)) { this.draft = structuredClone(d); this.drawStage(); this.drawLook(); } else if (d) this.draft.ver = d.ver;
      this.drawList();
      this.drawGive();
    }

    async open(id) {
      await this.keep();
      const d = view.state?.handouts[id];
      if (!d) return;
      this.draft = structuredClone(d); this.page = 0; this.back = false; this.choosing = false; this.slipTo.clear();
      this.drawAll();
    }

    /** Make one from a template and start typing on it. */
    async make(tpl, v, pic = null) {
      await this.keep();
      const T = templateOf(tpl);
      const front = cleanSide({ t: tpl, v, pic });
      this.draft = cleanHandout({ id: newId(), pages: [{ front, back: T.back ? cleanSide({ t: tpl, v: T.back }) : null }] });
      this.page = 0; this.back = false; this.choosing = false; this.slipTo.clear();
      this.touch(0);
      this.drawAll();
      if (!pic) this.paper?.focus();
    }

    async pictureHandout(blob) {
      const pic = await this.importing(blob);
      if (pic) await this.make("picture", pic.cutout ? "cutout" : "bare", pic);
    }
    async importing(blob) {
      if (!blob) return null;
      this.mark("GLHO.maker.reading");
      this.element.classList.add("is-busy");
      try { return await addPicture(blob); } catch (e) {
        warn("handouts | picture", e);
        ui.notifications.error(t("GLHO.maker.badPicture"));
        return null;
      } finally { this.element?.classList.remove("is-busy"); }
    }
    async putPicture(blob) { const pic = await this.importing(blob); if (pic && this.side) this.setPicture(pic); }
    setPicture(pic) {
      if (pic) this.side.pic = pic; else delete this.side.pic;
      this.edited();
    }
    edited() { const p = this.draft.pages[this.page]; if (this.back) p.back = cleanSide(p.back); else p.front = cleanSide(p.front); this.touch(); this.drawStage(); this.drawLook(); }

    /* ── drawing ── */

    drawAll() { this.drawList(); this.drawStage(); this.drawLook(); this.drawGive(); }

    drawList() {
      const box = this.parts.list;
      const all = Object.values(view.state?.handouts ?? {}).filter((d) => !this.hidden(d)).sort((a, b) => b.at - a.at);
      const q = foldText(this.query).trim();
      const shown = q ? all.filter((d) => searchText(d, titleOf(d)).includes(q)) : all;
      const old = box.querySelector("input");
      const input = old ?? h("input.glho-field", { type: "search", placeholder: t("GLHO.maker.find"), "aria-label": t("GLHO.maker.find"), on: { input: (e) => { this.query = e.target.value; this.drawList(); } } });
      if (!old) box.replaceChildren(h("div.glho-list-head", {}, btn(t("GLHO.maker.new"), () => { this.keep(); this.choosing = true; this.drawStage(); this.drawLook(); this.drawGive(); this.drawList(); }, { kind: "main", ico: "plus" }), input), h("div.glho-rows", { role: "list" }));
      const rows = box.querySelector(".glho-rows");
      const was = rows.scrollTop;
      rows.replaceChildren(...shown.map((d) => this.row(d)), ...(shown.length ? [] : [h("p.glho-empty", { text: t(all.length ? "GLHO.maker.noMatch" : "GLHO.maker.none") })]));
      rows.scrollTop = was;
    }
    /** A page a player wrote and kept is theirs. */
    hidden(d) { const s = view.state; return d.by && !game.users.get(d.by)?.isGM && !s.party[d.id] && !holders(s, d.id).some((u) => u !== d.by); }

    row(d) {
      const s = view.state;
      const who = holders(s, d.id);
      const m = measure(d);
      const on = this.draft?.id === d.id && !this.choosing;
      const where = s.party[d.id] ? t("GLHO.give.onParty") : who.length ? t("GLHO.give.with", { who: nameList(who) }) : s.lying[d.id] ? t("GLHO.give.lying", { scene: game.scenes.get(s.lying[d.id].scene)?.name ?? "?" }) : t("GLHO.give.prepared");
      return h(`button.glho-row2${on ? ".is-on" : ""}${isGiven(s, d.id) ? ".is-given" : ""}`, {
        role: "listitem", draggable: true, "aria-current": on ? "true" : null, on: {
          click: () => this.open(d.id),
          dragstart: (e) => e.dataTransfer.setData("text/plain", JSON.stringify({ type: "GLHandout", id: d.id })),
        },
      }, h("span.glho-mini", {}, thing(d.pages[0].front, 44 * Math.min(1, m.w / m.h))),
      h("span.glho-row2-text", {}, h("b", { text: titleOf(d) }), h("small", { text: where })));
    }

    drawStage() {
      const box = this.parts.stage;
      if (this.choosing || !this.draft) { this.paper = null; this.gallery(box); return; }
      const host = h("div.glho-paper");
      const over = h("p.glho-over", { role: "status" });
      const n = this.draft.pages.length;
      const p = this.draft.pages[this.page];
      const head = h("div.glho-stage-head", {},
        h("div.glho-tabs", {}, h("button.glho-tabb", { "aria-selected": String(!this.back), on: { click: () => { this.back = false; this.drawStage(); this.drawLook(); } } }, t("GLHO.maker.front")),
          h("button.glho-tabb", { "aria-selected": String(this.back), on: { click: () => this.toBack() } }, p.back ? t("GLHO.maker.back") : t("GLHO.maker.addBack"))),
        h("span.glho-grow"), n > 1 ? btn("", () => this.goPage(-1), { ico: "chevron-left", title: t("GLHO.hand.prev"), disabled: !this.page }) : null,
        n > 1 ? h("span.glho-num", { text: t("GLHO.maker.page", { n: this.page + 1, of: n }) }) : null,
        n > 1 ? btn("", () => this.goPage(1), { ico: "chevron-right", title: t("GLHO.hand.next"), disabled: this.page === n - 1 }) : null,
        btn(t("GLHO.maker.addPage"), () => this.addPage(), { ico: "plus", disabled: n >= LIMITS.pages }),
        n > 1 ? btn("", () => this.dropPage(), { ico: "trash", title: t("GLHO.maker.removePage"), kind: "quiet" }) : null,
        this.back && p.back ? btn(t("GLHO.maker.removeBack"), () => { p.back = null; this.back = false; this.touch(); this.drawStage(); this.drawLook(); }, { kind: "quiet" }) : null);
      box.replaceChildren(head, host, over);
      this.paper = new Paper(host, {
        onType: () => this.touch(),
        onPicture: () => this.pictureMenu(),
        onOver: (slots) => { over.textContent = slots.length ? t("GLHO.maker.tooMuch") : ""; },
      });
      this.paper.draw(this.side);
    }
    toBack() {
      const p = this.draft.pages[this.page];
      this.back = true;
      if (!p.back) { p.back = cleanSide({ ...p.front, f: {}, pic: null, ...(templateOf(p.front.t).own ? { t: "note", v: "plain" } : {}) }); this.touch(); }
      this.drawStage(); this.drawLook(); this.paper?.focus();
    }
    goPage(d) { this.page += d; this.back = false; this.drawStage(); this.drawLook(); }
    addPage() {
      const last = this.draft.pages[this.page].front;
      this.draft.pages.splice(this.page + 1, 0, { front: cleanSide({ ...last, f: {}, pic: null }), back: null });
      this.goPage(1); this.touch(); this.paper?.focus();
    }
    dropPage() { this.draft.pages.splice(this.page, 1); this.page = Math.max(0, this.page - 1); this.back = false; this.touch(); this.drawStage(); this.drawLook(); }

    /* ── the gallery ── */

    gallery(box, change = false) {
      const tabs = h("div.glho-tabs", {}, FAMILIES.map((f) => h("button.glho-tabb", { "aria-selected": String(this.family === f), on: { click: () => { this.family = f; this.gallery(box, change); } } }, t(`GLHO.family.${f}`))));
      const grid = h("div.glho-gallery", {});
      for (const T of TEMPLATES.filter((x) => x.family === this.family && !x.own)) {
        const faces = T.variants.map((v) => {
          const el = sideEl(cleanSide({ t: T.id, v }), { ...words, hint: null, pictures });
          const k = Math.min(150 / T.w, 190 / T.h);
          const b = h("button.glho-pick", { title: t(`GLHO.tpl.${T.id}.v.${v}`), on: { click: () => (change ? this.change(T.id, v) : this.make(T.id, v)) } }, scaled(el, T.w * k), h("span", { text: t(`GLHO.tpl.${T.id}.v.${v}`) }));
          this.lazy(b, () => settle(el, `gallery.${T.id}.${v}`));
          return b;
        });
        grid.append(h("section.glho-kind", {}, h("h3", {}, t(`GLHO.tpl.${T.id}.name`), h("small", { text: t(`GLHO.tpl.${T.id}.hint`) })), h("div.glho-picks", {}, faces)));
      }
      box.replaceChildren(h("div.glho-stage-head", {}, tabs, h("span.glho-grow"),
        change ? btn(t("GLHO.write.cancel"), () => this.drawStage()) : null,
        change ? null : btn(t("GLHO.maker.fromComputer"), async () => this.pictureHandout(await pickFile()), { ico: "image" }),
        change ? null : btn(t("GLHO.maker.fromFiles"), async () => this.pictureHandout(await pickFoundry()), { ico: "folder-open" })), grid);
    }
    /** Fit a gallery piece only once it is looked at. */
    lazy(el, fn) {
      this.seen ??= new IntersectionObserver((list) => { for (const e of list) if (e.isIntersecting) { this.seen.unobserve(e.target); e.target.glhoShow?.(); } }, { rootMargin: "200px" });
      el.glhoShow = fn;
      this.seen.observe(el);
    }
    /** Another template for the same words: what has a place on both stays. */
    change(tpl, v) {
      const s = this.side;
      const next = cleanSide({ t: tpl, v, f: { ...s.f }, pic: s.pic, wear: s.wear });
      const T = templateOf(tpl);
      const lost = Object.entries(s.f).filter(([k, w]) => w && !(k in T.slots)).map(([, w]) => w);
      const into = ["body", "title", "head"].find((k) => T.slots[k]);
      if (lost.length && into && !next.f[into]) next.f[into] = lost.join("\n");
      const p = this.draft.pages[this.page];
      if (this.back) p.back = next; else p.front = next;
      this.touch(); this.drawStage(); this.drawLook(); this.drawList();
    }

    /* ── its look ── */

    drawLook() {
      const box = this.parts.look;
      if (this.choosing || !this.draft) { box.replaceChildren(h("h3", { text: t("GLHO.maker.choose") }), h("p.glho-help", { text: t("GLHO.maker.chooseHint") }), h("p.glho-help", { text: t("GLHO.maker.typeHere") })); return; }
      const s = this.side, d = this.draft, T = templateOf(s.t);
      const set = (patch) => { Object.assign(s, patch); for (const k of Object.keys(patch)) if (patch[k] === null) delete s[k]; this.edited(); };
      const label = (key, ...kids) => h("label.glho-f", {}, h("span.glho-label", { text: t(key) }), ...kids);
      const text = (key, field, max, hint) => label(key, h("input.glho-field", { type: "text", maxlength: max, placeholder: hint ?? "", value: d[field], on: { input: (e) => { d[field] = e.target.value; this.touch(); } } }));
      const seg = (key, options, value, fn) => h("div.glho-f", {}, h("span.glho-label", { text: t(key) }), h("div.glho-seg", { role: "group", "aria-label": t(key) }, options.map(([v, name]) => h("button", { "aria-pressed": String(v === value), on: { click: () => fn(v) } }, name))));
      const google = hasGoogle();
      const face = (key, field) => {
        const world = worldFaces();
        const pick = async (e) => {
          const v = e.target.value;
          if (!v.startsWith("g:") && v !== "+") { set({ [field]: v || null }); return; }
          const name = v === "+" ? await this.askFace() : v.slice(2);
          const family = name && await addFace(name);
          if (name && !family) ui.notifications.warn(t("GLHO.maker.noFont", { name }));
          if (family) set({ [field]: `w:${family}` }); else this.drawLook();
        };
        const option = (v, text) => h("option", { value: v, text, selected: s[field] === v });
        return label(key, h("select.glho-field", { on: { change: pick } }, h("option", { value: "", text: t("GLHO.maker.asMade") }),
          h("optgroup", { label: t("GLHO.maker.ours") }, Object.keys(FACES).map((f) => option(f, t(`GLHO.face.${f}`)))),
          world.length ? h("optgroup", { label: t("GLHO.maker.world") }, world.map((f) => option(`w:${f}`, f))) : null,
          google ? [...Object.entries(SUGGESTED).map(([mood, list]) => h("optgroup", { label: t(`GLHO.maker.google.${mood}`) }, list.filter((f) => !world.includes(f)).map((f) => option(`g:${f}`, f)))), option("+", t("GLHO.maker.addFonts"))] : null));
      };
      const hasPic = Object.values(T.slots).some((x) => x.kind === "pic") && (!T.only?.pic || T.only.pic.includes(s.v));
      const marked = !!T.mark;
      box.replaceChildren(...[
        text("GLHO.maker.name", "name", LIMITS.name, titleOf(d)),
        text("GLHO.maker.from", "from", LIMITS.from, t("GLHO.maker.fromHint")),
        h("hr"),
        h("div.glho-f", {}, h("span.glho-label", { text: t(`GLHO.tpl.${T.id}.name`) }), btn(t("GLHO.maker.template"), () => { this.family = T.family; this.gallery(this.parts.stage, true); }, { ico: "swatchbook" })),
        seg("GLHO.maker.variation", T.variants.map((v) => [v, t(`GLHO.tpl.${T.id}.v.${v}`)]), s.v, (v) => set({ v })),
        T.own ? null : seg("GLHO.maker.wear", [0, 1, 2].map((v) => [v, t(`GLHO.maker.wear${v}`)]), s.wear ?? 0, (v) => set({ wear: v || null })),
        marked ? h("div.glho-f", {}, h("span.glho-label", { text: t("GLHO.maker.mark") }), h("div.glho-marks", { role: "group", "aria-label": t("GLHO.maker.mark") }, ["none", ...MARKS].map((m) => {
          const b = h("button", { title: t(`GLHO.markName.${m}`), "aria-label": t(`GLHO.markName.${m}`), "aria-pressed": String((s.mark ?? T.mark) === m), on: { click: () => set({ mark: m === T.mark ? null : m }) } }, m === "none" ? icon("ban") : h("i.glho-mark"));
          if (m !== "none") b.firstChild.style.setProperty("--mark", `url("${ownPicture("x").replace("pics/x", `mark/${m}`)}")`);
          return b;
        }))) : null,
        hasPic ? h("div.glho-f", {}, h("span.glho-label", { text: t("GLHO.maker.picture") }), h("div.glho-acts", {}, btn(t(s.pic ? "GLHO.maker.replace" : "GLHO.maker.fromComputer"), () => this.pictureMenu(), { ico: "image" }), s.pic && !T.own ? btn("", () => this.setPicture(null), { ico: "trash", kind: "quiet", title: t("GLHO.maker.removePicture") }) : null),
          s.pic && !T.own ? h("input.glho-range", { type: "range", min: 1, max: 4, step: 0.05, value: s.pic.z ?? 1, "aria-label": t("GLHO.maker.zoom"), title: t("GLHO.maker.zoom"), on: { input: (e) => { s.pic.z = +e.target.value; this.touch(); this.drawStage(); } } }) : null,
          s.pic && !T.own ? this.focusPad(s) : null) : null,
        T.own ? null : face("GLHO.maker.headFace", "fh"), T.own ? null : face("GLHO.maker.bodyFace", "fb"),
        T.own || google ? null : h("p.glho-help", { text: t("GLHO.maker.noFontModule") }),
        h("hr"),
        label("GLHO.maker.plain", h("textarea.glho-field", { rows: 3, maxlength: LIMITS.plain, placeholder: t("GLHO.maker.plainHint"), value: d.plain, on: { input: (e) => { d.plain = e.target.value; this.touch(); } } })),
        T.own ? null : h("p.glho-help", { text: t("GLHO.maker.typeHere") }),
        h("div.glho-acts", {}, btn(t("GLHO.maker.duplicate"), () => this.copy(), { ico: "copy" }), btn(t("GLHO.maker.delete"), () => this.drop(), { ico: "trash", kind: "bad" })),
      ].filter(Boolean));
      for (const n of box.querySelectorAll("textarea")) n.value = d.plain;
    }

    /** Which part of a picture shows: press it on a small copy. */
    focusPad(s) {
      const img = h("img", { alt: "", draggable: false });
      if (s.pic.own) img.src = ownPicture(s.pic.own); else pictures.get(s.pic.file).then((u) => { img.src = u; }, () => {});
      const dot = h("i");
      const place = () => { dot.style.left = `${s.pic.x * 100}%`; dot.style.top = `${s.pic.y * 100}%`; };
      place();
      return h("div.glho-focus", { on: { pointerdown: (e) => { const r = img.getBoundingClientRect(); s.pic.x = (e.clientX - r.left) / r.width; s.pic.y = (e.clientY - r.top) / r.height; place(); this.touch(); this.drawStage(); } } }, img, dot);
    }

    pictureMenu() {
      const box = h("div.glho-sheet2", { role: "dialog", "aria-label": t("GLHO.maker.picture") });
      const done = () => box.remove();
      const use = async (job) => { const b = await job; if (b) { done(); await this.putPicture(b); } };
      box.append(h("div.glho-stage-head", {}, btn(t("GLHO.maker.fromComputer"), () => use(pickFile()), { kind: "main", ico: "image" }), btn(t("GLHO.maker.fromFiles"), () => use(pickFoundry()), { ico: "folder-open" }), h("span.glho-grow"), btn("", done, { ico: "xmark", title: t("GLHO.hand.close") })),
        h("span.glho-label", { text: t("GLHO.maker.comesWith") }),
        h("div.glho-pics", {}, [...PICTURES, ...POSTERS.map((p) => `@${p}`)].map((p) => h("button", { title: t(`GLHO.pic.${p.replace("@", "")}`), on: { click: (e) => { const i = e.currentTarget.querySelector("img"); done(); this.setPicture({ own: p, w: i.naturalWidth || 3, h: i.naturalHeight || 2, x: 0.5, y: 0.3, z: 1 }); } } }, h("img", { src: ownPicture(p), alt: t(`GLHO.pic.${p.replace("@", "")}`), loading: "lazy" })))));
      box.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); done(); } });
      this.parts.stage.append(box);
      box.querySelector("button").focus();
    }

    /** Any Google font, by its name or its address. */
    async askFace() {
      return foundry.applications.api.DialogV2.prompt({
        window: { title: t("GLHO.maker.addFonts") }, rejectClose: false,
        content: `<input type="text" name="family" autofocus placeholder="${escapeHTML(t("GLHO.maker.fontName"))}" aria-label="${escapeHTML(t("GLHO.maker.fontName"))}">`,
        ok: { label: t("GLHO.maker.useFont"), callback: (_e, b) => b.form.elements.family.value.trim() },
      });
    }

    async copy() {
      await this.keep();
      const c = cleanHandout({ ...structuredClone(this.draft), id: newId(), by: null });
      this.draft = c; this.touch(0); this.drawAll();
    }
    async drop() {
      const id = this.draft.id;
      const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: t("GLHO.maker.delete") }, content: `<p>${escapeHTML(t("GLHO.maker.deleteAsk", { name: titleOf(this.draft) }))}</p>` });
      if (!ok) return;
      clearTimeout(this.saving); this.dirty = false;
      this.draft = null;
      await act({ t: "remove", id });
      this.drawAll();
    }

    /* ── giving it ── */

    drawGive() {
      const box = this.parts.give;
      if (this.choosing || !this.draft) { box.replaceChildren(); box.hidden = true; return; }
      box.hidden = false;
      const id = this.draft.id;
      const s = view.state;
      const go = async (how, users) => { await this.keep(); return give(id, how, users); };
      const people = playerUsers();
      for (const u of [...this.slipTo]) if (!people.some((p) => p.id === u)) this.slipTo.delete(u);
      const chips = people.map((u) => {
        const has = !!s?.own[u.id]?.[id];
        const c = h("button.glho-chip", { "aria-pressed": String(this.slipTo.has(u.id)), title: u.name, on: { click: () => { if (!this.slipTo.delete(u.id)) this.slipTo.add(u.id); this.drawGive(); } } }, h("i.glho-dot"), h("span", { text: nameOfUser(u.id) }), has ? icon("envelope-open") : null);
        c.firstChild.style.background = u.active ? String(u.color?.css ?? u.color) : "transparent";
        c.firstChild.style.boxShadow = `inset 0 0 0 1.5px ${String(u.color?.css ?? u.color)}`;
        return c;
      });
      const read = s ? readBy(s, id).filter((u) => s.read[id][u].ver === (s.handouts[id]?.ver ?? 0)) : [];
      const given = s && isGiven(s, id);
      const hand = s && Object.entries(s.held).find(([, x]) => x.id === id);
      const where = !given ? t("GLHO.give.prepared") : hand ? t("GLHO.give.inHand", { who: nameOfUser(hand[0]) }) : s.party[id] ? t("GLHO.give.onParty") : holders(s, id).length ? t("GLHO.give.with", { who: nameList(holders(s, id)) }) : t("GLHO.give.lying", { scene: game.scenes.get(s.lying[id]?.scene)?.name ?? "?" });
      const just = lastGiven?.id === id ? lastGiven : null;
      const forget = () => { lastGiven = null; };
      box.replaceChildren(...[
        h("div.glho-give-state", {}, h("b", { text: where }), h("small", { text: given ? (read.length ? t("GLHO.give.read", { who: nameList(read) }) : t("GLHO.give.unread")) : "" }), h("small.glho-saved", { role: "status" })),
        h("div.glho-give-acts", {},
          btn(t("GLHO.maker.hold"), async () => { await this.keep(); hold(this.draft, "look"); }, { ico: "eye" }),
          given ? btn(t("GLHO.give.take"), () => this.take(read), { ico: "hand" }) : null,
          just ? btn(t("GLHO.give.undo"), () => { forget(); act({ t: "restore", id, was: just.was }); }, { ico: "rotate-left" }) : null,
          just?.how === "show" ? btn(t("GLHO.give.away"), () => { forget(); act({ t: "away", id }); this.drawGive(); }, { ico: "eye-slash" }) : null,
          h("span.glho-grow"),
          btn(t("GLHO.give.leave"), () => go("leave"), { ico: "location-dot", title: t("GLHO.give.leaveHint"), disabled: !canvas?.ready }),
          btn(t("GLHO.give.show"), () => go("show"), { ico: "users", title: t("GLHO.give.showHint") })),
        h("div.glho-give-slip", {}, h("span.glho-label", { text: t("GLHO.give.slip") }), ...(chips.length ? chips : [h("small", { text: t("GLHO.give.nobody") })]), h("span.glho-grow"),
          btn(t(this.slipTo.size ? "GLHO.give.slipGo" : "GLHO.give.slipNone", { n: this.slipTo.size }), () => { const to = [...this.slipTo]; this.slipTo.clear(); go("slip", to); }, { kind: "main", ico: "envelope", disabled: !this.slipTo.size })),
      ]);
    }
    async take(read) {
      const id = this.draft.id;
      if (read.length) {
        const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: t("GLHO.give.take") }, content: `<p>${escapeHTML(t("GLHO.give.takeAsk", { who: nameList(read), name: titleOf(this.draft) }))}</p>` });
        if (!ok) return;
      }
      dropCard(`give-${id}`);
      await act({ t: "take", id });
    }
  };
  return App;
}

export async function openMaker({ id = null, choose = false } = {}) {
  if (!seesTruth(game.user)) return null;
  const C = makerClass();
  app ??= new C();
  await app.render({ force: true });
  app.bringToFront?.();
  if (id) await app.open(id);
  else if (choose && !app.choosing) { app.choosing = true; app.drawAll(); }
  return app;
}
export function toggleMaker() { if (app?.rendered) app.close(); else openMaker(); }
/** Out of the way while something is put on the map. */
export const maker = { async minimize() { if (app?.rendered && !app.minimized) { await app.minimize(); return () => app?.maximize(); } return () => {}; } };
