/**
 * PF2e Flatten — entry point.
 *
 * Applies the "Proficiency Without Level" variant rule to PF2e actors by adding
 * a custom modifier equal to (negative) their level. Supports automatic
 * flattening of compendium-dragged actors, half-level proficiency, and bulk
 * flatten/unflatten from the Actors sidebar.
 */
import { MODULE_ID, Settings } from "./constants.js";
import { addContextMenuOptions, renderDirectoryButtons } from "./directory.js";
import { flattenActor, hasModifier, isUpdatable, refreshActor } from "./flatten.js";
import { getSetting, registerSettings } from "./settings.js";
import { patchActorSheets } from "./sheet.js";
import { seesTruth } from "../../core/gm-authority.mjs";

// Re-exported so the adapter can register the feature's settings unconditionally.
export { registerSettings };

/**
 * Init-phase wiring (run only when the feature is enabled & available). This is
 * everything the standalone module previously registered at the top level.
 */
export function onInit() {
	// Sidebar UI: bulk buttons + per-actor context menu entries.
	// v13+ renamed the directory context hook to the `get<Document>ContextOptions`
	// pattern; the old `getActorDirectoryEntryContext` no longer fires on v14.
	Hooks.on("renderActorDirectory", renderDirectoryButtons);
	Hooks.on("getActorContextOptions", addContextMenuOptions);

	// Auto-flatten freshly created actors (e.g. dragged from a compendium).
	Hooks.on("createActor", async (actor, _options, userId) => {
		if (game.user.id !== userId) return;
		if (isUpdatable(actor) && getSetting(Settings.AUTO_FLATTEN)) {
			await flattenActor(actor);
		}
	});

	// Keep an already-flattened actor in sync when its level changes.
	Hooks.on("updateActor", async (actor, changed, _options, userId) => {
		if (game.user.id !== userId) return;
		if (changed?.system?.details?.level?.value === undefined) return;
		if (!isUpdatable(actor) || !hasModifier(actor)) return;
		if (await refreshActor(actor)) {
			ui.notifications.info(
				game.i18n.format(`${MODULE_ID}.notifications.reapplied`, { name: actor.name }),
			);
		}
	});
}

/**
 * Ready-phase wiring. Once the system has registered its sheets, stop
 * flattening from painting statistics red while leaving condition/effect
 * colouring intact.
 */
export function onReady() {
	patchActorSheets();
	warnNativePwol();
}

/**
 * PF2e's own Proficiency without Level variant takes the level off as well,
 * so with both on a flattened creature loses it twice. Trueworld and Level
 * Ground (both removed) switched PF2e's variant on; tell the GM, never flip a
 * system setting for them.
 */
function warnNativePwol() {
	// a GM who is not the stream login: the warning is permanent and would sit on the broadcast
	if (!seesTruth()) return;
	let native = false;
	try { native = game.settings.get("pf2e", "proficiencyVariant") === true; } catch { return; }
	if (native) ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.notifications.nativePwol`), { permanent: true });
}
