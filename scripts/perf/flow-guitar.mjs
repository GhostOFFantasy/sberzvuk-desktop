// Публичные элементы управления и настоящая сцена EXE. Синтетическая
// фонограмма с тихим тактом. Тестовый профиль, WebView2 заглушён.
import {withResonance} from './window.mjs';
import {arrangement,begin} from './score.mjs';
import {setTimeout as wait} from 'node:timers/promises';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';

function init(){
  const url=FX.srcURL,old=zvuk.call;
  zvuk.call=(op,...args)=>op==='getStream'?Promise.resolve({url,quality:'high'}):old(op,...args);
  localStorage.setItem('nova.res.settings',JSON.stringify({part:-2,level:1,quality:2,dance:1}));
  localStorage.setItem('nova.agata065.light',JSON.stringify({index:0,glow:true}));
  FX.issues=[];
  for(const name of ['warn','error']){
    const original=console[name];
    console[name]=(...args)=>{
      const s=args.map(v=>String(v instanceof Error?v.stack:v)).join(' ');
      if(/Shader Error|контекст|Модель Агаты|Сцена недоступна|WebGL.*INVALID/i.test(s))FX.issues.push(s.slice(0,200));
      original.apply(console,args);
    };
  }
  performance.clearResourceTimings();
  Player.playList([{...FX.tracks[0],...FX.round.current,title:'Ночная смена',artist:'Агата'}]);
  App.navigate('resonance');
}
function sample(){
  let last;
  const rows=FX.series=[];
  function frame(t){
    const g=Views._pulse?.metrics?.();
    if(!g||g.mode!=='play')return;
    if(g.stage&&last!==g.stage){
      const {arm,gripError,power,force,light,lensFX}=g.stage;
      rows.push({t,visual:g.visual,arm,gripError,power,force,light,shot:g.camera,blend:lensFX.transit});
      last=g.stage;
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
await withResonance(process.argv[2],async({evaluate:e,send})=>{
  const m='Views._pulse?.metrics?.()';
  async function until(expr,ms=12500){
    const end=Date.now()+ms;
    while(!await e('!!('+expr+')')){
      if(Date.now()>end)throw Error('Таймаут '+expr+' '+JSON.stringify(await e('['+m+',FX.issues,document.querySelector(".rs-box")?.innerText]')));
      await wait(60);
    }
  }
  const action=async(name,delay=115)=>{
    await e(`document.querySelector('.rs-app [data-do="${name}"]').click()`);
    await wait(delay);
  };
  const still=async name=>{
    if(!process.env.NOVA_SHOTS)return;
    const jpeg=await send('Page.captureScreenshot',{format:'jpeg',quality:94});
    writeFileSync(join(process.env.NOVA_SHOTS,'show-'+name+'.jpg'),Buffer.from(jpeg.data,'base64'));
  };
  async function shortcut(){
    for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,code:'KeyB',key:'B',windowsVirtualKeyCode:66,modifiers:10});
    await wait(160);
  }
  await e(`(()=>{const TAU=Math.PI*2,hz=n=>440*2**((n-69)/12);
    (${begin.toString()})((${arrangement.toString()})('groove',0,44100,2),83045);
    (${init.toString()})();})()`);
  await until(m+'?.stage?.loaded&&Player.audio.readyState>1');
  assert.equal((await e(m)).style,'guitar');
  assert(!await e('Object.hasOwn(JSON.parse(localStorage.getItem("nova.res.settings")),"dance")'));
  await still('menu');
  await action('settings');
  await action('camera');
  assert((await e(m)).steady);
  await still('setting');
  for(const q of [0,1,3,2]){
    await action('quality'+q,290);
    const g=await e(m);
    assert.equal(g.quality,q);assert(g.stage?.loaded);
  }
  await action('done');await shortcut();assert(!(await e(m)).steady);
  await action('concert');
  await until(m+'?.mode==="play"',35000);
  await e('('+sample.toString()+')()');
  await until(m+'.visual>3.1');await still('neck');
  await until(m+'.visual>5.28');await still('pick');
  await until(m+'.visual>7.72');await still('quiet');
  await until(m+'.visual>9.52');await still('look');
  const data=await e('FX.series'),shots=[...new Set(data.map(s=>s.shot))];
  const max=k=>Math.max(...data.map(x=>Math.abs(x[k])));
  const low=data.filter(x=>x.visual>7.24&&x.visual<8.28),hot=data.filter(x=>x.power>.71);
  const mean=(a,f)=>a.reduce((s,n)=>s+f(n),0)/a.length;
  const tint=x=>x.light[0]-x.light[2];
  const result={shots,frames:data.length,fps:Math.round((data.length-1)*1000/(data.at(-1).t-data[0].t)),blends:data.filter(s=>s.blend>0).length,
    miss:max('gripError'),stroke:max('arm'),force:max('force'),cool:mean(low,tint),warm:mean(hot,tint),
    rest:mean(low,x=>Math.abs(x.arm)),active:mean(hot,x=>Math.abs(x.arm))};
  console.log('SHOW',JSON.stringify(result));
  assert(shots.length>=4&&result.blends>10&&result.miss<.002);
  assert(result.warm>.3&&result.cool<-.25&&result.active>result.rest+.01);
  assert(result.force>.35&&result.stroke>.03);
  await shortcut();assert((await e(m)).steady);
  const fixed=(await e(m)).stage.lensFX.eye;
  await e("(()=>{const s=document.querySelector('.rs-watch input');s.value=16;s.dispatchEvent(new Event('input',{bubbles:true}))})()");
  await until(m+'.visual>16.12');
  assert.deepEqual((await e(m)).stage.lensFX.eye,fixed);
  await action('pause');
  const paused=await e(m);
  assert.equal(paused.mode,'pause');await wait(380);
  assert.deepEqual((await e(m)).stage,paused.stage);
  await action('menu');await shortcut();
  await action('full');
  await until(m+'?.mode==="play"',30000);
  await wait(1140);
  assert((await e(m)).stage?.loaded);
  await still('game');
  await action('pause');await action('menu');
  assert.deepEqual(await e('FX.issues'),[]);
  assert.deepEqual(await e("performance.getEntriesByType('resource').filter(a=>/resonance\\/(sugar|singer|director|venue|agata)\\.js/.test(a.name)).map(a=>a.name)"),[]);
  await action('exit');await wait(270);
  assert(!await e('document.querySelector(".rs-app")!=null'));
  await e("document.body.classList.add('reduce-motion');App.navigate('resonance');true");
  await until(m+'?.stage?.loaded');
  const idle=await e(m);
  await wait(340);
  assert.deepEqual((await e(m)).stage,idle.stage);
  await action('settings');
  assert(await e("document.querySelector('.rs-app [data-do=camera]').disabled"));
  await action('done');await action('exit');
  console.log('PASS menu / quality / concert / seek / pause / shortcut / road / exit / reduced');
});
