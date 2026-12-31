'use strict';
/* Общие утилиты интерфейса */
(function () {
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  /** URL картинки Zvuk нужного размера. */
  function img(src, size = 300) {
    if (!src) return '';
    let s = typeof src === 'object' ? src.src : src;
    if (!s) return '';
    if (s.startsWith('/')) s = 'https://zvuk.com' + s;
    // Сервер картинок принимает только subtype=cover|cover_background
    s = s.replace('subtype=secondImage', 'subtype=cover');
    if (s.includes('{size}')) return s.replace('{size}', `${size}x${size}`);
    return s;
  }
  // Community audio has no official artwork. A local sleeve stays consistent
  // across a release; no album titles or artist names are interpolated into SVG.
  const sleeves = new Map();
  function localSleeve(item){
    const key=(item.artists?.[0]?.title||'')+'|'+(item.catalogAlbum||item.title||item.id);
    if(sleeves.has(key))return sleeves.get(key);
    let seed=5;
    for(const c of key)seed=(Math.imul(seed,31)+c.codePointAt(0))>>>0;
    const tones=['#65cecf','#dd9fff','#90aaff','#ff9885','#b6d671','#fd78b6','#88d3ff','#ffc371'];
    const a=tones[seed%tones.length],b=tones[(seed+1+(seed>>6&3))%tones.length];
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 100 100">
      <defs><linearGradient id="a" x2="1" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>
      <radialGradient id="b"><stop stop-color="#292443"/><stop offset="1" stop-color="#0d1226"/></radialGradient></defs>
      <rect width="100" height="100" fill="url(#a)"/>
      <g transform="rotate(${seed%360} 50 50)"><circle cx="45" cy="68" r="52" fill="url(#b)"/>
      <path d="M-15 0 45 68 19 -10 M105 120 45 68 70 120" fill="url(#a)" opacity=".32"/>
      <circle cx="45" cy="68" r="37" fill="none" stroke="#fff" stroke-width="24" stroke-dasharray=".22 1" pathLength="300" opacity=".14"/>
      <circle cx="45" cy="68" r="20" fill="url(#a)"/><circle cx="45" cy="68" r="4" fill="#12152a"/></g></svg>`;
    const sleeve={src:'data:image/svg+xml,'+encodeURIComponent(svg),colors:[a,b]};
    if(sleeves.size>=128)sleeves.delete(sleeves.keys().next().value);
    sleeves.set(key,sleeve);
    return sleeve;
  }
  /** Обложка сущности (трек, релиз, плейлист, исполнитель). */
  function cover(item, size = 300) {
    if (!item) return '';
    if (item.coverV1?.src) return img(item.coverV1.src, size);
    if (item.id && String(item.id).startsWith('nova-') && !item.release?.image?.src) return localSleeve(item).src;
    if (item.release?.image?.src) return img(item.release.image.src, size);
    if (item.image?.src) return img(item.image.src, size);
    return '';
  }
  // Мини-плеер, фон и сцены используют один декодированный эскиз. Пока
  // следующий ресурс в пути, уже показанные картинки остаются на экране.
  let latestArtwork;
  function playerArtwork(track) {
    if (!track) return latestArtwork = null;
    const src = cover(track, devicePixelRatio > 1.8 ? 200 : 96) || NovaStudio.sleeve(track);
    if (latestArtwork?.src === src && latestArtwork.id === track.id) return latestArtwork;
    const entry = latestArtwork = { id: track.id, src, large: cover(track, 800) };
    entry.preview = (async () => {
      const image = new Image();
      image.fetchPriority = 'high';
      image.src = src;
      try {
        await image.decode();
      } catch {
        if (latestArtwork !== entry) return null;
        image.src = NovaStudio.sleeve(track);
        try { await image.decode(); } catch { return null; }
      }
      return latestArtwork === entry ? image : null;
    })();
    return entry;
  }
  /** Обложка плейлиста: своя, мозаика 2×2 из альбомов треков или одна обложка трека. */
  function playlistArt(p, size = 300, deferFixed = false) {
    if (!p) return '';
    const image = (source, width) => {
      const url = img(source, width);
      const small = Math.round(width * 0.8);
      const variant = size === 300 ? img(source, small) : url;
      const responsive = variant !== url && !/[\s,]/.test(variant + url);
      const attr = deferFixed && !responsive && window.IntersectionObserver ? 'data-pending-cover' : 'src';
      const sizes = responsive ? ` sizes="auto, ${small}px" srcset="${esc(variant)} ${small}w, ${esc(url)} ${width}w"` : '';
      return `<img loading="lazy" decoding="async"${sizes} ${attr}="${esc(url)}" alt="">`;
    };
    if (p.coverV1?.src) return image(p.coverV1.src, size);
    const m = p.mosaic || [];
    if (m.length >= 4)
      return `<div class="mosaic">${m.slice(0, 4).map(s => image(s, Math.round(size / 2))).join('')}</div>`;
    if (m.length) return image(m[0], size);
    if (p.image?.src && !p.image.src.startsWith('/')) return image(p.image.src, size);
    return '';
  }

  function palette(item) {
    const p = item?.release?.image?.palette || item?.image?.palette;
    if (!p) return item?.id && String(item.id).startsWith('nova-') && !item.release?.image?.src ? localSleeve(item).colors:null;
    return p.split(',').map((x) => x.trim()).filter((x) => /^#[0-9a-f]{6}$/i.test(x));
  }

  const pad = (n) => String(n).padStart(2, '0');
  function fmtTime(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    sec = Math.floor(sec);
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
  }
  function fmtTotal(sec) {
    const h = Math.floor(sec / 3600);
    const m = Math.round((sec % 3600) / 60);
    return h ? `${h} ч ${m} мин` : `${m} мин`;
  }
  function plural(n, one, few, many) {
    const a = Math.abs(n) % 100;
    const b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b > 1 && b < 5) return few;
    if (b === 1) return one;
    return many;
  }
  const tracksWord = (n) => `${n} ${plural(n, 'трек', 'трека', 'треков')}`;
  const year = (d) => (d ? String(d).slice(0, 4) : '');
  const RELEASE_TYPES = { album: 'Альбом', single: 'Сингл', ep: 'EP', compilation: 'Сборник' };
  const releaseType = (t) => RELEASE_TYPES[t] || 'Альбом';
  const artistsText = (arr) => (arr || []).map((a) => a.title).join(', ');
  const artistsLinks = (arr) =>
    (arr || []).map((a) => !a.id ? esc(a.title) : `<span class="lnk" role="link" tabindex="0" data-act="nav" data-view="artist" data-id="${esc(a.id)}" aria-label="Открыть исполнителя: ${esc(a.title)}">${esc(a.title)}</span>`).join(', ');

  function debounce(fn, ms) {
    let t;
    return (...a) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...a), ms);
    };
  }
  function shuffleArr(a) {
    const r = a.slice();
    for (let i = r.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [r[i], r[j]] = [r[j], r[i]];
    }
    return r;
  }

  // ---------- Цвета ----------
  function hexToHsl(hex) {
    const n = parseInt(hex.slice(1), 16);
    let r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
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
  const hsl = (h, s, l) => `hsl(${Math.round(h)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%)`;

  /** Из палитры обложки делает цвета темы: акценты и пятна фона — почти как на самой обложке. */
  function themeFromPalette(colors) {
    if (!colors || !colors.length) return null;
    const hs = colors.map(hexToHsl);
    const score = ([, s, l]) => s * (1 - Math.abs(l - 0.5) * 1.4);
    // Самый «живой» цвет обложки — тот, у кого насыщенность выше и светлота не крайняя.
    const sorted = hs.slice().sort((a, b) => score(b) - score(a));
    const main = sorted[0];
    // Почти бесцветная обложка — оставляем фирменные цвета, иначе интерфейс станет серым
    if (main[1] < 0.16 || score(main) < 0.06) return null;
    const second = sorted[1] || [(main[0] + 40) % 360, main[1], main[2]];
    const third = sorted[2] || [(main[0] + 300) % 360, main[1], main[2]];
    // Оттенок и насыщенность берём с обложки, светлоту только приводим в рабочий диапазон.
    const fit = (c, lo, hi) => hsl(c[0], Math.min(0.96, Math.max(0.22, c[1])), Math.min(hi, Math.max(lo, c[2])));
    const secondHue = Math.abs(second[0] - main[0]) < 18 && second[1] > 0.12 ? (main[0] + 35) % 360 : second[0];
    return {
      accent: fit(main, 0.52, 0.74),
      accent2: fit([secondHue, Math.max(second[1], main[1] * 0.8), second[2]], 0.5, 0.72),
      c1: fit(main, 0.3, 0.46),
      c2: fit(second, 0.28, 0.44),
      c3: fit(third, 0.26, 0.42),
    };
  }
  const DEFAULT_THEME = { accent: '#9d8cff', accent2: '#ff7ab6', c1: '#6d4dff', c2: '#ff4f9a', c3: '#20c9c0' };
  function applyTheme(t) {
    t = t || DEFAULT_THEME;
    const r = document.documentElement.style;
    r.setProperty('--accent', t.accent);
    r.setProperty('--accent-2', t.accent2);
    r.setProperty('--c1', t.c1);
    r.setProperty('--c2', t.c2);
    r.setProperty('--c3', t.c3);
  }

  // ---------- API с кэшем ----------
  const cache = new Map();
  const CACHE_TTL = 5 * 60 * 1000;
  const CACHE_MAX = 180;
  // Короткое окно повторного использования для переходов с главной и обратно.
  // После правок коллекции сбрасываем эти ключи сразу, не дожидаясь TTL.
  const CACHE_TTLS = new Map([
    ['getSubscription', 30000], ['getCollectionIds', 45000], ['getLikedTracks', 45000],
    ['listeningHistory', 20000], ['popularTop', 300000], ['popularShelves', 300000],
  ]);
  const CACHEABLE = new Set(['getRelease', 'getArtist', 'getPlaylist', 'search', 'getWaves', 'getLyrics', 'recommendations', 'synthesisPlaylists', 'getSubscription']);
  function cacheSet(key, value) {
    cache.delete(key);
    cache.set(key, value);
    while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  }
  async function api(method, ...args) {
    const key = CACHEABLE.has(method) || CACHE_TTLS.has(method) ? method + ':' + JSON.stringify(args) : null;
    if (key) {
      const hit = cache.get(key);
      if (hit && Date.now() - hit.t < (CACHE_TTLS.get(method) || CACHE_TTL)) {
        // LRU: активные страницы не вытесняются сотней уникальных поисков.
        cache.delete(key);
        cache.set(key, hit);
        return hit.p;
      }
      cache.delete(key);
    }
    const p = window.zvuk.call(method, ...args);
    if (key) {
      cacheSet(key, { t: Date.now(), p });
      if (method === 'search') p.then(v => {
        if (cache.get(key)?.p === p && (v?.limited || v?.limited === false)) cache.delete(key);
      }, () => {});
      // Старый ответ после обновления страницы не должен удалить свежий запрос.
      p.catch(() => { if (cache.get(key)?.p === p) cache.delete(key); });
    }
    return p;
  }
  api.invalidate = (prefix) => {
    for (const k of [...cache.keys()]) if (k.startsWith(prefix)) cache.delete(k);
  };
  // Только размеры для служебного теста: ключи запросов не раскрываются.
  api.auditCache = () => window.__ZG_ARGS__?.screenshot ? { size: cache.size, limit: CACHE_MAX } : null;

  // ---------- Уведомления ----------
  let announceSeq = 0;
  function announce(message) {
    const target = $('#srStatus');
    if (!target) return;
    const seq = ++announceSeq;
    target.textContent = '';
    // Одинаковые сообщения подряд тоже должны объявляться, но гонки отменяются.
    setTimeout(() => {
      if (seq === announceSeq) target.textContent = String(message || '').trim();
    }, 40);
  }
  window.announce = announce;
  function toast(msg, { error = false, iconName = null, ms = 3200, action, onAction, key } = {}) {
    const box = $('#toasts');
    // Уведомления с отменой и ошибки остаются отдельными, пока их можно прочитать.
    const merge = key && !error && !action;
    const previous = merge && box.querySelector(`.toast[data-toast-key="${CSS.escape(key)}"]`);
    const el = previous || document.createElement('div');
    if (merge) el.dataset.toastKey = key;
    clearTimeout(el._toastTimer);
    el.className = 'toast glass-menu' + (error ? ' err' : '');
    el.setAttribute('role', error ? 'alert' : 'status');
    el.setAttribute('aria-atomic', 'true');
    el.innerHTML = (iconName ? icon(iconName) : '') + `<span>${esc(msg)}</span>`;
    if (action && onAction) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'toast-action';
      button.textContent = action;
      button.addEventListener('click', () => { el.remove(); onAction(); }, { once:true });
      el.appendChild(button);
    }
    // Соседние тосты не прыгают: запоминаем их место, возвращаем сдвигом и мягко доводим до нового.
    const prev = previous ? [] : [...box.querySelectorAll('.toast:not(.out)')].map((t) => [t, t.getBoundingClientRect().top]);
    if (!previous) box.appendChild(el);
    for (const [t, top] of prev) {
      const dy = top - t.getBoundingClientRect().top;
      if (!dy) continue;
      t.animate([{ translate: `0 ${dy}px` }, { translate: '0 0' }], { duration: 220, easing: 'cubic-bezier(.22, 1, .36, 1)' });
    }
    el._toastTimer = setTimeout(() => {
      el.classList.add('out');
      el._toastTimer = setTimeout(() => el.remove(), 170);
    }, ms);
    return el;
  }
  toast.dismiss = key => {
    const el = $('#toasts').querySelector(`.toast[data-toast-key="${CSS.escape(key)}"]`);
    if (el) { clearTimeout(el._toastTimer); el.remove(); }
  };

  // ---------- Общий фокус диалогов ----------
  function trapFocus(back, { initial = null, onEscape = null } = {}) {
    const dialog = back.matches('[role="dialog"]') ? back : back.querySelector('[role="dialog"]') || back;
    const items = () => [...dialog.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
      .filter((el) => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
    const focus = (target = initial) => {
      const wanted = typeof target === 'function' ? target() : typeof target === 'string' ? dialog.querySelector(target) : target;
      const first = wanted && wanted.getClientRects ? wanted : items()[0];
      first?.focus({ preventScroll: true });
      return first || null;
    };
    back.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && onEscape) {
        e.preventDefault();
        e.stopPropagation();
        onEscape();
        return;
      }
      if (e.key !== 'Tab') return;
      const list = items();
      if (!list.length) return e.preventDefault();
      const first = list[0], last = list[list.length - 1], active = document.activeElement;
      if (e.shiftKey && (active === first || !dialog.contains(active))) {
        e.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!e.shiftKey && (active === last || !dialog.contains(active))) {
        e.preventDefault();
        first.focus({ preventScroll: true });
      }
    });
    return { focus, items };
  }
  window.trapFocus = trapFocus;

  // ---------- Выход всплывающей поверхности ----------
  // Поверхность закрывается мгновенно: элемент сразу уходит из документа (дальше его уже не считают
  // открытым), а «призрак» с тем же видом доигрывает анимацию и исчезает сам.
  const GHOST_MS = 170;
  const GHOST_PAINT = ['background-color', 'background-image', 'background-size', 'background-position', 'border-color', 'border-width', 'border-style', 'border-radius', 'box-shadow', 'color', 'font-family', 'font-size', 'font-weight', 'letter-spacing', 'line-height', '-webkit-backdrop-filter', 'backdrop-filter'];
  const GHOST_ITEM_PAINT = ['border-radius', 'color', 'background-color'];
  function ghostPaint(from, to, props, deep) {
    const cs = getComputedStyle(from);
    for (const p of props) {
      const v = cs.getPropertyValue(p);
      if (v) to.style.setProperty(p, v);
    }
    if (!deep) return;
    const a = from.children, b = to.children;
    for (let i = 0; i < a.length; i++) ghostPaint(a[i], b[i], props, true);
  }
  function ghostOut(el, { drop = 'ctx', add = 'ctx-out', ms = GHOST_MS } = {}) {
    if (!el || !el.isConnected) return null;
    const ghost = el.cloneNode(true);
    ghost.classList.remove(drop);
    ghost.classList.add(add);
    ghost.removeAttribute('id');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.inert = true;
    ghost.style.pointerEvents = 'none';
    // Вид призрака снимаем с оригинала: тема, скругления и стекло остаются теми же.
    ghostPaint(el, ghost, GHOST_PAINT, false);
    ghostPaint(el, ghost, GHOST_ITEM_PAINT, true);
    el.parentNode.insertBefore(ghost, el.nextSibling);
    el.remove();
    setTimeout(() => ghost.remove(), ms);
    return ghost;
  }

  // ---------- Контекстное меню ----------
  let menuEl = null;
  let menuTrigger = null;
  let menuGhosts = [];
  function closeMenu(restoreFocus = true) {
    const trigger = menuTrigger;
    menuTrigger = null;
    const el = menuEl;
    menuEl = null;
    if (el) {
      const sub = el.subEl;
      el.subEl = null;
      for (const node of [sub, el]) {
        const g = ghostOut(node);
        if (g) menuGhosts.push(g);
      }
    }
    if (el?._menuButton && trigger?.isConnected) trigger.setAttribute('aria-expanded', 'false');
    if (restoreFocus && trigger?.isConnected) trigger.focus({ preventScroll: true });
  }
  function isMenuOpen(trigger) {
    return Boolean(menuEl && trigger && menuTrigger === trigger);
  }
  window.isMenuOpen = isMenuOpen;
  const menuItems = (root) => [...root.querySelectorAll('.mi')].filter((el) => !el.disabled && el.getClientRects().length);
  function focusMenuItem(item, root) {
    if (!item) return;
    menuItems(root).forEach((el) => { el.tabIndex = -1; });
    item.tabIndex = 0;
    item.focus({ preventScroll: true });
    // Длинный список плейлистов прокручиваем внутри меню, сохраняя позицию страницы.
    const top = item.offsetTop;
    const bottom = top + item.offsetHeight;
    if (top < root.scrollTop) root.scrollTop = top;
    else if (bottom > root.scrollTop + root.clientHeight) root.scrollTop = bottom - root.clientHeight;
  }
  document.addEventListener('keydown', (e) => {
    if (!menuEl) return;
    const sub = menuEl.subEl;
    if (sub && (e.key === 'ArrowLeft' || e.key === 'Escape')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const parent = sub._parentItem;
      const g = ghostOut(sub);
      if (g) menuGhosts.push(g);
      menuEl.subEl = null;
      if (parent) {
        parent.classList.remove('open');
        parent.setAttribute('aria-expanded', 'false');
        focusMenuItem(parent, menuEl);
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      closeMenu(true);
      return;
    }
    if (e.key === 'Tab') {
      closeMenu(true);
      return;
    }
    if (e.key === 'ArrowRight') {
      const item = document.activeElement.closest('.mi');
      if (item?.getAttribute('aria-haspopup') === 'menu') {
        e.preventDefault();
        e.stopImmediatePropagation();
        item.click();
      }
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const current = sub && sub.contains(document.activeElement) ? sub : menuEl;
    const items = menuItems(current);
    if (!items.length) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const at = items.indexOf(document.activeElement);
    let next = at;
    if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = items.length - 1;
    else next = (at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    focusMenuItem(items[next], current);
  }, true);
  /**
   * items: [{ label, icon, onClick, danger, sub: [...], sep: true, header: html }]
   */
  function openMenu(x, y, items, options = {}) {
    // Слой меню показывает одно меню: призраки прошлого убираем, чтобы они не ловили запросы.
    for (const g of menuGhosts) g.remove();
    menuGhosts = [];
    closeMenu(false);
    const trigger = options.trigger || options.avoid || document.activeElement;
    const layer = $('#menuLayer');
    const build = (list) => {
      const m = document.createElement('div');
      m.className = 'ctx glass-menu';
      const trackMenu = (options.avoid || options.trigger)?.matches?.('[data-act="current-menu"]');
      if (trackMenu) m.classList.add('np-track-menu');
      m.setAttribute('role', 'menu');
      m.setAttribute('aria-label', trackMenu ? 'Действия с треком' : 'Контекстное меню');
      let n = 0;
      // Пункты раскрываются лесенкой: каждому свой номер, по нему и задержка.
      const step = (el) => { if (el) el.style.setProperty('--mi', String(n++)); };
      for (const it of list) {
        if (it.sep) {
          m.insertAdjacentHTML('beforeend', '<div class="sep" role="separator"></div>');
          step(m.lastElementChild);
          continue;
        }
        if (it.header) {
          m.insertAdjacentHTML('beforeend', `<div class="mh" role="presentation">${it.header}</div><div class="sep" role="separator"></div>`);
          step(m.lastElementChild.previousElementSibling);
          m.lastElementChild.style.setProperty('--mi', String(n - 1));
          continue;
        }
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'mi' + (it.danger ? ' danger' : '');
        b.tabIndex = -1;
        b.setAttribute('role', 'menuitem');
        b.innerHTML = (it.icon ? icon(it.icon) : '<span class="i"></span>') + `<span>${esc(it.label)}</span>` + (it.sub ? icon('chevronRight', 'arrow') : '');
        if (it.sub) {
          b.setAttribute('aria-haspopup', 'menu');
          b.setAttribute('aria-expanded', 'false');
          b.addEventListener('click', (e) => {
            e.stopPropagation();
            m.querySelectorAll('.mi.open').forEach((x) => {
              x.classList.remove('open');
              x.setAttribute('aria-expanded', 'false');
            });
            menuEl.subEl?.remove();
            const sub = build(typeof it.sub === 'function' ? it.sub() : it.sub);
            sub.classList.add('sub');
            sub.setAttribute('aria-label', it.label);
            sub._parentItem = b;
            b.classList.add('open');
            b.setAttribute('aria-expanded', 'true');
            document.body.appendChild(sub);
            const r = b.getBoundingClientRect();
            place(sub, r.right + 4, r.top - 6, r.left - 4);
            setOrigin(sub, r.left + r.width / 2, r.top + r.height / 2);
            sub.dataset.parent = '1';
            menuEl.subEl = sub;
            focusMenuItem(menuItems(sub)[0], sub);
          });
        } else {
          b.addEventListener('click', (e) => {
            e.stopPropagation();
            closeMenu(true);
            it.onClick && it.onClick();
          });
        }
        m.appendChild(b);
        step(b);
      }
      return m;
    };
    // Угол, из которого поверхность выросла: считаем по её настоящему положению относительно опоры.
    const setOrigin = (el, ax, ay) => {
      const r = el.getBoundingClientRect();
      el.style.transformOrigin = `${ax < r.left + r.width / 2 ? 'left' : 'right'} ${ay < r.top + r.height / 2 ? 'top' : 'bottom'}`;
    };
    const place = (m, px, py, altX) => {
      const w = m.offsetWidth, h = m.offsetHeight;
      let left = px, top = py;
      const avoid = options.avoid?.getBoundingClientRect();
      if (avoid && m.classList.contains('np-track-menu')) {
        const ceiling = document.body.classList.contains('lg-window-fullscreen') ? 8 : 46;
        if (altX == null) {
          m.style.maxHeight = Math.max(100, avoid.top - ceiling - 12) + 'px';
          left = Math.max(8, Math.min(avoid.right - w, innerWidth - w - 8));
          top = avoid.top - m.offsetHeight - 12;
        } else {
          const parent = menuEl.getBoundingClientRect();
          const toLeft = parent.left > innerWidth - parent.right;
          const space = (toLeft ? parent.left : innerWidth - parent.right) - 16;
          m.style.maxWidth = Math.max(192,space) + 'px';
          m.style.maxHeight = Math.max(100,innerHeight - ceiling - 8) + 'px';
          left = toLeft ? parent.left - m.offsetWidth - 8 : parent.right + 8;
          top = Math.min(py,innerHeight - m.offsetHeight - 8);
        }
        m.style.left = Math.max(8, Math.min(innerWidth - m.offsetWidth - 8,left)) + 'px';
        m.style.top = Math.max(ceiling,top) + 'px';
        return;
      }
      if (avoid && altX == null) {
        const above = avoid.top - h - 8;
        const below = avoid.bottom + 8;
        if (options.preferAbove) top = above >= 8 ? above : below;
        else if (options.preferBelow) top = below + h <= innerHeight - 8 ? below : above;
        if (options.alignRight) left = avoid.right - w;
      }
      if (left + w > innerWidth - 8) left = altX != null ? altX - w : innerWidth - w - 8;
      if (top + h > innerHeight - 8) top = Math.max(8, innerHeight - h - 8);
      m.style.left = Math.max(8, left) + 'px';
      m.style.top = Math.max(8, top) + 'px';
    };
    const m = build(items);
    layer.appendChild(m);
    place(m, x, y);
    const anchor = options.avoid?.getBoundingClientRect();
    setOrigin(m, anchor ? anchor.left + anchor.width / 2 : x, anchor ? anchor.top + anchor.height / 2 : y);
    menuEl = m;
    menuTrigger = trigger;
    if (options.avoid) {
      m._menuButton = true;
      trigger.setAttribute('aria-haspopup', 'menu');
      trigger.setAttribute('aria-expanded', 'true');
    }
    const origRemove = m.remove.bind(m);
    m.remove = () => {
      if (m.subEl) m.subEl.remove();
      origRemove();
    };
    focusMenuItem(menuItems(m)[0], m);
  }
  document.addEventListener('mousedown', (e) => {
    if (menuEl && !e.target.closest('.ctx')) closeMenu(false);
  });
  window.addEventListener('blur', () => closeMenu(false));
  window.addEventListener('resize', () => closeMenu(false));

  // ---------- Модальные окна ----------
  function modal({ title, text = '', input = null, okText = 'Готово', danger = false, cancelText = 'Отмена' }) {
    return new Promise((resolve) => {
      // Прежний диалог ещё доигрывает выход — убираем его, чтобы в документе был один.
      $('#modalLayer').querySelectorAll('.modal-back-out').forEach((el) => el.remove());
      const trigger = document.activeElement;
      const back = document.createElement('div');
      back.className = 'modal-back';
      back.innerHTML = `<form class="modal glass panel" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <h3>${esc(title)}</h3>
        ${text ? `<p>${esc(text)}</p>` : ''}
        ${input !== null ? `<input class="input" maxlength="120" value="${esc(input)}" aria-label="${esc(title)}" />` : ''}
        <div class="btns"><button type="button" class="btn" data-x>${esc(cancelText)}</button><button type="submit" class="btn ${danger ? 'danger' : 'primary'}">${esc(okText)}</button></div>
      </form>`;
      $('#modalLayer').appendChild(back);
      const form = back.querySelector('form');
      const inp = back.querySelector('input');
      let completed = false;
      const done = (v) => {
        if (completed) return;
        completed = true;
        // Выход единый: подложка гаснет, карточка собирается. Сам диалог уже снят с экрана.
        ghostOut(back, { drop: 'modal-back', add: 'modal-back-out' });
        if (trigger?.isConnected) trigger.focus({ preventScroll: true });
        resolve(v);
      };
      const focus = trapFocus(back, { initial: () => inp || form.querySelector('[type=submit]'), onEscape: () => done(null) });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (inp && !inp.value.trim()) return inp.focus();
        done(inp ? inp.value.trim() : true);
      });
      back.querySelector('[data-x]').addEventListener('click', () => done(null));
      back.addEventListener('mousedown', (e) => e.target === back && done(null));
      setTimeout(() => {
        if (!back.isConnected) return;
        focus.focus();
        if (inp) inp.select();
      }, 30);
    });
  }

  // ---------- Слайдер ----------
  function slider(el, { onInput, onCommit, signal }) {
    let dragging = false;
    const clamp = (v) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
    let lastValue = clamp((parseFloat(el.querySelector('.fill')?.style.width) || 0) / 100);
    const isVolume = el.classList.contains('vol');
    el.setAttribute('role', 'slider');
    el.setAttribute('tabindex', '0');
    el.setAttribute('aria-label', isVolume ? 'Громкость' : 'Позиция трека');
    el.setAttribute('aria-valuemin', '0');
    el.setAttribute('aria-valuemax', '100');
    const fillEl = el.querySelector('.fill');
    const thumbEl = el.querySelector('.thumb');
    const bufEl = el.querySelector('.buf');
    let trackWidth = 0;
    let lastPx = -1;
    let lastNow = -1;
    let lastSeconds = -1;
    let lastDuration = -1;
    let lastBufPx = -1;
    // Ширина меняется и без resize окна: панель очереди, свёрнутое меню, вкладки плеера.
    const size = new ResizeObserver(([entry]) => {
      trackWidth = Math.round(entry.contentRect.width);
      lastPx = lastBufPx = -1;
    });
    size.observe(el);
    signal?.addEventListener('abort', () => size.disconnect(), { once: true });
    /* Пишем стили только когда меняется пиксель полосы: иначе каждый кадр перезапускал стили и вёрстку. */
    const paint = (v, buf) => {
      lastValue = clamp(v);
      const px = Math.round(lastValue * (trackWidth || 1000));
      if (px !== lastPx) {
        lastPx = px;
        const pct = (lastValue * 100).toFixed(3) + '%';
        if (fillEl) fillEl.style.width = pct;
        if (thumbEl) thumbEl.style.left = pct;
      }
      const now = Math.round(lastValue * 100);
      const duration = isVolume ? 0 : (Player.audio.duration || Player.current?.duration || 0);
      // Каждый атрибут пишется сам по себе: иначе смена секунды переписывала и процент, который не менялся.
      if (now !== lastNow) {
        lastNow = now;
        el.setAttribute('aria-valuenow', String(now));
        if (isVolume) el.setAttribute('aria-valuetext', now + '%');
      }
      const seconds = Math.floor(lastValue * duration);
      if (!isVolume && (seconds !== lastSeconds || duration !== lastDuration)) {
        lastSeconds = seconds;
        lastDuration = duration;
        el.setAttribute('aria-valuetext', `${fmtTime(lastValue * duration)} из ${fmtTime(duration)}`);
      }
      if (buf != null && bufEl) {
        const value = clamp(buf);
        const bufPx = Math.round(value * (trackWidth || 1000));
        if (bufPx !== lastBufPx) { lastBufPx = bufPx; bufEl.style.width = (value * 100).toFixed(3) + '%'; }
      }
    };
    paint(lastValue);
    const valueAt = (e) => {
      const r = el.getBoundingClientRect();
      if (!Number.isFinite(e.clientX) || r.width <= 0) return null;
      return clamp((e.clientX - r.left) / r.width);
    };
    const input = (e) => {
      const value = valueAt(e);
      if (value == null) return;
      lastValue = value;
      onInput && onInput(value);
    };
    const precisePointerStart = (event) => {
      const frame = el.getBoundingClientRect();
      const fill = el.querySelector('.fill')?.getBoundingClientRect();
      const pseudoHeight = parseFloat(getComputedStyle(el, '::before').height) || 5;
      const centerY = fill && fill.height ? (fill.top + fill.height / 2) : frame.top + frame.height / 2;
      /* У полосы в мини-плеере зона попадания шире: дорожка тонкая, а попадать по ней должно быть легко. */
      const slack = el.closest('.pl-seek') ? 9 : 2;
      const onTrack = Math.abs(event.clientY - centerY) <= pseudoHeight / 2 + slack;
      const thumb = el.querySelector('.thumb')?.getBoundingClientRect();
      const onThumb = thumb && thumb.width > 0 && thumb.height > 0 && event.clientX >= thumb.left && event.clientX <= thumb.right && event.clientY >= thumb.top && event.clientY <= thumb.bottom;
      return onTrack || onThumb;
    };
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.isPrimary === false || !precisePointerStart(e)) return;
      e.preventDefault();
      e.stopPropagation();
      dragging = true;
      el.classList.add('drag');
      try { el.setPointerCapture(e.pointerId); } catch {}
      input(e);
    });
    el.addEventListener('pointermove', (e) => dragging && input(e));
    const end = (e) => {
      if (!dragging) return;
      e.preventDefault();
      e.stopPropagation();
      dragging = false;
      el.classList.remove('drag');
      if (e.type === 'pointerup') {
        const value = valueAt(e);
        onCommit && onCommit(value == null ? lastValue : value);
      } else onCommit && onCommit(lastValue);
      try { if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId); } catch {}
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('keydown', (e) => {
      if (dragging || e.ctrlKey || e.altKey || e.metaKey) return;
      const duration = Player.audio.duration || Player.current?.duration || 0;
      const smallStep = isVolume || !duration ? 0.01 : Math.min(0.1, 5 / duration);
      const largeStep = isVolume || !duration ? 0.1 : Math.min(0.25, 30 / duration);
      let next = null;
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = lastValue + smallStep;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = lastValue - smallStep;
      else if (e.key === 'PageUp') next = lastValue + largeStep;
      else if (e.key === 'PageDown') next = lastValue - largeStep;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = 1;
      if (next == null) return;
      e.preventDefault();
      e.stopPropagation();
      next = clamp(next);
      paint(next);
      onInput && onInput(next);
      onCommit && onCommit(next);
    });
    return {
      set(v, buf) {
        if (dragging || !Number.isFinite(v)) return;
        paint(v, buf);
      },
      setForce(v) {
        if (!Number.isFinite(v)) return;
        paint(v);
      },
      get pixelWidth() {
        return trackWidth;
      },
      get dragging() {
        return dragging;
      },
    };
  }

  // ---------- Блик за курсором на стеклянных панелях ----------
  let raf = 0, lastEv = null;
  document.addEventListener('pointermove', (e) => {
    // В теме Liquid Glass блика под курсором нет — не тратим кадр и запись стилей.
    if (document.body.classList.contains('design-liquid')) return;
    lastEv = e;
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const el = lastEv.target.closest && lastEv.target.closest('.glass');
      // большие панели блик не используют — не трогаем их стили на каждое движение мыши
      if (!el || el.classList.contains('panel')) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty('--mx', lastEv.clientX - r.left + 'px');
      el.style.setProperty('--my', lastEv.clientY - r.top + 'px');
    });
  });

  // Сразу ставим индикатор на выбранную вкладку, в том числе после возврата назад.
  // Переходы включаем после первого кадра. Размеры кнопок читаются до записи стилей.
  function positionTabMarker(line, width, x, y = 0) {
    if (!width) return;
    if (!line.style.width) {
      line.style.transition = 'none';
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (line.isConnected) line.style.removeProperty('transition');
      }));
    }
    const transform = `translate(${x}px, ${y}px)`;
    if (line.style.width !== width + 'px') line.style.width = width + 'px';
    if (line.style.transform !== transform) line.style.transform = transform;
  }

  // ---------- Синхронизированный текст (LRC) ----------
  function parseLyrics(l) {
    return VerseCore.parse(l);
  }

  Object.assign(window, {
    $, $$, esc, img, cover, playerArtwork, playlistArt, palette, fmtTime, fmtTotal, plural, tracksWord, year, releaseType, artistsText, artistsLinks,
    debounce, shuffleArr, themeFromPalette, applyTheme, api, toast, openMenu, closeMenu, modal, slider, parseLyrics, positionTabMarker,
  });
})();
