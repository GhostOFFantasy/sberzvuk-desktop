// node scripts/test-resonance-guide.mjs
// Запуск игры не требует холста для звуковой подсказки.
import assert from 'node:assert/strict';
import {guide} from '../src/renderer/resonance/guide.js';

const cue=guide();
assert.equal(typeof cue.clear,'function');
assert.equal(typeof cue.schedule,'function');
cue.clear();

const started=[],stopped=[];
const param={setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}};
const ctx={
  state:'running',currentTime:7,
  createOscillator(){
    const node={frequency:param,connect(){},disconnect(){},
      start(t){started.push(t)},stop(t){if(t===undefined)stopped.push(this)}};
    return node;
  },
  createGain(){return {gain:param,connect(){},disconnect(){}}}
};
const track={notes:[{t:.5},{t:1.04},{t:1.04},{t:1.12},{t:1.3}]};
const before=globalThis.window;
try{
  globalThis.window={AudioFX:{ctx,vol:{}}};
  cue.schedule(track,1,0,1);
  assert.equal(started.length,2,'Аккорд должен звучать один раз');
  assert.ok(Math.abs(started[0]-7.04)<1e-6);
  cue.schedule(track,1.02,0,1);
  assert.equal(started.length,2,'Повторный кадр не дублирует подсказки');
  cue.clear();
  assert.equal(stopped.length,2);
  cue.clear();
  assert.equal(stopped.length,2);
  cue.schedule(track,1,0,1);
  assert.equal(started.length,4,'После паузы можно запустить партию заново');
  cue.clear();
}finally{
  if(before===undefined)delete globalThis.window;
  else globalThis.window=before;
}
console.log('Расписание, пауза и повторный запуск проверены.');
