/** Shared coordinate system, lighting and material primitives. Each weather
 *  program links just its own recipe. All colours are premultiplied. */
import { skies } from "./skies.mjs";
import { optics } from "./optics.mjs";
import { precipitation } from "./precipitation.mjs";
import { phenomena } from "./phenomena.mjs";

export const VERT = /* glsl */ `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

export const UNIFORMS = Object.freeze([
  "uHost", "uSpan0", "uPx", "uPhase", "uI", "uTint", "uGlow", "uDir", "uSeed",
  "uShed", "uP", "uFlash", "uBolt", "uBoltA", "uWatch", "uMix"
]);

const COMMON = /* glsl */ `#version 300 es
precision highp float;
uniform vec2 uHost;
uniform float uSpan0;
uniform float uPx;
uniform float uPhase;
uniform float uI;
uniform vec3 uTint;
uniform vec3 uGlow;
uniform vec2 uDir;
uniform float uSeed;
uniform vec4 uShed;
uniform vec4 uP;
uniform float uWatch;
uniform float uMix;
out vec4 outColor;

const float TAU = 6.28318530718;
float px, H, y, wind;
bool depth, haze;
vec3 ice;
float sat(float t) { return clamp(t, 0., 1.); }
float sq(float t) { return t*t; }
float fall(float a, float b, float x) { return 1. - smoothstep(a,b,x); }
float edge(float d) { return sat(.5 - d * uPx); }
float stroke(float d, float w) { return edge(abs(d) - max(w, .5*px)); }
vec4 ink(vec3 c, float a) { return vec4(clamp(c,0.,1.) * sat(a), sat(a)); }
vec4 over(vec4 a, vec4 b) { return a + (1.-a.a)*b; }
mat2 rot(float a) { float c=cos(a), s=sin(a); return mat2(c,s,-s,c); }

// Phase never enters a nonperiodic expression. A scroll is a whole number
// of tiles, an oscillator a whole number of revolutions.
float turns(float k) { return floor(max(k,0.)+.5); }
float cycle(float k) { return uPhase * turns(k); }
float wave(float k, float offset) { return sin(TAU * (cycle(k) + offset)); }
float hash(vec2 v) {
  vec3 q=fract(vec3(v.xyx)*vec3(.1031,.1030,.0973) + uSeed*.0137);
  q += dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float noise8(vec2 p) {
  vec2 i=floor(p), f=fract(p);
  f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(hash(mod(i,8.)),hash(mod(i+vec2(1,0),8.)),f.x),
             mix(hash(mod(i+vec2(0,1),8.)),hash(mod(i+1.,8.)),f.x),f.y);
}
// Domain warp at a different rate from transport gives evolving eddies.
// The integer octave transform preserves both lattice periods.
float vapor(vec2 q) {
  float n=.58*noise8(q);
  q=mat2(2.,-1.,1.,2.)*q+2.37;
  n+=.26*noise8(q);
  if (!haze) return n+.08;
  q=mat2(2.,1.,-1.,2.)*q+1.93;
  return n+.11*noise8(q)+.05*noise8(q*2.);
}
vec2 flow(vec2 p, vec2 size, float speed) {
  vec2 q=p/size;
  q.x-=8.*cycle(speed)*wind;
  if (haze) q.y+=.65*(noise8(vec2(p.x/size.x*.63,y*2.+8.*cycle(1.)))-.5);
  return q;
}

// A street of independently paced lanes. Quantise each lane's displacement
// to complete 16-cell repeats. Jitter the phase, shape, size and sway per
// particle. The local frame is (across path, along path), +Y points ahead.
struct Drop { vec2 d; float r; float seed; float alpha; };
Drop lane(vec2 p, vec2 dir, vec2 cell, float speed, float density, float sway, float salt) {
  vec2 q=vec2(dot(p,vec2(dir.y,-dir.x)),dot(p,dir))/cell;
  q.x+=salt*3.71;
  float track=hash(vec2(floor(q.x),salt));
  q.y+=track*13.1-16.*cycle(speed*(.72+.56*track));
  vec2 id=vec2(floor(q.x),mod(floor(q.y),16.))+salt;
  float seed=hash(id), b=hash(id+21.7);
  vec2 f=fract(q)-.5;
  f.x-=(b-.5)*(.52-2.*sway)+sway*wave(2.+5.*track,seed);
  f.y-=(seed-.5)*.43;
  return Drop(f*cell,.65+.65*b,seed,step(hash(id+3.2),density));
}
float halo(vec2 d,float r) { return exp(-dot(d,d)/sq(max(.5*px,r))); }
float spark(vec2 d,float r) {
  vec2 q=abs(d);
  return halo(d,r)+.62*fall(0.,r*4.,max(q.x,q.y))*stroke(min(q.x,q.y),.36);
}
vec4 stars(vec2 p,float density) {
  Drop s=lane(p,vec2(0,1),vec2(11.,12.),0.,density,0.,72.);
  float tw=.6+.4*wave(3.+6.*s.seed,s.seed);
  return ink(ice,s.alpha*tw*spark(s.d,.65*s.r));
}
vec4 air(float top,float bottom) {
  return ink(mix(uGlow,uTint,y),mix(top,bottom,y)*(.56+.62*uI));
}
`;

const programs = { ...optics, ...skies, ...precipitation, ...phenomena };

export function fragmentShader(look) {
  const body = programs[look] ?? programs.clear;
  return `${COMMON}
${body}
void main() {
  vec2 p=vec2(uSpan0+gl_FragCoord.x/uPx,uHost.y-gl_FragCoord.y/uPx);
  px=1./uPx; H=uHost.y; y=p.y/H; wind=uDir.x<0.?-1.:1.;
  depth=uShed.x>.5; haze=uShed.y>.5;
  ice=mix(uTint,vec3(1.),.68);
  outColor=clamp(weather(p),0.,1.)*uMix;
}
`;
}
