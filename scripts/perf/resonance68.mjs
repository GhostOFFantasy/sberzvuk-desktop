// Windows, Node 22+. node scripts/perf/resonance68.mjs <exe> <mp3 от 15 с с ударными>
// Измеряется путь от события WebView2 до команды рисования и изменения DOM.
// Доставка с клавиатуры и до пикселя на дисплее в замер не входят.
import {withResonance} from './window.mjs';
import {readFileSync} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';

const [, , exe, path]=process.argv;
const song=readFileSync(path).toString('base64');
await withResonance(exe,async({evaluate,send})=>{
  const metrics='Views._pulse?.metrics?.()';
  const until=async expr=>{
    const start=Date.now();
    while(!await evaluate('!!('+expr+')')){
      if(Date.now()-start>70000)throw Error('Не дождались '+expr);
      await wait(60);
    }
  };
  // Оба сдвига специально подобраны так, чтобы старый эффект ждал музыку.
  await evaluate(`(()=>{
    localStorage.setItem('nova.res.settings',JSON.stringify({level:3,quality:3,part:-2,profiles:[[-65,-40],[0,0],[0,0]]}));
    const t=FX.tracks[0];t.id='987668';t.title='Проверка отклика';
    const url=URL.createObjectURL(new Blob([Uint8Array.from(atob('${song}'),c=>c.charCodeAt(0))],{type:'audio/mpeg'}));
    const old=zvuk.call;
    zvuk.call=(op,...args)=>op==='getStream'?Promise.resolve({url,quality:'high'}):old(op,...args);
    const now=()=>performance.now(), rows=FX.rows=[];
    let event=null,frame=0;
    requestAnimationFrame(function tick(){frame++;requestAnimationFrame(tick)});
    window.addEventListener('keydown',e=>{
      if(!/^Key[DFJKL]$/.test(e.code)||e.repeat)return;
      event={key:e.code.slice(-1),start:now(),frame,trusted:e.isTrusted};
      rows.push(event);
    },true);
    const text=CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText=function(s,...args){
      if(event&&this.canvas.className==='rs-road'&&event.frame===frame){
        if(s===event.key&&this.fillStyle==='#0c1323')event.lamp??=now()-event.start;
        if(['Идеально','Отлично','В такт'].includes(s))event.result??=now()-event.start;
      }
      return text.call(this,s,...args);
    };
    Player.playList([t]);App.navigate('resonance');
  })()`);
  await until(metrics+'?.mode==="menu"&&!Player.audio.paused&&Player.audio.readyState>1');
  await evaluate(`(()=>{
    new MutationObserver(()=>{
      const event=FX.rows.at(-1);
      if(event)event.hud??=performance.now()-event.start;
    }).observe(document.querySelector('.rs-score'),{childList:true});
    document.querySelector('.rs-app [data-do=full]').click();
  })()`);
  await until(metrics+'?.mode==="play"');
  const press=(type,key,modifiers=0)=>send('Input.dispatchKeyEvent',{type,key,code:'Key'+key,modifiers});
  let sent=0;
  const start=Date.now();
  while(sent<28&&Date.now()-start<12000){
    const m=await evaluate(metrics);
    if(m.mode!=='play'||!m.next)break;
    const delta=(m.next.t-m.now)*1000-65;
    if(delta>0){await wait(Math.min(50,Math.max(1,delta-6)));continue}
    const key='DFJKL'[m.next.lane];
    await press('keyDown',key);
    // Отпускание с зажатым Ctrl не должно блокировать следующий удар.
    await press('keyUp',key,sent%3===0?2:0);
    sent++;
  }
  const rows=await evaluate('FX.rows');
  assert(sent>=6,'Недостаточно нот в начале трека');
  assert.equal(rows.length,sent);
  assert(rows.every(r=>r.trusted&&Number.isFinite(r.lamp)&&Number.isFinite(r.result)&&Number.isFinite(r.hud)),JSON.stringify(rows));
  for(const field of ['lamp','result','hud']){
    const times=rows.map(r=>r[field]).sort((a,b)=>a-b);
    console.log(field,'событий',sent,'медиана',times[Math.floor(times.length/2)].toFixed(2),'мс');
  }
});
