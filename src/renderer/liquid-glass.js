'use strict';
/* Zvuk Nova · Liquid Glass — преломление кромки в реальном времени.
   Каждой стеклянной панели выдаётся собственный SVG-фильтр: карта смещения строится
   под её размер и радиус. Тело панели остаётся матовым, а кромка — резкой и преломлённой:
   под стеклом видно, что именно лежит под ним, и как оно изгибается у края.
   Работает только в теме «Жидкое стекло» и только при включённом преломлении. */
(function () {
  const NS = 'http://www.w3.org/2000/svg';
  /* Панели, которые получают линзу. Мелкие кнопки остаются на обычном размытии. */
  const GLASS = [
    '.titlebar', '#sidePanel',
    '.ctx', '.suggest', '.modal', '.modal-card', '.wn', '.clip-offer', '.vz-panel', '.np-eq',
    '.pulse-dialog', '.pulse-panel', '.toast', '.upd-banner', '.telegram-update-note',
    '#nowPlaying .lg-scene-tabs', '#nowPlaying .lg-queue', '#nowPlaying .lg-sync', '#nowPlaying .np-close',
    '#nowPlaying .lg-bar',
    '#nowPlaying .lg-track-card',
    '#nowPlaying #sidePanel.liquid-inline-queue',
  ];
  // An occluded/minimized window keeps its filter IDs and displacement maps.
  // Destroying and recreating them produced several different frames on restore.
  const suspended = () => document.hidden || document.body?.matches('.win-hidden,.doc-hidden,.window-resizing');
  /* Мягкая пауза: под стеклом движется контент (прокрутка, переход между страницами).
     Линза — самый дорогой кадр, поэтому на это время остаётся обычное размытие. */
  const SOFT = ['ui-scrolling', 'ui-nav-transition'];

  const supported = (() => {
    try { return typeof CSS !== 'undefined' && CSS.supports('backdrop-filter', 'url(#x) blur(2px)'); } catch { return false; }
  })();

  const items = new Map();
  /* Направление и сила линзы: подбирались по кадрам, менять без проверки нельзя. */
  const tune = { dir: -1, band: 0.22, min: 16, max: 64, scale: 2.2, rim: 4.5 };
  let host = null;
  let uid = 0;
  let scanTimer = 0;
  let refreshTimer = 0;

  function ensureHost() {
    if (host && host.isConnected) return host;
    host = document.createElementNS(NS, 'svg');
    host.setAttribute('width', '0');
    host.setAttribute('height', '0');
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
    host.appendChild(document.createElementNS(NS, 'defs'));
    document.body.appendChild(host);
    return host;
  }

  /** Карты одинакового размера переиспользуются: генерация PNG — самый дорогой шаг при открытии панели. */
  const mapCache = new Map();
  /** Карта смещения: R и G — сдвиг по осям, B — вес кромки (0 в центре, 255 у самого края). */
  function mapUrl(w, h, r, band, dir) {
    const cacheKey = w + 'x' + h + ':' + r.toFixed(2) + ':' + band.toFixed(2) + ':' + dir;
    const cached = mapCache.get(cacheKey);
    if (cached) return cached;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    // Всё изображение записываем из массива и сразу читаем обратно в PNG.
    // Храним карту в памяти, чтобы экспорт не ждал окончания отрисовки GPU.
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const image = ctx.createImageData(w, h);
    const data = image.data;
    const hw = w / 2;
    const hh = h / 2;
    const rad = Math.max(0, Math.min(r, hw, hh));
    const innerX = hw - rad;
    const innerY = hh - rad;
    for (let y = 0; y < h; y++) {
      const py = y + 0.5 - hh;
      const ay = Math.abs(py);
      const qy = Math.max(ay - innerY, 0);
      for (let x = 0; x < w; x++) {
        const px = x + 0.5 - hw;
        const ax = Math.abs(px);
        const qx = Math.max(ax - innerX, 0);
        const corner = qx > 0 || qy > 0;
        const length = corner ? Math.sqrt(qx*qx+qy*qy) : 0;
        const inside = corner ? rad - length : Math.min(hw - ax, hh - ay);
        const i = (y * w + x) * 4;
        let t = 1 - inside / band;
        if (t <= 0) {
          data[i] = 128; data[i + 1] = 128; data[i + 2] = 0; data[i + 3] = 255;
          continue;
        }
        if (t > 1) t = 1;
        const weight = t * t * (3 - 2 * t);
        let nx = 0;
        let ny = 0;
        if (corner) {
          const len = length || 1;
          nx = (qx / len) * Math.sign(px);
          ny = (qy / len) * Math.sign(py);
        } else if (hw - ax < hh - ay) nx = Math.sign(px);
        else ny = Math.sign(py);
        data[i] = 128 + 127 * nx * weight * dir;
        data[i + 1] = 128 + 127 * ny * weight * dir;
        data[i + 2] = Math.round(255 * weight);
        data[i + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
    const url = canvas.toDataURL('image/png');
    if (mapCache.size >= 48) mapCache.delete(mapCache.keys().next().value);
    mapCache.set(cacheKey, url);
    return url;
  }

  function node(name, attrs) {
    const el = document.createElementNS(NS, name);
    for (const key in attrs) el.setAttribute(key, attrs[key]);
    return el;
  }

  /** Фильтр: сдвиг фона → размытие тела и резкая кромка → сборка по весу кромки. */
  function buildFilter(id) {
    const filter = node('filter', { id, x: 0, y: 0, width: '100%', height: '100%', 'color-interpolation-filters': 'sRGB' });
    const img = node('feImage', { x: 0, y: 0, width: '100%', height: '100%', preserveAspectRatio: 'none', result: 'map' });
    const disp = node('feDisplacementMap', { in: 'SourceGraphic', in2: 'map', xChannelSelector: 'R', yChannelSelector: 'G', result: 'disp' });
    const rim = node('feGaussianBlur', { in: 'disp', stdDeviation: String(tune.rim), result: 'rim' });
    const soft = node('feGaussianBlur', { in: 'disp', stdDeviation: '22', result: 'soft' });
    const band = node('feColorMatrix', { in: 'map', type: 'matrix', values: '0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0 0', result: 'band' });
    const rimBand = node('feComposite', { in: 'rim', in2: 'band', operator: 'in', result: 'rimBand' });
    const softRest = node('feComposite', { in: 'soft', in2: 'band', operator: 'out', result: 'softRest' });
    const out = node('feComposite', { in: 'rimBand', in2: 'softRest', operator: 'over' });
    filter.append(img, disp, rim, soft, band, rimBand, softRest, out);
    return { filter, img, disp, rim, soft };
  }

  function baseFilter(el) {
    const value = getComputedStyle(el).getPropertyValue('--lg-bf').trim();
    return value || 'blur(22px) saturate(1.6) brightness(1.06)';
  }

  /** Границы функции с учётом вложенных скобок: blur(calc(22px + 8px)) нельзя резать по первой «)». */
  function spanOf(base, at) {
    let depth = 0;
    for (let i = at + 4; i < base.length; i++) {
      if (base[i] === '(') depth++;
      else if (base[i] === ')') { depth--; if (!depth) return i; }
    }
    return base.length - 1;
  }
  /** Длина из выражения: 22px, calc(22px + 8px), var(--lg-blur, 22px). */
  function lengthOf(text) {
    let total = 0;
    let found = false;
    const re = /([+-]?)\s*([\d.]+)px/g;
    let m;
    while ((m = re.exec(text))) { total += (m[1] === '-' ? -1 : 1) * parseFloat(m[2]); found = true; }
    return found ? total : NaN;
  }
  /** Размытие уходит внутрь фильтра, поэтому кромка остаётся резкой. */
  function splitBase(base) {
    const lower = base.toLowerCase();
    const at = lower.indexOf('blur(');
    let blur = 22;
    let rest = base;
    if (at >= 0) {
      const end = spanOf(base, at);
      const value = lengthOf(base.slice(at + 5, end));
      if (Number.isFinite(value)) blur = Math.max(0, Math.min(80, value));
      rest = (base.slice(0, at) + ' ' + base.slice(end + 1)).replace(/\s+/g, ' ').trim();
    }
    return { blur, rest };
  }

  function clearStyle(el) {
    el.style.removeProperty('-webkit-backdrop-filter');
    el.style.removeProperty('backdrop-filter');
  }

  /** Браузер не подставляет var() в значение переменной, поэтому размытие спрашиваем у него через пробник. */
  function resolveBlur(el, base) {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:absolute;width:1px;height:1px;opacity:0;pointer-events:none';
    probe.style.setProperty('backdrop-filter', base);
    el.appendChild(probe);
    const value = getComputedStyle(probe).backdropFilter || '';
    probe.remove();
    const match = /blur\(([\d.]+)px\)/.exec(value);
    return match ? parseFloat(match[1]) : NaN;
  }

  function apply(item) {
    if (!item.key) return;
    const base = baseFilter(item.el);
    /* --lg-bf: none — панели не нужен фон под стеклом (например, над уже размытой обложкой). */
    if (!base || base === 'none') { clearStyle(item.el); return; }
    /* Мягкая пауза: то же размытие, но без SVG-линзы — втрое дешевле на кадр. */
    if (item.mode === 'plain') {
      item.el.style.setProperty('-webkit-backdrop-filter', base);
      item.el.style.setProperty('backdrop-filter', base);
      return;
    }
    const parts = splitBase(base);
    // Значение в px (включая сумму px) уже разобрано без принудительного Layout.
    const resolved = /^blur\(\s*(?:[\d.]+px|calc\(\s*[\d.]+px\s*[+-]\s*[\d.]+px\s*\))\s*\)/i.test(base)
      ? parts.blur : resolveBlur(item.el, base);
    if (Number.isFinite(resolved)) parts.blur = Math.max(0, Math.min(80, resolved));
    item.soft.setAttribute('stdDeviation', String(parts.blur));
    const value = 'url(#' + item.id + ')' + (parts.rest ? ' ' + parts.rest : '');
    item.el.style.setProperty('-webkit-backdrop-filter', value);
    item.el.style.setProperty('backdrop-filter', value);
  }

  function build(item) {
    if (suspended()) { item.pending = true; return; }
    item.pending = false;
    const rect = item.el.getBoundingClientRect();
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);
    if (w < 12 || h < 12) {
      if (item.key) { item.key = ''; clearStyle(item.el); }
      return;
    }
    if (baseFilter(item.el) === 'none') {
      if (item.key) clearStyle(item.el);
      item.key = '';
      return;
    }
    const radius = parseFloat(getComputedStyle(item.el).borderTopLeftRadius) || 0;
    const band = Math.max(tune.min, Math.min(tune.max, Math.min(w, h) * tune.band));
    const key = w + 'x' + h + ':' + Math.round(radius) + ':' + Math.round(band);
    if (item.key === key) {
      if (item.refreshStyle) apply(item);
      item.refreshStyle = false;
      return;
    }
    item.refreshStyle = false;
    item.key = key;
    /* Крупные панели считаем в половинном разрешении: карта растягивается без искажения пропорций. */
    const scale = Math.min(1, Math.sqrt(360000 / (w * h)));
    const mw = Math.max(12, Math.round(w * scale));
    const mh = Math.max(12, Math.round(h * scale));
    item.img.setAttribute('href', mapUrl(mw, mh, radius * scale, band * scale, tune.dir));
    /* Сдвиг не должен выносить выборку за пределы панели: иначе у кромки появится пустота. */
    const shift = Math.max(2, Math.min(Math.round(band * tune.scale), Math.round(Math.min(w, h) / 2) - 1));
    item.disp.setAttribute('scale', String(shift));
    item.rim.setAttribute('stdDeviation', String(tune.rim));
    apply(item);
  }

  function scheduleBuild(item) {
    clearTimeout(item.timer);
    item.timer = setTimeout(() => build(item), 110);
  }

  const observer = typeof ResizeObserver === 'function'
    ? new ResizeObserver((entries) => {
      for (const entry of entries) {
        const item = items.get(entry.target);
        if (item) scheduleBuild(item);
      }
    })
    : null;

  // The floating dock is deliberately independent of the page backing.
  const modeFor = () => soft() ? 'plain' : 'lens';
  function attach(el) {
    const id = 'lgf' + (++uid);
    const parts = buildFilter(id);
    ensureHost().firstChild.appendChild(parts.filter);
    const item = { el, id, filter: parts.filter, img: parts.img, disp: parts.disp, rim: parts.rim, soft: parts.soft, key: '', timer: 0, mode: modeFor(el) };
    items.set(el, item);
    if (observer) observer.observe(el);
    else build(item);
  }

  function detach(el, item) {
    clearTimeout(item.timer);
    observer?.unobserve(el);
    clearStyle(el);
    item.filter.remove();
    items.delete(el);
  }

  function active() {
    const body = document.body;
    if (!body || !supported) return false;
    if (!body.classList.contains('design-liquid')) return false;
    if (window.Custom && Custom.s.liquidRefraction === false) return false;
    return !body.classList.contains('perf-eco');
  }

  function soft() {
    return SOFT.some((name) => document.body.classList.contains(name));
  }

  const glassSelector = GLASS.join(',');
  function scan() {
    if (!document.body || suspended()) return;
    const on = active();
    const seen = new Set();
    if (on) {
      for (const el of document.querySelectorAll(glassSelector)) {
        seen.add(el);
        if (!items.has(el)) attach(el);
      }
    }
    for (const [el, item] of [...items]) {
      if (!on || !el.isConnected || !seen.has(el)) { detach(el, item); continue; }
      if (item.pending) scheduleBuild(item);
      const mode = modeFor(el);
      if (item.mode !== mode) { item.mode = mode; apply(item); }
    }
  }

  function scheduleScan() {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(scan, 140);
  }

  /** Смена оформления не требует заново загружать карту того же размера. */
  function refresh() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      scan();
      for (const item of items.values()) {
        clearTimeout(item.timer);
        item.refreshStyle = true;
        build(item);
      }
    }, 90);
  }

  let scrollTimer = 0;
  function onScroll(event) {
    const body = document.body;
    if (!body || suspended()) return;
    // Automatic lyric/queue scrolling and marquee text do not move the page
    // behind the dock. Avoid toggling a global class on every such event.
    const scroller = document.getElementById('scroller');
    if (event.target !== document && event.target !== scroller &&
        !(scroller?.contains(event.target) && event.target.matches?.('.shelf'))) return;
    if (!body.classList.contains('ui-scrolling')) body.classList.add('ui-scrolling');
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => body.classList.remove('ui-scrolling'), 180);
  }

  function start() {
    scan();
    // Таймер трека и другие текстовые обновления не меняют набор панелей.
    // Если продлевать задержку и для них, новая панель может остаться без фильтра.
    new MutationObserver(records => {
      for (const record of records) {
        // Строки списков и сам SVG-фильтр никогда не создают стеклянных панелей.
        if (record.target === host || host?.contains(record.target) ||
            record.target.classList?.contains('virtualized') || record.target.id === 'spItems') continue;
        for (const node of record.addedNodes) if (node.nodeType === 1) return scheduleScan();
        for (const node of record.removedNodes) if (node.nodeType === 1) return scheduleScan();
      }
    }).observe(document.body, { childList: true, subtree: true });
    new MutationObserver(scheduleScan).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    // ResizeObserver handles sizing. A viewport event alone need not reset all lenses.
    /* Прокрутка ловится в фазе перехвата: событие scroll не всплывает, а скроллеров в окне несколько. */
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  }

  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start, { once: true });

  window.LG = {
    refresh,
    scan,
    supported,
    count: () => items.size,
    /* Отладка: сменить параметры линзы на лету. */
    tune(patch) {
      Object.assign(tune, patch);
      for (const item of items.values()) { item.key = ''; build(item); }
    },
  };
})();
