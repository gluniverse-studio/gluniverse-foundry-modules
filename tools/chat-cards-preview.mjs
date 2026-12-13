/**
 * tools/chat-cards-preview.mjs — Chat Cards over PF2e's real chat markup.
 *
 *   node tools/chat-cards-preview.mjs [--out=.preview/chat-cards.html] [--pf2e=<system dir>] [--foundry=<resources/app>]
 *   node tools/preview-server.mjs            then /.preview/chat-cards.html
 *
 * The page loads the messages captured from a live PF2e 8.7.2 world (tools/fixtures/chat-cards/),
 * builds each one's `<li>` from the markup PF2e actually drew, and runs the shipped reader
 * (`read.mjs`), renderer (`render.mjs`), relations (`groups.mjs`) and takeover (`takeover.mjs`) on it,
 * under Foundry's and PF2e's own stylesheets. Nothing is re-implemented here except the env, which
 * a live client looks up in the world and this page reads off the fixtures.
 *
 * Serve it: a file:// page does not run its module script. URL parameters:
 *   as=gm|player|stream   whose eyes (player loads the player capture)
 *   w=300|400             sidebar width (default 300)
 *   compact=1             compact density
 *   dcs=1                 PF2e's "show DCs to players": the margin, and with it the DC's modifiers
 *                         and the Decisive Modifiers, reach the player and the stream
 *   decisive=1            every Strike against a creature carries a made-up `cc.dc` (the target
 *                         off-guard −2), which the captured messages predate (ADR 0026)
 *   pending=1             every dice card waits for its dice, and lands after `land` ms (default 1500)
 *   only=<id,id>          just these messages
 *   stun=1                the first Strike damage card carries Stunning Blows' roll note, as PF2e
 *                         writes it into the flavor (a stand-in of its enriched markup: the
 *                         Fortitude inline check and the condition links)
 *   merged=1              Valeros's two damage rolls merged (merge.mjs, on the captured rolls), as Merge leaves them
 *   comp=skills|all       Flatfinder is on with that badge setting: a skill check (and Perception, under
 *                         "all") carries its competence band as a section of the card
 *   bands=1               the log is the competence cases (chat-cards-preview-env.mjs COMPETENCE_CASES):
 *                         with a DC and without, Lore, a natural 20 and 1, Treat Wounds, a blind roll
 *   results=0             PF2e's "show results to players" off: the player and the stream read no Degree
 *   iwr=post|pre          the damage cards' rows applied through PF2e's weakness, resistance and
 *                         immunity (post: what got through and why, as appliedFor reads it), or
 *                         the GM's hint before Apply (pre)
 *
 * Paizo's art is never copied into the repo: `.preview/systems/pf2e` is a link to the installed system.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const OUT = resolve(ROOT, arg("out") ?? ".preview/chat-cards.html");
const OUT_DIR = dirname(OUT);
const FOUNDRY = [arg("foundry"), process.env.FOUNDRY_APP, join(homedir(), "foundryvtt/resources/app"), "/opt/foundryvtt/resources/app",
  "C:/Program Files/Foundry Virtual Tabletop/resources/app"].find((p) => p && existsSync(join(p, "public", "css", "foundry2.css")));
const PF2E = [arg("pf2e"), join(homedir(), ".local/share/FoundryVTT/Data/systems/pf2e"),
  join(process.env.LOCALAPPDATA ?? "", "FoundryVTT/Data/systems/pf2e")].find((p) => p && existsSync(join(p, "styles", "pf2e.css")));

mkdirSync(OUT_DIR, { recursive: true });
const rel = relative(OUT_DIR, ROOT).replaceAll("\\", "/") || ".";

/* Foundry's own CSS and fonts (Font Awesome Pro ships with it). */
let foundryCss = "";
if (FOUNDRY) {
  const dest = join(OUT_DIR, "foundry");
  mkdirSync(join(dest, "css"), { recursive: true });
  cpSync(join(FOUNDRY, "public", "css", "foundry2.css"), join(dest, "css", "foundry2.css"));
  cpSync(join(FOUNDRY, "public", "fonts"), join(dest, "fonts"), { recursive: true });
  foundryCss = `<link rel="stylesheet" href="foundry/fonts/fontawesome/css/all.min.css"><link rel="stylesheet" href="foundry/css/foundry2.css">`;
  // Foundry's own icons, which items in a fresh world use (`icons/…`): linked, not copied.
  const icons = join(OUT_DIR, "icons");
  try { rmSync(icons, { recursive: false, force: true }); } catch { /* a stale link */ }
  try { symlinkSync(join(FOUNDRY, "public", "icons"), icons, "dir"); } catch (e) { console.warn("chat-cards-preview: could not link Foundry icons:", e.message); }
} else console.warn("chat-cards-preview: Foundry not found (--foundry=); the page draws without Foundry's CSS and icons.");

/* PF2e's stylesheet and art, linked, never copied. */
let pf2eCss = "";
if (PF2E) {
  const link = join(OUT_DIR, "systems", "pf2e");
  mkdirSync(dirname(link), { recursive: true });
  try { rmSync(link, { recursive: false, force: true }); } catch { /* a stale link */ }
  try { symlinkSync(PF2E, link, "dir"); } catch (e) { console.warn("chat-cards-preview: could not link PF2e:", e.message); }
  pf2eCss = `<link rel="stylesheet" href="systems/pf2e/styles/pf2e.css">`;
} else console.warn("chat-cards-preview: PF2e not found (--pf2e=); cards draw without its art.");

/* i18n from the shipped lang files (core keys the card may print included). */
const flat = (o, p = "", out = {}) => {
  for (const [k, v] of Object.entries(o)) {
    const key = p ? `${p}.${k}` : k;
    if (v && typeof v === "object") flat(v, key, out); else out[key] = v;
  }
  return out;
};
const LANG = {};
for (const f of ["en.json", ...readdirSync(join(ROOT, "lang")).filter((f) => /^(chat-cards|roleplay-chat|flatfinder)\.en\.json$/.test(f))]) {
  Object.assign(LANG, flat(JSON.parse(readFileSync(join(ROOT, "lang", f), "utf8"))));
}

const manifest = JSON.parse(readFileSync(join(ROOT, "module.json"), "utf8"));
const sheets = manifest.styles
  .filter((s) => /gl-(fonts|tokens|motion)|chat-cards|roleplay-chat|flatfinder|destiny-dice|pf2e-variant-rules\.css|pf2e-odds-surfaces/.test(s))
  .map((s) => `<link rel="stylesheet" href="${rel}/${s}">`).join("");

const page = `<!doctype html><html><head><meta charset="utf-8"><title>Chat Cards preview</title>
${foundryCss}${pf2eCss}${sheets}
<style>
  body.pv { margin: 0; padding: 20px; background: #16171c; color: #ccc; font: 13px system-ui, sans-serif; overflow: auto; display: block; }
  .pv-bar { display: flex; gap: 14px; margin-bottom: 14px; align-items: center; flex-wrap: wrap; }
  .pv-bar a { color: #8fb4ff; }
  #chat { width: var(--pv-w, 300px); background: #0c0d11; padding: 6px 4px; border: 1px solid #2a2c36; }
  #chat .chat-log { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
  .pv-err { color: #ff7a70; white-space: pre-wrap; font: 12px ui-monospace, monospace; }
</style></head>
<body class="pv vtt game system-pf2e theme-dark">
<div class="pv-bar">
  <b>Chat Cards</b>
  <a href="?as=gm">GM</a><a href="?as=player">player</a><a href="?as=stream">stream</a>
  <a href="?w=400">400px</a><a href="?compact=1">compact</a><a href="?pending=1">beat</a><a href="?merged=1">merged</a><a href="?iwr=post">IWR applied</a><a href="?iwr=pre">IWR hint</a><a href="?venom=1&theme=light">GM-only note</a><a href="?comp=all&bands=1">competence</a><a href="?comp=all&bands=1&as=player&results=0">competence, player, no results</a>
</div>
<pre class="pv-err" id="err"></pre>
<section id="chat" class="sidebar-tab chat-sidebar"><ol class="chat-log"></ol></section>
<script type="module">
const LANG = ${JSON.stringify(LANG)};
const q = new URLSearchParams(location.search);
const AS = q.get("as") ?? "gm";
document.documentElement.style.setProperty("--pv-w", (Number(q.get("w")) || 300) + "px");
if (q.get("compact") === "1") document.body.classList.add("glcc-compact");
document.body.classList.add("glcc-on");
// Foundry draws the sidebar in its light theme by default, and PF2e keys its GM-only ground to it
if (q.get("theme") === "light") document.getElementById("chat").classList.add("themed", "theme-light");
const t = (k, d) => { let s = LANG[k] ?? k; if (d) s = s.replace(/\\{(\\w+)\\}/g, (_, n) => (n in d ? String(d[n]) : "{" + n + "}")); return s; };
try {
  const [{ readCard }, { renderCard }, { mountCard, fitTraits }, { summarize, turnGroups, areaLinks }, { MATERIAL_COLORS, DAMAGE_ONLY_COLORS }, env, merge] = await Promise.all([
    import("${rel}/scripts/features/chat-cards/read.mjs"),
    import("${rel}/scripts/features/chat-cards/render.mjs"),
    import("${rel}/scripts/features/chat-cards/takeover.mjs"),
    import("${rel}/scripts/features/chat-cards/groups.mjs"),
    import("${rel}/scripts/features/pf2e-aoe/render/look.mjs"),
    import("${rel}/tools/chat-cards-preview-env.mjs"),
    import("${rel}/scripts/features/chat-cards/merge.mjs")
  ]);
  const file = AS === "player" ? "player" : "gm";
  const data = await (await fetch("${rel}/tools/fixtures/chat-cards/pf2e-8.7.2-" + file + ".json")).json();
  const only = q.get("only")?.split(",");
  let messages = data.messages.filter((m) => (m.raw.content || m.raw.rolls.length) && m.raw.speaker?.alias !== "Foundry Virtual Tabletop")
    .filter((m) => !only || only.includes(m.id));
  // Flatfinder's competence checks, in the captured log's place
  if (q.get("bands") === "1") messages = env.competenceCases(data.messages).filter((m) => !only || only.includes(m.id));
  const COMP = ["skills", "all"].includes(q.get("comp")) ? { mode: q.get("comp") } : null;
  // Merge, as the host does it: one message from Valeros's two damage rolls, in the newer one's place
  if (q.get("merged") === "1") {
    const [a, b] = ["wYoHSHG4Ud8B2Lb3", "glmXjYt7eI7oFLXb"].map((id) => messages.find((m) => m.id === id));
    if (a && b) {
      const made = merge.mergedMessageData(a.raw, b.raw, { names: ["+1 Striking Longsword", "+1 Striking Longsword"], label: "Damage Roll",
        outcomeLabel: (k) => t("GLCC.degree.attack." + k) });
      const id = "mergedPreview0001";
      const raw = { ...made, _id: id, author: b.raw.author, timestamp: b.raw.timestamp, rolls: made.rolls.map((r) => JSON.stringify(r)) };
      const m = { id, raw, html: b.html.replaceAll(b.id, id) };
      messages = messages.filter((x) => x !== a).map((x) => (x === b ? m : x));
    }
  }
  const colors = { ...MATERIAL_COLORS, ...DAMAGE_ONLY_COLORS };
  const sums = messages.map((m) => summarize(m.raw));
  const links = areaLinks(sums);
  const groups = turnGroups(sums);
  const ol = document.querySelector("#chat .chat-log");
  const pending = q.get("pending") === "1";
  const log = messages.map((m) => m.raw);
  let stunned = false;
  const STUN_NOTE = '<ul class="notes"><li class="roll-note" data-item-id="sb" data-visibility="all"><strong>Stunning Blows</strong> The target must succeed at a '
    + '<a class="inline-check with-repost" data-pf2-check="fortitude" data-against="monk" data-pf2-traits="incapacitation" data-override-traits="" data-pf2-label="Monk DC"><i class="fa-solid fa-dice-d20"></i><span class="label">DC 21 Fortitude</span></a>'
    + ' save against your class DC or be <a class="content-link" draggable="true"><i class="fa-solid fa-face-dizzy"></i>Stunned 1</a> (or <a class="content-link" draggable="true"><i class="fa-solid fa-face-dizzy"></i>Stunned 3</a> on a critical failure).</li></ul>';
  // a creature's GM-only affliction note on its Strike (PF2e marks it data-visibility="gm", the DC inside too)
  let venomed = false;
  const VENOM_NOTE = '<ul class="notes"><li class="roll-note" data-visibility="gm"><strong>Whiptail Centipede Venom</strong> '
    + '<p><strong>Saving Throw</strong> <a class="inline-check with-repost" data-pf2-check="fortitude" data-pf2-dc="14"><i class="fa-solid fa-dice-d20"></i><span class="label"><span data-visibility="gm">DC 14</span> Fortitude</span></a></p>'
    + '<p><strong>Maximum Duration</strong> 6 rounds</p><p><strong>Stage 1</strong> <a class="inline-roll roll" data-mode="roll"><i class="fa-solid fa-dice-d20"></i>1d8 poison</a> damage and <a class="content-link" draggable="true"><i class="fa-solid fa-face-dizzy"></i>Clumsy 1</a> (1 round)</p></li></ul>';
  for (const m of messages) {
    const holder = document.createElement("div");
    holder.innerHTML = m.html;
    const li = holder.firstElementChild;
    ol.append(li);
    if (q.get("venom") === "1" && !venomed && m.raw.flags?.pf2e?.context?.type === "attack-roll") {
      venomed = true;
      const head = li.querySelector(".message-header");
      const fl = head.querySelector(".flavor-text") ?? head.appendChild(Object.assign(document.createElement("span"), { className: "flavor-text" }));
      fl.insertAdjacentHTML("beforeend", VENOM_NOTE);
    }
    if (q.get("stun") === "1" && !stunned && m.raw.flags?.pf2e?.context?.type === "damage-roll" && (m.raw.flags.pf2e.context.domains ?? []).includes("strike-damage")) {
      stunned = true;
      const head = li.querySelector(".message-header");
      const fl = head.querySelector(".flavor-text") ?? head.appendChild(Object.assign(document.createElement("span"), { className: "flavor-text" }));
      fl.insertAdjacentHTML("beforeend", STUN_NOTE);
    }
    const e = env.envFor(m, { as: AS, messages, links, sums });
    // the host's merge offer and Split, on the fixtures: the GM, or the author of every message involved
    const may = (raw) => AS === "gm" || (AS === "player" && raw.author !== "8UB9mKQki6GwgMyL");
    const partner = may(m.raw) && !merge.sourcesOf(m.raw) ? merge.mergeOffer(log, m.id, groups) : null;
    const older = partner ? messages.find((x) => x.id === partner) : null;
    if (older && may(older.raw)) e.merge = { name: env.envFor(older, { as: AS, messages, links, sums }).item?.name ?? "", total: JSON.parse(older.raw.rolls[0]).total };
    e.canSplit = may(m.raw);
    // weakness, resistance and immunity on the rows, as PF2e states them (iwr.mjs)
    const IWR = q.get("iwr");
    if (IWR && m.raw.flags?.pf2e?.context?.type === "damage-roll" && e.targets?.length) {
      const total = JSON.parse(m.raw.rolls[0]).total;
      const POST = [
        // Spectre on Augnagar (feem, 2026-12-10): two long reasons, which must wrap rather than run off the row
        (n) => ({ amount: n, taken: Math.max(0, n - 6), applications: [{ category: "weakness", type: "Personal Antithesis (Spectre)", adjustment: 6 }, { category: "resistance", type: "physical (except cold iron)", adjustment: -12 }], visibility: "gm", canUndo: true }),
        (n) => ({ amount: n, taken: Math.max(0, n - 8), shield: true, applications: [{ category: "resistance", type: "fire 3", adjustment: -3 }], visibility: "all", canUndo: true }),
        (n) => ({ amount: n, taken: 0, applications: [{ category: "immunity", type: "fire", adjustment: -n }], visibility: "gm", canUndo: false })
      ];
      const PRE = [
        { kind: "up", items: [{ category: "weakness", type: "fire", label: "Fire" }] },
        { kind: "mixed", items: [{ category: "weakness", type: "slashing", label: "Slashing" }, { category: "resistance", type: "physical", label: "Physical (except silver)" }] },
        { kind: "none", items: [{ category: "immunity", type: "fire", label: "Fire" }] }
      ];
      e.targets = e.targets.map((row, i) => {
        if (IWR === "pre") return { ...row, hint: PRE[i % PRE.length] };
        const mult = { criticalSuccess: 0, success: 0.5, failure: 1, criticalFailure: 2 }[row.save?.outcome] ?? 1;
        return { ...row, applied: POST[i % POST.length](Math.floor(total * mult)), dexDefense: AS !== "gm" && q.get("dex") === "1" };
      });
    }
    if (COMP) e.competence = COMP;
    if (q.get("results") === "0" && AS !== "gm") e.viewer = { ...e.viewer, metagame: { ...e.viewer.metagame, results: false } };
    if (q.get("dcs") === "1" && AS !== "gm") e.viewer = { ...e.viewer, metagame: { ...e.viewer.metagame, dcs: true } };
    if (!e.opposer && e.targets?.length === 1) e.opposer = { name: e.targets[0].name };
    let raw = m.raw;
    if (q.get("decisive") === "1" && ["attack-roll", "spell-attack-roll"].includes(raw.flags?.pf2e?.context?.type) && raw.flags.pf2e.context.target) {
      raw = structuredClone(raw);
      const own = (raw.flags["gluniverse-foundry-modules"] ??= {});
      own["cc.dc"] = { actor: raw.flags.pf2e.context.target.actor, token: raw.flags.pf2e.context.target.token,
        mods: [{ slug: "off-guard", label: "Off-guard", modifier: -2, type: "circumstance", enabled: true, ignored: false }] };
    }
    const card = readCard(raw, e);
    const compact = q.get("compact") === "1";
    const spent = env.spent(m, sums);
    const markup = renderCard(card, { t, spent, colors, state: { pending: pending && m.raw.rolls.length > 0 }, tally: !!e.tally, said: env.said(m, sums, groups), compact });
    mountCard(li, markup, card, { pending: pending && m.raw.rolls.length > 0, spent, truth: !!e.viewer?.truth, t });
    const g = groups[m.id];
    li.classList.toggle("glcc-cont", !!g && !g.head);
    li.classList.toggle("glcc-tail-no", !!g && !g.tail);
  }
  // the host's two presses this page can play: the working's fold and the trait row's "+N"
  document.addEventListener("click", (ev) => {
    const tally = ev.target.closest('[data-glcc-action="targets"]');
    if (tally) { tally.setAttribute("aria-expanded", String(tally.getAttribute("aria-expanded") !== "true")); return; }
    const fold = ev.target.closest('[data-glcc-action="fold"]');
    if (fold) { fold.setAttribute("aria-expanded", String(fold.closest(".glcc-card").classList.toggle("glcc-open"))); return; }
    const more = ev.target.closest('[data-glcc-action="traits"]');
    if (more) more.setAttribute("aria-expanded", String(more.closest(".glcc-traits").classList.toggle("glcc-traits--open")));
  });
  if (q.get("compact") === "1") {
    await document.fonts.ready;
    for (const root of document.querySelectorAll(".glcc-card")) fitTraits(root);
  }
  if (q.get("open") === "1") for (const c of document.querySelectorAll(".glcc-card:has(.glcc-opens)")) c.classList.add("glcc-open");
  if (pending) setTimeout(() => {
    for (const c of document.querySelectorAll(".glcc-card.glcc-pending")) { c.classList.remove("glcc-pending"); c.classList.add("glcc-landed"); }
  }, Number(q.get("land")) || 1500);
  window.__ready = true;
} catch (e) {
  document.getElementById("err").textContent = (e && e.stack) || String(e);
  window.__ready = true;
}
</script></body></html>`;
writeFileSync(OUT, page);
console.log(`wrote ${relative(ROOT, OUT)} (Foundry CSS: ${FOUNDRY ? "yes" : "no"}, PF2e: ${PF2E ? "yes" : "no"}). Serve with node tools/preview-server.mjs`);
