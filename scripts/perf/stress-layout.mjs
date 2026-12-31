// Проверка основных маршрутов на крайних размерах окна на локальной медиатеке.
import {withPlayer} from './window.mjs';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
await withPlayer(process.argv[2]||'--headless',async({evaluate:e,send,errors})=>{
  const run=async(expr,ms=120)=>{await e(expr+';true');await wait(ms)};
  await run('document.querySelector("[data-wn=close]")?.click();Player.playList(FX.tracks.slice(0,40));Player.pause()',400);
  const routes=['home','liked','albums','artists','playlists','history','popular','search','wave','settings','equalizer','guide','games','recap','archive','visualizer','artist','release','playlist'];
  const measure=()=>{
    const v=document.querySelector('#view');
    const r=document.querySelector('#player').getBoundingClientRect();
    const painted=[...document.querySelectorAll('#view .i,#view .nx-emblem,#sidebar .i,#player .i')].find(el=>{
      if(!el.getClientRects().length)return false;
      const style=getComputedStyle(el);
      return style.backgroundColor!=='rgba(0, 0, 0, 0)'||style.backgroundImage!=='none';
    });
    const data={route:v.dataset.page,overflow:v.scrollWidth-v.clientWidth,content:v.childElementCount,
      iconBackground:painted?.parentElement.className,
      busy:v.ariaBusy,alert:v.querySelector('[role=alert]')?.innerText.slice(0,80),
      playerOK:r.left>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1&&r.width>0};
    return data;
  };
  const failed=[];
  let checks=0;
  for(const [width,height] of [[980,640],[1920,1080]]){
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    for(const theme of ['agata','liquid','miku']){
      await run('Custom.set({design:'+JSON.stringify(theme)+',scale:1,liquidBgBlur:'+(width===980?60:0)+'},false)',260);
      for(const name of routes){
        await run('App.navigate('+JSON.stringify(name)+',{q:"ночь",id:"51",settingsTab:2})',210);
        for(let i=0;i<20&&await e('document.querySelector("#view").ariaBusy==="true"');i++)await wait(100);
        const info=await e('('+measure.toString()+')()');
        if(info.route!==name||info.overflow>2||!info.content||!info.playerOK||info.busy==='true'||info.alert||info.iconBackground!=null)failed.push({theme,width,name,...info});
        checks++;
      }
      console.log(width,height,theme,checks,failed.length);
    }
  }
  console.log('cases',checks,'failed',failed,'exceptions',errors);
  assert.deepEqual(failed,[]);
});
