// node scripts/perf/measure.mjs <путь-к-exe> <новый-файл.json> [liked,albums,...]
import { setTimeout as wait } from 'node:timers/promises';
import { writeFile } from 'node:fs/promises';
import { withPlayer } from './window.mjs';

const [, , exe, output, filter] = process.argv;
if (!exe || !output) throw Error('Укажите EXE и новый файл JSON');
const routes = 'home,liked,history,artists,albums,playlists,artist,playlist,release,popular,search,recap,games,settings,equalizer,visualizer,wave'.split(',');
const active = filter ? filter.split(',') : routes;
if (active.some(name => !routes.includes(name))) throw Error('Неизвестная страница');
const params = {
  artist: { id: '2001' }, playlist: { id: '4001' }, release: { id: '3000' },
  search: { q: 'дорога' }, recap: { year: 2026 }
};

// Этот код выполняется в тестовом окне.
function install() {
  zvuk.recap.build = async year => {
    const startMs = new Date(year, 0, 1).getTime(), endMs = new Date(year + 1, 0, 1).getTime();
    return {
      year, period: { startMs, endMs, current: year === 2026, actualStartMs: startMs, actualEndMs: endMs - 1 },
      events: Array.from({ length: 1800 }, (_, i) => ({
        playedMs: startMs + i * 16000000, track: FX.tracks[i % 200], sources: ['app'], listenedMs: 162000
      }))
    };
  };
  FX.navigate = async (view, params) => {
    const start = performance.now();
    App.navigate(view, params);
    while (document.querySelector('#view').ariaBusy === 'true') {
      if (performance.now() - start > 4000) throw Error('Страница не готова ' + view);
      await new Promise(done => setTimeout(done, 8));
    }
    await new Promise(requestAnimationFrame);
    return Math.round(performance.now() - start);
  };
  FX.frames = (ms, scroll) => new Promise(done => {
    const el = document.querySelector('#scroller');
    const range = scroll ? Math.max(0, el.scrollHeight - el.clientHeight) : 0;
    const times = [];
    let start, last;
    function frame(now) {
      if (start == null) start = now;
      else times.push(now - last);
      last = now;
      const f = Math.min(1, (now - start) / ms);
      if (range) el.scrollTop = Math.round(range * (1 - Math.abs(2 * f - 1)));
      if (f < 1) return requestAnimationFrame(frame);
      times.sort((a, b) => a - b);
      const round = x => Math.round(x * 10) / 10;
      const n = times.length;
      done({
        range, n, dt: round(now - start), fps: round(n * 1000 / (now - start)),
        p50: round(times[Math.floor(n / 2)]), p95: round(times[Math.ceil(n * .95) - 1]),
        max: round(times.at(-1)), long: times.filter(x => x > 21).length
      });
    }
    requestAnimationFrame(frame);
  });
}

const rows = [];
await withPlayer(exe, async ({ send, evaluate }) => {
  await evaluate('(' + install.toString() + ')()');
  const stats = async () => Object.fromEntries((await send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]));
  const nav = async (name, delay) => {
    const ms = await evaluate('FX.navigate(' + JSON.stringify(name) + ',' + JSON.stringify(params[name] || {}) + ')');
    await wait(delay);
    return ms;
  };
  const measure = async (name, ms, scroll = false, navMs = 0) => {
    const a = await stats();
    const f = await evaluate('FX.frames(' + ms + ',' + scroll + ')');
    const b = await stats();
    const delta = k => Math.round((b[k] - a[k]) * 1e6 / f.dt);
    const row = {
      name, navMs, ...f, busy: delta('TaskDuration'), script: delta('ScriptDuration'),
      style: delta('RecalcStyleDuration'), layout: delta('LayoutDuration')
    };
    console.log(name, row.fps, row.p95, row.max, row.busy);
    rows.push(row);
  };
  await nav('home', 950);
  console.log('Экран   FPS   P95   Макс.   мс задач/с');
  await measure('idle', 1550);
  await evaluate('Player.playList(FX.tracks.slice(0, 100)); true');
  await wait(800);
  await measure('home-live', 2400);
  for (const name of active) {
    const navMs = await nav(name, 690);
    await measure(name, 2100, true, navMs);
    await wait(260);
    if (['liked', 'settings', 'home', 'equalizer', 'artist'].includes(name)) await measure(name + '-play', 1200);
  }
  if (filter) return;
  await nav('history', 750);
  for (const [button, name] of [
    ['#plQueueBtn', 'queue'], ['#spSeg [data-panel=lyrics]', 'sideLyrics'], ['[data-act=panel-close]'],
    ['#player .pl-cover', 'cover'], ['[data-liquid-mode=lyrics]', 'lyrics'],
    ['[data-liquid-mode=visualizer]', 'np-visualizer'], ['[data-liquid-mode=clip]', 'clip']
  ]) {
    await evaluate('document.querySelector(' + JSON.stringify(button) + ').click()');
    await wait(790);
    if (name) await measure(name, 2400);
  }
  if (!await evaluate('Player.playing')) throw Error('Тестовая запись остановилась');
});
await writeFile(output, JSON.stringify(rows, null, 2) + '\n', { flag: 'wx' });

