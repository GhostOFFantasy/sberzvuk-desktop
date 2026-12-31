// Run against the packaged player with the disposable profile from window.mjs.
import {withPlayer} from './window.mjs';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';

await withPlayer(process.argv[2],async({evaluate:e,send})=>{
  const run=async (expr,ms=90)=>{await e(expr+';true');await wait(ms)};
  const button=s=>'document.querySelector('+JSON.stringify(s)+')';
  const click=s=>run(button(s)+'.click()');
  const provider=id=>click('[data-provider-choice='+id+']');
  const filter=(id,val)=>click('[data-filter='+id+'][data-val='+val+']');
  const profile='.fd-tools [data-ft=profile]';
  const configure='.fd-tools [data-ft=configure]';
  const reset='[data-ft=reset-selection]';
  await run('document.querySelector("[data-wn=close]")?.click();App.navigate("wave")',550);
  await provider('nova');
  assert.equal(await e(button(profile)+'.disabled'),true);

  // The fixture has no signed-in backend. Keep the actual controls and player events.
  await run(`
    MyFlow.state.ready=true;
    MyFlow.refresh=async()=>{};
    MyFlow.change=async patch=>{
      Object.assign(MyFlow.state.prefs,patch);
      window.dispatchEvent(new CustomEvent('zg:flow'));
    };
    MyFlow.change({mode:'auto',novelty:50,private:false});
    Player.playList(FX.tracks.slice(0,5));
  `,600);
  await run(`
    Player.pause();
    FX.original=Player.current;
    FX.starts=[];
    Player.startEndless=async src=>FX.starts.push([src.provider,src.params.opts]);
  `);
  assert.equal(await e(button(profile)+'.hidden'),false);
  await click(profile);
  assert.ok(await e('!!document.querySelector("dialog.flow-dialog[open] [data-flow-study]")'));
  await click('dialog.flow-dialog .ft-x');
  await click(configure);
  assert.equal(await e('document.querySelectorAll("[data-fd-mode]").length'),6);
  for(const id of ['favorites','discover','past','same','surprise','auto']){
    const s='[data-fd-mode='+id+']';
    await click(s);
    assert.equal(await e('MyFlow.state.prefs.mode'),id);
    assert.equal(await e(button(s)+'.getAttribute("aria-pressed")'),'true');
    assert.equal(await e('document.querySelector(".fd-balance").hidden'),id==='discover');
  }
  await run(`{
    const r=document.querySelector('#ft-balance');
    r.value=75;r.dispatchEvent(new Event('input'));r.dispatchEvent(new Event('change'));
  }`);
  assert.equal(await e('MyFlow.state.prefs.novelty'),75);
  assert.equal(await e('document.querySelector(".fd-balance output").textContent'),'75%');
  await provider('zvuk');
  assert.equal(await e(button(profile)+'.hidden'),true);
  await click(reset);
  await filter('mood','calm');
  await filter('genres','rock');
  await filter('genres','indie');
  await filter('lang','russian');
  await filter('pop','rare');
  const opts={energy:0.15,fun:0.5,language:'russian',popularity:0,genres:['rock','indie']};
  assert.deepEqual(await e('UI.waveOptions()'),opts);
  await provider('nova');
  assert.equal(await e('document.querySelector("#ft-balance").value'),'75');
  await click(reset);
  assert.equal(await e('MyFlow.state.prefs.novelty'),50);
  assert.deepEqual(await e('UI.waveOptions()'),opts);
  await run('MyFlow.change({private:true})');
  assert.ok(await e('document.querySelector(".fd-personal").hidden && !document.querySelector(".fd-unavailable").hidden'));
  await run('MyFlow.change({private:false})');
  assert.ok(await e('FX.original===Player.current && !Player.playing && !FX.starts.length'));
  await click('.fd-start');
  await provider('zvuk');
  await click('.fd-start');
  assert.deepEqual(await e('FX.starts'),[['nova',{}],['zvuk',opts]]);
  await filter('genres','rock');
  assert.deepEqual(await e('UI.waveOptions().genres'),['indie']);
  await filter('genres','any');
  assert.ok(await e('!UI.waveOptions().genres'));
  await click(reset);
  assert.deepEqual(await e('UI.waveOptions()'),{});
  await run(button(configure)+'.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');
  assert.ok(await e('document.querySelector("#fd-settings").hidden && !document.querySelector(".nf-stage").hidden'));

  // Switching away while the profile is loading must not open it on the other tab.
  await provider('nova');
  await run('MyFlow.refresh=()=>new Promise(resolve=>FX.finish=resolve)');
  await click(profile);
  await provider('zvuk');
  await run('FX.finish()');
  assert.equal(await e('!!document.querySelector("dialog.flow-dialog[open]")'),false);

  for(const design of ['agata','liquid']){
    await send('Emulation.setDeviceMetricsOverride',{width:980,height:640,deviceScaleFactor:1,mobile:false});
    await run('Custom.set({design:'+JSON.stringify(design)+',scale:1.25},false)',550);
    if(await e('document.querySelector("#fd-settings").hidden'))await click(configure);
    for(const id of ['nova','zvuk']){
      await provider(id);
      const overlaps=await e(`(()=>{
        const top=document.querySelector('#player').getBoundingClientRect().top;
        return [...document.querySelectorAll('.fd-page button,.fd-balance,.fd-chips')].filter(el=>{
          const r=el.getBoundingClientRect();
          return r.width && (r.bottom>top+1||el.scrollWidth>el.clientWidth+1);
        }).map(el=>el.textContent.trim());
      })()`);
      assert.deepEqual(overlaps,[],design+' '+id+' '+overlaps);
    }
  }
  console.log('PASS · Nova modes, slider, profile visibility, filters, reset, playback and compact controls');
});
