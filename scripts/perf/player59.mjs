// node scripts/perf/player59.mjs <локальный EXE>. Только тестовый профиль и WAV.
import {withPlayer} from './window.mjs';
import {setTimeout as wait} from 'node:timers/promises';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';

await withPlayer(process.argv[2],async({evaluate:e,send})=>{
  let count=0;
  const run=async(s,ms=120)=>{await e(s+';true');await wait(ms);};
  const nav=(v,p={})=>run('App.navigate('+JSON.stringify(v)+','+JSON.stringify(p)+')',460);
  const c=(s,ms)=>run('document.querySelector('+JSON.stringify(s)+').click()',ms);
  const check=async s=>{assert.equal(await e('Boolean('+s+')'),true,s);count++};
  async function until(s) {
    for(let i=0;i<100;i++){if(await e('Boolean('+s+')'))return;await wait(55)}
    throw Error('Таймаут '+s);
  }
  async function shot(name){
    if(!process.env.NOVA_SHOTS)return;
    const r=await send('Page.captureScreenshot',{format:'jpeg',quality:92});
    writeFileSync(join(process.env.NOVA_SHOTS,name+'.jpg'),Buffer.from(r.data,'base64'));
  }
  await run(`FX.list=()=>UI.Lists.get($('#view [data-list-root]').dataset.listRoot);
    FX.type=(s,t)=>{const a=$(s);a.focus();a.value=t;a.dispatchEvent(new Event('input',{bubbles:true}))};
    FX.q=()=>Player.queue.map(x=>x.id).join();
    FX.rows=()=>[...document.querySelectorAll('#view .tr')].filter(row=>{const r=row.getBoundingClientRect();return r.top>50&&r.bottom<=$('#player').getBoundingClientRect().top+1}).length;
    [FX.artists,FX.tracks,FX.releases,FX.playlists].forEach((xs,j)=>xs.forEach((v,i)=>{v.image={src:location.origin+'/'+['home-night.jpg','home-day.jpg','home-sky.jpg','home-mix.jpg','home-nova.png','brand.png'][(i+j)%6]}}))`);
  await send('Emulation.setDeviceMetricsOverride',{width:980,height:640,deviceScaleFactor:1,mobile:false});
  await nav('liked');
  // The list now scrolls behind the floating dock. Check actual rows at both ends.
  await check('FX.rows()>=5');
  await until('[...document.querySelectorAll("#view .tr .ti img")].slice(0,5).every(i=>i.naturalWidth>0)');
  await run('$("#scroller").scrollTop=$("#scroller").scrollHeight',320);
  await check('$("#view .tr[data-idx=\\"649\\"]").getBoundingClientRect().bottom<=$("#player").getBoundingClientRect().top');
  await run('$("#scroller").scrollTop=0',220);
  await c('#likedPlay');await until('Player.playing');
  await run('Player.playAt(21)');await until('Player.playing&&Player.index===21');
  await run('Player.pause();Player.seek(48.5)',350);
  await e('(async()=>{await Player.save();FX.saved=await Player.store.restore()})()');
  await check('FX.saved.source.trackPageKey===Player.source.trackPageKey&&Math.abs(FX.saved.pos-48.5)<.2');
  await shot('liked59');
  await run('FX.type("#likedFilter","дорога 21")');
  await run('$("#scroller").scrollTop=260');
  await c('.nav-item[data-view="liked"]');
  await check('$("#likedFilter").value==="дорога 21"&&$("#scroller").scrollTop>240');
  await nav('playlist',{id:'4001'});
  await check('FX.rows()>=5');
  await shot('playlist59');
  await run('Player.playList(FX.tracks.slice(0,5),1);Player.toggleShuffle();Player.playNext([FX.tracks[9],FX.tracks[9],FX.tracks[6]])');
  await check('Player.queue[1]!==Player.queue[2]&&Player.queue[1].id===Player.queue[2].id');
  await run('Player.toggleShuffle()');
  await check('Player.index===1 && FX.q()==="1000,1001,1009,1009,1006,1002,1003,1004"');
  await run('Player.toggleShuffle()');
  await check('FX.q().startsWith("1001,1009,1009,1006,")');
  await e('(async()=>{await Player.save();FX.saved=await Player.store.restore()})()');
  await check('FX.saved.priority.join()==="1,2,3"');
  await run('Player.next()');await until('Player.index===1&&Player.playing');
  await run('Player.toggleShuffle()');
  await check('Player.queue[Player.index+1].id==="1009" && Player.queue[Player.index+2].id==="1006"');
  await run('Player.pause();Player.seek(43);FX.old=FX.q()');
  await nav('search',{q:'Ночная дорога 7'});
  await c('.nd-best .nd-play');await until('Player.playing');
  await check('Player.queue.length===30 && Player.index===6 && Player.current.id==="1006"');
  await run('FX.best=FX.q()');
  await c('#toasts .toast-action',470);
  await check('FX.q()===FX.old&&!Player.playing&&Math.abs(Player.audio.currentTime-43)<.25');
  await c('#view [data-pane="tracks"]');
  await c('#searchTracks [data-idx="6"] [data-act="play-row"]');
  await check('FX.q()===FX.best&&Player.index===6');
  await shot('return59');
  await c('.nova-more button',340);
  await check('UI.Lists.get($("#searchTracks [data-list-root]").dataset.listRoot).tracks.length===60&&App.route.params.pane==="tracks"');
  await run('FX.fail.search=true');
  await c('.nova-more button',220);
  await check('$(".nova-more button").textContent.includes("Повторить")&&Player.queue.length===30');
  await run('FX.fail.search=false');
  await c('.nova-more button',340);
  await check('App.route.params.searchLimit===90');
  await run('FX.raw=zvuk.call;zvuk.call=async(k,...a)=>k==="search"?{tracks:FX.tracks.slice(0,90)}:FX.raw(k,...a)');
  await c('.nova-more button',280);
  await check('!$(".nova-more button")&&FX.list().tracks.length===90');
  await run('zvuk.call=FX.raw');
  await nav('history');
  await check('FX.list().tracks.length===100');
  await run('FX.fail.listeningHistory=true');
  await c('.nt-scope .nd-link');
  await check('FX.list().tracks.length===100&&$(".nt-scope .nd-link").textContent==="Повторить"');
  await run('FX.fail.listeningHistory=false');
  await c('.nt-scope .nd-link');
  await check('FX.list().tracks.length===200');
  await c('[data-range="30"]',480);
  await check('FX.list().tracks.length>600&&$(".nt-scope .nd-link").hidden');
  if(process.env.NOVA_SHOTS)await wait(6000);
  await shot('history59');
  await send('Emulation.setDeviceMetricsOverride',{width:784,height:512,deviceScaleFactor:1,mobile:false});
  await wait(140);
  await check('$(".nt-chart-toggle").offsetWidth>0&&!$(".nt-chart").offsetWidth&&FX.rows()>=1');
  await c('.nt-chart-toggle');
  await check('$(".nt-chart").offsetWidth>0');
  await send('Emulation.setDeviceMetricsOverride',{width:980,height:640,deviceScaleFactor:1,mobile:false});
  await nav('settings');
  for(const [text,field] of [['перевод','translate'],['цвет текста','tint'],['размер текста','size']]){
    await run('FX.type("#settingsFilter",'+JSON.stringify(text)+')');
    await check('!!$("[data-find=np-'+field+']")');
    if(field==='translate')await shot('settings59');
    await c('[data-find=np-'+field+']',580);
    await check('NP.isOpen&&NP.lyricsOn&&NpDetails.isOpen()&&!!$("#npOptions [data-nd='+field+']")');
    await c('#npOptions [data-nd=close]');await c('.np-close',550);
  }
  await run('FX.type("#settingsFilter","громкость")');
  await c('[data-find=dock-volume]');
  await check('["vol","plVolBtn"].includes(document.activeElement.id)');
  await run('FX.type("#settingsFilter","очередь")');
  await c('[data-find=dock-queue]');await check('App.panel==="queue"');
  await run('App.closePanel()');
  // Одинаковый трек, разные записи. Во второй половине первой версии — тишина.
  await e(`(async()=>{
    FX.make=async first=>{
      const bytes=await (await fetch(FX.wav)).arrayBuffer();
      const samples=new Int16Array(bytes,44);
      samples.fill(0,first?0:samples.length/2,first?samples.length/2:samples.length);
      return URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}));
    };
    FX.a=await FX.make(false);FX.b=await FX.make(true);
    FX.wave=async(url,key)=>{
      const raw=zvuk.call;
      try{
        zvuk.call=async(k,...a)=>k==='getStream'?{url,quality:'file',syncKey:key}:raw(k,...a);
        Player._prefetch.clear();
        Player.playList([FX.tracks[321]]);
        while(Player._loadingStream)await new Promise(r=>setTimeout(r,10));
      }finally{zvuk.call=raw}
    };
    await FX.wave(FX.a,'a');
    App.openNowPlaying();
    LiquidPlayer.setMode('cover');
    FX.shape=()=>TrackWaveform.request(()=>{}).bins;
  })()`);
  await until('$("#npSeek").dataset.waveState==="ready"');
  await check('FX.shape()[20]>0&&FX.shape()[850]===0');
  await wait(480);await shot('wave59');
  await e('FX.wave(FX.b,"b")');await until('$("#npSeek").dataset.waveState==="ready"');
  if(process.env.NOVA_SHOTS){await wait(500);await shot('second59')}
  await check('FX.shape()[20]===0&&FX.shape()[850]>0');
  await c('#liquidSettings',350);
  await c('#npOptions [data-style=line]');await check('!$("#npSeek").classList.contains("np-wave")');
  await c('#npOptions [data-style=wave]');await until('$("#npSeek").dataset.waveState==="ready"');
  await check('FX.shape()[20]===0&&FX.shape()[850]>0');
  // Имитируем ответы сервера с диапазонами байтов без выхода в интернет.
  await c('#npOptions [data-nd=close]');
  await e(`(async()=>{
    FX.bytes=await (await fetch(FX.a)).arrayBuffer();
    FX.fetch=window.fetch;FX.reads=0;
    FX.source=key=>{Player.stream={url:'http://zgs.localhost/s/123',syncKey:key,quality:'high'};Player.emit('stream',Player.stream)};
    window.fetch=async (url,options)=>{
      if(url!=='http://zgs.localhost/s/123')return FX.fetch(url,options);
      FX.reads++;
      if(FX.failBytes)return new Response('',{status:503});
      const [a,b]=options.headers.Range.slice(6).split('-').map(Number);
      const end=Math.min(b+1,FX.bytes.byteLength);
      return new Response(FX.bytes.slice(a,end),{status:206,headers:{'Content-Range':'bytes '+a+'-'+(end-1)+'/'+FX.bytes.byteLength}});
    };
    FX.source('range-test');
  })()`);
  await until('$("#npSeek").dataset.waveState==="ready"');
  await check('FX.reads===3&&FX.shape()[20]>0&&FX.shape()[850]===0');
  await run('FX.failBytes=true;FX.source("unavailable")');
  await until('$("#npSeek").dataset.waveState==="unavailable"');
  await check('!FX.shape()&&FX.reads===4&&Player.playing');
  await run('Player.seek(42);FX.source("range-test")');
  await until('$("#npSeek").dataset.waveState==="ready"');
  await check('FX.reads===4&&FX.shape()[20]>0&&Player._position()>=42');
  await run('FX.source("cancel");TrackWaveform.stop()',950);
  await check('FX.reads===4');
  await run('window.fetch=FX.fetch');
  console.log('OK',count,'проверок прохода 59');
});
