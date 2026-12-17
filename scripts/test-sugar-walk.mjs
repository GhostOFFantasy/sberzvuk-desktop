// node scripts/test-sugar-walk.mjs
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {T,V} from '../src/renderer/resonance/atelier.js';
import {blocking,stepFoot,playToLens} from '../src/renderer/resonance/blocking.js';
import {glove} from '../src/renderer/resonance/gloves.js';

for(const side of [-1,1])for(const bpm of [73,96,146,176]){
  const cue={side,id:'wave',seconds:480/bpm};
  let previous,peak=0,apex=0,retreat=0;
  const ankle=(path,sign)=>{
    const f={};
    stepFoot(f,path,sign,.069*sign,.082*(path.lead===sign?1:-1),.079*sign);
    const pos=V(f.x,f.lift,f.z).applyAxisAngle(V(0,1,0),path.yaw).add(V(path.x,0,path.z));
    assert([f.tilt,f.yaw,f.toe,...pos].every(Number.isFinite));
    return pos;
  };
  for(let n=0;n<=1920;n++){
    const path=blocking({cue,p:n/240},1);
    const feet=[ankle(path,-1),ankle(path,1)];
    const s={hip:[0,0,0],base:[0,0,0],chest:[0,0,0],waist:[0,0,0],hand:[0,0,0],gaze:[0,0,0],touch:0};
    playToLens(s,path);
    if(path.walk>.99){
      assert(s.hip[0]*s.base[2]>=0&&s.chest[2]*s.base[2]<=0);
      assert(s.base[1]*s.chest[1]<=0);
      assert(s.hip[1]>-.03);
    }
    assert(feet.some(f=>f.y<1e-10));
    for(const [i,foot] of feet.entries()){
      if(path.back)retreat=Math.max(retreat,foot.y);
      else apex=Math.max(apex,foot.y);
      if(!previous)continue;
      const d=foot.distanceTo(previous[i]);
      if(foot.y<1e-10&&previous[i].y<1e-10)assert(d<1e-5,'Проскальзывание стопы');
      peak=Math.max(peak,d*1920/cue.seconds);
    }
    previous=feet;
  }
  assert(retreat<apex&&apex<.041&&retreat>.015);
  assert(peak<3.1,'Слишком резкий шаг при '+bpm);
}

// Проверяем повороты фаланг относительно фактических осей модели.
const data=readFileSync(new URL('../src/renderer/resonance/sugar.glb',import.meta.url));
const {nodes}=JSON.parse(data.toString('utf8',20,20+data.readUInt32LE(12)));
for(const side of ['L','R']){
  const bones={};
  for(const node of nodes){
    if(!/^bip_(Hand|Index|Middle|Ring|Pinky|Thumb)_/.test(node.name))continue;
    const bone=new T.Bone();
    bone.quaternion.fromArray(node.rotation||[0,0,0,1]);
    bones[node.name.replace(/^bip_/,'').replace(/_\d+$/,'')]=bone;
  }
  const hand=bones['Hand_'+side],root=new T.Bone();
  root.add(hand);root.updateMatrixWorld(true);
  const control=glove(bones,side);
  const joint=(name,j)=>bones[name+'_'+j+'_'+side];
  function shape(curl,touch,up=0){
    const s={b:1,curl,touch,reach:0,gesture:{curl,support:touch,open:0,brush:0,lift:0},path:{up}};
    control(0,s,()=>{},V(),V(),null,null,null);
    return ['Index','Middle','Ring','Pinky','Thumb'].map(name=>
      [0,1,2].map(j=>{
        const q=joint(name,j).quaternion;
        assert(Math.abs(q.lengthSq()-1)<1e-6);
        return new T.Euler().setFromQuaternion(q,'YXZ').z*(side==='L'?1:-1);
      }));
  }
  const flat=shape(.29,1),loose=shape(.39,0);
  assert(flat[0][1]<.2&&loose[0][1]>flat[0][1]&&loose[3][0]>loose[0][0]);
  assert(flat[4][1]<loose[4][1]);
  if(side==='L'){
    const grip=shape(1.28,0,1);
    assert(grip.slice(0,4).every(row=>row[1]>1.15));
    assert(grip[4][2]>loose[4][2]);
  }
}
console.log('Проверено 8 проходок и 30 суставов пальцев');
