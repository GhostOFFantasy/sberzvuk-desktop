'use strict';
const assert=require('node:assert/strict');
require('../src/renderer/originals-catalog.js');
const {index,virtual,synthetic}=OriginalCatalog;
const storage='raw.githubusercontent.com/fcensor-data/FkCensorData_02/refs/heads/main/tracks/%%';
const meta={
  1:{title:'Моё небо',artists:['Анна','Марк'],album:'Города',duration:182000},
  2:{title:'Лето',artists:['Анна'],album:'Города',duration:128000},
  3:{title:'Моё небо',artists:['Анна','Марк'],album:'Концерт',duration:182000,version:'Live'},
  4:{title:'Снег',artists:['Анна'],album:'Города',duration:195000},
  5:{title:'Ветер',artists:['Анна'],album:'Города',duration:245000},
};
const album={title:'Города',volumes:[[1,{id:'2'},4]]};
const source={tracksStorages:[{urlTemplate:storage,trackIds:[1,{id:'2',v:5},3,4]},{urlTemplate:storage.replace('githubusercontent.com','example.com'),trackIds:[5]}],
 albums:{1:album},tracks:{1:{__fckCensor:{lyrics:'raw.githubusercontent.com/fcensor-data/FkCensorData/refs/heads/main/lyrics/1.lrc'}},4:{__fckCensor:{lyrics:'example.com/test.txt'}}}};
const t={id:'99',title:'МОЕ небо (Clean)',duration:181,artists:[{title:'Марк'},{title:'Анна'}]};
const end={id:'12',title:'Снег',duration:195,artists:[{title:'Анна'}]};
const release={id:'145',title:'Города',artists:[{id:'42',title:'Анна'}]};
const catalog=index({source,meta});
assert.equal(catalog.tracks.size,4);
assert.match(catalog.match(t).lrc,/1\.lrc$/);
assert.equal(catalog.match(t).id,'1');
assert.equal(catalog.match({...t,duration:185}),null);
assert.equal(catalog.match({...t,duration:0}),null);
assert.equal(catalog.match({...t,artists:[{title:'Анна'}]}),null);
// Версия должна явно присутствовать и в Звуке, и в каталоге.
assert.equal(catalog.match({...t,title:'Моё небо Live'}).id,'3');
assert.equal(catalog.match({...t,title:'Моё небо Remix'}),null);
assert.equal(catalog.match({...t,title:'Моё небо (Live)'}).version,'Live');
assert.equal(index({source,meta:{...meta,3:undefined}}).match({...t,title:'Моё небо Live'}),null);
assert.equal(catalog.match(end).lrc,'');
assert.equal(catalog.candidates(t).length,2);
assert.match(catalog.tracks.get('2').url,/2\?v=5$/);
const version=index({source,meta:{...meta,3:{...meta[3],version:''}}});
assert.equal(version.match(t),null);
assert.equal(version.match({...t,release}).id,'1');
assert.ok(synthetic(virtual(catalog.tracks.get('2')).id));
assert.equal(catalog.match(virtual(catalog.tracks.get('2'))).id,'2');
const orig=[t,end];
const restored=catalog.restore(release,orig);
assert.deepEqual(restored.map(t=>t.id),['99','nova-fc-2','12']);
assert.equal(restored[1].artists[0].id,'42');
assert.equal(orig.length,2);
assert.equal(catalog.restore({...release,title:'Чужой альбом'},orig),orig);
assert.equal(catalog.restore({...release,artists:[]},orig),orig);
assert.equal(catalog.restore(release,[end,t]).length,2);
assert.equal(index({source:{...source,albums:{1:album,2:album}},meta}).restore(release,orig),orig);
assert.equal(index({source:{...source,albums:{1:{...album,volumes:[[1,5,4]]}}},meta}).restore(release,orig),orig);
const more={...meta}, order=[10,11,12,13,14,15,2];
for(const id of order.slice(0,-1))more[id]={title:'Трек '+id,artists:id===12?['Анна','Гость']:['Анна'],duration:180000};
const full=index({meta:more,source:{...source,albums:{1:{...album,volumes:[order]}}}});
const list=order.slice(0,-1).map(id=>({id,title:more[id].title,artists:more[id].artists.map(title=>({title})),duration:180}));
list[2].artists[1].title='Другой псевдоним';
assert.equal(full.restore(release,list).length,7);
list[2].artists[0].title='Чужой исполнитель';
assert.equal(full.restore(release,list),list);
list[2].artists[0].title='Анна';
list[2].duration=177;
assert.equal(full.restore(release,list),list);
list[2].duration=180;
list[3].artists.push({title:'Неизвестный гость'});
assert.equal(full.restore(release,list),list);
const mirrors=index({source,meta,feeds:{legacy:[{id:'1',durationMs:182000,url:'https://raw.githubusercontent.com/Hazzz895/FckCensorData/refs/heads/main/tracks/1'}],aliases:[{id:'1',title:'Новая жизнь',artists:['Марк','Анна'],durationMs:182000},{id:987,title:'Ложный дубль',artists:['Анна']}]}});
assert.equal(mirrors.tracks.get('1').files.length,2);
assert.equal(mirrors.stats.reserve,1);
assert.equal(mirrors.stats.records,4);
assert.ok(!mirrors.tracks.has('987'));
assert.equal(mirrors.match({...t,title:'Новая жизнь',release}).id,'1');
assert.equal(mirrors.match({...t,title:'Новая жизнь'}),null);
assert.equal(mirrors.candidates({...t,title:'Новая жизнь'})[0].id,'1');
assert.equal(mirrors.match({...t,title:'Новое имя без связи',release}),null);
assert.equal(mirrors.forProbe({...t,title:'Новое имя без связи',artists:[{title:'Анна'},{title:'Марк'}]})[0]?.id,'1');
assert.equal(mirrors.match({...t,title:'Мое небо (prod. by DJ)'}).id,'1');
assert.equal(mirrors.match({...t,title:'Мое небо (sped up)'}),null);
assert.equal(mirrors.match({...t,title:'Moe nebo'}),null);
assert.equal(mirrors.candidates({...t,title:'Moe nebo'})[0].id,'1');
assert.equal(mirrors.match({...t,title:'Новая жизнь',release,duration:185}),null);
assert.equal(mirrors.match({...t,title:'',release}),null);
assert.equal(mirrors.match({...t,title:'Мое небо (live)',duration:230}),null);
assert.equal(mirrors.candidates({...t,title:'Моё н***о'})[0]?.id,'1');
assert.equal(mirrors.match({...t,title:'Моё н***о'}),null);
assert.equal(mirrors.candidates({...t,title:'Моё небо голоса'})[0]?.id,'1');
const edition=order.map((id,i)=>({id:String(id),title:i===1?'Район торчит':'Название '+id,artists:['Автор'],durationMs:182000,albumId:8,album:'Общий альбом',url:storage.replace('%%',id).replace('raw.','https://raw.')}));
const editionIndex=index({feeds:{ymc:edition}});
const shortList=edition.slice(0,-1).map((t,i)=>({...t,title:i===1?'Район':t.title,duration:182}));
const release2={title:'Общий альбом',artists:['Автор']};
assert.equal(editionIndex.restore(release2,shortList).length,7);
assert.equal(editionIndex.match(shortList[1]),null);
assert.equal(editionIndex.restore(release2,[shortList[1],shortList[0],...shortList.slice(2)]).length,6);
shortList[1].duration=185;
assert.equal(editionIndex.restore(release2,shortList),shortList);
const editionConflict=index({source,meta:{
  ...meta,1:{...meta[1],duration:182000,album:'Сингл'},3:{...meta[3],duration:181000,version:'Rock Version',album:'Города'}
}});
assert.equal(editionConflict.match({...t,title:'Мое небо',release}),null);
assert.equal(editionConflict.match({...t,title:'Мое небо (Rock Version)',release}).id,'3');
const renamed={...t,title:'Скрытое название',release};
assert.equal(editionConflict.match(renamed),null);
assert.equal(editionConflict.forProbe(renamed)[0].id,'3');
assert.ok(!editionConflict.forProbe({...renamed,title:'Скрытое название (Remix)'}).some(r=>r.id==='3'));
assert.ok(!editionConflict.forProbe({...renamed,release:null}).some(r=>r.id==='3'));
assert.ok(!editionConflict.forProbe({...renamed,artists:['Анна']}).some(r=>r.id==='3'));
assert.ok(!editionConflict.forProbe({...renamed,duration:183}).some(r=>r.id==='3'));
assert.ok(catalog.forProbe({...t,title:'Фрагмент без имени'}).some(r=>r.id==='1'));
const arc=index({source,meta:{1:{title:'ЮМОРИСТ',artists:['FACE'],duration:143000,album:'Юморист'},
  2:{title:'Другой трек',artists:['Гость','Face'],duration:181000,album:'Сборник'}}});
assert.equal(arc.search('Фейс').records.length,2);
assert.equal(arc.search('FACE Юморист').records[0].id,'1');
assert.equal(arc.search('юмоРИСт').artists[0].id,'nova-artist-face');
assert.equal(arc.search('фэйс').artists[0].records.length,2);
assert.equal(arc.search('неизвестный артист'),null);
assert.equal(virtual(arc.tracks.get('1')).artists[0].id,'nova-artist-face');
assert.equal(virtual(arc.tracks.get('1')).catalogAlbum,'Юморист');
require('../src/renderer/originals-probe.js');
assert.equal(OriginalProbe.audioStart(Uint8Array.from([73,68,51,3,0,0,0,120,10,30])),10+120*128*128+10*128+30);
assert.equal(OriginalProbe.audioStart(Uint8Array.from([73,68,51,4,0,16,0,1,1,1])),20+128*128+128+1);
assert.equal(OriginalProbe.audioStart(Uint8Array.from([73,68,51,3,0,0,0,190,10,30])),0);
assert.equal(OriginalProbe.audioStart(Uint8Array.from([73,68,51])),0);
function sample(delay,seed){
  const x=new Float32Array(22*12000);
  for(let i=0;i<x.length-delay;i++){
    if(i%1300===0)seed=seed*48271%2147483647;
    x[i+delay]=Math.sin(i/12000*(300+seed%600))*((seed%100)/100)*Math.sin(i%1300/1300*Math.PI);
  }
  return OriginalProbe.signature(x);
}
const recording=sample(0,121234);
const shifted=OriginalProbe.compare(recording,sample(1440,121234));
assert.equal(shifted.matched,true);
assert.equal(shifted.shiftMs,120);
assert.equal(OriginalProbe.compare(recording,sample(120,37435)).matched,false);
assert.equal(OriginalProbe.compare(recording,OriginalProbe.signature(new Float32Array(24*12000))).matched,false);
assert.equal(OriginalProbe.compare(recording,OriginalProbe.signature(new Float32Array(6*12000))),null);
// Optional self-consistency sweep, using a local public metadata cache only.
if(process.argv[2]){
  const disk=JSON.parse(require('node:fs').readFileSync(process.argv[2],'utf8'));
  const actual=index(disk);
  let exact=0,ambiguous=0,aliases=0,collisions=0,shortlisted=0;
  for(const item of actual.tracks.values()){
    if(!item.url)continue;
    const hint={id:'zvuk-sample',title:item.title,artists:item.artists.map(title=>({title})),
      duration:Math.round(item.duration),release:{title:item.album}};
    const hidden={...hint,title:'Скрытое название 7299584',artists:hint.artists.slice().reverse()};
    assert.equal(actual.match(hidden),null);
    if(actual.forProbe(hidden).some(r=>r.id===item.id))shortlisted++;
    const match=actual.match(hint);
    if(!match)ambiguous++;
    else if(match.id===item.id)exact++;
    else collisions++;
    assert.equal(actual.match({...hint,artists:[{title:'Посторонний исполнитель 7225022'}]}),null);
    for(const title of item.alt){
      if(actual.candidates({...hint,title}).some(r=>r.id===item.id))aliases++;
    }
  }
  console.log({exact,ambiguous,collisions,aliases,shortlisted});
  assert.equal(collisions,0);
  assert.equal(aliases,actual.stats.aliases);
}
console.log('OK · каталог, неподтверждённые источники, подбор и восстановление порядка альбома');
