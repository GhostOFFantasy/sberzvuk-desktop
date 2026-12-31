// Без записи настоящих ярлыков. Проверки Win32 выполняются отдельно в cargo test app_icons.
import {withPlayer} from './window.mjs';
import {setTimeout as wait} from 'node:timers/promises';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';

await withPlayer('--headless',async({evaluate:e,send,errors})=>{
  const q=s=>'document.querySelector('+JSON.stringify(s)+')';
  const click=async s=>{await e(q(s)+'.click();true');await wait(65)};
  const until=async expr=>{
    for(let i=0;i<80;i++){if(await e('Boolean('+expr+')'))return;await wait(65)}
    throw Error(expr);
  };
  const page=async()=>{
    await e('document.querySelector("[data-wn=close]")?.click();App.navigate("settings",{settingsTab:2});true');
    await until(q('.ai-box')+'?.offsetWidth');
    await wait(340);
  };
  const active=id=>until(q('[data-icon-id='+id+']')+'.ariaPressed==="true"&&'+q('.ai-box')+'.ariaBusy==="false"');
  const select=async id=>{await click('[data-icon-id='+id+']');await active(id)};
  const callCount=()=>e('window.__iconCalls?.length||0');
  const logo=()=>e(q('.brand .nova-mark')+'.getAttribute("src")');
  const theme=async id=>{await click('[data-cseg="design"][data-val='+id+']');await wait(160)};
  const shot=async label=>{
    if(!process.env.NOVA_ICON_SHOTS)return;
    const rect=await e('(()=>{const el=document.querySelector(".ai-box").closest("section");el.scrollIntoView({block:"center",behavior:"instant"});const {x,y,width,height}=el.getBoundingClientRect();return {x,y,width,height,scale:1.5}})()');
    await wait(200);
    const r=await send('Page.captureScreenshot',{format:'png',clip:rect});
    await writeFile(join(process.env.NOVA_ICON_SHOTS,label+'.png'),Buffer.from(r.data,'base64'));
  };
  const upload=async(bytes,name)=>{
    const data=bytes.toString('base64');
    await e(`(()=>{
      const i=document.querySelector('.ai-box input');
      const d=new DataTransfer();
      d.items.add(new File([Uint8Array.from(atob('${data}'),c=>c.charCodeAt(0))],'${name}'));
      i.files=d.files;i.dispatchEvent(new Event('change',{bubbles:true}));
    })()`);
    await wait(250);
  };
  await page();
  await active('auto');
  assert.equal(await callCount(),1);
  assert.equal(await e('window.__iconCalls[0].mode'),'auto');
  assert.match(await logo(),/glass.svg$/);
  assert.equal(await e('document.querySelectorAll(".ai-choice").length'),10);
  await e(q('[data-icon-id=agata]')+'.focus();true');
  assert.match(await e(q('.ai-pin img')+'.src'),/agata.svg$/);
  assert.equal(await callCount(),1);
  assert.match(await logo(),/glass.svg$/);
  await e('document.activeElement.blur();true');
  for(const id of ['stage','pulse','chalk','ink','miku','agata','nova','glass']){
    await select(id);
    assert.equal(await logo(),id==='nova'?'brand.png':'assets/icons/'+id+'.svg');
    assert.equal(await e('window.__iconCalls.at(-1).mode'),id);
    const bytes=Buffer.from(await e('window.__iconCalls.at(-1).png'),'base64');
    assert.equal(bytes.readUInt32BE(16),256);
    if(process.env.NOVA_ICON_SHOTS)await writeFile(join(process.env.NOVA_ICON_SHOTS,'icon-'+id+'.png'),bytes);
  }
  await theme('agata');
  assert.match(await logo(),/glass.svg$/);
  await select('nova');
  await send('Page.reload',{ignoreCache:true});
  await wait(650);
  await until('window.App?.route && window.__iconCalls?.[0]?.mode==="nova"');
  await page();
  await active('nova');
  assert.equal(await logo(),'brand.png');
  await theme('agata');
  await select('auto');
  assert.match(await logo(),/agata.svg$/);
  const old=await callCount();
  await shot('icons-agata');
  await theme('miku');
  await until(q('.nova-mark')+'.src.endsWith("miku.svg")');
  assert.equal(await callCount(),old+1);
  await shot('icons-miku');
  await theme('liquid');
  await until(q('.nova-mark')+'.src.endsWith("glass.svg")');
  await shot('icons-glass');
  await click('.ai-sync');
  assert.equal(await e('window.__iconCalls.at(-1).refresh'),true);
  assert.equal(await e(q('.ai-help')+'.hidden'),false);
  await upload(Buffer.from('not an icon'),'bad.png');
  assert.equal(await e(q('.ai-status')+'.classList.contains("ai-error")'),true);
  assert.match(await logo(),/glass.svg$/);
  await upload(await readFile('assets/icon.ico'),'nova.ico');
  await active('custom');
  await select('ink');
  await select('custom');
  await upload(await readFile('assets/icon.png'),'nova.png');
  await active('custom');
  assert.match(await logo(),/^data:image\/png/);
  const before=await logo();
  await send('Page.reload',{ignoreCache:true});
  await wait(650);
  await until('window.App?.route && window.AppIcons?.current.startsWith("data:image/")');
  await page();
  await active('custom');
  assert.equal(before,await logo());
  await select('auto');
  await e('Custom.set({design:"agata"});Custom.set({design:"liquid"});Custom.set({design:"miku"});true');
  await until(q('.nova-mark')+'.src.endsWith("miku.svg")');
  await e('window.zvuk.appIcon=async()=>{throw Error("Недоступно")};true');
  await click('[data-icon-id=ink]');
  await until(q('.ai-status')+'.classList.contains("ai-error")');
  assert.match(await logo(),/miku.svg$/);
  for(const width of [1440,1120,980]){
    await send('Emulation.setDeviceMetricsOverride',{width,height:720,deviceScaleFactor:1,mobile:false});
    await wait(200);
    assert.equal(await e('[...document.querySelectorAll(".ai-box,.ai-choice,.ai-bottom,.ai-grid")].some(n=>n.scrollWidth>n.clientWidth+1)'),false);
  }
  assert.deepEqual(errors,[]);
  console.log('PASS · icon gallery, preview, themes, shortcuts, PNG, ICO, persistence, invalid upload, races and layout');
});
