'use strict';
/* Годовые итоги: точный локальный учёт, объединённая аналитика и подробный отчёт. */
(function () {
  const COLLECTION_START = new Date(2026, 11, 1, 0, 0, 0).getTime();
  const DAY = 86_400_000;
  const number = new Intl.NumberFormat('ru-RU');
  const decimal = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
  const dateLong = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
  const dateShort = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' });
  const monthName = new Intl.DateTimeFormat('ru-RU', { month: 'short' });
  const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
  const safeId = (value) => String(value || '');
  const localDay = (ms) => {
    const d = new Date(ms);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const trackArtist = (track) => artistsText(track?.artists) || 'Неизвестный исполнитель';
  const image = (item, size = 300) => cover(item, size) || '';
  const exactTime = (ms) => {
    const minutes = Math.floor((ms || 0) / 60000);
    if (minutes < 60) return `${minutes} мин`;
    return `${Math.floor(minutes / 60)} ч ${minutes % 60} мин`;
  };
  const reduced = () => document.body.classList.contains('reduce-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const GENRE_NAMES = {
    Soundtrack: 'Саундтреки', Rock: 'Рок', Pop: 'Поп', 'Hip-Hop': 'Хип-хоп',
    'Alternative Rock': 'Альтернативный рок', 'Russian Pop': 'Русская поп-музыка', 'Russian Rap': 'Русский рэп',
    'Russian Rock': 'Русский рок', Dance: 'Танцевальная музыка', Metal: 'Метал', Electronic: 'Электроника',
    Jazz: 'Джаз', Classical: 'Классика', Indie: 'Инди', Folk: 'Фолк', 'Hip Hop': 'Хип-хоп',
  };
  const genreName = (name) => GENRE_NAMES[name] || name;
  const releaseKind = (type) => ({ album: 'Альбом', single: 'Сингл', ep: 'EP', deluxe: 'Делюкс', compilation: 'Сборник' }[type] || 'Релиз');

  function summarize(data) {
    const events = (data.events || []).filter((event) => event.track && event.track.id && Number.isFinite(event.playedMs));
    const tracks = new Map();
    const artists = new Map();
    const releases = new Map();
    const genres = new Map();
    const days = new Map();
    const months = new Map();
    const hours24 = new Array(24).fill(0);
    const weekdays = new Array(7).fill(0);
    const releaseTypes = new Map();
    const freshReleases = new Map();
    const dayparts = [
      { id: 'night', title: 'Ночь', detail: '00:00–06:00', count: 0, color: '#8e8cff' },
      { id: 'morning', title: 'Утро', detail: '06:00–12:00', count: 0, color: '#ffd39a' },
      { id: 'day', title: 'День', detail: '12:00–18:00', count: 0, color: '#a9ebd6' },
      { id: 'evening', title: 'Вечер', detail: '18:00–00:00', count: 0, color: '#f39eb6' },
    ];
    let exactMs = 0;
    let exactEvents = 0;
    let appEvents = 0;
    let remoteEvents = 0;
    let matchedEvents = 0;
    let durationMs = 0;
    let durationSamples = 0;
    let explicitCount = 0;
    let lyricsCount = 0;
    let flacCount = 0;
    let firstMs = Infinity;
    let lastMs = -Infinity;

    for (const event of events) {
      const track = event.track;
      const trackId = safeId(track.id);
      const played = new Date(event.playedMs);
      const day = localDay(event.playedMs);
      const month = `${played.getFullYear()}-${String(played.getMonth() + 1).padStart(2, '0')}`;
      const listened = Number.isFinite(event.listenedMs) ? Math.max(0, event.listenedMs) : null;
      const sources = event.sources || [];
      if (sources.includes('app')) appEvents++;
      if (sources.includes('zvuk')) remoteEvents++;
      if (sources.length > 1) matchedEvents++;
      if (listened != null) {
        exactMs += listened;
        exactEvents++;
      }
      days.set(day, (days.get(day) || 0) + 1);
      months.set(month, (months.get(month) || 0) + 1);
      const hour = played.getHours();
      hours24[hour]++;
      weekdays[(played.getDay() + 6) % 7]++;
      dayparts[hour < 6 ? 0 : hour < 12 ? 1 : hour < 18 ? 2 : 3].count++;
      firstMs = Math.min(firstMs, event.playedMs);
      lastMs = Math.max(lastMs, event.playedMs);
      const duration = Number(track.duration);
      if (Number.isFinite(duration) && duration > 0) {
        durationMs += duration * 1000;
        durationSamples++;
      }
      if (track.explicit) explicitCount++;
      if (track.lyrics) lyricsCount++;
      if (track.hasFlac) flacCount++;

      if (!tracks.has(trackId)) tracks.set(trackId, { id: trackId, track, plays: 0, exactMs: 0, firstMs: event.playedMs, lastMs: 0 });
      const ts = tracks.get(trackId);
      ts.plays++;
      ts.exactMs += listened || 0;
      ts.firstMs = Math.min(ts.firstMs, event.playedMs);
      ts.lastMs = Math.max(ts.lastMs, event.playedMs);

      const artistsOnTrack = track.artists?.length ? track.artists : [{ id: `unknown-${trackId}`, title: 'Неизвестный исполнитель' }];
      for (const artist of artistsOnTrack) {
        const id = safeId(artist.id || artist.title);
        if (!artists.has(id)) artists.set(id, { ...artist, id, plays: 0, firstMs: event.playedMs, tracks: new Set() });
        const item = artists.get(id);
        item.plays++;
        item.firstMs = Math.min(item.firstMs, event.playedMs);
        item.tracks.add(trackId);
      }
      if (track.release?.id) {
        const id = safeId(track.release.id);
        if (!releases.has(id)) releases.set(id, { ...track.release, id, plays: 0 });
        releases.get(id).plays++;
        const kind = track.release.type || 'album';
        releaseTypes.set(kind, (releaseTypes.get(kind) || 0) + 1);
        if (track.release.date) {
          const released = new Date(track.release.date).getTime();
          if (Number.isFinite(released) && released >= data.period.startMs && released < data.period.endMs) {
            freshReleases.set(id, { ...track.release, id });
          }
        }
        const names = data.genres?.[id] || [];
        for (const name of names) {
          if (/^unknown$/i.test(name)) continue;
          if (!genres.has(name)) genres.set(name, { id: name, title: name, plays: 0 });
          genres.get(name).plays++;
        }
      }
    }

    const sorter = (a, b) => b.plays - a.plays || (b.exactMs || 0) - (a.exactMs || 0) || (b.lastMs || 0) - (a.lastMs || 0);
    const topTracks = [...tracks.values()].sort(sorter);
    const topArtists = [...artists.values()].sort((a, b) => b.plays - a.plays || b.tracks.size - a.tracks.size || a.firstMs - b.firstMs);
    const topReleases = [...releases.values()].sort((a, b) => b.plays - a.plays);
    const topGenres = [...genres.values()].sort((a, b) => b.plays - a.plays);
    const sortedDays = [...days.keys()].sort();
    let longestStreak = 0;
    let streak = 0;
    let previous = null;
    let streakStart = null;
    let streakBestStart = null;
    let streakBestEnd = null;
    for (const day of sortedDays) {
      const current = new Date(`${day}T12:00:00`).getTime();
      if (previous != null && Math.round((current - previous) / DAY) === 1) streak += 1;
      else { streak = 1; streakStart = current; }
      if (streak > longestStreak) {
        longestStreak = streak;
        streakBestStart = streakStart;
        streakBestEnd = current;
      }
      previous = current;
    }
    const topDay = [...days.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] || null;
    const dailyRows = [...days.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([day, count]) => ({ day, count }));
    const maxDay = Math.max(1, ...dailyRows.map((row) => row.count));
    const monthRows = [];
    const cursor = new Date(data.period.startMs);
    cursor.setDate(1);
    cursor.setHours(0, 0, 0, 0);
    const end = new Date(data.period.endMs);
    while (cursor < end) {
      const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`;
      const monthStart = cursor.getTime();
      cursor.setMonth(cursor.getMonth() + 1);
      const monthEnd = cursor.getTime();
      const covered = data.period.actualStartMs != null && data.period.actualEndMs != null && monthEnd >= data.period.actualStartMs && monthStart <= data.period.actualEndMs;
      monthRows.push({ key, label: monthName.format(new Date(monthStart)).replace('.', ''), count: months.get(key) || 0, covered });
    }
    const maxMonth = Math.max(1, ...monthRows.map((row) => row.count));
    const newestArtists = [...topArtists].sort((a, b) => b.firstMs - a.firstMs || b.plays - a.plays).slice(0, 4);
    const plays = events.length;
    const peakDaypart = [...dayparts].sort((a, b) => b.count - a.count)[0] || null;
    const peakHour = hours24.indexOf(Math.max(...hours24));
    const peakWeekday = weekdays.indexOf(Math.max(...weekdays));
    const bestMonth = monthRows.filter((row) => row.covered).sort((a, b) => b.count - a.count)[0] || null;
    const oneHitArtists = topArtists.filter((artist) => artist.plays === 1).length;
    return {
      events,
      plays,
      uniqueTracks: tracks.size,
      uniqueArtists: artists.size,
      activeDays: days.size,
      longestStreak,
      streakStart: streakBestStart,
      streakEnd: streakBestEnd,
      topTrack: topTracks[0] || null,
      topTracks,
      topArtists,
      topReleases,
      topGenres,
      newestArtists,
      playlist: topTracks.slice(0, 50).map((entry) => entry.track),
      monthRows,
      maxMonth,
      dayparts,
      topDay,
      exactMs,
      exactEvents,
      appEvents,
      remoteEvents,
      matchedEvents,
      durationMs,
      durationSamples,
      explicitCount,
      lyricsCount,
      flacCount,
      hours24,
      weekdays,
      dailyRows,
      maxDay,
      releaseTypes: [...releaseTypes.entries()].map(([type, count]) => ({ type, count, label: releaseKind(type) })).sort((a, b) => b.count - a.count),
      freshReleases: [...freshReleases.values()],
      oneHitArtists,
      peakDaypart,
      peakHour,
      peakWeekday,
      bestMonth,
      firstMs: Number.isFinite(firstMs) ? firstMs : null,
      lastMs: Number.isFinite(lastMs) ? lastMs : null,
      avgPerDay: days.size ? plays / days.size : 0,
      avgPerTrack: tracks.size ? plays / tracks.size : 0,
      avgTrackSec: durationSamples ? durationMs / 1000 / durationSamples : 0,
      repeatRate: plays ? 1 - tracks.size / plays : 0,
      loyalty: plays && topArtists[0] ? topArtists[0].plays / plays : 0,
      genreShare: plays && topGenres[0] ? topGenres[0].plays / plays : 0,
      daypartShare: plays && peakDaypart ? peakDaypart.count / plays : 0,
      hourShare: plays ? Math.max(...hours24) / plays : 0,
      weekdayShare: plays ? Math.max(...weekdays) / plays : 0,
      flacShare: plays ? flacCount / plays : 0,
      lyricsShare: plays ? lyricsCount / plays : 0,
      explicitShare: plays ? explicitCount / plays : 0,
    };
  }

  // ---------- Точный локальный учёт с 01.12.2026 ----------
  let active = null;
  let lastPos = null;
  let lastTick = 0;
  let lastSave = 0;
  let seeking = false;
  let initialized = false;
  let syncing = false;

  const enabled = () => App.settings?.recapEnabled !== false;
  const collectAllowed = () => enabled() && (!App.demo || Recap._test.collectDemo);
  const sameTrack = (track) => active && track && active.trackId === safeId(track.id);
  const eventSnapshot = () => active && ({
    id: active.id,
    trackId: active.trackId,
    startedMs: active.startedMs,
    lastActiveMs: active.lastActiveMs,
    listenedMs: Math.round(active.listenedMs),
    completed: active.completed,
    source: active.source,
    track: active.track,
  });

  function saveActive(force = false) {
    if (!active?.hasPlayed || active.startedMs < COLLECTION_START || !collectAllowed()) return Promise.resolve(false);
    const now = Date.now();
    if (!force && now - lastSave < 8000) return Promise.resolve(false);
    lastSave = now;
    const session = active;
    const event = eventSnapshot();
    return window.zvuk.recap.localUpsert(event).then(saved => {
      if (saved && !session.notified) {
        session.notified = true;
        window.dispatchEvent(new CustomEvent('recap-saved', { detail: event }));
      }
      return saved;
    }).catch(() => false);
  }

  function begin(track) {
    if (!track?.id) return;
    active = {
      id: globalThis.crypto?.randomUUID?.() || `zg-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      trackId: safeId(track.id),
      startedMs: Date.now(),
      lastActiveMs: Date.now(),
      listenedMs: 0,
      completed: false,
      hasPlayed: false,
      source: Player.source?.kind || 'list',
      track: {
        id: safeId(track.id), title: track.title, duration: track.duration, explicit: track.explicit,
        artists: track.artists || [], release: track.release || null,
      },
    };
    lastPos = null;
    lastTick = 0;
  }

  function finish(completed) {
    if (!active) return;
    active.completed = active.completed || Boolean(completed);
    active.lastActiveMs = Date.now();
    saveActive(true);
    active = null;
    lastPos = null;
    lastTick = 0;
  }

  function onState(state) {
    if (!state?.playing) {
      if (active?.hasPlayed) active.lastActiveMs = Date.now();
      saveActive(true);
      lastTick = 0;
      return;
    }
    if (!sameTrack(Player.current)) begin(Player.current);
    if (!active) return;
    if (!active.hasPlayed) {
      active.hasPlayed = true;
      active.startedMs = Date.now();
    }
    active.lastActiveMs = Date.now();
    lastPos = Player.audio.currentTime;
    lastTick = Date.now();
  }

  function onTime() {
    if (!Player.current || !Player.playing) {
      lastPos = Player.audio.currentTime || 0;
      lastTick = Date.now();
      return;
    }
    if (!sameTrack(Player.current)) begin(Player.current);
    if (!active) return;
    const now = Date.now();
    const position = Number(Player.audio.currentTime) || 0;
    if (!active.hasPlayed) {
      active.hasPlayed = true;
      active.startedMs = now;
    }
    if (!seeking && lastPos != null) {
      const delta = position - lastPos;
      const wall = lastTick ? Math.max(0, (now - lastTick) / 1000) : 0.25;
      const plausible = Math.max(1.25, wall * 2.5 + 0.3);
      if (delta >= 0 && delta <= plausible) {
        active.listenedMs += delta * 1000;
        if (delta > 0) active.lastActiveMs = now;
      }
    }
    lastPos = position;
    lastTick = now;
    saveActive(false);
  }

  async function syncRemote() {
    if (syncing || !collectAllowed() || document.hidden) return;
    syncing = true;
    try {
      await window.zvuk.recap.sync();
      await refreshState();
    } catch {
      // Импорт повторится позже; локальное прослушивание при этом не прерывается.
    } finally {
      syncing = false;
    }
  }

  function updateLauncher() {
    const button = document.getElementById('recapLaunch');
    if (!button) return;
    const available = Recap.state?.availableYear || 2026;
    const seen = App.settings?.recapSeen || {};
    button.classList.toggle('fresh', !seen[available]);
    button.classList.toggle('active', App.route?.view === 'recap');
    button.setAttribute('aria-label', `Итоги ${available} года`);
    button.title = `Итоги ${available} года`;
  }

  async function refreshState() {
    try {
      Recap.state = await window.zvuk.recap.state();
      Recap.latestYear = Recap.state.availableYear || 2026;
      updateLauncher();
    } catch {}
  }

  function markSeen(year) {
    const seen = { ...(App.settings.recapSeen || {}) };
    if (seen[year]) return;
    seen[year] = Date.now();
    App.settings.recapSeen = seen;
    window.zvuk.settings.set({ recapSeen: seen });
    updateLauncher();
  }

  const fmt = n => number.format(n);
  const plays = n => `${fmt(n)} ${plural(n, 'прослушивание', 'прослушивания', 'прослушиваний')}`;
  const month = key => new Date(key + '-01T12:00:00').toLocaleString('ru-RU', { month: 'long', year: 'numeric' });
  const hour = n => String(n % 24).padStart(2, '0') + ':00';
  const date = day => new Date(day + 'T12:00:00');
  const percent = n => decimal.format(n * 100) + '%';
  const pad = n => String(n).padStart(2, '0');
  const clock = seconds => `${Math.floor(seconds / 60)}:${pad(Math.floor(seconds % 60))}`;
  const label = track => track.title || 'Без названия';

  // Remote history may be newest-first. Keep the ranking independent of chronology.
  function moments(stats) {
    const ordered = [...stats.events].sort((a, b) => a.playedMs - b.playedMs);
    const days = new Map(), months = new Map(), previous = new Map();
    const parts = Array(4), seasons = new Map();
    let comeback, replay;
    function tally(map, key, event) {
      if (!map.has(key)) map.set(key, { tracks: new Map(), count: 0 });
      const group = map.get(key), id = String(event.track.id);
      group.count++;
      if (!group.tracks.has(id)) group.tracks.set(id, { track: event.track, count: 0 });
      const item = group.tracks.get(id);
      item.count++;
      if (!group.top || item.count > group.top.count) group.top = item;
      return group;
    }
    for (const event of ordered) {
      const ms = event.playedMs, day = localDay(ms), id = String(event.track.id);
      const time = new Date(ms), part = Math.floor(time.getHours() / 6);
      const group = tally(days, day, event);
      tally(months, day.slice(0, 7), event);
      tally(seasons, Math.floor(((time.getMonth() + 1) % 12) / 3), event);
      parts[part] ??= event.track;
      if (!replay || group.top.count > replay.count) replay = { ...group.top, day };
      if (previous.has(id)) {
        const from = previous.get(id);
        const gap = Math.round((date(day) - date(from)) / DAY);
        if (!comeback || gap > comeback.gap) comeback = { from, day, gap, track: event.track };
      }
      previous.set(id, day);
    }
    return { first: ordered[0], last: ordered.at(-1), days, months, parts, seasons, comeback, replay };
  }

  function art(item, size = 120) {
    const src = image(item, size);
    return `<span class="yr-art" aria-hidden="true">${icon('note')}${src ? `<img alt="" decoding="async" src="${esc(src)}">` : ''}</span>`;
  }

  function disc(year) {
    return `<div class="yr-disc" aria-hidden="true"><div class="yr-foil"></div><div class="yr-etched"></div>
      <span class="yr-stamp">ZVUK NOVA</span><strong>${year}</strong><i></i></div>`;
  }

  function header(year, pending) {
    const last = Math.max(Recap.state?.currentYear || 2026, Recap.latestYear, year);
    const years = Array.from({length: last - 2025}, (_, i) => 2026 + i);
    return `<header class="yr-head"><h1>Итоги года</h1>
      <div class="yr-years" role="group" aria-label="Год итогов">${years.map(y =>
        `<button data-recap-year="${y}" aria-pressed="${year === y}">${y}</button>`).join('')}</div>
      <button class="yr-round" data-recap-refresh title="Обновить итоги" aria-label="Обновить итоги" ${pending ? 'disabled' : ''}>${icon('refresh')}</button></header>`;
  }

  function info(data, s) {
    const period = data?.period;
    return `<details class="yr-info"><summary>${icon('clock')} Как считаются итоги${enabled() ? '' : ' · сбор выключен'}${icon('chevronDown')}</summary>
      ${period ? `<p>Период с ${dateLong.format(period.startMs)} по ${dateLong.format(period.endMs - 1)}${period.current ? ' Ещё идёт сбор данных.' : ''}</p>` : ''}
      ${s?.plays ? `<p>Записи с ${dateLong.format(s.firstMs)} по ${dateLong.format(s.lastMs)} Приложение — ${fmt(s.appEvents)}, Звук — ${fmt(s.remoteEvents)}. Совпадений объединено — ${fmt(s.matchedEvents)}.</p>
      ${s.durationSamples ? `<p>Общая длина треков с повторами — ${exactTime(s.durationMs)}. Средняя длина — ${clock(Math.round(s.avgTrackSec))}. Учитываются только треки с известной длительностью.</p>` : ''}` : ''}
      <p>${s?.exactEvents ? `Плеер измерил ${s.exactMs < 60000 ? Math.round(s.exactMs/1000)+' с' : exactTime(s.exactMs)} музыки (${plays(s.exactEvents)}).` : 'У Nova нет своих замеров времени за этот период.'} Измерения в Nova доступны с 1 декабря 2026 года. По истории Звука нельзя определить, сколько секунд играл трек.</p>
      ${data?.year===2026?'<p>В карточках за 2026 год можно сохранить минуты и любимые песни из итогов Сбера. Они учитывают свой период. Подборка «Ваши итоги» сохраняет порядок Звука. Рейтинги Nova основаны на записях за указанные выше даты.</p>':''}
      <button class="yr-btn" data-recap-toggle>${enabled() ? 'Остановить сбор статистики' : 'Возобновить сбор статистики'}</button></details>`;
  }

  function poster({ year, stats: s, film }) {
    const first = s.topTracks[0];
    const track = first.track;
    return `<section class="yr-poster year-mix">
      <div class="yr-lead">
        <div class="yr-kicker">${icon('recap')} Ваша музыка</div>
        <h2>Мой <em>${year}</em></h2>
        <div class="mix-song"><small>Лидер истории · ${plays(first.plays)}</small>
          <strong title="${esc(track.title)}">${esc(track.title)}</strong><span>${esc(trackArtist(track))}</span></div>
        <div class="yr-tools">
          <button class="yr-btn primary" data-recap-main-play>${icon('play')}Слушать${s.playlist.length>1?' топ-'+s.playlist.length:''}</button>
          <button class="yr-btn" data-recap-film>${icon('film')}Фильм · ${clock(film.duration)}</button>
        </div>
      </div>
      <button class="mix-record" data-recap-play="0" aria-label="Слушать лидера по истории">
        <span class="mix-vinyl" aria-hidden="true"></span>${art(track,600)}
      </button></section>`;
  }

  function metrics(s) {
    return `<div class="yr-totals">${[
      [s.plays, 'прослушивание','прослушивания','прослушиваний'],
      [s.uniqueTracks, 'разный трек','разных трека','разных треков'],
      [s.uniqueArtists, 'артист','артиста','артистов'],
      [s.activeDays, 'день с музыкой','дня с музыкой','дней с музыкой']
    ].map(([n, ...words]) => `<div><strong data-total="${n}">${fmt(n)}</strong><span>${plural(n, ...words)}</span></div>`).join('')}</div>`;
  }

  const tabs = { tracks: 'Треки', artists: 'Артисты', releases: 'Релизы', rhythm: 'Ритм дня', calendar: 'Календарь', taste: 'Вкусы' };
  function ranks(ctx, tab) {
    const {stats:s, limit} = ctx;
    const songs = tab === 'tracks', artists = tab === 'artists';
    const rows = songs ? s.topTracks.slice(0, 50) : (artists ? s.topArtists : s.topReleases).slice(0, 50);
    if (!rows.length) return '<p>В истории пока нет данных для этого раздела.</p>';
    return `<div class="yr-rowhead"><h3>${songs ? 'Треки по истории' : artists ? 'Артисты по истории' : 'Релизы по истории'}</h3>
      ${songs ? `<button class="yr-btn compact" data-recap-create ${ctx.saving || ctx.saved ? 'disabled' : ''}>${icon(ctx.saved ? 'check' : 'plus')}${ctx.saved ? 'Плейлист создан' : ctx.saving ? 'Создаём…' : 'Создать плейлист'}</button>` : '<span>По прослушиваниям</span>'}</div>
      <div class="yr-list">${rows.slice(0,limit).map((r,i) => {
        const item = r.track || r, name = label(item);
        const desc = songs ? trackArtist(item) : artists ? `${fmt(r.tracks.size)} ${plural(r.tracks.size,'трек','трека','треков')}` : releaseKind(r.type);
        const attr = songs ? `data-recap-play="${i}"` : artists ? (/^unknown-/.test(r.id) ? 'disabled' : `data-recap-artist="${esc(r.id)}"`) : `data-recap-release="${esc(r.id)}"`;
        return `<button class="yr-row ${artists ? 'is-artist' : ''}" ${attr}>
          <b class="yr-no">${pad(i+1)}</b>${art(item)}
          <span class="yr-name"><strong>${esc(name)}</strong><small>${esc(desc)}</small></span>
          <span class="yr-bar"><i style="--v:${r.plays/rows[0].plays}"></i></span>
          <span class="yr-amount" title="${plays(r.plays)}">${fmt(r.plays)} ${plural(r.plays, 'раз','раза','раз')}</span>${icon(songs ? 'play' : 'chevronRight')}</button>`;
      }).join('')}</div>
      ${limit < rows.length ? `<button class="yr-btn yr-more" data-more>Показать ещё ${icon('chevronDown')}</button>` : ''}`;
  }

  function calendar(ctx) {
    const { stats:s, timeline:t, key, day } = ctx;
    const first = date(key + '-01'), group = t.months.get(key);
    const days = new Date(first.getFullYear(), first.getMonth()+1, 0).getDate();
    const entry = t.days.get(day), focus = entry || group;
    return `<div class="yr-rowhead"><h3>Музыка по месяцам</h3>
      <button class="yr-btn compact" data-record title="Показать самый активный день">${icon('clock')}Рекорд · ${dateShort.format(date(s.topDay[0]))} · ${fmt(s.topDay[1])}</button></div>
      <div class="yr-months">${s.monthRows.map(m => `<button data-month="${m.key}" aria-pressed="${key===m.key}" title="${month(m.key)} · ${m.covered ? plays(m.count) : 'нет данных'}">
        <i style="--v:${m.count/s.maxMonth}"></i>${m.label}</button>`).join('')}</div>
      <div class="yr-pair"><div><h3>${month(key)}</h3><div class="yr-days">${WEEKDAYS.map(w=>`<span>${w}</span>`).join('')}
        ${Array.from({length:days},(_,i)=>{
          const iso = key+'-'+pad(i+1), n = t.days.get(iso)?.count || 0;
          return `<button data-day="${iso}" style="${i ? '' : 'grid-column:' + ((first.getDay()+6)%7+1) + ';'}--v:${n/s.maxDay}" title="${dateShort.format(date(iso))} · ${plays(n)}" aria-pressed="${iso===day}" ${n ? '' : 'disabled'}>${i+1}</button>`;
        }).join('')}</div></div>
        <div class="yr-focus"><h3>${entry ? dateLong.format(date(day)) : 'За месяц'}</h3>
        ${focus ? `<strong>${plays(focus.count)}</strong><p>Чаще всего звучал трек</p>
        <button class="yr-pick" data-highlight>${art(focus.top.track)}<span class="yr-name"><strong>${esc(label(focus.top.track))}</strong><small>${esc(trackArtist(focus.top.track))}</small></span>${icon('play')}</button>
        <p>${entry ? 'Нажмите на день ещё раз, чтобы вернуться к месяцу.' : 'Выберите день, чтобы узнать его главный трек.'}</p>` : '<p>За этот месяц нет записей.</p>'}
        </div></div>`;
  }

  function bars(rows) {
    const max = Math.max(...rows.map(r=>r[1]), 1);
    return rows.map(([name,n])=> `<div class="yr-stat"><span>${esc(name)}</span><b>${fmt(n)}</b><span class="yr-bar"><i style="--v:${n/max}"></i></span></div>`).join('');
  }

  function detail(s, tab) {
    if (tab === 'rhythm') return `<h3>Самый активный час · ${hour(s.peakHour)} – ${hour(s.peakHour+1)}</h3>
      <div class="yr-months hours">${s.hours24.map((n,i)=>`<div title="${hour(i)} · ${plays(n)}"><i style="--v:${n/Math.max(...s.hours24)}"></i>${pad(i)}</div>`).join('')}</div>
      <div class="yr-pair"><div><h3>По времени суток</h3>${bars(s.dayparts.map(p=>[p.title+' · '+p.detail,p.count]))}
        <p>В среднем за активный день — ${decimal.format(s.avgPerDay)}. Самая длинная серия — ${s.longestStreak} ${plural(s.longestStreak,'день','дня','дней')}${s.longestStreak>1 ? ` подряд (${dateShort.format(s.streakStart)} – ${dateShort.format(s.streakEnd)})` : ''}.</p></div>
        <div><h3>По дням недели</h3>${bars(WEEKDAYS.map((d,i)=>[d,s.weekdays[i]]))}</div></div>`;
    return `<div class="yr-pair"><div><h3>Жанры</h3>${bars(s.topGenres.slice(0,10).map(g=>[genreName(g.title),g.plays])) || '<p>Звук пока не передал данные о жанрах.</p>'}
      <p>У одного трека может быть несколько жанров.</p></div>
      <div><h3>Что играло</h3>${bars(s.releaseTypes.map(r=>[r.label,r.count]))}
      <p>Новых релизов этого периода — ${fmt(s.freshReleases.length)}. Повторные включения составили ${percent(s.repeatRate)}.</p>
      <h3>Особенности треков</h3>${bars([['Доступны во FLAC',s.flacCount],['С текстом',s.lyricsCount],['С пометкой 18+',s.explicitCount]])}
      <p>Числа показывают количество прослушиваний с учётом повторов.</p></div></div>`;
  }

  function panel(root, ctx, focus) {
    const tab = ctx.tab, target = root.querySelector('.yr-panel');
    root.querySelectorAll('[data-ytab]').forEach(b=>b.setAttribute('aria-pressed', b.dataset.ytab === tab));
    const content = tab === 'calendar' ? calendar(ctx) : ['rhythm','taste'].includes(tab) ? detail(ctx.stats, tab) : ranks(ctx, tab);
    target.innerHTML = `<div class="yr-pane">${content}</div>`;
    if (focus) target.querySelector(focus)?.focus({ preventScroll:true });
  }

  function listen(ctx, index = 0, tracks = ctx.stats.playlist) {
    Player.playList(tracks, index, {kind:'recap',title:`Итоги ${ctx.data.year}`});
  }

  async function savePlaylist(root, ctx) {
    if (ctx.saving || ctx.saved) return;
    ctx.saving = true;
    const update = () => {
      const button = root.querySelector('[data-recap-create]');
      if (!button) return;
      button.disabled = !!(ctx.saving || ctx.saved);
      button.innerHTML = icon(ctx.saved ? 'check' : 'plus') + (ctx.saving ? 'Создаём…' : ctx.saved ? 'Плейлист создан' : 'Создать плейлист');
    };
    update();
    try {
      await api('createPlaylist', `Итоги ${ctx.data.year} · Zvuk Nova`, ctx.stats.playlist.map(t=>t.id));
      ctx.saved = true;
      await App.loadPlaylists().catch(()=>{});
      toast(`Плейлист «Итоги ${ctx.data.year}» создан`, {iconName:'check'});
    } catch (error) {
      toast('Не удалось создать плейлист. ' + error.message, {error:true});
    } finally { ctx.saving = false; update(); }
  }

  function bind(root, ctx) {
    root.addEventListener('error', e=>{ if (e.target.matches?.('.yr-art img')) e.target.remove(); }, true);
    root.addEventListener('click', async event => {
      const button = event.target.closest('button');
      if (!button || button.disabled) return;
      const d = button.dataset;
      if (d.recapYear) {
        if (Number(d.recapYear)!==ctx.year) App.navigate('recap',{year:Number(d.recapYear)});
      } else if ('recapRefresh' in d) render(root.parentElement,{year:ctx.year, force:true});
      else if ('recapToggle' in d) {
        button.disabled = true;
        const value = !enabled();
        try {
          await window.zvuk.settings.set({recapEnabled:value});
          App.settings.recapEnabled = value;
          root.querySelector('.yr-info').outerHTML = info(ctx.data,ctx.stats).replace('<details ', '<details open ');
          toast(value ? 'Сбор статистики включён' : 'Сбор статистики остановлен');
        } catch { toast('Не удалось сохранить настройку', {error:true}); }
        finally { button.disabled = false; }
      } else if ('recapFilm' in d) RecapFilm.open(ctx.film,()=>listen(ctx));
      else if ('recapMainPlay' in d) listen(ctx);
      else if ('recapPlay' in d) listen(ctx,Number(d.recapPlay));
      else if (d.recapArtist) App.navigate('artist',{id:d.recapArtist});
      else if (d.recapRelease) App.navigate('release',{id:d.recapRelease});
      else if ('recapCreate' in d) savePlaylist(root, ctx);
      else if (d.ytab && ctx.tab !== d.ytab) {
        ctx.tab = d.ytab;
        ctx.limit = 10;
        panel(root,ctx);
      } else if ('more' in d) {
        const firstNew = ctx.limit;
        ctx.limit += 10;
        panel(root, ctx, `.yr-row:nth-child(${firstNew + 1})`);
      } else if ('record' in d) {
        ctx.day=ctx.stats.topDay[0];
        ctx.key=ctx.day.slice(0,7);
        panel(root,ctx,'[data-record]');
        root.querySelector('.yr-focus').scrollIntoView({block:'center',behavior:reduced()?'instant':'smooth'});
      } else if (d.month || d.day) {
        if (d.month) ctx.key = d.month;
        ctx.day = d.day && d.day !== ctx.day ? d.day : null;
        panel(root,ctx, d.day ? `[data-day="${d.day}"]` : `[data-month="${d.month}"]`);
      } else if ('highlight' in d) {
        const group = ctx.timeline.days.get(ctx.day) || ctx.timeline.months.get(ctx.key);
        if (group) listen(ctx,0,[group.top.track]);
      }
    });
  }

  function countUp(root) {
    if (reduced() || document.body.classList.contains('perf-eco')) return;
    const nodes = [...root.querySelectorAll('[data-total]')].map(n => ({ n, total:Number(n.dataset.total), last:null }));
    const start = performance.now();
    function tick(now) {
      if (!root.isConnected) return;
      const t = document.hidden ? 1 : Math.min(1,Math.max(0,now-start)/820);
      const fraction = 1-(1-t)**4;
      for (const item of nodes) {
        const value = Math.round(item.total*fraction);
        if (value !== item.last) item.n.textContent = fmt(item.last = value);
      }
      if (t<1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  async function render(view, params = {}) {
    window.RecapAnnual?.dispose();
    const requested = Number(params.year);
    const year = Number.isInteger(requested) && requested >= 2026 && requested <= 9999 ? requested : Recap.latestYear || 2026;
    const request = view._recapRequest = Symbol();
    const root = document.createElement('section');
    root.className = 'yr';
    const ctx = { year, tab:'tracks', limit:10 };
    Recap.current = null;
    view.replaceChildren(root);
    bind(root,ctx);
    root.innerHTML = header(year,true) + '<div class="yr-empty loading" role="status">Собираем вашу музыку…</div>';
    try {
      const data = await window.zvuk.recap.build(year, params.force === true);
      if (!view.isConnected || view._recapRequest !== request || !root.isConnected) return;
      if (!data?.period || !Array.isArray(data.events)) throw Error('Нет данных за выбранный период. Попробуйте обновить итоги.');
      const stats = summarize(data);
      Recap.current = {data,stats};
      Object.assign(ctx,{data,stats});
      const warn = data.warning ? `<p role="status">${esc(String(data.warning))}</p>` : '';
      const {startMs,endMs,current} = data.period;
      const status = current ? 'Текущий сезон' : startMs > Date.now() ? 'Будущий сезон' : 'Завершённый выпуск';
      const partial = data.period.partial && stats.plays > 0;
      const range = `<div class="yr-range"><b>${partial ? 'Доступная история' : status}</b><span>${dateLong.format(partial ? stats.firstMs : startMs)} — ${dateLong.format(partial ? stats.lastMs : endMs-1)}</span></div>`;
      const extras = year===2026?'<section class="y26" aria-label="Музыкальные итоги Звука" hidden></section>':'';
      if (!stats.plays) {
        root.innerHTML = header(year)+range+extras+warn+`<div class="yr-empty">${icon('note')}<h2>Пока нет прослушиваний</h2>
          <p>${enabled() ? 'Когда в истории за этот период появится музыка, здесь появятся любимые треки и артисты.' : 'Сбор статистики выключен. Включите его в разделе ниже.'}</p>
          <button class="yr-btn" data-recap-refresh>${icon('refresh')}Обновить</button></div>`+info(data,stats);
        window.RecapAnnual?.mount(root,ctx);
        return;
      }
      ctx.timeline = moments(stats);
      ctx.key = stats.topDay[0].slice(0,7);
      ctx.film = RecapFilm.compose(data,stats,ctx.timeline);
      root.innerHTML = header(year)+range+poster(ctx)+extras+
        `<div class="y26-caption">По истории Nova · ${dateShort.format(stats.firstMs)} — ${dateShort.format(stats.lastMs)}${stats.exactEvents ? ' · В плеере '+exactTime(stats.exactMs) : ''}</div>`+metrics(stats)+warn+
        `<nav class="yr-tabs" aria-label="Разделы итогов">${Object.entries(tabs).map(([k,v])=>`<button data-ytab="${k}">${v}</button>`).join('')}</nav><section class="yr-panel"></section>`+info(data,stats);
      window.RecapAnnual?.mount(root,ctx);
      panel(root,ctx);
      countUp(root);
      if (data.period.ready || !data.period.current) markSeen(year);
    } catch (error) {
      if (!root.isConnected || view._recapRequest !== request) return;
      root.innerHTML = header(year)+`<div class="yr-empty" role="alert">${icon('refresh')}<h2>Не удалось собрать итоги</h2>
        <p>${esc(error.message || 'Проверьте подключение и попробуйте ещё раз.')}</p>
        <button class="yr-btn" data-recap-refresh>Попробовать снова</button></div>`+info();
    }
  }


  const Recap = {
    state: null,
    current: null,
    latestYear: 2026,
    _test: { collectDemo: false, summarize, moments, eventSnapshot: () => eventSnapshot() },
    init() {
      if (initialized) return;
      initialized = true;
      Player.on('track', (track) => {
        finish(false);
        begin(track);
      });
      Player.on('state', onState);
      Player.on('time', onTime);
      Player.on('ended', () => finish(true));
      Player.on('seek', () => {
        lastPos = Player.audio.currentTime;
        lastTick = Date.now();
        saveActive(true);
      });
      Player.audio.addEventListener('seeking', () => {
        seeking = true;
        lastPos = Player.audio.currentTime;
      });
      Player.audio.addEventListener('seeked', () => {
        seeking = false;
        lastPos = Player.audio.currentTime;
        lastTick = Date.now();
      });
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) saveActive(true);
      });
      window.addEventListener('beforeunload', () => saveActive(true));
      setInterval(() => saveActive(false), 8000);
      refreshState();
      setTimeout(syncRemote, 12000);
      setInterval(syncRemote, 6 * 60 * 60 * 1000);
      updateLauncher();
    },
    reset() {
      active=null; lastPos=null; lastTick=0; lastSave=0; seeking=false;
      Recap.current=null; Recap.state=null;
      window.RecapAnnual?.dispose();
    },
    refreshState,
    updateLauncher,
    render,
    format: { number, plural, art, disc, clock, label, trackArtist, genreName, dateLong, dateShort, date, plays, hour, reduced },
  };
  window.Recap = Recap;
  window.Views.recap = (view, params) => render(view, params);
})();
