'use strict';
// node scripts/test-recap.cjs
// Run the actual summary and film composer against a local, unordered history.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const context = vm.createContext({ Views: {}, console, Intl, Date, document: { addEventListener() {} }, addEventListener() {} });
context.window = context;
for (const name of ['util.js','recap.js','nova-issue.js','recap-film.js']) {
  const file = path.resolve(__dirname, '../src/renderer', name);
  vm.runInContext(fs.readFileSync(file, 'utf8'), context, {filename: file});
}
const { summarize, moments } = context.Recap._test;
const { compose } = context.RecapFilm;
const ms = (month,day,hour=12) => new Date(2026,month-1,day,hour).getTime();
const period = {startMs:ms(1,1,0),endMs:ms(12,1,0),actualStartMs:ms(1,1),actualEndMs:ms(11,30)};
const event = (id,playedMs,props={}) => ({
  playedMs, sources:['zvuk'],track:{
    id, title:'Трек '+id, duration:160,
    artists:[{id,title:'Артист '+id}],release:{id,title:'Релиз '+id},...props
  }
});
function build(events,extra={}) {
  const data = {year:2026,period,events,...extra};
  const stats = summarize(data);
  const t = moments(stats);
  if (!stats.plays) return {stats,t};
  const film = compose(data,stats,t);
  let length=0;
  for (const scene of film.scenes) {
    assert.equal(scene.start,length);
    assert.ok(scene.track?.id);
    assert.ok(scene.seconds>0);
    length+=scene.seconds;
    if (scene.quiz) {
      assert.equal(new Set(scene.quiz.options).size,3);
      assert.ok(scene.quiz.options[scene.quiz.answer]);
      if(scene.quiz.blind) assert.equal(scene.quiz.options[scene.quiz.answer],scene.track.title);
    }
  }
  assert.equal(length,film.duration);
  assert.equal(film.scenes[0].kind,'intro');
  assert.equal(film.scenes.at(-1).kind,'end');
  assert.equal(new Set(film.scenes.map(s=>s.chapter)).size,film.links.length);
  for(const link of film.links) assert.ok(film.scenes[link.index]);
  return {stats,t,film};
}

assert.equal(build([{playedMs:1},{track:{id:123},playedMs:null}]).stats.plays,0);
const sparse = build([{track:{id:1},playedMs:ms(1,11)}]);
assert.equal(sparse.stats.exactEvents,0);
assert.ok(!sparse.film.scenes.some(x=>x.quiz || x.kind==='person'));
assert.ok(sparse.film.duration < 90);
const reverse = [event(1,ms(5,2)),event(1,ms(5,2,9)),event(1,ms(1,1)),event(2,ms(4,1),{duration:null})];
const sorted = build(reverse);
assert.equal(sorted.t.first.playedMs,ms(1,1));
assert.equal(sorted.t.last.playedMs,ms(5,2));
assert.equal(reverse[0].playedMs,ms(5,2));
assert.equal(sorted.t.comeback.gap,121);
assert.equal(sorted.t.replay.count,2);
assert.equal(sorted.t.months.get('2026-05').count,2);
assert.equal(sorted.stats.avgTrackSec,160);
assert.equal(sorted.stats.monthRows.length,11);
assert.equal(sorted.stats.topDay[0],'2026-05-02');
assert.equal(sorted.stats.durationSamples,3);
assert.equal(sorted.stats.playlist.length,2);

const tie = build([event(1,ms(3,1,0)),event(2,ms(3,2,6)),event(3,ms(3,3,12))]);
assert.ok(!tie.film.scenes.some(s=>s.quiz));
const history = Array.from({length:320},(_,i)=>({
  ...event(i%3===0 ? 1 : i%5===0 ? 2 : i%7===0 ? 3 : 4+i%82,ms(1,1+i,i%6===0 ? 6 : 21)),
  listenedMs:85000,sources:['zvuk','app']
}));
const full = build(history,{genres:{1:['Rock'],2:['Pop']}});
assert.equal(full.stats.playlist.length,50);
assert.equal(full.stats.longestStreak,320);
assert.equal(full.stats.exactMs,320*85000);
assert.equal(full.stats.matchedEvents,320);
assert.equal(full.stats.plays,320);
assert.equal(full.film.links.length,6);
assert.ok(full.film.links.some(l=>l.name==='Сторона А'));
assert.ok(full.film.links.some(l=>l.name==='Сторона Б'));
assert.equal(full.film.release.hit,full.stats.topTrack.track.title);
assert.equal(full.film.release.mini,false);
assert.equal(sparse.film.release.mini,true);
assert.equal(sparse.film.release.discoveries.length,0);
assert.ok(full.film.duration>=300);
assert.equal(full.film.scenes.filter(s=>s.quiz).length,4);
assert.equal(full.film.scenes.filter(s=>s.kind==='season').length,4);
assert.equal(full.film.scenes.find(s=>s.rank===1).track.id,1);
const sameName = build(history.map(e=>({...e,track:{...e.track,title:'Одинаковое название'}})));
assert.ok(!sameName.film.scenes.some(s=>s.quiz?.blind));
const next = build([event(1,ms(12,7)),event(2,new Date(2027,0,1).getTime())],
  {year:2027,period:{startMs:ms(12,1,0),endMs:new Date(2027,11,1).getTime(),current:true}});
assert.equal(next.stats.monthRows.length,12);
assert.equal(next.t.seasons.size,1);
assert.equal(next.stats.monthRows[0].key,'2026-12');
assert.equal(next.stats.monthRows.at(-1).key,'2027-11');
console.log('Annual recap OK. Empty, sparse, reverse, tie, full, ambiguous and cross-year histories passed.');

