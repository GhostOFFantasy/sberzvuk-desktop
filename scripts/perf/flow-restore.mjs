// Изолированный профиль. Сохранение выбора, очередь, восстановление и кассетная студия.
import assert from 'node:assert/strict';
import {withPlayer} from './window.mjs';
import {setTimeout as wait} from 'node:timers/promises';

await withPlayer(process.argv[2],async({evaluate:e,send,errors})=>{
  const run=async(x,t=210)=>{await e(x+';true');if(t)await wait(t)};
  const until=async exp=>{
    for(let i=0;i<80;i++){if(await e('Boolean('+exp+')'))return;await wait(100)}
    assert.fail('timeout '+exp);
  };
  const c=(s,ms)=>run('document.querySelector('+JSON.stringify(s)+').click()',ms);
  const key=async(key,id)=>{for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode:id});await wait(480)};
  const look=async()=>{
    await run('App.navigate("settings",{settingsTab:2})',500);
    await until('document.querySelector("[data-agata-look]")');
  };
  const read=()=>e('[+document.querySelector("[data-agata-look][aria-pressed=true]").dataset.agataLook,document.querySelector("[data-agata-glow]").ariaChecked==="true"]');
  const reload=async()=>{
    await send('Page.reload');await wait(1350);
    await until('!!window.FX && !!window.App?.route');
    await wait(750);
  };
  const q=()=>e('[Player.queue.length,Player.index,Player.current?.id,Player._position(),Player.playing]');
  const wanted=[650,348,'1348',41.5,false];
  await run('localStorage.setItem("nova.agata065.light","{malformed");Custom.set({design:"agata"},true)');
  await look();assert.deepEqual(await read(),[0,true]);
  await c('[data-agata-look="3"]');await c('[data-agata-glow]');
  await c('#resetLook');await c('#modalLayer .modal [type=submit]',410);
  assert.deepEqual(await read(),[0,true]);
  await c('#nsUndo [data-undo]',450);assert.deepEqual(await read(),[3,false]);
  await run('Player.playList(FX.tracks.slice(),348)',900);
  await run('Player.pause();Player.seek(41.5)',460);await e('Player.save()');await wait(330);
  assert.deepEqual(await q(),wanted);
  await reload();assert.deepEqual(await q(),wanted);await look();
  for(let i=0;i<4;i++){
    assert.deepEqual(await read(),[(i+3)%4,i>0&&i%2===1]);
    await c('[data-agata-look="'+i+'"]');await c('[data-agata-glow]');
    assert.deepEqual(await read(),[i,i%2===0]);
    await reload();await look();assert.deepEqual(await read(),[i,i%2===0]);
  }
  console.log('restored',await q(),await read());
  assert.deepEqual(await q(),wanted);
  await c('#plPlay',820);await until('Player.playing && Player.audio.currentTime>41.5');
  for(const design of ['agata','liquid']){
    await run('Custom.set({design:"'+design+'"},false);App.navigate("home")',650);
    await c('[data-studio=deck]',800);
    await until('document.querySelector(".ns-studio .ns-bay canvas")');
    const btn=k=>'.ns-studio [data-key='+k+']';
    await c(btn('toggle'));await until('Player.audio.paused');
    const input=(s,v)=>run('(()=>{const n=document.querySelector(".ns-transport '+s+' input");n.value='+v+';n.dispatchEvent(new Event("input",{bubbles:true}))})()');
    await input('div',18.5);await input('aside',.36);
    assert.deepEqual(await e('[Player.audio.currentTime,Player.volume]'),[18.5,.36]);
    const repeat=await e('Player.repeat');
    await c(btn('repeat'));assert.notEqual(await e('Player.repeat'),repeat);
    await c(btn('repeat'));await c(btn('repeat'));assert.equal(await e('Player.repeat'),repeat);
    await c(btn('lyrics'));await until('document.querySelector(".ns-lines [data-line]")');
    await c('.ns-lines [data-line="6"]');assert.equal(await e('Player.audio.currentTime'),12);
    await c(btn('lyrics'));await c(btn('toggle'));await until('Player.playing');
    await c('.ns-transport [data-key=next]',550);
    assert.equal(await e('Player.current.id'),'1349');
    await c('.ns-transport [data-key=prev]',550);
    assert.equal(await e('Player.current.id'),'1348');
    await key('F11',122);
    assert.ok(await e('__TAURI__.core.invoke("win_state").then(r=>r.fullscreen)'));
    await key('F11',122);
    assert.ok(!await e('__TAURI__.core.invoke("win_state").then(r=>r.fullscreen)'));
    await key('Escape',27);
    assert.ok(await e('!document.querySelector(".ns-studio")&&Player.playing&&Player.queue.length===650'));
    console.log('cassette',design);
  }
  assert.deepEqual(errors,[]);console.log('PASS');
});
