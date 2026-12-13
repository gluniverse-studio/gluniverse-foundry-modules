/** The room and figures share a negative. Keep the sharp image at native
 * resolution and scatter only highlights on a quarter-size pair of targets.
 * The direct path remains available on clients under memory pressure. */
export function makeTargets(gl, w, h) {
  const textures = [],
    buffers = [];
  function release() {
    for (const t of textures) gl.deleteTexture(t);
    for (const f of buffers) gl.deleteFramebuffer(f);
  }
  function target(width, height) {
    const tex = gl.createTexture(),
      fb = gl.createFramebuffer();
    if (tex) textures.push(tex);
    if (fb) buffers.push(fb);
    if (!tex || !fb) throw new Error("Stage target allocation failed");
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
      throw new Error("Incomplete Stage target");
    return { tex, fb };
  }
  const x = Math.ceil(w / 4),
    y = Math.ceil(h / 4);
  try {
    return { w, h, x, y, scene: target(w, h), a: target(x, y), b: target(x, y), release };
  } catch {
    release();
    return null;
  } finally {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
}

// Framebuffer texture coordinates run bottom up, unlike the artwork.
export const PASS_VS = `#version 300 es
precision highp float;
in vec2 aPos;
out vec2 vUV;
void main() { vUV = aPos; gl_Position = vec4(aPos * 2.0 - 1.0, 0.0, 1.0); }`;

const PASS = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uScene;
out vec4 outColor;
`;

export const EXTRACT_FS =
  PASS +
  `
uniform vec2 uStep;
vec3 light(vec2 p) {
  vec3 c = texture(uScene,p).rgb;
  float peak = max(max(c.r,c.g),c.b);
  return c*c * smoothstep(0.54,0.96,peak);
}
void main() {
  vec2 q = vec2(uStep.x,-uStep.y);
  outColor = vec4(0.25*(light(vUV+uStep)+light(vUV-uStep)+light(vUV+q)+light(vUV-q)),1.);
}`;

export const SCATTER_FS =
  PASS +
  `
uniform vec2 uStep;
void main() {
  vec3 s = texture(uScene,vUV).rgb * 0.227027;
  vec2 a = uStep*1.384615, b = uStep*3.230769;
  s += (texture(uScene,vUV+a).rgb+texture(uScene,vUV-a).rgb)*0.316216;
  s += (texture(uScene,vUV+b).rgb+texture(uScene,vUV-b).rgb)*0.070270;
  outColor = vec4(s,1.);
}`;

export const FINISH_FS =
  PASS +
  `
uniform sampler2D uScatter;
uniform vec3 uLamp;
uniform vec3 uShade;
uniform vec3 uFinish;  // strength, bloom, focus
uniform vec3 uSubject; // focus in screen UV, aspect
uniform float uClock;
uniform vec4 uAir; // motes, embers, rain and snow
float hash(vec2 p) {
  vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
// Two depth planes. Positions repeat on a long lattice to keep shader
// precision stable over a long session. Fade at cell edges to avoid pops.
float particles(vec2 pos, float depth, float speed, float radius, float stretch) {
  vec2 g = pos * vec2(depth,depth/stretch);
  g.x += g.y*.19;
  g.y += mod(uClock*speed,512.);
  vec2 cell = mod(floor(g),512.);
  float n = hash(cell);
  vec2 local = fract(g) - vec2(.18+.64*n,.18+.64*hash(cell+6.));
  local.x += .08*sin(n*33.+uClock*.87);
  float size = radius*(.4+.6*n);
  return (1.-smoothstep(size*.14,size,length(local))) * smoothstep(.41,.92,n);
}
vec3 weather(vec2 p) {
  vec3 a = vec3(0.);
  if (uAir.x>0.) {
    float dust = particles(p,17.,.43,.034,1.) + .24*particles(p,5.,.14,.08,1.);
    a += dust*uLamp*uAir.x*.65;
  }
  if (uAir.y>0.) {
    float sparks = particles(p,19.,1.9,.036,2.1) + .52*particles(p,8.,1.1,.056,1.5);
    a += sparks*vec3(1.,.42,.072)*uAir.y*1.25*smoothstep(.0,.7,p.y);
  }
  if (uAir.z>0.) {
    p.x += p.y*.22;
    float streak = particles(p,55.,-7.2,.046,13.) + .43*particles(p,22.,-4.8,.076,11.);
    a += vec3(.66,.79,1.)*uAir.z*streak*.47;
  }
  if (uAir.w>0.) {
    float snow = particles(p,23.,-1.3,.054,1.) + .6*particles(p,7.,-.78,.064,1.);
    a += vec3(.89,.95,1.)*uAir.w*snow;
  }
  return a;
}
void main() {
  vec4 base = texture(uScene,vUV);
  vec3 halo = texture(uScatter,vUV).rgb;
  vec2 pos = vec2(vUV.x,1.-vUV.y);
  vec2 toFace = (pos-uSubject.xy)*vec2(uSubject.z,.88);
  float field = exp(-dot(toFace,toFace)*5.4);
  vec3 c = base.rgb;
  float y = dot(c,vec3(.2126,.7152,.0722));
  float mid = 4.*y*(1.-y);
  // Luminance curve and split toning. Don't raise the floor in the blacks.
  vec3 printColor = c + mid * (.124*(y-.43) + .035*mix(uShade-1.,uLamp-1.,y));
  printColor *= 1. + uFinish.z*(.056*field-.115*(1.-field));
  vec3 light = halo * uFinish.y * (.40 + .27*uLamp);
  // UV is top-down here. Keep particles away from the focused face
  // and inside the visible backdrop while it fades.
  light += weather(pos * vec2(uSubject.z,1.)) * base.a * (1. - .90*field*uFinish.z);
  printColor += light * (1.-clamp(printColor,0.,1.));
  outColor = vec4(mix(c,printColor,uFinish.x),base.a);
}`;
