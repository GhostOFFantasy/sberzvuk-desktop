// Isolated packaged-WebView test with a local catalogue. No personal data or network requests.
import {withPlayer} from './window.mjs';
import {setTimeout as wait} from 'node:timers/promises';
await withPlayer(process.argv[2],async({evaluate:e,send,errors})=>{
 const run=async (expr,ms=120)=>{await e(expr+';true');await wait(ms)};
 const click=s=>run('document.querySelector('+JSON.stringify(s)+').click()',210);
 await run('document.querySelector("[data-wn=close]")?.click();App.navigate("home")',480);
 await run('FX.tracks.slice(0,100).forEach(t=>t.playedAt=new Date(Date.now()-60000).toISOString())');
 await run('Player.playList(FX.tracks.slice(0,12),2)',350);await run('Player.pause();Player.seek(48)');
 const assert=(ok,where)=>{if(!ok)throw Error(where)};
 await run(`{
 const orig=zvuk.call;
 const now=new Date().toISOString();
 App.likes.artist=new Set(['111','112']);
 zvuk.call=async(method,...args)=>{
 if(method==='getRelatedTracks')return FX.tracks.slice(5,35);
 if(method==='getArtist')return {title:'Линии',releases:[{id:'4231',title:'Ток',date:now},{id:345,title:'Давно',date:'2005-01-01'}]};
 return orig(method,...args);
 };
 }`);
 await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
 await run('Custom.set({design:"miku",scale:1},false);App.navigate("home")',650);

 await click('[data-tool=extras]');
 await click('[data-extra=route]');await click('[data-go]');
 assert(await e('document.querySelectorAll(".hh-results .hh-song").length>2'),'route');
 await run('Player.shuffle=true');
 const routeIds=await e('[...document.querySelectorAll(".hh-results .hh-song")].map(el=>el.dataset.trackId)');
 await click('[data-result=play]');
 assert(await e('Player.shuffle===false'),'route shuffle');
 await run('Player.pause()');
 assert(JSON.stringify(routeIds)===JSON.stringify(await e('Player.queue.map(t=>String(t.id))')),'route order');
 await run('Player.playList(FX.tracks.slice(0,12),2)',350);
 await run('Player.pause();Player.seek(48)');
 await click('[data-tool=extras]');await click('[data-extra=radar]');
 assert(await e('document.querySelectorAll(".hx-list [data-view=release]").length===1'),'radar');
 await click('[data-extra=menu]');await click('[data-extra=past]');
 assert(await e('document.querySelectorAll(".hh-results .hh-song").length>0'),'past');
 await click('[data-extra=menu]');await click('[data-extra=sessions]');await click('[data-save]');
 assert(await e('!!document.querySelector("[data-resume]")'),'save');
 await click('[data-dismiss]'); await click('[data-tool=layout]');
 await click('[data-item=rack][data-shift="-1"]');
 await click('[data-dismiss]');await run('App.navigate("settings")');await run('App.navigate("home")',520);
 assert(await e('document.querySelector(".hh-lead").nextElementSibling.dataset.section==="rack"'),'order');
 await click('[data-tool=extras]');await click('[data-extra=sessions]');await click('[data-resume]');
 await run('Player.pause()');
 console.log('resume',await e('[Player.index,Player.queue.length,Player._position(),Player.source.title]'));
 assert(await e('Player.index===2&&Player.queue.length===12&&Player._position()>43'),'resume');
 await click('[data-tool=extras]');await click('[data-extra=sessions]');await click('[data-forget]');
 assert(await e('!document.querySelector("[data-resume]")'),'delete');
 await click('[data-dismiss]');await click('[data-tool=layout]');await click('[data-reset-layout]');await click('[data-dismiss]');
 await run('Custom.set({design:"liquid"},false);App.navigate("home")',540);
 await run('App.navigate("settings",{settingsTab:2})',440);await click('[data-cseg="design"][data-val="miku"]');

 assert(await e('document.body.dataset.skin==="miku" && !document.querySelector(".ns-looks").open'),'miku settings');
 await click('[data-cseg="design"][data-val="liquid"]');
 await run('App.navigate("home")',950);
 const glass=await e('["#sidebar","#player",".hh-week",".hh-deck"].map(s=>getComputedStyle(document.querySelector(s)).backdropFilter)');
 console.log('glass',glass);
 assert(glass.slice(1).every(f=>f==='none') && !glass[0].includes('url('),'no live filters on scrolling surfaces');
 assert(await e('document.body.matches(".glass-rim") && !document.querySelector("filter[id^=lgf]")'),'static glass edges');
 const rim=await e('getComputedStyle(document.querySelector("#player")).boxShadow');
 await run('Custom.set({liquidRefraction:false},false)',500);
 assert(await e('!document.body.matches(".glass-rim")') && await e('getComputedStyle(document.querySelector("#player")).boxShadow')!==rim,'disabled');
 await run('App.setPerformanceMode("eco",false)',300);
 assert(await e('getComputedStyle(document.querySelector("#sidebar")).backdropFilter==="none"'),'eco');
 await run('App.setPerformanceMode("auto",false)',150);
 await run('Custom.set({design:"miku",liquidRefraction:true},false);App.navigate("home")',520);
 const gallery=await e('document.body.dataset.gallery==="miku"');
 const paths=gallery?['1ppld1','e7dp7l','0p9zxj','gpj1pl'].map(id=>'gallery/'+id+'.jpg'):['themes/miku.jpg','home/1.jpg','home/2.jpg','home/3.jpg'];
 for(const path of paths){
   const [src,width]=await e('document.querySelector(".hh-object").decode().then(()=>{const img=document.querySelector(".hh-object");return [img.src,img.naturalWidth]})');
   assert(src.endsWith(path)&&width>=(gallery?1900:640),'artwork '+path);
   await click('[data-turn="1"]');
 }
 const themedIcon=id=>e('document.querySelector(".brand .nova-mark").getAttribute("src")==="assets/icons/'+id+'.svg" && !document.querySelector("[data-cseg=logoStyle]")');
 assert(await themedIcon('miku'),'Miku home icon');
 await run('Custom.set({design:"agata"},false);App.navigate("home")',550);
 assert(await themedIcon('agata'),'Agata home icon');
 assert(await e('document.body.classList.contains("design-agata")&&!document.querySelector("#player").style.backdropFilter'),'agata reset');
 assert(!errors.length,JSON.stringify(errors));
 console.log('PASS · extra mixes, history, radar, sessions, layout, transitions and lens');
});
