'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {week,unique,daily,alternate,timed,dayKey}=require('../src/renderer/home-mixes.js');

const tracks=Array.from({length:50},(_,i)=>({id:String(i+1),title:'Track '+i,
  duration:120.1+i*3.1,artists:[{id:i%6+1,title:'Artist '+(i%6)}]}));

test('Daily sequence is deterministic within one day, varies by account/date, stays unique',()=>{
  const make=k=>daily(tracks.slice(0,20),tracks.slice(12),k);
  const a=make('owner/2026-1-2');
  assert.equal(a.length,24);
  assert.deepEqual(make('owner/2026-1-2'),a);
  assert.notDeepEqual(make('owner/2026-1-3'),a);
  assert.notDeepEqual(make('second/2026-1-2'),a);
  assert.equal(unique(a).length,a.length);
  assert.deepEqual(daily([],[],'test'),[]);
});
test('Duet alternates distinct artists and handles a shared track and empty entries',()=>{
  const [a,b,c,d]=tracks;
  assert.deepEqual(alternate([a,c],[b,d]),[a,b,c,d]);
  assert.deepEqual(alternate([a,null,c],[a,d]),[a,d,c]);
  assert.deepEqual(unique([null,a,b,{...b,id:2},a],['1']),[b]);
});
test('A week uses local calendar dates, merges the journal and history without duplicate day plays',()=>{
  const date=new Date(2027,0,3,11);
  const today={...tracks[0],playedAt:date.toISOString()};
  const data=week([today,today,tracks[1],{...tracks[2],playedAt:'invalid'}],[
    {track:tracks[1],playedMs:+new Date(2026,11,28,0)},
    {track:tracks[0],playedMs:+new Date(2026,11,27,23,59)},
    {track:tracks[0],playedMs:+date},
    {track:tracks[0],playedMs:+new Date(2027,0,2,23,59)},
  ],date);
  assert.equal(dayKey(data.days[0].date),'2026-12-28');
  assert.deepEqual(data.days.map(d=>d.tracks.length),[1,0,0,0,0,1,1]);
  assert.equal(data.tracks.length,2);
  assert.equal(data.artists,2);
  assert.deepEqual(week([],[],date).tracks,[]);
});
test('Timed mix never cuts a track or exceeds the requested number of minutes',()=>{
  for(let n=5;n<=90;n+=5){
    const out=timed(tracks,n);
    assert.equal(unique(out).length,out.length);
    assert.ok(out.reduce((s,t)=>s+t.duration,0)<=n*60);
    assert.ok(out.length);
  }
  assert.deepEqual(timed([{duration:301},{duration:0},{duration:NaN}],5),[]);
});
