'use strict';
const assert=require('node:assert/strict');
require('../src/renderer/verse-core.js');
require('../src/renderer/verse-align.js');
const {parse,timeline,indexAt}=VerseCore;
const timed=(s,d=40,a=null,m='auto')=>timeline(parse({text:s}),d,a,m).lines;
const enhanced='[00:04.000]<00:04.000>Лёд <00:04.45>под <00:04.97>ногами<00:06.60>\n[00:15,20]Другая строка';
let a=timed(enhanced);
assert.deepEqual(a.map(l=>l.kind||'gap'),['gap','source','gap','estimate','gap']);
assert.equal(a[1].words[1].text,'под ');
assert.equal(a[2].t,6.6);
assert.equal(indexAt(a,6.599),1);
assert.equal(indexAt(a,6.6),2);
assert.equal(indexAt(a,15.2),3);
assert.equal(indexAt(a,.01),0);
assert.equal(a.at(-1).final,true);
assert.equal(timed(enhanced,40,null,'line')[1].kind,'line');
assert.equal(parse({text:'[ar:today]\nfoo\nbar'}).synced,false);
assert.equal(parse({text:'[00:03.5]Лишь одна'}).synced,true);
assert.equal(parse({text:'[offset:400]\n[00:05]A'}).lines[0].t,4.6);
assert.equal(parse({text:'[00:01][00:11]Здесь'}).lines.length,2);
assert.equal(timed('[00:00]Два\n[00:02.30]\n[00:04.50]Следом')[0].end,2.3);
assert.equal(timed('[00:00]Два\n[00:02.30]\n[00:04.50]Следом')[0].dim,true);
assert.equal(timed('[00:00]Два\n[00:02.30]\n[00:03]Следом')[0].dim,false);
assert.equal(timed('[00:00]Два\n[00:02.30]\n[00:09]Следом')[1].gap,true);
assert.equal(timed('[00:00]Два\n[00:02.30]')[1].t,2.3);
assert.equal(timed('[00:00]а<00:03.0>б<00:02.0>')[0].kind,'estimate');
assert.equal(timed('[2300,1600](2300,500,0)Два (3000,900,0)слова')[0].words[1].t,3);
const units=['Будь ','рядом'],emissions=['будь','ря','дом'].map((part,k)=>({t:[.3,1.3,1.7][k],pieces:[{p:{part,start:k<2},v:0,prob:.98}]}));
const fit=VerseAlign.fit(units,emissions);
assert.deepEqual(fit.map(h=>h.length),[1,2]);
const env=new Float32Array(400);
env.fill(.49,5,28);env.fill(.78,60,115);
const base=parse({text:'[00:00]Будь рядом'});
const aligned=VerseAlign.align(base,env,emissions,true,8);
const song=timeline(base,8,aligned);
assert.equal(song.lines[0].kind,'ctc');
assert.equal(song.lines[0].words[0].end,.56);
assert.equal(song.lines[0].words[1].t,1.2);
assert.ok(Math.abs(song.lines[1].t-2.3)<.04);
assert.equal(VerseAlign.align(base,env,[],true,8).lines[0].kind,'voice');
assert.equal(VerseAlign.align(base,env,[],false,8),null);
assert.equal(VerseAlign.align({synced:false,text:'unrelated'},env,emissions,false,8),null);
assert.equal(VerseAlign.align({synced:false,text:'Будь рядом'},env,emissions,true,8).plain,true);
assert.equal(timeline({synced:false,text:'Будь рядом'},8,aligned).synced,false);
// A corrected transition owns both sides of the old line tag.
const early=parse({text:'[00:00]Остался свет\n[00:02]Снова здесь'});
const delayed={lines:[
  {t:0,end:2.86,words:VerseCore.distribute('Остался свет',0,2.86),kind:'voice'},
  {t:3,end:4,words:VerseCore.distribute('Снова здесь',3,4),kind:'ctc'}
]};
const fixed=timeline(early,6,delayed);
assert.equal(fixed.lines[0].words[1].end,2.86);
assert.equal(fixed.lines[0].kind,'voice');
assert.equal(indexAt(fixed.lines,2.99),0);
assert.equal(indexAt(fixed.lines,3),1);
assert.equal(indexAt(fixed.lines,2.65),0);
assert.equal(early.lines[1].t,2);
const cue=(t,part,start=true)=>({t,pieces:[{p:{part,start},v:0,prob:.98}]});
const across=[cue(.18,'остался'),cue(1.84,'св'),cue(2.42,'ет',false),cue(2.82,'снова'),cue(3.57,'здесь')];
const steady=new Float32Array(300).fill(.25);
const reflow=VerseAlign.align(early,steady,across,true,6);
assert.ok(Math.abs(reflow.lines[1].t-2.7)<.02);
assert.ok(reflow.lines[0].words.at(-1).end>=2.52);
assert.equal(indexAt(timeline(early,6,reflow).lines,2.4),0);
assert.equal(indexAt(timeline(early,6,reflow).lines,2.8),1);
// A stray syllable, a flat envelope or a manual source timestamp cannot
// move the line. No blanket offset should carry over into later phrases.
assert.equal(VerseAlign.align(early,steady,[cue(2.73,'снова')],true,6).lines[1].t,2);
const pinned=parse({text:'[00:00]Остался свет\n[00:02]<00:02>Снова <00:03>здесь<00:04>'});
const preserved=timeline(pinned,6,VerseAlign.align(pinned,steady,across,true,6));
assert.equal(preserved.lines[1].kind,'source');
assert.equal(preserved.lines[1].t,2);
assert.equal(preserved.lines[1].words[1].t,3);
const refrain=parse({text:'[00:00]Остался свет\n[00:02]Снова здесь\n[00:06]Остался свет\n[00:08]Снова здесь\n[00:12]Дальше'});
const profile=new Float32Array(750);
for(let k=0;k<300;k++){
  profile[k]=profile[300+k]=.36+.14*Math.sin(k*.37)+.15*Math.cos(k*k*.162);
}
profile.fill(.28,600);
const repeat=VerseAlign.align(refrain,profile,across,true,15);
assert.ok(Math.abs(repeat.lines[3].t-8.7)<.021);
assert.ok(Math.abs(repeat.lines[3].words[1].t-repeat.lines[1].words[1].t-6)<.021);
assert.equal(repeat.lines[4].t,12);
assert.equal(VerseAlign.align(refrain,new Float32Array(750).fill(.24),across,true,15).lines[3].t,8);
for(const l of [...a,...song.lines]){
  if(l.gap)continue;
  assert.ok(l.words.every((w,i)=>w.t<w.end&&w.end<=l.end+.001&&(!i||w.t>=l.words[i-1].end-.001)));
  assert.equal(l.words.map(w=>w.text).join(''),l.text);
}
console.log('Verse timeline, CTC alignment, gaps, seeks and fallbacks OK');

