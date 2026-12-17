// node scripts/test-resonance-sync.mjs. Тест сравнивает разметку с известным
// временем звуков. Нажатия по собственным подсказкам игры здесь не участвуют.
import {strict as assert} from 'node:assert';
import {arrangement,catalogue,measures} from './perf/score.mjs';
import {analyze,analyzeParts,compose,difficulties} from '../src/renderer/resonance/music.js';
import {downmix} from '../src/renderer/resonance/mixdown.js';
import {MusicClock,effectDelay,tapEstimate} from '../src/renderer/resonance/clock.js';
import {Session} from '../src/renderer/resonance/session.js';

for(const rate of [.75,1,1.25,1.6]){
  const clock=new MusicClock();
  assert(Math.abs(clock.sample(5000,5000,4,.2,rate)-(4-.2*rate))<1e-8);
  clock.reset();
  assert(Math.abs(clock.sample(5700,5700,2,.2,rate)-(2-.2*rate))<1e-8);
}
assert.deepEqual([0,1,2,3].map(_audioRoute=>effectDelay({ready:true,_audioRoute})),[0,.006,.006,.012]);
assert.equal(tapEstimate([43,54,49,60,55,47,50,59,-239,190]),52);
assert.equal(tapEstimate([-175,190,-112,-88,99,69,-84,207]),null);
assert.equal(tapEstimate([-11,-7,-13]),null);
const results=[];
for(const name of catalogue){
  const song=arrangement(name);
  for(const [mode,data] of [
    ['mix',analyze(song.mix)],
    ['ensemble',analyzeParts(song.channels,()=>{},song.mix)]
  ]){
    const map=compose(data,1),m=measures(song,map);
    assert.equal(map.energy.length,Math.ceil(data.duration*50));
    assert(Math.max(...map.energy)>90);
    for(const [a,b] of song.breaks)assert(map.energy[Math.floor((b-.08)*50)]<18);
    assert(m.n>0&&m.ok/m.n>.86,name+' '+mode+' атаки');
    assert(m.primary/m.total>.68,name+' '+mode+' основные акценты');
    assert.equal(m.ghost,0,name+' паузы');
    if(name==='3beat')assert.equal(map.bar,3);
    if(['swing','brush','fast','air','groove','intro','house','shuffle'].includes(name)){
      assert(m.grid/m.beats>.88,name+' '+mode+' пульс');
    }
    results.push({name,mode,...m});
    for(let i=0;i<4;i++){
      const d=compose(data,i),s=new Session(d),free=Array(d.lanes).fill(-1);
      let prev=-1;
      for(const n of s.notes){
        assert(n.t===prev||n.t-prev>=difficulties[i].gap-1e-8);
        assert(n.t-free[n.lane]>=.085);
        assert(n.t>=0&&n.t+n.hold<=d.duration);
        free[n.lane]=n.t+n.hold;prev=n.t;
      }
    }
    if(mode==='ensemble'){
      for(let role=0;role<6;role++){
        const solo=compose(data,1,role);
        assert(solo.notes.every(n=>n.role===role));
        if(!song.marks.some(e=>e.role===role))assert.equal(solo.notes.length,0);
      }
    }
  }
}
const sum=k=>results.reduce((a,m)=>a+m[k],0);
assert(sum('ok')/sum('n')>.98);
assert(sum('grid')/sum('beats')>.94);
assert(sum('primary')/sum('total')>.93);
assert.throws(()=>analyze(Float32Array.from({length:16000*8},(_,i)=>Math.sin(i*.084+.29*Math.sin(i*.0023)))),/отчётливых/);
for(const rate of [16000,44100,48000]){
  const n=rate*3,L=new Float32Array(n),R=L.slice();
  for(let i=0;i<6;i++)for(let k=0;k<rate*.25;k++){
    const a=k/rate,pos=Math.round(rate*(.041+.47*i))+k;
    L[pos]=.6*Math.sin(a*778)*Math.exp(-a*27);
    R[pos]=-L[pos];
  }
  const mono=downmix(L,R,rate,48000),map=compose(analyze(mono));
  assert.equal(map.notes.length,6);
  assert(map.notes.every((n,i)=>Math.abs(n.t-.041-i*.47)<.010));
}
console.log('Независимая разметка',results.length,'карт',sum('ok'),'из',sum('n'),'атак в 35 мс, долей',sum('grid'),'из',sum('beats'));
