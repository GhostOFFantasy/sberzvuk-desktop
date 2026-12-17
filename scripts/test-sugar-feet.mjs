// node scripts/test-sugar-feet.mjs
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {T,V} from '../src/renderer/resonance/atelier.js';
import {ankleY} from '../src/renderer/resonance/phrases.js';

const bin=readFileSync(new URL('../src/renderer/resonance/sugar.glb',import.meta.url));
const end=20+bin.readUInt32LE(12);
const doc=JSON.parse(bin.toString('utf8',20,end));
assert.equal(bin.readUInt32LE(8),bin.length);
assert.equal(doc.meshes.length,3);
const size={VEC2:2,VEC3:3,VEC4:4,SCALAR:1,MAT4:16};
const type={5126:Float32Array,5123:Uint16Array,5121:Uint8Array,5125:Uint32Array};
function read(index){
  const a=doc.accessors[index],v=doc.bufferViews[a.bufferView];
  const count=a.count*size[a.type],Ctor=type[a.componentType];
  assert(!v.byteStride);
  assert(count*Ctor.BYTES_PER_ELEMENT+(a.byteOffset||0)<=v.byteLength);
  return new Ctor(bin.buffer,bin.byteOffset+end+8+(v.byteOffset||0)+(a.byteOffset||0),count);
}
const body=doc.meshes.flatMap(m=>m.primitives).find(p=>doc.materials[p.material].name==='Sugar_Body_Glow_PBR');
assert(body&&!doc.materials.some(m=>/Tuxedo/.test(m.name)));
const a=body.attributes,p=read(a.POSITION),w=read(a.WEIGHTS_0),tri=read(body.indices);
const normals=read(a.NORMAL),tangents=read(a.TANGENT),skin=doc.skins[0];
const inv=read(skin.inverseBindMatrices);
const bone=name=>{
  const i=skin.joints.findIndex(k=>doc.nodes[k].name.startsWith('bip_'+name+'_'));
  assert(i>=0);
  return new T.Matrix4().fromArray(inv,16*i).invert();
};
for(const side of ['L','R']){
  const ankle=bone('Foot_'+side),toe=bone('Toe_'+side);
  const pivot=V().setFromMatrixPosition(toe);
  const node=doc.nodes.find(n=>n.name.startsWith('bip_Toe_'+side+'_'));
  assert(V(...node.translation).applyMatrix4(ankle).distanceTo(pivot)<1e-6);
  const joint=V().setFromMatrixPosition(ankle);
  assert(Math.abs(pivot.z-joint.z-.104)<1e-5);
  let min=1;
  for(let i=0;i<p.length;i+=3){
    if((p[i]>0)!==(side==='L'))continue;
    min=Math.min(min,p[i+1]);
    const v=i/3;
    assert(Math.abs(w[4*v]+w[4*v+1]+w[4*v+2]+w[4*v+3]-1)<.00001);
    if(p[i+1]<.138){
      assert(Math.abs(V().fromArray(normals,i).length()-1)<.00001);
      assert(Math.abs(V().fromArray(tangents,v*4).length()-1)<.00001);
    }
  }
  assert(Math.abs(min-joint.y+ankleY)<.00001,'Высота подошвы не соответствует кинематике');
}
// Объединяем только совпадающие позиции на швах UV.
const key=i=>Array.from(p.subarray(3*i,3*i+3),x=>Math.round(x*1e5)).join(',');
const edges=new Map();
for(let i=0;i<tri.length;i+=3){
  for(let k=0;k<3;k++){
    const from=tri[i+k],to=tri[i+(k+1)%3];
    assert(from<p.length/3);
    if(Math.min(p[3*from+1],p[3*to+1])>=.144)continue;
    const u=key(from),v=key(to),name=[u,v].sort().join('/');
    const row=edges.get(name)||[0,0];
    row[0]++;row[1]+=u<v?1:-1;edges.set(name,row);
  }
}
assert(edges.size>0);
for(const [edge,[count,winding]] of edges){
  assert(count===2&&winding===0,'Граница или вывернутое ребро '+edge);
}
console.log('Проверено рёбер стоп и щиколоток',edges.size);
