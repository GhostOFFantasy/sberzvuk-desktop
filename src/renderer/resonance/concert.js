import {T,Studio,V,sat,sin,pi} from './atelier.js';
import {guitarist} from './guitarist.js';
import {arrangeGuitar,intensity,stroke} from './guitar-score.js';
import {showCamera} from './show-camera.js';
import {buildHangar} from './hangar.js';

const passVertex='varying vec2 uv0;void main(){uv0=uv;gl_Position=vec4(position.xy,0.,1.);}';
function optics(renderer,u){
  const rt=(depth=true)=>new T.WebGLRenderTarget(2,2,{depthBuffer:depth});
  const main=rt(),lights=rt(false),spread=rt(false);
  main.depthTexture=new T.DepthTexture(2,2,T.UnsignedIntType);
  const lens={value:new T.Vector4()},stepPixel={value:new T.Vector2()};
  const camera=new T.OrthographicCamera(-1,1,1,-1,0,2),plane=new T.PlaneGeometry(2,2);
  const blit=(uniforms,frag)=>new T.Mesh(plane,new T.ShaderMaterial({uniforms,vertexShader:passVertex,fragmentShader:frag,depthTest:false,depthWrite:false}));
  const blur=blit({image:{value:null},stepSize:{value:new T.Vector2()},limit:{value:0}},`
    uniform sampler2D image;uniform vec2 stepSize;uniform float limit;varying vec2 uv0;
    void main(){
      vec3 light=vec3(0.);
      for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
        vec3 color=texture2D(image,uv0+vec2(float(i),float(j))*stepSize).rgb;
        light+=color*smoothstep(limit,limit+.42,max(max(color.r,color.g),color.b));
      }
      gl_FragColor=vec4(light/9.,1.);
    }`);
  const finish=blit({lens,stepPixel,zTex:{value:main.depthTexture},raw:{value:main.texture},fx:{value:lights.texture},fog:{value:spread.texture},heat:u.heat,flash:u.flash,velvet:u.intimacy},`
    uniform vec4 lens;uniform vec2 stepPixel;uniform sampler2D zTex;
    uniform sampler2D raw,fx,fog;uniform float heat,flash,velvet;varying vec2 uv0;
    void main(){
      vec2 p=uv0-.5;
      vec3 base=texture2D(raw,uv0).rgb;
      if(lens.w>.5){
        float depth=texture2D(zTex,uv0).r;
        float z=3.52/(80.-depth*79.956);
        float coc=smoothstep(.15,.83,abs(z-lens.x)/max(.7,z));
        vec2 r=stepPixel*coc*mix(2.84,1.3,smoothstep(1.8,4.,lens.x))*(1.+.68*velvet);
        vec2 slide=vec2(1.,.1)*stepPixel*lens.y*17.+p*lens.z*.013;
        vec2 a=r*vec2(.81,.59)+slide;
        vec2 b=r*vec2(-.59,.81)+slide*.42;
        vec3 ring=texture2D(raw,uv0+a).rgb+texture2D(raw,uv0-a).rgb;
        ring+=texture2D(raw,uv0+b).rgb+texture2D(raw,uv0-b).rgb;
        base=mix(base,ring*.25,.73*clamp(coc+lens.y+.18*lens.z,0.,1.));
        base*=1.-velvet*.39*smoothstep(lens.x+.34,lens.x+2.86,z);
      }else{
        // Узкие струны и блики на контуре меньше пикселя. Локально
        // смягчаем контрастные края без полноэкранного MSAA.
        vec2 d=stepPixel*.63;
        vec3 avg=.25*(texture2D(raw,uv0+d).rgb+texture2D(raw,uv0-d).rgb+
          texture2D(raw,uv0+vec2(d.x,-d.y)).rgb+texture2D(raw,uv0+vec2(-d.x,d.y)).rgb);
        float contrast=abs(dot(avg-base,vec3(.30,.59,.11)));
        base=mix(base,avg,.35*smoothstep(.036,.235,contrast));
      }
      vec3 bloom=.32*texture2D(fx,uv0).rgb+.51*texture2D(fog,uv0).rgb;
      vec3 c=base+bloom*(.41+.27*heat+.21*flash)*(1.-.51*base);
      // Отсвет в оптике берёт цвет сценических источников.
      vec3 glint=texture2D(fog,vec2(.5)-p*.76).rgb;
      float streak=exp(-abs(p.y+.24)*93.)*exp(-abs(p.x-.15)*3.);
      c+=glint*(.038+.13*flash+.25*streak)*lens.w;
      c*=1.-(.76+.18*velvet)*dot(p,p);
      c=mix(c,c*vec3(1.116,.954,.941)+vec3(.008,.002,.006),velvet);
      c*=mix(vec3(1.045,1.015,1.065),vec3(1.11,1.047,1.014),heat)*(1.-.077*flash);
      c=pow(c,vec3(1.08,1.08,1.045));
      gl_FragColor=vec4(c,1.);
      #include <colorspace_fragment>
    }`);
  const draw=(target,object)=>{renderer.setRenderTarget(target);renderer.render(object,camera)};
  return {
    apply(scene,eye,w,h,q,shot){
      lens.value.set(shot?.focus||2.26,shot?.smear||0,shot?.zoom||0,q===3?1:0);
      stepPixel.value.set(1/w,1/h);
      const samples=q===3?4:0;
      if(main.samples!==samples){main.dispose();main.samples=samples}
      main.setSize(w,h);main.depthTexture.image.width=w;main.depthTexture.image.height=h;lights.setSize(Math.ceil(w*.25),Math.ceil(h*.25));spread.setSize(Math.ceil(w*.125),Math.ceil(h*.125));
      renderer.setRenderTarget(main);renderer.render(scene,eye);
      const uni=blur.material.uniforms;
      uni.image.value=main.texture;uni.limit.value=.41;uni.stepSize.value.set(2.72/w,2.72/h);
      draw(lights,blur);
      uni.image.value=lights.texture;uni.limit.value=-.19;uni.stepSize.value.set(10.62/w,10.62/h);
      draw(spread,blur);draw(null,finish);
    },
    dispose(){for(const x of [main,lights,spread,plane,finish.material,blur.material])x.dispose()}
  };
}

const ease=v=>{v=sat(v);return v*v*(3-2*v)};
export function concert(canvas){
  const renderer=new T.WebGLRenderer({canvas,alpha:false,antialias:false,powerPreference:'high-performance',stencil:false});
  const scene=new T.Scene(),stage=new Studio(),camera=new T.PerspectiveCamera(39,1,.044,80);
  renderer.setClearColor(0x0b121e);
  stage.nocturne=true;
  const artist=guitarist(stage,scene),frameShot=showCamera(camera);
  const reflect=new T.WebGLRenderTarget(4,4),refcam=camera.clone();
  const u={mirror:{value:reflect.texture}};
  for(const k of ['t','beat','kick','heat','flash','boost','detail','intimacy'])u[k]={value:0};
  const fx=optics(renderer,u),arena=buildHangar(scene,stage,u);
  let pose=null,poseTime=0;
  function fit(action){pose=action;poseTime=performance.now()/1000}
  let width=0,height=0,disposed=false,cached=null,track=[],steady=false,frame=0,lastShot='',previousTime=0;
  const dir=V(),target=V(),warm=new T.Color(0xd67e42),cool=new T.Color(0x668eb2);
  function render(ms,time,map,index,phase,beat,env,boost,quality,reduced,force,cinema=false){
    if(disposed||renderer.getContext().isContextLost())return;
    const w=canvas.width,h=canvas.height;
    const resized=width!==w||height!==h;
    if(resized){
      width=w;height=h;
      renderer.setSize(w,h,false);
      reflect.setSize(Math.ceil(w*.325),Math.ceil(h*.325));
    }
    const menu=!map,t=reduced?0:menu?ms/1000:time;
    const q=reduced?Math.min(1,quality):quality;
    const b=reduced?0:menu?t*.61:index+phase;
    if(map!==cached){cached=map;track=arrangeGuitar(map);frame=0}
    const motion=stroke(track,t);
    if(menu){motion.fret=7+.22*sin(t*.71);motion.string=2.3;motion.sweep=.0034*sin(t*2.35)}
    let fitting=null;
    if(pose){
      const p=sat((ms*.001-poseTime)/2.75);
      fitting={step:pose==='step'?sin(pi*p)**2:0,
        turn:pose==='turn'?pi*2*ease(p):0,lift:pose==='arms'?ease(p*2.72)*ease((1-p)*2.65):0};
    }
    const power=menu?.134:reduced?.26:sat(.78*intensity(map,t)+.22*intensity(map,t+.085)+.07*boost);
    const flash=motion.impact,glow=reduced?0:Math.min(1,flash*.65+beat*.13+power*.22);
    // Движение корпуса тяжелее реакции света и медиатора. Симметричное
    // окно убирает рывки на отдельных пиках и не накапливает задержку.
    const bodyPower=menu||reduced?power:sat(.36*power+
      .22*(intensity(map,t-.058)+intensity(map,t+.058))+
      .10*(intensity(map,t-.129)+intensity(map,t+.129)));
    const state={t,b,map,motion,power,bodyPower,beat,flash,menu,reduced,cinema};
    u.t.value=t;u.heat.value=power;u.kick.value=glow;u.flash.value=flash*.42;
    u.detail.value=q;u.boost.value=boost;u.beat.value=menu?0:beat;
    u.intimacy.value=.14;
    stage.tones.left.value.copy(cool);stage.tones.right.value.copy(warm);
    stage.tones.pulse.value=glow;
    const actor=artist.play(t,b,state,fitting);
    const lensFX=frameShot(state,actor,w/h,{cinema,menu,fit:fitting,steady,reduced});
    // На движущихся планах отражение обновляется чаще. Тень рендерится
    // отдельно с того же скелета и через ту же матрицу костей.
    const delta=t-previousTime;
    const sample=q>1&&(resized||delta<0||delta>.18||lastShot!==lensFX.shot||lensFX.transit>0||frame%(menu?5:q===3?2:3)===0);
    if(sample){
      refcam.copy(camera);camera.getWorldDirection(dir);
      target.copy(camera.position).add(dir);target.y*=-1;
      refcam.position.y*=-1;refcam.up.set(0,1,0);refcam.lookAt(target);
    }
    arena.update(renderer,artist,q,sample?refcam:null,reflect);
    if(q>1)fx.apply(scene,camera,w,h,q,lensFX);
    else renderer.render(scene,camera);
    frame++;previousTime=t;lastShot=lensFX.shot;
    return {lensFX,power,flash,clip:lensFX.index,style:'guitar',fret:motion.fret,
      arm:motion.sweep,force:motion.impact,gripError:actor?.miss,light:actor?.light.toArray(),loaded:!!actor};
  }
  function dispose(){
    if(disposed)return;
    disposed=true;artist.dispose();arena.dispose();stage.material.dispose();
    reflect.dispose();fx.dispose();renderer.dispose();cached=null;track=[];
  }
  return {render,fit,dispose,ready:artist.ready,get loaded(){return artist.loaded},
    setSteady(value){steady=!!value;lastShot=''}};
}
