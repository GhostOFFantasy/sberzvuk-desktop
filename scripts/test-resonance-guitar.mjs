import {T,V,Studio} from '../src/renderer/resonance/atelier.js';
import {bindPlayer} from '../src/renderer/resonance/guitarist.js';
import {arrangeGuitar,intensity,stroke} from '../src/renderer/resonance/guitar-score.js';
import {silhouette} from '../src/renderer/resonance/stage-lod.js';
import {showCamera} from '../src/renderer/resonance/show-camera.js';
import assert from 'node:assert/strict';
import {electric,bridge,nut,height,fretX,stringY} from '../src/renderer/resonance/electric.js';
import fs from 'node:fs';
const buf=fs.readFileSync(new URL('../src/renderer/assets/agata065/agata.bin',import.meta.url));
const spec=JSON.parse(buf.subarray(8,8+buf.readUInt32LE(4)));
const root=new T.Group(),model=new T.Group(),instrument=electric(new Studio(),root);
root.add(model);
const bones={};
for(const [name,[parent,x,y,z]] of Object.entries(spec)){
  const bone=new T.Bone(),base=parent?bones[parent]:model;
  bones[name]=bone;bone.name=name;base.add(bone);
  bone.position.set(x,y,z).multiplyScalar(.0015).applyMatrix4(base.matrixWorld.clone().invert());
  if(name.startsWith('Hand_')){
    const s=name.endsWith('_L')?1:-1;
    const X=V(0,0,-s),Y=V(.44*s,-.898,0).normalize();
    bone.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(X,Y,V().crossVectors(X,Y)));
  }
  bone.updateMatrixWorld(true);
}
// Проверяем родной скелет 06.5 и геометрию в метрах без запуска WebGL.
assert.equal(Object.keys(bones).length,59);
assert.equal(instrument.root.children.length,1);
const geo=instrument.root.children[0].geometry;
for(const attr of Object.values(geo.attributes))assert(attr.array.every(Number.isFinite));
const lite=silhouette(geo);
assert(lite.index.count<geo.index.count*.5);
assert.equal(lite.getAttribute('position'),geo.getAttribute('position'));
assert(lite.index.array.every(v=>Number.isInteger(v)&&v>=0&&v<geo.getAttribute('position').count));
lite.dispose();
assert.equal(fretX(0),nut);
assert(Math.abs(fretX(12)-bridge-(nut-bridge)/2)<1e-8);
for(let f=1;f<=24;f++){
  assert(fretX(f-1)>fretX(f));
  for(let n=1;n<6;n++)assert(stringY(n,fretX(f))<stringY(n-1,fretX(f)));
}
const pose=bindPlayer(root,model,instrument.root);
const check=v=>assert(v.toArray().every(Number.isFinite));
let miss=0,poses=0;
function sample(t,b,power,motion){
  const marks=pose(t,b,{power,motion}).marks;
  for(const p of [marks.pick,marks.wrist,marks.right,marks.left])check(p);
  miss=Math.max(miss,marks.miss);poses++;
  return marks;
}
for(let i=0;i<1750;i++){
  const t=i*.0175,b=t*2,power=.5+.5*Math.sin(t*.89);
  const impact=Math.exp(-(b%1)*9),sweep=Math.sin(b*Math.PI)*(.039+.04*power);
  const motion={impact,sweep,tilt:Math.cos(b*Math.PI),ring:0,shift:i%4,hold:.2,fret:2+(i*3%18),string:i%6,ordinal:i};
  sample(t,b,power,motion);
}
const notes=Array.from({length:160},(_,i)=>({t:.4+i*.25,role:4,hold:i%11===5?.447:0,strength:.8}));
const map={bpm:120,bar:4,offset:0,duration:44,notes:[notes[0],...notes],
  events:notes.map((n,i)=>({...n,tone:45+((i*5)%37),power:1.75})),
  beats:Array.from({length:90},(_,i)=>i*.5),
  energy:Uint8Array.from({length:2200},(_,i)=>i<350?26:244)};
const track=arrangeGuitar(map);
assert.equal(track.length,notes.length);
assert.equal(stroke([],3).sweep,0);
assert.equal(intensity(map,-1),0);
assert.equal(intensity(map,44),0);
assert(intensity(map,2)<.15&&intensity(map,16)>.9);
assert(track[34].amp>2*track[1].amp);
for(const a of track){
  const {t}=a;
  assert(a.fret>=2&&a.fret<=19&&a.string>=0&&a.string<6);
  const m=stroke(track,t);
  assert.equal(m.fret,a.fret);
  assert(Math.abs(m.sweep)<1e-8);assert(m.impact>.5);
  assert(stroke(track,t-.015).sweep*stroke(track,t+.015).sweep<0);
  const finger=sample(t,t*2,intensity(map,t),m);
  const inv=instrument.root.quaternion.clone().invert();
  for(const mark of [finger.pick,finger.left]){
    const p=mark.clone().sub(instrument.root.position).applyQuaternion(inv);
    assert(Math.abs(p.y-stringY(a.string,p.x))<=.0001);
    assert(Math.abs(p.z-height)<.0025);
  }
  for(const key of ['sweep','tilt','fret','finger','string','hold','recoil']){
    assert(Math.abs(stroke(track,t-.00001)[key]-stroke(track,t+.00001)[key])<.003,key);
  }
}
assert(miss<.001,'Запястье не дотянулось до цели '+miss);
const camera=new T.PerspectiveCamera(),compose=showCamera(camera);
const shots=new Set(),fixed=new Set();
function frame(t,flags={cinema:true}){
  const b=t*2;
  const r=compose({t,b,power:intensity(map,t),beat:0,map},null,1.6,flags);
  assert(camera.matrixWorld.elements.every(Number.isFinite));
  assert(r.focus>.5);
  return r;
}
let jump=0;
for(let i=0;i<40*120;i++){
  const t=i/120,x=frame(t);
  shots.add(x.shot);
  if(i)jump=Math.max(jump,V(...x.eye).distanceTo(V(...frame(t-1/120).eye)));
  fixed.add(JSON.stringify(frame(t,{cinema:true,steady:true}).eye));
  if(i%65===0){
    frame(23.61,{cinema:false});
    assert.deepEqual(frame(t),x);
    assert.deepEqual(frame(t,{cinema:true,reduced:true}).eye,frame(t,{cinema:true,steady:true}).eye);
  }
}
assert.equal(shots.size,9);assert.equal(fixed.size,1);
assert(jump<.09,'Скачок камеры '+jump);
instrument.dispose();
console.log({poses,miss,attacks:track.length,angles:shots.size,maxCameraStep:jump});
