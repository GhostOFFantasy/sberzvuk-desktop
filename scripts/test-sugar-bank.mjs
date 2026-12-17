// Проверка библиотеки и монтажа без GPU. Запуск node scripts/test-sugar-bank.mjs.
import assert from 'node:assert/strict';
import {bank} from '../src/renderer/resonance/bank.js';
import {choreography} from '../src/renderer/resonance/choreography.js';
import {perform} from '../src/renderer/resonance/performance.js';
import {lens} from '../src/renderer/resonance/camera.js';

assert.equal(bank.length,60);
for(let group=0;group<3;group++)assert.equal(bank.filter(a=>a[2]===group).length,20);
assert.equal(new Set(bank.map(a=>a[4])).size,60);
for(const row of bank)assert.equal(Buffer.from(row[4],'base64').length,121*25*2);
const count=[0,0,0],shots=new Set(),variants=new Set();
let tested=0;
for(const bpm of [58,72,96,124,145,183]){
  const beats=Array.from({length:161},(_,i)=>60*i/bpm);
  const duration=beats.at(-1),light=new Uint8Array(4*Math.ceil(duration*50));
  const map={beats,bpm,bar:4,offset:0,duration,light,events:[],parts:[[],[],[],[]],sections:[]};
  for(let i=0;i<20;i++){
    const style=i%3,active=style===1;
    const start=beats[i*8],end=beats[i*8+8];
    map.sections.push({start,end,role:active?'peak':'verse',lead:style===0?4:1,level:active?.92:.56});
    for(let j=Math.ceil(start*50);j<end*50;j++){
      light.set(style===2?[230,132,22,10]:active?[64,39,j%5?10:239,87]:[8,66,2,70],4*j);
    }
    if(i%4)map.parts[3].push({t:start+.03,hold:1.75});
  }
  const stage=choreography(map),other=choreography(map);
  assert.deepEqual(stage.tape,other.tape);
  for(const section of stage.tape){count[section.group]++;variants.add(section.id)}
  for(let k=-48;k<159*48;k++){
    const t=k/48*60/bpm;
    const s=stage.sample(t,k/48,[.33,.75,.49,.35]);
    perform(s,1);
    const cam=lens(s,t,[.45,1.14,2.1,1,.25,.3,37],.25,true,false,1,.42,false);
    shots.add(cam.shot);
    assert([s.hip,s.chest,s.waist,s.hand,s.gaze,...s.foot.map(Object.values),Object.values(cam)].flat().every(Number.isFinite));
    assert(cam.fov>20&&cam.fov<55&&cam.portion===.5&&Math.hypot(cam.x,cam.z)>.8);
    assert(s.foot.some(f=>f.lift<1e-8));
    if(k%48===0){
      const repeat=other.sample(t,k/48,[.33,.75,.49,.35]);perform(repeat,1);
      assert.deepEqual(s,repeat);
    }
    tested++;
  }
}
assert(count.every(n=>n>6));assert(variants.size>24);assert(shots.size>7);
console.log({tested,count,clips:variants.size,shots:shots.size});
