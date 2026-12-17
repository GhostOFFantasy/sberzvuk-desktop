const test = require('node:test');
const assert = require('node:assert/strict');
const {key, match, parse, unique, brief} = require('../src/renderer/flow-core.js');
const song = (id, title, name='Маяк')=>({id,title,artists:[{id:14,title:name}]});

test('release aliases collapse, but distinct performances stay available',()=>{
  const base=song(12,'Ёлки');
  const list=[base, song(13,'Елки (2016 Remaster)'),song(14,'ЕЛКИ — Album Version'),
    song(15,'Елки (Live)'),song(16,'Елки (Summer Remix)'),song(17,'Елки','Город'),
    song(12,'Переименовано'),song(-1,'Локальный'),null];
  assert.deepEqual(unique(list).map(t=>t.id),[12,15,16,17]);
  assert.deepEqual(brief(base),{id:'12',key:'маяк|елки',artists:['14']});
  assert.equal(key({...base,artists:[]}), '#12');
});
test('playlist exports in either column order preserve punctuation',()=>{
  const pair={artist:'Ветер, море',title:'Трек "А"'};
  assert.deepEqual(parse('\uFEFFTrack Name,Artist Name,Album\r\n"Трек ""А""","Ветер, море",2026'),[pair]);
  assert.deepEqual(parse('Артист;Название трека\nВетер, море;"Трек ""А"""'),[pair]);
  assert.equal(parse('Исполнитель\tТрек\nТри дня дождя\tЗа край')[0].title,'За край');
  assert.equal(parse('Маяк — Дом\nмаяк - дом').length,1);
});
test('JSON with names works and IDs alone never become queries',()=>{
  const row={title:'Дом',artists:[{name:'Маяк'}]};
  for(const payload of [{result:{tracks:[{track:row}]}},{playlist:{tracks:[row]}},[row]]){
    assert.deepEqual(parse(JSON.stringify(payload)),[{artist:'Маяк',title:'Дом'}]);
  }
  assert.deepEqual(parse('[{"id":123}]'),[]);
  assert.throws(()=>parse('x'.repeat(4_000_001)));
});
test('ignore media paths, URL and M3U metadata except actual titles',()=>{
  assert.deepEqual(parse('#EXTM3U\n#EXTINF:203,Группа — Название\nC:\\My Files\\Artist - Song.mp3\n02 - Local.flac\nhttps://example.com/song\n'),[{artist:'Группа',title:'Название'}]);
});
test('import requires exact normalized artist and title',()=>{
  const q={artist:'Маяк',title:'Елки'};
  const candidates=[song(1,'Ёлки (live)'),song(2,'Елки','Другой'),song(3,'Ёлки (2020 Remaster)')];
  assert.equal(match(q,candidates.slice(0,2)),null);
  assert.equal(match(q,candidates).id,3);
});
