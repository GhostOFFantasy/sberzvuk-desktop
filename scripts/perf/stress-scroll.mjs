import {withPlayer} from './window.mjs';
import {setTimeout as wait} from 'node:timers/promises';
const measure=async()=>{
 const root=document.querySelector('#scroller');
 const frames=[],long=[],obs=new PerformanceObserver(l=>long.push(...l.getEntries().map(i=>i.duration)));
 obs.observe({type:'longtask'});
 const max=Math.min(1200,root.scrollHeight-root.clientHeight);
 let first,last;
 await new Promise(done=>requestAnimationFrame(function tick(t){
   first??=t;
   if(last)frames.push(t-last);last=t;
   const p=(t-first)/3400;
   root.scrollTop=max*(.5-.5*Math.cos(p*4*Math.PI));
   if(p<1)requestAnimationFrame(tick);else done()
 }));
 obs.disconnect();
 const elapsed=last-first;
 frames.sort((a,b)=>a-b);
 return {range:max,frames:frames.length,fps:Math.round(1000*frames.length/elapsed),p95:Math.round(frames[Math.floor(frames.length*.95)]),over32:frames.filter(t=>t>32).length,over50:frames.filter(t=>t>50).length,long:long.length,filters:document.querySelectorAll('filter[id^=lgf]').length};
};
await withPlayer(process.argv[2]||'--headless',async({evaluate:e,send,errors})=>{
 await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
 await e('document.querySelector("[data-wn=close]")?.click();Player.playList(FX.tracks.slice(0,20));true');await wait(480);
 for(const d of ['liquid','agata','miku','liquid']){
   for(const route of (d==='liquid'?['home','liked','history']:['home'])){
     await e('Custom.set({design:'+JSON.stringify(d)+',scale:1,liquidRefraction:true},false);App.navigate('+JSON.stringify(route)+');true');
     await wait(920);
     const v=await e('('+measure.toString()+')()');
     console.log(d,route,JSON.stringify(v));
     if(v.range<=0 || !v.frames)throw Error('Недостаточно содержимого для замера '+route);
   }
 }
 console.log('errors',errors.length);
});
