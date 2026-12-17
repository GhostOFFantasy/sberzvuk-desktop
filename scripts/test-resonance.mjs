// node scripts/test-resonance.mjs [каталог моно float32le @ 16000 Гц]
// Независимые образцы атак, контролируемая смена темпа и тишина.
import {analyze,compose,difficulties} from '../src/renderer/resonance/music.js';
import {Session} from '../src/renderer/resonance/session.js';
import fs from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';

function inspect(data){
  return difficulties.map((cfg,index)=>{
    const map=compose(data,index);
    const free=Array(map.lanes).fill(-1);
    assert.deepEqual(map,compose(data,index));
    assert(map.notes.length>0);
    const s=new Session(map);
    let prev=-1;
    for(const n of map.notes){
      assert(n.lane>=0&&n.lane<cfg.lanes);
      assert(n.t+n.hold<=map.duration&&n.t>=0);
      assert(n.t-free[n.lane]>=.085);
      assert(n.t===prev||n.t-prev>=cfg.gap-1e-8);
      assert(data.events.some(e=>e.t===n.t));
      prev=n.t;free[n.lane]=n.t+n.hold;
      s.advance(n.t);
      assert(s.hit(n.lane,n.t));
      s.release(n.lane,n.t+n.hold);
    }
    s.advance(map.duration,true);
    assert.equal(s.max,map.notes.length);
    assert.equal(s.accuracy,1);
    return map.notes.length;
  });
}
assert.throws(()=>analyze(new Float32Array(40000)));
for(const [bpm,end,type] of [[120,120,0],[90,90,1],[144,144,2],[96,154,3],[120,120,4],[174,174,3]]){
const x=new Float32Array(16000*51);let t=.7,times=[],s=564;
for(let i=0;t<49;i++){
const dt=60/(i<36?bpm:end);
const f=[110,220,329.63,440][i%4];
if(!(t>=23&&t<26)){
times.push(t);
for(let k=0;k<16000*Math.min(.92,dt*.95);k++){
 s=(Math.imul(s,1664525)+1013904223)>>>0;
 const a=k/16000;
 const h=Math.sin(6.28318*f*a)*.69+Math.sin(6.28318*f*2*a)*.2;
 x[Math.round(t*16000)+k]+=(type===4?h*Math.exp(-a*3):type===1?(s/2147483648-1)*Math.exp(-a*36):type===2?Math.sin(6.28318*(92-a*155)*a)*Math.exp(-a*22):h*Math.exp(-a*30))*Math.min(1,k/18);
}}
t+=dt;
}
const a=analyze(x),result=compose(a,1);
const err=times.map(t=>Math.min(...result.notes.map(n=>Math.abs(n.t-t)*1000))).sort((a,b)=>a-b);

 assert.equal(result.notes.length,times.length);
 assert(err.at(-1)<12);
 assert(!result.notes.some(n=>n.t>23.1&&n.t<25.9));
 if(bpm!==end){
   const b=result.beats;
   assert(Math.abs(240/(b[9]-b[5])-bpm)<3);
   assert(Math.abs(240/(b.at(-4)-b.at(-8))-end)<3);
 }
 console.log(bpm,end,type,inspect(a),'медиана, мс',err[Math.floor(err.length/2)].toFixed(2));
}
const testMap={notes:Array.from({length:48},(_,i)=>({t:i+1,lane:i%4,hold:i===32?.6:0})),duration:50,lanes:4};
const s=new Session(testMap);
for(let i=0;i<32;i++){s.advance(i+1);assert(s.hit(i%4,i+1));s.release(i%4,i+1)}
s.boostNow(32);assert.equal(s.boost,40);
s.hit(0,33);s.release(0,33.2);assert.equal(s.broken,1);assert.equal(s.combo,0);
s.advance(34.4);assert.equal(s.counts[3],1);
const part=new Session(testMap,32.8,34.4);
assert.equal(part.notes.length,2);
part.hit(0,33);part.suspend(33.32);part.hit(0,33.4);part.release(0,33.58);
assert.equal(part.releases,1);
assert(!part.hit(1,33.63));part.release(1,33.7);assert(part.hit(1,33.93));
assert.equal(part.summary().early,1);
const folder=process.argv[2];
if(folder)for(const file of fs.readdirSync(folder).filter(n=>n.endsWith('.f32'))){
 const buf=fs.readFileSync(join(folder,file));
 const d=analyze(new Float32Array(buf.buffer,buf.byteOffset,buf.byteLength/4));
 console.log(file,inspect(d));
}
console.log('Проверки пройдены');
