// Run against the local fixture only. Delay image requests so an empty frame is reproducible.
import {withPlayer} from './window.mjs';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';

function sampleFrames(){
  const stats={frames:0,dim:0,empty:0,missing:0,filterChanges:0,slow:0};
  let last=0;
  let previous;
  let raf;
  function sample(time){
    if(last && time-last>52)stats.slow++;
    last=time;
    stats.frames++;
    const open=NP.isOpen;
    const visible=el=>el?.checkVisibility({opacityProperty:true,visibilityProperty:true});
    const v=document.getElementById('view');
    if(!visible($('#app'))&&!visible($('#nowPlaying')))stats.empty++;
    if(!open && Number(getComputedStyle(v).opacity)<.99)stats.dim++;
    const cover=open?$('#liquidCover'):$('#plCover');
    if(!cover?.naturalWidth || Number(getComputedStyle(cover).opacity)<.95)stats.missing++;
    if(document.body.classList.contains('window-resizing')){
      const style=getComputedStyle($('#npBg'));
      if(style.filter==='none'||Number(style.opacity)<.95)stats.filterChanges++;
    }
    const current=getComputedStyle($('#sidebar')).backdropFilter;
    if(previous!=null&&previous!==current)stats.filterChanges++;
    previous=current;
    raf=requestAnimationFrame(sample);
  }
  raf=requestAnimationFrame(sample);
  window.FX.stopSampling=()=>{cancelAnimationFrame(raf);return stats};
}

await withPlayer('--headless',async({evaluate:e,send,errors})=>{
  const run=async(expr,ms=0)=>{await e(expr+';true');if(ms)await wait(ms)};
  const until=async expr=>{
    for(let i=0;i<80;i++){
      if(await e('Boolean('+expr+')'))return;
      await wait(60);
    }
    throw Error('Timed out: '+expr);
  };
  const measure=async(label,action)=>{
    await run('('+sampleFrames.toString()+')()');
    await action();
    const s=await e('FX.stopSampling()');
    console.log(label,s.frames,'frames,',s.slow,'over 52 ms');
    assert.ok(s.frames>0);
    for(const key of ['dim','empty','missing','filterChanges'])assert.equal(s[key],0,label+' '+key);
  };
  const network=latency=>send('Network.emulateNetworkConditions',{offline:false,latency,downloadThroughput:-1,uploadThroughput:-1});
  await run('document.querySelector("[data-wn=close]")?.click()');
  for(const skin of ['liquid','agata','miku']){
    await run(`Custom.set({design:"${skin}",bgMode:"base"},false);
      FX.testSongs=FX.tracks.slice(0,12).map((t,i)=>({...t,release:{...t.release,image:{src:location.origin+
        (i===11?"/missing.png":"/brand.png")+"?test=${skin}-"+i+"-{size}"}}}));
      performance.clearResourceTimings();
      Player.playList(FX.testSongs);Player.pause()`,420);
    await until('$("#plCover").naturalWidth && $("#plCover").src.includes("-0-")');
    await measure(skin+' navigation',async()=>{
      for(const page of ['home','liked','albums','search','history','settings','wave','home']){
        await run('App.navigate("'+page+'",{q:"ночь"})',135);
      }
    });
    await network(245);
    for(const open of [false,true]){
      if(open){
        assert.equal(await e('performance.getEntriesByType("resource").some(r=>r.name.includes("800x800"))'),false);
        await run('App.openNowPlaying();document.querySelector("[data-liquid-mode=cover]").click()',600);
      }
      const label=skin+(open?' expanded':' dock');
      await measure(label+' delayed covers',async()=>{
        for(let i=1;i<=5;i++)await run('Player.playAt('+(open?i+5:i)+');Player.pause()',100);
        await wait(680);
        const id=open?10:5;
        await until('$("#plCover").src.includes("-'+id+'-")&&$("#liquidCover").src.includes("-'+id+'-")');
        if(open)await until('$("#liquidCover").src.endsWith("800x800")');
      });
      await measure(label+' resize',async()=>{
        for(const [width,height] of [[980,640],[1170,730],[1490,945],[1920,1080],[1440,900]]){
          await send('Emulation.setDeviceMetricsOverride',{width,height,mobile:false,deviceScaleFactor:1});
          await wait(90);
        }
        await wait(280);
      });
    }
    await network(0);
    await run('Player.playAt(11);Player.pause()',550);
    await until('$("#plCover").src.startsWith("data:image/") && $("#liquidCover").naturalWidth>0 && $("#liquidCover").src===$("#plCover").src');
    for(let i=0;i<5;i++){
      await run('App.closeNowPlaying()',70);
      await run('App.openNowPlaying()',90);
    }
    await run('App.closeNowPlaying()',500);
    assert.ok(await e('!NP.isOpen && $("#nowPlaying").classList.contains("hidden") && !document.body.matches(".np-open,.np-moving")'));
  }
  assert.deepEqual(errors,[]);
  console.log('PASS: navigation, delayed and broken artwork, resize, interrupted player transitions');
});
