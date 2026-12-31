// Индекс доверенных файлов собирается вместе с плеером. ZIP читается по смещениям,
// без распаковки исполняемых модулей в каталог приложения.
import {createHash} from 'node:crypto'
import {mkdirSync,readFileSync,readdirSync,statSync,writeFileSync,existsSync,rmSync,renameSync} from 'node:fs'
import path from 'node:path'
const project=path.resolve(import.meta.dirname,'..')
const app=path.join(project,'src/renderer')
const dest=path.join(project,'dist/desktop')
const out=path.join(project,'dist/packs')
const version=JSON.parse(readFileSync(path.join(project,'package.json'))).version
const hash=data=>createHash('sha256').update(data).digest('hex')
const emit=(name,data)=>{
 const bytes=Buffer.from(data)
 if(existsSync(name)&&readFileSync(name).equals(bytes))return
 mkdirSync(path.dirname(name),{recursive:true})
 writeFileSync(name,bytes)
}
// Большие исходные модели хранятся частями. В готовые пакеты попадают исходные байты.
const models=[
  ["src-tauri/models/resonance.onnx",27,"3cd711803ebdb1c9163e97279587060fead10ad457e20b908323168411cf33e4"],
  ["src/renderer/resonance/sugar.glb",6,"ebcc438bfa73475dc0c1d13038c7b819d1edac99f5f2a785f83d3811f3570e4e"],
  ["src/renderer/resonance/sugar-classic.glb",4,"25acc21b7cb2965b0be1963982f4be409dbde9c8dfe0575010b1ea4297ab06f3"],
]
for(const [file,count,expected] of models){
  const destFile=path.join(project,file)
  const parts=path.join(project,'model-parts',path.basename(file))
  const names=Array.from({length:count},(_,i)=>path.join(parts,String(i).padStart(3,'0')+'.part'))
  if(existsSync(destFile)&&hash(readFileSync(destFile))===expected)continue
  mkdirSync(path.dirname(destFile),{recursive:true})
  const tmp=destFile+'.'+process.pid+'.tmp'
  try{
    const digest=createHash('sha256')
    for(const [index,name] of names.entries()){
      const data=readFileSync(name)
      digest.update(data)
      writeFileSync(tmp,data,{flag:index===0?'wx':'a'})
    }
    if(digest.digest('hex')!==expected)throw Error('Не удалось собрать '+file)
    renameSync(tmp,destFile)
  }finally{
    rmSync(tmp,{force:true})
  }
}
const list=dir=>readdirSync(dir,{recursive:true}).map(f=>String(f).replaceAll('\\','/')).filter(f=>statSync(path.join(dir,f)).isFile()).sort()
const packs=[
 {id:'resonance',title:'Резонанс',description:'Сыграйте любимый трек на четырёх или пяти клавишах вместе с Агатой.'},
]
const isGame=f=>(f.startsWith('resonance/')&&f!=='resonance/agata-look.js')||f==='assets/agata065/agata.bin'
const files=list(app)
// Superseded home backdrops stay out of the desktop bundle.
const retiredHome=/^home-(?:day|night|sky|mix|nova|atmosphere|prism)\.(?:png|jpg|js)$/
const player=new Set(files.filter(f=>!isGame(f)&&!retiredHome.test(f)&&! /^(pulse[.-]|rhythm-|wave-(analysis|game)|nova-poster\.)/.test(f)))
if(existsSync(dest))for(const f of list(dest))if(!player.has(f))rmSync(path.join(dest,f))
// The same gallery is available on a clean checkout and in the installer.
const custom=process.env.NOVA_PERSONAL_WALLPAPERS
const gallery='assets/themes/gallery/'
if(custom && !path.isAbsolute(custom))throw Error('Use an absolute wallpaper path')
for(const name of '1ppld1 e7dp7l 0p9zxj gpj1pl l38mel j3o1dp 1kg8eg lyyp82 o37dol'.split(' ')){
 if(!player.has(gallery+name+'.jpg'))throw Error('Missing wallpaper '+name)
}
for(const f of player){
 const wallpaper=f.startsWith(gallery)&&f.endsWith('.jpg')
 const data=readFileSync(custom&&wallpaper?path.join(custom,path.basename(f)):path.join(app,f))
 if(wallpaper&&(data.length>4*1024*1024||data[0]!==255||data[1]!==216))throw Error('Invalid wallpaper '+f)
 emit(path.join(dest,f),data)
}
for(const pack of packs){
 const {id}=pack
 const entries=files.filter(isGame).map(name=>({name,full:path.join(app,name)}))
 pack.files={}
const table = new Uint32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (buffer) => {
  let c = 0xffffffff
  for (const byte of buffer) c = table[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

const locals = []
const centrals = []
let offset = 0
for (const file of entries) {
  // Checkouts with core.autocrlf must produce the same trusted game bytes.
  const raw = readFileSync(file.full)
  const data = /\.(js|css|txt)$/.test(file.name) ? Buffer.from(raw.toString('utf8').replace(/\r\n/g,'\n')) : raw
  const name = Buffer.from(file.name, 'utf8')
  const crc = crc32(data)
  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(20, 4)
  local.writeUInt16LE(0, 6)
  local.writeUInt16LE(0, 8)
  local.writeUInt16LE(0, 10)
  local.writeUInt16LE(0, 12)
  local.writeUInt32LE(crc, 14)
  local.writeUInt32LE(data.length, 18)
  local.writeUInt32LE(data.length, 22)
  local.writeUInt16LE(name.length, 26)
  local.writeUInt16LE(0, 28)
  pack.files[file.name]={offset:offset+local.length+name.length,size:data.length,sha256:hash(data)}
  locals.push(local, name, data)
  const central = Buffer.alloc(46)
  central.writeUInt32LE(0x02014b50, 0)
  central.writeUInt16LE(20, 4)
  central.writeUInt16LE(20, 6)
  central.writeUInt16LE(0, 8)
  central.writeUInt16LE(0, 10)
  central.writeUInt16LE(0, 12)
  central.writeUInt16LE(0, 14)
  central.writeUInt32LE(crc, 16)
  central.writeUInt32LE(data.length, 20)
  central.writeUInt32LE(data.length, 24)
  central.writeUInt16LE(name.length, 28)
  central.writeUInt16LE(0, 30)
  central.writeUInt16LE(0, 32)
  central.writeUInt16LE(0, 34)
  central.writeUInt16LE(0, 36)
  central.writeUInt32LE(0, 38)
  central.writeUInt32LE(offset, 42)
  centrals.push(central, name)
  offset += local.length + name.length + data.length
}
const centralBuffer = Buffer.concat(centrals)
const eocd = Buffer.alloc(22)
eocd.writeUInt32LE(0x06054b50, 0)
eocd.writeUInt16LE(0, 4)
eocd.writeUInt16LE(0, 6)
eocd.writeUInt16LE(entries.length, 8)
eocd.writeUInt16LE(entries.length, 10)
eocd.writeUInt32LE(centralBuffer.length, 12)
eocd.writeUInt32LE(offset, 16)
eocd.writeUInt16LE(0, 20)
const zip = Buffer.concat([...locals, centralBuffer, eocd])
const sha256 = createHash('sha256').update(zip).digest('hex')


 const name='game-'+id+'-'+version+'.zip'
 Object.assign(pack,{name,version,sha256,size:zip.length})
 emit(path.join(out,name),zip)
 console.log(id,entries.length,zip.length,sha256)
}
emit(path.join(out,'index.json'),JSON.stringify(packs)+'\n')
