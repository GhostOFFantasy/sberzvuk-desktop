'use strict';
// node scripts/test-clip-edits.cjs
// Только числа из замеров на реальных клипах, без аудио, ссылок и данных профиля.
// Строка = начало в видео, длительность, затем позиции, темп и оценки двух пиков.
const assert = require('node:assert/strict');
const sync = require('../src/renderer/clip-sync.js');
const captures = require('./clip-measurements.json');
function replay(key) {
  return captures[key].map(([v, seconds, ...pairs]) => ({
    v, seconds, cands: pairs.map(([pos, rate, score]) => ({ off: v - (pos + 0.015) * rate, rate, score })),
  }));
}
function check(model, track, video, tolerance = 0.040) {
  const actual = sync.position(model, track);
  assert.ok(Math.abs(actual - video) < tolerance, `t=${track} got ${actual}, expected ${video}`);
}

const steady = sync.resolve(replay('steady'));
assert.equal(steady.rate, 1);
check(steady, 200, 202.82);

const drift = replay('drift');
assert.equal(sync.resolve(drift.slice(0, 2)), null);
const adjusted = sync.resolve(drift);
assert.ok(adjusted.rate < 0.998 && adjusted.rate > 0.997);
check(adjusted, 183.72, 183.24);

const cut = sync.resolve(replay('insert'));
assert.equal(cut.sections.length, 2);
assert.ok(cut.sections.every(s => s.rate === 1));
check(cut, 40, 62.64);
check(cut, 173, 198.23);

const chapters = sync.resolve(replay('dialogue'));
assert.equal(chapters.sections.length, 3);
check(chapters, 65, 231.28);
check(chapters, 120, 387.68);
check(chapters, 175, 502.61);
assert.ok(chapters.sections[1].uncertainty > 0);
const overlap = sync.resolve(replay('overlap'));
assert.equal(overlap.sections.length, 3);
assert.ok(overlap.sections[2].uncertainty >= 0);
assert.equal(sync.resolve(replay('montage')), null);
assert.equal(sync.resolve(replay('reordered')), null);

const scan = new sync.Survey(221, 570, 0);
for (const s of replay('dialogue')) {
  const step = scan.next();
  if (!step) break;
  assert.ok(step.target >= 0 && step.target < 570 && step.index <= 10);
  scan.add(s);
}
assert.equal(scan.result?.sections.length, 3);
const weak = new sync.Survey(210, 220, 10);
assert.equal(weak.next().seconds, 2);
weak.add({ v: 50, seconds: 2, cands: [{ off: 5, rate: 1, score: .86 }, { off: 25, rate: 1, score: .85 }] });
assert.equal(weak.next().seconds, 4);

// Шкала после перемотки. Пара сообщений и зависший таймер ничего не доказывают.
const points = Array.from({ length: 8 }, (_, i) => [10000 + i * 250, 41 + i / 4]);
assert.equal(sync.measurementClock(points.slice(0, 2), 10000, 12000), null);
assert.equal(sync.measurementClock(points.map(([t]) => [t, 41]), 10000, 12000), null);
assert.equal(sync.measurementClock(points, 10000, 12000).value, 41);
// Проверяем поправку следующей перемотки и её устойчивость к буферизации.
const lead = sync.seekLead(0, { drift: -0.046, deviation: 0.006 });
assert.equal(lead, 0.046);
assert.equal(sync.seekLead(lead, { drift: 0, deviation: 0.003 }), lead);
assert.equal(sync.seekLead(lead, { drift: -0.287, deviation: 0.005 }), lead);
assert.equal(sync.seekLead(lead, { drift: -0.050, deviation: 0.040 }), lead);
assert.equal(sync.seekLead(lead, { drift: 0.050, deviation: 0.004 }), 0);
assert.equal(sync.seekLead(0, { drift: -0.12, deviation: 0.004 }), 0.095);

// При очень длинной паузе начинаем с краёв, на уже проверенную точку не возвращаемся.
const edges = new sync.Survey(221, 570, 0);
edges.result = chapters;
const left = edges.next(), right = edges.next();
assert.ok(left.refine && right.refine);
assert.ok(left.target < chapters.sections[1].start + chapters.sections[0].offset - 5);
assert.ok(right.target > chapters.sections[1].start + chapters.sections[1].offset + 5);
assert.equal(edges.next(), null);

// Запоздалый старт YouTube. Одного кадра, зависшего счётчика или
// сообщений до последней перемотки недостаточно для новой команды.
const tick = [[10150, 40.15], [10400, 40.4], [10650, 40.65]];
assert.equal(sync.lateSeek(tick, 10700, 10100, 41.624), true);
assert.equal(sync.lateSeek(tick, 10700, 10100, 40.99), true);
assert.equal(sync.lateSeek(tick, 10700, 10100, 40.76), false);
assert.equal(sync.lateSeek(tick, 10700, 10200, 42), false);
assert.equal(sync.lateSeek(tick, 11100, 10100, 42), false);
assert.equal(sync.lateSeek(tick.map(([t]) => [t, 40]), 10700, 10100, 42), false);
assert.equal(sync.lateSeek(tick, 10700, 10100, 40.35), false);
console.log('OK: six clips, overlap, independent tempo check, dialogue, ambiguity and clock stability');
