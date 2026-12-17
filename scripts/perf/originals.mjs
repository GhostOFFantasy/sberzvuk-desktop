// node scripts/perf/originals.mjs <EXE>. Изолированный профиль, без запросов к каталогам.
import {withPlayer} from './window.mjs';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';

await withPlayer(process.argv[2],async({evaluate:e,send})=>{
  let checks=0;
  const run=code=>e(code+';true');
  const test=async expr=>{assert.equal(await e('!!('+expr+')'),true,expr);checks++;};
  const until=async expr=>{
    for(let i=0;i<100;i++){if(await e('!!('+expr+')'))return;await wait(80);}
    throw Error(expr);
  };
  await run('App.navigate("settings",{settingsTab:1})');
  await until('$("#ovSettings")');
  await test('!Originals.active() && $("#ovSettings").hidden');
  await run("FX.catalogCalls=0;zvuk.originals=async()=>{FX.catalogCalls++;return {source:{tracksStorages:[{urlTemplate:'raw.githubusercontent.com/fcensor-data/FkCensorData_01/refs/heads/main/tracks/%%',trackIds:[1,{id:2,durationMs:180000}]}]},meta:{1:{title:FX.tracks[0].title,artists:[FX.artists[0].title],duration:180000},2:{title:'Тестовый трек',artists:['Исполнитель']}},saved:1}}");
  await run("FX.raw=zvuk.call;zvuk.call=async(k,...args)=>k==='originalAudio'?{original:'catalog',url:FX.bad?'blob:http://tauri.localhost/missing':FX.wav,quality:'original'}:FX.raw(k,...args)");
  await run('$("[data-ov-setting=enabled]").click()');
  await until('Originals.audioChoice(FX.tracks[0])');
  await test('FX.catalogCalls===1 && !$("#ovSettings").hidden');
  await test('!Originals.audioChoice({...FX.tracks[0],duration:196})');
  await test('!Originals.audioChoice({...FX.tracks[0],artists:[FX.artists[1]]})');
  await test('!Originals.audioChoice({...FX.tracks[0],title:FX.tracks[0].title+" live"})');
  await run('Player.playList(FX.tracks.slice(0,3))');
  await until('Player.playing && Player.audio.currentTime>.15');
  await test("Player.stream.original==='catalog' && Player.current.id===FX.tracks[0].id");
  await run('Player.pause();Player.seek(23);Originals.versions(Player.current)');
  await run('$$(".ov-choice")[1].click()');
  await until('Player.stream&&!Player.stream.original&&!Player._restorePosition');
  await test('Player.audio.paused && Math.abs(Player.audio.currentTime-23)<.35 && Player.index===0');
  await e('(async()=>{const data=await (await fetch(FX.wav)).blob();await Originals.importAudio(Player.current,new File([data],"test.wav",{type:"audio/wav"}));return true})()');
  await until("Player.stream?.original==='file'&&!Player._restorePosition");
  await test('Math.abs(Player.audio.currentTime-23)<.35 && !Player.playing');
  await test('Originals.syncKey(Player.current.id).startsWith("nova-file-")');
  assert.equal(await e('(async()=>Math.abs((await zvuk.sync.prepare(Player.current.id)).duration-180)<.1)()'),true);checks++;
  await run('Originals.init()');
  await test("Originals.audioChoice(Player.current)?.kind==='file'");
  await run('Player.play()');await until('Player.audio.currentTime>23.1');
  await run('Originals.versions(Player.current);document.querySelector(".ov-dialog .ov-chip").click()');
  await run('document.querySelector(".ov-dialog .ov-chip").click()');
  await until("Player.stream?.original==='catalog' && !Player._restorePosition && !Originals.settings.files[Player.current.id]");
  await test('Player.audio.currentTime>=23 && Player.playing');
  await run('FX.bad=true;Player.playList(FX.tracks.slice(0,2))');
  await until('Player.stream&&!Player.stream.original&&Player.playing&&Player.audio.currentTime>.1');
  await test('Player.index===0 && Player.current===Player.queue[0] && Player.queue.length===2');
  await run('FX.bad=false;Player.pause();Originals.versions(Player.current);$(".ov-choice").click()');
  await until('Player.stream?.original==="catalog"');
  await run('$("[data-ov-setting=enabled]").click()');
  await until('Player.stream&&!Player.stream.original');
  await test('!Originals.active()&&!Player.playing');
  await run('App.navigate("liked")');await until('$(".tr .more-btn")');
  await run('$(".tr .more-btn").click()');
  await test('[...$$(".ctx .mi")].some(b=>b.textContent.includes("Выбрать версию"))');
  await run('closeMenu();Originals.versions(FX.tracks[0]);$(".ov-choice").click()');
  await until('$("#ovSettings")');
  await test('App.route.view==="settings" && $("[data-ov-setting=enabled]").offsetWidth');
  await run('$("[data-ov-setting=enabled]").click()');
  await until('Originals.audioChoice(FX.tracks[0])');
  for(const width of [980,1440]){
    await send('Emulation.setDeviceMetricsOverride',{width,height:width===980?640:900,deviceScaleFactor:1,mobile:false});
    await run('$("#ovSettings details").open=true;Originals.versions(FX.tracks[0])');
    await wait(400);
    await test('$(".ov-dialog").scrollWidth<=$(".ov-dialog").clientWidth+2 && $(".ov-dialog").getBoundingClientRect().bottom<=innerHeight');
    await test('$("#ovSettings").scrollWidth<=$("#ovSettings").clientWidth+2');
    await run('$(".ov-exit").click()');
  }
  await run('$("[data-ov=scan]").click()');
  await until('$(".ov-counts")');
  await test('Originals.recover([FX.tracks[0].id,FX.tracks[1].id],[FX.tracks[1]])[0]?.restored');
  await run('$(".ov-exit").click();$("[data-ov=catalog]").click();$$(".ov-choice")[1].click()');
  await until('Player.current?.id==="nova-fc-2" && Player.playing');
  await run('Player.pause();FX.log.length=0;$("#plLike").click()');
  await test('Originals.isPinned("nova-fc-2") && !App.likes.track.has("nova-fc-2") && $("#plLike").classList.contains("liked")');
  await test('FX.log.every(m=>!/^(like|unlike|addTracksToPlaylist)$/.test(m))');
  await run('Originals.init()');
  await until('Originals.audioChoice(Player.current)');
  await test('Originals.withPinned([])[0].id==="nova-fc-2"');
  await run('App.navigate("liked")');
  await until('$(".tr [data-id=nova-fc-2]")');
  await test('$(".tr [data-id=nova-fc-2]").classList.contains("liked")');
  await run('$(".tr [data-id=nova-fc-2]").click()');
  await until('!Originals.isPinned("nova-fc-2") && !$(".tr [data-id=nova-fc-2]")');
  await test('!Originals.withPinned([]).length && FX.log.every(m=>!/^(like|unlike)$/.test(m))');
  await run('App.navigate("settings",{settingsTab:1})');
  await until('$("#ovSettings")');
  await run(`FX.before=zvuk.originals;
    zvuk.originals=async()=>{
      const data=await FX.before();
      return {...data,feeds:{
        legacy:[{id:"1",url:"https://raw.githubusercontent.com/Hazzz895/FckCensorData/refs/heads/main/tracks/1"}],
        aliases:[{id:"1",title:"Старое имя",artists:[FX.artists[0].title],durationMs:180000}]
      }};
    };
    FX.swapMode=1;FX.primary=zvuk.call;
    zvuk.call=async(k,...args)=>k==="originalAudio"&&FX.swapMode&&args[0].includes("fcensor-data/")
      ?{original:"catalog",url:"blob:http://tauri.localhost/failed-first",quality:"original"}:FX.primary(k,...args);
    $("[data-ov=update]").click()`);
  await until('Originals.stats?.reserve===1');
  await test('Originals.stats.records===2 && Originals.stats.aliases===1');
  await run('$("[data-ov=sources]").click()');
  await test('$$(".ov-choice").length===2 && $(".ov-foot").textContent.includes("SpotifyLibertyDB")');
  await run('$(".ov-exit").click();$("[data-ov=catalog]").click();$(".ov-input").value="staroe imya";$(".ov-input").dispatchEvent(new Event("input"))');
  await test('$$(".ov-choice").length===1');
  await run('$(".ov-exit").click();FX.log.length=0;Player.playList(FX.tracks.slice(0,2))');
  await until('Player.playing&&Player.stream?.syncKey?.includes("Hazzz895")');
  await test('Player.index===0 && Player.current.id===FX.tracks[0].id && Player.queue.length===2');
  await test('Originals.audioChoice(Player.current).provider==="legacy" && !FX.log.includes("getStream")');
  await run('Player.seek(13);Player.pause();FX.swapMode=0;Originals.versions(Player.current);[...$$(".ov-choice")].find(b=>b.querySelector("strong").textContent==="FkCensorData").click()');
  await until('Player.stream?.syncKey?.includes("fcensor-data/") && !Player._restorePosition');
  await test('!Player.playing && Math.abs(Player.audio.currentTime-13)<.4');
  // The common fixture is a repeating beat; an acoustic reference needs unique events in both windows.
  await e(`(async()=>{
    const signal=new AbortController().signal;
    const beat=await OriginalProbe.reference(Player.current,signal);
    FX.beatMatch=OriginalProbe.compare(beat,beat);
    const bytes=await (await fetch(FX.wav)).arrayBuffer();
    const dv=new DataView(bytes);let seed=121234;
    for(let i=0;i<8000*55;i++){
      if(i%932===0)seed=seed*48271%2147483647;
      const sample=Math.sin(i/8000*(300+seed%600))*((seed%100)/100)*Math.sin(i%932/932*Math.PI);
      dv.setInt16(44+i*2,Math.round(sample*29000),true);
    }
    FX.fingerprint=URL.createObjectURL(new Blob([bytes],{type:"audio/wav"}));
    const prior=zvuk.call;zvuk.call=async(k,...args)=>['originalAudio','getStream'].includes(k)?{url:FX.fingerprint}:prior(k,...args);
    return true;
  })()`);
  console.log('repeating pattern',await e('FX.beatMatch'));
  await run('Originals.versions(Player.current);[...$$(".ov-choice")].find(b=>b.textContent.includes("Сравнить по звуку")).click()');
  await test('$(".ov-summary").textContent.includes("Пар для проверки")');
  await run('$(".ov-dialog .ov-chip").click()');await until('$(".ov-summary").textContent.includes("Проверено")');
  console.log('result',await e('$(".ov-summary").textContent'));
  await test('$(".ov-summary").textContent.includes("Совпадений 1") && !Player.playing');
  await run('URL.revokeObjectURL(FX.fingerprint)');
  await run('$(".ov-exit").click()');
  console.log('OK',checks);
});
