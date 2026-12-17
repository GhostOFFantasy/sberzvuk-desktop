// Windows. Для проверки игр рядом с тестовым EXE должен быть ZIP «Резонанса» из dist/packs.
import assert from 'node:assert/strict';
import {withPlayer} from './window.mjs';
import {setTimeout as wait} from 'node:timers/promises';

await withPlayer(process.argv[2],async({evaluate:e,send})=>{
  const click=async selector=>{
    assert.ok(await e(`!!document.querySelector(${JSON.stringify(selector)})`),selector);
    await e(`document.querySelector(${JSON.stringify(selector)}).click()`);
    await wait(250);
  };
  const until=async expr=>{
    for(let i=0;i<100;i++){
      if(await e('Boolean('+expr+')'))return;
      await wait(100);
    }
    throw Error(expr);
  };
  const nav=async page=>{
    await e(`App.navigate(${JSON.stringify(page)})`);
    await until('document.querySelector("#view").ariaBusy!=="true"');
    await wait(300);
  };
  assert.equal(await e('Custom.s.design'),'agata');
  await e('Custom.init({custom:{design:"orbit"}})');
  assert.equal(await e('Custom.s.design'),'agata');
  await e('Custom.init({custom:{design:"liquid"}})');
  assert.equal(await e('Custom.s.design'),'liquid');
  await send('Emulation.setDeviceMetricsOverride',{width:980,height:640,deviceScaleFactor:1,mobile:false});
  for(const name of ['liquid','agata']){
    await e(`Custom.set({design:"${name}"},false)`);
    for(const page of ['home','artists','albums','liked','history','settings','guide','games']){
      await nav(page);
      const geometry=await e(`(()=>{
        const s=document.querySelector('#scroller'),v=document.querySelector('#view');
        s.scrollTop=s.scrollHeight;
        return [s.getBoundingClientRect().bottom-innerHeight,document.querySelector('#player').getBoundingClientRect().top-v.getBoundingClientRect().bottom+parseFloat(getComputedStyle(v).paddingBottom),s.scrollWidth-s.clientWidth];
      })()`);
      assert.ok(Math.abs(geometry[0])<1&&geometry[1]>0&&geometry[2]<2,JSON.stringify({name,page,geometry}));
    }
  }
  await e('App.settings.seenVersion="4.4.6";App.settings.freshInstall=false;App.whatsNew(false,"5.1.0")');
  assert.equal(await e('document.querySelectorAll(".wn-item").length'),6);
  await click('[data-wn="guide"]');
  await until('!document.querySelector(".wn-back")');
  await e('App.whatsNew(false,"5.1.0")');
  assert.equal(await e('document.querySelectorAll(".wn-back").length'),0);
  await e('const q=document.querySelector(".help-intro input");q.value="FLAC";q.dispatchEvent(new Event("input"));true');
  await click('details:not([hidden]) summary');
  await click('details[open] [data-go]');
  assert.equal(await e('App.route.view'),'settings');
  await nav('games');
  {
    const game='resonance';
    const packs=await e('window.__TAURI__.core.invoke("games_config")');
    assert.deepEqual(packs.map(p=>p.id),[game]);
    assert.ok(packs[0].local&&!packs[0].installed,'Рядом с тестовым EXE нужен ZIP «Резонанса»');
    await click(`[data-game-install="${game}"]`);
    await until(`document.querySelector('[data-game-play="${game}"]')`);
    await click(`[data-game-play="${game}"]`);
    await until('Views._pulse');
    await wait(900);
    assert.equal(await e('Views._pulse.metrics().mode'),'menu');
    await nav('games');
    await click(`[data-game-remove="${game}"]`);
    await click('[data-cancel]');
    await click(`[data-game-remove="${game}"]`);
    await click('[data-yes]');
    await until(`document.querySelector('[data-game-install="${game}"]')`);
    assert.ok((await e('window.__TAURI__.core.invoke("games_config")')).every(x=>!x.exists));
  }
  await nav('resonance');
  assert.equal(await e('App.route.view'),'games');
  console.log('OK · миграция, прокрутка, обновление, руководство, установка и удаление «Резонанса»');
});
