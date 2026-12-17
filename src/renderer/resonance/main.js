import {analyzeCurrent,chartKey} from './analysis.js';
import {MusicClock,OutputLag,effectDelay,tapEstimate} from './clock.js';
import {compose,difficulties,instruments} from './music.js';
import {guide as noteGuide} from './guide.js';
import {favorites} from './favorites.js';
import {Session,keys,grades,WINDOWS,GRACE} from './session.js';
import {wardrobe} from './fitting.js';
import {renderer} from './road.js';

const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const time=x=>Math.floor(x/60)+':'+String(Math.floor(x%60)).padStart(2,'0');
const numberFormat=new Intl.NumberFormat('ru-RU');
const fmt=x=>numberFormat.format(x);
const get=(key,d)=>{try{return JSON.parse(localStorage.getItem('nova.res.'+key)??'null')??d}catch{return d}};
const put=(key,v)=>{try{localStorage.setItem('nova.res.'+key,JSON.stringify(v))}catch{}};
const attr=(k,s)=>'<button type="button" data-do="'+k+'">'+s+'</button>';
const primary=(k,s)=>'<button type="button" class="rs-primary" data-do="'+k+'">'+s+'</button>';
const stamp=()=>performance.now();
const symbol='<svg width="32" height="32" viewBox="0 0 36 36" fill="none" stroke="currentColor"><circle cx="18" cy="18" r="11" stroke-width="2.5"/><ellipse cx="18" cy="18" rx="18" ry="5" transform="rotate(-32 18 18)" stroke-width="2"/></svg>';
const latency=()=>{
  const ctx=window.AudioFX?.ctx;
  if(!ctx||ctx.state!=='running')return 0;
  const ts=ctx.getOutputTimestamp?.();
  const actual=ts?.performanceTime>0?ctx.currentTime-ts.contextTime-(stamp()-ts.performanceTime)/1000:0;
  const reported=Number(ctx.outputLatency)||0;
  return actual>0&&actual<.5?actual:clamp(reported,0,.5);
};
const trackDelay=()=>Math.min(.5,latency()+effectDelay(window.AudioFX));
const wait=ms=>new Promise(r=>setTimeout(r,ms));
export function mount(){
  // Если инициализация оборвётся до возврата destroy(), у страницы ещё
  // нет владельца сцены. Не оставляем блокирующий диалог поверх плеера.
  const life=new AbortController(),root=document.createElement('dialog');
  try{
    return openGame(root,life);
  }catch(error){
    life.abort();
    root.close();root.remove();
    throw error;
  }
}
function openGame(root,life){
  const p=window.Player,a=p.audio,{signal}=life;
  const cue=noteGuide();
  root.className='rs-app';root.setAttribute('aria-label','Резонанс');
  root.innerHTML=`
    <canvas class="rs-sky"></canvas><div class="rs-shade"></div>
    <canvas class="rs-road"></canvas>
    <header class="rs-head"><div class="rs-brand"><img width="28" alt="" src="assets/agata065/Agata-Compact.svg"> НОВА <i>/</i> РЕЗОНАНС</div>
      <div class="rs-actions"><label class="rs-vol" title="Громкость плеера"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 9h4l5-4v14l-5-4H3ZM16 8q4 4 0 8M19 5q6 7 0 14"/></svg><input aria-label="Громкость плеера" type="range" min="0" max="100" step="1" value="${p.muted?0:Math.round(p.volume*100)}" data-param="volume"></label>${attr('guide','<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="1.8"><path d="M5 20 9 4h6l4 16ZM11 15l9-10M9 16h6"/></svg>')}${attr('fullscreen','⛶')}${attr('looks','Агата')}${attr('settings','Настройка')}${attr('pause','Ⅱ &nbsp; Пауза')}${attr('exit','К играм &nbsp; ↗')}</div>
    </header>
    <div class="rs-watch" hidden>
      <div><small>ОРБИТА &nbsp; / &nbsp; КОНЦЕРТ</small><strong></strong></div>
      <output></output>
      <input type="range" min="0" max="1" value="0" step=".1" aria-label="Позиция в концерте">
    </div>
    <section class="rs-hud" hidden>
      <div class="rs-left"><div class="rs-mini"></div><small>Счёт</small><strong class="rs-score">0</strong>
        <div class="rs-meta"></div></div>
      <div class="rs-right"><small>Серия</small><strong class="rs-series">0</strong>
        <div class="rs-stat"></div></div>
      <div class="rs-power"><span>Резонанс</span><div><i></i></div><kbd>Пробел</kbd></div>
      <div class="rs-timeline"><i></i><b></b></div>
    </section>
    <div class="rs-take" role="status" hidden></div>
    <div class="rs-count"></div><main class="rs-content"></main>`;
  document.body.append(root);root.showModal();
  const $=q=>root.querySelector(q),btn=k=>$('[data-do="'+k+'"]');
  const content=$('.rs-content'),hud=$('.rs-hud'),clock=$('.rs-count');
  const prefs={};
  let full=false,originalFull=false,changedScreen=false;
  const screenState=()=>window.__TAURI__?.core.invoke('win_state').then(v=>!!v.fullscreen);
  const fullButton=btn('fullscreen');
  function markScreen(){
    fullButton.title=(full?'Выйти из полноэкранного режима':'Во весь экран')+' · F11';
    fullButton.setAttribute('aria-label',fullButton.title);
    fullButton.setAttribute('aria-pressed',String(full));
    fullButton.innerHTML='<svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" viewBox="0 0 24 24"><path d="'+(full?'M9 3v6H3m12-6v6h6M3 15h6v6m6 0v-6h6':'M9 3H3v6m12-6h6v6M3 15v6h6m6 0h6v-6')+'"/></svg>';
  }
  markScreen();
  const screenReady=Promise.resolve(screenState()).then(v=>{full=originalFull=Boolean(v);markScreen()}).catch(()=>{});
  async function toggleScreen(){
    await screenReady;
    if(signal.aborted)return;
    changedScreen=true;full=!full;markScreen();
    await window.zvuk.setFullscreen(full);
    if(!signal.aborted){
      full=await screenState().catch(()=>full);markScreen();
      if(playing())root.focus({preventScroll:true});
    }
  }
  function showLibrary(){
    reset();variant='full';
    favorites({set,content,prefs,choose(tracks,index,start){
      // Отделяем явный выбор от автоматической смены трека при просмотре списка.
      set('selecting');
      autoNext=start;
      p.playList(tracks,index,{kind:'list',title:'Любимые треки'});
    }});
  }
  let closeMirror;
  const scene=renderer($('.rs-sky'),$('.rs-road'),queueFrame);
  signal.addEventListener('abort',()=>scene.dispose(),{once:true});
  const transport=new MusicClock(),outputLag=new OutputLag();
  let visual=0;
  const config={level:1,part:-1,cue:false,steady:false,quality:document.body.classList.contains('perf-eco')?0:2,speed:1,profile:0,profiles:[[0,0],[0,0],[0,0]],...get('settings',{})};
  // Старый переключатель мог быть сохранён включённым в версии 19.
  const save=()=>put('settings',config);
  if('dance' in config){delete config.dance;save()}
  const neural=()=>config.part!==-2;
  let noticeTimer;
  const notice=$('.rs-take');
  function announce(label){
    clearTimeout(noticeTimer);
    notice.textContent=label;notice.hidden=false;
    noticeTimer=setTimeout(()=>{notice.hidden=true;notice.textContent=''},1500);
  }
  function steadyLabel(){
    const b=btn('camera');if(!b)return;
    const steady=config.steady||document.body.classList.contains('reduce-motion');
    b.textContent=steady?'Камера · Спокойная':'Камера · Динамичная';
    b.setAttribute('aria-pressed',String(steady));b.title='Переключить движение камеры · Ctrl + Shift + B';
    b.disabled=document.body.classList.contains('reduce-motion');
  }
  function toggleCamera(){
    if(document.body.classList.contains('reduce-motion'))return;
    config.steady=!config.steady;scene.steady(config.steady);save();steadyLabel();
    announce(config.steady?'Спокойная камера':'Динамичная камера');
    if(playing())root.focus({preventScroll:true});
  }
  function updateGuide(){
    const b=btn('guide');
    b.title=(config.cue?'Отключить':'Включить')+' звуковую подсказку нот · M';
    b.setAttribute('aria-label',b.title);b.setAttribute('aria-pressed',String(config.cue));
    if(!config.cue)cue.clear();
  }
  updateGuide();
  const scoreId=id=>'best.'+id+'.'+config.level+(neural()?'.'+config.part:'');
  const presets=()=>'<div class="rs-preset"><small>ГРАФИКА</small><div class="rs-row">'+['Эко','Средняя','Высокая','Ультра'].map((v,i)=>attr('quality'+i,v)).join('')+'</div></div>';
  function applyQuality(){
    scene.quality(config.quality);
    for(let i=0;i<4;i++)btn('quality'+i)?.setAttribute('aria-pressed',String(config.quality===i));
    const value=$('.rs-graphics output,.rs-video output');
    if(value)value.textContent=btn('quality'+config.quality).textContent;
  }
  let mode='menu',request=null,analysis=null,session=null,source=null,variant='full',
      loopFrom=0,loopSize=20,seekBase=0,countUntil=0,delay=0,raf=0,returnMode='menu',
      frozen=0,prevHud=0,cal=null,playSince=0,autoNext=false,bestKey='',localBest=0,tail=null;
  const listen=(o,k,fn,opt={})=>o.addEventListener(k,fn,{...opt,signal});
  const viewing=()=>variant==='concert';
  const playerBar=$('.rs-watch'),scrub=playerBar.querySelector('input'),readout=playerBar.querySelector('output');
  let interaction=0;
  function awaken(){
    if(!viewing())return;
    interaction=stamp();root.classList.remove('rs-quiet');
  }
  for(const name of ['pointermove','pointerdown','focusin','keydown'])listen(root,name,awaken);
  listen(scrub,'input',()=>{if(mode==='play'&&viewing()){tail=null;transport.reset();p.seek(Number(scrub.value))}});
  const playing=()=>mode==='play'||mode==='count';
  const profile=()=>config.profiles[config.profile];
  const track=()=>p.current;
  const title=()=>track()?.title||'Выбери музыку';
  const artist=()=>track()?.artists?.map(a=>a.title).filter(Boolean).join(', ')||'';
  const ready=()=>track()&&p.stream?.url&&a.dataset.trackId===String(track().id)&&!a.error&&a.readyState>0;
  // ended приходит по часам медиапотока. Последние сэмплы ещё находятся
  // в выходном буфере, и для последних нот окно попадания должно остаться открытым.
  // До первого звука время отрицательно. Обрезка до нуля пропускала
  // подсказки у начала записи и завышала точность первых нажатий.
  const currentTime=(now=stamp())=>tail?tail.song+(now-tail.at)*tail.rate/1000:
    mode==='count'?seekBase+(now-countUntil)/1000:
    mode==='play'?transport.at(now,a.currentTime-delay*a.playbackRate):Math.max(0,a.currentTime-delay*a.playbackRate);
  function closeOutput(){
    if(!tail)tail={song:Math.max(0,a.currentTime-delay*a.playbackRate),at:stamp(),rate:a.playbackRate};
  }
  const eventTime=e=>{
    const now=stamp(),age=e.timeStamp>0?clamp(now-e.timeStamp,0,160):0;
    const rate=mode==='play'?a.playbackRate:1;
    return currentTime(now)-(age*rate+profile()[0])/1000;
  };
  function set(next,html=''){
    if(next!=='play')cue.clear();
    mode=next;root.dataset.mode=next;btn('looks').hidden=mode!=='menu';
    btn('pause').hidden=!playing();btn('settings').hidden=!['menu','pause'].includes(next);
    btn('exit').hidden=playing();
    const show=viewing()&&playing();
    content.hidden=playing();hud.hidden=!playing()||show;clock.hidden=next!=='count'||show;
    root.classList.toggle('rs-cinema',show);
    root.classList.remove('rs-quiet');interaction=stamp();
    playerBar.hidden=!show;btn('guide').hidden=show;
    content.innerHTML=html;content.scrollTop=0;
    queueFrame();
    if(next==='menu'||playing())root.focus({preventScroll:true});
  }
  let resumeAfterCancel=null;
  function abort(){
    request?.abort();request=null;
    const pending=resumeAfterCancel;resumeAfterCancel=null;
    if(pending&&pending===track()&&a.paused&&!a.ended&&!a.error)p.play();
  }
  function reset(){
    abort();transport.reset();session=null;tail=null;autoNext=false;clock.textContent='';
  }
  function coverScene(){
    const src=window.cover?.(track(),300);
    const img=$('.rs-art');
    if(!img||!src)return;
    img.onload=()=>{if(img.isConnected)img.classList.add('ok')};
    img.src=src;
  }
  function menu(error=''){
    reset();variant='full';
    const d=difficulties[config.level];
    const row=track()?`<div class="rs-track"><div class="rs-sleeve">${symbol}<img class="rs-art" alt=""></div>
      <div><b class="rs-title"></b><span class="rs-artist"></span></div>
      ${attr('listen',p.playing?'Ⅱ':'▶')}${p.queue.length>1||p.endless?attr('skip','›'):''}</div>`:
      '<p class="rs-intro">Включи «Мой поток» или выбери песню в медиатеке. Игра подготовит ноты для этой записи.</p>';
    set('menu',`<div class="rs-welcome">
      <small>РИТМ-ИГРА &nbsp; / &nbsp; ${d.lanes} КЛАВИШИ</small>
      <h1>Резонанс</h1>
      <div class="rs-song">${row}${attr('favorites','<svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor"><path d="M12 21C9 18 2 14 2 8a5.5 5.5 0 0 1 10-3 5.5 5.5 0 0 1 10 3c0 6-7 10-10 13Z"/></svg>Любимые')}</div>
      <div class="rs-row rs-diff">${difficulties.map((v,i)=>attr('level'+i,v.name)).join('')}</div>
      <div class="rs-start">${track()?primary('full','Играть &nbsp; ▶')+attr('join','Войти в трек')+attr('practice','Тренировка')+attr('concert','<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><rect x="2" y="5" width="13" height="14" rx="3"/><path d="m15 10 7-4v12l-7-4z"/></svg>Концерт'):primary('flow','Мой поток &nbsp; ▶')+attr('library','Медиатека')}</div>
      <div class="rs-options">
        <label><small>ПАРТИЯ</small><select aria-label="Партия" data-param="part">
          <optgroup label="HTDemucs · 6 партий">${['Ансамбль',...instruments].map((s,i)=>'<option value="'+(i-1)+'">'+s+'</option>').join('')}</optgroup>
          <option value="-2">Быстро · микс</option></select></label>
        <details class="rs-graphics"><summary>Графика <output></output></summary>${presets()}</details>
      </div>
      <div class="rs-instruction"><span>${keys.slice(0,d.lanes).map(k=>'<kbd>'+k.slice(-1)+'</kbd>').join('')}</span>
        Нажимай, когда центр ноты на белой линии</div>
      <div class="rs-message" role="status"></div>
      </div>`);
    $('.rs-welcome small').textContent='РИТМ-ИГРА   /   '+d.lanes+(d.lanes===4?' КЛАВИШИ':' КЛАВИШ');
    applyQuality();$('[data-param=part]').value=String(config.part);
    btn('level'+config.level).setAttribute('aria-pressed','true');
    if(track()){
      $('.rs-title').title=$('.rs-title').textContent=title();
      $('.rs-artist').title=$('.rs-artist').textContent=[artist(),time(a.duration||track().duration||0),p.stream?.preview?'Фрагмент':''].filter(Boolean).join('   ·   ');
      btn('listen').title='Слушать / пауза';if(btn('skip'))btn('skip').title='Следующий трек';
      btn('full').title='Играть с начала трека';
      btn('concert').title='Смотреть выступление Агаты без нот · C';
      coverScene();
    }
    const msg=$('.rs-message');msg.textContent=error||(track()&&!ready()?'Загрузка записи…':'');
    if(error)msg.classList.add('rs-warn');
    else if(ready()){
      TrackWaveform.fingerprint(track(),p.stream).then(id=>{
        const best=get(scoreId(chartKey(neural())+id),0);
        const previous=get(scoreId((neural()?'r8n.':'r5.')+id),0);
        if(best&&msg.isConnected)msg.textContent='Личный рекорд  ·  '+fmt(best);
        else if(previous&&msg.isConnected)msg.textContent='Рекорд прежней карты  ·  '+fmt(previous);
      }).catch(()=>{});
    }
  }
  function showProgress(v,txt){
    if(mode!=='loading')return;
    $('.rs-load span').textContent=txt;
    $('.rs-load progress').value=v;$('.rs-load b').textContent=Math.round(v*100)+'%';
  }
  async function prepare(kind){
    if(!track())return menu();
    abort();
    tail=null;transport.reset();variant=kind;
    const token=request=new AbortController();
    const expected=track();
    set('loading','<div class="rs-box rs-load"><small>ПОДГОТОВКА ПАРТИИ</small><h2><b>0%</b></h2><span>Ждём запись</span><progress max="1" value="0"></progress>'+attr('menu','Отмена')+'</div>');
    if(viewing())$('.rs-load small').textContent='ПОДГОТОВКА КОНЦЕРТА';
    try{
      if(viewing()&&!scene.stage)throw Error('Для концерта нужен WebGL 2. Проверь аппаратное ускорение.');
      if(!a.src&&!p._loadingStream)p.play();
      for(let j=0;j<180&&!ready()&&!token.signal.aborted;j++)await wait(100);
      token.signal.throwIfAborted();
      if(expected!==track()||!ready())throw Error('Не удалось загрузить запись. Выбери другой трек или повтори попытку.');
      if((kind==='full'||viewing())&&!a.paused){resumeAfterCancel=expected;p.pause()}
      if(source!==p.stream||!analysis||Boolean(analysis.data.parts)!==neural()){
        const src=p.stream;
        const result=await analyzeCurrent(p,token.signal,showProgress,neural());
        token.signal.throwIfAborted();
        if(expected!==track()||src!==p.stream)throw Error('Запись сменилась. Запусти игру ещё раз.');
        analysis=result;source=src;
      }
      const map=compose(analysis.data,config.level,viewing()&&neural()?-1:config.part);
      if(!viewing()&&config.part>=0&&map.notes.length<3)throw Error('Эта партия почти не слышна. Выбери «Ансамбль» или другой инструмент.');
      if(!viewing()&&!map.notes.length)throw Error('На этой сложности мало отчётливых ударов. Попробуй другую запись.');
      let start=0,end=map.duration;
      if(kind==='join'){
        const min=a.currentTime+1.6;
        const first=map.sections.find(part=>part.start>=min&&part.start<=min+4.5)?.start??min;
        const entry=map.beats.find(t=>t>=first-.006);
        if(!entry||entry>map.duration-3)throw Error('До конца осталось мало времени. Выбери «С начала».');
        start=entry-.055;
      }
      if(kind==='practice'){start=loopFrom;end=Math.min(start+loopSize,end)}
      const round=new Session(map,start,end);
      if(!viewing()&&!round.notes.length)throw Error('В этом фрагменте нет нот. Выбери другой участок.');
      resumeAfterCancel=null;
      session=round;bestKey=scoreId(analysis.id);
      localBest=get(bestKey,0);
      if(viewing()){
        playerBar.querySelector('strong').textContent=[title(),artist()].filter(Boolean).join('  ·  ');
        scrub.max=round.to;scrub.value=0;readout.textContent='0:00 / '+time(round.to);
      }
      $('.rs-mini').textContent=title();
      $('.rs-meta').textContent=difficulties[config.level].name+'   /   '+map.bpm+' уд/мин'+(config.part>=0?'  ·  '+instruments[config.part]:'');
      if(kind==='join'&&!a.paused){
        playSince=stamp();delay=outputLag.reset(trackDelay(),playSince);set('play');
      }else{
        p.pause();p.seek(kind==='join'?Math.max(0,start-1.6):start);
        countdown(kind==='join'?Math.max(0,start-1.6):start,viewing()?.29:kind==='practice'?1.65:2.55);
      }
    }catch(e){if(!token.signal.aborted)menu(e.message||'Не удалось проанализировать трек')}
  }
  function countdown(t,seconds){
    transport.reset();delay=outputLag.reset(trackDelay(),stamp());seekBase=t;countUntil=stamp()+seconds*1000;
    if(viewing())countUntil=stamp()+(t>0?0:290);
    clock.textContent=String(Math.ceil(seconds));set('count');
  }
  function pause(){
    if(!playing())return;
    if(tail){finish();return}
    frozen=mode==='count'?seekBase:a.currentTime;session.suspend(frozen);
    p.pause();
    if(viewing())return set('pause','<div class="rs-box"><small>КОНЦЕРТ &nbsp; / &nbsp; '+time(frozen)+'</small><h2>Пауза</h2><p>Пробел — продолжить. F11 — на весь экран.</p><div class="rs-row">'+primary('resume','Продолжить')+attr('again','Заново')+attr('menu','В меню')+'</div></div>');
    set('pause','<div class="rs-box"><small>ПАУЗА &nbsp; / &nbsp; '+time(frozen)+'</small><h2>Пауза</h2><p>'+(session.holds.some(Boolean)?'Во время отсчёта снова зажми длинные ноты.':'Пробел включает удвоение очков, когда шкала заполнена.')+'</p><div class="rs-row">'+primary('resume','Продолжить')+attr('again','Заново')+attr('menu','В меню')+'</div></div>');
  }
  function finish(){
    if(!session||!playing())return;
    tail=null;p.pause();
    if(viewing()){
      set('result','<div class="rs-box"><small>ОРБИТА &nbsp; / &nbsp; КОНЦЕРТ</small><h2>Финал</h2><p class="rs-finaltitle"></p><div class="rs-row">'+primary('again','Смотреть ещё раз')+attr('menu','В меню')+'</div></div>');
      $('.rs-finaltitle').textContent=title();return;
    }
    const s=session;
    s.advance(s.to+.25,true);
    if(variant==='practice'){prepare('practice');return}
    const {rank,median,early,late}=s.summary();
    const record=variant==='full'&&s.points>localBest;
    if(record)put(bestKey,s.points);
    const best=variant==='full'?(record?'НОВЫЙ РЕКОРД':'РЕКОРД &nbsp; '+fmt(localBest)):'СО СРЕДИНЫ ТРЕКА';
    set('result',`<div class="rs-box rs-results">${record?'<img class="ns-stamp" src="assets/agata065/Agata-Stamp.svg" alt="">':''}<small>${best}</small>
      <h2><b>${rank}</b> ${fmt(s.points)}</h2><p class="rs-finaltitle"></p>
      <div class="rs-row rs-totals"><span>${(s.accuracy*100).toFixed(1)}%<small>Точность</small></span><span>${s.max}<small>Серия</small></span><span>${s.releases}<small>Отпускания</small></span></div>
      <div class="rs-row rs-breakdown">${s.counts.map((v,i)=>'<span>'+grades[i]+' <b>'+v+'</b></span>').join('')}</div>
      <p>Раньше · ${early} &nbsp; / &nbsp; Позже · ${late} &nbsp; / &nbsp; Медиана · ${median} мс</p>
      <div class="rs-row">${primary('full','Ещё раз')}${p.queue.length>1||p.endless?attr('next','Следующий трек'):''}${attr('menu','В меню')}</div></div>`);
    $('.rs-finaltitle').textContent=title();
  }

  function practice(){
    const total=Math.floor(a.duration||track()?.duration||0);
    if(!total)return menu('Дождись загрузки записи');
    loopFrom=clamp(loopFrom,0,Math.max(0,total-4));
    set('practice',`<div class="rs-box"><small>ТРЕНИРОВКА</small><h2>Повтор фрагмента</h2>
      <p>Партия будет повторяться до выхода в меню. Рекорды не изменятся.</p>
      <label>Участок <output></output><input type="range" min="0" max="${Math.max(0,total-4)}" value="${loopFrom}" aria-label="Начало участка тренировки" data-param="from"></label>
      <div class="rs-row">${[10,20,30,60].map(n=>attr('size'+n,n+' с')).join('')}</div>
      <div class="rs-row">${primary('loop','Начать')}${attr('menu','Назад')}</div></div>`);
    btn('size'+loopSize).setAttribute('aria-pressed','true');showRange();
  }
  function showRange(){
    const label=time(loopFrom)+'  —  '+time(Math.min(a.duration||track().duration,loopFrom+loopSize));
    $('.rs-content output').textContent=label;
    $('[data-param=from]').setAttribute('aria-valuetext',label);
  }
  const outputs=['Проводные','Bluetooth','Колонки'];
  function settings(returning=false){
    const roomy=root.clientHeight>=770;
    const slider=(k,title,val,min,max,step,suffix)=>`<label>${title}<output>${val}${suffix}</output><input type="range" aria-label="${title}" data-param="${k}" min="${min}" max="${max}" step="${step}" value="${val}"></label>`;
    set('settings',`<div class="rs-box"><small>НАСТРОЙКА ИГРЫ</small><h2>Звук и графика</h2>
      <details class="rs-fold rs-video" ${roomy?'open':''}><summary>Графика <output></output></summary>${presets()}</details>
      ${attr('camera','Камера')}
      ${slider('speed','Скорость нот',config.speed,.65,1.7,.05,'×')}
      <details class="rs-fold rs-calibration" ${roomy||returning?'open':''}><summary>Калибровка <output></output></summary>
      <div class="rs-controls">
      <div class="rs-row rs-devices">${outputs.map((v,i)=>attr('profile'+i,v)).join('')}</div>
      ${slider('input','Поправка ввода',profile()[0],-250,350,1,' мс')}
      ${slider('video','Опережение изображения',profile()[1],-250,350,1,' мс')}
      <p>Часто видишь «Поздно» — увеличь поправку ввода. Если картинка отстаёт от музыки, увеличь опережение.</p>
      <div class="rs-row">${attr('cal','По щелчкам')}${attr('reset','Сбросить')}</div>
      </div></details>
      <div class="rs-row">${primary('done','Готово')}<p>M — щелчки по нотам</p></div>
      <details class="rs-credits"><summary>Сцена и авторы</summary>
        Агата 06.5 · сценическая модель Zvuk Nova на основе Tripo.
        <br>Орбита · электрогитара с шестью струнами. Сцена «Смена 06».
        <br>Детектор вокала · VocalSet и Annotated-VocalSet, CC BY 4.0.
        <br>Julia Wilkins, Prem Seetharaman, Alison Wahl, Bryan Pardo, Behnam Faghih, Joseph Timoney.
        <br>zenodo.org/records/1442513 · zenodo.org/records/7061507
        <br>creativecommons.org/licenses/by/4.0/
      </details></div>`);
    applyQuality();refreshControls();steadyLabel();
    if(returning)btn('cal').focus();
  }
  function sliderValue(input,k,v){
    const text=v+(k==='speed'?'×':' мс');
    input.parentNode.querySelector('output').textContent=text;
    input.setAttribute('aria-valuetext',text);
  }
  function refreshControls(){
    $('.rs-calibration output').textContent=outputs[config.profile];
    outputs.forEach((v,i)=>btn('profile'+i).setAttribute('aria-pressed',String(i===config.profile)));
    for(const [k,v] of [['speed',config.speed],['input',profile()[0]],['video',profile()[1]]]){
      const input=$('[data-param='+k+']');
      input.value=v;sliderValue(input,k,v);
    }
    btn('reset').title='Сбросить поправки для выбранного устройства и скорость нот';
  }
  function done(){
    if(returnMode==='pause'){set('play');pause()}else menu();
  }
  async function calibrate(){
    const ctx=window.AudioFX?.ctx;
    if(!ctx)return;
    const wasPlaying=!a.paused;p.pause();
    set('cal','<div class="rs-box"><small>КАЛИБРОВКА</small><h2>Поймай ритм</h2><p>Нажимай пробел в такт щелчкам. Первые четыре удара для разогрева, затем сделай десять нажатий.</p><div class="rs-row">'+primary('tap','Пробел')+'<output>0 / 10</output></div>'+attr('calEnd','Отмена')+'</div>');
    cal={tones:[],points:new Map(),wasPlaying};
    await ctx.resume().catch(()=>{});
    if(!cal||mode!=='cal')return;
    if(ctx.state!=='running'||p.muted||!p.volume){$('p').textContent='Для калибровки нужен звук. Проверь громкость плеера.';return}
    const first=ctx.currentTime+.6,now=stamp();
    cal.first=first;
    cal.start=now+600+latency()*1000;
    for(let i=0;i<14;i++){
      const tone=ctx.createOscillator(),gain=ctx.createGain(),t=first+i*.54;
      tone.frequency.value=i%4?860:1150;
      gain.gain.setValueAtTime(.115*p.volume,t);gain.gain.exponentialRampToValueAtTime(.0001,t+.065);
      tone.connect(gain);gain.connect(ctx.destination);tone.start(t);tone.stop(t+.075);
      cal.tones.push(tone);
    }
    cal.timeout=setTimeout(()=>{
      if(!cal)return;
      const estimate=tapEstimate(cal.points.values());
      if(estimate!=null){
        profile()[0]=estimate;save();
        $('p').textContent='Поправка сохранена · '+estimate+' мс';
      }else $('p').textContent=cal.points.size<5?'Мало нажатий. Попробуй ещё раз.':'Слишком большой разброс. Предыдущая поправка сохранена.';
      btn('tap').hidden=true;btn('calEnd').textContent='К настройкам';
    },8500);
  }
  function tap(t){
    if(!cal?.start)return;
    const ts=window.AudioFX.ctx?.getOutputTimestamp?.();
    const relative=ts?.performanceTime>0&&Math.abs(t-ts.performanceTime)<250?
      t-ts.performanceTime+(ts.contextTime-cal.first)*1000:t-cal.start;
    const k=Math.round(relative/540);
    if(k<4||k>13)return;
    const offset=relative-k*540;
    if(!cal.points.has(k)||Math.abs(offset)<Math.abs(cal.points.get(k)))cal.points.set(k,offset);
    $('.rs-content output').textContent=cal.points.size+' / 10';
  }
  function endCalibration(){
    if(!cal)return;
    clearTimeout(cal.timeout);
    for(const o of cal.tones)try{o.stop();o.disconnect()}catch{}
    const play=cal.wasPlaying;cal=null;if(play)p.play();
  }
  function exit(){App.navigate('games',{}, {replace:true})}
  function back(){
    if(playing())pause();
    else if(mode==='pause')countdown(frozen,2);
    else if(mode==='settings')done();
    else if(mode==='cal'){endCalibration();settings(true)}
    else if(mode==='menu'&&full)toggleScreen();else if(mode==='menu')exit();else menu();
  }
  function nextSong(){
    autoNext=true;
    const prev=track();p.next();
    setTimeout(()=>{if(!signal.aborted&&autoNext&&track()===prev)menu('Следующий трек недоступен')},8000);
  }
  async function act(k,e){
    if(!k)return;
    if(k.startsWith('quality')){config.quality=Number(k.at(-1));save();applyQuality();return}
    if(k.startsWith('level')){config.level=Number(k.at(-1));save();return menu()}
    if(k.startsWith('profile')){config.profile=Number(k.at(-1));save();return refreshControls()}
    if(k.startsWith('size')){loopSize=Number(k.slice(4));return practice()}
    switch(k){
      case 'looks':
        if(scene.stage&&!closeMirror){
          closeMirror=wardrobe(root,scene,customize=>{
            closeMirror=null;
            if(customize){
              App.navigate('settings',{settingsTab:2,focus:'agataLook',fromGame:true});
              return;
            }
            btn('looks').focus();
          });
        }break;
      case 'exit':exit();break;
      case 'favorites':showLibrary();break;
      case 'fullscreen':void toggleScreen();break;
      case 'camera':toggleCamera();break;
      case 'guide':config.cue=!config.cue;save();updateGuide();break;
      case 'listen':p.toggle();break;
      case 'skip':p.next();break;
      case 'next':nextSong();break;
      case 'flow':document.querySelector('.flow-action')?.click();break;
      case 'library':App.navigate('liked');break;
      case 'practice':practice();break;
      case 'loop':prepare('practice');break;
      case 'full':case 'join':case 'concert':prepare(k);break;
      case 'again':prepare(variant==='join'?'full':variant);break;
      case 'menu':menu();break;
      case 'pause':pause();break;
      case 'resume':countdown(frozen,2);break;
      case 'settings':returnMode=mode;settings();break;
      case 'done':done();break;
      case 'reset':config.profiles[config.profile]=[0,0];config.speed=1;save();refreshControls();break;
      case 'cal':await calibrate();break;
      case 'tap':tap(e.timeStamp);break;
      case 'calEnd':endCalibration();settings(true);break;
    }
  }
  listen(root,'input',e=>{
    const v=Number(e.target.value),k=e.target.dataset.param;
    if(!k)return;
    if(k==='part'){config.part=v;save();return menu()}
    if(k==='volume')return p.setVolume(v/100);
    if(k==='from'){loopFrom=v;return showRange()}
    if(k==='speed')config.speed=v;else profile()[k==='input'?0:1]=v;
    sliderValue(e.target,k,v);save();
  });
  listen(root,'click',e=>{const b=e.target.closest('button');if(b)act(b.dataset.do,e)});
  listen(root,'cancel',e=>{e.preventDefault();back()});
  listen(window,'blur',()=>{if(playing())pause()});
  const hidden=()=>document.hidden||document.body.classList.contains('win-hidden');
  function queueFrame(){
    if(!signal.aborted&&!raf&&!hidden())raf=requestAnimationFrame(tick);
  }
  function visibility(){
    if(!hidden())return queueFrame();
    if(playing())pause();
    cancelAnimationFrame(raf);raf=0;
  }
  listen(document,'visibilitychange',visibility);
  const windowState=new MutationObserver(visibility);
  windowState.observe(document.body,{attributes:true,attributeFilter:['class']});
  signal.addEventListener('abort',()=>windowState.disconnect(),{once:true});
  function key(e){
    if(closeMirror){if(e.code==='Escape'){e.preventDefault();e.stopImmediatePropagation();if(e.type==='keydown')closeMirror()}return}
    if(e.code==='F11'){
      e.preventDefault();e.stopImmediatePropagation();
      if(e.type==='keydown'&&!e.repeat)void toggleScreen();
      return;
    }
    if(mode==='favorites'&&e.code!=='Escape'){
      // Поле поиска и стрелки принадлежат библиотеке.
      return;
    }
    const code=e.code,up=e.type==='keyup';
    if(code==='KeyB'&&e.ctrlKey&&e.shiftKey&&!e.altKey&&!e.metaKey&&['menu','play','pause','count'].includes(mode)){
      e.preventDefault();e.stopImmediatePropagation();
      if(!up&&!e.repeat)toggleCamera();
      return;
    }
    if((e.ctrlKey||e.altKey||e.metaKey)&&!(up&&playing()&&keys.includes(code)))return;
    if(e.target.tagName==='SELECT'&&!playing())return;
    if(code==='KeyC'&&mode==='menu'&&track()){e.preventDefault();e.stopImmediatePropagation();if(!up&&!e.repeat)act('concert');return}
    if(viewing()&&(playing()||mode==='pause')&&code==='Space'){
      e.preventDefault();e.stopImmediatePropagation();if(!up&&!e.repeat)back();return;
    }
    if(!viewing()&&code==='KeyM'&&['menu','play','pause','count'].includes(mode)){e.preventDefault();e.stopImmediatePropagation();if(!up&&!e.repeat)act('guide');return}
    if(code==='Escape'){e.preventDefault();e.stopImmediatePropagation();if(!up&&!e.repeat)back();return}
    if(code==='Space'&&mode==='cal'){e.preventDefault();e.stopImmediatePropagation();if(!e.repeat&&!up)tap(e.timeStamp);return}
    if(!playing()){
      if(!up&&!e.repeat&&code==='Enter'&&!e.target.closest('button,summary,input,select')){
        if(mode==='menu'&&track())prepare('full');else if(mode==='pause')countdown(frozen,2);
      }
      e.stopPropagation();return;
    }
    e.stopImmediatePropagation();if(code==='Tab')return;
    if(viewing()){
      awaken();
      if((code==='ArrowRight'||code==='ArrowLeft')&&mode==='play'&&!up){
        e.preventDefault();p.seek(clamp(a.currentTime+(code==='ArrowRight'?5:-5),0,session.to-.1));
      }
      return;
    }
    e.preventDefault();if(e.repeat)return;
    const lane=keys.indexOf(code);
    if(lane>=0&&lane<session.map.lanes){
      const lastResult=session.last,wasPressed=session.pressed[lane],points=session.points;
      if(mode==='count'){
        if(session.holds[lane])session.pressed[lane]=!up;
        else if(up)session.release(lane,eventTime(e));
        else {
          const t=eventTime(e);
          if(t>=seekBase-WINDOWS[2]&&session.notes[session.cursor]?.t<=t+WINDOWS[2])
            session.hit(lane,t);
        }
      }else if(up)session.release(lane,eventTime(e));
      else if(tail||!a.paused&&!a.seeking)session.hit(lane,eventTime(e));
      const judgement=session.last!==lastResult?session.last:null;
      if(wasPressed!==session.pressed[lane]||judgement){
        scene.input(session,lane,session.pressed[lane],judgement,stamp());
        if(judgement||points!==session.points)updateScore(currentTime());
      }
    }
    if(!up&&code==='Space'&&mode==='play'){
      const t=currentTime();session.boostNow(t);updateScore(t);
    }
    if(!up&&code==='KeyP')pause();
  }
  listen(window,'keydown',key,{capture:true});listen(window,'keyup',key,{capture:true});
  listen(p.events,'volume',()=>{$('.rs-vol input').value=p.muted?0:Math.round(p.volume*100)});
  listen(p.events,'beforeAdvance',e=>{
    if(playing()){e.preventDefault();closeOutput()}
  });
  listen(p.events,'track',()=>{
    const auto=autoNext;
    endCalibration();analysis=null;source=null;loopFrom=0;
    if(mode==='favorites'&&!auto)return;
    menu();
    if(auto)prepare('full');
  });
  listen(p.events,'stream',e=>{
    if(e.detail&&source&&source!==e.detail&&(playing()||mode==='pause'))menu('Источник записи изменился. Запусти новую партию.');
    if(mode==='menu')menu();
  });
  listen(a,'loadedmetadata',()=>{if(mode==='menu')menu()});
  listen(a,'error',()=>{if(mode!=='result')menu('Ошибка чтения трека')});
  listen(a,'pause',()=>{
    if(mode==='play'&&!tail&&a.paused&&!a.ended&&!p._loadingStream)pause();
    else if(mode==='menu'&&btn('listen'))btn('listen').textContent='▶';
  });
  listen(a,'play',()=>{
    if(mode==='menu'&&btn('listen'))btn('listen').textContent='Ⅱ';
    if(mode==='pause'||mode==='count'||mode==='cal'||mode==='settings'&&returnMode==='pause')p.pause();
  });
  listen(p.events,'seek',()=>{
    transport.reset();cue.clear();
    if(mode==='play'&&session&&!viewing()){variant='join';session=new Session(session.map,a.currentTime+1.35);if(!session.notes.length)menu()}
  });
  const score=$('.rs-score'),series=$('.rs-series'),stat=$('.rs-stat');
  const power=$('.rs-power'),bar=$('.rs-power i'),caption=$('.rs-power span');
  const played=$('.rs-timeline i'),elapsed=$('.rs-timeline b');
  const update=(el,text)=>{if(el.textContent!==text)el.textContent=text};
  function updateScore(t){
    const active=session.boost>t&&session.boost>0;
    update(score,fmt(session.points));
    update(series,String(session.combo));
    update(stat,'×'+session.multi*(active?2:1)+'    ·    '+(session.accuracy*100).toFixed(1)+'%');
    power.classList.toggle('ready',session.power>=1||active);
    bar.style.transform='scaleX('+(active?(session.boost-t)/8:session.power)+')';
    update(caption,active?'Усиление ×2':session.power>=1?'Активировать':'Резонанс');
  }
  function tick(ms){
    raf=0;
    if(signal.aborted||hidden())return;
    if(mode==='pause'){
      if(session)scene.frame(ms,frozen,session,config.speed,'pause',viewing());
      return;
    }
    if(playing()||!scene.reduced)queueFrame();
    if(!playing()){
      scene.frame(ms,0,null,1,mode,false,!!closeMirror);
      return;
    }
    let t;
    if(mode==='count'){
      delay=outputLag.sample(ms,trackDelay,true);
      const remain=(countUntil-ms)/1000;
      t=viewing()?seekBase:seekBase-Math.max(0,remain);
      update(clock,String(Math.max(1,Math.ceil(remain))));
      if(remain<=delay){
        playSince=ms;set('play');p.play();
      }
    }else{
      if(a.ended)closeOutput();
      if(!tail&&ms-playSince>3000&&a.paused){pause();return}
      if(!tail&&(a.seeking||a.readyState<2)){transport.reset();cue.clear();return}
      if(!tail)delay=outputLag.sample(ms,trackDelay,ms-playSince<220);
      t=tail?currentTime():transport.sample(ms,stamp(),a.currentTime,delay,a.playbackRate,a.paused);
      if(!tail&&variant==='practice'&&a.currentTime>=session.to){
        closeOutput();p.pause();
      }
      if(viewing()&&tail&&t>=session.to){finish();return}
      if(!viewing()&&config.cue&&!tail&&!a.paused)cue.schedule(session,currentTime(),Math.max(0,delay-effectDelay(window.AudioFX)),a.playbackRate);
      const judged=t-profile()[0]/1000;
      if(!viewing()){
        const before=session.last,points=session.points;
        session.advance(judged);
        if((session.last!==before||points!==session.points)&&ms-prevHud<=40)updateScore(t);
      }
      if(!viewing()&&tail&&t>=session.to&&(judged>=session.to+WINDOWS[2]+GRACE||
          session.cursor===session.notes.length&&!session.holds.some(Boolean))){finish();return}
    }
    visual=t+profile()[1]/1000;
    scene.frame(ms,visual,session,config.speed,mode,viewing());
    if(viewing()){
      if(!scene.stage){menu('Сцена недоступна. Проверь аппаратное ускорение.');return}
      if(ms-prevHud>100){
        prevHud=ms;
        if(!scrub.matches(':active'))scrub.value=clamp(t,0,session.to);
        update(readout,time(clamp(t,0,session.to))+' / '+time(session.to));
        root.classList.toggle('rs-quiet',stamp()-interaction>2450&&!root.querySelector('button:focus-visible,input:focus-visible,input:active'));
      }
      return;
    }
    if(ms-prevHud>40){
      prevHud=ms;
      updateScore(t);
      played.style.transform='scaleX('+clamp((t-session.from)/(session.to-session.from),0,1)+')';
      update(elapsed,time(clamp(t,0,session.to))+'  /  '+time(session.to));
    }
  }
  scene.steady(config.steady);
  menu();
  return {
    destroy(){
      if(signal.aborted)return;
      life.abort();cancelAnimationFrame(raf);
      try{
        clearTimeout(noticeTimer);cue.clear();
        if(changedScreen&&full!==originalFull)void window.zvuk.setFullscreen(originalFull);
        abort();endCalibration();
      }finally{root.close();root.remove()}
    },
    metrics(){return {mode,variant,clip:scene.show?.clip,style:scene.show?.style,camera:scene.show?.lensFX?.shot,visual,full,steady:config.steady,stage:scene.show,guide:config.cue,counts:session?.counts,quality:config.quality,part:config.part,device:analysis?.data.device,level:config.level,bpm:session?.map.bpm,count:session?.notes.length,score:session?.points,combo:session?.combo,
      cached:analysis?.cached,next:session?.notes.find(n=>!n.state),delay,now:currentTime()}}
  };
}
