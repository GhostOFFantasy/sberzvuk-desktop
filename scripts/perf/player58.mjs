// Windows WebView fixture. Exercise the real packaged renderer without a personal account.
import {withPlayer} from './window.mjs';
import {setTimeout as wait} from 'node:timers/promises';
import {writeFileSync as put} from 'node:fs';
import assert from 'node:assert/strict';
await withPlayer(process.argv[2],async({evaluate:e,send})=>{
 let n=0;
 const run=s=>e(s+';true'),check=async s=>{assert.ok(await e('!!('+s+')'),s);n++};
 const until=async s=>{for(let k=0;k<110;k++){if(await e('!!('+s+')'))return;await wait(95)}throw Error(s)};
 const shot=async n=>{if(process.env.NOVA_SHOTS)put(process.env.NOVA_SHOTS+'/'+n+'.jpg',Buffer.from((await send('Page.captureScreenshot',{format:'jpeg',quality:90})).data,'base64'))};
 await run(`FX.drag=()=>{
   const area=document.elementFromPoint(Math.floor(innerWidth*.29),18);
   const send=(el,y,button)=>!el.dispatchEvent(new MouseEvent("mousedown",{bubbles:true,cancelable:true,clientY:y,button,detail:1}));
   return [area?.id,area?.className,send(area,18,0),send(area,18,2),send($("#searchInput"),18,0)];
 }`);
 const drag=async name=>{
   const info=await e('FX.drag()'); console.log('drag',name,info);
   assert.deepEqual(info.slice(-3),[true,false,false]);n++;
 };
 await run(`FX.t=FX.tracks.slice(0,4).map((t,i)=>({...t,release:{...t.release,image:{src:location.origin+'/brand.png?'+i,palette:i%2?'#155aff,#08090a':'#d13a67,#271a20'}}}));Player.playList(FX.t)`);
 await until('Player.playing && Player.audio.currentTime>.25 && $("#plCover").naturalWidth && $("#plCover").src.endsWith("?0")');
 await check('$("#plEq i").getAnimations().length>0');
 await run('FX.prev=$("#plCover");Player.playAt(1)');
 await check('$("#plCover").naturalWidth>0');
 await until('$("#plCover").src.endsWith("?1")&&$("#plCover").naturalWidth>0');
 await check('FX.prev!==$("#plCover") && $("#plCover").src.endsWith("?1")');
 await run('Player.playAt(2);Player.playAt(3);Player.playAt(0)');
 await until('Player.playing && $("#plCover").naturalWidth && Player.index===0 && $("#plCover").src.endsWith("?0")');
 await check('$("#plCover").src.endsWith("?0")');
 await run('Player.pause()');await wait(100);
 await check('getComputedStyle($("#plEq")).display==="none"');
 await run('Player.play()');await until('Player.playing');
 const frames=await e(`(async()=>{const p=$("#nowPlaying"),out=[];$(".pl-cover").click();const start=performance.now();do{out.push([Number(getComputedStyle(p).opacity),getComputedStyle($("#app")).visibility]);await new Promise(requestAnimationFrame)}while(performance.now()-start<650);return out})()`);
 console.log('transition',frames.length,frames.slice(0,5),frames.at(-1));
 assert.ok(frames.every(([o,v],i)=> (!i||o>=frames[i-1][0]-.01)&&(o>.99||v==='visible')));n++;
 await check('NP.isOpen && $("#nowPlaying").getBoundingClientRect().width>0');
 await drag('player');
 await run('$("[data-liquid-mode=lyrics]").click()');
 await until('$("#npLyrics .ln.cur")');await wait(530);
 await run('$("#liquidSettings").click()');await wait(570);
 await check('$("#npOptions [data-nd=tint]").getAttribute("aria-checked")==="true"');
 await check('$("#npSeek").classList.contains("np-wave")');
 console.log('tint',await e('[getComputedStyle($("#npLyrics .ln.cur")).color,getComputedStyle($("#npLyrics .np-progress")||$("#npLyrics .ln.cur")).backgroundImage]'));
 await run('FX.tint=$("#nowPlaying").style.getPropertyValue("--np-lyric");$("#npOptions [data-style=line]").click()');
 await check('!$("#npSeek").classList.contains("np-wave")&&$("#npOptions [data-style=line]").getAttribute("aria-pressed")==="true"');
 await check('getComputedStyle($("#npSeek .fill")).maskImage==="none"');
 await check('$("#npOptions").scrollWidth<=$("#npOptions").clientWidth+1');
 await shot('line');
 await run('$("#npOptions [data-nd=tint]").click()');
 await check('!$("#nowPlaying").classList.contains("np-tint")&&!JSON.parse(localStorage.getItem("zg.npOptions")).wave');
 await run('$("#npOptions [data-nd=tint]").click();$("#npOptions [data-style=wave]").click();$("#npOptions [data-nd=close]").click();Player.playAt(1)');
 await until('Player.index===1 && $("#npLyrics .ln.cur")');await wait(580);
 await check('FX.tint!==$("#nowPlaying").style.getPropertyValue("--np-lyric")');
 await check('getComputedStyle($("#npSeek .fill")).maskImage!=="none"');
 await shot('wave');
 await drag('lyrics');
 await run('$(".np-close").click()');await wait(120);await run('$(".pl-cover").click()');await wait(580);
 await check('NP.isOpen && getComputedStyle($("#nowPlaying")).opacity==="1"');
 await run('$(".np-close").click()');await wait(520);
 await check('!NP.isOpen && $("#nowPlaying").classList.contains("hidden")');
 for(const name of ['home','settings','search','liked','albums','playlists','artists','equalizer']){
  await run('App.navigate("'+name+'")');await wait(230);
  await check('!$("#view").querySelector(".error-box")');await drag(name);
 }
 console.log('OK',n);
});
