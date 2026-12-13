/** "etched" is the original saved setting. Both casts use the same moving
 * seam as their portrait shutters. The ink is still during roll selection. */

export const SHED_ORDER = Object.freeze(["screen", "seam"]);
export const uniforms = [{ name: "uCuts", type: "vec4" }, { name: "uScreen", type: "float" }];

export function write(u, f) {
  const c = f.curves ?? {};
  u.uCuts = [c.roster ?? 0, c.flash ?? 0, c.streak ?? 0, f.allows("seam") ? 1 : 0];
  u.uScreen = f.allows("screen") ? 1 : 0;
}

export const fragment = `
void main() {
  vec2 uv = gl_FragCoord.xy/uRes;
  vec2 p = (uv-.5)*vec2(uRes.x/uRes.y,1.);
  // A soft falloff plates the portraits against any map. A single
  // travelling edge follows the sort. No mechanical grid underneath.
  float grain = uScreen * fract(52.982 * fract(dot(gl_FragCoord.xy,vec2(.06711,.00583))));
  float vignette = smoothstep(.12,.94,length(p));
  float light = .016 * (1. - vignette) + .008 * grain;
  float cut = uCuts.y * (1. - smoothstep(.0,.24,abs(p.y)));
  float seam = abs(p.x + .28*p.y - .88*(1.-uCuts.x));
  float course = uCuts.w * uCuts.z * (1. - smoothstep(.0,.48,seam));
  vec3 col = uInk + uAccent * (light + .042 * course) + uHot * .31 * cut;
  float alpha = (uPhase == 1. ? .76 : .92)*uIntensity;
  outColor = vec4(col*alpha,alpha);
}`;

export default { id: "etched", fragment, uniforms, write, SHED_ORDER };
