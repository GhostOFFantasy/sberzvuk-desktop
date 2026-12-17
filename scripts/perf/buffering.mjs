// node scripts/perf/buffering.mjs <EXE>. Проверка с локальной дорожкой из fixture.js.
import { withPlayer } from './window.mjs';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';

await withPlayer(process.argv[2], async ({ evaluate }) => {
  await evaluate('Player.playList(FX.tracks.slice(0,5));true');
  for (let i=0; i<80 && !await evaluate('Player.playing && Player.audio.currentTime > .1'); i++) await wait(50);
  const out = await evaluate(`(async()=>{
    const real = zvuk.call;
    const queue = Player.queue;
    const next = queue[1];
    const url = i => 'http://zgs.localhost/s/'+i;
    const calls = [];
    const preset = Player.quality;
    const prepare = async n => {
      Player._prefetch.set(next.id,{url:url(n)});
      await Player._prepareAudio();
    };
    try {
      zvuk.call = async (method,...args) => {
        if (method==='prepareNextAudio') {
          calls.push('buf');
          return args[0]===url(2);
        }
        if (method==='getStream') {
          calls.push(args[0]===next.id && args[1]===preset && args[2]===true ? 'fresh' : 'unexpected');
          return {url:url(2)};
        }
        return real(method,...args);
      };
      Player.repeat='one';
      await prepare(1);
      const ignored = calls.length===0;
      Player.repeat='off';
      await prepare(1);
      await Player._prepareAudio();
      const ok = Player._prefetch.get(next.id).url===url(2);
      const before = calls.length;
      zvuk.call = async k => {
        if (k==='prepareNextAudio') {
          Player.queue[1]=queue[2];
          return false;
        }
        calls.push(k);
      };
      await prepare(3);
      const cancelled = calls.length===before;
      queue[1]=next;
      Player._prefetch.clear();
      // После замены ссылки восстанавливаются трек, позиция и подготовка следующего.
      const current = Player.current;
      const at = Player.audio.currentTime;
      const schedule = Player._scheduleNext;
      let refreshed = false, scheduled = 0;
      zvuk.call=async(k,...args)=>{
        if (k==='getStream') refreshed=args[0]===current.id && args[1]===preset && args[2]===true;
        return real(k,...args);
      };
      Player._scheduleNext=function(token,track) {
        if (token===this._loadToken && track===current) scheduled++;
        return schedule.call(this, token, track);
      };
      try {
        await Player._error();
      } finally {
        Player._scheduleNext=schedule;
      }
      return {ignored, ok, calls, cancelled, playing:Player.playing, quality:Player.quality===preset,
        refreshed, scheduled, same:Player.current===current, restored:Math.abs(Player.audio.currentTime-at)<.5};
    } finally {
      zvuk.call=real;
      Player._prefetch.clear();
      Player.pause();
    }
  })()`);
  assert.deepEqual(out,{ignored:true,ok:true,calls:['buf','fresh','buf'],cancelled:true,playing:true,quality:true,
    refreshed:true, scheduled:1, same:true, restored:true});
  console.log('OK: 10 buffering checks');
});

