'use strict';
/* Сцена визуализатора: фон (обложка / своя картинка / своё видео), мягкая визуализация под ритм и панель настроек.
   Используется во вкладке «Визуализатор» и внутри полноэкранного плеера. */
(function () {
  const STYLES = [
    { id: 'waves', name: 'Волны', icon: 'wave', desc: 'Мягкие линии по краю кадра' },
    { id: 'bars', name: 'Спектр', icon: 'viz', desc: 'Частоты вдоль нижней линии' },
    { id: 'particles', name: 'Звёздная пыль', icon: 'sparkle', desc: 'Поток искр от обложки в такт музыке' },
    { id: 'impact', name: 'Пульс кадра', icon: 'pulse', desc: 'Упругие шелковые волны в такт басу' },
    { id: 'aurora', name: 'Сияние', icon: 'sparkle', desc: 'Световые ленты по краям экрана' },
    { id: 'liquid', name: 'Жидкость', icon: 'wave', desc: 'Цветные волны вокруг обложки' },
    { id: 'minimal', name: 'Минимализм', icon: 'viz', desc: 'Тонкая нить звука над пультом' },
    { id: 'off', name: 'Без эффектов', icon: 'close', desc: 'Только выбранный фон' },
  ];
  const BGS = [
    { id: 'cover', name: 'Обложка', icon: 'album' },
    { id: 'image', name: 'Картинка', icon: 'image' },
    { id: 'video', name: 'Видео', icon: 'video' },
    { id: 'clip', name: 'Клип', icon: 'film' },
  ];
  const RESPONSE_PRESETS = [
    { value: 0.65, name: 'Спокойно' },
    { value: 1, name: 'Баланс' },
    { value: 1.55, name: 'Эффектно' },
  ];
  const OLD = { mirror: 'bars', wave: 'waves', aura: 'particles', orbit: 'particles', ring: 'particles' };
  let panelSeq = 0;

  let youtubeConnected = null; // null — проверяем, true/false — известно, error — сбой запроса
  let youtubeRevision = 0;

  async function refreshYoutubeConnection() {
    const revision = ++youtubeRevision;
    let next = 'error';
    try {
      const state = await window.zvuk.yt.state();
      next = Boolean(state.hasKey);
    } catch {}
    if (revision !== youtubeRevision) return youtubeConnected;
    youtubeConnected = next;
    window.dispatchEvent(new CustomEvent('zg:youtube', { detail: { hasKey: next === true, unavailable: next === 'error' } }));
    return youtubeConnected;
  }

  function youtubeConnectionBlock() {
    if (youtubeConnected === null) return '<div class="vz-youtube-empty is-loading" role="status">Проверяем подключение YouTube…</div>';
    if (youtubeConnected === 'error') return `<div class="vz-youtube-empty"><span class="vz-youtube-empty-icon">${icon('film')}</span><div><h3>Не удалось проверить YouTube</h3><p>Повторите проверку подключения.</p></div><button type="button" class="btn" data-vclip="retry-connection">Повторить</button></div>`;
    return `<div class="vz-youtube-empty">
      <span class="vz-youtube-empty-icon">${icon('film')}</span>
      <div><h3>YouTube не подключён</h3><p>Для поиска по названию нужен ключ. Ссылки и файлы можно открыть сразу.</p></div>
      <button type="button" class="btn primary" data-vclip="settings">${icon('settings')}Подключить YouTube</button>
    </div>`;
  }

  function settings() {
    const v = App.settings.viz || (App.settings.viz = {});
    if (OLD[v.style]) v.style = OLD[v.style];
    if (!STYLES.some((s) => s.id === v.style)) v.style = 'waves';
    // Режим фона переключается во вкладках плеера: в панели остались только обложка и клип.
    if (v.bg !== 'clip' && v.bg !== 'cover') v.bg = 'cover';
    if (v.dim == null) v.dim = 35;
    if (v.sensitivity == null) v.sensitivity = 1;
    const sensitivity = Number(v.sensitivity);
    v.sensitivity = Number.isFinite(sensitivity) ? Math.min(2.2, Math.max(0.4, sensitivity)) : 1;
    if (v.pulse == null) v.pulse = true;
    return v;
  }
  const save = () => window.zvuk.settings.queue({ viz: App.settings.viz });
  const formatResponse = (value) => `${Number(value).toFixed(2).replace('.', ',')}×`;

  function vizOpts(v, centerFn) {
    // scene включает аккуратные стили сцены; центр обложки нужен волнам, пыли и пульсу кадра.
    const common = { soft: true, idle: true, maxDpr: 1, sensitivity: v.sensitivity, glow: false, scene: true, centerFn };
    if (['aurora', 'liquid', 'minimal'].includes(v.style)) return { ...common, style: v.style };
    if (v.style === 'waves') return { ...common, style: 'waves' };
    if (v.style === 'bars') return { ...common, style: 'bars', bars: 64 };
    if (v.style === 'particles') return { ...common, style: 'particles' };
    if (v.style === 'impact') return { ...common, style: 'impact' };
    return { ...common, style: 'none', idle: false };
  }

  /** Схемы стилей в панели настроек повторяют новую палитру сцены. */
  function stylePreview(id) {
    const open = '<svg viewBox="0 0 120 48" aria-hidden="true" focusable="false">';
    if (id === 'aurora') return open + '<path d="M0 38Q34 -18 66 24T120 6V48H0Z" fill="currentColor" opacity=".24"/><path d="M0 30Q33 53 70 18T120 22V48H0Z" fill="currentColor" opacity=".45"/></svg>';
    if (id === 'liquid') return open + '<path d="M25 27C5 -8 97 2 98 21S40 53 25 27Z" fill="currentColor" opacity=".32"/><path d="M35 28C58 -5 93 2 83 28S25 43 35 28Z" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
    if (id === 'minimal') return open + '<path d="M4 29H40Q46 29 50 19T59 24T66 29H116" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';
    if (id === 'waves') return `${open}
      <path d="M0 34 C20 27 34 40 52 32 S88 24 120 30 V48 H0Z" fill="currentColor" opacity=".1"/>
      <path d="M0 31 C18 22 32 37 50 28 S86 18 120 25" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
      <path d="M0 37 C20 28 36 41 54 33 S90 25 120 31" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" opacity=".45"/>
      <path d="M0 41 C22 33 38 45 56 38 S92 32 120 37" fill="none" stroke="currentColor" stroke-width=".9" stroke-linecap="round" opacity=".22"/>
    </svg>`;
    if (id === 'particles') return `${open}
      <circle cx="60" cy="24" r="3.2" fill="currentColor" opacity=".85"/>
      <circle cx="43" cy="17" r="1.7" fill="currentColor" opacity=".6"/><circle cx="79" cy="16" r="1.3" fill="currentColor" opacity=".5"/>
      <circle cx="26" cy="27" r="1.1" fill="currentColor" opacity=".42"/><circle cx="97" cy="30" r="1.5" fill="currentColor" opacity=".38"/>
      <circle cx="52" cy="37" r="1.2" fill="currentColor" opacity=".34"/><circle cx="88" cy="38" r=".9" fill="currentColor" opacity=".3"/>
      <circle cx="34" cy="9" r="1" fill="currentColor" opacity=".26"/><circle cx="70" cy="41" r=".8" fill="currentColor" opacity=".24"/>
    </svg>`;
    if (id === 'bars') {
      const heights = [9, 17, 26, 14, 33, 22, 29, 12, 20, 10];
      return `${open}
      <path d="M4 42H116" stroke="currentColor" stroke-width=".8" opacity=".35"/>
      ${heights.map((height, i) => `<rect x="${8 + i * 10.4}" y="${41 - height}" width="4" height="${height}" rx="2" fill="currentColor" opacity="${0.4 + (i % 3) * 0.2}"/>`).join('')}
      ${heights.map((height, i) => `<circle cx="${10 + i * 10.4}" cy="${36 - height}" r="1" fill="currentColor" opacity=".5"/>`).join('')}
      </svg>`;
    }
    if (id === 'impact') return `${open}
      <rect x="9" y="5" width="102" height="38" rx="9" fill="none" stroke="currentColor" stroke-width="1" opacity=".22"/>
      <circle cx="60" cy="24" r="6" fill="currentColor" opacity=".85"/>
      <circle cx="60" cy="24" r="13" fill="none" stroke="currentColor" stroke-width="1.4" opacity=".8"/>
      <circle cx="62.5" cy="24" r="21" fill="none" stroke="currentColor" stroke-width="1" opacity=".38"/>
      <circle cx="57" cy="24" r="29" fill="none" stroke="currentColor" stroke-width=".8" opacity=".2"/>
      <path d="M14 8V40M106 8V40" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" opacity=".45"/>
    </svg>`;
    return `${open}
      <path d="M12 24H108" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity=".38"/>
      <circle cx="60" cy="24" r="10" fill="none" stroke="currentColor" stroke-width="1.8"/>
      <path d="M53 17L67 31" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    </svg>`;
  }

  /** Текущий ролик: обложка, название и канал — то, что сейчас на экране. */
  function clipNow() {
    const st = Clip.status;
    const info = Clip.info;
    const t = Player.current;
    let title = 'Клип появится, когда заиграет трек';
    let sub = '';
    let tone = '';
    if (st === 'loading') { title = 'Ищем официальный клип…'; tone = ' is-loading'; }
    else if (st === 'ok' && info) { title = info.title; sub = [info.channel, Clip.entry?.manual && 'Закреплён'].filter(Boolean).join(' · '); tone = ' is-ok'; }
    else if (st === 'nokey') { title = 'Клип для этого трека'; sub = 'Выберите файл или вставьте ссылку'; }
    else if (st === 'none') { title = 'Официальный клип не найден'; sub = 'Ищите снова или вставьте ссылку'; }
    else if (st === 'error') { title = 'Клип недоступен'; sub = Clip.message; tone = ' is-error'; }
    const art = t ? cover(t, 200) : '';
    return `<div class="vz-clip-now${tone}">
      <div class="vz-clip-cover">${art ? `<img src="${esc(art)}" alt="" loading="lazy">` : icon('film')}</div>
      <div class="vz-clip-copy"><b>${esc(title)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</div>
    </div>`;
  }

  /** Автосинхронизация по звуку: переключатель, состояние и режим синхронизации. */
  function autoBlock() {
    // на телефоне звук устройства слушать нельзя — подстройка по звуку есть только в Windows-версии
    if (window.ZG_MOBILE) return '';
    const on = Clip.auto;
    const s = Clip.sync;
    const a = Clip.autoInfo;
    const mode = Clip.syncMode;
    const busy = s.state === 'run';
    let line = '';
    if (on) {
      if (s.state === 'run') line = `<div class="vz-sync run"><i></i>${esc(s.message)}</div>`;
      else if (s.state === 'fail') line = `<div class="vz-sync err">${esc(s.message)}</div>`;
      else if (s.state === 'wait') line = `<div class="vz-sync">${esc(s.message)}</div>`;
      else if (a && mode === 'locked') line = `<div class="vz-sync ok">${icon('check')}Ручная поправка сохранена · автоматические коррекции выключены</div>`;
      else if (a) line = `<div class="vz-sync ok">${icon('check')}Совпадений · ${a.shots || 2}${a.attempts > a.shots ? ` из ${a.attempts}` : ''}${a.sections?.length > 1 ? ` · участков ${a.sections.length}` : ''} · уверенность ${Math.round((a.confidence || 0) * 100)}%${a.rate && a.rate !== 1 ? ` · темп ${a.rate.toFixed(3)}×` : ''}</div>`;
      else line = '<div class="vz-sync">Нажмите ↻: приложение сравнит несколько фрагментов по звуку. Если версия клипа отличается, случайный сдвиг не применяется.</div>';
    }
    return `<div class="vz-sync-box">
      <div class="vz-auto-row">
        <button type="button" class="switch${on ? ' on' : ''}" data-vclip="auto" role="switch" title="${busy ? 'Остановить подстройку' : 'Автосинхронизация'}" aria-label="Автосинхронизация" aria-checked="${on}"></button>
        <span>Автосинхронизация<small>${Clip.local ? 'Сравнение дорожек файла и трека без переключения звука' : 'Сравнение по звуку · микрофон не нужен'}</small></span>
        ${on && !busy && mode !== 'locked' ? `<button type="button" class="btn small" data-vclip="recal" title="${a ? 'Измерить заново' : 'Подстроить'}" aria-label="${a ? 'Измерить заново' : 'Подстроить'}">${icon('refresh')}</button>` : ''}
      </div>
      ${line}
      ${on && a?.sections?.length > 1 ? `<div class="vz-cuts" aria-label="Синхронизация по участкам">${a.sections.map(s => `<span title="${s.uncertainty > 1 ? 'Примерная граница перехода, разброс до ' + Math.ceil(s.uncertainty) + ' с' : 'Начало участка'}">${s.uncertainty > 1 ? '≈ ' : ''}${clock(s.start)} · ${s.offset >= 0 ? '+' : ''}${s.offset.toFixed(2)} с</span>`).join('')}</div>` : ''}
      <div class="vz-modes">
        <span class="vz-modes-label">Режим синхронизации</span>
        <div class="vz-q-opts vz-sync-modes" role="group" aria-label="Режим синхронизации">
          ${[['auto', 'Авто'], ['locked', 'Фиксация'], ['manual', 'Вручную']].map(([id, name]) => `<button type="button" class="vz-qb${mode === id ? ' on' : ''}" data-vclip="mode-${id}" aria-pressed="${mode === id}"${id === 'locked' && !a ? ' disabled' : ''}>${name}</button>`).join('')}
        </div>
      </div>
    </div>`;
  }

  function clock(t) {
    return Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
  }

  function versionsBlock() {
    const result = Clip.variants;
    const rows = result ? result.rows || [] : Clip.entry?.cands || [];
    if (!rows.length && !result) return '';
    return `<details class="vz-versions"${result ? ' open' : ''}>
      <summary>${icon('film')}<span>${result ? esc(result.query) : 'Другие версии'}</span><small>${rows.length || ''}</small>${icon('chevronRight')}</summary>
      ${result ? '<button type="button" class="btn small" data-vclip="reset-search">Вернуться к подборке</button>' : ''}
      <div class="vz-choices">${rows.map(c => {
        const current = Clip.videoId === c.id;
        const data = [c.channel, c.version || (c.ok ? 'Совпадение' : 'Проверить версию'), c.dur ? clock(c.dur) : ''].filter(Boolean);
        return `<button type="button" data-vpick="${esc(c.id)}" title="${esc(c.title)}" aria-pressed="${current}">
          <span><b>${esc(c.title)}</b><small>${esc(data.join(' · '))}</small></span>${icon(current ? 'check' : 'plus')}</button>`;
      }).join('') || `<small role="status">${esc(result?.loading ? 'Ищем…' : result?.message || 'Ничего не найдено. Попробуйте уточнить запрос.')}</small>`}</div>
      ${rows.length ? '<small>Нажмите на версию, чтобы закрепить её за треком.</small>' : ''}
    </details>`;
  }

  function watchOriginal() {
    const id = Clip.videoId;
    if (!id || Clip.local || !/^[\w-]{11}$/.test(id)) return;
    const track = Player.current;
    const resume = !Player.audio.paused;
    Clip.cancelCalibration();
    if (resume) Player.pause();
    const dialog = document.createElement('dialog');
    dialog.className = 'nova-yt-viewer';
    dialog.setAttribute('aria-label', 'YouTube с оригинальным звуком');
    dialog.innerHTML = `<header><b>${esc(Clip.info?.title || 'YouTube')}</b><button type="button" class="icon-btn" aria-label="Закрыть">${icon('close')}</button></header>
      <iframe title="YouTube" allowfullscreen allow="encrypted-media; fullscreen; picture-in-picture" src="https://www.youtube-nocookie.com/embed/${id}?controls=1&playsinline=1"></iframe>`;
    document.body.append(dialog);
    dialog.querySelector('button').onclick = () => dialog.close();
    dialog.addEventListener('keydown', e => { if (e.key === 'Escape') e.stopPropagation(); });
    dialog.onclose = () => {
      dialog.remove();
      if (resume && Player.current === track && Player.audio.paused) Player.play();
    };
    dialog.showModal();
  }

  /** Блок «Клип»: текущий ролик, синхронизация, качество и мелкие переключатели под «Дополнительно». */
  function clipBlock() {
    const st = Clip.status;
    const info = Clip.info;
    const off = Clip.offset;
    const hasMore = Clip.entry && Clip.entry.cands && Clip.entry.cands.length > 1;
    const quality = esc(Clip.QLIST.find(([id]) => id === Clip.quality)?.[1] || 'Авто');
    return `<div class="vz-clip">
      ${clipNow()}
      <div class="vz-clip-btns">
        ${!Clip.local && youtubeConnected === true ? `<button type="button" class="btn small primary" data-vclip="query">${icon('search')}Поиск</button>
          <button type="button" class="btn small" data-vclip="research" title="Заново подобрать клип" aria-label="Заново подобрать клип" ${st === 'loading' ? 'disabled' : ''}>${icon('refresh')}</button>` : ''}
        ${!Clip.local ? `<button type="button" class="btn small" data-vclip="link">${icon('link')}Ссылка</button>` : ''}
        ${!window.ZG_MOBILE ? `<button type="button" class="btn small" data-vclip="local" title="MP4 или WebM · копия сохранится в приложении">${icon('film')}${Clip.local ? 'Заменить файл' : 'Файл'}</button>` : ''}
        ${Clip.local ? '<button type="button" class="btn small" data-vclip="unlink">Отвязать</button>' : ''}
        ${hasMore || (Clip.entry?.manual && Clip.entry.cands?.length) ? '<button type="button" class="btn small" data-vclip="next">Другой</button>' : ''}
        ${st === 'error' && info && !Clip.local ? '<button type="button" class="btn small" data-vclip="retry">Повторить</button>' : ''}
        ${!Clip.local && info ? `<button type="button" class="btn small" data-vclip="original" title="Плеер YouTube с оригинальным звуком">Оригинал</button>
          <button type="button" class="btn small" data-vclip="open" title="Открыть на YouTube" aria-label="Открыть клип на YouTube">${icon('external')}</button>` : ''}
      </div>
      ${Clip.local ? '<small class="vz-local-hint">Копия хранится в приложении. При отвязке исходный файл останется на диске.</small>' : versionsBlock()}
      ${autoBlock()}
      ${Clip.local ? '' : `      <div class="vz-row">
        <div class="vz-q-head"><span>Качество клипа</span><small>запрошено ${quality}${Clip.actualQuality ? ` · сейчас ${esc(Clip.actualQuality)}` : ''}</small></div>
        <div class="vz-q-opts">${Clip.QLIST.map(([id, label]) => `<button type="button" class="vz-qb${Clip.quality === id ? ' on' : ''}" data-vclipq="${id}" aria-pressed="${Clip.quality === id}">${label}</button>`).join('')}</div>
      </div>`}
      <div class="vz-extra vz-extra-open">
        <div class="vz-extra-head"><span>Дополнительно</span></div>
        <div class="vz-extra-body">
          ${st === 'ok' ? `<div class="vz-offset" title="Удерживайте Shift для шага 0,05 с. Ручная поправка фиксирует результат."><span>Сдвиг · с Shift шаг 0,05 с</span>
            <button type="button" class="btn small" data-vclip="minus" aria-label="Уменьшить сдвиг на 0,5 секунды">−0,5 с</button><b>${off > 0 ? '+' : ''}${off.toFixed(2)} с</b><button type="button" class="btn small" data-vclip="plus" aria-label="Увеличить сдвиг на 0,5 секунды">+0,5 с</button></div>` : ''}
          <div class="vz-prefs">
            <label class="vz-check"><button type="button" class="switch${Clip.pref('clipRestart') ? ' on' : ''}" data-vpref="clipRestart" role="switch" aria-label="В начало после синхронизации" aria-checked="${Clip.pref('clipRestart')}"></button><span>В начало после синхронизации</span></label>
            <label class="vz-check"><button type="button" class="switch${Clip.pref('clipKeepPaused') ? ' on' : ''}" data-vpref="clipKeepPaused" role="switch" aria-label="Оставлять клип на экране при паузе" aria-checked="${Clip.pref('clipKeepPaused')}"></button><span>Оставлять клип на экране при паузе</span></label>
            <label class="vz-check"><button type="button" class="switch${Clip.pref('inkEnabled') ? ' on' : ''}" data-vpref="inkEnabled" role="switch" aria-label="Контрастный контур текста" aria-checked="${Clip.pref('inkEnabled')}"></button><span>Контрастный контур текста</span></label>
          </div>
        </div>
      </div>
    </div>`;
  }

  const VizScene = {
    STYLES,
    BGS,
    /**
     * layer — куда положить фон и холст; host — куда добавить кнопку и панель настроек;
     * kind: 'tab' | 'np'; centerFn(canvas) → { x, y, r } центр обложки.
     */
    mount({ layer, host, kind, centerFn, canvas = document.createElement('canvas') }) {
      const prefs = settings();
      // Клип скрывает спектр только на своём холсте, не меняя стиль вкладки.
      const cinema = kind === 'np' && host.classList.contains('liquid-cinema');
      const v = cinema ? { ...prefs, style: 'off' } : prefs;
      layer.insertAdjacentHTML('beforeend', `<div class="vz-media"></div><div class="vz-shade"></div>`);
      const media = layer.querySelector('.vz-media');
      const shade = layer.querySelector('.vz-shade');
      canvas.className = 'vz-canvas';
      layer.appendChild(canvas);
      canvas.dataset.vizStyle = v.style;
      const panelId = `vz-controls-${++panelSeq}`;
      const gear = document.createElement('button');
      gear.type = 'button';
      gear.className = 'icon-btn glass-btn vz-gear';
      gear.title = 'Настройки визуализатора';
      gear.setAttribute('aria-label', 'Настройки визуализатора');
      gear.setAttribute('aria-controls', panelId);
      gear.setAttribute('aria-expanded', 'false');
      gear.innerHTML = icon('eq');
      const panel = document.createElement('div');
      panel.id = panelId;
      panel.className = 'vz-panel vz-controls glass-menu hidden';
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-label', 'Настройки визуализатора');
      host.append(gear, panel);

      // В «Клипе» полноэкранного плеера панель называется «Клип»: стиль сцены остаётся во вкладке
      // «Визуализатор», а настройки клипа на месте и открываются всегда — значок не мигает.
      const npClipMode = () => kind === 'np' && host.classList.contains('liquid-cinema');

      let video = null;
      let clip = null; // подключение к плееру клипа
      // Фоновое видео должно останавливаться и при выключенном спектре,
      // когда onFrame вообще не вызывается.
      const videoLife = new AbortController();
      const sheet = document.getElementById('nowPlaying');
      const syncVideo = () => {
        if (!video) return;
        const obscured = kind === 'tab' && sheet && !sheet.classList.contains('hidden');
        const pause = Player.audio.paused || document.hidden || document.body.classList.contains('win-hidden') || obscured;
        if (pause && !video.paused) video.pause();
        if (!pause && video.paused) video.play().catch(() => {});
      };
      for (const type of ['play', 'pause', 'ended']) Player.audio.addEventListener(type, syncVideo, { signal:videoLife.signal });
      for (const type of ['visibilitychange','zg:window-visibility']) document.addEventListener(type, syncVideo, { signal:videoLife.signal });
      const foreground = new MutationObserver(syncVideo);
      if (kind === 'tab' && sheet) foreground.observe(sheet, { attributes:true, attributeFilter:['class'] });
      const renderMedia = () => {
        const s = settings();
        const t = Player.current;
        video?.pause();
        video = null;
        if (clip && s.bg !== 'clip') {
          clip.detach();
          clip = null;
        }
        if (s.bg === 'clip') {
          // под клипом — обложка, пока клип ищется или грузится
          if (!clip) {
            media.innerHTML = kind === 'tab' ? `<div class="vz-img blur" style="background-image:url('${esc(cover(t, 600))}')"></div>` : '';
            clip = Clip.attach(media);
          } else if (kind === 'tab') {
            const b = media.querySelector('.vz-img.blur');
            if (b) b.style.backgroundImage = `url('${cover(t, 600)}')`;
          }
          layer.classList.add('vz-has-media');
        } else if (s.bg === 'video' && Custom.media.vizVideo) {
          media.innerHTML = `<video src="${esc(Custom.media.vizVideo)}" muted loop playsinline></video>`;
          video = media.firstChild;
          syncVideo();
        } else if (s.bg === 'image' && Custom.media.vizImage) {
          media.innerHTML = `<div class="vz-img" style="background-image:url('${esc(Custom.media.vizImage)}')"></div>`;
        } else if (kind === 'tab') {
          media.innerHTML = `<div class="vz-img blur" style="background-image:url('${esc(cover(t, 600))}')"></div>`;
        } else media.innerHTML = '';
        if (s.bg !== 'clip') layer.classList.toggle('vz-has-media', Boolean(media.innerHTML));
        shade.style.background = `rgba(0,0,0,${(s.dim / 100).toFixed(2)})`;
      };

      function syncResponse(value) {
        const formatted = formatResponse(value);
        const output = panel.querySelector('[data-vvalue="sensitivity"]');
        if (output) {
          output.value = formatted;
          output.textContent = formatted;
        }
        const range = panel.querySelector('[data-vr="sensitivity"]');
        if (range) {
          range.value = String(value);
          range.setAttribute('aria-valuetext', formatted);
          updateRangeFill(range);
        }
        panel.querySelectorAll('[data-vresponse]').forEach((button) => {
          const on = Math.abs(Number(button.dataset.vresponse) - Number(value)) < 0.026;
          button.classList.toggle('on', on);
          button.setAttribute('aria-pressed', String(on));
        });
      }

      const focusAttrs = ['vpick', 'vclose', 'vk', 'vv', 'vr', 'vclip', 'vclipq', 'vpref', 'vresponse', 'vfile', 'vclear', 'vtoggle'];
      const renderPanel = () => {
        const active = document.activeElement;
        const focusSelector = panel.contains(active) ? focusAttrs
          .filter((key) => active.hasAttribute(`data-${key}`))
          .map((key) => `[data-${key}="${CSS.escape(active.getAttribute(`data-${key}`) || '')}"]`).join('') : '';
        const scrollTop = panel.scrollTop;
        const opened = panel.querySelector('.vz-versions[open]');
        const versionScroll = opened?.querySelector('.vz-choices')?.scrollTop || 0;
        const s = settings();
        const isClip = s.bg === 'clip';
        const responseDisabled = s.style === 'off';
        panel.innerHTML = `
          <header class="vz-controls-head">
            <div><h2>${npClipMode() ? 'Клип' : 'Настройки сцены'}</h2><p>${npClipMode() || isClip ? 'Клип и синхронизация с музыкой' : 'Стиль обложки и визуализатора'}</p></div>
            <button type="button" class="icon-btn vz-panel-close" data-vclose aria-label="Закрыть настройки">${icon('close')}</button>
          </header>
          <div class="vz-controls-body">
            ${isClip ? `<section class="vz-section vz-clip-section" aria-label="Клип">${clipBlock()}</section>` : ''}
            ${isClip && !Clip.local && youtubeConnected !== true ? `<section class="vz-section vz-youtube-section" aria-label="Подключение YouTube">${youtubeConnectionBlock()}</section>` : ''}
            <section class="vz-section vz-style-section" aria-label="Стиль сцены">
              <div class="vz-section-head"><div><h3>Стиль</h3><p>Как музыка выглядит на экране</p></div></div>
              <div class="vz-style-grid" role="group" aria-label="Стиль визуализации">
                ${STYLES.map((o) => `<button type="button" class="vz-style-card vz-style-${o.id}${s.style === o.id ? ' on' : ''}" data-vk="style" data-vv="${o.id}" title="${esc(o.desc)}" aria-pressed="${s.style === o.id}">
                  <span class="vz-style-preview">${stylePreview(o.id)}</span>
                  <span class="vz-style-copy"><b>${o.name}</b><small>${o.desc}</small></span>
                  <span class="vz-card-check" aria-hidden="true">${icon('check')}</span>
                </button>`).join('')}
              </div>
              <div class="vz-response${responseDisabled ? ' is-disabled' : ''}">
                <div class="vz-control-head"><label for="${panelId}-response">Отклик на музыку</label><output class="vz-control-value" data-vvalue="sensitivity" for="${panelId}-response">${formatResponse(s.sensitivity)}</output></div>
                <div class="vz-response-presets" role="group" aria-label="Предустановки отклика">
                  ${RESPONSE_PRESETS.map((p) => `<button type="button" class="vz-response-preset${Math.abs(s.sensitivity - p.value) < 0.026 ? ' on' : ''}" data-vresponse="${p.value}" aria-pressed="${Math.abs(s.sensitivity - p.value) < 0.026}"${responseDisabled ? ' disabled' : ''}>${p.name}</button>`).join('')}
                </div>
                <div class="vz-range vz-response-range"><input id="${panelId}-response" type="range" class="range" data-vr="sensitivity" min="0.4" max="2.2" step="0.05" value="${s.sensitivity}" aria-label="Отклик на музыку" aria-valuetext="${formatResponse(s.sensitivity)}"${responseDisabled ? ' disabled' : ''}>
                  <div class="vz-range-scale" aria-hidden="true"><span>0,40×</span><span>2,20×</span></div>
                </div>
                ${responseDisabled ? '<p class="vz-control-note">Выберите стиль, чтобы настроить отклик.</p>' : ''}
              </div>
              <div class="vz-dim">
                <div class="vz-control-head"><label for="${panelId}-dim">Затемнение фона</label><output class="vz-control-value" data-vvalue="dim" for="${panelId}-dim">${s.dim}%</output></div>
                <div class="vz-range"><input id="${panelId}-dim" type="range" class="range" data-vr="dim" min="0" max="85" step="1" value="${s.dim}" aria-label="Затемнение фона"></div>
              </div>
            </section>
          </div>`;
        panel.querySelectorAll('.range').forEach((r) => updateRangeFill(r));
        if (focusSelector) (panel.querySelector(focusSelector) || panel.querySelector('[data-vclose]'))?.focus({ preventScroll: true });
        if (opened && panel.querySelector('.vz-versions') && opened.dataset.track === Clip.trackId) {
          panel.querySelector('.vz-versions').open = true;
          panel.querySelector('.vz-choices').scrollTop = versionScroll;
        }
        if (panel.querySelector('.vz-versions')) panel.querySelector('.vz-versions').dataset.track = Clip.trackId;
        panel.scrollTop = scrollTop;
      };

      const handle = Viz.attach(canvas, {
        ...vizOpts(v, centerFn),
        playerScene: kind === 'np' && document.body.classList.contains('design-liquid'),
        onFrame: (V) => {
          if (!video) return;
          const s = App.settings.viz;
          if (s.pulse && s.style === 'impact') {
            // Та же пружина, что двигает обложку и клип: никаких сырых скачков V.beat.
            video.style.transform = `scale(${(V.impactPunch || 1).toFixed(4)})`;
            video.style.filter = `brightness(${(V.impactLight || 1).toFixed(3)})`;
          } else {
            video.style.transform = '';
            video.style.filter = '';
          }
        },
      });

      // Точка роста панели — настоящая шестерёнка, из которой она открывается.
      const placeOrigin = () => {
        const gw = gear.offsetWidth, gh = gear.offsetHeight;
        const pw = panel.offsetWidth, ph = panel.offsetHeight;
        if (!gw || !gh || !pw || !ph) { panel.style.removeProperty('--vz-origin'); return; }
        const margin = 24;
        const x = Math.min(Math.max(gear.offsetLeft + gw / 2 - panel.offsetLeft, -margin), pw + margin);
        const y = Math.min(Math.max(gear.offsetTop + gh / 2 - panel.offsetTop, -margin), ph + margin);
        panel.style.setProperty('--vz-origin', `${Math.round(x)}px ${Math.round(y)}px`);
      };
      let closeTimer = 0;
      const motionOff = () => document.body.classList.contains('reduce-motion') || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      /** Выход панели: класс hidden ставится сразу, а карточка ещё 0.16с уходит к шестерёнке. */
      const startExit = () => {
        clearTimeout(closeTimer);
        if (motionOff()) return;
        panel.classList.add('vz-closing');
        closeTimer = setTimeout(() => panel.classList.remove('vz-closing'), 220);
      };
      let opener = gear;
      const setPanelOpen = (open, returnFocus = false) => {
        const wasOpen = !panel.classList.contains('hidden');
        panel.classList.toggle('hidden', !open);
        host.classList.toggle('vz-panel-open', open);
        gear.setAttribute('aria-expanded', String(open));
        if (open) {
          const trigger = document.activeElement;
          opener = kind === 'np' && document.body.classList.contains('design-liquid') ? (trigger === host.querySelector('#liquidClipEmpty') ? trigger : host.querySelector('#liquidSettings') || gear) : gear;
          opener.setAttribute('aria-controls', panelId);
          opener.setAttribute('aria-expanded', 'true');
          clearTimeout(closeTimer);
          panel.classList.remove('vz-closing');
          renderPanel();
          placeOrigin();
          panel.querySelector('[data-vclose]')?.focus({ preventScroll: true });
        } else {
          if (wasOpen) startExit();
          opener.setAttribute('aria-expanded', 'false');
          if (returnFocus || panel.contains(document.activeElement)) {
            const target = opener.getClientRects().length ? opener : host.querySelector('#liquidSettings');
            target?.focus({ preventScroll: true });
          }
        }
      };
      gear.addEventListener('click', (e) => {
        e.stopPropagation();
        setPanelOpen(panel.classList.contains('hidden'));
      });
      const outside = (e) => {
        if (!panel.isConnected) return document.removeEventListener('mousedown', outside);
        if (e.target.closest?.('#modalLayer') || opener.contains(e.target)) return;
        if (!panel.classList.contains('hidden') && !panel.contains(e.target) && e.target !== gear && !gear.contains(e.target)) setPanelOpen(false, true);
      };
      const onKeydown = (e) => {
        if (panel.classList.contains('hidden') || document.querySelector('#modalLayer .modal-back, dialog.nova-yt-viewer[open]')) return;
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopImmediatePropagation();
          setPanelOpen(false, true);
          return;
        }
        if (e.key !== 'Tab') return;
        const items = [...panel.querySelectorAll('summary, button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
          .filter((el) => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
        if (!items.length) return;
        const first = items[0], last = items[items.length - 1];
        const active = document.activeElement;
        if (e.shiftKey && (active === first || !panel.contains(active))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (active === last || !panel.contains(active))) {
          e.preventDefault();
          first.focus();
        }
      };
      document.addEventListener('mousedown', outside);
      document.addEventListener('keydown', onKeydown, true);

      // Поиск и подключение обновляют открытую панель независимо от страницы, где сохранён ключ.
      const offClip = Clip.onChange(() => panel.isConnected && !panel.classList.contains('hidden') && settings().bg === 'clip' && renderPanel());
      const onYoutube = (event) => {
        youtubeRevision += 1;
        youtubeConnected = event.detail?.unavailable ? 'error' : Boolean(event.detail?.hasKey);
        if (panel.isConnected && !panel.classList.contains('hidden') && settings().bg === 'clip') {
          panel.scrollTop = 0;
          renderPanel();
        }
      };
      window.addEventListener('zg:youtube', onYoutube);
      refreshYoutubeConnection();

      panel.addEventListener('click', async (e) => {
        const close = e.target.closest('[data-vclose]');
        if (close) {
          setPanelOpen(false, true);
          return;
        }
        const s = settings();
        const pref = e.target.closest('[data-vpref]');
        if (pref) {
          Clip.setPreference(pref.dataset.vpref, !Clip.pref(pref.dataset.vpref));
          renderPanel();
          return;
        }
        const qb = e.target.closest('[data-vclipq]');
        if (qb) {
          if (qb.dataset.vclipq !== Clip.quality) {
            Clip.setQuality(qb.dataset.vclipq);
            toast(qb.dataset.vclipq === 'auto' ? 'Качество клипа: автоматически' : `Качество клипа: ${qb.textContent}`, { iconName: 'check', ms: 1600 });
          }
          renderPanel();
          return;
        }
        const choice = e.target.closest('[data-vpick]');
        if (choice) {
          await Clip.chooseVersion(choice.dataset.vpick);
          return;
        }
        const cb = e.target.closest('[data-vclip]');
        if (cb) {
          const a = cb.dataset.vclip;
          if (a === 'local') await Clip.chooseFile();
          else if (a === 'unlink') await Clip.unlinkFile();
          else if (a === 'retry') Clip.retryVideo();
          else if (a === 'original') {
            return watchOriginal();
          }
          else if (a === 'reset-search') Clip._search = Clip.variants = null;
          else if (a === 'query') {
            const t = Player.current;
            if (!t) return toast('Сначала выберите трек');
            const query = await modal({ title: 'Найти клип', text: 'Укажите исполнителя, название или версию. Текущий клип останется до выбора нового.', input: Clip.variants?.query || [t.artists?.[0]?.title, t.title].filter(Boolean).join(' '), okText: 'Искать' });
            if (!query || t !== Player.current) return;
            await Clip.searchVersions(query);
          } else if (a === 'auto') {
            Clip.setAuto(!Clip.auto);
            if (Clip.auto && Player.current) {
              // включили — сразу подстраиваем текущий трек (если для него ещё нет замера)
              if (!Clip.autoInfo) Clip.requestSync(Player.current.id);
              if (Clip.local && !Clip.autoInfo) toast('Сравниваем звуковую дорожку файла с треком');
              else if (!Clip.autoInfo) toast(`Автосинхронизация: звук ненадолго пойдёт из клипа${Clip.pref('clipRestart') ? ', потом трек начнётся сначала' : ', позиция трека сохранится'}`, { iconName: 'sparkle', ms: 3200 });
            }
          } else if (a.startsWith('mode-')) await Clip.setSyncMode(a.slice(5));
          else if (a === 'recal') Clip.calibrate(true);
          else if (a === 'next') await Clip.next();
          else if (a === 'research') await Clip.resolve(true);
          else if (a === 'minus') await Clip.shift(e.shiftKey ? -0.05 : -0.5);
          else if (a === 'plus') await Clip.shift(e.shiftKey ? 0.05 : 0.5);
          else if (a === 'open' && Clip.info) window.zvuk.openZvuk(`https://www.youtube.com/watch?v=${Clip.info.id}`);
          else if (a === 'retry-connection') {
            await refreshYoutubeConnection();
            return;
          } else if (a === 'settings') {
            setPanelOpen(false);
            App.navigate('settings', { focus: 'youtube' });
            return;
          } else if (a === 'link') {
            const trackId = Player.current?.id;
            if (trackId == null) return toast('Сначала выберите трек');
            const url = await modal({ title: 'Ссылка на клип', text: 'Вставьте ссылку на ролик YouTube для этого трека — приложение запомнит её.', input: '', okText: 'Показать' });
            if (panel.isConnected && !panel.classList.contains('hidden') && document.activeElement === document.body) (panel.querySelector('[data-vclip="link"]') || panel.querySelector('[data-vclose]'))?.focus({ preventScroll: true });
            if (!url) return;
            await Clip.setLink(url, trackId);
          }
          renderPanel();
          return;
        }
        const response = e.target.closest('[data-vresponse]');
        if (response && !response.disabled) {
          s.sensitivity = Number(response.dataset.vresponse);
          handle.set({ sensitivity: s.sensitivity });
          syncResponse(s.sensitivity);
          save();
          return;
        }
        const b = e.target.closest('[data-vk], [data-vfile], [data-vclear], [data-vtoggle]');
        if (!b) return;
        if (b.dataset.vk) {
          s[b.dataset.vk] = b.dataset.vv;
          // Выбор стиля запоминается отдельно: поездка в клип не должна его стирать.
          if (b.dataset.vk === 'style') {
            s.styleUser = s.style;
            canvas.dataset.vizStyle = s.style;
            if (video && s.style !== 'impact') video.style.transform = video.style.filter = '';
            handle.set(vizOpts(s, centerFn));
          }
          // выбрали «Картинку»/«Видео», а файла ещё нет — сразу предлагаем выбрать
          if (b.dataset.vk === 'bg' && (b.dataset.vv === 'image' || b.dataset.vv === 'video')) {
            const key = b.dataset.vv === 'video' ? 'vizVideo' : 'vizImage';
            if (!Custom.media[key]) await Custom.pickMedia(key, b.dataset.vv === 'video' ? 'video' : 'image');
          }
        } else if (b.dataset.vfile) {
          await Custom.pickMedia(b.dataset.vfile, b.dataset.vfile === 'vizVideo' ? 'video' : 'image');
        } else if (b.dataset.vclear) {
          await Custom.clearMedia(b.dataset.vclear);
        } else if (b.dataset.vtoggle) {
          s[b.dataset.vtoggle] = !s[b.dataset.vtoggle];
        }
        save();
        renderMedia();
        renderPanel();
      });
      panel.addEventListener('input', (e) => {
        const r = e.target.closest('[data-vr]');
        if (!r) return;
        const s = settings();
        const value = parseFloat(r.value);
        if (!Number.isFinite(value)) return;
        s[r.dataset.vr] = value;
        updateRangeFill(r);
        if (r.dataset.vr === 'sensitivity') {
          handle.set({ sensitivity: value });
          syncResponse(value);
        }
        if (r.dataset.vr === 'dim') {
          shade.style.background = `rgba(0,0,0,${(value / 100).toFixed(2)})`;
          const output = panel.querySelector('[data-vvalue="dim"]');
          if (output) {
            output.value = `${value}%`;
            output.textContent = `${value}%`;
          }
        }
        save();
      });

      renderMedia();
      return {
        setTrack() {
          const bg = settings().bg;
          if (kind === 'tab' && (bg === 'cover' || bg === 'clip')) renderMedia();
          else if (kind === 'tab' && !media.innerHTML) renderMedia();
        },
        destroy() {
          videoLife.abort();
          foreground.disconnect();
          video?.pause();
          video = null;
          handle.stop();
          clearTimeout(closeTimer);
          offClip();
          window.removeEventListener('zg:youtube', onYoutube);
          if (clip) clip.detach();
          clip = null;
          document.removeEventListener('mousedown', outside);
          document.removeEventListener('keydown', onKeydown, true);
          host.classList.remove('vz-panel-open');
          for (const button of host.querySelectorAll('#liquidSettings, #liquidClipEmpty')) {
            if (button.getAttribute('aria-controls') === panelId) {
              button.removeAttribute('aria-controls');
              button.removeAttribute('aria-expanded');
            }
          }
          gear.remove();
          panel.remove();
          layer.querySelectorAll('.vz-media, .vz-shade, .vz-canvas').forEach((x) => x.remove());
        },
      };
    },
  };

  window.VizScene = VizScene;
})();
