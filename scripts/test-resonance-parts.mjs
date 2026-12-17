// node scripts/test-resonance-parts.mjs <каталог с *.stems: шесть последовательных моно Float32 при 16 кГц>
import {analyzeParts,compose,difficulties} from '../src/renderer/resonance/music.js';
import {MusicClock} from '../src/renderer/resonance/clock.js';
import {Session} from '../src/renderer/resonance/session.js';
import fs from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const clock=new MusicClock();
for(const hz of [60,120,165]){
  clock.reset();
  let prev;
  for(let i=0;i<hz*15;i++){
    const ms=i*1000/hz;
    const t=clock.sample(ms,ms+1,Math.floor(ms/23)*.023,0);
    if(i>0)assert(Math.abs((t-prev)*hz-1)<.07);
    assert(Math.abs(t-ms*.001)<.03);
    prev=t;
  }
}
const dir=process.argv[2];
const totals=[0,0,0,0],solo=Array(6).fill(0);
let songs=0;
for(const file of fs.readdirSync(dir).filter(f=>f.endsWith('.stems'))){
  const bytes=fs.readFileSync(join(dir,file));
  const arr=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);
  const data=analyzeParts(Array.from({length:6},(_,i)=>arr.subarray(arr.length*i/6,arr.length*(i+1)/6)));
  songs++;
  for(let level=0;level<4;level++)for(let role=-1;role<6;role++){
    const map=compose(data,level,role),s=new Session(map),free=Array(map.lanes).fill(-1);
    assert.deepEqual(map.notes,compose(data,level,role).notes);
    if(role<0){assert(map.notes.length>0);totals[level]+=map.notes.length}
    else if(level===2)solo[role]+=map.notes.length;
    let prev=-1;
    for(const n of map.notes){
      assert(n.lane>=0&&n.lane<map.lanes);
      assert(n.t+n.hold<=map.duration&&n.t>=0);
      assert(n.t-free[n.lane]>=.085);
      assert(n.t===prev||n.t-prev>=difficulties[level].gap-1e-8);
      assert((role<0?data.events:data.parts[role]).some(e=>e.t===n.t));
      if(role>=0)assert.equal(n.role,role);
      prev=n.t;free[n.lane]=n.t+n.hold;
      s.advance(n.t);assert(s.hit(n.lane,n.t));s.release(n.lane,n.t+n.hold);
    }
    s.advance(map.duration,true);
    assert.equal(s.max,map.notes.length);
    if(map.notes.length)assert.equal(s.accuracy,1);
  }
}
assert(songs>0);
console.log({songs,totals,solo});
