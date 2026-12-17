// node scripts/perf/prism60.mjs <EXE>. Проверка встроенного WebView2 в отдельном профиле.
import {withPlayer} from './window.mjs';
import {setTimeout as wait} from 'node:timers/promises';
import {writeFileSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';

await withPlayer(process.argv[2],async({evaluate:e,send})=>{
 let count=0;
 const run=async(s,ms=160)=>{await e(s+';true');await wait(ms)};
 const check=async s=>{assert.equal(await e('Boolean('+s+')'),true,s);count++};
 async function until(s){
  for(let i=0;i<100;i++){if(await e('Boolean('+s+')')){count++;return}await wait(65)}
  console.log(await e('[App.route,document.querySelector(".nh-scene")?.className,document.querySelector(".nh-prism-view")?.dataset.art,document.getElementById("toasts").innerText,Player.playing]'));
  throw Error('Таймаут '+s)
 }
 const size=async(width,height)=>{await send('Emulation.setDeviceMetricsOverride',{width,height,mobile:false,deviceScaleFactor:1});await wait(400)};
 async function shot(name){
  if(!process.env.NOVA_SHOTS)return;
  const r=await send('Page.captureScreenshot',{format:'jpeg',quality:94});
  writeFileSync(join(process.env.NOVA_SHOTS,'p60-'+name+'.jpg'),Buffer.from(r.data,'base64'));
 }
 const click=async selector=>{
  const [x,y]=await e('(()=>{let r=document.querySelector("'+selector+'").getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()');
  for(const type of ['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,button:'left',clickCount:1,x,y});
  await wait(340)
 };
 await until('document.querySelector(".nh-video")');
 await run(`
  FX.on=()=>$('.nh-video')?.getAttribute('aria-pressed')==='true';
  FX.cam=()=>$('.nh-prism-view');
  FX.pos=()=>{let a=$('.nh-video').getBoundingClientRect(),b=$('.nh-backdrop').getBoundingClientRect();return a.width===b.width&&Math.abs(a.top-b.top)<1&&b.left-a.right>=5&&document.elementFromPoint(a.x+a.width/2,a.y+a.height/2)?.closest('button')===$('.nh-video')};
  FX.frames=0;FX.assets=0;
  const createScene=HomePrism.create;
  HomePrism.create=(...a)=>{const impl=createScene(...a),d=impl.draw;impl.draw=(...args)=>{FX.frames++;return d(...args)};return impl};
  const upload=WebGL2RenderingContext.prototype.texImage2D;
  WebGL2RenderingContext.prototype.texImage2D=function(...args){if(args.length===6&&this.canvas.classList.contains('nh-prism-view'))FX.assets++;return upload.apply(this,args)};
  FX.tracks[0].release.image={src:location.origin+'/home-day.jpg'};
  FX.tracks[1].release.image={src:location.origin+'/home-night.jpg'};
  FX.tracks[2].release.image={src:location.origin+'/missing-cover-60.png'};
 `);
 if(process.env.NOVA_ART){
  const art=readFileSync(process.env.NOVA_ART,'utf8');
  await run(art+';FX.tracks[0].release.image={src:artPrint(0).toDataURL("image/jpeg",.76)};FX.tracks[1].release.image={src:artPrint(1).toDataURL("image/jpeg",.76)}');
 }
 await check('FX.pos()&&!FX.on()&&!FX.cam()');await shot('start');
 await click('.nh-backdrop');await check('$(".nh-scene").dataset.stage==="mix"');
 await click('.nh-video');await until('FX.on()&&FX.cam()?.dataset.art==="fallback"');
 await check('Custom.s.homePrism&&Custom.s.homeBackdrop==="mix"&&FX.pos()');await shot('idle');
 await run('FX.saved=FX.frames',310);await check('FX.frames===FX.saved');
 await run('Player.playList(FX.tracks.slice(0,4),0)');
 await until('Player.playing&&FX.cam()?.dataset.art==="track"&&$(".nh-scene").classList.contains("nh-live")');
 await run('Player.seek(4.5);FX.saved=FX.frames',620);
 await check('FX.frames>FX.saved+2&&Viz.audioConsumers.size>=1');await shot('live');
 await run('Player.pause(); Player.seek(15.27)',490);await shot('inside');
 await run('FX.saved=FX.frames',380);
 await check('!Player.playing&&FX.frames===FX.saved&&!$(".nh-scene").classList.contains("nh-live")');
 await run('FX.uploads=FX.assets;Player.playAt(1)');
 await until('Player.index===1&&Player.playing&&FX.assets>FX.uploads');
 await run('Player.seek(5)',430);await shot('switch');
 await size(980,640);await check('FX.pos()&&FX.on()&&!!FX.cam()?.width');await shot('narrow');
 await run('document.body.classList.add("reduce-motion")',200);
 await run('FX.saved=FX.frames',350);await check('FX.frames===FX.saved&&!$(".nh-scene").classList.contains("nh-live")');
 await run('document.body.classList.remove("reduce-motion")',220);
 await until('FX.frames>FX.saved+1');
 await click('.nh-video');await check('!FX.cam()&&!FX.on()&&$(".nh-scene").dataset.stage==="mix"&&Player.playing');
 await click('.nh-backdrop');await check('$(".nh-scene").dataset.stage==="nova"&&FX.pos()');
 await click('.nh-video');await until('FX.on()&&FX.cam()?.dataset.art==="track"');
 await click('.nh-backdrop');await check('!FX.cam()&&!FX.on()&&$(".nh-scene").dataset.stage==="nova"');
 await click('.nh-video');await until('FX.on()&&FX.cam()?.dataset.art==="track"');
 await run('Player.playAt(2)');await until('Player.index===2&&FX.cam()?.dataset.art==="fallback"');
 await run('Player.playAt(1);Player.playAt(0)');await until('Player.index===0&&FX.cam()?.dataset.art==="track"');
 await run('App.navigate("liked")',620);await check('!FX.cam()&&Player.playing');
 await run('FX.saved=FX.frames',200);await check('FX.frames===FX.saved');
 await run('App.navigate("home")',600);await until('FX.on()&&FX.cam()?.dataset.art==="track"&&Player.playing');
 await check('document.querySelectorAll(".nh-prism-view").length===1');
 await run('Player.pause()',410);
 await check('Custom.s.homePrism===true');
 assert.equal(await e('window.zvuk.settings.get().then(s=>s.custom.homePrism)'),true);count++;
 console.log('Проверок',count,await e('[FX.frames,FX.assets,FX.cam().getContext("webgl2").getError()]'))
});
