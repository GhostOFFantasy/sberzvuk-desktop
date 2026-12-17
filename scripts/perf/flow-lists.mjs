// Порядок чтения, состояние и действия в виртуализированном списке из 650 треков.
import {withPlayer} from './window.mjs';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';

await withPlayer(process.argv[2],async({evaluate:e,send,errors})=>{
  const run=async(expr,ms=90)=>{await e(expr+';true');if(ms)await wait(ms)};
  const key=async(key,id,modifiers=0)=>{
    for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode:id,modifiers,...(key==='Enter'&&type==='keyDown'?{text:'\r'}:{})});
    await wait(85);
  };
  await run('FX.tracks.forEach((v,i)=>{v.duration=100+i;v.explicit=i%57===0;if(i%91===0)v.artists=[...v.artists,FX.artists[1]];v.release.image={src:location.origin+(i%2?"/brand.png":"/home-night.jpg")}});App.navigate("liked")',700);
  function helpers(){
    const root=FX.root=()=>document.querySelector('#likedList [data-list-root]');
    const row=FX.row=i=>root().querySelector('[data-idx="'+i+'"]');
    const sc=FX.sc=document.querySelector('#scroller');
    FX.jump=i=>{sc.scrollTop+=root().getBoundingClientRect().top-sc.getBoundingClientRect().top+i*root().firstElementChild.offsetHeight};
    FX.select=(i,ctrlKey,shiftKey)=>row(i).querySelector('.tn').dispatchEvent(new MouseEvent('mousedown',{ctrlKey,shiftKey,bubbles:true}));
    FX.assertRows=()=>{
      const list=root(),tracks=UI.Lists.get(list.dataset.listRoot).tracks;
      const indexes=new Set(),problems=[];
      for(const r of list.children){
        const i=+r.dataset.idx,t=tracks[i],find=s=>r.querySelector(s),bad=why=>problems.push([i,why]);
        if(!t||indexes.has(i)){bad('duplicate');continue}
        indexes.add(i);
        if(t.title!==find('.tn').textContent||String(t.id)!==r.dataset.track||find('.num').textContent!==String(i+1))bad('track');
        if(find('.ti img').getAttribute('src')!==cover(t,96)||!find('.ti img').ariaLabel.includes(t.title))bad('image');
        if(find('.t2').textContent!==artistsText(t.artists)||find('.t2 .lnk').dataset.id!==String(t.artists[0].id))bad('artist');
        if(find('.al .lnk').dataset.id!==String(t.release.id)||!find('.al .lnk').ariaLabel.includes(t.release.title))bad('release');
        if(!!t.explicit!==!!find('.explicit')||find('.du').textContent!==fmtTime(t.duration))bad('meta');
        if(find('.like-btn').dataset.id!==String(t.id)||find('.like-btn').ariaPressed!==String(App.likes.track.has(String(t.id))))bad('like');
        if(r.classList.contains('playing')!==(String(Player.current?.id)===String(t.id)))bad('playing');
        if(r.classList.contains('sel')!==!!App.selectedIndexes(list)?.has(i))bad('selection');
        if(r.getAttribute('aria-posinset')!==String(i+1)||r.getAttribute('aria-setsize')!==String(tracks.length))bad('aria');
      }
      if(indexes.size!==Number(list.dataset.virtualEnd)-Number(list.dataset.virtualStart)||indexes.size>50)problems.push('count');
      return problems;
    };
    FX.filter=text=>{const el=document.querySelector('.nt-panel input');el.value=text;el.dispatchEvent(new Event('input',{bubbles:true}))};
  }
  await run('('+helpers.toString()+')()');
  const validate=async()=>assert.deepEqual(await e('FX.assertRows()'),[]);
  for(const design of ['agata','liquid']){
    await run('Custom.set({design:'+JSON.stringify(design)+'},false)',400);
    for(const index of [0,20,39,47,83,98,133,145,151,226,250,303,417,520,647,499,357,305,317,309,295,280]){
      await run('FX.jump('+index+')',65);
      await validate();
    }
    await run('FX.select(282); FX.select(285,false,true);FX.select(288,true,false);FX.jump(420)');
    await validate();
    await run('FX.jump(280)');
    await validate();
    assert.deepEqual(await e('[...FX.root().querySelectorAll(".tr.sel")].map(r=>+r.dataset.idx).sort((a,b)=>a-b)'),[282,283,284,285,288]);
    await key('Escape',27);
    await run('FX.jump(289)');
    // В DOM строки могут идти не подряд. Tab следует порядку на экране.
    const edge=await e('(()=>{const a=[...FX.root().children].map(r=>+r.dataset.idx);return a.find((v,i)=>v>=289&&v<=296&&a[i+1]!==v+1)||291})()');
    await run('FX.row('+edge+').querySelector(".more-btn").focus({preventScroll:true})',290);
    assert.equal(await e('getComputedStyle(document.activeElement).opacity'),'1');
    await key('Tab',9);
    assert.equal(await e('Number(document.activeElement.closest(".tr")?.dataset.idx)'),edge+1);
    await key('Tab',9,8);
    assert.equal(await e('Number(document.activeElement.closest(".tr")?.dataset.idx)'),edge);
    await run('FX.jump(350)',230);
    const idx=await e('Number(document.activeElement.closest(".tr")?.dataset.idx)');
    assert.ok(idx>=349&&idx<=364,String(idx));
    await key('Enter',13);
    assert.ok(await e('document.querySelector(".ctx")?.textContent.includes(FX.tracks['+idx+'].title)'));
    await key('Escape',27);
    await run('FX.row(353).querySelector(".n").click()',470);
    assert.equal(await e('String(Player.current.id)'),await e('String(FX.tracks[353].id)'));
    await validate();
    await run('FX.jump(13)');await validate();await run('FX.jump(350)');await validate();
    await run('FX.filter("Длинное")',450);await validate();
    await run('FX.filter("дорога 61")',450);await validate();
    await run('FX.filter("")',450);await validate();
    await run('FX.jump(457)',200);
    const top=await e('FX.sc.scrollTop');
    await run('App.navigate("home")',420);await run('App.goBack()',780);
    assert.ok(Math.abs((await e('FX.sc.scrollTop'))-top)<3,'scroll restoration');
    await validate();
    console.log(design,{edge,idx,top,ordering:await e('FX.root().style.readingFlow')});
  }
  assert.deepEqual(errors,[]);
  console.log('PASS');
});
