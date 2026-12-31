'use strict';
// Run only the settings logic. No native window, account, media player or network is needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const read = file => fs.readFileSync(require.resolve('../src/renderer/'+file),'utf8');
const source = read('custom.js');
const settings = read('settings-page.js').replace('return { mount };','return { mount, appearance, resetController };');

function state(custom, mediaUrls={}) {
  const committed=[], queued=[], themes=[], messages=[];
  let plays=0;
  const style = () => ({
    data:new Map(), writes:0,
    setProperty(k,v){this.data.set(k,v); this.writes++},
    getPropertyValue(k){return this.data.get(k)??''},
    removeProperty(k){this.data.delete(k)},
  });
  const classList = {
    all:new Set(),
    add(k){this.all.add(k)},
    toggle(k,v){if(v)this.all.add(k);else this.all.delete(k)},
  };
  const doc = {
    documentElement:{style:style()},
    body:{classList,dataset:{},matches:()=>false},
    querySelectorAll:()=>[],
    getElementById:k=>nodes[k],
  };
  const nodes = {
    bg:{style:style()},
    bgWall:{style:style()},
    bgVideo:{src:'',play(){plays++;return Promise.resolve()},load(){},
      getAttribute(k){return this[k]}, removeAttribute(k){this[k]=''}},
  };
  const window = {
    zvuk:{
      settings:{set:p=>committed.push(structuredClone(p)),queue:p=>queued.push(structuredClone(p))},
      setZoom(){},media:{clear:async()=>true},
    },
  };
  const env = vm.createContext({window,document:doc,applyTheme:t=>themes.push(t),setTimeout(){},clearTimeout(){},
    esc:String,toast:msg=>messages.push(msg),modal:async()=>true,Verse:{mode:()=>'',change(){}},
  });
  vm.runInContext(source,env);
  const c=env.Custom=window.Custom;
  c.init({custom,mediaUrls});
  vm.runInContext(settings,env);
  const page=window.SettingsPage;
  const bar={hidden:true,querySelector:()=>({focus(){}}),scrollIntoView(){}};
  const reset=page.resetController({querySelector:s=>s==='#nsUndo'?bar:null},{aborted:false},()=>{},{chosen:()=>({index:0,glow:true})});
  return {c,window,doc,nodes,committed,queued,themes,messages,page,plays:()=>plays,
    reset:key=>reset({dataset:{reset:key},hasAttribute:()=>false}),
    undo:()=>reset({hasAttribute:name=>name==='data-undo'})};
}

test('every skin starts with its own colour, even with an active cover',()=>{
  const {c,nodes}=state();
  c.setTrackTheme({accent:'#ff0000',c1:'#123456'});
  for(const [design,accent] of [['agata','#edc381'],['liquid','#b6f3e7'],['miku','#54f0dc']]){
    c.set({design});
    assert.equal(c.s.accentMode,'auto');
    assert.equal(c.theme.accent,accent);
    assert.equal(nodes.bg.style.getPropertyValue('--track-c1'),'#123456');
  }
  c.setTrackTheme(null);
  assert.equal(nodes.bg.style.getPropertyValue('--track-c1'),'');
});

test('Liquid Glass starts and resets at 20px while preserving explicit blur values',async()=>{
  for(const bgMode of ['base','cover','gradient','image','video']){
    const {c,nodes,reset}=state({design:'liquid',backgroundVersion:2,bgMode,bgBlur:24},{wallImage:'local.png',wallVideo:'local.mp4'});
    assert.equal(c.wallBlur,20);
    assert.equal(nodes.bg.style.getPropertyValue('--wall-blur'),'20px');
    c.set({liquidBgBlur:0});
    assert.equal(state(c.s).c.wallBlur,0);
    await reset('wall');
    assert.equal(c.wallBlur,20);
  }
});

test('legacy saved choices are honoured, including a missing active mode and zero blur',()=>{
  for(const design of ['agata','liquid','miku']){
    assert.equal(state({design}).c.s.accentMode,'auto');
    assert.equal(state({design,[design+'Accent']:'cover'}).c.s.accentMode,'cover');
    assert.equal(state({design,accentMode:'fixed',[design+'Accent']:'auto'}).c.s.accentMode,'fixed');
  }
  assert.equal(state({sugarAccent:'cover'}).c.s.accentMode,'cover');
  assert.equal(state({design:'liquid',bgMode:'image',bgBlur:38},{wallImage:'local.png'}).c.wallBlur,38);
  assert.equal(state({design:'liquid',bgMode:'video',bgBlur:38,liquidBgBlur:0}).c.wallBlur,0);
});

test('manual modes persist per style and reset returns to Theme',async()=>{
  const {c,queued,reset,undo}=state({design:'liquid'});
  c.set({accentMode:'cover'});
  c.set({design:'miku'});
  c.set({accentMode:'fixed',accent:'#ace8d0'});
  c.set({design:'liquid'});
  assert.equal(c.s.accentMode,'cover');
  await reset('palette');
  assert.equal(c.s.accentMode,'auto');
  assert.equal(c.s.liquidAccent,'auto');
  await undo();
  assert.equal(c.s.accentMode,'cover');
  const next=state(queued.at(-1).custom).c;
  next.set({design:'miku'});
  assert.equal(next.s.accentMode,'fixed');
  next.reset();
  assert.equal(next.s.accentMode,'auto');
  next.set({design:'liquid'});
  assert.equal(next.s.accentMode,'auto');
});

test('liquid blur updates the wallpaper only, without restarting video or changing panel blur',()=>{
  const {c,nodes,doc,queued,plays,themes}=state({design:'liquid',backgroundVersion:2,bgMode:'video',bgBlur:27,glassBlur:11},{wallVideo:'test.mp4'});
  const root=doc.documentElement.style, writes=root.writes;
  assert.equal(plays(),1);
  for(let n=0;n<=60;n++){
    c.set({liquidBgBlur:n});
    assert.equal(nodes.bg.style.getPropertyValue('--wall-blur'),n+'px');
    assert.equal(c.s.glassBlur,11);
  }
  assert.equal(root.writes,writes);
  assert.equal(themes.length,1);
  assert.equal(plays(),1);
  assert.equal(queued.at(-1).custom.liquidBgBlur,60);
  assert.equal(state(queued.at(-1).custom).c.wallBlur,60);
  c.set({design:'miku'});
  assert.equal(c.wallBlur,27);
  c.set({design:'liquid'});
  assert.equal(c.wallBlur,60);
});

test('all five glass backgrounds keep the selected radius and the inner layer releases old photos',()=>{
  const {c,nodes}=state({design:'liquid',liquidBgBlur:9},{wallImage:'local.png',wallVideo:'local.mp4'});
  for(const bgMode of ['image','base','cover','video','base','gradient','cover']){
    c.set({bgMode});
    assert.equal(nodes.bg.style.getPropertyValue('--wall-blur'),'9px');
    assert.equal(nodes.bgWall.style.backgroundImage,bgMode==='image'?'url("local.png")':'');
    assert.equal(nodes.bgVideo.src,bgMode==='video'?'local.mp4':'');
  }
  c.set({glassBlur:4});
  assert.equal(c.wallBlur,9);
  c.set({liquidBgBlur:0});
  assert.equal(c.wallBlur,0);
});

test('reset and undo keep background, material and other skins independent',async()=>{
  const {c,reset,undo}=state({design:'liquid',liquidBgBlur:19,bgBlur:39,glassBlur:6});
  await reset('wall');
  assert.equal(c.wallBlur,c.DEFAULTS.liquidBgBlur);
  assert.equal(c.s.bgBlur,39);
  assert.equal(c.s.glassBlur,6);
  await undo();
  assert.equal(c.wallBlur,19);
  await reset('material');
  assert.equal(c.s.glassBlur,c.DEFAULTS.glassBlur);
  assert.equal(c.wallBlur,19);
  await reset('wall');
  c.set({liquidBgBlur:31});
  await undo();
  assert.equal(c.wallBlur,31);
});

test('removing an active wallpaper restores the built-in one, failed deletion leaves settings intact',async()=>{
  const {c,window,nodes,queued,messages}=state({design:'liquid',backgroundVersion:2,bgMode:'video',liquidBgBlur:22},{wallVideo:'local.mp4'});
  window.zvuk.media.clear=async()=>false;
  assert.equal(await c.clearMedia('wallVideo'),false);
  assert.equal(messages.length,1);
  assert.equal(c.media.wallVideo,'local.mp4');
  assert.equal(c.s.bgMode,'video');
  window.zvuk.media.clear=async()=>true;
  await c.clearMedia('vizVideo');
  assert.equal(c.s.bgMode,'video');
  await c.clearMedia('wallVideo');
  assert.equal(c.s.bgMode,'base');
  assert.equal(nodes.bgVideo.src,'');
  assert.equal(c.wallBlur,22);
  assert.equal(queued.at(-1).custom.bgMode,'base');
});

test('malformed preferences cannot leave a hidden background, invalid radius or missing accent button',()=>{
  const {c}=state({design:'liquid',backgroundVersion:2,accentMode:'missing',bgMode:'lost',gradient:'constructor',liquidBgBlur:999});
  assert.equal(c.s.bgMode,'base');
  assert.equal(c.s.gradient,'aurora');
  assert.equal(c.s.accentMode,'auto');
  assert.equal(c.wallBlur,60);
  c.set({liquidBgBlur:-8});
  assert.equal(c.wallBlur,0);
  assert.doesNotThrow(()=>state({design:'liquid',accentMode:'fixed',accent:null}));
});

test('the wallpaper control precedes the collapsed options and the initial pressed button is Theme',()=>{
  const {page}=state({design:'liquid'});
  const html=page.appearance({looks:[]},false);
  assert.match(html,/data-cseg="bgMode" data-val="base" class="on" aria-pressed="true">Базовый/);
  assert.match(html,/data-cseg="accentMode" data-val="auto" class="on" aria-pressed="true">Тема/);
  assert.match(html,/aria-label="Размытие фона" min="0" max="60" step="1" data-cset="liquidBgBlur"/);
  assert.ok(html.indexOf('data-field="liquidBgBlur"')<html.indexOf('data-field="wall"'));
  assert.ok(html.includes('aria-label="Размытие панелей"'));
});

test('all existing backgrounds switch to Base once without losing custom media or later choices',()=>{
  assert.equal(state().c.s.bgMode,'base');
  const media={wallImage:'local.png',wallVideo:'local.mp4'};
  for(const design of ['liquid','miku','agata']){
    for(const backgroundVersion of [undefined,1]){
      for(const bgMode of ['base','cover','gradient','image','video']){
        const {doc,committed,plays}=state({design,backgroundVersion,bgMode,gradient:'ocean',liquidBgBlur:0},media);
        assert.ok(doc.body.classList.all.has('bg-mode-base'));
        assert.equal(plays(),0);
        assert.equal(committed.length,1);
        const saved=committed[0].custom;
        assert.equal(saved.bgMode,'base');
        assert.equal(saved.backgroundVersion,2);
        assert.equal(saved.gradient,'ocean');
        assert.equal(saved.liquidBgBlur,0);
        assert.equal(saved.design,design);
        const next=state(saved,media);
        assert.equal(next.committed.length,0);
        next.c.set({bgMode});
        const reopened=state(next.queued.at(-1).custom,media);
        assert.equal(reopened.c.s.bgMode,bgMode);
        assert.equal(reopened.committed.length,0);
        assert.equal(reopened.plays(),bgMode==='video'?1:0);
      }
    }
  }
});

test('empty wallpaper modes return to Base, changing sources keeps files and stops playback',async()=>{
  for(const [bgMode,key] of [['image','wallImage'],['video','wallVideo']]){
    const empty=state({backgroundVersion:2,bgMode});
    assert.equal(empty.c.s.bgMode,'base');
    empty.c.set({bgMode});
    assert.equal(empty.c.s.bgMode,'base');
    const {c,nodes,doc,reset,undo}=state({backgroundVersion:2,bgMode},{[key]:'local'});
    assert.equal(c.s.bgMode,bgMode);
    await reset('wall');
    assert.equal(c.s.bgMode,'base');
    assert.equal(nodes.bgVideo.src,'');
    assert.equal(nodes.bgWall.style.backgroundImage,'');
    assert.equal(c.media[key],'local');
    assert.ok(!doc.body.classList.all.has('lg-rich-bg'));
    await undo();
    assert.equal(c.s.bgMode,bgMode);
  }
});
