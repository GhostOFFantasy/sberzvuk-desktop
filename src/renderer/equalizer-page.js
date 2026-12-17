'use strict';
window.EqualizerPage = (() => {
  const glyphs = {
    cans:'<path d="M3 15v-3a9 9 0 0 1 18 0v3"/><rect x="3" y="12" width="5" height="9" rx="2"/><rect x="16" y="12" width="5" height="9" rx="2"/>',
    undo:'<path d="M9 5 3 11l6 6M3 11h11c5 0 7 3 7 8"/>',
    redo:'<path d="m15 5 6 6-6 6m6-6H10c-5 0-7 3-7 8"/>',
    copy:'<rect x="9" y="9" width="12" height="12" rx="3"/><path d="M15 6a3 3 0 0 0-3-3H6a3 3 0 0 0-3 3v6a3 3 0 0 0 3 3"/>',
    bass:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
    help:'<circle cx="12" cy="12" r="9"/><path d="M9.6 9a2.5 2.5 0 1 1 3.9 2c-1 .6-1.5 1-1.5 2.4M12 17h.01"/>',
    curve:'<path d="M2 17c6 0 3-10 9-10s5 9 11 9"/>',
  };
  const ico = name => glyphs[name]
    ? `<span class="i" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${glyphs[name]}</svg></span>` : icon(name);
  const db = v => (v>0?'+':'')+String(v).replace('.',',');
  const colors = ['#63e3db','#5ce1ed','#62d8ff','#66c2ff','#7aaaff','#909eff','#a39aff','#b299ff','#c09aff','#d8a4ff'];
  const tips = ['Саббас · глубина','Бас · удар','Бас · плотность','Нижняя середина · тепло','Середина · полнота','Середина · голос',
    'Разборчивость вокала','Атака и детали','Яркость тарелок','Верхние обертоны'];
  const effects = [
    ['bass','Басы','Глубина низких частот','bass'],
    ['crystal','Кристалл','Ярче верх, меньше гула','sparkle'],
    ['boost','Громкость+','С ограничителем пиков','bolt'],
  ];
  const tabs = [['eq','Настройка'],['layout','Пресеты'],['cans','Наушники']];
  const toggle = (id,title) => `<button class="nx-toggle" id="${id}" role="switch" aria-label="${title}"></button>`;
  const action = (key,title,symbol) => `<button class="nx-btn" data-tool="${key}" title="${title}" aria-label="${title}">${ico(symbol)}</button>`;
  const save = `<button class="nx-btn nx-save" data-eqsave aria-label="Сохранить как новый пресет" title="Сохранить как новый пресет">${ico('plus')}<span>Сохранить</span></button>`;
  function shape(values) {
    const y = values.map(v=>120-v*10);
    let path = `M0 ${y[0]} H50`;
    for (let i=1; i<10; i++) {
      const x = i*100;
      path += ` C${x-8} ${y[i-1]} ${x+8} ${y[i]} ${x+50} ${y[i]}`;
    }
    return path+' H1000';
  }
  function mini(bands) {
    const path = shape(bands);
    return `<svg class="nx-mini" viewBox="0 0 1000 240" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 120H1000" stroke="currentColor" opacity=".2" vector-effect="non-scaling-stroke"/>
      <path d="${path} V240H0Z" fill="url(#nxMist)"/>
      <path d="${path}" stroke="url(#nxSpectrum)" fill="none" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
  }
  function plot() {
    return `<div class="nx-plot">
      <div class="nx-axis" aria-hidden="true"><b>дБ</b><b>Гц</b>${['+12','+6','0','−6','−12'].map((v,i)=>`<span style="top:${i*25}%">${v}</span>`).join('')}</div>
      <div class="nx-stage">
        <div class="nx-plane">
          <canvas id="eqCanvas" aria-hidden="true"></canvas>
          <svg class="nx-ribbon" viewBox="0 0 1000 240" preserveAspectRatio="none" aria-hidden="true">
            <defs><path id="nxLine" vector-effect="non-scaling-stroke"/></defs>
            <path id="nxShade" fill="url(#nxMist)"/>
            <use href="#nxLine" stroke="url(#nxSpectrum)" stroke-width="10" class="nx-glow" fill="none"/>
            <use href="#nxLine" stroke="url(#nxSpectrum)" stroke-width="2.7" fill="none"/>
          </svg>
        </div>
        ${AudioFX.FREQS.map((f,i)=>Views.eq.slider(i,AudioFX.LABELS[i])).join('')}
      </div>
    </div>`;
  }
  function main() {
    return `<div class="nx-console nx-box" id="eqPanel">
      <div class="nx-head">
        <div class="nx-pick">${ico('eq')}<select id="nxPreset" aria-label="Выбрать пресет"></select>${ico('chevronDown')}</div>
        ${save}
        <div class="nx-spacer"></div>
        <button class="nx-btn" data-tool="response" title="Показать расчётную частотную характеристику с предусилением и улучшателями">${ico('curve')}АЧХ</button>
        <button class="nx-btn" id="eqReset" title="Выровнять полосы и обнулить предусиление" aria-label="Сбросить полосы и предусиление">${ico('refresh')}<span>Сбросить</span></button>
      </div>
      ${plot()}
      <div class="nx-footer">
        <label for="nxPre">Предусиление</label>
        <input class="range" id="nxPre" aria-label="Предусиление" title="Шаг 0,1 дБ. Двойной щелчок возвращает 0 дБ" type="range" min="-12" max="6" step=".1">
        <output for="nxPre" id="nxDb"></output>
        <button class="nx-btn" data-tool="auto" title="Один раз подобрать уровень по расчётной АЧХ">Авто</button>
        <div class="nx-comp">Компрессор ${toggle('eqComp','Компрессор')}</div>
      </div>
    </div>
    <div id="nxHint"></div>
    <section id="eqEnhancers">
      <div class="nx-row"><h2>Улучшатели звука</h2>
        <button id="eqEnhancersReset" class="nx-link" title="Обнулить все три улучшателя">${ico('refresh')}Сбросить</button>
      </div>
      <div class="nx-fx">${effects.map(([id,title,sub,symbol])=>`
        <label class="nx-box nx-effect" title="${sub}">
          <span class="nx-emblem">${ico(symbol)}</span><span><b>${title}</b><small>${sub}</small></span>
          <output data-enhancer-value="${id}"></output>
          <input type="range" class="range" aria-label="${title}" min="0" max="100" step="1" data-enhancer="${id}">
        </label>`).join('')}</div>
    </section>`;
  }
  function catalog() {
    return `<div class="nx-row nx-catalog">
      <div class="nx-group" role="group" aria-label="Показать пресеты">
        <button data-filter="all">Все</button><button data-filter="stock">Готовые</button><button data-filter="own">Мои</button>
      </div>
      <label class="nx-search">${ico('search')}<input type="search" aria-label="Найти пресет" placeholder="Найти пресет"></label>${save}
    </div>
    <div id="eqManage"></div>
    <div id="eqPresets"></div><p id="nxEmpty" hidden>Ничего не найдено. Попробуйте другое название или выберите «Все».</p>`;
  }
  function shell(headphones) {
    return `<div class="nx">
      <svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
        <linearGradient id="nxSpectrum" gradientUnits="userSpaceOnUse" x2="1000"><stop stop-color="#55ead7"/><stop offset=".31" stop-color="#56ceff"/><stop offset=".62" stop-color="#9197ff"/><stop offset="1" stop-color="#da98ff"/></linearGradient>
        <linearGradient id="nxMist" x2="0" y2="1"><stop stop-color="#98ceff" stop-opacity=".32"/><stop offset="1" stop-color="#8e9dff" stop-opacity="0"/></linearGradient>
      </defs></svg>
      <header class="nx-row">
        <h1>Эквалайзер</h1>
        <button class="nx-btn" id="eqLock"></button>
        <b id="nxOn"></b>${toggle('eqSwitch','Включить эквалайзер')}
      </header>
      ${AudioFX.ready ? '' : '<p role="status">Web Audio недоступен. Изменения не слышны.</p>'}
      <div class="nx-row nx-sub">
        <nav aria-label="Разделы эквалайзера">${tabs.map(([glyph,name],i)=>`<button data-nx-tab="${i}">${ico(glyph)}${name}</button>`).join('')}<i></i></nav>
        <div class="nx-tools">
          ${action('help','Как настроить звук и сравнить варианты','help')}
          ${action('undo','Отменить правку (Ctrl + Z)','undo')}${action('redo','Повторить правку (Ctrl + Y)','redo')}
          <span class="nx-compare">Сравнить</span>
          <div class="nx-group" role="group" aria-label="Сравнить два варианта звука" aria-describedby="nxKeep">
            <button data-slot="0" title="Слушать вариант A">A</button><button data-slot="1" title="Слушать вариант B">B</button>
          </div>
          ${action('copy','Копировать настройки в другой вариант','copy')}
        </div>
      </div>
      <div class="nx-sound"><strong id="nxActiveSound" role="status"></strong>
        <span id="nxKeep">A/B действует до ухода со страницы. Сохранится выбранный звук.</span>
      </div>
      <aside class="nx-guide nx-box" hidden id="nxGuide">
        <div><b>Сравнение A/B</b>В начале оба варианта одинаковы. Измените A, затем включите B, чтобы услышать разницу. Кнопка копирования заменяет соседний вариант. После ухода со страницы останется выбранный звук.</div>
        <div><b>Полосы и пресеты</b>Слева бас, справа высокие частоты. Двойной щелчок возвращает 0 дБ, колесо и стрелки меняют уровень на 0,5 дБ. Именные пресеты запоминают правки автоматически.</div>
        <div><b>Уровень и АЧХ</b>«Авто» один раз снижает предусиление с учётом подъёма частот. АЧХ показывает расчётную кривую без компрессора и лимитера. Улучшатели работают и при выключенном эквалайзере.</div>
      </aside>
      <div data-nx-pane="0">${main()}</div>
      <div data-nx-pane="1" hidden>${catalog()}</div>
      <div data-nx-pane="2" hidden>${headphones()}</div>
    </div>`;
  }

  function mount(view,params,signal,headphones) {
    view.innerHTML = shell(headphones);
    const root = view.querySelector('.nx');
    const $ = sel => root.querySelector(sel);
    const all = sel => [...root.querySelectorAll(sel)];
    const listen = (el,type,fn,capture=false) => el.addEventListener(type,fn,{signal,capture});
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    const calm = () => reduce.matches || document.body.matches('.reduce-motion,.perf-eco');
    const pressed = (el,on) => {
      el.classList.toggle('on',!!on);
      el.setAttribute(el.matches('[role=switch]')?'aria-checked':'aria-pressed',String(!!on));
    };
    const fx = AudioFX;
    const slotNames = ['A','B'];
    // Сравнение хранит только звучание. Оно не откатывает библиотеку пресетов.
    function takeSound() {
      const { enabled,preset,bands,preamp,compressor,enhancers } = fx.eq;
      return structuredClone({enabled,preset,bands,preamp,compressor,enhancers});
    }
    let slot = 0, other = takeSound();
    const snapshot = () => ({eq:structuredClone(fx.eq),slot,other});
    // Один жест ползунка даёт одну запись. В истории учитываем обе стороны A/B и операции с пресетами.
    let previous = snapshot(), restoring = false;
    const past = [], future = [];
    let gesture, lastEdit = 0, pointerId;
    function group(key) {
      if (gesture!==key || (pointerId==null && performance.now()-lastEdit>420)) lastEdit = 0;
      gesture = key;
    }
    function changed() {
      const state = fx.eq;
      if (gesture && pointerId==null && performance.now()-lastEdit>420) lastEdit=0;
      if (!restoring && !state.locked && !previous.eq.locked) {
        if (!gesture || !lastEdit) {
          past.push(previous);
          if (past.length>40) past.shift();
        }
        lastEdit = performance.now();
        future.length = 0;
      }
      previous = snapshot();
      sync();
    }
    function restore(next) {
      restoring = true;
      try {
        slot = next.slot;
        other = next.other;
        fx.eq = {...next.eq,locked:fx.eq.locked};
        fx._changed();
      } finally { restoring = false; }
    }
    function travel(from,to) {
      if (!from.length) return;
      to.push(previous);
      restore(from.pop());
    }
    function compare(newSlot) {
      if (newSlot===slot) return;
      const next = {...fx.eq,...structuredClone(other)};
      other = takeSound();
      slot = newSlot;
      // При несовпадении с изменённым или удалённым пресетом держим копию в «Своём».
      const saved = fx.userPreset(next.preset);
      if (next.preset==='custom' || (next.preset?.startsWith('u:') && (!saved ||
          saved.preamp!==next.preamp || saved.bands.some((v,i)=>v!==next.bands[i])))) {
        next.preset = 'custom';
        next.custom = { bands:next.bands.slice(), preamp:next.preamp };
      }
      fx.eq = next;
      fx._changed();
    }
    function marker() {
      const b = $('nav [aria-current]');
      if (!b) return;
      const line = $('nav i'), width = b.offsetWidth, x = b.offsetLeft;
      positionTabMarker(line, width, x);
    }
    let tab = -1, tabAnimation;
    function choose(n) {
      const old = tab;
      if (old === n) return;
      tabAnimation?.cancel();
      tab = params.eqTab = n;
      all('[data-nx-tab]').forEach((b,i)=> {
        if (i===n) b.setAttribute('aria-current','page');
        else b.removeAttribute('aria-current');
      });
      all('[data-nx-pane]').forEach((p,i)=> {
        p.hidden = i!==n;
        if (!p.hidden && old!==n && old>=0 && !calm()) tabAnimation = p.animate(
          [{opacity:.25,transform:`translateX(${n>old ? 12:-12}px)`},{opacity:1,transform:'none'}],
          {duration:240,easing:'cubic-bezier(.18,.8,.26,1)'});
      });
      if (old>=0) document.getElementById('scroller').scrollTop = 0;
      marker();
      if (n===0) draw(true);
      if (n===1) updateMinis();
    }
    let layer = false, frame = 0, previousY, currentKey, response;
    const freqs = Float32Array.from({length:301},(_,i)=>Math.min((fx.ctx?.sampleRate || 44100)*.499, 32 * 500 ** ((i/300-.05)/.9)));
    function curve() {
      const key = JSON.stringify([fx.eq.bands,fx.eq.enhancers]);
      if (key!==currentKey) {
        response = fx.targetResponse(freqs);
        currentKey = key;
      }
      return response;
    }
    function draw(instant=false) {
      cancelAnimationFrame(frame);
      if (tab!==0) return;
      const values = fx.eq.bands;
      const start = previousY;
      const paint = v => {
        previousY = v;
        const d = layer && fx.ready
          ? Array.from(curve(),(gain,i)=>`${i?'L':'M'}${(i*1000/300).toFixed(1)} ${Math.max(0,Math.min(240,120-(fx.eq.preamp+gain)*10)).toFixed(1)}`).join(' ')
          : shape(v);
        $('#nxLine').setAttribute('d',d);
        $('#nxShade').setAttribute('d',d+' V240H0Z');
      };
      if (!start || instant || layer || calm() || gesture || root.querySelector('.vs.drag')) return paint(values.slice());
      const begin = performance.now();
      function step(t) {
        const progress = 1-(1-Math.min(1,Math.max(0,t-begin)/260))**3;
        paint(values.map((v,i)=>start[i]+(v-start[i])*progress));
        if (progress<1) frame = requestAnimationFrame(step);
      }
      frame = requestAnimationFrame(step);
    }
    let catalogKey, manageKey, selectedKey, controlsKey, filter = 'all', lockState;
    function filterCards() {
      const term = $('.nx-search input').value.trim().toLowerCase().replaceAll('ё','е');
      all('[data-filter]').forEach(b=>pressed(b,b.dataset.filter===filter));
      for (const card of all('#eqPresets button')) {
        card.hidden = (filter!=='all' && card.dataset.kind!==filter) ||
          !card.textContent.toLowerCase().replaceAll('ё','е').includes(term);
      }
      $('#nxEmpty').hidden = !!$('#eqPresets button:not([hidden])');
    }
    // При движении полосы не создаём заново каталог и выпадающий список.
    function updateMinis() {
      for (const card of all('#eqPresets [data-kind=own]')) {
        const id=card.dataset.eqp;
        const bands = id==='custom' ? fx.eq.custom?.bands : fx.userPreset(id)?.bands;
        const d=shape(bands || fx.PRESETS.flat.bands);
        const svg=card.querySelector('.nx-mini');
        if (svg.dataset.curve===d) continue;
        svg.dataset.curve=d;
        svg.querySelector('path:nth-child(2)').setAttribute('d',d+' V240H0Z');
        svg.querySelector('path:last-child').setAttribute('d',d);
      }
    }
    function library() {
      const e = fx.eq;
      const key = JSON.stringify(e.user?.map(p=>[p.id,p.name]));
      const selection = JSON.stringify([key,e.preset,e.enabled]);
      if (key===catalogKey && tab===1) updateMinis();
      if (selection===selectedKey) return;
      selectedKey=selection;
      if (key!==catalogKey) {
        catalogKey = key;
        const list = [
          ...Object.entries(fx.PRESETS).map(([id,p])=>({id,...p,kind:'stock'})),
          {id:'custom',name:'Свой',bands:e.custom?.bands || fx.PRESETS.flat.bands,kind:'own'},
          ...(e.user || []).map(p=>({...p,kind:'own'})),
        ];
        const option = p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`;
        $('#nxPreset').innerHTML = ['stock','own'].map(k=>`<optgroup label="${k==='stock'?'Готовые':'Мои'}">${list.filter(p=>p.kind===k).map(option).join('')}</optgroup>`).join('') +
          HeadphoneEQ.models.map(m=>`<optgroup label="${esc(m.name)}">${m.presets.map(option).join('')}</optgroup>`).join('');
        $('#eqPresets').innerHTML = list.map(p=>`<button class="nx-card nx-box" data-eqp="${esc(p.id)}" data-kind="${p.kind}" title="${esc(p.name)}">
          <span>${esc(p.name)}</span>${ico('check')}${mini(p.bands)}</button>`).join('');
        filterCards();
      }
      $('#nxPreset').value = e.preset;
      $('#nxPreset').title = fx.presetName();
      const user = fx.userPreset(e.preset);
      const manage = JSON.stringify([e.preset,user?.name]);
      if (manage!==manageKey) {
        manageKey = manage;
        $('#eqManage').innerHTML = user
          ? `<b>${esc(user.name)}</b><span>Правки сохраняются в этом пресете</span>
            <button class="nx-btn" data-eqrename>${ico('edit')}Переименовать</button>
            <button class="nx-btn" data-eqdelete>${ico('trash')}Удалить</button>`
          : '<span>«Свой» запоминает последнюю ручную настройку. Сохраните её под именем, чтобы вернуться к ней позже.</span>';
      }
      for (const b of all('[data-eqp]')) {
        const selected = b.dataset.eqp===e.preset;
        pressed(b,selected);
        if (b.closest('.hq-preset')) {
          b.closest('.hq-preset').classList.toggle('active',selected);
          b.textContent = selected ? 'Выбрано' : 'Применить';
        }
      }
      const hp = HeadphoneEQ.get(e.preset);
      for (const model of all('.hq-model')) {
        const state = model.querySelector('[data-hq-state]');
        const active = hp?.modelId===model.dataset.hqModel;
        state.textContent = active ? hp.name : '';
        state.classList.toggle('active',active);
      }
    }
    const range = (input,v) => {
      input.value = v;
      input.style.setProperty('--p',`${100*(v-input.min)/(input.max-input.min)}%`);
    };
    function sync() {
      const e = fx.eq, locked = !!e.locked;
      if (lockState!==locked) {
        lockState=locked;
        const lock = $('#eqLock');
        lock.innerHTML = ico(locked?'lock':'unlock')+`<span>${locked?'Защищено':'Блокировка'}</span>`;
        lock.title = locked ? 'Разблокировать настройки' : 'Защитить параметры от случайных изменений';
        lock.setAttribute('aria-label',lock.title);
        pressed(lock,locked);
        $('#eqPanel').classList.toggle('locked',locked);
      }
      pressed($('#eqSwitch'),e.enabled);
      $('#nxOn').textContent = e.enabled ? 'Включён' : 'Выключен';
      $('#eqPanel').classList.toggle('off',!e.enabled);
      pressed($('#eqComp'),e.compressor);
      pressed($('[data-tool=response]'),layer);
      all('[data-slot]').forEach((b,i)=>pressed(b,i===slot));
      const current = $('#nxActiveSound');
      const description = slotNames[slot]+' · '+fx.presetName();
      if (current.textContent !== description) current.textContent = description;
      const copy = $('[data-tool=copy]');
      copy.title = `Скопировать ${slotNames[slot]} в ${slotNames[1-slot]}`;
      copy.setAttribute('aria-label',copy.title);
      range($('#nxPre'),e.preamp);
      $('#nxDb').textContent = `${db(e.preamp)} дБ`;
      $('#nxPre').setAttribute('aria-valuetext',$('#nxDb').textContent);
      for (const [id] of effects) {
        const val = e.enhancers?.[id] || 0;
        range($(`[data-enhancer="${id}"]`),val);
        $(`[data-enhancer-value="${id}"]`).textContent = val+'%';
      }
      root.classList.toggle('nx-fast',!!gesture);
      Views.eq.paint(root,'');
      draw();
      library();
      const controls = selectedKey+locked;
      if (controls!==controlsKey) {
        controlsKey=controls;
        for (const b of all('[data-slot],[data-tool=copy],[data-eqp],[data-eqsave],[data-eqrename],[data-eqdelete],#eqReset,#eqComp,#nxPre,#nxPreset,#eqEnhancersReset,[data-enhancer]')) b.disabled = locked;
      }
      $('[data-tool=undo]').disabled = locked || !past.length;
      $('[data-tool=redo]').disabled = locked || !future.length;
      $('[data-tool=auto]').disabled = locked || !fx.ready;
      $('[data-tool=response]').disabled = !fx.ready;
      $('#nxHint').textContent = layer ? 'АЧХ учитывает полосы, предусиление и улучшатели при включённом эквалайзере. Компрессор и лимитер не учитываются.'
        : !e.enabled ? 'Эквалайзер выключен. Улучшатели работают независимо.'
        : locked ? 'Настройки защищены. Нажмите на замок, чтобы изменить их.'
        : fx.userPreset(e.preset) ? 'Изменения полос и предусиления сохраняются в выбранном пресете.'
        : 'Двойной щелчок по полосе вернёт 0 дБ. Колесо мыши и стрелки меняют уровень на 0,5 дБ.';
    }
    const setPreset = id => {
      if (fx.eq.locked) return;
      fx.setPreset(id,true);
    };
    const slider = el => el.closest?.('.vs,input[type=range]');
    listen(root,'pointerdown',e=>{
      const target = slider(e.target);
      lastEdit=0;
      pointerId = target ? e.pointerId : null;
      group(target);
    },true);
    const end = e=>{
      if (e.pointerId===pointerId) {
        pointerId=null;
        gesture=null;
        lastEdit=0;
      }
    };
    listen(window,'pointerup',end,true);
    listen(window,'pointercancel',end,true);
    listen(root,'wheel',e=>group(slider(e.target)),true);
    listen(root,'keydown',e=>{
      group(slider(e.target));
      if (e.ctrlKey && !e.altKey && ['KeyZ','KeyY'].includes(e.code) && !e.target.matches('input[type=search]') && !fx.eq.locked) {
        e.preventDefault();
        group(null);
        if (e.code==='KeyY' || e.shiftKey) travel(future,past);
        else travel(past,future);
        return;
      }
      if (e.target.matches('nav button') && !e.altKey && !e.ctrlKey && ['ArrowRight','ArrowLeft','Home','End'].includes(e.key)) {
        e.preventDefault();
        choose(e.key==='Home'?0:e.key==='End'?2:(tab+(e.key==='ArrowRight'?1:2))%3);
        $('nav [aria-current]').focus({preventScroll:true});
      }
    },true);
    listen(root,'change',e=>{
      if (e.target.id==='nxPreset') {
        group(null);
        setPreset(e.target.value);
      }
    });
    listen(root,'input',e=>{
      const el=e.target;
      if (el.type==='search') return filterCards();
      if (fx.eq.locked) return sync();
      if (el.type!=='range') return;
      group(el);
      if (el.id==='nxPre') fx.setPreamp(Number(el.value));
      else fx.setEnhancer(el.dataset.enhancer,el.value);
    });
    listen($('#nxPre'),'wheel',e=>{
      if (fx.eq.locked || !e.deltaY || e.ctrlKey) return;
      e.preventDefault();
      fx.setPreamp(fx.eq.preamp + (e.deltaY<0 ? .1 : -.1));
    });
    listen(root,'dblclick',e=>{
      if (e.target.id==='nxPre' && !fx.eq.locked) fx.setPreamp(0);
    });
    listen(root,'click',async e=>{
      const b=e.target.closest('button');
      if (!b || b.disabled) return;
      const d=b.dataset, state=fx.eq;
      group(null);
      if (d.nxTab!==undefined) return choose(Number(d.nxTab));
      if (d.filter) { filter=d.filter; filterCards(); return; }
      if (d.hqToggle) {
        const model=b.closest('.hq-model'),drawer=model.querySelector('.hq-drawer');
        const open=model.classList.toggle('open');
        b.setAttribute('aria-expanded',String(open));
        drawer.inert=!open;
        drawer.setAttribute('aria-hidden',String(!open));
        return;
      }
      if (b.id==='eqLock') return fx.setLocked(!state.locked);
      if (b.id==='eqSwitch') return fx.setEnabled(!state.enabled);
      if (d.tool==='help') {
        $('#nxGuide').hidden = !$('#nxGuide').hidden;
        b.setAttribute('aria-expanded',String(!$('#nxGuide').hidden));
        return;
      }
      if (d.tool==='response') { layer=!layer;sync();return; }
      if (state.locked) return;
      if (d.slot!==undefined) return compare(Number(d.slot));
      if (d.tool==='copy') {
        other=takeSound();
        past.push(previous);
        if (past.length>40) past.shift();
        future.length=0;
        previous=snapshot();
        sync();
        toast(`Вариант ${slotNames[slot]} скопирован в ${slotNames[1-slot]}`);
        return;
      }
      if (d.tool==='undo') return travel(past,future);
      if (d.tool==='redo') return travel(future,past);
      if (d.tool==='auto') {
        const peak=Math.max(0,...curve());
        const level=peak<.001 ? 0 : Math.max(-12,-Math.ceil(peak*10)/10);
        if (level!==state.preamp) fx.setPreamp(level);
        toast(peak>12 ? 'Достигнут предел −12 дБ. Уменьшите подъём полос или улучшатели.' : `По расчётной АЧХ выбрано ${db(level)} дБ`);
        return;
      }
      if (d.eqp) return setPreset(d.eqp);
      if (b.id==='eqReset') return fx.reset();
      if (b.id==='eqEnhancersReset') return fx.resetEnhancers();
      if (b.id==='eqComp') {
        fx.setCompressor(!state.compressor,true);
        return;
      }
      if ('eqsave' in d) {
        const name=await modal({title:'Сохранить пресет',text:'Сохранятся десять полос и предусиление. Укажите название до 30 символов.',input:'',okText:'Сохранить'});
        if (!name || signal.aborted || fx.eq.locked) return;
        if (fx.savePreset(name)) {
          filter='all';
          $('.nx-search input').value='';
          filterCards();
          toast('Пресет сохранён',{iconName:'check'});
        } else toast('Достигнут предел в 30 пресетов',{error:true});
        return;
      }
      const user=fx.userPreset(state.preset);
      if (!user) return;
      if ('eqrename' in d) {
        const name=await modal({title:'Название пресета',input:user.name,okText:'Сохранить'});
        if (name && !signal.aborted && !fx.eq.locked) fx.renamePreset(user.id,name);
      }
      if ('eqdelete' in d) {
        const ok=await modal({title:`Удалить пресет «${user.name}»?`,text:'Текущие значения останутся в пресете «Свой».',okText:'Удалить',danger:true});
        if (ok && !signal.aborted && !fx.eq.locked) fx.deletePreset(user.id);
      }
    });
    all('.vs').forEach((el,i)=>{
      el.style.setProperty('--band',colors[i]);
      el.title=`${fx.FREQS[i]} Гц · ${tips[i]}`;
      el.setAttribute('aria-label',el.title);
    });
    for (const p of all('.hq-preset')) {
      const data = HeadphoneEQ.get(p.dataset.hqPreset);
      p.querySelector('.hq-bands').insertAdjacentHTML('beforebegin',mini(data.bands));
    }
    $('[data-tool=help]').setAttribute('aria-controls','nxGuide');
    $('[data-tool=help]').setAttribute('aria-expanded','false');
    Views.eq.bind(root);
    listen(window,'zg:eq',changed);
    sync();
    choose([1,2].includes(params.eqTab)?params.eqTab:0);
    const size=new ResizeObserver(marker);
    all('nav button').forEach(b=>size.observe(b));
    size.observe($('nav'));
    const spectrum = Viz.attach($('#eqCanvas'),{style:calm()?'none':'eq',spectrumOnly:true,idle:false,sensitivity:1.1});
    const motion = () => {
      spectrum.set({style:calm()?'none':'eq'});
      draw(true);
    };
    listen(reduce,'change',motion);
    listen(window,'zg:performance',motion);
    signal.addEventListener('abort',()=>{
      tabAnimation?.cancel();
      cancelAnimationFrame(frame);
      size.disconnect();
      spectrum.stop();
    },{once:true});
  }
  return {mount};
})();
