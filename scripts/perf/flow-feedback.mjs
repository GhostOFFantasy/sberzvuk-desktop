// Очередь действий, запоздалые ответы и медленное открытие встроенного входа.
import {withPlayer} from './window.mjs';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';

await withPlayer(process.argv[2],async({evaluate:e,send})=>{
  const run=async(expr,ms=90)=>{await e(expr+';true');if(ms)await wait(ms)};
  const check=async expr=>assert.ok(await e('Boolean('+expr+')'),expr);
  const c=s=>run('document.querySelector('+JSON.stringify(s)+').click()');
  const until=async(expr,t=4000)=>{for(let i=0;i<t;i+=100){if(await e('Boolean('+expr+')'))return;await wait(100)} throw Error(expr)};
  function rig(){
    const call=zvuk.call;
    FX.ops=[];
    FX.like=()=>App.toggleLike('track','1000');
    FX.liked=()=>App.likes.track.has('1000');
    FX.message=()=>[...document.querySelectorAll('.toast[data-toast-key="like:track:1000"]')].map(a=>a.innerText.trim());
    zvuk.call=(op,type,id)=>op==='like'||op==='unlike' ? new Promise((ok,no)=>FX.ops.push({op,id,ok,no})) : call(op,type,id);
    toast('Подсказка',{action:'Отменить',onAction:()=>FX.undo=true,key:'like:track:1000',ms:20000});
  }
  await run('Player.playList(FX.tracks.slice(0,40))',550);
  await run('('+rig.toString()+')()');
  await check('FX.liked()');
  await run('FX.like()');
  await check('!FX.liked()&&FX.ops[0].op==="unlike"');
  await run('FX.like(); App.readCollection("getLikedTrackIds").then(()=>FX.finished=true)');
  await check('FX.liked()&&FX.ops.length===1&&!FX.finished');
  await run('FX.ops[0].ok()');
  await check('FX.ops[1].op==="like"&&!FX.finished&&FX.message().length===0');
  await run('FX.ops[1].ok()');
  await check('FX.liked()&&FX.finished');
  assert.deepEqual(await e('FX.message()'),['Трек добавлен в коллекцию']);
  await run('FX.like()');await run('FX.ops[2].ok()');
  assert.deepEqual(await e('FX.message()'),['Трек убран из коллекции']);
  await run('FX.like()');await run('FX.like()');await run('FX.ops[3].ok()');
  await run('FX.ops[4].no(Error("Ошибка ответа"))');
  await check('FX.liked()&&FX.message().length===0&&document.querySelector(".toast.err").textContent.includes("Ошибка ответа")');
  await run('FX.like()');await run('FX.like();FX.like();FX.ops[5].ok()');
  await check('!FX.liked()&&FX.ops.length===6&&FX.message().length===1');
  await c('.toast-action');await check('FX.undo');
  console.log('likes and undo OK');
  // Только тестовый HTML и заглушки: без обращения к сервису авторизации.
  function offline(){
    const fixture=Object.getOwnPropertyDescriptor(window,'zvuk');
    Object.defineProperty(window,'zvuk',{configurable:true,set(z){
      fixture.set(z);
      z.auth.state=async()=>({authorized:false});
      z.auth.onEmbedded=fn=>{FX.loginEvent=fn};
      z.auth.startEmbedded=async()=>({ok:true});
      z.auth.stopEmbedded=async()=>({ok:true});
      z.auth.reloadEmbedded=async()=>{FX.reloads=(FX.reloads||0)+1;return {ok:true}};
    }});
  }
  await send('Page.addScriptToEvaluateOnNewDocument',{source:'('+offline.toString()+')()'});
  await send('Page.reload',{ignoreCache:true});
  await wait(850);
  await until('window.FX?.loginEvent&&document.querySelector("#login:not(.hidden)")');
  await send('Emulation.setDeviceMetricsOverride',{width:980,height:640,deviceScaleFactor:1,mobile:false});
  await run('Custom.set({scale:1.25,design:"agata"},false);FX.loginEvent({state:"loading"})');
  await until('document.querySelector("#loginBrowser.is-slow")',10000);
  await check('document.querySelector(".login-nav .login-retry").offsetWidth>0');
  if(process.env.NOVA_SHOTS){
    const shot=await send('Page.captureScreenshot',{format:'jpeg',quality:90});
    writeFileSync(join(process.env.NOVA_SHOTS,'login-slow.jpg'),Buffer.from(shot.data,'base64'));
  }
  await c('[data-act=login-refresh]');
  await check('FX.reloads===1&&!document.querySelector("#loginBrowser.is-slow")');
  await run('FX.loginEvent({state:"ready",host:"zvuk.com"})');
  await check('document.querySelector("#loginLoading.hidden")');
  await c('[data-act=login-manual]');
  await run('FX.loginEvent({state:"loading"})');
  await check('document.querySelector("#loginManual:not(.hidden)")');
  await c('[data-act=login-embedded]');
  await check('document.querySelector("#loginBrowser:not(.hidden)")');
  console.log('login retry OK');
});
