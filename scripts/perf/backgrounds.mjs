import {withPlayer} from './window.mjs';
import {setTimeout as wait} from 'node:timers/promises';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';

await withPlayer('--headless',async({evaluate:e,send,errors})=>{
  const q=s=>'document.querySelector('+JSON.stringify(s)+')';
  const click=async s=>{await e(q(s)+'.click();true');await wait(100)};
  const select=mode=>click('[data-cseg="bgMode"][data-val="'+mode+'"]');
  const active=async mode=>{
    assert.equal(await e('Custom.s.bgMode'),mode);
    assert.deepEqual(await e('[...document.querySelectorAll(\'[data-cseg="bgMode"][aria-pressed=true]\')].map(b=>b.dataset.val)'),[mode]);
    assert.deepEqual(await e('[...document.body.classList].filter(x=>x.startsWith("bg-mode-"))'),['bg-mode-'+mode]);
    if(mode==='base'){
      assert.equal(await e('document.querySelector("#bgVideo").hasAttribute("src")'),false);
      assert.equal(await e('document.querySelector("#bgWall").style.backgroundImage'),'');
      assert.equal(await e('document.querySelector("#wallName").textContent'),'Базовый');
      assert.equal(await e('document.querySelector("#wallControls").childElementCount'),0);
      assert.equal(await e('getComputedStyle(document.querySelector("#bg .bg-effects"),"::before").content'),'none');
    }
  };
  await e('App.navigate("settings",{settingsTab:2});true');
  await wait(550);
  await click('[data-field=wall]>summary');
  await wait(240);
  await active('base');
  await e('window.zvuk.media.pick=async()=>null;window.zvuk.media.clear=async()=>true;true');
  await select('gradient');
  await select('video');
  await active('gradient');
  await select('image');
  await active('gradient');
  await select('base');
  await active('base');
  for(const [design,width] of [['agata',1440],['liquid',1100],['miku',980]]){
    await send('Emulation.setDeviceMetricsOverride',{width,height:880,deviceScaleFactor:1,mobile:false});
    await click('[data-cseg=design][data-val='+design+']');
    await wait(350);
    await active('base');
    await e('document.querySelector("[data-field=wall]").scrollIntoView({block:"center",behavior:"instant"});true');
    await wait(220);
    if(design==='agata'){
      const fills=await e(`(()=>{
        const nodes=[...document.querySelectorAll('.ns .ns-ico,.ns .ns-inner,.ns .ns-row,.ns .ns-label,.ns .ns-value')];
        return nodes.filter(el=>{
          const s=getComputedStyle(el);
          return s.backgroundColor!=='rgba(0, 0, 0, 0)'&&!el.matches('.ns-mini .ns-ico:nth-of-type(2)');
        }).map(el=>el.className);
      })()`);
      assert.deepEqual(fills,[],'No stray Agata tints inside settings cards');
    }
    const layout=await e('Array.from(document.querySelectorAll("[data-field=wall] .ns-group, [data-cseg=bgMode]")).map(b=>[b.clientWidth,b.scrollWidth])');
    console.log(design,JSON.stringify(layout));
    assert.ok(layout.every(([width,scroll])=>width>0&&scroll<=width+1));
    if(process.env.NOVA_ICON_SHOTS){
      const clip=await e('(()=>{const {x,y,width,height}=document.querySelector("[data-field=wall]").getBoundingClientRect();return {x:x-10,y,width:width+20,height,scale:1.75}})()');
      const r=await send('Page.captureScreenshot',{format:'png',clip});
      await writeFile(join(process.env.NOVA_ICON_SHOTS,'wall-'+design+'.png'),Buffer.from(r.data,'base64'));
    }
    await select('cover');
    await active('cover');
    await select('base');
  }
  await e('window.zvuk.media.pick=async()=>"brand.png";true');
  await select('image');
  await active('image');
  await select('base');
  await active('base');
  assert.equal(await e('Custom.media.wallImage'),'brand.png');
  await e('window.zvuk.media.pick=async()=>null;true');
  await select('image');
  await active('image');
  await click('[data-cclear=wallImage]');
  await active('base');
  assert.deepEqual(errors,[]);
  console.log('PASS · Base in three skins, cancellation, preview, switch back and remove');
});
