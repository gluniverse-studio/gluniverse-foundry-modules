/**
 * GLUniverse Suite — single entry point.
 *
 * Imports the core framework and every feature adapter (each self-registers
 * with the Suite registry on import), then drives the shared lifecycle:
 *
 *   init  → register all settings (so every toggle/menu exists), then run
 *           onInit for enabled+available features.
 *   ready → wire the shared socket channel, run one-time migrations, then run
 *           onReady for enabled+available features. Finally expose the API.
 */

import { SUITE_ID, SUITE_TITLE, log } from "./core/const.mjs";
import { Suite, Features } from "./core/registry.mjs";
import { registerCoreSettings, applyUiScale, applySheetHeaderIconOnly } from "./core/settings.mjs";
import { buildCatalog } from "./core/catalog.mjs";
import { initSocketDispatcher } from "./core/socket.mjs";
import { runMigrations } from "./core/migration.mjs";
import { initFaceFrameSocket } from "./core/face-frame.mjs";
import { Budget } from "./core/budget.mjs";
import { initWindowScale } from "./core/ui-scale.mjs";
import { wireSheetTools } from "./core/sheet-tools.mjs";
import { wirePortraitCropper } from "./core/portrait-cropper.mjs";
import { warnLegacyConflicts } from "./core/legacy-conflicts.mjs";

// Side-effecting import: every feature calls Suite.register(...) on load.
import "./features/index.mjs";

Hooks.once("init", async () => {
  Suite.validate();
  registerCoreSettings();
  // Suite windows take the Interface Scale through Foundry's position.scale.
  initWindowScale();
  applyUiScale();
  Suite.registerAllSettings();
  // Catalog every registered suite setting/menu and hide them from Foundry's
  // native Settings sheet — the Control Center is the single grouped surface.
  buildCatalog();
  // A scene load is not a slow machine. At 60 Hz every interval sits above the
  // recovery threshold, so effects shed during a load would stay shed for the
  // rest of the session without this.
  Hooks.on("canvasReady", () => Budget.settle());
  await Suite.runPhase("onInit");
  log(`Initialised — ${Suite.all().filter((f) => Suite.enabled(f.id)).length}/${Suite.all().length} features active.`);
});

Hooks.once("ready", async () => {
  // Reflect this client's saved interface scale before any feature paints.
  applyUiScale();
  // Reflect the GM's icon-only sheet-header-button choice on this client.
  applySheetHeaderIconOnly();
  initSocketDispatcher();
  initFaceFrameSocket();
  await runMigrations();
  await Suite.runPhase("onReady");
  // One Portrait Framing button for every surface the features registered.
  wirePortraitCropper();
  // After every feature has added its header hooks: their sheet buttons go
  // into one menu so an AppV1 title bar keeps its title and its Close button.
  wireSheetTools();
  // A standalone module the suite replaced, still enabled, runs beside its
  // feature with nothing said (two stream cameras, two cut-ins): tell the GM.
  warnLegacyConflicts(Suite);

  const mod = game.modules.get(SUITE_ID);
  if (mod) {
    mod.api = {
      Suite,
      Features,
      features: Object.fromEntries(
        Suite.all().map((f) => [f.id, f.api ?? null])
      ),
    };
  }
});
