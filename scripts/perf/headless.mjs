// Node 22+, после games-package.mjs. NOVA_HEADLESS_SHELL указывает на chrome-headless-shell.
// node scripts/perf/home-controls.mjs --headless
// Системные команды заменены локальными ответами. Нативное окно не создаётся.
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,stat,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,extname,sep,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'node:http';
import {setTimeout as wait} from 'node:timers/promises';
import {once} from 'node:events';

const root=fileURLToPath(new URL('../../dist/desktop',import.meta.url));
const types={'.html':'text/html','.js':'application/javascript','.mjs':'application/javascript',
  '.css':'text/css','.svg':'image/svg+xml','.jpg':'image/jpeg','.webp':'image/webp',
  '.png':'image/png','.woff2':'font/woff2'};

function bridge(){
  window.__ZG_ARGS__={extra:'headless'};
  const settings={version:'5.2.2',seenVersion:'5.2.2',quality:'high',volume:0,shuffle:false,custom:{design:'liquid'},skipWelcome:true};
  const invoke=async(cmd,p)=>{
    if(cmd==='app_icon'){
      const state=JSON.parse(localStorage.getItem('mockAppIcon')||'{}');
      if(!p?.mode)return state;
      if(!p.png.startsWith('iVBOR'))throw Error('PNG required');
      state.mode=p.mode;
      if(p.mode==='custom')state.custom=p.png;
      localStorage.setItem('mockAppIcon',JSON.stringify(state));
      (window.__iconCalls??=[]).push({mode:p.mode,refresh:p.refresh,png:p.png});
      return {found:2,updated:2,pinned:1,failed:0,shell:true,isolated:false};
    }
    if(cmd==='settings_get')return structuredClone(settings);
    if(cmd==='settings_set'){Object.assign(settings,structuredClone(p.patch));return true}
    if(cmd==='win_state')return {fullscreen:false,maximized:false};
    if(cmd==='yt_state')return {connected:false};
    if(cmd==='update_state')return {state:'idle',current:settings.version};
    if(cmd==='flow_action')throw Error('Тестовый профиль без подключения к сервису');
    if(cmd==='recap_state')return {};
    if(cmd==='recap_build')return {year:p.year,events:[],period:{
      startMs:Date.UTC(p.year,0),endMs:Date.UTC(p.year+1,0),current:p.year===new Date().getFullYear()
    }};
    if(cmd==='originals_catalog')return {items:[]};
    if(cmd==='games_config')return [];
    return null;
  };
  window.__TAURI__={core:{invoke},event:{listen:async()=>()=>{}},
    window:{getCurrentWindow:()=>({onCloseRequested:async()=>()=>{}})}};
}

async function serve(req,res){
  try{
    const path=resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname));
    const mime=types[extname(path)];
    if(!path.startsWith(root+sep)||!mime)throw Error();
    const file=await readFile(path);
    res.writeHead(200,{'Content-Type':mime,'Cache-Control':'max-age=300'});
    res.end(file);
  }catch{res.writeHead(404);res.end()}
}

export async function runHeadless(test,findWindow,connect){
  const bin=resolve(process.env.NOVA_HEADLESS_SHELL||'');
  if(!/^chrome-headless-shell(\.exe)?$/i.test(basename(bin))||!(await stat(bin)).isFile())
    throw Error('Укажите путь к chrome-headless-shell в NOVA_HEADLESS_SHELL');
  await stat(join(root,'index.html'));
  const fixture=await readFile(new URL('./fixture.js',import.meta.url),'utf8');
  const profile=await mkdtemp(join(tmpdir(),'nova-headless-'));
  const server=createServer(serve);
  let ws,app,stderr='';
  const errors=[];
  try{
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const url='http://127.0.0.1:'+server.address().port+'/index.html?ui-audit=1';
    app=spawn(bin,[
      '--headless','--mute-audio','--user-data-dir='+profile,'--remote-debugging-port=0',
      '--disable-background-networking','--no-first-run','--disable-default-apps',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
      '--autoplay-policy=no-user-gesture-required','--no-proxy-server','about:blank'
    ],{windowsHide:true,stdio:['ignore','ignore','pipe']});
    app.stderr.on('data',d=>stderr=(stderr+d).slice(-2000));
    await once(app,'spawn');
    let port;
    for(let i=0;i<130&&!port&&app.exitCode===null;i++){
      try{port=Number((await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0])}catch{}
      if(!port)await wait(100);
    }
    if(!port)throw Error('Headless not ready '+app.exitCode+' '+stderr);
    ws=new WebSocket(await findWindow(app,port,'about:blank'));
    await once(ws,'open');
    const send=connect(ws,errors);
    const evaluate=async expression=>{
      const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true});
      if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);
      return r.result.value;
    };
    await send('Runtime.enable');
    await send('Page.enable');
    await send('Network.enable');
    await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
    await send('Page.addScriptToEvaluateOnNewDocument',{source:'('+bridge.toString()+')();\n'+fixture});
    await send('Page.navigate',{url});
    for(let i=0;i<60&&!await evaluate('!!window.FX && !!window.App?.route');i++)await wait(140);
    if(!await evaluate('window.FX && App?.profile?.id==="demo" && !!App.route'))throw Error('Нет тестовой медиатеки');
    await send('Performance.enable');
    await wait(450);
    await test({send,evaluate,errors});
    if(errors.length)throw Error(errors.join('\n'));
  }finally{
    if(ws?.readyState===1)ws.send(JSON.stringify({id:900000,method:'Browser.close'}));
    ws?.close();
    server.close();
    server.closeAllConnections();
    if(app?.pid&&app.exitCode===null)await Promise.race([once(app,'exit'),wait(1300,undefined,{ref:false})]);
    if(app?.pid&&app.exitCode===null)app.kill();
    await rm(profile,{recursive:true,force:true,maxRetries:8,retryDelay:350});
  }
}
