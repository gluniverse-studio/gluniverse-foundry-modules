/**
 * Optional six-frame halftone pass. A single managed context renders only the
 * center strip. Canvas draws the same shutters if GL or texture access fails.
 */
import { hexToRgbFloat } from "../../core/theme.mjs";
import { IRIS } from "./cut-in.mjs";

const vertex = `#version 300 es
out vec2 uv;
void main(){
  vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  gl_Position=vec4(p*2.-1.,0.,1.);
  uv=vec2(p.x,1.-p.y);
}`;

const fragment = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 frag;
uniform vec3 clock, tint, dark, sheet;
uniform vec4 focus;
uniform vec2 origin;
uniform sampler2D photo;
float hash(float p){return fract(52.982*fract(p*.06711+p*.005838));}
 // A single clamped portrait, unfolded in mirrored print columns.
 float paperGrain(vec2 p){
   vec3 v=fract(p.xyx*vec3(.1031,.1030,.0973));
   v+=dot(v,v.yzx+33.33);
   return fract((v.x+v.y)*v.z)-.5;
 }
 void main(){
   vec2 p=uv*vec2(1600.,480.)-vec2(0.,240.);
   float f=clock.x,r=clock.y;
   if(abs(p.y)>r-1.0){frag=vec4(0.);return;}
   float direction=sign(p.x-800.);
   float along=abs(p.x-800.)+.4663*p.y*direction;
   float column=floor((along+66.)/153.);
   float arrival=clamp((f-9.1-.14*column)/3.15,0.,1.);
   float rest=pow(1.-arrival,3.);
   float gap=abs(fract((along+66.)/153.)-.5);
   float d=gap-.505+.35*rest;
   float shift=rest*direction*(.4+hash(column))*202.;
   vec2 coord=(p-origin+vec2(0.,-shift))/focus.zw+focus.xy;
   if(any(lessThan(coord,vec2(0.)))||any(greaterThan(coord,vec2(1.)))){frag=vec4(0.);return;}
   vec4 texel=texture(photo,coord);
   float l=dot(texel.rgb,vec3(.25,.67,.08));
   float grain=paperGrain(floor(p*.7));
   float dots=sin((p.x+p.y)*.48)*sin((p.x-p.y)*.48);
   vec3 dye=mix(sheet,tint,clock.z);
   float value=smoothstep(.30,.41,l+grain*.084+.063*dots);
   vec3 base=mix(dark,dye,value*.50+l*.50);
   if(f<12.)base=mix(mix(dark,dye,.34),sheet,.72*value+.28*l);
   if(f>=14.){
     base=mix(dark,mix(dye,sheet,.39),.73*l+.34*value);
     float seam=along-75.-(f-14.)*249.;
     base=mix(base,texel.rgb,1.-smoothstep(-2.,1.,seam));
     base+=mix(sheet,tint,.15)*(.7/(1.+.24*seam*seam)+.28/(1.+.002*seam*seam));
     if(seam>20.&&seam<23.)base=mix(base,sheet,.75);
   }
   if(f<12.)base=mix(base,dark,smoothstep(-.004,.003,d))+.46*dye*(1.-smoothstep(.001,.011,abs(d)))*rest;
   frag=vec4(base*texel.a,texel.a);
 }
`;

function compile(gl, program, kind, source) {
  const shader = gl.createShader(kind);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  gl.attachShader(program, shader);
  gl.deleteShader(shader);
}

/** Owned by the overlay Surface, never by the scene's PIXI renderer. */
export function createIrisPrint() {
  const buffer = document.createElement("canvas");
  buffer.className = "gluc-iris-print";
  buffer.width = 1440;
  buffer.height = 432;
  const gl = buffer.getContext("webgl2", {
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "low-power"
  });
  if (!gl) return null;
  const program = gl.createProgram();
  const texture = gl.createTexture();
  function destroy() {
    gl.deleteTexture(texture);
    gl.deleteProgram(program);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
  try {
    compile(gl, program, gl.VERTEX_SHADER, vertex);
    compile(gl, program, gl.FRAGMENT_SHADER, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const uniform = (key) => gl.getUniformLocation(program, key);
    const clock = uniform("clock"),
      focus = uniform("focus");
    gl.uniform2f(uniform("origin"), IRIS.focusX, IRIS.focusY);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    const limit = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE));
    const clear = () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    clear();
    gl.uniform4f(focus, 0, 0, 1, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return {
      buffer,
      clear,
      destroy,
      get lost() {
        return gl.isContextLost();
      },
      upload(art) {
        if (Math.max(art.naturalWidth, art.naturalHeight) > limit || gl.isContextLost()) return false;
        try {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, art);
          return gl.getError() === gl.NO_ERROR;
        } catch {
          // Cross-origin portraits may be displayed but not sampled.
          return false;
        }
      },
      palette({ tone, ink, paper }) {
        gl.uniform3fv(uniform("tint"), hexToRgbFloat(tone));
        gl.uniform3fv(uniform("dark"), hexToRgbFloat(ink));
        gl.uniform3fv(uniform("sheet"), hexToRgbFloat(paper));
      },
      draw(frame, radius, tint, coords) {
        if (gl.isContextLost()) return false;
        gl.uniform4fv(focus, coords);
        gl.uniform3f(clock, frame, radius, tint);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        return true;
      }
    };
  } catch (error) {
    destroy();
    throw error;
  }
}
