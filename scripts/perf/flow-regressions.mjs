// Run against the packaged player with a disposable profile and fixture.js.
import {withPlayer} from './window.mjs';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';

await withPlayer(process.argv[2],async({evaluate:e,send})=>{
  const run=async (expr,ms=120)=>{await e(expr+';true');await wait(ms)};
  const until=async expr=>{
    for(let i=0;i<100;i++){if(await e('Boolean('+expr+')'))return;await wait(65)}
    throw Error(expr);
  };

  // Same WebView storage, different demo accounts, including an unowned old list.
  await run('localStorage.setItem("zg.searches",JSON.stringify(["unowned"]))');
  assert.deepEqual(await e('App.recentSearches()'),[]);
  const search=async q=>{
    await run('document.querySelector("#searchInput").value='+JSON.stringify(q)+
      ';document.querySelector("#searchInput").dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",cancelable:true}))',300);
  };
  await search('first');
  await search('second');
  assert.deepEqual(await e('App.recentSearches()'),['second','first']);
  await run('App.navigate("search",{})',450);
  await run('document.querySelector(".nd-recents [data-forget]").click()');
  assert.deepEqual(await e('App.recentSearches()'),['first']);
  await send('Page.addScriptToEvaluateOnNewDocument',{source:`(()=>{
    const fixture=Object.getOwnPropertyDescriptor(window,'zvuk');
    Object.defineProperty(window,'zvuk',{configurable:true,set(z){
      fixture.set(z);
      z.auth.state=async()=>({authorized:true,demo:false,profile:{id:sessionStorage.getItem('test-owner'),name:'Demo'}});
    }});
  })()`});
  async function as(id) {
    await e('sessionStorage.setItem("test-owner",'+JSON.stringify(id)+')');
    await send('Page.reload',{ignoreCache:true});
    await wait(600);
    await until('window.App?.route && App.profile?.id==='+JSON.stringify(id));
    await run('App.navigate("search",{})',420);
  }
  await as('second-account');
  assert.ok(!await e('document.querySelector(".nd-recents").textContent.includes("first")'));
  await search('personal');
  await run('App.navigate("search",{})',400);
  await run('document.querySelector(".nd-recents [data-act=clear-searches]").click()');
  assert.deepEqual(await e('App.recentSearches()'),[]);
  await as('demo');
  assert.deepEqual(await e('App.recentSearches()'),['first']);

  // Count distinct events emitted to the journal. Ordinary resume and a stream
  // quality change must keep the original event, even with multiple saves.
  await run('FX.saved=new Set();zvuk.recap.localUpsert=async ev=>{FX.saved.add(ev.id);return true};'+
    'App.navigate("settings",{settingsTab:1});Player.playList(FX.tracks.slice(0,10))',650);
  await until('Player.playing && Player.audio.currentTime>0.1');
  await run('Player.pause();Player.seek(25)',320);
  assert.equal(await e('FX.saved.size'),1);
  await run('Player.play()',480);
  for(const q of ['high','high','mid','flac']){
    await run('document.querySelector("[data-act=quality][data-q='+q+']").click()',480);
    await until('Player.playing && Player.audio.currentTime>=24.9');
    assert.equal(await e('Player.quality'),q);
  }
  await run('Player.pause()',250);
  assert.equal(await e('FX.saved.size'),1);
  await run('Player.next()',550);
  await run('Player.pause()',200);
  assert.equal(await e('FX.saved.size'),2);

  await send('Emulation.setDeviceMetricsOverride',{width:980,height:640,deviceScaleFactor:1,mobile:false});
  for(const design of ['agata','liquid']){
    await run('Custom.set({design:'+JSON.stringify(design)+',scale:1.25},false);App.navigate("wave")',750);
    for(const provider of ['zvuk','nova']){
      await run('document.querySelector("[data-provider-choice='+provider+']").click()',340);
      const geometry=await e(`(()=>{
        const rect=s=>document.querySelector(s).getBoundingClientRect();
        return [rect('.nf-play').bottom,rect('.fd-caption').top,rect('.fd-caption').bottom,
          rect('.fd-summary').top,rect('.fd-summary').bottom,rect('#player').top,rect('.nf-stage').bottom];
      })()`);
      const [play,caption,end,summary,bottom,dock,card]=geometry;
      assert.ok(play<caption && end<=summary && bottom<=card && bottom<dock,design+' '+provider+' '+geometry);
    }
    await run('App.navigate("settings",{settingsTab:1})',620);
    const tabs=await e(`(()=>{const n=document.querySelector('#view nav');return [n.clientWidth,n.scrollWidth]})()`);
    assert.ok(tabs[1]<=tabs[0]+1,design+' tabs '+tabs);
    await run('document.querySelector("[data-act=quality][data-q=high]").click()',420);
    assert.ok(await e(`(()=>{
      const bars=document.querySelector('.ns-bars'),r=document.createRange();
      r.selectNodeContents(document.querySelector('#qualityNote'));
      return Number(getComputedStyle(bars).opacity)<.2 ||
        r.getBoundingClientRect().right<=bars.getBoundingClientRect().left;
    })()`),design+' quality note');
  }
  console.log('PASS · account search history, quality and listen count, both compact layouts');
});
