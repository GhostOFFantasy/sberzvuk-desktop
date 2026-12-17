// node scripts/perf/resonance63.mjs <EXE>. Проверка меню, коллекции и полноэкранного режима.
import {withResonance} from './window.mjs';
import {setTimeout as wait} from 'node:timers/promises';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
await withResonance(process.argv[2],async({evaluate:e,send})=>{
 const state='Views._pulse?.metrics?.()';
 const run=async(body,ms=120)=>{await e('(()=>{'+body+'})()');await wait(ms)};
 const until=async(expr,timeout=16000)=>{
   for(let i=0;i<timeout;i+=90){if(await e('!!('+expr+')'))return;await wait(90)}
   throw Error(expr+' · '+await e('document.querySelector(".rs-app")?.innerText.slice(0,320)'));
 };
 const click=sel=>run('document.querySelector('+JSON.stringify('.rs-app '+sel)+').click()');
 const act=k=>click('[data-do="'+k+'"]');
 const shot=async n=>process.env.NOVA_SHOTS&&writeFileSync(join(process.env.NOVA_SHOTS,n+'.jpg'),Buffer.from((await send('Page.captureScreenshot',{format:'jpeg',quality:94})).data,'base64'));
 const key=async code=>{for(let type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,code,key:code.startsWith('Key')?code.slice(-1).toLowerCase():code});await wait(200)};
 const native=()=>e('window.__TAURI__.core.invoke("win_state").then(s=>s.fullscreen)');
 const find=q=>run('const input=document.querySelector(".rs-find input");input.value='+JSON.stringify(q)+';input.dispatchEvent(new Event("input",{bubbles:true}))');
 await run('App.navigate("resonance")',600);
 await until(state+'?.mode==="menu"');
 assert.equal(await native(),false);
 await act('fullscreen');await wait(260);
 assert.equal(await native(),true);await key('F11');await wait(260);
 assert.equal(await native(),false);console.log('Кнопка и F11 работают');
 await act('favorites');await until('document.querySelectorAll(".rs-pick").length===48');
 await shot('favorites');await click('[data-next]');
 assert.equal(await e('document.querySelector(".rs-library footer b").innerText'),'2 / 14');
 await find('zzzz-test-none');assert.equal(await e('document.querySelectorAll(".rs-pick").length'),0);
 await find('певица 2 дорога 2');assert(await e('document.querySelectorAll(".rs-pick").length')>0);
 await run('const s=document.querySelector(".rs-find select");s.value="artist";s.dispatchEvent(new Event("change",{bubbles:true}))');
 const selected=await e('document.querySelector(".rs-names b").textContent');
 await click('.rs-pick');await until('Player.audio.readyState>0&&'+state+'.mode==="menu"');
 assert.equal(await e('Player.current.title'),selected);
 await act('favorites');await until('document.querySelector(".rs-pick")');
 assert.equal(await e('document.querySelector(".rs-find input").value'),'певица 2 дорога 2');
 await find('');await key('Escape');await until(state+'.mode==="menu"');
 await send('Emulation.setDeviceMetricsOverride',{width:980,height:640,deviceScaleFactor:1,mobile:false});
 await wait(550);await shot('compact');
 await run('FX.legacy=true;App.likedTracks=async()=>null');
 await act('favorites');await until('document.querySelectorAll(".rs-pick").length===48');await shot('list-compact');
 await click('[data-random]');await until(state+'.mode==="menu"');
 await act('favorites');await until('document.querySelector(".rs-begin")');
 await click('.rs-begin');await until(state+'.mode==="loading"||'+state+'.mode==="count"');
 console.log('Поиск, сортировка, выбор и прямой запуск игры');
 await act('menu');await until(state+'.mode==="menu"');
 await run('App.readCollection=async()=>[]');await act('favorites');await until('document.querySelector(".rs-libstatus")?.textContent.includes("Пока пусто")');
 await act('menu');await run('App.readCollection=async()=>{throw Error("сеть")}');
 await act('favorites');await until('document.querySelector(".rs-libstatus button")');
 await act('menu');
 if(await e('!!document.querySelector(".rs-app [data-do=guide]")')){
   await key('KeyM');assert.equal(await e(state+'.guide'),true);await act('guide');assert.equal(await e(state+'.guide'),false);
 }
 await act('fullscreen');await wait(240);assert.equal(await native(),true);
 await act('exit');await until('!document.querySelector(".rs-app")');await wait(300);assert.equal(await native(),false);
 console.log('Пустой список, ошибка, восстановление оконного режима — всё пройдено');
});
