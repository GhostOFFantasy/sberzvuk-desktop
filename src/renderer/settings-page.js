'use strict';
/* Настройки. Постоянные панели сохраняют фокус, введённые значения и асинхронные состояния. */
window.SettingsPage = (() => {
  const icons = { ...window.ICONS };
  const ic=k=>`<span class="ns-ico" aria-hidden="true">${icons[k]||''}</span>`
  const sym = {
    grid:'<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
    screen:'<rect x="2" y="4" width="20" height="13" rx="3"/><path d="M12 17v4m-5 0h10"/>',
    motion:'<path d="M3 7h7a2.5 2.5 0 1 0-2.5-2.5M2 12h16a3 3 0 1 0-3-3M4 17h9a2.4 2.4 0 1 1-2.4 2.4"/>',
    minus:'<path d="M5 12h14"/>',
    keys:'<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.1m4 0h.1m4 0h.1m4 0h.1M6 12h.1m4 0h.1m4 0h.1m4 0h.1M9 16h6"/>',
    scale:'<circle cx="10.5" cy="10.5" r="7.5"/><path d="M16 16l5 5M7 10.5h7m-3.5-3.5v7"/>',
    info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.1"/>'}
  for(const [k,s] of Object.entries(sym)) icons[k]=`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${s}</svg>`
  const tabs=[['Основные','grid'],['Звук и плеер','wave'],['Оформление','palette'],['Текст и клипы','film'],['Система','screen'],['Профиль','user']]
  function glassBars(){
    const heights=[12,23,54,44,78,112,78,49,91,128,173,217,164,122,147,96,58,77,120,88,58,38,55,29,16]
    const bars=heights.map((h,i)=>{
      let f=i/24,x=27+i*22.8,y=125+Math.sin(i*.28-1)*13,hue=181+f*98
      return `<i class="ns-bar" style="left:${x/6}%;top:${y/2.6}%;height:${h/2.6}%;--s:${(i*.41)%2}s;background-color:hsl(${hue},89%,${52+Math.cos(i*.53)*7}%)"></i>`
    }).join('')
    return `<div class="ns-bars" aria-hidden="true"><div class="ns-bar-field">
     <svg viewBox="0 0 600 260"><defs><linearGradient id="filament" gradientUnits="userSpaceOnUse" x1="-209" x2="650"><stop stop-color="#82c9ff" stop-opacity="0"/><stop offset=".37" stop-color="#96baff"/><stop offset="1" stop-color="#c08bfc"/></linearGradient></defs>
     ${Array.from({length:25},(_,i)=>`<path fill="none" stroke="url(#filament)" opacity=".22" stroke-width=".9" d="M-210 ${209+i*4} C30 ${172-i*4} 130 ${94+i*6} 274 ${154-i*2} S470 ${206-i*3} 690 ${-122+i*9}"/>`).join('')}
     </svg>${bars}</div></div>`
  }

  const qualities = { flac:'FLAC', high:'320 кбит/с', mid:'128 кбит/с' };
  const notes = {
    flac: 'Без потерь, если для трека доступен FLAC.',
    high: 'До 320 кбит/с. Высокое качество с меньшим расходом трафика.',
    mid: 'До 128 кбит/с. Для медленного интернета и экономии трафика.',
  };
  const seekTypes = { line:'Линия', glow:'Сияние', wave:'Волна', liquid:'Жидкость' };
  const backgrounds = { base:'Базовый', cover:'Цвета трека', gradient:'Градиент', image:'Фото', video:'Видео' };
  const perfNotes = {
    auto: 'Плеер сам приостанавливает невидимые эффекты.',
    full: 'Все видимые эффекты работают с частотой экрана.',
    eco: 'Декоративный фон замирает. Качество звука сохраняется.',
  };
  const controls = {
    seekHeight:['Толщина полосы времени', 3, 10, 1, 'px'],
    bgBlur:['Размытие обоев', 0, 60, 1, 'px'],
    liquidBgBlur:['Размытие фона', 0, 60, 1, 'px'],
    bgDim:['Затемнение фона', 0, 80, 1, '%'],
    glass:['Плотность стекла', .3, 2.2, .05, 'x'],
    glassBlur:['Размытие панелей', 0, 60, 1, ''],
    glassClarity:['Прозрачность стекла', 0, 100, 1, '%'],
    radius:['Скругление углов', 4, 40, 1, 'px'],
  };
  const label = (title, sub) => `<span class="ns-label"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span>`;
  const row = (key, img, name, ctrl, sub) =>
    `<div class="ns-row" data-field="${key}">${ic(img)}${label(name,sub)}${ctrl}</div>`;
  const card = (title, html, target) =>
    `<section><h2>${title}${target ? `<button class="ns-more" data-tab="${target}" aria-label="Все настройки раздела «${title}»">Все ${ic('chevronRight')}</button>` : ''}</h2>${html}</section>`;
  const jump = (img,title,value,key) =>
    `<button class="ns-row ns-jump" data-find="${key}">${ic(img)}${label(title)}<span class="ns-value" data-summary="${key}">${value}</span>${ic('chevronRight')}</button>`;
  const fold = (key,img,title,body,sub) =>
    `<details data-field="${key}"><summary>${ic(img)}${label(title,sub)}${ic('chevronDown')}</summary><div class="ns-inner">${body}</div></details>`;
  const toggle = (key,img,title,sub,action=`data-cswitch="${key}"`,on=Custom.s[key]) =>
    row(key,img,title,`<button role="switch" aria-label="${title}" aria-checked="${Boolean(on)}" class="ns-switch" ${action}></button>`,sub);
  const range = (key,img,name) => {
    const [title,min,max,step,fmt] = controls[key];
    return row(key,img,name || title,`<div class="ns-range">
      <input type="range" class="range" aria-label="${title}" min="${min}" max="${max}" step="${step}" data-cset="${key}" data-fmt="${fmt}" value="${Custom.s[key]}">
      <span class="range-val"></span></div>`);
  };
  const group = (name,values,current,attr) =>
    `<div class="ns-group" role="group" aria-label="${name}">${Object.entries(values).map(([k,v]) =>
      `<button ${attr(k)} class="${k === current ? 'on' : ''}" aria-pressed="${k === current}">${esc(v)}</button>`).join('')}</div>`;
  const choice = (key,title,values) => group(title,values,Custom.s[key],k=>`data-cseg="${key}" data-val="${k}"`);
  const options = (values,current) => Object.entries(values).map(([id,name]) =>
    `<option value="${esc(id)}"${id === current ? ' selected' : ''}>${esc(name)}</option>`).join('');
  const select = (key,img,title,values) => row(key,img,title,`<span class="ns-select">
    <select aria-label="${title}" data-option="${key}">${options(values,Custom.s[key])}</select>${ic('chevronDown')}</span>`);
  const stepper = () => row('scale','scale','Масштаб',`<div class="ns-step">
    <button aria-label="Уменьшить масштаб" data-step="-1">${ic('minus')}</button>
    <output aria-label="Масштаб интерфейса"></output>
    <button aria-label="Увеличить масштаб" data-step="1">${ic('plus')}</button></div>`);
  const eqSelect = () => row('eq','eq','Эквалайзер',`<span class="ns-select">
    <select data-eq-select aria-label="Пресет эквалайзера"></select>${ic('chevronDown')}</span>
    <button class="ns-extra" data-act="nav" data-view="equalizer" data-open-eq title="Открыть эквалайзер и снять блокировку" aria-label="Открыть эквалайзер и снять блокировку" hidden>${ic('lock')}</button>`);
  function eqOptions() {
    const eq = AudioFX.eq;
    const ids = new Set([...Object.keys(AudioFX.PRESETS), 'custom', ...(eq.user || []).map(p => p.id), eq.preset]);
    return options(Object.fromEntries([['off','Выключен'], ...[...ids].map(id=>[id,AudioFX.presetName(id)])]),eq.enabled ? eq.preset : 'off');
  }
  function palette(all) {
    const list = all ? Custom.ACCENTS : Custom.ACCENTS.slice(0,5);
    if (!all && !list.some(c=>c.value === Custom.s.accent)) list[4] = {name:'Текущий цвет',value:Custom.s.accent};
    return `<div class="ns-dots" role="group" aria-label="Цвета акцента">${list.map(c=>`
      <button class="ns-dot" style="--dot:${esc(c.value)}" data-swatch="${esc(c.value)}" aria-label="${esc(c.name)}" title="${esc(c.name)}">${ic('check')}</button>`).join('')}
      ${all ? `<input type="color" id="accentPicker" title="Свой цвет" aria-label="Свой цвет" value="${esc(Custom.s.accent)}">` :
      `<button class="ns-extra" data-find="accent" aria-label="Все цвета">${ic('more')}</button>`}</div>`;
  }
  function quality() {
    return `<div class="ns-hero" data-field="quality">${glassBars()}<div class="ns-copy"><h2>Качество звука</h2>
      <p id="qualityNote"></p>${group('Качество звука',qualities,Player.quality,q=>`data-act="quality" data-q="${q}"`)}</div></div>`;
  }
  function general() {
    return card('Воспроизведение', eqSelect() + jump('pulse','Полоса времени','','seek') + jump('film','Клипы YouTube','Проверка…','youtube'), 1)
      + card('Интерфейс',row('color','palette','Цвет акцента',`<div id="quickColors">${palette(false)}</div>`) +
        stepper() + toggle('reduceMotion','motion','Меньше анимаций'), 2);
  }
  const seekDemo = (id,percent) => `<div ${id ? '' : 'id="seekPreview"'} class="slider seek demo ${Custom.seekClasses(id || Custom.s.seekStyle,Custom.s.seekColor,id ? 'always' : Custom.s.seekThumb)}" aria-hidden="true">
    <div class="buf" style="width:80%"></div><div class="fill" style="width:${percent}%"></div><div class="thumb" style="left:${percent}%"></div></div>`;
  function versions(){
    if (window.ZG_MOBILE) return '';
    const sw=(k,i,name,sub)=>toggle('ov-'+k,i,name,sub,`data-ov-setting="${k}"`,Originals.settings[k]);
    return card('Оригинальные версии',
      '<div data-field="originals" class="ov-settings">'+
      sw('enabled','wave','Использовать оригиналы','Искать записи без цензуры в каталогах сообщества. Проверка медиатеки выполняется на этом компьютере.') +
      `<div id="ovSettings" hidden><div class="ov-actions">
        <button class="ov-chip primary" data-ov="scan">${ic('search')}Проверить медиатеку</button>
        <button class="ov-chip" data-ov="mine">Мои замены</button>
        <button class="ov-chip" data-ov="catalog">Каталог</button>
        <button class="ov-chip" data-ov="sources">Источники</button>
      </div><div class="ov-info"><span role="status" data-ov-status></span><button data-ov="update" aria-label="Обновить базу" title="Обновить базу">${ic('refresh')}</button></div>` +
      fold('ov-options','settings','Параметры замены',
        sw('community','album','Каталог сообщества','Отключите для работы только со своими файлами и записями Звука.')+
        sw('auto','sparkle','Автоматический подбор','Вручную выбранная версия всегда важнее.')+
        sw('restore','plus','Возвращать недоступные треки','По сохранённым привязкам и подтверждённому порядку песен на альбоме.')+
        sw('lyrics','lyrics','Текст выбранной версии','Если есть в базе или на другом релизе.')+
        sw('marks','check','Отмечать замены в списках')+
        '<p>После проверки на устройстве сохранятся названия найденных треков для восстановления. Во внешние каталоги не передаются ваши лайки или токен Звука. Источники данных — GitHub, Hugging Face и Яндекс Музыка. Тексты загружаются с GitHub. Совпадение не гарантирует отсутствие цензуры.</p>')+
      '</div></div>');
  }
  function player() {
    const link = (key,img,title,sub,view) => `<button class="ns-row ns-jump" data-field="${key}" data-act="nav" data-view="${view}">
      ${ic(img)}${label(title,sub)}${ic('chevronRight')}</button>`;
    const flow=card('Мой поток',
      link('flow-mode','wave','Выбор потока','Для меня','wave') +
      toggle('flow-audio','pulse','Nova · Сходство по звучанию','Локальный анализ','data-flow-toggle="audio"',false) +
      toggle('flow-private','lock','Nova · Приватный режим','Остановить обучение Nova на этом ПК','data-flow-toggle="private"',false) +
      `<button class="ns-row ns-jump" data-field="flow-profile" data-ft="profile">
        ${ic('user')}${label('Профиль Nova','Импорт и статистика')}${ic('chevronRight')}</button>`);
    return flow + versions() + card('Звук',eqSelect() +
      link('equalizer','wave','Настроить эквалайзер','Полосы, пресеты и профили наушников','equalizer') +
      link('visualizer','viz','Визуализатор','Фон и движение под музыку','visualizer') + resetLink('sound')) +
      card('Плеер',`<div data-field="seek" class="ns-seek"><b>Полоса времени</b><div class="ns-seekGrid">
        ${Object.entries(seekTypes).map(([id,title])=>`<button data-seekstyle="${id}">${seekDemo(id,62)}${title}</button>`).join('')}</div></div>` +
        toggle('seekBeat','pulse','Пульс в такт музыке') + fold('seekMore','eq','Настроить полосу',
        `<div class="seek-preview">${seekDemo(null,46)}</div>` +
        select('seekColor','palette','Цвет',{white:'Белый',accent:'Цвет темы',rainbow:'Радуга'}) +
        range('seekHeight','minus','Толщина') + select('seekThumb','layout','Ползунок',{hover:'При наведении',always:'Всегда',never:'Скрыт'}) +
        resetLink('player')));
  }

  function character(look, returnToGame) {
    const cards = look.looks.map((title,i) =>
      `<button type="button" data-agata-look="${i}" aria-pressed="false">
        <img loading="lazy" decoding="async" width="360" height="360" src="assets/agata065/look-${i}.webp" alt="">
        <span>${title}</span>
      </button>`).join('');
    return card('Персонаж «Резонанса»', `<details class="ns-looks"><summary>Образ Агаты ${ic("chevronDown")}</summary><div data-field="agataLook" class="ns-agata">
      <div class="ns-portraits" role="group" aria-label="Подсветка Агаты">${cards}</div>
      ${toggle('agataGlow','sparkle','Свечение линий в цвет глаз','','data-agata-glow')}
      <div class="ns-agata-footer">
        <button type="button" data-reset="agata" aria-label="Сбросить образ Агаты">Сбросить образ</button>
        ${returnToGame ? '<button data-act="back">В «Резонанс» →</button>' : ''}
      </div>
    </div></details>`);
  }
  function appearance(look, returnToGame) {
    const fonts = Object.fromEntries(Object.entries(Custom.FONTS).map(([id,f])=>[id,f.name]));
    const accent = `<div data-field="accent" class="ns-stack">
      <div class="ns-row">${ic('palette')}<b>Акцент</b>${choice('accentMode','Цвет акцента',{auto:'Тема',fixed:'Свой',cover:'Обложка'})}</div>
      <div id="colorPanel">${palette(true)}</div><p id="accentNote"></p></div>`;
    const wall = fold('wall','image','Фон приложения',
      choice('bgMode','Фон приложения',backgrounds) + '<div id="wallControls"></div>' +
      range('bgBlur','image') + range('bgDim','moon') + toggle('blobs','sparkle','Цветные блики'),
      '<span id="wallName"></span>');
    const glass = fold('material','layout','Стекло и форма',
      range('glassClarity','sun','Прозрачность') + range('glass','layout','Плотность') +
      range('glassBlur','image') + range('radius','album','Скругление') +
      toggle('liquidRefraction','sparkle','Блики на кромках','Световые грани на стекле. В экономном режиме они отключены.'));
    return card('Стиль интерфейса', `<div class="sg-pairs" data-field="design" role="group" aria-label="Стиль интерфейса">
      <button data-cseg="design" data-val="agata"><i aria-hidden="true"></i><span>Агата</span></button>
      <button data-cseg="design" data-val="liquid"><i></i><span>Жидкое стекло</span></button>
      <button data-cseg="design" data-val="miku"><i aria-hidden="true"></i><span>Hatsune Miku</span></button>
    </div><details class="miku-credit"><summary>Иллюстрации и условия использования</summary>
      ${document.body.dataset.gallery==='miku' ? `Иллюстрации для темы Hatsune Miku. Права на работы принадлежат их авторам. Источники с Wallhaven и оригинальные публикации перечислены в файле CREDITS.txt в репозитории.<br>
      Bai Yemeng · pixiv.net/artworks/104651378<br>pixiv.net/artworks/101123738 · pixiv.net/artworks/7378146<br>
      Maccha · x.com/matchach/status/1531530667426648064 · pixiv.net/artworks/88317568<br>
      Ggatip · pixiv.net/artworks/76881674<br>nezukonezu32 · pixiv.net/artworks/92395954<br>
      Cloudyman · pixiv.net/artworks/137993575<br>KonYa666 · konya666.lofter.com/post/1e2d2cae_1cbf842a0<br>` : ''}
      Hatsune Miku by Crypton Future Media, INC. 2007 is licensed under a Creative Commons Attribution-NonCommercial 3.0 Unported License.
      Based on a work at https://piapro.net/license<br>https://creativecommons.org/licenses/by-nc/3.0/<br>
      Иллюстрация KEI в базовой теме. Использован фрагмент оригинала. Только для некоммерческого использования.
    </details>`) + (window.ZG_MOBILE || !window.AppIcons ? '' : card('Иконка приложения',AppIcons.html())) +
      card('Цвет и фон',accent + range('liquidBgBlur','image') + wall + glass) +
      card('Интерфейс',select('font','type','Шрифт',fonts) + stepper() +
      toggle('compact','chevronsLeft','Свернуть боковую панель','Оставить только значки','data-act="toggle-compact"') +
      toggle('reduceMotion','motion','Меньше анимаций','Убрать движение фона и переходы') +
      fold('reset','refresh','Сбросить оформление',['palette','wall','material','interface','look'].map(resetLink).join(''))) +
      character(look,returnToGame);
  }
  function preview() {
    return `<div class="ns-sample" data-field="theme">
      <div class="ns-wall"><canvas hidden aria-hidden="true"></canvas></div>
      <div class="ns-copy"><h2>Жидкое стекло</h2><p>Мягкий свет и полупрозрачные панели</p></div>
      <div class="ns-mini" aria-label="Пример оформления плеера">
        <img src="brand.png" alt=""><div class="ns-song"><b></b><small></small></div>
        ${ic('prev')}${ic('play')}${ic('next')}<div class="ns-miniLine"></div>
      </div></div>`;
  }
  function wallpaperControls() {
    const mode = Custom.s.bgMode;
    if (mode === 'gradient') return `<div class="ns-gradients">${Object.entries(Custom.GRADIENTS).map(([id,g])=>
      `<button data-grad="${id}" style="background:linear-gradient(135deg,${g.colors.join(',')})"><span>${g.name}</span></button>`).join('')}</div>`;
    if (mode === 'base' || mode === 'cover') return '';
    const video = mode === 'video', key = video ? 'wallVideo' : 'wallImage';
    const url = Custom.media[key];
    return `<div class="ns-media">
      ${url && !video ? `<img src="${esc(url)}" alt="">` : ic(mode)}
      <div><p>${video ? 'MP4 или WebM, повтор без звука' : 'JPG, PNG, WebP или GIF'}</p>
      <button class="btn small" data-cmedia="${key}" data-kind="${mode}">${ic('upload')}${url ? 'Заменить' : 'Выбрать файл'}</button>
      ${url ? `<button class="btn small" data-cclear="${key}">${ic('trash')}Убрать</button>` : ''}</div></div>`;
  }
  function clips() {
    const pref = (key,img,title,note) => toggle(key,img,title,note,`data-vpref="${key}"`,Clip.pref(key));
    const prefs = window.ZG_MOBILE ? '' : `<div id="clipPrefs" class="hidden">
      ${pref('clipKeepPaused','pause','Показывать кадр на паузе','Останавливать клип вместе с треком')}
      ${pref('clipRestart','refresh','Заново после синхронизации','Запускать песню с начала после подстройки клипа')}
      ${pref('inkEnabled','type','Контур текста','Улучшать читаемость на ярком фоне')}</div>`;
    return card('Текст песни',`<div class="v-settings" data-field="verse">
      <strong>Синхронизация текста</strong>
      ${group('Синхронизация текста',Verse.labels,Verse.mode(),m=>'data-verse-mode="'+m+'"')}
      <p id="verseStatus" role="status"></p>
      ${window.ZG_MOBILE?'':'<div class="v-model"><div><b>Распознавание слов</b><p>NVIDIA FastConformer · на устройстве</p></div><button class="btn" id="verseInstall" disabled>Проверка…</button></div>'}
      </div>`+toggle('lyrics','lyrics','Дополнять тексты из LRCLIB',
      'Когда в Звуке нет текста или синхронизации','data-act="lyrics-ext"',App.settings.lyrics?.external !== false) +
      fold('privacy','lock','Какие данные передаются','<p>Для поиска в LRCLIB передаются только название, исполнитель и длительность трека.</p><p>Разметка вокала выполняется на устройстве. Для первого анализа может потребоваться дополнительная загрузка трека. В кэше хранятся метки времени без текста и звука. Архив с моделью загружается с GitHub проекта sherpa-onnx. Приложение проверяет SHA-256 архива и модели.</p>') + resetLink('clips')) +
      `<section data-field="youtube"><div id="ytCard" aria-busy="true">Проверка подключения…</div>${prefs}</section>`;
  }
  function system() {
    return card('Производительность',`<div class="ns-mode" id="perfModes" data-field="performance">
       ${group('Режим производительности',{auto:'Авто',full:'Полный',eco:'Экономия'},App.settings.performanceMode,m=>`data-act="performance-mode" data-mode="${m}"`)}
       <p id="perfModeNote" role="status"></p></div>` + toggle('reduceMotion','motion','Меньше анимаций') + resetLink('system')) +
      card('Справка','<button class="ns-row ns-jump" data-act="nav" data-view="guide">'+ic('help')+'Руководство по плееру'+ic('chevronRight')+'</button>'+fold('keys','keys','Горячие клавиши',`<div class="kbd-list">
            <kbd>Пробел</kbd><span>Играть / пауза</span>
            <kbd>Ctrl + → / ←</kbd><span>Следующий / предыдущий трек</span>
            <kbd>Shift + → / ←</kbd><span>Перемотка на 10 секунд</span>
            <kbd>Ctrl + ↑ / ↓</kbd><span>Громкость</span>
            <kbd>M</kbd><span>Без звука</span>
            <kbd>Ctrl + L</kbd><span>Нравится</span>
            <kbd>Ctrl + K</kbd><span>Поиск музыки</span>
            <kbd>/</kbd><span>Найти настройку на этой странице</span>
            <kbd>↑ / ↓ и Enter</kbd><span>Выбрать и открыть найденную настройку</span>
            <kbd>Ctrl + клик</kbd><span>Добавить трек к выделению или снять отметку</span>
            <kbd>Ctrl + Пробел</kbd><span>Изменить выделение трека в фокусе</span>
            <kbd>Shift + клик</kbd><span>Выделить диапазон треков</span>
            <kbd>Ctrl + A</kbd><span>Выделить весь раскрытый список треков</span>
            <kbd>↑ / ↓</kbd><span>Перейти к соседнему треку в очереди</span>
            <kbd>Home / End</kbd><span>Перейти к первой или последней строке очереди</span>
            <kbd>PgUp / PgDn</kbd><span>Перейти на страницу вверх или вниз в очереди</span>
            <kbd>Alt + ↑ / ↓</kbd><span>Переместить предстоящий трек в очереди</span>
            <kbd>Ctrl + Z</kbd><span>Отменить последнее изменение в очереди</span>
            <kbd>Esc</kbd><span>Закрыть меню или снять выделение</span>
            <kbd>Alt + ← / →</kbd><span>Назад / вперёд</span>
            <kbd>F</kbd><span>Визуализатор во весь экран</span>
            <kbd>Медиаклавиши</kbd><span>Работают и при свёрнутом окне</span>
          </div>`) +
      `<div id="aboutCard" data-field="about"><h3>О программе</h3>
        <b>Zvuk Nova <span id="appVer" class="ver-pill"></span></b>
        <p id="updLine" role="status" aria-atomic="true"></p><div id="updCtrl"></div>
        <p>Неофициальный клиент Звука. После изменений на сайте отдельные функции могут временно не работать. Обновления приходят через GitHub.</p></div>`);
  }
  function profile() {
    const p = App.profile || {};
    return card('Профиль',`<div class="ns-person" data-field="name"><img src="brand.png" alt="">
      <label for="nameInput">Имя в плеере<input id="nameInput" maxlength="40" placeholder="${esc(p.name || 'Ваше имя')}" value="${esc(App.settings.profileLocal?.name || '')}"></label>
      </div><p>Имя меняется только в приложении. Профиль в Звуке останется прежним.</p>`) +
      card('Аккаунт',row('sub','user','Подписка','<div id="subInfo" role="status">Проверяем…</div>') + row('id','lock','Zvuk ID',`<span>${esc(p.id || '—')}</span>`) +
      `<button data-field="logout" class="ns-row ns-jump" data-act="logout">${ic('logout')}Выйти из аккаунта</button>`);
  }
  function shell(look,returnToGame) {
    return `<div class="ns">
      <header><h1>Настройки</h1>
        <div class="ns-search">${ic('search')}<input type="search" id="settingsFilter" placeholder="Найти настройку" aria-label="Поиск по настройкам" role="combobox" aria-autocomplete="list" aria-expanded="false" autocomplete="off">
        <kbd>/</kbd><button aria-label="Очистить поиск" data-clear-search hidden>${ic('close')}</button></div>
      </header>
      <nav aria-label="Разделы настроек">${tabs.map(([title,img],i)=>`<button data-tab="${i}">${ic(img)}${title}</button>`).join('')}<i id="nsCursor"></i></nav>
      <div id="nsUndo" role="status" hidden><span></span><button data-undo>Отменить</button><button data-dismiss aria-label="Скрыть">${ic('close')}</button></div>
      <article id="nsPage">${quality()}${preview()}
        ${[general,player,()=>appearance(look,returnToGame),clips,system,profile].map((fn,i)=>`<div class="ns-columns" data-pane="${i}" hidden>${fn()}</div>`).join('')}
      </article>
      <div id="nsResults" hidden></div></div>`;
  }

  const scopes = {
    palette: ['Цвет акцента',['accentMode','accent']],
    wall: ['Обои и блики',['bgMode','gradient','bgBlur','bgDim','blobs']],
    material: ['Стекло и форма',['glassClarity','glass','glassBlur','radius','liquidRefraction']],
    interface: ['Шрифт, масштаб и панели',['font','compact','scale','reduceMotion']],
    player: ['Полоса времени',['seekStyle','seekColor','seekHeight','seekThumb','seekBeat']],
    sound: ['Звук', ['quality','enabled']],
    clips: ['Текст и клипы', ['verseMode','external',...(window.ZG_MOBILE ? [] : ['clipRestart','clipKeepPaused','inkEnabled'])]],
    system: ['Производительность и анимации',['performanceMode','reduceMotion']],
    agata: ['Образ Агаты',['agataLook','agataGlow']],
    look: ['Всё оформление', [...Object.keys(Custom.DEFAULTS).filter(k=>k!=='liquidMigration'), 'agataLook','agataGlow']],
  };
  const resetTitles = {
    sound:'Сбросить настройки звука', player:'Сбросить настройки полосы',
    clips:'Сбросить настройки текста и клипов', system:'Сбросить режим и анимации',
  };
  const resetLink = key => `<button class="ns-row ns-jump ns-reset" ${key==='look'?'id="resetLook"':''} data-reset="${key}" data-field="reset-${key}">
    ${ic('refresh')}${label(resetTitles[key] || scopes[key][0])}${ic('chevronRight')}</button>`;

  // Сохраняем только изменяемые поля. Файлы, подключение и пресеты не затрагиваем.
  function resetController(root, signal, sync, look) {
    const bar = root.querySelector('#nsUndo');
    const rules = {
      agataLook: [0,()=>look.chosen().index, v=>look.choose(v,look.chosen().glow)],
      agataGlow: [true,()=>look.chosen().glow, v=>look.choose(look.chosen().index,v)],
      quality: ['flac',()=>Player.quality, v=>root.querySelector(`[data-q="${v}"]`).click()],
      enabled: [false,()=>AudioFX.eq.enabled, v=>AudioFX.setEnabled(v)],
      performanceMode: ['auto',()=>App.settings.performanceMode, v=>App.setPerformanceMode(v)],
      verseMode: ['line',Verse.mode,Verse.change],
      external: [true,()=>App.settings.lyrics?.external !== false, ()=>root.querySelector('[data-act="lyrics-ext"]').click()],
    };
    for (const k of ['clipRestart','clipKeepPaused','inkEnabled']) {
      rules[k] = [k!=='clipKeepPaused',()=>Clip.pref(k),v=>Clip.setPreference(k,v)];
    }
    const read = key => rules[key] ? rules[key][1]() : Custom.s[key];
    let undo;
    function write(changes,index) {
      const custom = {};
      for (const change of changes) {
        const key = change[0], v = change[index];
        if (v === read(key)) continue;
        if (rules[key]) rules[key][2](v);
        else custom[key] = v;
      }
      if (Object.keys(custom).length) Custom.set(custom);
      sync();
    }
    return async button => {
      if (button.hasAttribute('data-dismiss') || button.hasAttribute('data-undo')) {
        if (button.hasAttribute('data-undo') && undo) {
          // После сброса пользователь мог сам выставить другое значение.
          const same = undo.filter(([k,,after])=>read(k)===after);
          write(same,1);
          toast(same.length ? 'Сброс отменён' : 'Новые значения сохранены');
        }
        undo = null;
        bar.hidden = true;
        root.querySelector('nav [aria-current]')?.focus({preventScroll:true});
        return;
      }
      const key = button.dataset.reset;
      const [name,fields] = scopes[key];
      const keys = key==='wall' && Custom.s.design==='liquid'
        ? fields.map(k=>k==='bgBlur'?'liquidBgBlur':k) : fields;
      const changes = keys.map(k=>[k,read(k),rules[k] ? rules[k][0] : Custom.DEFAULTS[k]]).filter(([,a,b])=>a!==b);
      if (!changes.length) return toast('Уже установлены исходные значения');
      const prompt = {
        clips:'Вернутся исходные параметры клипов и поиск в LRCLIB по названию, исполнителю и длительности трека. Подключение YouTube сохранится.',
        agata:'Вернётся «Янтарь» со свечением линий. Тема приложения сохранится.',
        look:'Вернутся исходные цвета, фон, шрифт, стекло, панели, образ Агаты и оформление плеера. Ваши файлы сохранятся.',
        sound:'Качество вернётся к FLAC. Эквалайзер выключится, ваши пресеты сохранятся.',
      };
      if (!await modal({title:`Сбросить настройки «${name}»?`,text:prompt[key] || 'Вернутся исходные значения этого раздела. Сброс можно отменить.', okText:'Сбросить'}) || signal.aborted) return;
      write(changes,2);
      undo = changes;
      bar.querySelector('span').textContent = `Сброс выполнен · ${name}`;
      bar.hidden = false;
      bar.querySelector('[data-undo]').focus({preventScroll:true});
      bar.scrollIntoView({block:'nearest'});
    };
  }

  function mount(view, params, signal, normalize, look) {
    view.innerHTML = shell(look,params.fromGame && App.history.at(-1)?.view==='resonance');
    const root = view.querySelector('.ns');
    if (!window.ZG_MOBILE) AppIcons.mount(root,signal);
    Verse.attach(root,signal);
    FlowUI.connect(root,signal);
    const $ = s=>root.querySelector(s);
    const all = s=>[...root.querySelectorAll(s)];
    const nav = $('nav'), input = $('#settingsFilter'), results = $('#nsResults');
    const panes = all('[data-pane]');
    const hero = $('.ns-hero'), sample = $('.ns-sample');
    const scroller = document.getElementById('scroller');
    const open = new Set(params.expanded || []);
    const preference = matchMedia('(prefers-reduced-motion: reduce)');
    const reduced = () => document.body.matches('.reduce-motion,.perf-eco') || preference.matches;
    const listen = (target,name,fn) => target.addEventListener(name,fn,{signal});
    let current = params.focus==='youtube' ? 3 : Number(params.settingsTab) || 0;
    let selection = -1, marked, clearMark, wallType;
    const setOn = (el,on) => {
      el.classList.toggle('on',on);
      el.setAttribute(el.getAttribute('role')==='switch'?'aria-checked':'aria-pressed',String(on));
    };
    function syncLook() {
      const {index,glow} = look.chosen();
      all('[data-agata-look]').forEach(b=>setOn(b,Number(b.dataset.agataLook)===index));
      setOn($('[data-agata-glow]'),glow);
    }
    function syncEq() {
      const html = eqOptions();
      for (const el of all('[data-eq-select]')) {
        el.innerHTML = html;
        el.disabled = !!AudioFX.eq.locked;
        el.closest('[data-field=eq]').querySelector('[data-open-eq]').hidden = !el.disabled;
        el.title = el.disabled ? 'Разблокируйте настройки на странице эквалайзера' : el.selectedOptions[0]?.textContent || '';
      }
    }
    function syncQuality() {
      $('#qualityNote').textContent = notes[Player.quality] || notes.flac;
      for (const b of all('[data-q]')) setOn(b,b.dataset.q===Player.quality);
    }
    function syncPerformance() {
      const mode = App.settings.performanceMode || 'auto';
      for (const b of all('[data-mode]')) setOn(b,b.dataset.mode===mode);
      $('#perfModeNote').textContent = perfNotes[mode];
      syncPreview();
    }
    const img = $('.ns-mini img');
    function syncSong() {
      const t = Player.current;
      img.src = (t && cover(t,256)) || 'brand.png';
      $('.ns-song b').textContent = t?.title || 'Звук рассвета';
      $('.ns-song small').textContent = t?.artists?.map(a=>a.title).join(', ') || 'Zvuk Nova';
      syncPreview();
    }
    img.addEventListener('error',()=>{ if (img.getAttribute('src')!=='brand.png') img.src='brand.png'; });
    // Используем уже декодированные кадры обоев. Второй видеоплеер для миниатюры не нужен.
    const background = document.getElementById('bgVideo');
    const canvas = $('.ns-wall canvas');
    let pendingFrame = null, lastFrame = 0;
    function stopPreview() {
      if (pendingFrame!==null) background.cancelVideoFrameCallback(pendingFrame);
      pendingFrame = null;
    }
    function drawPreview(now) {
      pendingFrame = null;
      if (signal.aborted || canvas.hidden || document.hidden || sample.classList.contains('ns-still') ||
          document.body.classList.contains('win-hidden')) return;
      if (background.readyState>=2 && background.videoWidth && (!now || now-lastFrame>=50)) {
        // Для размытого фона не копируем кадры в исходном разрешении.
        const scale = Math.min(1,720/Math.max(background.videoWidth,background.videoHeight));
        const w = Math.max(1,Math.round(background.videoWidth*scale));
        const h = Math.max(1,Math.round(background.videoHeight*scale));
        if (canvas.width!==w || canvas.height!==h) { canvas.width=w; canvas.height=h; }
        canvas.getContext('2d')?.drawImage(background,0,0,w,h);
        lastFrame = now || performance.now();
      }
      if (!background.paused && !reduced() && background.requestVideoFrameCallback) {
        pendingFrame = background.requestVideoFrameCallback(drawPreview);
      }
    }
    const previewWall = $('.ns-wall');
    function syncWallFilter() {
      const s = Custom.s;
      const blur = s.bgMode==='base' ? 0 : s.design==='liquid' ? Custom.wallBlur * .4 : s.bgMode==='cover' ? 26 :
        s.bgMode==='gradient' ? 0 : s.bgBlur;
      previewWall.style.filter = `blur(${blur}px) brightness(${1-s.bgDim*.009})`;
    }
    function syncPreview() {
      const s = Custom.s;
      const builtIn = s.design==='liquid' && ['cover','gradient'].includes(s.bgMode);
      const gradient = s.bgMode==='gradient' && Custom.GRADIENTS[s.gradient]?.colors;
      const url = s.bgMode==='image' ? Custom.media.wallImage : s.bgMode==='cover' && img.getAttribute('src');
      previewWall.style.backgroundImage = builtIn ? '' : gradient ? `linear-gradient(119deg,${gradient.join(',')})` :
        url ? `url(${JSON.stringify(url)})` : 'none';
      syncWallFilter();
      const movie = s.bgMode==='video' && current===2 && !sample.hidden && !$('#nsPage').hidden && Custom.media.wallVideo;
      stopPreview();
      canvas.hidden = !movie;
      if (movie) drawPreview();
      sample.style.setProperty('--ns-density', s.glass);
      sample.classList.toggle('ns-shine', !!s.blobs);
      sample.classList.toggle('ns-lens', s.design==='liquid' && !!s.liquidRefraction && !document.body.classList.contains('perf-eco'));
    }
    function syncSeek() {
      const s = Custom.s;
      $('[data-summary="seek"]').textContent = seekTypes[s.seekStyle];
      Custom.styleSeek([$('#seekPreview')]);
      for (const tile of all('[data-seekstyle]')) {
        setOn(tile,tile.dataset.seekstyle === s.seekStyle);
        Custom.styleSeek([tile.querySelector('.slider')],tile.dataset.seekstyle,s.seekColor,'always');
      }
    }
    function syncColors() {
      const s = Custom.s;
      const fixed = s.accentMode==='fixed';
      const quick = $('#quickColors');
      if (![...quick.querySelectorAll('[data-swatch]')].some(b=>b.dataset.swatch===s.accent)) quick.innerHTML = palette(false);
      $('#accentPicker').value = s.accent;
      $('#colorPanel').hidden = !fixed;
      $('#accentNote').hidden = fixed;
      $('#accentNote').textContent = s.accentMode==='cover' ? 'Цвет подстраивается под обложку трека.' : s.design==='agata'?'Фирменная палитра Агаты.':s.design==='miku'?'Бирюза и розовые акценты Мику.':'Перламутровая палитра стекла.';
      for (const b of all('[data-swatch]')) setOn(b,fixed && b.dataset.swatch===s.accent.toLowerCase());
      for (const b of all('[data-cseg="accentMode"]')) setOn(b,b.dataset.val===s.accentMode);
    }
    const syncCompact = () => setOn($('[data-act="toggle-compact"]'), Custom.s.compact);
    function syncAll() {
      syncCompact();
      const s = Custom.s;
      syncQuality();
      syncPerformance();
      syncLook();
      syncSeek();
      const agata=s.design==='agata';
      const looks=$('.ns-looks');
      if(looks.dataset.skin!==s.design){
        looks.open=agata||!!params.fromGame;
        looks.dataset.skin=s.design;
      }
      sample.querySelector('h2').textContent=agata?'Агата':s.design==='miku'?'Hatsune Miku':'Жидкое стекло';
      sample.querySelector('p').textContent=agata?'Обсидиан, сатиновое золото и световые линии':s.design==='miku'?'Бирюза, графит и свет сцены':'Прозрачные панели и световые грани';
      $('[data-field="liquidRefraction"]').hidden = s.design!=='liquid';
      syncColors();
      const type = [s.bgMode,Custom.media.wallImage,Custom.media.wallVideo].join('|');
      if (type!==wallType) {
        $('#wallControls').innerHTML = wallpaperControls();
        wallType = type;
      }
      $('#wallName').textContent = backgrounds[s.bgMode];
      $('[data-field="liquidBgBlur"]').hidden = s.design!=='liquid' || s.bgMode==='base';
      $('[data-field="bgBlur"]').hidden = s.design==='liquid' || !['image','video'].includes(s.bgMode);
      all('[data-grad]').forEach(b=>setOn(b,b.dataset.grad===s.gradient));
      all('[data-cseg]').forEach(b=>setOn(b,s[b.dataset.cseg]===b.dataset.val));
      all('[data-cswitch]').forEach(b=>setOn(b,!!s[b.dataset.cswitch]));
      all('[data-cset]').forEach(r=>{r.value=s[r.dataset.cset];updateRangeFill(r);});
      all('[data-option]').forEach(el=>{el.value=s[el.dataset.option];});
      all('[data-step]').forEach(b=>{b.disabled=+b.dataset.step<0?s.scale<=.8:s.scale>=1.25;});
      all('.ns-step output').forEach(el=>{el.textContent=Math.round(100*s.scale)+'%';});
    }

    // Индекс строится по названиям полей. Введённые данные профиля и формы подключения в него не попадают.
    const shortcuts = new Map([
      ['np-translate', ['Перевод', 'текст песни язык два языка оригинал', 'translate']],
      ['np-size', ['Размер текста', 'песня шрифт крупнее масштаб строки', 'size']],
      ['np-tint', ['Цвет текста по обложке', 'палитра песни слова', 'tint']],
      ['np-fill', ['Заполнение строки', 'текст караоке подсветка', 'fill']],
      ['np-wave', ['Волна в плеере', 'полоса времени форма сигнала шкала перемотка', 'wave']],
      ['np-dim', ['Затемнение фона плеера', 'яркость обложка', 'shade']],
      ['dock-volume', ['Громкость', 'звук тише громче регулировка', 'vol']],
      ['dock-queue', ['Очередь', 'порядок следующие треки список воспроизведения', 'queue']],
      ['dock-pause', ['Пауза и воспроизведение', 'продолжить играть', 'plPlay']]
    ]);
    const shortcutPath = key => key.startsWith('dock-') ? 'Нижняя панель' :
      ['np-wave','np-dim'].includes(key) ? 'Плеер → Обложка' : 'Плеер → Текст';
    const entries = [
      ['flow-mode',1,'Мой поток · Выбор потока','nova нова звук режим фильтры подбор рекомендации открытия новизна ностальгия любимое настроение жанры язык'],
      ['flow-audio',1,'Nova · Сходство по звучанию','анализ музыка нейросеть yamnet аудио похожие рекомендации'],
      ['flow-private',1,'Nova · Приватный режим','история обучение приватность инкогнито'],
      ['flow-profile',1,'Мой поток · Профиль Nova','импорт яндекс музыка статистика скрытые песни артисты предпочтения'],
      ['reset-sound',1,'Сбросить настройки звука','вернуть исходное качество эквалайзер'],
      ['reset-player',1,'Сбросить настройки полосы','вернуть исходное перемотка'],
      ['reset-clips',3,'Сбросить настройки текста и клипов','вернуть исходное'],
      ['reset-system',4,'Сбросить режим и анимации','вернуть исходное производительность'],
      ['quality',1,'Качество звука','flac флак музыка битрейт без потерь 320 128 трафик интернет'],
      ['eq',1,'Пресеты эквалайзера','рок бас басы низкие поп джаз выключить'],
      ['equalizer',1,'Настроить эквалайзер','наушники полосы компрессор усиление улучшатели частот'],
      ['visualizer',1,'Визуализатор','визуализация анимация фон плеера'],
      ['seek',1,'Полоса времени','стиль перемотка линия сияние волна жидкость прогресс'],
      ['seekBeat',1,'Пульс в такт музыке','мигание подсветка бит полоса'],
      ['seekHeight',1,'Толщина полосы времени','ползунок размер перемотка'],
      ['originals',1,'Оригинальные версии','цензура музыка восстановить треки замена файл каталог оригиналы'],
      ['seekColor',1,'Цвет полосы времени','радуга перемотка'],
      ['seekThumb',1,'Ползунок','скрыть при наведении полоса времени бегунок'],
      ['design',2,'Стиль интерфейса','жидкое стекло тема агата agata тёмная золото аниме хатсуне хацунэ мику hatsune miku'],
      ...(window.ZG_MOBILE ? [] : [['appIcon',2,'Иконка приложения','значок логотип панель задач ярлыки пуск закрепление windows png ico иконка мику агата']]),
      ['agataLook',2,'Образ Агаты','агата agata стиль стили подсветка цвет глаз янтарь лёд лед ирис коралл резонанс гримёрная'],
      ['agataGlow',2,'Свечение линий в цвет глаз','агата agata подсветка свет глаза'],

      ['accent',2,'Цвет акцента','палитра оттенок обложка тема свой '+Custom.ACCENTS.map(c=>c.name).join(' ')],
      ['wall',2,'Фон приложения','базовый стандартный фон цвета трека обои видео изображение фото градиент загрузить файл '+Object.values(Custom.GRADIENTS).map(g=>g.name).join(' ')],
      ['bgDim',2,'Затемнение фона','яркость обои'],
      ['bgBlur',2,'Размытие обоев','фон картинка видео'],
      ['liquidBgBlur',2,'Размытие фона','жидкое стекло обои фото картинка видео градиент резкость'],
      ['blobs',2,'Цветные блики','пятна фон'],
      ['material',2,'Стекло и форма','настройка панелей'],
      ['glassClarity',2,'Прозрачность стекла','панели'],
      ['glass',2,'Плотность стекла','матовость'],
      ['radius',2,'Скругление углов','радиус'],
      ['glassBlur',2,'Размытие панелей','стекло стекла сила размытия'],
      ['liquidRefraction',2,'Блики на кромках','линза преломление кромки стекла'],
      ['font',2,'Шрифт','текст буквы '+Object.values(Custom.FONTS).map(f=>f.name).join(' ')],
      ['scale',2,'Масштаб интерфейса','мелко размер увеличить крупнее'],
      ['compact',2,'Свернуть боковую панель','компактная навигация меню иконки'],
      ['reduceMotion',2,'Меньше анимаций','переходы движение эффекты тормозит'],
      ['reset',2,'Сброс оформления','сбросить вернуть исходное'],
      ['verse',3,'Синхронизация текста','караоке заливка вокал по словам нота модель распознавание'],
      ['lyrics',3,'Тексты из LRCLIB','слова песен синхронизация лирика караоке'],
      ['privacy',3,'Какие данные передаются','lrclib приватность'],
      ['youtube',3,'Клипы YouTube','ютуб ютюб видео подключение ключ очистить кэш кеш отключить'],
      ['inkEnabled',3,'Контур букв','текст песни контраст'],
      ['clipRestart',3,'Заново после синхронизации','повтор трек сначала клип'],
      ['clipKeepPaused',3,'Показывать кадр на паузе','клип видео'],
      ['performance',4,'Производительность','нагрузка режим плавность экономия батарея авто fps тормозит'],
      ['keys',4,'Горячие клавиши','сочетания управление '+$('.kbd-list').textContent],
      ['about',4,'О программе и обновления','версия скачать новая что нового обновление обновить'],
      ['name',5,'Имя в плеере','ник имя аккаунт'],
      ['sub',5,'Подписка','профиль аккаунт сберпрайм'],
      ['id',5,'Zvuk ID','идентификатор аккаунт'],
      ['logout',5,'Выйти из аккаунта','выход сменить аккаунт'],
    ].filter(([key,i])=>panes[i].querySelector(`[data-field="${key}"]`) || key==='quality' || key==='theme');
    for (const [key,[title,hints]] of shortcuts) {
      entries.push([key, key.startsWith('dock-') ? 1 : 3, title, hints+' '+shortcutPath(key)]);
    }
    const entry = key => entries.find(e=>e[0]===key);
    const activeTab = () => nav.querySelector('[aria-current]');
    function moveCursor() {
      const active = activeTab();
      if (!active) return;
      const line = $('#nsCursor');
      const width = active.offsetWidth, x = active.offsetLeft;
      const y = active.offsetTop + active.offsetHeight - line.offsetHeight;
      const available = nav.clientWidth, left = nav.scrollLeft;
      const reveal = nav.scrollWidth > available+1 && (x < left || x+width > left+available);
      positionTabMarker(line, Math.max(0,width-2), x+1, y);
      if (reveal) nav.scrollLeft = x - (available-width)/2;
    }
    function search() {
      const query = normalize(input.value);
      params.settingsFilter = input.value;
      $('#nsPage').hidden = !!query;
      results.hidden = !query;
      input.setAttribute('aria-expanded',String(Boolean(query)));
      $('[data-clear-search]').hidden = !query;
      $('.ns-search kbd').hidden = !!query;
      selection = -1;
      input.removeAttribute('aria-activedescendant');
      syncPreview();
      if (!query) {
        input.removeAttribute('aria-controls');
        results.replaceChildren();
        return;
      }
      input.setAttribute('aria-controls','nsChoices');
      const words = query.split(' ');
      // Обычные запросы должны открывать саму настройку. Сброс ищется отдельно.
      const priority = ([key,,title]) => {
        const text = normalize(title);
        if (text===query) return 5;
        if (key.startsWith('reset') && !/сброс|исходн|вернут/.test(query)) return 0;
        return text.startsWith(query) ? 4 : text.includes(query) ? 3 : 1;
      };
      const matches = entries.filter(([key,n,title,extra])=>{
        if (key==='bgBlur' && Custom.s.design==='liquid') return false;
        if (key==='liquidBgBlur' && Custom.s.design!=='liquid') return false;
        const text = normalize(title+' '+extra+' '+tabs[n][0]);
        return words.every(w=>text.includes(w));
      }).sort((a,b)=>priority(b)-priority(a));
      const optionsHtml = matches.length ?
        matches.map(([key,n,title],i)=>`<button data-find="${key}" id="nsMatch${i}" class="ns-result ns-row" role="option" aria-selected="false">
          ${ic(tabs[n][1])}<b>${title}</b><small>${shortcuts.has(key) ? shortcutPath(key) : tabs[n][0]}</small>${ic('chevronRight')}</button>`).join('') :
        '<p>Попробуйте «качество», «шрифт» или «клипы».</p>';
      const title = matches.length ? 'Результаты поиска' : 'Такой настройки не нашлось';
      results.innerHTML = card(title,`<div id="nsChoices" role="listbox" aria-label="${title}">${optionsHtml}</div>`);
    }
    let tabMotion, heroMotion;
    function choose(index,initial=false) {
      const old = current;
      current = params.settingsTab = panes[index] ? index : 0;
      panes.forEach((pane,n)=>pane.hidden=n!==current);
      hero.hidden = current>1;
      sample.hidden = current!==2;
      nav.querySelectorAll('button').forEach((b,n)=>{
        if (current===n) b.setAttribute('aria-current','page');
        else b.removeAttribute('aria-current');
      });
      if (!initial) {
        input.value = '';
        scroller.scrollTop = 0;
        if (old!==current) {
          tabMotion?.cancel();
          heroMotion?.cancel();
        }
        if (!reduced() && old!==current) {
          if (current===2 || (current<2 && old>=2)) {
            heroMotion = (current===2 ? sample : hero).animate([{opacity:.25,transform:'translateY(5px)'},{opacity:1,transform:'none'}],
              {duration:220,easing:'ease-out'});
          }
          tabMotion = panes[current].animate([{opacity:.15,transform:`translateX(${current>old?10:-10}px)`},{opacity:1,transform:'none'}],
            {duration:230,easing:'cubic-bezier(.18,.78,.2,1)'});
        }
      }
      search();
      moveCursor();
    }
    function locate(key) {
      const info = entry(key);
      if (!info) return;
      if (shortcuts.has(key)) {
        const target = shortcuts.get(key)[2];
        if (key.startsWith('dock-')) {
          if (target === 'queue') {
            if (App.panel !== 'queue') App.openPanel('queue', true);
            else document.querySelector('#spSeg .on')?.focus();
          } else {
            const node = document.getElementById(target);
            const el = node?.offsetWidth ? node : document.getElementById('plVolBtn');
            el.focus({preventScroll:true});
            el.classList.add('ns-found-control');
            setTimeout(()=>el.classList.remove('ns-found-control'),1800);
          }
          return;
        }
        if (!Player.current) {
          toast('Выбери трек. Затем открой «'+shortcutPath(key)+'» и нажми шестерёнку.', {ms:5200});
          return;
        }
        App.openNowPlaying();
        NpDetails.locate(target);
        return;
      }
      choose(info[1]);
      let el = key==='quality' ? hero : key==='theme' ? sample : panes[current].querySelector(`[data-field="${key}"]`);
      if (el.closest('.hidden')) {
        el = $('[data-field="youtube"]');
        toast('Сначала подключите YouTube для настройки клипов');
      }
      if (el.hidden && key==='liquidBgBlur') {
        el=$('[data-field="wall"]');
        el.open=true;
        toast('У базового фона нет обоев. Для размытия выберите другой фон.');
      }
      if (el.hidden && key==='bgBlur') {
        el = $('[data-field="wall"]');
        toast('В этой теме размытие доступно для фото и видео');
      }
      if(el.hidden && key==='liquidRefraction'){
        el=$('[data-field="design"]');
        toast('Блики на кромках доступны в стиле «Жидкое стекло»');
      }
      const drawer = el.closest('details');
      if (drawer) drawer.open = true;
      const control = el.matches('button') ? el : el.querySelector('summary,input:enabled,select:enabled,button:enabled');
      if (!control) el.tabIndex = -1;
      (control || el).focus({preventScroll:true});
      clearTimeout(clearMark);
      marked?.classList.remove('ns-target');
      marked = el;
      el.classList.add('ns-target');
      clearMark = setTimeout(()=>el.classList.remove('ns-target'),1900);
      requestAnimationFrame(()=>{
        if (el.isConnected && marked===el) el.scrollIntoView({block:'nearest',behavior:reduced()?'instant':'smooth'});
      });
    }
    function refreshSearch(node) {
      if (signal.aborted) return;
      if (node.id==='ytCard') {
        $('[data-summary="youtube"]').textContent = node.querySelector('.yt-state-badge')?.textContent || 'Проверить';
      }
      const item = entry(({ytCard:'youtube',subInfo:'sub',aboutCard:'about'})[node.id]);
      if (item) {
        item[4] ??= item[3];
        item[3] = item[4]+' '+node.textContent;
        if (input.value && selection===-1 && !results.contains(document.activeElement)) search();
      }
    }
    input.value = params.focus==='youtube' ? '' : params.settingsFilter || '';
    listen(input,'input',()=>{scroller.scrollTop=0;search();});
    listen(input,'keydown',e=>{
      if (e.key==='Escape' && input.value) {
        e.preventDefault();
        input.value = '';
        search();
        return;
      }
      const buttons = all('#nsResults [data-find]');
      if (!buttons.length) return;
      if (e.key==='Enter') {
        e.preventDefault();
        buttons[Math.max(0,selection)].click();
      } else if (['ArrowDown','ArrowUp'].includes(e.key)) {
        e.preventDefault();
        selection = e.key==='ArrowDown' ? (selection+1)%buttons.length : (selection<1?buttons.length:selection)-1;
        buttons.forEach((b,i)=>{
          b.classList.toggle('ns-sel',i===selection);
          b.setAttribute('aria-selected',String(i===selection));
        });
        input.setAttribute('aria-activedescendant',buttons[selection].id);
        buttons[selection].scrollIntoView({block:'nearest'});
      }
    });
    listen(nav,'keydown',e=>{
      if (!['ArrowLeft','ArrowRight','Home','End'].includes(e.key) || e.altKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      const n = Number(e.target.dataset.tab);
      choose(e.key==='Home' ? 0 : e.key==='End' ? tabs.length-1 :
        (n+tabs.length+(e.key==='ArrowLeft'?-1:1))%tabs.length);
      activeTab().focus({preventScroll:true});
    });

    for (const drawer of all('details')) {
      const key = drawer.dataset.field;
      drawer.open = open.has(key);
      listen(drawer,'toggle',()=>{
        if (drawer.open) open.add(key);
        else open.delete(key);
        params.expanded = [...open];
      });
    }
    listen(root,'input',e=>{
      const el = e.target;
      if (el.matches('[data-cset]')) {
        updateRangeFill(el);
        Custom.set({[el.dataset.cset]: Number(el.value)});
        if (['liquidBgBlur','bgBlur','bgDim'].includes(el.dataset.cset)) syncWallFilter();
        else syncPreview();
      } else if (el.id==='accentPicker') {
        Custom.set({accent:el.value,accentMode:'fixed'});
        syncColors();
      }
    });
    listen(root,'change',e=>{
      const el = e.target;
      if (el.hasAttribute('data-eq-select')) {
        if (AudioFX.eq.locked) return syncEq();
        if (el.value==='off') AudioFX.setEnabled(false);
        else {
          AudioFX.setPreset(el.value,true);
        }
      } else if (el.dataset.option) {
        Custom.set({[el.dataset.option]:el.value});
        syncAll();
      }
    });
    const reset = resetController(root,signal,syncAll,look);
    listen(window,'agata-light',syncLook);
    listen(root,'click',async e=>{
      const b = e.target.closest('button');
      if (!b) return;
      const d = b.dataset;
      if (d.tab!==undefined) {
        choose(Number(d.tab));
        if (!nav.contains(b)) activeTab().focus({preventScroll:true});
      } else if (d.find) locate(d.find);
      else if ('agataLook' in d) look.choose(Number(d.agataLook),look.chosen().glow);
      else if ('agataGlow' in d) {
        const {index,glow}=look.chosen();
        look.choose(index,!glow);
      }
      else if ('clearSearch' in d) { input.value=''; search(); input.focus(); }
      else if (b.matches('[data-reset],[data-undo],[data-dismiss]')) await reset(b);
      else if (d.step) {
        const next = Math.max(.8, Math.min(1.25, Math.round((Custom.s.scale + .05*Number(d.step))*100)/100));
        Custom.set({scale:next});
        syncAll();
      } else if (d.swatch) {
        Custom.set({accent:d.swatch,accentMode:'fixed'});
        syncColors();
      } else if (d.cmedia || d.cclear) {
        if (d.cmedia && !await Custom.pickMedia(d.cmedia,d.kind)) return;
        if (d.cclear && !await Custom.clearMedia(d.cclear)) return;
        if (d.cmedia) Custom.apply();
        if (!signal.aborted) {
          syncAll();
          ($('#wallControls button') || $('[data-cseg="bgMode"][aria-pressed="true"]'))?.focus({preventScroll:true});
        }
      } else if (d.cseg==='bgMode' && ['image','video'].includes(d.val)) {
        const key=d.val==='image'?'wallImage':'wallVideo';
        const before=Custom.s.bgMode;
        if(!Custom.media[key] && !await Custom.pickMedia(key,d.val))return;
        if(signal.aborted || before!==Custom.s.bgMode)return;
        Custom.set({bgMode:d.val});
        syncAll();
      } else if (d.cseg || d.cswitch || d.seekstyle || d.grad) {
        if (d.cseg) Custom.set({[d.cseg]:d.val});
        else if (d.cswitch) Custom.set({[d.cswitch]:!Custom.s[d.cswitch]});
        else if (d.seekstyle) Custom.set({seekStyle:d.seekstyle});
        else Custom.set({gradient:d.grad,bgMode:'gradient'});
        syncAll();
      }
    });
    listen(window,'resize',syncCompact);
    listen(window,'zg:eq',syncEq);
    listen(window,'zg:performance',syncPerformance);
    listen(window,'zg:quality',syncQuality);
    listen(document,'visibilitychange',syncPreview);
    listen(background,'loadeddata',syncPreview);
    listen(background,'pause',syncPreview);
    listen(background,'playing',syncPreview);
    listen(preference,'change',syncPreview);
    listen(Player.events,'track',syncSong);
    const visible = new IntersectionObserver(entries=>{
      for (const it of entries) {
        if (it.target===hero) hero.classList.toggle('ns-still',!it.isIntersecting);
        if (it.target===sample) {
          sample.classList.toggle('ns-still',!it.isIntersecting);
          syncPreview();
        }
      }
    },{root:scroller});
    visible.observe(hero);
    visible.observe(sample);
    const resize = new ResizeObserver(moveCursor);
    resize.observe(nav);
    nav.querySelectorAll('button').forEach(b=>resize.observe(b));
    signal.addEventListener('abort',()=>{
      visible.disconnect();
      resize.disconnect();
      clearTimeout(clearMark);
      stopPreview();
    },{once:true});
    choose(current,true);
    Originals.paint();
    if(params.focus==='agataLook') {
      delete params.focus;
      requestAnimationFrame(()=>{if(!signal.aborted)locate('agataLook')});
    }
    if(params.focus==='originals')requestAnimationFrame(()=>root.querySelector('[data-field="originals"]')?.scrollIntoView({block:'center'}));
    syncSong();
    syncEq();
    syncAll();
    return refreshSearch;
  }
  return { mount };
})();
