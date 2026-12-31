(() => {
 const isolated=location.hostname==='127.0.0.1'&&window.__ZG_ARGS__?.extra==='headless';
 if(window!==top || (location.hostname!=='tauri.localhost'&&!isolated))return;
 const generate=(n,fn)=>Array.from({length:n},(_,i)=>fn(i));
 const img={src:location.origin+'/brand.png'};
 const item=(type,name,offset)=>(i)=>({id:String(i+offset),__typename:type,title:name+' '+(i+1)+(i%11===5?' – Длинное название для проверки на узком экране':''),image:img});
 const artists=generate(40,item('Artist','Певица',2000));
 const releases=generate(70,i=>({...item('Release','Новый альбом',3000)(i),type:i%2?'single':'album',artists:[artists[i%40]],date:'2025-03-30',year:2025,trackCount:20}));
 const tracks=generate(650,i=>({...item('Track','Ночная дорога',1000)(i),artists:[artists[i%40]],release:releases[i%70],duration:180,playedAt:new Date(Date.now()-i*4000000).toISOString(),hasLyrics:true,lyrics:true,condition:1}));
 const playlists=generate(30,i=>({...item('Playlist','Вечерний плейлист',4000)(i),userId:i%2?'demo':'2',trackCount:120}));
 const waves=generate(16,item('Wave','Настроение',1));
 const ids=x=>x.map(i=>i.id);
 const data={tracks,artists,releases,playlists};
 const n=180*8000;const b=new ArrayBuffer(44+n*2);const dv=new DataView(b);
 const code=(i,s)=>[...s].forEach((c,j)=>dv.setUint8(i+j,c.charCodeAt(0)));
 code(0,'RIFF');dv.setUint32(4,b.byteLength-8,true);code(8,'WAVEfmt ');dv.setUint32(16,16,true);dv.setUint16(20,1,true);dv.setUint16(22,1,true);dv.setUint32(24,8000,true);dv.setUint32(28,16000,true);dv.setUint16(32,2,true);dv.setUint16(34,16,true);code(36,'data');dv.setUint32(40,n*2,true);
 // Deterministic test audio. WebView receives --mute-audio from boot.mjs.
 for(let i=0;i<n;i++){
   const t=i/8000, q=t%.52;
   const sample=.77*Math.exp(-q*10)*Math.sin(6.283*(t*59+q*6))+.16*Math.sin(6.283*t*360)*Math.sin(3*t)+.17*Math.sin(6.283*t*2111)*Math.exp(-q*6);
   dv.setInt16(44+i*2,sample*26000,true)
 }
 const wav=URL.createObjectURL(new Blob([b],{type:'audio/wav'}));
 const lyrics={text:generate(90,i=>'['+String(Math.floor(i/30)).padStart(2,'0')+':'+String(i*2%60).padStart(2,'0')+'.00] Строка песни номер '+i+' – огни большого города').join('\n')};
 const get=(ls,id)=>ls.find(x=>x.id===String(id))||ls[0];
 window.FX={...data,wav,lyrics,log:[],other:new Set(),delay:{},fail:{},empty:{}};
 const call=async(method,a,c)=>{
 FX.log.push(method);
 if(FX.delay[method])await new Promise(r=>setTimeout(r,FX.delay[method]));
 if(FX.fail[method])throw new Error('Временно нет сети');
 if(FX.empty[method]) return [];
 switch(method){
 case 'getCollectionIds':return Object.fromEntries(Object.entries(data).map(([k,l])=>[k,ids(l)]));
 case 'getLikedTracks':return FX.legacy?null:tracks;
 case 'getLikedTrackIds':return ids(tracks);
 case 'getReleaseCredits':return a.map(id=>({...get(releases,id),tracks:tracks.slice(0,20)}));
 case 'popularTop':return FX.legacy?null:{...playlists[0],tracks:tracks.slice(0,100)};
 case 'popularShelves':return {charts:playlists.slice(1,7),decades:playlists.slice(7,14),editorial:playlists.slice(14)};
 case 'getTracks':return a.map(i=>get(tracks,i));
 case 'getPlaylistsShort':return playlists;
 case 'getArtistsShort':return a.map(i=>get(artists,i));
 case 'getReleasesShort':return a.map(i=>get(releases,i));
 case 'listeningHistory':{
   if(c==null)return tracks.slice(0,a);
   const items=tracks.slice(c,c+a);
   return {items,rawCount:items.length};
 }
 case 'synthesisPlaylists':return playlists.slice(0,12);
 case 'recommendations':return releases.slice(0,12);
 case 'popular':return {top:{...playlists[0],tracks:tracks.slice(0,100)},charts:playlists.slice(1,7),decades:playlists.slice(7,14),playlists:playlists.slice(14)};
 case 'getArtist':return {...get(artists,a),releases:releases.slice(0,18),popularTracks:tracks.slice(0,30),relatedArtists:artists.slice(1,7)};
 case 'getArtistTracks':return tracks.slice(0,120);
 case 'getPlaylist':return {...get(playlists,a),tracks:tracks.slice(0,120)};
 case 'getRelease':return {...get(releases,a),tracks:tracks.slice(0,20)};
 case 'getWaves':return waves;
 case 'personalWave':case 'getRelatedTracks':case 'waveContent':return tracks.slice(0,20);
 case 'radio':return {tracks:tracks.slice(0,20),cursor:20};
 case 'getLyrics':return lyrics;
 case 'getStream':return {url:wav,quality:c||'high'};
 case 'search':return a==='empty'?{}:data;
 case 'quickSearch':return tracks.slice(0,7);
 case 'autocomplete':return [];
 case 'getSubscription':return null;
 default: FX.other.add(method);return null;
 }};
 Object.defineProperty(window,'zvuk',{configurable:true,set(z){
 Object.defineProperty(window,'zvuk',{value:z,writable:true,configurable:true});
 z.auth.state=async()=>({authorized:true,demo:false,profile:{id:'demo',name:'Nova'}});
 z.call=call;z.lyrics.external=async()=>lyrics;z.lyrics.translate=async lines=>lines.map(l=>'Перевод '+l);
 z.yt.find=async()=>({ok:true,data:null});z.recap.sync=async()=>({});z.player.state=async()=>{};
 }});
})();
