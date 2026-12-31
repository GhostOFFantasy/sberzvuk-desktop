'use strict';
/* Кастомизация интерфейса: фон, цвета, стекло, форма, масштаб, шрифт */
(function () {
  // Метка перехода на «Жидкое стекло»: существующие пользователи получают его один раз в этом обновлении.
  const LIQUID_MIGRATION = 'liquid-default-1';

  const DEFAULTS = {
    accentMode: 'auto', // auto — фирменная тема, cover — из обложки, fixed — свой цвет
    liquidMigration: LIQUID_MIGRATION,
    accent: '#ace8d0',
    bgMode: 'base', // base | cover | image | video | gradient
    backgroundVersion: 2,
    gradient: 'aurora',
    bgBlur: 24,
    liquidBgBlur: 20, // Слой фона «Жидкого стекла», независимо от размытия панелей.
    bgDim: 30,
    blobs: true,
    glass: 1,
    glassBlur: 30,
    glassClarity: 50, // 100 — максимально прозрачное стекло, 0 — плотное тонированное (только Liquid Glass)
    radius: 28,
    scale: 1,
    font: 'bahn',
    compact: false,
    reduceMotion: false,
    miniViz: true,
    design: 'agata', agataAccent: 'auto', liquidAccent: 'auto', mikuAccent: 'auto',
    liquidRefraction: true, // блики на кромках «Жидкого стекла»
    liquidScene: 'cover', // cover | visualizer | clip — режим только для Liquid Glass
    seekStyle: 'line', // line | glow | wave | liquid
    seekColor: 'white', // white | accent | rainbow
    seekHeight: 5,
    seekThumb: 'hover', // hover | always | never
    seekBeat: false,
  };

  const accentMode = (mode, fallback = DEFAULTS.accentMode) =>
    ['auto','cover','fixed'].includes(mode) ? mode : fallback;
  const backgrounds = ['base','cover','gradient','image','video'];
  const availableBackground = (mode,media) =>
    !backgrounds.includes(mode) || (mode==='image'&&!media.wallImage) || (mode==='video'&&!media.wallVideo)
      ? DEFAULTS.bgMode : mode;
  const blurRadius = (value, fallback) => Number.isFinite(value)
    ? Math.max(0, Math.min(60, Math.round(value))) : fallback;

  const GRADIENTS = {
    aurora: { name: 'Аврора', colors: ['#1fd1a5', '#6d4dff', '#0b6cff'] },
    sunset: { name: 'Закат', colors: ['#ff7e5f', '#ff3d77', '#7b2ff7'] },
    ocean: { name: 'Океан', colors: ['#00c6ff', '#0061ff', '#00e0c7'] },
    forest: { name: 'Лес', colors: ['#2ecc71', '#0f9b8e', '#c3e86a'] },
    neon: { name: 'Неон', colors: ['#ff00d4', '#00f0ff', '#7a00ff'] },
    peach: { name: 'Персик', colors: ['#ffb199', '#ff6a88', '#ffd36e'] },
    candy: { name: 'Конфета', colors: ['#f093fb', '#f5576c', '#4facfe'] },
    graphite: { name: 'Графит', colors: ['#6b7080', '#2b2f38', '#9aa0ad'] },
  };

  const ACCENTS = [
    { name: 'Бирюзовый', value: '#ace8d0', secondary: '#bcb2f4' },
    { name: 'Фиолетовый', value: '#c9b8ff', secondary: '#b8c7ff' },
    { name: 'Небесный', value: '#9ccfff', secondary: '#b8e4ff' },
    { name: 'Розовый', value: '#f4b4cc', secondary: '#ffc4d6' },
    { name: 'Янтарный', value: '#f2d196', secondary: '#ffe0a3' },
    { name: 'Мятный', value: '#8ff0c8', secondary: '#b6f5e0' },
    { name: 'Лайм', value: '#c8f08a', secondary: '#e6f7b8' },
    { name: 'Коралл', value: '#ff9d8a', secondary: '#ffc4b8' },
    { name: 'Алый', value: '#ff7a8a', secondary: '#ffb0ba' },
    { name: 'Пурпур', value: '#e79df0', secondary: '#f6c8f8' },
    { name: 'Индиго', value: '#9aa5ff', secondary: '#c2c8ff' },
    { name: 'Синий', value: '#6fb6ff', secondary: '#a8d4ff' },
    { name: 'Бирюза', value: '#6fe0e0', secondary: '#a8f0f0' },
    { name: 'Золото', value: '#ffd76a', secondary: '#ffe9a8' },
    { name: 'Белый', value: '#f2f5fa', secondary: '#dfe6f2' },
  ];
  const SWATCHES = ACCENTS.map((item) => item.value);

  const FONTS = {
    segoe: { name: 'Segoe UI', text: "'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif", display: "'Segoe UI Variable Display', 'Segoe UI', system-ui, sans-serif" },
    bahn: { name: 'Bahnschrift', text: "'Bahnschrift', 'Segoe UI', sans-serif", display: "'Bahnschrift', 'Segoe UI', sans-serif" },
    trebuchet: { name: 'Trebuchet', text: "'Trebuchet MS', 'Segoe UI', sans-serif", display: "'Trebuchet MS', 'Segoe UI', sans-serif" },
    georgia: { name: 'Georgia', text: "'Segoe UI Variable Text', 'Segoe UI', sans-serif", display: "Georgia, 'Times New Roman', serif" },
  };

  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgbToHsl([r, g, b]) {
    r /= 255;
    g /= 255;
    b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0;
    const l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h *= 60;
    }
    return [h, s, l];
  }
  const hsl = (h, s, l) => `hsl(${Math.round(((h % 360) + 360) % 360)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%)`;

  /** Тема из одного выбранного цвета; готовые пресеты сохраняют точный оттенок. */
  function themeFromColor(hex) {
    const [h, s0] = rgbToHsl(hexToRgb(hex));
    const s = Math.max(0.12, Math.min(0.95, s0));
    const preset = ACCENTS.find((item) => item.value === String(hex).toLowerCase());
    return {
      accent: preset?.value || hsl(h, s, 0.7),
      accent2: preset?.secondary || hsl(h + 38, s, 0.68),
      c1: hsl(h, s, 0.42), c2: hsl(h + 38, s, 0.4), c3: hsl(h - 50, s * 0.9, 0.36),
    };
  }

  const Custom = {
    DEFAULTS,
    GRADIENTS,
    ACCENTS,
    SWATCHES,
    FONTS,
    s: { ...DEFAULTS },
    media: {},
    trackTheme: null,
    theme: null, // тема, которая применена сейчас: «Тема», «Обложка» или «Свой»

    init(settings) {
      const saved = settings.custom || null;
      // У старых профилей метка миграции уже есть, но мог остаться другой стиль.
      this.s = { ...DEFAULTS, ...saved,
        design: ['liquid','miku'].includes(saved?.design) ? saved.design : 'agata',
        agataAccent: accentMode(saved?.agataAccent ?? saved?.sugarAccent),
        mikuAccent: accentMode(saved?.mikuAccent),
        liquidAccent: accentMode(saved?.liquidAccent),
        liquidMigration: LIQUID_MIGRATION };
      delete this.s.sugarAccent;
      delete this.s.logoStyle;
      if (typeof this.s.accent !== 'string' || !/^#[0-9a-f]{6}$/i.test(this.s.accent)) this.s.accent = DEFAULTS.accent;
      this.media = settings.mediaUrls || {};
      // Один раз переключаем старые профили на «Базовый», включая версию с
      // первым вариантом переключателя. Сами файлы и параметры фона остаются.
      this.s.bgMode = (saved?.backgroundVersion ?? 0) < DEFAULTS.backgroundVersion
        ? DEFAULTS.bgMode : availableBackground(this.s.bgMode,this.media);
      this.s.backgroundVersion = DEFAULTS.backgroundVersion;
      if (!Object.hasOwn(GRADIENTS, this.s.gradient)) this.s.gradient = DEFAULTS.gradient;
      const current = this.s.design + 'Accent';
      this.s.accentMode = accentMode(saved?.accentMode, this.s[current]);
      this.s[current] = this.s.accentMode;
      this.s.bgBlur = blurRadius(saved?.bgBlur, DEFAULTS.bgBlur);
      // Для старых фото и видео переносим прежнее размытие до смены режима.
      const media = ['image','video'].includes(saved?.bgMode);
      const customMediaBlur = media && this.s.bgBlur !== DEFAULTS.bgBlur;
      this.s.liquidBgBlur = blurRadius(saved?.liquidBgBlur, customMediaBlur ? this.s.bgBlur : DEFAULTS.liquidBgBlur);
      // Оформление главной теперь выбирается отдельно в каждом профиле.
      delete this.s.homeBackdrop;
      delete this.s.homeBackdropVersion;
      delete this.s.homePrism;
      if (saved && (saved.design !== this.s.design || saved.liquidMigration !== LIQUID_MIGRATION ||
        saved.bgMode !== this.s.bgMode || saved.backgroundVersion !== this.s.backgroundVersion)) {
        window.zvuk.settings.set({ custom: this.s });
      }
      this.apply();
    },

    set(patch, save = true) {
      const previous = this.s.design;
      Object.assign(this.s, patch);
      if ('bgMode' in patch) this.s.bgMode = availableBackground(this.s.bgMode,this.media);
      if (!['liquid','miku'].includes(this.s.design)) this.s.design = 'agata';
      const current = this.s.design + 'Accent';
      if (previous !== this.s.design || 'accentMode' in patch) {
        this.s.accentMode = accentMode(patch.accentMode, accentMode(this.s[current]));
        this.s[current] = this.s.accentMode;
      }
      const keys = Object.keys(patch);
      for (const key of ['liquidBgBlur','bgBlur']) {
        if (key in patch) this.s[key] = blurRadius(patch[key], DEFAULTS[key]);
      }
      // При перетаскивании ползунка не трогаем шрифт, раскладку, плеер и видео.
      if (keys.length===1 && (keys[0]==='liquidBgBlur' || keys[0]==='bgBlur')) this.applyWallBlur();
      else this.apply();
      if (save) window.zvuk.settings.queue({ custom: this.s });
    },

    get wallBlur() {
      return this.s.design === 'liquid' ? this.s.liquidBgBlur : this.s.bgBlur;
    },
    applyWallBlur() {
      const bg = document.getElementById('bg');
      const radius = this.wallBlur + 'px';
      if (bg && bg.style.getPropertyValue('--wall-blur') !== radius) bg.style.setProperty('--wall-blur', radius);
    },

    reset() {
      this.s = { ...DEFAULTS };
      this.apply();
      window.zvuk.settings.set({ custom: this.s });
    },

    _vars: {},
    apply() {
      const s = this.s;
      if (!['liquid','miku'].includes(s.design)) s.design = 'agata';
      const root = document.documentElement.style;
      const b = document.body.classList;
      // Переменные на корне меняем только если значение другое: любое изменение там
      // заставляет пересчитать стили всей страницы (это и тормозило сворачивание панели)
      const r = {
        setProperty: (k, v) => {
          v = String(v);
          if (this._vars[k] === v) return;
          this._vars[k] = v;
          root.setProperty(k, v);
        },
        removeProperty: (k) => {
          if (!(k in this._vars)) return;
          delete this._vars[k];
          root.removeProperty(k);
        },
      };
      r.setProperty('--radius', s.radius + 'px');
      r.setProperty('--glass-k', s.glass);
      r.setProperty('--glass-blur', s.glassBlur + 'px');
      r.setProperty('--lg-blur-user', Math.min(60, Math.max(0, Number(s.glassBlur) || 0)) + 'px');
      // Прозрачность стекла Liquid Glass: из ползунка в настройках.
      const clarity = Math.min(1, Math.max(0, Number(s.glassClarity ?? 50) / 100));
      const tint = 1 - clarity;
      r.setProperty('--lg-clarity', clarity.toFixed(3));
      r.setProperty('--lg-fill-a', (0.44 + 0.42 * tint).toFixed(3));
      r.setProperty('--lg-fill-strong-a', (0.64 + 0.32 * tint).toFixed(3));
      this.applyWallBlur();
      r.setProperty('--bg-dim', (s.bgDim / 100).toFixed(2));
      const f = FONTS[s.font] || FONTS.segoe;
      r.setProperty('--font', f.text);
      r.setProperty('--font-display', f.display);
      for (const m of backgrounds) b.toggle('bg-mode-' + m, s.bgMode === m);
      b.toggle('no-blobs', !s.blobs);
      b.toggle('compact-sidebar', s.compact);
      b.toggle('reduce-motion', s.reduceMotion);
      b.toggle('mini-viz-on', s.miniViz);
      b.add('design-liquid'); // Shared desktop layout, independent from the selected material.
      document.body.dataset.skin=s.design;
      b.toggle('design-agata',s.design==='agata');
      window.AgataUI?.apply(s.design);
      window.AppIcons?.theme(s.design);
      b.toggle('lg-rich-bg', s.bgMode === 'image' || s.bgMode === 'video');
      for (const st of ['line', 'glow', 'wave', 'liquid']) b.toggle('seek-style-' + st, s.seekStyle === st);
      for (const col of ['white', 'accent', 'rainbow']) b.toggle('seek-color-' + col, s.seekColor === col);
      for (const th of ['hover', 'always', 'never']) b.toggle('seek-thumb-' + th, s.seekThumb === th);
      b.toggle('seek-beat', Boolean(s.seekBeat));
      r.setProperty('--seek-h', s.seekHeight + 'px');
      r.setProperty('--seek-user-h', s.seekHeight + 'px');
      const seekKey = this.seekClasses();
      if (this._seekKey !== seekKey) {
        this._seekKey = seekKey;
        this.styleSeek(document.querySelectorAll('.slider.seek:not(.demo)'));
      }
      // Цвета пятен фона: из темы или из выбранного градиента
      if (s.bgMode === 'gradient') {
        const g = (GRADIENTS[s.gradient] || GRADIENTS.aurora).colors;
        r.setProperty('--b1', g[0]);
        r.setProperty('--b2', g[1]);
        r.setProperty('--b3', g[2]);
      } else {
        r.removeProperty('--b1');
        r.removeProperty('--b2');
        r.removeProperty('--b3');
      }
      // Свои обои
      const wall = document.getElementById('bgWall');
      const vid = document.getElementById('bgVideo');
      const wallBg = s.bgMode === 'image' && this.media.wallImage ? `url("${this.media.wallImage}")` : '';
      if (wall && this._wallBg !== wallBg) {
        this._wallBg = wallBg;
        wall.style.backgroundImage = wallBg;
      }
      if (vid) {
        const want = s.bgMode === 'video' && this.media.wallVideo ? this.media.wallVideo : '';
        if (want && vid.getAttribute('src') !== want) {
          vid.src = want;
          if (!document.hidden && !document.body.matches('.win-hidden,.np-open,.recap-film-open')) vid.play().catch(() => {});
        } else if (!want && vid.getAttribute('src')) {
          vid.removeAttribute('src');
          vid.load();
        }
      }
      this.refreshTheme();
      // масштаб и раскладка меняются редко — не трогаем их без необходимости
      const layoutKey = `${s.scale}|${s.compact}|${s.radius}|${s.font}|${s.design}`;
      if (this._layoutKey !== layoutKey) {
        if (this._zoom !== s.scale) window.zvuk.setZoom(s.scale);
        this._zoom = s.scale;
        this._layoutKey = layoutKey;
        clearTimeout(this._rt);
        this._rt = setTimeout(() => window.dispatchEvent(new Event('resize')), 60);
      }
      window.LiquidPlayer?.themeChanged('liquid');
      b.toggle('glass-rim',s.design==='liquid' && !!s.liquidRefraction);
    },

    /** Классы оформления полосы времени (стиль, цвет, ползунок). */
    seekClasses(st = this.s.seekStyle, col = this.s.seekColor, th = this.s.seekThumb) {
      return `st-${st} sc-${col} th-${th}`;
    },
    styleSeek(list, st, col, th) {
      for (const el of list) {
        if (!el) continue;
        el.className = el.className.replace(/\b(st|sc|th)-\w+\b/g, '').replace(/\s+/g, ' ').trim() + ' ' + this.seekClasses(st, col, th);
      }
    },

    /** Тема текущего трека: палитра обложки. Применяется в режиме «Обложка». */
    setTrackTheme(t) {
      this.trackTheme = t;
      // Cover colours follow the track even if the user fixed the accent.
      const bg = document.getElementById('bg');
      if (bg) for (const k of ['c1','c2','c3']) {
        const name = '--track-' + k;
        if (t?.[k]) bg.style.setProperty(name,t[k]);
        else bg.style.removeProperty(name);
      }
      this.refreshTheme();
    },
    refreshTheme() {
      const orbital = {
        agata:{accent:'#edc381',accent2:'#c89458',c1:'#56432c',c2:'#423631',c3:'#373743'},
        liquid:{accent:'#b6f3e7',accent2:'#e3cbff',c1:'#276259',c2:'#583c62',c3:'#324358'},
        miku:{accent:'#54f0dc',accent2:'#ff77ac',c1:'#11474a',c2:'#362040',c3:'#142c38'},
      }[this.s.design];
      const mode = this.s.accentMode;
      // «Тема» — фирменные цвета, «Обложка» — цвет играющей песни, «Свой» — выбранный вручную.
      const t = mode === 'fixed' ? themeFromColor(this.s.accent)
        : mode === 'cover' ? (this.trackTheme || orbital)
        : orbital;
      const key = JSON.stringify([this.s.design, t]);
      if (key === this._themeKey) return; // та же тема — не трогаем стили страницы
      this._themeKey = key;
      this.theme = t;
      applyTheme(t);
    },

    async pickMedia(key, kind) {
      try {
        const url = await window.zvuk.media.pick(key, kind);
        if (url) this.media[key] = url;
        return url;
      } catch (e) {
        toast('Не удалось открыть файл: ' + e.message, { error: true });
        return null;
      }
    },
    async clearMedia(key) {
      try {
        if (await window.zvuk.media.clear(key) === false) throw Error();
        this.media[key] = null;
        const mode = key === 'wallImage' ? 'image' : key === 'wallVideo' ? 'video' : null;
        if (mode && this.s.bgMode === mode) this.set({bgMode: DEFAULTS.bgMode});
        return true;
      } catch {
        toast('Не удалось убрать файл. Попробуйте ещё раз.', { error: true });
        return false;
      }
    },
  };

  window.Custom = Custom;
})();
