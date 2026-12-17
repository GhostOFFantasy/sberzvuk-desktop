'use strict';
// У каждого трека своя копия файла. Правки сдвига обновляют только метаданные.
// В кэш YouTube ничего не записывается, после отвязки восстанавливается прежний выбор.
window.LocalClips = (() => {
  const RATE = 24000;
  let dbPromise;

  function database() {
    if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open('nova-local-clips', 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore('links');
        req.result.createObjectStore('files');
      };
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        req.result.onversionchange = () => { req.result.close(); dbPromise = null; };
        resolve(req.result);
      };
    }).catch(e => { dbPromise = null; throw e; });
    return dbPromise;
  }

  async function transaction(id, mode, fn) {
    const key = JSON.stringify([App.profile?.id ?? App.profile?.userId ?? '', String(id)]);
    const db = await database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['links', 'files'], mode);
      tx.onabort = () => reject(tx.error || new Error('Запись клипа прервана'));
      const result = fn(tx.objectStore('links'), tx.objectStore('files'), key);
      tx.oncomplete = () => resolve(result());
    });
  }

  function load(id) {
    return transaction(id, 'readonly', (links, files, key) => {
      const link = links.get(key);
      const blob = files.get(key);
      return () => link.result && blob.result ? { ...link.result, file: blob.result } : null;
    });
  }

  function save(id, entry, replace = false) {
    const { file, ...meta } = entry;
    return transaction(id, 'readwrite', (links, files, key) => {
      if (replace) files.put(file, key);
      links.put(meta, key);
      return () => entry;
    });
  }

  function remove(id) {
    return transaction(id, 'readwrite', (links, files, key) => {
      links.delete(key);
      files.delete(key);
      return () => true;
    });
  }

  function pick() {
    const el = document.createElement('input');
    el.type = 'file';
    el.accept = '.mp4,.webm,.m4v,video/mp4,video/webm';
    return new Promise(resolve => {
      el.onchange = () => resolve(el.files[0]);
      el.oncancel = () => resolve(null);
      el.click();
    });
  }

  async function inspect(file) {
    const player = document.createElement('video');
    const url = URL.createObjectURL(file);
    player.muted = true;
    player.preload = 'auto';
    let timer;
    try {
      await new Promise((resolve, reject) => {
        const fail = () => reject(new Error('Не удалось открыть видео. Выберите MP4 или WebM с поддерживаемым видеокодеком.'));
        timer = setTimeout(fail, 12000);
        player.onloadeddata = () => player.videoWidth && Number.isFinite(player.duration) ? resolve() : fail();
        player.onerror = fail;
        player.src = url;
      });
      const info = { id: 'local:' + crypto.randomUUID(), title: file.name, channel: 'С компьютера', dur: player.duration };
      return { local: true, file, pick: 0, cands: [info], offset: 0, auto: null };
    } finally {
      clearTimeout(timer);
      player.onloadeddata = player.onerror = null;
      player.removeAttribute('src');
      player.load();
      URL.revokeObjectURL(url);
    }
  }

  function detach(m) {
    if (!m.video) return;
    const v = m.video;
    m.video = null;
    v.onloadedmetadata = v.onerror = null;
    v.pause();
    URL.revokeObjectURL(v.src);
    v.removeAttribute('src');
    v.load();
    v.remove();
  }

  function attach(m, file, fail) {
    m.positioned = false;
    const video = m.video = document.createElement('video');
    video.className = 'clip-frame nova-local-video';
    video.playsInline = video.muted = video.defaultMuted = true;
    video.disablePictureInPicture = true;
    video.setAttribute('aria-hidden', 'true');
    video.onloadedmetadata = () => {
      m.ready = true;
      m.dur = video.duration;
      m.state = 2;
    };
    video.onerror = () => fail('Не удалось прочитать видео. Замените файл или отвяжите его.');
    video.src = URL.createObjectURL(file);
    m.box.appendChild(video);
  }

  function follow(m, exp, rate, playing, holdPaused) {
    const video = m.video;
    if (!m.ready || video.error) return;
    const visible = exp >= 0 && exp < video.duration;
    const run = visible && playing;
    const drift = video.currentTime - exp;
    if (!run && !video.paused) video.pause();
    // Не отправляем новый seek, пока декодер открывает предыдущий ключевой кадр.
    if (visible && !video.seeking && (!m.positioned || !run || video.readyState >= 3)) {
      if (Math.abs(drift) > (run && m.positioned ? 0.24 : 0.05)) video.currentTime = exp;
      m.positioned = true;
    }
    if (run) {
      const trim = Math.abs(drift) > 0.04 && Math.abs(drift) < 0.24 ? Math.max(-0.04, Math.min(0.04, -drift * 0.35)) : 0;
      const desired = Math.max(0.25, Math.min(4, rate + trim));
      if (Math.abs(video.playbackRate - desired) > 0.002) video.playbackRate = desired;
      if (video.paused && !m.starting && !m.blocked) {
        m.starting = true;
        video.play().catch(e => {
          if (m.video !== video || e.name === 'AbortError') return;
          m.blocked = true;
          Clip.failVideo(m, 'Не удалось воспроизвести файл. Проверьте формат или выберите другой клип.');
        }).finally(() => { if (m.video === video) m.starting = false; });
      }
    }
    m.time = video.currentTime;
    m.state = video.paused ? 2 : video.readyState >= 3 ? 1 : 3;
    m.everPlayed ||= m.state === 1;
    m.box.classList.toggle('clip-on', visible && video.readyState >= 2 && (run || holdPaused));
  }

  // Сводим стерео только там, где алгоритм читает отсчёты. Math.fround
  // сохраняет точность прежней записи среднего в Float32Array.
  function mono(left, right, i) {
    return right ? Math.fround((left[i] + right[i]) * .5) : left[i];
  }

  // Предпочитаем музыку с отчётливыми атаками, не просто самое громкое место.
  function informative(pcm, center, seconds, radius, right) {
    const len = Math.round(seconds * RATE);
    let best = -1, value = 0;
    const lo = Math.max(0, Math.round((center - seconds / 2 - radius) * RATE));
    const hi = Math.min(pcm.length - len, Math.round((center - seconds / 2 + radius) * RATE));
    for (let i = lo; i <= hi; i += RATE / 4) {
      let prev = 0, rise = 0, total = 0;
      for (let j = i; j < i + len; j += 960) {
        let power = 0;
        const stop = Math.min(i + len, j + 960);
        for (let k = j; k < stop; k += 12) {
          const x = mono(pcm, right, k);
          power += x * x;
        }
        const energy = Math.sqrt(power);
        if (j > i) rise += Math.max(0, energy - prev);
        prev = energy;
        total += energy;
      }
      const score = (rise + 0.02 * total) / Math.sqrt(0.1 + total);
      if (total > 0.01 && score > value) { value = score; best = i; }
    }
    return best;
  }

  function excerpt(pcm, right, first, len) {
    const data = new Array(len);
    for (let i = 0; i < len; i++) {
      const sample = mono(pcm, right, first + i);
      data[i] = Math.max(-32768, Math.min(32767, Math.round(sample * 32768)));
    }
    return data;
  }

  // Вставка или вырезка подтверждена несколькими фрагментами. Дополнительные
  // короткие окна сужают диапазон склейки. При тишине сохраняем интервал ошибки.
  async function refineBoundary(left, right, probe) {
    const end = right.start;
    const gap = end - (left.until ?? end);
    let lo = left.last, hi = right.first - gap;
    for (let i = 0; i < 8 && hi - lo > 0.45; i++) {
      const t = (lo + hi) / 2;
      const center = left.rate * t + left.offset;
      const shot = await probe(center, 0.8, 0);
      const c = shot?.cands[0];
      if (!c || c.score < 0.53 || c.score - (shot.cands[1]?.score || 0) < 0.065) {
        // Для музыкальной паузы ещё проверяем противоположную сторону вставки.
        const other = await probe(right.rate * (t + gap) + right.offset, 0.8, 0);
        const b = other?.cands[0];
        if (!b || b.score < 0.53 || b.score - (other.cands[1]?.score || 0) < 0.065 ||
            Math.abs((other.v - b.off) / b.rate - (t + gap - 0.4 / right.rate)) > 0.10) break;
        hi = t;
      } else if (Math.abs((shot.v - c.off) / c.rate - (t - 0.4 / left.rate)) < 0.10) lo = t;
      else hi = t;
    }
    if (gap > 0) left.until = (lo + hi) / 2;
    right.start = (lo + hi) / 2 + gap;
    right.uncertainty = (hi - lo) / 2;
  }

  async function analyse(id, entry, still, progress) {
    const file = entry.file;
    const check = () => { if (!still()) throw new Error('cancel'); };
    if (file.size > 256 * 1024 * 1024 || entry.cands[0].dur > 900) {
      throw new Error('Для автоматического сравнения нужен файл до 256 МБ и 15 минут. Ручной сдвиг доступен.');
    }
    const context = new OfflineAudioContext(1, 1, RATE);
    const bytes = await file.arrayBuffer();
    check();
    const audio = await context.decodeAudioData(bytes).catch(() => {
      throw new Error('Не удалось прочитать звуковую дорожку. Для клипа можно выставить сдвиг вручную.');
    });
    check();
    const pcm = audio.getChannelData(0);
    const right = audio.numberOfChannels > 1 ? audio.getChannelData(1) : null;
    const probe = async (center, seconds, radius) => {
      check();
      const first = informative(pcm, center, seconds, radius, right);
      if (first < 0) return null;
      const samples = excerpt(pcm, right, first, Math.round(seconds * RATE));
      attempts++;
      const result = await window.zvuk.sync.local(id, samples);
      check();
      const v = first / RATE;
      return { v, seconds, cands: result.cands.map(c => ({ off: v - c.pos * c.rate, score: c.score, rate: c.rate })) };
    };
    const shots = [];
    let attempts = 0;
    const fractions = audio.duration >= 50 ? [0.14, 0.86, 0.34, 0.66, 0.5, 0.04, 0.96] : [0.18, 0.82, 0.5];
    for (const f of fractions) {
      progress(shots.length + 1, fractions.length);
      const center = audio.duration * f;
      let s = await probe(center, 2, Math.min(4, audio.duration * 0.04));
      if (!s || !ClipSync.reliableShort(s)) s = await probe(center, 4, Math.min(5, audio.duration * 0.06));
      if (s && !shots.some(a => Math.abs(a.v - s.v) < 4)) shots.push(s);
    }
    const result = ClipSync.resolve(shots);
    const map = result?.sections ? result : null;
    if (!result) throw new Error('Уверенного совпадения нет. Проверьте версию клипа или выставьте сдвиг вручную.');
    for (let i = 1; i < (map?.sections.length || 0); i++) {
      progress(0, 0);
      await refineBoundary(map.sections[i - 1], map.sections[i], probe);
    }
    return { ...result, attempts };
  }

  return { pick, inspect, load, save, remove, attach, detach, follow, analyse };
})();
