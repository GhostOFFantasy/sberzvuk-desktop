// Пересчёт статической карты отражений Three.js r180 при изменении освещения.
// node scripts/perf/bake-tape.mjs <локальный EXE> <новый путь .bin>
// Полученный gzip содержит RGBA16F (CubeUV, 768×1024) для assets/tape-room.bin.
// Вычисления выполняет видеокарта, возможны небольшие отличия в округлении.
import {withPlayer} from './window.mjs';
import {writeFileSync as put} from 'node:fs';
import {gzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
const [exe,file]=process.argv.slice(2);
assert.ok(file?.endsWith('.bin'),'Укажите новый файл .bin');
async function bake(){
 const T=await import('./vendor/three.module.min.js');
 const m=document.createElement('canvas'),w=m.width=1024,h=m.height=512,c=m.getContext('2d',{willReadFrequently:true});
 const g=c.createLinearGradient(0,0,0,h);
 ['#e1e3ff','#4b4d79','#09102f','#191e38','#070b21'].forEach((col,i)=>g.addColorStop(i/4,col));
 c.fillStyle=g;c.fillRect(0,0,w,h);
 for(let [x,y,a,b,color] of [[142,85,327,76,'#ffffff'],[642,53,107,281,'#c7ffff'],[724,321,183,45,'#ffb3cf'],[234,290,313,25,'#ede5ff'],[779,193,245,32,'#9487ff'],[12,0,59,441,'#baf8ff'],[96,188,279,17,'#91dce9']]){
   c.fillStyle=color;c.fillRect(x,y,a,b);
 }
 const renderer=new T.WebGLRenderer({antialias:true,alpha:true,powerPreference:'low-power'});
 const env=new T.CanvasTexture(m);
 env.colorSpace=T.SRGBColorSpace;env.mapping=T.EquirectangularReflectionMapping;
 env.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());
 const pm=new T.PMREMGenerator(renderer);
 const target=pm.fromEquirectangular(env),t=target.texture;
 const gl=renderer.getContext();
 const result={version:T.REVISION,w:target.width,h:target.height,type:t.type,space:t.colorSpace,filter:[t.minFilter,t.magFilter],mapping:t.mapping,flipY:t.flipY,mipmaps:t.generateMipmaps};
 renderer.setRenderTarget(target);
 const raw=new Float32Array(target.width*target.height*4);
 gl.readPixels(0,0,target.width,target.height,gl.RGBA,gl.FLOAT,raw);
 result.error=gl.getError();
 const pixels=Uint16Array.from(raw,n=>T.DataUtils.toHalfFloat(n));
 result.nonzero=pixels.filter(x=>x!==0).length;
 result.head=[...raw.slice(0,8)];
 renderer.setRenderTarget(null);env.dispose();target.dispose();pm.dispose();renderer.dispose();renderer.forceContextLoss();
 const data=FX.reflection=new Uint8Array(pixels.buffer);
 FX.readBlock=(i,n)=>{
   let s='';
   for(let j=i;j<Math.min(i+n,data.length);j+=0x2000)s+=String.fromCharCode(...data.subarray(j,Math.min(j+0x2000,i+n)));
   return btoa(s);
 };
 result.length=data.length;return result;
}
await withPlayer(exe,async({evaluate:e,errors})=>{
 await e('App.navigate("liked");true');await wait(850);
 const r=await e('('+bake.toString()+')()');
 console.log(r);assert.equal(r.error,0);assert.ok(r.nonzero>r.w*r.h);
 let buffers=[];
 for(let i=0;i<r.length;i+=262144)buffers.push(Buffer.from(await e('FX.readBlock('+i+',262144)'),'base64'));
 const bytes=Buffer.concat(buffers);
 assert.equal(bytes.length,r.length);
 const compressed=gzipSync(bytes,{level:9});console.log('size',compressed.length);
 assert.deepEqual([r.version,r.w,r.h,r.mapping,r.type,r.space,r.flipY,r.mipmaps],['180',768,1024,306,1016,'srgb-linear',false,false]);
 assert.deepEqual(errors,[]);
 put(file,compressed,{flag:'wx'});
});
