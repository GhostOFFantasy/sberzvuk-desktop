'use strict';
/* Кастомизация интерфейса: фон, цвета, стекло, форма, масштаб, шрифт */
(function () {
  // Метка перехода на «Жидкое стекло»: существующие пользователи получают его один раз в этом обновлении.
  const LIQUID_MIGRATION = 'liquid-default-1';

  const DEFAULTS = {
    accentMode: 'cover', // cover — из обложки, auto — фирменная тема, fixed — свой цвет
    liquidMigration: LIQUID_MIGRATION,
    accent: '#ace8d0',
    bgMode: 'cover', // cover | image | video | gradient
    gradient: 'aurora',
    bgBlur: 24,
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
    homeBackdrop: 'tape', // tape | nova | mix
    homeBackdropVersion: 3,
    homePrism: false, // «Изнанка обложки» поверх выбранного фона
    design: 'agata', logoStyle: 'color', agataAccent: 'auto', liquidAccent: null,
    liquidRefraction: true, // преломление кромки стекла (только «Жидкое стекло»)
    liquidScene: 'cover', // cover | visualizer | clip — режим только для Liquid Glass
    seekStyle: 'line', // line | glow | wave | liquid
    seekColor: 'white', // white | accent | rainbow
    seekHeight: 5,
    seekThumb: 'hover', // hover | always | never
    seekBeat: false,
  };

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
        design: saved?.design === 'liquid' ? 'liquid' : 'agata',
        agataAccent: saved?.agataAccent || saved?.sugarAccent || 'auto',
        liquidMigration: LIQUID_MIGRATION };
      delete this.s.sugarAccent;
      if (this.s.design === 'agata' && !saved?.accentMode) this.s.accentMode = this.s.agataAccent;
      // У старых профилей «mix» был и выбором, и значением по умолчанию.
      // При обновлении предлагаем кассету, затем всегда сохраняем ручной выбор.
      const newBackdrop = saved && saved.homeBackdropVersion !== DEFAULTS.homeBackdropVersion;
      if (newBackdrop || !['mix','tape','nova'].includes(this.s.homeBackdrop)) {
        this.s.homeBackdrop = DEFAULTS.homeBackdrop;
        this.s.homePrism = false;
        this.s.homeBackdropVersion = DEFAULTS.homeBackdropVersion;
      }
      this.s.homeBackdropVersion=DEFAULTS.homeBackdropVersion;
      if (saved && (newBackdrop || saved.design !== this.s.design || saved.liquidMigration !== LIQUID_MIGRATION)) {
        window.zvuk.settings.set({ custom: this.s });
      }
      this.media = settings.mediaUrls || {};
      this.apply();
    },

    set(patch, save = true) {
      if ('homeBackdrop' in patch) this.s.homePrism = false;
      if (patch.design && patch.design !== this.s.design && !('accentMode' in patch)) {
        // У каждой темы свой режим акцента. Смена стиля не сбрасывает выбор обложки.
        this.s[this.s.design+'Accent'] = this.s.accentMode;
        patch = {...patch,accentMode:this.s[patch.design+'Accent'] || DEFAULTS.accentMode};
      }
      Object.assign(this.s, patch);
      this.apply();
      if (save) window.zvuk.settings.queue({ custom: this.s });
    },

    reset() {
      this.s = { ...DEFAULTS };
      this.apply();
      window.zvuk.settings.set({ custom: this.s });
    },

    _vars: {},
    apply() {
      const s = this.s;
      if (s.design !== 'liquid') s.design = 'agata';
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
      // Размытие панелей «Жидкого стекла» — ползунок «Размытие стекла». Ниже 18px текст под стеклом читается как двойник.
      r.setProperty('--lg-blur-user', Math.min(60, Math.max(18, Number(s.glassBlur) || 0)) + 'px');
      // Прозрачность стекла Liquid Glass: из ползунка в настройках.
      const clarity = Math.min(1, Math.max(0, Number(s.glassClarity ?? 50) / 100));
      const tint = 1 - clarity;
      r.setProperty('--lg-clarity', clarity.toFixed(3));
      r.setProperty('--lg-fill-a', (0.44 + 0.42 * tint).toFixed(3));
      r.setProperty('--lg-fill-strong-a', (0.64 + 0.32 * tint).toFixed(3));
      r.setProperty('--wall-blur', s.bgBlur + 'px');
      r.setProperty('--bg-dim', (s.bgDim / 100).toFixed(2));
      const f = FONTS[s.font] || FONTS.segoe;
      r.setProperty('--font', f.text);
      r.setProperty('--font-display', f.display);
      for (const m of ['cover', 'image', 'video', 'gradient']) b.toggle('bg-mode-' + m, s.bgMode === m);
      b.toggle('no-blobs', !s.blobs);
      b.toggle('compact-sidebar', s.compact);
      b.toggle('reduce-motion', s.reduceMotion);
      b.toggle('mini-viz-on', s.miniViz);
      b.add('design-liquid');
      b.toggle('design-agata',s.design==='agata');
      window.AgataUI?.apply(s.logoStyle);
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
      const wallBg = s.bgMode === 'image' && this.media.wallImage ? `url("${this.media.wallImage}")` : 'none';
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
      // Карта преломления зависит только от геометрии и радиуса стекла.
      const lensKey = [layoutKey,s.glassBlur,s.liquidRefraction,s.bgMode].join('|');
      if (this._lensKey !== lensKey) {
        this._lensKey = lensKey;
        window.LG?.refresh();
      }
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
      this.refreshTheme();
    },
    refreshTheme() {
      const orbital = this.s.design==='agata' ? {accent:'#edc381',accent2:'#c89458',c1:'#56432c',c2:'#423631',c3:'#373743'} : { accent: '#ace8d0', accent2: '#bcb2f4', c1: '#315a50', c2: '#4b456e', c3: '#344554' };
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
      await window.zvuk.media.clear(key);
      this.media[key] = null;
    },
  };

  window.Custom = Custom;
})();
