// Checks the actual painted elements in the renderer with a local, paused test queue.
import {withPlayer} from './window.mjs';
import {setTimeout as wait} from 'node:timers/promises';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';

function inspect(rootSelector) {
  const panel=document.querySelector(rootSelector);
  if(!panel?.getClientRects().length) throw Error('Panel missing: '+rootSelector);
  const hits=[];
  if(panel.matches('#npOptions,#npEq,.vz-panel')){
    const r=panel.getBoundingClientRect();
    if(r.left<0||r.top<0||r.right>innerWidth+1||r.bottom>innerHeight+1||panel.scrollWidth>panel.clientWidth+1){
      hits.push(['overflow',r.x,r.y,r.right,r.bottom,panel.scrollWidth,panel.clientWidth]);
    }
    panel.scrollTop=panel.scrollHeight;
    if(panel.scrollHeight-panel.clientHeight-panel.scrollTop>1)hits.push(['cannot scroll to end']);
    panel.scrollTop=0;
  }
  // The play circle in the settings preview is a control in its own right.
  const parts='.i,.nx-emblem,.ns-ico:not(.ns-mini .ns-ico:nth-of-type(2),.ns-media>.ns-ico),.ns-label,.ns-inner,.ns-row,.ns-value,'+
    '.vz-clip-now,.vz-sync-box,.vz-style-preview,'+
    '.nd-opt,.nd-key,.nd-lang,.ne-row,.ne-head,.ne-opt,.vz-control-value,.vz-style-copy,.vz-control-head,.vz-range-scale';
  for(const el of panel.querySelectorAll(parts)){
    if(!el.getClientRects().length)continue;
    const c=getComputedStyle(el);
    if(c.backgroundColor!=='rgba(0, 0, 0, 0)'||c.backgroundImage!=='none'||(el.matches('.vz-style-preview')&&parseFloat(c.borderWidth))){
      hits.push([el.className,el.parentElement.className,c.backgroundColor,c.backgroundImage.slice(0,30)]);
    }
  }
  return hits;
}

const shots=process.env.NOVA_PANEL_SHOTS;
await withPlayer('--headless',async({evaluate:e,send,errors})=>{
  const run=async(expr,ms=230)=>{await e(expr+';true');await wait(ms)};
  const click=(selector,ms)=>run('document.querySelector('+JSON.stringify(selector)+').click()',ms);
  const failures=[];
  let checks=0;
  const scan=async(skin,name,selector,save=false)=>{
    const issues=await e('('+inspect.toString()+')('+JSON.stringify(selector)+')');
    if(issues.length)failures.push([skin,name,...issues.slice(0,6)]);
    checks++;
    if(!shots||!save)return;
    const clip=await e('(()=>{const {x,y,width,height}=document.querySelector('+JSON.stringify(selector)+').getBoundingClientRect();return {x,y,width,height,scale:1.5}})()');
    const {data}=await send('Page.captureScreenshot',{format:'png',clip});
    await writeFile(join(shots,name+'-'+skin+'.png'),Buffer.from(data,'base64'));
  };
  const [width,height]=process.argv.includes('--compact')?[980,640]:[1536,960];
  await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  await run('document.querySelector("[data-wn=close]")?.click();Player.playList(FX.tracks.slice(0,40));Player.pause()',390);
  for(const skin of ['agata','liquid','miku']){
    await run('Custom.set({design:'+JSON.stringify(skin)+',scale:1},false);App.navigate("settings",{settingsTab:0})',430);
    for(let i=0;i<6;i++){
      await click('.ns nav [data-tab="'+i+'"]');
      await run('document.querySelectorAll(".ns details").forEach(d=>d.open=true)');
      await scan(skin,'settings'+i,'.ns');
    }
    await run('App.navigate("equalizer")',320);
    await scan(skin,'effects','#view');
    await run('App.navigate("home");App.openPanel("queue",true)',330);
    await scan(skin,'queue','#sidePanel');
    await run('App.closePanel();App.openNowPlaying()',470);
    await click('#nowPlaying [data-act=current-menu]');
    await scan(skin,'menu','.ctx.np-track-menu',true);
    await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await wait(240);
    for(const mode of ['cover','lyrics','visualizer','clip']){
      await click('[data-liquid-mode='+mode+']',370);
      await click('#liquidSettings',370);
      if(mode==='cover'||mode==='lyrics'){
        assert.equal(await e('document.querySelectorAll("#npOptions .nd-timeline button .i svg").length'),2);
        for(const style of ['wave','line']){
          await click('#npOptions [data-style='+style+']');
          assert.equal(await e('document.querySelector("#npOptions .nd-timeline [aria-pressed=true]").dataset.style'),style);
        }
        await scan(skin,mode,'#npOptions',true);
        await click('#npOptions summary');
        await scan(skin,mode+'Keys','#npOptions');
        await click('#npOptions [data-nd=close]');
      }else{
        await scan(skin,mode,'#nowPlaying .vz-panel.vz-controls',true);
        await click('#liquidSettings');
      }
    }
    await click('[data-liquid-mode=cover]',370);
    await run('NP.toggleEq()',360);
    await scan(skin,'eq','#npEq',true);
    await click('#npEq .ne-choice',320);
    await scan(skin,'presets','#npEq',true);
    assert.ok(await e('parseFloat(getComputedStyle(document.querySelector("#npEq .ne-presets .chip.on")).outlineOffset)<=0'));
    await run('NP.closeEq(false);App.closeNowPlaying()',380);
    console.log(skin,checks,failures.length,errors.length);
  }
  console.log('backgrounds',JSON.stringify(failures),'errors',errors);
  assert.deepEqual(failures,[]);
  assert.deepEqual(errors,[]);
});
