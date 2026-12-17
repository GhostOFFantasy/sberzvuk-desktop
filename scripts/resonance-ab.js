// Три оригинальные восьмитактовые миниатюры. Ноты эталона расставлены независимо от DSP.
function sample(ix) {
 const patterns=[
  ['0-2-1-2-','0-2-1-32','0-2-1-2-','0-2-12-3'],
  ['1-2-3-2-','0--1-23-','1-2-3-2-','0--1-2--'],
  ['0-2-01-2','0-2-3-2-','0-2-01-2','0-23-210']
 ];
 const pitches=[[40,45,36,43],[45,41,48,43],[38,41,36,43]],manual=[];
 let t=.7,seed=98;
 const b=new Float32Array(23*16000);
 function synth(at,f,kind,vol,duration){
   const begin=Math.floor(at*16000);
   for(let i=0;i<duration*16000;i++){
     seed=(1664525*seed+1013904223)>>>0;
     const u=i/16000,w=Math.PI*2*u,r=seed/2147483648-1;
     const amp=Math.min(1,u*190)*Math.min(1,(duration-u)*24);
     let v=0;
     if(kind===0)v=Math.sin(w*49-6*Math.exp(-42*u))*Math.exp(-u*15);
     if(kind===1)v=(Math.sin(w*174)*.5+r*.9)*Math.exp(-u*25);
     if(kind===2)v=r*Math.exp(-u*65);
     if(kind===3)v=(Math.sin(w*f+.68*Math.sin(w*f*2)*Math.exp(-u*23))+.23*Math.sin(w*f*3.01))*Math.exp(-u*7);
     if(kind===4)v=(Math.sin(w*f)+.36*Math.sin(w*f*1.996))*(.32+.68*Math.min(1,5*u))*Math.exp(-u*1.45);
     b[begin+i]+=v*amp*vol;
   }
 }
 for(let bar=0;bar<8;bar++){
  const dt=30/[122,94,bar<4?102:148][ix],root=pitches[ix][bar%4];
  const hz=n=>440*Math.pow(2,(root+n-69)/12);
  for(const s of [0,7,15])synth(t,hz(s),4,.072,dt*7.9);
  for(let j=0;j<8;j++){
    const at=t+dt*j+(ix===1&&j%2?.052:0);
    const lane=patterns[ix][bar%4][j];
    if(lane!=='-')manual.push({lane:+lane,t:at,hold:0,strength:.8});
    if(j%4===0)synth(at,50,0,ix===1?.16:.61,.28);
    if(j%4===2)synth(at,100,1,ix===1?.08:.37,.23);
    if(j%2===1&&ix!==1)synth(at,0,2,.105,.085);
    if(lane!=='-'){
      const f=hz([0,5,7,12][lane]+(ix===1?12:0));
      synth(at,f,3,ix===1?.38:.31,dt*1.75);
      synth(at+.75*dt,f*2,3,.046,dt*1.3);
    }
  }
  t+=dt*8;
 }
 const buf=b.slice(0,Math.ceil((t+.26)*16000));
 for(let j=0;j<buf.length;j++)buf[j]=Math.tanh(buf[j]*1.35);
 const data=analyze(buf),auto=compose(data,1);
 return {buf,auto,ref:{...auto,notes:manual}};
}
const el=q=>document.querySelector(q), stage=renderer(el('#bg'),el('#road'));
let ac,src,round,at=0,recordings=[],index=0,part=0,view='select',choice,points=[],lastFrame=0;
const names=['Огни города','Синяя комната','Перелом'];
function home(){
 view='select';
 el('main').hidden=false;el('header').hidden=true;
 el('main').innerHTML='<small>РЕЗОНАНС　 /　 СЛЕПОЕ СРАВНЕНИЕ</small><h1>Партия на слух</h1><p>Три фрагмента, по две разметки в случайном порядке. В каждом сравнении музыка одна и та же. Один рисунок задан вручную, второй создал движок. Выбирай по ощущению ритма и удобству нажатий.</p><p><b>D　 F　 J　 K</b>　 ·　 Нажимай, когда нота пересекает линию. Длинные ноты держи. Пробел прерывает выступление.</p><button id="begin">Начать сравнение　 ▶</button>';
 el('#begin').onclick=()=>{points=[];index=0;prepareAB()};
}
function prepareAB(){
 choice=crypto.getRandomValues(new Uint8Array(1))[0]%2;
 recordings[index]??=sample(index);
 begin(0);
}
function begin(i){
 part=i;view='play';
 el('main').hidden=true;el('header').hidden=false;
 ac??=new AudioContext();ac.resume();
 const {buf,auto,ref}=recordings[index];
 const b=ac.createBuffer(1,buf.length,16000);b.copyToChannel(buf,0);
 src=ac.createBufferSource();src.buffer=b;
 const gain=ac.createGain();gain.gain.value=.5;src.connect(gain);gain.connect(ac.destination);
 round=new Session(i===choice?auto:ref);
 at=ac.currentTime+1.65;src.start(at);src.onended=()=>{const finished=src;setTimeout(()=>{if(src===finished)choose()},1000*(ac.outputLatency||0)+130)};
 el('#track').textContent=(index+1)+' / 3　'+names[index]+'　 ·　 '+(part?'Б':'А');
}
function choose(){
 if(view!=='play')return;
 src.onended=null;src.stop();view='choice';el('header').hidden=true;el('main').hidden=false;
 el('main').innerHTML='<small>ФРАГМЕНТ '+(index+1)+' / 3</small><h1>'+names[index]+'</h1>'+(part?'<p>С какой партией музыка ощущалась естественнее?</p><button data-rate="0">А</button> <button data-rate="1">Б</button> <button data-rate="2">Одинаково</button><p><button id="both">Повторить пару</button></p>':'<p>Порядок останется тем же при повторе.</p><button id="next">Сыграть Б　 ▶</button> <button id="both">Повторить А</button>');
 if(el('#next'))el('#next').onclick=()=>begin(1);
 el('#both').onclick=()=>begin(0);
 for(const button of document.querySelectorAll('[data-rate]'))button.onclick=()=>{
  const value=Number(button.dataset.rate);
  points.push('<p><b>'+names[index]+'</b>　 ·　 Алгоритм '+(choice?'Б':'А')+'<br>Выбор — '+(value===2?'одинаково':value===choice?'автоматическая партия':'ручная партия')+'</p>');
  if(++index<3)prepareAB();
  else{
   el('main').innerHTML='<small>РЕЗУЛЬТАТ</small><h1>Что звучало лучше</h1>'+points.join('')+'<p>Это оценка трёх примеров. Ответы остаются здесь.</p><button id="restart">Сначала</button>';
   const details=document.createElement('details');
   details.innerHTML='<summary>Сравнить моменты нажатий</summary><p>Совпадением считается начало ноты в пределах 45 мс от ручной отметки. Клавиша и удержание могут отличаться.</p>';
   recordings.forEach(({ref,auto},i)=>{
     const hits=ref.notes.filter(a=>auto.notes.some(b=>Math.abs(a.t-b.t)<=.045)).length;
     details.innerHTML+='<p><b>'+names[i]+'</b><br>Совпадений '+hits+' из '+ref.notes.length+' · дополнительных нот '+(auto.notes.length-hits)+'</p>';
   });
   el('main').insertBefore(details,el('#restart'));
   el('#restart').onclick=home;
  }
 };
}
const now=()=>ac.currentTime-at-(ac.outputLatency||0);
function loop(ms){
 if(view==='play'){
   const t=now();round.advance(t);stage.frame(ms,t,round,1,'play');
   el('#score').textContent=round.points+'　 /　 ×'+round.multi;
 }else if(ms-lastFrame>50){stage.frame(ms,0,null,1,'menu');lastFrame=ms}
 requestAnimationFrame(loop);
}
for(const type of ['keydown','keyup'])window.addEventListener(type,e=>{
 if(e.repeat||view!=='play')return;
 const k=keys.indexOf(e.code);
 if(k>=0&&k<4){if(type==='keydown')round.hit(k,now());else round.release(k,now())}
 if(type==='keydown'&&e.code==='Space'){e.preventDefault();choose()}
});
home();requestAnimationFrame(loop);


