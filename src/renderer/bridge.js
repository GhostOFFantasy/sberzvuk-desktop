'use strict';
/*
 * Мост интерфейса к Rust-части приложения (Tauri). Даёт тот же объект window.zvuk,
 * что был в Electron-версии, поэтому остальной код интерфейса не меняется.
 * Здесь же — свои кнопки окна и перетаскивание за заголовок.
 */
(function () {
  const T = window.__TAURI__;
  const invoke = T.core.invoke;
  const listen = T.event.listen;
  const reference = id=>window.Originals?.syncKey(id) || String(id);
  // Android: своей рамки окна и перетаскивания нет, интерфейс — в мобильной раскладке (body.mobile)
  const MOBILE = Boolean(window.__ZG_ARGS__ && window.__ZG_ARGS__.mobile);
  window.ZG_MOBILE = MOBILE;
  const markMobile = () => MOBILE && document.body.classList.add('mobile');
  if (document.body) markMobile();
  else document.addEventListener('DOMContentLoaded', markMobile);

  // Единый режим ресайза: события кадрируются в один requestAnimationFrame,
  // а полное качество возвращается после короткой паузы.
  let windowResizing = false;
  let resizeTimer = 0;
  let resizeRaf = 0;
  const setWindowResizing = (value) => {
    if (windowResizing === value) return;
    windowResizing = value;
    document.body?.classList.toggle('window-resizing', value);
    window.dispatchEvent(new CustomEvent('zg:window-resizing', { detail: { active: value } }));
  };
  window.ZgResize = {
    get active() { return windowResizing; },
    finish() {
      clearTimeout(resizeTimer);
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = 0;
      setWindowResizing(false);
    },
  };
  let viewportWidth = innerWidth, viewportHeight = innerHeight, viewportScale = devicePixelRatio;
  window.addEventListener('resize', () => {
    if (resizeRaf) return;
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = 0;
      // Minimized WebView2 can report a tiny non-zero rectangle even though
      // document.hidden stays false. Never treat it as the last visible size.
      const body = document.body;
      if (!innerWidth || !innerHeight || document.hidden || body?.classList.contains('win-hidden')) return;
      if (innerWidth === viewportWidth && innerHeight === viewportHeight && devicePixelRatio === viewportScale) return;
      viewportWidth = innerWidth;
      viewportHeight = innerHeight;
      viewportScale = devicePixelRatio;
      if (body?.classList.contains('win-restoring')) return;
      setWindowResizing(true);
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => setWindowResizing(false), 140);
    });
  }, { passive: true });
  window.addEventListener('blur', () => window.ZgResize.finish());

  const toError = (e) => {
    const err = new Error((e && e.message) || String(e));
    err.code = (e && e.code) || 'ERROR';
    return err;
  };
  // Вызов, который не бросает исключение, а возвращает { ok, data | error } — как ipc в Electron-версии
  const wrapped = (cmd, args) =>
    Promise.resolve()
      .then(() => invoke(cmd, args))
      .then(
        (data) => ({ ok: true, data }),
        (e) => ({ ok: false, error: { code: (e && e.code) || 'ERROR', message: (e && e.message) || String(e) } })
      );

  async function call(method, ...args) {
    try {
      return await invoke('zvuk_call', { method, args });
    } catch (e) {
      throw toError(e);
    }
  }

  // Единый сигнал для настроек и открытых сцен: подключение меняется без перезапуска.
  async function syncYoutubeConnection() {
    try {
      const state = await invoke('yt_state');
      window.dispatchEvent(new CustomEvent('zg:youtube', { detail: state }));
    } catch {}
  }

  // Плавные регуляторы меняют интерфейс немедленно. На границу WebView
  // передаём последнее значение каждого поля одной записью. При закрытии
  // окна не оставляем изменения в таймерах уже удалённых вкладок.
  let pendingSettings = null;
  let saveTimer = 0;
  const settingWrites = new Set();
  // A tab or filter change replaces a whole preference. Keep those writes
  // ordered across the WebView boundary, without delaying unrelated controls.
  let flowWrite = null;
  function readSettings() {
    const read = () => invoke('settings_get');
    return flowWrite ? flowWrite.then(read, read) : read();
  }
  function writeSettings(patch) {
    clearTimeout(saveTimer);
    saveTimer = 0;
    const changes = pendingSettings ? { ...pendingSettings, ...patch } : patch;
    pendingSettings = null;
    const flow = 'flowProvider' in changes || 'wave' in changes;
    const commit = () => invoke('settings_set', { patch: changes });
    const write = flow && flowWrite ? flowWrite.then(commit, commit) : commit();
    if (flow) flowWrite = write;
    settingWrites.add(write);
    const done = () => {
      settingWrites.delete(write);
      if (flowWrite === write) flowWrite = null;
    };
    write.then(done, done);
    return write;
  }
  function queueSettings(patch) {
    pendingSettings = Object.assign(pendingSettings || {}, patch);
    if (!saveTimer) saveTimer = setTimeout(() => {
      saveTimer = 0;
      if (pendingSettings) writeSettings({}).catch(error => console.warn('Не удалось сохранить настройки', error));
    }, 250);
  }
  function flushSettings() {
    if (pendingSettings) writeSettings({});
    return Promise.all([...settingWrites]);
  }

  window.zvuk = {
    call,
    originals: (force=false) => invoke('originals_catalog', {force}),
    auth: {
      state: () => invoke('auth_state'),
      withToken: (token) => wrapped('auth_token', { token: String(token || '') }),
      logout: () => wrapped('auth_logout'),
      startEmbedded: () => wrapped('auth_embedded_start'),
      stopEmbedded: () => wrapped('auth_embedded_stop'),
      reloadEmbedded: () => wrapped('auth_embedded_reload'),
      onEmbedded: (fn) => listen('auth:embedded', (e) => fn(e.payload)),
    },
    settings: {
      get: readSettings,
      set: writeSettings,
      queue: queueSettings,
      flush: flushSettings,
    },
    player: {
      state: (st) => invoke('player_state', { st }).catch(() => {}),
      onCommand: (fn) => listen('media:command', (e) => fn(e.payload)),
      thumbarIcons: (icons) => invoke('thumbar_icons', { icons }).catch(() => {}),
      appIcon: (mono) => invoke('sugar_mark', { mono }).catch(() => {}),
    },
    recap: {
      state: () => invoke('recap_state'),
      annual: () => invoke('annual_read'),
      highlights: (owner, fields) => invoke('annual_save', { owner, fields }),
      cards: owner => invoke('annual_import', { owner }),
      fromSber: (owner, manual) => invoke('annual_web', { owner, manual }),
      build: (year, force = false) => invoke('recap_build', { year: Number(year), force }),
      sync: () => invoke('recap_sync'),
      localUpsert: (event) => invoke('recap_local_upsert', { event }),
    },
    /** Текст песни из LRCLIB: { text, synced, source } или null. */
    lyrics: {
      external: (t) =>
        invoke('lyrics_external', {
          id: String(t.id),
          artist: String((t.artists && t.artists[0] && t.artists[0].title) || ''),
          title: String(t.title || ''),
          duration: Number(t.duration) || 0,
        }).catch(() => null),
      translate: (lines, source, target) =>
        invoke('lyrics_translate', { lines: Array.isArray(lines) ? lines : [String(lines || '')], source, target }),
    },
    /** Серая уменьшенная копия кадра окна ({ w, h, data: base64 }) — для подбора цвета интерфейса над клипом. */
    ui: { probe: (width) => invoke('ui_probe', { width: Math.round(width) }).catch(() => null) },
    /** Окно свёрнуто (true) / снова на экране (false). */
    onHidden: (fn) => listen('win:hidden', (e) => fn(Boolean(e.payload))),
    clipboard: (text) => invoke('clipboard_write', { text: String(text || '') }),
    readClipboard: () => invoke('clipboard_read'),
    media: {
      artwork: (url) => invoke('track_artwork', { url }),
      pick: async (key, kind) => {
        try {
          return await invoke('media_pick', { key, kind });
        } catch (e) {
          throw toError(e);
        }
      },
      clear: (key) => invoke('media_clear', { key }),
    },
    yt: {
      state: () => invoke('yt_state'),
      setKey: async (k) => {
        const result = await wrapped('yt_set_key', { key: String(k || '') });
        if (result.ok) await syncYoutubeConnection();
        return result;
      },
      clearKey: async () => {
        const result = await invoke('yt_clear_key');
        await syncYoutubeConnection();
        return result;
      },
      find: (track, force, cached) => wrapped('yt_find', { track, force: Boolean(force), cached: Boolean(cached) }),
      update: (trackId, patch) => wrapped('yt_update', { trackId, patch: patch || {} }),
      clearCache: async () => {
        const result = await invoke('yt_clear_cache');
        await syncYoutubeConnection();
        return result;
      },
      parse: (text) => invoke('yt_parse', { text: String(text || '') }),
    },
    // автосинхронизация клипа по звуку
    sync: {
      prepare: async (id) => {
        const trackId=reference(id);
        if(trackId.startsWith('nova-file-')){
          const bytes=await Originals.sampleFile(id,trackId);
          return invoke('sync_file',bytes,{headers:{'x-nova-file':trackId}});
        }
        return invoke('sync_prepare',{trackId});
      },
      local: (trackId, samples) => invoke('sync_local', { trackId: reference(trackId), samples }),
      measure: (trackId, seconds, lo, hi) => invoke('sync_measure', { trackId: reference(trackId), seconds, lo, hi }),
      device: () => invoke('sync_device'),
    },
    update: {
      state: () => invoke('update_state'),
      check: () => invoke('update_check'),
      download: () => invoke('update_download'),
      install: () => invoke('update_install'),
      onStatus: (fn) => listen('update:status', (e) => fn(e.payload)),
    },
    setZoom: (f) => invoke('set_zoom', { factor: Number(f) || 1 }),
    setFullscreen: (on) => MOBILE ? Promise.resolve() : invoke('win_action', { action: on ? 'fullscreen' : 'windowed' }).catch(() => {}),
    openZvuk: (url) => invoke('shell_open', { url: String(url || '') }),
    screenshotReady: (delay) => invoke('screenshot_ready', { delay: typeof delay === 'number' ? Math.max(0, Math.round(delay)) : null }),
    // служебные проверки (работают только в режиме снимков)
    debug: {
      log: (msg) => invoke('debug_log', { msg: String(msg) }).catch(() => {}),
      apiStats: () => invoke('debug_api_stats'),
      mouse: (x, y, kind) => invoke('debug_mouse', { x, y, kind: kind || null }).catch(() => {}),
      resize: (width, height) => invoke('debug_resize', { width, height }),
    },
  };

  // В режиме снимков предупреждения и ошибки интерфейса уходят в вывод приложения
  if (window.__ZG_ARGS__ && window.__ZG_ARGS__.screenshot) {
    for (const k of ['warn', 'error']) {
      const orig = console[k].bind(console);
      console[k] = (...a) => {
        orig(...a);
        window.zvuk.debug.log(`[${k}] ` + a.map((x) => (x instanceof Error ? x.message : typeof x === 'object' ? JSON.stringify(x) : String(x))).join(' '));
      };
    }
    window.addEventListener('error', (e) => window.zvuk.debug.log(`[error] ${e.message} at ${e.filename}:${e.lineno}:${e.colno}\n${e.error?.stack || ''}`));
    window.addEventListener('unhandledrejection', (e) => window.zvuk.debug.log('[reject] ' + (e.reason && e.reason.message ? e.reason.message : e.reason)));
  }

  // ---------- Окно без системной рамки: свои кнопки и перетаскивание ----------
  const win = (action) => invoke('win_action', { action });

  // Области, помеченные в CSS как -webkit-app-region: drag, перетаскивают окно (как было в Electron)
  function dragRegion(el,y) {
    // WebView2 hit-tests pseudo-elements against their owner. Keep blank title space
    // draggable even when a scene, film or panel covers the normal titlebar.
    if(!el?.closest || el.closest('button,a,input,textarea,select,label,summary,[contenteditable],[draggable=true],.no-drag,[data-act],[role=button],[role=link],[role=slider],[role=tab],.slider,#searchPill,.win-controls,.window-controls,.ov-dialog,.nd-sheet,.menu'))return false;
    // У полноэкранного плеера есть семантика диалога, но его верхняя
    // полоска по-прежнему заменяет системный заголовок окна.
    if(y>=0 && y<44 && !el.closest('iframe,video,[role=dialog]:not(#nowPlaying),.modal'))return true;
    for (; el && el.nodeType === 1; el = el.parentElement) {
      if (el.closest && el.matches('button, a, input, textarea, select, label, [contenteditable], .no-drag')) return false;
      const cs = getComputedStyle(el);
      const v = cs.getPropertyValue('-webkit-app-region') || cs.getPropertyValue('app-region') || cs.webkitAppRegion || cs.appRegion;
      if (v === 'drag') return true;
      if (v === 'no-drag') return false;
    }
    return false;
  }
  document.addEventListener(
    'mousedown',
    (e) => {
      if (MOBILE || e.button !== 0 || !dragRegion(e.target,e.clientY)) return;
      e.preventDefault();
      if (e.detail === 2) win('toggleMaximize').then(setMax);
      else win('drag');
    },
    true
  );

  const ICONS = {
    min: '<svg viewBox="0 0 10 10"><path d="M0 5h10" /></svg>',
    max: '<svg viewBox="0 0 10 10"><rect x="0.5" y="0.5" width="9" height="9" rx="1.2" /></svg>',
    restore: '<svg viewBox="0 0 10 10"><rect x="0.5" y="2.5" width="7" height="7" rx="1.1" /><path d="M2.5 2.5V1.6c0-.6.5-1.1 1.1-1.1h4.8c.6 0 1.1.5 1.1 1.1v4.8c0 .6-.5 1.1-1.1 1.1h-.9" /></svg>',
    close: '<svg viewBox="0 0 10 10"><path d="M0.5 0.5l9 9M9.5 0.5l-9 9" /></svg>',
  };
  let maxBtn = null;
  function setMax(m) {
    if (!maxBtn) return;
    maxBtn.innerHTML = m ? ICONS.restore : ICONS.max;
    maxBtn.title = m ? 'Свернуть в окно' : 'Развернуть';
    document.body.classList.toggle('win-max', Boolean(m));
  }
  function mountControls() {
    const box = document.createElement('div');
    box.className = 'win-ctrls';
    box.innerHTML = `<button class="wc-min" title="Свернуть" data-wc="minimize">${ICONS.min}</button><button class="wc-max" title="Развернуть" data-wc="toggleMaximize">${ICONS.max}</button><button class="wc-close" title="Закрыть" data-wc="close">${ICONS.close}</button>`;
    let closing = false;
    // Tauri удерживает системное закрытие, пока установлен обработчик.
    // Перед повторным win('close') снимаем его, чтобы не вызвать себя снова.
    const closeWindow = async () => {
      if (closing) return;
      closing = true;
      let timer;
      try {
        await Promise.race([
          Promise.allSettled([window.Player?.save(), flushSettings()]).then(results => {
            const failed = results.find(result => result.status === 'rejected');
            if (failed) throw failed.reason;
          }),
          new Promise(resolve => { timer = setTimeout(resolve, 1200); }),
        ]);
      } catch (error) {
        console.warn('Не удалось сохранить очередь или настройки перед закрытием', error);
      } finally {
        clearTimeout(timer);
      }
      try {
        const unlisten = await closeListener;
        if (unlisten) await unlisten();
        await win('close');
      } catch (error) {
        closing = false;
        console.warn('Не удалось закрыть окно', error);
      }
    };
    const closeListener = T.window.getCurrentWindow().onCloseRequested(event => {
      event.preventDefault();
      void closeWindow();
    }).catch(error => {
      console.warn('Не удалось подключить сохранение при закрытии окна', error);
    });
    // Перезагрузка WebView не должна оставлять в Tauri старый перехватчик закрытия.
    window.addEventListener('pagehide', (event) => {
      if (closing || event.persisted) return;
      void closeListener.then(unlisten => unlisten?.()).catch(() => {});
    }, { once: true });
    box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-wc]');
      if (!b || closing) return;
      if (b.dataset.wc === 'close') void closeWindow();
      else win(b.dataset.wc).then(setMax);
    });
    document.body.appendChild(box);
    maxBtn = box.querySelector('.wc-max');
    const sync = () => invoke('win_state').then((s) => setMax(s.maximized)).catch(() => {});
    let t = null;
    window.addEventListener('resize', () => {
      clearTimeout(t);
      t = setTimeout(sync, 80);
    });
    sync();
  }
  if (MOBILE) return;
  if (document.body) mountControls();
  else document.addEventListener('DOMContentLoaded', mountControls);
})();
