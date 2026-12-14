import { warmup } from "./shaders.js";
export type Medium = "fire" | "smoke" | "cloud" | "fog";
export type VolumeTier = "high" | "low" | "reduced";
export function volumeBudget(tier: VolumeTier) {
  switch (tier) {
    case "high":
      return { size: 448, steps: 48, octaves: 4 };
    case "low":
      return { size: 256, steps: 20, octaves: 3 };
    case "reduced":
      return { size: 160, steps: 8, octaves: 1 };
    default:
      throw RangeError("tier");
  }
}
const vertex = `#version 300 es
out vec2 uv;
void main(){
 vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
 uv=p*2.-1.;
 gl_Position=vec4(uv,0.,1.);
}`;
const fragment = `#version 300 es
precision highp float;
precision highp sampler3D;
uniform sampler3D field;
uniform float time,angle,wind;
uniform int mode,steps,octaves;
in vec2 uv;
out vec4 color;
float noise3(vec3 p){
 float a=.55, sum=0.,wt=0.;
 for(int k=0;k<4;k++){
 if(k>=octaves)break;
 sum+=textureLod(field,p/64.,0.).x*a;
 wt+=a;
 p=p.yzx*2.08+vec3(2.,-1.,3.);
 a*=.52;
 }
 return sum/wt;
}
void main(){
 float h=uv.y*.5+.5;
 vec3 sky=mix(vec3(.83,.78,.70),vec3(.19,.44,.65),h);
 vec3 background=mode==0?vec3(.015,.022,.045)+.04*h:sky;
 if(mode==0)background+=vec3(.32,.06,.008)*exp(-6.*length(vec2(uv.x,(uv.y+.72)*2.)));
 float sn=sin(angle),cs=cos(angle);
 vec3 eye=vec3(sn,0.,cs)*3.;
 vec3 ray=normalize(vec3(cs*uv.x,uv.y,-sn*uv.x)-eye);
 float ds=2.8/float(steps);
 vec3 sum=vec3(0.);
 float transmit=1.;
 for(int i=0;i<48;i++){
 if(i>=steps||transmit<.008)break;
 vec3 p=eye+ray*(1.6+(float(i)+.5)*ds);
 float y=p.y+.76;
 vec3 q=p;
 q.x-=wind*y*.32;
 float density=0.;
 vec3 light=vec3(0.);
 if(mode<=1){
 if(y<0.||y>2.||length(q.xz)>1.3)continue;
 vec3 flow=q*vec3(4.,2.6,4.)-vec3(time*wind,time*2.6,0.);
 float curl=noise3(flow*.62)-.5;
 q.x+=curl*(.3+.48*y);
 float r=length(q.xz);
 float n=noise3(flow+curl*2.);
 float plume=(.45+.18*y-r)+(n-.5)*1.35;
 float smoke=smoothstep(.03,.58,plume)*smoothstep(0.,.35,y);
 light=mix(vec3(.12,.14,.18),vec3(.73,.73,.71),clamp(.42+p.x*.6+curl,0.,1.));
 density=smoke*3.2;
 if(mode==0){
 float heat=.53-r-y*.36+(n-.5)*(.75+.38*y)+curl*.24;
 float flame=smoothstep(-.055,.13,heat);
 float core=smoothstep(.025,.42,heat);
 vec3 flameLight=mix(vec3(1.,.125,.007),vec3(1.75,1.55,.85),core);
 light=mix(light*.34+vec3(.42,.08,.018)*exp(-1.8*y),flameLight,flame);
 density=density*.65+flame*13.;
 }
 density*=smoothstep(0.,.075,y);
 }else{
 float n=noise3(p*vec3(2.6,3.,2.6)-vec3(time*(wind+.25),0.,0.));
 float shape=1.-abs(p.y-.15)*2.-.66*p.x*p.x-.52*p.z*p.z;
 if(mode==2){
 density=6.*smoothstep(.0,.86,shape+(n-.54)*2.4);
 light=mix(vec3(.40,.49,.63),vec3(1.08,1.02,.94),clamp(.44+p.y+n-.52,0.,1.));
 }else{
 density=max(0.,.5-p.y+n-.5)*1.5;
 light=vec3(.89,.91,.94);
 }
 }
 float alpha=1.-exp(-density*ds);
 sum+=transmit*alpha*light;
 transmit*=1.-alpha;
 }
 color=vec4(sum+transmit*background,1.);
}`;
const modes = ["fire", "smoke", "cloud", "fog"];
export function volume(gl: WebGL2RenderingContext, seed: number) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
    throw RangeError("seed");
  const shaders = warmup(gl, { medium: { vertex, fragment } }, "high");
  const program = shaders.get("medium")!;
  const texture = gl.createTexture();
  if (!texture) {
    shaders.dispose();
    throw Error("3D texture unavailable");
  }
  const data = new Uint8Array(64 ** 3);
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    data[i] = seed >>> 24;
  }
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_3D, texture);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage3D(
    gl.TEXTURE_3D,
    0,
    gl.R8,
    64,
    64,
    64,
    0,
    gl.RED,
    gl.UNSIGNED_BYTE,
    data,
  );
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const mode = uniform("mode"),
    time = uniform("time"),
    angle = uniform("angle"),
    wind = uniform("wind"),
    steps = uniform("steps"),
    octaves = uniform("octaves");
  let closed = false;
  return {
    draw(
      medium: Medium,
      tier: VolumeTier,
      seconds: number,
      yaw = 0,
      drift = 0,
    ) {
      const budget = volumeBudget(tier);
      if (closed) throw Error("disposed");
      if (
        !modes.includes(medium) ||
        ![seconds, yaw, drift].every(Number.isFinite) ||
        Math.abs(drift) > 1
      )
        throw RangeError("volume");
      gl.useProgram(program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_3D, texture);
      gl.bindSampler(0, null);
      gl.bindVertexArray(null);
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.uniform1i(mode, modes.indexOf(medium));
      gl.uniform1f(time, seconds % 3600);
      gl.uniform1f(angle, yaw % (Math.PI * 2));
      gl.uniform1f(wind, drift);
      gl.uniform1i(steps, budget.steps);
      gl.uniform1i(octaves, budget.octaves);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      if (!closed) {
        closed = true;
        gl.deleteTexture(texture);
        shaders.dispose();
      }
    },
  };
}
