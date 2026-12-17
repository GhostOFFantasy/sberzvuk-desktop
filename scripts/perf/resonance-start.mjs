// Первая нота до 100 мс, когда звуковое устройство ещё выводит тишину.
import {withResonance} from './window.mjs';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
await withResonance(process.argv[2],async({evaluate:e,send})=>{
 const state='Views._pulse?.metrics?.()',info=async()=>console.log(await e('[App.route?.view, '+state+',document.querySelector(".rs-app")?.innerText.slice(0,440),document.querySelector("#view")?.innerText.slice(0,200),FX.warnings]'));
 const run=async(s,ms=120)=>{await e(s+';true');await wait(ms)};
 const until=async(s,ms=15000)=>{let t=Date.now();while(!await e('!!('+s+')')){if(Date.now()-t>ms){await info();throw Error('timeout '+s)}await wait(110)}};
 const act=async k=>run('document.querySelector(\'.rs-app [data-do="'+k+'"]\').click()');
 const is=m=>until(state+'?.mode==="'+m+'"');
 await run(`
 FX.warnings=[];
 const rate=16000,N=Math.round(6.39*rate),buf=new ArrayBuffer(44+N*2), dv=new DataView(buf);
 const text=(i,s)=>[...s].forEach((v,j)=>dv.setUint8(i+j,v.charCodeAt(0)));
 text(0,'RIFF');dv.setUint32(4,buf.byteLength-8,true);text(8,'WAVEfmt ');dv.setUint32(16,16,true);dv.setUint16(20,1,true);dv.setUint16(22,1,true);dv.setUint32(24,rate,true);dv.setUint32(28,rate*2,true);dv.setUint16(32,2,true);dv.setUint16(34,16,true);text(36,'data');dv.setUint32(40,N*2,true);
 for(let i=0;i<N;i++){const t=i/rate-.072,v=t%0.5;dv.setInt16(44+i*2,t<0?0:Math.round(21000*Math.sin(v*6.283*110)*Math.exp(-v*30)),true)}
 const url=URL.createObjectURL(new Blob([buf],{type:'audio/wav'}));
 const old=zvuk.call;zvuk.call=(op,...args)=>op==='getStream'?Promise.resolve({url,quality:'high'}):old(op,...args);
 Player.playList(FX.tracks.slice(0,2));App.navigate('resonance')`,600);
 await is('menu');await act('guide');
 await run(`
 const s=document.querySelector('[data-param=part]');s.value='-2';s.dispatchEvent(new Event('input',{bubbles:true}));
 const ctx=AudioFX.ctx,oscillator=ctx.createOscillator.bind(ctx);
 FX.clicks=[];
 ctx.createOscillator=()=>{
   const out=oscillator(),start=out.start.bind(out);
   out.start=t=>{FX.clicks.push({scheduled:t-ctx.currentTime,media:Player.audio.currentTime});start(t)};
   return out;
 }`);
 await act('full');await is('count');
 const n=await e(state+'.next');
 console.log('Первая нота',n);
 assert(n.t<.10);
 await run(`
 FX.bot=setInterval(()=>{
   const m=Views._pulse.metrics(),next=m.next;
   if(!next||m.now<next.t-.134)return;
   FX.early=m.now-next.t;
   const code=['KeyD','KeyF','KeyJ','KeyK'][next.lane];
   for(const type of ['keydown','keyup'])window.dispatchEvent(new KeyboardEvent(type,{code,bubbles:true}));
   clearInterval(FX.bot)
 },3)`,5);
 await is('play');await wait(300);
 const hits=await e(state+'.counts'),times=await e('FX.clicks'),early=await e('FX.early');
 console.log('Упреждение, оценки и звуковые метки',early,hits,times);
 assert(early<-.105&&early>=-.14);
 assert.equal(hits[0]+hits[1]+hits[2],1);
 assert(times.length&&Math.abs(times[0].media+times[0].scheduled-n.t)<.047);
 console.log('Раннее нажатие и первая подсказка работают');
});

