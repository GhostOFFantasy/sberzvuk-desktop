'use strict';
// node scripts/test-clip-sync.cjs
const assert = require('node:assert/strict');
const sync = require('../src/renderer/clip-sync.js');
const shot = (t, offset, score = .92, rate = 1) => ({
  v: t * rate + offset, cands: [{ off: offset, score, rate }],
});
const near = (a, b, e = .001) => assert.ok(Math.abs(a - b) < e, `${a} != ${b}`);
const existing = sync.selfTest();
assert.ok(existing.ok);
const gap = sync.videoGap;
assert.equal(gap({offset: .7}, 9.2, 10, 30), null);
assert.deepEqual(gap({offset: .7}, 9.3, 10, 30), { kind: 'after', time: 0 });
assert.deepEqual(gap({offset: -5}, 1, 10, 30), { kind: 'before', time: 5.01 });
assert.deepEqual(gap({offset: -35}, 1, 10, 30), { kind: 'none', time: null });
assert.equal(gap({offset: 0}, 15, Infinity, 30), null);
const cut = {offset: -1, sections: [
  {start: 0, rate: 1.01, offset: -2.02, until: 8},
  {start: 11, rate: .99, offset: -1}
]};
assert.deepEqual(gap(cut, 8, 15, 30), {kind:'between',time:11.01});
assert.equal(gap(cut, 11.01, 15, 30), null);
assert.deepEqual(gap(cut, 21, 15, 30), {kind:'after',time:2.01});
const contradictory = [shot(51, 3), shot(115, 11), shot(87, 3)];
assert.equal(sync.decide(contradictory), null);
assert.equal(sync.buildMap(contradictory), null);
assert.equal(sync.buildMap([shot(12, 3), shot(13, 3)]), null);
assert.equal(sync.buildMap([shot(12, 3), shot(40, 3), shot(85, 9)]), null);
const edits = [shot(10, 3), shot(50, 3), shot(70, 11), shot(119, 11)];
assert.equal(sync.decide(edits), null);
const map = sync.buildMap(edits.slice().reverse());
assert.equal(map.sections.length, 2);
near(sync.position(map, 59), 62);
near(sync.position(map, 60), 71);
near(sync.position(map, 2), 5);
near(sync.position(JSON.parse(JSON.stringify(map)), 101), 112);
const shortened = sync.buildMap([shot(12, 3), shot(40, 3), shot(80, -7), shot(99, -7)]);
near(sync.position(shortened, 54), 57);
near(sync.position(shortened, 57), -1);
near(sync.position(shortened, 65), 58);
const tempo = sync.buildMap([shot(10, 3, .92, .99), shot(99, 3.01, .93, .99), shot(130, 3, .94, .99)]);
near(sync.position(tempo, 154), 154 * .99 + 3, .025);
assert.ok(sync.reliableShort(shot(20, 3)));
assert.ok(!sync.reliableShort(shot(20, 3, .49)));
const chorus = shot(30, 2);
chorus.cands.push({ off: 62, score: .88, rate: 1 });
assert.ok(!sync.reliableShort(chorus));
assert.equal(sync.buildMap([chorus, shot(104, 2)]), null);
assert.equal(sync.decide([shot(10, 3), shot(35, 3), shot(86, 24, .21)]).n, 2);
near(sync.position({ offset: 1.5 }, 40), 41.5);
console.log(`OK: ${existing.tests.length} existing checks, conflicts, inserts, cuts, seek, tempo, chorus, old cache`);
