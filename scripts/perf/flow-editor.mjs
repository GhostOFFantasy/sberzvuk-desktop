// WebView2 regression suite with an isolated test profile and deterministic music.
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {withPlayer} from './window.mjs';

await withPlayer(process.argv[2],async({send,evaluate:e,errors})=>{
  const run=async (code,ms=200)=>{ await e(code+';true'); await wait(ms) };
  const click=sel=>run(`document.querySelector(${JSON.stringify(sel)}).click()`);
  const nav=name=>run(`App.navigate(${JSON.stringify(name)})`,600);
  await run('document.querySelector("[data-wn=close]")?.click()');
  await nav('settings');
  assert.equal(await e('Verse.mode()'),'line');
  await click('.ns nav button:nth-child(4)');
  const selected=()=>e('document.querySelector("[data-verse-mode][aria-pressed=true]")?.dataset.verseMode');
  assert.equal(await selected(),'line');
  await click('[data-verse-mode=auto]');
  await nav('home');
  await nav('settings');
  assert.equal(await selected(),'auto');
  await click('[data-verse-mode=line]');
  // Simulate state notifications only. No account, native writes or network required.
  await run('window.showFlow=(p)=>{MyFlow.state.ready=true;Object.assign(MyFlow.state.prefs,p);window.dispatchEvent(new CustomEvent("zg:flow"))};showFlow({mode:"past",novelty:65})');
  await nav('home');
  assert.match(await e('document.querySelector(".ft-home-line").textContent'),/Ностальгия.+65%/);
  await click('[data-ft=modes]');
  assert.equal(await e('document.querySelectorAll("#menuLayer [role=menuitem]").length'),6);
  await run('closeMenu()');
  await click('.hh-flow-link');
  assert.equal(await e('document.querySelectorAll(".ft-grid [data-mode]").length'),6);
  await run('showFlow({mode:"discover"})');
  assert.ok(await e('document.querySelector("#ft-balance").disabled && document.querySelector("#ft-balance").value==="100"'));
  await run('showFlow({private:true})');
  assert.ok(await e('document.querySelector(".ft-grid").hidden'));
  await run('showFlow({mode:"auto",private:false})');
  assert.equal(await e('document.querySelector("#ft-balance").value'),'65');
  assert.equal(await e('document.querySelector(".nf-detail").textContent'),'Без фильтров');
  await click('.nf-tune');
  await click('.nf-tray [data-ft=editor]');
  assert.ok(await e('document.activeElement.matches(".ft-head h2")'));
  await click('.ft-filters summary');
  await click('[data-key=mood][data-val=calm]');
  await click('[data-act=wave-genre][data-val=rock]');
  assert.ok(await e('!Player.playing && UI.waveOptions().genres.includes("rock")'));
  await click('[data-ft=unfilter]');
  assert.equal(await e('Object.keys(UI.waveOptions()).length'),0);
  for(const design of ['agata','liquid']){
    await run(`Custom.set({design:"${design}",scale:1},false);App.navigate("wave")`,750);
    for(const [width,height] of [[1440,900],[980,640],[1920,1080]]){
      await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
      await wait(400);
      const geometry=await e(`(()=>{
        const rect=sel=>document.querySelector(sel).getBoundingClientRect();
        const deck=rect('.nf-deck'),play=rect('#waveOrb'),dock=rect('#player');
        const s=document.querySelector('#scroller');
        return {centre:Math.abs(play.left+play.right-deck.left-deck.right),
          overflow:s.scrollWidth-s.clientWidth,
          controls:[...document.querySelectorAll('.ft-grid button, .ft-head button')].filter(b=>b.scrollWidth-b.clientWidth>1).length,
          dock:dock.left>=0&&dock.right<=innerWidth+1&&dock.bottom<=innerHeight+1};
      })()`);
      assert.ok(geometry.centre<2&&geometry.overflow<2&&geometry.controls===0&&geometry.dock,JSON.stringify({design,width,geometry}));
    }
  }
  assert.deepEqual(errors,[]);
  console.log('OK · lyrics, quick settings, privacy, filters and centred wave in two themes at three resolutions');
});
