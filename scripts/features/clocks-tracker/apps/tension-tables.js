/**
 * The GM's per-scene Complication settings: the region's hostility (the column
 * a Severity's 2d6 is read on) and one RollTable per Severity, each overriding
 * the world's (Control Center → Tension Clock). A UUID can be pasted, or a
 * RollTable dropped on its row. The tables are written whole through the store,
 * so a row the GM cleared does not survive the merge.
 */

import { escapeHTML } from "../../../core/util.mjs";
import { HOSTILITIES, SEVERITIES } from "../tension/const.mjs";
import { sceneHostility, sceneTables, setSceneHostility, setSceneTables, worldHostility, worldTables } from "../tension/store.mjs";

const L = (k, d) => (d ? game.i18n.format(k, d) : game.i18n.localize(k));

async function tableName(uuid) {
  if (!uuid) return "";
  try { const t = await fromUuid(uuid); return t?.name ?? uuid; } catch { return uuid; }
}

export async function openSceneTables(scene) {
  if (!scene || !game.user?.isGM) return;
  const { DialogV2 } = foundry.applications.api;
  const own = sceneTables(scene);
  const world = worldTables();
  const own0 = sceneHostility(scene) ?? "";
  const opts = [`<option value=""${own0 ? "" : " selected"}>${escapeHTML(L("GLTN.tables.hostilityWorld", { name: L(`GLTN.hostility.${worldHostility()}`) }))}</option>`]
    .concat(HOSTILITIES.map((h) => `<option value="${h}"${own0 === h ? " selected" : ""}>${escapeHTML(L(`GLTN.hostility.${h}`))}</option>`)).join("");
  let rows = `<label class="gltn-tablerow is-hostility"><span>${escapeHTML(L("GLTN.tables.hostility"))}</span><select name="hostility">${opts}</select></label>`;
  for (const s of SEVERITIES) {
    const wn = await tableName(world[s]);
    rows += `<label class="gltn-tablerow" data-sev="${s}"><span>${escapeHTML(L(`GLTN.severity.${s}`))}</span>`
      + `<input type="text" name="${s}" value="${escapeHTML(own[s])}" placeholder="${escapeHTML(wn ? L("GLTN.tables.world", { name: wn }) : L("GLTN.tables.none"))}"></label>`;
  }
  const result = await DialogV2.prompt({
    window: { title: L("GLTN.tables.title") },
    classes: ["gltn-dialog"],
    content: `<p class="gltn-hint">${escapeHTML(L("GLTN.tables.hint"))}</p><div class="gltn-tables">${rows}</div>`,
    ok: {
      label: L("Save"),
      callback: (_ev, button) => ({
        hostility: button.form.elements.hostility?.value ?? "",
        tables: Object.fromEntries(SEVERITIES.map((s) => [s, button.form.elements[s]?.value ?? ""]))
      })
    },
    render: (_ev, dialog) => {
      const el = dialog?.element ?? dialog;
      el?.querySelectorAll?.("input[type=text]").forEach((input) => {
        input.addEventListener("dragover", (e) => e.preventDefault());
        input.addEventListener("drop", (e) => {
          e.preventDefault();
          try {
            const data = JSON.parse(e.dataTransfer.getData("text/plain"));
            if (data?.type === "RollTable" && data.uuid) input.value = data.uuid;
          } catch { /* not a document drag */ }
        });
      });
    },
    rejectClose: false
  });
  if (!result) return;
  await setSceneTables(scene, result.tables);
  if ((result.hostility || "") !== own0) await setSceneHostility(scene, result.hostility || null);
}
