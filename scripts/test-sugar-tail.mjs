// node scripts/test-sugar-tail.mjs
import assert from 'node:assert/strict';
import {T,V} from '../src/renderer/resonance/atelier.js';
import {tailRig} from '../src/renderer/resonance/tail.js';

const span=[.0551,.13236,.13054,.15146,.08166,.049];
function fixture(){
  const nodes={}, stage=new T.Group();
  function add(name,parent,x,y,z){
    const bone=new T.Bone();
    parent.add(bone);bone.position.set(x,y,z);
    return nodes[name]=bone;
  }
  const pelvis=add('Pelvis',stage,0,.81,0);
  for(const [side,x] of [['L',.081],['R',-.081]]){
    const hip=add('Hip_'+side,pelvis,x,-.054,0);
    add('Knee_'+side,hip,0,-.34,.04);
  }
  const root=add('Tail_0',pelvis,0,.032,-.088);
  root.rotation.x=-Math.PI/2;
  for(let i=1;i<6;i++)add('Tail_'+i,nodes['Tail_'+(i-1)],0,span[i-1],0);
  stage.updateMatrixWorld(true);
  const orient=(b,q)=>{
    b.parent.getWorldQuaternion(b.quaternion).invert().multiply(q);
    b.updateMatrixWorld();
  };
  const solve=tailRig(nodes,orient);
  const translation={start:V(),offset:V()};
  return (t,reset=false,reduced=false)=>{
    const x=.11*Math.sin(2*t),y=.04*Math.cos(3*t);
    const yaw=2.84*Math.sin(t*1.76),turn=.5-.5*Math.cos(t*2.7);
    const s={drive:.73,turn,base:[.08,.22*Math.sin(3*t),0]};
    pelvis.position.set(x,.81+y,0);
    pelvis.rotation.set(...s.base,'YXZ');
    stage.updateMatrixWorld(true);
    translation.offset.set(.12*Math.sin(2*t),0,.41*Math.cos(t));
    solve(t,t*3.86,s,yaw,translation,reset,reduced);
    let point=root.getWorldPosition(V()),last;
    for(let i=0;i<6;i++){
      const bone=nodes['Tail_'+i],end=bone.localToWorld(V(0,span[i],0));
      assert.ok(Math.abs(end.distanceTo(point)-span[i])<1e-6);
      if(i<5)assert.ok(end.distanceTo(nodes['Tail_'+(i+1)].getWorldPosition(V()))<1e-6);
      const dir=end.clone().sub(point);
      if(last)assert.ok(last.angleTo(dir)<.93);
      last=dir;point=end;
    }
    return point;
  };
}

function sample(fps){
  const step=fixture(),positions=[];
  for(let i=0;i<=fps*8;i++){
    const t=i/fps,tip=step(t);
    if(i%(fps/6)===0)positions.push(tip);
    if(i%fps===0)assert.ok(step(t).distanceTo(tip)<1e-8,'На паузе хвост сдвинулся');
  }
  const fresh=t=>fixture()(t);
  assert.ok(step(1.09).distanceTo(fresh(1.09))<1e-8);
  assert.ok(step(3.51).distanceTo(fresh(3.51))<1e-8);
  assert.ok(step(3.56,true).distanceTo(fresh(3.56))<1e-8);
  assert.ok(step(3.58,false,true).distanceTo(fixture()(3.58,false,true))<1e-8);
  return positions;
}
const ref=sample(144);
for(const hz of [30,60,120]){
  const error=Math.max(...sample(hz).map((p,i)=>p.distanceTo(ref[i])));
  console.log(hz,'Гц, максимальное отклонение кончика от 144 Гц, мм',Math.round(error*10000)/10);
  assert.ok(error<.015);
}
