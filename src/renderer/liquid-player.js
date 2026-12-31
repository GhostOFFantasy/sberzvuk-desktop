'use strict';
/* Liquid Glass · полноэкранный плеер.
   Использует настоящие Player, NP, VizScene, AudioFX и Clip. */
(function () {
  const root = document.getElementById('nowPlaying');
  const stage = document.getElementById('npStage');
  const flow = document.getElementById('npFlow');
  const npMeta = document.querySelector('.np-meta');
  const npSeek = document.querySelector('.np-seek');
  const npControls = document.querySelector('.np-controls');
  const npActions = document.querySelector('.np-actions');
  const npLyrics = document.getElementById('npLyrics');
  const npLyrSrc = document.getElementById('npLyrSrc');
  const actionParts = {
    like: document.getElementById('npLike'),
    lyrics: document.getElementById('npLyricsBtn'),
    translate: document.getElementById('npTranslateBtn'),
    viz: document.getElementById('npVizBtn'),
    eq: document.querySelector('.np-eq-wrap'),
    more: document.querySelector('.np-actions > [data-act="current-menu"]'),
    volume: document.querySelector('.np-vol'),
  };

  let active = false;
  let built = false;
  let ui = null;
  let lyricsView = null;
  let mode = 'cover';
  let lastTrackId = null;
  let artwork = null;
  let lastLyricKey = '';
  let lastLyricNode = null;
  let lastClipSignature = '';
  let lyricRaf = 0;
  let fullscreenButton = null;
  let windowFullscreen = false;
  const sidePanel = document.getElementById('sidePanel');
  const queueAnchor = document.createComment('liquid-queue-home');
  sidePanel.parentNode.insertBefore(queueAnchor, sidePanel);
  /* Кнопка сворачивания переезжает в верхнюю строку плеера — рядом с вкладками сцены. */
  const collapseBtn = root.querySelector('.np-close');

  function syncQueuePanel() {
    const inline = active && NP.isOpen && App.panel === 'queue' && sidePanel.classList.contains('open');
    if (!inline && sidePanel.parentNode !== root && !root.classList.contains('liquid-queue-open')) return;
    const exiting = NP.isOpen && sidePanel.parentNode === root && sidePanel.classList.contains('closing') && !reduced();
    document.getElementById('app').classList.toggle('inline-queue',inline);
    const moving = inline !== root.classList.contains('liquid-queue-open') && NP.isOpen;
    const before = moving ? snapshot() : null;
    if (inline) {
      if (sidePanel.parentNode !== root) root.appendChild(sidePanel);
      if (!sidePanel.classList.contains('liquid-inline-queue')) sidePanel.classList.add('liquid-inline-queue');
      if (!root.classList.contains('liquid-queue-open')) root.classList.add('liquid-queue-open');
    } else {
      if (root.classList.contains('liquid-queue-open')) root.classList.remove('liquid-queue-open');
      // Сама панель уже inert. Возвращаем её в приложение по завершении closePanel.
      if (!exiting && sidePanel.classList.contains('liquid-inline-queue')) sidePanel.classList.remove('liquid-inline-queue');
      if (!exiting && sidePanel.parentNode === root && queueAnchor.parentNode) queueAnchor.parentNode.insertBefore(sidePanel, queueAnchor.nextSibling);
    }
    if (moving && currentScene() === 'lyrics') App.refreshNpLyrics?.();
    if (before) {
      stopMotion();
      afterLayout(before, () => {
        const lens = art();
        glide(lens, before.art, coverFrame(lens), 360);
      });
      if (inline) move(sidePanel, [{ opacity: 0, translate: '48px 0' }, { opacity: 1, translate: '0 0' }], 320);
      else if (exiting) move(sidePanel, [{ opacity: 1, translate: '0 0' }, { opacity: 0, translate: '46px 0' }], 175);
      const details = currentScene() === 'lyrics' ? lyricsView.querySelector('.lg-lyrics-document') : ui.querySelector('.lg-info-column');
      if (mode !== 'clip') move(details, [{ opacity: .4, translate: (inline ? '32px' : '-32px') + ' 0' }, { opacity: 1, translate: '0 0' }], 320);
    }
    const button = ui?.querySelector('#liquidQueue');
    if (button) {
      button.classList.toggle('on', inline);
      button.setAttribute('aria-expanded', String(inline));
      button.title = inline ? 'Закрыть очередь' : 'Открыть очередь';
    }
  }

  function toggleQueue(event) {
    const inline = sidePanel.parentNode === root && App.panel === 'queue' && sidePanel.classList.contains('open');
    if (inline) {
      App.closePanel();
      syncQueuePanel();
      return;
    }
    if (App.panel) App.closePanel();
    root.appendChild(sidePanel);
    sidePanel.classList.add('liquid-inline-queue');
    App.openPanel('queue', event?.detail === 0);
    syncQueuePanel();
  }

  const queueObserver = new MutationObserver(syncQueuePanel);
  queueObserver.observe(sidePanel, { attributes: true, attributeFilter: ['class'] });
  queueObserver.observe(root, { attributes: true, attributeFilter: ['class'] });

  const reduced = NpDetails.calm;
  const animate = (element, frames, options = {}) => {
    if (!element || reduced()) return null;
    return element.animate(frames, { duration: 260, easing: 'cubic-bezier(.22,1,.36,1)', ...options });
  };

  function build() {
    if (built) return;
    built = true;
    lastTrackId = null;
    lastClipSignature = '';
    ui = document.createElement('div');
    ui.id = 'liquidUi';
    ui.innerHTML = `
      <div class="lg-top-row">
        <div class="lg-scene-tabs" role="tablist" aria-label="Режим сцены">
          <button type="button" role="tab" data-liquid-mode="cover" aria-label="Обложка">${icon('album')}<span>Обложка</span></button>
          <button type="button" role="tab" data-liquid-mode="lyrics" aria-label="Текст">${icon('lyrics')}<span>Текст</span></button>
          <button type="button" role="tab" data-liquid-mode="visualizer" aria-label="Визуализатор">${icon('viz')}<span>Визуализатор</span></button>
          <button type="button" role="tab" data-liquid-mode="clip" aria-label="Клип">${icon('film')}<span>Клип</span></button>
        </div>
      </div>
      <div class="lg-top-actions">
        <button type="button" class="lg-queue glass-btn" id="liquidQueue" title="Открыть очередь" aria-expanded="false" aria-controls="sidePanel">${icon('queue')}<span>Очередь</span><b id="liquidQueueCount">0</b></button>
        <button type="button" class="lg-sync glass-btn" id="liquidSync" role="switch" aria-checked="false" title="Автосинхронизация трека и клипа">${icon('refresh')}<span>Автосинхронизация</span><i></i></button>
        <button type="button" class="icon-btn glass-btn lg-settings" id="liquidSettings" title="Настройки клипа и синхронизации" aria-label="Настройки клипа и синхронизации">${icon('settings')}</button>
        <button type="button" class="icon-btn glass-btn lg-fullscreen" id="liquidFullscreen" title="Во весь экран" aria-label="Во весь экран">${icon('expand')}</button>
      </div>
      <div class="lg-main">
        <div class="lg-art-column">
          <div class="lg-vinyl" aria-hidden="true"></div>
          <div class="lg-visualizer-halo" aria-hidden="true"><i></i><i></i></div>
          <div class="lg-cover-lens" id="liquidCoverLens">
            <img id="liquidCover" alt="" />
            <div class="lg-cover-vignette" aria-hidden="true"></div>
            <div class="lg-cover-glint" aria-hidden="true"></div>
            <div class="lg-cover-rim" aria-hidden="true"></div>
            <div class="lg-playing-badge"><i></i><i></i><i></i><span id="liquidPlayState">В эфире</span></div>
          </div>
          <div class="lg-art-caption"><span>NOVA AUDIO</span><i></i><span id="liquidTrackNumber"></span></div>
        </div>
        <div class="lg-info-column">
          <div class="lg-track-sequence"><span id="liquidTrackSource">Сейчас играет</span><i></i><span id="liquidDuration">0:00</span><button type="button" id="liquidQuality" data-act="quality-menu" hidden></button></div>
          <div id="liquidMetaSlot"></div>
          <button type="button" class="lg-lyric-hint" data-act="np-lyrics" title="Открыть текст песни"><span id="liquidLyricHint"></span><small>Открыть текст и перевод   →</small></button>
          <div class="lg-track-browser" aria-label="Соседние треки">
            <button type="button" class="lg-track-card" id="liquidPrevCard"><span class="lg-card-arrow">${icon('chevronLeft')}</span><img alt="" /><span><small>Предыдущий</small><b></b><em></em></span></button>
            <button type="button" class="lg-track-card" id="liquidNextCard"><img alt="" /><span><small>Следующий</small><b></b><em></em></span><span class="lg-card-arrow">${icon('chevronRight')}</span></button>
          </div>
        </div>
      </div>
      <div class="lg-cinema-chip" id="liquidCinemaChip">
        <div class="lg-cinema-head"><img id="liquidCinemaCover" alt="" /><div class="lg-cinema-copy" tabindex="0"><span><i></i>Сейчас играет</span><b id="liquidCinemaTitle"></b><small id="liquidCinemaArtist"></small></div><em id="liquidClipStatus">ЗВУК ИЗ ZVUK</em></div>
        <div class="lg-cinema-toolbar"><span>Клип на фоне · управление остаётся снизу</span></div>
        <div class="lg-cinema-lyrics" id="liquidCinemaLyrics" aria-live="polite"><div class="lg-cinema-lyrics-list"><span id="liquidClipLyric">Текущая строка появится здесь</span><small id="liquidClipNextLyric"></small><small data-clip-line="2"></small><small data-clip-line="3"></small></div></div>
      </div>
      <button type="button" class="lg-clip-empty" id="liquidClipEmpty">${icon('film')}<span><b>Настроить клип</b><small id="liquidClipHint">Поиск и подключение YouTube</small></span>${icon('chevronRight')}</button>
      <div class="lg-dock" id="liquidDock">
        <div class="lg-bar">
          <div id="liquidSeekSlot"></div>
          <div class="lg-dock-row"><div class="lg-context" id="liquidContextSlot"></div><div class="lg-transport" id="liquidTransportSlot"></div><div class="lg-tools" id="liquidToolsSlot"></div></div>
        </div>
      </div>
      <div class="lg-hidden-controls" id="liquidHiddenSlot" aria-hidden="true"></div>`;
    stage.appendChild(ui);
    if (collapseBtn) ui.querySelector('.lg-top-row').insertBefore(collapseBtn, ui.querySelector('.lg-scene-tabs'));
    ui.querySelector('#liquidMetaSlot').appendChild(npMeta);
    ui.querySelector('#liquidSeekSlot').appendChild(npSeek);
    ui.querySelector('#liquidTransportSlot').appendChild(npControls);
    ui.querySelector('#liquidContextSlot').append(actionParts.like, actionParts.lyrics, actionParts.translate);
    ui.querySelector('#liquidToolsSlot').append(actionParts.viz, actionParts.eq, actionParts.more, actionParts.volume);
    npActions.classList.add('liquid-parked');

    lyricsView = document.createElement('div');
    lyricsView.id = 'liquidLyricsView';
    lyricsView.innerHTML = `
      <aside class="lg-lyrics-overview"><div class="lg-lyrics-cover"><i></i><img id="liquidLyricsCover" alt="" /></div><span>Текст песни</span><h2 id="liquidLyricsTitle" tabindex="0"></h2><p id="liquidLyricsArtist"></p>
        <div><button type="button" class="glass-btn" data-act="np-lyrics">${icon('chevronLeft')}К треку</button><button type="button" class="glass-btn" id="liquidLyricsTranslate" data-act="translation-toggle" aria-pressed="false">${icon('globe')}<span>Перевод</span></button></div>
      </aside>
      <div class="lg-lyrics-document"><header><div id="liquidLyricsSource"></div>
          <button type="button" id="liquidDual" aria-pressed="true" hidden>Два языка</button>
          <button type="button" id="liquidSmaller" title="Уменьшить текст" aria-label="Уменьшить текст">А−</button>
          <button type="button" id="liquidLarger" title="Увеличить текст" aria-label="Увеличить текст">А+</button>
        </header><div id="liquidLyricsSlot"></div><button type="button" id="liquidFollow" hidden>К текущей строке</button></div>`;
    root.appendChild(lyricsView);
    lyricsView.querySelector('#liquidLyricsSlot').appendChild(npLyrics);
    lyricsView.querySelector('#liquidLyricsSource').appendChild(npLyrSrc);

    const tabs = ui.querySelector('.lg-scene-tabs');
    const buttons = [...tabs.querySelectorAll('[data-liquid-mode]')];
    buttons.forEach((button) => button.addEventListener('click', () => setMode(button.dataset.liquidMode, true)));
    // Стрелки перемещают фокус. Только Enter, пробел или щелчок запускают сцену.
    tabs.addEventListener('keydown', (event) => {
      if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
      const at = buttons.indexOf(event.target);
      if (at < 0) return;
      let next;
      switch (event.key) {
        case 'Enter':
        case ' ':
          event.preventDefault();
          if (!event.repeat) buttons[at].click();
          return;
        case 'ArrowRight': next = (at + 1) % buttons.length; break;
        case 'ArrowLeft': next = (at + buttons.length - 1) % buttons.length; break;
        case 'Home': next = 0; break;
        case 'End': next = buttons.length - 1; break;
        default: return;
      }
      event.preventDefault();
      buttons.forEach((button, index) => { button.tabIndex = index === next ? 0 : -1; });
      buttons[next].focus({ preventScroll: true });
    });
    tabs.addEventListener('focusout', (event) => {
      if (tabs.contains(event.relatedTarget)) return;
      buttons.forEach((button) => { button.tabIndex = button.classList.contains('on') ? 0 : -1; });
    });
    ui.querySelector('#liquidPrevCard').addEventListener('click', () => {
      const wrap = !Player.endless && Player.repeat === 'all';
      const index = Player.index > 0 ? Player.index - 1 : wrap ? Player.queue.length - 1 : -1;
      if (index >= 0 && Player.queue[index]) Player.playAt(index);
    });
    ui.querySelector('#liquidNextCard').addEventListener('click', () => Player.next());
    ui.querySelector('#liquidQueue').addEventListener('click', toggleQueue);
    NpDetails.mount({
      scene:setMode, sizes:textSizes.map(s=>Math.round(s*100)),
      reading:()=>({ size:sizeIndex, dual }), resize:index=>resizeText(index-sizeIndex),
      layout(open) {
        const before = innerWidth >= 1040 ? snapshot() : null;
        root.classList.toggle('np-options-open',open);
        if (!NP.isOpen) return;
        wake();
        if (currentScene()==='lyrics') App.refreshNpLyrics?.();
        if (!before) return;
        stopMotion();
        afterLayout(before, () => {
          const lens = art();
          glide(lens,before.art,coverFrame(lens),340);
          const details = currentScene()==='lyrics' ? lyricsView.querySelector('.lg-lyrics-document') : ui.querySelector('.lg-info-column');
          move(details,[{opacity:.52,translate:(open?'24px':'-24px')+' 0'},{opacity:1,translate:'0 0'}],280);
        });
      },
      refresh(){ lastLyricKey=''; syncLyrics(); wake(); },
    });
    // Полноэкранный режим включает само окно, а не Fullscreen API: в полноэкранном контексте WebView2
    // курсор переставал отрисовываться — указатель двигался, а на экране он замирал.
    fullscreenButton = ui.querySelector('#liquidFullscreen');
    fullscreenButton.addEventListener('click', () => setWindowFullscreen(!windowFullscreen));
    syncFullscreenButton();
    ui.querySelector('#liquidClipEmpty').addEventListener('click', () => {
      const gap = Clip.gap();
      if (gap?.time == null) return NP.openSceneSettings();
      ui.querySelector('#liquidSettings').focus({ preventScroll: true });
      Player.seek(gap.time);
      syncClip(true);
    });
    ui.querySelector('#liquidSync').addEventListener('click', toggleAutoSync);
    lyricsView.querySelector('#liquidLyricsTranslate').addEventListener('click', () => setTimeout(syncTranslationView, 0));
    bindCoverTilt();
    bindReadingTools();
    syncQuality();
    for (const button of [actionParts.like, document.getElementById('npPlay')]) {
      button.addEventListener('click', () => animate(button, [{ scale: '1' }, { scale: '.87', offset: .26 }, { scale: '1.09', offset: .62 }, { scale: '1' }], { duration: 330 }));
    }
    updateTrack(Player.current);
    syncClip(true);
    syncTranslationView();
    syncLyrics();
  }

  function bindCoverTilt() {
    const lens = ui.querySelector('#liquidCoverLens');
    let raf = 0;
    let point = null;
    const apply = () => {
      raf = 0;
      if (!point || reduced() || !NP.isOpen || currentScene() !== 'cover') return;
      const r = lens.getBoundingClientRect();
      const x = Math.max(-0.5, Math.min(0.5, (point.clientX - r.left) / r.width - 0.5));
      const y = Math.max(-0.5, Math.min(0.5, (point.clientY - r.top) / r.height - 0.5));
      lens.style.setProperty('--lg-rx', `${(-y * 4.5).toFixed(2)}deg`);
      lens.style.setProperty('--lg-ry', `${(x * 5.5).toFixed(2)}deg`);
      lens.style.setProperty('--lg-gx', `${(x * 100).toFixed(1)}px`);
      lens.style.setProperty('--lg-gy', `${(y * 100).toFixed(1)}px`);
    };
    lens.addEventListener('pointermove', (event) => {
      point = event;
      if (!raf) raf = requestAnimationFrame(apply);
    });
    lens.addEventListener('pointerleave', () => {
      point = null;
      for (const property of ['--lg-rx', '--lg-ry', '--lg-gx', '--lg-gy']) lens.style.removeProperty(property);
    });
  }

  // Прозрачный пиксель: без обложки картинку не показываем, иначе браузер рисует «битую» иконку.
  const EMPTY_IMAGE = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

  function fillTrackCard(selector, track) {
    const button = ui?.querySelector(selector);
    if (!button) return;
    button.disabled = !track;
    const image = button.querySelector('img');
    const src = track ? cover(track, 160) : '';
    image.onerror = () => { image.onerror = null; image.src = EMPTY_IMAGE; };
    if (track) {
      image.src = src || EMPTY_IMAGE;
      button.classList.remove('is-empty');
      button.querySelector('b').textContent = track.title;
      button.querySelector('em').textContent = artistsText(track.artists);
      button.setAttribute('aria-label', `${button.querySelector('small').textContent}: ${track.title} — ${artistsText(track.artists)}`);
    } else {
      image.src = EMPTY_IMAGE;
      button.removeAttribute('aria-label');
      button.classList.add('is-empty');
      button.querySelector('b').textContent = 'Нет трека';
      button.querySelector('em').textContent = '';
    }
  }

  function setText(container, selector, value) {
    const element = container?.querySelector(selector);
    if (element) element.textContent = value;
  }

  // Сразу берём тот же маленький ресурс, что и у кнопки плеера.
  // Полноразмерное изображение заменит его только после декодирования.
  function prepareArtwork(track) {
    const large = track ? cover(track, 800) : '';
    if (artwork && artwork.id === track?.id && artwork.large === large) return;
    const ticket = artwork = { id: track?.id, large };
    const small = track ? cover(track, devicePixelRatio > 1.8 ? 200 : 96) || NovaStudio.sleeve(track) : EMPTY_IMAGE;
    const pictures = [ui.querySelector('#liquidCover'), ui.querySelector('#liquidCinemaCover'), lyricsView.querySelector('#liquidLyricsCover')].map(old => {
      // Замена элемента не оставляет предыдущий альбом на время загрузки.
      const next = new Image();
      next.id = old.id;
      next.alt = '';
      next.draggable = false;
      next.onerror = () => {
        next.onerror = null;
        if (artwork === ticket) next.src = track ? NovaStudio.sleeve(track) : EMPTY_IMAGE;
      };
      next.src = small;
      old.replaceWith(next);
      return next;
    });
    if (!large || large === small) return;
    const full = new Image();
    full.decoding = 'async';
    full.src = large;
    full.decode().then(() => {
      if (artwork !== ticket) return;
      for (const el of pictures) el.src = large;
    }).catch(() => {}); // Малая версия остаётся, если большая недоступна.
  }

  function updateTrack(track) {
    if (!built) return;
    root.classList.toggle('np-ready', Boolean(track));
    const currentId = track?.id ?? null;
    prepareArtwork(track);
    if (track && currentId !== lastTrackId) {
      // Не оставляем текст прошлой песни до завершения запроса, даже если
      // сменили песню при закрытой панели и сразу открыли её снова.
      if (App.lyrics.trackId !== currentId) {
        ui.querySelector('#liquidLyricHint').textContent = 'Загружаем текст…';
        ui.querySelector('#liquidClipLyric').textContent = '';
        ui.querySelectorAll('#liquidClipNextLyric, [data-clip-line]').forEach(n => { n.textContent = ''; n.hidden = true; });
        npLyrics.replaceChildren();
        lastLyricNode = null;
      }
      if (NP.isOpen && lastTrackId !== null) {
        stopMotion();
        const coverImage = mode === 'clip' ? art() : art().querySelector('img');
        move(coverImage, [{ opacity: .2, transform: 'scale(1.06)' }, { opacity: 1, transform: 'scale(1)' }], 450);
        const meta = mode === 'clip' ? '.lg-cinema-copy' : NP.lyricsOn ? '#liquidLyricsTitle' : '#liquidMetaSlot';
        move(root.querySelector(meta), [{ opacity: 0, translate: '0 14px' }, { opacity: 1, translate: '0 0' }], 330);
        move(ui.querySelector('.lg-vinyl'), [{ translate: '-20% 0' }, { translate: '0 0' }], 450);
      }
      followingLyrics();
    }
    lastTrackId = currentId;
    ui.querySelector('#liquidCinemaTitle').textContent = track?.title || '';
    ui.querySelector('#liquidCinemaArtist').textContent = track ? artistsText(track.artists) : '';
    setText(lyricsView, '#liquidLyricsTitle', track?.title || '');
    /* Имя исполнителя на странице текста песни — ссылка на страницу артиста. */
    const artistLine = lyricsView.querySelector('#liquidLyricsArtist');
    if (artistLine) artistLine.innerHTML = track ? artistsLinks(track.artists) : '';
    NpDetails.track(track);
    lyricsView.querySelector('#liquidLyricsTitle').title = track?.title || '';
    ui.querySelector('#liquidDuration').textContent = fmtTime(track?.duration || Player.audio.duration || 0);
    syncState({ playing: Player.playing });
    lastLyricKey = '';
  }

  function updateNeighbors() {
    if (!built) return;
    const label = ui.querySelector('#liquidTrackSource');
    label.textContent = Player.queue.length > 1 ? 'Трек ' + (Player.index + 1) + ' из ' + Player.queue.length : 'Сейчас играет';
    label.title = label.textContent;
    ui.querySelector('#liquidTrackNumber').textContent = `${String(Player.index + 1).padStart(2, '0')} / ${String(Player.queue.length).padStart(2, '0')}`;
    ui.querySelector('#liquidQueueCount').textContent = String(Player.queue.length);
    const wrap = Player.queue.length > 1 && !Player.endless && Player.repeat === 'all';
    const previous = Player.queue[Player.index - 1] || (wrap ? Player.queue[Player.queue.length - 1] : null);
    const next = Player.queue[Player.index + 1] || (wrap ? Player.queue[0] : null);
    fillTrackCard('#liquidPrevCard', previous);
    fillTrackCard('#liquidNextCard', next);
  }

  function syncState({ playing }) {
    if (!built) return;
    const status = Player.waitingForNetwork ? 'Нет сети' : playing ? 'В эфире' : Player.loadingPlay ? 'Загрузка…' : 'Пауза';
    const label = ui.querySelector('#liquidPlayState');
    if (label.textContent !== status) label.textContent = status;
    ui.classList.toggle('lg-paused', !playing);
    if (NP.isOpen) wake();
  }

  const SCENE_ORDER = ['cover', 'lyrics', 'visualizer', 'clip'];
  const sceneDuration = { cover: 480, lyrics: 550, visualizer: 600, clip: 650 };
  const currentScene = () => mode === 'cover' && NP.lyricsOn ? 'lyrics' : mode;
  const art = () => root.querySelector(mode === 'clip' ? '#liquidCinemaCover' :
    currentScene() === 'lyrics' ? '.lg-lyrics-cover' : '#liquidCoverLens');
  const motion = new Set();
  function move(el, frames, duration, delay = 0) {
    const animation = animate(el, frames, { duration, delay, fill: 'backwards' });
    if (!animation) return;
    motion.add(animation);
    animation.onfinish = animation.oncancel = () => motion.delete(animation);
  }
  // ResizeObserver вызывается после расчёта размеров, до покраски. Оставляем
  // измерение новой геометрии браузеру и не вынуждаем его пересчитывать всю
  // сцену прямо в обработчике нажатия. Смена вкладки отменяет и ожидающий замер.
  let pendingMove = null;
  function afterLayout(previous, apply) {
    if (!previous || !NP.isOpen || reduced()) return;
    const observer = new ResizeObserver(() => {
      observer.disconnect();
      if (pendingMove?.observer !== observer) return;
      pendingMove = null;
      if (NP.isOpen && !reduced()) apply();
    });
    pendingMove = { observer, previous };
    observer.observe(art());
  }
  function stopMotion() {
    pendingMove?.observer.disconnect();
    pendingMove = null;
    for (const animation of motion) animation.cancel();
    motion.clear();
  }
  // При наклоне getBoundingClientRect возвращает описанный прямоугольник.
  // Восстанавливаем сторону квадрата и угол, включая промежуточные значения WAAPI.
  function coverFrame(element) {
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    const angle = parseFloat(getComputedStyle(element).rotate) || 0;
    const rad = angle * Math.PI / 180;
    const side = rect.width / (Math.abs(Math.cos(rad)) + Math.abs(Math.sin(rad)));
    return {
      left: rect.left + (rect.width - side) / 2, top: rect.top + (rect.height - side) / 2,
      width: side, height: side, angle,
    };
  }
  function snapshot() {
    if (reduced() || !NP.isOpen) return null;
    if (pendingMove) return pendingMove.previous;
    return { art: coverFrame(art()), pill: ui.querySelector('.lg-indicator')?.getBoundingClientRect() };
  }
  // Оба конца перехода — реальные элементы. Повторный выбор начинает движение
  // с видимого положения обложки, даже если предыдущий переход ещё идёт.
  function glide(el, from, to, duration) {
    if (!from?.width || !to?.width) return;
    function relative(rect) {
      const x = rect.left - to.left + (rect.width - to.width) / 2;
      const y = rect.top - to.top + (rect.height - to.height) / 2;
      return { translate: x + 'px ' + y + 'px', scale: String(rect.width / to.width), rotate: (rect.angle || 0) + 'deg' };
    }
    move(el, [relative(from), relative(to)], duration);
  }
  // Весь плеер, включая клип и пульт, движется одним непрозрачным слоем.
  // Переход не входит в motion: смена вкладки или очереди не должна его прерывать.
  let sheet = null;
  function moveSheet(opening, complete) {
    // В нулевом кадре reverse() переносит анимацию на противоположную границу.
    // При двух командах за кадр мы уже в точке назначения.
    const position = sheet?.effect.getComputedTiming().progress;
    if (reduced() || document.hidden || position === (opening ? 1 : 0)) {
      sheet?.cancel();
      sheet = null;
      complete();
      return;
    }
    if (sheet) {
      // Повторное нажатие разворачивает уже идущее движение с текущего кадра.
      sheet.reverse();
    } else {
      // Единый непрозрачный слой. Изменяемая маска и масштаб всего окна
      // заставляли WebView заново растеризовать фон и текст в движении.
      const down = { transform: 'translate3d(0,100%,0)' };
      const up = { transform: 'translate3d(0,0,0)' };
      sheet = root.animate([down, up], {
        direction: opening ? 'normal' : 'reverse',
        fill: 'both', duration: opening ? 300 : 260,
        easing: opening ? 'cubic-bezier(.24,.68,.28,1)' : 'cubic-bezier(.56,0,.78,.62)',
      });
      // Привязываем начало к текущему кадру. Ожидание автоматического
      // старта WebView2 оставляло панель на месте ещё 1–3 обновления.
      // После сна или длинной задачи не перескакиваем через начало пути.
      const stamp = document.timeline.currentTime;
      if (Number.isFinite(stamp)) sheet.startTime = Math.max(stamp, performance.now() - 12);
    }
    const animation = sheet;
    animation.onfinish = animation.oncancel = () => {
      if (sheet !== animation || animation.playState === 'running') return;
      sheet = null;
      complete();
      animation.cancel();
    };
  }
  function reveal(previous) {
    stopMotion();
    if (!previous || reduced() || !NP.isOpen) return;
    const next = currentScene();
    const duration = sceneDuration[next];
    const lens = art();
    const pill = ui.querySelector('.lg-indicator');
    const to = coverFrame(lens);
    const tabBox = previous.pill && pill?.getBoundingClientRect();
    glide(lens, previous.art, to, duration);
    if (tabBox) glide(pill, previous.pill, tabBox, 300);
    const enter = (el, x, y, wait = 60) => move(el, [
      { opacity: 0, translate: x + 'px ' + y + 'px' }, { opacity: 1, translate: '0 0' },
    ], duration - wait, wait);
    if (next === 'lyrics') {
      enter(lyricsView.querySelector('.lg-lyrics-document'), 52, 0);
      for (const el of lyricsView.querySelectorAll('.lg-lyrics-overview > :not(.lg-lyrics-cover)')) enter(el, 0, 18);
    } else if (next === 'clip') {
      move(root.querySelector('#npScene'), [{ clipPath: 'inset(38% 12% round 32px)' }, { clipPath: 'inset(0% 0% round 0px)' }], duration);
      enter(ui.querySelector('.lg-cinema-copy'), -18, 0, 125);
      enter(ui.querySelector('.lg-clip-empty'), 0, 22);
    } else {
      if (next === 'cover') {
        move(ui.querySelector('.lg-vinyl'), [{ translate: '-22% 0', opacity: 0 }, { translate: '0 0', opacity: 1 }], duration - 90, 90);
      } else {
        enter(root.querySelector('#npScene'), 0, 44);
        enter(ui.querySelector('.lg-visualizer-halo'), 0, 0);
      }
      if (next === 'visualizer') enter(ui.querySelector('#liquidMetaSlot'), 0, 22, 80);
      else [...ui.querySelector('.lg-info-column').children].forEach((el, i) => enter(el, 0, 22, 55 + i * 34));
    }
  }
  function selectSceneTab(next) {
    const pill = ui.querySelector('.lg-indicator') || document.createElement('i');
    pill.className = 'lg-indicator';
    pill.setAttribute('aria-hidden', 'true');
    ui.querySelectorAll('[data-liquid-mode]').forEach((button) => {
      const selected = button.dataset.liquidMode === next;
      button.classList.toggle('on', selected);
      button.tabIndex = selected ? 0 : -1;
      button.setAttribute('aria-selected', String(selected));
      if (selected) button.prepend(pill);
    });
  }

  function setMode(next, save = false) {
    if (!active || !SCENE_ORDER.includes(next)) return;
    const previous = currentScene();
    if (save && next === previous) { selectSceneTab(next); wake(); return; }
    NpDetails.reset();
    const start = snapshot();
    stopMotion();
    if (previous === 'cover' && next !== 'cover') {
      const lens = ui.querySelector('#liquidCoverLens');
      for (const property of ['--lg-rx', '--lg-ry', '--lg-gx', '--lg-gy']) lens.style.removeProperty(property);
    }
    const viz = App.settings.viz || (App.settings.viz = {});
    const wantViz = next === 'visualizer' || next === 'clip';
    const wantBg = next === 'clip' ? 'clip' : 'cover';
    const oldStyle = viz.style;
    // Старые версии записывали временное отключение эффектов клипа в общий
    // профиль. Явно выбранный режим «Без эффектов» имеет styleUser === 'off'.
    if (viz.style === 'off' && viz.styleUser) viz.style = viz.styleUser;
    const changed = viz.bg !== wantBg || oldStyle !== viz.style;
    if (NP.vizOn && (!wantViz || changed || mode !== next)) NP.toggleViz();
    viz.bg = wantBg;
    // У клипа свои субтитры. У обложки и текста один фон и одна настройка текста.
    mode = next === 'lyrics' ? 'cover' : next;
    root.dataset.liquidScene = next;
    root.classList.toggle('liquid-mode-visualizer', next === 'visualizer');
    root.classList.toggle('liquid-cinema', next === 'clip');
    NP.setLyrics(next === 'clip' ? NP.clipLyrics : next === 'lyrics', false);
    if (wantViz && !NP.vizOn) NP.toggleViz();
    if (save) {
      if (!wantViz) localStorage.setItem('zg.npLyrics', next === 'lyrics' ? '1' : '0');
      Custom.s.liquidScene = mode;
      window.zvuk.settings.set({ custom: Custom.s, ...(changed ? { viz } : {}) });
    }
    selectSceneTab(next);
    const settings = ui.querySelector('#liquidSettings');
    settings.title = {cover:'Настройки обложки',lyrics:'Настройки текста',visualizer:'Настройки визуализатора',clip:'Настройки клипа и синхронизации'}[next];
    settings.setAttribute('aria-label', settings.title);
    if (!wantViz) {
      settings.setAttribute('aria-controls','npOptions');
      settings.setAttribute('aria-expanded','false');
    } else if (settings.getAttribute('aria-controls')==='npOptions') {
      settings.removeAttribute('aria-controls');
    }
    if (!save || mode === 'clip' || previous === 'clip') actionParts.viz.innerHTML = icon(mode === 'clip' ? 'film' : 'viz') + 'Сцена';
    actionParts.viz.title = 'Переключить режим сцены';
    if (NP.isOpen && NP.lyricsOn) App.refreshNpLyrics?.();
    if (next !== 'lyrics') followingLyrics();
    wake();
    syncClip();
    lastLyricKey = '';
    syncLyrics();
    afterLayout(start, () => reveal(start));
  }

  function cycleMode() {
    setMode(SCENE_ORDER[(SCENE_ORDER.indexOf(currentScene()) + 1) % SCENE_ORDER.length], true);
  }

  function syncQuality() {
    const source = document.getElementById('plQuality');
    const button = ui?.querySelector('#liquidQuality');
    if (!source || !button) return;
    if (button.textContent !== source.textContent) button.textContent = source.textContent;
    if (button.title !== source.title) button.title = source.title;
    if (button.hidden !== !source.textContent) button.hidden = !source.textContent;
  }
  const textSizes = [0.82, 1, 1.18, 1.36];
  let sizeIndex = Math.max(0, Math.min(3, parseInt(localStorage.getItem('zg.lyricSize') || '1', 10) || 0));
  let dual = localStorage.getItem('zg.lyricDual') !== '0';
  function followingLyrics() {
    const jump = lyricsView?.querySelector('#liquidFollow');
    if (jump) jump.hidden = true;
  }
  let resizeText;
  function bindReadingTools() {
    const smaller = lyricsView.querySelector('#liquidSmaller');
    const larger = lyricsView.querySelector('#liquidLarger');
    const toggle = lyricsView.querySelector('#liquidDual');
    const jump = lyricsView.querySelector('#liquidFollow');
    function resize(step) {
      sizeIndex = Math.max(0, Math.min(textSizes.length - 1, sizeIndex + step));
      lyricsView.style.setProperty('--lg-type', textSizes[sizeIndex]);
      smaller.disabled = sizeIndex === 0;
      larger.disabled = sizeIndex === textSizes.length - 1;
      if (step) {
        localStorage.setItem('zg.lyricSize', String(sizeIndex));
        App.refreshNpLyrics?.();
        NpDetails.sync();
      }
    }
    resizeText = resize;
    resize(0);
    smaller.addEventListener('click', () => resize(-1));
    larger.addEventListener('click', () => resize(1));
    toggle.addEventListener('click', () => {
      dual = !dual;
      localStorage.setItem('zg.lyricDual', dual ? '1' : '0');
      App.refreshNpLyrics?.();
      syncTranslationView();
    });
    npLyrics.addEventListener('wheel', () => {
      if (npLyrics.querySelector('.lyrics:not(.plain)')) jump.hidden = false;
    }, { passive: true });
    jump.addEventListener('click', () => {
      const keyboard = jump.matches(':focus-visible');
      followingLyrics();
      App.refreshNpLyrics?.(true);
      if (keyboard) actionParts.lyrics.focus({ preventScroll: true });
    });
  }

  /** Кнопка запускает автосинхронизацию и останавливает её; подсветка — «замер выполнен». */
  function toggleAutoSync() {
    if (!Clip.videoId) return toast('Сначала выберите клип для синхронизации', { iconName: 'film' });
    const state = Clip.sync?.state;
    const busy = state === 'run' || state === 'wait' || Clip.sync?.phase === 'requested';
    if (busy) {
      Clip.cancelCalibration();
      Clip.setAuto(false);
      toast('Автосинхронизация остановлена', { iconName: 'check' });
      syncClip();
      return;
    }
    if (!Player.current) return toast('Нет трека для автосинхронизации', { iconName: 'film' });
    const trackId = Player.current.id;
    if (Clip.auto && Clip.autoInfo?.locked) return toast('Для нового замера снимите фиксацию в настройках клипа');
    // При повторной проверке рабочий сдвиг сохраняется до успешного результата.
    if (!Clip.auto) Clip.setAuto(true);
    if (Clip.autoInfo?.locked) { syncClip(true); return; }
    if (Clip.autoInfo) Clip.calibrate(true);
    else Clip.requestSync(trackId);
    toast(Clip.local ? 'Сравниваю звуковую дорожку файла с треком' : 'Сравниваю звук трека и клипа', { iconName: 'sparkle', ms: 2600 });
    syncClip();
  }

  function syncClip(force = false) {
    if (!built) return;
    if (mode !== 'clip') {
      if (lastClipSignature || force) ui.querySelector('#liquidClipEmpty').classList.remove('show');
      lastClipSignature = '';
      return;
    }
    const clipVisible = Clip.visible;
    const gap = Clip.gap();
    const signature = [Clip.videoId, Clip.status, Clip.message, Clip.auto, Clip.autoInfo?.sections?.length, Boolean(Clip.autoInfo), Clip.sync?.state, clipVisible, gap?.kind, gap?.time, Player.audio.paused].join('|');
    if (!force && signature === lastClipSignature) return;
    lastClipSignature = signature;
    const sync = ui.querySelector('#liquidSync');
    const available = Boolean(Clip.videoId);
    /* Подсветка означает «синхронизация для этого трека выполнена», а не «переключатель включён». */
    const synced = Clip.auto && Boolean(Clip.autoInfo);
    sync.disabled = !available || Clip.status === 'error';
    sync.classList.toggle('on', synced);
    sync.classList.toggle('running', Clip.sync?.state === 'run');
    sync.setAttribute('aria-checked', String(synced));
    const status = Clip.sync?.state === 'run' ? 'Синхронизация…' : synced ? 'Синхронизировано' : 'Автосинхронизация';
    sync.setAttribute('aria-label', status);
    const syncLabel = sync.querySelector(':scope > span:not(.i)');
    if (syncLabel) syncLabel.textContent = status;
    ui.querySelector('#liquidClipStatus').textContent = synced ? (Clip.autoInfo.sections?.length > 1 ? 'СИНХРОНИЗАЦИЯ ПО УЧАСТКАМ' : 'СИНХРОНИЗИРОВАНО') : Clip.local ? 'ЛОКАЛЬНЫЙ КЛИП' : 'ЗВУК ИЗ ZVUK';
    const empty = ui.querySelector('#liquidClipEmpty');
    empty.classList.toggle('show', Boolean(gap) || !clipVisible || Clip.status !== 'ok');
    const titles = { before:'Клип начнётся позже', between:'В этом фрагменте нет видео', after:'Клип закончился', none:'Видео вне границ песни' };
    empty.querySelector('b').textContent = titles[gap?.kind] || 'Настроить клип';
    const jump = gap?.kind === 'after' ? 'Вернуться к клипу' : 'Перейти к видео';
    const hints = {
      ok: clipVisible ? 'Клип подключён · звук из Zvuk' : Player.audio.paused && !Clip.pref('clipKeepPaused') ? 'Для показа видео включите воспроизведение' : 'Видео появится после готовности плеера',
      loading: 'Ищем официальный клип…',
      nokey: 'Выберите файл, вставьте ссылку или подключите YouTube',
      none: 'Клип не найден — открыть поиск и ссылку',
      error: Clip.message || 'Открыть настройки клипа',
      idle: 'Поиск и подключение YouTube',
    };
    ui.querySelector('#liquidClipHint').textContent = gap
      ? gap.time == null ? 'Изменить сдвиг или выбрать другой клип' : jump + ' · ' + fmtTime(gap.time)
      : hints[Clip.status] || 'Настройки и автосинхронизация';
  }

  function syncTranslationView() {
    if (!built) return;
    const on = Boolean(App.translation?.on);
    const button = lyricsView.querySelector('#liquidLyricsTranslate');
    button.setAttribute('aria-pressed', String(on));
    button.classList.toggle('on', on);
    const busy = on && Boolean(App.translation.loading);
    const error = on && App.translation.error;
    button.setAttribute('aria-busy', String(busy));
    button.title = busy ? 'Идёт перевод. Нажмите для отмены' : error || (on ? 'Показать оригинал' : 'Перевести текст');
    button.querySelector('span:not(.i)').textContent = busy ? 'Перевод…' : error ? 'Нет перевода' : on ? 'Оригинал' : 'Перевод';
    const dualButton = lyricsView.querySelector('#liquidDual');
    dualButton.hidden = !on || !App.translation.data || App.translation.trackId !== App.lyrics.trackId;
    dualButton.setAttribute('aria-pressed', String(dual));
    dualButton.title = dual ? 'Оставить только перевод' : 'Показать оригинал и перевод';
    NpDetails.sync();
    const cinemaButton = ui.querySelector('#liquidCinemaLyricsBtn');
    if (cinemaButton) {
      cinemaButton.classList.toggle('on', NP.lyricsOn);
      cinemaButton.setAttribute('aria-pressed', String(NP.lyricsOn));
      cinemaButton.title = NP.lyricsOn ? 'Скрыть текст под карточкой' : 'Показать текст под карточкой';
    }
  }

  let lastClipIndex = -1;
  let lastClipTrack = null;

  /** Строки в клипе не перепрыгивают: текущая уезжает вверх и гаснет, следующие приезжают со своих мест. */
  function animateClipLines(oldRects, oldText) {
    const box = ui.querySelector('#liquidCinemaLyrics');
    const list = box?.querySelector('.lg-cinema-lyrics-list');
    if (!box || !list || !oldRects.length) return;
    const ease = 'cubic-bezier(.22,1,.36,1)';
    const boxRect = box.getBoundingClientRect();
    let ghost = box.querySelector('.lg-cinema-lyrics-ghost');
    if (!ghost) {
      ghost = document.createElement('span');
      ghost.className = 'lg-cinema-lyrics-ghost';
      ghost.setAttribute('aria-hidden', 'true');
      box.appendChild(ghost);
    }
    ghost.textContent = oldText;
    ghost.style.top = `${Math.round(oldRects[0].top - boxRect.top)}px`;
    ghost.style.display = 'block';
    const exit = ghost.animate(
      [{ opacity: 1, transform: 'translateY(0) scale(1)' }, { opacity: 0, transform: `translateY(-${Math.round(oldRects[0].height * 0.55)}px) scale(.94)` }],
      { duration: 340, easing: ease },
    );
    exit.onfinish = () => { ghost.textContent = ''; ghost.style.display = 'none'; };
    [...list.children].forEach((el, i) => {
      if (el.hidden) return;
      const from = oldRects[i + 1];
      const now = el.getBoundingClientRect();
      const hasFrom = Boolean(from && from.height);
      const dy = hasFrom ? from.top - now.top : now.height + 14;
      el.animate(
        [
          { opacity: hasFrom ? 0.55 : 0, transform: `translateY(${Math.round(dy)}px) scale(${i === 0 ? 0.62 : 1})` },
          { opacity: 1, transform: 'translateY(0) scale(1)' },
        ],
        { duration: 460, delay: i * 40, easing: ease, fill: 'backwards' },
      );
    });
  }

  function syncLyrics() {
    if (!built || lyricRaf || mode === 'visualizer') return;
    lyricRaf = requestAnimationFrame(() => {
      lyricRaf = 0;
      if (!built || !NP.isOpen) return;
      if (mode === 'visualizer') return;
      const full = currentScene() === 'lyrics';
      const list = full && npLyrics.querySelector('.lyrics:not(.plain)');
      const song = App.lyrics.trackId === Player.current?.id ? App.lyrics.data : null;
      const lines = full ? list?.children || [] : song?.synced ? song.lines : [];
      const index = lines.length ? (list?._currentLine ?? App.lyricIndexAt(Player.audio.currentTime)) : -1;
      const current = lines[index];
      const key = `${Verse.revision}|${Player.current?.id}|${index}|${App.translation?.on}|${lines.length}|${NP.lyricsOn}|${currentScene()}|${reduced()}`;
      if (key === lastLyricKey && current === lastLyricNode) return;
      lastLyricNode = current;
      lastLyricKey = key;
      const hint = ui.querySelector('#liquidLyricHint');
      const clipLine = ui.querySelector('#liquidClipLyric');
      const clipList = ui.querySelector('.lg-cinema-lyrics-list');
      const oldRects = mode === 'clip' && NP.lyricsOn && !reduced() && clipList ? [...clipList.children].map((el) => el.getBoundingClientRect()) : [];
      const oldText = clipLine.textContent;
      const trackId = Player.current?.id ?? null;
      const advancing = lastClipTrack === trackId && lastClipIndex >= 0 && index === lastClipIndex + 1;
      lastClipIndex = index;
      lastClipTrack = trackId;
      const translated = App.translation.on && App.translation.trackId === App.lyrics.trackId ? App.translation.data?.lines : null;
      const readLine = (line,i) => full ? line?.querySelector('small')?.textContent || line?.firstChild?.textContent || '' :
        line ? translated?.[i]?.text || line.text || '♪' : '';
      hint.parentElement.disabled = App.lyrics.data === 'none' && !App.lyrics.loading;
      Verse.bind('hint',null);
      hint.textContent = readLine(current,index) || (index < 0 && lines.length ? readLine(lines[0],0) : App.lyrics.loading ? 'Загружаем текст…' : App.lyrics.data === 'none' ? 'Для этого трека нет текста' : '');
      const clipText = document.createElement('span');
      clipText.textContent = readLine(current,index) || (App.lyrics.data === 'none' ? 'Для этого трека нет текста' : App.lyrics.loading ? 'Загружаем текст…' : lines.length ? 'Музыкальная пауза' : 'Текущая строка появится здесь');
      clipLine.replaceChildren(clipText);
      const timed=song?.synced?song.lines[index]:null;
      Verse.bind('hint',currentScene()==='cover'?hint:null,timed);
      Verse.bind('clip',NP.lyricsOn&&mode==='clip'?clipText:null,timed);
      const start = index;
      ui.querySelectorAll('#liquidClipNextLyric, [data-clip-line]').forEach((element, offset) => {
        const line = lines[start + offset + 1];
        element.textContent = readLine(line,start + offset + 1);
        element.hidden = !line;
      });
      const flowLines = advancing && mode === 'clip' && NP.lyricsOn && !reduced();
      if (flowLines) animateClipLines(oldRects, oldText);
      if (current && !sheet) {
        if (currentScene() === 'cover') animate(hint, [{ opacity: 0.35, transform: 'translateY(7px)' }, { opacity: 1, transform: 'none' }], { duration: 240 });
        if (!flowLines && mode === 'clip' && NP.lyricsOn) animate(clipLine, [{ opacity: 0, transform: 'translateY(9px)' }, { opacity: 1, transform: 'none' }], { duration: 280 });
        if (NP.lyricsOn && mode === 'cover') animate(current, [{ opacity: 0.45, transform: 'translateX(14px) scale(.99)' }, { opacity: 1, transform: 'none' }], { duration: 280 });
      }
      syncTranslationView();
    });
  }

  /* Управление прячется, когда мышь замерла: смотреть клип или обложку ничего не мешает. */
  let awakeTimer = 0;
  function wake() {
    if (!active) return;
    root.classList.add('lg-awake');
    clearTimeout(awakeTimer);
    awakeTimer = setTimeout(() => {
      const panelOpen = sidePanel.parentNode === root && sidePanel.classList.contains('open');
      const dialogOpen = NP.eqOpen || $('#menuLayer .ctx') || root.querySelector('.vz-panel:not(.hidden), .glass-menu:not(.hidden)');
      if (NpDetails.autoHide && !NpDetails.isOpen() && mode !== 'cover' && Player.playing && !panelOpen && !dialogOpen && !ui.querySelector('.lg-clip-empty.show') && !root.querySelector(':focus-visible')) root.classList.remove('lg-awake');
    }, 2600);
  }

  function syncFullscreenButton() {
    if (!fullscreenButton) return;
    fullscreenButton.classList.toggle('on', windowFullscreen);
    fullscreenButton.title = windowFullscreen ? 'Свернуть из полного экрана' : 'Во весь экран';
    fullscreenButton.setAttribute('aria-pressed', String(windowFullscreen));
  }

  // Полноэкранный режим — системный полноэкранный режим окна. Именно в нём курсор замирал на экране:
  // указатель двигался, а стрелка нет. Вопрос передан Kimi. Запасной режим без системного перехода
  // (окно на весь монитор поверх остальных) включается переменной ZVUK_FS_COVER=1.
  let coverMode = false;
  window.__TAURI__?.core?.invoke?.('env_flag', { name: 'ZVUK_FS_COVER' })?.then((on) => { coverMode = Boolean(on); }).catch(() => {});
  async function setWindowFullscreen(on) {
    windowFullscreen = on;
    document.body.classList.toggle('lg-soft-fullscreen', on && coverMode);
    document.body.classList.toggle('lg-window-fullscreen', on && !coverMode);
    syncFullscreenButton();
    try {
      if (coverMode) {
        await window.__TAURI__?.core?.invoke?.('win_action', { action: on ? 'cover' : 'uncover' });
        if (on) await alignCoverWindow();
        return;
      }
      await window.__TAURI__?.core?.invoke?.('win_action', { action: on ? 'fullscreen' : 'windowed' });
    } catch { /* окно недоступно */ }
  }

  // Окно встаёт на монитор, но его содержимое сдвинуто внутрь невидимой рамкой. Браузер знает
  // реальное положение содержимого, окно — границы монитора: сдвигаем окно на разницу.
  async function alignCoverWindow() {
    for (let attempt = 0; attempt < 4; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 140));
      if (!windowFullscreen || !active) return;
      const state = await window.__TAURI__?.core?.invoke?.('win_state');
      if (!windowFullscreen || !active) return;
      const monitor = state?.monitor;
      if (!monitor) return;
      const scale = window.devicePixelRatio || 1;
      const dx = Math.round(window.screenX * scale) - monitor.x;
      const dy = Math.round(window.screenY * scale) - monitor.y;
      if (!dx && !dy) return;
      await window.__TAURI__?.core?.invoke?.('win_shift', { dx: -dx, dy: -dy });
    }
  }

  // Esc в полноэкранном режиме: сначала выходим из него, плеер не закрываем.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !windowFullscreen || !active || root.classList.contains('liquid-queue-open')) return;
    if (NpDetails.isOpen() || root.classList.contains('np-solo') || NP.eqOpen || document.querySelector('#modalLayer > *, #menuLayer .ctx, .vz-panel:not(.hidden)')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    setWindowFullscreen(false);
  }, true);

  function activate() {
    if (active) return;
    active = true;
    for (const type of ['pointermove', 'pointerdown', 'wheel', 'keydown', 'focusin', 'focusout']) root.addEventListener(type, wake, { passive: true });
    wake();
    build();
    const saved = Custom.s.liquidScene;
    setMode(saved === 'clip' || saved === 'visualizer' ? saved : NP.lyricsOn ? 'lyrics' : 'cover');
    updateTrack(Player.current);
    updateNeighbors();
    NP.render();
    syncLyrics();
    syncQueuePanel();
  }

  Player.on('track', (track) => { if (active) { lastClipSignature = ''; updateTrack(track); } });
  Player.on('queue', () => {
    if (!active) return;
    if (!Player.current) updateTrack(null);
    updateNeighbors();
  });
  Player.on('modes', () => { if (active) updateNeighbors(); });
  Player.on('state', (state) => {
    if (!active) return;
    syncState(state);
    if (NP.isOpen && mode === 'clip') syncClip();
  });
  Player.on('time', () => { if (active && NP.isOpen && !Player.background) { syncLyrics(); syncClip(); Verse.paint(Player.audio.currentTime); } });
  Clip.onChange(() => { if (active) syncClip(true); });
  document.addEventListener('zg:clip-visibility', () => { if (active && NP.isOpen) syncClip(); });
  window.addEventListener('zg:youtube', () => { if (active) syncClip(true); });

  /* Кнопка «...» в доке приложения: то же меню трека, что и в полноэкранном плеере. */
  function ensureDockMore() {
    const host = document.querySelector('.pl-right');
    if (!host) return null;
    const existing = host.querySelector('[data-act="current-menu"]');
    if (existing) return existing;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'icon-btn pl-more';
    button.dataset.act = 'current-menu';
    button.title = 'Ещё';
    button.setAttribute('aria-label', 'Меню трека');
    button.innerHTML = icon('more');
    const queue = host.querySelector('#plQueueBtn');
    if (queue && queue.nextSibling) host.insertBefore(button, queue.nextSibling);
    else host.appendChild(button);
    return button;
  }
  ensureDockMore();

  window.LiquidPlayer = {
    themeChanged: activate,
    verseChanged(){if(active&&currentScene()!=='lyrics')syncLyrics()},
    get needsLyricsDocument() { return !active || currentScene() === 'lyrics'; },
    get moving() { return Boolean(sheet || pendingMove || motion.size); },
    get movingCover() { return Boolean(pendingMove || motion.size); },
    onOpen(shown) {
      if (!active) return false;
      wake();
      syncQuality();
      syncClip(true);
      lastLyricKey = '';
      NpDetails.mask();
      moveSheet(true, shown);
      return true;
    },
    syncQuality,
    followingLyrics,
    dualLyrics: () => active && dual,
    syncTranslationView,
    lyricsRendered() {
      lastLyricKey = '';
      syncLyrics();
    },
    onClose(hidden) {
      if (!active) return false;
      lastLyricNode = null;
      TrackWaveform.stop();
      if (windowFullscreen) setWindowFullscreen(false);
      clearTimeout(awakeTimer);
      moveSheet(false, () => {
        hidden();
        stopMotion();
        NpDetails.reset();
      });
      return true;
    },
    cycleMode,
    setMode,
    syncQueue: syncQueuePanel,
    lyricsChanged(on) {
      if (!active) return;
      if (mode === 'clip' && on) App.refreshNpLyrics?.();
      if (mode !== 'clip') {
        const target = on ? lyricsView.querySelector('[data-act="np-lyrics"]') : actionParts.lyrics;
        target?.focus({ preventScroll: true });
      }
      lastLyricKey = '';
      syncLyrics();
      syncTranslationView();
    },
    getState() {
      return { active, built, mode, scene: currentScene(), cinema: root.classList.contains('liquid-cinema'), vizOn: NP.vizOn, lyricsOn: NP.lyricsOn, clipStatus: Clip.status, clipAuto: Clip.auto, clipSynced: Boolean(Clip.autoInfo), clipSync: Clip.sync?.state || 'idle', clipVisible: Clip._debugMounts().some((mount) => mount.on && mount.connected), queueInline: sidePanel.parentNode === root && sidePanel.classList.contains('open'), lyricHint: ui?.querySelector('#liquidLyricHint')?.textContent || '', clipLyric: ui?.querySelector('#liquidClipLyric')?.textContent || '' };
    },
  };
})();
