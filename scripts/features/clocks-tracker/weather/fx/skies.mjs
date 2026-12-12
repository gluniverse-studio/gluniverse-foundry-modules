/** Sky, wind and airborne volume. Dense underpainting and thin, bright
 *  boundaries use separate samples so the light moves over the material. */
export const skies = {
  clear: /* glsl */ `
vec4 weather(vec2 p) {
  bool night=uWatch>=4.;
  float x=p.x/H, sunward=uWatch==2. || uWatch==3. ? -1. : 1.;
  float ray=x+sunward*(.45*y+.09*y*y);
  vec4 c=air(.18,.04);
  if(night) {
    float band=vapor(flow(p,vec2(88.,28.),1.)+vec2(0.,.6*sin(x)));
    c=over(ink(uGlow,smoothstep(.36,.84,band)*.32),c);
    return over(stars(p,.7),c);
  }
  float beams=noise8(vec2(ray*1.3-8.*cycle(1.)*wind,1.));
  float slit=noise8(vec2(ray*5.+.16*wave(2.,x*.08),3.));
  float light=(.12+.66*sq(beams)+.22*slit)*fall(.0,1.18,y);
  c=over(ink(mix(uTint,ice,.5),light*(.32+.46*uI)),c);
  if(haze) {
    float cirrus=vapor(flow(p,vec2(79.,8.),1.)+vec2(0.,.32*sin(x*2.)));
    c=over(ink(ice,smoothstep(.5,.83,cirrus)*.31),c);
  }
  Drop d=lane(p,vec2(0,-1),vec2(15.,18.),1.,.38,.15,2.);
  return over(ink(ice,d.alpha*spark(d.d,.7*d.r)*(.55+.45*wave(5.,d.seed))),c);
}`,

  clouds: /* glsl */ `
vec4 weather(vec2 p) {
  vec4 c=air(.16,.08);
  for(int i=0;i<2;i++) {
    if(i==0 && !depth) continue;
    float z=float(i);
    vec2 q=flow(p,vec2(52.,29.)*(1.-.28*z),1.+z)+z*3.9;
    float n=vapor(q);
    float mass=n+.46*(.51-y)+.13*uI;
    float rim=fall(.0,.085,abs(mass-.49));
    float sun=sat(.48+3.8*(n-vapor(q+vec2(-.07,-.09))));
    vec3 shade=mix(.36*uGlow,uTint,sun*.77);
    c=over(ink(mix(shade,ice,rim*.85),smoothstep(.36,.51,mass)*(.54+.3*z)),c);
  }
  return c;
}`,

  fog: /* glsl */ `
vec4 weather(vec2 p) {
  vec4 c=air(.05,.22);
  for(int i=0;i<3;i++) {
    if(i==0 && !depth) continue;
    float z=float(i)*.5;
    vec2 q=flow(p,vec2(69.-25.*z,24.-9.*z),1.+float(i))+z*4.;
    q.x+=.68*wave(2.,y*.5+z);
    float n=vapor(q);
    float envelope=1.-smoothstep(.08,.64,abs(y-.28-.53*z+.17*wave(2.,p.x/190.+z)));
    float bank=smoothstep(.19,.86,n)*envelope;
    vec3 light=mix(uGlow,uTint,smoothstep(.2,.8,n));
    c=over(ink(light,bank*(.39+.57*uI)),c);
    if(uP.x>.5) {
      float wisp=fall(.01,.085,abs(n-.57))*envelope;
      c=over(ink(ice,.44*wisp),c);
    }
  }
  if(uP.x>.5) c=over(stars(p,.52),c);
  return c;
}`,

  miasma: /* glsl */ `
vec4 weather(vec2 p) {
  vec2 q=flow(p,vec2(25.,31.),1.);
  q.y+=8.*cycle(2.);
  q.x+=.37*wave(3.,p.y/45.)+.45*noise8(q*2.);
  float n=vapor(q)+.6*(y-.63);
  float fumes=smoothstep(.13,.75,n);
  vec4 c=ink(mix(uGlow,uTint,n*.77),fumes*(.52+.45*uI));
  Drop d=lane(p,vec2(0,-1),vec2(13.,18.),2.,.47,.12,11.);
  float blister=stroke(length(d.d)-1.85*d.r,.38);
  return over(ink(ice,blister*d.alpha*fumes*.74),c);
}`,

  shadow: /* glsl */ `
vec4 weather(vec2 p) {
  vec2 uv=p/uHost;
  float frame=min(min(uv.x,1.-uv.x)*1.7,min(y,1.-y));
  vec2 q=flow(p,vec2(29.,18.),1.);
  float veil=frame+.61*(vapor(q+vapor(q*2.))-.5)-.32*uI;
  vec4 c=ink(uGlow,.48*fall(.0,.075,abs(veil)));
  return over(ink(uTint*.055,fall(-.14,.09,veil)*.97),c);
}`,

  wind: /* glsl */ `
vec4 weather(vec2 p) {
  vec4 c=air(.06,.04);
  for(int i=0;i<3;i++) {
    if(i==0 && !depth) continue;
    float z=float(i)*.5;
    vec2 q=p;
    float s=dot(p,uDir);
    float bend=wave(5.,-s/137.+z)+.33*wave(9.,-s/71.+.5*z);
    q+=vec2(-uDir.y,uDir.x)*bend*(2.+z*3.);
    Drop d=lane(q,uDir,vec2(9.+3.*z,85.+59.*z),4.+z*5.,.37+.33*uI,.05,3.+float(i));
    float taper=fall(.0,1.,abs(d.d.y)/(21.+z*18.));
    float line=stroke(d.d.x,.56*taper);
    float wake=halo(vec2(d.d.x+1.9,d.d.y*.07),1.2);
    c=over(ink(mix(uTint,ice,z),d.alpha*taper*(line+.5*wake)*(.37+.54*z)),c);
  }
  return c;
}`,

  sand: /* glsl */ `
vec4 weather(vec2 p) {
  vec2 q=flow(p,vec2(63.,13.),5.);
  q.y+=.58*wave(5.,-p.x*wind/142.);
  float n=vapor(q)*.87+.23*y;
  vec4 c=ink(mix(uGlow*.56,uTint,n),smoothstep(.11,.77,n)*(.41+.56*uI));
  for(int i=0;i<3;i++) {
    if(i==0 && !depth) continue;
    float z=float(i)*.5;
    Drop d=lane(p+vec2(0.,3.*wave(7.,-p.x*wind/86.)),uDir,vec2(4.+z*4.,13.+z*14.),9.+z*12.,.68,.07,18.+z);
    float grit=halo(d.d*vec2(1.,.38),d.r*(.42+.4*z));
    c=over(ink(d.seed<.25?uGlow*.28:ice,d.alpha*grit*(.25+.68*z)),c);
  }
  return c;
}`,

  aurora: /* glsl */ `
vec4 weather(vec2 p) {
  vec4 c=over(stars(p,.55),air(.18,.04));
  for(int i=0;i<3;i++) {
    if(i==0 && !depth) continue;
    float z=float(i)*.5;
    float x=(p.x/H-.27*y)*wind;
    float fold=wave(2.,x*.21+z*.63+.085*wave(3.,x*.37));
    float hem=.36+.31*z+.17*fold+.09*wave(4.,x*.53+z);
    float h=hem-y;
    float rib=noise8(vec2(x*H*.37+8.*cycle(5.),z*3.));
    float broad=noise8(vec2(x*3.-8.*cycle(2.),1.+z));
    float curtain=exp(-max(h,0.)*3.6)*smoothstep(-.055,.025,h);
    float seam=exp(-sq(h*28.))*.56;
    float a=(curtain*(.4+.6*rib)+seam)*(.29+.71*broad)*(.62+.6*uI);
    vec3 light=mix(uTint,uGlow,sat(h*2.5+.24*(1.-z)));
    c=over(ink(mix(light,ice,seam*.54),a),c);
  }
  return c;
}`
};
