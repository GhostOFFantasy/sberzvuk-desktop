'use strict';
/* История из «Итогов» и каталог Звука. */
window.ArtistStats = (() => {
  const fmt = n => n.toLocaleString('ru-RU');
  const times = n => plural(n, 'прослушивание', 'прослушивания', 'прослушиваний');
  const releases = n => plural(n, 'релиз', 'релиза', 'релизов');
  const albums = n => plural(n, 'альбом', 'альбома', 'альбомов');
  const songs = n => plural(n, 'трек', 'трека', 'треков');
  const date = stamp => new Date(stamp).toLocaleDateString('ru-RU', {
    day: 'numeric', month: 'long', year: new Date(stamp).getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
  });
  const month = ['Янв','Фев','Мар','Апр','Май','Июн','Июл','Авг','Сен','Окт','Ноя','Дек'];
  const periods = [[30, '30 дней'], [90, '90 дней'], [0, 'Всё время']];
  let cache;

  async function historyData() {
    // Граница сезонов — 1 декабря. Первый доступный сезон начинается в январе 2026.
    const state = await window.zvuk.recap.state();
    const key = [state.currentYear, state.localTotal, state.remoteTotal, state.enabled].join('/');
    if (cache?.key === key && Date.now() - cache.at < 300000) return cache.request;
    const years = [];
    for (let y = 2026; y <= state.currentYear; y++) years.push(y);
    if (!years.length) throw Error('Нет доступных периодов');
    const request = Promise.allSettled(years.map(y => window.zvuk.recap.build(y))).then(parts => {
      const loaded = parts.filter(p => Array.isArray(p.value?.events)).map(p => p.value);
      if (!loaded.length) throw Error('История недоступна');
      const partial = loaded.length !== years.length || loaded.some(p => p.warning);
      if (partial && cache?.request === request) cache = null;
      return {
        events: loaded.flatMap(p => p.events).filter(e => e?.track?.id && Number.isFinite(e.playedMs)),
        genres: Object.assign({}, ...loaded.map(p => p.genres)), partial, enabled: state.enabled,
      };
    });
    cache = { key, request, at: Date.now() };
    request.catch(() => { if (cache?.request === request) cache = null; });
    return request;
  }

  function timeline(stamps, days, since, now) {
    // Календарные границы в местном времени. Заполняем и пустые интервалы.
    const start = new Date(days ? since : stamps[0]);
    const end = new Date(days ? now : stamps.at(-1));
    const sections = [];
    const size = days === 30 ? 3 : 9;
    if (!days) start.setDate(1);
    start.setHours(0, 0, 0, 0);
    let pos = 0;
    while (start <= end) {
      const next = new Date(start);
      if (days) next.setDate(start.getDate() + size);
      else next.setMonth(start.getMonth() + 1);
      const old = pos;
      while (pos < stamps.length && stamps[pos] < +next) pos++;
      const n = pos - old;
      const label = days ? start.getDate() + '.' + String(start.getMonth() + 1).padStart(2, '0') : month[start.getMonth()];
      const range = days ? `${date(start)} – ${date(+next - 1)}` : start.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' });
      sections.push({ label, n, tip: `${range} · ${fmt(n)} ${times(n)}` });
      start.setTime(+next);
    }
    const first = new Date(stamps[0]).getFullYear(), last = end.getFullYear();
    return { sections, title: days ? 'Прослушивания' : 'Прослушивания по месяцам',
      span: days ? `по ${size} ${plural(size, 'дню', 'дня', 'дней')}` : first === last ? first : `${first} – ${last}` };
  }

  function summarize(data, id, days) {
    const now = new Date();
    const since = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days + 1);
    const tracks = new Map(), artists = new Map(), genres = new Map();
    const stamps = [], parts = [0, 0, 0, 0], sources = new Set();
    let total = 0;
    for (const { track, playedMs, sources: origin } of data.events) {
      if (playedMs > +now || (days && playedMs < +since)) continue;
      total++;
      const ids = new Set((track.artists || []).filter(a => a?.id != null).map(a => String(a.id)));
      for (const key of ids) artists.set(key, (artists.get(key) || 0) + 1);
      if (!ids.has(String(id))) continue;
      if (origin?.includes('app')) sources.add('Nova');
      if (origin?.includes('zvuk')) sources.add('Звук');
      stamps.push(playedMs);
      const key = String(track.id);
      if (!tracks.has(key)) tracks.set(key, { id: key, title: track.title || 'Без названия', n: 0 });
      tracks.get(key).n++;
      for (const name of data.genres[track.release?.id] || []) {
        if (name && !/^unknown$/i.test(name)) genres.set(name, (genres.get(name) || 0) + 1);
      }
      parts[Math.floor(new Date(playedMs).getHours() / 6)]++;
    }
    const plays = stamps.length;
    if (!plays) return { plays, total };
    stamps.sort((a, b) => a - b);
    const rank = 1 + [...artists.values()].filter(n => n > plays).length;
    return {
      plays, total, tracks: tracks.size, share: 100 * plays / total,
      tops: [...tracks.values()].sort((a, b) => b.n - a.n).slice(0, 5),
      rank: `${fmt(rank)} из ${fmt(artists.size)}`, first: date(stamps[0]), last: date(stamps.at(-1)),
      time: ['ночью', 'утром', 'днём', 'вечером'][parts.indexOf(Math.max(...parts))],
      genres: [...genres].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([name]) => name),
      chart: timeline(stamps, days, since, now),
      source: [...sources].join(' и ') || 'Итоги года',
      period: days ? `${date(since)} — ${date(now)}` : 'Вся история',
    };
  }

  function catalog(list) {
    const counts = new Map();
    let albumsTotal = 0, singles = 0, undated = 0;
    for (const item of list) {
      const album = item.type === 'album';
      if (album) albumsTotal++;
      if (['single','ep'].includes(item.type)) singles++;
      const y = Number(year(item.date));
      if (!Number.isInteger(y) || y < 1000 || y > 9999) { undated++; continue; }
      if (!counts.has(y)) counts.set(y, { label: String(y), n: 0, albums: 0 });
      const entry = counts.get(y);
      entry.n++;
      if (album) entry.albums++;
    }
    const years = [...counts.keys()].sort((x, y) => x - y);
    const sections = [];
    const first = years[0], last = years.at(-1);
    const step = first ? Math.max(1, Math.ceil((last - first + 1) / 24)) : 1;
    for (let y = first; y <= last; y += step) {
      let n = 0, count = 0;
      for (let i = y; i < y + step; i++) {
        n += counts.get(i)?.n || 0;
        count += counts.get(i)?.albums || 0;
      }
      const range = step === 1 ? y : `${y}–${Math.min(y + step - 1, last)}`;
      const label = step > 1 || last - first < 8 ? y : '’' + String(y).slice(-2);
      sections.push({ label, n, albums: count, tip: `${range} · ${n} ${releases(n)} · ${count} ${albums(count)}` });
    }
    const peak = [...counts.values()].sort((a, b) => b.n - a.n || b.label - a.label)[0];
    const other = list.length - albumsTotal - singles;
    const span = first ? 'Звук · ' + (first === last ? first : first + '–' + last) + (step > 1 ? ` · шаг ${step} г.` : '') : '';
    return { albums: albumsTotal, singles, other, total: list.length, capped: list.length >= 100,
      first, last, peak, undated, chart: { sections, title: 'Релизы по годам', span } };
  }

  const paths = {
    chart:'<path d="M4 20V12M10 20V5M16 20V9M22 20V2"/>',
    person:'<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3-6 8-6s8 2 8 6"/>',
    mic:'<rect x="8" y="3" width="8" height="12" rx="4"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4"/>',
    more:'<path d="M5 19 19 5M6 5h13v13"/>',
    close:'<path d="M6 6 18 18M6 18 18 6"/>',
  };
  const symbol = k => `<svg viewBox="0 0 25 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[k]}</svg>`;
  const pct = n => n > 0 && n < 0.1 ? '<0,1%' : n.toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + '%';
  const display = (n, percent) => percent ? pct(n) : fmt(Math.round(n));
  const metric = (n, label, suffix = '') => {
    const number = typeof n === 'number';
    const value = number ? display(n, suffix === '%') : n ?? '—';
    return `<div><b${number ? ` data-value="${n}" data-suffix="${suffix}"` : ''}>${esc(value)}${suffix === '+' ? '+' : ''}</b><span>${label}</span></div>`;
  };
  const row = (k, v) => `<div class="zs-line"><span>${esc(k)}</span><b>${esc(v)}</b></div>`;
  const note = text => `<div class="zs-note" role="status">${text}</div>`;

  function graph({ sections, title, span }, legend) {
    const max = Math.max(1, ...sections.map(p => p.n));
    const stride = Math.ceil(sections.length / 12);
    const steps = sections.map(({ label, n, albums, tip }, i) => {
      const flags = (n === max ? ' zs-peak' : '') + (i % stride ? ' zs-skip' : '');
      return `<button class="zs-col${flags}" data-tip="${esc(tip)}" aria-label="${esc(tip)}" tabindex="${i ? -1 : 0}" style="--pct:${100*n/max}%;--i:${Math.min(i, 12)}">
        <span class="zs-stick"><b>${fmt(n)}</b>${albums ? `<i style="height:${100*albums/n}%"></i>` : ''}</span><small>${label}</small>
      </button>`;
    }).join('');
    return `<section class="zs-chart"><div class="zs-heading"><strong>${title}</strong><span>${span}</span></div>
      <div class="zs-graph ${sections.length > 10 ? 'zs-dense' : ''}" role="group" aria-label="${title}">${steps}</div>
      <div class="zs-key"><span class="zs-hint" aria-live="polite"></span><span class="zs-default">${legend}</span></div></section>`;
  }

  function publicPanel(artist, c, total, large) {
    const likes = artist.collectionItemData?.likesCount;
    const min = c.capped ? '+' : '';
    const metrics = metric(likes, 'в коллекциях') + metric(total.count ?? '…', total.count == null || total.min ? 'треков' : songs(total.count), total.min ? '+' : '') +
      metric(c.total, releases(c.total), min);
    const legend = `<span class="zs-dot"></span>Альбомы <span class="zs-dot alt"></span>${c.other ? 'Другие релизы' : 'Синглы и EP'}`;
    const main = c.peak ? graph(c.chart, legend) : note(c.total ? 'Даты релизов недоступны' : 'В каталоге пока нет релизов');
    const extra = large ? `<section class="zs-extra"><div><h4>Дискография</h4>
        ${row('Альбомы', c.albums)}${row('Синглы и EP', c.singles)}${c.other ? row('Другие релизы', c.other) : ''}${row('Всего релизов', c.total + min)}</div>
        <div><h4>По данным Звука</h4>
        ${row('Первый релиз в списке', c.first ?? '—')}${row('Самый активный год', c.peak ? `${c.peak.label} · ${c.peak.n} ${releases(c.peak.n)}` : '—')}
        ${row('Последний релиз в списке', c.last ?? '—')}</div></section>
        <footer>${c.capped ? 'График и разбивка по типам учитывают только 100 доступных релизов.' : 'Учтены доступные издания и совместные релизы.'}
        ${c.undated ? `Без даты на графике пропущено релизов — ${c.undated}.` : ''}
        ${total.min ? 'Знак «+» означает, что найдено как минимум столько треков.' : ''}
        «В коллекциях» показывает число добавлений артиста в Звуке.</footer>` : '';
    return `<div class="zs-nums">${metrics}</div>${main}${extra}`;
  }

  function personalPanel(m, data, days, large) {
    if (data === undefined) return note('Собираем историю прослушиваний…');
    if (!data) return note('Не удалось загрузить историю.<button class="zs-retry">Повторить</button>');
    const controls = large ? `<div class="zs-period" role="group" aria-label="Период прослушиваний">${periods.map(([n, label]) =>
      `<button data-days="${n}" aria-pressed="${n === days}">${label}</button>`).join('')}</div>` : '';
    const status = data.enabled === false ? 'Запись истории отключена.' : data.partial ? 'Доступна только часть истории.' : '';
    const footer = status ? `<footer>${status}</footer>` : '';
    if (!m.plays) return controls + note(days ? 'За этот период прослушиваний нет.' :
      'В вашей истории пока нет треков этого исполнителя.') + footer;
    const metrics = metric(m.plays, times(m.plays)) + metric(m.tracks, songs(m.tracks)) + metric(m.share, 'доля в истории', '%');
    const top = m.tops[0], sparse = m.plays === 1;
    const rank = `Место в моём топе · ${m.rank}`;
    const main = sparse ?
      `<button class="zs-first" data-song="${esc(top.id)}" aria-label="Слушать ${esc(top.title)}"><span>${icon('play')}</span><div><small>${days ? 'За период' : 'Первое прослушивание'} · ${esc(m.first)}</small><strong>${esc(top.title)}</strong></div></button>` :
      graph(m.chart, large ? `${m.period} · ${m.source}` : `${days ? days+' дней' : 'Вся история'} · ${m.source} · ${rank}`);
    let extra = '';
    if (large && !sparse) {
      extra = `<section class="zs-extra"><div><h4>Чаще всего слушаю</h4><ol>${m.tops.map((t, i) =>
        `<li><button data-song="${esc(t.id)}" title="Слушать ${esc(t.title)}" aria-label="Слушать ${esc(t.title)}, ${t.n} ${times(t.n)}"><em>${i + 1}</em><span>${esc(t.title)}</span><i><u style="width:${100*t.n/top.n}%"></u></i><b>${fmt(t.n)}</b></button></li>`).join('')}</ol></div>
        <div><h4>Моя история</h4>${row('Место в моём топе', m.rank)}${row(days ? 'Первое за период' : 'Впервые', m.first)}${row('В последний раз', m.last)}${row('Чаще всего', m.time)}</div></section>
        ${m.genres.length ? `<footer>Жанры в моей истории · ${esc(m.genres.join(' · '))}</footer>` : ''}`;
    } else if (large) extra = '<footer>График и топ треков появятся после второго прослушивания за выбранный период.</footer>';
    return `${controls}<div class="zs-nums">${metrics}</div>${main}${extra}${footer}`;
  }

  function panel(name, large, artistTab, content) {
    const header = large ? `<div class="zs-title"><div><small>${symbol('chart')}Статистика</small><h2>${esc(name)}</h2></div>
       <button class="zs-close" aria-label="Закрыть">${symbol('close')}</button></div>` :
      `<div class="zs-title"><strong>${symbol('chart')}Статистика</strong><button class="zs-expand" aria-haspopup="dialog">Подробнее ${symbol('more')}</button></div>`;
    return `<div class="zs-box ${large ? 'zs-full' : 'zs-mini'} ${artistTab ? 'zs-public' : 'zs-mine'}">
      ${header}<div class="zs-switch" role="group" aria-label="Вид статистики"><i></i>
      <button data-tab="0" aria-pressed="${!artistTab}">${symbol('person')}Моя</button>
      <button data-tab="1" aria-pressed="${artistTab}">${symbol('mic')}Артиста</button></div>
      <div class="zs-data">${content}</div><div role="status" class="zs-error"></div>
    </div>`;
  }

  function countUp(root, previous) {
    if (!ArtistUI.motion() || !root.getClientRects().length) return;
    const values = [...root.querySelectorAll('[data-value]')].map((el, i) => ({
      el, target: +el.dataset.value, start: previous[i] || 0, suffix: el.dataset.suffix,
    })).filter(v => v.start !== v.target);
    if (!values.length) return;
    const start = performance.now();
    const update = now => {
      if (!values[0].el.isConnected) return;
      const t = ArtistUI.motion() ? Math.min(1, Math.max(0, now - start) / 450) : 1;
      for (const { el, target, start, suffix } of values) {
        const n = target + (start - target) * (1 - t) ** 3;
        const value = display(n, suffix === '%') + (suffix === '+' ? '+' : '');
        if (el.textContent !== value) el.textContent = value;
      }
      if (t < 1) requestAnimationFrame(update);
    };
    update(start);
  }

  function mount(view, artist, signal) {
    const mini = view.querySelector('#artistUserStats');
    const shortcut = view.querySelector('.zs-shortcut');
    const catalogData = catalog(artist.releases || []);
    const dialog = document.createElement('dialog');
    dialog.className = 'zs-root zs-overlay';
    dialog.setAttribute('aria-label', `Статистика · ${artist.title}`);
    let days = 0, artistTab = false, data, stats, total = {}, closing = false, playing = false;
    let version = 0, opening;
    const axis = new ResizeObserver(entries => {
      for (const {target, contentRect} of entries) {
        if (!contentRect.width) continue;
        const bars = target.children;
        const stride = Math.max(1,Math.ceil(bars.length / Math.max(1,Math.floor(contentRect.width / 43))));
        for (let i=0;i<bars.length;i++) bars[i].classList.toggle('zs-skip',i % stride !== 0);
      }
    });

    function draw(root, focus, slide = false) {
      const large = root === dialog;
      const previous = slide ? [] : [...root.querySelectorAll('[data-value]')].map(el => +el.dataset.value);
      const oldLeft = slide ? root.querySelector('.zs-switch i')?.getBoundingClientRect().left : null;
      const index = [...root.querySelectorAll('button')].indexOf(document.activeElement);
      const song = index >= 0 ? document.activeElement.dataset.song : null;
      const box = root.querySelector('.zs-full');
      const scroll = box?.scrollTop || 0;
      const before = box?.getBoundingClientRect().height;
      const content = artistTab ? publicPanel(artist, catalogData, total, large) : personalPanel(stats, data, days, large);
      const oldAxis = root.querySelector('.zs-graph');
      if (oldAxis) axis.unobserve(oldAxis);
      root.innerHTML = panel(artist.title, large, artistTab, content);
      const graph = root.querySelector('.zs-graph');
      if (graph) axis.observe(graph);
      const marker = root.querySelector('.zs-switch i');
      if (oldLeft != null && ArtistUI.motion()) {
        marker.animate([{ translate: `${oldLeft - marker.getBoundingClientRect().left}px 0` }, { translate: '0px 0' }],
          { duration: 300, easing: 'cubic-bezier(.18,.8,.25,1)' });
      }
      if (large && before && ArtistUI.motion()) {
        const full = root.querySelector('.zs-full');
        const after = full.getBoundingClientRect().height;
        if (Math.abs(before - after) > 1) full.animate([{ height: before + 'px' }, { height: after + 'px' }],
          { duration: 310, easing: 'cubic-bezier(.2,.8,.25,1)' });
      }
      if (large && scroll && !slide) root.querySelector('.zs-full').scrollTop = scroll;
      const buttons = root.querySelectorAll('button');
      const target = focus ? root.querySelector(focus) : song ? [...buttons].find(b => b.dataset.song === song) || buttons[0] :
        index >= 0 ? buttons[index] || buttons[0] : null;
      target?.focus({ preventScroll: true });
      // Мини-панель уже плавно появляется вместе со страницей. Её числа должны
      // быть читаемы сразу, без пересчёта разметки на каждом кадре перелёта.
      if (large || slide || previous.length) countUp(root, previous);
    }
    function refresh() {
      if (signal.aborted) return;
      draw(mini);
      if (dialog.open && !closing) draw(dialog);
    }
    function compute() {
      stats = data && summarize(data, artist.id, days);
    }
    async function read() {
      const token = ++version;
      const result = await historyData().catch(() => null);
      if (signal.aborted || token !== version) return;
      data = result && { ...result, events: result.events.slice() };
      compute();
      if (!artistTab) refresh();
    }
    // Один сигнал на запись в локальной истории, а не на каждую паузу/перемотку.
    window.addEventListener('recap-saved', ({ detail: event }) => {
      if (!data) { read(); return; }
      const id = `app:${event.id}`;
      if (data.events.some(e => e.id === id)) return;
      data.events.push({ id, playedMs: event.startedMs, track: event.track });
      compute();
      if (!artistTab) refresh();
    }, { signal });

    function anchor() {
      return mini.getClientRects().length ? mini : shortcut;
    }
    function zoom(out) {
      if (!ArtistUI.motion()) return;
      const box = dialog.querySelector('.zs-full');
      const a = anchor().getBoundingClientRect(), b = box.getBoundingClientRect();
      if (!a.width || !b.width) return;
      const dx = a.left + a.width / 2 - b.left - b.width / 2;
      const dy = a.top + a.height / 2 - b.top - b.height / 2;
      const transform = `translate(${dx}px,${dy}px) scale(${Math.max(.24, a.width / b.width)},${Math.max(.2, a.height / b.height)})`;
      const options = { duration: out ? 255 : 420, easing: out ? 'cubic-bezier(.5,0,.7,.5)' : 'cubic-bezier(.16,.84,.21,1)',
        direction: out ? 'reverse' : 'normal', fill: 'backwards' };
      dialog.animate([{ opacity: 0 }, { opacity: 1 }], options);
      return box.animate([{ transform, opacity: .3 }, { transform: 'none', opacity: 1 }], options);
    }
    function open() {
      if (dialog.open || signal.aborted) return;
      document.body.append(dialog);
      draw(dialog);
      dialog.showModal();
      dialog.querySelector('.zs-close').focus({ preventScroll: true });
      opening = zoom(false);
    }
    async function close() {
      if (!dialog.open || closing) return;
      closing = true;
      opening?.cancel();
      const animation = zoom(true);
      if (animation) await animation.finished.catch(() => {});
      dialog.close();
      dialog.remove();
      dialog.replaceChildren();
      closing = false;
      if (!signal.aborted) (anchor() === mini ? mini.querySelector('.zs-expand') : shortcut)?.focus({ preventScroll: true });
    }
    signal.addEventListener('abort', () => {
      axis.disconnect();
      dialog.close();
      dialog.remove();
    }, { once: true });
    dialog.addEventListener('cancel', e => { e.preventDefault(); close(); });
    shortcut.addEventListener('click', open, { signal });

    async function play(root, id) {
      if (playing || !stats?.tops) return;
      playing = true;
      const ids = stats.tops.map(t => t.id);
      const source = root.querySelector('.zs-box');
      root.setAttribute('aria-busy', 'true');
      try {
        const list = await api('getTracks', ids);
        if (!source.isConnected || signal.aborted || closing) return;
        const byId = new Map(list.map(t => [String(t.id), t]));
        const tracks = ids.map(i => byId.get(i)).filter(Boolean);
        const index = tracks.findIndex(t => String(t.id) === id);
        if (index < 0) throw Error();
        Player.playList(tracks, index, { kind: 'list', title: `Мой топ · ${artist.title}` });
        close();
      } catch {
        if (source.isConnected) source.querySelector('.zs-error').textContent = 'Не удалось включить трек. Попробуйте ещё раз.';
      } finally {
        playing = false;
        root.removeAttribute('aria-busy');
      }
    }

    for (const root of [mini, dialog]) {
      root.addEventListener('click', e => {
        if (closing) return;
        const b = e.target.closest('button');
        if (b?.hasAttribute('data-tab')) {
          if (artistTab === Boolean(+b.dataset.tab)) return;
          artistTab = !artistTab;
          draw(root, `[data-tab="${+artistTab}"]`, true);
          if (root === dialog) draw(mini);
        } else if (b?.hasAttribute('data-days')) {
          if (days === +b.dataset.days) return;
          days = +b.dataset.days;
          compute();
          draw(dialog, `[data-days="${days}"]`);
          draw(mini);
        } else if (b?.matches('.zs-expand')) open();
        else if (b?.matches('.zs-close') || e.target === dialog) close();
        else if (b?.matches('.zs-retry')) { data = undefined; refresh(); read(); }
        else if (b?.dataset.song) play(root, b.dataset.song);
        else if (b?.dataset.tip) highlight(b);
      });
      function highlight(el) {
        const hint = root.querySelector('.zs-hint');
        if (hint) hint.textContent = el?.dataset.tip || '';
        root.querySelector('.zs-lit')?.classList.remove('zs-lit');
        el?.classList.add('zs-lit');
      }
      for (const type of ['pointerover','focusin','pointerout','focusout']) root.addEventListener(type, e => {
        const col = e.target.closest('.zs-col');
        if (col && !col.contains(e.relatedTarget)) highlight(type.endsWith('out') ? null : col);
      });
      root.addEventListener('keydown', e => {
        if (root === dialog) {
          e.stopPropagation();
          if (e.key === 'Escape') { e.preventDefault(); close(); return; }
          if (e.key === 'Tab') {
            const buttons = [...root.querySelectorAll('button:not([disabled]):not([tabindex="-1"])')];
            if (e.target === buttons[e.shiftKey ? 0 : buttons.length - 1]) {
              e.preventDefault();
              buttons[e.shiftKey ? buttons.length - 1 : 0].focus();
            }
          }
          if (e.altKey || (e.ctrlKey && ['KeyK','KeyF'].includes(e.code))) e.preventDefault();
        }
        if (!['ArrowLeft','ArrowRight'].includes(e.key) || !e.target.closest('.zs-switch,.zs-period,.zs-graph')) return;
        e.preventDefault();
        e.stopPropagation();
        const list = [...e.target.parentElement.querySelectorAll('button')];
        const target = list[(list.indexOf(e.target) + list.length + (e.key === 'ArrowRight' ? 1 : -1)) % list.length];
        if (target.matches('.zs-col')) {
          e.target.tabIndex = -1;
          target.tabIndex = 0;
          target.focus();
        } else target.click();
      });
    }
    refresh();
    read();
    return info => {
      total = info;
      if (artistTab) refresh();
    };
  }
  return { mount, reset() { cache = null; } };
})();
