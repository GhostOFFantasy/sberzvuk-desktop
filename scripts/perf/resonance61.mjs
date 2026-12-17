// node scripts/perf/resonance61.mjs <EXE>. WAV и изолированный тестовый профиль.
import {withResonance} from './window.mjs';
import {setTimeout as wait} from 'node:timers/promises';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
await withResonance(process.argv[2],async({evaluate:e,send})=>{
 const state='Views._pulse?.metrics?.()',info=async()=>console.log(await e('[App.route?.view, '+state+',document.querySelector(".rs-app")?.innerText.slice(0,440),document.querySelector("#view")?.innerText.slice(0,200),FX.warnings]'));
 const shot=async n=>process.env.NOVA_SHOTS&&writeFileSync(join(process.env.NOVA_SHOTS,'res-'+n+'.jpg'),Buffer.from((await send('Page.captureScreenshot',{format:'jpeg',quality:92})).data,'base64'));
 const run=async(s,ms=120)=>{await e(s+';true');await wait(ms)};
 const until=async(s,ms=15000)=>{let t=Date.now();while(!await e('!!('+s+')')){if(Date.now()-t>ms){await info();await shot('failed');throw Error('Не дождались '+s)}await wait(110)}};
 const act=async k=>run('document.querySelector(\'.rs-app [data-do="'+k+'"]\').click()');
 const is=m=>until(state+'?.mode==="'+m+'"',m==='count'?180000:15000);
 const size=async(width,height)=>{await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await wait(450)};
 const key=async code=>{for(let type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,code,key:code==='Escape'?code:code.slice(-1).toLowerCase()});await wait(200)};
 await run(`FX.warnings=[];console.warn=(...v)=>FX.warnings.push(v.join(' ').slice(0,400));console.error=console.warn;FX.tracks[0].release.image={src:location.origin+'/home-day.jpg'};
 Player.playList(FX.tracks.slice(0,4));document.querySelector('[data-view="games"]').click()`,700);
 await until('document.querySelector(".res-cover")');await shot('catalog');
 await run('document.querySelector(".res-cover").click()',950);
 await is('menu');await info();await shot('menu');
 await act('level3');await act('settings');await shot('settings');await act('done');await act('level1');
 await act('full');await is('count');await shot('count');
 await is('play');await wait(1000);await info();await shot('play');
 await run(`FX.autohit=setInterval(()=>{let o=Views._pulse.metrics(),n=o.next;if(n&&n.t-o.now<.015&&o.mode==='play'){let code=['KeyD','KeyF','KeyJ','KeyK','KeyL'][n.lane];for(let type of ['keydown','keyup'])window.dispatchEvent(new KeyboardEvent(type,{code,bubbles:true}))}},7)`,2300);
 await run('clearInterval(FX.autohit)');await info();await shot('combo');
 assert.ok(await e(state+'.score>0'));
 await key('Escape');await is('pause');await shot('pause');
 await act('resume');await is('play');await size(980,640);await shot('narrow');
 await key('KeyP');await is('pause');await act('menu');await is('menu');await shot('small');
 await act('settings');await shot('small-settings');await act('done');
 await act('practice');await shot('practice');await act('size10');await act('loop');await is('count');await is('play');
 await key('Escape');await act('menu');await act('listen');await wait(350);await act('join');await is('play');await info();
 await run('Player.seek(174)',250);await is('result');await shot('result');await info();
 await act('next');await is('count');await key('Escape');await act('menu');await act('exit');await until('document.querySelector(".res-cover")&&!document.querySelector(".rs-app")');
 await run('Player.playList(FX.tracks.slice(0,4));document.querySelector(".res-cover").click()',400);
 await is('menu');await act('full');await is('count');assert.equal(await e(state+'.cached'),true);
 await key('Escape');await act('menu');await act('exit');
 await run('App.navigate("home")');assert.ok(await e('!document.querySelector(".rs-app")'));await info();assert.deepEqual(await e('FX.warnings'),[]);console.log('Проверки Резонанса пройдены');
});


