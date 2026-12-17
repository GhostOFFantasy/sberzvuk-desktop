// node scripts/perf/reserve.mjs <EXE>. Не обращается к сервисам.
import { withPlayer } from './window.mjs';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';

await withPlayer(process.argv[2], async ({ evaluate }) => {
  await evaluate('Player.quality="flac";Player.playList(FX.tracks.slice(0,5));true');
  for (let i=0; i<80 && !await evaluate('Player.playing && Player.audio.currentTime > .1'); i++) await wait(50);
  const state = await evaluate(`(async()=>{
    const real = zvuk.call;
    const track = Player.current;
    const next = Player.queue[1];
    const preset = Player.quality;
    const url = i => 'http://zgs.localhost/s/'+i;
    const selected = {url:url(1), quality:'high'};
    const calls = [];
    Player.repeat='off';
    Player._prefetch.set(next.id,selected);
    try {
      zvuk.call=async(k,...args)=>{
        if (k==='prepareNextAudio') {
          calls.push(args[1]?'short':'full');
          return args[0]===url(3) && args[1]===true;
        }
        if (k==='getStream') {
          if (args[0]!==next.id || args[2]!==true) throw Error('wrong item');
          calls.push(args[1]);
          return args[1]==='mid' ? {url:url(3),quality:'mid'} : {url:url(2),quality:'high'};
        }
        return real(k,...args);
      };
      await Player._prepareAudio();
      const p=Player._prefetch.get(next.id);
      const full = p.url===url(2) && p.quality==='high';
      const spare = p.reserve?.url===url(3) && p.reserve.isReserve===true;
      const noLoop=await Player._reserveStream(next,p.reserve);
      const noPreview=await Player._reserveStream(next,{...selected,preview:true});
      const noLower=await Player._reserveStream(next,{...selected,quality:'mid'});
      zvuk.call=async()=>({url:url(4),quality:'mid',preview:true});
      const reject=await Player._reserveStream(next,selected);
      // Имитируем отказ основного адреса. Резерв воспроизводит локальный WAV.
      const wav=Player.stream.url;
      Player.stream={...selected,reserve:{...p.reserve,url:wav}};
      await Player._error();
      const playing=Player.playing && Player.stream?.isReserve && Player.current===track;
      const quality=Player.quality===preset && Player.stream.quality==='mid';
      zvuk.call=real;
      Player._prefetch.clear();
      await Player._load(1,true);
      return {full,spare,noLoop,noPreview,noLower,reject,playing,quality,
        restored:Player.current===next && !Player.stream.isReserve && Player.quality===preset,
        calls:calls.join(',')===['full',preset,'full','mid','short'].join(',')};
    } finally {
      zvuk.call=real;
      Player.pause();
    }
  })()`);
  assert.deepEqual(state,{full:true,spare:true,noLoop:null,noPreview:null,noLower:null,reject:null,
    playing:true,quality:true,restored:true,calls:true});
  console.log('OK: 10 reserve checks');
});

