/**
 * The suite's tools in an AppV1 sheet's title bar, behind one button.
 *
 * PF2e's actor sheets are still AppV1, whose title bar prints every header
 * button in a row. Eight features each add one to an NPC sheet (Standee,
 * Frame For Stream, Scale, Creaturedex, Effect look, Recall Knowledge,
 * Critical, Portrait frame), which squeezed the window title to nothing and
 * pushed Close off the window. A feature marks its button with `sheetTool()`
 * and keeps adding it from its own hook exactly as before; `wireSheetTools()`
 * runs after every feature's hooks and moves the marked buttons into one
 * "GLUniverse" button that opens Foundry's own context menu. ApplicationV2
 * sheets need none of this: their header controls are already a menu.
 *
 * Nothing here decides who sees a tool; each feature's hook still does.
 */

const TOOL = Symbol.for("gluniverse.sheetTool");
const ACTIVE = Symbol.for("gluniverse.sheetTool.active");
const TOOLS = Symbol.for("gluniverse.sheetTools");
const OWNER = Symbol.for("gluniverse.sheetTools.owner");

/** The menu button's class: one word, because Foundry finds a clicked button by `classList.contains(b.class)`. */
export const MENU_CLASS = "gl-sheet-tools";

/**
 * The AppV1 header hooks the suite's tools arrive on. A sheet fires one per
 * class in its chain, up to its base application (`ActorSheet` for every
 * actor sheet), so the collapse runs on each and accumulates.
 */
export const HEADER_HOOKS = Object.freeze([
  "getActorSheetHeaderButtons",
  "getItemSheetHeaderButtons",
  "getJournalSheetHeaderButtons",
  "getJournalPageSheetHeaderButtons",
  "getJournalTextPageSheetHeaderButtons",
  "getSceneSheetHeaderButtons",
  "getSceneConfigHeaderButtons",
  "getApplicationHeaderButtons",
  "getApplicationV1HeaderButtons",
]);

/**
 * Mark an AppV1 header button as one of the suite's. `active`, when given,
 * says whether a switch-like tool is on; the menu draws it as a switch.
 * @template {object} B
 * @param {B} button
 * @param {{ active?: () => boolean }} [opts]
 * @returns {B}
 */
export function sheetTool(button, { active } = {}) {
  if (!button || typeof button !== "object") return button;
  button[TOOL] = true;
  if (typeof active === "function") button[ACTIVE] = active;
  return button;
}

export const isSheetTool = (button) => !!button?.[TOOL];

/**
 * Move every marked button into the menu. Pure on the array: exported for the
 * check tool. Fewer than two tools stay where they are (a menu of one is a
 * click for nothing); a later hook in the chain that brings a second collapses
 * both. Tools keep the order they had in the title bar, and a class seen twice
 * (a feature that re-adds its button on a later hook) is kept once.
 * @param {object[]} buttons  Foundry's header button list, changed in place.
 * @param {{ label?: string, tooltip?: string, open?: Function }} [menu]
 */
export function collapseSheetTools(buttons, { label = "", tooltip = "", open = () => {} } = {}) {
  if (!Array.isArray(buttons)) return buttons;
  let menu = buttons.find((b) => b?.class === MENU_CLASS);
  const marked = buttons.filter(isSheetTool);
  if (!marked.length) return buttons;
  if (!menu && marked.length < 2) return buttons;
  const tools = menu ? menu[TOOLS] : [];
  const seen = new Set(tools.map((b) => b.class));
  const fresh = marked.filter((b) => !seen.has(b.class) && seen.add(b.class));
  tools.unshift(...fresh);
  for (let i = buttons.length - 1; i >= 0; i--) if (isSheetTool(buttons[i])) buttons.splice(i, 1);
  if (!menu) {
    menu = { class: MENU_CLASS, icon: "fa-solid fa-layer-group", label, tooltip, onclick: (event) => open(event, menu[TOOLS]) };
    menu[TOOLS] = tools;
    // Just before Close, so the system's own buttons keep their places.
    const close = buttons.findIndex((b) => b?.class === "close");
    buttons.splice(close < 0 ? buttons.length : close, 0, menu);
  }
  return buttons;
}

/** The entries the context menu draws, in both the v13 (name/callback) and v14 (label/onClick) shapes. */
export function menuEntries(tools) {
  return tools.map((b) => {
    const on = typeof b[ACTIVE] === "function" ? !!b[ACTIVE]() : null;
    const run = (event) => b.onclick?.(event);
    return {
      label: b.label ?? "",
      name: b.label ?? "",
      icon: `<i class="${String(b.icon ?? "").replace(/"/g, "")}"></i>`,
      classes: ["gl-sheet-tool", on === null ? "" : `is-switch ${on ? "is-on" : "is-off"}`].filter(Boolean).join(" "),
      onClick: (event) => run(event),
      callback: (_target, event) => run(event),
    };
  });
}

function openMenu(event, tools) {
  event?.preventDefault?.();
  event?.stopPropagation?.();
  const target = event?.currentTarget ?? event?.target?.closest?.(`.${MENU_CLASS}`);
  const CM = foundry.applications?.ux?.ContextMenu;
  const Impl = CM?.implementation ?? CM;
  if (!target || !Impl || !tools?.length) return;
  // A second press on the same button closes the menu it opened.
  if (ui.context?.[OWNER] === target) {
    ui.context.close();
    return;
  }
  const menu = new Impl(document.createElement("div"), null, menuEntries(tools), {
    eventName: "gl-sheet-tools",
    fixed: true,
    jQuery: false,
    relative: "target",
    classes: ["gl-sheet-tools-menu"],
    onClose: () => target.classList.remove("context"),
  });
  menu[OWNER] = target;
  ui.context?.close?.({ animate: false });
  ui.context = menu;
  menu.render(target, { event: event?.originalEvent ?? event });
}

let wired = false;

/** Called once from `ready`, after every feature's onReady, so it runs after their header hooks. */
export function wireSheetTools() {
  if (wired) return;
  wired = true;
  const label = () => game.i18n.localize("GLS.sheetTools.label");
  const tooltip = () => game.i18n.localize("GLS.sheetTools.hint");
  const collapse = (_app, buttons) => {
    try {
      collapseSheetTools(buttons, { label: label(), tooltip: tooltip(), open: openMenu });
    } catch {
      /* never break a sheet's header */
    }
  };
  for (const hook of HEADER_HOOKS) Hooks.on(hook, collapse);
}
