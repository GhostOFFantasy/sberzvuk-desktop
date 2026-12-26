'use strict';
/* Плеер: очередь, бесконечные источники (волны, радио), медиаклавиши, сохранение состояния */
(function () {
  const audio = document.getElementById('audio');
  // Вхождения одного объекта должны различаться при восстановлении перемешанного списка.
  const entries = tracks => tracks.filter(Boolean).map(track => ({ ...track }));

  const slim = (t) =>
    t && {
      id: String(t.id), title: t.title, duration: t.duration, explicit: t.explicit, hasFlac: t.hasFlac, lyrics: t.lyrics,
      ...(t._flow ? { _flow:t._flow } : {}),
      ...(t.playedAt != null ? { playedAt:t.playedAt } : {}),
      artists: (t.artists || []).map((a) => ({ id: a.id, title: a.title, image: a.image })),
      release: t.release ? { id: t.release.id, title: t.release.title, image: t.release.image } : null,
    };

  const Player = {
    audio,
    queue: [],
    index: -1,
    source: null, // { kind: 'list'|'wave'|'ewave'|'radio', title, ... }
    original: null,
    shuffle: false,
    repeat: 'off',
    quality: 'flac',
    volume: 0.8,
    muted: false,
    stream: null,
    events: new EventTarget(),
    _loadToken: 0,
    _loadingStream: false,
    _wantPlay: false,
    _startAt: 0,
    _sourceSeq: 0,
    _stallTimer: null,
    _offlineTrack: null,
    _retried: false,
    _failStreak: 0,
    _fetching: false,
    _prefetch: new Map(),
    _preparedUrl: null,
    // Приоритет принадлежит вхождению, а не id композиции.
    _planned: new WeakSet(),
    _priorityVersion: 0,
    isPlanned(track) { return this._planned.has(track); },
    _previewWarned: false,

    on(name, fn) {
      this.events.addEventListener(name, (e) => fn(e.detail));
    },
    emit(name, detail) {
      if (name === 'queue' && !detail?.undoable) this._queueUndo = null;
      this.events.dispatchEvent(new CustomEvent(name, { detail }));
    },
    get current() {
      return this.queue[this.index] || null;
    },
    get playing() {
      return !audio.paused && !audio.ended;
    },
    get endless() {
      return Boolean(this.source && this.source.fetchMore);
    },

    init(settings) {
      this.quality = settings.quality || 'flac';
      this.volume = settings.volume ?? 0.8;
      this.shuffle = Boolean(settings.shuffle);
      this.repeat = settings.repeat || 'off';
      AudioFX.init(audio, settings.eq);
      this._applyVolume();

      audio.addEventListener('play', () => this._state());
      audio.addEventListener('pause', () => { if (audio.paused) this._stopWatch(); this._state(); });
      // позиция и длительность для уведомления и экрана блокировки на Android
      audio.addEventListener('seeked', () => this._state());
      audio.addEventListener('durationchange', () => this._state());
      audio.addEventListener('playing', () => {
        this._stopWatch();
        this._failStreak = 0;
        this._networkDelay = 0;
        this._state();
      });
      audio.addEventListener('waiting', () => this._watchStream());
      audio.addEventListener('stalled', () => this._watchStream());
      audio.addEventListener('canplay', () => this._stopWatch());
      window.addEventListener('online', () => this._resumeNetwork());
      // Три события подряд бьют в одну и ту же работу — сводим их в один кадр
      const scheduleTime = (event) => {
        // В фоне кадры могут остановиться. Аудиособытия нужны статистике и Media Session.
        if (this.background) {
          if (event.type === 'timeupdate') this._time();
          return;
        }
        if (this._timeRaf) return;
        this._timeRaf = requestAnimationFrame(() => { this._timeRaf = 0; this._time(); });
      };
      audio.addEventListener('timeupdate', scheduleTime);
      audio.addEventListener('progress', scheduleTime);
      audio.addEventListener('durationchange', scheduleTime);
      audio.addEventListener('ended', () => this._ended());
      audio.addEventListener('error', () => { if (audio.error) this._error(); });
      this._setupMediaSession();
      // В одном действии может быть несколько событий queue.
      let scheduled = false;
      this.on('queue', () => {
        if (scheduled) return;
        scheduled = true;
        queueMicrotask(() => { scheduled = false; this.save(); });
      });
      const mark = () => this.store?.mark(this);
      audio.addEventListener('pause', mark);
      audio.addEventListener('seeked', mark);
      setInterval(mark, 15000);
      window.addEventListener('beforeunload', mark);
    },

    // ---------- Управление очередью ----------
    playList(tracks, start = 0, source = { kind: 'list', title: '' }) {
      tracks = entries(tracks || []);
      if (!tracks.length) return;
      this._sourceSeq++;
      this._fetching = false;
      this.source = source;
      this.original = null;
      if (this.shuffle && !source.fetchMore) {
        const first = tracks[start];
        const rest = shuffleArr(tracks.filter((_, i) => i !== start));
        this.original = tracks.slice();
        this.queue = [first, ...rest];
        this._load(0, true);
      } else {
        this.queue = tracks.slice();
        this._load(start, true);
      }
      this.emit('queue');
    },

    /** Загрузить без автозапуска (восстановление после перезапуска). */
    cue(tracks, index = 0, position = 0, source = null, original = null, priority = [], autoplay = false) {
      this.original = original;
      this._sourceSeq++;
      this._fetching = false;
      this.queue = tracks.filter(Boolean);
      // Одна ссылка на трек может встречаться в списке несколько раз.
      // У каждой позиции своя запись, в исходном порядке используем те же записи.
      const seen = new Set();
      const copies = new Map();
      for (let i = 0; i < this.queue.length; i++) {
        const track = this.queue[i];
        if (!seen.has(track)) {
          seen.add(track);
          continue;
        }
        const copy = { ...track };
        this.queue[i] = copy;
        if (!copies.has(track)) copies.set(track, []);
        copies.get(track).push(copy);
      }
      if (copies.size && original) {
        this.original = original.slice();
        for (let i = this.original.length - 1; i >= 0; i--) {
          const track = this.original[i];
          this.original[i] = copies.get(track)?.pop() || track;
        }
      }
      this.source = source || { kind: 'list', title: '' };
      if (!this.queue.length) return;
      if (Array.isArray(priority)) for (const i of priority) {
        if (Number.isInteger(i) && i > index && this.queue[i]) this._planned.add(this.queue[i]);
      }
      this._load(Math.min(index, this.queue.length - 1), autoplay, position);
      this.emit('queue');
    },

    playAt(i) {
      if (i >= 0 && i < this.queue.length) this._load(i, true, 0, null, true);
    },

    // Одно локальное действие. Следующая смена трека, источника или режима отменяет снимок.
    _rememberQueue(target = null) {
      this._queueUndo = { target, queue: this.queue.slice(), index: this.index, original: this.original?.slice() || null };
    },

    get canUndoQueue() {
      return !!this._queueUndo && this.current === this._queueUndo.queue[this._queueUndo.index];
    },

    get queueUndoTarget() {
      return this.canUndoQueue ? this._queueUndo.target : null;
    },

    undoQueue() {
      if (!this.canUndoQueue) return false;
      const { queue, index, original } = this._queueUndo;
      this.queue = queue;
      this.index = index;
      this.original = original;
      this.emit('queue');
      return true;
    },

    moveUpcoming(from, to) {
      if (!Number.isInteger(from) || !Number.isInteger(to) || from === to ||
          Math.min(from, to) <= this.index || Math.max(from, to) >= this.queue.length) return false;
      this._rememberQueue(this.queue[from]);
      const [track] = this.queue.splice(from, 1);
      this.queue.splice(to, 0, track);
      if (this.source?.kind==='wave') this._planned.add(track);
      this.emit('queue', { undoable: true });
      return true;
    },

    playNext(tracks) {
      tracks = entries([].concat(tracks));
      if (!this.queue.length) return this.playList(tracks, 0, { kind: 'list', title: 'Очередь' });
      this._rememberQueue();
      for (const track of tracks) this._planned.add(track);
      if (this.original) this.original.splice(this.original.indexOf(this.current) + 1, 0, ...tracks);
      this.queue.splice(this.index + 1, 0, ...tracks);
      this.emit('queue', { undoable: true });
    },

    addToQueue(tracks) {
      tracks = entries([].concat(tracks));
      if (!this.queue.length) return this.playList(tracks, 0, { kind: 'list', title: 'Очередь' });
      this._rememberQueue();
      if (this.endless) {
        // В бесконечной волне «в конец» означает «после ближайших треков»
        for (const track of tracks) this._planned.add(track);
        this.queue.splice(this.index + 1, 0, ...tracks);
      } else this.queue.push(...tracks);
      if (this.original) this.original.push(...tracks);
      this.emit('queue', { undoable: true });
    },

    _forgetFromOriginal(track) {
      if (!this.original) return;
      const index = this.original.indexOf(track);
      if (index >= 0) this.original.splice(index, 1);
    },

    removeAt(i) {
      if (!Number.isInteger(i) || i === this.index || i < 0 || i >= this.queue.length) return;
      this._rememberQueue(this.queue[i]);
      const [removed] = this.queue.splice(i, 1);
      this._forgetFromOriginal(removed);
      if (i < this.index) this.index--;
      this.emit('queue', { undoable: true });
    },

    clearUpcoming() {
      if (this.index < 0 || this.index >= this.queue.length - 1) return;
      this._rememberQueue(this.queue[this.index + 1]);
      const removed = this.queue.splice(this.index + 1);
      if (this.original) {
        const discarded = new Set(removed);
        this.original = this.original.filter(track => !discarded.has(track));
      }
      this.emit('queue', { undoable: true });
    },

    /** Бесконечный источник: fetchMore() должен возвращать новую порцию треков. */
    async startEndless(source, initial = null) {
      const seq = ++this._sourceSeq;
      this._fetching = false;
      this._waitingSource = true;
      this.emit('loading', true);
      try {
        const first = initial && initial.length ? initial : await source.fetchMore();
        if (seq !== this._sourceSeq) return;
        // A provider switch replaces recommendations, never the songs the
        // listener explicitly queued, including edits made during the fetch.
        const planned = source.kind === 'wave' && this.source?.kind === 'wave' &&
          source.provider !== this.source.provider
          ? this.queue.slice(this.index + 1).filter(t => this._planned.has(t)) : [];
        const tracks = this._dedupe(first, planned);
        if (!tracks.length) throw new Error('Пусто');
        if (planned.length) tracks.splice(1, 0, ...planned);
        // До успешного ответа прежняя очередь и её управление остаются доступны.
        this.source = source;
        this.original = null;
        this.queue = tracks;
        this._waitingSource = false;
        this._load(0, true);
        this.emit('queue');
      } catch (e) {
        if (seq === this._sourceSeq) toast('Не удалось запустить: ' + e.message, { error: true });
      } finally {
        if (seq === this._sourceSeq) {
          this._waitingSource = false;
          this.emit('loading', false);
        }
      }
    },

    _dedupe(list, queue = this.queue) {
      const recent = new Set(queue.slice(-200).map((t) => String(t.id)));
      const out = [];
      for (const t of list) {
        if (!t || recent.has(String(t.id))) continue;
        recent.add(String(t.id));
        out.push(t);
      }
      return out;
    },

    _ensureBuffer() {
      if (!this.endless || this._waitingSource || this.queue.length - this.index > 3) return;
      if (this.source.filterTask) return this.source.filterTask;
      if (!this._fetching) {
        const seq = this._sourceSeq;
        this._fetching = this._fillBuffer(seq, this.source).finally(() => {
          if (seq === this._sourceSeq) this._fetching = false;
        });
      }
      return this._fetching;
    },

    async _fillBuffer(seq, src) {
      const revision = src.revision;
      try {
        for (let tries = 0; tries < 3; tries++) {
          const more = this._dedupe(await src.fetchMore());
          if (seq !== this._sourceSeq || src !== this.source) return;
          if (revision !== src.revision) return src.filterTask;
          if (more.length) {
            this.queue.push(...more);
            this.emit('queue');
            break;
          }
        }
      } catch (e) {
        if (seq === this._sourceSeq) console.warn('fetchMore failed', e);
      }
    },

    // ---------- Воспроизведение ----------
    _stopWatch() {
      if (this._stallTimer === null) return;
      clearTimeout(this._stallTimer);
      this._stallTimer = null;
      this.emit('buffering', false);
    },

    // stalled бывает и при воспроизведении из буфера. Повторяем запрос только
    // при нехватке данных и неподвижной позиции. Повторные waiting не сдвигают срок.
    _watchStream() {
      if (this._stallTimer !== null || !this._wantPlay || !this.playing || !audio.src || audio.readyState >= 3) return;
      const token = this._loadToken;
      const track = this.current;
      const position = audio.currentTime;
      this._stallTimer = setTimeout(() => {
        this._stopWatch();
        if (token !== this._loadToken || track !== this.current || !this._wantPlay || !this.playing || audio.readyState >= 3) return;
        if (audio.currentTime !== position) return this._watchStream();
        this._error();
      }, this.stream?.reserve && !position ? 6000 : 15000);
      this.emit('buffering', true);
    },

    get toggleLabel() {
      if (this.waitingForNetwork) return 'Нет сети. Отменить автоматическое продолжение';
      return this.playing ? 'Пауза' : 'Играть';
    },

    get waitingForNetwork() {
      return !!this._offlineTrack;
    },

    _setOfflineTrack(track) {
      clearTimeout(this._networkTimer);
      this._networkTimer = null;
      if (this._offlineTrack === track) return;
      this._offlineTrack = track;
      this.emit('state', { playing: this.playing });
    },

    _resumeNetwork(delay = 0) {
      const track = this._offlineTrack;
      if (!track || track !== this.current || !this._wantPlay || this._loadingStream || navigator.onLine === false) return;
      clearTimeout(this._networkTimer);
      return this._load(this.index, true, this._startAt, delay);
    },

    _waitForNetwork(track, error, previousDelay = 0) {
      // При работающей локальной сети Windows может не прислать событие online.
      const offline = navigator.onLine === false;
      if (!this._wantPlay || (!offline && error?.code !== 'NETWORK')) return false;
      const first = !this.waitingForNetwork;
      this._setOfflineTrack(track);
      if (first) toast('Нет связи со Звуком. Воспроизведение продолжится после подключения.');
      if (!offline) {
        const delay = Math.min(30000, previousDelay * 2 || 3000);
        this._networkTimer = setTimeout(() => this._resumeNetwork(delay), delay);
      }
      return true;
    },

    _clearStream() {
      this._stopWatch();
      this._setOfflineTrack(null);
      if (this._restorePosition) {
        audio.removeEventListener('loadedmetadata', this._restorePosition);
        this._restorePosition = null;
      }
      audio.pause();
      audio.dataset.trackId = '';
      if (audio.src) {
        audio.removeAttribute('src');
        audio.load();
      }
      window.Originals?.release(this.stream);
      this.stream = null;
      this.emit('stream', null);
    },

    _attachStream(s, token, t) {
      this.stream = s;
      audio.src = s.url;
      audio.dataset.trackId = String(t.id);
      if (this._startAt > 0 || audio.readyState === 0) {
        // До первого loadedmetadata у нового потока currentTime равен нулю.
        // Сохраняем ожидаемую позицию при замене ссылки и повторной смене качества.
        this._restorePosition = () => {
          if (token !== this._loadToken || t !== this.current) return;
          this._restorePosition = null;
          const pos = this._startAt;
          if (pos > 0) audio.currentTime = Math.max(0, Math.min(pos, (audio.duration || pos + 1) - 1));
        };
        audio.addEventListener('loadedmetadata', this._restorePosition, { once: true });
      }
      this.emit('stream', s);
      if (s.isReserve) {
        const rate = s.quality === 'high' ? 320 : 128;
        toast(`Основной поток недоступен. Только для этого трека — ${rate} кбит/с`, { ms: 4200 });
      }
    },

    _skipAfterFailure(token, t, delay) {
      this._failStreak++;
      if (!this._wantPlay || this._failStreak >= 5) return;
      const seq = this._sourceSeq;
      setTimeout(() => {
        if (seq !== this._sourceSeq || token !== this._loadToken || t !== this.current || !this._wantPlay) return;
        if (!this._waitForNetwork(t)) this.next(false);
      }, delay);
    },

    _cancelSource() {
      if (!this._waitingSource) return;
      this._sourceSeq++;
      this._waitingSource = false;
      this.emit('loading', false);
    },

    async _load(i, autoplay, startAt = 0, retryDelay = null, selected = false) {
      this._cancelSource();
      const token = ++this._loadToken;
      this.index = i;
      // После перехода через ручной блок он больше не должен всплывать при смене режима.
      // MyFlow must still know this was a manual choice when 'track' is emitted.
      this._flowPlanned = selected || this._planned.has(this.queue[i]) ? this.queue[i] : null;
      if (this._planned.delete(this.queue[i])) this._priorityVersion++;
      this._retried = false;
      const t = this.queue[i];
      if (!t) return;
      // При ожидании и при отказе Play не должен запускать предыдущую композицию.
      this._wantPlay = autoplay;
      this._loadingStream = true;
      this._startAt = startAt;
      this._networkDelay = retryDelay || 0;
      // Повтор связи не меняет песню, очередь и позицию в интерфейсе.
      if (retryDelay === null) {
        this._clearStream();
        this.emit('track', t);
        this.emit('queue');
        this._mediaMeta(t);
      }
      let s = this._prefetch.get(t.id) || null;
      this._prefetch.delete(t.id);
      try {
        const external = window.Originals?.synthetic(t.id);
        const c=window.Originals?.audioChoice(t);
        if(s?.original && (!c || s.syncKey!==(c.url || String(c.id))))s=null;
        if((external || c) && !s?.original){
          try {
            const replacement=await Originals.resolve(t,this.quality);
            if(token!==this._loadToken || t!==this.current){Originals.release(replacement);return;}
            s=replacement||s;
          } catch(e) {
            if(token!==this._loadToken || t!==this.current)return;
            if(Originals.tryMirror(t,c?.url))return this._load(i,this._wantPlay,this._startAt,0);
            if(external)throw e;
            Originals.failedSource(t);
          }
        }
        if(external && !s?.original)throw Error('Включите каталог оригиналов в настройках');
        if (!s) s = await api('getStream', t.id, this.quality);
        if (!s?.url) throw new Error('поток не получен');
      } catch (e) {
        if (token !== this._loadToken || t !== this.current) return;
        this._loadingStream = false;
        if (retryDelay !== null && !this._wantPlay) return;
        if (this._waitForNetwork(t, e, retryDelay)) return;
        this._setOfflineTrack(null);
        toast(`«${t.title}» недоступен: ${e.message}`, { error: true });
        this._skipAfterFailure(token, t, 700);
        return;
      }
      if (token !== this._loadToken || t !== this.current) return;
      this._loadingStream = false;
      this._setOfflineTrack(null);
      this._attachStream(s, token, t);
      if (s.preview && !this._previewWarned) {
        this._previewWarned = true;
        toast('Доступны только 30-секундные превью — проверьте подписку Zvuk', { error: true, ms: 6000 });
      }
      if (this._wantPlay) {
        try {
          await audio.play();
        } catch (e) {
          if (e.name !== 'AbortError') console.warn(e);
        }
      } else this._state();
      this._scheduleNext(token, t);
    },

    _scheduleNext(token, t) {
      if (token !== this._loadToken || t !== this.current) return;
      this._ensureBuffer();
      setTimeout(() => token === this._loadToken && this._prefetchNext(), 8000);
    },

    async _prefetchNext() {
      const n = this.queue[this.index + 1];
      if (!n || this._prefetch.has(n.id))return;
      const selected=window.Originals?.audioChoice(n);
      if(selected?.kind==='file' || (!selected && window.Originals?.synthetic(n.id)))return;
      try {
        const quality = this.quality;
        const stream = selected ? await Originals.resolve(n,quality) : await api('getStream', n.id, quality);
        const now=window.Originals?.audioChoice(n);
        if(selected?.url!==now?.url || selected?.id!==now?.id || selected?.kind!==now?.kind)return;
        if (!stream?.url || quality !== this.quality || n !== this.queue[this.index + 1]) return;
        this._prefetch.set(n.id, stream);
        if (this._prefetch.size > 20) this._prefetch.delete(this._prefetch.keys().next().value);
      } catch {}
    },

    toggle() {
      if (!this.current) return this.emit('empty');
      // При получении ссылки audio.paused ещё true, даже если был запрошен запуск.
      if ((this._loadingStream || this._offlineTrack) ? this._wantPlay : !audio.paused) this.pause();
      else this.play();
    },
    play() {
      if (!this.current) return this.emit('empty');
      this._wantPlay = true;
      if (this._loadingStream) return;
      if (!audio.src || audio.error || audio.dataset.trackId !== String(this.current.id)) {
        this._load(this.index, true, this._startAt);
      } else if (audio.paused) audio.play().catch(() => {});
    },
    pause() {
      this._cancelSource();
      this._wantPlay = false;
      this._setOfflineTrack(null);
      this._stopWatch();
      audio.pause();
    },

    async next(user = true) {
      if (!this.queue.length || (!user && this._waitingSource)) return;
      if (user) window.MyFlow?.skip();
      if (this.index < this.queue.length - 1) return this._load(this.index + 1, true);
      if (this.endless) {
        const token = this._loadToken;
        const seq = this._sourceSeq;
        await this._ensureBuffer();
        if (token !== this._loadToken || seq !== this._sourceSeq || (!user && !this._wantPlay)) return;
        if (this.index < this.queue.length - 1) return this._load(this.index + 1, true);
        return;
      }
      if (this.repeat === 'all' || user) return this._load(0, this.repeat === 'all' || user);
      this.pause();
      audio.currentTime = 0;
      this.emit('queue-finished');
    },

    prev() {
      if (!this.queue.length) return;
      if (this._position() > 3 || this.index === 0) {
        this._startAt = 0;
        if (audio.src && !this._restorePosition) audio.currentTime = 0;
        if (this.waitingForNetwork && this._wantPlay) return;
        if (audio.paused) this.play();
        return;
      }
      this.playAt(this.index - 1);
    },

    _position() {
      return this._loadingStream || this._restorePosition || !audio.src ? this._startAt : audio.currentTime;
    },
    seek(sec) {
      if (!this.current || !Number.isFinite(sec)) return;
      if (this._loadingStream || this._restorePosition || !audio.src) {
        const duration = this.current.duration || Infinity;
        this._startAt = Math.max(0, Math.min(duration - 0.25, sec));
        this.emit('seek', { time: this._startAt });
        return;
      }
      if (!isFinite(audio.duration)) return;
      audio.currentTime = Math.max(0, Math.min(audio.duration - 0.25, sec));
      this._time();
      this.emit('seek', { time: audio.currentTime });
    },
    seekRel(d) {
      this.seek(this._position() + d);
    },

    setVolume(v) {
      this.volume = Math.max(0, Math.min(1, v));
      if (this.volume > 0) this.muted = false;
      this._applyVolume();
      window.zvuk.settings.queue({ volume: this.volume });
    },
    toggleMute() {
      this.muted = !this.muted;
      this._applyVolume();
    },
    _applyVolume() {
      const v = this.muted ? 0 : this.volume * this.volume;
      if (AudioFX.ready) {
        audio.volume = 1;
        AudioFX.setVolume(v);
      } else audio.volume = v;
      this.emit('volume', { volume: this.volume, muted: this.muted });
    },

    toggleShuffle() {
      if (this.endless) {
        toast('В волне и радио треки и так подбираются по ходу', { iconName: 'sparkle' });
        return;
      }
      this.shuffle = !this.shuffle;
      window.zvuk.settings.set({ shuffle: this.shuffle });
      const cur = this.current;
      const next = this.queue.slice(this.index + 1).filter(t => this.isPlanned(t));
      const fixed = new Set(next);
      if (this.shuffle && this.queue.length > 1) {
        this.original = this.queue.slice();
        const rest = shuffleArr(this.queue.filter(t => t !== cur && !fixed.has(t)));
        this.queue = [cur, ...next, ...rest];
        this.index = 0;
      } else if (!this.shuffle && this.original) {
        this.queue = this.original.filter(t => !fixed.has(t));
        this.original = null;
        this.index = Math.max(0, this.queue.indexOf(cur));
        this.queue.splice(this.index + 1, 0, ...next);
      }
      this.emit('modes');
      this.emit('queue');
    },

    cycleRepeat() {
      this.repeat = this.repeat === 'off' ? 'all' : this.repeat === 'all' ? 'one' : 'off';
      window.zvuk.settings.set({ repeat: this.repeat });
      this.emit('modes');
    },

    setQuality(q) {
      this.quality = q;
      this._prefetch.clear();
      if (this.current && (audio.src || this._loadingStream)) {
        const pos = this._loadingStream || this._restorePosition ? this._startAt : audio.currentTime;
        const wasPlaying = this._loadingStream ? this._wantPlay : this.playing;
        this._load(this.index, wasPlaying, pos);
      }
    },

    // ---------- События audio ----------
    _state() {
      const t = this.current;
      document.body.classList.toggle('paused', audio.paused);
      this.emit('state', { playing: this.playing });
      if ('mediaSession' in navigator) navigator.mediaSession.playbackState = audio.paused ? 'paused' : 'playing';
      // Windows: кнопки на миниатюре и заголовок окна; Android: уведомление «Сейчас играет» и экран блокировки
      const d = audio.duration;
      window.zvuk.player.state({
        playing: this.playing,
        title: t?.title || '',
        artist: t ? artistsText(t.artists) : '',
        cover: t ? cover(t, 400) : '',
        position: audio.currentTime || 0,
        duration: isFinite(d) && d > 0 ? d : t?.duration || 0,
      });
    },
    get background() {
      return document.hidden || !!document.body?.classList.contains('win-hidden');
    },
    // URL следующей песни уже получен. Не мешаем текущему треку:
    // начинаем подготовку, только когда он уже практически целиком в буфере.
    // Если две ссылки не отдают данные, пробуем подготовить другой полный
    // поток этого же трека. Предпочтение пользователя никогда не перезаписываем.
    async _reserveStream(track, stream) {
      if (!stream?.url?.startsWith('http://zgs.localhost/s/') || stream.preview ||
          stream.isReserve || !['flac', 'high'].includes(stream.quality) || window.ZG_MOBILE ||
          navigator.onLine === false || navigator.connection?.saveData) return null;
      const quality = stream.quality === 'flac' ? 'high' : 'mid';
      const alt = await api('getStream', track.id, quality, true);
      if (!alt?.url || alt.preview || !(alt.quality === quality || alt.quality === 'mid')) return null;
      return { ...alt, isReserve: true };
    },

    async _prepareAudio() {
      if (this.repeat === 'one' || !this.playing || audio.seeking || this._loadingStream ||
          navigator.onLine === false || navigator.connection?.saveData || window.ZG_MOBILE) return;
      const next = this.queue[this.index + 1];
      const url = next && this._prefetch.get(next.id)?.url;
      if (!url?.startsWith('http://zgs.localhost/s/') || url === this._preparedUrl) return;
      this._preparedUrl = url;
      const token = this._loadToken;
      const quality = this.quality;
      const relevant = () => token === this._loadToken && quality === this.quality &&
        this.playing && !audio.seeking && this.repeat !== 'one' && next === this.queue[this.index + 1] &&
        audio.duration - audio.currentTime > 5 && navigator.onLine !== false && !navigator.connection?.saveData;
      try {
        if (await api('prepareNextAudio', url) || !relevant() || this._prefetch.get(next.id)?.url!==url || this._prefetch.get(next.id)?.original) return;
        // Один повтор с новой ссылкой до смены песни. Качество не понижаем.
        const fresh = await api('getStream', next.id, quality, true);
        if (!relevant() || !fresh?.url || fresh.preview || this._prefetch.get(next.id)?.url !== url) return;
        this._prefetch.set(next.id, fresh);
        this._preparedUrl = fresh.url;
        if (await api('prepareNextAudio', fresh.url) || !relevant()) return;
        const reserve = await this._reserveStream(next, fresh);
        if (!reserve || !relevant()) return;
        // Пробуем основной поток и при самом запуске. Резерв пригодится
        // только при ещё одном отказе. На медленной сети берём 384 КиБ.
        const ready = await api('prepareNextAudio', reserve.url, true);
        if (ready && relevant() && this._prefetch.get(next.id) === fresh) {
          this._prefetch.set(next.id, { ...fresh, reserve });
        }
      } catch {
        // Не прерываем воспроизведение. Обычная загрузка остаётся доступна.
      }
    },
    _lastPos: 0,
    _time() {
      const d = audio.duration;
      let buf = 0;
      try {
        if (audio.buffered.length) buf = audio.buffered.end(audio.buffered.length - 1) / (d || 1);
      } catch {}
      const left = d - audio.currentTime;
      if (left > 4 && left <= 25 && (1 - buf) * d <= 0.5) void this._prepareAudio();
      this.emit('time', { cur: audio.currentTime, dur: isFinite(d) ? d : this.current?.duration || 0, buf });
      const now = Math.floor(audio.currentTime);
      if (now !== this._lastPos && 'mediaSession' in navigator && isFinite(d) && d > 0) {
        this._lastPos = now;
        try {
          navigator.mediaSession.setPositionState({ duration: d, playbackRate: audio.playbackRate, position: Math.min(audio.currentTime, d) });
        } catch {}
      }
      if (this.index >= 0 && audio.currentTime > 15) this._ensureBuffer();
    },
    _ended() {
      // Годовая статистика завершает сессию до повтора или смены трека.
      this.emit('ended', { track: this.current });
      // Ритм-игра завершает счёт до автоматического перехода к следующей записи.
      if (!this.events.dispatchEvent(new Event('beforeAdvance', {cancelable:true}))) return;
      if (this._waitingSource) return;
      if (this.repeat === 'one') {
        audio.currentTime = 0;
        audio.play().catch(() => {});
        return;
      }
      this.next(false);
    },
    async _error() {
      const t = this.current;
      if (!t || !audio.src || this._loadingStream) return;
      const token = ++this._loadToken;
      // MEDIA_ERR_NETWORK возможна и при работающем API выдачи ссылок.
      const networkError = audio.error?.code === 2 ? { code: 'NETWORK' } : null;
      const failed = this.stream;
      const reserve = failed?.reserve;
      if (!this._restorePosition) this._startAt = audio.currentTime || 0;
      this._clearStream();
      if (failed?.original) {
        if(this._waitForNetwork(t))return;
        if(Originals.tryMirror(t,failed.syncKey))return this._load(this.index,this._wantPlay,this._startAt,0);
        if(Originals.synthetic(t.id)){
          toast('Запись из каталога сейчас недоступна',{error:true});
          this._skipAfterFailure(token,t,800);
          return;
        }
        Originals.failedSource(t);
        return this._load(this.index,this._wantPlay,this._startAt,0);
      }
      if (this._waitForNetwork(t, reserve ? null : networkError, this._networkDelay)) return;
      if (!failed?.isReserve) {
        const retry = !this._retried;
        this._retried = true;
        this._loadingStream = true;
        let s;
        try {
          s = reserve || (retry
            ? await window.zvuk.call('getStream', t.id, this.quality, true)
            : await this._reserveStream(t, failed));
        } catch (error) {
          if (token !== this._loadToken || t !== this.current) return;
          this._loadingStream = false;
          if (this._waitForNetwork(t, error)) return;
        }
        if (token !== this._loadToken || t !== this.current) return;
        this._loadingStream = false;
        if (s?.url) {
          this._attachStream(s, token, t);
          if (this._wantPlay) {
            try {
              await audio.play();
            } catch (e) {
              // Ошибки декодирования обрабатывает событие error самого audio.
              if (token === this._loadToken && e.name !== 'AbortError') console.warn(e);
            }
          } else this._state();
          this._scheduleNext(token, t);
          return;
        }
      }
      if (this._waitForNetwork(t)) return;
      toast(`Не удалось воспроизвести «${t.title}»`, { error: true });
      this._skipAfterFailure(token, t, 800);
    },

    // ---------- Медиаклавиши и системный виджет Windows ----------
    _setupMediaSession() {
      if (!('mediaSession' in navigator)) return;
      const ms = navigator.mediaSession;
      const h = (a, fn) => {
        try {
          ms.setActionHandler(a, fn);
        } catch {}
      };
      h('play', () => this.play());
      h('pause', () => this.pause());
      h('stop', () => this.pause());
      h('previoustrack', () => this.prev());
      h('nexttrack', () => this.next());
      h('seekbackward', (d) => this.seekRel(-(d.seekOffset || 10)));
      h('seekforward', (d) => this.seekRel(d.seekOffset || 10));
      h('seekto', (d) => this.seek(d.seekTime));
    },
    _mediaMeta(t) {
      if (!('mediaSession' in navigator) || !t) return;
      const src = t.release?.image?.src;
      navigator.mediaSession.metadata = new MediaMetadata({
        title: t.title,
        artist: artistsText(t.artists),
        album: t.release?.title || '',
        artwork: src ? [96, 192, 384, 512].map((s) => ({ src: img(src, s), sizes: `${s}x${s}`, type: 'image/jpeg' })) : [],
      });
    },

    // Снимок живёт только до закрытия уведомления. Ссылки на потоки не сохраняем.
    rememberSource() {
      if (!this.current) return null;
      const { source, index, shuffle, store } = this;
      const queue = this.queue.slice(), original = this.original?.slice() || null;
      const position = this._position(), play = this.playing || (this._loadingStream && this._wantPlay);
      return () => {
        if (store !== this.store) return;
        if (this.shuffle !== shuffle) {
          this.shuffle = shuffle;
          window.zvuk.settings.set({ shuffle });
        }
        this.cue(queue, index, position, source, original, [], play);
        this.emit('modes');
      };
    },

    // ---------- Сохранение между запусками ----------
    save() {
      return this.store?.save(this, slim);
    },
    async disconnect(clearSaved = true) {
      const store = this.store;
      this.store = null;
      this._sourceSeq++;
      this._loadToken++;
      this._loadingStream = this._fetching = false;
      this._prefetch.clear();
      this.pause();
      this.queue = [];
      this.index = -1;
      this.original = this.source = null;
      this._clearStream();
      this.emit('queue');
      if (clearSaved) await store?.logout();
    },
  };

  window.Player = Player;
})();
