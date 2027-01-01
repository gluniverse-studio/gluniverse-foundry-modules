/** Emotes: whose face this client shows, and what each viewer may call it. */
import { SUITE_ID } from "../../core/const.mjs";
import { Features } from "../../core/registry.mjs";
import { seesTruth } from "../../core/gm-authority.mjs";
import { identityOf } from "../roleplay-chat/identity.mjs";

const rp = () => { try { return Features.on("roleplay-chat") ? game.modules.get(SUITE_ID)?.api?.features?.["roleplay-chat"] ?? null : null; } catch { return null; } };

export const tokenOf = ({ scene, token }) => (token ? game.scenes.get(scene)?.tokens.get(token) ?? null : null);
export const actorOf = (w) => tokenOf(w)?.actor ?? game.actors.get(w.actor) ?? null;

const fromToken = (doc) => ({ scene: doc.parent?.id ?? null, token: doc.id, actor: doc.actorId ?? null });
/** An actor's token on the map this client looks at, if it has one it can see. */
function onMap(actor) {
  const all = actor.getActiveTokens?.(true, true) ?? [];
  return all.find((d) => !d.hidden) ?? all[0] ?? null;
}

/**
 * Who shows an emote here: { scene, token, actor }, or null. As Roleplay Chat's chip has it while
 * that is on; else the token that is selected, else one's own hero. The narrator has no face, so
 * for a GM it falls back to the token they selected.
 */
export function me() {
  const s = rp()?.speaker?.();
  const d = s && s.kind !== "narrator" ? s.speakerData : null;
  if (d?.token && game.scenes.get(d.scene)?.tokens.get(d.token)) return { scene: d.scene, token: d.token, actor: d.actor ?? null };
  if (d?.actor) return { scene: null, token: null, actor: d.actor };
  const held = canvas?.ready ? canvas.tokens?.controlled?.find((t) => t.document.isOwner)?.document : null;
  if (held) return fromToken(held);
  const hero = game.user.character ?? (game.user.isGM ? null : game.actors.find((a) => a.type === "character" && a.isOwner) ?? null);
  if (!hero) return null;
  const doc = onMap(hero);
  return doc ? fromToken(doc) : { scene: null, token: null, actor: hero.id };
}

/**
 * Hidden from the players by the GM: then only the GMs are told. Somebody with no token named is
 * hidden if the tokens they have, on any map, all are.
 */
export function isHidden(w) {
  const doc = tokenOf(w);
  if (doc) return doc.hidden;
  const all = game.actors.get(w.actor)?.getDependentTokens?.() ?? [];
  return all.length > 0 && all.every((d) => d.hidden);
}

/** The name and picture this viewer may have of somebody. */
export function faceOf(w, user = null) {
  const token = tokenOf(w), actor = actorOf(w);
  const who = identityOf({ speaker: { scene: w.scene, token: w.token, actor: w.actor, alias: token?.name ?? actor?.name ?? "" }, author: user ?? { isGM: !actor?.hasPlayerOwner }, flags: {} });
  return { name: who.name, img: token?.texture?.src ?? who.img };
}

/** May that user show an emote as them? */
export function mayBe(w, user) {
  if (!user) return false;
  if (seesTruth(user)) return true;
  const actor = actorOf(w);
  return !user.isGM && !!actor?.testUserPermission(user, "OWNER");
}
