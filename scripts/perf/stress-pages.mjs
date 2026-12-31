import {withPlayer} from './window.mjs';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
await withPlayer(process.argv[2]||'--headless',async({evaluate:e,send,errors})=>{
  const run=async(expr,ms=180)=>{await e(expr+';true');await wait(ms)};
  await run('document.querySelector("[data-wn=close]")?.click();Custom.set({design:"agata",scale:1},false);App.navigate("liked")',600);
  const perf=await e(`(()=>{
    const list=FX.tracks.slice(0,20);
    let events=0;
    Player.on('queue',()=>events++);
    for(let i=0;i<20;i++)Player.playList(list,i);
    Player.pause();
    const seen=document.querySelectorAll('.tr[data-track]').length;
    const q=Element.prototype.querySelector;
    let reads=0;
    Element.prototype.querySelector=function(s){if(s==='[data-play-icon]')reads++;return q.call(this,s)};
    const timings=[];
    try{
      for(let j=0;j<7;j++){
        const s=performance.now();
        for(let i=0;i<500;i++)Player.emit('state',{playing:false});
        timings.push(+(performance.now()-s).toFixed(1));
      }
    }finally{Element.prototype.querySelector=q}
    return {seen,events,reads,ms:timings.sort((a,b)=>a-b)[3]};
  })()`);
  console.log("perf",perf);
  assert.ok(perf.seen>0);
  assert.equal(perf.events,20);
  await wait(300);
  const routes=['popular','search','liked','albums','artists','playlists','history','wave','settings','equalizer','guide','games','recap','artist','release','playlist','home','visualizer'];
  const methods=['getCollectionIds','getLikedTrackIds','getLikedTracks','getReleases','getArtists','getPlaylists','getReleaseCredits','getRelease','getArtist','getPlaylist','getArtistTracks','popularTop','popularShelves','getTracks','listeningHistory','synthesisPlaylists','recommendations','popular','getWaves','personalWave','getRelatedTracks','waveContent','radio','getLyrics','search','quickSearch','autocomplete','getSubscription'];
  const bad=[];
  for(const kind of ['fail','empty','delay','normal']){
    const config=kind==='normal'?'':('FX.'+kind+'='+JSON.stringify(Object.fromEntries(methods.map(m=>[m,kind==='delay'?380:true]))));
    await run('FX.fail={};FX.empty={};FX.delay={};api.invalidate("");'+config,50);
    const start=errors.length;
    const summary=[];
    for(const route of routes){
      await run('App.navigate("'+route+'",{id:"11",q:"тест"})',kind==='delay'?21:230);
      const [cur,busy,txt,alert,blank,diff]=await e(`(()=>{const v=document.querySelector('#view');return [v.dataset.page,v.ariaBusy,v.innerText.slice(0,60),v.querySelector('[role=alert]')?.innerText.slice(0,80),!v.children.length,v.scrollWidth-v.clientWidth]})()`);
      if(cur!==route||blank||diff>3||kind!=='delay'&&(busy==='true'||alert?.match(/(undefined|.map|properties|function|.filter|null|.length)/i)))bad.push([kind,route,busy,txt,alert,diff]);
      if(alert)summary.push([route,alert.split('\n')[0]]);
    }
    await wait(800);
    console.log(kind,summary,'uncaught',errors.length-start,'final',await e('[App.route.view,document.querySelector("#view").dataset.page]'));
  }
  console.log('bad',bad,'errors',errors.slice(0,4));
  await run('App.navigate("home")',1000);
  for(let i=0;i<=4;i++){
    if(i>0)for(let k=0;k<2;k++)for(const r of ['liked','wave','history','search','artist','settings','home'])await run('App.navigate("'+r+'",{q:"test",id:"12"})',75);
    await wait(1200);
    await send('HeapProfiler.collectGarbage');
    const m=await send('Memory.getDOMCounters');
    const heap=await send('Runtime.getHeapUsage');
    console.log(i,'heap_MB',Math.round(heap.usedSize/1048576*10)/10,m,await e('[UI.Lists.size,App.history.length,document.querySelectorAll("*").length]'));
  }
  assert.equal(bad.length,0);
});
