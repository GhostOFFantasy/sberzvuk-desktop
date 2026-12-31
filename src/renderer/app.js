'use strict';
/* Связка интерфейса: навигация, коллекция, поиск, панели, плеер, горячие клавиши */
(function () {
  // параметры служебного запуска приходят от Rust-части (раньше — в адресе страницы)
  const params = new URLSearchParams(window.__ZG_ARGS__ || location.search);
  const SCREENSHOT = params.get('screenshot') === '1';

  const App = {
    settings: {},
    profile: null,
    demo: false,
    likes: { track: new Set(), release: new Set(), artist: new Set(), playlist: new Set() },
    playlists: [],
    route: null,
    history: [],
    future: [],
    panel: null,
    lyrics: { trackId: null, data: null, loading: false },
    translation: { on: false, trackId: null, data: null, loading: false, target: null, error: null },
  };
  window.App = App;

  // ======================================================================
  // Запуск и вход
  // ======================================================================
  async function boot() {
    hydrateIcons();
    Clip.bindPlayer();
    App.settings = await window.zvuk.settings.get();
    App.settings.flowProvider = App.flowProvider();
    App.settings.viz = { style: 'bars', color: 'accent', sensitivity: 1, dim: 35, pulse: true, syncVideo: true, ...(App.settings.viz || {}) };
    App.settings.profileLocal = App.settings.profileLocal || {};
    // эффект преломления (SVG-фильтр) на телефоне слишком тяжёл — там только размытое стекло
    document.body.classList.toggle('liquid-on', App.settings.liquidGlass !== false && !window.ZG_MOBILE);
    Custom.init(App.settings);
    setPerformanceMode(App.settings.performanceMode, false);
    sendIcons();
    initUpdates();
    const st = await window.zvuk.auth.state();
    if (st.authorized) start(st);
    else {
      showLogin();
      if (SCREENSHOT && params.get('extra') !== 'accountrecapaudit') setTimeout(() => window.zvuk.screenshotReady(), 1500);
    }
  }

  // ======================================================================
  // Обновления «по воздуху»
  // ======================================================================
  App.update = { state: 'idle' };
  let updHidden = null;
  function initUpdates() {
    const apply = (st) => {
      App.update = st || { state: 'idle' };
      renderUpdateBanner();
      document.dispatchEvent(new CustomEvent('zg:update', { detail: App.update }));
    };
    window.zvuk.update.onStatus(apply);
    window.zvuk.update.state().then(apply).catch(() => {});
  }
  function renderUpdateBanner() {
    const st = App.update;
    let el = $('#updBanner');
    // Плашка живёт на трёх состояниях: найдено обновление, идёт скачивание, готово к установке.
    const show = st.state === 'available' || st.state === 'downloading' || st.state === 'ready';
    if (!show || updHidden === st.version) {
      if (el && !el.classList.contains('out')) {
        el.classList.add('out');
        setTimeout(() => el.remove(), 170);
      }
      return;
    }
    if (el) {
      if (el.dataset.state === st.state) {
        // при скачивании меняется только процент — плашку не пересоздаём
        if (st.state === 'downloading') {
          const span = el.querySelector('.upd-tx span');
          if (span) span.textContent = st.percent ? st.percent + '%' : 'Начинаем…';
        }
        return;
      }
      el.remove();
    }
    el = document.createElement('div');
    el.id = 'updBanner';
    el.className = 'upd-banner glass-menu';
    el.dataset.state = st.state;
    const later = `<button class="upd-x" data-upd="later" title="Позже">${icon('close')}</button>`;
    if (st.state === 'available') {
      el.innerHTML = `<div class="upd-ic">${icon('sparkle')}</div>
      <div class="upd-tx"><b>Доступно обновление ${esc(st.version || '')}</b><span>Скачиваем только по вашему запросу — трафик не тратится зря</span></div>
      <button class="btn small primary" data-upd="download">${icon('refresh')}Скачать</button>
      ${later}`;
    } else if (st.state === 'downloading') {
      el.innerHTML = `<div class="upd-ic">${icon('refresh')}</div>
      <div class="upd-tx"><b>Скачиваем обновление ${esc(st.version || '')}</b><span>${st.percent ? st.percent + '%' : 'Начинаем…'}</span></div>`;
    } else {
      el.innerHTML = `<div class="upd-ic">${icon('sparkle')}</div>
      <div class="upd-tx"><b>Готово обновление ${esc(st.version || '')}</b><span>${window.ZG_MOBILE ? 'Нажмите «Установить» и подтвердите в окне Android' : 'Установится само при выходе — или прямо сейчас'}</span></div>
      <button class="btn small primary" data-upd="install">${icon('refresh')}${window.ZG_MOBILE ? 'Установить' : 'Перезапустить'}</button>
      ${later}`;
    }
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-upd]');
      if (!b) return;
      if (b.dataset.upd === 'install') App.installUpdate();
      else if (b.dataset.upd === 'download') App.downloadUpdate();
      else {
        updHidden = st.version;
        renderUpdateBanner();
      }
    });
    document.body.appendChild(el);
  }
  App.checkUpdates = () => window.zvuk.update.check();
  App.downloadUpdate = () => {
    toast('Скачиваем обновление…', { iconName: 'refresh', ms: 4000 });
    return window.zvuk.update.download();
  };
  App.installUpdate = async () => {
    toast('Устанавливаем обновление…', { iconName: 'refresh', ms: 6000 });
    await window.zvuk.update.install();
  };

  let embeddedAuthBusy = false;
  let loginWait = 0, loginAttempt = 0;
  function endLoginWait() {
    clearTimeout(loginWait);
    loginWait = 0;
    $('#loginBrowser').classList.remove('is-slow');
    $('[data-act="login-refresh"]').ariaLabel = 'Обновить страницу';
  }
  function waitForLogin() {
    if (loginWait) return;
    loginWait = setTimeout(() => {
      if ($('#login').classList.contains('hidden') || $('#loginBrowser').classList.contains('hidden')) return;
      $('#loginBrowser').classList.add('is-slow');
      $('[data-act="login-refresh"]').ariaLabel = 'Повторить подключение';
      setLoginStatus('Ждём ответа сайта…');
    }, 8000);
  }
  function setLoginStatus(text, error = false) {
    $('#loginStatus').textContent = text;
    $('.login-origin').classList.toggle('is-error', error);
  }
  function showManualLogin(message = '') {
    loginAttempt++;
    embeddedAuthBusy = false;
    endLoginWait();
    if (!SCREENSHOT && !window.ZG_MOBILE) window.zvuk.auth.stopEmbedded();
    $('#loginBrowser').classList.add('hidden');
    $('#loginManual').classList.remove('hidden');
    $('#loginError').textContent = message;
    $('#loginError').classList.toggle('hidden', !message);
  }
  async function openEmbeddedLogin() {
    if (SCREENSHOT || window.ZG_MOBILE) {
      showManualLogin();
      return;
    }
    if (embeddedAuthBusy) return;
    embeddedAuthBusy = true;
    const attempt = ++loginAttempt;
    $('#loginManual').classList.add('hidden');
    $('#loginBrowser').classList.remove('hidden');
    $('#loginLoading').classList.remove('hidden');
    $('#loginOriginHost').textContent = 'zvuk.com';
    setLoginStatus('Открываем официальный сайт…');
    waitForLogin();
    try {
      const r = await window.zvuk.auth.startEmbedded();
      if (!r.ok) throw r.error;
    } catch (error) {
      if (attempt === loginAttempt) showManualLogin('Встроенный вход не открылся. ' + error.message);
    } finally {
      if (attempt === loginAttempt) embeddedAuthBusy = false;
    }
  }
  async function retryLogin() {
    const attempt = loginAttempt;
    endLoginWait();
    waitForLogin();
    setLoginStatus('Повторяем подключение…');
    try {
      const result = await window.zvuk.auth.reloadEmbedded();
      if (!result.ok) throw result.error;
    } catch {
      if (attempt !== loginAttempt) return;
      embeddedAuthBusy = false;
      await openEmbeddedLogin();
    }
  }
  function disposePage() {
    window.RecapFilm?.close();
    window.RecapAnnual?.dispose();
    closeMenu(false);
    shelfSizes.disconnect();
    // Сначала останавливаем WebGL и возвращаем кнопку в исходный слот, затем заменяем страницу.
    if (document.body.classList.contains('wave-focus')) setWaveFocus(false);
    // сцена визуализатора держит клип YouTube и анимацию — освобождаем её вместе со старым экраном
    if (Views._vizScene) {
      Views._vizScene.destroy();
      Views._vizScene = null;
    }
    if (Views._pulse) {
      Views._pulse.destroy();
      Views._pulse = null;
    }
  }

  let libraryGeneration = 0;
  function showLogin() {
    if (started) {
      input.value = '';
      hideSuggest();
      sugg.replaceChildren();
      hideRecentTop();
      recentTopList.replaceChildren();
      clearTimeout(selectionSearchTimer);
      if (npOpen()) closeNowPlaying();
      if (App.panel) closePanel();
      clearSelection();
      disposePage();
      UI.resetPageLists();
      ArtistStats.reset();
      libraryGeneration++;
      pendingLikes.clear();
      clearTimeout(saveWave.t);
      clearTimeout(prefetchTimer);
      prefetchedAt.clear();
      lastPlaylistOrder = null;
      $('#modalLayer .order-dialog')?.closest('.modal-back')?.remove();
      renderSeq++;
      // Отсоединяем экран, чтобы ответы прошлого профиля не изменили новую сессию.
      const oldPage = $('#view');
      oldPage.replaceWith(Object.assign(document.createElement('div'), { id: 'view', className: 'view' }));
      App.history = [];
      App.future = [];
      App.route = null;
      App.likes = { track: new Set(), release: new Set(), artist: new Set(), playlist: new Set() };
      App.playlists = [];
      App.collection = null;
      MyFlow.reset();
      window.Recap?.reset();
      App.profile = null;
      Originals.disconnect();
      renderSidePlaylists();
      api.invalidate('');
      Verse.stop();
      App.lyrics = { trackId: null, data: null, loading: false };
      translationSerial++;
      App.translation.data = App.translation.trackId = null;
      $('#plTitle').textContent = 'Ничего не играет';
      $('#plTitle').title = $('#plArtist').title = '';
      for (const id of ['plArtist', 'npTitle', 'npArtist', 'npLyrics', 'spBody', 'spSong']) $('#' + id).textContent = '';
      $('#plCover').removeAttribute('src');
      bgSrc = '';
      $('#npBg').style.backgroundImage = '';
    }
    $('#app').classList.add('hidden');
    $('#login').classList.remove('hidden');
    Custom.setTrackTheme(null);
    hydrateIcons($('#login'));
    if (SCREENSHOT || window.ZG_MOBILE) showManualLogin();
    else openEmbeddedLogin();
  }
  window.zvuk.auth.onEmbedded((event) => {
    if (!event || !event.state) return;
    if ($('#login').classList.contains('hidden') || $('#loginBrowser').classList.contains('hidden')) return;
    if (event.state === 'loading' || event.state === 'checking') waitForLogin();
    else endLoginWait();
    if (event.host) $('#loginOriginHost').textContent = event.host;
    if (event.state === 'loading') {
      $('#loginLoading').classList.remove('hidden');
      setLoginStatus('Загружаем официальную страницу…');
    } else if (event.state === 'ready') {
      $('#loginLoading').classList.add('hidden');
      const officialZvuk = event.host === 'zvuk.com' || String(event.host || '').endsWith('.zvuk.com');
      setLoginStatus(event.message || (officialZvuk ? 'Официальный защищённый вход' : 'Подтверждение аккаунта'), Boolean(event.message));
    } else if (event.state === 'blocked') {
      $('#loginLoading').classList.add('hidden');
      setLoginStatus(event.message || 'Страница входа попыталась перейти на чужой домен — переход заблокирован', true);
    } else if (event.state === 'checking') {
      setLoginStatus('Проверяем вход…');
    } else if (event.state === 'success') {
      setLoginStatus('Вход выполнен');
      loginResult({ ok: true, data: event.session });
    }
  });

  async function loginResult(r) {
    if (r.ok) {
      $('#loginError').classList.add('hidden');
      start(r.data);
    } else {
      $('#loginError').textContent = r.error.message;
      $('#loginError').classList.remove('hidden');
    }
  }

  /** Достаёт токен из того, что вставил пользователь: сам токен или весь текст страницы профиля. */
  function extractToken(text) {
    text = String(text || '').trim();
    if (!text) return null;
    try {
      const j = JSON.parse(text);
      const t = j?.result?.profile?.token || j?.result?.token || j?.token;
      if (t) return String(t);
    } catch {}
    const m = text.match(/"token"\s*:\s*"([^"]+)"/) || text.match(/token\s*[:=]\s*"?([A-Za-z0-9._-]{16,})/i);
    if (m) return m[1];
    if (/^[A-Za-z0-9._-]{16,}$/.test(text)) return text;
    return null;
  }

  async function loginWithText(text) {
    const token = extractToken(text);
    if (!token) {
      $('#loginError').textContent = 'Не нашли токен. Скопируйте всё содержимое страницы zvuk.com/api/tiny/profile или только значение token.';
      $('#loginError').classList.remove('hidden');
      return;
    }
    loginResult(await window.zvuk.auth.withToken(token));
  }

  $('#tokenForm').addEventListener('submit', (e) => {
    e.preventDefault();
    loginWithText($('#tokenInput').value);
  });

  let started = false;
  async function start(st) {
    loginAttempt++;
    embeddedAuthBusy = false;
    endLoginWait();
    libraryGeneration++;
    App.profile = st.profile || null;
    App.demo = Boolean(st.demo);
    MyFlow.init();
    Originals.init();
    if (!window.ZG_MOBILE) window.zvuk.auth.stopEmbedded();
    $('#login').classList.add('hidden');
    $('#app').classList.remove('hidden');
    renderProfileChip();
    Player.store = new QueueStore(!App.demo && App.profile?.id ? String(App.profile.id) : null);
    if (started) {
      Recap.refreshState();
      restoreQueue();
      navigate('home', {}, { replace: true });
      loadLibrary();
      return;
    }
    started = true;
    hydrateIcons($('#app'));
    hydrateIcons($('#nowPlaying'));
    applySections();
    Player.init(App.settings);
    App.translation.on = Boolean(App.settings.translation);
    bindPlayer();
    Recap.init();
    Ink.start();
    Custom.setTrackTheme(null);
    // Мини-визуализатор на фоне панели плеера
    // Скрытый холст засыпает, видимый следует частоте дисплея.
    // на телефоне мини-плеер без визуализатора — холст не рисуем вовсе (экономия батареи)
    if (!window.ZG_MOBILE) App.miniViz = Viz.attach($('#miniViz'), { style: 'bars', soft: true, barH: 0.9, bars: 72, maxDpr: 1, fps: 0, glow: false, idle: false, sensitivity: 0.9 });
    updateQualityBadge();
    AudioFX.onChange = (eq) => {
      window.zvuk.settings.queue({ eq });
      $('#plEqBtn').classList.toggle('on', eq.enabled);
    };
    $('#plEqBtn').classList.toggle('on', AudioFX.eq.enabled);
    // «Пульс в такт»: редкие обновления CSS-переменной; дальше работают только opacity и transform.
    // Запрос актуального списка охватывает нижний и полноэкранный плееры, поток и предпросмотр.
    let lastBeat = -1;
    let lastBeatAt = 0;
    const paintSeekBeat = (value) => {
      const text = String(value);
      for (const el of document.querySelectorAll('.slider.seek')) {
        if (el.style.getPropertyValue('--beat') !== text) el.style.setProperty('--beat', text);
      }
    };
    Viz.onTick = (V, live) => {
      if (!Custom.s.seekBeat) {
        if (lastBeat === 0) return;
        lastBeat = 0;
        paintSeekBeat(0);
        return;
      }
      const now = performance.now();
      if (live && now - lastBeatAt < 80) return;
      const b = live ? Math.round(V.beat * 4) / 4 : 0;
      lastBeatAt = now;
      if (b === lastBeat) return;
      lastBeat = b;
      paintSeekBeat(b);
    };

    // Список ID нужен и боковой панели, и первому переходу в медиатеку.
    // Ставим его в очередь раньше фоновых рекомендаций главной.
    loadLibrary();
    const route = params.get('route');
    if (route) {
      const [v, ...rest] = route.split(':');
      const arg = rest.join(':');
      const key = v === 'search' ? 'q' : 'id';
      navigate(v, arg ? { [key]: arg } : {}, { replace: true });
    } else navigate('home', {}, { replace: true });

    restoreQueue();
    if (SCREENSHOT) screenshotWhenReady().catch((error) => {
      console.error('SCREENSHOT_FLOW failure', error);
      window.zvuk.screenshotReady(0);
    });
    else setTimeout(() => whatsNew(false), 1400);
  }

  // ======================================================================
  // «Что нового»: плашка после обновления (тексты — changelog.js)
  // ======================================================================
  const verNum = (v) => String(v || '0').split('.').map(Number).reduce((s, n) => s * 1000 + (n || 0), 0);
  async function whatsNew(force, curOverride) {
    const list = window.ZG_CHANGELOG || [];
    const st = curOverride ? null : await window.zvuk.update.state().catch(() => null);
    const cur = curOverride || (st && st.current);
    if (!cur || !list.length) return;
    const seen = App.settings.seenVersion;
    let entries;
    if (force) entries = list.filter((e) => verNum(e.version) <= verNum(cur)).slice(0, 1);
    else {
      if (seen === cur) return;
      App.settings.seenVersion = cur;
      window.zvuk.settings.set({ seenVersion: cur });
      // только что установили (настроек ещё не было) — рассказывать «что нового» не о чем
      if (!seen && App.settings.freshInstall) return;
      entries = list.filter(e => e.version === cur);
    }
    if (!entries.length) return;
    $('.wn-back')?.remove();
    const trigger = document.activeElement;
    const back = document.createElement('div');
    back.className = 'wn-back';
    const release=entries[0];
    back.innerHTML = `<div class="wn glass-menu nova-release" role="dialog" aria-modal="true" aria-labelledby="releaseTitle">
        <div class="wn-head">
          <div class="wn-tt"><div class="wn-kicker">Zvuk Nova · ${esc(cur)}</div><h3 id="releaseTitle">Что нового</h3></div>
          <button class="icon-btn" data-wn="close" aria-label="Закрыть">${icon('close')}</button>
        </div>
        <div class="wn-list" role="region" aria-label="Список изменений" tabindex="0">${release.items.map(it=>
          `<div class="wn-item"><span class="wn-ic">${icon(it.icon || 'check')}</span><div><b>${esc(it.title)}</b><p>${esc(it.text)}</p></div></div>`
        ).join('')}</div>
        <div class="wn-foot">
          <button class="btn small" data-wn="github" aria-label="Открыть описание выпуска на GitHub">GitHub ${icon('external')}</button>
          <button class="btn small" data-wn="guide">${icon('help')}Руководство</button>
          <button class="btn primary" data-wn="close">Понятно</button>
        </div>
      </div>`;
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      back.classList.add('out');
      setTimeout(() => {
        back.remove();
        if (trigger?.isConnected) trigger.focus({ preventScroll: true });

      }, 260);
    };
    const focus = trapFocus(back, { initial: '[data-wn="close"]', onEscape: close });
    back.addEventListener('mousedown', (e) => e.target === back && close());
    back.addEventListener('click', (e) => {
      const b = e.target.closest('[data-wn]');
      if (!b) return;
      if (b.dataset.wn === 'guide') { close(); navigate('guide'); return; }
      if (b.dataset.wn === 'github') window.zvuk.openZvuk(`https://github.com/GhostOFFantasy/sberzvuk-desktop/releases/tag/v${cur}`);
      close();
    });
    document.body.appendChild(back);
    focus.focus();
  }
  App.whatsNew = (force = true, version) => whatsNew(force, version);

  /** Локальное имя имеет приоритет над именем профиля Zvuk. */
  App.displayName = () => App.settings.profileLocal?.name || App.profile?.name || (App.demo ? 'Гость' : 'Профиль');
  function renderProfileChip() {
    const name = App.displayName();
    $('#profileChip').innerHTML = `<span class="profile-copy"><b>${esc(name)}</b><small>Личное пространство</small></span>`;
  }
  App.renderProfileChip = renderProfileChip;

  // ======================================================================
  // Коллекция и плейлисты
  // ======================================================================
  let collectionRevision = 0;
  const pendingLikes = new Map();

  // Не возвращаем ответ, отправленный до изменения коллекции. Номер ревизии
  // разделяет также in-flight запросы в нативном слое (аргумент локальный).
  App.readCollection = async (method) => {
    const generation = libraryGeneration;
    while (true) {
      if (pendingLikes.size) await Promise.allSettled([...pendingLikes.values()].map(item => item.done));
      if (generation !== libraryGeneration) return null;
      const revision = collectionRevision;
      const data = await api(method, revision);
      if (generation !== libraryGeneration) return null;
      if (revision === collectionRevision && !pendingLikes.size) return data;
    }
  };
  function invalidateCollection(type) {
    collectionRevision++;
    api.invalidate('getCollectionIds:');
    if (type === 'track') {
      api.invalidate('getLikedTracks:');
      prefetchedAt.delete('liked');
    }
  }

  App.refreshCollection = async (reuse = false) => {
    if (!reuse) api.invalidate('getCollectionIds:');
    const c = await App.readCollection('getCollectionIds');
    if (c === null) return null;
    // Неполный ответ не должен стирать уже загруженные отметки «Нравится».
    if (!['tracks', 'releases', 'artists', 'playlists'].every(k => Array.isArray(c?.[k]))) {
      api.invalidate('getCollectionIds:');
      throw Error('Не удалось загрузить коллекцию. Попробуйте ещё раз.');
    }
    App.likes.track = new Set(c.tracks);
    App.likes.release = new Set(c.releases);
    App.likes.artist = new Set(c.artists);
    App.likes.playlist = new Set(c.playlists);
    App.collection = c;
    if (!SCREENSHOT) MyFlow.warm();
    return c;
  };

  App.loadPlaylists = async () => {
    const generation = libraryGeneration;
    const c = App.collection || (await App.refreshCollection());
    if (!c || generation !== libraryGeneration) return [];
    const list = await api('getPlaylistsShort', c.playlists);
    if (generation !== libraryGeneration) return [];
    const own = list.filter((p) => App.isOwnPlaylist(p));
    const other = list.filter((p) => !App.isOwnPlaylist(p));
    App.playlists = [...own, ...other];
    renderSidePlaylists();
    return App.playlists;
  };

  App.isOwnPlaylist = (p) => Boolean(p && App.profile?.id && String(p.userId) === String(App.profile.id));

  async function loadLibrary() {
    if (App.demo) return renderSidePlaylists();
    const generation = libraryGeneration;
    try {
      await App.refreshCollection(true);
      if (generation !== libraryGeneration) return;
      refreshLikeButtons();
      if (!SCREENSHOT) {
        if (App.route?.view === 'liked') {
          // Клик во время входа: первый слот отдаём открытому списку.
          // Обе стороны разделяют один запрос через api().
          void App.likedTracks().catch(() => {});
        } else if (App.route?.view === 'home') warmLibrary(generation);
      }
      await App.loadPlaylists();
    } catch (e) {
      if (generation !== libraryGeneration) return;
      console.warn('library', e);
      if (e.code === 'UNAUTHORIZED') return sessionExpired();
      renderSidePlaylists();
    }
  }

  function renderSidePlaylists() {
    const el = $('#sidePlaylists');
    if (!el) return;
    if (!App.playlists.length) {
      el.innerHTML = `<div class="muted small" style="padding:6px 12px">${App.demo ? 'Войдите, чтобы видеть свои плейлисты' : 'Плейлистов пока нет'}</div>`;
      return;
    }
    el.innerHTML = App.playlists
      .map((p) => {
        const art = playlistArt(p, 96);
        return `<button class="sp-item${App.route?.view === 'playlist' && String(App.route.params.id) === String(p.id) ? ' active' : ''}" data-act="nav" data-view="playlist" data-id="${esc(p.id)}">
        <div class="sp-art">${art || `<div class="tile-art">${icon('playlist')}</div>`}</div>
        <div class="t"><div>${esc(p.title)}</div><div class="s">${App.isOwnPlaylist(p) ? 'Мой плейлист' : 'Плейлист'} · ${p.trackCount ?? 0}</div></div></button>`;
      })
      .join('');
  }

  async function sessionExpired() {
    toast('Сессия Zvuk истекла — войдите заново', { error: true });
    await Player.disconnect(false);
    // Даже если команда не дошла, показываем вход: токен уже недействителен.
    const r = await window.zvuk.auth.logout();
    if (r && !r.ok) console.warn('logout:', r.error && r.error.message);
    showLogin();
  }

  // ---------- Лайки ----------
  App.toggleLike = async (type, id) => {
    if(type==='track' && Originals.synthetic(id)){
      const wasPinned = Originals.isPinned(id);
      Originals.pin(id);
      AgataUI.react(id,!wasPinned);
      refreshLikeButtons();
      if(App.route?.view==='liked')App.rerender();
      return;
    }
    if (App.demo) return toast('Войдите в аккаунт, чтобы добавлять в коллекцию');
    id = String(id);
    const key = type + ':' + id;
    const set = App.likes[type];
    const previous = pendingLikes.get(key);
    const confirmed = set.has(id);
    const desired = !(previous?.desired ?? confirmed);
    invalidateCollection(type);
    desired ? set.add(id) : set.delete(id);
    if (type === 'track' && !AgataUI.react(id,desired) && desired) NovaStudio.shine(id);
    refreshLikeButtons();
    if (previous) {
      previous.desired = desired;
      return previous.done;
    }
    const job = { desired, confirmed, generation:libraryGeneration };
    pendingLikes.set(key,job);
    // В сеть уходит одна операция на объект. Повторные клики меняют конечную цель.
    // Чтение коллекции дожидается всей серии, включая последнюю отмену.
    job.done = Promise.resolve().then(async () => {
      try {
        while (job.generation === libraryGeneration && job.desired !== job.confirmed) {
          const value = job.desired;
          await api(value ? 'like' : 'unlike',type,id);
          job.confirmed = value;
          if (job.generation === libraryGeneration && type === 'track') MyFlow.actionById(id, value ? 'like' : 'unlike');
        }
        if (job.generation !== libraryGeneration) return;
        const what = {track:'Трек',release:'Альбом',artist:'Исполнитель',playlist:'Плейлист'}[type];
        const text = what + (job.confirmed ? ' добавлен в коллекцию' : ' убран из коллекции');
        toast(text, { key:'like:'+key, iconName:job.confirmed ? 'heartFill' : 'heart', ms:1800 });
      } catch (e) {
        if (job.generation !== libraryGeneration) return;
        const latest = App.likes[type];
        job.confirmed ? latest.add(id) : latest.delete(id);
        refreshLikeButtons();
        toast.dismiss('like:'+key);
        toast('Не получилось: ' + e.message,{error:true});
      } finally {
        if (pendingLikes.get(key) === job) {
          pendingLikes.delete(key);
          invalidateCollection(type);
          // Новое чтение не должно начинаться со старого набора ID.
          const field = type + 's';
          if (Array.isArray(App.collection?.[field]) && confirmed !== job.confirmed) {
            const ids = App.collection[field].filter(v => String(v) !== id);
            if (job.confirmed) ids.unshift(id);
            App.collection[field] = ids;
          }
        }
      }
    });
    await job.done;
    if (type === 'playlist' && job.generation === libraryGeneration && confirmed !== job.confirmed) {
      try { await App.loadPlaylists(); } catch (e) { console.warn('playlist collection refresh',e); }
    }
  };

  function refreshLikeButtons() {
    $$('[data-act="like"]').forEach((b) => {
      const liked = Boolean(App.likes[b.dataset.type]?.has(String(b.dataset.id))) || (b.dataset.type==='track' && Originals.isPinned(b.dataset.id));
      const changed = b.classList.contains('liked') !== liked;
      const trackRow = b.dataset.type === 'track' && b.closest('.tr');
      if (trackRow) {
        if (!changed && b.getAttribute('aria-pressed') === String(liked)) return;
        b.setAttribute('aria-pressed', String(liked));
        b.title = liked ? 'Убрать из любимых' : 'Нравится';
        b.classList.toggle('like-changed', liked);
      }
      b.classList.toggle('liked', liked);
      const i = b.querySelector('.i');
      if (i) i.innerHTML = ICONS[liked ? 'heartFill' : 'heart'];
      if (b.dataset.type === 'artist' || b.closest('.nc-detail')) b.setAttribute('aria-pressed', String(Boolean(liked)));
      if (b.closest('.nc-detail')) b.title = liked ? 'Убрать из коллекции' : 'В коллекцию';
      const label = b.querySelector('span:not(.i)');
      if (label && b.dataset.type === 'artist') label.textContent = liked ? 'В коллекции' : 'В коллекцию';
    });
    const cur = Player.current;
    const liked = cur && (App.likes.track.has(String(cur.id)) || Originals.isPinned(cur.id));
    for (const b of [$('#plLike'), $('#npLike')]) {
      const value = Boolean(liked);
      if (b.classList.contains('liked') === value && b.getAttribute('aria-pressed') === String(value)) continue;
      b.classList.toggle('liked', value);
      b.setAttribute('aria-pressed', String(value));
      b.querySelector('.i').innerHTML = ICONS[value ? 'heartFill' : 'heart'];
    }
  }

  // ---------- Плейлисты: создание и редактирование ----------
  async function createPlaylist(trackIds = []) {
    if(trackIds.some(Originals.synthetic))return toast('Исключите записи сообщества перед отправкой в Звук.');
    if (App.demo) return toast('Войдите в аккаунт, чтобы создавать плейлисты');
    const name = await modal({ title: 'Новый плейлист', input: 'Мой плейлист', okText: 'Создать' });
    if (!name) return;
    try {
      const id = await api('createPlaylist', name, trackIds);
      MyFlow.playlist(trackIds);
      await App.refreshCollection().catch(() => {});
      await App.loadPlaylists();
      toast(`Плейлист «${name}» создан`, { iconName: 'check' });
      if (id) navigate('playlist', { id });
    } catch (e) {
      toast('Не удалось создать плейлист: ' + e.message, { error: true });
    }
  }

  async function addToPlaylist(pl, tracks) {
    if(tracks.some(t=>Originals.synthetic(t.id)))return toast('Исключите записи сообщества перед отправкой в Звук.');
    try {
      await api('addTracksToPlaylist', pl.id, tracks.map((t) => t.id));
      MyFlow.remember(tracks);
      MyFlow.playlist(tracks.map(t=>t.id));
      api.invalidate('getPlaylist:');
      toast(`Добавлено в «${pl.title}»`, { iconName: 'check' });
      App.loadPlaylists();
    } catch (e) {
      toast('Не удалось добавить: ' + e.message, { error: true });
    }
  }

  async function removeFromPlaylist(playlistId, track) {
    try {
      const p = await window.zvuk.call('getPlaylist', playlistId);
      const ids = p.trackIds.slice();
      const index = track.playlistIndex;
      if (!Number.isInteger(index) || index < 0 || index >= ids.length || String(ids[index]) !== String(track.id)) {
        api.invalidate('getPlaylist:');
        if (App.route?.view === 'playlist') render(true);
        return toast('Плейлист изменился. Выберите трек ещё раз.', { error: true });
      }
      ids.splice(index, 1);
      await api('updatePlaylist', playlistId, { name: p.title, isPublic: p.isPublic, trackIds: ids });
      api.invalidate('getPlaylist:');
      toast('Трек удалён из плейлиста', { iconName: 'trash' });
      App.loadPlaylists();
      if (App.route?.view === 'playlist') render(true);
    } catch (e) {
      toast('Не удалось удалить: ' + e.message, { error: true });
    }
  }

  // Одна подтверждённая перестановка на сеанс. Сохраняем обратные позиции, а не копии треков.
  let lastPlaylistOrder = null;
  // Позиции различают повторы. До нажатия «Сохранить» меняется только черновик.
  App.editPlaylistOrder = (playlist, trigger) => {
    const layer = $('#modalLayer');
    const tracks = playlist.tracks;
    const ids = playlist.trackIds?.map(String);
    if (!App.isOwnPlaylist(playlist) || !ids || ids.length < 2 || layer.querySelector('.modal-back')) return;
    if (ids.length !== tracks.length || tracks.some((track, i) => String(track.id) !== ids[i])) {
      return toast('Есть недоступные треки. Изменение порядка отключено.', { error: true });
    }
    clearSelection();
    const previous = lastPlaylistOrder;
    const canRestore = previous && previous.id === String(playlist.id)
      && previous.owner === String(playlist.userId) && previous.saved.length === ids.length
      && previous.saved.every((id, index) => id === ids[index]);
    const order = tracks.map((_, i) => i);
    const history = [];
    let current = 0, busy = false, conflict = false, drag = null, submitted = null;
    const back = document.createElement('div');
    back.className = 'modal-back';
    back.innerHTML = `<section class="modal glass panel order-dialog" role="dialog" aria-modal="true" aria-labelledby="orderTitle">
      <h3 id="orderTitle">Порядок треков</h3>
      <div class="order-caption">${esc(playlist.title)} · ${tracksWord(tracks.length)}</div>
      <div class="order-list" role="listbox" aria-label="Треки плейлиста" aria-describedby="orderHelp" tabindex="0"><div></div></div>
      <div class="order-tools">
        <button class="chip" data-order="up">↑ Выше</button><button class="chip" data-order="down">↓ Ниже</button>
        ${canRestore ? '<button class="chip" data-order="restore" title="Открыть порядок до последнего сохранения как черновик">Вернуть прежний порядок</button>' : ''}
        <button class="chip" data-order="undo" title="Ctrl + Z">Отменить ход</button>
      </div>
      <div class="order-status" id="orderHelp" role="status"></div>
      <div class="btns"><button class="btn" data-order="cancel">Отмена</button>
        <button class="btn primary" data-order="save">Сохранить</button></div>
    </section>`;
    layer.appendChild(back);
    const list = back.querySelector('.order-list');
    const pad = list.firstElementChild;
    const status = back.querySelector('.order-status');
    const button = name => back.querySelector('[data-order="' + name + '"]');
    const step = 48;
    pad.style.height = order.length * step + 'px';
    const clamp = index => Math.max(0, Math.min(order.length - 1, index));
    const hint = 'Перетащите трек или нажмите Alt + ↑ / ↓. Ctrl + Z отменяет перемещение.';
    status.textContent = hint;
    function draw() {
      const first = Math.max(0, Math.floor(list.scrollTop / step) - 3);
      const end = Math.min(order.length, Math.ceil((list.scrollTop + list.clientHeight) / step) + 3);
      const rows = [];
      for (let i = first; i < end; i++) {
        const track = tracks[order[i]];
        rows.push(`<div id="orderRow${i}" role="option" aria-posinset="${i+1}" aria-setsize="${order.length}" aria-selected="${i === current}" data-pos="${i}" class="order-row${drag?.target === i ? ' drop' : ''}" style="top:${step*i}px">
          <span>${i+1}</span><b>${esc(track.title)}</b><span>${esc(artistsText(track.artists))}</span><span aria-hidden="true">⠿</span>
        </div>`);
      }
      pad.innerHTML = rows.join('');
      if (current >= first && current < end) list.setAttribute('aria-activedescendant', 'orderRow' + current);
      else list.removeAttribute('aria-activedescendant');
    }
    function refresh() {
      if (current * step < list.scrollTop) list.scrollTop = current * step;
      else if ((current+1) * step > list.scrollTop + list.clientHeight) list.scrollTop = (current+1) * step - list.clientHeight;
      button('up').disabled = busy || conflict || !current;
      button('down').disabled = busy || conflict || current === order.length - 1;
      button('undo').disabled = busy || conflict || !history.length;
      if (canRestore) button('restore').disabled = busy || conflict || history.length > 0;
      button('save').disabled = busy || conflict || !order.some((index,i) => ids[index] !== ids[i]);
      button('cancel').disabled = busy;
      draw();
    }
    function move(from, to, undo = false) {
      if (busy || conflict || from === to) return;
      if (!undo) history.push([to, from]);
      order.splice(to, 0, order.splice(from, 1)[0]);
      current = to;
      status.textContent = !history.length ? hint : (undo ? 'Отменено. ' : '') + 'Позиция ' + (to + 1) + ' из ' + order.length + ' · Изменения не сохранены';
      refresh();
      list.focus({ preventScroll: true });
    }
    function undoMove() {
      if (busy || conflict || !history.length) return;
      const change = history.pop();
      if (Array.isArray(change)) return move(...change, true);
      // Восстановление возможно только из чистого черновика.
      for (let i = 0; i < order.length; i++) order[i] = i;
      current = change.cursor;
      status.textContent = hint;
      refresh();
      list.focus({ preventScroll: true });
    }
    list.addEventListener('scroll', draw, { passive: true });
    list.addEventListener('pointerdown', event => {
      const row = event.target.closest('[data-pos]');
      if (!row || busy || conflict || event.button !== 0 || !event.isPrimary) return;
      event.preventDefault();
      list.focus({ preventScroll: true });
      current = Number(row.dataset.pos);
      drag = { id: event.pointerId, target: current };
      list.setPointerCapture(event.pointerId);
      refresh();
    });
    list.addEventListener('pointermove', event => {
      if (event.pointerId !== drag?.id) return;
      const rect = list.getBoundingClientRect();
      const y = event.clientY - rect.top;
      if (y < 12 || y > rect.height - 12) list.scrollTop += y < 12 ? -12 : 12;
      const next = clamp(Math.floor((list.scrollTop + Math.max(0, Math.min(y, rect.height-1))) / step));
      if (drag.target !== next) { drag.target = next; draw(); }
    });
    list.addEventListener('pointerup', event => {
      if (event.pointerId !== drag?.id) return;
      const target = drag.target;
      drag = null;
      if (current !== target) move(current, target);
      else draw();
    });
    list.addEventListener('lostpointercapture', () => { if (drag) { drag = null; draw(); } });
    back.addEventListener('keydown', event => {
      if (busy || conflict || drag) return;
      if ((event.ctrlKey || event.metaKey) && event.code === 'KeyZ') {
        event.preventDefault();
        return undoMove();
      }
      if (event.target !== list) return;
      const jump = Math.max(1, Math.floor(list.clientHeight / step));
      const positions = { ArrowUp: current-1, ArrowDown: current+1, Home: 0, End: order.length-1, PageUp: current-jump, PageDown: current+jump };
      if (!Object.hasOwn(positions, event.key)) return;
      event.preventDefault();
      const to = clamp(positions[event.key]);
      if (event.altKey) move(current, to);
      else { current = to; refresh(); }
    });
    button('up').onclick = () => move(current, clamp(current-1));
    button('down').onclick = () => move(current, clamp(current+1));
    button('undo').onclick = undoMove;
    if (canRestore) button('restore').onclick = () => {
      if (history.length || busy || conflict || drag) return;
      history.push({ cursor: current });
      for (let i = 0; i < order.length; i++) order[i] = previous.inverse[i];
      current = order.findIndex((value, i) => ids[value] !== ids[i]);
      status.textContent = 'Прежний порядок в черновике. Проверьте треки и нажмите «Сохранить».';
      refresh();
      list.focus({ preventScroll: true });
    };
    const close = () => {
      if (busy) return;
      back.remove();
      if (trigger.isConnected) trigger.focus({ preventScroll: true });
    };
    button('cancel').onclick = close;
    const matches = (snapshot, expected) => App.isOwnPlaylist(snapshot)
      && String(snapshot.id) === String(playlist.id) && snapshot.trackIds?.length === expected.length
      && snapshot.trackIds.every((id,i) => String(id) === expected[i]);
    button('save').onclick = async () => {
      if (busy || conflict || drag) return;
      busy = true;
      status.textContent = 'Проверяем порядок в плейлисте…';
      list.focus();
      refresh();
      const next = order.map(index => ids[index]);
      const reload = (invalidate = true) => {
        if (invalidate) api.invalidate('getPlaylist:');
        if (App.route?.view === 'playlist' && String(App.route.params.id) === String(playlist.id)) render(true);
      };
      try {
        const fresh = await window.zvuk.call('getPlaylist', playlist.id);
        if (!back.isConnected) return;
        const refuse = message => {
          conflict = true;
          status.textContent = message;
          button('cancel').textContent = 'Обновить';
          button('cancel').onclick = () => { close(); reload(); };
        };
        // Если ответ потерялся, повторная попытка сначала проверяет результат прошлой записи.
        const alreadySaved = Boolean(submitted && submitted.every((id, i) => id === next[i]) && matches(fresh, next));
        if (!alreadySaved) {
          if (!matches(fresh, ids) || !fresh.title || fresh.isPublic == null) {
            return refuse('Плейлист изменился или загружен не полностью. Запись отменена.');
          }
          status.textContent = 'Сохраняем порядок…';
          submitted = next;
          await api('updatePlaylist', playlist.id, { name: fresh.title, isPublic: fresh.isPublic, trackIds: next });
          api.invalidate('getPlaylist:');
          status.textContent = 'Проверяем результат…';
          if (!back.isConnected) return;
          const result = await api('getPlaylist', playlist.id);
          if (!back.isConnected) return;
          if (!matches(result, next)) {
            return refuse('Сервер вернул другой порядок. Обновите плейлист перед следующей правкой.');
          }
        }
        const inverse = new Array(order.length);
        order.forEach((value, i) => { inverse[value] = i; });
        lastPlaylistOrder = { id: String(playlist.id), owner: String(playlist.userId), saved: next, inverse };
        busy = false;
        close();
        reload(alreadySaved);
        App.loadPlaylists().catch(() => toast('Не удалось обновить боковую панель', { error: true }));
        toast('Порядок треков сохранён');
      } catch {
        status.textContent = 'Не удалось подтвердить сохранение. Черновик остался открыт. Попробуйте ещё раз.';
      } finally {
        busy = false;
        if (back.isConnected) { refresh(); if (conflict) button('cancel').focus(); }
      }
    };
    refresh();
    trapFocus(back, { initial: list, onEscape: () => button('cancel').click() }).focus();
  };


  async function playlistMenuActions(p) {
    const own = App.isOwnPlaylist(p);
    const items = [
      { label: 'Слушать', icon: 'play', onClick: () => playEntity('playlist', p.id) },
      { label: 'Добавить в очередь', icon: 'addQueue', onClick: async () => Player.addToQueue((await api('getPlaylist', p.id)).tracks) },
      { label: 'Скопировать ссылку', icon: 'link', onClick: () => copyLink(`https://zvuk.com/playlist/${p.id}`) },
    ];
    if (own)
      items.push(
        { sep: true },
        {
          label: 'Переименовать',
          icon: 'edit',
          onClick: async () => {
            const name = await modal({ title: 'Переименовать плейлист', input: p.title, okText: 'Сохранить' });
            if (!name) return;
            try {
              await api('renamePlaylist', p.id, name);
              api.invalidate('getPlaylist:');
              await App.loadPlaylists();
              render(true);
            } catch (e) {
              toast('Не получилось: ' + e.message, { error: true });
            }
          },
        },
        {
          label: 'Удалить плейлист',
          icon: 'trash',
          danger: true,
          onClick: async () => {
            const ok = await modal({ title: 'Удалить плейлист?', text: `«${p.title}» будет удалён из вашего аккаунта Zvuk. Это действие нельзя отменить.`, okText: 'Удалить', danger: true });
            if (!ok) return;
            try {
              await api('deletePlaylist', p.id);
              await App.refreshCollection().catch(() => {});
              await App.loadPlaylists();
              toast('Плейлист удалён', { iconName: 'trash' });
              navigate('playlists', {}, { replace: true });
            } catch (e) {
              toast('Не получилось: ' + e.message, { error: true });
            }
          },
        }
      );
    else
      items.push({ label: App.likes.playlist.has(String(p.id)) ? 'Убрать из коллекции' : 'Добавить в коллекцию', icon: 'heart', onClick: () => App.toggleLike('playlist', p.id) });
    return items;
  }

  function copyLink(url) {
    window.zvuk.clipboard(url);
    toast('Ссылка скопирована', { iconName: 'link', ms: 1600 });
  }

  // ======================================================================
  // Навигация
  // ======================================================================
  const NAV_MAIN = ['home', 'wave', 'search', 'liked', 'albums', 'artists', 'playlists', 'history'];

  let waveOrbitHandle = null;
  let waveOrbitToken = 0;

  // Вкладка задаёт следующий запуск. У уже играющей очереди свой источник.
  App.flowProvider = () => App.settings.flowProvider === 'zvuk' ? 'zvuk' : 'nova';
  App.isMyWave = (source = Player.source) => source?.kind === 'wave' &&
    (source.provider || source.params?.provider || 'nova') === App.flowProvider();

  function syncWaveTransport() {
    const control = $('#sidebar .flow-action');
    if (!control) return;
    const wave = App.isMyWave() && Player.current;
    const running = Boolean(wave && Player.playing);
    const pause = wave && Player.canPause;
    const title = pause ? (Player.waitingForNetwork ? Player.toggleLabel : 'Приостановить мой поток') : 'Включить мой поток';
    const action = pause ? 'pause' : 'play';
    if (control.dataset.action !== action) {
      control.dataset.action = action;
      control.innerHTML = icon(action);
    }
    if (control.title !== title) {
      control.title = title;
      control.setAttribute('aria-label', title);
    }
    control.parentElement.classList.toggle('streaming', running);
  }
  window.addEventListener('zg:flow', syncWaveTransport);

  function setWaveFocus(on) {
    // В Liquid Glass погружения нет: запрещаем и действие кнопки, и программный вход.
    if (on && document.body.classList.contains('design-liquid')) return;
    const hero = $('.wv-hero');
    if (on && !hero) return;
    const portal = hero?.querySelector('.wv-portal');
    const canvas = $('#waveCosmos');
    const token = ++waveOrbitToken;
    waveOrbitHandle?.stop();
    waveOrbitHandle = null;
    const wasFocused = document.body.classList.contains('wave-focus');
    if (on !== wasFocused) window.zvuk.setFullscreen?.(on);
    document.body.classList.toggle('wave-focus', on);
    if (hero) delete hero.dataset.orbitFallback;
    const focusCover = $('#wvNowSlot .wv-now img');
    if (focusCover && Player.current) focusCover.src = cover(Player.current, on ? 600 : 160);

    const play = $('#waveOrb');
    const slot = $('#wavePlaySlot');
    const normalSlot = hero?.querySelector('.lunar-terminal-play, .wv-zero-play');
    if (on && play && slot) slot.append(play);
    else if (!on && play && normalSlot) normalSlot.append(play);
    else if (!on && play && portal) portal.insertBefore(play, portal.querySelector('.wv-instrument-action'));
    if (canvas?._cosmos) {
      const lunar = Boolean(hero?.classList.contains('lunar-terminal') && !document.body.classList.contains('design-classic'));
      const zeroGravity = Boolean(hero?.classList.contains('zero-gravity') && !document.body.classList.contains('design-classic'));
      const normalStyle = lunar || zeroGravity ? 'none' : document.body.classList.contains('design-classic') ? 'waves' : 'gravity';
      canvas._cosmos.set({ style: on ? 'none' : normalStyle });
      canvas.dataset.scene = on ? 'orbit3d' : lunar ? 'lunar-terminal' : zeroGravity ? 'zero-gravity' : normalStyle;
    }
    const sceneLabel = $('.wv-portal-label');
    if (sceneLabel) sceneLabel.innerHTML = `<span></span>${on ? 'Музыкальные миры' : 'Пространство потока'}<span></span>`;
    const sceneSub = $('.wv-portal-sub');
    if (sceneSub) sceneSub.textContent = on ? 'Планета — музыкальный мир · тяните для вращения · двойной клик — сброс' : 'Музыка формирует пространство вокруг вас';
    syncWaveTransport();
    const btn = $('#waveFocusBtn');
    if (btn) {
      btn.innerHTML = `${icon(on ? 'close' : 'fullscreen')}<span>${on ? 'Выйти' : 'Погрузиться'}</span>`;
      btn.title = on ? 'Выйти из полноэкранного погружения (Esc)' : 'Интерактивная орбита на весь экран (Esc — выход)';
      btn.setAttribute('aria-pressed', String(on));
    }
    if (on && hero && !hero._waveFocusMarker) {
      // На корневом уровне fixed-слой не наследует clipping и stacking контента.
      // На исходном месте остаётся маркер для точного восстановления после Esc.
      const marker = document.createComment('wave-focus-home');
      hero.parentNode.insertBefore(marker, hero);
      hero._waveFocusMarker = marker;
      document.body.appendChild(hero);
    }
    if (!on && hero?._waveFocusMarker) {
      const marker = hero._waveFocusMarker;
      if (marker.parentNode) marker.parentNode.insertBefore(hero, marker);
      else hero.remove();
      marker.remove();
      delete hero._waveFocusMarker;
    }
    if (on && hero) {
      $('#scroller').scrollTop = 0;
      // CSS-погружение не переводит WebView2 в отдельный fullscreen-контекст Windows:
      // указатель тачпада продолжает двигаться, а pointer capture остаётся в том же документе.
      import('./galaxy-only.js').then(({ mountOrbit }) => {
        if (token !== waveOrbitToken || !document.body.classList.contains('wave-focus') || !hero.isConnected) return;
        waveOrbitHandle = mountOrbit(hero);
        hero._orbit3d = waveOrbitHandle;
      }).catch((error) => {
        if (token !== waveOrbitToken || !hero.isConnected) return;
        console.warn('Orbit 3D is unavailable; restored the lightweight scene.', error);
        hero.dataset.orbitFallback = 'true';
        hero.querySelectorAll('.wv-3d-stage').forEach((el) => el.remove());
        waveOrbitHandle = null;
        if (play && portal) portal.prepend(play);
        if (canvas?._cosmos) {
          canvas._cosmos.set({ style: 'solar' });
          canvas.dataset.scene = 'solar';
        }
        if (sceneLabel) sceneLabel.innerHTML = '<span></span>Музыкальная вселенная<span></span>';
        if (sceneSub) sceneSub.textContent = 'Центр — старт / пауза · кольцо — путь трека';
        toast('3D-ускорение недоступно — включена лёгкая орбита', { ms: 3500 });
      });
    } else {
      if (hero && document.fullscreenElement === hero) document.exitFullscreen?.().catch(() => {});
      const seek = $('#waveRingSeek');
      if (seek) {
        const duration = Player.audio.duration;
        const enabled = Number.isFinite(duration) && duration > 0 && Boolean(Player.current);
        seek.classList.toggle('available', enabled);
        seek.tabIndex = enabled ? 0 : -1;
        seek.setAttribute('aria-disabled', String(!enabled));
      }
    }
  }
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && document.body.classList.contains('wave-focus')) setWaveFocus(false);
  });

  function navigate(view, p = {}, { replace = false } = {}) {
    if (!Views[view]) view = 'home';
    // Переход к странице всегда показывает её: полноэкранный плеер сворачивается
    if (window.NP && NP.isOpen) NP.close();
    const sc = $('#scroller');
    if (App.route && !replace) {
      App.route.scroll = sc.scrollTop;
      App.history.push(App.route);
      App.future = [];
    }
    App.route = { view, params: p, scroll: 0 };
    render();
  }
  App.navigate = navigate;
  App.saveWave = saveWave;
  App.rerender = () => render(true);

  function goBack() {
    if (npOpen()) return closeNowPlaying();
    if (!App.history.length) return;
    App.route.scroll = $('#scroller').scrollTop;
    App.future.push(App.route);
    App.route = App.history.pop();
    render(false, App.route.scroll);
  }
  function goForward() {
    if (npOpen()) return closeNowPlaying();
    if (!App.future.length) return;
    App.route.scroll = $('#scroller').scrollTop;
    App.history.push(App.route);
    App.route = App.future.pop();
    render(false, App.route.scroll);
  }

  const ROUTE_NAMES = {
    home: 'Главная', wave: 'Мой поток', guide: 'Руководство', games: 'Игры', resonance: 'Резонанс', pulse: 'Игры', popular: 'Популярное', search: 'Поиск',
    visualizer: 'Визуализатор', equalizer: 'Эквалайзер', liked: 'Любимые треки', albums: 'Альбомы', artists: 'Исполнители',
    playlists: 'Плейлисты', history: 'История', recap: 'Итоги года', settings: 'Настройки', artist: 'Исполнитель', release: 'Релиз', playlist: 'Плейлист',
  };
  let renderSeq = 0;
  async function render(keepScroll = false, restoreScroll = 0) {
    clearSelection();
    const seq = ++renderSeq;
    const sc = $('#scroller');
    const prevScroll = keepScroll ? sc.scrollTop : 0;
    const old = $('#view');
    const artistTransition = ArtistUI.leave(old, App.route);
    const leavingMenu = !!document.activeElement?.closest('.ctx');
    disposePage();
    const view = document.createElement('div');
    view.className = 'view' + (keepScroll || artistTransition?.src ? '' : ' enter');
    view.id = 'view';
    view.dataset.page = App.route.view;
    view.setAttribute('aria-busy', 'true');
    document.body.dataset.route = App.route.view;
    old.replaceWith(view);
    UI.resetPageLists();
    const { view: v, params: p } = App.route;
    if (v !== 'wave') setWaveFocus(false);
    updateNav();
    if (!keepScroll && sc.scrollTop) sc.scrollTop = 0;
    if (v !== 'release' && v !== 'artist' && v !== 'playlist') App.setPageTheme(null);
    $('#btnBack').disabled = !App.history.length;
    $('#btnFwd').disabled = !App.future.length;
    hideSuggest();
    $('#searchInput').value = v === 'search' ? p.q || '' : '';
    try {
      await Views[v](view, p);
    } catch (e) {
      if (seq !== renderSeq) return;
      console.error(e);
      if (e.code === 'UNAUTHORIZED') {
        return sessionExpired();
      }
      if (seq === renderSeq) view.innerHTML = `<div class="empty" role="alert">${icon('note')}<div>${esc(e.message)}</div><button class="btn" data-act="reload-view">Повторить</button></div>`;
    }
    if (seq !== renderSeq) return;
    view.setAttribute('aria-busy', 'false');
    // Keep the staggered child entrances (up to 775 ms) and retire the
    // navigation trigger so a later theme/motion change cannot replay it.
    if (view.classList.contains('enter')) setTimeout(() => view.classList.remove('enter'), 850);
    if (!view.querySelector('[role="alert"]')) {
      const title = view.querySelector('h1')?.textContent.replace(/\s+/g, ' ').trim() || ROUTE_NAMES[v] || v;
      announce(`Страница загружена: ${title}`);
    }
    if (leavingMenu && document.activeElement === document.body) {
      const heading = view.querySelector('h1') || view;
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
    UI.virtualize?.(view);
    if (restoreScroll || keepScroll) sc.scrollTop = restoreScroll || prevScroll;
    markPlayingRows();
    syncShelfMasks(view);
    UI.warmImages?.(view);
    ArtistUI.enter(view, artistTransition);
  }

  // Маска у края полки показывает, что справа есть ещё карточки.
  // Сначала измеряем всю группу. Запись классов одной полки меняет стиль соседних.
  function measureShelf(sh) {
    const x = sh.scrollLeft;
    return { sh, left: x > 4, right: sh.scrollWidth - sh.clientWidth - x > 4 };
  }
  function applyShelf({ sh, left, right }) {
    sh.classList.toggle('has-more', right);
    sh.classList.toggle('at-start', left);
    const arrows = sh.previousElementSibling?.querySelectorAll('[data-act="shelf-scroll"]');
    for (const button of arrows || []) {
      const disabled = button.dataset.dir === '-1' ? !left : !right;
      if (button.getAttribute('aria-disabled') !== String(disabled)) {
        button.setAttribute('aria-disabled', String(disabled));
        button.tabIndex = disabled ? -1 : 0;
      }
    }
  }
  const shelfSizes = new ResizeObserver(entries => {
    entries.filter(e => e.target.isConnected).map(e => measureShelf(e.target)).forEach(applyShelf);
  });
  function syncShelfMasks(root) {
    if (!root.isConnected) return;
    const shelves = [...root.querySelectorAll('.shelf')];
    for (const shelf of shelves) shelfSizes.observe(shelf);
    shelves.map(measureShelf).forEach(applyShelf);
  }
  App.syncShelfMasks = syncShelfMasks;
  // При навигации #view заменяется, а #scroller остаётся на месте.
  $('#scroller').addEventListener('scroll', event => {
    if (event.target.matches?.('.shelf')) applyShelf(measureShelf(event.target));
  }, { capture: true, passive: true });

  // В коллекции сохраняем столбец при движении по рядам. На полке ↑ и ↓
  // остаются у вертикальной прокрутки. Модификаторы зарезервированы плеером.
  $('#scroller').addEventListener('keydown', event => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.shiftKey || event.metaKey) return;
    if (!['Home', 'End', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    const card = event.target.closest('.card[tabindex], .nd .shelf .ax-card');
    if (!card || (event.target !== card && !event.target.matches('.play-orb, .ax-open, .ax-more'))) return;
    const parent = card.parentElement;
    const shelf = parent.matches('.shelf');
    if (!shelf && !parent.matches('.nd .grid, #view:is([data-page="artists"], [data-page="albums"], [data-page="playlists"]) > .grid')) return;
    const vertical = event.key === 'ArrowUp' || event.key === 'ArrowDown';
    if (vertical && shelf && !parent.closest('.nd-expanded')) return;
    const cards = parent.querySelectorAll(':scope > .card[tabindex]:not([hidden]), :scope > .ax-card:not([hidden])');
    const index = Array.prototype.indexOf.call(cards, card);
    if (index < 0) return;
    const columns = vertical ? getComputedStyle(parent).gridTemplateColumns.split(' ').length : 1;
    const next = { Home: 0, End: cards.length - 1, ArrowLeft: index - 1, ArrowRight: index + 1,
      ArrowUp: index - columns, ArrowDown: index + columns }[event.key];
    event.preventDefault();
    const target = cards[next];
    if (!target || target === card) return;
    const control = event.target.matches('.play-orb') ? '.play-orb' : event.target.matches('.ax-more') ? '.ax-more' : '.ax-open';
    const focus = target.querySelector(control) || target;
    focus.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'instant' });
  });

  function updateNav() {
    const v = App.route?.view;
    if (sidebar.dataset.compact !== String(Custom.s.compact)) applySections();
    $$('.sidebar .nav-item').forEach((b) => {
      b.classList.toggle('active', b.dataset.view === v);
      if (b.dataset.view === v) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    Recap.updateLauncher();
    revealActiveNav();
    moveIndicator();
    // список плейлистов не перерисовываем — только отмечаем открытый
    const pid = v === 'playlist' ? String(App.route.params.id) : null;
    $$('#sidePlaylists .sp-item').forEach((b) => {
      const current = b.dataset.id === pid;
      b.classList.toggle('active', current);
      if (current) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
  }

  // Имена остаются доступными, когда подписи скрыты в узкой панели.
  const sidebar = $('#sidebar');
  for (const item of sidebar.querySelectorAll('.nav-item[data-view]')) item.setAttribute('aria-label', item.title);
  const navHint = document.createElement('div');
  navHint.className = 'nova-nav-hint';
  navHint.hidden = true;
  navHint.setAttribute('aria-hidden', 'true');
  document.body.append(navHint);
  function showNavHint(event) {
    const item = event.target.closest('.nav-item[data-view]');
    if (!item || !Custom.s.compact || document.body.classList.contains('sb-anim')) return;
    if (event.type === 'focusin' && !item.matches(':focus-visible')) return;
    const r = item.getBoundingClientRect();
    navHint.textContent = item.getAttribute('aria-label') + (item.dataset.view === 'search' ? '   Ctrl K' : '');
    navHint.style.top = Math.round(r.top + r.height / 2) + 'px';
    navHint.style.left = Math.round(sidebar.getBoundingClientRect().right + 8) + 'px';
    navHint.hidden = false;
  }
  function hideNavHint() { navHint.hidden = true; }
  sidebar.addEventListener('pointerover', showNavHint);
  sidebar.addEventListener('focusin', showNavHint);
  for (const type of ['focusout', 'pointerout', 'click', 'keydown', 'scroll']) sidebar.addEventListener(type, hideNavHint, true);
  window.addEventListener('resize', hideNavHint);
  window.addEventListener('blur', hideNavHint);

  // ---------- Прогрев данных при наведении на пункт меню ----------
  // Первый заход на «Любимые треки» и «Популярное» упирается в сеть: несколько запросов с паузой между ними.
  // Наведение на пункт — верный признак, что пользователь туда пойдёт: начинаем загрузку заранее,
  // и страница открывается уже из кэша. Сбои прогрева молча игнорируем — он не влияет на работу.
  // Запрашиваем треки уже в порядке добавления. Для большой библиотеки и
  // неполного ответа остаётся проверенная постраничная загрузка по ID.
  App.likedTracks = async () => {
    if (App.demo) return null;
    const ids = (App.collection || await App.refreshCollection(true))?.tracks;
    if (!ids || ids.length > 1500) return null;
    let tracks;
    try {
      tracks = await App.readCollection('getLikedTracks');
    } catch (e) {
      if (e.code === 'GRAPHQL' || e.code === 'UNKNOWN_METHOD') return null;
      throw e;
    }
    if (!Array.isArray(tracks) || tracks.length < App.likes.track.size ||
        !tracks.every(t => t?.id != null && typeof t.title === 'string' && Array.isArray(t.artists) && Number.isFinite(t.duration))) return null;
    const received = new Set(tracks.map(t => String(t.id)));
    for (const id of App.likes.track) if (!received.has(String(id))) return null;
    return tracks;
  };
  const PREFETCH = {
    liked: () => App.likedTracks(),
    popular: () => api('popularTop'),
    history: () => api('listeningHistory', 100),
    albums: () => prefetchCards('releases', 'getReleasesShort'),
    artists: () => prefetchCards('artists', 'getArtistsShort'),
  };
  function prefetchCards(field, method) {
    const ids = App.collection?.[field];
    if (ids?.length && ids.length <= 100) return api(method, ids);
  }
  // Никакой гонки с загрузкой трека. За один шаг максимум один запрос.
  // При уходе с главной, экономии трафика или скрытом окне цепочка обрывается.
  function warmLibrary(generation) {
    const queue = ['liked', 'albums', 'artists'];
    const run = async () => {
      if (generation !== libraryGeneration || App.route?.view !== 'home' ||
          !canPrefetch('liked')) return;
      const view = queue.shift();
      if (view === 'liked' && !App.likes.track.size) return schedule();
      if (await prefetchView(view) === false) return;
      schedule();
    };
    function schedule() {
      if (!queue.length) return;
      setTimeout(() => {
        if (window.requestIdleCallback) requestIdleCallback(run);
        else run();
      }, queue.length === 3 ? 140 : 380);
    }
    schedule();
  }
  const prefetchedAt = new Map();
  const PREFETCH_TTL = { liked: 40000, history: 16000, popular: 240000, albums: 240000, artists: 240000 };
  let prefetchTimer = 0;
  function canPrefetch(view) {
    return App.route && App.route.view !== view && !document.hidden && navigator.onLine !== false
      && !navigator.connection?.saveData && !Player.waitingForNetwork && !Player._loadingStream && !App.profile?.offline
      && !document.body.matches('.perf-eco, .win-hidden, .np-open, .np-moving, .ns-open, .recap-film-open');
  }
  function prefetchView(view) {
    if (!canPrefetch(view) || Date.now() - (prefetchedAt.get(view) || 0) < PREFETCH_TTL[view]) return;
    const generation = libraryGeneration;
    prefetchedAt.set(view, Date.now());
    return Promise.resolve().then(() => PREFETCH[view]()).then(() => true, () => {
      if (generation === libraryGeneration) prefetchedAt.delete(view);
      return false;
    });
  }
  function onNavHover(event) {
    const item = event.target instanceof Element && event.target.closest('.nav-item[data-view]');
    if (!item || item.contains(event.relatedTarget)) return;
    clearTimeout(prefetchTimer);
    const view = item.dataset.view;
    if (event.type === 'pointerover' && PREFETCH[view] && canPrefetch(view)) {
      prefetchTimer = setTimeout(() => prefetchView(view), 130);
    }
  }
  sidebar.addEventListener('pointerover', onNavHover, { passive: true });
  sidebar.addEventListener('pointerout', onNavHover, { passive: true });

  // Показываем активный пункт, если он оказался за краем прокручиваемой области.
  function revealActiveNav() {
    const sc = $('#sidebarScroll');
    const active = $(`.sidebar .nav-item[data-view="${App.route?.view}"]`);
    if (!sc || !active || !sc.contains(active) || active.closest('[inert]')) return;
    const sr = sc.getBoundingClientRect();
    const ar = active.getBoundingClientRect();
    if (ar.top < sr.top) sc.scrollTop -= sr.top - ar.top + 8;
    else if (ar.bottom > sr.bottom) sc.scrollTop += ar.bottom - sr.bottom + 8;
  }
  function moveIndicator() {
    const v = App.route?.view;
    const active = $(`.sidebar .nav-item[data-view="${v}"]`);
    const ind = $('#navIndicator');
    const section = active?.closest('[data-sec-body]')?.dataset.secBody;
    const hiddenSec = section && $('#sidebar').classList.contains(`sec-${section}-off`) && !document.body.classList.contains('compact-sidebar');
    if (active && section && !hiddenSec && active.getClientRects().length) {
      const sb = $('#sidebarScroll').getBoundingClientRect();
      const r = active.getBoundingClientRect();
      const y = r.top - sb.top + $('#sidebarScroll').scrollTop + (r.height - 20) / 2;
      const transform = 'translateY(' + y + 'px)';
      if (ind.dataset.page !== v && ind.style.opacity === '1' && !Custom.s.reduceMotion && !document.body.classList.contains('perf-eco') && !reducedMotion.matches) {
        ind.getAnimations().forEach(a => a.cancel());
        ind.animate([{ transform: ind.style.transform }, { transform }], { duration: 200, easing: 'cubic-bezier(.2,.75,.3,1)' });
      }
      if (ind.dataset.page !== v) ind.dataset.page = v;
      if (ind.style.transform !== transform) ind.style.transform = transform;
      if (ind.style.opacity !== '1') ind.style.opacity = '1';
    } else if (ind.style.opacity !== '0') ind.style.opacity = '0';
  }
  window.addEventListener('resize', debounce(updateNav, 100));
  let navScrollRaf = 0;
  $('#sidebarScroll')?.addEventListener('scroll', () => {
    if (navScrollRaf) return;
    navScrollRaf = requestAnimationFrame(() => {
      navScrollRaf = 0;
      moveIndicator();
    });
  }, { passive: true });

  // ---------- Сворачиваемые разделы боковой панели ----------
  const SEC_KEY = 'zg.sections';
  const secState = () => {
    try {
      return JSON.parse(localStorage.getItem(SEC_KEY) || '{}');
    } catch {
      return {};
    }
  };
  function applySections() {
    const s = secState();
    hideNavHint();
    sidebar.dataset.compact = String(Custom.s.compact);
    const toggle = $('#sbToggle');
    toggle.title = Custom.s.compact ? 'Развернуть панель' : 'Свернуть панель';
    toggle.setAttribute('aria-label', toggle.title);
    toggle.setAttribute('aria-expanded', String(!Custom.s.compact));
    for (const item of sidebar.querySelectorAll('.nav-item[data-view]')) item.title = Custom.s.compact ? '' : item.getAttribute('aria-label');
    for (const sec of ['main', 'lib', 'tools', 'pl']) $('#sidebar').classList.toggle(`sec-${sec}-off`, Boolean(s[sec]));
    $$('.sec-toggle').forEach((b) => {
      const collapsed = Boolean(s[b.dataset.sec]);
      b.title = collapsed ? 'Развернуть' : 'Свернуть';
      const section = document.getElementById(b.getAttribute('aria-controls'))?.closest('[data-sec-body]');
      if (section?.matches('[data-sec-body]')) section.inert = collapsed && !Custom.s.compact;
      b.setAttribute('aria-expanded', String(!collapsed));
    });
  }
  function toggleSection(sec) {
    const s = secState();
    s[sec] = !s[sec];
    localStorage.setItem(SEC_KEY, JSON.stringify(s));
    applySections();
    followIndicator();
  }
  /** Индикатор активного пункта следует за анимацией (сворачивание разделов, смена ширины панели). */
  let indicatorFrame = 0;
  function followIndicator(ms = 520) {
    cancelAnimationFrame(indicatorFrame);
    indicatorFrame = 0;
    const t0 = performance.now();
    const ind = $('#navIndicator');
    ind.style.transition = 'opacity 0.3s ease';
    const follow = () => {
      moveIndicator();
      if (!document.hidden && performance.now() - t0 < ms) indicatorFrame = requestAnimationFrame(follow);
      else { indicatorFrame = 0; ind.style.transition = ''; }
    };
    follow();
  }
  /**
   * Сворачивание боковой панели без перекладки всей страницы на каждом кадре:
   * панель на время анимации «всплывает» поверх контента и меняет только свою ширину,
   * а основная область перестраивается один раз — под панелью, где этого не видно.
   */
  let sbBusy = false;
  function toggleCompact() {
    if (sbBusy) return;
    const toCompact = !Custom.s.compact;
    const sb = $('#sidebar');
    const body = document.body;
    const done = () => {
      applySections();
      revealActiveNav();
      moveIndicator();
    };
    if (Custom.s.reduceMotion || document.body.classList.contains('perf-eco') || reducedMotion.matches) {
      Custom.set({ compact: toCompact });
      return done();
    }
    sbBusy = true;
    const main = $('#main');
    const r = sb.getBoundingClientRect();
    const mainLeft0 = main.getBoundingClientRect().left;
    const cs = getComputedStyle($('#app'));
    const target = parseFloat(cs.getPropertyValue(toCompact ? '--sb-compact' : '--sb-full')) || (toCompact ? 78 : 258);
    const ease = getComputedStyle(document.documentElement).getPropertyValue('--ease').trim() || 'cubic-bezier(0.22, 1, 0.36, 1)';
    const DUR = 380;
    // 1) панель «всплывает» поверх и держит прежнюю ширину
    Object.assign(sb.style, { left: r.left + 'px', top: r.top + 'px', height: r.height + 'px', width: r.width + 'px', transition: 'none' });
    body.classList.add('sb-anim');
    // 2) сетка сразу переходит в новое состояние — основная область перестраивается один раз
    Custom.set({ compact: toCompact });
    const dx = mainLeft0 - main.getBoundingClientRect().left;
    sb.getBoundingClientRect();
    sb.style.transition = `width ${DUR}ms ${ease}`;
    // 3) основная область визуально стоит на прежнем месте и едет вместе с краем панели (только transform)
    main.style.transform = `translateX(${dx}px)`;
    requestAnimationFrame(() => {
      sb.style.width = target + 'px';
      main.style.transition = `transform ${DUR}ms ${ease}`;
      main.style.transform = 'translateX(0)';
    });
    followIndicator(DUR + 40);
    setTimeout(() => {
      body.classList.remove('sb-anim');
      for (const p of ['left', 'top', 'height', 'width', 'transition']) sb.style.removeProperty(p);
      main.style.removeProperty('transform');
      main.style.removeProperty('transition');
      sbBusy = false;
      done();
    }, DUR + 30);
  }

  // ---------- Тема страницы и фона ----------
  App.heroColor = (item) => {
    const t = themeFromPalette(palette(item));
    return t ? t.c1 : 'var(--c1)';
  };
  App.setPageTheme = () => {}; // фон определяется текущим треком

  let bgSrc = '';
  function setBackground(t) {
    // для размытого фона хватает крошечной картинки: растянутая, она уже мягкая, а размытие дешевле
    const src = cover(t, 96) || (t ? NovaStudio.sleeve(t) : '');
    if (!src && bgSrc) {
      bgSrc='';
      for(const node of $$('#npBg,#vizBg'))node.style.backgroundImage='';
    }
    if (src && src !== bgSrc) {
      bgSrc = src;
      const pre = new Image();
      pre.onload = () => {
        if (bgSrc !== src) return;
        $('#npBg').style.backgroundImage = `url("${src}")`;
        const vb = $('#vizBg');
        if (vb) vb.style.backgroundImage = `url("${src}")`;
      };
      pre.onerror = () => {
        if (bgSrc !== src) return;
        pre.onerror = null;
        const fallback = NovaStudio.sleeve(t);
        for (const node of $$('#npBg,#vizBg')) node.style.backgroundImage = `url("${fallback}")`;
      };
      pre.src = src;
    }
    Custom.setTrackTheme(themeFromPalette(palette(t)));
  }

  // ======================================================================
  // Воспроизведение сущностей
  // ======================================================================
  // Пока загружается карточка, слушатель может выбрать другую или нажать паузу.
  let entityRequest = 0;
  function beginEntityRequest() {
    Player._cancelSource();
    const request = ++entityRequest, source = Player._sourceSeq, action = Player._advanceSeq;
    return () => request === entityRequest && source === Player._sourceSeq && action === Player._advanceSeq;
  }
  async function playEntity(kind, id) {
    if (kind === 'wave') return startEditorialWave(id);
    if (kind === 'liked') return navigate('liked');
    const current = beginEntityRequest();
    try {
      if (kind === 'release') {
        const r = await api('getRelease', id);
        if (!current()) return;
        const tracks = (r?.tracks || []).filter(t => t?.id != null).map((t) => ({ ...t, release: t.release || { id: r.id, title: r.title, image: r.image } }));
        if (!tracks.length) return toast('В релизе нет доступных треков');
        Player.playList(tracks, 0, { kind: 'list', title: r.title, collectionKey: 'release:' + id });
      } else if (kind === 'playlist') {
        const p = await api('getPlaylist', id);
        if (!current()) return;
        if (!p?.tracks?.length) return toast('Плейлист пуст');
        Player.playList(p.tracks, 0, { kind: 'list', title: p.title, collectionKey: 'playlist:' + id });
      } else if (kind === 'artist') {
        const [a, tracks] = await Promise.all([api('getArtistsShort', [id]).then((r) => r[0]).catch(() => null), api('getArtistTracks', id, 100)]);
        if (!current()) return;
        if (!tracks?.length) return toast('У исполнителя нет треков');
        Player.playList(tracks, 0, { kind: 'list', title: a?.title || tracks[0].artists?.[0]?.title || 'Исполнитель' });
      }
    } catch (e) {
      if (current()) toast('Не удалось запустить: ' + e.message, { error: true });
    }
  }

  // Дрейф фоновых пятен выполняется композитором, без пересчёта CSS-стилей каждую кадровую метку.
  // WAAPI сохраняет те же ключевые кадры и длительности; при отказе API остаётся исходный CSS-вариант.
  let ambientAnimations = [];
  let ambientReady = false;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  function syncAmbientMotion() {
    const classes = document.body.classList;
    const stopped = reducedMotion.matches || document.hidden || ['reduce-motion', 'perf-eco', 'design-classic', 'no-blobs', 'win-hidden', 'np-open', 'np-moving', 'ns-open', 'recap-film-open'].some((name) => classes.contains(name));
    for (const animation of ambientAnimations) {
      if (stopped && animation.playState === 'running') animation.pause();
      else if (!stopped && animation.playState === 'paused') animation.play();
    }
  }
  function initAmbientMotion() {
    if (ambientReady) return syncAmbientMotion();
    const blobs = [...document.querySelectorAll('.blob')];
    if (!blobs.length || typeof blobs[0].animate !== 'function') return;
    const specs = [];
    for (const element of blobs) {
      const cssAnimation = element.getAnimations().find((animation) => /^drift[123]$/.test(animation.animationName || ''));
      if (!cssAnimation?.effect) return;
      specs.push({ element, frames: cssAnimation.effect.getKeyframes(), timing: cssAnimation.effect.getTiming(), currentTime: cssAnimation.currentTime || 0 });
    }
    ambientReady = true;
    document.body.classList.add('waapi-blobs');
    ambientAnimations = specs.map(({ element, frames, timing, currentTime }) => {
      const animation = element.animate(frames, timing);
      animation.currentTime = currentTime;
      return animation;
    });
    const observer = new MutationObserver(syncAmbientMotion);
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    document.addEventListener('visibilitychange', syncAmbientMotion);
    reducedMotion.addEventListener('change', syncAmbientMotion);
    syncAmbientMotion();
  }

  // Вкладка ушла в фон: паузим CSS-анимации пятен и звёзд (страховка на случай, если WAAPI не подхватился)
  function syncWallVideo() {
    const video = $('#bgVideo');
    if (!video?.getAttribute('src')) return;
    const covered = document.hidden || document.body.matches('.win-hidden,.np-open,.ns-open,.recap-film-open');
    if (covered && !video.paused) video.pause();
    else if (!covered && video.paused) video.play().catch(() => {});
  }
  new MutationObserver(syncWallVideo).observe(document.body, {attributes:true, attributeFilter:['class']});
  document.addEventListener('visibilitychange', () => document.body.classList.toggle('doc-hidden', document.hidden));

  function setPerformanceMode(mode, persist = true) {
    if (mode === 'high') mode = 'full';
    if (mode === 'balanced') mode = 'auto';
    if (!['auto', 'full', 'eco'].includes(mode)) mode = 'auto';
    App.settings.performanceMode = mode;
    document.body.classList.remove('perf-balanced');
    document.body.classList.toggle('perf-full', mode === 'full');
    document.body.classList.toggle('perf-eco', mode === 'eco');
    if (persist) window.zvuk.settings.set({ performanceMode: mode });
    initAmbientMotion();
    window.dispatchEvent(new CustomEvent('zg:performance', { detail: { mode } }));
  }
  App.setPerformanceMode = setPerformanceMode;

  function startMyWave() {
    const provider = App.flowProvider();
    const opts = provider === 'zvuk' ? UI.waveOptions() : {};
    return Player.startEndless(MyFlow.buildSource(opts, Player.current, provider));
  }
  function toggleMyWave() {
    if (Player._waitingSource && MyFlow.state?.starting && App.isMyWave(MyFlow.state.starting)) return;
    if (!App.isMyWave() || !Player.current) return startMyWave();
    // Если запрос другого потока ещё идёт, он не должен заменить выбранную очередь.
    Player._cancelSource();
    Player.toggle();
  }

  async function startEditorialWave(id) {
    const current = beginEntityRequest();
    let title = 'Волна';
    try {
      title = (await api('getWaves', [String(id)]))[0]?.title || title;
    } catch {}
    if (!current()) return;
    const fetchMore = async () => {
      const parts = await Promise.allSettled([window.zvuk.call('waveContent', id), window.zvuk.call('waveContent', id)]);
      return parts.flatMap((p) => (p.status === 'fulfilled' ? p.value : []));
    };
    const source = { kind: 'ewave', title, params: { id }, fetchMore };
    if (await Player.startEndless(source) && Player.source === source)
      toast(`Включена волна «${title}»`, { iconName: 'wave', ms: 2000 });
  }
  async function startRadio(type, id, title) {
    if (type==='TRACK' && Originals.synthetic(id))return toast('Радио доступно для треков Звука.');
    let cursor = 0;
    const source = {
      kind: 'radio',
      title: `Радио: ${title}`,
      params: { type, id, title },
      fetchMore: async () => {
        const r = await window.zvuk.call('radio', type, id, cursor);
        cursor = r.cursor || cursor + r.tracks.length;
        return r.tracks;
      },
    };
    if (await Player.startEndless(source) && Player.source === source)
      toast(`Радио «${title}»`, { iconName: 'radio', ms: 2000 });
  }

  async function restoreQueue() {
    const store = Player.store;
    const seq = Player._sourceSeq;
    const d = await store.restore();
    if (!d || store !== Player.store || seq !== Player._sourceSeq || Player.current) return;
    const s = d.source || {};
    let source = { kind: 'list', title: s.title || '', collectionKey:s.collectionKey || null, originKey:s.originKey || null, trackPageKey: s.trackPageKey || null };
    if (s.kind === 'wave') {
      const provider = (s.params?.provider || s.provider) === 'zvuk' ? 'zvuk' : 'nova';
      // Settings may have changed after the last queue snapshot, even offline.
      const filters = App.settings.wave ? UI.waveOptions() : s.params?.opts || {};
      source = MyFlow.buildSource(provider === 'zvuk' ? filters : {}, null, provider);
    } else if (s.kind === 'radio' && s.params) {
      let cursor = 0;
      source = { kind: 'radio', title: s.title, params: s.params, fetchMore: async () => { const r = await window.zvuk.call('radio', s.params.type, s.params.id, cursor); cursor = r.cursor || cursor + r.tracks.length; return r.tracks; } };
    } else if (s.kind === 'ewave' && s.params) {
      source = { kind: 'ewave', title: s.title, params: s.params, fetchMore: () => window.zvuk.call('waveContent', s.params.id) };
    }
    if (typeof d.shuffle === 'boolean') Player.shuffle = d.shuffle;
    if (source.trackPageKey) source.restoreFilters = true;
    Player.cue(d.queue, d.index, d.pos, source, d.original, d.priority);
    Player.emit('modes');
  }

  // ======================================================================
  // Привязка плеера к интерфейсу
  // ======================================================================
  let seekUI, npSeekUI, volUI, npVolUI;
  let smoothSeekRaf = 0, smoothSeekTimer = 0;
  function seekFrameSoon() {
    smoothSeekTimer = 0;
    if (!smoothSeekRaf) smoothSeekRaf = requestAnimationFrame(smoothSeekFrame);
  }
  function smoothSeekFrame() {
    smoothSeekRaf = 0;
    if (!Player.playing || !Player.current || document.hidden || document.body.classList.contains('win-hidden')) return;
    const duration = Player.audio.duration || Player.current.duration || 0;
    if (duration > 0) {
      const value = Math.max(0, Math.min(1, Player.audio.currentTime / duration));
      if (npOpen()) {
        if (!npSeekUI.dragging) npSeekUI.set(value);
        if(NP.lyricsOn && App.panel!=='lyrics')syncLyrics(Player.audio.currentTime);
      } else if (!seekUI.dragging) seekUI.set(value);
      if(App.panel==='lyrics')syncLyrics(Player.audio.currentTime);
      Verse.paint(Player.audio.currentTime);
    }
    // У обычной песни отметка проходит 2–8 пикселей в секунду. Полоса
    // квантуется по пикселям, поэтому не будим страницу на каждом обновлении
    // экрана. Подсветка строки и короткие записи используют все кадры.
    const full = npOpen();
    const pixels = (full ? npSeekUI : seekUI).pixelWidth || 1000;
    const interval = duration * 1000 / pixels / (Player.audio.playbackRate || 1);
    if (!(full && NP.lyricsOn) && App.panel!=='lyrics' && !Verse.watching && interval >= 64) {
      smoothSeekTimer = setTimeout(seekFrameSoon, Math.min(80, interval / 3));
    } else seekFrameSoon();
  }
  function scheduleSmoothSeek() {
    clearTimeout(smoothSeekTimer);
    smoothSeekTimer = 0;
    if (Player.playing && !document.hidden && !Player.background) {
      if (!smoothSeekRaf) smoothSeekRaf = requestAnimationFrame(smoothSeekFrame);
    } else if (smoothSeekRaf) {
      cancelAnimationFrame(smoothSeekRaf);
      smoothSeekRaf = 0;
    }
  }
  // История может содержать несколько прослушиваний одной и той же песни.
  function matchesCurrentRow(row, id) {
    if (row.dataset.track !== id) return false;
    const time = row.dataset.playedAt;
    return !time || !Player.current?.playedAt || time === String(Player.current.playedAt);
  }
  let lastRowTrack, lastRowPlaying;
  function syncTrackPlayIcons(stateOnly = false) {
    const playing = Player.canPause;
    // Изменение длительности и перемотка не меняют кнопки. Новые строки
    // получают своё состояние при создании или переиспользовании в списке.
    if (stateOnly && lastRowTrack === Player.current && lastRowPlaying === playing) return;
    lastRowTrack = Player.current;
    lastRowPlaying = playing;
    const currentId = Player.current ? String(Player.current.id) : '';
    const active = currentId ? `, .tr[data-track="${CSS.escape(currentId)}"]` : '';
    document.querySelectorAll('.tr.playing' + active).forEach((row) => {
      const current = matchesCurrentRow(row, currentId);
      if (row.classList.contains('playing') !== current) row.classList.toggle('playing', current);
      const icon = row.querySelector('[data-play-icon]');
      if (!icon) return;
      /* Иконку переписываем только при смене состояния: раньше каждое событие плеера трогало все строки. */
      const want = current && playing ? 'pause' : 'play';
      if (icon.dataset.iconState !== want) {
        icon.dataset.iconState = want;
        icon.innerHTML = want === 'pause' ? ICONS.pause : ICONS.play;
      }
    });
  }
  function bindPlayer() {
    Player.on('state', () => syncTrackPlayIcons(true));
    // Телефон: мини-плеер внизу — по нажатию на него (кроме кнопок) открывается полноэкранный плеер
    $('#player').addEventListener('click', (e) => {
      if (window.ZG_MOBILE && !e.target.closest('button, .slider, a, .lnk')) openNowPlaying();
    });
    seekUI = slider($('#seek'), {
      onInput: (v) => {
        const d = Player.audio.duration || Player.current?.duration || 0;
        $('#plCur').textContent = fmtTime(v * d);
        seekUI.setForce(v);
      },
      onCommit: (v) => Player.seek(v * (Player.audio.duration || 0)),
    });
    npSeekUI = slider($('#npSeek'), {
      onInput: (v) => {
        const d = Player.audio.duration || Player.current?.duration || 0;
        $('#npCur').textContent = fmtTime(v * d);
        npSeekUI.setForce(v);
      },
      onCommit: (v) => Player.seek(v * (Player.audio.duration || 0)),
    });
    Player.on('state', scheduleSmoothSeek);
    Player.on('track', scheduleSmoothSeek);
    const refreshPlayerTime = () => {
      if (!Player.background && Player.current) Player._time();
      scheduleSmoothSeek();
    };
    document.addEventListener('visibilitychange', refreshPlayerTime);
    scheduleSmoothSeek();
    // Громкость: полоска в панели плеера и такая же в полноэкранном плеере
    const volSlider = (el, signal) => {
      const ui = slider(el, {
        signal,
        onInput: (v) => {
          Player.volume = v;
          Player.muted = false;
          Player._applyVolume();
          ui.setForce(v); // во время перетаскивания set() пропускается — двигаем полоску сами
        },
        onCommit: (v) => Player.setVolume(v),
      });
      el.addEventListener('wheel', (e) => {
        e.preventDefault();
        Player.setVolume(Player.volume + (e.deltaY < 0 ? 0.05 : -0.05));
      });
      return ui;
    };
    volUI = volSlider($('#vol'));
    npVolUI = volSlider($('#npVol'));
    Views._bindWaveVolume = (signal) => {
      const el = $('#waveVol');
      if (!el) return;
      if (!el._volUI) el._volUI = volSlider(el, signal);
      el._volUI.setForce(Player.muted ? 0 : Player.volume);
    };
    Views._bindWaveSeek = (signal) => {
      const el = $('#waveSeek');
      if (!el) return;
      if (!el._seekUI) {
        const ui = slider(el, {
          signal,
          onInput: (v) => {
            const d = Player.audio.duration || Player.current?.duration || 0;
            $('#waveSeekCur').textContent = fmtTime(v * d);
            ui.setForce(v);
          },
          onCommit: (v) => Player.seek(v * (Player.audio.duration || Player.current?.duration || 0)),
        });
        el._seekUI = ui;
      }
      const d = Player.audio.duration || Player.current?.duration || 0;
      el._seekUI.setForce(d ? (Player.audio.currentTime || 0) / d : 0);
      $('#waveSeekCur').textContent = fmtTime(Player.audio.currentTime || 0);
      $('#waveSeekDur').textContent = fmtTime(d);
    };

    Player.on('track', (t) => {
      $('#plTitle').innerHTML = t.release ? `<span class="lnk" role="link" tabindex="0" data-act="nav" data-view="release" data-id="${esc(t.release.id)}" aria-label="Открыть релиз: ${esc(t.release.title)}">${esc(t.title)}</span>` : esc(t.title);
      $('#plArtist').innerHTML = artistsLinks(t.artists);
      $('#plTitle').title = t.title || '';
      $('#plTitle').tabIndex = t.release ? -1 : 0;
      $('#plArtist').title = $('#plArtist').textContent;
      // Changing src in place leaves the previous bitmap visible until the next decode.
      // Share the small cached artwork with the background and track list.
      const art = new Image();
      art.id='plCover';
      art.alt='';
      art.draggable=false;
      art.fetchPriority='high';
      art.onerror=()=>{art.onerror=null;art.src=NovaStudio.sleeve(t);};
      art.src=cover(t,devicePixelRatio>1.8?200:96)||NovaStudio.sleeve(t);
      $('#plCover').replaceWith(art);
      $('#npTitle').textContent = t.title;
      $('#npTitle').title = t.title || '';
      $('#npArtist').innerHTML = artistsLinks(t.artists);
      $('#npArtist').title = artistsText(t.artists);
      const meta = $('.np-meta');
      meta.classList.remove('swap');
      if (NP.isOpen && !document.body.classList.contains('np-moving')) {
        void meta.offsetWidth;
        meta.classList.add('swap');
      }
      setBackground(t);
      refreshLikeButtons();
      markPlayingRows();
      Verse.stop('track');
      App.lyrics = { trackId: null, data: null, loading: false };
      translationSerial++;
      App.translation.trackId = null;
      App.translation.sourceKey = null;
      App.translation.data = null;
      App.translation.loading = false;
      App.translation.error = null;
      if (App.panel === 'lyrics' || lyricsInNp()) loadLyrics();
      if (App.panel === 'queue') renderQueue();
      if (App.route?.view === 'wave') Views._waveNow();
      if (npOpen()) NP.render();
      Views._vizTrack && Views._vizTrack(t);
      syncWaveTransport();
      NP.trackChanged(t);
      Clip.trackChanged();
      ClipOffer.trackChanged(t);
    });
    Player.on('stream', updateQualityBadge);
    Player.on('state', ({ playing }) => {
      const state = Player.canPause ? 'pause' : 'play';
      const label = Player.toggleLabel;
      for (const id of ['plPlay', 'npPlay', 'vizPlay']) {
        const button = document.getElementById(id);
        if (!button) continue;
        const icon = button.querySelector('.i');
        if (icon && icon.dataset.transport !== state) {
          icon.dataset.transport = state;
          icon.innerHTML = ICONS[state];
        }
        if (button.getAttribute('aria-label') !== label) button.setAttribute('aria-label', label);
        const title = id === 'plPlay' ? label + ' (Пробел)' : label;
        if (button.title !== title) button.title = title;
      }
      $('#plEq').style.display = playing ? 'flex' : 'none';
      syncWaveTransport();
    });
    // Время приходит несколько раз в секунду: в DOM пишем только то, что реально изменилось,
    // и не ищем элементы заново на каждый тик. Раньше длительность переписывалась каждый раз.
    const timeEls = {};
    const timeEl = (key, sel) => {
      const el = timeEls[key];
      if (el && el.isConnected) return el;
      return (timeEls[key] = $(sel));
    };
    const setTimeText = (el, value) => { if (el && el.textContent !== value) el.textContent = value; };
    Player.on('time', ({ cur, dur, buf }) => {
      if (Player.background) return;
      const v = dur ? cur / dur : 0;
      seekUI.set(v, buf);
      const curText = fmtTime(cur);
      const durText = fmtTime(dur);
      setTimeText(timeEl('plCur', '#plCur'), curText);
      setTimeText(timeEl('plDur', '#plDur'), durText);
      const waveSeek = timeEl('waveSeek', '#waveSeek');
      if (waveSeek?._seekUI) {
        waveSeek._seekUI.set(v, buf);
        setTimeText(timeEl('waveCur', '#waveSeekCur'), curText);
        setTimeText(timeEl('waveDur', '#waveSeekDur'), durText);
      }
      if (npOpen()) {
        npSeekUI.set(v, buf);
        setTimeText(timeEl('npCur', '#npCur'), curText);
        setTimeText(timeEl('npDur', '#npDur'), durText);
      }
      if (App.panel) SidePanels.time(cur, dur);
      syncLyrics(cur);
      Verse.paint(cur);
    });
    Player.on('queue', debounce(() => {
      if (App.panel === 'queue') renderQueue();
      if (App.route?.view === 'wave') Views._waveNow();
      if (npOpen()) NP.render();
    }, 60));
    Player.on('modes', renderModes);
    Player.on('volume', ({ volume, muted }) => {
      const v = muted ? 0 : volume;
      volUI.setForce(v);
      npVolUI.setForce(v);
      const key = muted || !volume ? 'vol0' : volume < .5 ? 'vol1' : 'vol2';
      const text = Math.round(v * 100) + '%';
      for (const id of ['plVolBtn','npVolBtn','waveVolBtn']) {
        const button = document.getElementById(id);
        if (!button) continue;
        if (button.dataset.volumeIcon !== key) {
          button.dataset.volumeIcon = key;
          button.querySelector('.i').innerHTML = ICONS[key];
        }
        if (button.getAttribute('aria-pressed') !== String(muted)) button.setAttribute('aria-pressed',String(muted));
      }
      setTimeText($('#npVolVal'), text);
      setTimeText($('#waveVolVal'), text);
      $('#waveVol')?._volUI?.setForce(v);
    });
    Player.on('empty', () => startMyWave());
    Player.on('loading', (on) => document.body.classList.toggle('loading', on));
    // Кнопки на миниатюре (Windows), в уведомлении, на экране блокировки и гарнитуре (Android)
    window.zvuk.player.onCommand((cmd) => {
      cmd = String(cmd || '');
      if (cmd === 'toggle') Player.toggle();
      else if (cmd === 'next') Player.next();
      else if (cmd === 'prev') Player.prev();
      else if (cmd === 'play') Player.play();
      else if (cmd === 'pause' || cmd === 'stop') Player.pause();
      else if (cmd.startsWith('seek:')) Player.seek(parseFloat(cmd.slice(5)) || 0);
    });
    // Свёрнутое окно ничего не рисует: визуализатор, клип, видео-обои и анимации встают, музыка играет
    let winRestoreTimer = 0;
    window.zvuk.onHidden((hidden) => {
      clearTimeout(winRestoreTimer);
      if (!hidden) document.body.classList.add('win-restoring');
      else document.body.classList.remove('win-restoring');
      document.body.classList.toggle('win-hidden', hidden);
      if (hidden) window.ZgResize.finish();
      document.dispatchEvent(new CustomEvent('zg:window-visibility', { detail: { hidden } }));
      if (!hidden) UI.resumeImages();
      Viz.setHidden(hidden);
      waveOrbitHandle?.setHidden(hidden);
      Clip.hidden = hidden;
      syncWallVideo();
      refreshPlayerTime();
      if (!hidden) winRestoreTimer = setTimeout(() => document.body.classList.remove('win-restoring'), 180);
    });
    renderModes();
    Player._applyVolume();
  }

  // ---------- Значок качества (кликабельный) ----------
  const Q_LABEL = { flac: 'FLAC', high: '320', mid: '128' };
  const Q_NAME = { flac: 'FLAC — без потерь', high: 'MP3 320 кбит/с', mid: 'MP3 128 кбит/с' };
  function updateQualityBadge() {
    const b = $('#plQuality');
    const s = Player.stream;
    b.classList.toggle('preview', Boolean(s && s.preview));
    if (s?.original && s.original!=='zvuk') {
      b.textContent = s.ownUrl ? 'ФАЙЛ' : 'ОРИГ.';
      b.title = s.label + ' · Выбрать версию';
    } else if (s && s.preview) {
      b.textContent = 'ПРЕВЬЮ';
      b.title = 'Доступен только фрагмент трека · нажмите, чтобы выбрать качество';
    } else {
      const q = s ? s.quality : Player.quality;
      b.textContent = Q_LABEL[q] || 'FLAC';
      b.title = `${Q_NAME[q]}${s && s.quality !== Player.quality ? ` (выбрано: ${Q_NAME[Player.quality]}, ${s.isReserve ? 'резервный поток' : 'у трека нет'})` : ''} · нажмите, чтобы сменить`;
    }
    b.setAttribute('aria-label', (s?.original && s.original!=='zvuk' ? 'Выбрать версию' : 'Качество звука') + ' · ' + b.textContent);
    window.LiquidPlayer?.syncQuality?.();
  }
  function setQuality(q) {
    if (q === Player.quality) return;
    Player.setQuality(q);
    App.settings.quality = q;
    window.dispatchEvent(new Event('zg:quality'));
    window.zvuk.settings.set({ quality: q });
    $$('[data-act="quality"]').forEach((b) => b.classList.toggle('on', b.dataset.q === q));
    updateQualityBadge();
    toast('Качество · ' + Q_NAME[q], { key:'quality', iconName: 'check', ms: 1500 });
  }
  function qualityMenu(el) {
    if(Player.stream?.original && Player.stream.original!=='zvuk')return Originals.versions(Player.current);
    const r = el.getBoundingClientRect();
    const t = Player.current;
    const items = ['flac', 'high', 'mid'].map((q) => ({
      label: Q_NAME[q],
      icon: q === 'flac' ? 'flac' : 'note',
      onClick: () => setQuality(q),
    }));
    openMenu(r.left - 120, r.top - 8 - 44 * 3 - 70, [
      { header: `<div class="t"><div>Качество звука</div><div class="s">${!t ? 'Для следующих треков' :
        Player.stream?.preview ? 'Доступен фрагмент' : t.hasFlac === false ? 'Нет FLAC · до 320 кбит/с' :
        t.hasFlac ? 'У трека есть FLAC' : Q_NAME[Player.stream?.quality] ? 'Сейчас · ' + Q_NAME[Player.stream.quality] : 'Зависит от записи'}</div></div>` },
      ...items,
    ], { trigger:el, avoid:el });
    // отметить выбранное
    $$('.ctx .mi').forEach((m, i) => {
      if (['flac', 'high', 'mid'][i] === Player.quality) m.insertAdjacentHTML('beforeend', icon('check', 'chk'));
    });
  }

  function renderModes() {
    for (const id of ['#plShuffle', '#npShuffle']) $(id).classList.toggle('on', Player.shuffle);
    for (const id of ['#plRepeat', '#npRepeat']) {
      $(id).classList.toggle('on', Player.repeat !== 'off');
      $(id).querySelector('.i').innerHTML = ICONS[Player.repeat === 'one' ? 'repeatOne' : 'repeat'];
      $(id).title = Player.repeat === 'off' ? 'Повтор выключен' : Player.repeat === 'all' ? 'Повтор очереди' : 'Повтор трека';
    }
  }

  function markPlayingRows() {
    syncTrackPlayIcons();
    for (const r of $$('.qi')) {
      const on = +r.dataset.qi === Player.index;
      if (on !== r.classList.contains('cur')) r.classList.toggle('cur', on);
    }
  }

  // Одна подсказка для всех длинных названий. Проверяем обрезку только
  // при наведении или фокусе, без измерения каждой строки при прокрутке.
  (function nameHints() {
    const groups = [
      ['.tr .tn,.tr .t2,.tr .al,.tr [data-act="play-row"]', '.tr', '.tn,.t2,.al'],
      ['.nc-go', '.nc-go', '.nc-info b,.nc-info > span'],
      ['.ax-card .ax-open,.ax-card .ct', '.ax-card', '.ct'],
      ['.nc-title', '.nc-title', ''],
      ['.qi,.sp-meta .q1,.sp-meta .q2', '.qi,.sp-meta', '.q1,.q2'],
      ['#plTitle,#plArtist', '.pl-meta', '#plTitle,#plArtist'],
      ['#npTitle,#npArtist', '.np-meta', '#npTitle,#npArtist'],
      ['#liquidLyricsTitle,#liquidLyricsArtist', '.lg-lyrics-overview', '#liquidLyricsTitle,#liquidLyricsArtist'],
      ['.lg-cinema-copy', '.lg-cinema-copy', '#liquidCinemaTitle,#liquidCinemaArtist'],
      ['.vz-caption', '.vz-caption', '.vz-t1,.vz-t2'],
    ];
    const match = groups.map(g => g[0]).join(',');
    let active, hint, timer, keyboard = false;
    function hide() {
      if (!active) return;
      clearTimeout(timer);
      active = null;
      if (hint?.isConnected) hint.remove();
    }
    function show(event) {
      const target = event.target.closest?.(match);
      if (!target || target === active || event.type === 'pointerover' && event.pointerType === 'touch') return;
      hide();
      active = target;
      keyboard = event.type === 'focusin';
      timer = setTimeout(() => {
        if (!target.isConnected || target.closest('[inert]') || document.body.classList.contains('np-moving')) return hide();
        const [,host,fields] = groups.find(g => target.matches(g[0]));
        const container = target.closest(host);
        if (!container) return;
        const labels = fields ? [...container.querySelectorAll(fields)] : [target];
        if (!labels.some(b => b.clientWidth > 0 && (b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1))) return;
        const text = labels.map(b => b.textContent.trim()).filter(Boolean).join(' · ');
        if (!text) return;
        if (!hint) {
          hint = document.createElement('div');
          hint.id = 'novaNameHint';
          hint.setAttribute('aria-hidden','true');
          if (hint.showPopover) hint.popover = 'manual';
        }
        hint.textContent = text;
        const r = target.getBoundingClientRect();
        if (r.bottom < 0 || r.top > innerHeight || !r.width || !r.height) return hide();
        document.body.append(hint);
        hint.showPopover?.();
        hint.style.left = Math.max(12,Math.min(innerWidth - hint.offsetWidth - 12, r.left))+'px';
        hint.style.top = (r.top > hint.offsetHeight + 18 ? r.top - hint.offsetHeight - 8 : Math.min(innerHeight - hint.offsetHeight - 12, r.bottom + 8))+'px';
      },event.type === 'focusin' ? 100 : 380);
    }
    const leave = event => {
      if (active && active.contains(event.target) && !active.contains(event.relatedTarget)) hide();
    };
    document.addEventListener('focusin',show);
    document.addEventListener('pointerover',show,{passive:true});
    document.addEventListener('focusout',leave);
    document.addEventListener('pointerout',leave,{passive:true});
    // При Tab сам WebView прокручивает список до кнопки, ещё до показа подсказки.
    window.addEventListener('scroll', () => {
      if (keyboard && active && !hint?.isConnected && document.activeElement === active) return;
      hide();
    }, {capture:true,passive:true});
    for (const evt of ['pointerdown','keydown','blur','resize']) window.addEventListener(evt,hide,{capture:true,passive:true});
    Player.on('track',hide);
  })();

  // ======================================================================
  // Правая панель: очередь и текст
  // ======================================================================
  let panelCloseTimer = 0;
  /** Лесенка строк панели: каждая строка появляется на 18 мс позже предыдущей. */
  function staggerPanelRows() {
    // У длинного текста не запускаем сотни анимаций за краем панели.
    if (CollectionPages.calm()) return;
    const rows = $$('#spBody .qi:not(.cur), #spBody .lyrics .ln:nth-child(-n+16)').slice(0, 16);
    rows.forEach((el, i) => {
      el.style.setProperty('--sp-i', String(i));
      el.classList.add('sp-row');
    });
  }
  // В небольшом окне панель перекрывает правую часть страницы.
  // При переходе к содержимому мышью или Tab оно должно сразу стать доступным.
  function dismissOverlay() {
    if (!App.panel || npOpen() || !document.body.classList.contains('design-liquid')) return;
    if (matchMedia('(max-width: 1260px)').matches) closePanel();
  }
  $('#scroller').addEventListener('pointerdown', dismissOverlay);
  $('#scroller').addEventListener('focusin', dismissOverlay);

  let panelOpener = null;
  function syncPanelButtons(name) {
    for (const button of $$('#spSeg button')) {
      const active = button.dataset.panel === name;
      button.classList.toggle('on', active);
      button.setAttribute('aria-pressed', String(active));
    }
    for (const button of [$('#plQueueBtn'), $('#plLyricsBtn')]) {
      const active = button.dataset.panel === name;
      button.classList.toggle('on', active);
      button.setAttribute('aria-expanded', String(active));
    }
  }
  // Храним только место в соседней вкладке, пока панель открыта.
  let panelBookmark = null;
  function rememberPanel() {
    const list = queueBody.querySelector('.lyrics');
    if (App.panel === 'lyrics' && list) {
      return { name: 'lyrics', track: Player.current, source: list._source, position: lyricPosition(queueBody, list), wheelAt: list._wheelAt };
    }
    if (App.panel !== 'queue' || queueLastSource !== Player._sourceSeq || queueLastIndex !== Player.index) return null;
    const top = queueBody.scrollTop;
    const state = queueVirtual;
    const row = state && top >= state.rootTop
      ? state.root.querySelector('.qi[data-qi="' + (state.offset + Math.floor((top - state.rootTop) / state.step)) + '"]')
      : null;
    return { name: 'queue', track: Player.current, source: queueLastSource, top,
      anchor: row && queueEntries.get(row), inset: row ? top - state.rootTop - row.offsetTop : 0 };
  }
  function restorePanel(mark) {
    if (!mark || mark.name !== App.panel || mark.track !== Player.current) return;
    if (mark.name === 'lyrics') {
      const list = queueBody.querySelector('.lyrics');
      if (mark.position && list && list._source === mark.source) {
        list._wheelAt = mark.wheelAt;
        $('#spFollow').classList.toggle('sp-away', Date.now() - mark.wheelAt < 3500);
        restoreLyricPosition(queueBody, list, mark.position);
      }
      return;
    }
    if (mark.source !== Player._sourceSeq) return;
    const state = queueVirtual;
    const index = state && mark.anchor ? Player.queue.indexOf(mark.anchor) : -1;
    // Виртуальная высота и размеры строк известны только после renderQueue().
    queueBody.scrollTop = state && index >= state.offset
      ? state.rootTop + (index - state.offset) * state.step + mark.inset : mark.top;
    if (state) renderQueueVirtual();
  }
  function openPanel(name, keyboard = false) {
    if (name !== 'queue' && name !== 'lyrics') return;
    if (App.panel === name) return closePanel();
    if (!App.panel) panelOpener = name === 'lyrics' ? $('#plLyricsBtn') : $('#plQueueBtn');
    const restore = panelBookmark;
    panelBookmark = App.panel ? rememberPanel() : null;
    SidePanels.select(name, !!App.panel);
    App.panel = name;
    queueVirtual = null;
    queueLastIndex = null;
    const panel = $('#sidePanel');
    clearTimeout(panelCloseTimer);
    panel.classList.remove('closing');
    panel.classList.add('open');
    $('#app').classList.add('panel-open');
    panel.inert = false;
    syncPanelButtons(name);
    if (name === 'queue') renderQueue();
    else {
      updateTranslationButtons();
      renderLyricsInto($('#spBody'));
      loadLyrics();
    }
    restorePanel(restore);
    SidePanels.syncQueueTools();
    if (keyboard) {
      const first = panel.classList.contains('liquid-inline-queue') ? '[data-act="panel-close"]' : '#spSeg .on';
      panel.querySelector(first)?.focus({ preventScroll: true });
    }
  }
  function closePanel() {
    panelBookmark = null;
    queueFocus = null;
    finishQueueDrag();
    const opener = npOpen() && $('#sidePanel').classList.contains('liquid-inline-queue')
      ? $('#liquidQueue') : panelOpener;
    panelOpener = null;
    App.panel = null;
    SidePanels.select(null);
    queuePast = false;
    queueVirtual = null;
    queueLastIndex = null;
    const panel = $('#sidePanel');
    const wasOpen = panel.classList.contains('open');
    if (wasOpen && panel.contains(document.activeElement)) opener?.focus({ preventScroll: true });
    panel.inert = true;
    panel.classList.remove('open');
    $('#app').classList.remove('panel-open');
    // Уход: панель уезжает вбок и гаснет, а ширина схлопывается уже после ухода.
    if (wasOpen) {
      panel.classList.add('closing');
      clearTimeout(panelCloseTimer);
      panelCloseTimer = setTimeout(() => panel.classList.remove('closing'), 180);
    }
    syncPanelButtons(null);
  }
  // для мобильного модуля (жесты и системная кнопка «Назад»): mobile.js
  Object.assign(App, {
    openPanel: (n, keyboard) => openPanel(n, keyboard),
    closePanel: () => closePanel(),
    openNowPlaying: () => openNowPlaying(),
    closeNowPlaying: () => closeNowPlaying(),
    goBack: () => goBack(),
    hideSuggest: () => hideSuggest(),
    loadLyrics: () => loadLyrics(),
    /** Меню трека у строки списка — для долгого нажатия пальцем. */
    rowMenu(row, x, y) {
      const l = UI.Lists.get(row.dataset.list);
      trackMenu(trackFromRow(row), x, y, { playlistId: l?.source?.playlistId, queueIdx: row.dataset.queueIdx != null ? +row.dataset.queueIdx : null });
    },
  });

  const QUEUE_VIRTUAL_MIN = 36;
  const QUEUE_INITIAL_ROWS = 32;
  let queueVirtual = null;
  let queueVirtualRaf = 0;
  let queueScroller = null;
  let queueLastIndex = null;
  let queueLastSource = null;

  const queueBody = $('#spBody');
  let queuePast = false;
  function showPrevious(visible) {
    const earlier = $('#spEarlier');
    if (!earlier || App.panel !== 'queue') return;
    queuePast = visible;
    earlier.hidden = !visible;
    queueBody.scrollTop = 0;
    if (queueVirtual) {
      queueVirtual.rootTop = null;
      renderQueueVirtual();
    }
    SidePanels.syncQueueTools();
  }
  SidePanels.mount({
    previous: () => showPrevious(!queuePast),
    top: () => {
      if (queuePast) showPrevious(false);
      queueBody.scrollTop = 0;
      focusQueueAt(Player.index);
      SidePanels.syncQueueTools();
    },
    refresh: () => renderLyricsInto(queueBody, true),
    reposition: resize => {
      const list = queueBody.querySelector('.lyrics');
      const mark = list && lyricPosition(queueBody, list);
      resize();
      if (mark) restoreLyricPosition(queueBody, list, mark);
    },
    resume: () => {
      const list = queueBody.querySelector('.lyrics');
      if (!list) return;
      if (list.contains(document.activeElement)) $('#spFollow').focus({ preventScroll: true });
      list._wheelAt = 0;
      list._reading = null;
      $('#spFollow').classList.remove('sp-away');
      lastLine = -2;
      syncLyrics(Player.audio.currentTime, true);
    },
  });
  const queueSize = new ResizeObserver(() => {
    const state = queueVirtual;
    if (!state || App.panel !== 'queue' || !state.root.isConnected) return;
    const { body, root } = state;
    // Размер обложки меняется на низком окне. Сохраняем первую видимую
    // запись, а у конца списка удерживаем последнюю строку на экране.
    const rowH = root.querySelector('.qi')?.offsetHeight || parseFloat(getComputedStyle(root).getPropertyValue('--sp-row'));
    const top = root.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop;
    // До ResizeObserver браузер мог ограничить scrollTop по промежуточной
    // высоте вкладок. Берём состояние последнего стабильного кадра.
    const atEnd = state.atEnd;
    const anchor = state.rootTop == null ? 0 : (body.scrollTop - state.rootTop) / state.step;
    if (rowH && rowH !== state.rowH) {
      state.step += rowH - state.rowH;
      state.rowH = rowH;
      state.start = state.end = -1;
      root.style.height = (state.total * state.step - (state.step - rowH)) + 'px';
    }
    state.rootTop = top;
    state.viewH = body.clientHeight;
    state.fullHeight = body.scrollHeight;
    if (atEnd) body.scrollTop = body.scrollHeight;
    else if (anchor > 0) body.scrollTop = top + anchor * state.step;
    renderQueueVirtual();
  });
  queueSize.observe(queueBody);
  // Tab из заголовка не должен прокручивать уже открытый список к началу.
  $('#sidePanel').addEventListener('keydown', event => {
    if (event.key !== 'Tab' || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
    if (!App.panel || queueBody.scrollTop < queueBody.clientHeight || queueBody.contains(event.target)) return;
    const controls = $$('#spTabs button, #spTools button').filter(button => !button.disabled && button.offsetWidth);
    if (event.target !== controls.at(-1)) return;
    const bounds = queueBody.getBoundingClientRect();
    let target;
    if (App.panel === 'queue') {
      target = [...queueBody.querySelectorAll('.qi')].find(row => {
        const rect = row.getBoundingClientRect();
        return rect.top >= bounds.top && rect.bottom <= bounds.bottom;
      });
    } else {
      const list = queueBody.querySelector('.lyrics');
      if (!list) return;
      const position = lyricPosition(queueBody, list);
      target = list.children[position?.index] || list.querySelector('.ln[tabindex="0"]') || list;
    }
    if (!target) return;
    event.preventDefault();
    target.focus({ preventScroll: true });
  });
  // Между изменением очереди и перерисовкой номер строки уже может устареть.
  // Связываем только отрисованные строки с конкретными вхождениями, включая повторы.
  const queueEntries = new WeakMap();
  function queueIndex(row) {
    const track = queueEntries.get(row);
    if (!track) return -1;
    const i = Number(row.dataset.qi);
    return Player.queue[i] === track ? i : Player.queue.indexOf(track);
  }

  function focusQueueAt(index, remove = false) {
    if (index < Player.index && !queuePast) showPrevious(true);
    const body = queueBody;
    const state = queueVirtual;
    if (state && index >= state.offset) {
      // Сначала доводим виртуальное окно до нужной записи, затем ставим фокус.
      if (state.rootTop == null) renderQueueVirtual();
      const top = state.rootTop + (index - state.offset) * state.step;
      if (top < body.scrollTop) body.scrollTop = top;
      else if (top + state.rowH > body.scrollTop + body.clientHeight) {
        body.scrollTop = top + state.rowH - body.clientHeight;
      }
      renderQueueVirtual();
    }
    const row = body.querySelector('.qi[data-qi="' + index + '"]') || body.querySelector('.qi.cur');
    if (!row) return;
    const target = remove ? row.querySelector('[data-act="queue-remove"]') || row : row;
    target.focus({ preventScroll: true });
    row.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }

  function undoQueueEdit() {
    const target = Player.queueUndoTarget;
    if (!Player.undoQueue()) return;
    queueFocus = { track: target || Player.current, origin: document.activeElement };
    announce('Изменение очереди отменено');
  }
  let dragged = null;
  let queueFocus = null;
  function moveQueuedTrack(from, to) {
    if (!Player.moveUpcoming(from, to)) return;
    queueFocus = { track: Player.queue[to], origin: document.activeElement };
    announce('Новая позиция в очереди: ' + (to - Player.index));
  }
  function finishQueueDrag() {
    dragged = null;
    queueBody.querySelector('.queue-target')?.classList.remove('queue-target');
  }
  $('#sidePanel').addEventListener('keydown', e => {
    if (App.panel !== 'queue' || e.defaultPrevented || e.shiftKey || e.metaKey) return;
    if (e.ctrlKey && !e.altKey && e.code === 'KeyZ' && Player.canUndoQueue) {
      e.preventDefault();
      e.stopPropagation();
      undoQueueEdit();
      return;
    }
    const row = e.target.closest('.qi');
    if (!row || e.ctrlKey) return;
    const from = queueIndex(row);
    if (from < 0) return;
    if (e.altKey) {
      if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      moveQueuedTrack(from, from + (e.key === 'ArrowUp' ? -1 : 1));
      return;
    }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    const first = Math.max(0, Player.index - 3);
    const last = Player.queue.length - 1;
    const jump = Math.max(1, Math.floor(queueBody.clientHeight / (queueVirtual?.step || row.offsetHeight || 54)));
    const next = { ArrowUp: from - 1, ArrowDown: from + 1, Home: first, End: last,
      PageUp: from - jump, PageDown: from + jump }[e.key];
    queueFocus = null;
    focusQueueAt(Math.max(first, Math.min(last, next)), e.target.matches('[data-act="queue-remove"]'));
  });
  queueBody.addEventListener('dragstart', e => {
    const row = e.target.closest('.qi[draggable="true"]');
    if (!row || e.target.closest('button')) return;
    const from = queueIndex(row);
    if (from <= Player.index) return e.preventDefault();
    dragged = { from, track: Player.queue[from], current: Player.current };
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', dragged.track?.title || '');
  });
  queueBody.addEventListener('dragover', e => {
    if (!dragged) return;
    const row = e.target.closest('.qi[draggable="true"]');
    if (!row) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const old = queueBody.querySelector('.queue-target');
    if (old !== row) {
      old?.classList.remove('queue-target');
      row.classList.add('queue-target');
    }
  });
  queueBody.addEventListener('drop', e => {
    if (!dragged) return;
    e.preventDefault();
    const row = e.target.closest('.qi[draggable="true"]');
    const { from, track, current } = dragged;
    finishQueueDrag();
    if (row && Player.current === current && Player.queue[from] === track) moveQueuedTrack(from, queueIndex(row));
  });
  document.addEventListener('dragend', finishQueueDrag);

  const queueRow = SidePanels.row;

  function scheduleQueueVirtual() {
    if (queueVirtualRaf) return;
    queueVirtualRaf = requestAnimationFrame(() => {
      queueVirtualRaf = 0;
      renderQueueVirtual();
    });
  }

  function renderQueueVirtual() {
    const state = queueVirtual;
    if (!state || !state.root.isConnected || App.panel !== 'queue') {
      if (state && !state.root.isConnected) queueVirtual = null;
      return;
    }
    const { body, root, offset, rowH, step } = state;
    const total = Math.max(0, Player.queue.length - offset);
    if (total !== state.total) {
      state.total = total;
      state.start = state.end = -1;
      root.style.height = `${total * rowH + Math.max(0, total - 1) * (step - rowH)}px`;
    }
    if (state.rootTop == null) {
      state.rootTop = root.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop;
      state.viewH = body.clientHeight;
      state.fullHeight = body.scrollHeight;
    }
    if (state.viewH === body.clientHeight) {
      state.atEnd = body.scrollTop > 0 && body.scrollTop + state.viewH >= state.fullHeight - 1;
    }
    const visibleStart = body.scrollTop - state.rootTop;
    // При плавной прокрутке не трогаем DOM до смены блока.
    const anchor = Math.floor(visibleStart / (step * 4)) * 4;
    const start = Math.max(0, Math.min(total, anchor - 5));
    const end = Math.max(start, Math.min(total, anchor + Math.ceil(state.viewH / step) + 9));
    if (start === state.start && end === state.end) return;
    const active = document.activeElement;
    const focusedRow = root.contains(active) ? active.closest('.qi') : null;
    const focused = focusedRow ? { index: Number(focusedRow.dataset.qi) - offset, remove: active.matches('[data-act="queue-remove"]') } : null;
    state.start = start;
    state.end = end;
    const existing = new Map();
    for (const row of [...root.children]) {
      const index = Number(row.dataset.qi) - offset;
      if (index >= start && index < end) {
        const top = `${index * step}px`;
        if (row.style.top !== top) row.style.top = top;
        if (row.getAttribute('aria-posinset') !== String(index+1)) row.setAttribute('aria-posinset', String(index + 1));
        if (row.getAttribute('aria-setsize') !== String(total)) row.setAttribute('aria-setsize', String(total));
        existing.set(index, row);
      } else row.remove();
    }
    const missing = [];
    let html = '';
    for (let index = start; index < end; index++) {
      if (existing.has(index)) continue;
      missing.push(index);
      html += queueRow(Player.queue[offset + index], offset + index);
    }
    if (html) {
      const template = document.createElement('template');
      template.innerHTML = html;
      template.content.querySelectorAll('.qi').forEach((row) => {
        queueEntries.set(row, Player.queue[Number(row.dataset.qi)]);
        const index = Number(row.dataset.qi) - offset;
        row.style.top = `${index * step}px`;
        row.setAttribute('aria-posinset', String(index + 1));
        row.setAttribute('aria-setsize', String(total));
        existing.set(index, row);
      });
      let cursor = root.firstElementChild;
      for (const index of missing) {
        const row = existing.get(index);
        while (cursor && Number(cursor.dataset.qi) - offset < index) cursor = cursor.nextElementSibling;
        root.insertBefore(row, cursor);
        if (cursor === row) cursor = cursor.nextElementSibling;
      }
    }
    root.dataset.virtualStart = String(offset + start);
    root.dataset.virtualEnd = String(offset + end);
    if (focused && !root.contains(document.activeElement)) {
      const firstVisible = Math.max(start, Math.ceil(visibleStart / step));
      const lastVisible = Math.min(end - 1, Math.floor((visibleStart + state.viewH - rowH) / step));
      const index = Math.max(firstVisible, Math.min(lastVisible, focused.index));
      const row = root.querySelector(`.qi[data-qi="${offset + index}"]`);
      const target = focused.remove ? row?.querySelector('[data-act="queue-remove"]') || row : row;
      target?.focus({ preventScroll: true });
    }
  }

  function renderQueue() {
    const body = $('#spBody');
    queueVirtual = null;
    if (!Player.queue.length) {
      queueFocus = null;
      queueLastIndex = Player.index;
      queuePast = false;
      body.innerHTML = `<div class="empty">${icon('queue')}<div>Очередь пуста</div><button class="btn primary" data-act="wave-toggle">${icon('wave')}Включить «Мой поток»</button></div>`;
      SidePanels.bindSong();
      SidePanels.syncQueueTools();
      return;
    }
    // Отложенное обновление не должно забирать фокус с другой кнопки или страницы.
    const pending = queueFocus?.origin === document.activeElement ? queueFocus.track : null;
    queueFocus = null;
    const sourceChanged = queueLastSource !== Player._sourceSeq;
    queueLastSource = Player._sourceSeq;
    const focusedRow = body.contains(document.activeElement) ? document.activeElement.closest('.qi') : null;
    const focusedTrack = focusedRow && queueEntries.get(focusedRow);
    const focusedRemove = body.contains(document.activeElement) && document.activeElement.matches('[data-act="queue-remove"]');
    const focusedClear = body.contains(document.activeElement) && document.activeElement.matches('[data-act="queue-clear"]');
    const focusedToggle = body.contains(document.activeElement) && document.activeElement.matches('.sp-pause');
    const previousScroll = body.scrollTop;
    const centerCurrent = sourceChanged || (queueLastIndex !== Player.index && !focusedRow);
    const from = Math.max(0, Player.index - 3);
    const prev = Player.queue.slice(from, Player.index);
    const offset = Player.index + 1;
    const nextCount = Player.queue.length - offset;
    let upcomingSeconds = 0;
    for (let i=offset; i<Player.queue.length; i++) upcomingSeconds += Number(Player.queue[i].duration) || 0;
    const upcomingTime = upcomingSeconds > 0 ? ' · ' + (upcomingSeconds < 60 ? fmtTime(upcomingSeconds) : fmtTotal(Math.round(upcomingSeconds / 60) * 60)) : '';
    const virtual = nextCount >= QUEUE_VIRTUAL_MIN;
    const shown = Player.queue.slice(offset,virtual ? offset+QUEUE_INITIAL_ROWS : undefined);
    if (sourceChanged || !prev.length) queuePast = false;
    body.innerHTML = SidePanels.queue(prev, nextCount, shown, virtual, upcomingTime, queuePast);
    SidePanels.bindSong();
    for (const row of body.querySelectorAll('.qi')) queueEntries.set(row, Player.queue[Number(row.dataset.qi)]);
    const entering = queueLastIndex == null || sourceChanged;
    queueLastIndex = Player.index;
    if (centerCurrent) {
      body.scrollTop = 0;
      if (queuePast) body.querySelector('.qi.cur')?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    }
    if (virtual) {
      const root = body.querySelector('.q-next-list');
      const first = root.querySelector('.qi');
      const rowH = first.offsetHeight || 54;
      const gap = parseFloat(getComputedStyle(root).rowGap) || 0;
      root.style.height = `${nextCount * rowH + Math.max(0, nextCount - 1) * gap}px`;
      queueVirtual = { body, root, offset: Player.index + 1, rowH, step: rowH + gap, total: nextCount, rootTop: null, viewH: body.clientHeight, start: -1, end: -1 };
      if (queueScroller !== body) {
        queueScroller?.removeEventListener('scroll', scheduleQueueVirtual);
        queueScroller = body;
        body.addEventListener('scroll', scheduleQueueVirtual, { passive: true });
      }
    }
    // Восстанавливаем глубокую прокрутку только после установки полной высоты:
    // иначе браузер обрезает её по короткой стартовой разметке и сбрасывает к началу.
    if (!centerCurrent) body.scrollTop = Math.min(previousScroll, Math.max(0, body.scrollHeight - body.clientHeight));
    if (queueVirtual) renderQueueVirtual();
    if (entering) staggerPanelRows();
    SidePanels.syncQueueTools();
    if (focusedToggle) body.querySelector('.sp-pause')?.focus({ preventScroll: true });
    if (pending || focusedRow || focusedClear) {
      const requested = pending || focusedTrack;
      const index = requested ? Player.queue.indexOf(requested) : -1;
      const fallback = focusedRow && !sourceChanged ? Math.min(Number(focusedRow.dataset.qi), Player.queue.length - 1) : Player.index;
      focusQueueAt(index >= 0 ? index : fallback, focusedRemove && !sourceChanged);
    }
  }

  window.addEventListener('nova:version-lyrics',()=>{
    Verse.stop();
    App.lyrics = {trackId:null,data:null,loading:false};
    translationSerial++;
    App.translation.trackId=null;
    App.translation.sourceKey=null;
    App.translation.data=null;
    App.translation.loading=false;
    if(Player.current && (App.panel==='lyrics'||lyricsInNp()))void loadLyrics();
  });
  App.ensureLyrics = loadLyrics;
  async function loadLyrics() {
    const t = Player.current;
    if (!t) return renderLyricsAll();
    if (App.lyrics.trackId === t.id && (App.lyrics.data || App.lyrics.loading)) return;
    const offset = lyrOffset(t.id);
    // После A → B → A идентификатор тот же, но запрос уже другой.
    let request = { trackId: t.id, data: null, loading: true, source: 'zvuk', offset };
    App.lyrics = request;
    renderLyricsAll();
    let data = null;
    let source = 'zvuk';
    if(Originals.active()){
      try {data=await Originals.lyrics(t);if(data)source='original';}catch{}
      if(App.lyrics!==request)return;
    }
    if(!data && !Originals.synthetic(t.id)){
      try {data = parseLyrics(await api('getLyrics', t.id));} catch {}
    }
    if (App.lyrics !== request) return;
    // В Zvuk текста нет или он без времени строк — ищем синхронизированный в открытой базе LRCLIB
    if (source!=='original' && (!data || !data.synced) && App.settings.lyrics?.external !== false) {
      // пока ищем, обычный текст из Zvuk уже виден
      request = { trackId: t.id, data, loading: !data, searching: true, source, offset };
      App.lyrics = request;
      lastLine = -2;
      renderLyricsAll();
      let ext;
      try { ext = await window.zvuk.lyrics.external(t); } catch { /* Сохраняем обычный текст при сбое LRCLIB. */ }
      if (App.lyrics !== request) return;
      const parsed = ext && ext.text ? parseLyrics({ text: ext.text }) : null;
      if (parsed && (parsed.synced || !data)) {
        data = parsed;
        source = 'lrclib';
      }
    }
    App.lyrics = { trackId: t.id, data: data || 'none', loading: false, source, offset };
    lastLine = -2;
    Verse.begin(App.lyrics, () => {
      lastLine = -2;
      if (App.translation.on && App.translation.sourceKey) {
        remapTranslation(App.lyrics);
      }
      renderLyricsAll();
    });
    if (App.translation.on) await ensureTranslation();
    renderLyricsAll();
  }
  // Сдвиг времени текста для трека (если строки спешат или отстают): хранится на этом компьютере
  function lyrOffset(id) {
    try {
      return parseFloat(localStorage.getItem('zg.lyrOff.' + id)) || 0;
    } catch {
      return 0;
    }
  }
  function nudgeLyrics(d) {
    const L = App.lyrics;
    if (!L.trackId) return;
    L.offset = Math.round(((L.offset || 0) + d) * 100) / 100;
    if (Math.abs(L.offset) > 30) L.offset = Math.sign(L.offset) * 30;
    try {
      if (L.offset) localStorage.setItem('zg.lyrOff.' + L.trackId, String(L.offset));
      else localStorage.removeItem('zg.lyrOff.' + L.trackId);
    } catch {}
    for (const v of $$('.lyr-off b')) v.textContent = fmtOff(L.offset);
    lastLine = -2;
    syncLyrics(Player.audio.currentTime);
    Verse.paint(Player.audio.currentTime);
    if(NP.isOpen)window.LiquidPlayer?.lyricsRendered();
  }
  const fmtOff = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v || 0).toFixed(2).replace('.', ',') + ' с';
  function renderLyricsAll() {
    if (App.panel === 'lyrics') renderLyricsInto($('#spBody'), true);
    if (lyricsInNp()) renderLyricsInto($('#npLyrics'), true);
    const L = App.lyrics || {};
    updateTranslationButtons();
    document.dispatchEvent(new CustomEvent('zg:lyrics-state', { detail: {
      trackId: L.trackId, loading: Boolean(L.loading), searching: Boolean(L.searching), source: L.source,
      synced: Boolean(L.data && L.data !== 'none' && L.data.synced), none: L.data === 'none',
    } }));
  }
  function detectLyricsLanguage(text) {
    const cyrillic = (text.match(/[а-яё]/gi) || []).length;
    const letters = Math.max(1, (text.match(/[a-zа-яё]/gi) || []).length);
    if (cyrillic >= Math.max(3, letters * 0.12)) return { source: 'ru', target: 'en' };
    const scripts = [
      ['ja', /[\u3040-\u30ff]/], ['ko', /[\uac00-\ud7af]/], ['zh-CN', /[\u4e00-\u9fff]/],
      ['ar', /[\u0600-\u06ff]/], ['hi', /[\u0900-\u097f]/], ['th', /[\u0e00-\u0e7f]/],
    ];
    for (const [source, pattern] of scripts) if (pattern.test(text)) return { source, target: 'ru' };
    const words = text.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(/\s+/);
    const families = [
      ['fr', ['le','la','les','des','une','est','je','tu','il','elle','nous','vous','pour','avec','pas','sur','dans','mon','ton','ce','qui','que','au','aux','du']],
      ['es', ['el','la','los','las','de','que','y','en','un','una','por','para','con','sin','sobre','mi','tu','su','es','no']],
      ['de', ['der','die','das','und','ist','nicht','mit','für','auf','von','zu','den','dem','ein','eine','ich','du','wir','nichts','kein']],
      ['it', ['il','gli','le','di','che','non','per','con','da','del','della','nel','nella','un','una','io','tu','sei','sono','e','ma']],
      ['pt', ['o','os','as','de','que','em','um','uma','para','com','sem','sobre','eu','tu','ele','ela','não','se','da','do']],
      ['nl', ['het','de','een','van','je','ik','niet','met','voor','op','aan','dat','dit','zijn','wij','jij','en']],
      ['pl', ['że','i','nie','jest','się','do','na','po','za','z','to','jak','co','by','być','mój','twój']],
      ['tr', ['ve','veya','bir','bu','için','ile','de','da','mi','ben','sen','o','ne','ki','ama','çok','güzel','yok']],
    ];
    let best = { source: 'en', target: 'ru', score: 0 };
    for (const [source, hints] of families) {
      const score = words.filter((word) => hints.includes(word)).length;
      if (score > best.score) best = { source, target: 'ru', score };
    }
    return best;
  }

  function updateTranslationButtons() {
    const target = App.translation.target || detectLyricsLanguage(App.lyrics?.data?.synced ? App.lyrics.data.lines.map((line) => line.text).join('\n') : App.lyrics?.data?.text || '').target;
    const label = App.translation.loading ? 'Перевод…' : App.translation.on ? `Перевод: ${target.toUpperCase()}` : 'Перевод';
    for (const id of ['#npTranslateBtn', '#spTranslateBtn']) {
      const button = $(id);
      if (!button) continue;
      button.classList.toggle('on', App.translation.on);
      button.setAttribute('aria-pressed', String(App.translation.on));
      button.setAttribute('aria-busy', String(App.translation.loading));
      button.title = App.translation.on ? `${label} · выключить перевод` : 'Показать перевод текста песни';
      const text = button.querySelector('.translate-label');
      if (text) text.textContent = label;
    }
  }

  let translationSerial = 0;
  let translationRetry = 0;
  let translationRetryTimer = 0;
  function cancelTranslationRetry() {
    if (translationRetryTimer) clearTimeout(translationRetryTimer);
    translationRetryTimer = 0;
  }
  function scheduleTranslationRetry(serial, trackId, sourceKey) {
    cancelTranslationRetry();
    const attempt = ++translationRetry;
    const delay = Math.min(60000, 2000 * 2 ** Math.min(5, attempt - 1));
    App.translation.retryPending = true;
    translationRetryTimer = setTimeout(() => {
      translationRetryTimer = 0;
      App.translation.retryPending = false;
      if (serial !== translationSerial || !App.translation.on || String(Player.current?.id) !== String(trackId) || App.translation.sourceKey !== sourceKey) return;
      ensureTranslation();
    }, delay);
  }
  function remapTranslation(lyrics) {
    const tr=App.translation, data=lyrics.data;
    if(!tr.words || tr.words.key!==tr.sourceKey || lyrics.trackId!==tr.trackId || !data)return;
    const values=tr.words.values;
    tr.data=data.synced?{...data,lines:data.lines.map((l,i)=>({...l,
        text:l.gap?'':values[l.id??i]||l.text
      }))}:{...data,text:values.join('\n')};
  }
  async function ensureTranslation() {
    const track = Player.current;
    if (!track || !App.translation.on) return;
    if (String(App.translation.trackId) !== String(track.id)) {
      cancelTranslationRetry();
      translationRetry = 0;
      App.translation.retryPending = false;
    }
    const lyrics = App.lyrics;
    if (lyrics?.loading) return;
    if (!lyrics || !lyrics.data || lyrics.data === 'none') {
      translationSerial++;
      App.translation.cached = false;
      cancelTranslationRetry();
      App.translation.loading = false;
      App.translation.error = 'Для этого трека нет текста';
      updateTranslationButtons();
      renderLyricsAll();
      return;
    }
    const base=lyrics.base||lyrics.data;
    const sourceLines=base.synced?base.lines.map(l=>l.text):String(base.text||'').split(/\r?\n/);
    const indices=sourceLines.map((s,i)=>s.trim()?i:-1).filter(i=>i>=0);
    const sourceText = sourceLines.join('\n');
    const sourceKey = JSON.stringify([track.id,lyrics.source,base.synced,sourceText]);
    if (App.translation.trackId === track.id && App.translation.sourceKey === sourceKey
      && (App.translation.data || App.translation.loading || App.translation.retryPending) && !App.translation.error) return;
    const serial = ++translationSerial;
    const { source, target } = detectLyricsLanguage(sourceText);
    App.translation.target = target;
    App.translation.trackId = track.id;
    App.translation.sourceKey = sourceKey;
    App.translation.cached = false;
    App.translation.data = null;
    App.translation.loading = true;
    App.translation.error = null;
    App.translation.retryPending = false;
    renderLyricsAll();
    try {
      const response = await window.zvuk.lyrics.translate(indices.map(i=>sourceLines[i]), source, target);
      if (serial !== translationSerial || String(App.translation.trackId) !== String(track.id) || !App.translation.on) return;
      App.translation.cached = Boolean(response?.cached);
      const translatedLines = String(response?.lines || '').split(/\r?\n/);
      if (!translatedLines.some((line) => line.trim())) throw new Error('Пустой ответ перевода');
      const values=sourceLines.slice();
      indices.forEach((i,j)=>{if(translatedLines[j]?.trim())values[i]=translatedLines[j]});
      App.translation.words={key:sourceKey,values};
      remapTranslation(lyrics);
      translationRetry = 0;
      App.translation.error = null;
      cancelTranslationRetry();
    } catch (error) {
      if (serial !== translationSerial) return;
      console.warn('Translation retry scheduled:', error?.message || error);
      App.translation.error = 'Перевод временно недоступен. Показываем оригинал и повторим автоматически.';
      App.translation.on = true;
      scheduleTranslationRetry(serial, track.id, sourceKey);
    } finally {
      if (serial === translationSerial) {
        App.translation.loading = false;
        renderLyricsAll();
      }
    }
  }

  async function toggleTranslation() {
    if (!Player.current) return toast('Сначала включите трек', { iconName: 'lyrics' });
    App.translation.on = !App.translation.on;
    translationSerial++;
    translationRetry = 0;
    cancelTranslationRetry();
    App.translation.retryPending = false;
    App.translation.loading = false;
    App.translation.error = null;
    window.zvuk.settings.set({ translation: App.translation.on });
    updateTranslationButtons();
    if (App.translation.on) {
      if (!App.lyrics.data || App.lyrics.data === 'none') await loadLyrics();
      await ensureTranslation();
    }
    renderLyricsAll();
  }

  function renderLyricsInto(el, refresh = false) {
    const L = App.lyrics;
    // У подсказки на обложке и субтитров есть доступ к самим меткам песни.
    // Создаём большой интерактивный документ только при открытии вкладки.
    if (el.id === 'npLyrics' && window.LiquidPlayer?.needsLyricsDocument === false) {
      window.LiquidPlayer.lyricsRendered();
      return;
    }
    el.setAttribute('aria-busy', String(Boolean(Player.current && L.loading)));
    const inNp = el.id === 'npLyrics';
    const focusedLine = el.contains(document.activeElement) ? document.activeElement.dataset.li : undefined;
    const translated = App.translation.on && App.translation.trackId === L.trackId ? App.translation.data : null;
    const dual = Boolean(translated && (inNp ? window.LiquidPlayer?.dualLyrics?.() : SidePanels.paired()));
    if (!inNp) SidePanels.lyrics(L.data, translated);
    // Источник и ручная подстройка больше не занимают место ни в одном представлении текста.
    if (inNp) $('#npLyrSrc').innerHTML = '';
    const status = !inNp && App.translation.on && !translated && L.data && L.data !== 'none' && (App.translation.loading || App.translation.error)
      ? `<div class="translation-status" role="status">${esc(App.translation.loading ? 'Переводим текст…' : App.translation.error)}</div>` : '';
    const head = inNp ? '' : status;
    const previous = el.querySelector('.lyrics');
    const plainFocused = previous && document.activeElement === previous;
    const readingFocus = previous?.contains(document.activeElement);
    const sameSong = previous && previous._base === (L.base || L.data) && previous._song === L.trackId;
    if(refresh&&sameSong&&previous._source!==L.data&&L.data?.synced&&previous._source?.synced
        &&previous._dual===dual&&previous._status===status&&!!translated===!!previous._translated
        &&previous.children.length===L.data.lines.length
        &&L.data.lines.every((l,i)=>l.id===previous._source.lines[i]?.id)){
      // Updated word times don't require rebuilding the reading position or every line.
      L.data.lines.forEach((l,i)=>{
        if(l.t===previous._source.lines[i].t)return;
        const row=previous.children[i];row.dataset.t=String(l.t);
        row.setAttribute('aria-label','Перейти к '+fmtTime(l.t)+': '+(l.gap?'Инструментальный фрагмент':row.textContent));
      });
      previous._source=L.data;previous._translated=translated;
      lastLine=-2;syncLyrics(Player.audio.currentTime);
      if(inNp)window.LiquidPlayer?.lyricsRendered();
      return;
    }
    if (refresh && sameSong && previous._source === L.data && previous._translated === translated && previous._dual === dual && previous._status === status) {
      if (inNp) window.LiquidPlayer?.syncTranslationView?.();
      return;
    }
    // Не восстанавливаем случайный сдвиг скрытого текста или начала вступления.
    const reading = refresh && sameSong && (!inNp || (NP.lyricsOn && (readingFocus || previous._reading || previous.scrollTop > 0)))
      ? lyricPosition(el, previous) : null;
    if (!Player.current) el.innerHTML = `<div class="empty">${icon('lyrics')}<div>Включите трек, чтобы увидеть текст</div></div>`;
    else if (L.loading || !L.data) el.innerHTML = `<div class="empty" role="status">${icon('lyrics')}<div>${L.searching ? 'В Zvuk текста нет — ищем в LRCLIB…' : 'Загружаем текст…'}</div></div>`;
    else if (L.data === 'none') el.innerHTML = `<div class="empty">${icon('lyrics')}<div>Для этого трека нет текста</div>
      ${inNp ? '' : '<button class="btn" data-act="sp-lyrics-retry">Повторить поиск</button>'}</div>`;
    else if (L.data.synced) {
      // В обеих версиях текста остаётся одна кнопка на исходную метку времени.
      const lines = L.data.lines.map((line, i) => {
        const original = line.text || '♪';
        const translation = translated?.lines?.[i]?.text;
        const pair = dual && translation && translation !== original;
        const label = pair ? original + ' — ' + translation : translation || original;
        const main = esc(pair ? original : label);
        const content = '<span class="np-verse">' + main + '</span>' + (pair ? '<small>' + esc(translation) + '</small>' : '');
        return '<div class="ln" role="button" tabindex="-1" data-act="lyric-seek" data-t="' + line.t + '" data-li="' + i +
          '" aria-label="Перейти к ' + fmtTime(line.t) + ': ' + esc(line.gap?'Инструментальный фрагмент':label) + '">' + content + '</div>';
      });
      el.innerHTML = head + '<div class="lyrics">' + lines.join('') + '</div>';
    } else {
      const text = dual && translated?.text ? esc(L.data.text) + '<small>' + esc(translated.text) + '</small>' : esc(translated?.text || L.data.text);
      el.innerHTML = head + '<div class="lyrics plain" role="region" aria-label="Текст песни" tabindex="0">' + text + '</div>';
    }
    const list = el.querySelector('.lyrics');
    if (!sameSong) {
      el.scrollTop = 0;
      if (!inNp) $('#spFollow').classList.remove('sp-away');
    }
    if (list) {
      list._source = L.data;
      list._base = L.base || L.data;
      list._song = L.trackId;
      list._translated = translated;
      list._dual = dual;
      list._status = status;
    }
    lastLine = -2;
    syncLyrics(Player.audio.currentTime);
    if (reading && list) {
      list._wheelAt = previous._wheelAt;
      if(previous._source!==L.data&&reading.index!=null){
        const id=previous._source?.lines?.[reading.index]?.id;
        const at=id!=null?L.data.lines?.findIndex(l=>l.id===id):-1;
        if(at>=0)reading.index=at;
      }
      restoreLyricPosition(el, list, reading);
    }
    if (!sameSong && readingFocus) {
      const control = inNp ? $('#liquidLyricsView [data-act="np-lyrics"]') : $('#spSeg .on');
      control?.focus({ preventScroll: true });
    }
    if (sameSong && plainFocused) list?.focus({ preventScroll: true });
    if (sameSong && focusedLine !== undefined) {
      const id=previous._source?.lines?.[Number(focusedLine)]?.id;
      const at=id!=null?L.data.lines?.findIndex(l=>l.id===id):-1;
      const line = el.querySelector('.lyrics')?.children[at>=0?at:Number(focusedLine)];
      if (line) focusLyric(line);
    }
    if (inNp) window.LiquidPlayer?.lyricsRendered?.();
    else if (!sameSong && el.id === 'spBody') staggerPanelRows();
  }
  let lastLine = -2;
  // Запоминаем строку около центра чтения. После перевода высота строк меняется.
  function lyricPosition(box, list) {
    const height = box.clientHeight;
    if (!height) return null;
    const lines = list.children;
    if (!lines.length || list.classList.contains('plain')) return { progress: box.scrollTop / Math.max(1, box.scrollHeight - height) };
    const target = box.scrollTop + height * 0.38;
    let lo = 0, hi = lines.length - 1;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (lines[mid].offsetTop <= target) lo = mid;
      else hi = mid - 1;
    }
    // Дробный scrollTop может быть на долю пикселя выше начала строки.
    if (lines[lo + 1] && lines[lo + 1].offsetTop - target <= 1) lo++;
    if (box === queueBody && Math.abs(lines[lo].offsetTop - target) <= 1) return { index: lo, ratio: .38 };
    return { index: lo, ratio: (lines[lo].offsetTop - box.scrollTop) / height };
  }
  function restoreLyricPosition(box, list, position) {
    const line = list.children[position.index];
    if (!line && position.progress == null) return;
    cancelAnimationFrame(box._lyricFrame);
    box._lyricFrame = 0;
    const top = line ? line.offsetTop - position.ratio * box.clientHeight
      : position.progress * (box.scrollHeight - box.clientHeight);
    box.scrollTo({ top, behavior: 'instant' });
    list._reading = position;
  }
  function lyricTabStop(line) {
    const list = line.parentElement;
    if (list._tabLine === line) return;
    if (list._tabLine) list._tabLine.tabIndex = -1;
    list._tabLine = line;
    line.tabIndex = 0;
  }
  function focusLyric(line) {
    lyricTabStop(line);
    line.focus({ preventScroll: true });
    line.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  }
  for (const box of [$('#spBody'), $('#npLyrics')]) {
    box.addEventListener('focusin', e => {
      if (e.target.matches('.lyrics > .ln')) lyricTabStop(e.target);
    });
    box.addEventListener('keydown', e => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || !e.target.matches('.lyrics > .ln')) return;
      const lines = e.target.parentElement.children;
      const at = Number(e.target.dataset.li);
      const page = () => Math.max(1, Math.floor(box.clientHeight / Math.max(1, e.target.offsetHeight)) - 1);
      let next;
      switch (e.key) {
        case 'ArrowDown': next = at + 1; break;
        case 'ArrowUp': next = at - 1; break;
        case 'PageDown': next = at + page(); break;
        case 'PageUp': next = at - page(); break;
        case 'Home': next = 0; break;
        case 'End': next = lines.length - 1; break;
        default: return;
      }
      e.preventDefault();
      focusLyric(lines[Math.max(0, Math.min(next, lines.length - 1))]);
    });
    box.addEventListener('wheel', () => {
      if (box.id === 'spBody' && App.panel !== 'lyrics') return;
      const list = box.querySelector('.lyrics');
      if (list) {
        list._wheelAt = Date.now();
        if (box === queueBody) $('#spFollow').classList.add('sp-away');
      }
    }, { passive: true });
    box.addEventListener('scroll', () => {
      if (box.id === 'spBody' && App.panel !== 'lyrics') return;
      const list = box.querySelector('.lyrics');
      if (list && Date.now() - list._wheelAt < 3500) list._reading = lyricPosition(box, list);
    }, { passive: true });
  }
  App.lyricIndexAt = function (cur) {
    const L = App.lyrics.data;
    if (!L?.synced) return -1;
    cur -= App.lyrics.offset || 0;
    return VerseCore.indexAt(L.lines,cur);
  };
  function syncLyrics(cur, forceScroll = false) {
    const full = lyricsInNp() && window.LiquidPlayer?.needsLyricsDocument !== false;
    if ((App.panel !== 'lyrics' && !full) || !App.lyrics.data?.synced) return;
    const idx = App.lyricIndexAt(cur);
    if (idx === lastLine) return;
    lastLine = idx;
    for (const root of [$('#spBody'), $('#npLyrics')]) {
      if (root.id === 'npLyrics' && !full) continue;
      const list = root.querySelector('.lyrics:not(.plain)');
      if (!list) continue;
      const lines = list.children;
      if (!lines.length) continue;
      // При обычном воспроизведении меняются только предыдущая и текущая строки.
      const prev = list._currentLine ?? -1;
      const current = lines[idx];
      if (prev !== idx) {
        lines[prev]?.classList.remove('cur');
        lines[prev]?.removeAttribute('aria-current');
        for (let i = Math.max(0, Math.min(prev, idx)); i < Math.min(lines.length, Math.max(prev, idx)); i++) {
          lines[i].classList.toggle('past', i < idx);
        }
        current?.classList.add('cur');
        current?.setAttribute('aria-current', 'true');
      }
      list._currentLine = idx;
      Verse.bind(root===queueBody?'side':'np',current?.querySelector('.np-verse'),App.lyrics.data.lines[idx]);
      if (!list.contains(document.activeElement)) lyricTabStop(current || lines[0]);
      if (root === queueBody && App.panel !== 'lyrics') continue;
      if (!current) {
        if (!list.contains(document.activeElement) && !(Date.now() - list._wheelAt <= 3500)) {
          root.scrollTop = 0;
          list._reading = null;
          if (root.id === 'npLyrics') window.LiquidPlayer?.followingLyrics?.();
        }
        continue;
      }
      // При серии перемоток измеряем только последнюю строку перед отрисовкой.
      if (root._lyricFrame) cancelAnimationFrame(root._lyricFrame);
      root._lyricFrame = requestAnimationFrame(() => {
        root._lyricFrame = 0;
        if (!current.isConnected || list._currentLine !== idx || !root.clientHeight) return;
        if (list.contains(document.activeElement) && document.activeElement.matches(':focus-visible')) return;
        if (Date.now() - list._wheelAt <= 3500) return;
        list._reading = null;
        if (root === queueBody) $('#spFollow').classList.remove('sp-away');
        if (root.id === 'npLyrics') window.LiquidPlayer?.followingLyrics?.();
        const top = current.offsetTop - root.clientHeight * 0.38;
        const jump = forceScroll || Math.abs(top - root.scrollTop) > 2 * root.clientHeight || document.body.matches('.reduce-motion, .perf-eco') || matchMedia('(prefers-reduced-motion: reduce)').matches;
        root.scrollTo({ top, behavior: jump ? 'instant' : 'smooth' });
      });
    }
  }
  let lyricsResizeRaf = 0;
  window.addEventListener('resize', () => {
    if ((!lyricsInNp() && App.panel !== 'lyrics') || lyricsResizeRaf) return;
    lyricsResizeRaf = requestAnimationFrame(() => {
      lyricsResizeRaf = 0;
      // Масштаб меняет высоту панели: активная строка должна остаться в рабочей области.
      lastLine = -2;
      syncLyrics(Player.audio.currentTime, true);
      for (const box of [$('#spBody'), $('#npLyrics')]) {
        const list = box.querySelector('.lyrics');
        if (!list || !box.clientHeight) continue;
        if (document.activeElement.matches('.ln') && list.contains(document.activeElement)) focusLyric(document.activeElement);
        else if (list._reading) restoreLyricPosition(box, list, list._reading);
      }
    });
  }, { passive: true });

  // ======================================================================
  // Полноэкранный плеер
  // ======================================================================
  function npOpen() {
    return NP.isOpen;
  }
  function lyricsInNp() {
    // В Liquid Glass текущая строка нужна и подсказке, и карточке клипа даже при скрытом полном тексте.
    return NP.isOpen && (NP.lyricsOn || document.body.classList.contains('design-liquid'));
  }
  let openLyricsFrame=0;
  function openNowPlaying() {
    if (!Player.current) return toast('Сначала включите трек');
    if (npOpen()) return;
    clearSelection();
    const a = Player.audio;
    const d = a.duration || Player.current.duration || 0;
    npSeekUI.setForce(d ? a.currentTime / d : 0);
    $('#npCur').textContent = fmtTime(a.currentTime);
    $('#npDur').textContent = fmtTime(d);
    NP.open();
    scheduleSmoothSeek();
    cancelAnimationFrame(openLyricsFrame);
    openLyricsFrame=requestAnimationFrame(() => {
      openLyricsFrame=0;
      if (!NP.isOpen) return;
      if (lyricsInNp()) {
        // Не создаём сотни строк заново при повторном входе в тот же трек.
        if (App.lyrics.trackId === Player.current?.id && App.lyrics.data) {
          renderLyricsInto($('#npLyrics'), true);
          lastLine = -2;
          syncLyrics(Player.audio.currentTime, true);
          window.LiquidPlayer?.lyricsRendered?.();
        } else loadLyrics();
      }
    });
  }
  function closeNowPlaying() {
    cancelAnimationFrame(openLyricsFrame);
    NP.close();
  }
  App.refreshNpLyrics = function (reset = false) {
    if (!lyricsInNp()) return;
    const box = $('#npLyrics');
    renderLyricsInto(box, true);
    const list = box.querySelector('.lyrics');
    if (reset && list) {
      if (list._currentLine < 0) box.scrollTop = 0;
      list._reading = null;
      list._wheelAt = 0;
      if (list.contains(document.activeElement)) document.activeElement.blur();
    }
    lastLine = -2;
    syncLyrics(Player.audio.currentTime, true);
    if (!App.lyrics.data && !App.lyrics.loading) loadLyrics();
  };

  function toggleNpLyrics() {
    if (NP.toggleLyrics() && !document.body.classList.contains('design-liquid')) {
      renderLyricsInto($('#npLyrics'));
      loadLyrics();
    }
    window.LiquidPlayer?.lyricsChanged(NP.lyricsOn);
  }

  // ======================================================================
  // Меню трека
  // ======================================================================
  function trackFromRow(row) {
    if (row.dataset.queueIdx != null) return Player.queue[+row.dataset.queueIdx];
    const l = UI.Lists.get(row.dataset.list);
    return l ? l.tracks[+row.dataset.idx] : null;
  }

  /** Подпись плейлиста в меню: у однофамильцев добавляем число треков, иначе их не различить. */
  function playlistLabel(p, list) {
    const title = p.title || '';
    const same = list.filter((x) => (x.title || '').trim().toLowerCase() === title.trim().toLowerCase());
    return same.length > 1 && p.trackCount != null ? `${title} · ${p.trackCount}` : title;
  }

  // Запуск из выдачи заменяет очередь. Переход к другому источнику отзывает отмену.
  function playSelection(list, index, shuffle) {
    const source = list.source || { kind:'list', title:'' };
    const restore = source.fromSearch && Player.rememberSource();
    MyFlow.picked(list.tracks[index], !!(source.fromSearch && (App.route?.view==='search'||source.title?.startsWith('Поиск: '))));
    Player.playList(list.tracks, index, source, shuffle);
    if (!restore) return;
    const seq = Player._sourceSeq;
    const notice = toast('Очередь заменена', { ms: 8500, action: 'Вернуть очередь', onAction: () => {
      if (seq === Player._sourceSeq) restore();
    }});
    const clear = () => {
      notice.remove();
      Player.events.removeEventListener('queue', clear);
    };
    Player.events.addEventListener('queue', clear);
    setTimeout(clear, 8800);
  }

  function trackMenu(t, x, y, ctx = {}) {
    if (!t) return;
    const liked = App.likes.track.has(String(t.id)) || Originals.isPinned(t.id);
    const own = App.playlists.filter((p) => App.isOwnPlaylist(p));
    const items = [
      { header: `<img src="${esc(cover(t, 96))}" alt=""><div class="t"><div>${esc(t.title)}</div><div class="s">${esc(artistsText(t.artists))}</div></div>` },
      { label: 'Только этот трек', icon: 'play', onClick: () => playSelection({ tracks:[t], source:{ kind:'list', title:t.title, fromSearch:true } }, 0) },
      { label: 'Играть следующим', icon: 'playNext', onClick: () => (Player.playNext(t), toast('Будет играть следующим', { iconName: 'playNext', ms: 1500 })) },
      { label: 'Добавить в очередь', icon: 'addQueue', onClick: () => (Player.addToQueue(t), toast('Добавлено в очередь', { iconName: 'addQueue', ms: 1500 })) },
      {
        label: 'Добавить в плейлист',
        icon: 'addList',
        sub: () => [
          { label: 'Новый плейлист', icon: 'plus', onClick: () => createPlaylist([t.id]) },
          ...(own.length ? [{ sep: true }] : []),
          ...own.map((p) => ({ label: playlistLabel(p, own), icon: 'playlist', onClick: () => addToPlaylist(p, [t]) })),
        ],
      },
      { sep: true },
      { label: liked ? 'Убрать из любимых' : 'Нравится', icon: liked ? 'heartFill' : 'heart', onClick: () => App.toggleLike('track', t.id) },
      { label: 'Радио по треку', icon: 'radio', onClick: () => startRadio('TRACK', t.id, t.title) },
      ...(t.artists || []).slice(0, 3).map((a) => ({ label: `К исполнителю: ${a.title}`, icon: 'mic', onClick: () => navigate('artist', { id: a.id }) })),
      ...(t.release ? [{ label: 'Перейти к альбому', icon: 'album', onClick: () => navigate('release', { id: t.release.id }) }] : []),
      { label: 'Скопировать ссылку', icon: 'link', onClick: () => copyLink(`https://zvuk.com/track/${t.id}`) },
    ];
    if(Originals.synthetic(t.id))items.splice(3,items.length-3,{
      label:liked?'Убрать из «Любимых» на компьютере':'В «Любимые» на компьютере',
      icon:liked?'heartFill':'heart', onClick:()=>App.toggleLike('track',t.id),
    });
    if(window.GamesHub?.ready)items.splice(2,0,{label:'Сыграть в «Резонанс»',icon:'pulse',onClick:()=>{
      if(String(Player.current?.id)!==String(t.id))playSelection({tracks:[t],source:{kind:'list',title:t.title,fromSearch:true}},0);
      navigate('resonance');
    }});
    if(Originals.synthetic(t.id))for(const a of t.artists||[]){
      if(String(a.id).startsWith('nova-artist-'))items.push({label:'К исполнителю · '+a.title,icon:'mic',onClick:()=>navigate('artist',{id:a.id})});
    }
    if(!window.ZG_MOBILE)items.splice(3,0,{label:'Выбрать версию',icon:'wave',onClick:()=>Originals.versions(t)});
    if (MyFlow.available && !Originals.synthetic(t.id)) {
      MyFlow.remember([t]);
      items.splice(2,0,{label:'Мой поток',icon:'wave',sub:()=>FlowUI.menu(t)});
    }
    if (ctx.playlistId) items.push({ sep: true }, { label: 'Удалить из плейлиста', icon: 'trash', danger: true, onClick: () => removeFromPlaylist(ctx.playlistId, t) });
    if (ctx.queueIdx != null && ctx.queueIdx !== Player.index) {
      // Пока открыто меню, очередь может измениться. Удаляем именно выбранное вхождение.
      items.push({ sep: true }, { label: 'Убрать из очереди', icon: 'close', onClick: () => {
        const index = Player.queue.indexOf(t);
        if (index >= 0 && index !== Player.index) Player.removeAt(index);
      } });
    }
    openMenu(x, y, items, { avoid: ctx.trigger, trigger: ctx.returnTo, preferAbove: ctx.preferAbove, preferBelow: ctx.preferBelow, alignRight: ctx.alignRight });
  }

  // ======================================================================
  // Делегирование кликов
  // ======================================================================
  // document.mousedown закрывает меню раньше click. Запоминаем повторное нажатие на его кнопку,
  // чтобы оно именно закрывало панель, а не открывало новую в том же клике.
  document.addEventListener('pointerdown', (e) => {
    const trigger = e.target.closest('[data-act="current-menu"], [data-act="track-menu"], [data-act="artist-menu"]');
    if (!trigger || !window.isMenuOpen?.(trigger)) return;
    trigger.dataset.menuDismissed = '1';
    setTimeout(() => delete trigger.dataset.menuDismissed, 500);
    closeMenu(false);
    e.preventDefault();
  }, true);
  document.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    const d = el.dataset;
    switch (act) {
      case 'nav':
        e.stopPropagation();
        if (el.classList.contains('nav-item')) navTapEffect(el, e);
        if (el.classList.contains('nav-item') && ['liked','history'].includes(d.view) && App.route?.view === d.view) {
          closeNowPlayingIfNav(el);
          break;
        }
        if (d.view === 'search') showRecentTop();
        else hideRecentTop();
        if (d.view === 'search' && App.route?.view !== 'search') navigate('search', { q: $('#searchInput').value.trim() });
        else if (el.id === 'profileChip') navigate('settings', { settingsTab: 5 });
        else if (d.view !== 'search') navigate(d.view, d.id ? { id: d.id } : {});
        else $('#searchInput').focus();
        closeNowPlayingIfNav(el);
        break;
      case 'open':
        if (e.target.closest('[data-act="play-entity"]')) return;
        if (d.kind === 'wave') return startEditorialWave(d.id);
        if (d.kind === 'new-playlist') return createPlaylist();
        if (d.kind === 'artist') ArtistUI.remember(el, App.route);
        navigate(d.kind, { id: d.id });
        break;
      case 'play-entity':
        e.stopPropagation();
        playEntity(d.kind, d.id);
        break;
      case 'play-row': {
        e.stopPropagation();
        const row = el.closest('[data-list]') || el;
        if (row.dataset.queueIdx != null) return Player.playAt(+row.dataset.queueIdx);
        const l = UI.Lists.get(row.dataset.list);
        if (l) playSelection(l, +row.dataset.idx);
        break;
      }
      case 'play-list-all':
      case 'shuffle-list': {
        const l = UI.Lists.get(d.list);
        if (!l || !l.tracks.length) return;
        playSelection(l, act === 'shuffle-list' ? Math.floor(Math.random() * l.tracks.length) : 0, act === 'shuffle-list');
        break;
      }
      case 'like':
        e.stopPropagation();
        App.toggleLike(d.type, d.id);
        break;
      case 'like-current':
        if (Player.current) App.toggleLike('track', Player.current.id);
        break;
      case 'artist-menu': {
        if (el.dataset.menuDismissed) { delete el.dataset.menuDismissed; break; }
        if (window.isMenuOpen?.(el)) { closeMenu(); break; }
        const r = el.getBoundingClientRect();
        const liked = App.likes.artist.has(d.id);
        openMenu(r.right - 260, r.bottom + 6, [
          { label: 'Радио исполнителя', icon: 'radio', onClick: () => startRadio('ARTIST', d.id, d.title) },
          { label: liked ? 'Убрать из коллекции' : 'В коллекцию', icon: liked ? 'heartFill' : 'heart', onClick: () => App.toggleLike('artist', d.id) },
        ], { avoid: el, trigger: el, preferBelow: true, alignRight: true });
        break;
      }
      case 'track-menu': {
        e.stopPropagation();
        if (el.dataset.menuDismissed) { delete el.dataset.menuDismissed; break; }
        if (window.isMenuOpen?.(el)) { closeMenu(); break; }
        const row = el.closest('.tr');
        const r = el.getBoundingClientRect();
        const l = UI.Lists.get(row.dataset.list);
        if (onSelectedRow(row)) return groupMenu(r.right - 280, r.top, el);
        trackMenu(trackFromRow(row), r.right - 280, r.bottom + 6, { playlistId: l?.source?.playlistId, queueIdx: row.dataset.queueIdx != null ? +row.dataset.queueIdx : null, trigger: el, preferBelow: true, alignRight: true });
        el.setAttribute('aria-expanded', 'true');
        break;
      }
      case 'current-menu': {
        e.stopPropagation();
        if (el.dataset.menuDismissed) { delete el.dataset.menuDismissed; break; }
        if (window.isMenuOpen?.(el)) { closeMenu(); break; }
        const r = el.getBoundingClientRect();
        trackMenu(Player.current, r.right, r.bottom + 8, { trigger: el, preferAbove: true, alignRight: true });
        el.setAttribute('aria-expanded', 'true');
        break;
      }
      case 'entity-menu': {
        const r = el.getBoundingClientRect();
        if (d.kind === 'playlist') {
          const p = App.playlists.find((x) => String(x.id) === String(d.id)) || (await api('getPlaylist', d.id));
          openMenu(r.left, r.bottom + 6, await playlistMenuActions(p));
        } else if (d.kind === 'release') {
          const rel = await api('getRelease', d.id);
          const own = App.playlists.filter((p) => App.isOwnPlaylist(p));
          openMenu(r.left, r.bottom + 6, [
            { label: 'Добавить в очередь', icon: 'addQueue', onClick: () => Player.addToQueue(rel.tracks.map((t) => ({ ...t, release: t.release || { id: rel.id, title: rel.title, image: rel.image } }))) },
            { label: 'Добавить в плейлист', icon: 'addList', sub: () => [{ label: 'Новый плейлист', icon: 'plus', onClick: () => createPlaylist(rel.tracks.map((t) => t.id)) }, ...(own.length ? [{ sep: true }] : []), ...own.map((p) => ({ label: playlistLabel(p, own), icon: 'playlist', onClick: () => addToPlaylist(p, rel.tracks) }))] },
            { label: 'Скопировать ссылку', icon: 'link', onClick: () => copyLink(`https://zvuk.com/release/${rel.id}`) },
          ]);
        }
        break;
      }
      case 'toggle':
        Player.toggle();
        break;
      case 'next':
        Player.next();
        break;
      case 'prev':
        Player.prev();
        break;
      case 'shuffle':
        Player.toggleShuffle();
        break;
      case 'repeat':
        Player.cycleRepeat();
        break;
      case 'mute':
        Player.toggleMute();
        break;
      case 'panel':
        openPanel(d.panel, e.detail === 0);
        break;
      case 'panel-close':
        closePanel();
        break;
      case 'queue-play':
        if (e.target.closest('[data-act="queue-remove"]')) return;
        Player.playAt(queueIndex(el));
        break;
      case 'queue-remove':
        e.stopPropagation();
        Player.removeAt(queueIndex(el.closest('.qi')));
        break;
      case 'queue-undo':
        undoQueueEdit();
        break;
      case 'queue-clear':
        Player.clearUpcoming();
        break;
      case 'sp-lyrics-retry':
        if (App.panel === 'lyrics' && Player.current && App.lyrics.data === 'none') {
          api.invalidate('getLyrics:' + JSON.stringify([Player.current.id]));
          App.lyrics.data = null;
          $('#spSeg .on')?.focus({ preventScroll: true });
          loadLyrics();
        }
        break;
      case 'lyric-seek': {
        Player.seek(+d.t + (App.lyrics.offset || 0));
        const list = el.closest('.lyrics');
        if (list) { list._wheelAt = 0; list._reading = null; }
        break;
      }
      case 'lyr-off':
        nudgeLyrics(+d.d);
        break;
      case 'lyrics-ext': {
        const on = !(App.settings.lyrics?.external !== false);
        App.settings.lyrics = { ...(App.settings.lyrics || {}), external: on };
        window.zvuk.settings.set({ lyrics: App.settings.lyrics });
        el.classList.toggle('on', on);
        el.setAttribute('aria-checked', String(on));
        // текущий трек перечитаем с новым режимом
        Verse.stop();
        App.lyrics = { trackId: null, data: null, loading: false };
        translationSerial++;
        App.translation.trackId = null;
        App.translation.sourceKey = null;
        App.translation.data = null;
        App.translation.loading = false;
        App.translation.error = null;
        if (App.panel === 'lyrics' || lyricsInNp()) loadLyrics();
        break;
      }
      case 'nowplaying':
        openNowPlaying();
        break;
      case 'nowplaying-close':
        closeNowPlaying();
        break;
      case 'translation-toggle':
        await toggleTranslation();
        break;
      case 'np-lyrics':
        toggleNpLyrics();
        break;
      case 'np-viz':
        if (document.body.classList.contains('design-liquid')) window.LiquidPlayer?.cycleMode();
        else NP.toggleViz();
        break;
      case 'np-eq':
        NP.toggleEq();
        break;
      case 'toggle-compact':
        toggleCompact();
        break;
      case 'quality-menu':
        e.stopPropagation();
        qualityMenu(el);
        break;
      case 'wave-toggle':
        toggleMyWave();
        break;
      case 'wave-focus':
        setWaveFocus(!document.body.classList.contains('wave-focus'));
        break;
      case 'wave-set': {
        const w = { ...(App.settings.wave || {}) };
        w[d.key] = d.val;
        await saveWave(w);
        break;
      }
      case 'wave-genre': {
        const w = { ...(App.settings.wave || {}) };
        let g = new Set(w.genres || []);
        if (d.val === '__clear') g = new Set();
        else g.has(d.val) ? g.delete(d.val) : g.add(d.val);
        w.genres = [...g];
        await saveWave(w);
        break;
      }
      case 'radio':
        startRadio(d.type, d.id, d.title);
        break;
      case 'create-playlist':
        createPlaylist();
        break;
      case 'sec-toggle':
        e.stopPropagation();
        toggleSection(d.sec);
        break;
      case 'search':
        input.value = d.q;
        doSearch(d.q);
        break;
      case 'forget-search': {
        const recent = App.recentSearches().filter(q => q !== d.forget);
        saveRecentSearches(recent);
        hideRecentTop();
        const group = el.closest('.nd-recents');
        const index = [...group.querySelectorAll('[data-forget]')].indexOf(el);
        group.innerHTML = DiscoveryPages.recentItems(recent);
        (group.querySelectorAll('[data-forget]')[Math.min(index, recent.length - 1)] || input).focus({ preventScroll: true });
        break;
      }
      case 'clear-searches':
        saveRecentSearches([]);
        hideRecentTop();
        el.closest('.nd-recents')?.replaceChildren();
        input.focus({ preventScroll: true });
        break;
      case 'expand-tracks':
        // Показываем все найденные треки: дорисовываем строки, которых ещё нет в DOM.
        Views.expandSearchTracks?.(el);
        break;
      case 'expand-pop':
        Views.popMore(el);
        break;
      case 'collapse-pop':
        Views.popMore(el, true);
        break;
      case 'top-toggle':
        Views.topToggle(el);
        break;
      case 'shelf-scroll': {
        if (el.getAttribute('aria-disabled') === 'true') break;
        const sh = el.closest('.section').querySelector('.shelf');
        const instant = Custom.s.reduceMotion || matchMedia('(prefers-reduced-motion: reduce)').matches;
        sh.scrollBy({ left: +d.dir * sh.clientWidth * 0.85, behavior: instant ? 'instant' : 'smooth' });
        break;
      }
      case 'reload-view':
        announce('Повторяем загрузку страницы');
        api.invalidate('');
        render(true);
        break;
      case 'back':
        goBack();
        break;
      case 'forward':
        goForward();
        break;
      case 'quality':
        setQuality(d.q);
        break;
      case 'performance-mode': {
        setPerformanceMode(d.mode);
        break;
      }
      case 'toggle-liquid':
        App.settings.liquidGlass = !App.settings.liquidGlass;
        document.body.classList.toggle('liquid-on', App.settings.liquidGlass);
        el.classList.toggle('on', App.settings.liquidGlass);
        el.setAttribute('aria-checked', String(App.settings.liquidGlass));
        window.zvuk.settings.set({ liquidGlass: App.settings.liquidGlass });
        break;
      case 'logout': {
        const ok = await modal({ title: 'Выйти из аккаунта?', text: 'Токен будет удалён с этого компьютера.', okText: 'Выйти', danger: true });
        if (!ok) return;
        Player.pause();
        // Чистим интерфейс в любом случае: сбой команды не должен оставлять полу-состояние.
        const r = await window.zvuk.auth.logout();
        if (r && !r.ok) toast('Не удалось удалить токен с компьютера — перезапустите приложение', { error: true });
        await Player.disconnect();
        showLogin();
        break;
      }
      case 'open-telegram':
        window.zvuk.openZvuk('https://t.me/sberzvukpc');
        break;
      case 'open-zvuk':
        window.zvuk.openZvuk(d.url);
        break;
      case 'login-refresh':
        void retryLogin();
        break;
      case 'login-external':
        window.zvuk.openZvuk('https://zvuk.com/');
        break;
      case 'login-manual':
        showManualLogin();
        break;
      case 'login-embedded':
        openEmbeddedLogin();
        break;
      case 'paste-token':
        loginWithText(await window.zvuk.readClipboard());
        break;
    }
  });

  /** Нажатие на пункт меню: «пружинящая» иконка и волна света от точки клика. */
  function navTapEffect(el, e) {
    el.classList.remove('tap');
    void el.offsetWidth;
    el.classList.add('tap');
    setTimeout(() => el.classList.remove('tap'), 520);
    const r = el.getBoundingClientRect();
    const rip = document.createElement('span');
    rip.className = 'rip';
    rip.style.left = (e.clientX || r.left + r.width / 2) - r.left + 'px';
    rip.style.top = (e.clientY || r.top + r.height / 2) - r.top + 'px';
    el.appendChild(rip);
    setTimeout(() => rip.remove(), 700);
  }

  function closeNowPlayingIfNav(el) {
    if (npOpen() && el.closest('#nowPlaying')) closeNowPlaying();
  }

  async function saveWave(w) {
    // Только серверные фильтры Звука. У Nova свои настройки по профилям.
    App.settings.wave = w;
    const saved = window.zvuk.settings.set({ wave: w });
    clearTimeout(saveWave.t);
    window.dispatchEvent(new CustomEvent('zg:flow'));
    for (const b of $$('.ns-mood [data-act="wave-set"]')) {
      b.setAttribute('aria-pressed', String((w[b.dataset.key] || 'any') === b.dataset.val));
    }
    const source = Player._waitingSource ? MyFlow.state?.starting : Player.source;
    if (source?.kind === 'wave' && source.provider === 'zvuk') {
      const update = () => {
        if (App.settings.wave !== w || !App.profile) return;
        const live = Player._waitingSource ? MyFlow.state?.starting : Player.source;
        if (live !== source) return;
        Promise.resolve(MyFlow.filtersChanged(UI.waveOptions(w))).catch(e => toast(e.message, { error: true }));
      };
      if (Player._waitingSource) update();
      else saveWave.t = setTimeout(update, 250);
    }
    return saved;
  }

  // Выделение относится к конкретной выдаче. Один id может встретиться в ней несколько раз.
  let selection = null;
  let selectionBar = null;
  function clearSelection(root) {
    if (!selection || (root && !root.contains(selection.root))) return;
    for (const row of selection.root.querySelectorAll('.tr.sel')) row.classList.remove('sel');
    selection = null;
    selectionBar?.remove();
    selectionBar = null;
    document.body.classList.remove('has-track-selection');
  }
  App.clearSelection = clearSelection;
  App.selectedIndexes = root => selection?.root === root && selection.list.tracks === selection.tracks
    ? selection.indexes : null;

  function selectedTracks() {
    if (!selection) return [];
    const { root, list, tracks, indexes } = selection;
    if (!root.isConnected || list.tracks !== tracks) { clearSelection(); return []; }
    return [...indexes].sort((a, b) => a - b).map(i => tracks[i]).filter(Boolean);
  }

  function queueSelection(tracks, next) {
    if (!tracks.length) return;
    if (next) Player.playNext(tracks);
    else Player.addToQueue(tracks);
    clearSelection();
    toast((next ? 'Далее · ' : 'В очереди · ') + tracksWord(tracks.length), { iconName: 'addQueue' });
  }

  function groupMenu(x, y, trigger) {
    const tracks = selectedTracks();
    if (tracks.length < 2) return;
    const own = App.playlists.filter(p => App.isOwnPlaylist(p));
    const items = [
      { header: '<b>Выбрано ' + tracksWord(tracks.length) + '</b>' },
      { label: 'Играть следующими', icon: 'playNext', onClick: () => queueSelection(tracks, true) },
      { label: 'Добавить в очередь', icon: 'addQueue', onClick: () => queueSelection(tracks, false) },
      { label: 'Добавить в плейлист', icon: 'addList', sub: () => [
        { label: 'Новый плейлист', icon: 'plus', onClick: () => createPlaylist(tracks.map(t => t.id)) },
        ...(own.length ? [{ sep: true }] : []),
        ...own.map(p => ({ label: playlistLabel(p, own), icon: 'playlist', onClick: () => addToPlaylist(p, tracks) })),
      ] },
      { sep: true },
      { label: 'Снять выделение', icon: 'close', onClick: () => clearSelection() },
    ];
    openMenu(x, y, items, { avoid: trigger, preferAbove: Boolean(trigger) });
  }

  function drawSelection() {
    const { root, indexes } = selection;
    if (!indexes.size) return clearSelection();
    for (const row of root.querySelectorAll('.tr')) row.classList.toggle('sel', indexes.has(+row.dataset.idx));
    if (indexes.size === 1) {
      selectionBar?.remove();
      selectionBar = null;
      document.body.classList.remove('has-track-selection');
      return;
    }
    if (!selectionBar) {
      selectionBar = document.createElement('div');
      selectionBar.className = 'toast glass-menu track-selection';
      selectionBar.setAttribute('role', 'group');
      selectionBar.setAttribute('aria-label', 'Выбранные треки');
      selectionBar.innerHTML = '<span role="status"></span><button class="chip" data-batch="queue">В очередь</button>'
        + '<button class="chip" data-batch="more" aria-haspopup="menu">Ещё</button>'
        + '<button class="icon-btn" data-batch="clear" title="Снять выделение (Esc)" aria-label="Снять выделение">' + icon('close') + '</button>';
      selectionBar.addEventListener('click', event => {
        const button = event.target.closest('[data-batch]');
        if (!button) return;
        if (button.dataset.batch === 'clear') return clearSelection();
        if (button.dataset.batch === 'queue') return queueSelection(selectedTracks(), false);
        const rect = button.getBoundingClientRect();
        groupMenu(rect.left, rect.top, button);
      });
      $('#toasts').append(selectionBar);
      document.body.classList.add('has-track-selection');
    }
    selectionBar.firstChild.textContent = 'Выбрано ' + indexes.size;
  }

  function selectRow(row, extend, toggle, all = false) {
    const root = row.closest('[data-list-root]');
    const list = UI.Lists.get(row.dataset.list);
    const index = +row.dataset.idx;
    if (!root?.isConnected || !list?.tracks[index]) return;
    if (selection?.root !== root || selection.tracks !== list.tracks) {
      clearSelection();
      selection = { root, list, tracks: list.tracks, indexes: new Set(), anchor: index };
    }
    const { indexes, anchor } = selection;
    if (!toggle || all) indexes.clear();
    if (all || extend) {
      const first = all ? 0 : Math.min(anchor, index);
      // У свёрнутых подборок и выдачи по страницам свой предел выделения.
      const limit = root.dataset.virtualized ? Number(root.dataset.virtualTotal ?? list.tracks.length) : root.children.length;
      const end = all ? Math.min(list.tracks.length, limit) : Math.max(anchor, index) + 1;
      for (let i = first; i < end; i++) indexes.add(i);
    } else {
      selection.anchor = index;
      if (toggle && indexes.has(index)) indexes.delete(index);
      else indexes.add(index);
    }
    drawSelection();
  }

  function onSelectedRow(row) {
    return selection?.indexes.size > 1 && selection.root === row.closest('[data-list-root]')
      && selection.indexes.has(+row.dataset.idx);
  }

  document.addEventListener('mousedown', e => {
    if (e.target.closest('.track-selection, #menuLayer, #modalLayer')) return;
    const row = e.target.closest('#view [data-list-root] .tr');
    if (!row) {
      if (e.target.closest('#view')) clearSelection();
      return;
    }
    if ((e.button === 2 || e.target.closest('[data-act="track-menu"]')) && onSelectedRow(row)) return;
    if (e.button !== 0 && e.button !== 2) return;
    if (e.target.closest('button:not([data-act="track-menu"]), .lnk')) return;
    const toggle = e.ctrlKey || e.metaKey;
    if (toggle || e.shiftKey) e.preventDefault();
    selectRow(row, e.shiftKey, toggle);
  });
  document.addEventListener('click', e => {
    if ((e.ctrlKey || e.metaKey || e.shiftKey) && e.target.closest('#view [data-list-root] .tr [data-act="play-row"]')) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);
  document.addEventListener('keydown', e => {
    if (e.defaultPrevented || npOpen() || $('#modalLayer').children.length || $('#menuLayer .ctx') || $('.vz-panel:not(.hidden)')
        || e.target.closest?.('input,textarea,select,[contenteditable]')) return;
    if (e.key === 'Escape' && selection && !App.panel) {
      e.preventDefault();
      clearSelection();
      return;
    }
    if (e.altKey || e.repeat || e.target.closest?.('#sidePanel, #player')) return;
    const focused = e.target.closest?.('#view [data-list-root] .tr');
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyA') {
      const row = focused || selection?.root.querySelector('.tr');
      if (!row) return;
      e.preventDefault();
      selectRow(row, false, false, true);
    } else if (focused && e.ctrlKey && e.code === 'Space') {
      e.preventDefault();
      selectRow(focused, false, true);
    }
  }, true);

  // Двойной клик по строке — воспроизвести; одиночный — выделить
  document.addEventListener('dblclick', (e) => {
    const row = e.target.closest('.tr');
    if (!row || e.ctrlKey || e.metaKey || e.shiftKey || e.target.closest('button, .lnk')) return;
    if (row.dataset.queueIdx != null) return Player.playAt(+row.dataset.queueIdx);
    const l = UI.Lists.get(row.dataset.list);
    if (l) playSelection(l, +row.dataset.idx);
  });
  document.addEventListener('contextmenu', (e) => {
    const albumMenu = e.target.closest('.nc-tile[data-kind="release"]')?.querySelector('.nc-more');
    if (albumMenu) { e.preventDefault(); albumMenu.click(); return; }
    const artistMenu = e.target.closest('.ax-card')?.querySelector('.ax-more');
    if (artistMenu) { e.preventDefault(); artistMenu.click(); return; }
    const row = e.target.closest('.tr');
    const qi = e.target.closest('.qi');
    if (row) {
      e.preventDefault();
      if (onSelectedRow(row)) return groupMenu(e.clientX, e.clientY);
      const l = UI.Lists.get(row.dataset.list);
      trackMenu(trackFromRow(row), e.clientX, e.clientY, { returnTo: row.querySelector('.more-btn') || row.querySelector('.n'), playlistId: l?.source?.playlistId, queueIdx: row.dataset.queueIdx != null ? +row.dataset.queueIdx : null });
    } else if (qi) {
      e.preventDefault();
      const index = queueIndex(qi);
      if (index >= 0) trackMenu(Player.queue[index], e.clientX, e.clientY, { queueIdx: index, returnTo: qi });
    } else if (e.target.closest('.card[data-kind="playlist"], .sp-item')) {
      e.preventDefault();
      const id = e.target.closest('[data-id]').dataset.id;
      const p = App.playlists.find((x) => String(x.id) === String(id));
      if (p) playlistMenuActions(p).then((items) => openMenu(e.clientX, e.clientY, items));
    } else if (!e.target.closest('input')) e.preventDefault();
  });
  // Кнопки «назад/вперёд» на мыши
  document.addEventListener('mouseup', (e) => {
    if (e.button === 3) goBack();
    if (e.button === 4) goForward();
  });

  // ======================================================================
  // Поиск с подсказками
  // ======================================================================
  const input = $('#searchInput');
  const sugg = $('#suggest');
  let suggItems = [];
  let suggIdx = -1;
  let suggSeq = 0;
  let suggHideTimer = 0;
  const recentTop = $('#recentTop');
  const recentTopList = $('#recentTopList');
  const hasSearchSelection = () => document.activeElement === input && input.selectionStart !== input.selectionEnd;

  // В старом общем списке zg.searches нет владельца. Не показываем его
  // первому вошедшему и не переносим чужие запросы в новый профиль.
  function searchHistoryKey() {
    const profile = App.profile;
    return !App.demo && profile?.id && !profile.isAnonymous ? 'zg.searches.v2.' + profile.id : null;
  }
  function saveRecentSearches(list) {
    const key = searchHistoryKey();
    if (!key) return;
    try {
      if (list.length) localStorage.setItem(key, JSON.stringify(list.slice(0, 12)));
      else localStorage.removeItem(key);
    } catch { /* Поиск доступен и без локального хранилища. */ }
  }
  App.recentSearches = () => {
    const key = searchHistoryKey();
    if (!key) return [];
    try {
      const list = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(list) ? list.filter((x) => typeof x === 'string' && x.trim()).slice(0, 12) : [];
    } catch {
      return [];
    }
  };
  function fillRecentTop() {
    const list = App.recentSearches().slice(0, 6);
    recentTopList.innerHTML = list
      .map((q) => `<button class="recent-query" data-act="search" data-q="${esc(q)}" title="${esc(q)}">${icon('clock')}<span>${esc(q)}</span></button>`)
      .join('');
    hydrateIcons(recentTopList);
    return list.length;
  }
  function fitRecentTop() {
    if (recentTop.classList.contains('hidden')) return;
    const items = $$('.recent-query', recentTopList);
    items.forEach((b) => {
      b.classList.remove('hidden');
      b.style.maxWidth = '';
    });
    // Сначала читаем всю геометрию, затем один раз меняем классы. Чередование hidden и
    // scrollWidth в старом цикле вызывало до шести принудительных раскладок при каждом фокусе.
    const available = recentTopList.clientWidth;
    const gap = parseFloat(getComputedStyle(recentTopList).columnGap) || 0;
    const widths = items.map((b) => b.offsetWidth);
    let used = 0;
    let visible = items.length;
    for (let i = 0; i < items.length; i++) {
      const next = used + (i ? gap : 0) + widths[i];
      if (i && next > available + 1) {
        visible = i;
        break;
      }
      used = next;
    }
    for (let i = visible; i < items.length; i++) items[i].classList.add('hidden');
    if (items[0] && widths[0] > available + 1) items[0].style.maxWidth = Math.max(48, available) + 'px';
    recentTop.classList.toggle('has-more', visible < items.length);
  }
  let recentFitFrame = 0;
  function queueRecentFit() {
    if (recentFitFrame || recentTop.classList.contains('hidden')) return;
    recentFitFrame = requestAnimationFrame(() => {
      recentFitFrame = 0;
      fitRecentTop();
    });
  }
  function showRecentTop() {
    recentTop.classList.remove('is-concealed');
    recentTop.inert = false;
    recentTop.removeAttribute('aria-hidden');
    if (!fillRecentTop()) return hideRecentTop();
    recentTop.classList.remove('hidden');
    fitRecentTop();
  }
  function concealRecentTop() {
    if (recentTop.classList.contains('hidden')) return;
    // Во время набора не меняем :not(.hidden): это инвалидирует стили всей страницы.
    // Лента исчезает визуально, а раскладка изменится только при настоящем скрытии на blur.
    recentTop.classList.add('is-concealed');
    recentTop.inert = true;
    recentTop.setAttribute('aria-hidden', 'true');
  }
  function hideRecentTop() {
    recentTop.classList.remove('is-concealed');
    recentTop.inert = false;
    recentTop.removeAttribute('aria-hidden');
    recentTop.classList.add('hidden');
    recentTop.classList.remove('has-more');
  }
  // Плавное изменение ширины поиска меняет место для запросов на каждом кадре.
  // Observer живёт постоянно, но пересчёт шести кнопок происходит только при реальном resize видимой ленты.
  const recentSizeObserver = new ResizeObserver(queueRecentFit);
  recentSizeObserver.observe(recentTopList);
  window.addEventListener('resize', queueRecentFit);
  recentTop.addEventListener('mousedown', (e) => {
    // Не отдаём фокус до клика по запросу — иначе лента успевает скрыться.
    if (e.target.closest('.recent-query')) e.preventDefault();
  });
  recentTop.addEventListener('focusout', () =>
    setTimeout(() => {
      if (document.activeElement !== input && !recentTop.contains(document.activeElement)) hideRecentTop();
    }, 150),
  );
  recentTop.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const items = $$('.recent-query:not(.hidden)', recentTopList);
    const at = items.indexOf(document.activeElement);
    if (!items.length) return;
    e.preventDefault();
    items[(at + (e.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length].focus();
  });

  function rememberSearch(q) {
    if (!q) return;
    const list = App.recentSearches().filter((x) => x.toLowerCase() !== q.toLowerCase());
    list.unshift(q);
    saveRecentSearches(list);
    if (!recentTop.classList.contains('hidden')) {
      fillRecentTop();
      fitRecentTop();
    }
  }
  function doSearch(q) {
    q = q.trim();
    hideSuggest();
    if (!q) {
      navigate('search', {});
      showRecentTop();
      return;
    }
    hideRecentTop();
    rememberSearch(q);
    if (App.route?.view === 'search') {
      App.route.params = { q };
      // Страница уже открыта — меняем только выдачу, иначе ляжет перерисовка всех обложек.
      Views.searchResults?.(q);
    } else navigate('search', { q });
  }

  // Живой поиск обновляет только выдачу: полная перерисовка страницы на каждое нажатие
  // заново создавала все обложки и перерисовывала панели — интерфейс намертво подвисал.
  const liveSearch = debounce(() => {
    // Ctrl+A обычно предшествует замене запроса: старую выдачу в этот момент не строим.
    if (hasSearchSelection()) return;
    const q = input.value.trim();
    if (App.route?.view !== 'search' || q === (App.route.params.q || '')) return;
    App.route.params = { q };
    Views.searchResults?.(q);
  }, 450);

  // Подсказки живут на уровне окна (иначе их перекрывает основная панель) — ставим под строкой поиска
  function placeSuggest() {
    const r = $('#searchPill').getBoundingClientRect();
    const width = Math.min(innerWidth - 24, Math.max(r.width, 380));
    sugg.style.left = Math.max(12, Math.min(r.left, innerWidth - width - 12)) + 'px';
    sugg.style.top = r.bottom + 8 + 'px';
    sugg.style.width = width + 'px';
    sugg.style.maxHeight = Math.max(100, innerHeight - r.bottom - 28) + 'px';
  }
  window.addEventListener('resize', () => !sugg.classList.contains('hidden') && placeSuggest());

  /** Ключ строки подсказки: по нему строка переиспользуется, а не рисуется заново. */
  const suggestKey = (it) => (it.type === 'q' ? 'q|' + it.q : 'e|' + (it.x.__typename || '') + '|' + (it.x.id || it.x.title || ''));
  /**
   * Список подсказок догоняет запрос: неизменившиеся строки остаются на месте,
   * анимируются только новые и переставленные.
   */
  function renderSuggestRows() {
    const typeName = { Track: 'Трек', Artist: 'Исполнитель', Release: 'Альбом', Playlist: 'Плейлист' };
    const known = new Map();
    for (const el of $$('[data-si]', sugg)) known.set(el.dataset.key, el);
    let cursor = sugg.firstElementChild;
    suggItems.forEach((it, i) => {
      const key = suggestKey(it);
      let el = known.get(key);
      if (el) {
        known.delete(key);
        el.classList.remove('sg-new');
      } else {
        el = document.createElement('div');
        el.className = it.type === 'q' ? 'sg-q' : 'sg-item';
        el.classList.add('sg-new');
        el.dataset.key = key;
        if (it.type === 'q') {
          el.innerHTML = `${icon('search')}<span>${esc(it.q)}</span>`;
        } else {
          const x = it.x;
          const sub = x.__typename === 'Track' ? artistsText(x.artists) : x.__typename === 'Release' ? artistsText(x.artists) : '';
          el.innerHTML = `<img class="${x.__typename === 'Artist' ? 'round' : ''}" src="${esc(cover(x, 96))}" alt="">
            <div class="sg-text"><div>${esc(x.title)}</div>${sub ? `<div class="muted small">${esc(sub)}</div>` : ''}</div><span class="sg-type">${x.archive?'Оригиналы':typeName[x.__typename]}</span>`;
        }
      }
      el.id = 'sgOption' + i;
      el.setAttribute('role', 'option');
      el.setAttribute('aria-selected', 'false');
      el.classList.remove('active');
      el.dataset.si = String(i);
      el.style.setProperty('--sg-i', String(i));
      if (el === cursor) cursor = cursor.nextElementSibling;
      else sugg.insertBefore(el, cursor);
    });
    for (const el of known.values()) el.remove();
  }

  const loadSuggest = debounce(async () => {
    if (hasSearchSelection()) return;
    const q = input.value.trim();
    const seq = ++suggSeq;
    if (q.length < 2 || document.activeElement !== input || App.route?.view === 'search') return hideSuggest();
    const [ac, qs] = await Promise.allSettled([api('autocomplete', q), api('quickSearch', q, 7)]);
    if (seq !== suggSeq || document.activeElement !== input || hasSearchSelection() || q !== input.value.trim() || App.route?.view === 'search') return;
    const queries = (Array.isArray(ac.value) ? ac.value : []).filter((x) => typeof x === 'string' && x.toLowerCase() !== q.toLowerCase()).slice(0, 3);
    const local=Originals.catalogIndex?.search(q);
    const picks=local?[
      ...(local.exact?local.artists.slice(0,1).map(a=>({id:a.id,title:a.title,__typename:'Artist',archive:true})):[]),
      ...local.records.slice(0,2).map(r=>({...OriginalCatalog.virtual(r),__typename:'Track',archive:true}))
    ]:[];
    const ents = [...picks,...(Array.isArray(qs.value) ? qs.value.filter(Boolean) : [])].slice(0,9);
    suggItems = [...queries.map((x) => ({ type: 'q', q: x })), ...ents.map((x) => ({ type: 'e', x }))];
    suggIdx = -1;
    if (!suggItems.length) return hideSuggest();
    renderSuggestRows();
    input.setAttribute('aria-expanded', 'true');
    input.removeAttribute('aria-activedescendant');
    sugg.scrollTop = 0;
    hydrateIcons(sugg);
    placeSuggest();
    clearTimeout(suggHideTimer);
    sugg.classList.remove('out');
    sugg.classList.remove('hidden');
  }, 180);

  function hideSuggest() {
    ++suggSeq;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    suggItems = [];
    suggIdx = -1;
    if (sugg.classList.contains('hidden') || sugg.classList.contains('out')) return;
    // Подсказки уходят мягко: сначала доигрывает выход, и только потом панель прячется.
    clearTimeout(suggHideTimer);
    sugg.classList.add('out');
    suggHideTimer = setTimeout(() => {
      sugg.classList.add('hidden');
      sugg.classList.remove('out');
    }, 170);
  }
  function pickSuggest(i) {
    const it = suggItems[i];
    if (!it) return;
    const tracks = suggItems.map(item => item.x).filter(t => t?.__typename === 'Track');
    if (it.x?.__typename === 'Artist' && !it.x.archive) {
      ArtistUI.remember(sugg.querySelector('[data-si="' + i + '"]'), App.route, it.x.id);
    }
    hideSuggest();
    if (it.type === 'q') {
      input.value = it.q;
      return doSearch(it.q);
    }
    const x = it.x;
    rememberSearch(input.value.trim());
    input.blur();
    if (x.__typename === 'Track') {
      const index = tracks.indexOf(x);
      playSelection({ tracks: index < 0 ? [x] : tracks, source: { kind:'list', title:'Поиск: ' + input.value.trim(), fromSearch:true } }, Math.max(0,index));
    }
    else navigate(x.__typename === 'Artist' ? 'artist' : x.__typename === 'Release' ? 'release' : 'playlist', { id: x.id });
  }

  input.addEventListener('input', () => {
    if (suggItems.length) hideSuggest();
    if (input.value.trim()) {
      if (document.body.classList.contains('design-liquid')) concealRecentTop();
      else hideRecentTop();
    }
    else if (document.activeElement === input) showRecentTop();
    if (App.route?.view === 'search') {
      hideSuggest();
      liveSearch();
    } else loadSuggest();
  });
  // Поле поиска не должно терять фокус и позицию курсора при обновлении выдачи.
  input.addEventListener('blur', () => document.body.classList.remove('search-focused'));
  input.addEventListener('focus', () => {
    document.body.classList.add('search-focused');
    // В конец курсор переносим, только если он стоял в самом начале: клик по середине строки должен побеждать.
    if (input.value && input.selectionStart === 0 && input.selectionEnd === 0) {
      input.setSelectionRange(input.value.length, input.value.length);
    }
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!suggItems.length) {
        if (e.key === 'ArrowDown' && !recentTop.classList.contains('hidden')) {
          e.preventDefault();
          $('.recent-query:not(.hidden)', recentTopList)?.focus();
        }
        return;
      }
      e.preventDefault();
      const direction = e.key === 'ArrowDown' ? 1 : -1;
      suggIdx = suggIdx < 0 && direction < 0 ? suggItems.length - 1 : (suggIdx + direction + suggItems.length) % suggItems.length;
      $$('[data-si]', sugg).forEach((el) => {
        const active = +el.dataset.si === suggIdx;
        el.classList.toggle('active', active);
        el.setAttribute('aria-selected', String(active));
        if (active) {
          input.setAttribute('aria-activedescendant', el.id);
          el.scrollIntoView({ block: 'nearest', behavior: 'instant' });
        }
      });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (suggIdx >= 0) pickSuggest(suggIdx);
      else doSearch(input.value);
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      hideSuggest();
      input.blur();
    }
  });
  input.addEventListener('focus', showRecentTop);
  input.addEventListener('blur', () =>
    setTimeout(() => {
      if (document.activeElement === input) return;
      hideSuggest();
      if (!recentTop.contains(document.activeElement)) hideRecentTop();
    }, 150),
  );

  // После схлопывания выделения возобновляем отложенный поиск; во время Ctrl+A старые
  // результаты не должны конкурировать с нативной отрисовкой выделения.
  let selectionSearchTimer = 0;
  document.addEventListener('selectionchange', () => {
    if (document.activeElement !== input || hasSearchSelection() || !input.value.trim()) return;
    clearTimeout(selectionSearchTimer);
    selectionSearchTimer = setTimeout(() => {
      if (document.activeElement !== input || hasSearchSelection()) return;
      if (App.route?.view === 'search') liveSearch();
      else loadSuggest();
    }, 120);
  });

  sugg.addEventListener('mousedown', (e) => {
    const el = e.target.closest('[data-si]');
    if (el) {
      e.preventDefault();
      pickSuggest(+el.dataset.si);
    }
  });

  // ======================================================================
  // Горячие клавиши
  // ======================================================================
  // Ненативные кнопки и ссылки повторяют поведение Enter / Space без двойного срабатывания плеера.
  document.addEventListener('keydown', (e) => {
    if ((e.key !== 'Enter' && e.key !== ' ' && e.code !== 'Space') || e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
    if (e.target.closest('button, a, input, textarea, select, [contenteditable], [role="slider"]')) return;
    const el = e.target.closest('[data-act][role="button"], [data-act][role="link"], .cf-item[role="button"]');
    if (!el) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    el.click();
  });
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented) return;
    // Пока Агата в городе, ввод принадлежит игровому диалогу, включая меню паузы.
    if (document.body.classList.contains('zc-open')) {
      if ((e.ctrlKey && ['KeyK', 'KeyF', 'KeyL'].includes(e.code)) || (e.altKey && ['ArrowLeft', 'ArrowRight'].includes(e.code))) e.preventDefault();
      return;
    }
    // Сочетания приложения не должны менять страницу и трек под открытой панелью.
    if ($('#modalLayer').children.length || $('#menuLayer .ctx') || (NP.eqOpen && e.key !== 'Escape') || NpDetails.isOpen() || $('.vz-panel:not(.hidden)')) {
      if ((e.altKey && ['ArrowLeft', 'ArrowRight'].includes(e.key))
          || (e.ctrlKey && ['KeyK', 'KeyF'].includes(e.code))) e.preventDefault();
      return;
    }
    const typing = e.target.closest?.('input, textarea, select, [contenteditable]');
    if (!typing && e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !npOpen()) {
      const field = $('#view #settingsFilter, #view .nc input[type="search"]');
      if (field) { e.preventDefault(); field.focus(); field.select(); return; }
    }
    if ((e.ctrlKey && (e.key === 'k' || e.key === 'f' || e.code === 'KeyK' || e.code === 'KeyF')) || (e.key === '/' && !typing)) {
      e.preventDefault();
      if (npOpen()) closeNowPlaying();
      Views._vizScene?.exitFullscreen();
      input.focus();
      input.select();
      showRecentTop();
      return;
    }
    if (e.key === 'Escape') {
      closeMenu();
      if ($('dialog.viz-screen[open]')) Views._vizScene?.exitFullscreen();
      else if (NP.eqOpen) NP.closeEq();
      else if (App.panel && $('#sidePanel').classList.contains('liquid-inline-queue')) closePanel();
      else if (npOpen()) closeNowPlaying();
      else if (App.panel) closePanel();
      else if (document.body.classList.contains('wave-focus')) setWaveFocus(false);
      return;
    }
    if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      return e.key === 'ArrowLeft' ? goBack() : goForward();
    }
    if (typing) return;
    // Автоповтор оставляем для регулировки громкости и перемотки.
    if (e.repeat && (['KeyM', 'KeyF'].includes(e.code)
        || (e.ctrlKey && ['ArrowLeft', 'ArrowRight', 'KeyL'].includes(e.code)))) {
      e.preventDefault();
      return;
    }
    if (e.code === 'Space') {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.target.closest('button, a, summary, [role="button"], [role="link"], [role="slider"], select')) return;
      e.preventDefault();
      if (!e.repeat) Player.toggle();
    } else if (e.ctrlKey && e.key === 'ArrowRight') Player.next();
    else if (e.ctrlKey && e.key === 'ArrowLeft') Player.prev();
    else if (e.shiftKey && e.key === 'ArrowRight') Player.seekRel(10);
    else if (e.shiftKey && e.key === 'ArrowLeft') Player.seekRel(-10);
    else if (e.ctrlKey && e.key === 'ArrowUp') {
      e.preventDefault();
      Player.setVolume(Player.volume + 0.05);
    } else if (e.ctrlKey && e.key === 'ArrowDown') {
      e.preventDefault();
      Player.setVolume(Player.volume - 0.05);
    } else if (e.ctrlKey && (e.key === 'l' || e.code === 'KeyL')) {
      e.preventDefault();
      if (Player.current) App.toggleLike('track', Player.current.id);
    } else if (!e.ctrlKey && (e.key === 'm' || e.code === 'KeyM')) Player.toggleMute();
    else if (!e.ctrlKey && e.code === 'KeyF' && App.route?.view === 'visualizer') {
      $('#vizStage [data-vact="fullscreen"]')?.click();
    }
  });

  // ======================================================================
  // Иконки для панели задач и окна (рисуются на canvas)
  // ======================================================================
  function sendIcons() {
    const draw = (fn, size = 32) => {
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const g = c.getContext('2d');
      g.fillStyle = '#ffffff';
      fn(g, size);
      return c.toDataURL('image/png');
    };
    const tri = (g, x, y, w, h, dir) => {
      g.beginPath();
      if (dir > 0) {
        g.moveTo(x, y);
        g.lineTo(x + w, y + h / 2);
        g.lineTo(x, y + h);
      } else {
        g.moveTo(x + w, y);
        g.lineTo(x, y + h / 2);
        g.lineTo(x + w, y + h);
      }
      g.closePath();
      g.fill();
    };
    const icons = {
      play: draw((g) => tri(g, 10, 7, 15, 18, 1)),
      pause: draw((g) => {
        g.fillRect(8, 7, 6, 18);
        g.fillRect(18, 7, 6, 18);
      }),
      next: draw((g) => {
        tri(g, 6, 8, 14, 16, 1);
        g.fillRect(21, 8, 4, 16);
      }),
      prev: draw((g) => {
        tri(g, 12, 8, 14, 16, -1);
        g.fillRect(7, 8, 4, 16);
      }),
    };
    window.zvuk.player.thumbarIcons(icons);
  }

  // ======================================================================
  // Служебный режим снимка экрана
  // ======================================================================
    async function screenshotWhenReady() {
    // Стенд проверок живёт в отдельном модуле: в обычной работе он не читается и не парсится
    const { run } = await import('./selftest.js');
    return run({
      params,
      closePanel, ensureTranslation, followIndicator, loadLyrics, navigate, openNowPlaying, openPanel,
      recentTop, recentTopList, renderLyricsAll, renderQueue, setWaveFocus, showRecentTop, startMyWave,
      toggleCompact, toggleSection, trackFromRow, trackMenu,
    });
  }

  boot().catch((e) => {
    console.error(e);
    document.body.insertAdjacentHTML('beforeend', `<div style="position:fixed;inset:0;display:grid;place-items:center;color:#fff">Ошибка запуска: ${esc(e.message)}</div>`);
  });
})();
