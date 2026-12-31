'use strict';
// Представление общей панели. Сама очередь и её история изменений остаются в Player.
window.SidePanels = (() => {
  const panel = $('#sidePanel');
  const body = $('#spBody');
  const tools = $('#spTools');
  const history = $('#spHistory');
  const undo = $('#spUndo');
  const toTop = $('#spTop');
  const follow = $('#spFollow');
  const both = $('#spBoth');
  const size = $('#spType');
  const fontSizes = ['Обычный', 'Крупный', 'Компактный'];
  let zoom = 0, paired = false, meter = null, song = null;
  try {
    const saved = Number(localStorage.getItem('zg.sideLyricsSize'));
    if (Number.isInteger(saved) && fontSizes[saved]) zoom = saved;
    paired = localStorage.getItem('zg.sideLyricsBoth') === '1';
  } catch {}

  function describe(el, text) {
    el.title = text;
    el.setAttribute('aria-label', text);
  }
  function textSize() {
    panel.dataset.textSize = zoom;
    describe(size, 'Размер текста · ' + fontSizes[zoom] + '. Выбрать ' + fontSizes[(zoom + 1) % 3].toLowerCase());
  }
  function select(name, switching) {
    if (!name) {
      meter = song = null;
      return;
    }
    panel.dataset.view = name;
    tools.hidden = name !== 'lyrics';
    if (name !== 'lyrics') {
      $('#spSong').replaceChildren();
      song = null;
      body.removeAttribute('aria-busy');
    }
    body.setAttribute('aria-label', name === 'lyrics' ? 'Текст песни' : 'Очередь воспроизведения');
    meter = null;
    if (switching && !CollectionPages.calm()) {
      body.animate([{ opacity: .25, translate: name === 'lyrics' ? '13px 0' : '-13px 0' }, { opacity: 1, translate: 'none' }],
        { duration: 250, easing: 'cubic-bezier(.2,.8,.25,1)' });
    }
  }
  function art(track, width) {
    const src = cover(track, width);
    return src ? `<img draggable="false" loading="lazy" decoding="async" src="${esc(src)}" alt="">` : icon('note');
  }
  function current(track, queue) {
    const artists = artistsText(track.artists);
    const theme = themeFromPalette(palette(track) || palette(track.release));
    const attrs = queue ? `role="button" tabindex="0" aria-current="true" data-act="queue-play" data-qi="${Player.index}"
      title="Начать сначала" aria-label="Начать сначала · ${esc(track.title)} · ${esc(artists)}"` : '';
    return `<div class="sp-current" style="--sp-a:${theme?.c1 || '#4778cd'};--sp-b:${theme?.c2 || '#805ecb'}">
      <div class="sp-song${queue ? ' qi cur' : ''}" ${attrs}>
        <div class="sp-art">${art(track, 180)}</div>
        <div class="sp-meta">
          <div class="sp-playing"><span aria-hidden="true"><i></i><i></i><i></i><i></i></span><b></b></div>
          <div class="q1" title="${esc(track.title)}">${esc(track.title)}</div>
          <div class="q2" title="${esc(artists)}">${esc(artists)}</div>
        </div>
      </div>
      <button class="sp-pause" data-act="toggle" aria-label="Воспроизведение"></button>
      <div class="sp-clock" aria-hidden="true"><span></span><div><i></i></div><span></span></div>
    </div>`;
  }
  function state() {
    if (!meter) return;
    const pending = Player.waitingForNetwork;
    const playing = Player.playing;
    meter.card.classList.toggle('is-playing', playing);
    meter.status.textContent = pending ? 'Нет сети' : playing ? 'Сейчас играет' : Player.loadingPlay ? 'Загрузка…' : 'На паузе';
    describe(meter.button, Player.toggleLabel);
    const glyph = Player.canPause ? 'pause' : 'play';
    if (meter.button.dataset.glyph !== glyph) {
      meter.button.dataset.glyph = glyph;
      meter.button.innerHTML = icon(glyph);
    }
  }
  // Меняем только шкалу и цифры, без чтения геометрии на каждом тике.
  function time(cur, dur) {
    if (!meter || !App.panel || !meter.card.isConnected) return;
    const seconds = Math.max(0, Math.floor(cur || 0));
    const length = Math.floor(dur || Player.current?.duration || 0);
    if (seconds !== meter.seconds) meter.left.textContent = fmtTime(seconds);
    if (length !== meter.length) meter.right.textContent = length ? fmtTime(length) : '–:––';
    meter.seconds = seconds;
    meter.length = length;
    meter.bar.style.transform = 'scaleX(' + (length ? Math.min(1, Math.max(0, cur / length || 0)) : 0) + ')';
  }
  function bindSong() {
    const card = panel.querySelector('.sp-current');
    meter = null;
    if (!card) return;
    meter = { card, button: $('.sp-pause', card), status: $('.sp-playing b', card),
      left: $('.sp-clock span:first-child', card), right: $('.sp-clock span:last-child', card), bar: $('.sp-clock i', card) };
    state();
    const audio = Player.audio;
    const attached = audio.dataset.trackId === String(Player.current?.id);
    time(audio.currentTime, attached ? audio.duration : Player.current?.duration);
  }
  function row(track, i) {
    const artists = artistsText(track.artists);
    const label = esc([track.title, artists, 'Позиция ' + (i + 1)].filter(Boolean).join(' · '));
    const past = i < Player.index;
    const move = past ? '' : 'draggable="true" aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown" title="Перетащите или нажмите Alt+↑ / Alt+↓"';
    return `<div class="qi${past ? ' past' : ''}" role="button" tabindex="0" data-qi="${i}" ${move} data-act="queue-play" aria-label="Слушать: ${label}">
      <span class="sp-grip" aria-hidden="true">${past ? icon('clock') : '<i></i>'}</span>
      <span class="sp-thumb">${art(track, 96)}<span>${icon('play')}</span></span>
      <div class="qt"><div class="q1" title="${esc(track.title)}">${esc(track.title)}</div><div class="q2" title="${esc(artists)}">${esc(artists)}</div></div>
      <span class="qd">${fmtTime(track.duration)}</span>
      <button class="icon-btn" data-act="queue-remove" title="Убрать из очереди" aria-label="Убрать из очереди: ${label}">${icon('close')}</button>
    </div>`;
  }
  function queue(prev, nextCount, shown, virtual, duration, expanded) {
    const source = Player.source?.title;
    const now = Player.current;
    const tail = Player.endless ? `<div class="sp-hint">${icon('sparkle')}Новые треки подбираются автоматически</div>`
      : !nextCount ? `<div class="sp-hint">${icon('queue')}Дальше треков нет</div>` : '';
    return `${prev.length ? `<section id="spEarlier" ${expanded ? '' : 'hidden'}>
        <h3>Ранее</h3>${prev.map((t, i) => row(t, Player.index - prev.length + i)).join('')}</section>` : ''}
      ${now ? current(now, true) : ''}
      ${source ? `<div class="sp-source" title="${esc(source)}">${icon(Player.endless ? 'wave' : 'playlist')}<span>${esc(source)}</span></div>` : ''}
      ${nextCount ? `<div class="sp-up"><div><h3>Далее</h3><span>${tracksWord(nextCount)}${duration}</span></div>
        ${Player.endless ? '' : '<button data-act="queue-clear" title="Убрать все следующие треки. Текущий останется" aria-label="Очистить очередь. Текущий трек останется">Очистить</button>'}</div>
        ${Player.endless ? '' : '<p class="sp-clear-help">При очистке текущий трек останется.</p>'}
        <div class="q-next-list${virtual ? ' virtualized' : ''}" role="group" aria-label="Следующие треки">
          ${shown.map((t, i) => row(t, Player.index + 1 + i)).join('')}</div>` : ''}${tail}`;
  }
  function syncQueueTools() {
    if (App.panel !== 'queue') return;
    const earlier = $('#spEarlier');
    const deep = body.scrollTop > 120;
    const expanded = String(!!earlier && !earlier.hidden);
    if (history.hidden !== (!earlier || deep)) history.hidden = !earlier || deep;
    if (history.getAttribute('aria-expanded') !== expanded) history.setAttribute('aria-expanded', expanded);
    if (toTop.hidden === deep) toTop.hidden = !deep;
    if (undo.hidden === Player.canUndoQueue) undo.hidden = !Player.canUndoQueue;
  }
  function lyrics(data, translated) {
    const track = Player.current;
    if (song !== track || !meter) {
      song = track;
      $('#spSong').innerHTML = track ? current(track, false) : '';
      bindSong();
    }
    const ready = !!track && !!data && data !== 'none';
    tools.hidden = !track;
    $('#spReading').hidden = !ready && !App.translation.on;
    $('#spTranslateBtn').disabled = !ready && !App.translation.on;
    both.hidden = !translated;
    both.setAttribute('aria-pressed',String(paired));
    describe(both, paired ? 'Оставить только перевод' : 'Показать оригинал и перевод');
    follow.hidden = !ready || !data.synced;
    size.disabled = !ready;
  }
  function mount({ previous, top, refresh, reposition, resume }) {
    textSize();
    history.addEventListener('click', previous);
    toTop.addEventListener('click', top);
    body.addEventListener('scroll', syncQueueTools, { passive:true });
    $('#spSeg').addEventListener('keydown', e => {
      if (!['ArrowLeft','ArrowRight','Home','End'].includes(e.key) || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (panel.classList.contains('liquid-inline-queue')) return;
      e.preventDefault();
      e.stopPropagation();
      const next = e.key === 'Home' ? 'queue' : e.key === 'End' ? 'lyrics' : App.panel === 'queue' ? 'lyrics' : 'queue';
      if (next !== App.panel) App.openPanel(next, true);
    });
    size.addEventListener('click', () => {
      zoom = (zoom + 1) % 3;
      try { localStorage.setItem('zg.sideLyricsSize', zoom); } catch {}
      reposition(textSize);
    });
    both.addEventListener('click', () => {
      paired = !paired;
      try { localStorage.setItem('zg.sideLyricsBoth', paired ? '1' : '0'); } catch {}
      refresh();
    });
    follow.addEventListener('click', resume);
    Player.on('state', state);
  }
  return { mount, select, row, queue, syncQueueTools, lyrics, time, bindSong, paired: () => paired };
})();
