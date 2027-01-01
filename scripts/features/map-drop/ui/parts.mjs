/** Drop a map in: small pieces its screens use. */
export const t = (k, d) => (d ? game.i18n.format(k, d) : game.i18n.localize(k));

/** h("button.a", { title, on: { click } }, ...children) */
export function h(spec, props = {}, ...kids) {
  const [tag, ...cls] = spec.split(".");
  const n = document.createElement(tag || "div");
  if (cls.length) n.className = cls.join(" ");
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "on") for (const [e, fn] of Object.entries(v)) n.addEventListener(e, fn);
    else if (k === "text") n.textContent = v;
    else if (k in n && typeof v !== "string") n[k] = v;
    else n.setAttribute(k, v === true ? "" : v);
  }
  if (tag === "button" && !props?.type) n.type = "button";
  n.append(...kids.flat().filter((k) => k || k === 0));
  return n;
}
export const btn = (label, fn, { main = false, ico = null, title = null } = {}) => h(`button.glmd-btn${main ? ".is-main" : ""}`, { title, "aria-label": label ? null : title, on: { click: fn } }, ico ? h(`i.fa-solid.fa-${ico}`, { "aria-hidden": "true" }) : null, label ? h("span", { text: label }) : null);
