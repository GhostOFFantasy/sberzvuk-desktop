// node scripts/perf/resonance62.mjs <EXE> <локальный MP3 от 15 секунд> [индекс партии 0–5]
// Проверка готовой сборки. Изолированная библиотека, без входа, звук отключён для этого процесса.
import {withResonance} from './window.mjs';
import {readFileSync} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';

const [, , exe, path, solo='0']=process.argv;
const role=Number(solo);
assert(Number.isInteger(role)&&role>=0&&role<=5);
const song=readFileSync(path).toString('base64');
await withResonance(exe,async({evaluate,send})=>{
  const metrics='Views._pulse?.metrics?.()';
  const until=async(expr,timeout=20000)=>{
    const start=Date.now();
    while(!await evaluate('!!('+expr+')')){
      if(Date.now()>start+timeout)
        throw Error(expr+' · '+await evaluate('document.querySelector(".rs-app")?.innerText'));
      await wait(60);
    }
  };
  const act=async k=>evaluate(`document.querySelector('.rs-app [data-do="${k}"]').click()`);
  const mode=(m,t)=>until(metrics+'?.mode==="'+m+'"',t);
  const escape=async()=>{
    for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,code:'Escape',key:'Escape'});
  };
  await evaluate(`(()=>{
    const t=FX.tracks[0];t.id='987601';t.title='Контрольный MP3';
    const url=URL.createObjectURL(new Blob([Uint8Array.from(atob('${song}'),c=>c.charCodeAt(0))],{type:'audio/mpeg'}));
    const old=zvuk.call;
    zvuk.call=(op,...args)=>op==='getStream'?Promise.resolve({url,quality:'high'}):old(op,...args);
    Player.playList([t]);App.navigate('resonance');
  })()`);
  await mode('menu');
  await until('!Player.audio.paused && Player.audio.readyState>1');
  assert(await evaluate('Player.audio.duration>=15'));
  // Проверка ранней отмены и возврата музыки.
  await act('full');await mode('loading');await until('Player.audio.paused');
  await act('menu');await mode('menu');await until('!Player.audio.paused');
  await act('quality3');await act('level3');
  const start=Date.now();
  await act('full');await mode('count',180000);
  const first=await evaluate(metrics);
  assert(first.count>0&&first.quality===3&&first.device&&!first.cached);
  console.log('Подготовка, мс',Date.now()-start,first.device,first.count,'нот');
  await mode('play');await wait(250);
  const frames=await evaluate(`new Promise(resolve=>{
    const rows=[];
    function frame(ms){
      const o=Views._pulse.metrics();
      rows.push([ms,Player.audio.currentTime*1000,o.visual*1000]);
      if(ms-rows[0][0]>6500||o.mode!=='play')resolve(rows);
      else requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  })`);
  assert(frames.length>10);
  for(const [k,name] of ['Кадр','Плеер','Дорожка'].entries()){
    const diff=frames.slice(1).map((v,i)=>v[k]-frames[i][k]).sort((a,b)=>a-b);
    console.log(name,{n:diff.length,avg:diff.reduce((a,b)=>a+b)/diff.length,
      median:diff[Math.floor(.5*diff.length)],p95:diff[Math.floor(.95*diff.length)],
      stalled:diff.filter(x=>x<1).length,jumps:diff.filter(x=>x>20).length});
  }
  await escape();await mode('pause');await act('settings');await act('quality1');
  await act('done');await mode('pause');await act('menu');
  for(const k of [role,-2,-1]){
    await evaluate(`(()=>{
      const select=document.querySelector('[data-param=part]');
      select.value='${k}';select.dispatchEvent(new Event('input',{bubbles:true}));
    })()`);
    await act('full');await mode('count',60000);
    const v=await evaluate(metrics);
    assert.equal(v.part,k);assert.equal(v.quality,1);
    assert.equal(Boolean(v.device),k!==-2);
    if(k>=0)assert.equal(v.next.role,k);
    if(k===-1){assert.equal(v.cached,true);assert.equal(v.count,first.count)}
    await escape();await mode('pause');await act('menu');
  }
  await act('exit');await until('!document.querySelector(".rs-app")');
  console.log('Проверки разделения, движения и кэша пройдены');
});
