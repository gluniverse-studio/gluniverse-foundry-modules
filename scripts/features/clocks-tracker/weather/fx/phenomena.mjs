/** Small airborne subjects, supernatural fields and contact effects.
 *  The far plane can disappear independently of each look's defining mark. */
export const phenomena = {
  petals: /* glsl */ `
vec4 weather(vec2 p) {
  vec4 c=air(.08,.07);
  for(int i=0;i<3;i++) {
    if(i==0 && !depth) continue;
    float z=float(i)*.5;
    Drop d=lane(p,uDir,vec2(17.+13.*z),2.+z*2.,.3+.42*uI,.14,13.+z);
    float r=d.r*(1.55+2.17*z);
    vec2 q=rot(1.9*wave(3.+d.seed*4.,d.seed))*d.d;
    q.y+=.14*r*sq(q.x/r);
    float fold=wave(5.+d.seed*3.,d.seed);
    float leaf=length(vec2(q.x,q.y/(.25+.43*abs(fold))))-r;
    vec3 col=mix(uGlow,uTint,sat(.55-.38*q.y/r+.22*fold));
    c=over(ink(mix(col,ice,.33*stroke(q.y,.38)),edge(leaf)*d.alpha*(.52+.46*z)),c);
  }
  return c;
}`,

  dust: /* glsl */ `
vec4 weather(vec2 p) {
  float ash=uP.x;
  vec2 f=flow(p,vec2(52.,23.),2.);
  float plume=haze?vapor(f):.42;
  vec4 c=ink(mix(uGlow,uTint,.33),plume*(.24+.31*uI));
  for(int i=0;i<3;i++) {
    if(i==0 && !depth) continue;
    float z=float(i)*.5;
    Drop d=lane(p,uDir,vec2(5.+z*8.),2.+z*2.,.38+.36*uI,.16,24.+z);
    vec2 q=rot(2.*wave(6.,d.seed))*d.d;
    float r=d.r*(.44+.5*z);
    float grain=halo(q*vec2(1.,1.-.58*ash),r);
    vec3 albedo=mix(uTint,uGlow*.25,step(.59,d.seed));
    float coal=step(.84,d.seed)*ash*(.6+.4*wave(11.,d.seed));
    c=over(ink(mix(albedo,ice,coal),grain*d.alpha*(.46+z*.5)),c);
  }
  return c;
}`,

  embers: /* glsl */ `
vec4 weather(vec2 p) {
  vec2 q=p/vec2(19.,31.)+vec2(0.,8.*cycle(4.));
  q.x+=.32*wave(4.,y*.8)+.68*noise8(q);
  float heat=smoothstep(.42,1.23,y+.66*(vapor(q)-.47));
  vec4 c=ink(mix(uTint,uGlow,sq(heat)),heat*(.44+.56*uI));
  for(int i=0;i<3;i++) {
    if(i==0 && !depth) continue;
    float z=float(i)*.5;
    Drop d=lane(p,uDir,vec2(10.+z*9.,15.+z*10.),3.+z*4.,.31+.42*uI,.14,7.+z);
    float burn=(.6+.4*wave(7.+d.seed*8.,d.seed))*(.56+.44*y)*d.alpha;
    vec2 w=rot(.4*wave(5.,d.seed))*d.d;
    float core=halo(w*vec2(1.,.56),d.r*(.66+.6*z));
    c=over(ink(uTint,halo(w,3.2)*burn*.6),c);
    c=over(ink(mix(uGlow,ice,core*.54),core*burn*1.8),c);
  }
  return c;
}`,

  creep: /* glsl */ `
vec4 weather(vec2 p) {
  vec2 q=p/vec2(14.,27.);
  q-=uDir*8.*cycle(1.);
  float n=vapor(q+vapor(q*2.));
  float spread=y+.72*(n-.5)+.32*uI;
  float vein=fall(.0,.046,abs(n-.5));
  float rim=fall(.0,.064,abs(spread-.71));
  vec4 c=ink(uGlow*.29,smoothstep(.52,.84,spread));
  return over(ink(mix(uTint,uGlow,vein),rim*.81+vein*smoothstep(.5,.92,spread)),c);
}`,

  bubbles: /* glsl */ `
vec4 weather(vec2 p) {
  vec4 c=air(.04,.31);
  if(haze) {
    vec2 q=flow(p,vec2(24.,10.),1.);
    float ripple=fall(.0,.09,abs(noise8(q+noise8(p/18.))-.5));
    c=over(ink(uTint,ripple*.22*fall(.0,.73,y)),c);
  }
  for(int i=0;i<3;i++) {
    if(i==0 && !depth) continue;
    float z=float(i)*.5;
    Drop d=lane(p,uDir,vec2(10.+z*16.),2.+z,.29+.35*uI,.08,19.+z);
    float r=(1.42+3.42*z)*d.r;
    vec2 q=d.d*vec2(1.,1.+.08*wave(8.,d.seed));
    float film=stroke(length(q)-r,.47)*(.66+.28*q.y/r);
    float glint=halo(q+vec2(.39,.61)*r,.3*r);
    c=over(ink(mix(uTint,ice,glint),d.alpha*(film+glint)),c);
  }
  return c;
}`,

  motes: /* glsl */ `
vec4 weather(vec2 p) {
  vec4 c=air(.04,.17);
  bool still=length(uDir)<.1;
  for(int i=0;i<3;i++) {
    if(i==0 && !depth) continue;
    float z=float(i)*.5;
    Drop d=lane(p,still?vec2(0,-1):uDir,vec2(12.+z*12.),still?0.:1.+z,.28+.38*uI,.15,2.+z);
    d.d.y+=1.8*wave(2.,d.seed);
    float tw=.56+.44*wave(4.+d.seed*3.,d.seed);
    float glow=halo(d.d,2.7)*.38+spark(d.d,(.5+z)*d.r);
    c=over(ink(mix(uGlow,ice,tw),d.alpha*tw*glow),c);
  }
  return c;
}`,

  spores: /* glsl */ `
vec4 weather(vec2 p) {
  vec4 c=air(.04,.17);
  bool still=length(uDir)<.1;
  for(int i=0;i<3;i++) {
    if(i==0 && !depth) continue;
    float z=float(i)*.5;
    Drop d=lane(p,still?vec2(0,-1):uDir,vec2(12.+14.*z),still?0.:2.,.34+.48*uI,.08,3.+z);
    vec2 q=d.d+vec2(0.,1.4*wave(3.,d.seed));
    float r=(1.+2.1*z)*d.r;
    float sac=halo(q,1.27*r)*.41+stroke(length(q)-.81*r,.38)*.51;
    float nucleus=halo(q+vec2(.31,.16)*r,.54*r);
    float pulse=.68+.32*wave(5.,d.seed);
    c=over(ink(mix(uTint,ice,nucleus),d.alpha*(sac+nucleus)*pulse),c);
  }
  return c;
}`,

  fireflies: /* glsl */ `
vec4 weather(vec2 p) {
  vec4 c=air(.03,.09);
  bool still=length(uDir)<.1;
  for(int i=0;i<3;i++) {
    if(i==0 && !depth) continue;
    float z=float(i)*.5;
    Drop d=lane(p,still?vec2(0,-1):uDir,vec2(19.+z*19.),still?0.:1.,.54+.37*uI,.12,6.+z);
    vec2 q=d.d+vec2(wave(8.,d.seed),3.3*wave(3.,d.seed));
    float light=.09+.91*sq(.5+.5*wave(11.+9.*d.seed,d.seed));
    float core=halo(q,d.r*(.75+z*.92));
    c=over(ink(uGlow,halo(q,3.+2.*z)*light*d.alpha*.72),c);
    c=over(ink(mix(uTint,ice,light),core*d.alpha*light*1.74),c);
  }
  return c;
}`,

  swarm: /* glsl */ `
vec4 weather(vec2 p) {
  vec4 c=air(.28,.12);
  bool still=length(uDir)<.1;
  for(int i=0;i<3;i++) {
    if(i==0 && !depth) continue;
    float z=float(i)*.5;
    Drop d=lane(p,still?vec2(0,1):uDir,vec2(9.+z*6.),still?0.:3.,.38+.5*uI,.22,9.+z);
    vec2 q=d.d+vec2(.8*wave(19.,d.seed),1.7*wave(11.,d.seed));
    float wing=halo(vec2(abs(q.x)-1.,q.y+.74*wave(155.,d.seed)),.74);
    c=over(ink(uTint,.72*wing*d.alpha),c);
    c=over(ink(uGlow*.12,halo(q*vec2(1.,.62),.83*d.r)*d.alpha),c);
  }
  return c;
}`,

  runes: /* glsl */ `
vec4 weather(vec2 p) {
  bool still=length(uDir)<.1;
  vec4 c=air(.06,.12);
  for(int i=0;i<2;i++) {
    if(i==0 && !depth) continue;
    float z=float(i);
    Drop d=lane(p,still?vec2(0,-1):uDir,vec2(18.+z*9.),still?0.:1.+z,.36+.53*uI,.04,12.+z);
    vec2 q=abs(d.d);
    float r=(3.2+z*1.52)*d.r;
    float diamond=abs(q.x+q.y-r)*.707;
    float staff=max(q.x,q.y-r*1.32);
    float fork=max(abs(q.x-q.y*.67),q.y-r*.82);
    float sigil=d.seed<.33?min(diamond,staff):d.seed<.66?min(staff,fork):min(diamond,max(q.y,q.x-r*.54));
    float tw=(.59+.39*wave(4.,d.seed))*d.alpha;
    c=over(ink(uGlow,.5*halo(q,r)*tw),c);
    c=over(ink(mix(uTint,ice,z*.54),stroke(sigil,.55)*tw),c);
  }
  return c;
}`,

  void: /* glsl */ `
vec4 weather(vec2 p) {
  vec2 q=flow(p,vec2(56.,39.),1.);
  float dust=vapor(q+vapor(q*2.));
  float nebula=fall(.0,.22,abs(dust-.56));
  vec4 c=ink(uGlow*.09,.65);
  c=over(ink(mix(uGlow,uTint,sq(nebula)),nebula*(.23+.36*uI)),c);
  if(depth) c=over(stars(p*1.6+21.,.43),c);
  return over(stars(p,.81),c);
}`,

  static: /* glsl */ `
vec4 weather(vec2 p) {
  // Discrete noise frames repeat at the same phase as the scan head.
  float frame=floor(fract(cycle(1.))*640.);
  float tear=hash(vec2(floor(p.y/4.),floor(frame*.5)));
  float glitch=step(.82,tear);
  float fizz=hash(floor(p*uPx/vec2(1.+glitch*7.,1.))+frame);
  float scan=fall(.0,.13,abs(fract(dot(p,uDir)/H-cycle(24.))-.5));
  float line=mod(floor(p.y*uPx),2.);
  return ink(mix(uTint,uGlow,glitch),(.09+.56*uI)*sq(fizz)+.16*scan+.17*glitch*line);
}`
};
