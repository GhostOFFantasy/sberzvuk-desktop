// Offline regressions for the annual playlist, imported highlights and music slide reader.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const text = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const env = {window:{}, artistsText: list => list.map(a=>a.title).join(', ')};
vm.runInNewContext(text('src/renderer/recap-annual.js'), env);
const {ordered, findSong, agrees, recognize} = env.window.RecapAnnual._test;
const plain = v => JSON.parse(JSON.stringify(v));
const tracks = [
  {id:'9',title:'Пример песни',artists:[{title:'Певица'}]},
  {id:'7',title:'Другой трек',artists:[{title:'Дуэт'}]},
];
const list = {id:10,title:'Ваши итоги 2026',tracks,trackIds:[7,'9']};
assert.deepEqual(plain(ordered(list,2026)).map(t=>t.id),['7','9']);
assert.equal(ordered(list,2027).length,0);
for(const diff of [{title:'Ваши итоги 2025'},{title:'Подборка 2026'},{id:'12'},{tracks:null},{trackIds:['1']}]){
  assert.equal(ordered({...list,...diff},2026).length,0);
}
assert.equal(findSong(tracks,'Пример песни','Певица')?.id,'9');
assert.equal(findSong(tracks,'Пример песни','Певец'),null);
assert.equal(findSong([...tracks,{...tracks[0],id:'8'}],'Пример песни','Певица'),null);
const full={source:'sber',minutes:1001,hit:'Пример песни',by:'Певица',artist:'Дуэт'};
assert.ok(agrees(full,tracks));
for(const diff of [{source:'cards'},{artist:'Неизвестный'},{minutes:0},{by:'Другой'}]){
  assert.ok(!agrees({...full,...diff},tracks));
}
const lines=['1 001 минуту','вы слушали музыку в 2026 году'];
assert.deepEqual(plain(recognize([[lines]],tracks)),{});
assert.deepEqual(plain(recognize([[
  ['2 222 минут','вы слушали музыку в 2025 году'],
  ['2 222 минут','вы слушали музыку в 2025 году']
]],tracks)),{});
assert.deepEqual(plain(recognize([
  [lines,lines,['1 101 минут','вы слушали музыку в 2026 году']],
  [['Певица','Пример песни','ваш любимый трек']],
  [['Дуэт','самый популярный исполнитель']],
  [['Блюз','ваш любимый жанр']],
  [['Дуэт','Другой трек','первый трек года']],
  [['21 минута','столько звучал он'],['21 минута','столько звучал он']]
],tracks)),{minutes:1001,artist:'Дуэт',hit:'Пример песни',by:'Певица',first:'Другой трек',firstBy:'Дуэт',genre:'Блюз',hitMinutes:21});

const script = new vm.Script(text('src-tauri/src/annual_slide.js'));
const location = {origin:'https://digital.sber.ru',pathname:'/promo/itogi_goda/report'};
let advance=0, inspected=0;
function readSlide(id, facts=[], page=location){
  const attributes={'data-slider-card':id};
  const card={
    getAttribute:name=>attributes[name],
    setAttribute:(name,value)=>{attributes[name]=value;},
    querySelectorAll(selector){
      assert.equal(selector,'[data-slider-fact]');
      inspected++;
      return facts.map(([value,desc,lead=''])=>({
        querySelector(name){
          const fields={'[data-slider-value]':value,'[data-slider-text]':desc,'[data-slider-lead]':lead};
          assert.ok(Object.hasOwn(fields,name));return {textContent:fields[name]};
        }
      }));
    }
  };
  const host={location:page,document:{querySelector(name){
    if(name==='[data-slider-card]')return card;
    assert.equal(name,'button[data-slider-next]:not([disabled])');
    return {click(){advance++;}};
  }}};
  const result=plain(script.runInNewContext(host));
  if(result && !result.end)script.runInNewContext(host);
  return result;
}
const stats={};
for(const [id,facts] of [
  ['311',[['1\u00a0001 минуту','вы слушали музыку в 2026 году'],['Блюз','ваш любимый жанр']]],
  ['313',[]],
  ['315',[['Пример песни','ваш любимый трек','Певица'],['21 минуту','звучал он в 2026 году']]],
  ['317',[['Дуэт','ваш популярный исполнитель 2026 года']]],
  ['320',[['Другой трек','первый трек года','Дуэт']]]
]){
  const result=readSlide(id,facts);
  assert.equal(!!result.end,id==='320');
  Object.assign(stats,result.fields);
}
assert.equal(advance,4);
assert.deepEqual(stats,{minutes:1001,genre:'Блюз',hit:'Пример песни',by:'Певица',hitMinutes:21,artist:'Дуэт',first:'Другой трек',firstBy:'Дуэт'});
const before=inspected;
assert.deepEqual(readSlide('500'),{end:true});
assert.equal(readSlide('311',[],{...location,pathname:'/login'}),null);
assert.equal(readSlide('311',[],{...location,origin:'https://example.org'}),null);
assert.equal(inspected,before);
assert.equal(readSlide('311',[['14 минут','вы слушали музыку в 2025 году']]),null);
assert.equal(advance,4);
console.log('Annual recap offline checks passed');
