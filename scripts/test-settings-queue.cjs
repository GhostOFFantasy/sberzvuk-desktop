// Запуск из корня проекта: node --test scripts/test-settings-queue.cjs
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../src/renderer/bridge.js'), 'utf8');

function createBridge() {
  const timers = new Map(), writes = [];
  let id = 0;
  function invoke(command, {patch}) {
    assert.equal(command, 'settings_set');
    return new Promise((resolve, reject) => writes.push({patch: structuredClone(patch), resolve, reject}));
  }
  const window = { __TAURI__: {core: {invoke}, event: {}}, addEventListener() {} };
  vm.runInNewContext(source, {
    window, document: {addEventListener() {}}, console,
    innerWidth: 1360, innerHeight: 880, devicePixelRatio: 1.5,
    setTimeout(fn) { timers.set(++id, fn); return id; },
    clearTimeout(key) { timers.delete(key); },
  });
  return {settings: window.zvuk.settings, writes, timers};
}

test('серия изменений сохраняет последнее значение каждого параметра', async () => {
  const {settings, writes, timers} = createBridge();
  for (let n = 0; n < 100; n++) settings.queue({volume: n / 100});
  settings.queue({custom: {radius: 16}});
  settings.queue({eq: {enabled: true}});
  assert.equal(writes.length, 0);
  assert.equal(timers.size, 1);
  [...timers.values()][0]();
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].patch, {volume: .99, custom: {radius: 16}, eq: {enabled: true}});
  writes[0].resolve();
  await settings.flush();
  assert.equal(writes.length, 1);
});

test('немедленное сохранение забирает очередь и имеет приоритет', async () => {
  const {settings, writes, timers} = createBridge();
  settings.queue({volume: .5, viz: {style: 'waves'}});
  const done = settings.set({volume: 0, shuffle: false});
  assert.equal(timers.size, 0);
  assert.deepEqual(writes[0].patch, {volume: 0, viz: {style: 'waves'}, shuffle: false});
  writes[0].resolve();
  await done;
});

test('закрытие ждёт записи, уже отправленные в Tauri, и оставшиеся изменения', async () => {
  const {settings, writes, timers} = createBridge();
  const first = settings.set({repeat: 'one'});
  settings.queue({volume: .37});
  let closed = false;
  const done = settings.flush().then(() => { closed = true; });
  assert.equal(timers.size, 0);
  assert.equal(writes.length, 2);
  assert.equal(writes[1].patch.volume, .37);
  writes[1].resolve();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(closed, false);
  writes[0].resolve();
  await Promise.all([first, done]);
  assert.equal(closed, true);
});

test('ошибка одной записи не блокирует последующие сохранения', async () => {
  const {settings, writes} = createBridge();
  settings.queue({volume: .2});
  const first = settings.flush();
  writes[0].reject(new Error('storage error'));
  await assert.rejects(first, /storage error/);
  settings.queue({volume: .3});
  const next = settings.flush();
  assert.deepEqual(writes[1].patch, {volume: .3});
  writes[1].resolve();
  await next;
});
