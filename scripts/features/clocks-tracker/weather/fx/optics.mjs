/** Refraction, occlusion and rotating cloud systems. Use a position near
 *  either shoulder of the dial for wide hosts, centre it on small ones. */
const AXIS = /* glsl */ `
vec2 axis(vec2 p) {
  float x=uHost.x*.5;
  if(uHost.x/H>3.) x-=wind*min(uHost.x*.27,H*1.56);
  return (p-vec2(x,.49*H))/H;
}
`;

export const optics = {
  eclipse: AXIS + /* glsl */ `
vec4 weather(vec2 p) {
  vec2 q=axis(p);
  float radius=.22+.07*uI;
  float d=length(q)-radius;
  float a=atan(q.y,q.x)/TAU;
  // Wrap the angular coordinate exactly once around the noise lattice.
  float flare=vapor(vec2(8.*a+8.*cycle(1.),d*7.-8.*cycle(3.)));
  float rim=stroke(d*H,.92);
  float corona=exp(-abs(d)*(8.+12.*flare));
  float bead=halo((q-vec2(-.71,-.71)*radius)*H,3.8);
  vec4 c=over(stars(p,.45),ink(uGlow*.08,.46));
  c=over(ink(mix(uGlow,uTint,flare),corona*(.47+flare)),c);
  c=over(ink(uGlow*.02,edge(d*H)),c);
  return over(ink(ice,rim+bead),c);
}`,

  vortex: AXIS + /* glsl */ `
vec4 weather(vec2 p) {
  vec2 q=axis(p)*vec2(.57,1.);
  float r=length(q);
  float spin=atan(q.y,q.x)/TAU+wind*(cycle(2.)-.65*log(r+.09));
  vec2 s=vec2(spin*8.,r*9.+cycle(2.)*8.);
  float n=vapor(s+noise8(s));
  float arm=.5+.5*sin(TAU*(spin*3.+n*.33));
  float eye=smoothstep(.045,.21,r);
  float density=(n*.69+arm*.31)*eye;
  vec4 c=ink(uGlow*.2,.51);
  c=over(ink(mix(uGlow,uTint,sq(arm)),density*(.5+.67*uI)),c);
  return over(ink(ice,.54*smoothstep(.62,.93,density)),c);
}`,

  frost: /* glsl */ `
vec4 weather(vec2 p) {
  // Voronoi seams branch out of the cold edges of the glass.
  vec2 q=p/15.;
  float closest=10., second=10.;
  for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++) {
    vec2 cell=vec2(i,j), id=floor(q)+cell;
    vec2 v=cell+vec2(hash(id),hash(id+3.2))-fract(q);
    float d=dot(v,v);
    second=min(second,max(closest,d));
    closest=min(closest,d);
  }
  float branch=fall(.0,.065,sqrt(second)-sqrt(closest));
  float grain=vapor(p/vec2(12.,16.));
  float reach=abs(y-.5)*2.+.61*(grain-.5)+.08*wave(2.,-dot(p,uDir)/104.);
  float front=.94-.58*uI;
  float rim=smoothstep(front-.25,front+.23,reach);
  vec4 c=ink(mix(uGlow,uTint,grain),rim*(.23+.63*grain));
  c=over(ink(ice,branch*rim*.78),c);
  return over(stars(p,.24)*rim,c);
}`,

  mirage: /* glsl */ `
vec4 weather(vec2 p) {
  vec2 q=flow(p,vec2(45.,17.),2.);
  float ripple=.6*vapor(q)+.4*noise8(q*2.+vec2(0.,8.*cycle(3.)));
  float bend=y+.32*(ripple-.5)*uI+.055*wave(4.,p.x/115.);
  float split=sin(bend*48.)*.012;
  float r=fall(.0,.016,abs(fract(bend*2.+split)-.46));
  float b=fall(.0,.021,abs(fract(bend*2.-split)-.48));
  vec4 c=ink(mix(uGlow,uTint,ripple),.48*sq(ripple)*y);
  c=over(ink(uGlow,r*.72),c);
  return over(ink(ice,b*.56),c);
}`
};
