'use strict';
// Очередь хранится отдельно от маленькой синхронной отметки позиции.
// Незавершённая транзакция не заменяет последнюю целую очередь.
(() => {
  const legacy = 'zg.queue.v1';
  const positionKey = owner => 'zg.position.v2.' + owner;
  let database;

  function open() {
    if (!database) {
      database = new Promise((resolve, reject) => {
        const request = indexedDB.open('zg-playback', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('queues');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          db.onversionchange = () => { db.close(); database = null; };
          resolve(db);
        };
      }).catch(e => { database = null; throw e; });
    }
    return database;
  }

  async function access(owner, mode, value) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('queues', mode === 'get' ? 'readonly' : 'readwrite');
      const store = tx.objectStore('queues');
      const req = mode === 'put' ? store.put(value, owner) : store[mode](owner);
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error);
    });
  }

  function read(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  }

  function valid(data) {
    return Array.isArray(data?.queue) && data.queue.every(t => t?.id != null)
      && Number.isInteger(data.index) && data.index >= 0 && data.index < data.queue.length;
  }

  function decode(data, owner) {
    if (!valid(data)) return null;
    const mark = read(positionKey(owner));
    if (Number.isInteger(mark?.index)) mark.index -= data.offset || 0;
    if (data.revision && mark?.revision === data.revision && Number.isInteger(mark.index)
        && mark.index >= 0 && mark.index < data.queue.length) {
      data.index = mark.index;
      data.pos = mark.pos;
    }
    if (!Number.isFinite(data.pos) || data.pos < 0) data.pos = 0;
    const order = data.order;
    data.original = Array.isArray(order) && order.length === data.queue.length
      && new Set(order).size === order.length && order.every(i => Number.isInteger(i) && i >= 0 && i < order.length)
      ? order.map(i => data.queue[i]) : null;
    return data;
  }

  class QueueStore {
    constructor(owner) {
      this.owner = owner;
      this.last = null;
    }

    async restore() {
      const owner = this.owner;
      if (!owner) return null;
      let saved;
      try { saved = await access(owner, 'get'); } catch { this.warn(); }
      if (saved) {
        const decoded = decode(saved, owner);
        if (decoded) return decoded;
        this.warn();
      }
      // В v1 не было владельца. Закрепляем старую очередь за первым профилем при обновлении.
      try {
        const data = read(legacy);
        if (!valid(data)) return null;
        const key = legacy + '.owner';
        if (!localStorage.getItem(key)) localStorage.setItem(key, owner);
        return localStorage.getItem(key) === owner ? decode(data, owner) : null;
      } catch { return null; }
    }

    warn() {
      if (this.warned) return;
      this.warned = true;
      toast('Хранилище очереди недоступно. После перезапуска возможна потеря изменений.', { error: true });
    }

    mark(player) {
      const last = this.last;
      if (!this.owner || !last || last.queue[player.index] !== player.current || player.index < last.offset) return;
      // Заголовок аудио уже может быть доступен до обработки loadedmetadata.
      // В этот момент currentTime ещё нулевой, а точка продолжения уже известна.
      const pos = player._position();
      const mark = { revision: last.revision, index: player.index, pos: pos || 0 };
      last.mark = mark;
      if (last.committed) this.writeMark(mark);
    }

    writeMark(mark) {
      try { localStorage.setItem(positionKey(this.owner), JSON.stringify(mark)); } catch { this.warn(); }
    }

    async save(player, slim) {
      const owner = this.owner;
      if (!owner || !player.current) return;
      const last = this.last;
      const same = last && player.index >= last.offset && last.seq === player._sourceSeq && last.priorityVersion === player._priorityVersion && last.shuffle === player.shuffle
        && last.queue.length === player.queue.length && last.queue.every((t, i) => player.queue[i] === t);
      if (same) {
        this.mark(player);
        return last.pending;
      }

      const queue = player.queue.slice();
      const revision = crypto.randomUUID();
      // У волны ограничиваем только сохраняемую историю. Для конечных списков сохраняем всё.
      const offset = player.endless ? Math.max(0, player.index - 200) : 0;
      const state = this.last = { revision, queue, offset, seq: player._sourceSeq, priorityVersion: player._priorityVersion, shuffle: player.shuffle };
      this.mark(player);
      const tracks = offset ? queue.slice(offset) : queue;
      const positions = player.original && !offset ? new Map(queue.map((t, i) => [t, i])) : null;
      const source = player.source;
      const data = {
        revision, queue: tracks.map(slim), index: player.index - offset, offset,
        pos: state.mark.pos,
        priority: tracks.reduce((result,t,i) => {
          if (player.isPlanned(t)) result.push(i);
          return result;
        }, []),
        shuffle: player.shuffle, order: positions ? player.original.map(t => positions.get(t)) : null,
        source: source && { kind: source.kind, title: source.title, params: source.params || null,
          collectionKey: source.collectionKey || null, originKey: source.originKey || null,
          trackPageKey: source.trackPageKey || null },
      };
      state.pending = access(owner, 'put', data).then(() => {
        if (this.last !== state) return;
        state.committed = true;
        this.writeMark(state.mark);
      }).catch(() => {
        if (this.last === state) { this.last = null; this.warn(); }
      });
      return state.pending;
    }

    async logout() {
      const owner = this.owner;
      this.owner = null;
      this.last = null;
      if (!owner) return;
      try {
        localStorage.removeItem(positionKey(owner));
        // До завершения переноса очередь v1 может принадлежать другому профилю.
        const legacyOwner = localStorage.getItem(legacy + '.owner');
        if (!legacyOwner || legacyOwner === owner) {
          localStorage.removeItem(legacy);
          localStorage.removeItem(legacy + '.owner');
        }
      } catch { this.warn(); }
      try { await access(owner, 'delete'); } catch { this.warn(); }
    }
  }

  window.QueueStore = QueueStore;
})();
