// Проверка разворота и отмены панели с настоящими событиями ввода WebView2.
import assert from 'node:assert/strict';
import {withPlayer} from './window.mjs';
import {setTimeout as wait} from 'node:timers/promises';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';

await withPlayer(process.argv[2],async({evaluate:e,send,errors})=>{
  const run=async(expr,ms=0)=>{await e(expr+';true');if(ms)await wait(ms)};
  const seek=async(expr,why=expr)=>{
    for(let i=0;i<80;i++){if(await e('Boolean('+expr+')'))return;await wait(45)}
    assert.fail(why+' '+JSON.stringify(await e('FX.panel()')));
  };
  const key=async(key,code=key,modifiers=0)=>{
    for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key,code,modifiers,
      windowsVirtualKeyCode:({Escape:27,Tab:9,Enter:13,k:75})[key],...(key==='Enter'&&type==='keyDown'?{text:'\r'}:{})});
  };
  const click=async selector=>{
    const point=await e('FX.point('+JSON.stringify(selector)+')');
    assert.ok(point?.ok,selector+' '+JSON.stringify(point));
    const {x,y}=point;
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
    for(const type of ['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,x,y,clickCount:1,button:'left'});
  };
  const size=async(width,height)=>{await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await wait(160)};
  const snap=async n=>{
    if(!process.env.NOVA_SHOTS)return;
    const {data}=await send('Page.captureScreenshot',{format:'jpeg',quality:90});
    await writeFile(join(process.env.NOVA_SHOTS,n+'.jpg'),Buffer.from(data,'base64'));
  };
  function setup(){
    const root=document.querySelector('#nowPlaying'),shell=document.querySelector('#app');
    FX.point=sel=>{
      const b=document.querySelector(sel);
      if(!b)return null;
      const r=b.getBoundingClientRect(),x=r.left+r.width*.5,y=r.top+r.height*.5;
      const hit=document.elementFromPoint(x,y);
      return {x,y,ok:r.width>0&&r.height>0&&b.contains(hit),hit:hit?.outerHTML.slice(0,84)};
    };
    FX.sheet=()=>root.getAnimations().find(a=>a.effect.getKeyframes().some(k=>k.transform?.includes('translate3d')));
    FX.panel=()=>({
      open:NP.isOpen,hidden:root.classList.contains('hidden'),inert:root.inert,
      moving:document.body.classList.contains('np-moving'),modal:document.body.classList.contains('np-open'),
      aria:shell.getAttribute('aria-hidden'),inPanel:root.contains(document.activeElement),
      focus:document.activeElement?.outerHTML.slice(0,110),title:document.querySelector('#npTitle').textContent,
      id:Player.current?.id,time:Player.audio.currentTime,count:Player.queue.length,
      top:root.getBoundingClientRect().top,scene:root.querySelectorAll('#npScene canvas').length,
      clip:Clip._debugMounts().length,active:FX.sheet()?.playState,scroll:document.scrollingElement.scrollWidth-innerWidth
    });
    FX.ready=on=>{
      const a=FX.panel();
      return a.open===on && a.hidden!==on && a.inert!==on && a.modal===on && !a.moving &&
        !a.active && (on?(a.aria==='true' && Math.abs(a.top)<1):(a.aria===null && !a.clip && !a.scene));
    };
    FX.tracks.forEach((v,i)=>{v.image={src:location.origin+(i%2?'/home-night.jpg':'/brand.png')}});
    window.FX.sound=Player.audio;
    Player.playList(FX.tracks.slice(5,105));
    App.navigate('liked');
  }
  await send('Emulation.setFocusEmulationEnabled',{enabled:true});
  await run('('+setup.toString()+')()',750);
  await seek('Player.audio.currentTime>0');
  const cover='#player .pl-cover',close='#nowPlaying .np-close';
  const up=()=>seek('FX.ready(true)');
  const down=()=>seek('FX.ready(false)');
  const focus=async s=>assert.ok(await e('document.activeElement.matches('+JSON.stringify(s)+')'),'focus '+s+' '+JSON.stringify(await e('FX.panel()')));
  const tabs=['cover','lyrics','visualizer','clip'];
  const hitIssues=[];
  for(const design of ['agata','liquid']){
    for(const [w,h] of [[1440,900],[980,640]]){
      await size(w,h);
      for(const scale of [1,1.25,.8]){
        const tag=[design,w,scale].join('-');
        await run('Custom.set('+JSON.stringify({design,scale,reduceMotion:false})+',false)',400);
        await click(cover);await up();await focus(close);
        const checks=await e('['+JSON.stringify([close,...tabs.map(s=>'[data-liquid-mode='+s+']'),'#liquidFullscreen','#liquidSettings','.lg-queue'])+'].flat().map(s=>[s,FX.point(s)]).filter(x=>!x[1]?.ok)');
        if(checks.length)hitIssues.push([tag,checks]);
        if(w===980&&scale===1.25||w===1440&&scale===1)await snap('flow-cover-'+tag);
        assert.equal(await e('FX.panel().scroll'),0,tag);
        await key('Tab','Tab',8);await wait(60);assert.ok(await e('FX.panel().inPanel'),'focus trap');
        await key('Escape');await down();await focus(cover);
        await key('Enter');await up();await click(close);await down();await focus(cover);
        await run('Custom.set({reduceMotion:true},false)',120);
        const calm=await e('(()=>{App.openNowPlaying();const a=FX.ready(true);NP.close();return [a,FX.ready(false)]})()');
        assert.deepEqual(calm,[true,true],'reduced '+tag);
        console.log('ok',tag);
      }
    }
    await run('Custom.set({scale:1,reduceMotion:false},false)',380);
    await click(cover);await wait(70);await key('Escape');await down();await focus(cover);
    await run('App.openNowPlaying();NP.close();App.openNowPlaying()');await up();
    await run('NP.close()',80);
    const jump=await e('(()=>{const a=FX.panel().top;App.openNowPlaying();return [a,FX.panel().top]})()');
    assert.ok(Math.abs(jump[1]-jump[0])<2,'reverse moved origin '+jump);
    await up();
    await key('k','KeyK',2);await down();await focus('#searchInput');await key('Escape');
    await click(cover);await wait(70);await run('Player.next()',450);await up();
    assert.ok(await e('FX.panel().title===Player.current.title && Player.current.id===FX.tracks[6].id && Player.queue.length===100'));
    await key('Escape');await down();await run('Player.playAt(0)',480);
    await click(cover);await wait(60);await size(1440,900);await up();
    for(const name of ['lyrics','clip','visualizer','lyrics','cover']){await click('[data-liquid-mode='+name+']');await wait(85)}
    await wait(680);
    assert.ok(await e('!FX.panel().clip && !FX.panel().scene && !LiquidPlayer.moving'));
    await click(close);await down();
    assert.ok(await e('Player.audio===FX.sound && Player.queue.length===100 && Player.playing'));
    console.log('reverse',design,jump);
  }
  console.log('hits',JSON.stringify(hitIssues));
  assert.deepEqual(hitIssues,[]);
  assert.deepEqual(errors,[]);
  console.log('PASS');
});
