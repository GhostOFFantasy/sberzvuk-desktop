'use strict';
/* Год на репите. One score in seconds drives the stage, chapter links and soundtrack. */
(function () {
  const { number, plural, art, disc, clock, label, trackArtist, genreName, dateLong, dateShort, date, plays, hour } = Recap.format;
  const fmt = n => number.format(n);
  const titleCase = text => text[0].toUpperCase()+text.slice(1);
  const days = n => `${fmt(n)} ${plural(n,'день','дня','дней')}`;
  const songs = n => `${fmt(n)} ${plural(n,'трек','трека','треков')}`;
  const by = (s,artist) => s.topTracks.find(t=>artist.tracks.has(t.id))?.track;
  const chapters = ['Причал','Ритм','Сад имён','Сторона А','Сторона Б','Финал'];
  const seasons = ['Зима','Весна','Лето','Осень'];
  const moods = { night:'После полуночи', morning:'На рассвете', day:'В разгар дня', evening:'После заката' };
  const presets = {
    night:['#090e31','#313799','#965ead','#c5dcff'],
    morning:['#192657','#934880','#ff996b','#fff1ac'],
    day:['#09274c','#116298','#65dcd2','#fff9c1'],
    evening:['#170f3e','#783390','#ff6875','#ffd58a'],
    aurora:['#070f31','#214890','#56cab8','#a7ffdf'],
    finale:['#140b33','#463296','#dd70b9','#fff1a7']
  };

  function compose(data, s, t) {
    const scenes = [];
    let chapter = 0, duration = 0, questions = 0, theme = 'morning', track = t.first.track;
    function add(seconds, kind, tag, title, caption, props = {}) {
      if (props.song) track = props.song;
      scenes.push({start:duration,seconds,chapter,theme,track,kind,tag,title,caption,...props});
      duration += seconds;
    }
    function question(title, candidates, blind = false) {
      // Only ask when there is a single leader and three distinct answers.
      if (candidates.length < 3 || (!blind && candidates[0].n <= candidates[1].n)) return;
      const options = [];
      for (const {name} of candidates) {
        if (name && name.length <= 78 && !options.includes(name)) options.push(name);
        if (options.length === 3) break;
      }
      if (options.length < 3 || options[0] !== candidates[0].name) return;
      const correct = options[0];
      for (let i=2;i>0;i--) {
        const j = Math.floor(Math.random()*(i+1));
        [options[i],options[j]] = [options[j],options[i]];
      }
      const props = {quiz:{options,answer:options.indexOf(correct),blind}};
      if (blind) props.song = candidates[0].track;
      add(blind ? 20 : 17,'question',`Вопрос ${++questions}`,title,'',props);
    }
    function song(seconds, tag, song, caption, rank) {
      add(seconds,'song',tag,label(song),caption,{song,rank,artist:trackArtist(song)});
    }
    const dayLabel=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long'});
    const start = dayLabel.format(s.firstMs), end = dayLabel.format(s.lastMs);
    const artist = s.topArtists[0], hit = s.topTrack.track;
    const day = t.days.get(s.topDay[0]);
    const part = s.peakDaypart;
    const enough = s.activeDays > 1;
    const release=NovaIssue.issue(s,data.year);
    const finishCassette=()=>add(15,'end',`Итоги ${data.year}`,'Ещё раз?','',{song:hit,count:s.playlist.length,year:data.year,release,side:3});
    function sides(){
      chapter=4;theme='aurora';
      if(release.discoveries.length){
        const person=s.newestArtists.find(a=>a.firstMs>s.firstMs);
        add(12,'sleeve','Сторона Б　 /　 В доступной истории','Открытия',release.mini?'Имена из недавних записей.':release.discoveries.some(a=>a.month)?'Рядом с датой знакомства — месяц, когда исполнитель звучал чаще всего.':'Когда эти исполнители впервые появились в ваших записях.',{release,side:2,song:person&&by(s,person)});
      }
      chapter=5;
    }
    function master(){
      const links=chapters.map((name,chapter)=>({name,index:scenes.findIndex(s=>s.chapter===chapter)})).filter(c=>c.index>=0);
      return {scenes,links,duration,year:data.year,release}
    }
    add(10,'intro',`Zvuk Nova   /   ${data.year}`,'Музыка года',enough ?
      `С ${start} по ${end}. Вспомним песни, которые вы слушали чаще всего.` : 'Начнём с первой песни.',{year:data.year,release,side:0});
    if(release.mini){
      chapter=3;theme='evening';
      add(9,'sleeve','Сторона А　 /　 Мини-выпуск','На повторе',plays(s.plays)+' в доступной истории.',{release,side:1,song:hit});
      for(const row of s.topTracks.slice(0,3))song(10,'Моя кассета',row.track,plays(row.plays));
      sides();theme='finale';finishCassette();return master()
    }
    song(14,`Начало истории  ·  ${dateLong.format(s.firstMs)}`, t.first.track,'Первая запись в доступной истории.');
    if (s.plays > 1) add(12,'number','Ваша история',fmt(s.plays),
      `${plural(s.plays,'прослушивание','прослушивания','прослушиваний')} за ${days(s.activeDays)}. В эфире — ${songs(s.uniqueTracks)}.`, {value:s.plays});
    if (s.exactMs >= 60000) {
      const unit = s.exactMs >= 3600000 ? 3600000 : 60000, n = Math.floor(s.exactMs/unit);
      add(11,'number','По таймеру Nova',fmt(n), (unit === 3600000 ? plural(n,'час','часа','часов') : plural(n,'минута','минуты','минут'))+
        ` музыки. Столько плеер успел измерить за ${plays(s.exactEvents)}.`,{value:n});
    }
    if (t.seasons.size > 1) {
      const featured=new Set([track.id]);
      for (const [season,group] of t.seasons) {
        theme = ['night','aurora','day','evening'][season];
        const top = [...group.tracks.values()].sort((a,b)=>b.count-a.count).slice(0,3);
        const firstNew = top.find(item=>!featured.has(item.track.id)) || top[0];
        const lead=firstNew.track;
        featured.add(lead.id);
        add(11,'season',seasons[season]+'  /  Саундтрек сезона',label(lead),
          `${plays(firstNew.count)}.${top.length>1 ? ' Один из хитов сезона.' : ''}`,
          {song:lead,artist:trackArtist(lead),season,stack:top.filter(item=>item!==firstNew)});
      }
    }

    chapter = 1;
    theme = 'night';
    if (enough) question('В какое время вы чаще слушали музыку?',
      [...s.dayparts].sort((a,b)=>b.count-a.count).map(p=>({name:p.title,n:p.count})));
    theme = part.id;
    add(13,'hours',part.detail,moods[part.id],
      `${plays(part.count)}. Самый активный час — с ${hour(s.peakHour)} до ${hour(s.peakHour+1)}.`,
      {hours:s.hours24,peak:s.peakHour,song:t.parts[s.dayparts.indexOf(part)]});
    if (enough) {
      const best = [...t.months.entries()].sort((a,b)=>b[1].count-a[1].count)[0];
      if (t.months.size>1) add(12,'months','Самый громкий месяц',titleCase(date(best[0]+'-01').toLocaleString('ru-RU',{month:'long'})),
        `${plays(best[1].count)} за месяц. Лидер — «${label(best[1].top.track)}».`,
        {months:s.monthRows,peak:best[0],song:best[1].top.track});
      theme='evening';
      song(13,`День-рекорд  ·  ${dateLong.format(date(s.topDay[0]))}`,day.top.track,
        `${plays(day.count)} за день. Этот трек прозвучал ${day.top.count} ${plural(day.top.count,'раз','раза','раз')}.`);
      if (s.longestStreak >= 3) add(11,'number','Без единого пропуска',fmt(s.longestStreak),
        `${plural(s.longestStreak,'день','дня','дней')} с музыкой подряд. С ${dayLabel.format(s.streakStart)} по ${dayLabel.format(s.streakEnd)}.`,{value:s.longestStreak});
    }

    chapter = 2;
    theme = 'aurora';
    const genre = s.topGenres[0];
    if (genre) {
      const lead = s.topTracks.find(x=>data.genres?.[x.track.release?.id]?.includes(genre.title));
      add(12,'genre','Жанр в центре внимания',genreName(genre.title),
        `${plays(genre.plays)} среди треков с известным жанром.`,
        {names:s.topGenres.slice(1,5).map(g=>genreName(g.title)),song:lead?.track});
    }
    if (artist && !artist.id.startsWith('unknown-')) {
      if (s.uniqueArtists > 2) {
        add(10,'portraits','На одной сцене',fmt(s.uniqueArtists),
          plural(s.uniqueArtists,'артист прозвучал','артиста прозвучали','артистов прозвучали')+' в вашем плеере.',
          {people:s.topArtists.slice(0,5).reverse().map(person=>({person,record:by(s,person)})),song:by(s,s.topArtists[2])});
        question('Кто чаще всех звучал в вашем плеере?',s.topArtists.map(a=>({name:a.title,n:a.plays})));
      }
      add(15,'person',s.topArtists[1]?.plays === artist.plays ? 'Один из лидеров истории' : 'Артист по истории',
        artist.title || 'Неизвестный исполнитель',`${plays(artist.plays)}. В вашей истории — ${songs(artist.tracks.size)} этого исполнителя.`,
        {person:artist,song:by(s,artist)});
    }
    {
    const release = s.topReleases[0];
    if (release && s.topReleases.length > 1) {
      const top = s.topTracks.find(r=>String(r.track.release?.id)===release.id)?.track;
      add(12,'album','Релиз на первом месте',label(release),plays(release.plays)+ ' за сезон.',
        {album:release,artist:top && trackArtist(top),song:top});
    }

    }
    chapter = 3;
    theme = 'evening';
    // Avoid giving away the podium. Each possible answer has a distinct artist
    // so the visual clue still works with muted audio or an unavailable track.
    const pool = s.topTracks.slice(3,25).filter(x=>x.track.id!==track.id && x.track.artists?.length && label(x.track).length<=64);
    if (pool.length>=3) {
      const artists=new Set(), titles=new Set(), candidates=[];
      const offset=Math.floor(Math.random()*pool.length);
      for (let i=0;i<pool.length && candidates.length<3;i++) {
        const {track:song}=pool[(i+offset)%pool.length];
        const artist=trackArtist(song), name=label(song);
        if(artists.has(artist) || titles.has(name)) continue;
        candidates.push({name,track:song});
        artists.add(artist);titles.add(name);
      }
      question('Узнаёте этот трек?',candidates,true);
    }
    const { comeback, replay } = t;
    if (comeback?.gap >= 7) song(14,`Возвращение  ·  ${dateShort.format(date(comeback.day))}`,comeback.track,
      `Между двумя включениями прошло ${days(comeback.gap)}. Помните этот трек?`);
    if (replay.count >= 3 && replay.day !== s.topDay[0]) song(12,'На повторе  ·  '+dateShort.format(date(replay.day)),replay.track,
      `За один день трек прозвучал ${replay.count} ${plural(replay.count,'раз','раза','раз')}.`);
    if (s.uniqueTracks > 1) {
      if (s.plays>s.uniqueTracks) add(10,'number','Знакомые мелодии',Math.round(s.repeatRate*100)+'%',
        'Такая доля включений пришлась на песни, которые уже звучали в этом сезоне.');
      const top3 = s.topTracks.slice(0,3);
      question('Какой трек занял первое место?',top3.map(x=>({name:label(x.track),n:x.plays})));
      for (let i=top3.length-1;i>=0;i--) {
        const x=top3[i];
        theme = ['finale','evening','night'][i];
        song(i ? 11 : 17,i ? 'Тройка лидеров' : 'Лидер по истории',x.track,
          `${plays(x.plays)}  ·  Впервые в этом сезоне — ${dayLabel.format(x.firstMs)}.`,i+1);
      }
    }
    add(10,'sleeve','Сторона А　 /　 Топ треков','На повторе','Песни и исполнители, к которым вы возвращались.',{release,side:1,song:hit});
    sides();
    theme='finale';
    if (enough && String(t.last.track.id)!==String(hit.id))
      song(12,'Последняя запись  ·  '+dateLong.format(t.last.playedMs),t.last.track,'Этой песней заканчивается ваша история за выбранный период.');
    if (enough) {
      const persona = s.repeatRate > .7 ? 'На одной волне' : s.repeatRate < .25 ? 'Искатель открытий' :
        ({morning:'Ранний слушатель',night:'Ночной слушатель',evening:'Голос заката',day:'Дневной эфир'})[part.id];
      const text = s.repeatRate > .7 ? 'Вы часто возвращались к знакомой музыке. Здесь у каждой песни своя история.' :
        s.repeatRate < .25 ? 'Больше трёх четвертей включений — первые встречи с треками в этом сезоне.' :
        `Ваше время для музыки — ${part.title.toLowerCase()}. А главная мелодия — «${label(hit)}».`;
      add(12,'persona','Ваш музыкальный портрет',persona,text,{song:hit});
    }
    if (questions) add(10,'score','Проверка памяти','','',{questions});
    finishCassette();return master();
  }

  function content(scene, answers) {
    const {kind,quiz,tag,rank} = scene;
    let title = scene.title || '', caption = scene.caption || '', visual = '', extra = '';
    if(scene.release && kind!=='intro')visual='<canvas class="ns-issue" width="896" height="896"></canvas>';
    else if (kind==='end') visual = `<div class="rf-disc">${disc(scene.year)}</div>`;
    if (kind==='song' || kind==='album') {
      visual=`<div class="rf-record"><div class="rf-vinyl"></div>${art(scene.album || scene.track,600)}
        ${rank ? `<b class="rf-rank">${rank}</b>` : ''}</div>`;
    }
    if (kind==='season') visual=`<div class="rf-stack">
      ${scene.stack.map(item=>art(item.track,360)).join('')}${art(scene.track,600)}<em>${seasons[scene.season]}</em></div>`;
    // У некоторых исполнителей в истории есть только имя. В этом случае
    // показываем пластинку с их треком или монограмму, а не ряд одинаковых нот.
    const portrait=(person,record,size)=>{
      const src=cover(person,size)||(record&&cover(record,size));
      const initials=String(person.title||'♪').trim().split(/\s+/).slice(0,2).map(s=>Array.from(s)[0]).join('').toUpperCase();
      return `<span class="yr-art rv-portrait" title="${esc(person.title||'')}"><b>${esc(initials)}</b>${src?'<img alt="" decoding="async" src="'+esc(src)+'">':''}</span>`
    };
    if (kind==='person') visual=`<div class="rf-portrait">${portrait(scene.person,scene.track,600)}</div>`;
    if (kind==='portraits') extra=`<div class="rf-people">${scene.people.map(a=>portrait(a.person,a.record,240)).join('')}</div>`;
    if (kind==='genre' && scene.names.length) extra=`<div class="rf-genres">${scene.names.map(name=>`<span>${esc(name)}</span>`).join('')}</div>`;
    if (kind==='months' || kind==='hours') {
      const rows = scene.months || scene.hours.map((count,i)=>({label:i%3===0 ? hour(i) : '',count,key:i}));
      const max = Math.max(1,...rows.map(r=>r.count));
      extra=`<div class="rf-graph">${rows.map((r,i)=>`<span class="${r.key===scene.peak?'peak':''}" style="--v:${r.count/max};--i:${i}"><i></i><b>${r.label}</b></span>`).join('')}</div>`;
    }
    if (quiz) {
      const clue = quiz.blind ? `<button data-film-clue class="rf-clue">${icon('note')}Подсказка</button>` : '';
      extra = `${clue}<div class="rf-options">${quiz.options.map((o,i)=>`<button data-answer="${i}"><b>${i+1}</b><span>${esc(o)}</span></button>`).join('')}</div>
        <div class="rf-hint" aria-live="polite"></div>`;
    }
    if (kind==='score') {
      const scores = [...answers.values()].filter(v=>v!==null);
      const n = scores.filter(Boolean).length;
      title = scores.length ? `${n} из ${scores.length}` : 'Своя игра';
      caption = !scores.length ? 'В следующий раз попробуйте угадать фаворитов по памяти.' :
        n===scores.length ? 'Все ответы в точку. Вы знаете свою музыку с первых нот.' :
        'Столько верных ответов. Пропущенные вопросы не считаются.';
    }
    if (kind==='end') {
      caption=scene.count>1 ? `Собрали топ-${scene.count} из ваших фаворитов. Послушаем вместе?` : 'Послушаем ещё раз?';
      extra = `<div class="rf-cta"><button class="rf-main" data-film-listen>${icon('play')}Слушать</button><button data-film-save>Обложка ↓</button><button data-film-video title="Сохранить короткий ролик без звука">Ролик ↓</button><button data-film-replay>${icon('repeat')}Сначала</button></div>`;
    }
    return `<article class="rf-scene rf-${kind} ${visual?'split':'center'}">
      <div class="rf-copy"><div class="rf-tag">${esc(tag)}</div>
      <h2 class="${title.length>42 ? 'long' : title.length>21 ? 'medium' : ''}">${esc(title)}</h2>
      ${scene.artist ? `<strong>${esc(scene.artist)}</strong>` : ''}
      ${caption ? `<p>${esc(caption)}</p>` : ''}${extra}</div>
      ${visual ? `<div class="rf-visual" aria-hidden="true">${visual}</div>` : ''}</article>`;
  }

  // Paint the detailed skyline once per cue. Only water, stars and light
  // trails move between cues. The previous vista dissolves into the next.
  function landscape(canvas, signal) {
    // Постоянные горы, город и небо живут в отдельном слое. Холст
    // эффектов обновляет только воду, огни и звёзды.
    const g = canvas.getContext('2d');
    let grain;
    let w,h,back,old,scene,sunX,horizon,glow,started=0,last=0;
    const tau = Math.PI*2;
    const gradient = (grad,...colors) => {
      colors.forEach((c,i)=>grad.addColorStop(i/(colors.length-1),c));
      return grad;
    };
    function paint() {
      const m = document.createElement('canvas');
      m.width=w;m.height=h;
      const c=m.getContext('2d');
      let seed=79;
      const rnd=()=> (seed=seed*16807%2147483647)/2147483647;
      const colors=presets[scene.theme];
      const [dark,sky,lit,sun] = colors;
      const city=scene.chapter===1 || scene.chapter===3;
      const x=sunX=w*(scene.chapter===2 ? .23 : scene.chapter===4 ? .5 : .74);
      const y=h*(city ? .58 : .62), r=Math.min(w*.18,h*.23);
      const water=horizon=h*.76;
      glow=sun;
      c.fillStyle=gradient(c.createLinearGradient(0,0,0,water),dark,dark,sky,lit,sun);
      c.fillRect(0,0,w,h);
      c.fillStyle=gradient(c.createRadialGradient(x,y,0,x,y,r*2.7),sun+'aa',lit+'77',lit+'00');
      c.fillRect(0,0,w,h);
      for(let i=0;i<660;i++) {
        const a=rnd()*w,b=rnd()*water;
        c.fillStyle=`rgba(239,243,255,${rnd()*.78*(1-b/water)})`;
        c.fillRect(a,b,1.3,1.3);
      }
      c.lineWidth=1;
      for(let i=1;i<=4;i++) {
        c.beginPath();c.arc(x,y,r*(1+.11*i+i*i*.028),0,tau);
        c.strokeStyle=sun+'38';c.stroke();
      }
      c.save();
      c.beginPath();c.arc(x,y,r,0,tau);c.clip();
      c.fillStyle=gradient(c.createLinearGradient(0,y-r,0,y+r),sun,'#ffffff',lit);
      for(let j=0;j<20;j++) c.fillRect(x-r,y-r+r*j/10,2*r,r/10-Math.max(0,j-5)*r*.0038);
      c.restore();
      for(let i=0;i<52;i++){
        const a=rnd()*w,b=h*(.25+rnd()*.41),width=w*(.04+rnd()*.22);
        c.fillStyle=gradient(c.createLinearGradient(a,b,a+width,b),lit+'00',sun+'29',lit+'00');
        c.fillRect(a,b,width,h*(.001+rnd()*.005));
      }
      for(let layer=0;layer<4;layer++){
        c.fillStyle=[sky+'80',dark+'66',dark+'bb','#10112bea'][layer];
        c.beginPath();c.moveTo(0,water);
        let noise=0;
        for(let i=0;i<=w+3;i+=3){
          noise=noise*.91+(rnd()-.5)*.011;
          const ridge = .61+layer*.044+.038*Math.sin(i/w*14+layer*2)+
            .015*Math.sin(i/w*35+layer)+.007*Math.cos(i/w*110)+noise;
          c.lineTo(i,h*(ridge-.09*Math.abs(i-x)/w));
        }
        c.lineTo(w,water);c.closePath();c.fill();
      }
      if (city) {
        for(let i=0;i<2;i++) {
          let a=0;
          while(a<w) {
            const width=w*(.005+rnd()*.025);
            const top=water-h*(.03+rnd()**2*.28*(.45+Math.abs(a-x)/w))*(1-i*.27);
            c.fillStyle=i?'#0c1027':dark+'e8';
            c.fillRect(a,top,width,water-top);
            if(rnd()>.72) {
              c.fillRect(a+width*.45,top-h*.038,1.5,h*.04);
              c.fillStyle='#ff998c';c.fillRect(a+width*.45,top-h*.038,2,2);
            }
            c.fillStyle=lit+'88';c.fillRect(a,top,width,1);
            for(let u=a+3;u<a+width-2;u+=5) for(let v=top+5;v<water-3;v+=7) {
              if (rnd()>.66) {c.fillStyle=rnd()>.5?sun+'bb':lit+'99';c.fillRect(u,v,2,2.4);}
            }
            a+=width+rnd()*3;
          }
        }
      }
      c.fillStyle=gradient(c.createLinearGradient(0,water,0,h),sky,dark,'#070917');
      c.fillRect(0,water,w,h-water);
      c.save();c.beginPath();c.rect(0,water,w,h-water);c.clip();
      c.translate(0,2*water);c.scale(1,-1);c.globalAlpha=.44;
      c.drawImage(m,0,0);c.restore();
      for(let i=0;i<900;i++){
        c.fillStyle=rnd()>.6?lit+'26':dark+'55';
        c.fillRect(rnd()*w,water+rnd()*h*.24,rnd()*w*.07,1+rnd());
      }
      c.fillStyle=gradient(c.createLinearGradient(0,water,0,h),dark+'00','#060818');
      c.fillRect(0,water,w,h-water);
      // A fixed dither prevents banding in the slow gradients.
      c.fillStyle='#ffffff0b';
      if (!grain) {
        grain=document.createElement('canvas');
        grain.width=grain.height=256;
        const noise=grain.getContext('2d');
        noise.fillStyle=c.fillStyle;
        for(let i=0;i<2340;i++) noise.fillRect(rnd()*256,rnd()*256,1,1);
      }
      c.fillStyle=c.createPattern(grain,'repeat');
      c.fillRect(0,0,w,h);
      m.setAttribute('aria-hidden','true');
      (old || canvas).before(m);
      return m;
    }
    function draw(time,force=false) {
      if (!back || (!force && time===last)) return;
      last=time;
      const t=time*.52;
      g.clearRect(0,0,w,h);
      if(old) {
        const alpha=Math.max(0,1-(time-started)*1.25);
        if (alpha>0) old.style.opacity=alpha;
        else {old.remove();old=null;}
      }
      g.fillStyle=glow;
      for(let i=0;i<70;i++){
        const phase=t+i*23.35, spread=i*.002;
        g.globalAlpha=(1-i/70)*(.48+.25*Math.sin(phase));
        g.fillRect(sunX+w*(.05+spread)*Math.sin(phase*.37),horizon+h*(i*.0027+.004*Math.cos(phase)),w*(.009+.046*Math.cos(phase)**2),1+i/30);
      }
      for(let i=0;i<84;i++){
        const a=w*((.5+.495*Math.sin(i*53.1)+t*.004)%1);
        const b=h*(1-(t*(.007+(i%6)*.001)+i*.4351)%1);
        const radius=(.8+(i%5)*.34)*(1+.42*Math.sin(t*2+i));
        g.globalAlpha=.42+.35*Math.sin(i+t*2);
        g.beginPath();g.arc(a,b,radius,0,tau);g.fill();
        if (i%10===0) {
          g.fillRect(a-radius*3,b-.5,radius*6,1);
          g.fillRect(a-.5,b-radius*3,1,radius*6);
        }
      }
      g.globalAlpha=1;
      for(let j=0;j<2;j++) {
        const f=(t*.16+j*.53)%1;
        if(f>.38) continue;
        const x=w*(.33+j*.6-f*.85),y=h*(.08+f*.54);
        g.fillStyle=gradient(g.createLinearGradient(x,y,x+w*.16,y-h*.102),'#ffffffcc','#ffffff00');
        g.beginPath();g.moveTo(x,y);g.lineTo(x+w*.16,y-h*.102);g.lineTo(x,y+1.7);g.fill();
      }
    }
    function resize() {
      const scale=Math.min(1.3,devicePixelRatio,1760/innerWidth,1000/innerHeight);
      const width=Math.round(innerWidth*scale),height=Math.round(innerHeight*scale);
      if (w===width && h===height) return;
      w=canvas.width=width;h=canvas.height=height;
      old?.remove();back?.remove();old=null;
      if(scene) {back=paint();draw(last,true);}
    }
    resize();
    let resizeTimer;
    window.addEventListener('resize',()=>{
      clearTimeout(resizeTimer);
      resizeTimer=setTimeout(resize,100);
    },{signal});
    signal.addEventListener('abort',()=>clearTimeout(resizeTimer),{once:true});
    return {
      draw,
      set(next,time,motion){
        if (scene?.theme===next.theme && scene.chapter===next.chapter) return;
        old?.remove();
        if (!motion) back?.remove();
        scene=next;started=time;old=motion?back:null;
        back=paint();draw(time,true);
      }
    };
  }

  // A separate element keeps excerpts out of the user's queue and Nova's
  // listening history. Never let a late stream response restart a closed film.
  function soundtrack(output, initialVolume) {
    let current, fading, playing=false, volume=initialVolume, request, timeout;
    const gain=()=>volume*volume;
    // Отдельный вход анализатора от фрагмента. Ничего не подключаем к выходу,
    // поэтому CORS и приостановленный AudioContext не заглушат проигрыватель.
    const bins=new Uint8Array(128);
    function tap(slot){
      const ctx=window.AudioFX?.ctx;
      if(!ctx||ctx.state!=='running'||!slot.audio.captureStream||slot.stream||document.body.matches('.perf-eco,.reduce-motion'))return;
      try{
        slot.stream=slot.audio.captureStream();
        slot.input=ctx.createMediaStreamSource(slot.stream);
        slot.meter=ctx.createAnalyser();
        slot.meter.fftSize=256;slot.meter.smoothingTimeConstant=.48;
        slot.input.connect(slot.meter);
      }catch{}
    }
    function pulse(){
      if(!current?.meter || current.audio.paused)return null;
      current.meter.getByteFrequencyData(bins);
      const low=(bins[0]+bins[1]+bins[2]*.65+bins[3]*.35)/765;
      if(!low)return null;
      current.floor=(current.floor||low)*.94+low*.06;
      return Math.min(1,.34*low+Math.max(0,low-current.floor)*4.5);
    }
    function dispose(slot) {
      if (!slot) return;
      slot.input?.disconnect();slot.meter?.disconnect();
      slot.stream?.getTracks().forEach(t=>t.stop());
      slot.audio.pause();
      slot.audio.removeAttribute('src');
      slot.audio.load();
    }
    function note(message='') {
      output.textContent=message || (current.blind ? 'Угадайте трек' : `${label(current.track)} · ${trackArtist(current.track)}`);
      output.title=output.textContent;
    }
    function stop() {
      clearTimeout(request);
      clearTimeout(timeout);
      const slot=current;
      current=null;
      dispose(slot);dispose(fading);fading=null;
    }
    function fail(slot) {
      if (current!==slot || slot.failed) return;
      slot.failed=true;
      clearTimeout(timeout);
      dispose(slot);
      note('Фрагмент недоступен');
    }
    function play(slot) {
      if (!playing || !slot?.ready || slot.failed || !volume) return;
      slot.audio.play().catch(e=>{if(e.name!=='AbortError')fail(slot);});
    }
    async function load(slot) {
      try {
        timeout=setTimeout(()=>fail(slot),10000);
        const stream=await api('getStream',slot.track.id,Player.quality);
        if (current!==slot || slot.failed) return;
        if (!stream?.url) return fail(slot);
        const a=slot.audio;
        a.volume=0;
        a.loop=true;
        a.addEventListener('error',()=>fail(slot),{once:true});
        a.addEventListener('loadedmetadata',()=>{
          if(current!==slot || slot.failed) return;
          if(Number.isFinite(a.duration) && a.duration>55) a.currentTime=Math.min(48,a.duration*.25);
          slot.ready=true;
          play(slot);
        },{once:true});
        a.addEventListener('canplay',()=>{
          if (current!==slot || slot.failed) return;
          clearTimeout(timeout);
          note();
        },{once:true});
        a.addEventListener('playing',()=>{if(current===slot)tap(slot)},{once:true});
        a.src=stream.url;
      } catch {fail(slot);}
    }
    function cue(track,blind=false) {
      if (!volume) {stop();note('Без звука');return;}
      if(current?.track.id===track.id) {
        current.blind=blind;
        if(!current.failed && current.ready) note();
        return;
      }
      clearTimeout(timeout);clearTimeout(request);
      dispose(fading);
      fading=current;
      if(fading?.audio.paused) {dispose(fading);fading=null;}
      const slot=current={track,blind,audio:new Audio(),level:0};
      note('Загружаем музыку…');
      request=setTimeout(()=>load(slot),130);
    }
    function run(on) {
      playing=on;
      if(on) play(current);
      else {
        current?.audio.pause();
        dispose(fading);fading=null;
      }
    }
    function update(dt) {
      if(fading){
        fading.level=Math.max(0,fading.level-dt*1.65);
        fading.audio.volume=fading.level*gain();
        if(!fading.level) {dispose(fading);fading=null;}
      }
      if(current && !current.audio.paused && current.level<1) {
        current.level=Math.min(1,current.level+dt*1.4);
        current.audio.volume=current.level*gain();
      }
    }
    return {stop,cue,run,update,pulse,get unavailable(){return current?.failed;},adjust(v,track,blind){
      volume=v;
      if(!volume || !current) cue(track,blind);
      else current.audio.volume=current.level*gain();
    }};
  }

  let session;
  const close=()=>session?.finish();
  function open(film,listen) {
    close();
    const {scenes,links,duration}=film;
    const controller=new AbortController(), {signal}=controller;
    const trigger=document.activeElement, dialog=document.createElement('dialog');
    dialog.className='recap-film';
    dialog.setAttribute('aria-label','Музыка года · '+film.year);
    const btn=(action,tip,name,cls='')=>`<button class="${cls}" data-film-${action} title="${tip}" aria-label="${tip}">${icon(name)}</button>`;
    dialog.innerHTML=`<canvas aria-hidden="true" class="rv-flat"></canvas>
      <header class="rf-header"><div class="rf-brand"><img src="assets/agata065/Agata-Compact.svg" width="33" alt=""> ${film.year}</div>
        <nav aria-label="Главы фильма">${links.map(({index,name},i)=>`<button data-film-goto="${index}"><b>0${i+1}</b> ${name}</button>`).join('')}</nav>
        ${btn('close','Закрыть фильм (Esc)','close')}</header>
      <section class="rf-stage" aria-live="polite" aria-atomic="true"></section>
      <footer class="rf-controls">
        <div class="rf-seek"><output aria-hidden="true"></output><div></div><i></i><span>${scenes.slice(1).map(s=>`<b style="left:${s.start/duration*100}%"></b>`).join('')}</span>
          <input type="range" min="0" max="${duration}" step=".1" aria-label="Время фильма"></div>
        <div class="rf-bottom"><div class="rf-music">${btn('mute','Звук (M)','vol2')}
          <input class="rf-volume" aria-label="Громкость фильма" type="range" min="0" max="1" step=".01"><span></span></div>
        <div class="rf-transport">
          ${btn('nav="-1"','Предыдущая сцена (←)','prev')}
          ${btn('pause','Пауза (пробел)','pause','rf-main')}
          ${btn('nav="1"','Следующая сцена (→)','next')}</div>
        <div class="rf-counter"><button data-film-speed title="Скорость фильма">1×</button><time></time></div></div>
      </footer>`;
    const find=selector=>dialog.querySelector(selector);
    const stage=find('.rf-stage'), seek=find('.rf-seek input'), bar=find('.rf-seek i');
    const timeLabel=find('time'), pause=find('[data-film-pause]'), sound=find('[data-film-mute]');
    const slider=find('.rf-volume'), prev=find('[data-film-nav="-1"]'), next=find('[data-film-nav="1"]');
    const answers=new Map();
    const playerTrack=Player.current, resume=Player.playing;
    if (resume) Player.pause();
    const media=matchMedia('(prefers-reduced-motion: reduce)');
    const eco=()=>document.body.classList.contains('perf-eco');
    const motion=()=>!media.matches && !document.body.classList.contains('reduce-motion') && !eco();
    let volume=Player.muted ? 0 : Player.volume, remembered=volume || .45;
    const music=soundtrack(find('.rf-music > span'),volume);
    let elapsed=0,sceneIndex=-1,scene,rate=1,raf=0,stamp=0,sceneStart=0,visualTime=0;
    let paused=false,hidden=document.hidden || document.body.classList.contains('win-hidden'),ended=false;
    const running=()=>!paused&&!hidden&&!ended;
    function finish(restore=true) {
      if (signal.aborted) return;
      session=null;
      controller.abort();
      cancelAnimationFrame(raf);
      music.stop();
      dialog.close();dialog.remove();
      document.body.classList.remove('recap-film-open');
      if(trigger?.isConnected) trigger.focus({preventScroll:true});
      if(restore && resume && Player.current===playerTrack && !Player.playing) Player.play();
    }
    session={finish};
    document.body.classList.add('recap-film-open');
    document.body.append(dialog);
    dialog.showModal();
    const background=landscape(find('.rv-flat'),signal);
    function volumeUI(){
      slider.value=volume;
      sound.innerHTML=icon(volume ? 'vol2' : 'vol0');
      sound.title=volume?'Выключить звук (M)':'Включить звук (M)';
      sound.setAttribute('aria-label',sound.title);
    }
    function setVolume(value) {
      volume=value;
      if(volume) remembered=volume;
      volumeUI();
      if(!ended) music.adjust(value,scene.track,scene.quiz?.blind && !answers.has(scene));
    }
    function updateClock(force=false) {
      bar.style.transform=`scaleX(${elapsed/duration})`;
      if(force || Math.floor(elapsed)!==Number(timeLabel.dataset.second)) {
        timeLabel.dataset.second=Math.floor(elapsed);
        timeLabel.textContent=`${clock(elapsed)} / ${clock(duration)}`;
        seek.setAttribute('aria-valuetext',timeLabel.textContent);
      }
      seek.value=elapsed;
    }
    function clue() {
      const button=stage.lastElementChild.querySelector('[data-film-clue]');
      if(!button) return;
      button.innerHTML=art(scene.track,96)+`<span>${esc(trackArtist(scene.track))}</span>`;
      button.disabled=true;
    }
    function reveal(choice) {
      const {quiz}=scene;
      if (!quiz) return;
      if (!answers.has(scene)) answers.set(scene,choice===null ? null : choice===quiz.answer);
      const result=answers.get(scene);
      if(quiz.blind) {clue();music.cue(scene.track,false);}
      stage.lastElementChild.querySelectorAll('[data-answer]').forEach((b,i)=>{
        b.disabled=true;
        b.classList.toggle('right',i===quiz.answer);
        b.classList.toggle('wrong',i===choice && i!==quiz.answer);
        if(i===quiz.answer) b.querySelector('b').innerHTML=icon('check');
      });
      stage.lastElementChild.querySelector('.rf-hint').textContent=result===true ? 'Точно! Вы угадали.' :
        result===false ? 'Правильный ответ выделен. Слушаем дальше!' : 'Вот ответ. Пропущенный вопрос не влияет на счёт.';
    }
    function show(index) {
      sceneIndex=index;scene=scenes[index];sceneStart=visualTime;
      const previous=stage.lastElementChild;
      if(previous?.contains(document.activeElement)) pause.focus({preventScroll:true});
      if(previous && motion() && running()){
        stage.replaceChildren(previous);
        previous.inert=true;previous.classList.add('depart');
        previous.addEventListener('animationend',e=>{if(e.target===previous) previous.remove();});
      } else stage.replaceChildren();
      stage.insertAdjacentHTML('beforeend',content(scene,answers));
      for (const text of stage.lastElementChild.querySelectorAll('h2,strong,p')) text.title=text.textContent;
      if(!running()) stage.lastElementChild.classList.add('settled');
      background.set(scene,visualTime,motion()&&running());
      dialog.dataset.chapter=scene.chapter;
      dialog.style.setProperty('--tone',presets[scene.theme][3]);
      dialog.querySelectorAll('[data-film-goto]').forEach(b=>b.setAttribute('aria-current',
        scenes[b.dataset.filmGoto].chapter===scene.chapter?'step':'false'));
      prev.disabled=index===0;
      next.disabled=index===scenes.length-1;
      if (scene.quiz && answers.has(scene)) reveal(null);
      if (!ended) music.cue(scene.track,scene.quiz?.blind && !answers.has(scene));
    }
    function draw(force=false) {
      if(scene.release&&scene.kind!=='intro')NovaIssue.paint(stage.lastElementChild.querySelector('.ns-issue'),scene,motion()?elapsed-scene.start:5);
      background.draw(visualTime,force);
      if(scene.quiz && !answers.has(scene)) {
        const left=Math.ceil(scene.start+scene.seconds-elapsed-4);
        if(left<=0) reveal(null);
        else {
          const hint=stage.lastElementChild.querySelector('.rf-hint');
          if(scene.quiz.blind && (!volume || music.unavailable) && stage.lastElementChild.querySelector('[data-film-clue]:enabled')) clue();
          if (hint.dataset.left!==String(left)) {
            hint.dataset.left=left;
            hint.textContent=`Выберите ответ  ·  ${left} с`;
          }
        }
      }
      if(scene.value && motion() && running() && visualTime-sceneStart<1.6 && !stage.lastElementChild.classList.contains('settled')) {
        const t=Math.min(1,(visualTime-sceneStart)/1.32);
        const header=stage.lastElementChild.querySelector('h2');
        const label=fmt(Math.round(scene.value*(1-(1-t)**4)));
        if(header.textContent!==label) header.textContent=label;
      }
      updateClock(force);
    }
    function frame(now) {
      raf=0;
      if (!running()) return;
      // Keep native transport controls responsive without repainting a static
      // stage at monitor refresh rate in power saving or reduced motion mode.
      if(!motion() && now-stamp < 1000/16) {
        raf=requestAnimationFrame(frame);
        return;
      }
      const dt=Math.max(0,Math.min(.25,(now-stamp)/1000));
      stamp=now;visualTime+=dt;
      elapsed=Math.min(duration,elapsed+dt*rate);
      if(elapsed>=duration) {
        ended=true;
        music.stop();
        find('.rf-music > span').textContent='Финал';
        sync();updateClock(true);return;
      }
      if(elapsed>=scene.start+scene.seconds) show(sceneIndex+1);
      music.update(dt);
      draw();
      raf=requestAnimationFrame(frame);
    }
    function sync(){
      cancelAnimationFrame(raf);raf=0;
      stamp=performance.now();
      const on=running();
      dialog.classList.toggle('stopped',!on);
      if(!on) {
        stage.querySelector('.depart')?.remove();
        stage.lastElementChild.classList.add('settled');
        if(scene.value) stage.lastElementChild.querySelector('h2').textContent=scene.title;
      }
      pause.innerHTML=icon(ended?'repeat':on?'pause':'play');
      pause.title=(ended?'Сначала':on?'Пауза':'Продолжить')+' (пробел)';
      pause.setAttribute('aria-label',pause.title);
      music.run(on);
      if(on) raf=requestAnimationFrame(frame);
    }
    function jump(to){
      elapsed=Math.min(duration-.01,Math.max(0,to));
      const i=scenes.findLastIndex(s=>s.start<=elapsed);
      const wasEnded=ended;
      ended=false;
      if(i!==sceneIndex || wasEnded) show(i);
      draw(true);sync();
    }
    function replay() {
      answers.clear();
      paused=false;sceneIndex=-1;
      jump(0);
    }
    function toggle(){
      if(ended) replay();
      else {paused=!paused;sync();}
    }
    function step(n){
      const target=scenes[sceneIndex+n];
      if(target) jump(target.start);
    }
    function choose(i){
      if(!scene.quiz || answers.has(scene)) return;
      reveal(i);
      elapsed=Math.max(elapsed,scene.start+scene.seconds-4);
      updateClock(true);
    }
    dialog.addEventListener('click',e=>{
      const b=e.target.closest('button');
      if(!b || b.disabled || b.closest('[inert]')) return;
      const d=b.dataset;
      if ('filmClose' in d) finish();
      else if ('filmPause' in d) toggle();
      else if ('filmSave' in d||'filmVideo' in d)void NovaIssue.save(film.release,'filmVideo' in d,b,signal);
      else if ('filmReplay' in d) replay();
      else if ('filmListen' in d) {finish(false);listen();}
      else if ('filmMute' in d) setVolume(volume?0:remembered);
      else if ('filmSpeed' in d) {
        rate=rate===1 ? 1.5 : rate===1.5 ? 2 : 1;
        b.textContent=String(rate).replace('.',',')+'×';
      }
      else if ('filmNav' in d) step(Number(d.filmNav));
      else if ('filmGoto' in d) jump(scenes[d.filmGoto].start);
      else if ('filmClue' in d) clue();
      else if ('answer' in d) choose(Number(d.answer));
    },{signal});
    dialog.addEventListener('error',e=>{if(e.target.matches?.('.yr-art img'))e.target.remove();},{signal,capture:true});
    dialog.addEventListener('cancel',e=>{e.preventDefault();finish();},{signal});
    dialog.addEventListener('close',()=>finish(),{signal});
    slider.addEventListener('input',()=>setVolume(Number(slider.value)),{signal});
    seek.addEventListener('input',()=>jump(Number(seek.value)),{signal});
    const tooltip=find('.rf-seek output');
    seek.addEventListener('pointermove',event=>{
      const rect=seek.getBoundingClientRect();
      const p=Math.min(1,Math.max(0,(event.clientX-rect.left)/rect.width));
      const cue=scenes.findLast(s=>s.start<=p*duration);
      tooltip.textContent=`${clock(p*duration)} · ${cue.tag}`;
      tooltip.style.left=`${p*100}%`;
      tooltip.style.transform=`translateX(-${p*100}%)`;
    },{signal});
    window.addEventListener('keydown',e=>{
      if(e.altKey || e.ctrlKey || e.metaKey) return;
      const input=e.target.matches?.('input');
      if(e.key==='Escape') finish();
      else if(e.code==='Space') {if(!e.repeat) toggle();}
      else if(e.code==='KeyM') setVolume(volume?0:remembered);
      else if(!input && e.key==='ArrowRight') step(1);
      else if(!input && e.key==='ArrowLeft') step(-1);
      else if(!input && e.key==='Home') jump(0);
      else if(!input && e.key==='End') jump(scenes.at(-1).start);
      else if(scene.quiz && ['1','2','3'].includes(e.key)) choose(Number(e.key)-1);
      else {if(input) e.stopPropagation();return;}
      e.preventDefault();e.stopImmediatePropagation();
    },{capture:true,signal});
    function visibility() {
      hidden=document.hidden || document.body.classList.contains('win-hidden');
      sync();
    }
    document.addEventListener('visibilitychange',visibility,{signal});
    document.addEventListener('zg:window-visibility',visibility,{signal});
    Player.audio.addEventListener('play',()=>finish(false),{signal});
    media.addEventListener('change',()=>{
      if(media.matches) {
        stage.querySelector('.depart')?.remove();
        if(scene.value) stage.lastElementChild.querySelector('h2').textContent=scene.title;
      }
    },{signal});
    volumeUI();
    jump(0);
  }
  window.RecapFilm={compose,open,close,get active(){return !!session;}};
})();

