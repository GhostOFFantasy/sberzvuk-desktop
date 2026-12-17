import assert from 'node:assert/strict';
import { Session, WINDOWS, GRACE } from '../src/renderer/resonance/session.js';
import { MusicClock, OutputLag } from '../src/renderer/resonance/clock.js';

const note = (t=5,lane=0,hold=0) => ({t,lane,hold});
const game = (...notes) => new Session({duration:12,lanes:4,notes});
assert.deepEqual(WINDOWS,[.055,.115,.185]);
for(const sign of [-1,1]){
  for(const [ms,grade] of [[0,0],[55,0],[56,1],[115,1],[116,2],[185,2],[186,3]]){
    const s=game(note());
    const t=5+sign*ms*.001;
    s.advance(t);
    assert.equal(s.hit(0,t),grade!==3);
    if(grade<3){
      assert.equal(s.counts[grade],1);
      assert.equal(s.last.tip,grade===0?'':sign<0?'Рано':'Поздно');
      assert(!s.hit(0,t+.001));
      s.advance(t+.3);
      assert.equal(s.counts[3],0);
    }
  }
}
// Запоздалый кадр не должен потерять событие, доставленное вовремя.
const delayed=game(note());
delayed.advance(5+WINDOWS[2]+GRACE-.001);
assert(delayed.hit(0,5.183));
const missed=game(note());
missed.advance(5+WINDOWS[2]+GRACE+.001);
assert.deepEqual(missed.counts,[0,0,0,1]);
assert(!missed.hit(0,5.18));
const chord=game(note(),note(5,2,.8),note(5.2));
assert(chord.hit(0,5.047));assert(chord.hit(2,5.05));
chord.release(0,5.098);assert(chord.hit(0,5.12));
chord.release(2,5.79);assert.equal(chord.releases,1);
assert.deepEqual(chord.counts,[2,1,0,0]);
const pair=game(note(),note(5.24));assert(pair.hit(0,5.16));
assert.deepEqual(pair.notes.map(n=>n.state),[0,2]);
// Поправка ввода меняет время оценки, но отсчёт вспышки начинается с удара.
const tap=game(note(5),note(5.085));
const start=performance.now();
assert(tap.hit(0,4.956));
tap.release(0,4.957);
assert(!tap.pressed[0]);
assert(tap.hit(0,5.085));
assert.equal(tap.combo,2);
assert.equal(tap.fx.length,2);
assert.equal(tap.fx[0].ms,-44);
assert.equal(tap.fx[1].ms,0);
assert(tap.fx.every(e=>e.shownAt>=start&&e.shownAt<=performance.now()));
assert(tap.fx[0].shownAt<=tap.fx[1].shownAt);
assert.equal(tap.last,tap.fx[1]);
const auto=game(note(5,2,.5));
assert(auto.hit(2,5));
auto.advance(5.61);
const total=auto.points;
assert.equal(auto.completed,1);
assert(auto.pressed[2]);
auto.release(2,5.62);
assert(!auto.pressed[2]);
assert.equal(auto.points,total);
// Крупные ступеньки позиции медиа не должны останавливать отрисовку.
for(const hz of [60,120,144]){
  const c=new MusicClock();
  let prev;
  for(let i=0;i<2*hz;i++){
    const ms=i*1000/hz,t=c.sample(ms,ms,Math.floor(ms/40)*.04,.21);
    if(i>0)assert(Math.abs((t-prev)*hz-1)<.07);
    assert(Math.abs(c.at(ms+3,0)-t-.003)<1e-6);
    prev=t;
  }
  assert(Math.abs(c.sample(2000,2000,8.5,.21)-8.29)<1e-6);
}
const lag=new OutputLag();
lag.reset(.21,0);
for(let ms=0;ms<2200;ms+=16)lag.sample(ms,()=>ms<320?.21:.061,true);
assert.equal(lag.value,.061);
lag.sample(2300,()=>.29,false);
assert.equal(lag.value,.061);
for(let ms=2400;ms<5400;ms+=100){
  const before=lag.value;
  lag.sample(ms,()=>.16,false);
  assert(Math.abs(lag.value-before)<.01);
}
assert(Math.abs(lag.value-.16)<.001);
console.log('Границы попаданий, опоздавшие события, повторы, аккорды, удержания и время кадра прошли проверку.');

