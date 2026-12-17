// node scripts/perf/resonance65.mjs <EXE> <MP3> [0..3]
// Измеряем фактические отрисовки сцены в тестовом WebView, а не число вызовов RAF.
import {withResonance} from './window.mjs';
import {readFileSync} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
const [, ,exe,music,quality='3']=process.argv;
const song=readFileSync(music).toString('base64');
await withResonance(exe,async({evaluate:e})=>{
 const button=async k=>e(`document.querySelector('.rs-app [data-do="${k}"]').click()`);
 const mode=async name=>{
  const start=Date.now();
  while(!await e(`Views._pulse?.metrics()?.mode==='${name}'`)){
   if(Date.now()-start>100000)throw Error(await e('document.querySelector(".rs-app")?.innerText'));
   await wait(40);
  }
 };
 await e(`(()=>{
    const song=FX.tracks[0];song.id='986562';song.title='Проверка сцены';
    const url=URL.createObjectURL(new Blob([Uint8Array.from(atob('${song}'),c=>c.charCodeAt(0))],{type:'audio/mpeg'}));
    const old=zvuk.call;zvuk.call=(op,...args)=>op==='getStream'?Promise.resolve({url,quality:'high'}):old(op,...args);
    let stamp=0;const log=FX.times=[];
    function mark(t){stamp=t;requestAnimationFrame(mark)}requestAnimationFrame(mark);
    const proto=WebGL2RenderingContext.prototype,draw=proto.drawElements;
    proto.drawElements=function(...args){
      if(this.canvas.classList?.contains('rs-sky')&&log.at(-1)?.[0]!==stamp)
        log.push([stamp,document.querySelector('.rs-app').dataset.mode]);
      return draw.apply(this,args);
    };
    Player.playList([song]);App.navigate('resonance');
 })()`);
 await mode('menu');await button('quality'+quality);await wait(1800);
 await e('FX.times.length=0');await wait(2450);
 await button('favorites');await mode('favorites');await wait(2400);
 await button('menu');await mode('menu');await wait(450);
 await button('full');await mode('loading');await mode('count');await mode('play');await wait(3400);
 const records=await e("FX.times"),summary={};
 for(const state of ['menu','favorites','loading','play']){
  const times=[];
  for(let i=1;i<records.length;i++)if(records[i][1]===state&&records[i-1][1]===state)times.push(records[i][0]-records[i-1][0]);
  const ms=times.reduce((a,b)=>a+b,0);times.sort((a,b)=>a-b);
  assert(times.length>0,state);
  summary[state]={frames:times.length,fps:+(times.length/ms*1000).toFixed(2),p50:+times[Math.floor(times.length*.5)].toFixed(1),p95:+times[Math.floor(times.length*.95)].toFixed(1),worst:+times.at(-1).toFixed(1),long:times.filter(x=>x>35).length};
 }
 console.log(JSON.stringify(summary));console.log('Ошибки',await e('FX.warnings'));
});
