'use strict';
const assert=require('node:assert/strict');
const compare=require('../src/renderer/originals-diff.js');
const rate=12000;
function recording(seed,seconds=36){
  const n=seconds*rate,a=new Float32Array(n);
  for(let i=0;i<n;++i){
    if(i%507===0)seed=seed*48271%2147483647;
    const t=i/rate;
    a[i]=Math.sin(i*(.1+seed%900/1000))*.44*(.04+seed%100/100)*Math.sin(i%507/507*Math.PI)
      +.14*Math.sin(t*410)*Math.exp(-5*(t%.53));
  }
  return a;
}
const a=recording(512);
for(const delay of [0,1357,-3882,32641]){
  const b=new Float32Array(a.length+delay);
  b.set(a.subarray(Math.max(-delay,0)),Math.max(0,delay));
  for(let i=0;i<b.length;i++)b[i]=b[i]*.66+.001*Math.sin(i*7.31);
  const control=compare(a,b);assert.ok(control.ok);assert.equal(control.events.length,0);
  assert.ok(Math.abs(control.shift-delay/rate)<.001);
  const edited=a.slice();
  edited.fill(0,rate*6,rate*6.53);
  for(let i=16*rate;i<16.6*rate;i++)edited[i]=Math.sin(i*2*Math.PI*960/rate)*.28;
  for(let i=27*rate;i<27.4*rate;i++)edited[i]=.14*Math.sin(i/rate*410)*Math.exp(-5*((i/rate)%.53));
  const result=compare(edited,b);
  assert.equal(result.ok,true);
  assert.equal(result.events.length,3,JSON.stringify(result));
  for(const [i,t] of [6,16,27].entries())assert.ok(Math.abs(result.events[i].start-t)<.05);
  assert.equal(result.events[0].kind,'mute');
  console.log('shift',delay,'events',result.events.map(e=>[e.start,e.end,e.kind]));
}
assert.equal(compare(a,recording(901)).ok,false);
assert.equal(compare(a,new Float32Array(a.length)).ok,false);
assert.equal(compare(a,a.subarray(0,8000)).ok,false);
const compressed=a.slice();
for(let i=0;i<a.length;i++)compressed[i]*=1+.24*Math.sin(i/12000);
assert.equal(compare(compressed,a).events.length,0);
console.log('OK · различия, сдвиг, уровень и отказ при разных записях');
