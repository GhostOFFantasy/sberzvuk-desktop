// node scripts/test-choreography.mjs — позы не зависят от частоты отрисовки.
import {choreography} from '../src/renderer/resonance/choreography.js';
import assert from 'node:assert/strict';
const roles=['intro','verse','peak','break','soft','verse','peak','break','verse','outro'];
let checked=0,turns=0;const moves=new Set();
for(const bpm of [58,72,92,104,120,146,160,198])for(const bar of [3,4]){
  const span=bar*120/bpm;
  const sections=roles.map((role,i)=>({role,start:i*span,end:(i+1)*span,level:role==='peak'?.96:.56}));
  const beats=Array.from({length:2*bar*sections.length+1},(_,i)=>i*60/bpm);
  const voice=sections.flatMap(({start,role})=>['intro','break','outro'].includes(role)?[]:
    [{t:start+.02*span,hold:.34*span},{t:start+.48*span,hold:.41*span}]);
  const stage=choreography({beats,sections,bar,bpm,parts:[[],[],[],voice]});
  assert.equal(stage.plan[1].kind,'verse');assert.equal(stage.plan[2].kind,'chorus');
  assert.equal(stage.plan[3].kind,'instrumental');
  assert.notEqual(stage.plan[2].dance.id,stage.plan[6].dance.id);
  let before;
  for(let i=-180;i<sections.length*span*120;i++){
    const t=i/120,b=t*4/span*2;
    const s=stage.sample(t,b,[.35,.41,.38,.6]);
    for(const a of [s.hip,s.hand,s.chest,s.base,s.waist,s.gaze])assert(a.every(Number.isFinite));
    assert(s.foot.some(f=>f.lift<1e-8), 'нужна опора хотя бы на одну стопу');
    if(s.spin>0&&s.spin<1){
      assert(s.foot[0].lift<1e-8);
      if(!before?.spin)turns++;
    }
    for(const j of [0,1])if(before){
      const a=s.foot[j],v=before.foot[j];
      if(a.lift<1e-8&&v.lift<1e-8)assert(Math.hypot(a.x-v.x,a.z-v.z)<.0001);
    }
    if(before){
      assert(Math.abs(before.mic-s.mic)<.04,'микрофон');
      assert(Math.max(...s.hand.map((x,j)=>Math.abs(x-before.hand[j])))<.052,'кисть');
    }
    if(i%180===0)assert.deepEqual(s,stage.sample(t,b,[.35,.41,.38,.6]));
    moves.add(s.routine);before=s;checked++;
  }
}
for(const map of [null,{beats:[0],bar:4,sections:[]},{bpm:120,sections:[{start:0,end:5,role:'verse'}]}]){
 const pass=choreography(map);
 for(let i=-12;i<=44;i++){
   const s=pass.sample(i/2,i,[0,0,0,0]);
   assert(s.hand.every(Number.isFinite)&&s.hip.every(Number.isFinite));moves.add(s.routine);
 }
}
assert(turns>0);
console.log('Проверено поз',checked,'поворотов',turns,'связок',moves.size);

// Одинаковый бас и меняющийся вокал. Негромкий первый проход и подводка
// должны отличаться от более громкого припева при том же ритме.
const levels=[.46,.726,.716,.913,.741,.664,.69,.21];
const roles2=['intro','peak','build','peak','peak','verse','verse','outro'];
const sections2=levels.map((level,i)=>({start:5*i,end:5*i+5,level,ref:i>=2?1:-1,role:roles2[i]}));
const vocals=sections2.slice(0,5).flatMap(({start})=>[.1,1.3,2,3.56].map((x,i)=>({t:start+x,hold:i%2?.2:.7})));
const report=choreography({bpm:96,bar:4,parts:[[],[],[],vocals],sections:sections2});
assert.deepEqual(report.plan.map(s=>s.kind),['verse','verse','build','chorus','chorus','instrumental','instrumental','outro']);
assert.notEqual(report.plan[3].dance.id,report.plan[4].dance.id);
assert(report.plan[5].spin);
console.log('Проверка повторяющегося аккомпанемента пройдена');
