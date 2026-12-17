import * as T from './vendor/three.module.min.js';
import * as U from './vendor/addons/utils/BufferGeometryUtils.js';
// Отражения студии не зависят от песни. Статическая карта PMREM собрана из
// тех же градиентов и семи источников света. У старых WebView есть запасной путь.
let room=null;
// Не задерживаем установку обработчика первого сообщения воркера загрузкой карты.
export const lightingReady=(async()=>{
 try{
   const response=await fetch(new URL('./assets/tape-room.bin',import.meta.url));
   if(!response.ok||!response.body)return null;
   const data=await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
   if(data.byteLength===768*1024*8)return new Uint16Array(data);
 }catch{}
 return null;
})().then(data=>{room=data;return Boolean(data)});
function environment(){
 const texture=new T.DataTexture(room,768,1024,T.RGBAFormat,T.HalfFloatType);
 texture.mapping=T.CubeUVReflectionMapping;
 texture.colorSpace=T.LinearSRGBColorSpace;
 texture.minFilter=texture.magFilter=T.LinearFilter;
 texture.needsUpdate=true;
 return texture;
}
const {sin,cos,abs,min,max,hypot,floor,ceil,exp,PI,pow,round,sqrt}=Math,tau=PI*2;
const sat=x=>min(1,max(x,0)),mix=(a,b,f)=>a+(b-a)*f,smooth=f=>sat(f)**2*(3-2*sat(f)),ease=(a,b,v)=>smooth((v-a)/(b-a)),peak=(v,w)=>exp(-((v/w)**2));
let seed=78;
const rng=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
const W=1440,H=W/3.34;
function canvas(w,h,ratio=1){
 const width=ceil(w*ratio),height=ceil(h*ratio);
 const el=typeof OffscreenCanvas!=='undefined'?new OffscreenCanvas(width,height):document.createElement('canvas');
 if(el.width!==width)el.width=width;
 if(el.height!==height)el.height=height;
 // Поверхности используются один раз для получения данных, этикетки
 // или текстуры. Не занимать очередь GPU промежуточными штрихами.
 const c=el.getContext('2d',{willReadFrequently:true});c.scale(ratio,ratio);return c;
}
function rect(c,x,y,w,h,tone,r=0){c.fillStyle=tone;if(!r)c.fillRect(x,y,w,h);else{c.beginPath();c.roundRect(x,y,w,h,r);c.fill()}}
function grad(g,arr){arr.forEach((v,i)=>Array.isArray(v)?g.addColorStop(...v):g.addColorStop(i/(arr.length-1),v));return g}
function linear(c,x,y,u,v,...arr){return grad(c.createLinearGradient(x,y,u,v),arr)}
function vert(c,y,v,...arr){return linear(c,0,y,0,v,...arr)}
function disk(c,x,y,r,tone){c.fillStyle=tone;c.beginPath();c.arc(x,y,r,0,tau);c.fill()}
function glow(c,x,y,rx,ry,col,p=.5){c.save();c.globalAlpha*=p;c.translate(x,y);c.scale(rx,ry);let g=grad(c.createRadialGradient(0,0,0,0,0,1),[col,[.31,col+'86'],[.68,col+'1a'],col+'00']);rect(c,-1,-1,2,2,g);c.restore()}
function path(c,pts,color,w=0){c.beginPath();c.moveTo(...pts[0]);for(let k=1;k<pts.length;k++){let a=pts[k];if(a.length===2)c.lineTo(...a);else if(a.length===4)c.quadraticCurveTo(...a);else c.bezierCurveTo(...a)}if(w){c.strokeStyle=color;c.lineWidth=w;c.stroke()}else{c.closePath();c.fillStyle=color;c.fill()}}
function line(c,x,y,X,Y,col,w=1){path(c,[[x,y],[X,Y]],col,w)}
function blit(c,img,x=0,y=0,w=W,h=H){c.drawImage(img.canvas||img,x,y,w,h)}

// Одинаковые геометрия, освещение и материалы в отдельном потоке и в резервном режиме.
// Из проигрывателя сюда поступают только данные для отрисовки двух сторон кассеты.
export function createTapeScene({bg,view,stamp,sign,flat=false}){
const ctx=bg.getContext('2d',{alpha:false});
const backs=[],music=[],labels=[];
let orbit,orbitKey;
let obj,lastBack=-1,design,logoStyle,size,flatImage;
function print(c,txt,x,y,size,color,weight=600,space=0,align='left'){
 c.textAlign=align;c.fillStyle=color;c.font=weight+' '+size+'px "Segoe UI",sans-serif';c.letterSpacing=space+'px';c.fillText(txt,x,y)
}
function artwork(id){
 let c=canvas(1024,1024,.625),[ink,deep,a,b,white,vio]=music[id].pal;
 seed=52+id;
 rect(c,0,0,1024,1024,linear(c,0,800,1024,0,ink,deep,ink));glow(c,773,297,695,670,a,.87);
 let X=649,Y=419,R=248;
 for(let i=0;i<1800;i++){
   let x=rng()*1024,y=rng()*1024,s=.2+1.4*rng()**8;c.globalAlpha=rng()*.91;disk(c,x,y,s,white)
 }c.globalAlpha=1;
 for(let i=0;i<7;i++){c.beginPath();c.arc(X,Y,R+12+i**2*8.95,0,tau);c.lineWidth=.94;c.strokeStyle=white+'4f';c.stroke()}
 glow(c,X,Y,415,409,b,.59);disk(c,X,Y,R,linear(c,500,165,691,655,white,b,a,deep));
 if(id===1)disk(c,X+39,Y+32,R-25,linear(c,520,165,794,623,'#ffb466',a,deep));
 if(id===2)disk(c,X+21,Y+29,R-39,linear(c,441,165,760,702,deep,ink));
 for(let n=0;n<6;n++){
  let t=n/6,lo=n>3?ink:deep;
  function point(x,k){
   let u=x/1024;return [x,493+n*84-135*u+112*sin(3.92*u+t*4+id)+43*sin(8.81*u+t*6+id*.41)+34*cos(10*u-t*4)+k*(103+70*cos(3*u+n))]}
  const p=[];for(let x=0;x<=1024;x+=4)p.push(point(x,0));
  path(c,[...p,[1024,1024],[0,1024]],linear(c,152,660,698,433,ink,lo,n%2?deep:a,lo));
  for(let i=0;i<62;i++){let pp=[];for(let x=0;x<=1024;x+=8)pp.push(point(x,i/48));
   path(c,pp,linear(c,0,0,1024,0,vio+'18',b+'52',white+'96',vio+'6a',white+'7a'),i===0?2.36:max(.32,1-i*.012))
  }
 }
 c.save();c.globalCompositeOperation='screen';glow(c,836,418,402,90,b,.51);glow(c,234,724,326,196,vio,.45);c.restore();
 let d=c.getImageData(0,0,c.canvas.width,c.canvas.height);for(let i=0;i<d.data.length;i+=4){let n=rng()*19-9;for(let j=0;j<3;j++)d.data[i+j]+=n}c.putImageData(d,0,0);return c.canvas
}
// Отражения и штриховка гравируются в статичную подложку один раз при смене стороны.
function engraved(c,id,a,b,white){
 const x=989,y=217;
 rect(c,0,0,W,H,linear(c,0,0,W,H,'#151518','#19191d','#292529','#141316'));
 glow(c,x,y,608,336,a,.38);glow(c,1300,30,392,142,b,.16);
 c.save();c.translate(x,y);
 const brass=linear(c,-400,-200,434,165,'#86694a',white,'#8e6539',b,'#e1b580');
 const ring=(r,start,end,w,col)=>{c.strokeStyle=col;c.lineWidth=w;c.beginPath();c.arc(0,0,r,start,end);c.stroke()};
 for(let j=0;j<68;j++)ring(161+2.42*j,0,tau,.74,j%4?'#f3d9a41a':'#ffe6c330');
 for(let s of [-1,1]){
  const t=s===1?-.22:PI+.21;
  ring(337,t-.7,t+.7,1.4,'#e9c88b66');ring(344,t-.52,t+.52,.7,'#e9c88b73');
  ring(337,t-.25,t+.124,2.1,brass);
  for(let i=-20;i<=20;i++){
    const u=t+i*.024,r=332-(i%5?2.8:8);
    line(c,cos(u)*r,sin(u)*r,cos(u)*333,sin(u)*333,'#e5c688a1',i%5?.73:1.55);
  }
  const p=t+.124;
  disk(c,337*cos(p),337*sin(p),3.7,white);glow(c,337*cos(p),337*sin(p),48,23,b,.45)
 }
 c.restore();
 const rim=linear(c,0,0,W,0,'#c7aa72','#826037',white,b,'#d8954d','#a07742',white);
 for(let j=0;j<34;j++){
   const k=j/33;
   c.globalAlpha=j%11===0?.71:.13+.29*k;
   path(c,[[-10,320+k*108],[377,325+193*k,512,-87+290*k,830,166+72*k],[1163,370-148*k,1267,25+158*k,1461,48-93*k]],rim,j%11===0?1.49:.81);
 }
 c.globalAlpha=1;
 c.globalCompositeOperation='screen';
 glow(c,651,130,243,79,a,.32);glow(c,1254,139,145,72,b,.43);
 seed=171+id;for(let i=0;i<165;i++){
   const px=478+960*rng(),py=H*rng(),r=rng()**4*1.65+.25;
   disk(c,px,py,r,b+'ab');if(r>1.67)glow(c,px,py,12,10,b,.24)
 }
 c.globalCompositeOperation='source-over';
 rect(c,0,0,W,H,linear(c,0,0,W,0,'#17171b',[.23,'#19191af1'],[.47,'#18161942'],[.69,'#29232100'],'#100e0e12'));
 rect(c,0,0,W,H,vert(c,0,H,'#0807102b',[.67,'#0e0d1200'],'#0b0b10bf'));
 glow(c,987,394,341,45,'#050506',.9);
 return c.canvas
}

function backdrop(id){
 const c=backs[id]||canvas(W,H),[ink,deep,a,b,white,vio]=music[id].pal;
 c.reset();backs[id]=c;
 if(design==='agata')return engraved(c,id,a,b,white);
 rect(c,0,0,W,H,linear(c,0,0,W,H,'#0e1223',ink,deep,ink));
 glow(c,1152,131,737,599,a,.74);glow(c,655,372,690,524,vio,.45);glow(c,870,211,424,356,b,.26);
 seed=17;
 for(let j=0;j<440;j++){let x=rng()*W,y=rng()*H;disk(c,x,y,rng()**3*1.6+.26,white+'75')}
 for(let s=0;s<3;s++){
  for(let i=0;i<66;i++){
   let r=i/66;
   let y=207+s*76-32*id;
   c.globalAlpha=.46*(1-r)**1.3;
   path(c,[[167,y],[578,402+58*s-24*id,649,65+r*243,993,172+r*94],[1350,415-r*72,1464,-170+r*416,1574,-72+r*306]],linear(c,175,0,W,0,deep,a,white,b,white),i===0?2:.76)
  }
 }
 c.globalAlpha=1;
 c.globalCompositeOperation='screen';glow(c,1338,102,211,219,b,.62);glow(c,656,253,259,76,a,.41);
 c.globalCompositeOperation='source-over';rect(c,0,0,W,H,linear(c,0,0,W,0,'#0f1426','#10152bf3',[.354,'#0b1124bd'],[.54,'#0b102316'],[.86,'#0c0d240a'],'#0a14224d'));
 rect(c,0,0,W,H,vert(c,0,H,'#0c112028',[.76,'#0f102000'],'#0a0c1cb5'));
 glow(c,1007,393,351,49,'#030612',.96);glow(c,980,387,206,17,'#050611',.78);
 return c.canvas
}

function label(id,face=id%2){
 // Repaint the same surface on each flip. Keep it available for WebGL context restoration.
 let c=labels[face]??=canvas(1000,640),[ink,deep,a,b,white,vio]=music[id].pal;
 c.reset();
 rect(c,0,0,1000,640,linear(c,85,602,743,0,'#262838','#080a15','#34324b','#151628'));
 for(let k=0;k<296;k++){
  line(c,0,8+k*2.15,1000,8+k*2.15,k%2?'#ffffff1d':'#060710c4',.9);
 }
 for(let [border,tone] of [[45,'#040715'],[47,'#ffffff8e'],[49,'#111122']])rect(c,border,border-16,1000-border*2,508-(border-45)*2,tone,39);
 c.save();c.beginPath();c.roundRect(54,37,892,491,34);c.clip();
 const m=music[id],image=m.art||orbit;
 const h=image.naturalHeight||image.height;
 c.drawImage(image,0,h*18/1024,image.naturalWidth||image.width,h*751/1024,41,20,920,597);
 if(!m.art&&m.track){
   c.save();c.translate(41,20-18*597/751);c.scale(920/1024,597/751);
   rect(c,82,728,860,127,m.pal[0],13);blit(c,stamp,108,741,100,100);
   const initials=m.kind.split(/\s+/).slice(0,3).map(n=>n[0]).join('').toUpperCase();
   print(c,initials+'    /    ZVUK NOVA',242,815,59,m.pal[4],780);c.restore();
 }
 if(music[id].art){
   rect(c,50,37,916,503,linear(c,0,0,938,412,deep+'f7',ink+'76',a+'22'));
   rect(c,623,56,142,142,'#ffffffff',10);
   c.drawImage(music[id].art,628,61,132,132);
 }
 rect(c,50,37,916,503,linear(c,0,0,900,0,'#070917aa','#05072312','#0c061100'));
 rect(c,54,387,892,147,vert(c,387,537,'#07091f04','#06061ce6'));
 rect(c,78,79,71,71,white,8);print(c,face?'B':'A',113,134,54,ink,800,0,'center');
 const fit=(v,width,px)=>{c.font='800 '+px+'px "Segoe UI"';let s=v;while(s.length>1&&c.measureText(s).width>width)s=s.slice(0,-1);return s===v?v:s.trimEnd()+'…'};
 const s=music[id].name.length>11?42:60;
 print(c,fit(music[id].name,403,s),172,133,s,white,800,-1);
 print(c,fit(music[id].kind,480,28),81,188,28,white,600);
 c.save();
 c.shadowColor='#080c22ce';c.shadowBlur=10;c.shadowOffsetY=3;blit(c,logoStyle==="mono"?stamp:sign,792,58,132,132);
 c.restore();
 for(let side of [-1,1]){
  let x=500+side*360;
  for(let i=0;i<8;i++){let k=i*4;
   rect(c,x-64,250+k,128,2,white+'a5')
  }
  print(c,side===-1?'TYPE II':'NR',x,344,23,white,700,1,'center')
 }
 print(c,music[id].art?'N O V A    •    S E S S I O N S':music[id].kind.trim().split(/\s+/).slice(0,3).map(s=>s[0]).join('').toUpperCase()+'     /     Z V U K   N O V A',84,488,21,white,750);
 print(c,music[id].n+'   /   STEREO',915,488,18,white,670,1,'right');
 c.restore();
 for(let [r,tone] of [[107,'#090d18'],[103,'#b3afc1'],[101,'#131827'],[93,'#040515']])rect(c,290-r,300-r,420+2*r,2*r,tone,r);
 for(let i=0;i<=26;i++){let x=373+i*9.76;rect(c,x,399,1.9,i%5===3?17:8,'#cfdeef')}
 return c.canvas
}
function stage3(){
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(28,2.2,.9,975);
 const renderer=new T.WebGLRenderer({canvas:view,antialias:true,alpha:true,powerPreference:'low-power'});
 renderer.setClearColor(0,0);
 const txt=el=>{let tex=new T.CanvasTexture(el);tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=min(4,renderer.capabilities.getMaxAnisotropy());return tex};
 const covers=[txt(labels[0].canvas),txt(labels[1].canvas)];
 if(room)scene.environment=environment();
 else{
 let env=canvas(1024,512);
 rect(env,0,0,1024,512,vert(env,0,512,'#e1e3ff','#4b4d79','#09102f','#191e38','#070b21'));
 for(let [x,y,w,h,t] of [[142,85,327,76,'#ffffff'],[642,53,107,281,'#c7ffff'],[724,321,183,45,'#ffb3cf'],[234,290,313,25,'#ede5ff'],[779,193,245,32,'#9487ff'],[12,0,59,441,'#baf8ff'],[96,188,279,17,'#91dce9']])rect(env,x,y,w,h,t);
 let e=txt(env.canvas);e.mapping=T.EquirectangularReflectionMapping;scene.environment=e;
 }
 scene.environmentIntensity=1.38;
 let base=new T.Group();scene.add(base);
 function lamp(x,y,z,color,intensity){let l=new T.DirectionalLight(color,intensity);l.position.set(x,y,z);scene.add(l);return l}
 const key=lamp(-5,5,3,'#ebfdff',2.4),sun=lamp(5,1.6,2,'#ac87ff',2.64),edge=lamp(.3,-3,-1,'#82e1ff',3.3);
 const mat=(color,metalness=.6,roughness=.29)=>new T.MeshStandardMaterial({color,roughness,metalness});
 const metal=mat('#d6def3',.89,.2),black=mat('#0a0c15',.12,.36),edgeMetal=mat('#7d89a4',.89,.17),obsidian=mat('#242538',.58,.22),smoke=mat('#424563',.63,.19),silver=mat('#f9fafb',.48,.24),brown=mat('#301a24',.21,.38);
 const ice=mat('#9bfbd9',.44,.24);
 function mesh(parent,g,m,x=0,y=0,z=0){let obj=new T.Mesh(g,m);obj.position.set(x,y,z);parent.add(obj);return obj}
 function cyl(parent,m,x,y,z,r,h,segs=44){let o=mesh(parent,new T.CylinderGeometry(r,r,h,segs),m,x,y,z);o.rotation.x=PI/2;return o}
 function block(parent,m,x,y,z,w,h,d){return mesh(parent,new T.BoxGeometry(w,h,d),m,x,y,z)}
 function hoop(parent,m,x,y,z,r,t){return mesh(parent,new T.TorusGeometry(r,t,6,56),m,x,y,z)}
 function box(s,x,y,w,h,r){
  s.moveTo(x+r,y);s.lineTo(x+w-r,y);s.quadraticCurveTo(x+w,y,x+w,y+r);s.lineTo(x+w,y+h-r);s.quadraticCurveTo(x+w,y+h,x+w-r,y+h);s.lineTo(x+r,y+h);s.quadraticCurveTo(x,y+h,x,y+h-r);s.lineTo(x,y+r);s.quadraticCurveTo(x,y,x+r,y);return s
 }
 function slab(group,s,mat,z,d,bevel=.23){
  let g=new T.ExtrudeGeometry(s,{depth:d,bevelEnabled:bevel>0,bevelThickness:bevel,bevelSize:bevel,bevelSegments:2,curveSegments:12});
  return mesh(group,g,mat,0,0,z)
 }
 function screw(parent,x,y,a){
  cyl(parent,black,x,y,5.08,2.1,.37);hoop(parent,edgeMetal,x,y,5.28,1.96,.14);
  cyl(parent,metal,x,y,5.34,1.46,.18);hoop(parent,metal,x,y,5.4,1.38,.13);
  for(let j=0;j<2;j++)block(parent,black,x,y,5.473,2.03,.37,.09).rotation.z=a+j*PI/2
 }
 slab(base,box(new T.Shape(),-49.1,-31.1,98.2,62.2,3.8),black,-1.48,2.96,.28);
 const backlight=new T.MeshBasicMaterial({color:'#6399aa'});
 const band=new T.MeshBasicMaterial({color:'#180c18'});
 const edgeBand=new T.MeshBasicMaterial({color:'#723742'});
 const panels=[],motions=[];
 for(let side of [0,1]){
  let f=new T.Group();base.add(f);f.rotation.y=side*PI;
  block(f,backlight,0,2,1.96,45,19,.14);
  for(let n=0;n<31;n++)block(f,obsidian,-15+n,2,2.1,.15,18,.1);
  const outer=box(new T.Shape(),-49.45,-31.45,98.9,62.9,3.65);
  let hole=box(new T.Path(),-30.5,-7.5,61,19,9.5);outer.holes.push(hole);
  const veneer=slab(f,outer,obsidian,1.21,3.4,.43);
  const skin=box(new T.Shape(),-49.37,-31.37,98.74,62.74,3.65);skin.holes.push(box(new T.Path(),-30.54,-7.54,61.08,19.08,9.54));
  const g=new T.ShapeGeometry(skin,18),uv=g.attributes.uv,v=g.attributes.position;
  for(let i=0;i<uv.count;i++)uv.setXY(i,.5+v.getX(i)/100,.5+v.getY(i)/64);
  let top=new T.MeshStandardMaterial({map:covers[side],roughness:.36,metalness:.18});
  panels.push(top);mesh(f,g,top,0,0,5.061);
  for(let s of [-1,1]){
   screw(f,s*45.62,27.56,.64*s);screw(f,s*45.62,-27.86,1.28*s);
   block(f,smoke,s*49.92,.1,2.66,.25,47,2.38);
   for(let j=0;j<4;j++)block(f,edgeMetal,s*(43.14+j*.81),31.95,2.77,.45,.12,2.97);
   block(f,metal,s*23.4,31.89,2.68,10.36,.1,2.27)
  }
  const flap=new T.Shape();flap.moveTo(-33,-31.34);flap.lineTo(-29.5,-20.3);flap.lineTo(29.5,-20.3);flap.lineTo(33,-31.34);flap.closePath();
  slab(f,flap,smoke,5.08,1.18,.24);
  for(let i=0;i<22;i++)block(f,obsidian,0,-21.5-i*.43,6.51,57+i*.28,.17,.08);
  for(let s of [-1,1]){
   for(let x of [11,23.44]){
     let r=x===11?1.95:2.7;
     cyl(f,black,s*x,-26.85,6.62,r,.3);hoop(f,metal,s*x,-26.85,6.84,r-.06,.13);
     hoop(f,obsidian,s*x,-26.85,6.82,r-.37,.22)
   }
  }
  block(f,black,0,-26.65,6.79,11,3.5,.23);
  for(let i=-1;i<2;i++)block(f,metal,i*3,-26.65,6.93,1.3,1.16,.22);
  cyl(f,black,0,-15.65,5.2,2.4,.3);screw(f,0,-15.65,-.67);
  // Две видимые части рулонов. Прорези в шпинделях вращаются с катушками.
  let pair=[];
  for(let s of [-1,1]){
   const x=s*21;
   const pack=new T.Group();pack.position.set(x,2,2.56);f.add(pack);cyl(pack,band,0,0,0,1,.49,88);
   for(let j=0;j<17;j++)mesh(pack,new T.RingGeometry(1-.024*j-.006,1-.024*j,96),j%2?edgeBand:band,0,0,.26);
   const hub=new T.Group();hub.position.set(x,2,3.46);f.add(hub);
   cyl(hub,edgeMetal,0,0,-.18,7.86,.34);
   cyl(hub,black,0,0,.02,6.98,.42);
   hoop(hub,silver,0,0,.31,7.36,.53);
   hoop(hub,edgeMetal,0,0,.32,6.24,.36);
   cyl(hub,black,0,0,.32,5.82,.12);
   for(let i=0;i<6;i++){
    let th=i*PI/3;
    block(hub,silver,5.42*cos(th),5.42*sin(th),.69,2.4,1.72,.8).rotation.z=th;
   }
   for(let i=0;i<8;i++){let th=i*.25*PI;cyl(hub,obsidian,3.6*cos(th),3.6*sin(th),.47,.34,.15,9)}
   hoop(hub,metal,0,0,.51,2.3,.27);
   pair.push({hub,pack})
  }
  motions.push(pair);
  slab(f,box(new T.Shape(),-30.1,-7.08,60.2,18.16,9.05),new T.MeshStandardMaterial({color:'#bdd1ff',metalness:.61,roughness:.14,transparent:true,opacity:.099,depthWrite:false}),4.79,.02,0);
  for(let i=-7;i<=7;i++){block(f,i===0?silver:edgeMetal,i*1.22,-3.04,4.92,.17,i%3===0?2.36:1.04,.1)}
  // Статика корпуса объединена по материалам. В динамике остаются четыре узла.
  function batch(parent){
   const parts=new Map();
   for(let obj of [...parent.children]){
    if(!obj.isMesh||obj.material.transparent)continue;
    obj.updateMatrix();const g=obj.geometry;
    // Keep indexed cylinders and rings indexed when merging them with extruded parts.
    if(!g.index){
      const ids=new Uint32Array(g.attributes.position.count);
      for(let i=0;i<ids.length;i++)ids[i]=i;
      g.setIndex(new T.BufferAttribute(ids,1));
    }
    g.applyMatrix4(obj.matrix);let a=parts.get(obj.material)||[];a.push(g);parts.set(obj.material,a);parent.remove(obj)
   }
   for(let [m,a] of parts)mesh(parent,U.mergeGeometries(a),m)
  }
  for(let {hub,pack} of pair){batch(hub);batch(pack)}
  batch(f);
 }
 camera.position.set(0,0,290);camera.lookAt(0,0,0);
 function resize(){
  const [w,h,dpr]=size,k=min(1.75,max(1.24,dpr),820/h);
  if(!w||!h)return;
  camera.aspect=w/h;camera.updateProjectionMatrix();renderer.setSize(round(w*k),round(h*k),false)
 }
 function show(t,p,id=0,turn=0,kick=0,light=0,scale=1,depart=null){
  backlight.color.set(music[id].pal[2]);sun.color.set(music[id].pal[3]);sun.intensity=2.2+light;
  const w=(p-.5)*.032;
  base.position.set(0,-.7+kick*3,0);
  base.scale.setScalar(min(1.453,camera.aspect*.875)*scale);
  base.rotation.order='ZXY';base.rotation.set(-.217+.03*kick,-.336+turn*PI,.148+w+.027*kick);
  const dot=cos(-.336+turn*PI);
  for(let i=0;i<2;i++)for(let {hub,pack} of motions[i])hub.visible=pack.visible=i===0?dot>-.45:dot<.45;
  for(let j=0;j<2;j++)for(let k=0;k<2;k++){
   let {hub,pack}=motions[j][k];const hold=depart&&depart.side===j;let progress=hold?depart.progress:p,f=k?progress:1-progress;
   let r=sqrt(82+295*f);pack.scale.set(r,r,1);
   hub.rotation.z=(hold?depart.time:t)*25/((r+(k?sqrt(82):sqrt(377)))*.5);
  }
  renderer.render(scene,camera)
 }
 resize();
 return {
   show,resize,
   prepare:()=>renderer.compileAsync(scene,camera),
   dispose(){
     const freed=new Set();
     scene.traverse(o=>{
       for(const x of [o.material,o.material?.map,o.geometry]){
         if(x&&!freed.has(x)){x.dispose();freed.add(x)}
       }
     });
     scene.environment?.dispose();renderer.dispose();renderer.forceContextLoss();
   },
   face:i=>{covers[i].needsUpdate=true}
 };
}


function tint(t,img){
 const colors=t.colors.slice();
 if(img){
   const c=canvas(14,14);c.drawImage(img,0,0,14,14);
   const p=c.getImageData(0,0,14,14).data;
   for(let i=0;i<p.length;i+=4)colors.push('#'+[p[i],p[i+1],p[i+2]].map(n=>n.toString(16).padStart(2,'0')).join(''));
 }
 const hues=colors.map(x=>new T.Color(x).getHSL({},T.SRGBColorSpace)).sort((x,y)=>y.s*y.l*(1-y.l)-x.s*x.l*(1-x.l));
 let hash=0;for(const letter of t.release)hash=(Math.imul(hash,31)+letter.codePointAt(0))>>>0;
 const h=hues[0]?.h??(hash?(hash%360)/360:.495);
 const h2=hues.find(q=>q.s>.18&&abs(q.h-h)>.098&&abs(q.h-h)<.9)?.h??(h+.185)%1;
 const tone=(v,s,l)=>'#'+new T.Color().setHSL(v,s,l,T.SRGBColorSpace).getHexString();
 if(design==='agata') {
   // Обложка меняет оттенок отражений, основной свет всегда янтарный.
   const warm=.098+.014*Math.cos(2*Math.PI*h);
   return ['#101014','#353033',tone(warm,.46,.47),'#eac080','#fff0d3',tone(warm+.014,.58,.7)];
 }
 return [tone(h2,.58,.085),tone(h2,.56,.295),tone(h,.78,.5),tone(h,.95,.774),'#fff8ef',tone(h2,.83,.68)]
}
function renderLabel(id,t,art){
 const artist=t.artist;design=t.design;logoStyle=t.logoStyle;
 const pal=tint(t,art);
 music[id]={name:t.name,kind:artist,n:t.n,pal,art,track:t.track};
 if(!art){
   const key=pal[2]+pal[5];
   if(orbitKey!==key){orbitKey=key;orbit=artwork(id)}
 }
 backdrop(id);lastBack=-1;
 const paint=label(id,id);
 if(flat)flatImage=paint;else obj?.face(id);
 music[id].art=null;
}
// При пропуске кадров кадр восстанавливается по позиции звука, без очереди
// пропущенных поворотов. Рисуем только текущую и уходящую стороны.
let disposed=false;
async function frame({size:bounds,faces,active,turn,clock,progress,side,f,lift,light,zoom,depart}){
 const resize=!size||bounds.some((n,i)=>n!==size[i]);
 size=bounds;
 if(resize)obj?.resize();
 for(const entry of faces)renderLabel(entry.id,entry.record,entry.image);
 if(!music[active])throw Error('Нет данных кассеты');
 const initial=!music[1-active];
 if(initial){
   music[1-active]=music[active];
   if(!flat){
     const reverse=labels[1-active]=canvas(1000,640);
     reverse.drawImage(labels[active].canvas,0,0);
   }
 }
 if(turn||lastBack!==active){
   blit(ctx,backs[turn?turn.old:active]||backs[active]);
   if(turn){ctx.globalAlpha=turn.opacity;blit(ctx,backs[active]);ctx.globalAlpha=1}
   lastBack=turn?-1:active;
 }
 if(flat){
   if(flatImage){
     view.width=flatImage.width;view.height=flatImage.height;
     view.getContext('2d').drawImage(flatImage,0,0);flatImage=null;
   }
 }else{
   if(!obj){
     obj=stage3();
     // Даже в отдельном потоке синхронная компиляция задерживает компоновку окна на GPU.
     await obj.prepare();
     if(disposed)return;
   }
   obj.show(clock,progress,side,f,lift,light,zoom,depart);
 }
 // An idle side only needs its label. Keep the previous backdrop through the crossfade.
 if(!turn&&backs[1-active]){backs[1-active].canvas.width=1;backs[1-active]=null}
 return music[active].pal[2];
}
return {frame,dispose(){disposed=true;obj?.dispose();orbit=null;for(const c of [...backs,...labels])if(c)c.canvas.width=1}};
}
