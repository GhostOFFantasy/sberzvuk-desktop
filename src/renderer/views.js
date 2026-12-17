'use strict';
/* Экраны приложения и общие компоненты (строки треков, карточки, полки) */
(function () {
  // ---------- Реестр списков треков (для воспроизведения по клику) ----------
  const Lists = new Map();
  let listSeq = 0;
  function registerList(tracks, source) {
    const id = 'l' + ++listSeq;
    Lists.set(id, { tracks, source });
    if (Lists.size > 80) Lists.delete(Lists.keys().next().value);
    return id;
  }

  // Не оставляем значок повреждённого изображения, если отдельная обложка не загрузилась.
  document.addEventListener('error', event => {
    const image = event.target;
    if (image instanceof HTMLImageElement && image.matches('#view .mosaic > img, #view .card .cover > img, #view .nc img, #view .nd-photo img, #view .nd-wave img')
        && image.getAttribute('src') !== 'brand.png') {
      // Если уменьшенный вариант недоступен, пробуем исходную обложку.
      if (image.hasAttribute('srcset')) {
        const smaller = image.currentSrc !== image.src;
        image.removeAttribute('srcset');
        image.removeAttribute('sizes');
        if (smaller) return;
      }
      if (image.closest('.ax-card')) { image.remove(); return; }
      image.src = 'brand.png';
    }
  }, true);

  // ---------- Компоненты ----------
  const fmtWhen = (v) => {
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return '';
    const now = new Date();
    const time = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    if (d.toDateString() === now.toDateString()) return time;
    if (d.toDateString() === new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).toDateString()) return 'вчера';
    return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
  };
  const fullDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const fmtWhenFull = (v) => {
    const d = new Date(v);
    return v == null || Number.isNaN(d.getTime()) ? '' : fullDate.format(d);
  };

  function trackRow(t, i, listId, o = {}) {
    const liked = App.likes.track.has(String(t.id)) || Originals.isPinned(t.id);
    const playedAt = o.timeOnly ? t.playedAt : null;
    const cur = Player.current && String(Player.current.id) === String(t.id)
      && (!playedAt || !Player.current.playedAt || String(playedAt) === String(Player.current.playedAt));
    const noAlbum = o.album === false;
    const playLabel = `Слушать: ${t.title} — ${artistsText(t.artists)}`;
    return `<div class="tr${noAlbum ? ' no-album' : ''}${cur ? ' playing' : ''}" data-track="${esc(t.id)}" data-list="${listId}" data-idx="${i}"${playedAt ? ` data-played-at="${esc(playedAt)}"` : ''}>
      <div class="n" role="button" tabindex="0" data-act="play-row" aria-label="${esc(playLabel)}"><span class="num">${o.num ? o.num(t, i) : i + 1}</span><span class="pi" data-play-icon data-icon-state="${cur && Player.playing ? 'pause' : 'play'}">${cur && Player.playing ? ICONS.pause : ICONS.play}</span><span class="eqs"><i></i><i></i><i></i></span></div>
      <div class="ti">${o.cover === false ? '' : `<img loading="lazy" decoding="async" src="${esc(cover(t, 96))}" alt="" role="button" tabindex="0" data-act="play-row" aria-label="${esc(playLabel)}" style="cursor:pointer" title="Слушать">`}
        <div class="tt"><div class="t1"><span class="tn">${esc(t.title)}</span>${Originals.mark(t)}${t.explicit ? '<span class="explicit">E</span>' : ''}</div>
        <div class="t2">${artistsLinks(t.artists)}</div></div></div>
      ${noAlbum ? '' : `<div class="al">${t.release ? `<span class="lnk" role="link" tabindex="0" data-act="nav" data-view="release" data-id="${esc(t.release.id)}" aria-label="Открыть релиз: ${esc(t.release.title)}">${esc(t.release.title)}</span>` : esc(t.catalogAlbum||'')}</div>`}
      ${o.playedAt ? `<div class="pa" title="${esc(fmtWhenFull(t.playedAt))}">${esc(o.timeOnly ? TrackPages.timeLabel(t.playedAt) : fmtWhen(t.playedAt))}</div>` : ''}
      <button class="icon-btn like-btn${liked ? ' liked' : ''}" data-act="like" data-type="track" data-id="${esc(t.id)}" aria-pressed="${liked}" aria-label="Нравится" title="${liked ? 'Убрать из любимых' : 'Нравится'}">${icon(liked ? 'heartFill' : 'heart')}</button>
      <div class="du">${fmtTime(t.duration)}</div>
      <button class="icon-btn more-btn" data-act="track-menu" title="Ещё">${icon('more')}</button>
    </div>`;
  }

  const VIRTUAL_MIN = 36;
  function trackList(tracks, source, o = {}) {
    const listId = registerList(tracks, source);
    Lists.get(listId).options = o;
    const head = o.head === false ? '' : `<div class="tracks-head${o.album === false ? ' no-album' : ''}${o.playedAt ? ' dated' : ''}" style="${o.album === false ? 'grid-template-columns:36px minmax(0,1fr) 40px 56px 40px' : ''}"><span style="text-align:center">#</span><span>Название</span>${o.album === false ? '' : '<span class="al">Альбом</span>'}${o.playedAt ? '<span class="pa">Когда</span>' : ''}<span></span><span></span><span></span></div>`;
    // Не создаём тысячи узлов лишь для того, чтобы виртуализация тут же удалила их.
    // Небольшого стартового буфера достаточно для измерения строки и первого кадра.
    // В свёрнутом блоке остаются только доступные строки. В очереди — весь список.
    const shown = Math.min(o.previewRows ?? tracks.length, tracks.length);
    const initialCount = shown >= VIRTUAL_MIN ? 12 : shown;
    const limit = o.previewRows ? ` data-virtual-total="${shown}"` : '';
    return { listId, html: `${head}<div class="tracks${o.compact ? ' compact' : ''}${o.playedAt ? ' dated' : ''}" data-list-root="${listId}"${limit}>${tracks.slice(0, initialCount).map((t, i) => trackRow(t, i, listId, o)).join('')}</div>` };
  }

  /* Виртуализация длинных списков: в DOM только видимые строки и запас вокруг них. */
  const virtualLists = new Set();
  let virtualRaf = 0;
  let virtualBound = false;
  // Реестр обслуживает DOM текущей страницы. Плеер хранит свою очередь отдельно.
  // Слушатели на window и document переживают замену DOM страницы.
  let pageEvents = new AbortController();
  function resetPageLists() {
    pageEvents.abort();
    warmObserver?.disconnect();
    warmObserver = pendingWarm = null;
    imageWarmToken++;
    pageEvents = new AbortController();
    Lists.clear();
    virtualLists.clear();
    if (virtualRaf) cancelAnimationFrame(virtualRaf);
    virtualRaf = 0;
  }
  function scheduleVirtual() {
    if (virtualRaf || !virtualLists.size) return;
    virtualRaf = requestAnimationFrame(() => {
      virtualRaf = 0;
      // Удаление текущего элемента из множества во время обхода безопасно и не требует копии на каждый кадр.
      for (const state of virtualLists) {
        if (!state.root.isConnected) virtualLists.delete(state);
        else renderVirtual(state);
      }
    });
  }
  function invalidateVirtual() {
    for (const state of virtualLists) state.rootTop = null;
    scheduleVirtual();
  }
  function positionVirtualRow(row, index, state, selected) {
    if (row.dataset.virtualPosition !== String(index)) {
      row.style.top = `${state.tops?.[index] ?? index * state.step}px`;
      row.style.height = `${state.rowH}px`;
      if (state.recycle) row.style.readingOrder = index;
      row.setAttribute('aria-posinset', String(index + 1));
      row.dataset.virtualPosition = String(index);
    }
    // Размер списка может вырасти без смены видимого диапазона.
    const setSize = String(state.total);
    if (row.getAttribute('aria-setsize') !== setSize) row.setAttribute('aria-setsize', setSize);
    if (selected?.has(index)) row.classList.add('sel');
  }
  // В истории между треками бывают заголовки дней. Поиск по их реальным
  // смещениям не меняет индексы очереди, даже если песня встречается дважды.
  function rowAt(state, y) {
    if (!state.tops) return y / state.step;
    let lo = 0, hi = state.total;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (state.tops[mid] <= y) lo = mid + 1;
      else hi = mid;
    }
    return Math.max(0, lo - 1);
  }
  // При прокрутке простых списков переносим готовые строки между краями окна.
  // Фокус, нестандартные номера, отметки оригиналов и даты идут обычным путём.
  const canOrderRows = CSS.supports("reading-flow","source-order") && CSS.supports("reading-order","1");
  const rowParts = new WeakMap();
  function rowText(el, value) {
    const text = String(value ?? '');
    if (el.firstChild?.nodeType === 3) {
      if (el.firstChild.data !== text) el.firstChild.data = text;
    } else el.textContent = text;
  }
  function reuseTrackRow(row, track, index, state, selected) {
    if (track.explicit || track.artists?.length !== 1 || !track.artists[0].id ||
        !track.release?.id || Originals.mark(track) || row.querySelector('.explicit,.ov-mark')) return false;
    let node = rowParts.get(row);
    if (!node) {
      const by = s => row.querySelector(s);
      if (by('.t2').childNodes.length !== 1 || !by('.t2 .lnk') || !by('.al .lnk')) return false;
      node = { play:by('.n'), number:by('.num'), glyph:by('.pi'), art:by('.ti img'), title:by('.tn'),
        artist:by('.t2 .lnk'), album:by('.al .lnk'), like:by('.like-btn'), time:by('.du') };
      rowParts.set(row, node);
    }
    const id = String(track.id);
    const liked = App.likes.track.has(id) || Originals.isPinned(id);
    const current = Player.current && String(Player.current.id) === id;
    row._filterAnimation?.cancel();
    row.dataset.track = id;
    row.dataset.idx = index;
    row.classList.toggle('playing', !!current);
    row.classList.remove('unavailable','sel');
    positionVirtualRow(row,index,state,selected);
    const { play, number, glyph, art, title, artist, album, like, time } = node;
    const a = track.artists[0], r = track.release;
    const label = `Слушать: ${track.title} — ${a.title}`;
    play.ariaLabel = label;
    const symbol = current && Player.playing ? 'pause' : 'play';
    if (glyph.dataset.iconState !== symbol) {
      glyph.dataset.iconState = symbol;
      glyph.innerHTML = ICONS[symbol];
    }
    rowText(number, index + 1);
    if (art) {
      const src = cover(track,96);
      art.ariaLabel = label;
      if (art.getAttribute('src') !== src) art.src = src;
    }
    rowText(title, track.title);
    rowText(artist, a.title);
    artist.dataset.id = a.id;
    artist.ariaLabel = 'Открыть исполнителя: ' + a.title;
    rowText(album, r.title);
    album.dataset.id = r.id;
    album.ariaLabel = 'Открыть релиз: ' + r.title;
    like.dataset.id = id;
    like.classList.remove('like-changed');
    if (like.classList.contains('liked') !== liked) {
      like.classList.toggle('liked',liked);
      like.setAttribute('aria-pressed',String(liked));
      like.title = liked ? 'Убрать из любимых' : 'Нравится';
      like.innerHTML = icon(liked ? 'heartFill' : 'heart');
    }
    rowText(time, fmtTime(track.duration));
    return true;
  }
  function renderVirtual(state) {
    const { root, list, total } = state;
    const sc = $('#scroller');
    // Геометрия стабильна между изменениями окна/страницы. Не читаем её на каждый scroll:
    // такое чтение после прошлой вставки строк принудительно запускало layout каждого кадра.
    if (state.rootTop == null) {
      const rr = root.getBoundingClientRect();
      const sr = sc.getBoundingClientRect();
      state.rootTop = rr.top - sr.top + sc.scrollTop;
      state.viewH = sc.clientHeight;
    }
    const visibleStart = sc.scrollTop - state.rootTop;
    const first = rowAt(state, visibleStart), last = rowAt(state, visibleStart + state.viewH);
    // Двигаем обе границы одним блоком, чтобы добавление и снятие строк
    // укладывались в один кадр. Заголовки дней могут только уменьшить
    // число видимых строк. Не наращиваем окно до прокрутки под шапку.
    const block = 8, margin = 5;
    const anchor = Math.floor((first - margin) / block) * block;
    const limit = visibleStart < 0 ? Math.ceil((last + margin) / block) * block :
      anchor + Math.ceil(state.viewH / state.step) + block + 2 * margin;
    const start = total < VIRTUAL_MIN ? 0 : Math.max(0, Math.min(total, anchor));
    const end = total < VIRTUAL_MIN ? total : Math.max(start, Math.min(total, limit));
    if (start === state.start && end === state.end) {
      // Размер списка меняется редко: при прокрутке не перебираем строки заново на каждый кадр.
      if (state.setsize !== total) {
        state.setsize = total;
        const size = String(total);
        for (const row of root.children) {
          if (row.getAttribute('aria-setsize') !== size) row.setAttribute('aria-setsize', size);
        }
      }
      return;
    }
    // При удалении сфокусированной строки браузер иначе сбрасывает фокус на body.
    // Запоминаем действие, а после перерисовки переводим его на ближайшую видимую строку.
    const active = document.activeElement;
    const focusedRow = root.contains(active) ? active.closest('.tr') : null;
    const focused = focusedRow ? { index: Number(focusedRow.dataset.idx), act: active.dataset.act || '', view: active.dataset.view || '', tag: active.tagName } : null;
    state.start = start;
    state.end = end;
    const selected = App.selectedIndexes?.(root);
    const listId = root.dataset.listRoot;
    const options = list.options || {};
    const pool = [];
    const existing = new Set();
    for (const row of [...root.children]) {
      if (state.tops && row.dataset.idx == null) continue;
      const index = Number(row.dataset.idx);
      if (index >= start && index < end) {
        positionVirtualRow(row, index, state, selected);
        existing.add(index);
      } else if (state.recycle && row !== focusedRow && !row.matches(":active")) pool.push(row);
      else row.remove();
    }
    if (pool.length) {
      for (let i = start; i < end && pool.length; i++) {
        if (existing.has(i)) continue;
        const row = pool.pop();
        if (reuseTrackRow(row, list.tracks[i], i, state, selected)) existing.add(i);
        else row.remove();
      }
      for (const row of pool) row.remove();
    }
    // Сохраняем уже показанные строки и создаём только вновь входящие. Раньше innerHTML
    // заново разбирал весь видимый список, перезапускал загрузку обложек и выбрасывал узлы.
    // Каждая непрерывная группа попадает в DOM за одну операцию.
    // У переиспользованных строк порядок чтения и Tab задаёт reading-order.
    // В остальных списках сохраняем порядок DOM, включая заголовки дней.
    let cursor = state.recycle ? null : root.firstElementChild;
    for (let i = start; i < end;) {
      if (existing.has(i)) { i++; continue; }
      while (cursor && (cursor.dataset.idx == null
          ? Number(cursor.dataset.before) <= i : Number(cursor.dataset.idx) < i)) {
        cursor = cursor.nextElementSibling;
      }
      const until = cursor && cursor.dataset.idx == null ? Math.min(end, Number(cursor.dataset.before)) : end;
      const from = i;
      let html = '';
      do {
        html += trackRow(list.tracks[i], i, listId, options);
        i++;
      } while (i < until && !existing.has(i));
      const template = document.createElement('template');
      template.innerHTML = html;
      let index = from;
      for (const row of template.content.children) positionVirtualRow(row, index++, state, selected);
      root.insertBefore(template.content, cursor);
    }
    state.setsize = total;
    root.dataset.virtualStart = String(start);
    root.dataset.virtualEnd = String(end);
    if (focused && !root.contains(document.activeElement)) {
      const firstVisible = Math.max(start, Math.ceil(first));
      const lastVisible = Math.min(end - 1, Math.floor(last));
      const index = Math.max(firstVisible, Math.min(lastVisible, focused.index));
      const row = root.querySelector(`.tr[data-idx="${index}"]`);
      let target = null;
      if (row && focused.act) target = [...row.querySelectorAll(`[data-act="${focused.act}"]`)].find((el) => el.tagName === focused.tag);
      if (row && !target && focused.view) target = row.querySelector(`[data-view="${focused.view}"]`);
      (target || row?.querySelector('.n'))?.focus({ preventScroll: true });
    }
  }
  // Маленькие подборки не виртуализируются. При переходе к длинному списку
  // оставляем создание остальных строк renderVirtual, включая повторное раскрытие.
  function showTracks(box, count) {
    const root = box.querySelector('[data-list-root]');
    const id = root.dataset.listRoot;
    const list = Lists.get(id);
    if (!list) return;
    const total = Math.min(count, list.tracks.length);
    root.dataset.virtualTotal = String(total);
    if (!root.dataset.virtualized && total < VIRTUAL_MIN) {
      while (root.children.length > total) root.lastElementChild.remove();
      const from = root.children.length;
      const rows = list.tracks.slice(from, total).map((t, i) => trackRow(t, from + i, id, list.options));
      if (rows.length) root.insertAdjacentHTML('beforeend', rows.join(''));
    }
    virtualize(box);
  }

  function bindVirtual(sc) {
    if (!virtualBound) {
      sc.addEventListener('scroll', scheduleVirtual, { passive: true });
      window.addEventListener('resize', invalidateVirtual, { passive: true });
      virtualBound = true;
    }
  }
  function virtualize(root = document) {
    const sc = $('#scroller');
    if (!sc) return;
    bindVirtual(sc);
    for (const state of virtualLists) if (!state.root.isConnected) virtualLists.delete(state);
    root.querySelectorAll('[data-list-root]').forEach((element) => {
      if (element.classList.contains('tracks-grid') || element.hasAttribute('data-grouped')) return;
      const list = Lists.get(element.dataset.listRoot);
      if (!list) return;
      const total = element.dataset.virtualTotal == null ? list.tracks.length : Math.min(list.tracks.length, Number(element.dataset.virtualTotal) || 0);
      const current = [...virtualLists].find((state) => state.root === element);
      if (current) {
        if (current.total !== total) current.start = current.end = -1;
        current.total = total;
        element.style.height = `${total * current.rowH + Math.max(0, total - 1) * (current.step - current.rowH)}px`;
        current.rootTop = null;
        renderVirtual(current);
        return;
      }
      const first = element.querySelector('.tr');
      if (!first || total < VIRTUAL_MIN) return;
      const rowH = first.offsetHeight || (element.classList.contains('compact') ? 52 : 58);
      // Нулевой gap в «Жидком стекле» должен сохраняться при переходе к виртуальным строкам.
      const rowGap = parseFloat(getComputedStyle(element).rowGap);
      const gap = Number.isFinite(rowGap) ? rowGap : 0;
      element.dataset.virtualized = 'true';
      element.classList.add('virtualized');
      element.style.height = `${total * rowH + Math.max(0, total - 1) * gap}px`;
      const state = { root: element, list, rowH, step: rowH + gap, total, start: -1, end: -1 };
      const o = list.options || {};
      state.recycle = canOrderRows && !o.num && !o.playedAt && o.album !== false;
      if (state.recycle) element.style.readingFlow = "source-order";
      virtualLists.add(state);
      renderVirtual(state);
    });
  }

  /** Мгновенная фильтрация модели + FLIP: совпадения подтягиваются вверх без пустых мест. */
  function replaceListTracks(root, list, tracks) {
    // У одного ID может быть несколько вхождений. Фильтр сохраняет сами объекты треков.
    const before = list.tracks;
    const previous = new Map();
    for (const row of root.querySelectorAll('.tr')) previous.set(before[row.dataset.idx], { row, top: row.getBoundingClientRect().top });
    const state = [...virtualLists].find((item) => item.root === root);
    const reduced = CollectionPages.calm();
    App.clearSelection?.(root);
    list.tracks = tracks;
    if (state) {
      state.total = tracks.length;
      state.root.style.height = `${tracks.length * state.rowH + Math.max(0, tracks.length - 1) * (state.step - state.rowH)}px`;
      if (state.rootTop != null) $('#scroller').scrollTop = Math.min($('#scroller').scrollTop, state.rootTop);
      state.rootTop = null;
      state.start = -1;
      state.end = -1;
      const indexes = new Map(tracks.map((track, i) => [track, i]));
      for (const row of [...root.children]) {
        const index = indexes.get(before[row.dataset.idx]);
        if (index == null) { row.remove(); continue; }
        row.dataset.idx = index;
        row.dataset.virtualPosition = '';
        const number = row.querySelector('.num');
        if (number) number.textContent = index + 1;
      }
      renderVirtual(state);
      // Абсолютные позиции уже обновлены. Порядок Tab должен совпадать с экраном после сортировки.
      let cursor = root.firstElementChild;
      for (const row of [...root.children].sort((a, b) => Number(a.dataset.idx) - Number(b.dataset.idx))) {
        if (row === cursor) cursor = cursor.nextElementSibling;
        else root.insertBefore(row, cursor);
      }
    } else {
      const fragment = document.createDocumentFragment();
      tracks.forEach((track, i) => {
        let row = previous.get(track)?.row;
        if (!row) {
          const template = document.createElement('template');
          template.innerHTML = trackRow(track, i, root.dataset.listRoot, list.options || {});
          row = template.content.firstElementChild;
        }
        row.dataset.idx = i;
        const number = row.querySelector('.num');
        if (number) number.textContent = i + 1;
        fragment.append(row);
      });
      root.replaceChildren(fragment);
      root.style.height = '';
    }
    root.parentElement.querySelector('.liked-filter-empty').hidden = tracks.length > 0;
    if (reduced) return;
    for (const row of root.querySelectorAll('.tr')) {
      const old = previous.get(tracks[row.dataset.idx]);
      const top = row.getBoundingClientRect().top;
      const dy = old ? old.top - top : 0;
      if (old && Math.abs(dy) < 1) continue;
      row._filterAnimation?.cancel();
      row._filterAnimation = row.animate([
        { transform: old ? `translateY(${dy}px)` : 'translateY(22px)', opacity: old ? 1 : 0 },
        { transform: 'translateY(0px)', opacity: 1 },
      ], { duration: old ? 360 : 280, easing: 'cubic-bezier(.2,.82,.2,1)' });
    }
  }

  let imageWarmToken = 0;
  let pendingWarm = null;
  let resumeEditorial = null;
  let resumeHomeFeed = null;
  // WebView2 может считать документ видимым даже при свёрнутом окне Tauri.
  function imagesHidden() {
    return document.hidden || document.body.classList.contains('win-hidden');
  }
  function deferHiddenImages(root) {
    if (!imagesHidden()) return false;
    pendingWarm = root;
    return true;
  }
  function resumeImages() {
    if (imagesHidden()) return;
    resumeEditorial?.();
    resumeHomeFeed?.();
    if (!pendingWarm) return;
    const root = pendingWarm;
    pendingWarm = null;
    if (root.isConnected) warmImages(root);
  }
  document.addEventListener('visibilitychange', resumeImages);
  // Обложки ближайших полок скрыты за первым экраном. Не загружаем
  // весь чарт или карточки за горизонтальным краем.
  function prepareChartCovers(view, token) {
    const prepare = () => {
      if (token !== imageWarmToken || !view.isConnected || deferHiddenImages(view)) return;
      // До простоя окно могло уйти в фон, а сеть или режим экономии — измениться.
      const connection = navigator.connection;
      if (connection?.saveData || document.body.classList.contains('perf-eco')) return;
      const slow = ['slow-2g', '2g', '3g'].includes(connection?.effectiveType)
        || (connection?.downlink > 0 && connection.downlink <= 3);
      const limit = slow ? 6 : 12;
      const covers = [];
      for (const shelf of [...view.querySelectorAll('.shelf')].slice(0, 2)) {
        const bounds = shelf.getBoundingClientRect();
        for (const card of shelf.children) {
          if (covers.length >= limit) break;
          const rect = card.getBoundingClientRect();
          if (rect.left >= bounds.right) break;
          if (rect.right <= bounds.left) continue;
          const image = card.querySelector('.cover img[loading="lazy"]');
          if (image) covers.push(image);
        }
      }
      for (const image of covers) {
        image.loading = 'eager';
        image.decode?.().catch(() => {});
      }
    };
    if (window.requestIdleCallback) requestIdleCallback(prepare, { timeout: 900 });
    else setTimeout(prepare, 350);
  }

  let warmObserver = null;
  function warmImages(root = document) {
    warmObserver?.disconnect();
    warmObserver = null;
    const token = ++imageWarmToken;
    pendingWarm = null;
    if (deferHiddenImages(root)) return;
    if (root.dataset?.page === 'popular') prepareChartCovers(root, token);
    const candidates = root.querySelectorAll('img[loading="lazy"]');
    if (!candidates.length) return;
    // Учитываем реальную видимость, в том числе горизонтальную прокрутку полок.
    // Единственный замер после раскладки заменяет синхронные чтения координат.
    const images = [];
    let at = 0;
    const step = () => {
      if (token !== imageWarmToken || !root.isConnected || deferHiddenImages(root)) return;
      for (let n = 0; n < 4 && at < images.length; n++, at++) images[at].decode?.().catch(() => {});
      if (at < images.length) {
        if (window.requestIdleCallback) requestIdleCallback(step, { timeout: 350 });
        else setTimeout(step, 40);
      }
    };
    warmObserver = new IntersectionObserver((entries, observer) => {
      observer.disconnect();
      if (token !== imageWarmToken || !root.isConnected) return;
      warmObserver = null;
      for (const entry of entries) {
        if (entry.isIntersecting) images.push(entry.target);
        if (images.length === 8) break;
      }
      if (!images.length) return;
      if (window.requestIdleCallback) requestIdleCallback(step, { timeout: 350 });
      else setTimeout(step, 40);
    }, { rootMargin: '0px 0px 10% 0px' });
    for (const image of candidates) warmObserver.observe(image);
  }

  function card(it) {
    const play = it.playable === false ? '' : `<button class="play-orb accent" data-act="play-entity" data-kind="${it.kind}" data-id="${esc(it.id)}" title="Слушать">${icon('play')}</button>`;
    // Разные варианты есть только у адресов с подстановкой размера.
    const responsive = it.smallImage && it.image && it.smallImage !== it.image && !/[\s,]/.test(it.smallImage + it.image)
      ? ` sizes="auto, 240px" srcset="${esc(it.smallImage)} 240w, ${esc(it.image)} 300w"` : '';
    const art = it.art || (it.image ? `<img loading="lazy" decoding="async"${responsive} src="${esc(it.image)}" alt="">` : `<div class="tile-art">${icon(it.kind === 'artist' ? 'mic' : 'note')}</div>`);
    return `<div class="card${it.round ? ' round' : ''}" role="button" tabindex="0" data-act="open" data-kind="${it.kind}" data-id="${esc(it.id)}" aria-label="Открыть: ${esc(it.title)}" ${it.extra || ''}>
      <div class="cover">${art}${play}</div>
      <div class="ct">${esc(it.title)}</div>
      ${it.sub ? `<div class="cs">${it.sub}</div>` : ''}
    </div>`;
  }

  const releaseCard = (r) =>
    card({ kind: 'release', id: r.id, title: r.title, image: cover(r, 300), smallImage: cover(r, 240), sub: `${year(r.date)}${r.date ? ' · ' : ''}${esc(r.artists ? artistsText(r.artists) : releaseType(r.type))}` });
  const releaseCardType = (r) => card({ kind: 'release', id: r.id, title: r.title, image: cover(r, 300), smallImage: cover(r, 240), sub: `${year(r.date)} · ${releaseType(r.type)}` });
  const artistCard = (a) => ArtistUI.card(a);
  const playlistCard = (p, options) =>
    card({ kind: 'playlist', id: p.id, title: p.title, art: playlistArt(p, 300, options?.deferFixed) || null, sub: p.trackCount != null ? tracksWord(p.trackCount) : esc(p.description || 'Плейлист') });
  const WAVE_TINTS = [['#ff4f9a', '#6d4dff'], ['#20c9c0', '#2f6bff'], ['#ffb347', '#ff4f6d'], ['#7ee08a', '#16a3a1'], ['#ff8a5c', '#d64fff'], ['#5ee7df', '#b490ca'], ['#f6d365', '#fda085'], ['#a18cd1', '#fbc2eb'], ['#84fab0', '#8fd3f4'], ['#fccb90', '#d57eeb']];
  const waveCard = (w, i) => {
    const [a, b] = WAVE_TINTS[i % WAVE_TINTS.length];
    const art = w.image?.src
      ? `<img loading="lazy" decoding="async" src="${esc(img(w.image.src, 300))}" alt="">`
      : `<div class="tile-art" style="--t1:${a};--t2:${b}"><div class="tile-label">${esc(w.title)}</div></div>`;
    return card({ kind: 'wave', id: w.id, title: w.title, art, sub: esc(w.description || 'Волна') });
  };

  function entityCard(x) {
    if (x.__typename === 'Release') return releaseCard(x);
    if (x.__typename === 'Artist') return artistCard(x);
    if (x.__typename === 'Playlist') return playlistCard(x);
    return '';
  }

  function shelf(title, inner, { more = null, id = '' } = {}) {
    return `<section class="section"${id ? ` id="${id}"` : ''}>
      <div class="section-head"><h2>${esc(title)}</h2>
        <div class="arrows">${more ? `<button class="more" ${more}>Все</button>` : ''}
          <button class="icon-btn" data-act="shelf-scroll" data-dir="-1" aria-label="Прокрутить «${esc(title)}» влево" title="Назад">${icon('chevronLeft')}</button>
          <button class="icon-btn" data-act="shelf-scroll" data-dir="1" aria-label="Прокрутить «${esc(title)}» вправо" title="Вперёд">${icon('chevronRight')}</button></div>
      </div>
      <div class="shelf">${inner}</div>
    </section>`;
  }
  const skeletonShelf = (title, round = false) =>
    `<section class="section"><div class="section-head"><h2>${esc(title)}</h2></div><div class="shelf">${Array.from({ length: 7 }, () => `<div class="card"><div class="cover skel" style="${round ? 'border-radius:50%' : ''}"></div><div class="skel" style="height:14px;margin-top:12px;width:80%"></div><div class="skel" style="height:12px;margin-top:8px;width:55%"></div></div>`).join('')}</div></section>`;
  const skeletonPage = () =>
    `<div class="hero"><div class="hero-cover skel"></div><div class="hero-info" style="flex:1"><div class="skel" style="height:14px;width:90px"></div><div class="skel" style="height:56px;width:60%;margin:12px 0"></div><div class="skel" style="height:14px;width:40%"></div></div></div>
     <div style="margin-top:30px">${Array.from({ length: 8 }, () => '<div class="skel" style="height:50px;margin:6px 0;border-radius:14px"></div>').join('')}</div>`;
  const errorBox = (e, retry = true) =>
    `<div class="empty" role="alert">${icon('note')}<div>${esc(e?.message || 'Что-то пошло не так')}</div>${retry ? '<button class="btn" data-act="reload-view">Повторить</button>' : ''}</div>`;

  // ---------- Главная ----------
  function greeting() {
    const h = new Date().getHours();
    if (h < 5) return 'Доброй ночи';
    if (h < 12) return 'Доброе утро';
    if (h < 18) return 'Добрый день';
    return 'Добрый вечер';
  }

  const MOODS = [
    { id: 'any', label: 'Любое', icon: 'sparkle', c: ['#a78bfa', '#f472b6'] },
    { id: 'energetic', label: 'Бодрое', energy: 0.9, fun: 0.6, icon: 'bolt', c: ['#fbbf24', '#f97316'] },
    { id: 'fun', label: 'Весёлое', energy: 0.65, fun: 0.92, icon: 'sun', c: ['#facc15', '#fb7185'] },
    { id: 'calm', label: 'Спокойное', energy: 0.15, fun: 0.5, icon: 'moon', c: ['#60a5fa', '#22d3ee'] },
    { id: 'sad', label: 'Грустное', energy: 0.3, fun: 0.08, icon: 'cloud', c: ['#818cf8', '#64748b'] },
  ];
  const LANGS = [
    { id: 'any', label: 'Любой', hint: 'Все языки', icon: 'infinity' },
    { id: 'russian', label: 'Русский', hint: 'Русская речь', icon: 'mic' },
    { id: 'foreign', label: 'Зарубежный', hint: 'Мировая сцена', icon: 'globe' },
    { id: 'instrumental', label: 'Без слов', hint: 'Только музыка', icon: 'note' },
  ];
  const POPS = [
    { id: 'any', label: 'Любимое', hint: 'По вашему вкусу', icon: 'heart' },
    { id: 'popular', label: 'Популярное', hint: 'Всем знакомые', icon: 'fire' },
    { id: 'rare', label: 'Незнакомое', hint: 'Свежие открытия', icon: 'compass' },
  ];
  const GENRES = [
    ['pop', 'Поп'], ['rock', 'Рок'], ['hip_hop', 'Хип-хоп'], ['electronic', 'Электроника'], ['indie', 'Инди'], ['metal', 'Метал'],
    ['folk_world_country', 'Фолк'], ['easy_listening_ambient', 'Эмбиент'], ['instrumental_acoustic', 'Акустика'], ['soundtrack', 'Саундтреки'], ['classical', 'Классика'],
  ];

  function waveOptions(w = App.settings.wave || {}) {
    const o = {};
    const mood = MOODS.find((m) => m.id === w.mood);
    if (mood && mood.energy != null) {
      o.energy = mood.energy;
      o.fun = mood.fun;
    }
    if (w.lang === 'instrumental') o.instrumental = true;
    else if (w.lang === 'russian' || w.lang === 'foreign') o.language = w.lang;
    if (w.pop === 'popular') o.popularity = 1;
    if (w.pop === 'rare') o.popularity = 0;
    if (w.genres && w.genres.length) o.genres = w.genres;
    return o;
  }
  function waveSummary(w = App.settings.wave || {}) {
    const parts = [];
    const mood = MOODS.find((m) => m.id === w.mood && m.id !== 'any');
    if (mood) parts.push(mood.label.toLowerCase());
    const lang = LANGS.find((m) => m.id === w.lang && m.id !== 'any');
    if (lang) parts.push(lang.label.toLowerCase());
    const pop = POPS.find((m) => m.id === w.pop && m.id !== 'any');
    if (pop) parts.push(pop.label.toLowerCase());
    if (w.genres && w.genres.length) parts.push(GENRES.filter((g) => w.genres.includes(g[0])).map((g) => g[1].toLowerCase()).join(', '));
    return parts.length ? 'Настроено: ' + parts.join(' · ') : 'Персональный поток, который подстраивается под ваш вкус';
  }

  const wavePlaying = () => Player.source?.kind === 'wave' && Player.playing;

  // Готовые пресеты потока для панели под кнопкой «Настроить».
  const PRESETS = [
    { id: 'any', label: 'Любые', w: { mood: 'any', lang: 'any', pop: 'any', genres: [] } },
    { id: 'heavy', label: 'Тяжёлые', w: { mood: 'energetic', lang: 'any', pop: 'any', genres: ['rock', 'metal'] } },
    { id: 'calm', label: 'Спокойные', w: { mood: 'calm', lang: 'any', pop: 'any', genres: ['easy_listening_ambient', 'classical', 'instrumental_acoustic'] } },
    { id: 'words', label: 'Без слов', w: { mood: 'any', lang: 'instrumental', pop: 'any', genres: [] } },
    { id: 'random', label: 'Рандом', random: true },
  ];
  const randomWave = (cur = {}) => {
    const pick = (list) => list[Math.floor(Math.random() * list.length)];
    const count = Math.floor(Math.random() * 4);
    const chosen = new Set();
    while (chosen.size < count) chosen.add(pick(GENRES)[0]);
    return { ...cur, mood: pick(MOODS).id, lang: pick(LANGS).id, pop: pick(POPS).id, genres: [...chosen] };
  };

  const portalHtml = (flow = false) =>
    `<button class="wv-play${wavePlaying() ? ' playing' : ''}" data-act="wave-toggle" id="waveOrb" title="${flow ? 'Персональный поток — играть / пауза' : 'Музыкальная орбита — играть / пауза'}" aria-label="${flow ? 'Персональный поток — играть или пауза' : 'Музыкальная орбита — играть или пауза'}">${icon(wavePlaying() ? 'pause' : 'play')}<span class="wv-play-label">${wavePlaying() ? 'Пауза' : 'Слушать'}</span></button>`;
  /** В Liquid Glass — настоящая аудиоволна; орбитальные 3D-миры остаются в погружении. */
  function attachCosmos(canvas, pointer) {
    if (!canvas) return;
    const hero = canvas.closest('.wv-hero, .home-wave');
    const liquid = document.body.classList.contains('design-liquid');
    const classic = document.body.classList.contains('design-classic');
    const lunar = !liquid && !classic && hero?.matches('.lunar-terminal, .lunar-terminal-home');
    const gravity = !liquid && !classic && !lunar;
    const zeroGravity = Boolean(gravity && hero?.classList.contains('zero-gravity'));
    const beatConsumers = Boolean(hero?.matches('.wv-aurora') || hero?.querySelector('.wv-aurora'));
    hero?.classList.toggle('gravity-orbit', gravity && !zeroGravity);
    const handle = Viz.attach(canvas, {
      style: liquid ? 'waves' : lunar || zeroGravity ? 'none' : gravity ? 'gravity' : 'waves',
      idle: liquid || (!lunar && !zeroGravity),
      sensitivity: liquid ? 1.22 : 1.05,
      liveIf: () => Player.source?.kind === 'wave',
      pointer,
      centerFn: (target) => {
        const c = target.getBoundingClientRect();
        const play = target.parentElement.querySelector('#waveOrb');
        if (!play) return { x: c.width * 0.72, y: c.height * 0.46, r: 50 };
        const r = play.getBoundingClientRect();
        return { x: r.left + r.width / 2 - c.left, y: r.top + r.height / 2 - c.top, r: r.width / 2 };
      },
      fps: 0,
      maxDpr: 1,
      onFrame: (V) => {
        if (!hero || lunar || zeroGravity) return;
        // Эти переменные читает только аврора героя. Когда её нет, запись каждый кадр
        // пересчитывала стили всего героя: 90 кадров в секунду вместо 118.
        if (!beatConsumers) return;
        hero.style.setProperty('--beat', (wavePlaying() ? V.bass * 0.6 + V.beat * 0.6 : 0).toFixed(3));
        hero.style.setProperty('--energy', (wavePlaying() ? V.level : 0).toFixed(3));
      },
    });
    canvas._cosmos = handle;
    canvas.dataset.scene = liquid ? 'liquid-flow' : lunar ? 'lunar-terminal' : zeroGravity ? 'zero-gravity' : gravity ? 'gravity' : 'waves';
    return handle;
  }

  function waveHero() {
    const w = App.settings.wave || {};
    const mood = MOODS.find((m) => m.id === (w.mood || 'any')) || MOODS[0];
    const liquid = document.body.classList.contains('design-liquid');
    const flowTrack = liquid && Player.source?.kind === 'wave' ? Player.current : null;
    return `<section class="wave-hero home-wave glass panel${liquid ? '' : document.body.classList.contains('design-classic') ? '' : ' lunar-terminal-home'}" aria-label="Персональный музыкальный эфир">
      ${liquid ? '' : '<canvas class="home-wave-cosmos" id="homeRing" aria-hidden="true"></canvas>'}
      <div class="home-studio-topline"><span><i></i>ZVUK · ПЕРСОНАЛЬНЫЙ ЭФИР</span><span>ОРБИТА / 01</span></div>
      <div class="wave-text">
        <div class="home-wave-kicker">ВАША МУЗЫКАЛЬНАЯ СРЕДА</div>
        <h2>Ваша музыка.<br><em>${liquid ? 'Ваше пространство.' : 'Ваша орбита.'}</em></h2>
        <p id="waveSummary">${esc(waveSummary())}</p>
        <div class="chips" aria-label="Настроение потока">${MOODS.map((m) => `<button class="chip${(w.mood || 'any') === m.id ? ' on' : ''}" data-act="wave-set" data-key="mood" data-val="${m.id}">${m.label}</button>`).join('')}
          <button class="chip home-wave-settings" data-act="nav" data-view="wave">${icon('settings')}Настроить поток</button></div>
      </div>
      <div class="home-orbit-stage${liquid ? ' lg-flow-player' : ''}">
        ${liquid ? `<div class="lg-flow-topline"><span><i></i>ПЕРСОНАЛЬНЫЙ ПОТОК</span><small>LIVE AUDIO</small></div>
          <div class="lg-flow-sky" id="homeStars"></div>
          <canvas class="home-wave-cosmos lg-flow-canvas" id="homeRing" aria-hidden="true"></canvas>
          <div class="lg-flow-playback"><button class="home-wave-play${wavePlaying() ? ' playing' : ''}" data-act="wave-toggle" id="waveOrb" title="Персональный поток — играть / пауза" aria-label="Персональный поток — играть или пауза">${icon(wavePlaying() ? 'pause' : 'play')}</button>
            <div class="lg-flow-copy"><small>${flowTrack ? 'СЕЙЧАС В ПОТОКЕ' : 'ГОТОВ К ЗАПУСКУ'}</small><b id="homeFlowTitle">${esc(flowTrack?.title || 'Музыка под ваше настроение')}</b><span id="homeFlowArtist">${esc(flowTrack ? artistsText(flowTrack.artists) : 'Нажмите Play — остальное подберёт Zvuk Nova')}</span></div></div>
          <div class="lg-flow-hint" id="homeStarHint" data-default="Наведите на звезду — услышите трек">Наведите на звезду — услышите трек</div>
          <div class="home-scope-caption"><span>ЖИВАЯ ВОЛНА</span><b>${esc(mood.label)}</b></div>` : `
          <div class="home-orbital-map" aria-hidden="true"><i class="home-orbit-line l1"></i><i class="home-orbit-line l2"></i><i class="home-orbit-line l3"></i><i class="home-orbit-moon m1"></i><i class="home-orbit-moon m2"></i><span class="home-orbit-coordinate c1">01 / ВКУС</span><span class="home-orbit-coordinate c2">02 / НАСТРОЕНИЕ</span><span class="home-orbit-coordinate c3">03 / ОТКРЫТИЯ</span></div>
          <button class="home-wave-play${wavePlaying() ? ' playing' : ''}" data-act="wave-toggle" id="waveOrb" title="Персональная орбита — играть / пауза" aria-label="Персональная орбита — играть или пауза">${icon(wavePlaying() ? 'pause' : 'play')}</button>
          <div class="home-scope-caption"><span>ПЕРСОНАЛЬНАЯ ОРБИТА</span><b>${esc(mood.label)}</b></div>`}
      </div>
    </section>`;
  }

  function waveNowHtml() {
    const t = Player.current;
    if (Player.source?.kind === 'wave' && t) {
      const liked = App.likes.track.has(String(t.id)) || Originals.isPinned(t.id);
      const focused = document.body.classList.contains('wave-focus');
      return `<div class="wv-now"><img class="wv-now-art" src="${esc(cover(t, focused ? 600 : 160))}" alt="">
        <div class="nt"><div><b>${esc(t.title)}</b></div><div class="a">${artistsLinks(t.artists)}</div></div>
        <button class="icon-btn like-btn${liked ? ' liked' : ''}" data-act="like" data-type="track" data-id="${esc(t.id)}" title="Нравится">${icon(liked ? 'heartFill' : 'heart')}</button>
        <button class="icon-btn" data-act="next" title="Дальше">${icon('next')}</button></div>`;
    }
    return `<div class="wv-hint">${icon('sparkle')}Запустите поток — он подстроится под ваш вкус и настроение</div>`;
  }

  const Views = {};

  /** Посчитанная база недели: за неделю всё, что уже есть в итогах или в истории. */
  function homeWeekData(hist) {
    const since = new Date();
    since.setHours(0, 0, 0, 0);
    since.setDate(since.getDate() - 6);
    const fromMs = since.getTime();
    const recapEvents = Recap.current?.stats?.events || [];
    let events = recapEvents.filter((event) => event.playedMs >= fromMs && event.track?.id);
    if (!events.length) {
      const dated = hist.filter((track) => Number.isFinite(new Date(track.playedAt).getTime()));
      const tracks = dated.filter(track => new Date(track.playedAt).getTime() >= fromMs);
      events = tracks.map((track) => ({ track, playedMs: new Date(track.playedAt).getTime() }));
    }
    const ids = new Set(events.map((event) => String(event.track.id)));
    let listenedMs = 0;
    const artists = new Map();
    for (const event of events) {
      const track = event.track;
      listenedMs += Number(event.listenedMs) > 0 ? Number(event.listenedMs) : Math.max(0, Number(track.duration) || 0) * 1000;
      for (const artist of track.artists || []) {
        const key = String(artist.id || artist.title || '');
        if (!key) continue;
        const item = artists.get(key) || { title: artist.title || 'Неизвестный исполнитель', plays: 0 };
        item.plays++;
        artists.set(key, item);
      }
    }
    return { ids, listenedMs, artists };
  }

  /** Живые числа недели: к посчитанному добавляется всё, что слушается прямо сейчас. */
  function homeWeekText(data, live) {
    const unique = new Set([...data.ids, ...(live?.ids || [])]);
    const artists = new Map([...data.artists].map(([key, item]) => [key, { ...item }]));
    for (const [key, item] of live?.artists || []) {
      const current = artists.get(key) || { title: item.title, plays: 0 };
      current.plays += item.plays;
      artists.set(key, current);
    }
    const listenedMs = data.listenedMs + Math.max(0, live?.ms || 0);
    let topArtist = null;
    for (const item of artists.values()) if (!topArtist || item.plays > topArtist.plays) topArtist = item;
    return {
      tracks: tracksWord(unique.size),
      minutes: Math.round(listenedMs / 60000) + ' мин',
      artist: topArtist?.title || 'Появится после первых треков',
    };
  }

  // Главная. Ни один предпросмотр не меняет очередь до явного запуска.
  function homeUnique(items, except) {
    const seen = new Set(except ? [String(except)] : []);
    return items.filter(t => {
      if (!t?.id || seen.has(String(t.id))) return false;
      seen.add(String(t.id));
      return true;
    });
  }

  // Подбираем ближайшую длительность снизу, в целых секундах. Один трек берём только один раз.
  function homeTimedMix(pool, minutes) {
    const cap = minutes * 60;
    const picks = pool.filter(t => Number.isFinite(+t.duration) && +t.duration > 0 && +t.duration <= cap);
    for (let i = picks.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [picks[i], picks[j]] = [picks[j], picks[i]];
    }
    const via = new Int16Array(cap + 1).fill(-1);
    via[0] = 0;
    let best = 0;
    for (let i = 0; i < picks.length && best < cap; i++) {
      const n = Math.ceil(picks[i].duration);
      for (let s = Math.min(cap, best + n); s >= n; s--) {
        if (via[s] !== -1 || via[s - n] === -1) continue;
        via[s] = i;
        if (s > best) best = s;
      }
    }
    const mix = [];
    while (best > 0) {
      const t = picks[via[best]];
      mix.push(t);
      best -= Math.ceil(t.duration);
    }
    return mix;
  }

  function homeRows(items, title, limit = items.length) {
    const id = registerList(items, { kind: 'list', title });
    const rows = items.slice(0, limit).map((t, i) => {
      const by = artistsText(t.artists) || 'Неизвестный исполнитель';
      return `<button type="button" class="nh-song" data-act="play-row" data-list="${id}" data-idx="${i}" data-song="${esc(t.id)}" aria-label="Слушать ${esc(t.title)} — ${esc(by)}">
        <span class="nh-cover"><img loading="lazy" decoding="async" alt="" src="${esc(cover(t, 96) || 'brand.png')}">${icon('play')}</span>
        <span class="nh-copy"><b>${esc(t.title)}</b><small>${esc(by)}</small></span>
        <span class="nh-duration">${fmtTime(t.duration)}</span></button>`;
    });
    return { id, html: `<div class="nh-songs">${rows.join('')}</div>` };
  }

  function homeGreeting() {
    const name = App.settings.profileLocal?.name || App.profile?.name;
    return greeting() + (name ? ', ' + name : '');
  }

  function homeScene() {
    const mood = App.settings.wave?.mood || 'any';
    const welcome = homeGreeting();
    const stage = Custom.s.homeBackdrop;
    return `<header class="nh-scene" id="h-mood" data-stage="${stage}">
      <div class="nh-art" aria-hidden="true"></div>
      <canvas class="nh-atmosphere" aria-hidden="true"></canvas>
      <div class="nh-nova" aria-hidden="true"><canvas></canvas></div>
      <div class="nh-light" aria-hidden="true"></div>
      <button type="button" class="nh-studio" data-studio="deck" title="Студия · Мой поток во весь экран" aria-label="Открыть студию «Мой поток»"><span class="nh-studio-label">Студия</span>${icon('fullscreen')}</button>
      <button type="button" class="nh-video" aria-label="Изнанка обложки" aria-pressed="false">${icon('video')}</button>
      <button type="button" class="nh-backdrop" aria-label="Сменить фон потока">${icon('image')}</button>
      <div class="nh-greeting">${icon('sparkle')}<span title="${esc(welcome)}">${esc(welcome)}</span></div>
      <h1>Мой поток</h1>
      <div class="nh-actions">
        <button type="button" class="nh-primary" data-act="wave-toggle">${icon('play')}Слушать</button>
        <button type="button" class="nh-tune" data-act="nav" data-view="wave" title="Настроить мой поток" aria-label="Настроить мой поток">${icon('eq')}<span>Настроить</span></button>
      </div>
      <div class="nh-moods" role="group" aria-label="Включить поток по настроению">
        ${MOODS.map(m => `<button type="button" data-act="wave-set" data-key="mood" data-val="${m.id}" aria-pressed="${m.id === mood}" title="Включить поток · ${m.label}">${icon(m.icon)}${m.label}</button>`).join('')}
      </div>
    </header>`;
  }

  function homeTools(view, history, historyReady, popular, signal) {
    const panel = view.querySelector('#homeMix');
    const similar = view.querySelector('[data-mix="related"]');
    const timer = view.querySelector('[data-mix="timer"]');
    let active = '', generation = 0, minutes = 15, seed, pool, listId;
    const seeds = () => homeUnique([Player.current, ...history()]).slice(0, 8);
    const resetList = () => {
      if (listId) Lists.delete(listId);
      listId = null;
    };
    const close = (focus = true) => {
      generation++;
      resetList();
      const trigger = active === 'related' ? similar : timer;
      trigger.setAttribute('aria-expanded', 'false');
      active = '';
      panel.hidden = true;
      panel.replaceChildren();
      if (focus) trigger.focus();
    };
    const makePool = async () => {
      await historyReady.catch(() => {});
      if (signal.aborted) return;
      const recent = history();
      const ids = [...(App.likes.track || [])];
      const offset = Math.floor(Math.random() * ids.length);
      const sample = Array.from({ length: Math.min(ids.length, 50) }, (_, i) => ids[(offset + i) % ids.length]);
      const likes = sample.length ? await api('getTracks', sample).catch(() => []) : [];
      const tracks = homeUnique([...recent, ...likes]).filter(t => t.duration > 0);
      if (signal.aborted) return;
      if (tracks.length) return { tracks, origin: recent.length && likes.length ? 'Из истории и любимых' : likes.length ? 'Из любимых' : 'Из истории' };
      const chart = await popular();
      return { tracks: homeUnique(chart?.top?.tracks || []), origin: 'Из чарта' };
    };
    const show = async () => {
      const request = ++generation;
      const current = () => !signal.aborted && view.isConnected && request === generation;
      const result = panel.querySelector('.nh-result');
      const timed = active === 'timer';
      resetList();
      result.setAttribute('aria-busy', 'true');
      result.innerHTML = '<p role="status">Подбираем музыку…</p>';
      try {
        let tracks, detail, title;
        if (timed) {
          pool ||= makePool().catch(error => { pool = null; throw error; });
          const data = await pool;
          if (!current()) return;
          tracks = homeTimedMix(data.tracks, minutes);
          title = `Микс до ${minutes} мин`;
          detail = data.origin;
        } else {
          const id = seed.id;
          const related = await api('getRelatedTracks', String(id), 24);
          if (!current()) return;
          tracks = homeUnique(related || [], id).slice(0, 12);
          title = `Похоже на «${seed.title}»`;
          detail = title;
        }
        if (!tracks.length) {
          if (timed) pool = null;
          result.innerHTML = `<p role="status">${timed ? 'Не нашли целых треков на это время. Выберите другой интервал.' : 'Похожих треков пока нет. Попробуйте другую песню.'}</p>
            <button data-retry class="nh-link">Повторить</button> <button class="nh-link" data-act="nav" data-view="popular">Популярное</button>`;
          return;
        }
        const list = homeRows(tracks, title);
        listId = list.id;
        const seconds = Math.round(tracks.reduce((sum, t) => sum + (+t.duration || 0), 0));
        result.innerHTML = `<div class="nh-summary">
          <button class="nh-primary" data-act="play-list-all" data-list="${listId}">${icon('play')}Слушать всё</button>
          <div class="nh-copy" role="status"><b title="${esc(detail)}">${esc(detail)}</b><small>${tracksWord(tracks.length)} · ${fmtTime(seconds)}</small></div>
          ${timed ? `<button type="button" class="nh-link" data-retry>${icon('shuffle')}Другой микс</button>` : ''}
        </div>${list.html}`;
        markHomeSong(view);
        if (homeMotion()) {
          result.querySelectorAll(".nh-song").forEach((row, i) => {
            row.animate([{ opacity: 0, transform: "translateY(9px)" }, { opacity: 1, transform: "none" }],
              { duration: 260, delay: Math.min(i, 8) * 24, fill: "backwards", easing: "ease-out" });
          });
        }
      } catch {
        if (!current()) return;
        result.innerHTML = '<p role="status">Не получилось загрузить музыку.</p><button type="button" class="nh-link" data-retry>Повторить</button>';
      } finally {
        if (current()) result.setAttribute('aria-busy', 'false');
      }
    };
    const open = mode => {
      if (mode === active) return close();
      if (active) close(false);
      const timed = mode === 'timer';
      const options = seeds();
      seed = options[0];
      if (!timed && !seed) return App.navigate('search');
      active = mode;
      (timed ? timer : similar).setAttribute('aria-expanded', 'true');
      panel.innerHTML = `<div class="nh-panel-head">
        <h2 id="nhMixTitle">${timed ? 'Сколько есть времени?' : 'Выберите трек для поиска похожих'}</h2>
        <button class="icon-btn" data-close-mix aria-label="Закрыть подборку">${icon('close')}</button></div>
        <div class="nh-options" role="group" aria-labelledby="nhMixTitle">${timed
          ? [15, 30, 45].map(n => `<button data-minutes="${n}" aria-pressed="${n === minutes}">До ${n} мин</button>`).join('')
          : options.map((t, i) => `<button data-seed="${i}" aria-pressed="${!i}" title="${esc(t.title)} — ${esc(artistsText(t.artists))}"><img src="${esc(cover(t, 96) || 'brand.png')}" alt=""><span>${esc(t.title)}</span></button>`).join('')}
        </div><div class="nh-result"></div>`;
      panel.hidden = false;
      const buttons = panel.querySelectorAll('.nh-options button');
      buttons.forEach((button, i) => button.addEventListener('click', () => {
        if (button.getAttribute('aria-pressed') === 'true') return;
        for (const b of buttons) b.setAttribute('aria-pressed', String(b === button));
        if (timed) minutes = Number(button.dataset.minutes);
        else seed = options[i];
        show();
      }));
      panel.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
      show();
      const sc = document.getElementById('scroller');
      const top = timer.closest('.nh-shortcuts').getBoundingClientRect().top - sc.getBoundingClientRect().top;
      if (top < 0 || top + 440 > sc.clientHeight) {
        sc.scrollBy({ top: top - 8, behavior: homeMotion() ? 'smooth' : 'instant' });
      }
    };
    panel.addEventListener('click', e => {
      if (e.target.closest('[data-close-mix]')) close();
      if (e.target.closest('[data-retry]')) {
        panel.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
        show();
      }
    });
    panel.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    });
    timer.addEventListener('click', () => open('timer'));
    similar.addEventListener('click', () => open('related'));
  }
  function homeMotion() {
    return !document.body.matches('.reduce-motion,.perf-eco,.win-hidden') &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function markHomeSong(root) {
    const id = String(Player.current?.id || '');
    for (const row of root.querySelectorAll('[data-song]')) row.classList.toggle('is-current', row.dataset.song === id);
  }

  function homeTransport(view, history, signal) {
    const resume = view.querySelector('#homeContinue');
    const primary = view.querySelector('[data-act="wave-toggle"]');
    const related = view.querySelector('[data-mix="related"]');
    const scene = view.querySelector('.nh-scene');
    const week = view.querySelector('#h-week');
    let last, lastMode, lastWave, lastTime, lastMinute, base;
    const live = { ids: new Set(), artists: new Map(), ms: 0 };
    let lastTick = performance.now(), wasPlaying = false;
    const update = () => {
      if (signal.aborted) return;
      const t = Player.current;
      const track = t || history()[0];
      const id = String(t?.id || '');
      const now = performance.now();
      if (wasPlaying) live.ms += Math.max(0, Math.min(1500, now - lastTick));
      lastTick = now;
      wasPlaying = !!Player.playing;
      if (id && wasPlaying && !live.ids.has(id)) {
        live.ids.add(id);
        lastMinute = null;
        for (const a of t.artists || []) {
          const key = String(a.id || a.title || '');
          if (!key) continue;
          const item = live.artists.get(key) || { title: a.title, plays: 0 };
          item.plays++;
          live.artists.set(key, item);
        }
      }
      if (base && lastMinute !== Math.round((base.listenedMs + live.ms) / 60000)) {
        lastMinute = Math.round((base.listenedMs + live.ms) / 60000);
        const text = homeWeekText(base, live);
        week.hidden = !base.ids.size && !live.ids.size;
        week.querySelector('b').textContent = `${text.tracks} · ≈ ${text.minutes}`;
        week.querySelector('strong').textContent = text.artist;
      }
      const isWave = Player.source?.kind === 'wave' && t;
      const waveAction = isWave && Player.waitingForNetwork ? 'Отменить' : wavePlaying() ? 'Пауза' : 'Слушать';
      if (lastWave !== waveAction) {
        primary.innerHTML = icon(waveAction === 'Слушать' ? 'play' : 'pause') + waveAction;
        primary.setAttribute('aria-label', waveAction + ' · Мой поток');
        scene.classList.toggle('is-playing', wavePlaying());
        lastWave = waveAction;
      }
      if (last !== track || resume.dataset.track !== id) {
        last = track;
        lastMode = lastTime = null;
        resume.dataset.track = id;
        resume.innerHTML = track
          ? `<img alt="" src="${esc(cover(track, 144) || 'brand.png')}"><span class="nh-copy"><small></small><b title="${esc(track.title)}">${esc(track.title)}</b></span>
             <span class="nh-toggle"></span><progress max="100" aria-label="Позиция трека"></progress>`
          : `<span class="nh-symbol">${icon('heartFill')}</span><span class="nh-copy"><b>Любимые треки</b><small>Открыть коллекцию</small></span>${icon('chevronRight')}`;
        related.querySelector('small').textContent = track ? `По треку «${track.title}»` : 'Выбрать трек в поиске';
        related.title = track ? `Найти похожие на «${track.title}»` : 'Перейти к поиску';
        if (!track) resume.setAttribute('aria-label', 'Открыть любимые треки');
        markHomeSong(view);
      }
      if (!track) return;
      const pos = t ? Math.max(0, Player._position() || 0) : 0;
      const duration = t && Number.isFinite(Player.audio.duration) && Player.audio.duration > 0 ? Player.audio.duration : +track.duration;
      const mode = !t ? 'Из истории' : Player.waitingForNetwork ? 'Отменить' : wasPlaying ? 'Сейчас играет' : pos > 0 ? 'Продолжить' : 'Последний трек';
      if (mode !== lastMode) {
        resume.querySelector('.nh-toggle').innerHTML = icon(t && (wasPlaying || Player.waitingForNetwork) ? 'pause' : 'play');
        resume.setAttribute('aria-label', `${t ? Player.toggleLabel : 'Слушать'} · ${track.title} — ${artistsText(track.artists)}`);
        lastMode = mode;
        lastTime = null;
      }
      const seconds = Math.floor(pos);
      if (seconds !== lastTime) {
        const progress = resume.querySelector('progress');
        progress.hidden = !(duration > 0 && pos > 0);
        progress.value = duration > 0 ? Math.min(100, pos / duration * 100) : 0;
        resume.querySelector('small').textContent = mode + (seconds > 0 ? ` · ${fmtTime(pos)}` : '');
        lastTime = seconds;
      }
    };
    resume.addEventListener('click', () => {
      if (Player.current) Player.toggle();
      else if (history().length) Player.playList(homeUnique(history()), 0, { kind: 'list', title: 'Из истории' });
      else App.navigate('liked');
    });
    for (const name of ['state', 'track', 'queue', 'time', 'seek']) Player.events.addEventListener(name, update, { signal });
    update();
    return () => {
      base = homeWeekData(history());
      update();
    };
  }

  Views.home = async (view) => {
    const { signal } = pageEvents;
    let hist = [], chart;
    const popular = () => chart ||= loadChart().catch(e => { chart = null; throw e; });
    const get = sel => view.querySelector(sel);
    const alive = () => !signal.aborted && view.isConnected;
    view.innerHTML = `<div class="home-hub">
      ${homeScene()}
      <div class="nh-shortcuts">
        <button class="nh-quick" id="homeContinue"></button>
        <button class="nh-quick" data-mix="timer" aria-expanded="false" aria-controls="homeMix">
          <span class="nh-symbol">${icon('clock')}</span><span class="nh-copy"><b>Микс по времени</b><small>15, 30 или 45 минут</small></span>${icon('chevronDown')}
        </button>
        <button class="nh-quick" data-mix="related" aria-expanded="false" aria-controls="homeMix">
          <span class="nh-symbol">${icon('radio')}</span><span class="nh-copy"><b>Похожие треки</b><small></small></span>${icon('chevronDown')}
        </button>
      </div>
      <section id="homeMix" hidden aria-labelledby="nhMixTitle"></section>
      <div class="nh-feed">
        <div id="h-playlists"><div class="nh-skeleton skel"></div></div>
        <div id="h-history"></div>
        <div id="h-releases"></div>
        <div id="h-more"><div id="h-artists"></div><div id="h-chart"></div></div>
        <button id="h-week" data-act="nav" data-view="recap" hidden>
          ${icon('pulse')}<span class="nh-copy"><small>Последние 7 дней</small><b></b></span>
          <span class="nh-copy"><small>Артист недели</small><strong></strong></span>
          <span>Итоги года ${icon('chevronRight')}</span>
        </button>
      </div>
    </div>`;
    const history = () => hist;
    const syncHistory = homeTransport(view, history, signal);
    view.addEventListener('error', e => {
      const img = e.target;
      if (img instanceof HTMLImageElement && img.closest('.nh-song,.nh-quick,.nh-options') && img.getAttribute('src') !== 'brand.png') {
        img.src = 'brand.png';
      }
    }, true);
    const scene = get('.nh-scene');
    const viewport = document.getElementById('scroller');
    HomeAtmosphere.mount(scene, signal, () => {
      const label = scene.querySelector('.nh-greeting span:last-child');
      const text = homeGreeting();
      if (label.textContent !== text) label.textContent = label.title = text;
    });

    const heading = (title, page, link) => `<div class="section-head"><h2>${title}</h2><button class="nh-link" data-act="nav" data-view="${page}">${link}${icon('chevronRight')}</button></div>`;
    const paint = async (selector, fetchItems, render) => {
      const slot = get(selector);
      try {
        const data = await fetchItems();
        if (!alive()) return;
        slot.innerHTML = render(data) || '';
        markHomeSong(slot);
        App.syncShelfMasks(slot);
      } catch {
        if (!alive()) return;
        slot.innerHTML = '<button class="nh-link" data-act="reload-view">Нет данных · Обновить главную</button>';
      }
    };
    const historyReady = api('listeningHistory', 100).then(data => {
      hist = (data || []).slice(0, 30).filter(t => t?.id);
      return homeUnique(hist);
    }).finally(() => { if (alive()) syncHistory(); });
    homeTools(view, history, historyReady, popular, signal);
    // В самом начале уже запрошены коллекция и история. Пока оба слота
    // заняты, даём первому клику шанс отменить ещё не отправленные запросы.
    const opening = !App.collection && !App.demo && !window.__ZG_ARGS__?.screenshot;
    const shelfRequest = (method, ...args) => async () => {
      if (opening) await new Promise(resolve => setTimeout(resolve, 300));
      if (!alive()) return [];
      return api(method, ...args);
    };
    await Promise.all([
      paint('#h-history', () => historyReady, tracks => tracks.length
        ? heading('Недавно слушали', 'history', 'История') + homeRows(tracks, 'Недавно слушали', 6).html : ''),
      paint('#h-playlists', shelfRequest('synthesisPlaylists'), data => {
        const list = (data || []).filter(p => p?.trackCount);
        return list.length ? shelf('Подобрано для вас', list.map(p => playlistCard(p)).join(''), { id: 'homePicks' }) :
          `<button class="nh-link" data-act="nav" data-view="popular">${icon('compass')}Открыть хиты и новинки ${icon('chevronRight')}</button>`;
      }),
      paint('#h-releases', shelfRequest('recommendations', [1, 2]), data => {
        const releases = (data || []).filter(r => r?.__typename === 'Release').slice(0, 12);
        return releases.length ? shelf('Рекомендуемые релизы', releases.map(releaseCard).join('')) : '';
      }),
    ]);
    if (!alive()) return;

    // Дальние блоки не занимают сеть, пока слушатель не приблизится к ним.
    const extra = get('#h-more');
    const load = async () => {
      const ids = Array.from(App.likes.artist || []).slice(0, 12);
      if (ids.length) {
        await paint('#h-artists', () => api('getArtistsShort', ids), items => {
          const artists = (items || []).filter(Boolean);
          return artists.length ? shelf('Любимые исполнители', artists.map(artistCard).join(''), { more: 'data-act="nav" data-view="artists"' }) : '';
        });
      }
      if (!alive()) return;
      await paint('#h-chart', popular, data => {
        const tracks = homeUnique(data?.top?.tracks || []).slice(0, 6);
        return tracks.length ? heading('Сейчас популярно', 'popular', 'Весь чарт') + homeRows(tracks, 'Сейчас популярно').html : '';
      });
    };
    let nearby = false;
    const maybeLoad = () => {
      if (!nearby || imagesHidden() || !alive()) return;
      nearby = false;
      observer.disconnect();
      resumeHomeFeed = null;
      void load();
    };
    const observer = new IntersectionObserver(entries => {
      nearby = entries[entries.length - 1].isIntersecting;
      maybeLoad();
    }, { root: viewport, rootMargin: '0px 0px 80px' });
    observer.observe(extra);
    resumeHomeFeed = maybeLoad;
    signal.addEventListener('abort', () => {
      observer.disconnect();
      if (resumeHomeFeed === maybeLoad) resumeHomeFeed = null;
    }, { once: true });
  };


  // ---------- Популярное: чарт «Топ 100», чарты, артисты и релизы из чарта, хиты десятилетий, подборки ----------
  const TOP_SHOWN = 10;
  async function loadChart() {
    // Главная и миксы потребляют только треки. Не загружаем заодно каталог
    // редакции и все обложки десятилетий.
    const top = await api('popularTop');
    return top?.tracks?.length ? { top } : api('popular');
  }
  Views.popular = async (view, params = {}) => {
    view.innerHTML = `<h1 class="page-title">Популярное</h1>
      <div class="top-hero glass skel-hero"><div class="skel" style="height:100%;border-radius:inherit"></div></div>
      ${skeletonShelf('Чарты и хиты')}${skeletonShelf('Артисты чарта', true)}`;
    const d = await loadChart();
    if (!view.isConnected) return;
    const top = (d.top?.tracks || []).filter(Boolean);
    const chartId = String(d.top?.id || 'top');
    const src = { kind: 'list', title: 'Топ 100 · Zvuk', chartId };
    const tl = trackList(top, src, { head: false, previewRows: params.expanded ? top.length : TOP_SHOWN });
    // артисты и релизы — по порядку мест в чарте, без повторов
    const artists = [];
    const releases = [];
    const seenA = new Set();
    const seenR = new Set();
    for (const t of top) {
      for (const a of t.artists || []) if (a?.id && !seenA.has(a.id) && artists.length < 24) seenA.add(a.id) && artists.push(a);
      const r = t.release;
      if (r?.id && !seenR.has(r.id) && releases.length < 24) seenR.add(r.id) && releases.push({ ...r, artists: t.artists });
    }
    const deferred = d.charts == null && d.decades == null && d.editorial == null;
    const charts = data =>
      (data.charts?.length ? shelf('Чарты и хиты', data.charts.map(playlistCard).join('')) : '') +
      (data.decades?.length ? shelf('Хиты десятилетий', data.decades.map(playlistCard).join('')) : '');
    const editorial = data => data.editorial?.length ?
      `<section class="section"><div class="section-head"><h2>Подборки редакции</h2></div><div class="grid">${data.editorial.map(p => playlistCard(p, { deferFixed: true })).join('')}</div></section>` : '';
    const sections = [
      { key: 'charts', name: 'Чарты', html: deferred ? skeletonShelf('Чарты и хиты') : charts(d) },
      { key: 'artists', name: 'Исполнители', html: artists.length ? shelf('Артисты чарта', artists.map(artistCard).join('')) : '' },
      { key: 'releases', name: 'Релизы', html: releases.length ? shelf('Релизы из чарта', releases.map(releaseCard).join('')) : '' },
      { key: 'editorial', name: 'Подборки', html: deferred ? skeletonShelf('Подборки редакции') : editorial(d) },
    ];
    const text = new Map(top.map(t => [t, normalizedText([t.title, artistsText(t.artists), t.release?.title].join(' '))]));
    const ranks = new Map(top.map((t, index) => [t, index + 1]));
    let filtered;
    function filterChart(box, matches) {
      if (filtered) {
        Lists.delete(filtered.listId);
        for (const state of virtualLists) if (box.contains(state.root)) virtualLists.delete(state);
        box.replaceChildren();
        filtered = null;
      }
      if (!matches) return;
      const found = top.filter(t => matches(text.get(t)));
      if (!found.length) return;
      filtered = trackList(found, { kind: 'list', title: 'Поиск в чарте' }, { head: false, num: t => ranks.get(t) });
      box.innerHTML = `<div class="nd-filtered-head"><h2>${tracksWord(found.length)} из ${top.length}</h2>
        <button class="nd-link" data-act="play-list-all" data-list="${filtered.listId}">${icon('play')}Слушать</button></div>${filtered.html}`;
    }
    const { signal } = pageEvents;
    const refresh = DiscoveryPages.popular(view, params, d, top, { ...tl, chartId, shown: TOP_SHOWN }, sections, signal, normalizedText, filterChart);
    if (!deferred) {
      observeEditorial(view, signal);
      return;
    }
    // Основная часть доступна сразу. Поздний ответ не заменяет открытый чарт,
    // строку поиска, фокус, выделение или уже запущенную очередь.
    const fillShelves = async () => {
      if (signal.aborted || !view.isConnected) return;
      const data = await api('popularShelves').catch(() => null);
      if (signal.aborted || !view.isConnected) return;
      for (const [key, make] of [['charts', charts], ['editorial', editorial]]) {
        const box = view.querySelector('[data-section="' + key + '"]');
        if (!box) continue;
        box.innerHTML = (data && make(data)) || '<div class="empty">Раздел пока недоступен<button class="btn" data-act="reload-view">Повторить</button></div>';
      }
      refresh?.();
      App.syncShelfMasks(view);
      observeEditorial(view, signal);
    };
    // Не занимаем соединения загрузкой нижних разделов, если пользователь
    // сразу открыл трек или перешёл к поиску. Вход в раздел запускает их сразу.
    let started = false;
    const start = () => {
      if (started || signal.aborted) return;
      started = true;
      observer.disconnect();
      clearTimeout(timer);
      void fillShelves();
    };
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) start();
    }, { root: $('#scroller'), rootMargin: '100px 0px' });
    const timer = setTimeout(() => {
      if (!document.hidden && !navigator.connection?.saveData && !Player.waitingForNetwork) start();
    }, 1400);
    signal.addEventListener('abort', () => {
      observer.disconnect();
      clearTimeout(timer);
    }, { once: true });
    for (const section of view.querySelectorAll('[data-section="charts"], [data-section="editorial"]')) {
      observer.observe(section);
    }
  };

  function observeEditorial(view, signal) {
    // Фиксированные обложки редакции нередко имеют ширину 1000 px.
    // Подключаем их незадолго до появления подборок в области прокрутки.
    const pending = view.querySelectorAll('img[data-pending-cover]');
    if (pending.length) {
      const retries = new Map();
      const attempts = new WeakMap();
      const retry = image => {
        clearTimeout(retries.get(image));
        retries.delete(image);
        if (!view.contains(image) || !image.isConnected) return;
        if (!navigator.onLine) {
          retries.set(image, null);
          return;
        }
        image.dataset.pendingCover = attempts.get(image).url;
        if (imagesHidden()) resumeEditorial = observe;
        else observer.observe(image);
      };
      // Пока ждём, на карточке остаётся заглушка. Повторно проверяем
      // видимость, чтобы не грузить уже прокрученные подборки.
      const requestCover = image => {
        const state = attempts.get(image) || { url: image.dataset.pendingCover, count: 0 };
        attempts.set(image, state);
        state.count++;
        if (state.count <= 3) {
          image.addEventListener('error', () => {
            if (signal.aborted || !view.contains(image)) return;
            // После двух повторов оставляем одну попытку только на возврат сети.
            const delay = state.count === 1 ? 1500 : 5000;
            const timed = state.count < 3 && navigator.onLine;
            retries.set(image, timed ? setTimeout(retry, delay, image) : null);
          }, { once: true });
        }
        image.removeAttribute('data-pending-cover');
        image.src = state.url;
      };
      window.addEventListener('online', () => {
        for (const image of [...retries.keys()]) retry(image);
      }, { signal });
      // При сворачивании запоминаем только необходимость новой проверки.
      // После восстановления положение страницы уже могло измениться.
      const observe = () => {
        resumeEditorial = null;
        if (!view.isConnected) return;
        view.querySelectorAll('img[data-pending-cover]').forEach(image => observer.observe(image));
      };
      const observer = new IntersectionObserver(entries => {
        if (!view.isConnected) return;
        if (imagesHidden()) {
          observer.disconnect();
          resumeEditorial = observe;
          return;
        }
        for (const { target, isIntersecting, boundingClientRect } of entries) {
          if (!isIntersecting || !target.isConnected || !target.hasAttribute('data-pending-cover')) continue;
          observer.unobserve(target);
          if (boundingClientRect.bottom > 0 && boundingClientRect.top < innerHeight) target.fetchPriority = 'high';
          requestCover(target);
        }
      }, { root: document.getElementById('scroller'), rootMargin: '1200px 0px' });
      signal.addEventListener('abort', () => {
        for (const timer of retries.values()) clearTimeout(timer);
        retries.clear();
        if (resumeEditorial === observe) resumeEditorial = null;
        observer.disconnect();
      }, { once: true });
      if (imagesHidden()) resumeEditorial = observe;
      else observe();
    }
  }
  Views.topToggle = (btn) => {
    const box = document.getElementById('topList');
    if (!box) return;
    const collapsed = box.classList.toggle('collapsed');
    const root = box.querySelector('[data-list-root]');
    const total = Lists.get(root?.dataset.listRoot)?.tracks.length || 0;
    App.route.params.expanded = !collapsed;
    btn.textContent = collapsed ? `Показать все ${total}` : 'Свернуть';
    if (collapsed) App.clearSelection?.(box);
    btn.setAttribute('aria-expanded', String(!collapsed));
    showTracks(box, collapsed ? TOP_SHOWN : total);
    if (collapsed && btn.getBoundingClientRect().top < 54)
      btn.scrollIntoView({ block: 'start', behavior: CollectionPages.calm() ? 'instant' : 'smooth' });
  };

  // ---------- Персональный поток ----------
  function flowHero() {
    const shapes = [
      ['Цветок', 'M12 7c-5-8-10 1-4 3-10-1-5 10 1 5-6 7 6 10 6 1 6 7 12-4 3-5 8-4-1-12-6-4Z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z'],
      ['Корона', 'M12 2v3m5-1.7L15.5 6M20.7 7 18 8.5M22 12h-3m1.7 5L18 15.5m-1 5.2L15.5 18M12 22v-3m-5 1.7L8.5 18M3.3 17 6 15.5M2 12h3M3.3 7 6 8.5m1-5.2L8.5 6M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z'],
      ['Трилистник', 'M12 15C6 15 2 14 3 10s6-3 11 1 7 8 3 10-7-4-8-10 0-9 3-9 5 5 2 11-7 9-10 6 1-7 5-9 11-4 12 0-4 5-9 5Z'],
    ];
    const presetIcons = ['sparkle','bolt','moon','note','shuffle'];
    return `<section class="nf-stage" aria-label="Мой поток">
      <div class="nf-deck">
        <div class="nf-art">
          <div class="nf-light" aria-hidden="true"></div>
          <div class="nf-light nf-afterglow" aria-hidden="true"></div>
          <canvas aria-hidden="true"></canvas>
        </div>
        <div class="nf-eyebrow"><span class="nf-bars" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span><div class="nf-state"><span class="nf-status" role="status"></span><span class="nf-detail"></span></div></div>
        <button type="button" id="waveOrb" class="nf-play" data-act="wave-toggle">${icon('play')}<span class="nf-glyph" aria-hidden="true"><i></i><i></i></span><span class="nf-label"></span></button>
        <div class="nf-track">
          <div class="nf-copy" aria-live="polite" aria-atomic="true">
            <h1 class="nf-title"></h1>
            <p class="nf-sub"></p>
          </div>
          <button type="button" class="nf-next" data-act="next" title="Следующий трек" aria-label="Следующий трек" hidden>${icon('next')}</button>
        </div>
        <div class="nf-forms" role="group" aria-label="Форма сцены">
          <i aria-hidden="true"></i>
          ${shapes.map(([name,d],i)=>`<button type="button" data-shape="${i}" aria-pressed="${i===0}" aria-label="${name}" title="${name}"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="1.8"><path d="${d}"/></svg></button>`).join('')}
        </div>
        <button type="button" class="nf-tune" aria-controls="nfPresets" aria-expanded="false">${icon('eq')}Настроить${icon('chevronDown')}</button>
      </div>
      <div class="nf-tray" id="nfPresets" role="group" aria-label="Быстрые настройки потока" inert>
        <div><div class="nf-options">${PRESETS.map((p,i)=>`<button type="button" data-preset="${p.id}">${icon(presetIcons[i])}${p.random?'Случайно':p.label}</button>`).join('')}<span class="nf-filter-summary"></span></div></div>
      </div>
    </section>`;
  }

  function mountFlow(stage, signal) {
    const find = sel => stage.querySelector(sel);
    const scene = FlowScene.mount(stage, signal);
    const copy = find('.nf-copy'), title = find('.nf-title'), sub = find('.nf-sub');
    const play = find('.nf-play'), next = find('.nf-next'), tune = find('.nf-tune');
    const tray = find('.nf-tray'), forms = find('.nf-forms'), marker = forms.querySelector('i');
    const presets = [...tray.querySelectorAll('[data-preset]')];
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const animate = (el, frames, duration, delay=0) => {
      el.getAnimations().forEach(a => a.cancel());
      if (motion.matches || document.body.matches('.reduce-motion,.perf-eco')) return;
      el.animate(frames, { duration, delay, easing:'cubic-bezier(.2,.8,.2,1)', fill:'backwards' });
    };
    const rise = [{opacity:0,transform:'translateY(12px)'},{opacity:1,transform:'none'}];
    // Две половины треугольника расходятся в полосы паузы.
    const glyph = [...play.querySelectorAll('.nf-glyph i')];
    const playPaths = ['polygon(13% 4%, 50% 25%, 50% 75%, 13% 96%)','polygon(49% 24%, 94% 49%, 94% 51%, 49% 76%)'];
    const pausePaths = ['polygon(17% 9%, 40% 9%, 40% 91%, 17% 91%)','polygon(60% 9%, 83% 9%, 83% 91%, 60% 91%)'];
    let lastIcon;
    const sync = () => {
      const w = App.settings.wave || {};
      const track = Player.source?.kind === 'wave' ? Player.current : null;
      const live = wavePlaying();
      const pending = Player._waitingSource && !track;
      const buffering = track && Player._wantPlay && (Player._loadingStream || Player.waitingForNetwork);
      const label = pending ? 'Запуск…' : buffering ? 'Отменить' : live ? 'Пауза' : track ? 'Продолжить' : 'Слушать';
      const status = Player.waitingForNetwork && track ? 'Ожидание сети' : pending || buffering ? 'Подбираем музыку' : live ? 'Мой поток · В эфире' : track ? 'Мой поток · На паузе' : 'Персональное радио';
      const heading = track?.title || 'Мой поток';
      const summary = waveSummary(w).replace(/^Настроено: /,'');
      const description = track ? artistsText(track.artists) || 'Неизвестный исполнитель' : 'Музыка по вашему вкусу';
      const filterText = Object.keys(waveOptions(w)).length ? summary.charAt(0).toUpperCase()+summary.slice(1) : 'Без фильтров';
      stage.classList.toggle('is-live',live);
      stage.classList.toggle('has-track',!!track);
      const info = find('.nf-status'), detail = find('.nf-detail');
      if (info.textContent !== status) info.textContent = status;
      if (detail.textContent !== filterText) {
        detail.title = detail.textContent = filterText;
        find('.nf-filter-summary').textContent = 'Сейчас · ' + filterText;
        tune.setAttribute('aria-label','Настроить поток. ' + filterText);
      }
      if (title.textContent!==heading || sub.textContent!==description) {
        title.title = title.textContent = heading;
        sub.title = sub.textContent = description;
        animate(copy,rise,470);
      }
      play.disabled = !!pending;
      play.setAttribute('aria-label', label+' · Мой поток');
      play.querySelector('.nf-label').textContent = label;
      play.title = label;
      const showPause = !!(live || buffering);
      if (lastIcon!==showPause) {
        const paths = showPause ? pausePaths : playPaths;
        glyph.forEach((piece,i)=>{
          const before=getComputedStyle(piece).clipPath;
          piece.style.clipPath=paths[i];
          if (lastIcon!=null) animate(piece,[{clipPath:before},{clipPath:paths[i]}],320);
        });
        if (lastIcon!=null) animate(play,[{transform:'scale(.89)'},{transform:'scale(1.055)',offset:.55},{transform:'none'}],460);
        lastIcon=showPause;
      }
      next.hidden = !track;
      for (const btn of presets) {
        const ref = PRESETS.find(p=>p.id===btn.dataset.preset).w;
        if (!ref) continue;
        const genres = w.genres || [];
        const match = ['mood','lang','pop'].every(k=>(w[k]||'any')===ref[k]) &&
          ref.genres.length===genres.length && ref.genres.every(g=>genres.includes(g));
        btn.setAttribute('aria-pressed',String(match));
      }
      scene.update(live,w.mood || 'any');
    };
    const toggle = open => {
      const before = getComputedStyle(tray).gridTemplateRows;
      tune.setAttribute('aria-expanded',String(open));
      tray.inert = !open;
      const after = open ? tray.firstElementChild.scrollHeight+'px' : '0px';
      animate(tray,[{gridTemplateRows:before},{gridTemplateRows:after}],open?360:260);
      if (open) presets.forEach((b,i)=>animate(b,rise,360,35+i*38));
    };
    tune.addEventListener('click',()=>toggle(tray.inert),{signal});
    stage.addEventListener('keydown',e=>{
      if (e.key==='Escape' && !tray.inert) {
        e.stopPropagation();
        toggle(false);
        tune.focus({preventScroll:true});
      }
    },{signal});
    tray.addEventListener('click',e=>{
      const btn=e.target.closest('[data-preset]');
      if (!btn) return;
      const preset=PRESETS.find(p=>p.id===btn.dataset.preset);
      const cur=App.settings.wave || {};
      App.saveWave(preset.random ? randomWave(cur) : {...cur,...preset.w},true);
    },{signal});
    forms.addEventListener('click',e=>{
      const btn=e.target.closest('[data-shape]');
      if (!btn || btn.getAttribute('aria-pressed')==='true') return;
      const before=getComputedStyle(marker).transform;
      const index=Number(btn.dataset.shape);
      const after=`translateX(${index*100}%)`;
      marker.style.transform=after;
      animate(marker,[{transform:before},{transform:after}],440);
      forms.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b===btn)));
      scene.shape(index);
    },{signal});
    for (const name of ['state','track','queue','loading','stream']) Player.events.addEventListener(name,sync,{signal});
    // При отмене до получения аудиопотока событие pause может не прийти.
    play.addEventListener('click',()=>{
      if (Player._loadingStream) requestAnimationFrame(()=>{ if (!signal.aborted) sync(); });
    },{signal});
    stage.addEventListener('flowchange',sync,{signal});
    sync();
    animate(find('.nf-art canvas'),[{opacity:0,transform:'scale(.78)'},{opacity:1,transform:'none'}],860);
    animate(play,[{opacity:0,transform:'scale(.65)'},{opacity:1,transform:'none'}],520);
  }


  Views.wave = async (view) => {
    const w = App.settings.wave || {};
    const mood = MOODS.find((m) => m.id === (w.mood || 'any')) || MOODS[0];
    const moodNotes = {
      any: 'Доверьтесь музыкальному потоку',
      energetic: 'Темп, драйв и энергия',
      fun: 'Светлые треки и хороший настрой',
      calm: 'Мягкое звучание без спешки',
      sad: 'Тихие эмоции и атмосфера',
    };
    const selectedWorld = OrbitWorlds.get(w.world);
    const liquid = document.body.classList.contains('design-liquid');
    const zeroGravity = !liquid && !document.body.classList.contains('design-classic');
    const pills = (key, list, cur) =>
      `<div class="opt-pills">${list.map((o) => `<button class="opt-pill${(cur || 'any') === o.id ? ' on' : ''}" style="--m1:${mood.c[0]};--m2:${mood.c[1]}" data-act="wave-set" data-key="${key}" data-val="${o.id}" aria-pressed="${(cur || 'any') === o.id}"><span class="opt-icon">${icon(o.icon)}</span><span class="opt-copy"><b>${o.label}</b><small>${o.hint}</small></span><span class="opt-check" aria-hidden="true">${icon('check')}</span></button>`).join('')}</div>`;
    const heroMarkup = liquid ? flowHero() : `
      <section class="wv-hero orbit-observatory glass panel${zeroGravity ? ' lunar-terminal' : ''}" style="--mood-a:${mood.c[0]};--mood-b:${mood.c[1]}">
        <button class="wv-focus-btn" id="waveFocusBtn" data-act="wave-focus" title="Режим погружения (Esc — выход)">${icon('fullscreen')}<span>Погрузиться</span></button>
        <canvas class="wv-cosmos" id="waveCosmos" aria-hidden="true"></canvas>
        <div class="wv-ring-seek" id="waveRingSeek" role="slider" tabindex="-1" aria-label="Позиция трека на кольце" aria-valuemin="0" aria-valuenow="0" aria-disabled="true" title="Нажмите на кольцо для перемотки"></div>
        <div class="wv-vignette" aria-hidden="true"></div>
        <div class="wv-coordinates" aria-hidden="true"><span>ZVUK / ЭФИР</span><i></i><span>ЖИВОЙ МУЗЫКАЛЬНЫЙ ПОТОК</span></div>
        <div class="wv-copy">
          <div class="wv-kicker"><span class="wv-live-dot"></span>Настраивается под ваш вкус</div>
          <h1 class="wv-title">${zeroGravity ? '<span class="lunar-title-white">Музыкальная</span> <span class="lunar-title-accent">орбита</span>' : 'Музыкальная <span>орбита</span>'}</h1>
          <p class="wv-sub" id="waveSummary">${esc(waveSummary())}</p>
          <div class="wv-mood-note" id="waveMoodNote">${icon(mood.icon)}<span>${w.world && selectedWorld.id !== 'any' ? esc(selectedWorld.description) : moodNotes[mood.id]}</span></div>
          <div class="wv-focus-transport">
            <div class="wv-focus-play-slot" id="wavePlaySlot"></div>
            <div class="wv-focus-transport-copy"><b id="waveTransportTitle">Запустить орбиту</b><span>Пробел — старт / пауза</span></div>
          </div>
          <div class="wv-focus-volume">
            <button class="icon-btn" id="waveVolBtn" data-act="mute" title="Выключить / включить звук" aria-label="Выключить или включить звук">${icon(Player.muted || Player.volume === 0 ? 'vol0' : Player.volume < 0.5 ? 'vol1' : 'vol2')}</button>
            <div class="slider vol" id="waveVol" title="Громкость"><div class="fill"></div><div class="thumb"></div></div>
            <span id="waveVolVal">${Math.round((Player.muted ? 0 : Player.volume) * 100)}%</span>
          </div>
          <div class="wv-focus-seek"><span id="waveSeekCur">${fmtTime(Player.audio.currentTime || 0)}</span><div class="slider seek" id="waveSeek" title="Позиция трека"><div class="buf"></div><div class="fill"></div><div class="thumb"></div></div><span id="waveSeekDur">${fmtTime(Player.audio.duration || 0)}</span></div>
          ${zeroGravity ? `<div class="lunar-dock"><div class="lunar-terminal-play">${portalHtml()}</div><div id="wvNowSlot">${waveNowHtml()}</div></div>` : `<div id="wvNowSlot">${waveNowHtml()}</div>`}
          <div class="wv-world-guide">${icon('sparkle')}<span><b id="waveWorldName">${esc(selectedWorld.name)}</b><small id="waveWorldHint">В погружении доступны отдельные музыкальные миры</small></span><kbd>0–6</kbd></div>
        </div>
        <div class="wv-portal">
          <div class="wv-orbital-map" aria-hidden="true"><div class="wv-map-label"><span>ОРБИТАЛЬНАЯ КАРТА</span><i>LIVE</i></div><i class="wv-orbit-line l1"></i><i class="wv-orbit-line l2"></i><i class="wv-orbit-line l3"></i><i class="wv-orbit-moon m1"></i><i class="wv-orbit-moon m2"></i><i class="wv-orbit-moon m3"></i><span class="wv-orbit-coordinate c1">01 / ВКУС</span><span class="wv-orbit-coordinate c2">02 / НАСТРОЕНИЕ</span><span class="wv-orbit-coordinate c3">03 / ОТКРЫТИЯ</span></div>
            ${zeroGravity ? '' : portalHtml()}
            <div class="wv-instrument-action"><span>ЦЕНТР ОРБИТЫ</span><small>Старт / пауза персонального потока</small></div>
        </div>
        ${zeroGravity ? `<div class="lunar-orbit-caption" aria-hidden="true"><span>ОРБИТА 01 / ${esc(w.world && selectedWorld.id !== 'any' ? selectedWorld.name : (w.genres || []).length ? GENRES.filter((g) => w.genres.includes(g[0])).map((g) => g[1]).join(' · ') : mood.label)}</span><span>СИГНАЛ СТАБИЛЕН</span></div>` : ''}
        <div class="wv-focus-footer"><div class="wv-portal-label"><span></span>Пространство потока<span></span></div><div class="wv-portal-sub">Музыка формирует пространство вокруг вас</div><div class="wv-orbit-time" aria-hidden="true"><span data-ring-current>0:00</span><i></i><span data-ring-duration>0:00</span></div></div>
      </section>`;
    view.innerHTML = `${heroMarkup}
      <section class="wv-console glass">
        <div class="wv-console-head">
          <div><span class="wv-section-kicker">Пульт потока</span><h2>Соберите свой поток</h2></div>
          <p>Поток подстроится автоматически</p>
        </div>
        <div class="mood-tiles">${MOODS.map((m) => `<button class="mood${(w.mood || 'any') === m.id ? ' on' : ''}" style="--m1:${m.c[0]};--m2:${m.c[1]}" data-act="wave-set" data-key="mood" data-val="${m.id}" aria-pressed="${(w.mood || 'any') === m.id}" title="${moodNotes[m.id]}">
          <span class="mood-icon">${icon(m.icon)}</span><span class="mood-copy"><b>${m.label}</b><small>${moodNotes[m.id]}</small></span><span class="mood-check">${icon('check')}</span>
        </button>`).join('')}</div>
        <div class="wv-tune-grid">
          <section class="wv-tune-block"><h3>${icon('globe')}Язык звучания</h3>${pills('lang', LANGS, w.lang)}</section>
          <section class="wv-tune-block"><h3>${icon('compass')}Характер открытий</h3>${pills('pop', POPS, w.pop)}</section>
        </div>
        <section class="wv-genres">
          <div class="wv-genre-head"><h3>${icon('note')}Жанровый спектр</h3><div class="wv-genre-tools"><span id="genreCount">${(w.genres || []).length ? `Выбрано: ${(w.genres || []).length}` : 'Все жанры'}</span>
            <button class="more${(w.genres || []).length ? '' : ' hidden'}" data-act="wave-genre" data-val="__clear" id="genreClear">Сбросить</button></div></div>
          <div class="chips">${GENRES.map(([id, label]) => `<button class="chip${(w.genres || []).includes(id) ? ' on' : ''}" data-act="wave-genre" data-val="${id}" aria-pressed="${(w.genres || []).includes(id)}">${label}</button>`).join('')}</div>
        </section>
      </section>
      <div id="waveNow"></div>
      <div id="waveEditorial">${skeletonShelf('Волны по жанрам и настроениям')}</div>`;
    if (liquid) {
      mountFlow(view.querySelector('.nf-stage'), pageEvents.signal);
    } else {
      const calm = Custom.s.reduceMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
      const cosmos = attachCosmos(view.querySelector('#waveCosmos'), pointer);
      Views._bindWaveVolume?.(pageEvents.signal);
      Views._bindWaveSeek?.(pageEvents.signal);
      if (calm && cosmos) requestAnimationFrame(() => requestAnimationFrame(() => cosmos.stop()));
      const hero = view.querySelector('.wv-hero');
      if (!calm && !zeroGravity) {
        let px = 0;
        let py = 0;
        let raf = 0;
        const paint = () => {
          raf = 0;
          if (!hero.isConnected) return;
          pointer.tx = px;
          pointer.ty = py;
          hero.style.setProperty('--px', px.toFixed(3));
          hero.style.setProperty('--py', py.toFixed(3));
        };
        hero.addEventListener('pointermove', (e) => {
          const r = hero.getBoundingClientRect();
          px = (e.clientX - r.left) / r.width - 0.5;
          py = (e.clientY - r.top) / r.height - 0.5;
          if (!raf) raf = requestAnimationFrame(paint);
        });
        hero.addEventListener('pointerleave', () => {
          px = py = 0;
          if (!raf) raf = requestAnimationFrame(paint);
        });
      }
    }
    Views._waveNow(view);
    try {
      const waves = await api('getWaves', App.waveIds);
      const el = view.querySelector('#waveEditorial');
      if (el) el.innerHTML = waves.length ? shelf('Волны по жанрам и настроениям', waves.map(waveCard).join('')) : '';
    } catch {
      const el = view.querySelector('#waveEditorial');
      if (el) el.innerHTML = '';
    }
  };
  Views._waveTune = (w) => {
    $('.nf-stage')?.dispatchEvent(new Event('flowchange'));
    const mood = MOODS.find((m) => m.id === (w.mood || 'any')) || MOODS[0];
    const world = OrbitWorlds.get(w.world);
    const hasWorld = w.world && world.id !== 'any';
    const hero = $('.wv-hero');
    if (hero) {
      hero.style.setProperty('--mood-a', hasWorld ? world.color : mood.c[0]);
      hero.style.setProperty('--mood-b', hasWorld ? world.accent : mood.c[1]);
    }
    const note = $('#waveMoodNote');
    if (note) {
      const text = {
        any: 'Доверьтесь музыкальному потоку',
        energetic: 'Темп, драйв и энергия',
        fun: 'Светлые треки и хороший настрой',
        calm: 'Мягкое звучание без спешки',
        sad: 'Тихие эмоции и атмосфера',
      }[mood.id];
      note.innerHTML = `${icon(hasWorld ? world.icon : mood.icon)}<span>${esc(hasWorld ? world.description : text)}</span>`;
    }
    const worldName = $('#waveWorldName');
    if (worldName) worldName.textContent = world.name;
    const worldHint = $('#waveWorldHint');
    if (worldHint) worldHint.textContent = hasWorld ? world.short : 'Нажмите на планету — включится её музыкальный мир';
    const count = $('#genreCount');
    if (count) count.textContent = (w.genres || []).length ? `Выбрано: ${(w.genres || []).length}` : 'Все жанры';
    $$('[data-act="wave-set"]').forEach((b) => b.setAttribute('aria-pressed', String((w[b.dataset.key] || 'any') === b.dataset.val)));
    $$('[data-act="wave-genre"]').forEach((b) => b.dataset.val !== '__clear' && b.setAttribute('aria-pressed', String((w.genres || []).includes(b.dataset.val))));
  };
  Views._waveNow = (view = document.getElementById('view')) => {
    const flowTitle = view.querySelector('#homeFlowTitle');
    if (flowTitle) {
      const track = Player.source?.kind === 'wave' ? Player.current : null;
      flowTitle.textContent = track?.title || 'Музыка под ваше настроение';
      const artist = view.querySelector('#homeFlowArtist');
      if (artist) artist.textContent = track ? artistsText(track.artists) : 'Нажмите Play — остальное подберёт Zvuk Nova';
    }
    const root = document.body.classList.contains('wave-focus') ? document : view;
    const slot = root.querySelector('#wvNowSlot');
    if (slot) slot.innerHTML = waveNowHtml();
    const el = view.querySelector('#waveNow');
    if (!el) return;
    if (Player.source?.kind !== 'wave' && Player.source?.kind !== 'ewave' && Player.source?.kind !== 'radio') {
      if (el.dataset.queueList) Lists.delete(el.dataset.queueList);
      delete el.dataset.queueList;
      el.replaceChildren();
      return;
    }
    const upcoming = Player.queue.slice(Math.max(0, Player.index), Player.index + 8);
    const previous = Lists.get(el.dataset.queueList);
    const title = Player.source.title || '';
    if (previous && previous.index === Player.index && previous.title === title &&
        previous.tracks.length === upcoming.length && upcoming.every((track, i) => previous.tracks[i] === track)) return;
    if (previous) Lists.delete(el.dataset.queueList);
    const listId = registerList(upcoming, null);
    el.dataset.queueList = listId;
    Object.assign(Lists.get(listId), { index: Player.index, title });
    el.innerHTML = `<section class="section"><div class="section-head"><h2>В очереди · ${esc(Player.source.title || '')}</h2></div>
      <div class="tracks">${upcoming.map((t, i) => trackRow(t, i, listId, { num: () => (i === 0 ? '▶' : i) })).join('')}</div></section>`;
    el.querySelectorAll('.tr').forEach((row, i) => (row.dataset.queueIdx = Player.index + i));
  };

  // Собственная сцена живёт ровно до смены страницы. Остальной каталог подключается отдельно.
  Views.games = Views.pulse = view => GamesHub.show(view);
  Views.resonance = view => GamesHub.play(view);

  // ---------- Поле поиска ----------
  // Поле живёт в тулбаре, а страницу перерисовывает приложение: при каждом рендере значение
  // поля перезаписывается обрезанным запросом. Запоминаем набранное и возвращаем его вместе
  // с позицией курсора — иначе символы исчезают сами, а курсор прыгает в конец строки.
  const searchField = { value: '', start: 0, end: 0 };
  function watchSearchField() {
    const input = document.getElementById('searchInput');
    if (!input || input.dataset.novaWatched) return input;
    input.dataset.novaWatched = '1';
    const remember = () => {
      searchField.value = input.value;
      searchField.start = input.selectionStart == null ? input.value.length : input.selectionStart;
      searchField.end = input.selectionEnd == null ? input.value.length : input.selectionEnd;
    };
    ['input', 'keyup', 'click', 'select', 'focus'].forEach((type) => input.addEventListener(type, remember));
    return input;
  }
  /** Возвращает набранный текст, если приложение обрезало его при перерисовке страницы. */
  function restoreSearchField() {
    const input = watchSearchField();
    if (!input) return;
    const typed = searchField.value;
    if (!typed || typed === input.value || typed.trim() !== input.value) return;
    input.value = typed;
    try { input.setSelectionRange(searchField.start, searchField.end); } catch {}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watchSearchField, { once: true });
  else watchSearchField();

  // ---------- Поиск ----------
  // Живой поиск обновляет только блок выдачи: страница целиком не пересобирается.
  // Полная пересборка на каждый ввод заново создавала все обложки и перерисовывала панели —
  // из-за этого интерфейс подвисал на каждом нажатии.
  const SEARCH_WAVES = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'];
  let searchWavesPromise;
  function loadSearchWavesLater(view) {
    const box = view.querySelector('#searchWaves');
    if (!box || box.children.length) return;
    box.innerHTML = skeletonShelf('Волны редакции');
    const start = async () => {
      if (!box.isConnected) return;
      if (!searchWavesPromise) {
        searchWavesPromise = api('getWaves', SEARCH_WAVES).catch(() => []);
      }
      const items = await searchWavesPromise;
      if (!items?.length) searchWavesPromise = null;
      if (!box.isConnected) return;
      if (items?.length) {
        box.innerHTML = DiscoveryPages.waveCards(items);
        return;
      }
      box.innerHTML = '<div class="nd-empty" role="status">Не удалось загрузить волны<button class="btn">Повторить</button></div>';
      box.querySelector('button').addEventListener('click', () => {
        api.invalidate('getWaves:');
        box.replaceChildren();
        loadSearchWavesLater(view);
      }, { once: true });
    };
    if (window.requestIdleCallback) requestIdleCallback(start, { timeout: 1200 });
    else setTimeout(start, 250);
  }
  // Пять строк сразу, остальные — по кнопке: лишние обложки не качаем и не рисуем.
  function searchTracksBlock(tracks, q) {
    const listId = registerList(tracks, { kind: 'list', title: `Поиск: ${q}`, fromSearch:true });
    const options = { head: false, compact: true };
    Lists.get(listId).options = options;
    const rows = tracks.slice(0, 5).map((t, i) => trackRow(t, i, listId, options)).join('');
    return { listId, html: `<div class="tracks compact" data-list-root="${listId}">${rows}</div>` };
  }
  // Originals stay separate so the server's best result, playlists and counts remain intact.
  function originalArtistButton(a){
    return `<button class="oa-artist" data-act="nav" data-view="artist" data-id="${esc(a.id)}">${icon('mic')}<b>${esc(a.title)}</b><span>${a.records.length}</span>${icon('chevronRight')}</button>`;
  }
  async function originalResults(host,q){
    const old=host.querySelector('[data-list-root]');
    if(old)Lists.delete(old.dataset.listRoot);
    host.hidden=true;
    host.replaceChildren();
    const ticket=host._ticket=(host._ticket||0)+1;
    if(q.length<2||!Originals.active()||!Originals.settings.community)return;
    const db=Originals.catalogIndex||await Originals.load();
    if(!host.isConnected || ticket!==host._ticket || db!==Originals.catalogIndex)return;
    const data=db?.search(q);
    if(!data)return;
    const list=data.records.slice(0,5).map(r=>OriginalCatalog.virtual(r));
    const tl=trackList(list,{kind:'list',title:'Оригиналы · '+q},{head:false,compact:true,album:false});
    host.innerHTML=`<header><strong>${icon('wave')}Оригиналы</strong><span>Каталог сообщества</span></header>
      <div class="oa-artists">${data.artists.map(originalArtistButton).join('')}</div>
      ${tl.html}${data.records.length>list.length?'<button class="ov-chip oa-more">Все записи · '+data.records.length+'</button>':''}`;
    host.querySelector('.oa-more')?.addEventListener('click',()=>App.navigate('archive',{q}));
    host.hidden=false;
  }
  async function archivePage(view,{id,q='',album='',filter=''}){
    const params=App.route.params;
    view.innerHTML=skeletonPage();
    const db=Originals.catalogIndex||await Originals.load();
    if(!view.isConnected||params!==App.route.params)return;
    const artist=id&&db?.directory.get(id.slice('nova-artist-'.length));
    const rows=artist?.records || (!id&&db?.search(q)?.records) || [];
    if(!rows.length){
      view.innerHTML='<div class="nd-empty">Включите «Оригинальные версии» и обновите каталог в настройках звука.</div>';
      return;
    }
    const label=artist?.title||q;
    const albums=[...new Set(rows.map(r=>r.album).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ru'));
    view.innerHTML=`<section class="oa-page">
      <header class="oa-head"><div class="oa-disc">${icon('wave')}</div>
      <div><small>Оригиналы · Каталог сообщества</small><h1>${esc(label)}</h1>
      <p>${tracksWord(rows.length)}${albums.length?' · '+albums.length+' '+plural(albums.length,'релиз','релиза','релизов'):''}</p></div>
      <button class="oa-play">${icon('play')}Слушать</button></header>
      <div class="oa-filter"><input type="search" aria-label="Поиск по записям" placeholder="Поиск по записям"><select aria-label="Релиз"><option value="">Все релизы</option>${albums.map(a=>'<option>'+esc(a)+'</option>').join('')}</select><span></span></div>
      <div class="oa-list"></div></section>`;
    const field=view.querySelector('input'),select=view.querySelector('select'),play=view.querySelector('.oa-play');
    const box=view.querySelector('.oa-list');
    select.value=albums.includes(album)?album:'';
    field.value=filter;
    let current=null;
    function draw(){
      if(current)Lists.delete(current.listId);
      params.album=select.value;
      params.filter=field.value;
      const terms=OriginalCatalog.norm(field.value).split(' ');
      const tracks=rows.filter(r=>(!select.value||r.album===select.value)&&terms.every(w=>r.text.includes(w)||r.latinText.includes(OriginalCatalog.roman(w))))
        .map(r=>OriginalCatalog.virtual(r));
      current=trackList(tracks,{kind:'list',title:params.album||label},{head:false});
      box.innerHTML=tracks.length?current.html:'<div class="nd-empty">Нет совпадений</div>';
      view.querySelector('.oa-filter span').textContent=tracksWord(tracks.length);
      play.disabled=!tracks.length;
      play.onclick=()=>Player.playList(tracks,0,{kind:'list',title:params.album||label});
      virtualize(box);
    }
    field.oninput=select.onchange=draw;
    draw();
  }
  Views.archive=archivePage;

  Views.search = async (view, params = {}) => {
    restoreSearchField();
    const q = (params.q || '').trim();
    params.q = q;
    view.innerHTML = `<div class="nd nd-search">
      <div id="searchIdle" hidden></div>
      <div class="nd-query" hidden>
        <div class="nc nd-head"><header class="nc-top">
          <h1 class="page-title" id="searchTitle"></h1>
          <button class="nd-clear" title="Очистить запрос" aria-label="Очистить запрос">${icon('close')}</button>
        </header></div>
        <div class="oa-results" hidden></div>
        <div id="searchResults"></div>
      </div>
    </div>`;
    view.addEventListener('click', (event) => {
      if (!event.target.closest('.nd-clear, [data-clear-query]')) return;
      const input = document.getElementById('searchInput');
      input.value = '';
      App.route.params = { q: '' };
      Views.searchResults('');
      input.focus();
    });
    await updateSearch(view, q, false);
  };

  function searchShelvesHtml(r) {
    const section = DiscoveryPages.section;
    return (r.artists.length ? section('artists', shelf('Исполнители', r.artists.map(artistCard).join(''))) : '')
      + (r.releases.length ? section('releases', shelf('Альбомы и синглы', r.releases.map(releaseCard).join(''))) : '')
      + (r.playlists.length ? section('playlists', shelf('Плейлисты', r.playlists.map(playlistCard).join(''))) : '');
  }

  function releaseSearchLists(box) {
    box._tabs?.dispose();
    box._tabs = null;
    App.clearSelection?.(box);
    for (const node of box.querySelectorAll('.top-card[data-list], [data-list-root]')) {
      Lists.delete(node.dataset.listRoot || node.dataset.list);
    }
    box.replaceChildren();
    delete box.dataset.searchQ;
    delete box._searchData;
  }

  async function updateSearch(view, q, live, more = null) {
    const box = view.querySelector('#searchResults');
    if (!box) return false;
    const params = App.route.params;
    const archive=view.querySelector('.oa-results');
    if (!more) void originalResults(archive,q);
    const title = view.querySelector('#searchTitle');
    title.textContent = title.title = q;
    const idle = view.querySelector('#searchIdle');
    idle.hidden = !!q;
    view.querySelector('.nd-query').hidden = !q;
    const request = box._searchRequest = (box._searchRequest || 0) + 1;
    const current = () => box.isConnected && request === box._searchRequest && App.route.params === params;
    if (live) document.getElementById('scroller').scrollTop = 0;
    if (!q) {
      releaseSearchLists(box);
      box.inert = false;
      box.removeAttribute('aria-busy');
      DiscoveryPages.idle(view, pageEvents.signal);
      loadSearchWavesLater(view);
      return true;
    }
    const limit = (params.searchLimit || 30) + (more ? 30 : 0);
    box.setAttribute('aria-busy', 'true');
    if (!more) box.inert = true;
    else {
      more.disabled = true;
      more.textContent = 'Загрузка…';
    }
    if (!box.children.length) box.innerHTML = skeletonShelf('Треки');
    let r;
    try {
      r = await api('search', q, limit);
    } catch (e) {
      if (current() && more) {
        box.removeAttribute('aria-busy');
        more.disabled = false;
        more.textContent = 'Повторить загрузку';
        toast('Не удалось загрузить продолжение. Найденное осталось на месте.', {error:true});
      } else if (current()) {
        releaseSearchLists(box);
        box.inert = false;
        box.removeAttribute('aria-busy');
        box.innerHTML = errorBox(e);
      }
      return false;
    }
    if (!current()) return false;
    const scroller = $('#scroller'), before = scroller.scrollTop;
    const data = {};
    const keys = ['tracks', 'artists', 'releases', 'playlists'];
    for (const key of keys) {
      const loaded = (r?.[key] || []).filter(Boolean).slice(0, limit);
      const old = more && box._searchData?.[key];
      data[key] = old && old.length >= loaded.length ? old : loaded;
    }
    box.removeAttribute('aria-busy');
    if (more && keys.every(k => data[k].length === box._searchData[k].length)) {
      for (const counter of box.querySelectorAll('.nd-tabs small')) counter.textContent=counter.textContent.replace('+','');
      more.parentElement.textContent = 'Сервис больше результатов не вернул';
      announce('Больше результатов нет');
      return true;
    }
    params.searchLimit = limit;
    releaseSearchLists(box);
    box._searchData = data;
    box.inert = false;
    box.dataset.searchQ = q;
    const best = DiscoveryPages.bestMatch(data, q);
    if (!best) {
      box.innerHTML = `<div class="nd-empty">${icon('search')}<div role="status">В Звуке ничего не найдено. Попробуйте другое название или исполнителя.</div>
        <div class="nd-empty-actions"><button type="button" class="btn" data-clear-query>Очистить запрос</button>
        <button type="button" class="btn primary" data-act="nav" data-view="popular">К популярному</button></div></div>`;
      return true;
    }
    const topIndex = best.kind === 'track' ? data.tracks.indexOf(best.item) : 0;
    const tl = data.tracks.length ? searchTracksBlock(data.tracks, q) : null;
    box._tabs = DiscoveryPages.results(box, data, best, topIndex, tl, params, pageEvents.signal,
      (section, full) => showTracks(section, full ? data.tracks.length : 5));
    if (r?.limited) {
      const note = document.createElement('div');
      note.className = 'verse-fallback';
      note.setAttribute('role','status');
      note.textContent = 'Полный поиск временно недоступен. Показаны быстрые результаты.';
      const retry = document.createElement('button');
      retry.className = 'btn';
      retry.textContent = 'Повторить';
      retry.onclick = () => { api.invalidate('search:'); void updateSearch(view,q,false); };
      note.appendChild(retry);
      box.prepend(note);
    }
    // При наборе не создаём десятки обложек синхронно. При возврате все полки
    // нужны сразу, чтобы восстановить позицию прокрутки и переход из карточки.
    const renderShelves = () => {
      if (!current()) return;
      box.querySelector('.search-shelves').innerHTML = searchShelvesHtml(data);
      DiscoveryPages.groups(box, params.pane);
      App.syncShelfMasks(box);
      if (live) warmImages(box);
    };
    if (keys.some(key => data[key].length >= limit)) {
      const footer = document.createElement('div');
      footer.className = 'nova-more';
      footer.innerHTML = '<span role="status">До ' + limit + ' результатов в каждой категории</span><button class="btn" type="button">Загрузить ещё</button>';
      const button = footer.querySelector('button');
      button.addEventListener('click', () => {
        if (button.isConnected && App.route.params===params && !button.disabled && !box.inert) {
          void updateSearch(view, q, false, button);
        }
      });
      box.appendChild(footer);
    }
    if (!live) renderShelves();
    else if (window.requestIdleCallback) requestIdleCallback(renderShelves, { timeout: 400 });
    else setTimeout(renderShelves, 80);
    if (more) {
      scroller.scrollTop = before;
      const next = box.querySelector('.nova-more button');
      if (next && document.activeElement===document.body) {
        const firstNew = box.querySelector('#searchTracks [data-idx="'+(limit-30)+'"] .n');
        if (firstNew) firstNew.focus({preventScroll:true});
      }
      announce('Загружено треков: ' + data.tracks.length + ', исполнителей: ' + data.artists.length);
    }
    return true;
  }
  Views.searchResults = (q) => {
    const view = document.getElementById('view');
    if (view?.dataset.page !== 'search') return false;
    return updateSearch(view, q, true);
  };
  Views.expandSearchTracks = () => {
    const box = document.getElementById('searchResults');
    box?._tabs?.show('tracks');
    box?.querySelector('button[data-pane="tracks"]')?.focus({ preventScroll: true });
  };

  function trackOfArtist(track, artistId) {
    return (track?.artists || []).some((a) => String(a.id) === String(artistId));
  }

  // Считаем объединение релизов и популярных: каждый источник содержит часть уникальных треков.
  const artistTrackTotalCache = new Map();
  function loadArtistTrackTotal(artist, releases, view, progress) {
    const key = String(artist.id);
    const releaseKey = releases.map((release) => String(release.id)).join(',');
    const cached = artistTrackTotalCache.get(key);
    if (cached?.releaseKey === releaseKey && (cached.complete || cached.view === view)) return cached.promise;
    const promise = (async () => {
      // Сначала даём завершиться переходу. Не ставим шесть запросов перед следующим действием слушателя.
      await new Promise(resolve => setTimeout(resolve, 350));
      if (!view.isConnected) return { cancelled: true };
      const popularRequest = api('getArtistTracks', artist.id, 500).then(list => {
        if (view.isConnected && list?.length && releases.length) {
          const n = new Set(list.filter(t => trackOfArtist(t, artist.id)).map(t => String(t.id))).size;
          if (n) progress(n);
        }
        return list;
      }).catch(() => null);
      const ids = new Set();
      let cursor = 0;
      let failed = 0;
      // Для общего числа нужны только ID трека и его исполнителей. Загружаем
      // до 20 релизов одним лёгким запросом. Новое действие пользователя
      // не ждёт в очереди десятки полных альбомов с обложками.
      while (view.isConnected && cursor < releases.length) {
        const batch = releases.slice(cursor, cursor + 20);
        cursor += batch.length;
        let credits;
        try {
          credits = await api('getReleaseCredits', batch.map(r => r.id));
        } catch (e) {
          if (e.code !== 'GRAPHQL') { failed += releases.length - cursor + batch.length; break; }
        }
        const byId = new Map((Array.isArray(credits) ? credits : []).filter(Boolean).map(r => [String(r.id), r]));
        for (const release of batch) {
          if (!view.isConnected) return { cancelled: true };
          let tracks = byId.get(String(release.id))?.tracks;
          if (!Array.isArray(tracks)) {
            try { tracks = (await api('getRelease', release.id))?.tracks; }
            catch { failed++; continue; }
          }
          if (!Array.isArray(tracks)) { failed++; continue; }
          for (const track of tracks) {
            if (trackOfArtist(track, artist.id)) ids.add(String(track.id));
          }
        }
      }
      const popular = await popularRequest;
      if (!view.isConnected) return { cancelled: true };
      for (const track of popular || artist.popularTracks || []) {
        if (trackOfArtist(track, artist.id)) ids.add(String(track.id));
      }
      return {
        count: ids.size,
        failed,
        popularFailed: !popular,
        capped: releases.length >= 100 || Boolean(popular && popular.length >= 500),
      };
    })();
    const entry = { releaseKey, promise, view };
    artistTrackTotalCache.set(key, entry);
    const discard = () => {
      if (artistTrackTotalCache.get(key) === entry) artistTrackTotalCache.delete(key);
    };
    promise.then(result => {
      entry.view = null;
      if (result.cancelled || result.failed || result.popularFailed) discard();
      else entry.complete = true;
    }, discard);
    return promise;
  }
  function showArtistTrackTotal(view, artist, releases, update) {
    const el = view.querySelector('#artistTrackTotal');
    if (!el) return;
    loadArtistTrackTotal(artist, releases, view, n => {
      el.textContent = `${n}+ треков`;
      el.title = 'Найдено в популярных. Проверяем остальные релизы…';
      update({ count: n, min: true });
    }).then(({ count, failed, popularFailed, capped }) => {
      if (!el.isConnected) return;
      const exact = !failed && !popularFailed && !capped;
      const min = !exact && count > 0;
      el.textContent = exact ? tracksWord(count) : min ? `${count}+ треков` : '— треков';
      update({ count: exact || min ? count : '—', min });
      el.title = exact
        ? 'Уникальные треки в популярных и всех доступных релизах'
        : capped
          ? 'API ограничило список релизов или популярных треков; показан гарантированный минимум'
          : `Точное число недоступно: ошибки загрузки релизов — ${failed}, популярных — ${popularFailed ? 1 : 0}`;
    }).catch(() => {
      if (!el.isConnected) return;
      el.textContent = '— треков';
      update({ count: '—' });
    });
  }

  // ---------- Исполнитель ----------
  Views.artist = async (view, { id }) => {
    if(String(id).startsWith('nova-artist-'))return archivePage(view,App.route.params);
    view.innerHTML = skeletonPage();
    let a;
    try {
      a = await api('getArtist', id);
      if (!view.isConnected) return;
    } catch (e) {
      view.innerHTML = errorBox(e);
      return;
    }
    if (!a) {
      view.innerHTML = errorBox({ message: 'Исполнитель не найден' }, false);
      return;
    }
    App.setPageTheme(a);
    const releases = a.releases || [];
    const albums = releases.filter((r) => r.type === 'album');
    const singles = releases.filter((r) => r.type === 'single' || r.type === 'ep');
    const comps = releases.filter((r) => r.type === 'compilation');
    const pop = [...(a.popularTracks || [])];
    const tl = trackList(pop, { kind: 'list', title: a.title }, { head: false, album: true, previewRows: ARTIST_SHOWN });
    view.innerHTML = `${ArtistUI.header(a, albums.length)}
      <section class="section pop-sec${pop.length ? '' : ' ax-empty'}" id="popSec">
        <div class="section-head"><h2>Популярные треки</h2><span class="pop-count" id="popCount"></span>
          <button class="zs-shortcut" aria-haspopup="dialog">${icon('eq')}Статистика</button></div>
        ${pop.length ? `<div id="popTracks" class="pop-tracks collapsed">${tl.html}</div>
        <div class="pop-more">${pop.length > ARTIST_SHOWN ? '<button class="chip" data-act="expand-pop">Ещё</button>' : ''}</div>` : ''}
        <aside class="zs-root" id="artistUserStats" aria-label="Статистика"></aside>
      </section>
      ${albums.length ? shelf('Альбомы', albums.map(releaseCardType).join('')) : ''}
      ${singles.length ? shelf('Синглы и EP', singles.map(releaseCardType).join('')) : ''}
      ${comps.length ? shelf('Сборники', comps.map(releaseCardType).join('')) : ''}
      ${a.relatedArtists?.length ? shelf('Похожие исполнители', a.relatedArtists.map(artistCard).join('')) : ''}
      ${a.description ? `<section class="section"><div class="section-head"><h2>Об исполнителе</h2></div><div class="glass panel" style="padding:22px 24px;border-radius:24px;max-width:900px"><div style="position:relative;z-index:2;color:var(--text-2);white-space:pre-line;user-select:text">${esc(a.description)}</div></div></section>` : ''}`;
    const updateTotal = ArtistStats.mount(view, a, pageEvents.signal);
    showArtistTrackTotal(view, a, releases, updateTotal);
    ArtistUI.stage(view, pageEvents.signal);
    const sec = view.querySelector('#popSec');
    // Список из getArtist (20 шт.) дополняется полным при первом «Ещё». Массив pop зарегистрирован как
    // список воспроизведения — новые треки дописываются в него же, и клик по любой строке играет всё подряд.
    // Zvuk отдаёт на одну позицию меньше запрошенного (19 из 20) — полный список догружаем, если пришло 15 и больше
    if (sec && pop.length) sec._pop = { id: a.id, tracks: pop, listId: tl.listId, shown: pop.length, full: pop.length < 15, loading: null };
  };

  const ARTIST_SHOWN = 5;
  const POP_STEP = 50;
  /** «Ещё» в популярных треках: сначала раскрываем первые 20, затем догружаем полный список и показываем порциями. */
  Views.popMore = async (btn, collapse) => {
    const sec = btn.closest('#popSec');
    const st = sec && sec._pop;
    if (!st) return;
    const box = sec.querySelector('#popTracks');
    const more = sec.querySelector('.pop-more');
    if (collapse) {
      App.clearSelection?.(box);
      box.classList.add('collapsed');
      more.innerHTML = '<button class="chip" data-act="expand-pop">Ещё</button>';
      showTracks(box, ARTIST_SHOWN);
      sec.scrollIntoView({ block: 'start', behavior: 'smooth' });
      return;
    }
    const wasCollapsed = box.classList.contains('collapsed');
    box.classList.remove('collapsed');
    if (wasCollapsed) showTracks(box, st.shown);
    if (!st.full && !st.loading) {
      st.loading = api('getArtistTracks', st.id, 500)
        .then((all) => {
          const have = new Set(st.tracks.map((t) => String(t.id)));
          for (const t of all || []) {
            if (!t?.id || have.has(String(t.id))) continue;
            have.add(String(t.id));
            st.tracks.push(t);
          }
          st.full = true;
        })
        .catch(() => {})
        .finally(() => (st.loading = null));
    }
    if (st.loading) {
      btn.disabled = true;
      btn.textContent = 'Загружаю…';
      await st.loading;
      if (!sec.isConnected || box.classList.contains('collapsed')) return;
    }
    if (!wasCollapsed) {
      st.shown = Math.min(st.tracks.length, st.shown + POP_STEP);
      showTracks(box, st.shown);
    }
    const left = st.tracks.length - st.shown;
    sec.querySelector('#popCount').textContent = st.full ? tracksWord(st.tracks.length) : '';
    more.innerHTML =
      (!st.full ? '<button class="chip" data-act="expand-pop">Повторить загрузку</button>' :
        left > 0 ? `<button class="chip" data-act="expand-pop">Показать ещё ${Math.min(left, POP_STEP)}</button>` : '') +
      '<button class="chip" data-act="collapse-pop">Свернуть</button>';
  };

  // ---------- Релиз ----------
  Views.release = async (view, params) => {
    const { id } = params;
    view.innerHTML = skeletonPage();
    let r;
    try {
      r = await api('getRelease', id);
      if (!view.isConnected) return;
    } catch (e) {
      view.innerHTML = errorBox(e);
      return;
    }
    if (!r) {
      view.innerHTML = errorBox({ message: 'Релиз не найден' }, false);
      return;
    }
    App.setPageTheme(r);
    const tracks = Originals.restore(r, (r.tracks || []).map((t) => ({ ...t, release: t.release || { id: r.id, title: r.title, image: r.image } })));
    const genres = (r.genres || []).map(g => g?.name?.trim()).filter(name => name && !/^unknown$/i.test(name));
    const liked = App.likes.release.has(String(r.id));
    const tl = trackList(tracks, { kind: 'list', title: r.title, collectionKey: 'release:' + id }, { album: false, cover: false });
    view.innerHTML = CollectionPages.detail(r, 'release', tracks, tl.listId, false, liked, genres) + tl.html + `
      ${r.label?.title ? `<div class="muted small" style="margin-top:18px;padding-inline:14px">${r.date ? new Date(r.date).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }) + ' · ' : ''}${esc(r.label.title)}</div>` : ''}
      ${r.related?.length ? shelf('Похожие релизы', r.related.map(releaseCard).join('')) : ''}`;
    bindCollectionTracks(view, params, tracks, tl, 'release');
  };

  // ---------- Плейлист ----------
  function trackFilter() {
    const collator = new Intl.Collator('ru', { sensitivity: 'base', numeric: true });
    const textCache = new WeakMap();
    return (tracks, query, field) => {
      const words = normalizedText(query).split(' ').filter(Boolean);
      const matched = words.length ? tracks.filter(track => {
        if (!textCache.has(track)) textCache.set(track, normalizedText([track.title, artistsText(track.artists), track.release?.title].join(' ')));
        return words.every(word => textCache.get(track).includes(word));
      }) : tracks.slice();
      if (field) {
        const key = t => field === 'artist' ? artistsText(t.artists) : field === 'album' ? t.release?.title : t.title;
        const keys = new Map(matched.map(t => [t, key(t) || '']));
        matched.sort((a, b) => collator.compare(keys.get(a), keys.get(b)));
      }
      return matched;
    };
  }

  Views.playlist = async (view, params) => {
    const { id } = params;
    view.innerHTML = skeletonPage();
    let p;
    try {
      const count = App.playlists.find(item => String(item.id) === String(id))?.trackCount;
      p = count > 0 && count <= 500 ? await api('getPlaylist', id, count) : await api('getPlaylist', id);
      if (!view.isConnected) return;
    } catch (e) {
      view.innerHTML = errorBox(e);
      return;
    }
    if (!p) {
      view.innerHTML = errorBox({ message: 'Плейлист не найден' }, false);
      return;
    }
    if (p.trackIds) p = {...p,tracks:Originals.recover(p.trackIds,p.tracks)};
    const own = App.isOwnPlaylist(p);
    App.setPageTheme(p.tracks[0] || p);
    const liked = App.likes.playlist.has(String(p.id));
    // getTracks пропускает недоступные записи. Учитываем их при сопоставлении с исходными позициями.
    let cursor = 0;
    const tracks = own && p.trackIds ? p.tracks.map(t => {
      while (cursor < p.trackIds.length && String(p.trackIds[cursor]) !== String(t.id)) cursor++;
      return { ...t, playlistIndex: cursor++ };
    }) : p.tracks;
    const tl = trackList(tracks, { kind: 'list', title: p.title, collectionKey: 'playlist:' + id, playlistId: own ? String(p.id) : null });
    view.innerHTML = CollectionPages.detail(p, 'playlist', tracks, tl.listId, own, liked)
      + (tracks.length ? tl.html : `<div class="empty">${icon('playlist')}<div>В плейлисте пока нет треков. Добавляйте их через меню «⋯» у любого трека.</div></div>`);
    const edit = view.querySelector('#editPlaylistOrder');
    edit?.addEventListener('click', () => App.editPlaylistOrder(p, edit));
    bindCollectionTracks(view, params, tracks, tl, 'playlist');
  };

  function bindCollectionTracks(view, params, tracks, tl, kind) {
    CollectionPages.enter(view, kind, pageEvents.signal, invalidateVirtual);
    if (!tracks.length) return;
    const actions = view.querySelector('.nc-buttons');
    const input = view.querySelector('#' + kind + 'Filter');
    const order = view.querySelector('#' + kind + 'Order');
    const root = view.querySelector('[data-list-root]');
    const list = Lists.get(tl.listId);
    const filter = trackFilter();
    const update = () => {
      if (!view.isConnected) return;
      const matched = filter(tracks, input.value, order.value);
      App.clearSelection?.(root);
      list.tracks = matched;
      // Не меняем источник уже запущенной очереди при уточнении запроса.
      list.source = { ...list.source, originKey: kind + ':' + params.id, collectionKey: input.value.trim() || order.value ? null : kind + ':' + params.id };
      view.querySelector('#ncHits').textContent = !input.value.trim() ? '' : matched.length ? matched.length + ' из ' + tracks.length : 'Ничего не найдено';
      for (const button of actions.querySelectorAll('[data-list]')) button.disabled = !matched.length;
      // Повторяющиеся записи различаются позицией, а не идентификатором трека.
      root.innerHTML = matched.slice(0, matched.length < VIRTUAL_MIN ? matched.length : 32).map((t, i) => trackRow(t, i, tl.listId, list.options)).join('');
      for (const state of virtualLists) if (state.root === root) state.start = state.end = -1;
      virtualize(view);
    };
    input.value = params.filter || '';
    order.value = params.order || '';
    // Сразу синхронизируем очередь с выдачей, в том числе при быстром клике на «Слушать».
    input.addEventListener('input', () => { params.filter = input.value; update(); });
    order.addEventListener('change', () => { params.order = order.value; update(); });
    if (input.value || order.value) update();
  };

  // ---------- Любимые треки и история ----------
  function trackPageLoading(view, title) {
    view.innerHTML = `<div class="nc nt-panel"><h1 class="page-title">${title}</h1></div>
      <div class="nt-results"><div class="skel" style="height:180px;margin:20px 0;border-radius:24px"></div>
      ${'<div class="skel" style="height:50px;margin:6px 0;border-radius:14px"></div>'.repeat(6)}</div>`;
  }

  function trackPageEmpty(view, title, history) {
    const mask = !history && window.Custom?.s?.design==='agata';
    const text = history ? 'Здесь появятся треки, которые вы слушали.' : mask ? 'Нажмите на маску Агаты рядом с треком, чтобы добавить его в любимые.' : 'Нажмите на сердечко рядом с треком, чтобы сохранить его здесь.';
    view.innerHTML = `<div class="nc nt-panel"><h1 class="page-title">${title}</h1>
      <div class="nc-empty">${mask ? '<img class="ag-empty-mark" src="assets/agata065/Agata-Compact.svg" width="68" height="68" alt="">' : icon(history ? 'clock' : 'heart')}<h2>Пока пусто</h2><p>${text}</p>
        <button class="nc-btn" data-act="nav" data-view="search">${icon('search')}Найти музыку</button>
      </div></div>`;
  }

  function renderHistoryDays(root, list, listId) {
    const tracks = list.tracks;
    const total = tracks.length;
    const virtual = total >= VIRTUAL_MIN;
    for (const old of virtualLists) if (old.root === root) virtualLists.delete(old);
    root.classList.toggle('virtualized', virtual);
    if (virtual) root.dataset.virtualized = 'true';
    else delete root.dataset.virtualized;
    root.style.height = '';
    let html = '';
    for (let i = 0; i < total;) {
      const day = TrackPages.dayAt(tracks[i].playedAt);
      let end = i + 1;
      while (end < total && TrackPages.dayAt(tracks[end].playedAt) === day) end++;
      html += `<h2 class="nt-date" data-before="${i}">${esc(TrackPages.dayLabel(day))}<span>${tracksWord(end-i)}</span></h2>`;
      // Остальные строки добавляются при прокрутке. Заголовки остаются в DOM.
      for (; i < end; i++) if (!virtual || i < 12) html += trackRow(tracks[i], i, listId, list.options);
    }
    root.innerHTML = html;
    if (!virtual) return;
    const sc = $('#scroller');
    bindVirtual(sc);
    const rowH = root.querySelector('.tr').offsetHeight;
    const gap = parseFloat(getComputedStyle(root).rowGap) || 0;
    const step = rowH + gap;
    const headings = [...root.querySelectorAll('.nt-date')];
    const heights = headings.map(el => el.offsetHeight + (parseFloat(getComputedStyle(el).marginTop) || 0) + gap);
    const tops = [];
    let top = 0, h = 0;
    for (let i = 0; i < total; i++) {
      if (h < headings.length && Number(headings[h].dataset.before) === i) {
        headings[h].style.top = top + 'px';
        top += heights[h++];
      }
      tops.push(top);
      top += step;
    }
    root.style.height = (top - gap) + 'px';
    const state = { root, list, rowH, step, total, tops, start: -1, end: -1 };
    virtualLists.add(state);
    renderVirtual(state);
  }

  function mountTrackPage(view, params, tracks, history, pager = null) {
    if(!history) tracks=Originals.withPinned(tracks);
    const title = history ? 'История прослушиваний' : 'Любимые треки';
    if (!tracks.length && !pager?.more) return trackPageEmpty(view, title, history);
    const listId = registerList([], { kind: 'list', title });
    const list = Lists.get(listId);
    const options = history ? { playedAt: true, timeOnly: true } : {};
    list.options = options;
    TrackPages.mount(view, params, tracks, history, trackFilter(), pageEvents.signal, (box, matched, key) => {
      let root = box.querySelector('[data-list-root]');
      list.source = { kind: 'list', title, trackPageKey: key };
      if (!root) {
        box.innerHTML = `<div class="tracks${history ? ' dated' : ''}" data-list-root="${listId}"${history ? ' data-grouped' : ''}></div>
          <div class="empty liked-filter-empty" role="status" hidden></div>`;
        root = box.firstElementChild;
      } else if (!history && (root.dataset.virtualized || matched.length < VIRTUAL_MIN)) {
        replaceListTracks(root, list, matched);
        return listId;
      }
      App.clearSelection?.(root);
      list.tracks = matched;
      box.querySelector('.liked-filter-empty').hidden = matched.length > 0;
      if (history) {
        renderHistoryDays(root, list, listId);
      } else {
        const initial = matched.length < VIRTUAL_MIN ? matched : matched.slice(0, 12);
        root.innerHTML = initial.map((t, i) => trackRow(t, i, listId)).join('');
        virtualize(box);
      }
      return listId;
    }, pager);
  }

  Views.liked = async (view, params = {}) => {
    trackPageLoading(view, 'Любимые треки');
    const filterScenario = new URLSearchParams(window.__ZG_ARGS__ || location.search).get('extra') === 'likedfilter';
    let ids;
    try {
      const ordered = filterScenario ? null : await App.likedTracks();
      if (!view.isConnected) return;
      if (ordered?.length) {
        App.likes.track = new Set(ordered.map(t => String(t.id)));
        return mountTrackPage(view, params, ordered, false);
      }
      ids = await App.readCollection('getLikedTrackIds');
      if (!view.isConnected) return;
    } catch (e) {
      view.innerHTML = errorBox(e);
      return;
    }
    let useFilterFixture = false;
    if (filterScenario && ids.length < VIRTUAL_MIN) {
      ids = Array.from({ length: 240 }, (_, i) => `filter-track-${i}`);
      useFilterFixture = true;
    }
    App.likes.track = new Set(ids.map(String));
    if (!ids.length) return mountTrackPage(view, params, [], false);
    const fixture = [
      ['God Is A Weapon', 'Falling In Reverse', 'Popular Monster'],
      ['GPT', 'Элджей, ANIKV', 'COMPLEX полноценности'],
      ['GO', 'Blackpink', 'DEADLINE'],
      ['Во тьме', 'dotla.', 'Пьяный поцелуй'],
      ['Love Me', 'From Ashes To New', 'Blackout'],
      ['Spiral Dreams', 'Nova', 'Гравитация'],
    ];
    const fixtureImages = ['joy', 'shy', 'support', 'tenderness', 'thoughtful', 'surprise'];
    // Один вызов на все идентификаторы: серверная часть сама режет их на сотни и ведёт очередь запросов.
    // Четыре вызова по 150 треков давали восемь запросов и почти две секунды ожидания.
    const part = useFilterFixture ? ids.map((id, n) => {
      const f = fixture[n % fixture.length];
      return {
        id, title: n < fixture.length ? f[0] : `${f[0]} · ${n + 1}`, duration: 180 + n % 90,
        artists: [{ id: `filter-artist-${n % fixture.length}`, title: f[1] }],
        release: { id: `filter-release-${n % fixture.length}`, title: f[2], image: { src: `assets/nova/emotions/${fixtureImages[n % fixture.length]}.webp` } },
      };
    }) : await api('getTracks', ids);
    if (!view.isConnected) return;
    mountTrackPage(view, params, Originals.recover(ids,part), false);
  };

  // ---------- Коллекция ----------
  async function collectionGrid(view, title, loader, render, emptyText) {
    view.innerHTML = `<h1 class="page-title">${esc(title)}</h1><div class="grid">${Array.from({ length: 12 }, () => '<div class="card"><div class="cover skel"></div><div class="skel" style="height:14px;margin-top:12px;width:70%"></div></div>').join('')}</div>`;
    try {
      const items = await loader();
      if (!view.isConnected) return;
      view.innerHTML = `<h1 class="page-title">${esc(title)}${render === artistCard && items.length ? ` <span class="ax-count">${items.length}</span>` : ''}</h1>${items.length ? `<div class="grid">${items.map(render).join('')}</div>` : `<div class="empty">${icon('note')}<div>${esc(emptyText)}</div></div>`}`;
    } catch (e) {
      view.innerHTML = `<h1 class="page-title">${esc(title)}</h1>${errorBox(e)}`;
    }
  }
  async function loadLibrary(view, params, kind) {
    const { signal } = pageEvents;
    const title = kind === 'playlist' ? 'Плейлисты' : 'Альбомы';
    view.innerHTML = `<h1 class="page-title">${title}</h1><div class="skel" style="border-radius:24px;height:228px"></div>`;
    let items = [];
    try {
      if (kind === 'playlist') items = await App.loadPlaylists();
      else {
        const ids = (await App.refreshCollection(true))?.releases || [];
        // Не обрезаем коллекцию на 500-м релизе. При уходе со страницы останавливаем загрузку.
        for (let i = 0; i < ids.length && !signal.aborted; i += 500) {
          items.push(...await api('getReleasesShort', ids.slice(i, i + 500)));
        }
      }
    } catch (e) {
      if (!signal.aborted) view.innerHTML = `<h1 class="page-title">${title}</h1>${errorBox(e)}`;
      return;
    }
    if (!signal.aborted && view.isConnected) CollectionPages.mount(view, params, kind, items, signal, normalizedText);
  }
  Views.albums = (view, params = {}) => loadLibrary(view, params, 'release');
  // Быстрый возврат из портрета в уже открытую коллекцию. Новый заход через меню
  // получает новый маршрут. При изменении состава коллекции заново читаем список.
  const artistGrids = new WeakMap();
  Views.artists = (view) =>
    collectionGrid(view, 'Исполнители', async () => {
      const route = App.route;
      const snapshot = artistGrids.get(route);
      if (snapshot && Date.now() - snapshot.at < 120000 && snapshot.ids === [...App.likes.artist].join(',')) return snapshot.items;
      const c = await App.refreshCollection(true);
      if (!c || !view.isConnected) return [];
      const items = await api('getArtistsShort', c.artists.slice(0, 500));
      if (view.isConnected) artistGrids.set(route, { ids: c.artists.join(','), at: Date.now(), items });
      return items;
    }, artistCard, 'Добавляйте исполнителей в коллекцию — они появятся здесь.');
  Views.playlists = (view, params = {}) => loadLibrary(view, params, 'playlist');

  // ---------- История ----------
  function normalizedText(value) {
    return String(value || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
  }

  // Считаем исходные строки ответа отдельно от треков. Пересечение страниц
  // при новом прослушивании не должно убирать повторы с разными отметками.
  function historyPager() {
    const seen = new Set(), rows = [];
    let offset = 0, pending, more = true;
    const time = t => Date.parse(t.playedAt) || 0;
    async function read() {
      const result = await api('listeningHistory', 100, offset);
      const legacy = Array.isArray(result);
      const page = legacy ? result : result?.items;
      if (!Array.isArray(page)) throw Error('Нет данных истории');
      const count = legacy ? page.length : Number(result.rawCount);
      const start = rows.length;
      for (const t of page) {
        if (t?.id == null) continue;
        const key = t.playedAt == null ? null : JSON.stringify([String(t.id), t.playedAt]);
        if (key && seen.has(key)) continue;
        if (key) seen.add(key);
        rows.push(t);
      }
      more = !legacy && count >= 100 && (!page.length || rows.length > start);
      offset += count;
      rows.sort((a,b) => time(b)-time(a));
    }
    return {
      rows, get more() { return more; },
      next() {
        if (!pending) pending = read().finally(() => pending = null);
        return pending;
      }
    };
  }
  const historyCache = new WeakMap();
  Views.history = async (view, params = {}) => {
    trackPageLoading(view, 'История прослушиваний');
    let pager = historyCache.get(params);
    if (!pager || Date.now() - pager.at > 120000) {
      pager = historyPager();
      try { await pager.next(); }
      catch (e) {
        if (view.isConnected) view.innerHTML = `<h1 class="page-title">История прослушиваний</h1>${errorBox(e)}`;
        return;
      }
      pager.at = Date.now();
      historyCache.set(params, pager);
    }
    if (view.isConnected) mountTrackPage(view, params, pager.rows, true, pager);
  };

  // ---------- Визуализатор под ритм музыки (минималистичный) ----------
  Views.visualizer = async (view) => {
    view.classList.add('full');
    const t = Player.current;
    view.innerHTML = `<div class="vz-stage" id="vizStage">
      <div class="vz-center">
        <div class="vz-cover-wrap" id="vizCoverWrap"><img class="vz-cover" id="vizCover" src="${esc(cover(t, 600))}" alt=""></div>
        <div class="vz-caption" tabindex="0">
          <div class="vz-t1" id="vizTitle">${esc(t ? t.title : 'Включите музыку')}</div>
          <div class="vz-t2" id="vizArtist">${t ? esc(artistsText(t.artists)) : 'Визуализация оживёт под ритм'}</div>
        </div>
        <div class="vz-ctrl">
          <button class="icon-btn" data-act="prev" title="Предыдущий">${icon('prev')}</button>
          <button class="play-orb" data-act="toggle" id="vizPlay" title="${Player.toggleLabel}" aria-label="${Player.toggleLabel}">${icon(Player.playing || Player.waitingForNetwork ? 'pause' : 'play')}</button>
          <button class="icon-btn" data-act="next" title="Следующий">${icon('next')}</button>
        </div>
      </div>

      <button class="icon-btn glass-btn vz-fs" data-vact="fullscreen" title="Во весь экран (F)">${icon('fullscreen')}</button>
    </div>`;
    const stage = view.querySelector('#vizStage');
    const wrap = view.querySelector('#vizCoverWrap');
    const center = wrap.parentElement;
    const caption = stage.querySelector('.vz-caption');
    // У вращающегося диска внешняя рамка меняет размер каждый кадр.
    // Логическая окружность и область текста зависят только от раскладки.
    let disc;
    function measureDisc() {
      return {
        x: center.offsetLeft + wrap.offsetLeft + wrap.offsetWidth / 2,
        y: center.offsetTop + wrap.offsetTop + wrap.offsetHeight / 2,
        r: wrap.offsetWidth / 2,
      };
    }
    const scene = VizScene.mount({
      layer: stage,
      host: stage,
      kind: 'tab',
      centerFn: () => disc || measureDisc(),
    });
    const spectrum = stage.querySelector('.vz-canvas');
    const bounds = new ResizeObserver(() => {
      disc = measureDisc();
      const { offsetWidth:w, offsetHeight:h, offsetLeft:x, offsetTop:y } = caption;
      const cx = center.offsetLeft + x + w / 2, cy = center.offsetTop + y + h / 2;
      spectrum.style.setProperty('--vz-caption', `${w * .9 + 32}px ${h * 1.15 + 14}px at ${cx}px ${cy}px`);
    });
    for (const el of [stage, center, wrap, caption]) bounds.observe(el);
    pageEvents.signal.addEventListener('abort', () => bounds.disconnect(), { once:true });
    Views._vizScene = scene;
    // Прячем кнопки, когда мышь не двигается
    let idleT = 0;
    const wake = () => {
      stage.classList.remove('idle');
      clearTimeout(idleT);
      idleT = setTimeout(() => stage.isConnected && !stage.querySelector('.vz-panel:not(.hidden)') && stage.classList.add('idle'), 2800);
    };
    stage.addEventListener('pointermove', wake);
    stage.addEventListener('focusin', wake);
    wake();
    const { signal } = pageEvents;
    const button = stage.querySelector('[data-vact="fullscreen"]');
    let dialog = null, requesting = false;
    function syncFullscreen() {
      const on = document.fullscreenElement === stage || Boolean(dialog);
      button.title = on ? 'Выйти из полного экрана (Esc)' : 'Во весь экран (F)';
      button.setAttribute('aria-label', button.title);
      button.setAttribute('aria-pressed', String(on));
      button.innerHTML = icon(on ? 'close' : 'fullscreen');
      wake();
    }
    function exitDialog() {
      if (!dialog) return;
      const shell = dialog;
      dialog = null;
      shell.close();
      shell.replaceWith(stage);
      void window.zvuk.setFullscreen(false);
      syncFullscreen();
    }
    async function toggleFs() {
      if (requesting || signal.aborted) return;
      if (dialog) return exitDialog();
      if (document.fullscreenElement) return document.exitFullscreen().catch(() => {});
      requesting = true;
      try {
        await stage.requestFullscreen();
      } catch {
        // Некоторые WebView2 отказывают в DOM fullscreen даже по нажатию.
        // В этом случае разворачиваем родное окно и сохраняем текущую сцену.
        if (signal.aborted || !stage.isConnected) return;
        dialog = document.createElement('dialog');
        dialog.className = 'viz-screen';
        dialog.setAttribute('aria-label', 'Визуализатор');
        dialog.addEventListener('cancel', e => { e.preventDefault(); exitDialog(); });
        stage.replaceWith(dialog);
        dialog.append(stage);
        dialog.showModal();
        void window.zvuk.setFullscreen(true);
        syncFullscreen();
        button.focus({preventScroll:true});
      } finally {
        requesting = false;
      }
    }
    scene.exitFullscreen = exitDialog;
    document.addEventListener('fullscreenchange', syncFullscreen, {signal});
    signal.addEventListener('abort', () => {
      exitDialog();
      clearTimeout(idleT);
    }, {once:true});
    stage.addEventListener('dblclick', (e) => !e.target.closest('button, input, .vz-panel') && toggleFs());
    button.addEventListener('click', toggleFs);
    syncFullscreen();
  };
  Views._vizTrack = (t) => {
    const s = document.getElementById('vizStage');
    if (!s || !t) return;
    s.querySelector('#vizCover').src = cover(t, 600);
    s.querySelector('#vizTitle').textContent = t.title;
    s.querySelector('#vizArtist').textContent = artistsText(t.artists);
    Views._vizScene && Views._vizScene.setTrack(t);
  };

  // ---------- Эквалайзер ----------
  const fmtDb = (v) => (v > 0 ? '+' : '') + (Math.round(v * 10) / 10).toFixed(Math.abs(v) % 1 ? 1 : 0);
  const eqSlider = (band, label) => {
    const current = band === 'pre' ? AudioFX.eq.preamp : AudioFX.eq.bands[+band];
    const name = band === 'pre' ? 'Общий уровень' : `Полоса ${label}`;
    return `<div class="vs${band === 'pre' ? ' pre' : ''}" role="slider" tabindex="0" aria-orientation="vertical" aria-label="${name}" aria-valuemin="-12" aria-valuemax="${band === 'pre' ? 6 : 12}" aria-valuenow="${current}" aria-valuetext="${fmtDb(current)} дБ" data-band="${band}">
        <div class="val"></div><div class="track"><div class="fill"></div><div class="knob"></div></div><div class="lbl">${label}</div></div>`;
  };
  /** Положение вертикальных ползунков (.vs[data-band]) по текущим настройкам. */
  function paintEqSliders(root, unit = ' дБ') {
    const e = AudioFX.eq;
    root.querySelectorAll('.vs').forEach((el) => {
      const b = el.dataset.band;
      const v = b === 'pre' ? e.preamp : e.bands[+b];
      const top = ((12 - v) / 24) * 100;
      el.setAttribute('aria-valuenow', String(v));
      el.setAttribute('aria-valuetext', fmtDb(v) + ' дБ');
      el.setAttribute('aria-disabled', String(Boolean(e.locked)));
      el.querySelector('.val').textContent = fmtDb(v) + unit;
      el.querySelector('.knob').style.top = top + '%';
      const fill = el.querySelector('.fill');
      if (root.id==='npEq') fill.style.setProperty('--ne-top',top+'%');
      fill.style.top = Math.min(50, top) + '%';
      fill.style.height = Math.abs(top - 50) + '%';
    });
  }
  /** Перетаскивание, двойной щелчок и колёсико на ползунках — общие для страницы и мини-эквалайзера. */
  function bindEqSliders(root) {
    // Оба интерфейса слушают zg:eq. Не перерисовываем их ещё раз после _changed().
    root.querySelectorAll('.vs').forEach((el) => {
      const track = el.querySelector('.track');
      const band = el.dataset.band;
      const get = () => band === 'pre' ? AudioFX.eq.preamp : AudioFX.eq.bands[+band];
      const max = band === 'pre' ? 6 : 12;
      const set = (v) => {
        if (AudioFX.eq.locked || !Number.isFinite(v)) return;
        const next = Math.max(-12, Math.min(max, Math.round(v * 2) / 2));
        if (next === get()) return;
        if (band === 'pre') AudioFX.setPreamp(next);
        else AudioFX.setBand(+band, next);
      };
      const fromY = y => {
        const r = track.getBoundingClientRect();
        if (r.height) set(12 - ((y - r.top) / r.height) * 24);
      };
      let pointer = null;
      track.addEventListener('pointerdown', (e) => {
        if (AudioFX.eq.locked || e.button !== 0 || pointer !== null) return;
        pointer = e.pointerId;
        el.focus({ preventScroll: true });
        el.classList.add('drag');
        track.setPointerCapture(pointer);
        fromY(e.clientY);
      });
      track.addEventListener('pointermove', (e) => {
        if (e.pointerId === pointer) fromY(e.clientY);
      });
      const end = (e) => {
        if (e.pointerId !== pointer) return;
        pointer = null;
        el.classList.remove('drag');
      };
      for (const type of ['pointerup','pointercancel','lostpointercapture']) track.addEventListener(type,end);
      track.addEventListener('dblclick', () => set(0));
      el.addEventListener('wheel', (e) => {
        if (AudioFX.eq.locked || !e.deltaY || e.ctrlKey) return;
        e.preventDefault();
        set(get() + (e.deltaY < 0 ? .5 : -.5));
      }, {passive:false});
      el.addEventListener('keydown', (e) => {
        if (AudioFX.eq.locked) return;
        const v = get();
        const keys = { ArrowUp:v+.5, ArrowRight:v+.5, ArrowDown:v-.5, ArrowLeft:v-.5,
          PageUp:v+2, PageDown:v-2, Home:-12, End:max, '0':0 };
        if (!Object.hasOwn(keys,e.key)) return;
        e.preventDefault();
        e.stopPropagation();
        set(keys[e.key]);
      });
    });
  }
  /** Кнопки пресетов (активный подсвечен, «Свой» — если ползунки двигали вручную). */
  // Готовые пресеты, «Свой» (последние ручные настройки — не пропадает при переключении) и свои с названиями.
  // manage — на странице эквалайзера ещё кнопка «Сохранить как пресет».
  const eqPresetChips = (manage = false) => {
    const cur = AudioFX.eq.preset;
    const chip = (id, name, cls = '') => `<button class="chip${cls}${cur === id ? ' on' : ''}" data-eqp="${esc(id)}" title="${esc(name)}">${esc(name)}</button>`;
    return (
      Object.entries(AudioFX.PRESETS).map(([id, p]) => chip(id, p.name)).join('') +
      chip('custom', 'Свой', ' eq-own') +
      (AudioFX.eq.user || []).map((p) => chip(p.id, p.name, ' eq-user')).join('') +
      (manage ? `<button class="chip eq-add" data-eqsave title="Сохранить текущие настройки как свой пресет">${icon('plus')}Сохранить как пресет</button>` : '')
    );
  };
  Views.eq = { slider: eqSlider, paint: paintEqSliders, bind: bindEqSliders, presets: eqPresetChips };

  const headphonePanels = () => `<section class="hq-section" id="eqHeadphones">
    <div class="hq-section-head"><div><span class="wv-section-kicker">Персональная акустика</span><h2>Профили для наушников</h2></div>
      <p>Измеренные коррекции и отдельные тембральные пресеты Nova с акцентом на бас.</p></div>
    ${HeadphoneEQ.models.map((model) => {
      const open = HeadphoneEQ.get(AudioFX.eq.preset)?.modelId === model.id;
      return `<section class="hq-model glass${open ? ' open' : ''}" data-hq-model="${model.id}">
        <button class="hq-toggle" type="button" data-hq-toggle="${model.id}" aria-expanded="${open}" aria-controls="hq-${model.id}">
          <span class="hq-emblem">${icon('eq')}</span><span class="hq-heading"><b>${esc(model.name)}</b><small>${model.presets.length} пресета · 10 полос · подобранное предусиление</small></span>
          <span class="hq-state" data-hq-state></span><span class="hq-chevron">${icon('chevronDown')}</span>
        </button>
        <div class="hq-drawer" id="hq-${model.id}" aria-hidden="${!open}" ${open ? '' : 'inert'}><div class="hq-drawer-clip"><div class="hq-inner">
          <p class="hq-intro">${esc(model.description)}</p>
          <div class="hq-presets">${model.presets.map((p) => `<article class="hq-preset" data-hq-preset="${p.id}">
            <div class="hq-preset-head"><h3>${esc(p.name)}</h3><button class="btn small primary" type="button" data-eqp="${p.id}">Применить</button></div>
            <p>${esc(p.description)}</p>
            <div class="hq-bands" aria-label="Значения полос в децибелах">${p.bands.map((v, i) => `<span><small>${AudioFX.LABELS[i]}</small><b>${v > 0 ? '+' : ''}${v}</b></span>`).join('')}</div>
            <div class="hq-preset-foot"><span>Уровень ${p.preamp} дБ · ${esc(p.basis)}</span>${p.sourceUrl ? `<button class="hq-source" type="button" data-act="open-zvuk" data-url="${esc(p.sourceUrl)}">${esc(p.source)} ↗</button>` : `<small class="hq-local-source">${esc(p.source)}</small>`}</div>
          </article>`).join('')}</div>
          <p class="hq-disclaimer">На результат влияют посадка наушников и состояние амбушюр. Сравнивайте на комфортной громкости. Во избежание двойной коррекции не включайте одновременно другой эквалайзер для этих наушников.</p>
        </div></div></div>
      </section>`;
    }).join('')}
  </section>`;

  Views.equalizer = (view, params = {}) => {
    EqualizerPage.mount(view, params, pageEvents.signal, headphonePanels);
  };

  // ---------- Настройки ----------
  function updateRangeFill(r) {
    const p = ((parseFloat(r.value) - parseFloat(r.min)) / (parseFloat(r.max) - parseFloat(r.min))) * 100;
    r.style.setProperty('--p', p.toFixed(1) + '%');
    const text = fmtSet(parseFloat(r.value), r.dataset.fmt);
    r.setAttribute('aria-valuetext', text);
    const lbl = r.parentElement.querySelector('.range-val');
    if (lbl) lbl.textContent = text;
  }
  window.updateRangeFill = updateRangeFill;
  function fmtSet(v, f) {
    if (f === 'px') return Math.round(v) + 'px';
    if (f === '%') return Math.round(v) + '%';
    if (f === 'x') return Math.round(v * 100) + '%';
    return String(v);
  }

  Views.settings = async (view, params = {}) => {
    const signal = pageEvents.signal;
    const look = await import('./resonance/agata-look.js');
    if (signal.aborted) return;
    const refreshSearch = SettingsPage.mount(view, params, signal, normalizedText, look);
    api('getSubscription')
      .then((sub) => {
        const el = view.querySelector('#subInfo');
        if (!el?.isConnected) return;
        const active = sub && /^(active|trial)$/i.test(sub.status || '');
        const name = /^sberprime(?:_|$)/i.test(sub?.name || '') ? 'СберПрайм' : sub?.name || 'Подписка';
        el.innerHTML = sub
          ? `<span class="sub-pill${active ? '' : ' off'}">${icon('check')}${esc(name)}${sub.expirationDate ? ' · до ' + new Date(sub.expirationDate).toLocaleDateString('ru-RU') : ''}</span>`
          : `<span class="sub-pill off">Подписка не найдена</span>`;
        refreshSearch?.(el);
      })
      .catch(() => {
        const el = view.querySelector('#subInfo');
        if (el?.isConnected) el.textContent = 'Не удалось загрузить';
      });

    // ---------- Клипы с YouTube: простое подключение личного ключа ----------
    const ytCard = view.querySelector('#ytCard');
    const clipPrefs = view.querySelector('#clipPrefs');
    const focusYoutube = App.route.params?.focus === 'youtube';
    if (focusYoutube) delete App.route.params.focus;
    let ytRenderSeq = 0;
    let ytBusy = false;
    const renderYt = async () => {
      const seq = ++ytRenderSeq;
      ytCard.setAttribute('aria-busy', 'true');
      let st;
      try {
        st = await window.zvuk.yt.state();
      } catch {
        if (seq !== ytRenderSeq || !ytCard.isConnected) return;
        ytCard.setAttribute('aria-busy', 'false');
        ytCard.innerHTML = `<div class="yt-connection-head"><span class="yt-service-icon">${icon('film')}</span><div class="yt-connection-title"><h3>YouTube</h3><p>Официальные клипы на фоне визуализатора</p></div></div><p class="yt-load-error">Не удалось проверить подключение.</p><button class="btn small" data-yt="retry">Повторить</button>`;
        refreshSearch?.(ytCard);
        if (clipPrefs) clipPrefs.classList.add('hidden');
        return;
      }
      if (seq !== ytRenderSeq || !ytCard.isConnected) return;
      ytCard.setAttribute('aria-busy', 'false');
      if (clipPrefs) clipPrefs.classList.toggle('hidden', !st.hasKey);
      ytCard.innerHTML = `<div class="yt-connection-head">
          <span class="yt-service-icon">${icon(st.hasKey ? 'check' : 'film')}</span>
          <div class="yt-connection-title"><h3>YouTube</h3><p>Официальные клипы на фоне визуализатора</p></div>
          <span class="yt-state-badge${st.hasKey ? ' connected' : ''}">${st.hasKey ? 'Подключён' : 'Не подключён'}</span>
        </div>
        ${st.hasKey
          ? `<div class="yt-connected-body">
              <div class="yt-connected-note">${icon('lock')}<span>Ваш личный ключ хранится зашифрованным на этом компьютере.<small>Найдено и сохранено клипов: ${Number(st.cached) || 0}</small></span></div>
              <div class="yt-connected-actions"><button class="btn small" data-yt="cache">${icon('refresh')}Очистить кэш</button><button class="btn small yt-disconnect" data-yt="clear">Отключить</button></div>
            </div>`
          : `<p class="yt-access">Ссылки на клипы${window.ZG_MOBILE ? '' : ' и видеофайлы'} можно открывать без ключа. Подключите YouTube для поиска по названию и автоматического подбора клипов.</p>
             <div class="yt-guide" aria-label="Настройка в Google Cloud">
              <button type="button" class="yt-guide-step" data-yt="open" data-url="https://console.cloud.google.com/apis/library/youtube.googleapis.com">
                <span class="yt-step-num">1</span><span class="yt-step-copy"><b>Включите YouTube Data API</b><small>В Google Cloud выберите проект и нажмите «Включить».</small></span>${icon('external')}
              </button>
              <button type="button" class="yt-guide-step" data-yt="open" data-url="https://console.cloud.google.com/apis/credentials">
                <span class="yt-step-num">2</span><span class="yt-step-copy"><b>Создайте ключ API</b><small>«Создать учётные данные» → «Ключ API».</small></span>${icon('external')}
              </button>
            </div>
            <form class="yt-key-form" id="ytForm">
              <label class="yt-key-label" for="ytKey"><span class="yt-step-num">3</span><span><b>Вставьте ключ сюда</b><small id="ytKeyHint">Он нужен только для поиска общедоступных роликов.</small></span></label>
              <div class="yt-key-entry"><input class="input" id="ytKey" type="password" placeholder="Ключ YouTube Data API" aria-label="Ключ YouTube Data API" aria-describedby="ytKeyHint ytError" autocomplete="off" spellcheck="false" required><button class="btn primary" type="submit">Проверить и подключить</button></div>
              <div class="yt-form-error hidden" id="ytError" role="alert"></div>
            </form>
            <div class="yt-local-note">${icon('lock')}<span>Ключ остаётся только на этом компьютере и хранится зашифрованным. Найденные клипы запоминаются, чтобы не тратить квоту повторно.</span></div>`}`;
      refreshSearch?.(ytCard);
      const form = ytCard.querySelector('#ytForm');
      if (form) {
        const input = form.querySelector('#ytKey');
        input.addEventListener('input', () => {
          const error = form.querySelector('#ytError');
          error.classList.add('hidden');
          error.textContent = '';
        });
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          if (ytBusy) return;
          const button = form.querySelector('[type="submit"]');
          const error = form.querySelector('#ytError');
          // Кнопка и флаг занятости возвращаются в любом случае: сбой проверки не должен
          // оставлять форму заблокированной навсегда.
          const restore = () => {
            ytBusy = false;
            if (!form.isConnected) return;
            form.setAttribute('aria-busy', 'false');
            button.disabled = false;
            button.textContent = 'Проверить и подключить';
          };
          ytBusy = true;
          form.setAttribute('aria-busy', 'true');
          button.disabled = true;
          button.textContent = 'Проверяем…';
          error.classList.add('hidden');
          let r = null;
          try {
            r = await window.zvuk.yt.setKey(input.value);
          } catch (err) {
            r = { ok: false, error: { message: (err && err.message) || String(err) } };
          }
          if (r && r.ok) {
            ytBusy = false;
            toast('YouTube подключён', { iconName: 'check' });
            try {
              await renderYt();
            } catch (err) {
              console.warn(err);
              restore();
            }
            return;
          }
          restore();
          error.textContent = (r && r.error && r.error.message) || 'Не удалось проверить ключ — попробуйте ещё раз';
          error.classList.remove('hidden');
          input.focus();
        });
      }
    };
    ytCard.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-yt]');
      if (!b || ytBusy) return;
      if (b.dataset.yt === 'open') {
        const opened = await window.zvuk.openZvuk(b.dataset.url);
        if (!opened) toast('Не удалось открыть Google Cloud', { error: true });
        return;
      }
      if (b.dataset.yt === 'retry') return renderYt();
      if (b.dataset.yt === 'cache') {
        await window.zvuk.yt.clearCache();
        toast('Кэш найденных клипов очищен', { iconName: 'refresh' });
        await renderYt();
      }
      if (b.dataset.yt === 'clear') {
        if (!(await modal({ title: 'Отключить YouTube?', text: 'Автопоиск клипов отключится. Уже найденные клипы останутся.', okText: 'Отключить', danger: true }))) return;
        await window.zvuk.yt.clearKey();
        toast('YouTube отключён', { iconName: 'check' });
        await renderYt();
      }
    });
    renderYt().then(() => {
      if (!focusYoutube || !ytCard.isConnected || !ytCard.getClientRects().length) return;
      ytCard.scrollIntoView({ block: 'center', behavior: Custom.s.reduceMotion ? 'auto' : 'smooth' });
      ytCard.classList.add('is-targeted');
      (ytCard.querySelector('#ytKey') || ytCard.querySelector('[data-yt]'))?.focus({ preventScroll: true });
      setTimeout(() => ytCard.isConnected && ytCard.classList.remove('is-targeted'), 1800);
    });
    if (clipPrefs) {
      const syncPrefs = () => clipPrefs.querySelectorAll('[data-vpref]').forEach((b) => {
        const on = Clip.pref(b.dataset.vpref);
        b.classList.toggle('on', on);
        b.setAttribute('role', 'switch');
        b.setAttribute('aria-checked', String(on));
      });
      clipPrefs.addEventListener('click', (e) => {
        const b = e.target.closest('[data-vpref]');
        if (!b) return;
        Clip.setPreference(b.dataset.vpref, !Clip.pref(b.dataset.vpref));
        syncPrefs();
      });
      const offPrefs = Clip.onChange(syncPrefs);
      pageEvents.signal.addEventListener('abort', offPrefs, { once: true });
    }

    // ---------- О программе и обновления ----------
    const renderAbout = async () => {
      const card = view.querySelector('#aboutCard');
      if (!card?.isConnected) return;
      let st = App.update;
      if (!st.current) {
        const initial = await window.zvuk.update.state();
        if (!card.isConnected || st !== App.update) return;
        st = App.update = { ...initial, ...(st.state !== 'idle' ? st : {}) };
      }
      const btn = (act, label, ic, primary) => `<button class="btn small${primary ? ' primary' : ''}" data-updact="${act}">${icon(ic)}${label}</button>`;
      let line = '';
      let ctrl = '';
      if (st.portable) line = 'Переносная тестовая копия — обновления и установка отключены';
      else if (st.packaged === false) line = 'Версия для разработки — обновления работают в установленном приложении';
      else if (st.state === 'checking') (line = 'Проверяем обновления…'), (ctrl = `<button class="btn small" disabled>${icon('refresh')}Проверка…</button>`);
      else if (st.state === 'available')
        (line = `Доступна версия ${esc(st.version || '')} — скачивание только по вашему запросу`), (ctrl = btn('download', 'Скачать обновление', 'refresh', true));
      else if (st.state === 'downloading') line = `Скачивается версия ${esc(st.version || '')}${st.percent ? ` — ${st.percent}%` : '…'}`;
      else if (st.state === 'ready')
        (line = window.ZG_MOBILE ? `Версия ${esc(st.version)} скачана — установку подтвердит Android` : `Версия ${esc(st.version)} скачана и установится при выходе`),
          (ctrl = btn('install', window.ZG_MOBILE ? 'Установить' : 'Перезапустить и обновить', 'refresh', true));
      else if (st.state === 'error') (line = `Не удалось проверить: ${esc(st.message || '')}`), (ctrl = btn('check', 'Повторить', 'refresh'));
      else (line = st.state === 'none' ? 'Установлена последняя версия' : 'Обновления проверяются автоматически'), (ctrl = btn('check', 'Проверить обновления', 'refresh'));
      card.querySelector('#appVer').textContent = st.current ? 'v' + st.current : '';
      card.querySelector('#updLine').innerHTML = line;
      // плашка с изменениями текущей версии — открыть ещё раз
      card.querySelector('#updCtrl').innerHTML = btn('news', 'Что нового', 'sparkle') + ctrl;
      refreshSearch?.(card);
    };
    document.addEventListener('zg:update', renderAbout, { signal: pageEvents.signal });
    view.querySelector('#aboutCard').addEventListener('click', (e) => {
      const b = e.target.closest('[data-updact]');
      if (!b) return;
      if (b.dataset.updact === 'install') App.installUpdate();
      else if (b.dataset.updact === 'download') App.downloadUpdate();
      else if (b.dataset.updact === 'news') App.whatsNew(true);
      else App.checkUpdates();
    });
    renderAbout();

    view.querySelector('#nameInput').addEventListener('change', (e) => {
      App.settings.profileLocal = { ...App.settings.profileLocal, name: e.target.value.trim() || null };
      window.zvuk.settings.set({ profileLocal: App.settings.profileLocal });
      App.renderProfileChip();
      toast('Имя сохранено', { iconName: 'check', ms: 1400 });
    });
  };

  window.Views = Views;
  window.UI = { trackRow, trackList, registerList, Lists, resetPageLists, card, shelf, waveOptions, waveSummary, waveHero, MOODS, LANGS, POPS, GENRES, entityCard, playlistCard, virtualize, warmImages, resumeImages };
})();
