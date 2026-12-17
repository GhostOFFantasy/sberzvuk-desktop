// Запуск: node scripts/perf/flow-idle.mjs путь-к-сборке.exe
// Считаем реальную отрисовку, не привязывая проверку к модели GPU или частоте монитора.
import {withResonance} from './window.mjs';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';

await withResonance(process.argv[2],async({evaluate:e})=>{
  const run=async (expr,ms=120)=>{await e(expr+';true');if(ms)await wait(ms)};
  const click=(s,ms)=>run('document.querySelector('+JSON.stringify(s)+').click()',ms);
  const act=(s,ms)=>click('.rs-app [data-do="'+s+'"]',ms);
  const until=async (expr,ms=14000)=>{
    const end=Date.now()+ms;
    while(Date.now()<end){if(await e('Boolean('+expr+')'))return;await wait(80)}
    throw Error('Время ожидания истекло для '+expr);
  };
  const mode=s=>until('Views._pulse?.metrics?.()?.mode==="'+s+'"',28000);
  await run('Custom.set({design:"agata",reduceMotion:false},false);Player.playList(FX.tracks.slice(0,20))',700);
  for(const design of ['agata','liquid']){
    await run('Custom.set({design:"'+design+'"},false);App.navigate("visualizer")',700);
    await click('#vizStage .vz-gear');await click('#vizStage [data-vv=off]');await click('#vizStage [data-vclose]',1200);
    const snapshot='[Viz._frames,Player.audio.currentTime,document.getAnimations().filter(a=>a.playState==="running"&&a.effect.getTiming().iterations===Infinity).map(a=>a.animationName)]';
    const a=await e(snapshot);await wait(1200);const b=await e(snapshot);
    assert.deepEqual(b[2],[],design);
    assert.equal(b[0],a[0],design);
    assert.ok(b[1]>a[1]+.5&&await e('Player.playing'),design);
    console.log(design,'off',b);
    await run('App.navigate("home")',480);
  }
  // Наблюдение работает только в одноразовом профиле этого теста.
  function observe(){
    const gl=WebGL2RenderingContext.prototype,clear=gl.clear;
    const ctx=CanvasRenderingContext2D.prototype,clearRect=ctx.clearRect;
    FX.draw={gl:0,road:0};
    gl.clear=function(...args){
      // Несколько проходов освещения в одном кадре считаются один раз.
      if(this.canvas.closest?.('.rs-app')&&(args[0]&this.COLOR_BUFFER_BIT)&&FX.draw.t!==document.timeline.currentTime){
        FX.draw.t=document.timeline.currentTime;
        FX.draw.gl++;
      }
      return clear.apply(this,args);
    };
    ctx.clearRect=function(...args){
      if(this.canvas.classList?.contains('rs-road'))FX.draw.road++;
      return clearRect.apply(this,args);
    };
    // Включаем проверку цвета, который получает шейдер каждой модели.
    const names=new WeakMap(),loc=gl.getUniformLocation;
    FX.uniform={};
    gl.getUniformLocation=function(p,k){
      const u=loc.call(this,p,k);
      if(u&&(k==='amber'||k==='revision'))names.set(u,k);
      return u;
    };
    for(const k of ['uniform1f','uniform3f','uniform3fv']){
      const original=gl[k];
      gl[k]=function(u,...v){
        if(names.has(u)&&this.canvas.closest?.('.rs-app'))FX.uniform[names.get(u)]=k==='uniform3fv'?[...v[0]]:v;
        return original.call(this,u,...v);
      };
    }
  }
  await e('('+observe.toString()+')()');
  async function frames(label){
    await run('FX.draw={gl:0,road:0};FX.since=performance.now()',1300);
    const {gl,road,ms}=await e('({...FX.draw,ms:performance.now()-FX.since})');
    console.log(label,gl,road,ms);
    return {gl,road,ms};
  }
  await run('App.navigate("resonance")',1200);await mode('menu');
  await until('FX.uniform.amber && FX.uniform.revision');
  await act('quality2',700);
  const menu=await frames('menu');assert.ok(menu.gl>0&&menu.gl<=menu.ms*.033+2,JSON.stringify(menu));
  await act('looks',800);
  await e('import("./resonance/agata-look.js").then(m=>{FX.look=m;return true})');
  for(let i=0;i<4;i++)for(const glow of [false,true]){
    await run('FX.look.choose('+i+','+glow+')',210);
    const {amber,revision}=await e('FX.uniform');
    const rgb=await e('FX.look.colors['+i+']');
    assert.ok(rgb.every((x,j)=>Math.abs(x-amber[j])<.0001),JSON.stringify({i,amber,rgb}));
    assert.equal(revision[0],Number(glow));console.log('shader',i,glow,amber,revision[0]);
  }
  await click('[data-ready]',450);
  await run('FX.segment=document.querySelector(".rs-app [data-param=part]");FX.segment.value="-2";FX.segment.dispatchEvent(new Event("input",{bubbles:true}))');
  await act('full');await mode('play');const playing=await frames('play');assert.ok(playing.gl&&playing.road);
  await act('pause',560);await mode('pause');
  const paused=await frames('pause');assert.equal(paused.gl+paused.road,0);
  await act('resume');await mode('play');const resumed=await frames('resume');assert.ok(resumed.gl&&resumed.road);
  await act('pause');await act('menu');await act('exit',600);
  assert.equal(await e('document.querySelectorAll(".rs-app").length'),0);
  console.log('OK');
});
