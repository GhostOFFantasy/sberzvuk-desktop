import assert from 'node:assert/strict';
import {suspension} from '../src/renderer/resonance/inertia.js';

const path=t=>.057*Math.sin(5.6*t)+.024*Math.sin(11.9*t+.15);
function dance(fps,hz,drag,limit){
  const step=suspension(hz,drag,limit),frames=[];
  for(let i=0;i<=fps*8;i++){
    const t=i/fps,y=step(t,path(t));
    assert(Number.isFinite(y)&&Math.abs(y)<=limit);
    assert.equal(step(t,path(t)),y,'Смещение на паузе');
    if(i%(fps/6)===0&&t>=.5)frames.push(y);
  }
  assert.equal(step(1.7,.1),0,'Перемотка назад');
  assert.equal(step(1.71,.12),0,'Начальная скорость');
  assert.equal(step(1.72,.05,true),0,'Сброс на смене режима');
  assert.equal(step(4.02,-.5),0,'Разрыв транспорта');
  for(let i=1;i<200;i++){
    const result=step(4.02+i/60,-.5+.01*i);
    assert(Math.abs(result)<1e-10,'Инерция при постоянной скорости');
  }
  return frames;
}
for(const [hz,drag,limit] of [[3.65,.79,.012],[4.42,.84,.009]]){
  const reference=dance(144,hz,drag,limit);
  assert(Math.max(...reference)>.002);
  for(const fps of [30,60,120]){
    const displacement=dance(fps,hz,drag,limit);
    const error=1000*Math.max(...displacement.map((x,i)=>Math.abs(x-reference[i])));
    console.log(hz,'Гц, частота кадров',fps,'отклонение от 144 кадров/с, мм',error.toFixed(3));
    assert(error<1.6);
  }
}
