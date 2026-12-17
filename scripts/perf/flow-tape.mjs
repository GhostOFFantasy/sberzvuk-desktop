// Проверяем трёхмерную кассету, передачу обложек, паузу и резервный вывод.
import assert from 'node:assert/strict';
import {withPlayer} from './window.mjs';
import {setTimeout as wait} from 'node:timers/promises';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';

await withPlayer(process.argv[2],async({evaluate:e,send,errors})=>{
  const run=async(x,t=180)=>{await e(x+';true');if(t)await wait(t)};
  const shot=async n=>{
    if(!process.env.NOVA_SHOTS)return;
    const {data}=await send('Page.captureScreenshot',{format:'jpeg',quality:92});
    writeFileSync(join(process.env.NOVA_SHOTS,'tape-'+n+'.jpg'),Buffer.from(data,'base64'));
  };
  const nav=(v,t)=>run('App.navigate("'+v+'")',t);
  const c=(s,ms)=>run('document.querySelector('+JSON.stringify(s)+').click()',ms);
  async function ready(mode){
    for(let i=0;i<100;i++){
      const state=await e('document.querySelector(".ns-tape")?.dataset.renderer');
      if(state){
        if(state!==mode)console.log('renderer',state,JSON.stringify(await e('FX.tape')));
        assert.equal(state,mode);return;
      }
      await wait(100);
    }
    throw Error('Нет изображения кассеты');
  }
  function observe(){
    const Real=window.Worker;
    const s=FX.tape={draw:0,n:0,finish:0,failure:[],peak:0,inflight:0,images:0};
    FX.native=!!Real&&!!window.OffscreenCanvas&&!!HTMLCanvasElement.prototype.transferControlToOffscreen;
    window.Worker=class extends Real{
      constructor(url,o){
        const tape=String(url).endsWith('nova-tape-worker.js');
        if(tape&&FX.deny)throw Error('Тест резервного режима');
        super(url,o);
        if(tape){
          s.n++;this.tape=true;
          this.addEventListener('error',e=>s.failure.push(e.message));
          this.addEventListener('message',e=>{
            if(e.data.type==='ready')s.prefiltered=e.data.prefiltered;
            if(e.data.type==='failed')s.failure.push(e.data.message);
            if(e.data.type==='drawn'){s.draw++;s.inflight--}
          });
        }
      }
      postMessage(data,...args){
        if(this.tape&&data.type==='frame'){
          s.peak=Math.max(s.peak,++s.inflight);
          s.frameTime=data.clock;s.size=data.size;
          for(const face of data.faces){
            if(face.image)s.images++;
            if(face.id===data.active)s.name=face.record.name;
          }
        }
        super.postMessage(data,...args);
      }
      terminate(){if(this.tape)s.finish++;super.terminate()}
    };
  }
  await nav('liked',600);await e('('+observe.toString()+')()');
  await run('Custom.set({design:"agata",scale:1,reduceMotion:false},false);FX.tracks.forEach((v,i)=>{v.release.image={src:location.origin+(i%2?"/home-day.jpg":"/home-night.jpg")}});Player.playList(FX.tracks.slice(0,20))',700);
  const native=await e('FX.native');
  const expected=native?'worker':'webgl';
  const inspect=async name=>{const state=await e('FX.tape');console.log(name,JSON.stringify(state));return state};
  const frameCount=async(ms=1300)=>{
    const a=await e('FX.tape.draw');await wait(ms);return (await e('FX.tape.draw'))-a;
  };
  await nav('home',420);await ready(expected);await wait(1000);await shot('agata');
  const start=await inspect('start');
  if(native){
    assert.equal(start.n,1);assert.ok(start.images>=1);
    if(typeof DecompressionStream!=='undefined')assert.equal(start.prefiltered,true);
    const count=await frameCount();console.log('playing',count);assert.ok(count>0&&count<=86);
  }
  await c('[data-studio=deck]',1200);await shot('studio');
  const moved=await inspect('studio');assert.equal(start.n,moved.n);
  if(native){
    const bay=await e('(()=>{const el=document.querySelector(".ns-studio .ns-prop");return [el.clientWidth,el.clientHeight]})()');
    assert.deepEqual(moved.size.slice(0,2),bay);assert.notDeepEqual(moved.size,start.size);
  }
  await run('Player.next();Player.next();Player.next()',1600);await shot('next');
  if(native)assert.ok(await e('Player.current.title===FX.tape.name&&Math.abs(Player.audio.currentTime-FX.tape.frameTime)<.3'));
  await c('.ns-studio [data-key=close]',550);
  await c('#player .pl-cover',880);
  if(native)assert.equal(await frameCount(640),0);
  await c('.np-close',550);if(native)assert.ok(await frameCount(540)>0);
  await run('Player.pause()',2500);
  if(native)assert.equal(await frameCount(620),0);
  await run('Player.seek(75);Player.play()',680);
  if(native)assert.ok(await e('FX.tape.frameTime>74'));
  await run('Custom.set({design:"liquid"},false)',1450);await ready(expected);await shot('liquid');
  await run('Custom.set({reduceMotion:true},false)',550);
  if(native)assert.equal(await frameCount(600),0);
  await nav('liked',580);
  const final=await inspect('left');
  assert.equal(final.n,final.finish);assert.ok(final.peak<=1);assert.deepEqual(final.failure,[]);
  await run('FX.deny=true;Custom.set({reduceMotion:false},false)');
  await nav('home',720);await ready('webgl');await wait(800);
  await shot('fallback');
  await nav('liked',520);
  assert.deepEqual(errors,[]);console.log('OK');
});
