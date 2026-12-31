'use strict';
// Pure helpers shared by the desktop page and the fixture tests.
const HomeMixes = (() => {
  const id = item => String(item?.id ?? '');
  const artist = t => id(t?.artists?.[0]) || t.artists?.[0]?.title || '';
  function unique(items, exclude = []) {
    const seen = new Set(exclude.map(String));
    return items.filter(t => {
      if (!id(t) || !t.title || seen.has(id(t))) return false;
      seen.add(id(t));
      return true;
    });
  }
  function seed(key) {
    let n = 2166136261;
    for (const c of key) n = Math.imul(n ^ c.codePointAt(0), 16777619);
    return n >>> 0;
  }
  function order(items, key) {
    const out = items.slice();
    let n = seed(key);
    for (let i = out.length - 1; i > 0; i--) {
      n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
      const j = n % (i + 1);
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }
  function alternate(a, b, limit = 24) {
    const all = [];
    for (let i = 0; i < Math.max(a.length,b.length); i++) all.push(a[i],b[i]);
    return unique(all).slice(0,limit);
  }
  function daily(history, liked, key) {
    const pool = alternate(order(history, key+'h'),order(liked,key+'l'),140);
    const out = [];
    while (out.length < 24 && pool.length) {
      const i = pool.findIndex(t => !out.slice(-3).some(s => artist(s) === artist(t)));
      out.push(pool.splice(Math.max(0,i),1)[0]);
    }
    return out;
  }

  function dayKey(date) {
    return [date.getFullYear(),date.getMonth()+1,date.getDate()].join('-');
  }
  // The service history can contain only the latest occurrence of a track.
  // Count distinct tracks, not inferred listening minutes or repeated plays.
  function week(history, events, now = new Date()) {
    const days = Array.from({length:7},(_,i)=>{
      const date = new Date(now.getFullYear(), now.getMonth(), now.getDate()-6+i);
      return {date,tracks:[]};
    });
    const map = new Map(days.map(d=>[dayKey(d.date),d]));
    function include(track, time) {
      if (time == null || !track?.id || !track.title) return;
      const day = map.get(dayKey(new Date(time)));
      if (day) day.tracks.push(track);
    }
    for (const track of history) include(track,track?.playedAt);
    const start = +days[0].date;
    for (const event of events) if (event.playedMs>=start) include(event.track,event.playedMs);
    for (const day of days) day.tracks = unique(day.tracks);
    const tracks = unique(days.slice().reverse().flatMap(d=>d.tracks));
    const artists = new Map();
    for (const t of tracks) for (const a of t.artists || []) {
      if (!a?.title) continue;
      const k = id(a) || a.title;
      const prev = artists.get(k);
      artists.set(k,{artist:a,n:(prev?.n||0)+1});
    }
    const top = [...artists.values()].sort((a,b)=>b.n-a.n)[0]?.artist;
    return {days,tracks,top,artists:artists.size};
  }

  // Подбираем ближайшую длительность снизу, в целых секундах. Один трек берём только один раз.
  function homeTimedMix(pool, minutes) {
    const cap = minutes * 60;
    const picks = pool.filter(t => Number.isFinite(+t.duration) && +t.duration > 0 && +t.duration <= cap);
    for (let i = picks.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [picks[i], picks[j]] = [picks[j], picks[i]];
    }
    const via = new Int16Array(cap + 1).fill(-1);
    via[0] = 0;
    let best = 0;
    for (let i = 0; i < picks.length && best < cap; i++) {
      const n = Math.ceil(picks[i].duration);
      for (let s = Math.min(cap, best + n); s >= n; s--) {
        if (via[s] !== -1 || via[s - n] === -1) continue;
        via[s] = i;
        if (s > best) best = s;
      }
    }
    const mix = [];
    while (best > 0) {
      const t = picks[via[best]];
      mix.push(t);
      best -= Math.ceil(t.duration);
    }
    return mix;
  }
  return {unique,order,alternate,daily,dayKey,week,seed,timed:homeTimedMix};
})();
if (typeof module !== 'undefined') module.exports = HomeMixes;
