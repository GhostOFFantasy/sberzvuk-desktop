'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const context=vm.createContext({HomeMixes:require('../src/renderer/home-mixes.js')});
const {bridge,validSession}=vm.runInContext(fs.readFileSync(require.resolve('../src/renderer/home-extras.js'),'utf8')+'\nHomeExtras',context);
const track=id=>({id,title:'Track '+id});
const list=ids=>ids.map(track);
const route=(left,right)=>Array.from(bridge(track(1),track(2),list(left),list(right)),t=>t.id);

test('Route joins the closest unique tracks on both sides through a shared track',()=>{
  assert.deepEqual(route([1,3,4,7,5,3],[2,9,8,7,9]),[1,3,4,5,7,8,9,2]);
  assert.deepEqual(route([1,2],[]),[]);
  assert.deepEqual(route([],[5,6]),[1,6,5,2]);
  assert.equal(bridge(track(7),track('7'),list([10]),list([11])).length,0);
});
test('Identical lists still produce a short route without repeated songs',()=>{
  const ids=Array.from({length:36},(_,i)=>i+1);
  const a=route(ids,ids);
  assert.equal(a.length,12);
  assert.equal(a[0],1);
  assert.equal(a.at(-1),2);
  assert.equal(new Set(a).size,a.length);
});
test('Saved queue validates positions and lengths and preserves duplicate IDs',()=>{
  const valid={name:'Моя очередь',index:2,pos:43,at:Date.now(),ids:['11','44','11']};
  assert.ok(validSession(valid));
  for(const patch of [{index:3},{index:-1},{pos:-2},{pos:NaN},{ids:['1',null,'3']},{ids:Array(101).fill('1')},{at:'invalid'},{name:null}]){
    assert.ok(!validSession({...valid,...patch}));
  }
});
