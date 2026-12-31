// Проверка упакованного EXE в отдельном профиле WebView2. Запуск через node, путь к EXE — первый аргумент.
import {withResonance} from './window.mjs';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';

await withResonance(process.argv[2],async({evaluate:e,send})=>{
  const run=async (expr,ms=120)=>{await e(expr+';true');if(ms)await wait(ms)};
  const until=async expr=>{for(let i=0;i<100;i++){if(await e('Boolean('+expr+')'))return;await wait(80)}throw Error(expr)};
  const check=async expr=>assert.ok(await e('Boolean('+expr+')'),expr);
  const c=(s,ms)=>run('document.querySelector('+JSON.stringify(s)+').click()',ms);
  const key=async (key,code,id)=>{for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode:id});await wait(130)};
  const nav=async(view,params={})=>run('App.navigate('+JSON.stringify(view)+','+JSON.stringify(params)+')',420);
  async function shot(n,selector){
    if(!process.env.NOVA_SHOTS)return;
    if(selector)await run('document.querySelector('+JSON.stringify(selector)+').scrollIntoView({block:"center",behavior:"instant"})',350);
    const x=await send('Page.captureScreenshot',{format:'jpeg',quality:92});
    writeFileSync(join(process.env.NOVA_SHOTS,n+'.jpg'),Buffer.from(x.data,'base64'));
  }
  await run('localStorage.setItem("nova.agata065.light",JSON.stringify({index:2,glow:false}));Custom.set({design:"agata"},false);Player.playList(FX.tracks.slice(0,40))',550);
  await run('performance.clearResourceTimings()',0); // На Главной кассета уже загрузила Three.js.
  await nav('settings',{settingsTab:2});
  await until('document.querySelector("[data-agata-look]")');
  await run(`FX.choice=()=>[Number(document.querySelector('[data-agata-look][aria-pressed=true]')?.dataset.agataLook),document.querySelector('[data-agata-glow]').getAttribute('aria-checked')==='true'];
    FX.style=()=>JSON.parse(localStorage.getItem('nova.agata065.light'));
    FX.searchSetting=x=>{const el=document.querySelector('#settingsFilter');el.value=x;el.dispatchEvent(new Event('input',{bubbles:true}))}`);
  assert.deepEqual(await e('FX.choice()'),[2,false]);
  await check('!performance.getEntriesByType("resource").some(r=>/agata-body|three\.module|\.glb/.test(r.name))');
  for(let i=0;i<4;i++){
    await c('[data-agata-look="'+i+'"]');
    for(let s=0;s<2;s++){
      assert.deepEqual(await e('FX.choice()'),[i,!!s]);
      assert.deepEqual(await e('FX.style()'),{index:i,glow:!!s});
      await c('[data-agata-glow]');
    }
  }
  await c('[data-reset=agata]');await c('#modalLayer .modal [type=submit]',370);
  assert.deepEqual(await e('FX.choice()'),[0,true]);
  await c('#nsUndo [data-undo]');
  assert.deepEqual(await e('FX.choice()'),[3,false]);
  await run('FX.searchSetting("коралл")',250);
  await check('document.querySelector("#nsResults [data-find=agataLook]")');
  await c('#nsResults [data-find=agataLook]',450);
  await check('document.activeElement.matches("[data-agata-look]")');
  await run('document.querySelector("[data-agata-look]").focus()');
  await key('Tab','Tab',9);await key(' ','Space',32);
  assert.deepEqual(await e('FX.choice()'),[1,false]);
  await run('document.querySelector("[data-agata-glow]").focus()');await key(' ','Space',32);
  assert.deepEqual(await e('FX.choice()'),[1,true]);
  await run('zvuk.originals=async()=>({source:{tracksStorages:[]},meta:{},saved:Date.now()})');
  await c('#view nav [data-tab="1"]',320);await c('[data-ov-setting=enabled]',500);
  const bad=[];let count=0,tabs=0;
  function geometry(){
    const vis=el=>el.offsetWidth>0&&el.checkVisibility({checkVisibilityCSS:true});
    const switches=Array.from(document.querySelectorAll('#view .ns-switch,#view [data-agata-look]')).filter(vis);
    const failures=[];
    for(const button of switches){
      button.scrollIntoView({block:'center',behavior:'instant'});
      const rect=button.getBoundingClientRect(),at=document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2);
      if(!button.contains(at))failures.push([button.ariaLabel||button.dataset.agataLook,Math.round(rect.x),Math.round(rect.y),at?.id,at?.className]);
    }
    const page=document.querySelector('#scroller');
    return [innerWidth,innerHeight,switches.length,failures,page.scrollWidth-page.clientWidth];
  }
  for(const design of ['agata','liquid']){
    for(const [width,height] of [[980,640],[1440,900]]){
      await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
      for(const scale of [1,1.25,.8]){
        await run('Custom.set('+JSON.stringify({design,scale})+',false)',400);
        for(let i=0;i<6;i++){
          await c('#view nav [data-tab="'+i+'"]',280);
          await run('for(const el of document.querySelectorAll("#view [data-pane]:not([hidden]) details"))el.open=true',80);
          const row=await e('('+geometry.toString()+')()');
          count+=row[2];tabs++;
          if(row[3].length||row[4]>1)bad.push([design,width,scale,i,row]);
          if(i===2)await shot('agata-card-'+[design,width,scale].join('-'),'[data-field=agataLook]');
          if(i===1&&scale===1)await shot('originals-'+[design,width,scale].join('-'),'#ovSettings');
        }
      }
    }
  }
  console.log('tabs',tabs,'hits',count,'failures',JSON.stringify(bad));
  await run('Custom.set({scale:1,design:"agata"},false)',500);
  await nav('resonance');
  const menu='Views._pulse?.metrics?.()?.mode==="menu"';
  await until(menu);await wait(1500);
  await c('.rs-app [data-do=level2]');await c('.rs-app [data-do=looks]',650);
  await until('document.querySelector(".ns-wardrobe")');
  await check('!document.querySelector(".ns-wardrobe [data-look]")');
  await shot('agata-preview');
  console.log('ready',await e('(()=>{const s=getComputedStyle(document.querySelector("[data-ready]"));return [s.color,s.background]})()'));
  await c('[data-pose=turn]');await c('[data-ready]');await check('!document.querySelector(".ns-wardrobe")');
  await c('[data-do=looks]',320);
  await c('[data-customize]',900);
  await until('document.querySelector("[data-agata-look]")');
  assert.deepEqual(await e('FX.choice()'),[1,true]);
  await shot('agata-return');
  await c('[data-agata-look="3"]');await c('.ns-agata [data-act=back]',850);
  await until(menu);await wait(1100);
  await check('Views._pulse.metrics().level===2 && Player.current.id===FX.tracks[0].id && Player.playing');
  await c('[data-do=looks]',500);
  await check('document.querySelector(".ns-wardrobe h2").textContent==="Коралл"');await key('Escape','Escape',27);
  await c('[data-do=exit]');await nav('home');
  await check('!document.querySelector("[data-studio=stage],.sg-encore")');
  await c('[data-studio=deck]',830);await shot('new-studio');
  await check('document.querySelector(".ns-bay canvas")&&!document.querySelector(".ns-studio .ns-switch")');
  await c('.ns-studio [data-key=lyrics]',650);await check('document.querySelector(".ns-lines button")');
  await c('.ns-studio [data-key=lyrics]');await c('.ns-studio [data-key=close]');
  await nav('visualizer');await check('!document.querySelector("[data-studio=stage]")');
  await run('NovaStudio.open("stage")',750);await check('document.querySelector(".ns-bay canvas")&&!document.querySelector(".ns-film")');
  await key('Escape','Escape',27);await check('!document.querySelector(".ns-studio")');
  await check('!performance.getEntriesByType("resource").some(r=>r.name.endsWith("/encore.js"))');
  assert.deepEqual(bad,[]);assert.ok(count>100);console.log('OK',count);
});
