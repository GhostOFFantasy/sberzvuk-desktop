import {T} from './atelier.js';

// Клетка около одного текселя карты теней. На вспомогательных проходах
// корпус, коса и инструмент используют ту же позу и исходные атрибуты.
// Схлопываем короткие рёбра один раз, исключая вырожденные треугольники.
// Сетка передней камеры и исходная модель для других экранов неизменны.
export function silhouette(geo){
  const pos=geo.attributes.position,indices=geo.index?.array;
  if(!indices||indices.length<18000)return geo;
  const scale=pos.array instanceof Int16Array?.0015/32/.009:1/.006;
  const vertices=pos.array,links=new Uint32Array(pos.count);
  const cells=new Map();
  for(let i=0,v=0;i<pos.count;i++,v+=3){
    const x=Math.round(vertices[v]*scale),y=Math.round(vertices[v+1]*scale);
    const z=Math.round(vertices[v+2]*scale);
    const key=x*1048576+y*1024+z;
    const prev=cells.get(key);
    if(prev===undefined){cells.set(key,i);links[i]=i}
    else links[i]=prev;
  }
  const compact=new indices.constructor(indices.length);
  let length=0;
  for(let k=0;k<indices.length;k+=3){
    const a=links[indices[k]],b=links[indices[k+1]],c=links[indices[k+2]];
    if(a===b||b===c||a===c)continue;
    compact[length++]=a;compact[length++]=b;compact[length++]=c;
  }
  if(!length||length>.85*indices.length)return geo;
  const mesh=new T.BufferGeometry();
  for(const name in geo.attributes)mesh.setAttribute(name,geo.attributes[name]);
  mesh.setIndex(new T.BufferAttribute(compact.slice(0,length),1));
  mesh.boundingSphere=geo.boundingSphere;
  return mesh;
}
