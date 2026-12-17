import {T,V,sat} from './atelier.js';
import {vertexShader,fragmentShader} from './agata-material.js';
import {colors,chosen} from './agata-look.js';

const size=.0015, URL65=new URL('../assets/agata065/agata.bin',import.meta.url);
function reader(buffer){
  let offset=0;
  function get(Type,count){
    const value=new Type(buffer,offset,count);
    offset+=value.byteLength;return value;
  }
  function align(){offset=(offset+3)&~3}
  function blob(){const bytes=get(Uint8Array,get(Uint32Array,1)[0]);align();return bytes}
  const text=new TextDecoder();
  if(text.decode(get(Uint8Array,4))!=='AG65')throw Error('Файл Агаты повреждён');
  const spec=JSON.parse(text.decode(blob()));
  if(Object.keys(spec).length!==59)throw Error('Скелет Агаты несовместим с этой версией');
  function geometry(part){
    const [n,count]=get(Uint32Array,2),g=new T.BufferGeometry();
    function attr(name,type,k,normal=false){
      g.setAttribute(name,new T.BufferAttribute(get(type,k*n),k,normal));
    }
    attr('position',Int16Array,3);attr('normal',Int16Array,3,true);
    attr('jointIDs',Uint8Array,4);attr('weights',Uint8Array,4,true);
    if(part)attr('alloy',Uint8Array,1);
    else{
      attr('uv',Uint16Array,2,true);
      const layers=new T.InterleavedBuffer(get(Uint8Array,8*n),8);
      g.setAttribute('region',new T.InterleavedBufferAttribute(layers,4,0,true));
      g.setAttribute('detail5',new T.InterleavedBufferAttribute(layers,4,4,true));
      attr('comb',Int16Array,1);attr('fibers',Int8Array,4,true);
    }
    align();
    g.setIndex(new T.BufferAttribute(get(n>65535?Uint32Array:Uint16Array,count),1));
    align();g.boundingSphere=new T.Sphere(V(0,.8,0),1.6);
    return g;
  }
  const geo=[geometry(false),geometry(false),geometry(true)],png=[blob(),blob()];
  if(offset!==buffer.byteLength)throw Error('Неверная длина файла Агаты');
  return {spec,geo,png};
}
function rig(spec,root){
  const bones={},rows=[];
  for(const [name,[parent,x,y,z]] of Object.entries(spec)){
    const b=new T.Bone();b.name=name;
    const base=parent?bones[parent]:root;
    base.add(b);
    b.position.set(x,y,z).multiplyScalar(size).applyMatrix4(base.matrixWorld.clone().invert());
    if(name.startsWith('Hand_')){
      const s=name.endsWith('_L')?1:-1;
      const X=V(0,0,-s),Y=V(.44*s,-.898,0).normalize();
      b.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(X,Y,V().crossVectors(X,Y)));
    }
    b.updateMatrixWorld(true);
    rows.push({bone:b,inverse:b.matrixWorld.clone().invert()});
    bones[name]=b;
  }
  return rows;
}
function skin(model,rows,palette){
  const matrix=new T.Matrix4(),q=new T.Quaternion(),t=V();
  return ()=>{
    model.updateWorldMatrix(true,true);
    for(let i=0;i<rows.length;i++){
      const {bone,inverse}=rows[i],j=i*8;
      matrix.multiplyMatrices(bone.matrixWorld,inverse);
      q.setFromRotationMatrix(matrix);
      t.setFromMatrixPosition(matrix).multiplyScalar(.5);
      q.toArray(palette,j);
      palette[j+4]=t.x*q.w+t.y*q.z-t.z*q.y;
      palette[j+5]=t.y*q.w+t.z*q.x-t.x*q.z;
      palette[j+6]=t.z*q.w+t.x*q.y-t.y*q.x;
      palette[j+7]=-t.x*q.x-t.y*q.y-t.z*q.z;
    }
  };
}
async function texture(bytes){
  const img=await createImageBitmap(new Blob([bytes],{type:'image/png'}),
    {imageOrientation:'flipY',premultiplyAlpha:'none',colorSpaceConversion:'none'});
  const map=new T.Texture(img);map.flipY=false;map.needsUpdate=true;
  return map;
}
export async function performer(signal,studio){
  const res=await fetch(URL65,{signal});
  if(!res.ok)throw Error('Агата 06.5 · '+res.status);
  const {spec,geo,png}=reader(await res.arrayBuffer());
  signal.throwIfAborted();
  const maps=await Promise.allSettled(png.map(texture));
  const root=new T.Group();
  let apply;
  function release(){
    globalThis.removeEventListener('agata-light',change);
    for(const v of maps)if(v.status==='fulfilled'){v.value.dispose();v.value.image.close()}
    for(const g of geo)g.dispose();
    root.traverse(o=>o.material?.dispose());
  }
  try{
    const bad=maps.find(m=>m.status==='rejected');if(bad)throw bad.reason;
    signal.throwIfAborted();
    const rows=rig(spec,root),palette=new Float32Array(rows.length*8);
    const update=skin(root,rows,palette);
    let bind={palette,inlayMap:maps[0].value,tracing7:maps[1].value,
      openEye:new T.Vector2(1,1),ears:new T.Vector2(),expression:new T.Vector4(9,-.15,0,1),
      key:V(1.04,.94,.87),fill:V(.69,.82,1),rim:V(1,.72,.44),amber:V(...colors[0]),
      original:0,time:0,beat:0,motion:0,power:1,show:.6,listening:1,gain:1,revision:1};
    const U=Object.fromEntries(Object.entries(bind).map(([k,value])=>[k,{value}]));
    const defines=[{ORIGINAL_SHAPE:1,BODY6:1},{ORIGINAL_SHAPE:1,PLAIT:1},{PART:1}];
    for(let i=0;i<3;i++){
      const obj=new T.Mesh(geo[i],new T.ShaderMaterial({uniforms:U,vertexShader,fragmentShader,defines:defines[i]}));
      obj.name=['Агата · Корпус','Агата · Коса','Агата · Шарниры'][i];
      obj.frustumCulled=false;root.add(obj);
    }
    const braids=rows.filter(r=>r.bone.name.startsWith('Braid')).map(r=>r.bone);
    const top=root.getObjectByName('Spine_1'),head=root.getObjectByName('Head');
    const qa=new T.Quaternion(),qb=new T.Quaternion();
    const target=V(),l=V(.69,.82,1),r=V(1,.72,.44);
    let last=-1,lag=0,turn=0,beat=0;
    function frame(t,s,reset,dim){
      const dt=t-last;last=t;
      const a=reset||dt<0||dt>.2||dim?1:1-Math.exp(-dt*8);
      const u=dim?0:t;
      const vocal=sat(s.mouth||0),swell=sat(s.down||0);
      const peak=dim?0:sat(.51*studio.tones.pulse.value+.38*swell+.34*vocal);
      beat+=(peak-beat)*(peak>beat?Math.min(1,2.1*a):a);
      const flash=at=>Math.max(0,1-Math.abs(u%6.731-at)/.133)**2;
      const blink=1-.96*Math.max(flash(2.31),flash(5.77));
      bind.openEye.set(blink*(1+vocal*.21),blink*(1+vocal*.2));
      bind.expression.set(9-1.6*vocal,-.15+1.35*vocal,.51*beat,1);
      U.time.value=u;U.beat.value=beat;U.motion.value=dim?0:1;U.listening.value=dim?0:1;
      U.power.value=.92+beat*.31;
      if(s.stageColor){
        bind.amber.copy(s.stageColor);
        U.power.value=.76+.54*s.heat+.21*beat;
        bind.openEye.multiplyScalar(.95+.22*s.heat);
        bind.expression.set(9-.95*s.heat,-.2+.49*s.heat,.33*beat,1);
      }
      const flick=.078*beat+.034*Math.sin(2.11*u);
      bind.ears.set(flick-.18*flash(4.09),.82*flick-.18*flash(4.22));
      lag+=(-s.gaze[2]-.26*s.chest[2]+s.hip[0]*2.2-lag)*a;
      turn+=(s.gaze[1]-s.chest[1]-turn)*a;
      // Коса сохраняет точку крепления на голове и постепенно возвращается к оси спины.
      head.getWorldQuaternion(qa);top.getWorldQuaternion(qb);
      qa.invert().multiply(qb);
      for(let i=0;i<braids.length;i++){
        const w=i/7,phase=u*2.97-w*2.5;
        const bend=i===0?.146+.125*Math.max(0,s.chest[0]):-.004+.016*Math.cos(phase);
        const sweep=(i===0?lag*.54:.026*lag)+.019*turn+(.014+.014*w)*Math.sin(phase);
        braids[i].rotation.set(bend,i===0?-.04*turn:-.009*turn,sweep);
        if(!i)braids[i].quaternion.premultiply(qa);
      }
      update();
    }
    function light(heat){
      const k=.27+.15*sat(heat);
      const shade=(out,base,color)=>out.copy(base).lerp(target.set(Math.sqrt(color.r),Math.sqrt(color.g),Math.sqrt(color.b)),k);
      shade(bind.fill,l,studio.tones.left.value);shade(bind.rim,r,studio.tones.right.value);
      U.gain.value=1.07+.083*sat(heat);
      if(studio.nocturne){
        bind.key.set(.84,.80,.75);bind.fill.set(.45,.63,.89);
        bind.rim.set(1.09,.58+.095*heat,.305);
        U.gain.value=.98+.087*heat;
      }
    }
    apply=({index,glow})=>{
      bind.amber.fromArray(colors[index]||colors[0]);U.revision.value=glow?1:0;
    };
    apply(chosen());globalThis.addEventListener('agata-light',change);
    return {root,frame,light,release};
  }catch(err){release();throw err}
  function change(e){apply(e.detail)}
}
