// Время музыки, размеры окна и управление остаются в интерфейсе.
// Отдельный поток получает последнее состояние, без очереди кадров или аудиоданных.
const {sin,cos,abs,min,max,exp,PI,round}=Math;
const sat=x=>min(1,max(x,0));
const smooth=f=>sat(f)**2*(3-2*sat(f)),ease=(a,b,v)=>smooth((v-a)/(b-a));
const sign=new Image();sign.src='assets/agata065/Agata-Compact.svg';
const stamp=new Image();stamp.src='assets/agata065/Agata-Stamp.svg';
await Promise.all([stamp.decode(),sign.decode()]);

async function badge(img){
  const c=document.createElement('canvas');
  c.width=c.height=264;
  c.getContext('2d',{willReadFrequently:true}).drawImage(img,0,0,264,264);
  return createImageBitmap(c);
}

export function tape(host){
 const ctrl=new AbortController(),{signal}=ctrl,reduce=matchMedia('(prefers-reduced-motion: reduce)');
 const prop=document.createElement('div'),audio=Player.audio,bins=new Uint8Array(32);
 host.className='ns-tape';prop.className='ns-prop';host.append(prop);
 let bg,view,worker,local,ready=false,busy=false,requested=false,bootTimer=0;
 let size=[0,0,1],flat=false;
 let active=0,spin=0,turn,revision=0,raf=0,lit=.1,last=0,visible=true,key=null,clock=0,progress=0,start=-3,lastPaint=-1,live=true;
 const faces=[null,null];
 const still=()=>reduce.matches||document.body.matches('.reduce-motion,.perf-eco');
 function allowed(){
   return live&&visible&&!document.hidden&&host.isConnected&&!signal.aborted&&
     !document.body.matches('.win-hidden,.recap-film-open,.mini-mode')&&
     (host.closest('.ns-studio')||!document.body.matches('.np-open,.np-moving,.ns-open,.ui-scrolling'));
 }
 function kick(){
   if(!allowed())return;
   if(!ready||busy){requested=true;return}
   if(!raf)raf=requestAnimationFrame(draw);
 }
 function resize(){
   size=[prop.clientWidth,prop.clientHeight,devicePixelRatio||1];
   kick();
 }
 function screens(){
   bg?.remove();view?.remove();
   bg=document.createElement('canvas');view=document.createElement('canvas');
   bg.className='ns-ribbons';bg.width=1440;bg.height=431;
   prop.append(view);host.prepend(bg);
   host.classList.remove('ns-ready');
 }
 function shown(ink){
   clearTimeout(bootTimer);
   if(ink&&host.style.getPropertyValue('--ns-ink')!==ink)host.style.setProperty('--ns-ink',ink);
   if(!host.classList.contains('ns-ready')){
     host.classList.add('ns-ready');
     host.dataset.renderer=worker?'worker':flat?'flat':'webgl';
   }
 }
 function closeBitmap(face){face?.bitmap?.close()}
 function shutdown(){
   clearTimeout(bootTimer);worker?.terminate();worker=null;
   local?.dispose();local=null;
   for(const face of faces)closeBitmap(face);
 }
 // Если WebGL в рабочем потоке недоступен, сохраняем обычную 3D-кассету.
 // При отсутствии WebGL вообще остаётся плоская этикетка.
 async function fallback(simple=false){
   if(signal.aborted)return;
   shutdown();ready=busy=false;flat=simple;
   host.classList.toggle('ns-flat',simple);
   screens();
   const {createTapeScene,lightingReady}=await import('./nova-tape-scene.js');
   await lightingReady;
   if(signal.aborted)return;
   local=createTapeScene({bg,view,stamp,sign,flat:simple});
   for(const face of faces)if(face){face.dirty=true;face.bitmap=null}
   ready=true;resize();
 }
 async function startRenderer(){
   if(typeof Worker==='undefined'||typeof OffscreenCanvas==='undefined'||
      !HTMLCanvasElement.prototype.transferControlToOffscreen||typeof createImageBitmap==='undefined')return fallback();
   try{
     const [a,b]=await Promise.all([badge(stamp),badge(sign)]);
     if(signal.aborted){a.close();b.close();return}
     const renderer=worker=new Worker('./nova-tape-worker.js',{type:'module',name:'Nova Tape'});
     const fail=()=>{if(worker===renderer)void fallback()};
     renderer.onerror=e=>{e.preventDefault();fail()};
     renderer.onmessageerror=fail;
     renderer.onmessage=({data})=>{
       if(worker!==renderer||signal.aborted)return;
       if(data.type==='failed')return fail();
       if(data.type==='ready'){ready=true;kick();return}
       busy=false;shown(data.ink);
       if(requested){requested=false;kick()}
     };
     const ribbons=bg.transferControlToOffscreen(),model=view.transferControlToOffscreen();
     renderer.postMessage({type:'start',options:{bg:ribbons,view:model,stamp:a,sign:b}},[ribbons,model,a,b]);
     bootTimer=setTimeout(()=>{if(!ready||busy)fail()},8000);
   }catch{return fallback()}
 }
 function current(q){
   if(!turn)return spin;
   const u=sat((q-turn.at)/turn.d);
   return turn.from+turn.delta*(ease(0,.82,u)+.025*sin(PI*sat((u-.56)/.44)));
 }
 function track(){
   const t=Player.current,src=window.cover(t,600),style=window.Custom?.s;
   const k=String(t?.id||'')+src+style?.design+style?.logoStyle;
   if(k===key)return;
   const q=performance.now()/1000,from=current(q),front=round(from-.336/PI);
   const old=abs(front%2),rev=++revision;
   if(key!==null){
     spin=front+1;active=1-old;
     const depart=turn?.depart.side===old?turn.depart:{side:old,progress,time:clock};
     turn={at:q,d:max(.61,abs(spin-from)*.94),from,old,delta:spin-from,depart};
   }
   const record={
     track:!!t,name:t?.title||'Мой поток',artist:artistsText(t?.artists||[])||'Zvuk Nova',
     n:String(max(1,Player.index+1)).padStart(2,'0'),release:String(t?.release?.id||t?.release?.title||''),
     colors:window.palette(t)||[],design:style?.design,logoStyle:style?.logoStyle
   };
   closeBitmap(faces[active]);
   const face=faces[active]={record,dirty:true,bitmap:null,img:null};
   key=k;kick();
   if(!src||src.endsWith('/brand.png'))return;
   const img=new Image();img.crossOrigin='anonymous';img.decoding='async';img.src=src;
   img.decode().then(async()=>{
     if(signal.aborted||rev!==revision)return;
     // Не передаём URL и полноразмерный оригинал. Для этикетки нужно до 1024 px.
     const edge=min(1024,max(img.naturalWidth,img.naturalHeight));
     const bitmap=typeof createImageBitmap==='undefined'||local?null:
       await createImageBitmap(img,{resizeWidth:edge,resizeHeight:edge,resizeQuality:'high'});
     if(signal.aborted||rev!==revision){bitmap?.close();return}
     face.img=img;face.bitmap=bitmap;face.dirty=true;kick();
   }).catch(()=>{});
 }
 async function draw(ms){
   raf=0;if(!allowed()||!size[0]||!size[1])return;
   if(!ready||busy){requested=true;return}
   requested=false;
   const q=ms/1000,dt=min(.1,q-last),reduced=still();
   if(!turn&&!audio.paused&&ms-lastPaint<15.95&&!reduced){kick();return}
   lastPaint=ms;last=q;
   let f=current(q),u=turn?sat((q-turn.at)/turn.d):1;
   if(u>=1||reduced){turn=null;u=1;f=spin}
   clock=audio.currentTime;progress=sat(clock/(audio.duration||Player.current?.duration||1));
   let light=.1;
   if(!audio.paused&&AudioFX.analyser){AudioFX.analyser.getByteFrequencyData(bins);light=(bins[1]+bins[2]+bins[3])/765}
   lit+=(light-lit)*(1-exp(-dt*(light>lit?9:4)));
   const a=max(0,q-start);
   const lift=reduced?0:sin(PI*u)*.79+(a<.83?sin(7.5*a)*exp(-3.1*a)*.69:0);
   const updates=[],transfer=[];
   for(let id=0;id<2;id++){
     const face=faces[id];if(!face?.dirty)continue;
     const image=worker?face.bitmap:face.img;
     if(worker&&image)transfer.push(image);
     updates.push({id,record:face.record,image});
     if(!worker)closeBitmap(face);
     face.dirty=false;face.bitmap=null;
   }
   const frame={type:'frame',size,faces:updates,active,turn:turn?{old:turn.old,opacity:ease(.24,.79,u)}:null,
     clock,progress,side:abs(round(f-.336/PI)%2),f,lift,light:reduced?.1:lit,zoom:1-.18*sin(PI*u)**2,depart:turn?.depart};
   if(worker){
     busy=true;
     try{worker.postMessage(frame,transfer)}catch{for(const image of transfer)image.close();void fallback();return}
   }else{
     busy=true;
     const currentScene=local;
     try{
       const ink=await currentScene.frame(frame);
       if(signal.aborted||currentScene!==local)return;
       busy=false;shown(ink);
       if(requested)kick();
     }catch(error){
       if(signal.aborted||currentScene!==local)return;
       busy=false;
       if(!flat){void fallback(true);return}
       console.warn('Не удалось показать кассету',error);return;
     }
   }
   if(!flat&&(turn||!reduced&&(!audio.paused||a<.84||abs(lit-.1)>.004)))kick();
 }
 const ro=new ResizeObserver(resize);
 const io=new IntersectionObserver(entries=>{visible=entries.at(-1).isIntersecting;kick()});
 const mo=new MutationObserver(kick);
 screens();track();ro.observe(prop);io.observe(host);
 mo.observe(document.body,{attributes:true,attributeFilter:['class']});
 Player.events.addEventListener('track',track,{signal});
 window.addEventListener('nova:finish',track,{signal});
 window.addEventListener('resize',resize,{signal});
 for(const k of ['pause','loadedmetadata','seeked','ended'])audio.addEventListener(k,kick,{signal});
 audio.addEventListener('playing',()=>{start=performance.now()/1000;kick()},{signal});
 for(const el of [reduce,document])el.addEventListener(el===reduce?'change':'visibilitychange',kick,{signal});
 void startRenderer();
 return {host,move(to){
   const a=prop.getBoundingClientRect();to.append(host);const b=prop.getBoundingClientRect();
   if(a.width&&b.width&&!still()){
     const dx=a.left-b.left,dy=a.top-b.top;
     prop.animate([{transformOrigin:'0 0',transform:'translate('+dx+'px,'+dy+'px) scale('+a.width/b.width+','+a.height/b.height+')'},{transformOrigin:'0 0',transform:'none'}],{duration:650,easing:'cubic-bezier(.22,.7,.21,1)'});
   }
   track();resize();
 },run(on){live=on;kick()},dispose(){
   ctrl.abort();ro.disconnect();io.disconnect();mo.disconnect();cancelAnimationFrame(raf);shutdown();host.remove();
 }};
}
