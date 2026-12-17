'use strict';
// Pure helpers shared by the UI and the offline regression tests.
(function (root) {
  const clean = s => String(s ?? '').normalize('NFKC').toLowerCase().replace(/ё/g,'е')
    .replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const version = /(?:\b(?:remaster(?:ed)?|stereo|mono|reissue|original mix|album version|single version|radio edit|explicit|clean version|deluxe|bonus track)\b|ремастер|переиздани|оригинальная версия|радиоверси|^feat[.\s])/i;
  const title = s => clean(String(s ?? '')
    .replace(/[\[(]([^\])]+)[\])]/g,(all,inside)=>version.test(inside.trim())?' ':all)
    .replace(/\s+[-–—]\s+(.+)$/,(all,suffix)=>version.test(suffix)?'':all)
    .replace(/\s+(?:feat\.?|ft\.)\s+.+$/i,'').replace(/\s+(?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?$/i,''));
  function key(t) {
    const artist=clean(t.artists?.[0]?.title || t.artists?.[0]?.name);
    const song=title(t.title);
    return artist && song ? (artist.slice(0,90)+'|'+song.slice(0,140)) : '#'+t.id;
  }
  function brief(t) {
    return {id:String(t.id),key:key(t),artists:(t.artists||[]).slice(0,16).map(a=>String(a.id||clean(a.title)).slice(0,60)).filter(Boolean)};
  }
  function unique(list){
    const songs=new Set(),ids=new Set();
    return list.filter(t=>{
      if(!t?.id||!t.title||!/^\d{1,24}$/.test(t.id))return false;
      const k=key(t),id=String(t.id);
      if(songs.has(k)||ids.has(id))return false;
      songs.add(k);ids.add(id);return true;
    });
  }
  function parse(text){
    const raw=String(text).replace(/^\uFEFF/,'').trim();
    if(raw.length>4_000_000)throw Error('Размер файла ограничен 4 МБ');
    const pairs=[],seen=new Set();
    const add=(art,song)=>{
      if(typeof song!=='string'||typeof art!=='string')return;
      const artist=art.replace(/\s+/g,' ').trim().slice(0,145), title=song.replace(/\s+/g,' ').trim().slice(0,170);
      const k=clean(artist)+'|'+clean(title);
      if(!artist||!title||!clean(artist)||!clean(title)||seen.has(k)||/https?:\/\//i.test(artist+title))return;
      seen.add(k);pairs.push({artist,title});
    };
    if(/^[\[{]/.test(raw)){
      const json=JSON.parse(raw);
      const rows=Array.isArray(json)?json:json.tracks||json.playlist?.tracks||json.result?.tracks||json.library?.tracks||json.items||[];
      if(!Array.isArray(rows))throw Error('Нужен список композиций');
      for(const row of rows){
        const t=row?.track??row?.data??row;
        const a=t?.artists??t?.artist??t?.artistName;
        const art=Array.isArray(a)?a[0]:a;
        add(art?.name||art?.title||art,t?.title||t?.trackName||t?.name);
      }
    }else{
      const lines=raw.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
      const sep=['\t',';',','].find(d=>(lines[0]||'').includes(d));
      const split=line=>{
        if(!sep)return [line];
        const fields=[];let quoted=false,s='';
        for(let i=0;i<line.length;i++){
          const ch=line[i];
          if(ch==='"'&&quoted&&line[i+1]==='"'){s+='"';i++}
          else if(ch==='"')quoted=!quoted;
          else if(!quoted&&ch===sep){fields.push(s.trim());s=''}
          else s+=ch;
        }
        fields.push(s.trim());return fields;
      };
      const columns=split(lines[0]||'').map(clean);
      const ai=columns.findIndex(x=>/^(?:artists?|artist name|artist names|исполнител[ьи]|артист[ы]?)$/.test(x));
      const ti=columns.findIndex(x=>/^(?:title|track|name|track title|track name|название(?: трека)?|трек|песня)$/.test(x));
      const header=ai>=0&&ti>=0;
      for(const line of lines.slice(header?1:0)){
        if(line.startsWith('#')&&!line.startsWith('#EXTINF:'))continue;
        if(!header&&!line.startsWith('#EXTINF:')&&(/^(?:[a-z][a-z0-9+.-]*:|[\\/]|\.{1,2}[\\/])/i.test(line)||/\.(?:mp3|wav|flac|m4a|ogg|opus|aac|wma)$/i.test(line)))continue;
        if(!header){
          const m=line.replace(/^#EXTINF:[^,]*,/,'').match(/^(.+?)\s+[-–—]\s+(.+)$/);
          if(m){add(m[1],m[2]);continue}
        }
        const f=split(line);
        if(header)add(f[ai],f[ti]);
        else if(f.length===2)add(f[0],f[1]);
      }
    }
    return pairs;
  }
  function match(row,tracks){
    const song=title(row.title),artist=clean(row.artist);
    const result=tracks.find(t=>song===title(t.title)&&t.artists?.some(a=>artist===clean(a.title)));
    return result?.id?result:null;
  }
  const modes={
    auto:['Для меня','Любимые треки и новые находки','sparkle'],
    discover:['Открытия','Песни, которых нет в вашей истории','compass'],
    favorites:['Любимое','Больше любимых и похожих треков','heart'],
    past:['Ностальгия','То, что давно не звучало','clock'],
    same:['В таком же духе','Похоже на выбранный трек','wave'],
    surprise:['Удиви меня','За пределами привычных жанров','shuffle']
  };
  const toolkit={key,title,brief,unique,parse,match,modes};
  if(typeof module==='object'&&module.exports)module.exports=toolkit;
  else root.FlowCore=toolkit;
})(globalThis);
