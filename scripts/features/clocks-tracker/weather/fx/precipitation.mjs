/** Rain, surface water and ice. A drop's frame follows its velocity, so its
 *  tail, specular highlight and wake stay together through a change of drift. */
import { BOLT } from "./looks.mjs";

const RAIN = /* glsl */ `
vec4 showers(vec2 p, float squall, float acid) {
  vec4 c=air(.21,.09);
  float ground=H-p.y;
  if(haze) {
    vec2 q=flow(p,vec2(39.,77.),3.+squall*3.);
    float curtain=vapor(q+vec2(y*.35,0.));
    c=over(ink(mix(uGlow,uTint,.65),smoothstep(.34,.83,curtain)*(.16+.25*squall)),c);
    float spray=exp(-ground/(3.+curtain*7.));
    c=over(ink(uTint,spray*(.23+acid*.64)),c);
  }
  vec2 dir=normalize(uDir+vec2(wind*(.08+.32*squall),0.));
  for(int i=0;i<3;i++) {
    if(i==0 && !depth) continue;
    float z=float(i)*.5;
    vec2 size=vec2(4.6+5.4*z,24.+29.*z);
    Drop d=lane(p,dir,size,(9.+10.*z)*(.64+.6*uI),.32+.48*uI,.0,1.+z);
    float tail=sat(-d.d.y/(size.y*(.27+.19*squall)));
    float width=(.36+z*.35)*d.r;
    float rain=stroke(d.d.x,width)*fall(-px,px,d.d.y)*(1.-tail);
    float head=halo(d.d,width*1.45);
    float a=d.alpha*(rain*.86+head)*(.34+.58*z);
    c=over(ink(mix(uTint,ice,head*.82),a),c);
  }
  if(ground<11.) {
    float col=floor(p.x/13.), seed=hash(vec2(col,8.));
    float age=fract(cycle(51.+seed*25.)+seed);
    float x=abs(mod(p.x,13.)-6.5);
    float spray=length(vec2(x-4.*age,ground-17.*age*(1.-age)));
    float ring=length(vec2(x,ground*2.6))-age*6.;
    float splash=(stroke(ring,.42)+halo(vec2(spray,0.),.93))*(1.-age);
    c=over(ink(ice,splash*step(seed,.2+.7*uI)),c);
  }
  if(acid>.5) {
    vec2 f=p/vec2(9.,17.)+vec2(.15*wave(4.,p.y/19.),8.*cycle(5.));
    float vaporTrail=fall(.01,.13,abs(vapor(f)-.57))*smoothstep(.42,1.,y);
    c=over(ink(uTint,vaporTrail*.8),c);
  }
  return c;
}
`;

export const precipitation = {
  rain: RAIN + /* glsl */ `
vec4 weather(vec2 p) { return showers(p,uP.x,uP.y); }`,

  storm: RAIN + /* glsl */ `
uniform vec2 uBolt[${BOLT.points}];
uniform float uBoltA;
uniform float uFlash;
vec4 weather(vec2 p) {
  vec2 q=flow(p,vec2(41.,22.),3.);
  float n=vapor(q);
  float mass=smoothstep(.18,.77,n+.48*(.53-y));
  float light=fall(.0,.13,abs(n+.4*(.5-y)-.37));
  vec3 cloud=mix(uTint*.24,uGlow,sat(light*.54+uFlash*.81));
  vec4 c=ink(cloud,mass*.91);
  if(uP.x<.5) c=over(showers(p,.83,0.),c);
  else {
    // Dry, red sheet lightning: branching luminous cracks inside the cloud.
    float web=fall(.0,.038,abs(vapor(q*2.+n)-.47));
    c=over(ink(uTint,web*mass*(.37+.52*uFlash)),c);
  }
  if(uFlash>0.) {
    float reach=exp(-abs(p.x-uBolt[0].x)/(H*1.7));
    c=over(ink(uGlow,uFlash*reach*(.14+.68*mass)),c);
  }
  if(uBoltA>0.) {
    float dist=1e4;
    float width=.75;
    for(int i=0;i<${BOLT.points-1};i++) {
      vec2 a=uBolt[i], b=uBolt[i+1];
      if(a.x<0. || b.x<0.) continue;
      vec2 v=b-a;
      vec2 delta=p-a-v*sat(dot(p-a,v)/max(dot(v,v),.0001));
      if(length(delta)<dist) {
        dist=length(delta);
        width=i<${BOLT.segments} ? .85 : .38;
      }
    }
    float core=stroke(dist,width);
    c=over(ink(uGlow,exp(-dist/6.)*.85*uBoltA),c);
    c=over(ink(ice,core*uBoltA),c);
  }
  return c;
}`,

  drips: /* glsl */ `
vec4 weather(vec2 p) {
  vec4 c=air(.19,.04);
  for(int i=0;i<2;i++) {
    if(i==0 && !depth) continue;
    float z=float(i);
    Drop d=lane(p,uDir,vec2(10.+z*8.,22.+28.*z),2.+z,.35+.54*uI,.0,8.+z);
    float r=(1.48+z*1.01)*d.r;
    vec2 q=d.d;
    float behind=sat(-q.y/(r*4.6));
    float bead=length(q*vec2(1.,.78))-r;
    float thread=abs(q.x)-r*.42*(1.-behind);
    float shape=min(bead,max(q.y,thread));
    float spec=halo(q+vec2(.31,.62)*r,.48*r);
    float lens=stroke(bead,.43)*smoothstep(0.,r,q.y);
    vec3 body=mix(uGlow*.33,uTint,sat(.46+.31*q.y/r+.29*uP.x));
    float a=edge(shape)*(1.-behind);
    c=over(ink(mix(body,ice,sat(spec+lens*.75)),d.alpha*a*(.76+.24*z)),c);
  }
  return c;
}`,

  snow: /* glsl */ `
vec4 weather(vec2 p) {
  float white=uP.x;
  vec4 c=air(.06,.25);
  if(haze) {
    vec2 q=flow(p,vec2(43.,11.),1.+white*9.);
    float sheet=smoothstep(.25,.85,vapor(q+vec2(0.,p.x*.012)));
    c=over(ink(uTint,sheet*(.14+.52*white)),c);
  }
  for(int i=0;i<3;i++) {
    if(i==0 && !depth) continue;
    float z=float(i)*.5;
    float span=8.+13.*z;
    Drop d=lane(p,uDir,vec2(span,span*(1.+white)),(1.+z*2.)*(1.+white*2.),.31+.53*uI,.16-.1*white,12.+z);
    float r=(.6+1.62*z)*d.r;
    vec2 q=d.d*vec2(1.,1.-white*.72);
    float flake=halo(q,r);
    if(i==2 && white<.5) {
      // Six folding arms turn at different rates on the near plane.
      q=rot(TAU*(cycle(1.+d.seed*4.)+d.seed))*q;
      float arms=min(abs(q.x),abs(abs(q.x)*.5-abs(q.y)*.866));
      flake=.24*flake+stroke(arms,.42)*fall(.63*r,1.47*r,length(q));
    }
    c=over(ink(mix(uTint,ice,z),d.alpha*flake*(.48+.5*z)),c);
  }
  return c;
}`,

  hail: /* glsl */ `
vec4 weather(vec2 p) {
  vec4 c=air(.24,.08);
  for(int i=0;i<3;i++) {
    if(i==0 && !depth) continue;
    float z=float(i)*.5;
    Drop d=lane(p,uDir,vec2(8.+z*9.,22.+18.*z),8.+z*9.,.28+.5*uI,.0,9.+z);
    float r=(.86+1.35*z)*d.r;
    vec2 q=rot(d.seed*TAU)*d.d;
    float facet=max(max(abs(q.x),abs(q.y)),dot(abs(q),vec2(.72)))-r;
    float tail=halo((d.d+vec2(0.,2.*r))*vec2(1.,.27),r*.65);
    c=over(ink(uTint,d.alpha*.44*tail),c);
    c=over(ink(q.x+q.y<.0?ice:uGlow,edge(facet)*d.alpha*(.58+.41*z)),c);
  }
  return c;
}`,

  meteors: /* glsl */ `
vec4 weather(vec2 p) {
  vec4 c=over(stars(p,.58),air(.08,.01));
  for(int i=0;i<3;i++) {
    if(i==0 && !depth) continue;
    float z=float(i)*.5;
    float span=min(168.,uHost.x*1.15);
    Drop d=lane(p,uDir,vec2(24.+21.*z,span),3.+z*2.,.23+.34*uI,0.,16.+z);
    float t=sat(-d.d.y/(span*.41));
    float core=halo(d.d,1.05+z);
    float trail=fall(-px,px,d.d.y)*sq(1.-t);
    float fire=stroke(d.d.x,.97*(1.-t))*trail;
    float wake=exp(-abs(d.d.x)/2.7)*trail;
    c=over(ink(uGlow,d.alpha*(wake*.7+halo(d.d,4.)*.68)),c);
    c=over(ink(mix(ice,uTint,t),d.alpha*(fire+core)*(.53+.47*z)),c);
  }
  return c;
}`,

  ripples: /* glsl */ `
vec4 weather(vec2 p) {
  vec4 c=air(.06,.28);
  for(int i=0;i<3;i++) {
    if(i==0 && !depth) continue;
    float z=float(i)*.5;
    vec2 size=vec2(32.+z*27.,13.+z*10.);
    vec2 id=floor(p/size+z*3.3);
    float seed=hash(id+z);
    float t=fract(cycle(15.+seed*13.)+seed);
    vec2 q=(fract(p/size+z*3.3)-.5)*size;
    float fade=fall(.39,.5,max(abs(q.x)/size.x,abs(q.y)/size.y));
    q-=uDir*(1.8+z*2.)*t;
    float d=length(q*vec2(.32,1.))-t*size.y*.44;
    float a=(stroke(d,.45)+.5*stroke(d+2.,.4))*sin(t*3.14159)*fade;
    c=over(ink(q.y>0.?uTint:ice,a*(.32+.65*uI)),c);
  }
  return c;
}`
};
