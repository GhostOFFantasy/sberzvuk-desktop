// Переход на страницу исполнителя. Запускать через node с путём к тестовому EXE.
import assert from 'node:assert/strict';
import {withPlayer} from './window.mjs';
import {setTimeout as wait} from 'node:timers/promises';

await withPlayer(process.argv[2],async({evaluate:e,send,errors})=>{
  const run=async(x,t=100)=>{await e(x+';true');if(t)await wait(t)};
  const ready=async x=>{
    for(let i=0;i<100;i++){if(await e('Boolean('+x+')'))return;await wait(55)}
    throw Error('Нет ожидаемого состояния '+x);
  };
  const best='.nd-best.ax-card .ax-open';
  const shelf='.shelf .ax-card[data-id="2002"] .ax-open';
  const select=s=>'document.querySelector('+JSON.stringify(s)+')';
  const click=(s,t)=>run(select(s)+'.click()',t);
  const search=async(s=best)=>{
    await run('App.navigate("search",{q:"Певица 1"})');
    await ready(select(s));
    await run(select(s)+'.scrollIntoView({block:"center",inline:"center",behavior:"instant"})',220);
    await ready(select(s)+'.parentElement.querySelector("img")?.naturalWidth');
  };
  const clean=async page=>{
    await ready('App.route.view==="'+page+'" && !document.querySelector(".ax-flight,.ax-arriving,#view[aria-busy=true]")');
    if(page==='artist'){
      assert.ok(await e('document.querySelector(".ax-profile img")?.naturalWidth>0'));
      assert.equal(await e('getComputedStyle(document.querySelector(".ax-profile img")).opacity'),'1');
    }
  };
  function setup(){
    FX.artists.forEach((v,i)=>{v.image={src:location.origin+(i%2?'/home-day.jpg':'/home-night.jpg')}});
    const call=zvuk.call;
    zvuk.call=(k,...args)=>k==='quickSearch'?Promise.resolve([FX.artists[0]]):call(k,...args);
    api.invalidate('');
    const animate=Element.prototype.animate;
    FX.flights=[];FX.forbidden=[];
    Element.prototype.animate=function(keys,options){
      const a=animate.call(this,keys,options);
      if(this.matches('.ax-flight,.ax-flight *')){
        for(const k of Object.keys(a.effect.getKeyframes()[0])){
          if(!['offset','computedOffset','composite','easing','transform','opacity'].includes(k))FX.forbidden.push(k);
        }
        if(this.matches('.ax-flight')&&keys.some(k=>k.transform)){
          FX.flights.push(this.classList.contains('ax-return')?'back':'in');
          if(FX.freeze)a.pause();
        }
      }
      return a;
    };
    FX.check=()=>{
      const shell=document.querySelector('.ax-flight'),photo=shell.querySelector('img');
      const items=shell.getAnimations({subtree:true});
      const a=items.find(a=>a.effect.target===shell);
      const duration=a.effect.getTiming().duration;
      const ratios=[];
      for(let f=0;f<=20;f++){
        for(const i of items){i.pause();i.currentTime=duration*f/20}
        const b=photo.getBoundingClientRect();
        ratios.push(Math.abs(b.width/b.height/(photo.naturalWidth/photo.naturalHeight)-1));
      }
      const target=document.querySelector('.ax-profile > img:last-of-type').getBoundingClientRect();
      const last=shell.getBoundingClientRect();
      const delta=Math.max(...['left','top','width','height'].map(k=>Math.abs(target[k]-last[k])));
      items.forEach(i=>i.finish());
      FX.freeze=false;
      return {delta,aspect:Math.max(...ratios)};
    };
  }
  await send('Emulation.setFocusEmulationEnabled',{enabled:true});
  await run('('+setup.toString()+')()');
  for(const [theme,width,height] of [['agata',1360,880],['liquid',800,700],['agata',610,750]]){
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    await run('Custom.set({design:'+JSON.stringify(theme)+',reduceMotion:false},false)',300);
    for(const s of [best,shelf]){
      await search(s);
      const position=()=>e('(()=>{const r='+select(s)+'.getBoundingClientRect();return {x:r.x,y:r.y,top:document.querySelector("#scroller").scrollTop}})()');
      const before=await position();
      await run('FX.freeze=true;FX.flights=[];'+select(s)+'.click()',100);
      await ready('document.querySelector(".ax-flight img")?.naturalWidth && document.querySelector(".ax-arriving")');
      const q=await e('FX.check()');
      console.log(theme,width,s,q);
      assert.ok(q.aspect<.012&&q.delta<2);
      await clean('artist');
      await click('#btnBack');
      await clean('search');
      assert.deepEqual(await e('FX.flights'),['in','back']);
      assert.ok(await e('document.activeElement==='+select(s)));
      const after=await position();
      console.log('Возврат',before,after);
      assert.ok(Math.abs(after.y-before.y)<7 && Math.abs(after.x-before.x)<7);
    }
  }
  await send('Emulation.setDeviceMetricsOverride',{width:1300,height:840,deviceScaleFactor:1,mobile:false});
  await search();
  await run('FX.flights=[];'+select(best)+'.click()',85);
  await click('#btnBack',70);
  await click('#btnFwd',70);
  await clean('artist');
  assert.deepEqual(await e('FX.flights'),['in','back','in']);
  await click('#btnBack');
  await clean('search');
  await run('FX.flights=[];api.invalidate("getArtist");FX.delay.getArtist=850;'+select(best)+'.click()',665);
  assert.equal(await e('document.querySelectorAll(".ax-flight").length'),0);
  await clean('artist');
  assert.deepEqual(await e('FX.flights'),[]);
  await run('FX.delay.getArtist=0;api.invalidate("getArtist")');
  await search();
  await click(best,75);
  await run('App.navigate("liked")',130);
  await clean('liked');
  await search();
  await run('FX.flights=[];document.body.classList.add("perf-eco");'+select(best)+'.click()',200);
  await clean('artist');
  await click('#btnBack');
  await clean('search');
  assert.deepEqual(await e('FX.flights'),[]);
  await run('document.body.classList.remove("perf-eco");App.navigate("liked")');
  await run('const field=document.querySelector("#searchInput");field.focus();field.value="Певица";field.dispatchEvent(new Event("input",{bubbles:true}))',450);
  await ready('document.querySelector("#suggest:not(.hidden) .sg-item img.round")?.naturalWidth');
  const point=await e('(()=>{const b=document.querySelector("#suggest .sg-item img.round").getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2}})()');
  for(const type of ['mousePressed','mouseReleased']){
    await send('Input.dispatchMouseEvent',{type,button:'left',clickCount:1,...point});
  }
  await clean('artist');
  assert.deepEqual(await e('FX.flights'),['in']);
  await click('#btnBack');
  await clean('liked');
  assert.ok(await e('document.querySelector("#suggest").classList.contains("hidden")'));
  assert.deepEqual(await e('FX.forbidden'),[]);
  assert.deepEqual(errors,[]);
  console.log('Переходы к исполнителю, отмена и восстановление проверены.');
});
