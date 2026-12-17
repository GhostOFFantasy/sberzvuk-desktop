// Подготовка локальных файлов без доступа к GitHub, изменения ветки и тегов.
import {createHash,verify,createPublicKey} from 'node:crypto';
import {copyFileSync,existsSync,mkdirSync,readFileSync,statSync,writeFileSync} from 'node:fs';
import {join,resolve,dirname,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(import.meta.dirname,'..');
const OWNER='GhostOFFantasy', REPO='sberzvuk-desktop';
const fail=msg=>{throw new Error(msg)};

// Проверяем обе подписи minisign (Tauri) до публикации метаданных.
export function checkSignature(file,signature,version){
  const parse=s=>Buffer.from(s,'base64').toString('utf8').trim().split(/\r?\n/);
  const conf=JSON.parse(readFileSync(join(root,'src-tauri/tauri.conf.json')));
  const pub=Buffer.from(parse(conf.plugins.updater.pubkey)[1],'base64');
  const [,encoded,comment,global]=parse(signature);
  const signed=Buffer.from(encoded,'base64');
  const key=createPublicKey({format:'der',type:'spki',key:Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),pub.subarray(10)])});
  const data=readFileSync(file);
  const msg=signed.toString('ascii',0,2)==='ED'?createHash('blake2b512').update(data).digest():data;
  const trusted=comment.replace(/^trusted comment: /,'');
  if(!signed.subarray(2,10).equals(pub.subarray(2,10))||
     !verify(null,msg,key,signed.subarray(10))||
     !verify(null,Buffer.concat([signed.subarray(10),Buffer.from(trusted)]),key,Buffer.from(global,'base64'))||
     !trusted.split(/\s+/).includes('version:'+version))fail('Не удалось подтвердить подпись и версию обновления');
}

export function prepare(nsisDir,next,notes,signBridge){
 const tag='v'+next;
  const built = join(nsisDir, `Zvuk Nova_${next}_x64-setup.exe`);
  if (!existsSync(built) || !existsSync(built + '.sig')) fail(`Не найден собранный установщик: ${built}`);
  const dist = join(root, 'dist', 'release');
  mkdirSync(dist, { recursive: true });
  const setupName = `Zvuk-Glass-Setup-${next}.exe`;
  const setup = join(dist, setupName);
  copyFileSync(built, setup);
  const signature = readFileSync(built + '.sig', 'utf8').trim();
  checkSignature(setup,signature,next);
  const url = `https://github.com/${OWNER}/${REPO}/releases/download/${tag}/${setupName}`;
  const pubDate = new Date().toISOString();

  // Описание обновления с подписью (Tauri). Версии с 2.2.2 читают update.json.
  const platform = { signature, url };
  const platforms = { 'windows-x86_64': platform, 'windows-x86_64-nsis': platform };
  writeFileSync(join(dist, 'update.json'), JSON.stringify({ version: next, notes, pub_date: pubDate, platforms }, null, 2));
  // Мостик для копий до 2.3.0 включительно (они читают latest.json): после перехода на нумерацию 2.2.x
  // их номер выше нового, поэтому здесь объявляем 2.3.1 — они ставят текущую версию и дальше читают update.json.
  const num = (v) => v.split('.').map(Number).reduce((s, x) => s * 1000 + x, 0);
  const bridgeVersion = num(next) > num('2.3.0') ? next : '2.3.1';
  const bridgeNotes = bridgeVersion === next ? notes : `Переход на новую нумерацию версий: после установки будет версия ${next}.\n\n${notes}`;
  // Модуль обновлений сверяет версию, записанную в подписи, с объявленной — поэтому для мостика тот же
  // установщик подписываем ещё раз своим ключом с привязкой к версии мостика.
  let bridgePlatforms = platforms;
  if (bridgeVersion !== next) bridgePlatforms = signBridge(setup, bridgeVersion, url);
  writeFileSync(join(dist, 'latest.json'), JSON.stringify({ version: bridgeVersion, notes: bridgeNotes, pub_date: pubDate, platforms: bridgePlatforms }, null, 2));
  // для копий 1.x на Electron: они читают latest.yml и сами переходят на новую версию
  const sha512 = createHash('sha512').update(readFileSync(setup)).digest('base64');
  const size = statSync(setup).size;
  writeFileSync(
    join(dist, 'latest.yml'),
    `version: ${next}\nfiles:\n  - url: ${setupName}\n    sha512: ${sha512}\n    size: ${size}\npath: ${setupName}\nsha512: ${sha512}\nreleaseDate: '${pubDate}'\n`
  );


  const packs = JSON.parse(readFileSync(join(root,'dist','packs','index.json'),'utf8')).map(p=>{
    const file=join(root,'dist','packs',p.name)
    if (p.version!==next || createHash('sha256').update(readFileSync(file)).digest('hex')!==p.sha256) fail('Проверьте пакет '+p.name)
    const dest = join(dist,p.name); copyFileSync(file,dest); return dest
  })
  const files = [setup, ...packs, join(dist, 'update.json'), join(dist, 'latest.json'), join(dist, 'latest.yml')];
  const manifest=join(dist,'SHA256SUMS.txt');
  writeFileSync(manifest,files.map(p=>createHash('sha256').update(readFileSync(p)).digest('hex')+'  '+basename(p)).join('\n')+'\n');
  return [...files,manifest];
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const {version}=JSON.parse(readFileSync(join(root,'package.json')));
  const win={};
  new Function('window',readFileSync(join(root,'src/renderer/changelog.js'),'utf8'))(win);
  const notes=win.ZG_CHANGELOG.find(e=>e.version===version).items.map(i=>'• '+i.title+'. '+i.text).join('\n');
  const dir=process.argv[2]||join(root,'src-tauri/target/release/bundle/nsis');
  for(const file of prepare(dir,version,notes))console.log(basename(file));
}
