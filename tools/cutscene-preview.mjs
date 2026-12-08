/**
 * tools/cutscene-preview.mjs — write a live preview page for Cutscene.
 *
 * The page imports the SHIPPED modules (overlay/player.mjs, overlay/monitor.mjs,
 * apps/builder-view.mjs, model.mjs) and the shipped stylesheets over a preview
 * server, with the shipped English strings, over a stand-in table. Nothing here
 * re-implements a look.
 *
 *   node tools/cutscene-preview.mjs [--out=.preview/cutscene.html]
 *   node tools/preview-server.mjs        # then open /.preview/cutscene.html
 *
 * SERVE it: a file:// page does not execute its module script.
 *
 *   ?view=overlay   the audience's screen (default): plays the sample cutscene
 *   ?view=monitor   the GM's screen: the table with the Monitor playing it
 *   ?view=builder   the builder window, at its shipped size
 *   &panel=N        (overlay, monitor) settle on panel N (1-based) as a still
 *   &t=MS           …that far into the panel (the camera's position)
 *   &play=0         do not play; with panel= a still
 *   &ended=1        (monitor) the Monitor after the Run ended (Reveal buttons)
 *   &k=N           motion scale (k=6 plays every beat six times slower, for frame checks)
 *   &assets=a,b,c   picture URLs; default the stills in /.preview/cutscene-assets/
 *                   when present, else painted stand-ins
 *
 * `window.__cut` exposes { player, monitor, panels, next(), prev(), close() }.
 */
import { writeFile, mkdir, readdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const outArg = process.argv.find((a) => a.startsWith("--out="));
const OUT = resolve(ROOT, outArg ? outArg.slice(6) : ".preview/cutscene.html");

let stills = [];
try {
  stills = (await readdir(resolve(ROOT, ".preview/cutscene-assets")))
    .filter((f) => /\.(webp|png|jpe?g)$/i.test(f)).sort().map((f) => `/.preview/cutscene-assets/${f}`);
} catch { /* none: the page paints stand-ins */ }

const html = `<!doctype html>
<html><head><meta charset="utf-8"><title>Cutscene preview</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css">
<link rel="stylesheet" href="/styles/gl-fonts.css">
<link rel="stylesheet" href="/styles/gl-tokens.css">
<link rel="stylesheet" href="/styles/gl-motion.css">
<link rel="stylesheet" href="/styles/cutscene.css">
<link rel="stylesheet" href="/styles/cutscene-apps.css">
<style>
  html, body { margin: 0; height: 100%; overflow: hidden; background: #0b0d0c; font-family: "Signika", system-ui, sans-serif; color: #ccc; }
  .table { position: absolute; inset: 0; overflow: hidden; }
  .map { position: absolute; inset: 0; background:
    linear-gradient(rgb(255 255 255 / 0.035) 1px, transparent 1px) 0 0 / 80px 80px,
    linear-gradient(90deg, rgb(255 255 255 / 0.035) 1px, transparent 1px) 0 0 / 80px 80px,
    radial-gradient(40% 50% at 30% 60%, #3a3324, transparent 70%),
    radial-gradient(35% 40% at 70% 35%, #2a3a3e, transparent 70%),
    radial-gradient(60% 60% at 50% 50%, #1c211b, #0b0d0c); }
  .tok { position: absolute; width: 70px; height: 70px; border-radius: 50%; border: 3px solid #d7c48a; background: #2a2a30; box-shadow: 0 4px 12px #000a; }
  .controls { position: absolute; left: 10px; top: 80px; display: flex; flex-direction: column; gap: 6px; }
  .controls i { width: 36px; height: 36px; display: grid; place-items: center; background: #1b1b1fd9; border: 1px solid #ffffff1a; border-radius: 5px; color: #c9c9d0; font-size: 15px; }
  .sidebar { position: absolute; right: 0; top: 0; bottom: 0; width: 300px; background: #121214e6; border-left: 1px solid #ffffff14; }
  .hotbar { position: absolute; left: 50%; bottom: 10px; translate: -50% 0; display: flex; gap: 4px; }
  .hotbar i { width: 48px; height: 48px; background: #1b1b1fd9; border: 1px solid #ffffff1a; border-radius: 4px; }
  /* a stand-in ApplicationV2 frame for the builder */
  .application.glcut-app { position: absolute; left: 50%; top: 50%; translate: -50% -50%; display: flex; flex-direction: column; overflow: hidden; }
  .application .window-header { display: flex; align-items: center; gap: 8px; height: 36px; padding: 0 12px; }
  .application .window-header .window-title { flex: 1; margin: 0; font-size: inherit; }
  .application .window-content { flex: 1; min-height: 0; }
  #err { position: fixed; left: 8px; bottom: 8px; color: #ff6b6b; font: 12px monospace; white-space: pre; z-index: 999999; }
</style></head>
<body>
<div class="table"><div class="map"></div>
  <span class="tok" style="left:44%;top:46%"></span><span class="tok" style="left:52%;top:52%"></span><span class="tok" style="left:37%;top:58%"></span>
  <div class="controls"><i class="fa-solid fa-user"></i><i class="fa-solid fa-ruler"></i><i class="fa-solid fa-meteor"></i><i class="fa-solid fa-film"></i></div>
  <div class="sidebar"></div>
  <div class="hotbar"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
</div>
<pre id="err"></pre>
<script type="module">
const report = (e) => { document.getElementById('err').textContent += (e?.stack ?? e) + '\\n'; };
window.addEventListener('error', (e) => report(e.error ?? e.message));
window.addEventListener('unhandledrejection', (e) => report(e.reason));
try {
const q = new URLSearchParams(location.search);
const view = q.get('view') || 'overlay';
const { CutscenePlayer, preloadPanels } = await import('/scripts/features/cutscene/overlay/player.mjs');
const { CutsceneMonitor } = await import('/scripts/features/cutscene/overlay/monitor.mjs');
const { builderView } = await import('/scripts/features/cutscene/apps/builder-view.mjs');
const { normaliseCutscene } = await import('/scripts/features/cutscene/model.mjs');
const lang = await (await fetch('/lang/cutscene.en.json')).json();
const t = (k, d) => { let s = lang[k] ?? k; if (d) for (const [a, b] of Object.entries(d)) s = s.replaceAll('{' + a + '}', b); return s; };

/* painted stand-ins when no stills are present */
function paint(seed, hues) {
  const c = document.createElement('canvas'); c.width = 1600; c.height = 900;
  const g = c.getContext('2d');
  const lg = g.createLinearGradient(0, 0, 0, 900); lg.addColorStop(0, hues[0]); lg.addColorStop(1, hues[1]);
  g.fillStyle = lg; g.fillRect(0, 0, 1600, 900);
  let r = seed; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 60; i++) { g.fillStyle = hues[2] + '22'; g.beginPath(); g.arc(rnd() * 1600, 400 + rnd() * 500, 40 + rnd() * 200, 0, 7); g.fill(); }
  return c.toDataURL('image/webp', 0.9);
}
const given = (q.get('assets') || '').split(',').filter(Boolean);
const stills = given.length ? given : ${JSON.stringify(stills)};
const pics = stills.length ? stills : [paint(7, ['#3b2a1e', '#120c08', '#d79a4a']), paint(11, ['#1d2a36', '#06080c', '#88b4d8']), paint(19, ['#2a1c2e', '#08060a', '#e2c070'])];
const pick = (i) => pics[i % pics.length];

const cutscene = normaliseCutscene({
  id: 'thumperRidgeAAAA', name: 'Thumper, from the ridge',
  audience: { everyone: true, stream: true },
  panels: [
    { id: 'p1aaaaaaaaaaaaaa', src: pick(0), eyebrow: 'Sector 14 Badlands', title: 'The Thumper', line: 'A fallen Overseer siege engine, half buried where it fell, still breathing steam into the dust.', seconds: 6, move: { kind: 'push' }, focus: { x: 0.55, y: 0.35 } },
    { id: 'p2aaaaaaaaaaaaaa', src: pick(1), eyebrow: 'Reaper', title: 'Golden Chains', line: 'Over the ruined station, chains of gold pull the souls of the dead upward.', seconds: 0, move: { kind: 'pan', dir: 'up' }, focus: { x: 0.5, y: 0.3 } },
    { id: 'p3aaaaaaaaaaaaaa', src: pick(2), eyebrow: '', title: '', line: 'Somewhere below, something answers.', seconds: 6, move: { kind: 'push' }, focus: { x: 0.62, y: 0.5 } },
  ],
});
const panels = cutscene.panels;
const panelArg = Number(q.get('panel') || 0);
const tArg = Number(q.get('t') || 0);
const playing = q.get('play') !== '0';
const k = Number(q.get('k') || 1);
await preloadPanels(panels);
await document.fonts.ready;

let player = null, monitor = null;
let i = Math.max(0, panelArg - 1);
const api = window.__cut = { panels, get player() { return player; }, get monitor() { return monitor; },
  next: () => { if (i < panels.length - 1) { i++; target().show(i, { dir: 1, scale: k }); sync(); } else api.close(); },
  prev: () => { if (i > 0) { i--; target().show(i, { dir: -1, scale: k }); sync(); } },
  close: () => target().close({ scale: k }),
};
const target = () => (view === 'monitor' ? monitor.player : player);

function monitorView(ended = false) {
  return { name: cutscene.name, index: i, count: panels.length, hold: !(panels[i].seconds > 0), ended, preview: false, watching: false,
    audience: [{ id: 'a', label: 'Reaper · Leng', state: 'ok' }, { id: 'b', label: 'Whitehawk · Nao', state: 'wait' }, { id: 'c', label: 'Vital · Les', state: 'off' }, { id: 's', label: 'Stream', state: 'ok', stream: true }] };
}
const sync = () => monitor?.update(monitorView(), () => ({ progress: panels[i].seconds > 0 ? 0.42 : null }));

if (view === 'builder') {
  document.querySelector('.table').style.filter = 'brightness(0.6)';
  const people = [
    { id: 'u1', label: 'Leng · Reaper', short: 'Leng' }, { id: 'u2', label: 'Nao · Whitehawk', short: 'Nao' },
    { id: 'u3', label: 'Dev · Spectre', short: 'Dev' }, { id: 'u4', label: 'Get · Hangedman', short: 'Get' },
    { id: 'u5', label: 'Les · Vital', short: 'Les' }, { id: 'st', label: 'Stream', stream: true },
  ];
  const vision = normaliseCutscene({ id: 'visionAAAAAAAAAA', name: 'Reaper — the chains', audience: { users: ['u1'] }, panels: [panels[1]] });
  const list = [cutscene, vision, normaliseCutscene({ id: 'emptyAAAAAAAAAAA', name: 'Aethoria opens', panels: [] })];
  const ctx = { list: list.map((c) => ({ id: c.id, name: c.name, count: c.panels.length, who: '' })), selected: cutscene, panelId: panels[0].id, people, playing: null, t };
  ctx.list[0].who = 'Everyone · Stream'; ctx.list[1].who = 'Leng';
  const app = document.createElement('section');
  app.className = 'application glcut-app gl-type';
  app.style.width = '920px'; app.style.height = '720px';
  app.innerHTML = '<header class="window-header"><i class="fa-solid fa-film"></i><h1 class="window-title">' + t('GLCUT.builder.windowTitle') + '</h1><i class="fa-solid fa-xmark"></i></header><section class="window-content">' + builderView(ctx) + '</section>';
  document.body.append(app);
} else if (view === 'monitor') {
  monitor = new CutsceneMonitor({ t, onAction: (a) => ({ next: api.next, prev: api.prev, end: api.close })[a]?.() });
  monitor.update(monitorView(q.get('ended') === '1'), () => ({ progress: panels[i].seconds > 0 ? 0.42 : null }));
  if (panelArg) monitor.player.settle(panels, i, { elapsed: tArg });
  else if (playing) monitor.player.open(panels, 0, { scale: k });
} else {
  player = new CutscenePlayer({ root: document.body });
  if (panelArg) player.settle(panels, i, { elapsed: tArg });
  else if (playing) player.open(panels, 0, { scale: k });
  window.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') api.next(); if (e.key === 'ArrowLeft') api.prev(); if (e.key === 'Escape') api.close(); });
}
document.body.dataset.ready = '1';
} catch (e) { report(e); }
</script>
</body></html>`;

await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, html);
console.log(`wrote ${OUT} (${stills.length} stills) — serve with: node tools/preview-server.mjs, then open /.preview/cutscene.html`);
