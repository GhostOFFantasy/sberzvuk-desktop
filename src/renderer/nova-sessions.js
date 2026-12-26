'use strict';
window.NovaStudio=(()=>{
 let homeEl=null,deck=null,pending=0,dialog=null,dropTimer=0;
 const art='assets/agata065/Agata-Compact.svg';
 const byId=id=>document.getElementById(id);
 const reduce=()=>matchMedia('(prefers-reduced-motion: reduce)').matches||document.body.matches('.reduce-motion,.perf-eco');
 function drop(){
   clearTimeout(dropTimer);
   pending++;const old=deck;deck=null;
   try{old?.dispose()}catch(e){console.warn('Остановка кассеты',e)}
 }
 async function mount(target){
   clearTimeout(dropTimer);
   if(deck){deck.run(true);deck.move(target);return}
   const version=++pending;
   const {tape}=await import('./nova-tape.js');
   if(version!==pending||!target.isConnected)return;
   const holder=document.createElement('div');target.append(holder);
   try{deck=tape(holder)}catch(e){holder.remove();console.error(e)}
 }
 const emptyCache=new Map();
 function sleeve(t){
   if(!t)return 'brand.png';
   const artist=artistsText(t.artists||[])||'Zvuk Nova';
   const id=String(t.release?.id||t.release?.title||artist);
   if(emptyCache.has(id))return emptyCache.get(id);
   const cv=document.createElement('canvas');cv.width=cv.height=384;const c=cv.getContext('2d',{willReadFrequently:true});
   let hash=3;for(const letter of id)hash=(Math.imul(hash,37)+letter.codePointAt(0))>>>0;
   const hue=hash%360,bg=c.createLinearGradient(64,0,290,384);
   bg.addColorStop(0,'hsl('+hue+',65%,67%)');bg.addColorStop(1,'hsl('+((hue+54)%360)+',56%,20%)');
   function rect(x,y,w,h,r,tone){c.beginPath();c.roundRect(x,y,w,h,r);c.fillStyle=tone;c.fill()}
   rect(0,0,384,384,0,bg);
   const ink='#121628',paper='#fff1db';
   c.save();c.translate(192,190);c.rotate(-.16);
   rect(-164,-104,328,208,15,ink);rect(-151,-93,302,161,9,paper);
   c.font='900 48px "Segoe UI"';c.fillStyle=ink;c.fillText(artist.trim().split(/\s+/).slice(0,3).map(n=>n[0]).join('').toUpperCase(),-136,-40,176);
   c.font='800 16px "Segoe UI"';c.fillText('N O V A',62,-47);
   rect(-135,-22,270,77,39,ink);for(const x of [-96,96]){rect(x-25,-8,50,50,25,paper);rect(x-12,5,24,24,12,ink)}
   rect(-50,8,100,16,5,bg);c.restore();
   if(emptyCache.size>24)emptyCache.delete(emptyCache.keys().next().value);
   const uri=cv.toDataURL();emptyCache.set(id,uri);return uri;
 }
 function home(el,on,signal){
   el.classList.toggle('nh-tape',on);
   if(on){
    homeEl=el;
    signal.addEventListener('abort',()=>{
      if(homeEl!==el)return;
      homeEl=null;
      if(dialog)return;
      // Главная может заменить свой контейнер при обновлении данных.
      // Кадры прекращаются сразу. При быстрой замене сохраняем контекст WebGL.
      pending++;deck?.run(false);clearTimeout(dropTimer);
      dropTimer=setTimeout(()=>{if(!homeEl&&!dialog)drop()},260);
    },{once:true});
    if(!dialog)void mount(el)
   }else if(homeEl===el){homeEl=null;if(!dialog)drop()}
 }
 function shine(id){
   if(reduce())return;
   const el=document.activeElement?.closest('.like-btn,[data-act=like]');
   for(const node of new Set([el,...(Player.current?.id==id?[byId('plLike'),dialog?.querySelector('[data-key=like]')]:[])])){
    if(!node)continue;
    node.classList.remove('ns-glint');void node.offsetWidth;node.classList.add('ns-glint');
    setTimeout(()=>node.classList.remove('ns-glint'),810)
   }
 }
 function key(id,name,glyph=name,svg=false){
  return '<button data-key="'+id+'" aria-label="'+name+'" title="'+name+'">'+(svg?icon(glyph):glyph)+'</button>'
 }
 const transport=()=>key('prev','Предыдущий','prev',true)+key('toggle','Слушать','play',true)+key('next','Следующий','next',true);
 // Независимая ветвь измерения уровня. Основной выход и громкость остаются у плеера.
 function meters(root,signal){
  const needles=[...root.querySelectorAll('.ns-needle')];
  let splitter,inputs=[],post,raf=0,prev=0;
  const samples=new Float32Array(512),values=[-49,-49];
  function dispose(){
   cancelAnimationFrame(raf);
   if(splitter){try{post.disconnect(splitter)}catch{}splitter.disconnect()}
   inputs=[];splitter=null
  }
  function kick(){if(!raf&&!signal.aborted&&!document.hidden)raf=requestAnimationFrame(draw)}
  function draw(ms){
   raf=0;
   if(document.hidden||document.body.matches('.win-hidden')||root.matches('.has-words'))return;
   if(!splitter&&AudioFX.ctx&&AudioFX.post){
     const c=AudioFX.ctx;splitter=c.createChannelSplitter(2);post=AudioFX.post;post.connect(splitter);
     inputs=needles.map((_,i)=>{let node=c.createAnalyser();node.fftSize=512;splitter.connect(node,i);return node})
   }
   const dt=Math.min(.09,(ms-prev)/1000);prev=ms;
   let unsettled=false;
   for(let i=0;i<2;i++){
    let power=0;
    if(!Player.audio.paused&&inputs[i]&&!reduce()){
     inputs[i].getFloatTimeDomainData(samples);for(const v of samples)power+=v*v;
    }
    const goal=Math.min(48,Math.max(-49,31+29*Math.log10(power/samples.length+1e-6)));
    values[i]+=(goal-values[i])*(1-Math.exp(-dt*(goal>values[i]?21:4.7)));
    needles[i].style.transform='rotate('+values[i].toFixed(2)+'deg)';
    unsettled||=Math.abs(values[i]-goal)>.3;
   }
   if(unsettled||!Player.audio.paused&&!reduce())kick()
  }
  const mo=new MutationObserver(kick);mo.observe(document.body,{attributes:true,attributeFilter:['class']});
  signal.addEventListener('abort',()=>{mo.disconnect();dispose()},{once:true});
  for(const k of ['play','playing','pause'])Player.audio.addEventListener(k,kick,{signal});
  document.addEventListener('visibilitychange',kick,{signal});kick();return kick;
 }
 function meter(side){
  return '<div class="ns-meter"><svg viewBox="0 0 170 69"><path d="M17 51Q85 -23 153 51" fill="none" stroke="#572b18" stroke-width="2"/><path d="M120 24 Q139 34 153 51" fill="none" stroke="#c23817" stroke-width="4"/>'+
    Array.from({length:31},(_,i)=>'<path transform="rotate('+(i*3.1-46.5)+' 85 105)" d="M85 11v'+(i%5?4:9)+'" stroke="#6b3b20"/>').join('')+
    '<text x="85" y="46" font-weight="800" text-anchor="middle" font-size="12" fill="#613522">VU　'+side+'</text></svg><i class="ns-needle"></i></div>'
 }
 function mark(){
   const b=byId('plPlay'),r=byId('plRepeat');
   if(!reduce())b?.animate([{transform:'scale(.84)'},{transform:'scale(1.09)'},{transform:'scale(1)'}],{duration:420});
   r?.classList.add('ns-repeat');
   r?.setAttribute('title','Очередь закончилась · повторить');
   setTimeout(()=>{if(r?.title.startsWith('Очередь'))r.title='Повтор';r?.classList.remove('ns-repeat')},5600)
 }
 Player.events.addEventListener('queue-finished',mark);
 function open(){
  if(dialog)return;
  const el=dialog=document.createElement('dialog'),a=Player.audio;
  el.className='ns-studio';el.setAttribute('aria-label','Студия');
  el.innerHTML=`
    <div class="ns-halo"></div>
    <div class="ns-booth">
      <section class="ns-info">
       <div class="ns-jacket"><img alt=""><i></i></div>
       <div class="ns-credit"><div><h2></h2><p></p></div>${key('like','В избранное','heart',true)}</div>
       <div class="ns-mood">${UI.MOODS.map(m=>'<button data-act="wave-set" data-key="mood" data-val="'+esc(m.id)+'" aria-pressed="'+(m.id===(App.settings.wave?.mood||'any'))+'">'+esc(m.label)+'</button>').join('')}</div>
      </section>
      <div class="ns-console">
       <div class="ns-spine"><img src="${art}" width="28" alt=""> ZVUK NOVA <i></i><span>STEREO　 /　 C–60</span></div>
       <div class="ns-bay"></div>
       <div class="ns-panel">${meter('L')}${meter('R')}<div class="ns-hard">${transport()}</div></div>
      </div>
      <div class="ns-lines" tabindex="0"></div>
    </div>
    <header class="ns-nav">
      ${key('close','Закрыть','‹　Вернуться')}
      <span class="ns-caption">Студия <i aria-hidden="true">·</i> Мой поток</span>
      <aside>${key('hide','Скрыть управление','◌')}${key('full','Во весь экран · F11','fullscreen',true)}</aside>
    </header>
    <footer class="ns-transport">
     <div><span class="ns-at"></span><input type="range" min="0" max="1" value="0" step=".05" aria-label="Позиция в треке"><span class="ns-end"></span></div>
     <section><aside>${key('lyrics','Текст песни','lyrics',true)}${key('repeat','Повтор','repeat',true)}</aside>
     <nav>${transport()}</nav>
     <aside>${key('mute','Звук','vol2',true)}<input type="range" min="0" max="1" step=".01" aria-label="Громкость"></aside></section>
    </footer>
   `;
  const $=s=>el.querySelector(s),all=s=>[...el.querySelectorAll(s)],btn=id=>$('[data-key="'+id+'"]');
  const ctrl=new AbortController(),{signal}=ctrl;
  const listen=(e,k,f,capture=false)=>e.addEventListener(k,f,{signal,capture});
  const coverEl=$('.ns-jacket img'),slider=$('.ns-transport div input'),vol=$('.ns-transport aside input'),lyrics=$('.ns-lines');
  let screen=false,orig=false,changed=false,at=-1,data=null,manual=0;
  const winReady=Promise.resolve(window.__TAURI__?.core.invoke('win_state')).then(v=>screen=orig=!!v?.fullscreen).catch(()=>{});
  async function full(){await winReady;if(signal.aborted)return;screen=!screen;changed=true;void zvuk.setFullscreen(screen)}
  function refresh(){
    el.classList.toggle('ns-paused',a.paused&&!!Player.current);
    const t=Player.current,has=App.likes.track.has(String(t?.id))||!!(t&&window.Originals?.isPinned?.(t.id));
    btn('like').innerHTML=icon(has?'heartFill':'heart');btn('like').setAttribute('aria-pressed',String(has));btn('like').disabled=!t;
    for(const k of ['prev','next'])for(const x of all('[data-key='+k+']'))x.disabled=!t;
    for(const x of all('[data-key=toggle]')){
      x.innerHTML=icon(a.paused?'play':'pause');x.title=a.paused?'Слушать':'Пауза';x.setAttribute('aria-label',x.title);
    }
    vol.value=Player.muted?0:Player.volume;btn('mute').innerHTML=icon(+vol.value?'vol2':'vol0');
    btn('repeat').setAttribute('aria-pressed',String(Player.repeat!=='off'));btn('repeat').title='Повтор · '+({one:'один трек',all:'очередь',off:'выключен'})[Player.repeat];
    btn('lyrics').disabled=!t;
  }
  function track(){
    const t=Player.current;
    const source=FlowUI.sourceName();
    $('.ns-mood').hidden=source!=='Звук'||(t&&Player.source?.kind!=='wave');
    $('.ns-caption').textContent=Player.source?.kind==='wave'||!t?'Мой поток · '+source:'Студия';
    const title=$('.ns-info h2');title.textContent=title.title=t?.title||'Мой поток';
    $('.ns-info p').textContent=t?artistsText(t.artists):'Включите музыку или выберите режим потока';
    coverEl.onerror=()=>{coverEl.onerror=null;coverEl.src=sleeve(t)};
    coverEl.src=cover(t,600)||sleeve(t);
    el.style.setProperty('--ns-light',palette(t)?.[0]||'#9978ff');refresh();time();
    data=null;at=-1;if(el.matches('.has-words'))void words();
  }
  async function words(){
    lyrics.textContent='Ищем текст песни…';
    await App.ensureLyrics();
    if(!signal.aborted)time();
  }
  function time(){
    const dur=Number.isFinite(a.duration)?a.duration:Player.current?.duration||1,t=a.currentTime;
    slider.max=dur;slider.value=t;slider.style.setProperty('--pos',t/dur*100+'%');
    $('.ns-at').textContent=fmtTime(t);$('.ns-end').textContent=fmtTime(dur);
    if(!el.matches('.has-words')||Player.current?.id!==App.lyrics.trackId)return;
    const d=App.lyrics.data;
    if(d!==data){
     data=d;at=-1;
     if(!d||d==='none')lyrics.textContent=App.lyrics.loading?'Ищем текст песни…':'Текста для этой записи пока нет';
     else if(!d.synced)lyrics.textContent=d.text;
     else lyrics.innerHTML=d.lines.map((l,i)=>'<button data-line="'+i+'"><span>'+esc(l.text||'♪')+'</span></button>').join('');
    }
    if(!d?.synced)return;
    const j=VerseCore.indexAt(d.lines,t-(App.lyrics.offset||0));
    if(j!==at){
      lyrics.children[at]?.classList.remove('sing');at=j;const line=lyrics.children[j];line?.classList.add('sing');
      Verse.bind('studio',line?.firstChild,d.lines[j]);
      if(line&&performance.now()>manual)lyrics.scrollTo({top:line.offsetTop-lyrics.clientHeight*.42,behavior:reduce()?'instant':'smooth'});
    }
  }
  function close(){
    if(signal.aborted)return;Verse.studio(null);ctrl.abort();dialog=null;
    document.body.classList.remove('ns-open');
    if(homeEl?.isConnected)void mount(homeEl);else drop();
    if(changed&&orig!==screen)void zvuk.setFullscreen(orig);
    el.close();el.remove();
  }
  function wake(){el.classList.remove('ns-away')}
  function action(k){
    if(['toggle','prev','next'].includes(k)&&!reduce()){
     const b=$('.ns-hard [data-key='+k+']');if(!b.disabled)b.animate([{transform:'translateY(4px)'},{transform:'none'}],{duration:200})
    }
    switch(k){
      case 'close':close();break;
      case 'hide':el.classList.add('ns-away');break;
      case 'full':void full();break;
      case 'like':if(Player.current){const p=App.toggleLike('track',Player.current.id);refresh();p.finally(refresh)}break;
      case 'mute':Player.toggleMute();break;
      case 'repeat':Player.cycleRepeat();break;
      case 'prev':Player.prev();break;
      case 'next':void Player.next();break;
      case 'toggle':if(Player.current)Player.toggle();else document.querySelector('.flow-action')?.click();break;
      case 'lyrics':{
        const on=el.classList.toggle('has-words');btn('lyrics').setAttribute('aria-pressed',String(on));deck?.run(!on);Verse.studio(on?time:null);
        if(on){data=null;at=-1;void words()}else awaken?.();break;
      }
    }
  }
  listen(el,'cancel',e=>{e.preventDefault();close()});
  listen(el,'pointermove',wake);listen(el,'focusin',wake);
  listen(el,'click',e=>{
    if(el.classList.contains('ns-away'))return wake();
    const b=e.target.closest('button');
    if(b?.dataset.line)Player.seek(data.lines[b.dataset.line].t+(App.lyrics.offset||0));
    if(b?.dataset.key)action(b.dataset.key);
  });
  listen(lyrics,'wheel',()=>manual=performance.now()+3600);
  listen(slider,'input',()=>{Player.seek(+slider.value);time()});listen(vol,'input',()=>Player.setVolume(+vol.value));
  listen(window,'keydown',e=>{
    if(e.ctrlKey||e.altKey||e.metaKey)return;
    const k={Space:'toggle',ArrowLeft:'back',ArrowRight:'ahead',F11:'full',Escape:'close',KeyF:'full'}[e.code];
    if(!k||e.target.matches('input')&&e.code.startsWith('Arrow'))return;
    if(e.code==='Space'&&e.target.closest('button'))return;
    e.preventDefault();e.stopImmediatePropagation();wake();
    if(k==='back'||k==='ahead')Player.seekRel(k==='back'?-5:5);
    else if(!e.repeat)action(k)
  },true);
  listen(Player.events,'track',()=>{wake();track()});
  listen(Player.events,'queue-finished',()=>{wake();btn('repeat').classList.add('ns-repeat');setTimeout(()=>btn('repeat')?.classList.remove('ns-repeat'),4300)});
  for(const k of ['state','volume','modes'])listen(Player.events,k,refresh);
  for(const k of ['play','pause'])listen(a,k,()=>{refresh();wake()});
  for(const k of ['timeupdate','seeked','durationchange'])listen(a,k,time);
  document.body.append(el);document.body.classList.add('ns-open');el.showModal();track();
  btn('lyrics').setAttribute('aria-pressed','false');
  const awaken=meters(el,signal);
  void mount($('.ns-bay'));
 }
 document.addEventListener('click',e=>{const btn=e.target.closest('[data-studio]');if(btn)open()});
 return {home,open,shine,sleeve}
})();
