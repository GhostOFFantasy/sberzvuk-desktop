'use strict';
/* Дополнительные инструменты существующего Liquid Player. */
window.NpDetails = (() => {
  const root = $('#nowPlaying');
  const seek = $('#npSeek');
  const defaults = { wave:true, dim:0, quiet:false, hide:true, fill:true, tint:true };
  const prefs = { ...defaults };
  try {
    const saved = JSON.parse(localStorage.getItem('zg.npOptions') || '{}');
    for (const k of Object.keys(defaults)) if (typeof saved?.[k] === typeof defaults[k]) prefs[k] = saved[k];
    prefs.dim = Math.max(0, Math.min(85, prefs.dim));
  } catch {}
  let tools, trigger, sheet, focus, origin, aim, tip;
  let previousMask = '';
  let waveWidth = 0, waveHeight = 0;

  const scene = () => root.dataset.liquidScene;
  const calm = () => prefs.quiet || document.body.matches('.reduce-motion,.perf-eco') || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isOpen = () => !!sheet && !sheet.hidden;

  function waveStatus(status) {
    seek.dataset.waveState=status;
    const note=sheet?.querySelector('.nd-wave-status');
    if (!note) return;
    note.hidden=!prefs.wave;
    note.textContent=({ready:'Волна построена по звуку этой записи.', loading:'Строим волну. Для анализа может потребоваться дополнительная загрузка трека.',
      unavailable:'Для этой записи доступна обычная шкала.'})[status] || '';
  }
  function mask() {
    if (!prefs.wave || !NP.isOpen || !Player.current || document.hidden) {
      TrackWaveform.stop();
      waveStatus('off');
      return;
    }
    const job=TrackWaveform.request(mask);
    waveStatus(job?.status || 'loading');
    const bins=job?.bins;
    // В ожидании данных достаточно CSS-линии. Чтение размеров при открытии
    // принудительно пересчитывало разметку всего плеера до первого кадра.
    if (!bins) {
      if (previousMask) seek.style.removeProperty('--np-mask');
      previousMask='';
      return;
    }
    const w=waveWidth, h=waveHeight;
    if (!w || !h) return;
    const key=[job?.id,job?.status,w,h,devicePixelRatio].join('/');
    if (previousMask===key) return;
    const scale=Math.min(2,devicePixelRatio||1);
    const canvas=document.createElement('canvas');
    canvas.width=Math.round(w*scale);
    canvas.height=Math.round(h*scale);
    // Маска мала и один раз считывается целиком. Рисуем в памяти, чтобы
    // toDataURL не ждал завершения всей очереди GPU приложения.
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    if (!ctx) return;
    ctx.scale(scale,scale);
    ctx.beginPath();
    const n=Math.min(bins.length,Math.max(1,Math.floor(w/(w>860?4.65:4))));
    for (let i=0;i<n;i++) {
      const a=Math.floor(i*bins.length/n), b=Math.floor((i+1)*bins.length/n);
      let value=0;
      for (let j=a;j<b;j++) value=Math.max(value,bins[j]);
      const size=Math.max(2.5,h*.94*value/255);
      ctx.roundRect(w*(i+.5)/n-1.25,(h-size)/2,2.5,size,1.3);
    }
    ctx.fill();
    seek.style.setProperty('--np-mask',`url("${canvas.toDataURL()}")`);
    seek.style.setProperty('--np-width',w+'px');
    previousMask = key;
  }

  function setFill(on){
    prefs.fill=!!on;save();sync();
  }

  // Prefer a chromatic swatch to the black studio backdrop and lift it against dark UI.
  function lyricColor(t){
    const swatches=palette(t)||[];
    let color=null,score=-1;
    for(const value of swatches){
      const rgb=value.slice(1).match(/../g).map(s=>parseInt(s,16));
      const high=Math.max(...rgb),low=Math.min(...rgb);
      const weight=high-low+.14*high;
      if(weight>score){color=rgb;score=weight;}
    }
    if(!color || Math.max(...color)-Math.min(...color)<16)return '#cddbf1';
    const light=([r,g,b])=>.2126*r+.7152*g+.0722*b;
    const mix=Math.min(.76,Math.max(.15,(184-light(color))/(255-light(color))));
    return 'rgb('+color.map(v=>Math.round(v+(255-v)*mix)).join(' ')+')';
  }
  function tint(t){
    root.classList.toggle('np-tint',prefs.tint);
    root.style.setProperty('--np-lyric',lyricColor(t));
  }
  function track(t) {
    tint(t);
    const s = Player.source || {};
    const key = s.collectionKey || s.originKey || (s.playlistId ? 'playlist:' + s.playlistId : '');
    const match = /^(playlist|release):(.+)$/.exec(key);
    const fixed = { wave:'Мой поток', ewave:'Волна', radio:'Радио' };
    const type = match?.[1];
    const label = type==='playlist' ? 'Из плейлиста' : type==='release' ? 'Из альбома' : fixed[s.kind] || 'Сейчас играет';
    const name = s.kind==='wave'?(s.provider==='zvuk'?'Звук':'Nova · '+MyFlow.mode):s.title || t?.release?.title || '';
    aim = match ? { view:type, id:match[2] } : s.kind==='wave'?{view:'wave'}:null;
    origin.hidden = !t || !name;
    origin.disabled = !aim;
    origin.title = label + ' · ' + name;
    origin.setAttribute('aria-label', origin.title);
    $('small',origin).textContent = label;
    $('b',origin).textContent = name;
    mask();
  }

  function apply() {
    tint(Player.current);
    root.classList.toggle('np-quiet', prefs.quiet);
    root.style.setProperty('--np-shade', prefs.dim / 100);
    seek.classList.toggle('np-wave', prefs.wave);
    mask();
  }
  function save() {
    try { localStorage.setItem('zg.npOptions', JSON.stringify(prefs)); } catch {}
    apply();
  }
  function close(restore = false) {
    if (!isOpen()) return;
    sheet.hidden = true;
    trigger.setAttribute('aria-expanded','false');
    tools.layout(false);
    if (restore) trigger.focus({ preventScroll:true });
  }
  function solo(on) {
    close();
    root.classList.toggle('np-solo',on);
    const exit = $('#npSoloExit');
    const restore = exit === document.activeElement;
    exit.hidden = !on;
    for (const el of $$('.lg-top-row,.lg-top-actions,.lg-info-column,.lg-bar',root)) el.inert = on;
    if (on) exit.focus({ preventScroll:true });
    else if (restore) trigger.focus({ preventScroll:true });
  }
  const toggle = (id,title) => `<div class="nd-opt">${title}<button type="button" class="switch" role="switch" data-nd="${id}" aria-label="${title}"></button></div>`;
  function sync() {
    if (!isOpen()) return;
    const {size, dual} = tools.reading();
    const tr = App.translation;
    const flags = {...prefs,fill:Verse.mode()!=='off',translate:tr.on,dual};
    for (const btn of $$('button[data-nd]',sheet)) {
      const k = btn.dataset.nd;
      if (btn.dataset.style) {
        btn.setAttribute('aria-pressed',String((btn.dataset.style==='wave')===prefs.wave));
      } else if (btn.dataset.size != null) {
        btn.setAttribute('aria-pressed',String(+btn.dataset.size === size));
      } else if (k in flags) {
        btn.setAttribute('aria-checked',String(flags[k]));
        btn.classList.toggle('on',!!flags[k]);
      }
    }
    const both = $('[data-nd="dual"]',sheet);
    if (both) {
      both.closest('.nd-opt').hidden = !(tr.on && tr.data && tr.trackId === App.lyrics.trackId);
      $('[data-nd="translate"]',sheet).disabled = !tr.on && (!App.lyrics.data || App.lyrics.data==='none');
      $('.nd-lang',sheet).textContent = tr.loading ? 'Переводим…' : tr.error && tr.on ? 'Перевод недоступен' : 'Перевод';
    }
  }
  function open() {
    if (isOpen()) return close(true);
    if (App.panel==='queue') App.closePanel();
    if (NP.eqOpen) NP.closeEq(false);
    if (!['cover','lyrics'].includes(scene())) return NP.openSceneSettings();
    const reading = scene()==='lyrics';
    const sizes = tools.sizes;
    sheet.innerHTML = `<header><h2>${reading?'Текст песни':'Обложка'}</h2><button class="icon-btn" data-nd="close" aria-label="Закрыть">${icon('close')}</button></header>
      <div class="nd-content">
      ${reading?`<h3>Размер текста</h3><div class="nd-sizes">${sizes.map((v,i)=>`<button data-nd="size" data-size="${i}">${v}%</button>`).join('')}</div>
        <div class="nd-opt"><span class="nd-lang">Перевод</span><button class="switch" role="switch" aria-label="Перевод" data-nd="translate"></button></div>
        ${toggle('dual','Два языка')}${toggle('fill','Заполнение строки')}${toggle('tint','Цвет текста по обложке')}`:
        `<button class="nd-action" data-nd="solo">${icon('expand')}Только обложка${icon('chevronRight')}</button>
         <button class="nd-action" data-nd="visual">${icon('viz')}Настроить визуализатор${icon('chevronRight')}</button>`}
      <label class="nd-opt" for="npShade">Затемнение фона<output>${prefs.dim}%</output></label>
      <input id="npShade" type="range" min="0" max="85" step="1" value="${prefs.dim}" style="--pct:${prefs.dim/85*100}%">
      <h3>Полоса времени</h3><div class="nd-sizes nd-timeline" role="group" aria-label="Полоса времени"><button data-nd="wave" data-style="wave">${icon('wave')}Волна</button><button data-nd="wave" data-style="line">${icon('timeline')}Обычная</button></div><p class="nd-wave-status" role="status"></p>${toggle('quiet','Уменьшить движение')}${toggle('hide','Скрывать пульт в сценах')}
      <details><summary>${icon('type')}Горячие клавиши</summary>${[['Пауза','Пробел'],['Сменить трек','Ctrl + ← / →'],['Позиция ±10 с','Shift + ← / →'],['Громкость','Ctrl + ↑ / ↓'],['Без звука','M'],['Нравится','Ctrl + L'],['Назад','Esc']].map(([a,b])=>`<div class="nd-key">${a}<kbd>${b}</kbd></div>`).join('')}</details></div>`;
    sheet.querySelector('summary').tabIndex=0;
    sheet.setAttribute('aria-label', reading ? 'Настройки текста' : 'Настройки обложки');
    trigger.setAttribute('aria-controls',sheet.id);
    trigger.setAttribute('aria-expanded','true');
    sheet.hidden=false;
    tools.layout(true);
    sheet.scrollTop=0;
    mask();
    sync();
    focus.focus();
  }

  function locate(target) {
    if (!NP.isOpen || !tools) return;
    const mode = ['shade','wave'].includes(target) ? 'cover' : 'lyrics';
    if (scene() !== mode) tools.scene(mode, false);
    if (!isOpen()) open();
    const control = target === 'shade' ? $('#npShade',sheet) :
      $(`[data-nd="${target}"][aria-pressed="true"]`,sheet) || $(`[data-nd="${target}"]`,sheet);
    if (!control) return;
    if (control.disabled) {
      toast('Перевод станет доступен, когда загрузится текст песни');
      control.parentElement.tabIndex = -1;
    }
    const focusTarget = control.disabled ? control.parentElement : control;
    focusTarget.focus({preventScroll:true});
    control.scrollIntoView({block:'nearest',behavior:'instant'});
    focusTarget.classList.add('ns-found-control');
    setTimeout(()=>focusTarget.classList.remove('ns-found-control'),1800);
  }

  function mount(callbacks) {
    tools=callbacks;
    trigger=$('#liquidSettings');
    trigger.setAttribute('aria-haspopup','dialog');
    trigger.setAttribute('aria-expanded','false');
    trigger.addEventListener('click',open);
    root.insertAdjacentHTML('beforeend',`<section class="nd-sheet" id="npOptions" hidden role="dialog" aria-label="Настройки плеера"></section>
      <button id="npSoloExit" class="glass-btn" hidden>${icon('chevronDown')}Вернуть управление</button>`);
    sheet=$('#npOptions');
    focus=trapFocus(sheet,{initial:'[data-nd="close"]',onEscape:()=>close(true)});
    $('#npSoloExit').addEventListener('click',()=>solo(false));
    $('.lg-top-row',root).insertAdjacentHTML('afterbegin','<button id="npOrigin" hidden><small></small><b></b></button>');
    origin=$('#npOrigin');
    window.addEventListener('zg:flow',()=>{if(NP.isOpen&&Player.source?.kind==='wave')track(Player.current)});
    origin.addEventListener('click',()=>{ if (aim) App.navigate(aim.view,{id:aim.id}); });
    sheet.addEventListener('click',e=>{
      const b=e.target.closest('button[data-nd]');
      if (!b) return;
      const k=b.dataset.nd;
      if (k==='close') return close(true);
      if (k==='solo') return solo(true);
      if (k==='visual') {
        close();
        tools.scene('visualizer',true);
        NP.openSceneSettings();
        return;
      }
      if (k==='size') tools.resize(+b.dataset.size);
      else if(k==='translate') $('#liquidLyricsTranslate').click();
      else if(k==='dual') $('#liquidDual').click();
      else if(k==='fill') Verse.change(Verse.mode()==='off'?'auto':'off');
      else if(typeof prefs[k]==='boolean') {
        prefs[k]=k==='wave'?b.dataset.style==='wave':!prefs[k];
        save();
        if(k!=='wave')tools.refresh();
      }
      sync();
    });
    sheet.addEventListener('input',e=>{
      if(e.target.id!=='npShade')return;
      prefs.dim=+e.target.value;
      $('output',sheet).textContent=prefs.dim+'%';
      e.target.style.setProperty('--pct',prefs.dim/85*100+'%');
      root.style.setProperty('--np-shade',prefs.dim/100);
    });
    sheet.addEventListener('change',save);
    document.addEventListener('pointerdown',e=>{
      if (isOpen()&&!sheet.contains(e.target)&&!trigger.contains(e.target))close();
    },true);
    document.addEventListener('keydown',e=>{
      if (e.key!=='Escape' || !NP.isOpen || (!isOpen()&&!root.classList.contains('np-solo'))) return;
      e.preventDefault();e.stopImmediatePropagation();
      if(isOpen())close(true);else solo(false);
    },true);
    tip=document.createElement('span');
    tip.className='nd-time';
    tip.setAttribute('aria-hidden','true');
    seek.appendChild(tip);
    const preview=e=>{
      if (!prefs.wave) return;
      const rect=seek.getBoundingClientRect();
      const p=Math.max(0,Math.min(1,(e.clientX-rect.left)/rect.width));
      tip.textContent=fmtTime(p*(Player.audio.duration || Player.current?.duration || 0));
      tip.style.left=`clamp(24px,${p*100}%,100% - 24px)`;
    };
    seek.addEventListener('pointermove',preview);
    seek.addEventListener('pointerdown',preview);
    // При изменении ширины панели не кодируем новый PNG на каждом кадре.
    Player.on('stream',mask);
    document.addEventListener('visibilitychange',()=>{
      if (window.TrackWaveform && NP.isOpen) mask();
    });
    let maskTimer;
    new ResizeObserver(([{contentRect}]) => {
      clearTimeout(maskTimer);
      if (!contentRect.width) return;
      waveWidth=Math.round(contentRect.width);
      waveHeight=Math.round(contentRect.height);
      if (!prefs.wave || !NP.isOpen) return;
      seek.style.setProperty('--np-width',waveWidth+'px');
      maskTimer = setTimeout(mask, 90);
    }).observe(seek);
    apply();
  }
  function reset(){
    Verse.bind('clip',null);Verse.bind('hint',null);
    close();
    if(root.classList.contains('np-solo'))solo(false);
  }
  return {mount,locate,track,mask,setFill,get hasFill(){return prefs.fill},sync,reset,isOpen,calm,get autoHide(){return prefs.hide;}};
})();
