import {landscape} from './landscape.js';
const fragment=`#version 300 es
precision highp float;
uniform vec2 res;
uniform sampler2D ink;
uniform float time, power, beat, quality;
uniform vec4 stems;
out vec4 frag;
float hash(vec2 p){
 vec3 q=fract(p.xyx*vec3(.1031,.103,.0973));
 q+=dot(q,q.yzx+33.33);
 return fract((q.x+q.y)*q.z);
}
float noise(vec2 p){
 vec2 a=floor(p),u=fract(p);u=u*u*(3.-2.*u);
 return mix(mix(hash(a),hash(a+vec2(1,0)),u.x),mix(hash(a+vec2(0,1)),hash(a+1.),u.x),u.y);
}
float haze(vec2 uv){
 return noise(uv)*.55+.25*noise(uv*2.15+1.)+.14*noise(uv*4.3)+.06*noise(uv*9.5+17.);
}
void main(){
 vec2 uv=vec2(gl_FragCoord.x/res.x,1.-gl_FragCoord.y/res.y);
 float aspect=res.x/res.y;
 float t=time, z=uv.y-.636;
 vec2 p=uv;
 float sun=.789;
 vec3 warm=vec3(1.,.51,.19);
 float reflection=0.,brilliance=0.;
 if(z>0.){
   float d=1./(.052+z);
   vec2 world=vec2((uv.x-.5)*aspect,1.)*d;
   vec2 st=world*vec2(1.7,14.)+vec2(.35*t,t*2.);
   float n=noise(st)-.5;
   if(quality>1.5)n+=.45*(noise(st*2.16-vec2(.87*t,3.*t))-.5);
   if(quality>2.5)n+=.22*(noise(st*4.35+vec2(.33*t,1.3*t))-.5);
   float u=z+n*(.016+z*.153);
   p.y=clamp(.634-u*.96,.004,.635);
   p.x+=n*(.003+z*.045);
   float l=(p.x-sun)*aspect;
   reflection=exp(-19.*abs(l))*(.2+.67*z);
   brilliance=pow(clamp(n+.39,0.,1.),5.)*(.44+stems.x);
 }
 vec3 rgb=texture(ink,p).rgb;
 vec2 sunuv=(p-vec2(sun,.329))*vec2(aspect,1.);
 float r=length(sunuv);
 rgb+=warm*exp(-r*4.5)*(.1+beat*.18+stems.y*.10);
 if(quality>1.5){
   float fog=haze(p*vec2(4.*aspect,27.)+vec2(-.036*t,.2));
   float v=exp(-abs(p.y-.525+.02*sin(p.x*11.+t*.18))*12.);
   rgb=mix(rgb,vec3(1.,.61,.39),v*max(.0,fog-.23)*.45);
   float cloud=haze(p*vec2(4.,15.)+vec2(t*.026,-.4));
   rgb+=vec3(.16,.049,.026)*smoothstep(.42,.82,cloud)*(1.-smoothstep(.3,.55,p.y));
   if(quality>2.5){
    float ray=noise(normalize(sunuv+vec2(.0001))*24.+.044*t);
    rgb+=warm*pow(ray,4.)*exp(-r*5.)*(.29+stems.w*.25);
    float af=exp(-abs(p.y-.35+.016*sin(p.x*7.+t*.36))*122.);
    rgb+=af*exp(-abs(sunuv.x)*6.)*.096*warm;
   }
 }
 if(z>0.){
   rgb*=vec3(.85,.7,.88)*exp(-z*3.);
   rgb+=vec3(.043,.032,.081)+warm*reflection*(.4+brilliance*3.);
   rgb+=vec3(.64,.42,.26)*brilliance*(.25+reflection*1.6);
   rgb+=warm*.14*exp(-z*160.);
 }
 rgb=mix(rgb,rgb*vec3(.98,.93,1.16)+vec3(.09,.01,.14)*smoothstep(.0,.6,r),power);
 float granule=hash(gl_FragCoord.xy)-.5;
 rgb=rgb*(1.-.40*smoothstep(.35,.70,length(uv-.5)))+.024*granule;
 frag=vec4(rgb,1.);
}`;
export function sky(canvas){
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,powerPreference:'high-performance'});
  if(!gl)return null;
  const program=gl.createProgram();
  function add(type,src){
    const sh=gl.createShader(type);
    gl.shaderSource(sh,src);gl.compileShader(sh);
    if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));
    gl.attachShader(program,sh);gl.deleteShader(sh);
  }
  add(gl.VERTEX_SHADER,'#version 300 es\nvoid main(){gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,0.,1.);}');
  add(gl.FRAGMENT_SHADER,fragment);
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const u={};
  for(const name of ['res','ink','time','power','beat','quality','stems'])u[name]=gl.getUniformLocation(program,name);
  const texture=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,texture);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.uniform1i(u.ink,0);
  let version='';
  function paint(time,beat,energy,quality,bass,vocal,drums,other){
    const {width:w,height:h}=canvas,k=w+':'+h+':'+quality;
    if(k!==version){
      const art=landscape(w,h,quality);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,art);
      version=k;
    }
    gl.viewport(0,0,w,h);
    gl.uniform1f(u.quality,quality);
    gl.uniform4f(u.stems,bass,vocal,drums,other);
    gl.uniform2f(u.res,w,h);gl.uniform1f(u.time,time);
    gl.uniform1f(u.beat,beat);gl.uniform1f(u.power,energy);
    gl.drawArrays(gl.TRIANGLES,0,3);
  }
  return {paint,dispose(){gl.deleteTexture(texture);gl.deleteProgram(program);gl.getExtension('WEBGL_lose_context')?.loseContext()}};
}
