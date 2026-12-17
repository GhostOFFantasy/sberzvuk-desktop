import {T,pi,sin,cos,sat,V,group,texture} from './atelier.js';
import {seatY} from './phrases.js';
const tau=pi*2;
// Подъёмная секция пола с закруглёнными торцами и латунной окантовкой.
function banquette(world,studio){
  const m=studio.build(world,0,0,1.45-.305),brass=0xb27048,dark=0x1c1225;
  for(const [y,h,r,col,shine] of [[.013,.026,.172,dark,.31],[.033,.013,.159,brass,.58],
    [seatY-.094,.053,.165,dark,.38],[seatY-.067,.011,.165,0xff8653,1.34],
    [seatY-.052,.017,.167,brass,.51],[seatY-.022,.044,.171,0x401831,.24]]){
    m.box(col,[0,y,0],[.756,h,r*2],null,shine);
    for(const d of [-1,1])m.drum(col,[d*.378,y,0],[r,h,r],null,shine);
  }
  for(const sign of [-1,1]){
    for(let i=0;i<5;i++){
      const x=sign*(.306+i*.022);
      m.rod(i%2?brass:dark,[x,.04,.113],[x*.74,seatY-.117,-.092],.012,.47);
      m.rod(dark,[x,.04,-.113],[x*.74,seatY-.117,.092],.012,.44);
    }
    m.rod(brass,[.306*sign,.036,0],[.412*sign,seatY-.124,0],.014,.66);
  }
  for(let i=-8;i<=8;i++)m.box(0xff9a62,[i*.038,seatY-.096,.166],[.009,.008+.021*(1-Math.abs(i)/9),.004],null,1.26);
  const bench=m.end();bench.visible=false;
  return amount=>{bench.visible=amount>.001;bench.position.y=(amount-1)*(seatY+.022)};
}
const header=`
  uniform float t, beat, bass, voice, kick, heat, flash, rise, boost, detail, intimacy;
  uniform vec3 A,B;
  varying vec2 st;
  varying vec3 where;
  float rand(vec2 x){return fract(sin(dot(x,vec2(15.68,72.35)))*4783.123);}
  vec3 ink(float f){return mix(A,B,clamp(f,0.,1.));}
  float line(float a,float w){return exp(-abs(a)/w);}
`;
const simple=`
 varying vec2 st;varying vec3 where;
 void main(){
   vec4 p=modelMatrix*vec4(position,1.);
   where=p.xyz;st=uv;gl_Position=projectionMatrix*viewMatrix*p;
 }`;
const background=`
 vec3 d=normalize(where-cameraPosition);
 float horizon=exp(-abs(d.y-.03)*4.);
 vec3 col=vec3(.009,.006,.03)+vec3(.028,.014,.09)*horizon;
 vec2 p=vec2(atan(d.x,d.z),d.y);
 float fog=.5+.24*sin(p.x*6.+t*.13+sin(d.y*8.))+.2*cos(p.x*13.-t*.29+cos(d.y*10.));
 col+=ink(fog)*horizon*(.07+.15*heat)*fog;
 vec2 uv=p*128.;
 float spark=pow(rand(floor(uv)),42.)*line(length(fract(uv)-.5),.074);
 col+=spark*(.7+.54*sin(t*1.2+uv.x));
 gl_FragColor=vec4(col*(1.-.52*intimacy),1.);`;
// Линии изображения на LED-экранах деформируются от голоса и баса по отдельности.
const screen=`
 vec2 uv=st-.5;
 float side=abs(uv.x)*2.;
 vec2 grid=fract(st*vec2(550.,170.))-.5;
 float diode=1.-smoothstep(.33,.53,length(grid));
 vec2 q=vec2(uv.x*3.71,uv.y);
 float a=atan(q.y,q.x),r=length(q);
 float sweep=sin(t*.68+uv.x*5.9+sin(uv.y*5.-t*.32));
 float ripple=sin(7.*a+1.9*t+2.*r)*.017;
 float scroll=sin(q.x*3.-t*.54)*.084+cos(q.x*4.+t*.48)*.036;
 vec3 tint=ink(.48+.38*sweep+.25*q.x);
 float radial=abs(r-.311-.034*bass-ripple);
 float halo=line(radial,.051)+.9*line(radial,.004);
 float arc=fract(r*6.-t*.29+ripple)-.5;
 float y=uv.y+.175+.117*side+scroll+.071*sin(t+uv.x*13.);
 float wave=line(y,.055)*.72+line(y,.007)*1.25;
 float trails=line(fract(y*11.+sin(uv.x*9.)*.32)-.5,.049)*line(y,.19);
 vec3 col=vec3(.025,.019,.072)+tint*(.06+.13*sweep*sweep+wave*.61+trails*.68);
 col+=ink(.5+.4*cos(a+beat*.12))*(halo+.18*line(arc,.044))*(.48+.46*voice);
 float bar=floor(abs(q.x)*32.);
 float height=.028+(.04+.13*bass)*(.5+.5*cos(1.89*t+bar*.69+sin(bar)*1.41));
 col+=tint*step(.16,fract(q.x*32.))*(1.-smoothstep(height,height+.013,st.y))*1.35;
 col+=boost*vec3(.5,.14,.02)*(.2+wave+trails);
 col*=.77+.23*diode;
 col*=(.45+.4*heat+.25*kick)*(1.-.52*intimacy);
 col+=vec3(.34,.20,.23)*(flash*.56+rise*rise*.49);
 gl_FragColor=vec4(col,1.);`;
const floor=`
 vec2 p=where.xz;
 float dist=length(p-vec2(0.,1.45));
 float a=atan(p.y-1.45,p.x);
 float grain=rand(floor(p*150.));
 float dash=smoothstep(.57,.59,fract((a+3.14159)*18.47));
 float orbit=line(dist-1.235,.012)+line(dist-1.322,.014)*dash+line(dist-3.49,.018);
 float center=line(abs(p.x)-1.49,.016)*step(1.9,p.y);
 vec2 g=abs(fract(p*.64)-.5);float grid=min(g.x,g.y);
 vec3 tint=ink(.5+.5*sin(p.x*1.21+t*.45));
 vec3 col=vec3(.011,.011,.039)+tint*.019+tint*line(grid,.006)*.112;
 col+=tint*(.016+.031*heat)*(.5+.4*sin(8.*a+t*.9));
 if(detail>1.5){
   vec2 uv=gl_FragCoord.xy/pixels;
   uv.y=1.-uv.y;
   uv.x+=.002*(grain-.5);
   col+=texture2D(mirror,uv).rgb*(.26+.14*grain);
 }
 float along=line(dist-1.254,.118)*.26+line(dist-3.5,.09)*.34+line(abs(p.x)-1.5,.11)*.25*step(1.9,p.y);
 col+=tint*(orbit+along+center)*(.63+.41*kick);
 col*=1.-.82*exp(-length(p-vec2(0.,1.45))*2.1);
 float halo=exp(-pow(abs(dist-.77)*2.1,2.));
 col+=vec3(.132,.034,.008)*halo*intimacy*(.59+.24*voice);
 gl_FragColor=vec4(col,1.);`;
function material(uniforms,fragment,more=''){
  return new T.ShaderMaterial({uniforms,side:T.DoubleSide,vertexShader:simple,fragmentShader:header+more+'\n void main(){'+fragment+'\n#include <colorspace_fragment>\n}'});
}
export function buildArena(world,studio,u){
  const mesh=(geometry,mat,x=0,y=0,z=0)=>{
    const f=new T.Mesh(geometry,mat);f.position.set(x,y,z);world.add(f);return f;
  };
  mesh(new T.SphereGeometry(54,36,24),material(u,background));
  const led=mesh(new T.PlaneGeometry(17.6,4.98,80,1),material(u,screen),0,2.19,-5.96);
  const attr=led.geometry.attributes.position;
  for(let i=0;i<attr.count;i++)attr.setZ(i,attr.getX(i)**2*.038);
  const deck=mesh(new T.PlaneGeometry(15,14),material(u,floor,'uniform sampler2D mirror;uniform vec2 pixels;'),0,-.006,.34);
  deck.rotation.x=-pi*.5;
  const steel=0x36284c,pink=0xff59a4,blue=0x4dcbff,light=0xe3edff,ink=0x110e28;
  const set=studio.build(world);
  for(const d of [-1,1]){
    for(let k=0;k<4;k++){
      const x=d*(4.55+k*.95);
      const p=group(world,x,.3,-2.3+.58*k);
      p.rotation.y=-d*(.39+k*.13);
      const r=studio.build(p);
      r.box(ink,[0,2.62,0],[.685,5.62,.308],null,.83);
      for(let j=0;j<26;j++){
        r.box(j%4===0?light:d===1?pink:blue,[0,j*.206,.169],[.534,.018,.011],null,1.18);
        r.orb(0x281c42,[0,.099+j*.206,.162],[.08,.08,.081],null,.97);
      }
      r.end();
    }
    for(let k=0;k<3;k++){
      const x=d*(3.65+k*.69);
      set.rod(steel,[x,0,-3.81],[x+.53*d,5.6,-3.81],.094,.72);
      for(let j=0;j<10;j++){
        const y=.54*j;
        set.rod(steel,[x+d*.05*j,y,-3.81],[x+d*((j%2?.736:.06)+.05*j),y+.53,-3.81],.037,.82);
      }
    }
    for(let i=0;i<6;i++){
      set.box(ink,[d*3.44,.174*i-.13,-2.91+.27*i],[1.67,.22,.275],null,.25);
      set.box(i%2?pink:blue,[d*3.44,.174*i-.055,-2.773+.27*i],[1.66,.024,.019],null,1.21);
    }
    for(let j=0;j<7;j++){
      const z=j*1.72-4;
      set.box(0x100d22,[d*6.36,.045,z],[.57,.19,1.68],null,.68);
      set.box(light,[d*6.19,.145,z],[.064,.022,1.53],null,1.43);
    }
    for(let j=0;j<4;j++){
      const z=.8+j*.87;
      set.box(steel,[d*4.98,.14,z],[.56,.39,.63],[0,.06*d,.1],.45);
      set.box(ink,[d*4.98,.23,z+.314],[.51,.158,.016]);
    }
  }
  set.drum(ink,[0,-.43,7.29],[1.62,.83,1.62],null,.52);
  for(let i=0;i<3;i++){
    set.box(steel,[0,.123*i,-4.28+i*.32],[9.2,.28,.57],null,.48);
    set.box(i%2?pink:blue,[0,.123*i+.14,-4+i*.32],[9.2,.022,.022],null,1.25);
  }
  set.end();
  // Скульптура из вложенных колец. Геометрия и источники света вращаются вместе.
  const rings=[];
  for(let k=0;k<3;k++){
    const m=studio.build(world,0,2.84,-3.48);
    const r=2.88-k*.49;
    m.hoop(0x43355d,[0,0,0],r,.045,null,.82);
    m.hoop(k===0?blue:k===1?pink:0xffbb71,[0,0,.102],r,.013,null,1.12);
    m.hoop(light,[0,0,.063],r-.11,.0039,null,1.35);
    for(let j=0;j<76;j++){
      const a=tau*j/76;
      m.box(j%4?0x775ca9:light,[cos(a)*r,sin(a)*r,.112],[.096,.032,.047],[0,0,a],j%4?.59:1.61);
    }
    rings.push(m.end());
  }
  const scrim=texture(1024,320,(ctx,w,h)=>{
    ctx.fillStyle='#fff';ctx.font='800 188px Segoe UI';ctx.textAlign='center';ctx.letterSpacing='33px';
    ctx.fillText('NOVA',w*.518,h*.72);
  });
  const word=mesh(new T.PlaneGeometry(3.06,.962),new T.MeshBasicMaterial({map:scrim,transparent:true,opacity:.84,depthWrite:false}),0,3.074,-3.34);
  const chair=banquette(world,studio);
  const crowd=audience(world,u,studio);
  const lights=rig(world,u);
  const sparks=festival(world,u);
  return {deck,update(state,time,quality){
    const {rise,power}=state;
    for(let i=0;i<3;i++){
      const k=rings[i];
      k.rotation.set(.39*sin(.26*time+i*1.63)+.16*i+.36*rise,.61*sin(.371*time+i*.95)+.24*i,.21*time*(i%2?1:-1));
      k.scale.y=.79+.21*cos(time*.33+i)+.12*power;
      k.position.y=2.93+.22*sin(time*.43+i)+.45*rise;

    }
    word.position.y=3.064+rise*.217;word.material.opacity=.84-.53*u.intimacy.value;
    chair(state.chair);
    crowd(quality);lights(time,power,quality);sparks(quality);
  }};
}

function audience(world,u,studio){
  let seed=6331;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const pos=[],leds=[];

  for(let k=0;k<4;k++){
    const r=12+k*3.2,base=-.79+k*2.23;
    for(let row=0;row<7;row++){
      const N=Math.floor((r+row*.54)*13);
      for(let j=0;j<N;j++){
        if(j%26<2)continue;
        const a=(j+random()*.47)*tau/N,dist=r+row*.475;
        const x=sin(a)*dist,y=base+row*.261+.24+random()*.13,z=cos(a)*dist;
        pos.push(x,y,z,random());
        if(random()>.12)leds.push(x,y+.30+random()*.43,z,random());
      }
    }
  }
  // Только световые пояса. Цельные диски трибун не нужны.

  const lineFrame=studio.build(world);
  for(let k=0;k<4;k++)for(let j=0;j<3;j++)lineFrame.hoop(j===0?0xff5f82:j===2?0x50bffe:0x684586,[0,-.79+k*2.23-.18*j,0],12+k*3.2,.0036,[pi/2,0,0],j===1?.38:1.15);
  lineFrame.end();
  for(let row=0;row<7;row++)for(let j=0;j<110;j++){
    const a=(j+random()*.47)*tau/110,dist=7.26+row*.623,x=sin(a)*dist,z=cos(a)*dist;
    if(Math.abs(x)<6.9&&z<7.91&&z>-6.65)continue;
    pos.push(x,-.42+.08*row,z,random());leds.push(x,.04+.12*row+random()*.61,z,random());
  }
  function points(values,lights){
    const geo=new T.BufferGeometry(),v=[],r=[];
    for(let i=0;i<values.length;i+=4){v.push(...values.slice(i,i+3));r.push(values[i+3])}
    geo.setAttribute('position',new T.Float32BufferAttribute(v,3));geo.setAttribute('seed',new T.Float32BufferAttribute(r,1));
    const fx=new T.ShaderMaterial({uniforms:u,transparent:true,depthWrite:false,
      blending:lights?T.AdditiveBlending:T.NormalBlending,
      vertexShader:header+`
      uniform vec2 pixels;attribute float seed;varying float lit;varying vec3 color;varying vec2 pose;
      void main(){
        float p=atan(position.x,position.z);
        float a=seed*46.+t*1.79;
        float wave=pow(.5+.5*cos(p*2.-rise*6.28),6.)*rise;
        vec3 off=vec3(.091*sin(a),.12*seed*sin(a*1.5)+.096*beat*heat+.23*wave,0.);
        vec4 v=modelViewMatrix*vec4(position+off,1.);
        pose=vec2(seed,sin(a)*.118);
        color=seed>.88?vec3(1.,.77,.56):ink(fract(seed*39.));
        lit=(1.-.73*intimacy)*(.32+.38*sin(a)+heat*.38+flash+wave*3.)*smoothstep(1.2,4.,-v.z);
        gl_PointSize=clamp(pixels.y*${lights?'.136':'.76'}/max(.01,-v.z),1.,175.);
        gl_Position=projectionMatrix*v;
      }`,
      fragmentShader:`varying vec3 color;varying float lit;varying vec2 pose;
        float limb(vec2 p,vec2 a,vec2 b){
          vec2 v=b-a;float k=clamp(dot(v,p-a)/dot(v,v),0.,1.);
          return 1.-smoothstep(.029,.051,length(p-a-k*v));
        }
        void main(){
          vec2 st=gl_PointCoord-.5;
          ${lights?`float k=length(st);
          gl_FragColor=vec4(mix(color,vec3(1.),.46*step(k,.135)),max(0.,lit)*(exp(-8.*k)+.67*(1.-smoothstep(.06,.17,k))));`:
          `float h=length((st-vec2(0.,-.005))*vec2(1.04,1.));
          float body=max(1.-smoothstep(.092,.115,h),1.-smoothstep(.203,.224,length((st-vec2(0.,.36))*vec2(1.,.76))));
          if(pose.x>.32){
            vec2 arm=vec2(st.x*sign(pose.x-.634),st.y);
            vec2 elbow=vec2(.238,.057+pose.y*.67),hand=vec2(.206+pose.y,-.27-.14*pose.x);
            body=max(body,max(limb(arm,vec2(.12,.17),elbow),limb(arm,elbow,hand)));
            if(pose.x>.76)body=max(body,limb(st,vec2(.126,.146),vec2(.286+pose.y,-.34)));
          }
          gl_FragColor=vec4(vec3(.012,.007,.04)+color*max(0.,lit)*.055,body*.99);`}
        }`});
    const cloud=new T.Points(geo,fx);cloud.renderOrder=lights?4:1;world.add(cloud);return cloud;
  }
  const people=points(pos,false),light=points(leds,true);
  return q=>{people.visible=q>0;light.geometry.setDrawRange(0,Math.floor(leds.length/4*(q?1:.55)))};
}
function rig(world,u){
  const v=[],uv=[],ix=[],fixtures=[];
  for(let i=0;i<40;i++){
    const start=v.length/3;
    for(const p of [[-1,0],[1,0],[-1,1],[1,1]]){v.push(0,0,0);uv.push(...p,i)}
    ix.push(start,start+1,start+2,start+2,start+1,start+3);
    fixtures.push(i);
  }
  const g=new T.BufferGeometry();g.setIndex(ix);
  g.setAttribute('position',new T.Float32BufferAttribute(v,3));
  g.setAttribute('params',new T.Float32BufferAttribute(uv,3));
  const shader=new T.ShaderMaterial({transparent:true,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending,uniforms:u,
    vertexShader:header+`
    attribute vec3 params;varying float strength;varying vec3 color;
    void main(){
      float i=params.z,side=mod(i,2.)*2.-1.,index=floor(i/2.);
      float k=mod(index,6.);
      vec3 src=vec3(side*(1.19+.77*k),.57,-3.57);
      float a=.26+t*.64+index*.42;
      vec3 target=vec3(side*(4.+4.3*sin(a)),7.4,3.+4.*cos(a));
      float width=.67;
      if(index>=6.){
        src=vec3(side*(.47+.8*k),5.21,-2.14);
        target=vec3(side*(2.38+2.9*sin(a)),0.,1.+2.46*cos(a));
        width=1.21;
      }
      if(index>=12.){
        src=vec3(side*(4.2+.49*k),.48,.78*k-1.3);
        target=vec3(side*(.5+5.*cos(a)),9.,-2.);
        width=.57;
      }
      if(index>=17.){
        src=vec3(side*6.,.83+2.*k,-3.);
        target=vec3(-side*7.,3.1+3.*sin(a),5.);
        width=.031;
      }
      float d=params.y;
      vec3 axis=normalize(cross(src-target,cameraPosition-src));
      vec3 p=mix(src,target,d)+axis*params.x*mix(min(width,.11),width,d);
      st=params.xy;
      strength=(.47+.54*heat+.65*flash+.23*kick)*(.73+.27*sin(a*3.));
      color=mod(index,4.)==0.?vec3(1.,.9,.73):ink(.5+.43*side+.08*sin(a));
      gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
    }`,
    fragmentShader:`varying vec2 st;varying float strength;varying vec3 color;
    void main(){
      float w=abs(st.x);
      float pen=pow(1.-min(1.,w),1.2)*.48+.22*(1.-smoothstep(.58,.98,w));
      float v=pen*exp(-st.y*3.67)*.405+exp(-w*4.-st.y*145.)*2.;
      gl_FragColor=vec4(color,v*strength);
    }`});
  shader.forceSinglePass=true;
  const beams=new T.Mesh(g,shader);beams.frustumCulled=false;beams.renderOrder=5;world.add(beams);
  return (t,p,q)=>g.setDrawRange(0,[48,108,168,240][q]);
}
function festival(world,u){
  const v=[],seed=[];
  for(let i=0;i<1560;i++){
    const a=sin(i*9)*.5+.5;
    v.push((i%2?1:-1)*(3.18+2.12*(i%3)/3),.19,-2.9+4*a);
    seed.push((i*.618)%1);
  }
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(v,3));
  g.setAttribute('seed',new T.Float32BufferAttribute(seed,1));
  const m=new T.ShaderMaterial({
    uniforms:u,transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    vertexShader:header+`
    attribute float seed;varying vec3 tint;uniform vec2 pixels;
    void main(){
      float a=t*1.77+seed*59.;
      vec3 p=position;
      float life=fract(t*.79+seed);
      float effect=max(boost,flash);
      if(seed>.51){
        p.x+=sin(a*1.48+seed*42.)*life*1.4;
        p.y+=life*(9.+seed*2.)*(1.-life);
        p.z+=cos(a*.6)*life;
        tint=vec3(1.,.65,.18)*effect*1.4;
      }else{
        p.x=sin(seed*182.)*6.+.29*sin(a);
        p.z=cos(seed*62.)*3.8+1.1;
        p.y=6.7*(1.-fract(t*.105+seed*2.));
        tint=ink(fract(seed*220.))*(.087+effect*.83+rise*.24);
      }
      vec4 v=modelViewMatrix*vec4(p,1.);
      tint*=smoothstep(.5,2.,-v.z);
      gl_Position=projectionMatrix*v;
      gl_PointSize=clamp((.024+.014*sin(a))*pixels.y/-v.z,1.,14.);
    }`,
    fragmentShader:`varying vec3 tint;void main(){float d=length(gl_PointCoord-.5);gl_FragColor=vec4(tint,1.-smoothstep(.14,.46,d));}`
  });
  const fx=new T.Points(g,m);fx.frustumCulled=false;fx.renderOrder=7;world.add(fx);
  return q=>g.setDrawRange(0,[0,275,784,1560][q]);
}



