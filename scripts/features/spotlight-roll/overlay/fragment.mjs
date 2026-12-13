/** A soft wash of reflected light crosses the felt on impact. Nothing drifts while a player decides. */
export const FRAGMENT = `
void main() {
  vec2 p = (gl_FragCoord.xy - .5 * uRes) / uRes.y;
  float distanceFromDie = length((p + vec2(0.,.06)) * vec2(.8,1.1));
  float grain = fract(52.982 * fract(dot(gl_FragCoord.xy,vec2(.06711,.00583))));
  float w = .036 * (1. - smoothstep(.06,.76,distanceFromDie));
  if (uShed < .5) {
    float strike = (uDegT >= 0.) ? uDegT : uLandT;
    if (strike >= 0. && strike < .65) {
      float d = distanceFromDie-1.35*strike;
      float fade = 1.0-strike/.65;
      w += (1.-smoothstep(.0,.21,abs(d))) * fade * .115;
      // Two frames of ink followed by fine radial flecks travelling
      // out past the two numbers. No angular work on the hold.
      vec2 q = p + vec2(.0,.06);
      float a = atan(q.y,q.x+.00001);
      float ray = fract(sin(floor(a*81.3))*182.117);
      float taper = 1.-smoothstep(.002,.18,abs(d-.28*ray));
      w += (.11 + .45*step(.91,ray)) * taper * fade * fade * ray;
      w += .12 * (1.-smoothstep(0.,.065,strike)) * step(.75,ray);

    }
  }
  vec3 c = mix(uAccent, uDegColor, step(0.,uDegT));
  float a = (.8 + .13*smoothstep(.18,.78,length(p))) * smoothstep(0.,.31,uArrive);
  if (uOutT >= 0.) a *= 1.-smoothstep(0.,.34,uOutT);
  gl_FragColor = vec4((vec3(.016,.018,.029) + grain*.013 + sqrt(c)*w)*a,a);
}`;
