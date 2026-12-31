// Windows / WebView2. Test the actual hit target at a stationary pointer and
// the dock's lifetime across minimize/restore using an isolated media library.
import {withPlayer} from './window.mjs';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';

await withPlayer(process.argv[2],async({send,evaluate:e,errors})=>{
  const mouse=(x,y)=>send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
  const run=async(expr,ms=0)=>{await e(expr+';true');if(ms)await wait(ms)};
  await run('App.navigate("home"); Player.playList(FX.tracks.slice(0,20))',700);
  for(const design of ['agata','liquid']){
    await run(`Custom.set({design:"${design}",scale:1,liquidRefraction:true,reduceMotion:false},false);App.navigate("home")`,1500);
    const getLens=()=>e('getComputedStyle(document.querySelector("#player")).backdropFilter');
    const before=await getLens();
    assert.equal(before,'none');
    assert.equal(await e('getComputedStyle(document.querySelector("#player")).transform'),'none');
    assert.ok(await e('(()=>{const p=document.querySelector("#player").getBoundingClientRect();return Math.abs(p.left+p.right-innerWidth-document.querySelector("#sidebar").getBoundingClientRect().right)<6})()'));
    for(const sel of ['.pl-cover','#plPlay','#plLike','.hh-wave .hh-action','.nav-item']){
      await mouse(8,390);await wait(400);
      const {x,y}=await e(`(()=>{
        const el=document.querySelector(${JSON.stringify(sel)});
        const r=el.getBoundingClientRect();
        const x=el.matches('.nav-item')?r.left+0.8:r.left+r.width/2;
        const y=el.matches('.nav-item')?r.top+r.height/2:r.bottom-0.8;
        const c=new AbortController();
        FX.hits={enters:0,leaves:0};
        el.addEventListener('pointerenter',()=>FX.hits.enters++,{signal:c.signal});
        el.addEventListener('pointerleave',()=>FX.hits.leaves++,{signal:c.signal});
        FX.stopHit=()=>{c.abort();return FX.hits};
        return {x,y};
      })()`);
      for(let i=0;i<24;i++){await mouse(x,y);await wait(25)}
      assert.deepEqual(await e('FX.stopHit()'),{enters:1,leaves:0},design+' '+sel);
    }
    await run(`FX.restore={minOpacity:1,replays:0,changes:0};
      FX.watcher=new MutationObserver(rs=>{FX.restore.changes+=rs.length});
      FX.watcher.observe(document.querySelector('#player'),{attributes:true,attributeFilter:['style'],childList:true});
      FX.entry=ev=>{if(ev.target.id==='view')FX.restore.replays++};
      document.addEventListener('animationstart',FX.entry,true);
      FX.watch=()=>{
        FX.restore.minOpacity=Math.min(FX.restore.minOpacity,Number(getComputedStyle(document.getElementById('view')).opacity));
        FX.raf=requestAnimationFrame(FX.watch);
      };
      FX.watch()`);
    // Exercise the same classes as the win:hidden handler even on headless runners.
    await run('document.body.classList.add("win-hidden","doc-hidden")',310);
    await run('document.body.classList.remove("win-hidden","doc-hidden");document.body.classList.add("win-restoring")',190);
    await run('document.body.classList.remove("win-restoring")',420);
    assert.equal(await getLens(),before,'lens replaced on restore');
    await run('document.getElementById("scroller").scrollTop=235',520);
    assert.equal(await getLens(),before,'lens replaced on scroll');
    await run('cancelAnimationFrame(FX.raf);FX.watcher.disconnect();document.removeEventListener("animationstart",FX.entry,true)');
    const results=await e('FX.restore');
    assert.deepEqual(results,{minOpacity:1,replays:0,changes:0},design);
    await run('Custom.set({liquidRefraction:false},false)',470);
    assert.doesNotMatch(await getLens(),/url\(/);
    await run('App.setPerformanceMode("eco")',300);
    assert.equal(await getLens(),'none');
    await run('App.setPerformanceMode("auto");Custom.set({liquidRefraction:true},false);document.getElementById("scroller").scrollTop=0',610);
    assert.equal(await getLens(),'none');
    console.log(design,results);
  }
  assert.ok(await e('Player.playing'));
  assert.deepEqual(errors,[]);
});
