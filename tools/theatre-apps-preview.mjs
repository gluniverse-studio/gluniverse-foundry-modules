/**
 * tools/theatre-apps-preview.mjs — write a preview page for the Theatre window.
 *
 * The page renders the REAL view (scripts/features/theatre/apps/window-view.mjs)
 * with the REAL strings (lang/theatre*.en.json) over the REAL stylesheets. Only
 * the scene behind the window is a lookalike; everything the GM reads and
 * presses is the shipped markup. Nothing writes.
 *
 * Pictures are not in the repository: it uses whatever is in .preview/theatre
 * and .preview/stage/bg (gitignored; see tools/stage-preview.mjs), and draws
 * its own gradient plates when there are none.
 *
 * Icons are Foundry's Font Awesome, read from .preview/foundry (a link to a
 * Foundry install's `resources/app/public`). The tool makes that link when it
 * finds an install (`--foundry=<public dir>`, or the usual places).
 *
 *   node tools/theatre-apps-preview.mjs [--out=.preview/theatre-apps.html] [--foundry=<dir>]
 *   node tools/preview-server.mjs            # then /.preview/theatre-apps.html
 *
 * Serve it: a file:// page does not run its module script.
 *
 * URL parameters (all optional):
 *   view=deck|collapsed|edit|start   which face of the window (default deck)
 *   limbo=1          the screen rests in Limbo, on the spot, with a line
 *   limbo=hold       it rests on the Reel's Prepared Hold
 *   idle=1           Theatre runs, nothing is on air yet
 *   sel=<id>         the cued / edited entry (s1..s7; s4 is the Prepared Hold)
 *   kind=hold        select the Prepared Hold (the same as sel=s4)
 *   empty=1          a Reel with no entries
 *   dirty=1          the edited entry carries an unsaved draft
 *   settings=1       the scene-defaults panel is open
 *   stage=0          the Stage feature is off (no Stage light block)
 *   folders=0        a Reel with no folders
 *   kept=<n>         Start: a Reel of n entries kept from an earlier Stop
 *   q=<text>         a search
 *   app=chat         the line a Cut posts, a Shot and a Hold, in a 14px chat log
 *
 * Clicking a frame, a row, a chip, the gear, Edit, collapse re-renders on it.
 */
import { existsSync } from "node:fs";
import { mkdir, readdir, symlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const OUT = resolve(ROOT, arg("out") ?? ".preview/theatre-apps.html");

async function list(dir, rel) {
  try {
    return (await readdir(dir)).filter((f) => [".png", ".webp", ".jpg", ".jpeg", ".webm", ".mp4"].includes(extname(f).toLowerCase())).sort().map((f) => `${rel}/${f}`);
  } catch { return []; }
}
const pics = [...await list(resolve(ROOT, ".preview/theatre"), "/.preview/theatre"), ...await list(resolve(ROOT, ".preview/stage/bg"), "/.preview/stage/bg")];
if (!pics.length) console.warn("theatre-apps-preview: no pictures in .preview/theatre or .preview/stage/bg; drawing gradient plates");

// Font Awesome comes from a Foundry install, linked as .preview/foundry.
await mkdir(resolve(ROOT, ".preview"), { recursive: true });
const FA = "fonts/fontawesome/css/all.min.css";
const link = resolve(ROOT, ".preview/foundry");
if (!existsSync(resolve(link, FA))) {
  const found = [arg("foundry"), resolve(homedir(), "foundryvtt/resources/app/public"), "/opt/foundryvtt/resources/app/public"]
    .filter(Boolean).find((d) => existsSync(resolve(d, FA)));
  if (found && !existsSync(link)) await symlink(found, link, "dir").catch(() => {});
  if (!existsSync(resolve(link, FA))) console.warn("theatre-apps-preview: no Foundry install found; icons will be blank (--foundry=<resources/app/public>)");
}

const html = `<!doctype html>
<html><head><meta charset="utf-8"><title>Theatre window preview</title>
<link rel="stylesheet" href="/.preview/foundry/fonts/fontawesome/css/all.min.css">
<link rel="stylesheet" href="/styles/gl-fonts.css">
<link rel="stylesheet" href="/styles/gl-tokens.css">
<link rel="stylesheet" href="/styles/theatre.css">
<link rel="stylesheet" href="/styles/theatre-apps.css">
<style>
  html, body { margin: 0; height: 100%; background: #101116; overflow: hidden; }
  #scene { position: fixed; inset: 0; background: #101116 center / cover no-repeat; }
  #scene::after { content: ""; position: absolute; inset: 0; background: rgb(0 0 0 / 0.25); }
  [hidden] { display: none !important; }
  /* A chat log stand-in at Foundry's own 14px, the size a chat card inherits. */
  #chat { position: absolute; right: 0; top: 0; bottom: 0; width: 300px; z-index: 3; box-sizing: border-box; padding: 8px;
    display: flex; flex-direction: column; gap: 6px; margin: 0; list-style: none; background: #0e0f13; font: 14px/1.4 sans-serif; color: #ddd; overflow: auto; }
  #chat .message { padding: 6px 8px; background: #1a1b21; border: 1px solid #2a2b33; }
  #chat .message-header { display: flex; justify-content: space-between; margin-bottom: 6px; font-size: 13px; color: #c9c9c9; }
  #err { position: fixed; left: 8px; top: 8px; z-index: 99; color: #f88; font: 12px monospace; white-space: pre; }
</style></head>
<body>
<div id="scene"></div>
<section class="application glth-app glth-window" id="glth-window" tabindex="-1"></section>
<ol id="chat" hidden></ol>
<pre id="err"></pre>
<script type="module">
const PICS = ${JSON.stringify(pics)};
const q = new URLSearchParams(location.search);
const err = (m) => { document.getElementById("err").textContent += m + "\\n"; };
window.onerror = (m) => err(String(m));
window.onunhandledrejection = (e) => err(String(e.reason));

const WV = await import("/scripts/features/theatre/apps/window-view.mjs");
const M = await import("/scripts/features/theatre/model.mjs");
const lang = Object.assign({}, ...(await Promise.all(["theatre", "theatre-apps"].map((n) => fetch("/lang/" + n + ".en.json").then((r) => r.json())))));
const L = (key, data) => {
  const s = lang[key];
  if (typeof s !== "string") return key;
  return data ? s.replace(/\\{(\\w+)\\}/g, (_, k) => (k in data ? String(data[k]) : "{" + k + "}")) : s;
};

/* Gradient plates, for a checkout with no pictures: a sky, a far ridge, a near one. */
const PLATES = [
  ["#f2b56b", "#7a3b2e", "#2a1420", 1920, 1080],
  ["#8fb7d9", "#3c5a7a", "#16202e", 1920, 1080],
  ["#39507a", "#1c2740", "#0a0d18", 2400, 1000],
  ["#c9d6b0", "#4f6b4a", "#1a2a22", 1920, 1080],
  ["#d98a8a", "#5a2f4a", "#1c1226", 1400, 1800],
  ["#e8d9b8", "#8a7a5a", "#2c2620", 1920, 1080],
];
const plate = (i) => {
  const [a, b, c, w, h] = PLATES[i % PLATES.length];
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + " " + h + '">'
    + '<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + a + '"/><stop offset="0.62" stop-color="' + b + '"/><stop offset="1" stop-color="' + c + '"/></linearGradient></defs>'
    + '<rect width="100%" height="100%" fill="url(#g)"/>'
    + '<circle cx="' + w * 0.68 + '" cy="' + h * 0.34 + '" r="' + h * 0.09 + '" fill="' + a + '" opacity="0.9"/>'
    + '<path d="M0 ' + h * 0.66 + " L" + w * 0.22 + " " + h * 0.5 + " L" + w * 0.4 + " " + h * 0.62 + " L" + w * 0.6 + " " + h * 0.46 + " L" + w * 0.82 + " " + h * 0.6 + " L" + w + " " + h * 0.52 + " L" + w + " " + h + " L0 " + h + 'Z" fill="' + b + '" opacity="0.85"/>'
    + '<path d="M0 ' + h * 0.82 + " L" + w * 0.3 + " " + h * 0.7 + " L" + w * 0.55 + " " + h * 0.84 + " L" + w * 0.8 + " " + h * 0.72 + " L" + w + " " + h * 0.8 + " L" + w + " " + h + " L0 " + h + 'Z" fill="' + c + '"/></svg>';
  return "data:image/svg+xml," + encodeURIComponent(svg);
};
const pic = (i) => (PICS.length ? PICS[i % PICS.length] : plate(i));

const empty = q.get("empty") === "1";
const folders = M.normalizeFolders(empty || q.get("folders") === "0" ? [] : [
  { id: "f1", name: "Act I: The Docks", color: "#d98c3a" },
  { id: "f2", name: "Act II: Below", color: "#5f8fd6" },
]);
const shots = M.orderShots(M.normalizeShots(empty ? [] : [
  { id: "s1", src: pic(0), eyebrow: "Act I", title: "The Gilded Hall", subtitle: "Evening of the first day", folder: "f1", notes: "Open on the empty hall. Let the music run before anyone speaks.", grade: { mood: "dusk" } },
  { id: "s2", src: pic(1), title: "Harbour Gate", style: "wipe", folder: "f1", focus: { x: 0.3, y: 0.5 } },
  { id: "s3", src: pic(2), eyebrow: "Later", title: "The Drowned Chapel", subtitle: "Night of the second day", folder: "f2", focus: { x: 0.66, y: 0.4 }, face: "cinzel", notes: "The bell is still ringing under the water.\\nAsk who goes in first." },
  { id: "s4", kind: "hold", line: "Three days later", folder: "f2", notes: "Let it sit. Count to five." },
  { id: "s5", src: pic(3), title: "Cistern <&> Stairs", folder: "f2" },
  { id: "s6", src: "", folder: "f2" },
  { id: "s7", src: pic(4), title: "Epilogue", subtitle: "The road north", style: "credits", notes: "" },
  { id: "s8", kind: "hold", line: "" },
]), folders);
const config = M.normalizeConfig({ style: "centre", hold: 4500, tag: true, v: 3 });
const limboQ = q.get("limbo");
const state = M.normalizeState(empty || q.get("idle") === "1" ? {}
  : limboQ === "hold" ? { limbo: { from: "s3", holdId: "s4", line: "Three days later", hue: "#39507a" }, cue: { seq: 6, at: 0, kind: "hold", holdId: "s4", style: "centre" } }
  : limboQ ? { limbo: { from: "s1", holdId: null, line: "Meanwhile, beneath the harbour", hue: "#b06a3a" }, cue: { seq: 5, at: 0, kind: "hold", style: "centre" } }
  : { shotId: "s1", cue: { seq: 4, at: 0, kind: "shot", shotId: "s1", style: "centre" } });

const viewQ = q.get("view") ?? "deck";
const ui = {
  running: viewQ !== "start",
  view: viewQ === "edit" ? "edit" : "deck",
  collapsed: viewQ === "collapsed",
  selectedId: empty ? null : q.get("sel") ?? (q.get("kind") === "hold" ? "s4" : "s3"),
  filter: WV.ALL,
  query: q.get("q") ?? "",
  settings: q.get("settings") === "1",
  goStyle: "",
};
const draftOf = () => {
  if (q.get("dirty") !== "1" || !ui.selectedId) return null;
  const s = shots.find((x) => x.id === ui.selectedId);
  return s ? { id: s.id, values: M.isHold(s) ? { line: "Three days and one night later" } : { title: (s.title || "Untitled") + " (draft)", eyebrow: "Much later" } } : null;
};

const scene = document.getElementById("scene");
const onScreen = state.limbo ? null : shots.find((s) => s.id === state.shotId);
scene.style.backgroundImage = !ui.running ? "url(\\"" + pic(5) + "\\")" : onScreen?.src ? "url(\\"" + onScreen.src + "\\")" : "none";

const win = document.getElementById("glth-window");
const chat = document.getElementById("chat");
if (q.get("app") === "chat") {
  // The line a Cut posts (th.chatOnCut), drawn from the shipped markup in a 14px chat log.
  win.hidden = true;
  chat.hidden = false;
  const lines = [shots[0], shots[1], shots.find((s) => s.id === "s4"), { eyebrow: "Three days later", title: "The Long Road to Varrow Keep and the Ashen Fields Beyond", subtitle: "Night of the fourth day, under a red moon" },
    { kind: "hold", line: "Somewhere a door closes, and nobody in the house remembers opening it." }];
  chat.innerHTML = lines.map((s) => '<li class="message"><header class="message-header"><b>The Docks</b><time>now</time></header><div class="message-content">'
    + M.cutLineMarkup(s) + "</div></li>").join("");
}

const draw = () => {
  const model = WV.windowModel({
    running: ui.running, sceneName: "The Docks at Dusk", hasPicture: true,
    shots: ui.running ? shots : shots.slice(0, Number(q.get("kept")) || 0), folders, config, state,
    selectedId: ui.selectedId, view: ui.view, collapsed: ui.collapsed, goStyle: ui.goStyle, filter: ui.filter, query: ui.query,
    draft: draftOf(), shut: new Set(), stage: q.get("stage") !== "0", face: "gsflex", settings: ui.settings,
  }, L);
  win.innerHTML = WV.renderWindow(model, L);
  win.dataset.mode = model.mode;
  win.classList.toggle("is-collapsed", !!model.collapsed);
  // Where window.mjs #place puts a window nobody has dragged: above the hotbar, centred.
  const r = win.getBoundingClientRect();
  win.style.left = Math.max(8, Math.round((innerWidth - r.width) / 2)) + "px";
  win.style.bottom = Math.max(8, Math.min(72, innerHeight - r.height - 8)) + "px";
  win.style.top = "auto";

  // The picker's crop frame, as window.mjs #bindFocus paints it.
  const box = win.querySelector("[data-focus]"), media = box?.querySelector(".glth-w-focus-media");
  const paint = () => {
    const crop = box.querySelector("[data-focus-crop]"), iw = media.naturalWidth, ih = media.naturalHeight;
    if (!(iw > 0 && ih > 0)) return;
    box.style.setProperty("--glth-w-ar", String(iw / ih));
    const c = WV.coverCrop(iw, ih, { x: Number(win.querySelector('[name="focus.x"]').value), y: Number(win.querySelector('[name="focus.y"]').value) });
    Object.assign(crop.style, { left: c.left * 100 + "%", top: c.top * 100 + "%", width: c.width * 100 + "%", height: c.height * 100 + "%" });
    crop.hidden = false;
  };
  if (media) { media.addEventListener("load", paint); media.decode?.().then(paint, () => {}); paint(); }

  // A stand-in for the window's own filter pass (#applyFilter).
  let n = 0, total = 0;
  const hits = new Set();
  for (const el of win.querySelectorAll(":is(.glth-w-frame, .glth-w-row)[data-id]")) {
    total++;
    const ok = (ui.filter === WV.ALL || !el.matches(".glth-w-frame") || el.dataset.folder === ui.filter) && M.matchesQuery(el.dataset.haystack ?? "", ui.query);
    el.hidden = !ok;
    if (ok) { n++; hits.add(el.dataset.folder); }
  }
  for (const el of win.querySelectorAll("[data-slate]")) el.hidden = ui.filter !== WV.ALL || !hits.has(el.dataset.folder);
  for (const el of win.querySelectorAll("[data-group]")) el.hidden = !!ui.query && !hits.has(el.dataset.folder);
  for (const c of win.querySelectorAll(".glth-chip[data-folder-filter]")) c.classList.toggle("is-active", c.dataset.folderFilter === ui.filter);
  const none = win.querySelector("[data-no-match]");
  if (none) none.hidden = !(total && !n);
  const count = win.querySelector("[data-count]");
  if (count && n !== total) count.textContent = L("GLTH.deck.countOf", { n, total });
  win.querySelector(".glth-search")?.classList.toggle("is-active", !!ui.query);
};
draw();
addEventListener("resize", draw);
document.addEventListener("click", (ev) => {
  const t = ev.target.closest("[data-action]");
  if (!t) return;
  const a = t.dataset.action;
  if (a === "select") ui.selectedId = t.dataset.id;
  else if (a === "view") { ui.view = t.dataset.view; ui.collapsed = false; ui.settings = false; }
  else if (a === "collapse") { ui.collapsed = !ui.collapsed; ui.settings = false; }
  else if (a === "settings") ui.settings = !ui.settings;
  else if (a === "filter") ui.filter = t.dataset.folderFilter === ui.filter ? WV.ALL : t.dataset.folderFilter;
  else if (a === "start") ui.running = true;
  else if (a === "stop") { ui.running = false; ui.settings = false; }
  else return;
  draw();
});
document.addEventListener("input", (ev) => { if (ev.target.matches("[data-search]")) { ui.query = ev.target.value; const at = ev.target.selectionStart; draw(); const s = win.querySelector("[data-search]"); s.focus(); s.setSelectionRange(at, at); } });
window.__theatreAppsReady = true;
</script>
</body></html>`;

await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, html);
console.log(`wrote ${OUT}`);
