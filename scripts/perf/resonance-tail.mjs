// Проверка последней ноты с профилем задержки 300 мс. WAV, отдельный профиль WebView2.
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
 for(let i=0;i<N;i++){const t=i/rate-.2,v=t%0.5;dv.setInt16(44+i*2,t<0?0:Math.round(21000*Math.sin(v*6.283*110)*Math.exp(-v*30)),true)}
 const url=URL.createObjectURL(new Blob([buf],{type:'audio/wav'}));
 const old=zvuk.call;zvuk.call=(op,...args)=>op==='getStream'?Promise.resolve({url,quality:'high'}):old(op,...args);
 Player.playList(FX.tracks.slice(0,2));App.navigate('resonance')`,600);
 await is('menu');await act('settings');
 await run(`let el=document.querySelector('[data-param=input]');el.value=300;el.dispatchEvent(new Event('input',{bubbles:true}))`);
 await act('done');await act('full');await is('count');await info();
 await run(`FX.tailHit=false;FX.bot=setInterval(()=>{
 const m=Views._pulse.metrics(),n=m.next;
 if(m.mode==='play'&&n&&m.now>=n.t+.29){
   if(Player.audio.ended)FX.tailHit=true;
   const code=['KeyD','KeyF','KeyJ','KeyK'][n.lane];
   for(const type of ['keydown','keyup'])window.dispatchEvent(new KeyboardEvent(type,{code,bubbles:true}));
 }
 },5)`);
 await is('result');await info();await run('clearInterval(FX.bot)');
 console.log('Финальный удар после ended',await e('FX.tailHit'));
 assert.equal(await e('FX.tailHit'),true);
 assert.equal(await e(state+'.combo'),13);
 console.log('Все 13 атак приняты с учётом задержки');
});


