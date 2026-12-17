'use strict';
// Different services use different identifiers. Only public catalogues share the base track ID.
(() => {
  const clean = v => typeof v === 'string' ? v.trim().slice(0,320) : '';
  const norm = v => clean(v).normalize('NFKC').toLowerCase().replace(/ё/g,'е')
    .replace(/[’'ʼ]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const names = artists => (Array.isArray(artists)?artists:typeof artists==='string'?artists.split(/,\s+/):[])
    .map(a => clean(a?.name || a?.title || a)).filter(Boolean);
  const titleKey = title => norm(clean(title)
    .replace(/\s*[\[(](?:explicit|uncensored|без цензуры|clean(?: version)?|цензурная версия|feat\.? [^\])]+)[\])]\s*$/i,''));
  const core = title => titleKey(clean(title)
    .replace(/\s*(?:[[(]\s*(?:prod(?:uced)?\.?(?: by)?|ft\.?|feat\.?|featuring)\s+[^)\]]+[)\]])/gi,' ')
    .replace(/\s+(?:[-–—]\s*)?(?:feat\.?|ft\.?|featuring|prod\.? by)\s+[^()]+$/i,'')
    .replace(/\s+[-–—]\s*(?:explicit|clean|uncensored|без цензуры)$/i,''));
  const artistKey = a => [...new Set(names(a).map(norm).filter(Boolean))].sort().join('|');
  const numeric = v => /^\d{1,16}$/.test(String(v));
  const synthetic = id => /^nova-fc-\d{1,16}$/.test(String(id));
  const latin={а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ж:'zh',з:'z',и:'i',й:'y',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'kh',ц:'ts',ч:'ch',ш:'sh',щ:'shch',ъ:'',ы:'y',ь:'',э:'e',ю:'yu',я:'ya'};
  const roman=s=>norm(s).replace(/[а-я]/g,x=>latin[x]??x).replaceAll(' ','');
  const shape=s=>norm(s).replace(/[авекмнорстух]/g,x=>'abekmhopctyx'['авекмнорстух'.indexOf(x)]).replaceAll(' ','');
  const edition=s=>[...new Set(norm(s).match(/(?<![\p{L}\p{N}])(?:live|remix|ремикс|лайв|acoustic|акустика|cover|кавер|instrumental|инструментал|sped|slowed|караоке|karaoke|концерт|demo|edit|radio|reverb|remaster|remastered|deluxe|версия|version|mix)(?![\p{L}\p{N}])/gu)||[])].sort().join('|');
  function masked(a,b){
    if(!/[*•…]/u.test(a))return false;
    const parts=clean(a).split(/[*•…]+/u).map(norm);
    if(parts.join('').length<4)return false;
    let pos=0;
    for(let i=0;i<parts.length;i++){
      const part=parts[i];
      if(!part)continue;
      const at=b.indexOf(part,pos);
      if(at<0 || (i===0 && at!==0))return false;
      pos=at+part.length;
    }
    return !parts.at(-1)||pos===b.length;
  }
  const prefix=(a,b)=>Math.min(a.length,b.length)>=5 && (a.startsWith(b+' ')||b.startsWith(a+' '));
  function near(a,b) {
    if(a===b)return !!a;
    if(Math.min(a.length,b.length)<5||Math.abs(a.length-b.length)>1)return false;
    if(b.length>a.length)[a,b]=[b,a];
    let i=0;while(i<b.length && a[i]===b[i])i++;
    if(a.length!==b.length)return a.slice(i+1)===b.slice(i);
    return a.slice(i+1)===b.slice(i+1) ||
      (a[i]===b[i+1]&&a[i+1]===b[i]&&a.slice(i+2)===b.slice(i+2));
  }
  const sourceNames={main:'FkCensorData',legacy:'FckCensorData',liberty:'YM Liberty',volna:'Volna',extra:'UnCensored Tracks',added:'FckCensorData Additional',yunex:'Yunex',ymc:'YMC Replacements',aliases:'SpotifyLibertyDB'};
  // Timings measured from the public audio headers on 14.12.2026. Never override upstream data.
  const timings=new Map([['84106658',152898],['36879868',221574],['42976442',245580],['149446018',122052]]);
  function* assemble({source={},meta={},feeds={},issues=[]}) {
    const tracks=new Map(), titles=new Map(), artists=new Map(), audio=new Map(), albums=[], extras=new Map(), aliases=new Map();
    let batch=0;
    const append=(store,k,v)=>{if(!k)return;let items=store.get(k);if(!items)store.set(k,items=[]);items.push(v);};
    function add(id,name,url,ms) {
      if(!numeric(id)||!url||audio.get(id)?.some(s=>s.url===url))return;
      append(audio,id,{name,url,ms:Number(ms)||0});

    }
    for(const storage of source.tracksStorages||[]){
      const match=/^raw\.githubusercontent\.com\/fcensor-data\/FkCensorData_(\d{2,3})\/refs\/heads\/main\/tracks\/%%$/.exec(storage.urlTemplate);
      if(!match)continue;
      for(const item of storage.trackIds||[]){
        const id=String(item?.id??item);
        const version=numeric(item?.v)?'?v='+item.v:'';
        const url='https://raw.githubusercontent.com/fcensor-data/FkCensorData_'+match[1]+'/refs/heads/main/tracks/'+id+version;
        add(id,'main',url,item?.durationMs);
      }
    }
    // Fixed priority independent of download completion order. The native layer checks every media URL again.
    for(const name of Object.keys(sourceNames)){
      for(const row of feeds[name]||[]){
        if(++batch%512===0)yield;
        const id=String(row.id);
        if(!numeric(id))continue;
        if(name==='aliases'){append(aliases,id,row);continue;}
        if(!/^https:\/\/(?:raw\.githubusercontent\.com\/|huggingface\.co\/datasets\/naloz\/YMliberty\/)/.test(row.url))continue;
        add(id,name,row.url,row.durationMs);
        if(row.title || row.artists)append(extras,id,row);
      }
    }
    const raw=source.tracks||{};
    const get=id=>{
      if(!numeric(id))return null;
      const t=raw[id],m=meta[id],files=audio.get(id)||[],extra=extras.get(id)||[],other=aliases.get(id)||[];
      const rows=[t,m,...extra,...other].filter(Boolean);
      const title=rows.map(r=>clean(r.title)).find(Boolean);
      const artistList=rows.map(r=>names(r.artists)).find(a=>a.length);
      if(!title||!artistList)return null;
      const lyrics=t?.__fckCensor?.lyrics;
      const lrc=/^raw\.githubusercontent\.com\/fcensor-data\/FkCensorData\/refs\/heads\/main\/lyrics\/\d+\.(?:txt|lrc)(?:\?v=\d+)?$/.test(lyrics)?'https://'+lyrics:'';
      const duration=(files[0]?.ms||Number(m?.duration)||Number(t?.durationMs)||Number(other[0]?.durationMs)||(files[0]?.name==='main' && !files[0].url.includes('?') && timings.get(id))||0)/1000;
      const version=clean(m?.version)||clean(extra[0]?.version);
      const album=clean(m?.album)||clean(extra[0]?.album)||clean(other[0]?.album);
      const key=titleKey(title),keys=new Set([key].filter(Boolean));
      if(version&&key){
        keys.add(titleKey(title+' ('+version+')'));
        const prod=title.match(/^(.*?)\s*(\[(?:prod\.?|produced) by [^\]]+\])$/i);
        if(prod)keys.add(titleKey(prod[1]+' ('+version+') '+prod[2]));
      }
      const alt=new Set(),altArtists=new Set();
      for(const x of rows){
        if(x.durationMs&&duration&&Math.abs(x.durationMs/1000-duration)>3)continue;
        const label=clean(x.title),k=titleKey(label);
        if(k && !keys.has(k) && !label.includes('�'))alt.add(label);
        for(const name of names(x.artists))if(!artistList.includes(name))altArtists.add(name);
      }
      const tags=new Set([...keys,...[...alt].map(titleKey),core(title)].filter(Boolean));
      const allArtists=[...artistList,...altArtists];
      const variants=[...tags].map(roman);
      const text=[title,...artistList,version,album,...alt,...altArtists].map(norm).join(' ');
      const record={id,title,artists:artistList,version,album,duration,url:files[0]?.url||'',lrc,
        key,keys,tags,alt:[...alt],artist:artistKey(artistList),allArtists,files,variants,text,latinText:roman(text)};
      return record;
    };
    for(const id of new Set([...audio.keys(),...Object.keys(raw)])){
      if(++batch%128===0)yield;
      const r=get(id);
      if(!r||(!r.url&&!r.lrc))continue;
      tracks.set(id,r);
      for(const k of r.tags)append(titles,k,r);
      for(const k of new Set(r.allArtists.map(roman)))append(artists,k,r);
    }
    const releases=new Map();
    for(const row of feeds.ymc||[]){
      if(numeric(row.albumId))append(releases,row.albumId,row);
    }
    for(const items of releases.values()){
      const rows=items.map(t=>tracks.get(String(t.id)));
      if(rows.length>1&&rows.every(Boolean))albums.push({title:norm(items[0].album),rows});
    }
    for(const album of Object.values(source.albums||{})){
      const order=album.volumes?.flat().map(x=>String(x?.id??x)).filter(numeric);
      if(!order?.length||!order.some(i=>tracks.get(i)?.url))continue;
      const rows=order.map(id=>tracks.get(id)||get(id));
      const title=norm(album.title||rows.find(t=>t?.album)?.album);
      if(title)albums.push({title,rows});
    }
    function versionFits(r,title){
      if(!r.version || /^(explicit|original|без цензуры|original mix)$/i.test(r.version))return true;
      if(/^(?:prod(?:uced)?\.? by |feat\.? |ft\.? )/i.test(r.version) && !edition(r.version))return true;
      const v=norm(r.version);
      return !!v && (' '+norm(title)+' ').includes(' '+v+' ');
    }
    function evaluate(t,r){
      const key=titleKey(t.title),base=core(t.title),delta=t.duration&&r.duration?Math.abs(t.duration-r.duration):Infinity;
      if(!key||!r.key)return null;
      const sameArtist=r.artist && artistKey(t.artists)===r.artist;
      const common=names(t.artists).some(a=>r.allArtists.some(b=>roman(a) && roman(a)===roman(b)));
      const sameAlbum=!!(norm(t.release?.title)&&norm(t.release?.title)===norm(r.album));
      const exact=r.keys.has(key),alias=r.alt.some(title=>titleKey(title)===key);
      const wrongEdition=edition(key)!==edition(r.key+' '+(/^(original mix|original)$/i.test(r.version)?'':r.version));
      const confirmed=exact && versionFits(r,t.title);
      if(!common)return null;
      if(delta!==Infinity && delta>15)return exact?{score:20,auto:false,reason:'Другая длительность · проверьте издание'}:null;
      if(!wrongEdition&&sameArtist&&delta<=2.1&&masked(t.title,r.key))
        return {score:81,auto:false,reason:'Совпадает открытая часть названия'};
      if(confirmed && sameArtist && delta<=2.1)return {score:100,auto:true,reason:'Название, исполнители и длительность'};
      if((exact||alias) && (!wrongEdition || confirmed)){
        const automatic=alias && sameArtist && delta<=1.1 && sameAlbum && versionFits(r,t.title);
        return {score:automatic?96:exact?85:80,auto:automatic,reason:alias?'Другое название той же записи':!sameArtist?'Отличается состав исполнителей':delta===Infinity?'Длительность неизвестна':'Отличается длительность'};
      }
      if(wrongEdition)return (exact||alias)?{score:42,auto:false,reason:'Другая версия'}:null;
      if(!isFinite(delta)||delta>4||!base)return null;
      const similar=r.tags.has(base)||core(r.title)===base;
      if(similar){
        const safe=!!(sameArtist&&delta<=1.3&&versionFits(r,t.title)&&!edition(key));
        return {score:safe?94:78,auto:safe,reason:'Отличается подпись автора или гостя'};
      }
      if(base.length>=4 && (r.variants.includes(roman(base))||shape(base)===shape(r.key))){
        return {score:77,auto:false,reason:'Транслитерация или похожие буквы'};
      }
      if(!sameArtist||delta>2.1)return null;
      if(near(roman(base),roman(core(r.title))))return {score:73,auto:false,reason:'Похожее написание'};
      if(prefix(base,r.key))return {score:71,auto:false,reason:'Сокращённое название'};
      if(sameAlbum && delta<=1.25 && /\*{2,}|…|^трек\s*\d+$/i.test(t.title))
        return {score:60,auto:false,reason:'Скрыто название · совпадает издание и время'};
      return null;
    }
    function pool(t,wide){
      const a=titles.get(titleKey(t.title))||[],b=titles.get(core(t.title))||[];
      const result=new Set([...a,...b]);
      if(wide)for(const name of names(t.artists))for(const r of artists.get(roman(name))||[])result.add(r);
      return result;
    }
    function candidates(t) {
      if(synthetic(t.id))return [tracks.get(String(t.id).slice(8))].filter(Boolean);
      const list=[];
      for(const r of pool(t,true)){
        const rank=evaluate(t,r);
        if(rank)list.push({...r,...rank});
      }
      return list.sort((a,b)=>b.score-a.score || Math.abs(a.duration-t.duration)-Math.abs(b.duration-t.duration));
    }
    // Broader than automatic selection. These candidates must be compared by sound and confirmed.
    function forProbe(t){
      if(!t.duration||synthetic(t.id))return [];
      const credits=names(t.artists).map(roman).filter(Boolean);
      if(!credits.length)return [];
      const artistSet=artistKey(t.artists),album=norm(t.release?.title),title=titleKey(t.title),version=edition(title);
      return [...pool(t,true)].filter(r=>{
        const delta=Math.abs(t.duration-r.duration);
        if(!r.url || !r.duration || !Number.isFinite(delta) || delta>3)return false;
        const sameArtists=!!artistSet && r.artist===artistSet;
        const sameAlbum=!!album && album===norm(r.album);
        const shared=r.allArtists.some(a=>credits.includes(roman(a)));
        if(!sameArtists && roman(r.artists[0])!==credits[0] &&
          !(shared && (r.keys.has(title) || (sameAlbum && delta<=1.25))))return false;
        if(edition(r.key+' '+r.version)===version)return true;
        // A replaced title can lose its version suffix too. Only offer a manual listening
        // comparison within the exact release, and never override a known version label.
        return !version && sameArtists && sameAlbum && delta<=1.25;
      })
        .map(r=>({r,distance:Math.abs(t.duration-r.duration),album:!!album && norm(r.album)===album,rank:evaluate(t,r)?.score||0}))
        .sort((a,b)=>b.rank-a.rank || Number(b.album)-Number(a.album) || a.distance-b.distance)
        .map(x=>x.r);
    }
    function match(t) {
      if(synthetic(t.id))return tracks.get(String(t.id).slice(8));
      if(!t.duration||!t.title)return null;
      const matches=[];
      for(const r of pool(t,false)){
        const rank=evaluate(t,r);
        if(rank?.auto)matches.push({r,score:rank.score});
      }
      if(!matches.length)return null;
      const album=norm(t.release?.title);
      if(album && !matches.some(x=>norm(x.r.album)===album) && [...pool(t,false)].some(r=>
        r.album && norm(r.album)===album && r.artist===artistKey(t.artists) &&
        r.duration>0 && Math.abs(r.duration-t.duration)<=2.1 && !versionFits(r,t.title)))return null;
      const best=Math.max(...matches.map(x=>x.score));
      const all=matches.filter(x=>x.score===best).map(x=>x.r);
      if(all.length===1)return all[0];
      const same=all.filter(r=>r.album && norm(r.album)===norm(t.release?.title));
      return same.length===1?same[0]:null;
    }
    // A shortened title may confirm the order of a long album, never an audio replacement on its own.
    function restore(release,list) {
      if(!list.length || !norm(release.title))return list;
      const options=[];
      const main=names(release.artists).map(norm).filter(Boolean);
      if(!main.length)return list;
      const existing=new Set(list.map(t=>titleKey(t.title)));
      for(const album of albums){
        if(album.title!==norm(release.title)||album.rows.length<=list.length||album.rows.some(r=>!r))continue;
        let cursor=0,exact=0,skipped=0;
        const out=[];
        for(const r of album.rows){
          const t=list[cursor];
          const belongs=r.artist.split('|').some(a=>main.includes(a));
          const key=titleKey(t?.title),normal=r.keys.has(key);
          const diff=r.duration&&t?.duration?Math.abs(r.duration-t.duration):null;
          const short=!normal && t && belongs && diff!==null && diff<=1.5 && r.artist===artistKey(t.artists)
            && !edition(r.key+' '+r.version+' '+key) && (r.tags.has(key)||prefix(key,r.key)||near(key,r.key))
            && album.rows.filter(x=>x.tags.has(key)||prefix(key,x.key)||near(key,x.key)).length===1;
          if(t&&(normal||short)){
            if(!r.artist||(diff!==null&&diff>3))break;
            if(edition(r.version)&&!versionFits(r,t.title))break;
            if(normal && r.artist===artistKey(t.artists))exact++;
            else if(!belongs||diff===null||diff>1.5||!main.includes(norm(r.artists[0]))||
              norm(r.artists[0])!==norm(names(t.artists)[0]))break;
            out.push(t);cursor++;
          }else if(belongs && r.key && ![...r.tags].some(k=>existing.has(k))){
            if(r.url)out.push(virtual(r,release));
            else skipped++;
          }else break;
        }
        if(cursor!==list.length||out.length<=list.length||out.length+skipped!==album.rows.length)continue;
        if((skipped||exact<cursor)&&(exact<4||exact<cursor*.8||skipped>cursor*.25))continue;
        options.push(out);
      }
      return options.length===1?options[0]:list;
    }
    const stats={records:0,reserve:0,aliases:0,bySource:{},issues};
    for(const r of tracks.values()){
      if(!r.files.length)continue;
      stats.records++;stats.reserve+=r.files.length-1;stats.aliases+=r.alt.length;
      for(const f of r.files)stats.bySource[f.name]=(stats.bySource[f.name]||0)+1;
    }
    // Separate namespace: these artist keys must never be passed to the service as numeric IDs.
    const directory=new Map();
    for(const entry of tracks.values()){
      if(!entry.url)continue;
      for(const name of new Set(entry.artists)){
        const key=norm(name);
        if(!key)continue;
        if(!directory.has(key))directory.set(key,{title:name,id:'nova-artist-'+key,key,records:[]});
        const list=directory.get(key).records;
        if(list.at(-1)!==entry)list.push(entry);
      }
    }
    function search(query){
      const q=norm(query).replace(/(?<![а-яa-z0-9])ф[еэ]йс(?![а-яa-z0-9])/g,'face');
      if(q.length<2)return null;
      const terms=q.split(' '),lat=terms.map(roman),rows=[];
      const exact=directory.get(q);
      for(const r of exact?.records||tracks.values()){
        if(!r.url || (!exact&&!terms.every((word,i)=>r.text.includes(word)||(lat[i].length>2&&r.latinText.includes(lat[i])))))continue;
        const full=norm(r.artists[0]+' '+r.title);
        const rank=full===q||r.key===q?4:r.key.startsWith(q)||full.startsWith(q+' ')?3:r.artists.some(a=>norm(a)===q)?2:1;
        rows.push({r,rank});
      }
      if(!rows.length)return null;
      rows.sort((a,b)=>b.rank-a.rank);
      const artists=new Set();
      if(exact)artists.add(exact);
      for(const {r} of rows.slice(0,6)){
        for(const name of r.artists){
          const artist=directory.get(norm(name));
          if(artist && (!exact||artist===exact))artists.add(artist);
        }
      }
      return {artists:[...artists].slice(0,3),records:rows.map(x=>x.r),exact:!!exact};
    }
    return {tracks,match,candidates,forProbe,restore,stats,directory,search};
  }
  function virtual(r, release) {
    return { id:'nova-fc-'+r.id, title:r.title, duration:Math.round(r.duration),
      catalogAlbum:r.album, artists:r.artists.map(title=>({id:release?.artists?.find(a=>norm(a.title)===norm(title))?.id||'nova-artist-'+norm(title),title})),
      release:release && {id:release.id,title:release.title,image:release.image} };
  }
  function index(data) {
    const stream=assemble(data);
    while(true){const part=stream.next();if(part.done)return part.value;}
  }
  async function indexAsync(data) {
    const stream=assemble(data);
    let last=performance.now();
    for(;;){
      const part=stream.next();
      if(part.done)return part.value;
      if(performance.now()-last>=7){
        if(globalThis.scheduler?.yield)await scheduler.yield();
        else await new Promise(resolve=>setTimeout(resolve,0));
        last=performance.now();
      }
    }
  }
  globalThis.OriginalCatalog = {index,indexAsync,norm,synthetic,virtual,sourceNames,roman};
})();
