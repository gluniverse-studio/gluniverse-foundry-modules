/**
 * Handouts: the templates (pure data and markup descriptions; `thing.mjs` draws them).
 *
 * A template is a real thing from the world with places for words and pictures. Its look is
 * `styles/handouts-things.css` (`.glho-t-<id>`, `.glho-v-<variant>`), its words are in
 * `lang/handouts.en.json` under `GLHO.tpl.<id>`:
 *   name, hint, v.<variant>, def.<slot> (printed on it until you change it), sample.<slot>
 *   (the finished piece in the gallery; invented, no campaign's secrets).
 *
 * `slots[key]`: { kind: "line" | "text" | "rows" | "pic", fit: [largest, smallest] }
 *   (`sample.<slot>_<variant>` where one variant needs its own)
 *   text   words that run on, made smaller until they fit
 *   rows   one line each, "left | right"
 * `draw(ui)` returns nodes: ui.x(class, ...children), ui.s(slot, class), ui.p(slot, class),
 *   ui.l(label), ui.mark(class), ui.obj(name, class).
 */

const line = (fit = null) => ({ kind: "line", fit });
const text = (max, min) => ({ kind: "text", fit: [max, min] });
const rows = (max, min) => ({ kind: "rows", fit: [max, min] });
/** `also`: another sample picture for a variant. */
const pic = (fallback = null, also = {}) => ({ kind: "pic", fallback, also });

/** The emblems a template's `mark` can be. */
export const MARKS = Object.freeze(["stag", "crown", "sun", "eye", "gear", "wings", "tower", "skull", "compass"]);
export const POSTERS = Object.freeze(["worker", "soldier", "airship"]);

/** Pictures that come with the suite, for a slot that is still empty and for the picker. */
export const PICTURES = Object.freeze(["woman", "man", "rogue", "beast", "refinery", "street", "harbour", "coast", "machine"]);

export const FAMILIES = Object.freeze(["fantasy", "diesel", "any"]);

export const TEMPLATES = Object.freeze([
  /* ── fantasy ─────────────────────────────────────────────────────────── */
  {
    id: "letter", family: "fantasy", kind: "letter", w: 420, h: 560, variants: ["fine", "worn", "night", "burnt"], mark: "stag",
    slots: { date: line(), body: text(25, 13), sign: line([30, 16]) },
    draw: (u) => [u.s("date", "date"), u.s("body", "body"), u.x("foot", u.s("sign", "sign")), u.x("sealed", u.obj("seal"), u.mark("sealmark"))],
  },
  {
    id: "decree", family: "fantasy", kind: "letter", w: 460, h: 620, variants: ["crown", "temple", "guild"], mark: "crown",
    slots: { head: line([15, 10]), title: text(44, 24), body: text(21, 11.5), sign: line([25, 14]), office: line([12, 9]) },
    draw: (u) => [u.x("frame"), u.mark("crest"), u.s("head", "head"), u.s("title", "title"), u.x("rule"), u.s("body", "body"),
      u.x("foot", u.s("sign", "sign"), u.s("office", "office")), u.x("ribbon"), u.x("sealed", u.obj("seal"), u.mark("sealmark"))],
  },
  {
    id: "wanted", family: "fantasy", kind: "letter", w: 420, h: 600, variants: ["tavern", "watch", "monster"], mark: "skull",
    slots: { head: line([84, 30]), sub: line([22, 12]), pic: pic("rogue"), name: line([40, 18]), body: text(15, 10.5), reward: line([42, 16]) },
    draw: (u) => [u.obj("nail", "n1"), u.obj("nail", "n2"), u.s("head", "head"), u.s("sub", "sub"), u.p("pic", "pic"), u.s("name", "name"), u.s("body", "body"), u.s("reward", "reward")],
  },
  {
    id: "tome", family: "fantasy", kind: "letter", w: 440, h: 600, variants: ["chronicle", "bestiary", "grimoire"], mark: "eye",
    slots: { run: line([12, 9]), no: line(), title: text(33, 19), pic: pic("beast"), body: text(23, 11), note: text(13, 9) },
    only: { pic: ["bestiary"] },
    draw: (u) => [u.x("runs", u.s("run", "run"), u.s("no", "no")), u.s("title", "title"), u.p("pic", "pic"), u.mark("orn"), u.s("body", "body"), u.s("note", "note")],
  },
  {
    id: "notice", family: "fantasy", kind: "letter", w: 400, h: 440, variants: ["posting", "quest", "fare"], mark: "sun",
    slots: { head: text(38, 18), body: rows(23, 11.5), sign: line([17, 11]) },
    draw: (u) => [u.obj("nail", "n1"), u.mark("orn"), u.s("head", "head"), u.x("rule"), u.s("body", "body"), u.s("sign", "sign")],
  },
  {
    id: "chart", family: "fantasy", kind: "map", w: 760, h: 520, variants: ["parchment", "sea", "charcoal"], mark: "compass",
    slots: { pic: pic("coast"), title: line([30, 14]), note: text(14, 10) },
    draw: (u) => [u.p("pic", "pic"), u.x("neat"), u.x("cart", u.s("title", "title"), u.s("note", "note")), u.mark("rose")],
  },
  {
    id: "tablet", family: "fantasy", kind: "object", w: 440, h: 540, variants: ["slate", "sandstone", "runes"], mark: "sun",
    slots: { title: text(34, 17), body: text(24, 12) },
    draw: (u) => [u.mark("carved"), u.s("title", "title"), u.x("rule"), u.s("body", "body")],
  },
  {
    id: "label", family: "fantasy", kind: "object", w: 420, h: 280, variants: ["apothecary", "poison", "parcel"], mark: "skull",
    slots: { head: line([13, 9]), title: text(38, 18), body: text(14, 10), no: line([15, 10]) },
    draw: (u) => [u.x("frame"), u.s("head", "head"), u.x("mid", u.mark("mk"), u.s("title", "title")), u.s("body", "body"), u.s("no", "no")],
  },

  /* ── dieselpunk ──────────────────────────────────────────────────────── */
  {
    id: "order", family: "diesel", kind: "letter", w: 440, h: 600, variants: ["buff", "carbon", "urgent"], mark: "wings",
    slots: { head: line([22, 12]), sub: line([12, 9]), no: line(), date: line(), to: line([14, 10]), subj: line([14, 10]), body: text(17, 10), sign: line([30, 16]), office: line([11, 9]), stamp: line([26, 11]) },
    draw: (u) => [u.x("holes"), u.x("top", u.mark("crest"), u.x("names", u.s("head", "head"), u.s("sub", "sub"))),
      u.x("grid", u.x("cell", u.l("no"), u.s("no", "v")), u.x("cell", u.l("date"), u.s("date", "v")), u.x("cell wide", u.l("to"), u.s("to", "v")), u.x("cell wide", u.l("subject"), u.s("subj", "v"))),
      u.s("body", "body"), u.x("foot", u.s("sign", "sign"), u.s("office", "office")), u.s("stamp", "stamp")],
  },
  {
    id: "wire", family: "diesel", kind: "letter", w: 580, h: 370, variants: ["field", "civil", "flash"], mark: "tower",
    slots: { head: line([27, 14]), no: line(), date: line(), from: line([13, 9]), to: line([13, 9]), body: text(16.5, 10.5), stamp: line([20, 10]) },
    draw: (u) => [u.x("top", u.mark("crest"), u.s("head", "head"), u.x("cell", u.l("no"), u.s("no", "v")), u.x("cell", u.l("received"), u.s("date", "v"))),
      u.x("who", u.x("cell", u.l("from"), u.s("from", "v")), u.x("cell", u.l("to"), u.s("to", "v"))), u.s("body", "body strips"), u.s("stamp", "stamp")],
  },
  {
    id: "file", family: "diesel", kind: "letter", w: 480, h: 620, variants: ["person", "site", "unknown"], mark: "eye",
    slots: { tab: line([14, 9]), pic: pic("man", { site: "street" }), name: text(25, 13), no: line([13, 9]), facts: rows(14.5, 9.5), body: text(17, 9.5), stamp: line([30, 13]) },
    draw: (u) => [u.x("folder", u.s("tab", "tab")), u.x("page", u.x("head", u.p("pic", "pic"), u.obj("clip"), u.x("info", u.s("name", "name"), u.s("no", "no"), u.s("facts", "facts"))), u.x("rule"), u.s("body", "body")), u.s("stamp", "stamp")],
  },
  {
    id: "pass", family: "diesel", kind: "object", w: 460, h: 300, variants: ["service", "civil", "works"], mark: "wings",
    slots: { head: line([19, 11]), sub: line([10, 8]), pic: pic("woman"), name: line([19, 11]), no: line([15, 10]), facts: rows(12, 8.5), sign: line([22, 13]), stamp: line([12, 8]) },
    draw: (u) => [u.x("band", u.mark("crest"), u.x("names", u.s("head", "head"), u.s("sub", "sub"))), u.p("pic", "pic"), u.s("stamp", "roundel"),
      u.x("info", u.x("cell", u.l("name"), u.s("name", "v")), u.x("cell", u.l("number"), u.s("no", "v")), u.s("facts", "facts"), u.x("cell signed", u.s("sign", "sign"), u.l("signature")))],
  },
  {
    id: "poster", family: "diesel", kind: "picture", w: 440, h: 640, variants: ["red", "steel", "hazard", "night"], mark: "gear",
    slots: { sub: line([24, 12]), pic: pic("@worker"), head: text(74, 26), foot: line([16, 9]) },
    draw: (u) => [u.x("rays"), u.p("pic", "pic"), u.s("sub", "sub"), u.x("slab", u.s("head", "head")), u.x("base", u.mark("mk"), u.s("foot", "foot"))],
  },
  {
    id: "log", family: "diesel", kind: "letter", w: 460, h: 600, variants: ["station", "intercept", "night"], mark: "tower",
    slots: { head: line([21, 12]), no: line([13, 9]), date: line([13, 9]), who: line([13, 9]), body: rows(16, 9.5), stamp: line([22, 10]) },
    draw: (u) => [u.x("holes"), u.x("top", u.mark("crest"), u.s("head", "head")), u.x("grid", u.x("cell", u.l("frequency"), u.s("no", "v")), u.x("cell", u.l("date"), u.s("date", "v")), u.x("cell", u.l("operator"), u.s("who", "v"))),
      u.x("cols", u.l("time"), u.l("traffic")), u.s("body", "body"), u.s("stamp", "stamp")],
  },
  {
    id: "plan", family: "diesel", kind: "map", w: 760, h: 520, variants: ["blue", "white", "black"], mark: "gear",
    slots: { pic: pic("machine"), title: line([19, 11]), sub: line([12, 8]), no: line([14, 9]), date: line([11, 8]), note: text(13, 9) },
    draw: (u) => [u.p("pic", "pic"), u.x("neat"), u.s("note", "note"), u.x("block", u.mark("mk"), u.x("names", u.s("title", "title"), u.s("sub", "sub")), u.x("nos", u.x("cell", u.l("sheet"), u.s("no", "v")), u.x("cell", u.l("date"), u.s("date", "v"))))],
  },
  {
    id: "news", family: "diesel", kind: "letter", w: 480, h: 640, variants: ["daily", "extra", "under"], mark: "sun",
    slots: { head: line([50, 20]), date: line([10.5, 8]), price: line([10.5, 8]), title: text(37, 17), pic: pic("refinery"), cap: line([10, 8]), body: text(16, 8.5) },
    draw: (u) => [u.s("head", "head"), u.x("ears", u.s("date", "date"), u.s("price", "price")), u.s("title", "title"), u.x("two", u.x("shot", u.p("pic", "pic"), u.s("cap", "cap")), u.s("body", "body"))],
  },
  {
    id: "plate", family: "diesel", kind: "object", w: 440, h: 270, variants: ["steel", "brass", "rust"], mark: "gear",
    slots: { head: line([17, 10]), title: text(36, 16), body: rows(16, 10) },
    draw: (u) => [u.x("rivets"), u.mark("mk"), u.s("head", "head"), u.s("title", "title"), u.s("body", "body")],
  },

  /* ── any world ───────────────────────────────────────────────────────── */
  {
    id: "note", family: "any", kind: "letter", w: 380, h: 420, variants: ["plain", "lined", "squared", "sticky"],
    slots: { body: text(33, 14), sign: line([26, 14]) },
    draw: (u) => [u.x("rules"), u.s("body", "body"), u.s("sign", "sign")],
  },
  {
    id: "photo", family: "any", kind: "picture", w: 430, h: 500, variants: ["colour", "grey", "sepia", "torn"],
    slots: { pic: pic("street", { colour: "harbour" }), cap: line([27, 14]) },
    draw: (u) => [u.p("pic", "pic"), u.s("cap", "cap")],
  },
  {
    id: "postcard", family: "any", kind: "picture", w: 580, h: 390, variants: ["view", "written"],
    slots: { pic: pic("harbour"), head: line([44, 18]), body: text(21, 12), to: rows(19, 11), cap: line([9.5, 8]) },
    only: { pic: ["view"], head: ["view"], body: ["written"], to: ["written"], cap: ["written"] },
    back: "written",
    draw: (u) => [u.p("pic", "pic"), u.s("head", "head"), u.x("left", u.s("body", "body"), u.s("cap", "cap")), u.x("right", u.x("postage"), u.s("to", "to"))],
  },
  {
    id: "book", family: "any", kind: "letter", w: 400, h: 580, variants: ["novel", "diary", "manual"],
    slots: { run: line([11, 8]), title: text(25, 15), body: text(20, 10), no: line([12, 9]) },
    draw: (u) => [u.s("run", "run"), u.s("title", "title"), u.s("body", "body"), u.s("no", "no")],
  },
  {
    id: "receipt", family: "any", kind: "letter", w: 300, h: 540, variants: ["till", "ticket", "pawn"], mark: "gear",
    slots: { head: text(24, 13), sub: line([11, 8]), body: rows(16, 9.5), total: rows(20, 12), foot: text(11.5, 8.5) },
    draw: (u) => [u.mark("mk"), u.s("head", "head"), u.s("sub", "sub"), u.x("rule"), u.s("body", "body"), u.x("rule"), u.s("total", "total"), u.s("foot", "foot"), u.x("bars")],
  },
  {
    id: "screen", family: "any", kind: "picture", w: 640, h: 430, variants: ["green", "amber", "red", "paperwhite"],
    slots: { head: line([22, 12]), body: text(22, 12), foot: line([18, 11]) },
    draw: (u) => [u.x("glass", u.s("head", "head"), u.s("body", "body"), u.s("foot", "foot"), u.x("scan"))],
  },
  {
    id: "card", family: "any", kind: "object", w: 420, h: 250, variants: ["ivory", "black", "club"], mark: "sun",
    slots: { title: line([32, 14]), sub: line([13, 9]), body: text(13, 9) },
    draw: (u) => [u.x("frame"), u.mark("mk"), u.s("title", "title"), u.s("sub", "sub"), u.s("body", "body")],
  },
  {
    id: "picture", family: "any", kind: "picture", w: 560, h: 560, variants: ["bare", "print", "cutout", "aged"], own: true,
    slots: { pic: pic(null) },
    draw: (u) => [u.p("pic", "pic")],
  },
]);

const BY_ID = new Map(TEMPLATES.map((t) => [t.id, t]));
export const templateOf = (id) => BY_ID.get(id) ?? BY_ID.get("note");
export const variantOf = (t, v) => (t.variants.includes(v) ? v : t.variants[0]);

/** The slots this variant has. */
export function slotsOf(t, v) {
  return Object.keys(t.slots).filter((k) => !t.only?.[k] || t.only[k].includes(v));
}

/** The typefaces that come with the suite: [id, CSS family]. Names are `GLHO.face.<id>`. */
export const FACES = Object.freeze({
  quill: "GLHO Quill", hand: "GLHO Hand", scrawl: "GLHO Scrawl", round: "GLHO Round", script: "GLHO Script",
  fell: "GLHO Fell", black: "GLHO Black", roman: "GLHO Roman", wood: "GLHO Wood", slab: "GLHO Slab",
  type: "GLHO Type", courier: "GLHO Courier", stencil: "GLHO Stencil", gothic: "GLHO Gothic", form: "GLHO Form",
  news: "GLHO News", masthead: "GLHO Masthead", terminal: "GLHO Terminal", square: "GLHO Square", runes: "GLHO Runes",
});

/** A stored face as a CSS family: one of ours (`quill`), or a family of this world (`w:Cinzel`). */
export function familyOf(face) {
  if (typeof face !== "string" || !face) return null;
  if (face.startsWith("w:")) {
    const name = face.slice(2).replace(/["\\;{}<>]/g, "").trim();
    return name ? `"${name}", "GLHO Round"` : null;
  }
  return FACES[face] ? `"${FACES[face]}"` : null;
}

/** A side of a picture, sized to the picture: at most 560 either way, or 760 wide for a wide one. */
export function pictureSize(w, h) {
  const r = w > 0 && h > 0 ? w / h : 1;
  const maxW = r > 1.25 ? 760 : 560;
  const k = Math.min(maxW / r / 560, 1);
  return r >= maxW / 560 ? { w: maxW, h: Math.round(maxW / r) } : { w: Math.round(560 * r), h: 560, k };
}

/** How large a side is laid out. */
export function sizeOf(side) {
  const t = templateOf(side?.t);
  if (t.own && side?.pic?.w) { const s = pictureSize(side.pic.w, side.pic.h); return { w: s.w, h: s.h }; }
  return { w: t.w, h: t.h };
}
