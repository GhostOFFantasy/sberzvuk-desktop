'use strict';
/* Официальный клип трека с YouTube на фоне визуализатора: поиск, встроенный плеер без звука, синхронизация с треком */
(function () {
  const ORIGIN = 'https://www.youtube-nocookie.com';
  const mounts = new Set(); // { box, iframe, videoId, ready, state, time, timeAt, lastSeek, ro }
  const listeners = new Set();
  // Поиск и правки сохраняют целую запись. Для одной песни выполняем их
  // последовательно, не задерживая переход к другой песне.
  const pending = new Map();
  function enqueue(id, task) {
    const result = (pending.get(id) || Promise.resolve()).then(task);
    const cleanup = () => {
      if (pending.get(id) === tail) pending.delete(id);
    };
    const tail = result.then(cleanup, cleanup);
    pending.set(id, tail);
    return result;
  }
  // Качество клипа: высота кадра → код YouTube
  const QUALITY = { 480: 'large', 720: 'hd720', 1080: 'hd1080', 1440: 'hd1440', 2160: 'hd2160' };
  // Высота плеера для каждого качества (подобрано проверкой): для низких YouTube «округляет вверх»
  // (плеер 480 px уже даёт 720p), поэтому плеер чуть меньше; для высоких — ровно по качеству
  const FRAME = { 480: 420, 720: 600, 1080: 1080, 1440: 1440, 2160: 2160 };
  // Сколько YouTube держит поверх ролика свою кнопку паузы после запуска или перемотки (с запасом)
  const YT_CHROME_MS = 4800;
  // …если внутри плеера наш стиль их уже спрятал (см. YT_FRAME_JS в lib.rs) — клип показываем почти сразу
  const YT_CHROME_HIDDEN_MS = 100;
  // Небольшой запас на запуск: прежние полторы секунды заметно задерживали первый кадр.
  const START_LEAD = 0.35;
  // Короткая проба принимается только при явном пике и независимом подтверждении.
  const FAST_S = 2;
  const CAPTURE_S = 4;
  const QNAME = { tiny: '144p', small: '240p', medium: '360p', large: '480p', hd720: '720p', hd1080: '1080p', hd1440: '1440p', hd2160: '4K', highres: '8K' };
  const QLIST = [
    ['auto', 'Авто'],
    ['480', '480p'],
    ['720', '720p'],
    ['1080', '1080p'],
    ['1440', '1440p'],
    ['2160', '4K'],
  ];

  /**
   * YouTube сам выбирает качество по размеру плеера на экране, а команду «поставь качество» давно игнорирует.
   * Поэтому для выбранного качества делаем плеер ровно такого размера (в физических пикселях)
   * и масштабируем его до размера фона. «Авто» — плеер размером с фон.
   */
  function fit(m) {
    const f = m.iframe;
    if (!f) return;
    const q = Clip.quality;
    const bw = m.box.clientWidth;
    const bh = m.box.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    const fitKey = `${q}:${Math.round(bw)}x${Math.round(bh)}@${dpr}`;
    if (m.fitKey !== fitKey) {
      m.fitKey = fitKey;
      m.qualityRetries = 0;
      m.qualityMatched = false;
      clearTimeout(m.qualityTimer);
      m.qualityTimer = 0;
    }
    if (q === 'auto') {
      f.style.width = f.style.height = f.style.transform = '';
      applyQuality(m);
      return;
    }
    if (!bw || !bh) return;
    const h = (FRAME[q] || +q) / dpr;
    const w = (h * 16) / 9;
    const k = Math.max(bw / w, bh / h);
    f.style.width = w.toFixed(1) + 'px';
    f.style.height = h.toFixed(1) + 'px';
    f.style.transform = `translate(-50%, -50%) scale(${k.toFixed(4)})`;
    scheduleQuality(m);
  }

  function applyQuality(m, force = false) {
    const vq = QUALITY[Clip.quality];
    const wanted = vq || 'auto';
    m.qualityWanted = wanted;
    if (!m.ready || (!force && m.qSent === wanted)) return;
    const now = performance.now();
    m.qSent = wanted;
    m.qSentAt = now;
    m.qualityMatched = false;
    post(m, { event: 'zgQuality', quality: wanted });
    if (vq) {
      cmd(m, 'setPlaybackQualityRange', [vq, vq]);
      cmd(m, 'setPlaybackQuality', [vq]);
    } else {
      // После ручного 4K «Авто» должно снова разрешить YouTube выбирать весь диапазон.
      cmd(m, 'setPlaybackQualityRange', ['default', 'highres']);
      cmd(m, 'setPlaybackQuality', ['default']);
    }
    m.qualityRequests = (m.qualityRequests || 0) + 1;
  }

  // Не пересоздаём iframe и не зацикливаем загрузку: несколько коротких попыток после старта/ресайза.
  function scheduleQuality(m) {
    if (!m.ready || !QUALITY[Clip.quality] || m.qualityMatched || m.qualityTimer) return;
    const delays = [0, 350, 1000, 2400, 5000];
    const step = () => {
      m.qualityTimer = 0;
      if (!m.iframe || !m.ready || m.qualityMatched || !QUALITY[Clip.quality]) return;
      applyQuality(m, true);
      const n = (m.qualityRetries = (m.qualityRetries || 0) + 1);
      if (n < delays.length) m.qualityTimer = setTimeout(step, delays[n]);
    };
    m.qualityTimer = setTimeout(step, delays[0]);
  }

  const Clip = {
    trackId: null,
    entry: null, // кэш из главного процесса: { cands, pick, manual, offset }
    status: 'idle', // idle | loading | ok | none | nokey | error
    message: '',
    _seq: 0,

    get local() { return Boolean(this.entry?.local); },
    _failed: new Set(),
    variants: null,
    get videoId() {
      const e = this.entry;
      if (!e) return null;
      if (e.manual) return e.manual;
      return e.pick != null && e.cands && e.cands[e.pick] ? e.cands[e.pick].id : null;
    },
    get info() {
      const e = this.entry;
      if (!e) return null;
      if (e.manual && e.selected?.id === e.manual) return e.selected;
      if (e.manual) return e.cands?.find(c => c.id === e.manual) || { id: e.manual, title: 'Ваша ссылка', channel: 'YouTube' };
      return e.pick != null && e.cands ? e.cands[e.pick] : null;
    },
    /** Сдвиг клипа: при автосинхронизации — измеренный по звуку, иначе ручной. */
    get offset() {
      const a = this.autoInfo;
      if (this.auto && a) return ClipSync.sectionAt(a, Player.audio.currentTime).offset;
      return (this.entry && this.entry.offset) || 0;
    },
    get manualOffset() {
      return (this.entry && this.entry.offset) || 0;
    },

    // ---------- Автосинхронизация по звуку ----------
    get auto() {
      return Boolean(App.settings.viz && App.settings.viz.clipAuto);
    },
    /** Результат измерения для текущего ролика: { vid, offset, score, lat, at }. */
    get autoInfo() {
      const e = this.entry;
      const source=Player.stream?.syncKey;
      const a = source ? e?.auto?.versions?.[source] : e?.auto;
      // Неподтверждённые 3-секундные замеры пересчитываем; ручную фиксацию и старые удачные сохраняем.
      return a && a.vid === this.videoId && a.ver === ClipSync.VERSION && (a.locked || a.captureMs !== 3000) && typeof a.offset === 'number' && isFinite(a.offset) && (!a.rate || (a.rate >= 0.97 && a.rate <= 1.03)) ? a : null;
    },
    get rate() {
      const a = this.autoInfo;
      return this.auto && a ? ClipSync.sectionAt(a, Player.audio.currentTime)?.rate || 1 : 1;
    },
    position(time) {
      const model = this.auto && this.autoInfo;
      return model ? ClipSync.position(model, time) : time + this.manualOffset;
    },
    get visible() {
      for (const m of mounts) if (m.box.isConnected && m.box.classList.contains('clip-on')) return true;
      return false;
    },
    gap() {
      if (this.status !== 'ok' || this._cal || !this.videoId || !this._currentTrack(this.trackId)) return null;
      let dur = Number(this.info?.dur);
      for (const m of mounts) {
        if (m.videoId === this.videoId && m.dur > 0 && (m.video || !dur)) { dur = m.dur; break; }
      }
      const end = dur > 0 ? dur - (this.local ? 0 : .4) : Infinity;
      const model = (this.auto && this.autoInfo) || { offset: this.manualOffset };
      return ClipSync.videoGap(model, Player.audio.currentTime, end, Player.audio.duration || Player.current.duration || Infinity);
    },
    get hidden() { return Boolean(this._hidden); },
    set hidden(value) {
      this._hidden = value;
      if (!value || this._cal) {
        if (mounts.size) startSync();
        return;
      }
      for (const m of mounts) {
        if (m.video) m.video.pause();
        if (m.iframe && m.ready) cmd(m, 'pauseVideo');
      }
      stopSync();
    },
    get syncMode() {
      if (!this.auto) return 'manual';
      return this.autoInfo && this.autoInfo.locked ? 'locked' : 'auto';
    },
    /** Явное действие пользователя отменяет старый замер: его результат не должен перезаписать выбор. */
    cancelCalibration() {
      if (!this._cal) return false;
      this._calSeq++;
      this._cal = false;
      this.sync = { state: 'idle', message: '' };
      // Не ждём завершения замера, чтобы вернуть звук основному плееру.
      for (const m of mounts) {
        cmd(m, 'mute');
        noCaptions(m);
        setRate(m, this.rate);
      }
      AudioFX.duck(false);
      resetMounts();
      return true;
    },
    /** Авто — осторожное удержание; заблокировано — только ручная поправка; вручную — без аудиозахвата. */
    setSyncMode(mode) {
      this.cancelCalibration();
      return this._forTrack(() => this._setSyncMode(mode));
    },
    async _setSyncMode(mode) {
      if (mode === 'manual') {
        const off = this.offset;
        this.setAuto(false);
        await this._save({ offset: Math.round(off * 1000) / 1000 });
      } else if (mode === 'locked') {
        if (!this.auto) this.setAuto(true);
        const a = this.autoInfo;
        if (a) await this._save({ auto: { ...a, locked: true } });
      } else {
        if (!this.auto) this.setAuto(true);
        const a = this.autoInfo;
        if (a && a.locked) await this._save({ auto: { ...a, locked: false } });
        if (!this.autoInfo && Player.current) this.requestSync(Player.current.id);
      }
      resetMounts();
      this._emit();
    },
    sync: { state: 'idle', message: '' }, // idle | run | done | fail | wait
    _cal: false,
    _calKey: '',
    _calSeq: 0,
    pref(key) {
      if (key === 'clipKeepPaused') return App.settings.viz?.[key] === true;
      return App.settings.viz?.[key] !== false;
    },
    setPreference(key, on) {
      if (!['clipRestart', 'inkEnabled', 'clipKeepPaused'].includes(key)) return;
      if (!App.settings.viz) App.settings.viz = {};
      App.settings.viz[key] = Boolean(on);
      window.zvuk.settings.set({ viz: App.settings.viz });
      if (key === 'inkEnabled' && window.Ink) on ? Ink.start() : Ink.stop();
      this._emit();
    },
    _restartAfterSync() {
      if (this.pref('clipRestart')) {
        Player.seek(0);
        toast('Клип подстроен по нескольким фрагментам — трек играет сначала', { iconName: 'check', ms: 2600 });
        return 'restart';
      }
      const exp = this.position(Player.audio.currentTime);
      for (const m of mounts) if (m.ready && exp >= 0) jumpClip(m, exp, 'calibrated');
      toast('Клип подстроен по нескольким фрагментам — позиция трека сохранена', { iconName: 'check', ms: 2600 });
      return 'hold';
    },
    _latencyHint() {
      const c = window.AudioFX && AudioFX.ctx;
      if (!c) return null;
      return { baseMs: Math.round((Number(c.baseLatency) || 0) * 1000), outputMs: Math.round((Number(c.outputLatency) || 0) * 1000), measured: false };
    },
    /** Человек согласился подстроить клип этого трека (уведомление или переключатель): подстройка начнётся, когда клип пойдёт. */
    requestSync(trackId) {
      if (!this.auto) this.setAuto(true);
      prepareTrack(trackId); // пока грузится клип, трек для сравнения уже скачивается
      this._wantTrack = String(trackId);
      this._calKey = '';
      this._calTries = 0;
      this.sync = { state: 'idle', phase: 'requested', message: 'Начну синхронизацию, когда клип появится на экране' };
      this._emit();
    },
    setAuto(on) {
      if (!App.settings.viz) App.settings.viz = {};
      App.settings.viz.clipAuto = Boolean(on);
      window.zvuk.settings.set({ viz: App.settings.viz });
      this._calSeq++;
      this._cal = false;
      this._calKey = '';
      this._retryMeasure = null;
      this._wantTrack = null;
      this.sync = { state: 'idle', message: '' };
      AudioFX.duck(false);
      for (const m of mounts) {
        cmd(m, 'mute');
        noCaptions(m);
        setRate(m, on ? this.rate : 1);
        m.lastSeek = 0;
      }
      resetMounts();
      this._emit();
    },

    /** Начинаем с двух окон, при неоднозначности или монтаже проверяем дополнительные участки. */
    async calibrate(force = false) {
      if (this._cal || !this.auto || this.autoInfo?.locked) return;
      const set = (state, message = '', phase = state, detail = {}) => {
        this.sync = { state, message, phase, ...detail };
        this._emit();
      };
      const m = [...mounts].reverse().find((x) => (x.iframe || x.video) && x.ready && x.box.isConnected);
      const a = Player.audio;
      if (!m || m.state !== 1) {
        if (this.status === 'error') return set('fail', this.message);
        this._retryMeasure = force && this.videoId;
        this._wantTrack = this.trackId;
        this._calKey = '';
        return set('wait', a.paused ? 'Включите музыку для подстройки' : 'Подстройка начнётся после запуска клипа');
      }
      if (this.status !== 'ok' || !this.trackId || !this.videoId) return set('wait', 'Сначала дождитесь загрузки клипа');
      if (!force && this.autoInfo) return;
      if (a.paused) {
        this._retryMeasure = force && this.videoId;
        this._wantTrack = this.trackId;
        this._calKey = '';
        return set('wait', 'Включите музыку — подстройка начнётся сама');
      }
      this._retryMeasure = null;
      const tid = this.trackId;
      const vid = this.videoId;
      const key = tid + '|' + vid;
      const seq = ++this._calSeq;
      if (this._calKey !== key) this._calTries = 0;
      this._calKey = key;
      this._calTries = (this._calTries || 0) + 1;
      this._wantTrack = tid;
      this._cal = true;
      const began = performance.now();
      const still = () => seq === this._calSeq && this.trackId === tid && this.videoId === vid && this.auto && !a.paused && !this.hidden && (m.iframe || m.video) && mounts.has(m) && m.box.isConnected;
      const restore = () => {
        if (seq !== this._calSeq && this._cal) return;
        cmd(m, 'mute');
        noCaptions(m);
        setRate(m, this.rate);
        AudioFX.duck(false);
        resetMounts();
      };
      try {
        set('run', 'Готовим трек для сравнения…', 'prepare');
        setRate(m, 1);
        const prep = await prepareTrack(tid); // обычно уже готов благодаря requestSync()
        if (!still()) throw new Error('cancel');
        const T = (prep && prep.duration) || a.duration || 0;

        if (this.local) {
          const found = await LocalClips.analyse(tid, this.entry, still, (i, n) =>
            set('run', n ? `Сравниваем звук файла · ${i} из ${n}` : 'Уточняем переход между участками…', 'measure'));
          if (!still()) throw new Error('cancel');
          const auto = {
            ...found, ver: ClipSync.VERSION, vid, shots: found.n, locked: false,
            at: Date.now(), elapsedMs: Math.round(performance.now() - began),
          };
          const saved = await this._forTrack(() => still() && this._save({ auto }));
          if (!still()) throw new Error('cancel');
          if (!saved) throw new Error('Не удалось сохранить синхронизацию файла');
          this._lastCalibration = auto;
          resetMounts();
          set('done', '', 'done', { ...auto });
          this._restartAfterSync();
          return;
        }

        set('run', 'Слушаем трек и измеряем задержку…', 'latency');
        cmd(m, 'mute');
        const lat = await getLatency(tid, a);
        if (!still()) throw new Error('cancel');
        if (lat == null) throw new Error('Не удалось узнать трек в звуке приложения — попробуйте ещё раз');

        set('run', 'Слушаем клип — несколько секунд звук идёт из клипа', 'listen');
        AudioFX.duck(true);
        const vol = Math.max(8, Math.round(Player.volume * Player.volume * 100));
        cmd(m, 'unMute');
        cmd(m, 'setVolume', [vol]);
        for (let k = 0; k < 14 && (m.muted !== false || !(m.volume >= vol - 1)); k++) {
          if (k % 4 === 3) {
            cmd(m, 'unMute');
            cmd(m, 'setVolume', [vol]);
          }
          await sleep(70);
          if (!still()) throw new Error('cancel');
        }
        await sleep(120);
        if (!still()) throw new Error('cancel');
        if (m.muted === true) throw new Error('YouTube не даёт включить звук клипа — нажмите на клип один раз и повторите');
        if (m.state !== 1) throw new Error('Клип остановился или загружается — включите его и повторите вручную');

        const D = m.dur || this.info?.dur || 0;
        const survey = new ClipSync.Survey(T, D, this.position(a.currentTime), this._testPlan);
        const shots = survey.shots;
        let captured = 0;
        let attempts = 0;
        let silent = 0;
        let noTime = 0;
        let unstable = 0;
        for (let probe = survey.next(); probe; probe = survey.next()) {
          const { target, seconds, index, limit, refine } = probe;
          const k = index - 1;
          let from = (m.seekWall || 0) + 400;
          const title = refine ? 'Уточняем границу вставки' : seconds === CAPTURE_S ? 'Проверяем похожие фрагменты' : 'Сравниваем музыку';
          set('run', `${title} · замер ${index}`, 'measure', { shot: index, total: limit });
          if (target != null) {
            const t = await seekClip(m, target, still);
            if (!still()) throw new Error('cancel');
            if (t == null) continue;
            from = t;
          }
          captured += seconds;
          attempts++;
          const clock = sampleClock(() => [a.currentTime, !a.paused && a.readyState >= 3, m.state]);
          let r;
          try {
            r = await window.zvuk.sync.measure(tid, seconds, 0, 1e6);
          } catch (e) {
            clock.stop();
            if (!still()) throw new Error('cancel');
            if (e && e.code === 'SILENT') silent++;
            console.warn(`SELFTEST clipsync shot ${k}: ${(e && e.message) || e}`);
            continue;
          }
          const samples = clock.stop();
          if (!still()) throw new Error('cancel');
          const end = r.endMs || r.startMs + seconds * 1000;
          const observed = samples.filter((p) => p[0] >= r.startMs && p[0] <= end);
          const good = observed.filter((p) => p[1][1] && p[1][2] === 1);
          const track = fitInfo(good.map((p) => [p[0], p[1][0]]), r.startMs);
          const pts = (m.hist || []).filter((p) => p[0] > Math.max(r.startMs - 1200, from) && p[0] < end);
          const clip = ClipSync.measurementClock(pts, r.startMs, end);
          if (!track || !clip || good.length < observed.length * 0.9 || track.error > 0.08 || clip.error > 0.1 || m.seekWall > r.startMs + 200) {
            unstable++;
            if (!pts.length) noTime++;
            console.warn(`SELFTEST clipsync shot ${k}: нестабильный участок clock=${good.length}/${observed.length} clipPts=${pts.length}`);
            continue;
          }
          const v = clip.value;
          if (v == null) {
            noTime++;
            continue;
          }
          const cands = (r.cands && r.cands.length ? r.cands : [{ pos: r.pos, score: r.score, rate: r.rate }]).map((c) => {
            const rate = c.rate >= 0.97 && c.rate <= 1.03 ? c.rate : 1;
            return { off: v - (c.pos + lat) * rate, rate, score: c.score };
          });
          const shot = { v, seconds, score: r.score, second: r.second, cands };
          survey.add(shot);
          if (window.__ZG_ARGS__?.screenshot) {
            console.warn(`SELFTEST clipsync shot ${k}: v=${v.toFixed(2)} pts=${pts.length} seconds=${seconds} score=${r.score.toFixed(2)}`);
          }
        }
        const found = survey.result;
        restore();
        if (!still()) throw new Error('cancel');
        if (!found) {
          if (!shots.length && noTime) throw new Error('YouTube не сообщил время клипа — попробуйте ещё раз');
          if (!shots.length && silent) throw new Error('Звук клипа не слышен — проверьте, что YouTube не заглушён');
          if (!shots.length && unstable) throw new Error('Клип или трек останавливался во время замера — повторите вручную на спокойном участке');
          if (survey.reordered) throw new Error('Фрагменты песни в ролике идут в другом порядке. Автосинхронизация остановлена, прежняя настройка сохранена.');
          if (shots.filter(ClipSync.reliableShort).length >= 2) {
            throw new Error('В клипе найдено несколько разных сдвигов. Не удалось подтвердить переходы. Попробуйте другую версию или настройте сдвиг вручную.');
          }
          throw new Error('Совпадение неоднозначно. Проверьте версию клипа или настройте сдвиг вручную.');
        }
        const offset = Math.round(found.offset * 1000) / 1000;
        const rate = Math.round(found.rate * 10000) / 10000;
        if (!isFinite(offset) || Math.abs(offset) > 900 || !(rate >= 0.97 && rate <= 1.03)) throw new Error('Сдвиг не прошёл проверку — автоматическая настройка отменена');
        const elapsedMs = Math.round(performance.now() - began);
        const auto = {
          ver: ClipSync.VERSION, vid, offset, rate, score: Math.round(found.score * 100) / 100,
          confidence: Math.round(found.confidence * 100) / 100, lat: Math.round(lat * 1000), at: Date.now(),
          by: found.by, shots: found.n, attempts, elapsedMs, captureMs: captured * 1000, locked: false,
          sections: found.sections,
        };
        set('run', 'Применяю измеренный сдвиг…', 'apply', { offset, confidence: auto.confidence, shots: found.n, elapsedMs });
        const saved = await this._forTrack(() => still() && this._save({ auto }));
        if (!still()) throw new Error('cancel');
        if (!saved) throw new Error('Не удалось сохранить сдвиг клипа');
        this._lastCalibration = { ...auto, unstable, silent };
        resetMounts();
        console.warn(`SELFTEST clipsync: offset=${offset} rate=${rate} lat=${(lat * 1000).toFixed(0)}ms by=${found.by} confidence=${found.confidence.toFixed(2)} shots=${shots.length} took=${(elapsedMs / 1000).toFixed(1)}s`);
        set('done', '', 'done', { offset, confidence: auto.confidence, shots: found.n, elapsedMs });
        if (still()) this._restartAfterSync();
      } catch (e) {
        if (seq !== this._calSeq) return;
        restore();
        const msg = (e && e.message) || String(e);
        if (msg === 'cancel') set('idle');
        else {
          console.warn(`SELFTEST clipsync fail: ${msg}`);
          // После неудачного замера возвращаем клип к действующей привязке.
          if (still() && m.iframe && m.ready && m.seekKind === 'calibration') {
            const target = this.position(a.currentTime);
            if (target >= 0) jumpClip(m, target, 'restore');
          }
          set('fail', msg); // никаких автоматических повторов после первой реальной неудачи
        }
      } finally {
        if (seq === this._calSeq) {
          this._cal = false;
          this._calEnd = performance.now();
        }
      }
    },
    QLIST,
    /** Выбранное качество: 'auto' или высота кадра ('720', '1080', …). */
    get quality() {
      const q = App.settings.viz && App.settings.viz.clipQ;
      return q && (q === 'auto' || QUALITY[q]) ? String(q) : 'auto';
    },
    /** Качество, которое YouTube сейчас реально показывает (например «1080p»). */
    actualQuality: '',
    setQuality(q) {
      if (!App.settings.viz) App.settings.viz = {};
      App.settings.viz.clipQ = q;
      window.zvuk.settings.set({ viz: App.settings.viz });
      this.actualQuality = '';
      // Сохраняем текущий кадр: переключение качества не пересоздаёт плеер.
      for (const m of mounts) {
        clearTimeout(m.qualityTimer);
        m.qualityTimer = 0;
        m.qualityMatched = false;
        m.qualityRetries = 0;
        m.qSent = null;
        fit(m);
        applyQuality(m, true);
        scheduleQuality(m);
      }
      this._emit();
    },
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    _emit() {
      for (const fn of listeners) fn(this);
      document.dispatchEvent(new CustomEvent('zg:clip', { detail: this }));
    },
    _debugMounts() {
      return [...mounts].map((m) => ({ ready: m.ready, state: m.state, time: m.time, on: m.box.classList.contains('clip-on'), connected: m.box.isConnected, videoId: m.videoId }));
    },

    /** Найти клип для текущего трека (только когда клип реально показывается). */
    async chooseFile(file) {
      const id = this.trackId;
      if (!this._currentTrack(id)) return toast('Сначала выберите трек');
      const selected = file || await LocalClips.pick();
      if (!selected || !this._currentTrack(id)) return;
      try {
        const entry = await LocalClips.inspect(selected);
        if (!this._currentTrack(id)) return;
        this.cancelCalibration();
        return await this._forTrack(async () => {
          await LocalClips.save(id, entry, true);
          if (!this._currentTrack(id)) return;
          this._setSource(entry);
          if (this.auto) this.requestSync(id);
        });
      } catch (e) {
        toast(e.name === 'QuotaExceededError' ? 'Недостаточно места для сохранения клипа' : e.message || 'Не удалось прикрепить файл', { error: true });
      }
    },
    unlinkFile() {
      this.cancelCalibration();
      return this._forTrack(async () => {
        const id = this.trackId;
        if (!this.local) return;
        try { await LocalClips.remove(id); }
        catch { return toast('Не удалось отвязать файл', { error: true }); }
        if (!this._currentTrack(id)) return;
        this._setSource(null);
        return this._find(Player.current, false);
      });
    },
    _setSource(entry) {
      this.cancelCalibration();
      this.entry = entry;
      this.variants = null;
      this._failed.clear();
      this._search = null;
      this._retryMeasure = null;
      this._wantTrack = null;
      this.sync = { state: 'idle', message: '' };
      this.status = entry ? 'ok' : 'loading';
      this.message = '';
      this._applyVideo();
      this._emit();
    },
    async searchVersions(query) {
      const id = this.trackId;
      const seq = this._seq;
      if (!query.trim() || !this._currentTrack(id) || this.local) return;
      const request = this._search = Symbol();
      this.variants = { query, loading: true };
      this._emit();
      const r = await window.zvuk.yt.find({ ...trackInfo(Player.current), query: query.trim() }, true);
      if (this._search !== request || seq !== this._seq || !this._currentTrack(id) || this.local) return;
      this.variants = { query, rows: r?.data?.cands || [], message: r?.error?.message || (r?.data?.error === 'NO_KEY' ? 'Подключите YouTube для поиска' : '') };
      this._emit();
    },
    chooseVersion(videoId) {
      const info = (this.variants?.rows || this.entry?.cands || []).find(c => c.id === videoId);
      if (!info || this.local) return;
      this.cancelCalibration();
      return this._forTrack(async () => {
        const changed = this.videoId !== videoId;
        if (!await this._save({ manual: videoId, selected: info })) return;
        if (changed) this._wantTrack = null;
        this.variants = null;
        this._search = null;
        this._failed.clear();
        this.retryVideo();
      });
    },
    async resolve(force = false) {
      const t = Player.current;
      if (!t) return;
      clearTimeout(this._retryTimer);
      if (this.local && this._currentTrack(t.id) && force) return;
      if (force || this.trackId !== String(t.id)) {
        this._failed.clear();
        this._search = this.variants = null;
      }
      if (force || this.trackId !== String(t.id)) this.cancelCalibration();
      if (this.trackId !== String(t.id)) {
        this._seq++;
        this._retries = 0;
        this.trackId = String(t.id);
        this.entry = null;
        this._applyVideo(); // клип прошлого трека сразу убираем
      }
      return this._forTrack(() => this._find(t, force));
    },
    async _find(t, force) {
      const seq = this._seq;
      this.status = 'loading';
      this.message = '';
      this._emit();
      if (window.LocalClips && !window.ZG_MOBILE) {
        const entry = await LocalClips.load(t.id).catch(() => null);
        if (seq !== this._seq || !this._currentTrack(t.id)) return;
        if (entry) {
          if (this.videoId !== entry.cands[0].id || !this.local) this._setSource(entry);
          else { this.status = 'ok'; this._emit(); }
          return;
        }
      }
      const r = await window.zvuk.yt.find(trackInfo(t), force);
      if (seq !== this._seq || !this._currentTrack(t.id)) return;
      clearTimeout(this._retryTimer);
      if (!r || !r.ok) {
        // ошибки может не быть вовсе: тогда показываем общее сообщение и не падаем
        const err = (r && r.error) || {};
        this.status = 'error';
        this.message = err.message || 'Не удалось найти клип';
        // сеть ещё не поднялась (например, сразу после включения компьютера) — пробуем снова с растущей паузой
        const code = err.code;
        if (!['QUOTA', 'BAD_KEY', 'API_DISABLED'].includes(code) && mounts.size && (this._retries || 0) < 3) {
          const tid = this.trackId;
          this._retries = (this._retries || 0) + 1;
          const wait = Math.min(30000, 2500 * 2 ** Math.min(this._retries - 1, 4));
          this._retryTimer = setTimeout(() => this.trackId === tid && mounts.size && this.resolve(), wait);
        }
      } else {
        this._retries = 0;
        this.entry = r.data;
        if (this.videoId) this.status = 'ok';
        else if (r.data?.error === 'NO_KEY') this.status = 'nokey';
        else this.status = 'none';
      }
      this._emit();
      this._applyVideo();
    },

    _currentTrack(id) {
      return id != null && this.trackId === String(id) && String(Player.current?.id) === this.trackId;
    },
    _forTrack(task) {
      const id = this.trackId;
      const seq = this._seq;
      return enqueue(id, () => seq === this._seq && this._currentTrack(id) ? task() : false);
    },
    _update(patch) {
      return this._forTrack(() => this._save(patch));
    },
    async _save(patch) {
      const id = this.trackId;
      const seq = this._seq;
      if (!this._currentTrack(id)) return false;
      const old = this.videoId;
      if(patch.auto) {
        const source=Player.stream?.syncKey;
        const previous=this.entry?.auto||{};
        const versions={...previous.versions};
        if(source){
          versions[source]=patch.auto;
          const keys=Object.keys(versions);
          for(const k of keys.slice(0,Math.max(0,keys.length-8)))delete versions[k];
        }
        patch={...patch,auto:{...(source?previous:patch.auto),versions}};
      }
      const r = this.local
        ? await LocalClips.save(id, { ...this.entry, ...patch }).then(data => ({ ok: true, data }), () => ({ ok: false }))
        : await window.zvuk.yt.update(id, patch);
      // Пока сохранялась настройка, мог начаться поиск клипа для другой песни.
      if (seq !== this._seq || !this._currentTrack(id)) return false;
      if (!r?.ok || !r.data) {
        toast('Не удалось сохранить настройки клипа', { error: true });
        return false;
      }
      this.entry = r.data;
      if (old !== this.videoId) {
        this.sync = { state: 'idle', message: '' };
        this._wantTrack = null;
      }
      this.status = this.videoId ? 'ok' : this.status === 'ok' ? 'none' : this.status;
      this._emit();
      return true;
    },
    /** Следующий найденный вариант (если подобрался не тот ролик). */
    next() {
      if (this.local) return;
      this.cancelCalibration();
      this._failed.clear();
      return this._forTrack(() => this._next());
    },
    async _next() {
      const e = this.entry;
      if (!e || !e.cands || !e.cands.length) return toast('Других вариантов нет — вставьте ссылку на клип');
      const pick = e.manual ? 0 : ((e.pick == null ? -1 : e.pick) + 1) % e.cands.length;
      if (!await this._save({ pick, manual: null })) return;
      this._applyVideo();
    },
    async setLink(text, trackId = this.trackId) {
      if (this.local) return toast('Сначала отвяжите локальный клип');
      const changed = () => toast('Трек сменился. Ссылка не сохранена.');
      if (!this._currentTrack(trackId)) return changed();
      return this._forTrack(() => this._setLink(text, trackId, changed));
    },
    async _setLink(text, trackId, changed) {
      const seq = this._seq;
      const id = await window.zvuk.yt.parse(text);
      if (seq !== this._seq) return changed();
      if (!this._currentTrack(trackId)) return changed();
      if (!id) return toast('Не похоже на ссылку YouTube', { error: true });
      this.cancelCalibration();
      if (await this._save({ manual: id })) {
        this._failed.clear();
        this.retryVideo();
      }
    },
    shift(delta) {
      this.cancelCalibration();
      return this._forTrack(() => this._shift(delta));
    },
    async _shift(delta) {
      const off = Math.round((this.offset + delta) * 1000) / 1000;
      const a = this.autoInfo;
      if (this.auto && a) {
        // Ручная поправка всегда важнее автоматики и сохраняется как явная блокировка.
        const move = x => Math.round((x + delta) * 1000) / 1000;
        const sections = a.sections?.map(s => ({ ...s, offset: move(s.offset) }));
        if (!await this._save({ auto: { ...a, offset: move(a.offset), sections, locked: true, manualAt: Date.now() } })) return;
      } else {
        if (this.auto) this.setAuto(false);
        if (!await this._save({ offset: off })) return;
      }
      resetMounts();
      for (const m of mounts) m.lastSeek = 0;
    },

    retryVideo() {
      if (!this.videoId) return;
      this.status = 'ok';
      this.message = '';
      for (const m of mounts) if (m.blocked) { m.videoId = null; m.reloads = 0; }
      this._applyVideo();
      this._emit();
    },
    failVideo(m, message, permanent = false) {
      if (!mounts.has(m) || m.videoId !== this.videoId) return;
      this.cancelCalibration();
      if (this.sync.state === 'wait' || this.sync.phase === 'requested') this.sync = { state: 'fail', message };
      m.blocked = true;
      m.box.classList.remove('clip-on');
      this.status = 'error';
      this.message = message;
      this._emit();
      const failed = m.videoId;
      if (!permanent || this.local || this.entry?.manual || this.autoInfo?.locked || this._failed.has(failed)) return;
      this._failed.add(failed);
      if (this._failed.size > 2) return;
      const pick = this.entry.cands.findIndex(c => c.ok && c.score >= 6 && !this._failed.has(c.id));
      if (pick < 0) return;
      this._forTrack(async () => {
        if (this.videoId !== failed || this.status !== 'error' || this.entry.manual || this.autoInfo?.locked) return;
        if (await this._save({ pick })) {
          this.message = '';
          this._applyVideo();
          toast('Этот ролик недоступен. Открыт другой вариант клипа.');
        }
      });
    },

    // ---------- Встроенный плеер ----------
    attach(box) {
      const m = { box, iframe: null, videoId: null, ready: false, state: -1, time: null, timeAt: 0, lastSeek: 0, ro: null, rateWant: 1, driftFilter: new ClipSync.DriftFilter(), history: [], corrections: 0 };
      mounts.add(m);
      box.classList.add('clip-box');
      // размер фона меняется (окно, полноэкранный режим) — плеер подстраивается под выбранное качество
      m.ro = new ResizeObserver(() => fit(m));
      m.ro.observe(box);
      if (Player.current && this.trackId !== String(Player.current.id)) this.resolve();
      else this._applyVideo();
      startSync();
      return {
        detach: () => {
          mounts.delete(m);
          if (!mounts.size) stopSync();
          m.ro.disconnect();
          clearTimeout(m.qualityTimer);
          clearTimeout(m.corrTimer);
          clearTimeout(m.rateTimer);
          m.qualityTimer = 0;
          if (m.iframe) m.iframe.remove();
          if (m.video) LocalClips.detach(m);
          box.classList.remove('clip-box', 'clip-on');
        },
      };
    },

    trackChanged() {
      this.sync = { state: 'idle', message: '' };
      if (mounts.size && Player.current) this.resolve();
      else {
        this._seq++;
        this.trackId = null;
      }
    },

    _applyVideo() {
      const id = this.videoId;
      for (const m of mounts) {
        if (m.videoId === id) continue;
        this.cancelCalibration();
        if (m.reloadFor !== id) {
          m.reloadFor = id;
          m.reloads = 0;
        }
        m.videoId = id;
        m.boundary = null;
        m.seekLead = m.appliedLead = 0;
        m.seekLearning = false;
        m.dur = 0;
        m.ready = false;
        m.state = -1;
        m.time = null;
        m.hist = [];
        m.everPlayed = false;
        m.chromeOff = false;
        clearTimeout(m.qualityTimer);
        m.qualityTimer = 0;
        m.qSent = null;
        m.quality = '';
        m.qualityMatched = false;
        m.qualityRetries = 0;
        m.qualityRequests = 0;
        m.fitKey = '';
        m.seekTarget = null;
        m.seekSentAt = 0;
        m.seekAckAt = 0;
        m.seekLatencyMs = null;
        m.lastSeek = 0;
        m.rateWant = 1;
        m.rate = 1;
        m.fineRate = false;
        m.rateBlocked = false;
        m.created = performance.now();
        resetMount(m);
        m.box.classList.remove('clip-on');
        if (m.iframe) m.iframe.remove();
        m.iframe = null;
        if (m.video) LocalClips.detach(m);
        m.starting = m.blocked = false;
        if (!id) continue;
        if (this.local) {
          LocalClips.attach(m, this.entry.file, message => this.failVideo(m, message));
          continue;
        }
        // Единая модель времени: clip = track × rate + offset.
        const start = Math.max(0, Math.round(Player.audio.currentTime * this.rate + this.offset + (Player.audio.paused ? 0 : START_LEAD * this.rate)));
        const vq = QUALITY[this.quality];
        this.actualQuality = '';
        const f = document.createElement('iframe');
        f.className = 'clip-frame';
        f.allow = 'autoplay; encrypted-media';
        f.setAttribute('tabindex', '-1');
        // без autoplay: играть клип начнёт синхронизация, когда громкость уже 0 (без «вспышки» звука)
        f.src = `${ORIGIN}/embed/${id}?autoplay=0&controls=0&disablekb=1&fs=0&iv_load_policy=3&modestbranding=1&playsinline=1&rel=0&cc_load_policy=0&enablejsapi=1&start=${start}${vq ? '&vq=' + vq : ''}#zgq=${vq || 'auto'}`;
        f.addEventListener('load', () => {
          // подписка на события плеера (время, состояние)
          post(m, { event: 'listening', id: 1, channel: 'widget' });
          setTimeout(() => post(m, { event: 'listening', id: 1, channel: 'widget' }), 1200);
        });
        m.box.appendChild(f);
        m.iframe = f;
        fit(m);
      }
    },
  };

  /** Перемотка клипа. После неё YouTube на несколько секунд показывает свою кнопку паузы — клип прячем, пока она не уйдёт. */
  function seekVideo(m, t) {
    cmd(m, 'seekTo', [t, true]);
    m.playSince = performance.now();
    m.box.classList.remove('clip-on');
  }

  /** Обязательная перемотка именно по действию пользователя, не отложенная коррекция дрейфа. */
  function jumpClip(m, t, kind = 'track') {
    let target = Math.max(0, Number(t) || 0);
    const now = performance.now();
    const wall = wallNow();
    resetMount(m);
    if (m.video) {
      if (m.ready && target < m.video.duration) m.video.currentTime = target;
      return;
    }
    const model = Clip.auto && Clip.autoInfo;
    if (kind !== 'calibration') m.boundary = model ? ClipSync.sectionAt(model, Player.audio.currentTime)?.start ?? 0 : 0;
    m.seekLearning = !!model && !model.locked && !Player.audio.paused && !Clip._cal &&
      ['track', 'section', 'track-fallback'].includes(kind);
    m.appliedLead = (m.seekLearning || kind === 'settle') ? m.seekLead || 0 : 0;
    target += m.appliedLead;
    seekVideo(m, target);
    m.lastSeek = now;
    m.seekWall = wall;
    m.seekSentAt = now;
    m.seekTarget = target;
    m.seekAckAt = 0;
    m.seekLatencyMs = null;
    m.seekKind = kind;
    m.trackAt = wall;
    m.trackTime = Player.audio.currentTime;
    m.transport = !Player.audio.paused && Player.audio.readyState >= 3;
  }

  function syncTrackSeek(time) {
    if (Clip._cal || !isFinite(time)) return;
    const exp = Clip.position(time);
    if (exp < 0) return;
    for (const m of mounts) {
      if (m.ready && m.videoId === Clip.videoId && (m.state === 1 || m.state === 2)) jumpClip(m, exp, 'track');
    }
  }
  // clip.js загружается раньше player.js: подписка выполняется только после загрузки всех модулей.
  Clip.bindPlayer = () => {
    if (Clip._playerBound) return;
    Clip._playerBound = true;
    Player.on('seek', ({ time }) => syncTrackSeek(time));
  };
  Clip._seekForTest = (m, time) => jumpClip(m, time, 'test');
  Clip._qualityForTest = (m) => {
    applyQuality(m, true);
    return { wanted: m.qualityWanted, requests: m.qualityRequests };
  };

  function post(m, msg) {
    try {
      m.iframe && m.iframe.contentWindow && m.iframe.contentWindow.postMessage(JSON.stringify(msg), ORIGIN);
    } catch {}
  }
  const cmd = (m, func, args = []) => post(m, { event: 'command', func, args, id: 1, channel: 'widget' });

  /** Без звука YouTube сам включает субтитры — выключаем их (после смены громкости он включает снова). */
  function noCaptions(m) {
    cmd(m, 'unloadModule', ['captions']);
    cmd(m, 'unloadModule', ['cc']);
    cmd(m, 'setOption', ['captions', 'track', {}]);
  }

  // ---------- Помощники автосинхронизации ----------
  /** Общие часы с Rust-частью: миллисекунды от эпохи (с долями). */
  const wallNow = () => performance.timeOrigin + performance.now();
  /** Записывает состояние часов каждые 20 мс; stop() возвращает неизменяемый снимок замера. */
  function sampleClock(fn) {
    const points = [];
    let stopped = false;
    const sample = () => !stopped && points.push([wallNow(), fn()]);
    const t = setInterval(sample, 20);
    sample();
    return {
      points,
      stop: () => {
        if (stopped) return points.slice();
        clearInterval(t);
        sample(); // последняя точка фиксирует реальный конец записи
        stopped = true;
        return points.slice();
      },
    };
  }
  /** Общая регрессия времени: сохраняет значение, скорость и ошибку для проверки качества. */
  function fitInfo(points, tMs, rate = 1) {
    return ClipSync.fitAt(points, tMs, rate);
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /** Задержка звукового тракта с прошлого удачного замера: { v, dev, at } (у каждого устройства вывода своя). */
  function lastLatInfo() {
    const l = App.settings.clipLat;
    if (typeof l === 'number' && isFinite(l)) return { v: l, dev: '', at: 0 };
    return l && typeof l === 'object' && isFinite(l.v) ? l : null;
  }
  function lastLat(dev) {
    const l = lastLatInfo();
    if (!dev || !l) return null;
    const entry = [l, ...(Array.isArray(l.devices) ? l.devices : [])].find(x => x?.dev === dev);
    return entry && Date.now() - entry.at < 3 * 86400e3 && entry.v > -0.2 && entry.v < 1.5 ? entry.v : null;
  }

  /** Трек для сравнения: скачать и разобрать один раз (повторный вызов ждёт тот же результат). */
  let prepared = { id: null, p: null };
  function prepareTrack(tid) {
    tid = String(tid);
    const key = window.Originals?.syncKey(tid) || tid;
    if (prepared.id !== key) {
      const p = window.zvuk.sync.prepare(tid);
      prepared = { id: key, p };
      p.catch(() => prepared.p === p && (prepared = { id: null, p: null }));
    }
    return prepared.p;
  }

  /**
   * Задержка тракта. Если она уже измерена на этом же устройстве вывода за последние три дня — берём её
   * и сразу переходим к звуку клипа (подстройка на ~5 секунд быстрее); иначе измеряем.
   */
  async function getLatency(tid, a) {
    const dev = await window.zvuk.sync.device().catch(() => '');
    const cached = lastLat(dev);
    if (cached != null) return cached;
    const quick = await measureLatency(tid, a, dev, FAST_S);
    if (quick != null || a.paused || !Clip._cal || String(tid) !== Clip.trackId) return quick;
    return measureLatency(tid, a, dev, CAPTURE_S);
  }

  /**
   * Задержка звукового тракта: какое место трека звучит в динамиках в момент записи.
   * Ищем только рядом с текущей позицией; если рисунок повторяется (вступление из одного такта),
   * выбираем задержку, ближайшую к прошлой. Не узнали трек — берём прошлую задержку.
   */
  async function measureLatency(tid, a, dev, seconds) {
    const tl = sampleClock(() => [a.currentTime, !a.paused && a.readyState >= 3]);
    const t0 = a.currentTime;
    let r;
    try {
      r = await window.zvuk.sync.measure(tid, seconds, Math.max(0, t0 - 2.5), t0 + 1.5);
    } catch (e) {
      tl.stop();
      console.warn(`SELFTEST clipsync latency: ${(e && e.message) || e} → прошлая ${lastLat(dev)}`);
      return lastLat(dev);
    }
    const points = tl.stop();
    const end = r.endMs || r.startMs + seconds * 1000;
    const observed = points.filter((p) => p[0] >= r.startMs && p[0] <= end);
    const good = observed.filter((p) => p[1][1]);
    const clock = fitInfo(good.map((p) => [p[0], p[1][0]]), r.startMs);
    if (!clock || good.length < 8 || good.length < observed.length * 0.9 || clock.error > 0.08) {
      console.warn(`SELFTEST clipsync latency: нестабильные часы ${good.length}/${observed.length} — сохраняю прошлую задержку`);
      return lastLat(dev);
    }
    const base = clock.value;
    const cands = (r.cands && r.cands.length ? r.cands : [{ pos: r.pos, score: r.score }])
      .filter((c) => c.score >= 0.4)
      .map((c) => ({ lat: base - c.pos, score: c.score }))
      .filter((c) => c.lat > -0.2 && c.lat < 1.5);
    const prev = lastLat(dev);
    console.warn(`SELFTEST clipsync latency: ` + cands.map((c) => `${(c.lat * 1000).toFixed(0)}ms:${c.score.toFixed(2)}`).join(' ') + ` prev=${prev}`);
    if (!cands.length) return prev;
    if (seconds === FAST_S && (cands[0].score < 0.72 || cands[0].score - (cands[1]?.score || 0) < 0.12)) return null;
    let best = cands[0];
    if (cands.length > 1 && cands[0].score - cands[1].score < 0.08) {
      const want = prev != null ? prev : 0.1;
      best = cands.slice().sort((x, y) => Math.abs(x.lat - want) - Math.abs(y.lat - want))[0];
    }
    const old = lastLatInfo();
    const devices = [old, ...(Array.isArray(old?.devices) ? old.devices : [])]
      .filter(x => x?.dev && x.dev !== dev).slice(0, 4).map(({ v, dev, at }) => ({ v, dev, at }));
    App.settings.clipLat = { v: Math.round(best.lat * 1000) / 1000, dev, at: Date.now(), devices };
    window.zvuk.settings.set({ clipLat: App.settings.clipLat });
    return best.lat;
  }

  /** Быстрое подтверждение новой позиции; длительный запасной таймаут не блокирует обычный случай. */
  async function seekClip(m, at, still) {
    jumpClip(m, at, 'calibration');
    for (let i = 0; i < 70; i++) {
      await sleep(70);
      if (!still()) return null;
      if (m.state !== 1 && m.state !== 3) cmd(m, 'playVideo');
      const h = (m.hist || []).filter((p) => p[0] > m.seekWall + 100 && p[1] > at - 1 && p[1] < at + 10);
      if (m.state === 1 && h.length >= 2) {
        const recent = h.slice(-2);
        const elapsed = (recent[1][0] - recent[0][0]) / 1000;
        const delta = recent[1][1] - recent[0][1];
        if (elapsed < 0.04 || Math.abs(delta - elapsed) > 0.085) continue;
        await sleep(170);
        if (m.state === 1 && still()) return recent[0][0];
      }
    }
    const h = m.hist || [];
    console.warn(`SELFTEST clipsync seek stuck: state=${m.state} last=${h.length ? h[h.length - 1][1].toFixed(2) + '@' + (h[h.length - 1][0] - m.seekWall).toFixed(0) + 'ms' : '-'}`);
    return null;
  }

  function resetMount(m) {
    if (m.driftFilter) m.driftFilter.reset();
    clearTimeout(m.corrTimer);
    clearTimeout(m.rateTimer);
    m.corrUntil = 0;
    m.trackAt = 0;
    m.trackTime = null;
    m.stableSince = wallNow() + 600;
  }
  function resetMounts() {
    for (const m of mounts) resetMount(m);
  }
  function setRate(m, r) {
    if (!isFinite(r) || r < 0.9 || r > 1.1 || (m.rateWant || 1) === r) return;
    m.rateWant = r;
    m.rateAck = false;
    m.rateChangedAt = performance.now();
    m.stableSince = wallNow() + 600;
    if (m.driftFilter) m.driftFilter.reset();
    cmd(m, 'setPlaybackRate', [r]);
  }
  /** Линейная оценка по последним сообщениям, а не среднее шумных мгновенных значений. */
  function clipNow(m) {
    if (m.video) return m.video.currentTime;
    const rate = m.rate || 1;
    if (m.state !== 1) return m.time;
    const now = wallNow();
    const hist = m.hist || [];
    m.clockFresh = hist.length ? hist[hist.length - 1][0] : 0;
    const pts = hist.filter((p) => p[0] > now - 1600 && p[0] > (m.stableSince || 0));
    const fit = fitInfo(pts, now, rate);
    if (fit && fit.n >= 2) {
      m.clockError = fit.error;
      return fit.value;
    }
    m.clockError = 0.1;
    return m.time + (rate * (performance.now() - m.timeAt)) / 1000;
  }

  // сеть вернулась — перезапускаем то, что не загрузилось
  window.addEventListener('online', () => {
    for (const m of mounts) if (!m.everPlayed) m.videoId = null;
    Clip._applyVideo();
    if (Clip.status === 'error' && mounts.size) Clip.resolve();
  });

  window.addEventListener('message', (e) => {
    if (e.origin !== ORIGIN) return;
    let d;
    try {
      d = JSON.parse(e.data);
    } catch {
      return;
    }
    const m = [...mounts].find((x) => x.iframe && x.iframe.contentWindow === e.source);
    if (window.__ZG_ARGS__ && window.__ZG_ARGS__.screenshot) {
      // служебно: поток событий YouTube в режиме проверки (каждое 15-е)
      Clip._dbg = (Clip._dbg || 0) + 1;
      if (Clip._dbg % 15 === 1 || d.event === 'zgChrome' || d.event === 'onStateChange' || d.event === 'onError' || (d.info && typeof d.info === 'object' && typeof d.info.playerState === 'number')) {
        const i = d.info && typeof d.info === 'object' ? d.info : {};
        console.warn(`YT #${Clip._dbg} ${d.event} mount=${Boolean(m)} mounts=${mounts.size} t=${i.currentTime != null ? i.currentTime.toFixed(2) : '-'} st=${i.playerState ?? (typeof d.info === 'number' ? d.info : '-')} vol=${i.volume ?? '-'} muted=${i.muted ?? '-'}`);
      }
    }
    if (!m || m.blocked) return;
    // наш стиль внутри плеера на месте: значки YouTube спрятаны
    if (d.event === 'zgChrome') {
      m.chromeOff = true;
      return;
    }
    if (d.event === 'onReady' || d.event === 'initialDelivery') {
      if (!m.ready) {
        m.ready = true;
        m.readyAt = performance.now();
        cmd(m, 'mute');
        noCaptions(m);
        if (clipShouldRun(Player.audio)) cmd(m, 'playVideo');
      }
      applyQuality(m);
      scheduleQuality(m);
    }
    if (d.event === 'onError') {
      const code = Number(d.info);
      const messages = {
        2: 'Некорректная ссылка на ролик. Проверьте адрес.',
        5: 'Плеер YouTube не смог воспроизвести видео. Попробуйте ещё раз.',
        100: 'Видео удалено или доступ к нему ограничен.',
        101: 'Автор запретил встроенное воспроизведение. Откройте ролик на YouTube.',
        150: 'Автор запретил встроенное воспроизведение. Откройте ролик на YouTube.',
        153: 'YouTube не распознал приложение. Откройте ролик на YouTube или выберите файл.',
      };
      Clip.failVideo(m, messages[code] || 'Ошибка YouTube. Проверьте соединение и повторите попытку.', [100, 101, 150].includes(code));
      return;
    }
    if (d.event === 'onAutoplayBlocked') {
      Clip.failVideo(m, 'YouTube остановил автозапуск. Нажмите «Повторить» или откройте ролик на YouTube.');
      return;
    }
    const info = d.info;
    if (info && typeof info === 'object') {
      if (typeof info.playbackRate === 'number') {
        m.rate = info.playbackRate;
        if (Math.abs(info.playbackRate - (m.rateWant || 1)) < 0.006) {
          m.rateAck = true;
          if (Math.abs(info.playbackRate - 0.95) < 0.006 || Math.abs(info.playbackRate - 1.05) < 0.006) m.fineRate = true;
        }
      }
      if (Array.isArray(info.availablePlaybackRates) && info.availablePlaybackRates.includes(0.95) && info.availablePlaybackRates.includes(1.05)) m.fineRate = true;
      if (typeof info.muted === 'boolean') m.muted = info.muted;
      if (typeof info.volume === 'number') m.volume = info.volume;
      if (typeof info.currentTime === 'number') {
        m.time = info.currentTime;
        m.timeAt = performance.now();
        if (m.seekTarget != null && !m.seekAckAt && Math.abs(info.currentTime - m.seekTarget) < 1.5) {
          m.seekAckAt = m.timeAt;
          m.seekLatencyMs = Math.max(0, Math.round(m.seekAckAt - m.seekSentAt));
        }
        const h = m.hist || (m.hist = []);
        h.push([wallNow(), info.currentTime]);
        while (h.length && h[0][0] < h[h.length - 1][0] - 10000) h.shift();
      }
      if (typeof info.playerState === 'number') {
        if (info.playerState === 1 && m.state !== 1) {
          m.playSince = performance.now();
          m.everPlayed = true;
          m.stableSince = wallNow() + 650;
          m.driftFilter.reset();
          m.qualityRetries = 0;
          applyQuality(m, true);
          scheduleQuality(m);
        } else if (info.playerState !== 1) {
          m.box.classList.remove('clip-on');
          m.driftFilter.reset();
        }
        m.state = info.playerState;
      }
      if (typeof info.duration === 'number' && info.duration > 0) m.dur = info.duration;
      if (Array.isArray(info.availableQualityLevels)) m.qualityLevels = info.availableQualityLevels.slice();
      if (typeof info.playbackQuality === 'string' && QNAME[info.playbackQuality]) {
        m.quality = info.playbackQuality;
        m.qualityMatched = Boolean(QUALITY[Clip.quality] && m.quality === QUALITY[Clip.quality]);
        if (m.qualityMatched) {
          clearTimeout(m.qualityTimer);
          m.qualityTimer = 0;
        }
        if (QNAME[info.playbackQuality] !== Clip.actualQuality) {
          Clip.actualQuality = QNAME[info.playbackQuality];
          if (window.__ZG_ARGS__ && window.__ZG_ARGS__.screenshot) console.warn(`YT quality ${info.playbackQuality} wanted=${m.qualityWanted} available=${JSON.stringify(m.qualityLevels || [])}`);
          Clip._emit();
        }
      }
    }
  });

  // ---------- Синхронизация с треком ----------
  /** Точное удержание: медиана, гистерезис и только подтверждённые коррекции. */
  function holdTight(m, drift, exp) {
    const now = performance.now();
    const wall = wallNow();
    // До одной быстрой поправки после загрузки. Повторная команда 'settle'
    // сама эту проверку не запускает и не меняет оценку обычной задержки.
    if (m.seekLearning && m.seekAckAt && now - m.lastSeek < 3000 && drift < -0.14 &&
        ClipSync.lateSeek(m.hist || [], wall, m.seekWall + 100, exp, m.rate || 1)) {
      m.corrections = (m.corrections || 0) + 1;
      jumpClip(m, exp, 'settle');
      return;
    }
    const valid = wall > (m.stableSince || 0) && wall - (m.clockFresh || 0) < 1800 && m.clockError <= 0.075 && !(m.corrUntil && now < m.corrUntil);
    if (valid) {
      const history = m.history || (m.history = []);
      history.push({
        at: Math.round(wall), trackTime: Player.audio.currentTime, clipTime: exp + drift,
        offset: Clip.offset, drift, confidence: Math.max(0, 1 - (m.clockError || 0) / 0.1), state: Clip.syncMode,
      });
      if (history.length > 120) history.splice(0, history.length - 120);
    }
    const measured = m.driftFilter.push(drift, wall, valid);
    if (!measured) return;
    // Только один замер на одну перемотку. Паузы и буферизацию не запоминаем.
    if (m.seekLearning && m.seekAckAt && now - m.lastSeek >= 950) {
      m.seekLearning = false;
      if (now - m.lastSeek <= 2800 && m.seekLatencyMs <= 500) {
        m.seekLead = ClipSync.seekLead(m.appliedLead, measured);
      }
    }
    const action = ClipSync.correction(measured.drift, { fineRate: Boolean(m.fineRate && !m.rateBlocked) });
    if (action.kind === 'none' || now - m.lastSeek < 3000) return;
    m.corrections = (m.corrections || 0) + 1;
    if (action.kind === 'seek') {
      clearTimeout(m.corrTimer);
      clearTimeout(m.rateTimer);
      setRate(m, Clip.rate);
      jumpClip(m, exp, 'drift');
      m.stableSince = wall + 900;
      m.corrUntil = now + 1800;
    } else {
      setRate(m, action.rate);
      clearTimeout(m.rateTimer);
      m.rateTimer = setTimeout(() => {
        // Если YouTube не подтвердил микроскорость, откатываем её и дальше используем только seek.
        if (m.rateWant === action.rate && (!isFinite(m.rate) || Math.abs(m.rate - action.rate) > 0.006)) {
          m.fineRate = false;
          m.rateBlocked = true;
          setRate(m, Clip.rate);
          m.corrUntil = performance.now() + 1200;
        }
      }, 800);
      clearTimeout(m.corrTimer);
      m.corrTimer = setTimeout(() => setRate(m, Clip.rate), action.ms);
      m.corrUntil = now + action.ms + 1100;
    }
    if (window.__ZG_ARGS__ && window.__ZG_ARGS__.screenshot) {
      console.warn(`HOLD median=${(measured.drift * 1000).toFixed(0)}ms mad=${(measured.deviation * 1000).toFixed(0)}ms action=${action.kind} rate=${m.rateWant} n=${measured.samples}`);
    }
    m.driftFilter.reset();
  }

  function autoCalibrationDue(m, now = performance.now()) {
    const key = Clip.trackId + '|' + Clip.videoId;
    return Clip.auto && (!Clip.autoInfo || Clip._retryMeasure === Clip.videoId) && !Clip._cal && m.state === 1 && Clip.status === 'ok' &&
      Clip._wantTrack === Clip.trackId && Clip._calKey !== key && now - (m.lastSeek || 0) > 1500;
  }

  // Служебная диагностика: ограниченная история без ежекадрового обновления DOM.
  Clip._readyForTest = () => [...mounts].some((x) => x.iframe && x.ready && x.box.isConnected);
  Clip._calibrationDueForTest = (m, now) => autoCalibrationDue(m, now);
  Clip._driftForTest = () => {
    const m = [...mounts].find((x) => x.ready && x.time != null);
    if (!m || (m.corrUntil && performance.now() < m.corrUntil)) return NaN;
    return clipNow(m) - (Clip.position(Player.audio.currentTime));
  };
  Clip._diagForTest = () => ({
    mode: Clip.syncMode,
    rate: Clip.rate,
    syncState: Clip.sync.state,
    calibration: Clip._lastCalibration || Clip.autoInfo,
    latencyHint: Clip._latencyHint(),
    mounts: [...mounts].map((m) => ({
      ready: m.ready, state: m.state, corrections: m.corrections || 0,
      filterSamples: m.driftFilter.samples.length, lastSeek: m.lastSeek || 0, stableSince: m.stableSince || 0,
      seekLeadMs: Math.round((m.seekLead || 0) * 1000), appliedLeadMs: Math.round((m.appliedLead || 0) * 1000),
      seekKind: m.seekKind || '', seekTarget: m.seekTarget ?? null, seekLatencyMs: m.seekLatencyMs ?? null,
      qualityWanted: m.qualityWanted || 'auto', quality: m.quality || '', qualityMatched: Boolean(m.qualityMatched), qualityRequests: m.qualityRequests || 0,
      qualityLevels: (m.qualityLevels || []).slice(),
      fineRate: Boolean(m.fineRate), rateBlocked: Boolean(m.rateBlocked),
      history: (m.history || []).slice(), ...ClipSync.summarize(m.history || []),
    })),
  });

  // play() снимает paused ещё до первого байта. Нельзя отпускать видео
  // вперёд, пока Звук догружает аудио или выполняет перемотку.
  function clipShouldRun(audio) {
    return !audio.paused && (Clip._cal || (!Clip.hidden && !audio.seeking && audio.readyState >= 3));
  }

  let syncTimer = 0;
  let tick = 0;
  function stopSync() {
    clearInterval(syncTimer);
    syncTimer = 0;
  }
  function startSync() {
    if (syncTimer || (Clip.hidden && !Clip._cal)) return;
    syncTimer = setInterval(() => {
      if (Clip.hidden && !Clip._cal) { Clip.hidden = true; return; }
      for (const m of mounts) {
        if (!m.box.isConnected) {
          mounts.delete(m);
          m.ro.disconnect();
          clearTimeout(m.corrTimer);
          clearTimeout(m.qualityTimer);
          clearTimeout(m.rateTimer);
          if (m.iframe) m.iframe.remove();
          if (m.video) LocalClips.detach(m);
        }
      }
      if (!mounts.size) {
        stopSync();
        return;
      }
      tick++;
      // Часы плееров могут разойтись и до первой калибровки. Удерживаем
      // позицию относительно действующего сдвига, не меняя его и не запуская
      // замер звука. Ручной и зафиксированный режимы остаются независимыми.
      const tight = Clip.syncMode === 'auto' && !Clip._cal;
      if (!tight && !Clip.local && !Clip._cal && tick % 4) return;
      const a = Player.audio;
      const playing = clipShouldRun(a);
      const holdPaused = a.paused && Clip.pref('clipKeepPaused') && !Clip.hidden && !Clip._cal;
      const exp = Clip.position(a.currentTime);
      const wasVisible = Clip.visible;
      for (const m of mounts) {
        if (m.blocked) continue;
        if (m.video) {
          const run = playing && !a.seeking && a.readyState >= 3;
          LocalClips.follow(m, exp, Clip.rate * (a.playbackRate || 1), run, holdPaused);
          if (run && autoCalibrationDue(m)) Clip.calibrate(Boolean(Clip._retryMeasure));
          continue;
        }
        if (!m.iframe) continue;
        const dur = (Clip.info && Clip.info.dur) || m.dur;
        const outside = !Clip._cal && (exp < 0 || (dur && exp > dur - 0.4));
        // Ожидание аудио и пауза не расходуют время на запуск YouTube.
        if (!playing && !m.everPlayed) m.created = performance.now();
        const stuck = !m.ready || (!m.everPlayed && playing && !outside);
        if (stuck && !Clip._cal && playing && performance.now() - m.created > 12000 + 6000 * (m.reloads || 0)) {
          if (m.reloads >= 2) {
            Clip.failVideo(m, 'Плеер YouTube не запустился. Проверьте подключение и повторите попытку.');
            continue;
          }
          m.reloads = (m.reloads || 0) + 1;
          console.warn(`clip: плеер не пошёл (ready=${m.ready} state=${m.state}) — перезагрузка ${m.reloads}`);
          m.videoId = null;
          Clip._applyVideo();
          continue;
        }
        if (!m.ready) continue;
        const section = Clip.auto && Clip.autoInfo && ClipSync.sectionAt(Clip.autoInfo, a.currentTime);
        const boundary = section?.start ?? 0;
        if (m.boundary !== boundary && !Clip._cal) {
          if (m.boundary != null && !outside) jumpClip(m, exp, 'section');
          m.boundary = boundary;
        }
        if (outside) {
          if (m.state === 1) cmd(m, 'pauseVideo');
          m.box.classList.remove('clip-on');
          m.driftFilter.reset();
          continue;
        }
        if (playing && m.state !== 1 && m.state !== 3) cmd(m, 'playVideo');
        if (!playing && m.state === 1) cmd(m, 'pauseVideo');
        const settled = performance.now() - (m.playSince || 0) > (m.chromeOff ? YT_CHROME_HIDDEN_MS : YT_CHROME_MS);
        const on = m.state === 1 && playing && settled;
        const keepPaused = holdPaused && settled && m.state !== 0 && m.state !== 3;
        m.box.classList.toggle('clip-on', on || keepPaused);
        if (tick % 50 === 0) noCaptions(m);
        if (Clip._cal || m.time == null) continue;

        const now = performance.now();
        const wall = wallNow();
        const advancing = playing && !a.seeking && a.readyState >= 3;
        const expectedTrack = m.trackAt ? m.trackTime + (wall - m.trackAt) / 1000 : a.currentTime;
        const trackJump = advancing && m.trackAt && Math.abs(a.currentTime - expectedTrack) > 0.35;
        if (m.transport !== advancing || trackJump) {
          if (!playing || trackJump) m.seekLearning = false;
          resetMount(m);
          // Событие Player.seek срабатывает сразу; это резерв для системной перемотки без него.
          if (trackJump && m.state === 1) jumpClip(m, exp, 'track-fallback');
        }
        m.transport = advancing;
        m.trackAt = wall;
        m.trackTime = a.currentTime;
        if (Clip.auto && m.rateWant !== Clip.rate && !(m.corrUntil && now < m.corrUntil)) setRate(m, Clip.rate);

        const rate = m.rate || 1;
        const vt = tight ? clipNow(m) : m.time + (m.state === 1 ? (rate * (now - m.timeAt)) / 1000 : 0);
        const drift = vt - exp;
        if (advancing && autoCalibrationDue(m, now)) {
          Clip.calibrate(Boolean(Clip._retryMeasure));
          continue;
        }
        if (tight && advancing && m.state === 1) holdTight(m, drift, exp);
        else {
          m.driftFilter.reset();
          if (m.rateWant && m.rateWant !== Clip.rate) setRate(m, Clip.rate);
          if (Clip.syncMode !== 'locked' && advancing && m.state === 1 && Math.abs(drift) > 0.9 && now - m.lastSeek > 2500) jumpClip(m, exp, 'drift');
        }
      }
      if (wasVisible !== Clip.visible) document.dispatchEvent(new Event('zg:clip-visibility'));
    }, 100);
  }

  // ---------- Предложение подстройки уже включённого клипа ----------
  const trackInfo = (t) => ({ id: String(t.id), title: t.title, artists: (t.artists || []).map((a) => a.title), duration: t.duration });

  const ClipOffer = {
    dismissed: new Set(), // треки, для которых предложение подстройки уже закрыли (до перезапуска приложения)
    el: null,
    timer: 0,
    life: 0,

    /** Предлагаем только в окне «Сейчас играет». Выключенный клип не ищем и не предлагаем включать. */
    get enabled() {
      return !window.ZG_MOBILE && (this._force || !(window.__ZG_ARGS__ && window.__ZG_ARGS__.screenshot)) && window.NP && NP.isOpen;
    },
    npOpened() {
      // Автоматических предложений больше нет: синхронизация запускается только вручную.
      clearTimeout(this.timer);
    },
    trackChanged() {
      this.hide();
      clearTimeout(this.timer);
    },

    clipVisible() {
      return [...mounts].reverse().some((m) => m.box.isConnected && (m.iframe || m.video) && m.ready && m.state === 1 && m.videoId === Clip.videoId && m.box.classList.contains('clip-on'));
    },

    async check(t) {
      if (!this.enabled || Player.current !== t || Clip._cal || this.el) return;
      const need = await this.need(t);
      // Подстройку предлагаем только для включённого и уже видимого клипа.
      if (!need?.sync || !this.enabled || Player.current !== t || !this.clipVisible()) return;
      if (!this.dismissed.has(String(t.id) + ':sync')) this.show(t, need);
    },

    /** Поиск только в кэше и только при видимом клипе; в остальных режимах сетевых запросов нет. */
    async need(t) {
      const v = App.settings.viz || {};
      if (v.bg !== 'clip' || !this.clipVisible()) return null;
      const id = String(t.id);
      let entry = Clip.trackId === id && Clip.entry ? Clip.entry : null;
      if (!entry) {
        const r = await window.zvuk.yt.find(trackInfo(t), false, true);
        entry = r.ok ? r.data : null;
      }
      if (!entry) return null;
      let vid = null;
      if (!entry.uncached) {
        vid = entry.manual || (entry.pick != null && entry.cands && entry.cands[entry.pick] ? entry.cands[entry.pick].id : null);
        if (!vid) return null;
      } else {
        const st = await window.zvuk.yt.state().catch(() => null);
        if (!st || !st.hasKey) return null;
      }
      const synced = Boolean(vid && entry.auto && entry.auto.ver === ClipSync.VERSION && (entry.auto.locked || entry.auto.captureMs !== 3000) && entry.auto.vid === vid && typeof entry.auto.offset === 'number');
      return { sync: !synced, visible: true };
    },

    show(t, need) {
      if (!need.sync || App.settings.viz?.bg !== 'clip' || !this.clipVisible()) return;
      this.hide(true);
      const id = String(t.id);
      const dismissKey = id + ':sync';
      const detail = Clip.local ? 'Сравним звуковую дорожку файла с треком.' : 'На несколько секунд включится звук из клипа.';
      const items = [['sparkle', 'Подстроить клип по звуку', detail + (Clip.pref('clipRestart') ? ' Затем трек начнётся сначала.' : ' Текущая позиция сохранится.')]];
      const el = document.createElement('div');
      el.className = 'clip-offer glass-menu';
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-label', 'Подстройка клипа');
      el._returnFocus = document.activeElement;
      el.innerHTML = `<div class="co-head">
          <span class="co-mark">${icon('video')}</span>
          <div class="co-tt"><b>Подстроить клип?</b><span>${esc(t.title)}</span></div>
          <button class="icon-btn" data-co="close" title="Закрыть">${icon('close')}</button>
        </div>
        <div class="co-list">${items.map(([ic, b, p]) => `<div class="co-item"><span class="co-ic">${icon(ic)}</span><div><b>${b}</b><p>${p}</p></div></div>`).join('')}</div>
        <div class="co-foot">
          <button class="btn small" data-co="close">Не сейчас</button>
          <button class="btn small primary" data-co="ok">Подстроить</button>
        </div>`;
      trapFocus(el, { onEscape: () => this.hide() });
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-co]');
        if (!b) return;
        this.dismissed.add(dismissKey);
        this.hide();
        if (b.dataset.co === 'ok') this.accept(t, need);
      });
      // сама уходит через 25 секунд (пока над ней мышь — ждёт)
      const arm = () => {
        clearTimeout(this.life);
        this.life = setTimeout(() => {
          this.dismissed.add(dismissKey);
          this.hide();
        }, 25000);
      };
      el.addEventListener('mouseenter', () => clearTimeout(this.life));
      el.addEventListener('mouseleave', arm);
      arm();
      document.body.appendChild(el);
      this.el = el;
    },

    hide(now = false) {
      clearTimeout(this.life);
      const el = this.el;
      this.el = null;
      if (!el) return;
      const restore = el.contains(document.activeElement) ? el._returnFocus : null;
      if (now) el.remove();
      else {
        el.classList.add('out');
        setTimeout(() => el.remove(), 260);
      }
      if (restore?.isConnected) restore.focus({ preventScroll: true });
    },

    /** «Да»: подстраиваем уже включённый клип, не меняя выбранный пользователем фон. */
    accept(t, need) {
      const id = String(t.id);
      // Пока карточка была на экране, клип мог скрыться, выключиться или смениться.
      if (!need.sync || App.settings.viz?.bg !== 'clip' || !this.clipVisible() || Player.current !== t) return;
      Clip.requestSync(id);
      if (!(App.route && App.route.view === 'visualizer')) {
        if (!NP.vizOn) NP.toggleViz();
        if (!NP.isOpen) App.openNowPlaying();
      }
      // клип не нашёлся — говорим сразу, а не молча показываем обложку
      const off = Clip.onChange(() => {
        if (Clip.trackId !== id || Clip.status === 'loading' || Clip.status === 'idle') return;
        off();
        if (Clip.status === 'none') toast('Официальный клип для этого трека не нашёлся — можно вставить ссылку в настройках визуализатора', { error: true, ms: 4200 });
        else if (Clip.status === 'nokey') toast('Для поиска клипов нужен ключ YouTube — его можно добавить в настройках', { error: true, ms: 4200 });
      });
      setTimeout(off, 20000);
    },
  };

  window.Clip = Clip;
  window.ClipOffer = ClipOffer;
})();
