// node scripts/perf/navigation.mjs <путь-к-exe>
// Изолированный профиль. Изменяем только генератор данных из fixture.js.
import { withPlayer } from './window.mjs';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';

await withPlayer(process.argv[2], async ({ evaluate: e }) => {
  let checks = 0;
  async function check(condition) {
    assert.equal(await e('Boolean(' + condition + ')'), true, condition);
    checks++;
  }
  async function until(condition) {
    for (let i = 0; i < 80; i++) {
      if (await e('Boolean(' + condition + ')')) return;
      await wait(50);
    }
    throw Error(condition);
  }
  async function navigate(page) {
    await e('App.navigate("' + page + '");true');
    await until('App.route.view==="' + page + '" && $("#view").ariaBusy!=="true"');
    const alert = await e('$("#view [role=alert]")?.textContent?.trim()');
    if (alert) throw Error(page + " — " + alert);
    checks++;
  }
  await navigate('settings');
  await e(`api.invalidate('');
    FX.log.length=0;
    FX.firstList=()=>UI.Lists.get($('#view [data-list-root]').dataset.listRoot);
    FX.setFilter=value=>{let i=$('#ndFind');i.focus();i.value=value;i.dispatchEvent(new Event('input',{bubbles:true}))};
    true`);
  await navigate('liked');
  await check('FX.firstList().tracks.length===650 && !FX.log.includes("getTracks")');
  await navigate('history');
  await navigate('liked');
  await check('FX.log.filter(k=>k==="getLikedTracks").length===1');
  await e('FX.legacy=true;api.invalidate("");true');
  await navigate('albums');
  await navigate('liked');
  await check('FX.firstList().tracks.length===650 && FX.log.includes("getLikedTrackIds") && FX.log.includes("getTracks")');
  await navigate('settings');
  // Запрос уже ушёл. Пока он в пути, убираем трек из избранного.
  await e(`FX.legacy=false;api.invalidate('');
    const originalCall=zvuk.call;
    zvuk.call=async(k,...args)=>{
      if(k==='getLikedTracks' && !FX.stale){
        FX.stale=FX.tracks.slice();
        await new Promise(resolve=>FX.resume=resolve);
        return FX.stale;
      }
      if(k==='unlike'){
        FX.tracks.pop();
        return true;
      }
      return originalCall(k,...args);
    };
    App.navigate('liked');true`);
  await until('FX.resume');
  await e('App.toggleLike("track",FX.stale.at(-1).id)');
  await e('FX.resume();true');
  await until('$("#view").ariaBusy!=="true"');
  await check('!App.likes.track.has(FX.stale.at(-1).id) && FX.firstList().tracks.length===649');
  await e(`api.invalidate('');
    zvuk.call=async(k,...args)=>{
      if(k==='popularShelves')await new Promise(resolve=>FX.fill=resolve);
      return originalCall(k,...args);
    };true`);
  await navigate('popular');
  await until('FX.fill');
  await check('FX.fill && $(".nd-overview .tr") && $("[data-section=charts] .skel")');
  await e(`FX.setFilter('дорога 1');FX.found=$('.nd-matches [data-list-root]');true`);
  await check('FX.found && !$(".nd-matches").hidden');
  await e('FX.fill();true');
  await until('$("[data-section=charts] .card[data-id]")');
  await check('FX.found.isConnected && $("#ndFind").value==="дорога 1" && document.activeElement===$("#ndFind")');
  await check('!$(".nd-matches").hidden && $(".nd-empty").hidden');
  await navigate('settings');
  await e('FX.fill=null;api.invalidate("");true');
  await navigate('popular');
  await e('$("[data-pane=charts]").click();FX.setFilter("плейлист 14");true');
  await until('FX.fill');
  await check('$(".nd-empty").hidden && !$("[data-section=charts]").hidden');
  await e('FX.fill();true');
  await until('$("[data-section=charts] .card[data-id]")');
  await check('[...document.querySelectorAll("[data-section=charts] .card:not([hidden])")].map(c=>c.dataset.id).join(",")==="4013"');
  await navigate('settings');
  await e('FX.fill=null;api.invalidate("");true');
  await navigate('popular');
  await until('FX.fill');
  await navigate('albums');
  await e('FX.fill();true');await wait(150);
  await check('App.route.view==="albums" && !$(".nd-popular")');
  await e('zvuk.call=originalCall;FX.fail.popularShelves=true;api.invalidate("");true');
  await navigate('popular');
  await until('$("[data-section=charts] [data-act=reload-view]")');
  await check('$(".nd-overview .tr")');
  await e('FX.fail.popularShelves=false;$("[data-section=charts] [data-act=reload-view]").click();true');
  await until('$("[data-section=charts] .card[data-id]")');
  // Пауза, свёрнутое окно и сокращение движения останавливают декоративный слой.
  await navigate('albums');
  await e(`document.body.classList.replace('seek-style-line','seek-style-glow');
    FX.light=()=>document.querySelector('#seek').getAnimations({subtree:true}).filter(a=>a.animationName==='seekSweep');
    Player.playList(FX.tracks.slice(0,5));true`);
  await until('Player.playing && Player.audio.currentTime>0.15 && FX.light().length');
  await check('FX.light()[0].playState==="running"');
  for (const mode of ['reduce-motion','win-hidden']) {
    await e('document.body.classList.add("'+mode+'");true');
    await check('!FX.light().some(a=>a.playState==="running")');
    await e('document.body.classList.remove("'+mode+'");true');
  }
  await e('Player.pause();true');
  await until('!Player.playing && document.body.classList.contains("paused")');
  await check('!FX.light().some(a=>a.playState==="running")');
  console.log('OK', checks, 'проверок загрузки и навигации');
});

