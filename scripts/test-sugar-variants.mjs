// node scripts/test-sugar-variants.mjs
// Обе исходные сетки и реальный скелет. Без WebGL и загрузки картинок.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {Studio,T} from '../src/renderer/resonance/atelier.js';
import {GLTFLoader} from '../src/renderer/vendor/addons/loaders/GLTFLoader.js';
import {singer} from '../src/renderer/resonance/sugar.js';
import {conductor} from '../src/renderer/resonance/director.js';

const previous=GLTFLoader.prototype.loadAsync;
const loads=[];
let finish;
const pending=new Promise(resolve=>{finish=resolve});
GLTFLoader.prototype.loadAsync=async function(url){
  const filename=fileURLToPath(url);
  const classic=filename.endsWith('sugar-classic.glb');
  loads.push(classic?'classic':'feline');
  if(!classic)await pending;
  const bytes=readFileSync(filename);
  const n=bytes.readUInt32LE(12);
  const gltf=JSON.parse(bytes.subarray(20,20+n));
  gltf.materials=gltf.materials.map(({name})=>({name}));
  const header=Buffer.from(JSON.stringify(gltf));
  const size=Math.ceil(header.length/4)*4;
  const out=Buffer.concat([bytes.subarray(0,20),header,Buffer.alloc(size-header.length,32),bytes.subarray(20+n)]);
  out.writeUInt32LE(out.length,8);
  out.writeUInt32LE(size,12);
  return this.parseAsync(out.buffer.slice(out.byteOffset,out.byteOffset+out.length),'');
};
const previousDocument=globalThis.document;
globalThis.document={createElement:()=>({getContext:()=>({
  createRadialGradient:()=>({addColorStop(){}}),fillRect(){}
})})};
try{
  const stage=new T.Scene(),camera=new T.PerspectiveCamera(39,1.6,.044,80);
  const artist=singer(new Studio(),stage);
  const direct=conductor(artist,camera);
  const rigs=()=>stage.children.filter(object=>object.name.startsWith('Sugar'));
  function verify(feline){
    assert.equal(artist.feline,feline);
    assert.deepEqual(rigs().map(n=>n.name),[feline?'SugarFeline':'SugarClassic']);
    const bones=[],meshes=[];
    artist.root.traverse(n=>{
      if(n.isBone)bones.push(n);
      if(n.isSkinnedMesh)meshes.push(n);
    });
    assert.equal(bones.length,93);
    assert.equal(artist.barefoot,true);
    assert.equal(meshes.some(n=>n.material.name.includes('Tuxedo')),false);
    const suit=meshes.find(n=>n.material.name==='Sugar_Body_Glow_PBR');
    assert(suit);
    if(!feline){
      assert.equal(suit.geometry.attributes.position.count,21454);
      assert.equal(suit.material.roughness,.91);
      assert.equal(suit.material.metalness,.31);
    }
    const roles=['verse','peak','break','outro'];
    const map={bpm:96,bar:4,duration:20,notes:[],beats:Array.from({length:32},(_,i)=>i*.625),
      sections:roles.map((role,i)=>({role,level:.72,start:5*i,end:5*i+5})),
      parts:[[],[],[],[{t:1,hold:3},{t:6,hold:2}]]};
    for(let i=0;i<600;i++){
      const t=i/30,reduced=i===300;
      const s=direct(t,map,t*1.6,[.5,.4,.7,.5],{boost:0,quality:2,passion:1,cinema:true,reduced});
      artist.root.updateMatrixWorld(true);
      assert.equal(s.passion,feline&&!reduced?1:0);
      if(!feline)assert.equal(s.chair,0);
      assert(bones.every(n=>n.matrixWorld.elements.every(Number.isFinite)));
    }
  }
  await artist.ready;
  verify(false);
  assert.deepEqual(loads,['classic']);
  const first=artist.select(true);
  await artist.select(false);
  finish();
  assert.equal(await first,false);
  verify(false);
  for(const on of [true,false,true,false]){
    assert(await artist.select(on));
    verify(on);
  }
  assert.deepEqual(loads,['classic','feline']);
  artist.dispose();
  assert.equal(rigs().length,0);
  assert.equal(await artist.select(true),false);
  console.log('Две версии Sugar, один скелет на сцене. 3 600 кадров, отложенная загрузка и отмена проверены.');
}finally{
  GLTFLoader.prototype.loadAsync=previous;
  if(previousDocument===undefined)delete globalThis.document;else globalThis.document=previousDocument;
}
