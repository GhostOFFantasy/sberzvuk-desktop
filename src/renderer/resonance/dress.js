import {T,V} from './atelier.js';

export const looks=['Sugar 15','Чёрное золото','Серебряная пыль','Золотая пыль'];
export function chosen(){
  try{
    const id=Number(localStorage.getItem('nova.outfit'));
    return Number.isInteger(id)&&id>=0&&id<looks.length?id:0;
  }catch{return 0}
}
export function choose(value){
  const id=Number(value);
  if(!Number.isInteger(id)||id<0||id>=looks.length)return;
  try{localStorage.setItem('nova.outfit',String(id))}catch{}
  globalThis.dispatchEvent(new CustomEvent('nova-look',{detail:id}));
}

// Одна ячейка содержит одну блёстку. Положение, размер и наклон грани
// закреплены на развёртке. Свет движется относительно ткани, без смены
// случайного рисунка между кадрами и без дополнительного прохода сцены.
const flakes=`
  uniform float sugarGold,sugarSparkle,sugarTime;
  vec3 sugarSeed(vec2 cell){
    vec3 h=fract(vec3(cell.xyx)*vec3(.1031,.1030,.0973));
    h+=dot(h,h.yzx+33.33);
    return fract((h.xxy+h.yzz)*h.zyx);
  }
  float sugarFlakes(vec2 st,vec3 ray,float density){
    vec2 uv=st*density;
    vec3 seed=sugarSeed(floor(uv));
    float radius=.115+.112*seed.z;
    vec2 delta=fract(uv)-.5-.57*(seed.xy-.5);
    // Не даём точкам мерцать при уменьшении портрета и на изгибах.
    float width=max(.012,max(length(dFdx(uv)),length(dFdy(uv))));
    float disc=1.-smoothstep(max(.0,radius-.46*width),radius+.46*width,length(delta));
    float area=radius*radius;
    disc*=area/(area+.11*width*width)*(1.-smoothstep(.78,1.75,width));
    float sweep=dot(ray,vec3(seed.xy*2.-1.,.5))*.71+sugarTime*(.10+.08*seed.y);
    float d=fract(seed.z+sweep)-.5;
    return disc*(.088+2.14*exp2(-72.*d*d));
  }
`;

export function dress(_model,bones){
  const gold={value:0},sparkle={value:0},clock={value:0};
  function select(id){
    gold.value=+(id===1||id===3);
    sparkle.value=+(id===2||id===3);
  }
  select(chosen());
  const change=e=>select(e.detail);
  globalThis.addEventListener?.('nova-look',change);
  // Сохраняем метку оригинального костюма на манжете.
  if(typeof document!=='undefined'&&typeof Image!=='undefined'){
    const stamp=new T.TextureLoader().load(new URL('../assets/sugar/Sugar-Stamp.svg',import.meta.url).href);
    const pin=new T.Mesh(new T.PlaneGeometry(.044,.044),new T.MeshBasicMaterial({map:stamp,transparent:true,side:T.DoubleSide,depthWrite:false,color:0xffcb82}));
    const hand=bones.Hand_L,h=hand.getWorldPosition(V()),el=bones.LowerArm_L?.getWorldPosition(V());
    if(el)h.lerp(el,.17);
    h.z+=.034;pin.position.copy(hand.worldToLocal(h));pin.quaternion.copy(hand.getWorldQuaternion(new T.Quaternion()).invert());hand.add(pin);
  }
  function shader(program,tail=false){
    Object.assign(program.uniforms,{sugarGold:gold,sugarSparkle:sparkle,sugarTime:clock});
    // В исходной карте цвет уже линеен. Снимаем маску до коррекции
    // светлого сатина. Карты нормалей, шероховатости и металла не меняем.
    program.fragmentShader=flakes+program.fragmentShader
      .replace('#include <map_fragment>',`
        #include <map_fragment>
        float satin=smoothstep(.03,.134,diffuseColor.g);
        if(sugarGold>.5){
          vec3 ink=vec3(.808,.486,.047)*(.53+21.*min(.023,diffuseColor.g));
          vec3 cloth=vec3(.012,.013,.016)*(.88+.43*diffuseColor.g);
          diffuseColor.rgb=mix(ink,cloth,satin);
        }${tail?'':`else{
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.318,.299,.311),.84*satin);
        }`}
      `)
      .replace('#include <emissivemap_fragment>',`
        #include <emissivemap_fragment>
        if(sugarGold>.5)totalEmissiveRadiance*=.05;
      `)
      .replace('#include <opaque_fragment>',`
        if(sugarGold>.5){
          // Палитра от тёплых полутонов до светлого золота в бликах.
          float gilding=smoothstep(.345,.73,outgoingLight.g);
          outgoingLight+=vec3(.085,.137,.16)*gilding*(1.-satin);
        }
        #ifdef USE_MAP
          if(sugarSparkle>.5){
            vec3 ray=inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
            vec2 grain=mat2(.6,.8,-.8,.6)*vMapUv;
            float sparkle=sugarFlakes(grain,ray,329.);
            sparkle+=.86*sugarFlakes(vMapUv,ray,524.);
            float mask=smoothstep(.90,.998,mix(satin,1.-satin,sugarGold));
            vec3 hue=mix(vec3(.96,.962,1.),vec3(1.,.92,.642),sugarGold);
            float illumination=clamp(dot(outgoingLight,vec3(.3,.55,.15))*2.6,.0,1.);
            outgoingLight+=mask*hue*sparkle*mix(.37,1.08,illumination);
          }
        #endif
        #include <opaque_fragment>
      `);
  }
  return {shader,frame(t,_pose,_reset,reduced=false){clock.value=reduced?0:t},
    dispose(){globalThis.removeEventListener?.('nova-look',change)}};
}

