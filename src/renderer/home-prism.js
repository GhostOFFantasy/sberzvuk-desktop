'use strict';
/* Изнанка обложки. Отражение и основной проход, затем пирамида свечения. */
window.HomePrism = (() => {
function prism(can){
 const gl=can.getContext('webgl2',{alpha:false,antialias:false,powerPreference:'default'});
 if(!gl)throw Error('Для сцены требуется WebGL 2');
 const G=gl,{PI,sin,cos,min,max,sqrt,abs,pow,exp,floor}=Math;
 const flt=!!G.getExtension('EXT_color_buffer_float');
 function compile(v,f){
  let id=G.createProgram();
  for(let [s,type] of [[v,G.VERTEX_SHADER],[f,G.FRAGMENT_SHADER]]){
   const shader=G.createShader(type);G.shaderSource(shader,'#version 300 es\nprecision highp float;\nprecision highp int;\n'+s);G.compileShader(shader);
   if(!G.getShaderParameter(shader,G.COMPILE_STATUS))throw Error(G.getShaderInfoLog(shader));G.attachShader(id,shader);
  }
  G.linkProgram(id);if(!G.getProgramParameter(id,G.LINK_STATUS))throw Error(G.getProgramInfoLog(id));
  let loc={},p={use(){G.useProgram(id);return p},u(name,x){
   let l=loc[name]??(loc[name]=G.getUniformLocation(id,name));if(l===null)return p;
   if(typeof x==='number')G.uniform1f(l,x);else if(x.length===3)G.uniform3fv(l,x);else if(x.length===2)G.uniform2fv(l,x);else if(x.length===4)G.uniform4fv(l,x);else G.uniform1fv(l,x);return p
  },tex(name,n,tex){G.activeTexture(G.TEXTURE0+n);G.bindTexture(G.TEXTURE_2D,tex);G.uniform1i(G.getUniformLocation(id,name),n);return p}};return p
 }
 function texture(){
  let x=G.createTexture();G.bindTexture(G.TEXTURE_2D,x);
  for(let name of [G.TEXTURE_WRAP_S,G.TEXTURE_WRAP_T])G.texParameteri(G.TEXTURE_2D,name,G.CLAMP_TO_EDGE);
  for(let name of [G.TEXTURE_MIN_FILTER,G.TEXTURE_MAG_FILTER])G.texParameteri(G.TEXTURE_2D,name,G.LINEAR);
  return x
 }
 let stack=[],mirror,main,bloom,res=0;
 function target(w,h,z=false){
  let t=texture(),f=G.createFramebuffer(),d=null;
  G.texImage2D(G.TEXTURE_2D,0,flt?G.RGBA16F:G.RGBA8,w,h,0,G.RGBA,flt?G.HALF_FLOAT:G.UNSIGNED_BYTE,null);
  G.bindFramebuffer(G.FRAMEBUFFER,f);G.framebufferTexture2D(G.FRAMEBUFFER,G.COLOR_ATTACHMENT0,G.TEXTURE_2D,t,0);
  if(z){d=G.createRenderbuffer();G.bindRenderbuffer(G.RENDERBUFFER,d);G.renderbufferStorage(G.RENDERBUFFER,G.DEPTH_COMPONENT24,w,h);G.framebufferRenderbuffer(G.FRAMEBUFFER,G.DEPTH_ATTACHMENT,G.RENDERBUFFER,d)}
  let b={t,f,d,w,h,bind(){G.bindFramebuffer(G.FRAMEBUFFER,f);G.viewport(0,0,w,h)}};
  stack.push(b);return b
 }
 function alloc(){
  let w=can.width,h=can.height;
  if(res===w+h*30000)return;res=w+h*30000;
  for(let o of stack){G.deleteTexture(o.t);G.deleteFramebuffer(o.f);if(o.d)G.deleteRenderbuffer(o.d)}stack=[];
  mirror=target(floor(w*.68),floor(h*.68),true);main=target(w,h,true);
  bloom=[2,4,8,16,32,64].map(k=>target(max(1,floor(w/k)),max(1,floor(h/k))));
 }
 const sleeve=texture();let cool,warm,glint;
 function cover(img){
  const n=640,cv=document.createElement("canvas");cv.width=cv.height=n;let b=cv.getContext("2d",{willReadFrequently:true}),w=img.naturalWidth||img.width,h=img.naturalHeight||img.height,d=min(w,h);b.imageSmoothingQuality='high';
  b.fillStyle='#111129';b.fillRect(0,0,n,n);b.drawImage(img,(w-d)/2,(h-d)/2,d,d,0,0,n,n);
  G.activeTexture(G.TEXTURE0);G.bindTexture(G.TEXTURE_2D,sleeve);G.pixelStorei(G.UNPACK_FLIP_Y_WEBGL,true);
  G.texImage2D(G.TEXTURE_2D,0,G.RGBA,G.RGBA,G.UNSIGNED_BYTE,cv);G.generateMipmap(G.TEXTURE_2D);
  G.texParameteri(G.TEXTURE_2D,G.TEXTURE_MIN_FILTER,G.LINEAR_MIPMAP_LINEAR);G.pixelStorei(G.UNPACK_FLIP_Y_WEBGL,false);
  b.drawImage(cv,0,0,64,64);let pix=b.getImageData(0,0,64,64).data;
  let groups=Array.from({length:24},()=>[0,0,0,0]);
  for(let i=0;i<pix.length;i+=4){let [r,g,b]=[pix[i]/255,pix[i+1]/255,pix[i+2]/255],l=max(r,g,b),s=l-min(r,g,b);
   if(s<.05||l<.14)continue;
   let a=(Math.round(Math.atan2(1.732*(g-b),2*r-g-b)*12/PI)+24)%24,j=groups[a],weight=pow(s,1.28)*sqrt(l);
   j[0]+=r*weight;j[1]+=g*weight;j[2]+=b*weight;j[3]+=weight;
  }
  const score=(j,i)=>j[3]+.28*(groups[(i+23)%24][3]+groups[(i+1)%24][3]),ids=groups.map((_,i)=>i);
  ids.sort((a,b)=>score(groups[b],b)-score(groups[a],a));
  let ia=ids[0],ib=ids.find(i=>min(abs(i-ia),24-abs(i-ia))>=4&&groups[i][3]>4);
  function color(i,alt){
   let a=groups[i];if(!a||a[3]<2)return alt;
   let m=max(a[0],a[1],a[2]);return a.slice(0,3).map(v=>pow(v/m,1.28)*.96+.04)
  }
  let a=color(ia,[.28,.6,1]),bb=color(ib,[1,.6,.28]);
  if(ib===undefined&&a[0]>a[2])bb=[.14,.86,.96];
  [cool,warm]=a[2]>bb[2]?[a,bb]:[bb,a];
  glint=warm.map((x,i)=>.67*x+.33);
  return [cool,warm,glint]
 }
const full=`out vec2 uv;
void main(){
 vec2 u=vec2((gl_VertexID<<1)&2,gl_VertexID&2);uv=u;gl_Position=vec4(u*2.-1.,0.,1.);
}`;
const common=`uniform vec3 eye,side,up,dir,cold,hot,tint;
uniform vec4 anim;uniform vec4 cam;
uniform vec4 beat;uniform vec4 album;
uniform vec3 state;
uniform float flip;
uniform sampler2D ink;
#define t anim.x
#define stage anim.y
#define go anim.z
#define stopZ anim.w
#define bass beat.x
#define mid beat.y
#define treble beat.z
#define pulse beat.w
#define pi 3.14159265359
#define tau 6.28318530718
#define ease smoothstep
#define sat(x) clamp(x,0.,1.)
float hash(float n){return fract(sin(n*37.31+12.19)*4213.74);}
float hash2(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float noise(vec2 p){
 vec2 a=floor(p),u=fract(p);u=u*u*(3.-2.*u);
 return mix(mix(hash2(a),hash2(a+vec2(1,0)),u.x),mix(hash2(a+vec2(0,1)),hash2(a+1.),u.x),u.y);
}
mat2 rot(float a){float si=sin(a),co=cos(a);return mat2(co,si,-si,co);}
vec4 project(vec3 w){vec3 p=vec3(w.x,w.y*flip,w.z)-eye;float z=dot(dir,p);
 return vec4(dot(p,side)/cam.x/cam.y+cam.z*z,dot(p,up)/cam.x,z*1.00035-.056,z);
}
vec3 sky(vec3 r){
 float y=abs(r.y),x=r.x;
 float u=.5+.5*sin(x*3.1+t*.15);
 vec3 h=mix(cold,hot,.13+.79*u);
 vec3 col=.006+vec3(.003,.008,.024)+mix(cold*.48,h,.32)*exp(-9.*y)*.38;
 col+=mix(tint,cold,.55)*.32*exp(-42.*y);
 col+=(hot*.2+cold*.2)*(.54+.3*cos(x*8.))*exp(-5.*y);
 return col;
}
`;
const back=`in vec2 uv;out vec4 outC;uniform sampler2D reflection;
float dust(vec2 p,float m){
 vec2 k=floor(p),q=fract(p)-.5;float v=hash2(k);
 vec2 d=q+.8*(vec2(hash2(k+31.),hash2(k+43.))-.5);
 return max(0.,1.-length(d)*m)*step(.76,v)*pow(v,5.)*(.7+.3*sin(7.*v+2.6*t));
}
vec3 heaven(vec3 rd){
 float x=rd.x,y=rd.y;
 vec3 col=sky(rd);
 vec2 a=vec2(x,y);
 float f=noise(a*3.8+vec2(t*.03,1.4))+.45*noise(a*8.3+vec2(t*.035,1.1))+.23*noise(a*16.)+.095*noise(a*38.)+.045*noise(a*80.);
 float g=.28+.13*sin(3.2*x+t*.26)+.08*cos(6.*x-1.6+t*.12)-y;
 float wisps=exp(-5.3*abs(g+.22*(f-.7)));
 float strand=noise(vec2(x*52.+f*4.+t*.26,y*2.7))*.28+.64+.1*noise(vec2(x*174.+y*4.,1.+t*.1));
 float hotness=sat(.5+.51*sin(3.6*x-t*.17+1.6));
 vec3 hue=mix(cold,hot,hotness);float a1=max(0.,1.-f*.5);
 col+=wisps*strand*(.026+.395*f*f)*mix(cold*.76,hue,.7)*ease(.012,.22,y);
 col*=.55+.45*f;
 col+=(tint*.45+.55)*(.48*dust(a*73.,7.4)+.88*dust(a*25.,9.)+.36*dust(a*127.,5.6))*ease(.04,.31,y);
 for(int i=0;i<4;i++){
  float j=float(i),v=14.+j*13.;
  float u=x+eye.x*.004*j;
  float m=noise(vec2(u*v,13.+j))*.44+noise(vec2(u*v*2.6,17.+j))*.22+noise(vec2(u*v*6.,1.))*.12+noise(vec2(u*v*20.,8.))*.038;
  float h=(.024+m*.182)*(1.-j*.245);
  col=mix(col,(.029+hue*.19+cold*.067)*(.92-j*.21)*(1.+.26*sin(x*10.+j*.3)),1.-ease(h-.001,h+.0015,y));
 }
 col+=vec3(.045)+mix(cold,tint,.57)*.32*exp(-90.*y);
 col+=hue*.24*exp(-abs(y-.035)*30.);
 col*=.57*(1.-.87*go);
 return col;
}
void main(){
 vec2 st=uv*2.-1.;vec3 r=normalize(dir+(st.x-cam.z)*cam.x*cam.y*side+st.y*cam.x*up);
 if(flip<0.){outC=vec4(heaven(vec3(r.x,abs(r.y),r.z)),1.);return;}
 if(r.y>=0.){outC=vec4(heaven(r),1.);return;}
 float z=-eye.y/r.y;vec3 p=eye+r*z;vec2 q=p.xz;
 float dist=length(vec2(q.x,q.y-stopZ)),near=1.-ease(10.,48.,z);
 vec2 mq=q*vec2(5.,40.);
 float rip=noise(mq+vec2(.4,-1.)*t)*.6+noise(mq*.49+vec2(.24,.57)*t)*.29+.11*noise(mq*1.65+t);
 float wave=sin(dist*24.-t*5.)*exp(-dist*.32);
 vec2 warp=vec2(.003*(noise(q*5.+t*.26)-.5),.021*(rip-.5)+.003*wave);
 warp*=.36+.7*near;
 vec3 refl=texture(reflection,uv+warp).rgb*.42+texture(reflection,uv+warp*1.8).rgb*.3+texture(reflection,uv+warp*.22).rgb*.28;
 float intensity=.27+.34*pow(1.+r.y,3.);
 vec3 col=vec3(.004,.008,.024)+refl*(intensity+.13*rip)+.009*cold;
 col+=.13*mix(hot,cold,rip)*pow(abs(rip-.4)*1.6,4.)*near;
 float q1=abs(p.x-sin(p.z*.12)*.15);
 float rim=exp(-abs(dist-1.97)*85.)+exp(-abs(dist-2.013)*100.)*.4;
 float v=sin(atan(q.y,q.x)*91.+t*1.3);
 col+=mix(hot,cold,.5+.48*sin(atan(q.y,q.x)*2.-t))*(.044*exp(-abs(dist-2.)*5.)+rim*(.25+.18*v+.17*mid))*(1.-go)*near;
 col+=exp(-abs(dist-1.45-2.8*fract(t*.5))*26.)*.12*(1.-fract(t*.5))*tint*near*(1.-go);
 col+=mix(cold,hot,.44)*(.041*exp(-abs(q1-1.57)*2.)+.07*exp(-q1*.54))*near;
 col+=go*(.7*exp(-abs(q1-1.62)*66.)+.41*exp(-abs(q1-1.8)*87.)+.081*exp(-abs(q1-1.62)*5.))*mix(cold,tint,.48)*near;
 col=mix(col,heaven(vec3(r.x,-r.y,r.z)),1.-ease(.001,.04,-r.y));
 outC=vec4(col,1.);
}`;
const vert=`uniform int kind;uniform float bins[64];
out vec2 uv;out vec2 art;out vec3 local;out vec3 point;out vec3 normal;flat out vec4 meta;out vec3 src;
void main(){
 int face=gl_VertexID/6;
 int i=gl_InstanceID;float id=float(i);
 int iv=gl_VertexID%6;
 vec2 quad=vec2((iv==1||iv==2||iv==4)?1.:0.,(iv==2||iv==4||iv==5)?1.:0.);
 uv=quad;
 vec3 q=vec3(quad-.5,.5),n=vec3(0,0,1);
 if(face==1){q=vec3(.5-quad.x,quad.y-.5,-.5);n.z=-1.;}
 if(face==2){q=vec3(.5,quad.y-.5,.5-quad.x);n=vec3(1,0,0);}
 if(face==3){q=vec3(-.5,quad.y-.5,quad.x-.5);n=vec3(-1,0,0);}
 if(face==4){q=vec3(quad.x-.5,.5,.5-quad.y);n=vec3(0,1,0);}
 if(face==5){q=vec3(quad.x-.5,-.5,quad.y-.5);n=vec3(0,-1,0);}
 vec3 p=vec3(0.);art=uv;local=q;meta=vec4(id,0.,0.,float(face));src=cold;
 float ry=album.x,open=album.y;vec3 center=vec3(-open*.595,album.w,stopZ);
 if(kind==0||kind==1){
  if(kind==0){
   float a=(id+.5)/24.,k=2.*a-1.,v=sign(k);
   float ramp=album.z*1.52;
   float pop=ease(0.,1.,ramp-.45*(1.-abs(k)));
   float len=2.45;
   float angle=-v*pop*1.24;
   vec3 size=vec3(len/24.*(1.0001-.115*pop),len*(1.+pop*(.25+.44*hash(id))),.112+.075*pop);
   p=q*size;
   p.xz=rot(angle)*p.xz;n.xz=rot(angle)*n.xz;
   p.x+=k*len*.5+pop*v*(1.85+abs(k)*.49);
   p.z+=pop*(.28-abs(k)*6.45);
   p.y+=pop*.22*sin(8.*k+t*3.);
   art=vec2((id+q.x+.5)/24.,q.y+.5);
   meta.y=pop;meta.z=1.;
  }else{
   p=vec3(quad-.5,0.)*2.35+vec3(open*1.54,0.,-.107);
   p.z-=.004*id;
   meta.y=open;
  }
  p.xz=rot(ry)*p.xz;n.xz=rot(ry)*n.xz;
  p+=center;
 }else if(kind==2){
  float v=i<45?-1.:1.,j=mod(id,45.),u=j/44.;
  float a=bins[int(floor(1.+60.*u))];
  float vv=.5+.5*sin(u*13.-t*1.54+v);
  float ht=.095+(1.56*a+.18*mid+.25*vv)*(.28+.6*vv+.48*sin(u*9.+v)*sin(u*9.+v));
  float reveal=state.x*ease(0.,.19,1.-u);
  ht*=reveal;
  vec3 dims=vec3(.111+.072*u,ht,.133);
  p=q*dims;p.xz=rot(-v*.52)*p.xz;n.xz=rot(-v*.52)*n.xz;
  p+=vec3(v*(1.48+u*7.9),ht*.5+.013,stopZ-1.42-1.25*cos(u*3.1));
  art=vec2((j+q.x+.5)/45.,q.y+.5);meta.y=a;meta.z=reveal;
 }else if(kind==3||kind==4){
  float row=floor(id/4.),wall=mod(id,4.),ang=wall*pi*.5;
  float dz=-2.-row*.91;
  float magn=ease(.0,5.,-dz)*ease(.0,9.,56.+dz);
  float amp=bins[int(mod(row*2.+wall,63.))];
  float freq=sin(.47*row-t*2.+wall);
  float ring=2.06+.19*freq+.14*cos(t*2.-row*.34)+.18*amp;
  float twist=.08*sin(.24*row-t)+.115*row*ease(1.,23.,row)*(1.-ease(36.,61.,row))+.24*sin(.35*row+t);
  float edge=kind==4?.020:.076;
  vec3 dims=vec3(ring*2.02,edge,kind==4?.028:.79);
  p=q*dims;p.y+=ring-(kind==4?.052:0.);
  if(kind==4)p.z+=.399;
  p.xy=rot(ang+twist)*p.xy;n.xy=rot(ang+twist)*n.xy;
  float rise=ease(10.03+.013*(61.-row),11.57+.013*(61.-row),stage)*(1.-ease(20.3,22.58,stage));
  p+=vec3(.18*sin(row*.15),1.69-5.3*(1.-rise),dz);
  art=vec2(q.x+.5,fract((row+.5+q.z)/15.));meta=vec4(row,wall,amp,float(face));
 }else if(kind==5){
  vec2 grid=vec2(mod(id,150.),floor(id/150.));vec2 cc=(grid+.5)/150.;
  art=cc+(uv-.5)/150.;src=textureLod(ink,cc,2.4).rgb;
  float m=hash(id+.375),v=hash(id+74.);
  float a=atan(cc.y-.5,cc.x-.5);
  float rd=length(cc-.5);float when=state.y*1.58-(.47*rd+.29*m);
  float k=1.-ease(0.,1.,when);
  vec3 b=vec3((cc-.5)*2.45,.056);
  float rad=k*(.4+rd*10.+2.*v);
  float phi=a+k*4.3+v*k*2.9+t*.52*k;
  b+=vec3(cos(phi)*rad,sin(phi)*rad*.73,k*(3.+7.*m));
  b.y+=k*1.3;
  p=q*vec3(.0164+.022*k*m,.0164+.018*k*m,.0);
  p.xy=rot(k*(v*5.+t))*p.xy;
  p.xz=rot(k*(m*5.+t))*p.xz;
  float zz=abs(eye.z-(center.z+b.z));p*=mix(1.,ease(.04,1.4,zz)*ease(16.,17.54,stage),k);
  p+=b;p.xz=rot(ry)*p.xz;p+=center;
  meta=vec4(m,v,k,0.);
 }else if(kind==6){
  float x=hash(id+.4),y=hash(id*1.1+14.),z=hash(id-18.2);
  float age=fract(.048*t+z);
  vec3 b=vec3((x-.5)*21.,.004+age*(5.+4.*y),-85.*y+3.);
  b.x+=.38*sin(t*.46+y*16.+z*25.);
  float weight=hash(id*3.+4.3);
  float size=(.011+.076*pow(weight,6.))*(.7+treble*.6);
  p=b+size*(side*q.x+up*q.y);
  meta=vec4(fract(x*9.),weight,sin(age*pi)*(.6+.4*sin(z*89.+t*2.)),0.);
 }else if(kind==7){
  float v=i<1200?-1.:1.;
  float u=mod(id,1200.)/1200.;
  float k=hash(id+14.);
  float f=.5+.5*sin(6.*u-t*1.4+v*.5);
  vec3 b=vec3(v*(1.64+u*7.),.76+u*(1.38+1.31*f)+.42*f,stopZ-.43+.61*sin(u*6.+t*.74+v));
  b+=vec3(hash(id),k,hash(id-6.))*.12;
  float size=.009+.012*(1.+k);
  p=b+size*(side*q.x+up*q.y);
  meta=vec4(k,k,f*state.x,0.);
 }else if(kind==8){
  float v=i<1280?-1.:1.,part=mod(id,1280.),strand=floor(part/160.);
  float u=(mod(part,160.)+quad.x)/160.;
  float f=.5+.5*sin(6.*u-t*1.4+v*.5);
  float env=sin(pi*u);
  vec3 b=vec3(v*(1.64+u*7.),.76+u*(1.38+1.31*f)+.42*f,stopZ-.43+.61*sin(u*6.+t*.74+v));
  float k=strand/7.;
  b.y+=env*((.11+.28*mid)*sin(11.*u-t*1.81+1.61*k)-.32*k+.18+.038*sin(u*37.+t*5.2+k));
  b.z+=env*.32*cos(u*18.+k*3.+t);
  p=b+up*q.y*(.006+.004*cos(strand*3.));
  meta=vec4(.5+.5*cos(u*6.+k+t),.3+.7*pow(.5+.5*cos(24.*u-t*4.2+k),4.),env*state.x,0.);
 }
 point=p;normal=n;gl_Position=project(p);
}`;
const frag=`in vec2 uv;in vec2 art;in vec3 local;in vec3 point;in vec3 normal;flat in vec4 meta;in vec3 src;uniform int kind;
out vec4 outC;
float md(vec2 v){return min(v.x,v.y);}
float sq(vec2 v){return max(abs(v.x),abs(v.y));}
float edge(vec2 a){return md(min(a,1.-a)/max(fwidth(a),vec2(.0001)));}
float glos(vec3 n,vec3 e){
 vec3 d=reflect(-e,n);float val=0.;
 val+=pow(max(0.,dot(d,normalize(vec3(.48,.91,1.)))),27.);
 val+=pow(max(0.,dot(d,normalize(vec3(-.84,.5,.5)))),16.);
 return val;
}
void main(){
 if(point.y<0.)discard;
 vec3 e=normalize(vec3(eye.x,eye.y*flip,eye.z)-point),n=normal;
 vec3 col=vec3(0.);
 float id=meta.x,dist=distance(point,eye);
 if(kind==0){
  float pop=meta.y;vec3 img=texture(ink,art).rgb;
  float shine=glos(n,e);float lit=pow(.5+.5*cos(point.x*5.-point.y*1.6+t),5.);
  float df=edge(art);float trim=(1.-ease(.35,2.1,df))+(1.-ease(.08,1.03,edge(uv)))*pop;
  float band=.125*exp(-abs(art.x+art.y*.36-.7-sin(t*1.4)*1.12)*22.);
  vec3 rimLight=mix(cold,tint,.5+.48*sin(t*1.4+id*.14+point.y*2.7));
  if(meta.w<.5||meta.w==1.){
   col=pow(img,vec3(1.49))*.956;
   col+=vec3(.014)*lit+(.14*shine+band)*mix(tint,vec3(1.),.78);
   col+=.03*pow(1.-abs(dot(n,e)),2.)*cold;
   col+=trim*(.46+.68*lit)*rimLight;
   col+=pop*(.125+lit*.23)*rimLight;
   float k=min(art.x,1.-art.x);col+=tint*.34*(1.-ease(.0008,.0018,abs(k-.008)));
  }else{
   col=img*.21+rimLight*(.08+lit*.32+shine*.45);
   col+=rimLight*(1.-ease(.3,1.5,edge(uv)))*1.39;
   col+=.24*pow(.5+.5*sin(local.z*33.),5.)*tint;
  }
 }else if(kind==1){
  vec2 a=uv*2.-1.;float r=length(a);
  if(r>1.||r<.018)discard;
  float u=atan(a.y,a.x);float spec=u+.44*e.x-.22*e.y+.12*sin(t*.71);
  float ray=pow(max(0.,cos(spec*2.+1.2)),6.)+.24*pow(max(0.,cos(spec*4.+.91)),3.);
  vec3 dif=.54+.45*cos(vec3(.1,2.3,4.)+r*8.+spec*4.+.35*sin(t));
  float groove=.5+.5*sin(r*391.+.58*sin(3.*u+t*2.));
  float band=.6+.35*sin(42.*r+.1);
  col=vec3(.018,.021,.041)+(.05+.22*ray)*cold*(.62+groove*.4);
  col+=ray*(.11+.45*dif)*(.75+.25*groove);
  col+=.047*groove+.017*band;
  col*=.85+.11*sin(r*104.);
  if(r<.327){
   vec3 label=texture(ink,.5+rot(-t*3.1)*a*1.54).rgb;
   col=label*.93+.08*tint;
  }
  if(r<.056)col=vec3(.05);
  col+=(1.-ease(.002,.006,abs(r-.33)))*tint;
  col+=.63*(1.-ease(.002,.005,abs(r-.985)))*mix(cold,tint,.5+.5*sin(u+t));
  if(r>.994)col+=tint*.73;
 }else if(kind==2){
  float a=meta.y,h=art.y,l=glos(n,e);
  vec3 tx=texture(ink,art).rgb;
  vec3 hue=mix(cold,hot,ease(.28,1.,h*.76+.36*a));
  col=tx*.45+hue*(.12+.21*a+.21*l)+vec3(.05,.07,.092)*ease(.76,1.,h);
  col*=.58+.32*h;
  col+=hue*.56*(1.-ease(.32,1.22,edge(uv)));
  col+=(1.-ease(.015,.039,abs(h-.977)))*(.43+.54*a)*tint;
  if(meta.w==4.)col=tint*1.31;
  col*=meta.z;
 }else if(kind==3||kind==4){
  float v=meta.y,s=meta.z;
  float u=id/61.,d=abs(point.z-eye.z);
  float amp=exp(-abs(fract(id*.0625+t*.25)-.5)*12.);
  vec3 tx=texture(ink,art).rgb;
  vec3 h=mix(cold,hot,.5+.5*sin(v*1.58+id*.36+t*.83));
  float stripe=step(.49,fract(art.y*15.));
  if(kind==3){
   col=pow(tx,vec3(1.23))*(.53+.47*s);
   if(meta.w<4.)col=tx*.29+.046*h;
   col+=h*(.04+s*.11+.11*amp);
   col+=tint*.19*(1.-ease(.24,1.39,edge(uv)));
  }else{
   col=mix(h,tx,.34)*(.76+.64*s+amp*1.6);
   if(mod(id,4.)==.0)col+=.56*tint;
  }
  col*=(.73+.27*go);
  col=mix(col,(.15*cold+.075*hot),ease(14.,47.,d));
 }else if(kind==5){
  col=pow(texture(ink,art).rgb,vec3(1.49))*.956;
  col+=meta.z*meta.y*(src+.38*mix(cold,tint,meta.x))*(.91+pulse*.34);
  col*=mix(.48,1.,ease(.0,2.1,dist));
 }else{
  vec2 q=uv*2.-1.;float a=length(q);
  vec3 hue=mix(cold,tint,meta.x);
  float spot=pow(max(0.,1.-a),3.)+.31*exp(-16.*a);
  if(meta.y>.935&&kind==6)spot+=.49*exp(-26.*abs(q.x*q.y)-2.5*a);
  col=(hue+.14)*spot*(.44+meta.y)*(kind==6?1.64:.84)*meta.z;
  if(kind==7)col*=.25+.46*meta.y;
  if(kind==8)col=mix(hot,cold,meta.x)*(.13+.3*meta.y)*meta.z;
  outC=vec4(col,1.);return;
 }
 outC=vec4(col,1.);
}`;
const blurFS=`in vec2 uv;out vec4 outC;uniform sampler2D img;uniform float first;
void main(){
 vec2 d=.68/vec2(textureSize(img,0));
 vec3 a=.23*texture(img,uv).rgb+.1925*(texture(img,uv+d).rgb+texture(img,uv-d).rgb+texture(img,uv+d*vec2(1.,-1.)).rgb+texture(img,uv+d*vec2(-1.,1.)).rgb);
 if(first>0.)a*=smoothstep(.31,.9,max(max(a.r,a.g),a.b));
 outC=vec4(a,1.);
}`;
const finish=`in vec2 uv;out vec4 outC;
uniform sampler2D img,a,b,d,e,f,g; uniform float fade;
void main(){
 vec2 q=uv-.5;
 vec2 shift=q*dot(q,q)*.0045;
 vec3 c=vec3(texture(img,uv+shift).r,texture(img,uv).g,texture(img,uv-shift).b);
 vec3 glow=.18*texture(a,uv).rgb+.18*texture(b,uv).rgb+.22*texture(d,uv).rgb+.24*texture(e,uv).rgb+.23*texture(f,uv).rgb+.31*texture(g,uv).rgb;
 c+=glow*.37;
 c=max(vec3(.0),c*(1.04-dot(q,q)*.81));
 c=(c*(1.54*c+.36))/(c*(1.52*c+.41)+.22);
 c=pow(c,vec3(.95));
 c=mix(vec3(dot(c,vec3(.22,.62,.16))),c,1.145);
 c+=vec3(.002,.004,.014);
 c+=.013*(fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5);
 outC=vec4(c*fade,1.);
}`;
const bg=compile(full,common+back),mesh=compile(common+vert,common+frag),down=compile(full,blurFS),final=compile(full,finish);
 const quad=()=>G.drawArrays(G.TRIANGLES,0,3);
 const kind=G.getUniformLocation((mesh.use(),G.getParameter(G.CURRENT_PROGRAM)),'kind');
 function draw(which,ct,n){G.uniform1i(kind,which);G.drawArraysInstanced(G.TRIANGLES,0,n,ct)}
 const sm=(a,b,x)=>{let v=max(0,min(1,(x-a)/(b-a)));return v*v*(3-2*v)},mix=(a,b,k)=>a+(b-a)*k;
 function norm([a,b,c]){let d=sqrt(a*a+b*b+c*c);return [a/d,b/d,c/d]}
 const cross=([a,b,c],[d,e,f])=>[b*f-c*e,c*d-a*f,a*e-b*d];
 const bars=new Float32Array(64);
 function frame(T,b=.55,m=.48,h=.41,app=false,pan=0,freq=null,locked=false,yaw=0){
  alloc();
  let t=locked?T:T%32,tt=locked?5:t,opening=sm(8.7,11.98,tt),go=sm(9.8,12.58,tt)*(1-sm(19.2,22.64,tt));
  let ready=tt>=16,move=sm(10.03,24,tt);
  let stop=ready?-56:0,join=sm(19.54,24.45,tt);
  let disc=locked?.98:sm(.77,3.8,tt)*(1-sm(7.46,9.21,tt))+sm(24.16,26.5,tt)*(1-sm(29.33,31.29,tt));
  let wide=sm(0,3.3,tt)*(1-sm(29.14,32,tt)),angle=.125*sin(t*1.04)+.24*sin(t*.603)+yaw;
  let bass=max(0,min(1,b)),amp=.052*bass;
  let focusY=1.56+.057*sin(t*1.68)+amp;
  let x=wide*(.45*sin(.67*t)+pan*1.18)*(1-go)+go*.23*sin(t*.93)-(1-wide)*1.12;
  let y=1.27+.37*sin(t*.69)*wide+go*.38+(1-wide)*.35;
  let z=5.69-56*move-1.95*(1-wide)+.28*wide*sin(1.48*t);
  let tilt=go*(.17*sin(t*1.22)+.04*sin(t*3.))+(1-wide)*.16;
  let v=norm([-(x-pan*.12)*(1-.77*go),1.51+.105*go-y,-5.7+1.95*(1-wide)]);
  let S=norm(cross(v,[sin(tilt),cos(tilt),0])),U=cross(S,v);
  let flip=ready?0:opening,sz=can.width/can.height,zoom=.363+.036*go+.008*bass;
  let spread=sm(.02,3.91,tt)*(1-sm(8.45,10.88,tt))+sm(22.32,25.9,tt)*(1-sm(29.64,32,tt));
  // На узкой главной оставляем место для запуска потока и переключателей.
  const room=sm(1.65,3.55,sz);
  zoom+=.035-.072*room*wide+.048*(1-wide);
  let pulse=Viz.beat||0,phase=[t,tt,go,stop],cam=[zoom,sz,.345+.069*room,0],beat=[bass,m,h,pulse],album=[angle,disc,flip,focusY];
  for(let i=0;i<64;i++)bars[i]=freq?freq[i]:min(1,(.54+.29*sin(i*.36+t*4)+.16*cos(i*2.7+t))*1.13);
  function commonUniforms(p,k){
   return p.use().u('eye',[x,y,z]).u('dir',v).u('side',S).u('up',U).u('cold',cool).u('hot',warm).u('tint',glint).u('cam',cam).u('anim',phase).u('album',album).u('beat',beat).u('state',[spread,join,0]).u('flip',k).tex('ink',0,sleeve)
  }
  for(let j=0;j<2;j++){
   let k=j===0?-1:1;
   (j===0?mirror:main).bind();G.disable(G.BLEND);G.disable(G.DEPTH_TEST);G.depthMask(true);G.clear(G.DEPTH_BUFFER_BIT);
   commonUniforms(bg,k).tex('reflection',1,j===0?sleeve:mirror.t);quad();
   G.enable(G.DEPTH_TEST);G.depthFunc(G.LEQUAL);
   commonUniforms(mesh,k).u('bins[0]',bars);
   if(go>.001){draw(3,244,36);draw(4,244,36)}
   if(spread>.001)draw(2,90,36);
   if(!ready||join>.9998){draw(0,24,36);if(disc>.022)draw(1,2,6)}
   if(ready&&join<=.9998)draw(5,22500,6);
   G.enable(G.BLEND);G.depthMask(false);G.blendFunc(G.ONE,G.ONE);
   draw(6,5760,6);if(spread>.01){draw(7,2400,6);draw(8,2560,6)}
   G.depthMask(true);G.disable(G.BLEND);G.disable(G.DEPTH_TEST)
  }
  for(let i=0;i<6;i++){bloom[i].bind();down.use().u('first',i===0?1:0).tex('img',0,i?bloom[i-1].t:main.t);quad()}
  G.bindFramebuffer(G.FRAMEBUFFER,null);G.viewport(0,0,can.width,can.height);
  final.use().tex('img',0,main.t).u('fade',1);
  [...'abdefg'].forEach((a,i)=>final.tex(a,1+i,bloom[i].t));quad();
 }
 frame.dispose=()=>G.getExtension("WEBGL_lose_context")?.loseContext();
 frame.cover=cover;return frame
}

  // Циклом кадров, видимостью и единственным анализатором управляет HomeAtmosphere.
  function create(scene, redraw, unavailable) {
    const canvas = document.createElement('canvas');
    canvas.className = 'nh-prism-view';
    canvas.setAttribute('aria-hidden', 'true');
    const renderer = prism(canvas);
    const lifetime = new AbortController();
    const { signal } = lifetime;
    const bands = new Float32Array(64);
    const hz = Array.from({length:65}, (_, i) => 38 * Math.pow(316, i / 64));
    let image = null, pending = null, generation = 0, url = '', trackId = '';
    let pan = 0, target = 0;
    scene.querySelector('.nh-light').before(canvas);
    canvas.addEventListener('webglcontextlost', unavailable, { signal });
    scene.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch') return;
      const r = scene.getBoundingClientRect();
      target = Math.max(-1, Math.min(1, (e.clientX - r.left) * 2 / r.width - 1));
    }, { signal, passive:true });
    scene.addEventListener('pointerleave', () => { target = 0; }, { signal });
    const load = async (src, token) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';
      pending = img;
      img.src = src;
      try {
        await img.decode();
      } catch {
        // Некоторые узлы CDN разрешают показ, но не чтение пикселей с другого домена.
        if (token !== generation || !/^https:\/\//i.test(src)) return null;
        const bytes = await window.zvuk.media.artwork(src);
        if (token !== generation || !bytes?.byteLength) return null;
        const local = URL.createObjectURL(new Blob([bytes]));
        try { img.src = local; await img.decode(); }
        finally { URL.revokeObjectURL(local); }
      }
      return img;
    };
    async function track() {
      const item = Player.current;
      const next = cover(item, 600) || 'brand.png';
      const id = String(item?.id || '');
      if (trackId !== id) { bands.fill(0); trackId = id; }
      if (next === url) return;
      const token = ++generation;
      url = next;
      if (pending) pending.removeAttribute('src');
      image = null;
      canvas.style.visibility = 'hidden';
      for (const src of new Set([next, 'brand.png'])) {
        try {
          const img = await load(src, token);
          if (signal.aborted || token !== generation) return;
          if (!img) continue;
          renderer.cover(img);
          image = img;
          pending = null;
          canvas.dataset.art = src === 'brand.png' ? 'fallback' : 'track';
          redraw();
          canvas.style.visibility = '';
          return;
        } catch {
          if (signal.aborted || token !== generation) return;
        }
      }
      unavailable();
    }
    function resize(width, height) {
      if (width !== canvas.width) canvas.width = width;
      if (height !== canvas.height) canvas.height = height;
    }
    function draw(live, low, middle, high, reduced) {
      if (!image || signal.aborted) return;
      if (live) {
        pan += (target - pan) * .075;
        for (let i=0; i<bands.length; ++i) {
          const v = Math.min(1, Viz.spectrumBand(hz[i], hz[i+1]) * (1.15 + i * .017));
          bands[i] += (v - bands[i]) * (v > bands[i] ? .37 : .115);
        }
      }
      const time = Player.current ? Player.audio.currentTime || 0 : 5;
      const preview = !Player.current || (!live && !time);
      renderer(preview ? 5 : time, low, middle, high, true, pan * .4,
        preview ? null : bands, reduced || preview, pan * .14);
    }
    function dispose() {
      ++generation;
      lifetime.abort();
      pending?.removeAttribute('src');
      image = pending = null;
      canvas.remove();
      renderer.dispose();
    }
    return { track, draw, resize, dispose };
  }
  return { create };
})();
