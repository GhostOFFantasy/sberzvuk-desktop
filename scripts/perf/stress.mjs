// node scripts/perf/stress.mjs --headless
// Каждая группа работает с собственным пустым профилем и локальным каталогом.
import {withPlayer} from './window.mjs';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
const mode=process.argv[2]||'--headless';

await withPlayer(mode,async({evaluate:e})=>{
  const run=async(expr,ms=180)=>{await e(expr+';true');await wait(ms)};
  await run(`document.querySelector('[data-wn=close]')?.click();window.clickEntity=(kind,id)=>{
    const b=document.createElement('button');b.dataset.act='play-entity';b.dataset.kind=kind;b.dataset.id=id;document.querySelector('#view').append(b);b.click();b.remove()};
    const original=window.zvuk.call;
    window.zvuk.call=async(method,...a)=>{
      if(method==='getCollectionIds')return {...await original(method,...a),artists:Array.from({length:1103},(_,i)=>''+(i+1))};
      if(method==='getArtistsShort')return a[0].map(id=>({...FX.artists[0],title:'Артист '+id,id}));
      return original(method,...a)
    };
    api.invalidate('');App.navigate("artists")`,850);
  const out={};
  out.artistCount=await e('document.querySelectorAll("#view .grid .card").length');
  await run('App.navigate("home");FX.delay.getRelease=600;clickEntity("release","11")',70);
  await run('clickEntity("playlist","12")',900);
  out.lastClick=await e('Player.source?.collectionKey');
  await run('FX.delay.getWaves=450;clickEntity("wave","19")',70);
  await run('Player.playList([FX.tracks[0]],0,{kind:"list",title:"latest"})',750);
  out.wave=await e('Player.source.title');
  await run('clickEntity("release","55")',50);
  await run('Player.pause()',850);
  out.paused=await e('Player.audio.paused');
  await run('FX.delay={};FX.fail.waveContent=true;clickEntity("wave","20")',300);
  out.falseSuccess=await e('document.querySelector("#toasts").innerText.includes("Включена волна")');
  await run('Player.pause();FX.fail={};App.navigate("liked")',500);
  await run('document.querySelector(".tr[data-track] .n").click()',380);
  out.playing=await e('document.querySelector(".tr.playing [data-play-icon]")?.dataset.iconState');
  await run('Player.pause()',160);
  out.pauseIcon=await e('document.querySelector(".tr.playing [data-play-icon]")?.dataset.iconState');
  console.log(out);assert.deepEqual(out,{artistCount:1103,lastClick:'playlist:12',wave:'latest',paused:true,falseSuccess:false,playing:'pause',pauseIcon:'play'});
});
await withPlayer(mode,async({evaluate:e})=>{
  const run=async(expr,ms=200)=>{await e(expr+';true');await wait(ms)};
  await run('document.querySelector("[data-wn=close]")?.click();App.navigate("liked")',500);
  const out={};
  await run('FX.delay.getStream=500;document.querySelector(".tr[data-track] .n").click()',45);
  out.wasLoading=await e('Player._loadingStream');
  await run('Player.pause()',80);
  out.pauseDuringLoad=await e('document.querySelector(".tr.playing [data-play-icon]")?.dataset.iconState');
  await wait(600);
  out.paused=await e('Player.audio.paused');
  await run(`FX.delay={};const oldCall=zvuk.call;FX.offline=true;
    zvuk.call=async(k,...a)=>{if(k==='getStream'&&FX.offline)throw Object.assign(Error('simulated outage'),{code:'NETWORK'});return oldCall(k,...a)};
    Player.playList(FX.tracks.slice(0,20),4);Player.seek(31);`);
  out.waiting=await e('Player.waitingForNetwork');
  await run('Player.pause();FX.offline=false;window.dispatchEvent(new Event("online"))');
  out.cancelled=await e('Player.audio.paused&&!Player.waitingForNetwork');
  await run('FX.offline=true;Player.play();Player.seek(56)');
  await run('FX.offline=false;window.dispatchEvent(new Event("online"))',600);
  out.resumed=await e('Player.playing&&Math.abs(Player.audio.currentTime-56)<2');
  await run('Player.pause();Player.seek(38);Player.playNext([FX.tracks[4],FX.tracks[4]]);Player.toggleShuffle();Player.save()',450);
  out.snapshot=await e(`(async()=>{
    const result=await Player.store.restore();
    const ids=items=>items.map(t=>t.id).join(',');
    return !!result&&ids(result.queue)===ids(Player.queue)&&ids(result.original)===ids(Player.original)&&result.priority.join(',')==='1,2'&&Math.abs(result.pos-38)<1&&result.index===Player.index
  })()`);
  await run('FX.delay.getStream=65; for(let i=0;i<75;i++){Player.playAt(i%15)} Player.pause()',570);
  out.rapid=await e('Player.audio.dataset.trackId===String(Player.queue[14].id)&&Player.audio.paused&&!Player._loadingStream');
  await run('Player.playList(FX.tracks.slice(0,8),1,{kind:"list"},false);Player.pause()',320);
  await run('Player.seek(22);Player.setQuality("flac");Player.setQuality("mid");Player.setQuality("high");Player.pause()',500);
  out.swaps=await e('Player.audio.paused&&Math.abs(Player.audio.currentTime-22)<1');
  console.log(out);assert.deepEqual(out,{wasLoading:true,pauseDuringLoad:'play',paused:true,waiting:true,cancelled:true,resumed:true,snapshot:true,rapid:true,swaps:true});
});
await withPlayer(mode,async({evaluate:e})=>{
  const run=async(expr,ms=200)=>{await e(expr+';true');await wait(ms)};
  await run('document.querySelector("[data-wn=close]")?.click();Custom.set({design:"liquid",scale:1},false);App.navigate("home")',650);
  await run('Player.shuffle=true;document.querySelector("[data-tool=duet]").click()',650);
  const desired=await e('Array.from(document.querySelectorAll(".hh-results .hh-song"),el=>el.dataset.trackId)');
  assert.equal(desired.length,24);
  await run('document.querySelector("[data-result=play]").click()',500);
  assert.deepEqual(await e('Player.queue.map(x=>String(x.id))'),desired);
  assert.equal(await e('Player.shuffle'),false);
  await run('Player.pause();Player.repeat="off";App.openNowPlaying()',1100);
  const check=async (expected)=>{
    const actual=await e('["#liquidPrevCard","#liquidNextCard"].map(s=>document.querySelector(s)?.disabled)');
    assert.deepEqual(actual,expected)
  }
  await check([true,false]);
  await run('Player.cycleRepeat()');
  await check([false,false]);
  await run('Player.cycleRepeat()');
  await check([true,false]);
  await run('Player.playAt(Player.queue.length-1);Player.pause()');
  await check([false,true]);
  await run('Player.addToQueue(FX.tracks[0])');
  await check([false,false]);
  await run('Player.undoQueue()');
  await check([false,true]);
  await run('Player.cue(FX.tracks.slice(0,4),3,0,{kind:"wave",fetchMore:async()=>[]})');
  await check([false,true]);
  console.log('PASS · duet with shuffle, repeat, end of wave, queue & undo on Liquid full player')
});
