import assert from 'node:assert/strict';
import {choreography} from '../src/renderer/resonance/choreography.js';
import {perform} from '../src/renderer/resonance/performance.js';
import {takes} from '../src/renderer/resonance/capture.js';
import {suspension} from '../src/renderer/resonance/inertia.js';

assert.equal(takes.length,12);
for(const clip of takes)assert.equal(clip.length,14*161);
const menu=choreography(null);
function pose(b,amount){
  const motion=menu.sample(b/1.7,b,[.25,.3,.4,.5]);
  perform(motion,amount);
  return motion;
}
const check=m=>[...m.hip,...m.base,...m.waist,...m.chest,...m.gaze,m.touch,m.rear,m.shrug];
let n=0;
for(const amount of [0,.25,.5,1]){
  for(let k=-32;k<=104*32;k++){
    const beat=k/32,now=pose(beat,amount);
    const p=check(now);
    assert(p.every(Number.isFinite));
    assert(now.touch>=0&&now.touch<=amount);
    assert(now.rear>=0&&now.rear<=amount);
    const forward=check(pose(beat+.00001,amount));
    assert(p.every((x,i)=>Math.abs(x-forward[i])<.0001),'Скачок движения на доле '+beat);
    if(amount===1){
      const base=pose(beat,0);
      // Гарнитура движется с головой. Сценические жесты не меняют
      // дорожку вокала, в каждой позе остаётся хотя бы одна опорная нога.
      assert(now.foot.some(f=>f.lift<1e-8));
      assert(now.foot.every(f=>f.lift>=0&&f.lift<=.061));
      assert(now.foot[0].x<0&&now.foot[1].x>0);
      assert.deepEqual(pose(beat,0).foot,base.foot);
      assert.equal(now.mic,base.mic);
      assert.equal(now.mouth,base.mouth);
    }
    n++;
  }
}
assert(pose(3,1).touch>.9&&pose(11,1).rear>.9);
assert.notDeepEqual(pose(4,1).hip,pose(4,0).hip);
const motions=[30,60,120].map(fps=>{
  const step=suspension(3.57,.43,.021),out=[];
  for(let i=0;i<=fps*3;i++){
    const t=i/fps,offset=step(t,.03*Math.cos(4*Math.PI*t));
    assert(Math.abs(offset)<=.021);
    assert.equal(offset,step(t,3));
    if(i%(fps/30)===0)out.push(offset);
  }
  assert(Math.max(...out)>.004);
  assert.equal(step(0,0),0);
  assert.equal(step(1,8),0);
  return out;
});
const error=Math.max(...motions[0].map((x,i)=>Math.abs(motions[2][i]-x)));
assert(error<.004);
console.log(n+' поз. Максимальное расхождение инерции 30 / 120 Гц на синусоиде '+(error*1000).toFixed(2)+' мм.');

