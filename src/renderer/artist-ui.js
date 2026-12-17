'use strict';
/* Карточки, портрет и переходы по истории навигации. */
window.ArtistUI = (() => {
  const tile = '.card.ax-card';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const motion = () => !reduced.matches && !document.hidden && !document.body.matches('.reduce-motion,.perf-eco,.win-hidden');
  const ease = 'cubic-bezier(.18,.78,.22,1)';
  const initials = title => esc(String(title || '♪').trim().split(/\s+/).slice(0, 2).map(s => Array.from(s)[0]).join('').toLocaleUpperCase('ru'));
  const tone = artist => themeFromPalette(palette(artist))?.accent || '#75adff';

  function playingIds() {
    return (Player.current?.artists || []).map(a => String(a.id));
  }
  let playing = [];
  function syncPlaying() {
    const next = playingIds();
    if (playing.join(',') === next.join(',')) return;
    playing = next;
    for (const card of document.querySelectorAll('#view .ax-card')) {
      card.classList.toggle('ax-playing', next.includes(card.dataset.id));
    }
  }

  function card(a, featured = false) {
    const title = esc(a.title), id = esc(a.id);
    const src = img(a.image?.src, featured ? 640 : 360);
    const small = img(a.image?.src, 240);
    const responsive = !featured && small && small !== src && !/[\s,]/.test(small + src)
      ? ` sizes="auto, 240px" srcset="${esc(small)} 240w, ${esc(src)} 360w"` : '';
    const isPlaying = playingIds().includes(String(a.id));
    const attrs = `data-kind="artist" data-id="${id}"`;
    return `<article class="card round ax-card${isPlaying ? ' ax-playing' : ''}${featured ? ' ax-featured' : ''}" ${attrs} style="--ax-tone:${tone(a)}">
      <div class="cover" aria-hidden="true"><span class="ax-initials">${initials(a.title)}</span>
        ${src ? `<img loading="${featured ? 'eager' : 'lazy'}" decoding="async"${responsive} src="${esc(src)}" alt="">` : ''}</div>
      <button class="ax-open" data-act="open" ${attrs} aria-label="Открыть исполнителя ${title}" title="${title}"></button>
      <span class="ax-eq" role="img" aria-label="Исполнитель текущего трека"><i></i><i></i><i></i></span>
      <div class="ax-row"><span class="ct${a.title?.length > 17 ? ' long' : ''}">${title}</span>
        <button class="play-orb accent" data-act="play-entity" ${attrs} aria-label="Слушать ${title}" title="Слушать">${icon('play')}</button></div>
      <button class="ax-more" data-act="artist-menu" ${attrs} data-title="${title}" aria-haspopup="menu" aria-label="Действия с исполнителем ${title}" title="Ещё">${icon('more')}</button>
    </article>`;
  }

  function header(a, albums) {
    const title = esc(a.title), id = esc(a.id);
    const liked = App.likes.artist.has(String(a.id));
    const src = img(a.image?.src, 1600);
    const likes = a.collectionItemData?.likesCount;
    const count = a.releases?.length >= 100 ? `${albums}+ альбомов` : `${albums} ${plural(albums, 'альбом', 'альбома', 'альбомов')}`;
    return `<section class="ax-profile" style="--ax-tone:${tone(a)}">
      <span class="ax-initials" aria-hidden="true">${initials(a.title)}</span>
      ${src ? `<img src="${esc(src)}" alt="" fetchpriority="high" decoding="async">` : ''}
      <div class="ax-body">
        <div class="ax-kicker">${icon('mic')}Исполнитель</div>
        <h1${a.title?.length > 26 ? ' class="ax-long"' : ''}>${title}</h1>
        <div class="ax-meta">
          ${likes != null ? `<span>${esc(likes.toLocaleString('ru-RU'))} в коллекциях</span>` : ''}
          ${a.releases ? `<span>${count}</span>` : ''}
          <span id="artistTrackTotal" aria-live="polite">… треков</span>
        </div>
        <div class="ax-buttons">
          <button data-act="play-entity" data-kind="artist" data-id="${id}" title="Популярные треки">${icon('play')}Слушать</button>
          <button data-act="radio" data-type="ARTIST" data-id="${id}" data-title="${title}" title="Радио исполнителя">${icon('radio')}Радио</button>
          <button class="like-btn${liked ? ' liked' : ''}" data-act="like" data-type="artist" data-id="${id}" aria-pressed="${liked}">${icon(liked ? 'heartFill' : 'heart')}<span>${liked ? 'В коллекции' : 'В коллекцию'}</span></button>
        </div>
      </div>
    </section>`;
  }

  document.addEventListener('error', event => {
    if (event.target instanceof HTMLImageElement && event.target.matches('.ax-profile > img')) event.target.remove();
  }, true);

  function stage(view, signal) {
    const hero = view.querySelector('.ax-profile');
    const portrait = hero.querySelector('img');
    const cold = firstProfile && flight && !flight.expired && !flight.transfer.reverse;
    if (motion() && !cold) {
      const reveal = (el, delay, y, duration = 450) => el?.animate(
        [{ opacity: 0, transform: `translateY(${y}px)` }, { opacity: 1, transform: 'none' }],
        { duration, delay, easing: ease, fill: 'backwards' });
      hero.animate([{ opacity: .35 }, { opacity: 1 }], { duration: 440, easing: ease });
      hero.querySelectorAll('.ax-body > *').forEach((el, i) => reveal(el, 55 + i * 58, 12));
      [...view.querySelectorAll('#popTracks .tr')].slice(0, 5).forEach((el, i) => reveal(el, 170 + i * 43, 9));
      reveal(view.querySelector('#popSec .zs-root'), 220, 10);
    }
    if (!portrait) return;
    if (motion() && !cold) {
      // Цвет поднимается от портрета к тексту, пока открывается страница.
      const light = document.createElement('span');
      light.className = 'ax-wash';
      hero.prepend(light);
      const wash = light.animate([{ transform: 'translateX(42%) scale(.6)', opacity: .8 },
        { transform: 'translateX(-22%) scale(1.4)', opacity: 0 }], { duration: 930, easing: ease });
      wash.onfinish = wash.oncancel = () => light.remove();
    }
    let frame = 0;
    function move(x, y) {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!motion() || !portrait.isConnected) { portrait.style.transform = ''; return; }
        portrait.style.transform = x == null ? '' : `scale(1.04) translate(${x}px,${y}px)`;
      });
    }
    hero.addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse' || !motion() || hero.classList.contains('ax-arriving')) return;
      const r = hero.getBoundingClientRect();
      move(((e.clientX - r.left) / r.width - .5) * 13, ((e.clientY - r.top) / r.height - .5) * 8);
    }, { signal });
    hero.addEventListener('pointerleave', () => move(null), { signal });
    signal.addEventListener('abort', () => cancelAnimationFrame(frame), { once: true });
  }

  // Привязываем исходную полку к конкретному переходу, даже если на странице несколько одинаковых артистов.
  const origins = new WeakMap();
  let activeRoute, pending, stop;
  const findCards = (view, id) => view.querySelectorAll(`${tile}[data-id="${CSS.escape(String(id))}"]`);
  function remember(el, route, suggestId) {
    if (suggestId != null) {
      // Подсказка исчезнет при выборе, при возврате не открываем её заново.
      pending = { source: route, id: String(suggestId), suggestion: el?.querySelector('img') };
      return;
    }
    const node = el?.closest(tile);
    if (!node || !node.closest('#view')) return;
    const id = node.dataset.id;
    pending = { source: route, id, index: [...findCards(node.closest('#view'), id)].indexOf(node),
      top: node.getBoundingClientRect().top, left: node.closest('.shelf')?.scrollLeft || 0 };
  }
  // Изменяем размер рамки и кадрирование раздельно. Границы и object-fit читаем
  // только на концах маршрута, между ними браузер воспроизводит transform/opacity.
  const transform = (x, y, sx = 1, sy = sx) =>
    `translate3d(${x}px,${y}px,0) scale(${sx},${sy})`;

  function geometry(img, aspect) {
    const wide = img.parentElement.classList.contains('ax-profile');
    const r = img.getBoundingClientRect();
    const host = img.parentElement.classList.contains('sg-item') ? r : img.parentElement.getBoundingClientRect();
    const style = getComputedStyle(img);
    // В состоянии наведения картинка чуть крупнее окна, в котором она видна.
    const w = wide ? parseFloat(style.width) : host.width;
    const h = wide ? parseFloat(style.height) : host.height;
    const x = wide ? host.right - img.parentElement.clientLeft - w : host.x;
    const y = wide ? host.y + img.parentElement.clientTop : host.y;
    const width = Math.max(r.width, r.height * aspect);
    const height = width / aspect;
    const pos = parseFloat(style.objectPosition.split(' ')[1]) / 100;
    return { x, y, w, h, width, height, fade: wide ? 1 : 0,
      dx: r.x - x + (r.width - width) / 2, dy: r.y - y + (r.height - height) * pos };
  }
  function inView(box) {
    return box.w > 0 && box.h > 0 && box.y + box.h > 54 && box.y < innerHeight - 80 &&
      box.x + box.w > 0 && box.x < innerWidth;
  }

  let flight, firstProfile = true;
  function carry(transfer, from, src) {
    const shell = document.createElement('span');
    const mask = document.createElement('span');
    const photo = new Image();
    const portrait = innerWidth <= 650;
    const ctl = new AbortController();
    const { signal } = ctl;
    let host, finished, expire, watching, movement;
    shell.className = transfer.reverse ? 'ax-flight ax-return' : 'ax-flight';
    shell.setAttribute('aria-hidden', 'true');
    shell.style.width = from.w + 'px';
    shell.style.height = from.h + 'px';
    mask.className = 'ax-feather';
    photo.alt = '';
    photo.style.width = from.width + 'px';
    photo.style.height = from.height + 'px';
    photo.src = src;
    shell.append(mask);
    mask.append(photo);

    function pose(box) {
      const sx = box.w / from.w, sy = box.h / from.h;
      // Край маски движется с рамкой. Обратный сдвиг внутри сохраняет положение лица.
      const mx = portrait ? 0 : (box.fade - 1) * from.w;
      const my = portrait ? (1 - box.fade) * from.h : 0;
      return {
        shell: transform(box.x, box.y, sx, sy),
        mask: transform(mx, my),
        image: transform(box.dx / sx - mx, box.dy / sy - my,
          box.width / from.width / sx, box.height / from.height / sy),
      };
    }
    const start = pose(from);
    shell.style.transform = start.shell;
    mask.style.transform = start.mask;
    photo.style.transform = start.image;
    document.body.append(shell);

    function finish() {
      if (finished) return;
      finished = true;
      ctl.abort();
      watching?.disconnect();
      clearTimeout(expire);
      host?.classList.remove('ax-arriving');
      shell.remove();
      if (flight === journey) flight = null;
    }
    function check() { if (!motion()) finish(); }
    const journey = flight = { transfer, finish, land, snapshot() {
      const r = shell.getBoundingClientRect(), p = photo.getBoundingClientRect();
      const f = movement?.effect.getComputedTiming().progress || 0;
      return { src, x:r.x, y:r.y, w:r.width, h:r.height, width:p.width, height:p.height,
        dx:p.x-r.x, dy:p.y-r.y, fade:from.fade+(Number(!transfer.reverse)-from.fade)*f };
    }};
    photo.addEventListener('error', finish, { signal });
    window.addEventListener('resize', finish, { signal });
    document.addEventListener('visibilitychange', check, { signal });
    reduced.addEventListener('change', check, { signal });
    watching = new MutationObserver(check);
    watching.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    // При медленном ответе сервиса не оставляем фотографию поверх экрана ожидания.
    expire = setTimeout(() => {
      const fade = shell.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 135, fill: 'both' });
      fade.onfinish = fade.oncancel = finish;
      journey.expired = true;
    }, 420);

    function land(node, img) {
      if (finished || journey.expired || !motion() || !img) return finish();
      host = node;
      host.classList.add('ax-arriving');
      const to = geometry(img, from.width / from.height);
      if (!inView(to)) return finish();
      clearTimeout(expire);
      const reverse = transfer.reverse;
      if (!reverse && firstProfile) {
        firstProfile = false;
        // На первом визите шрифты, графики и градиенты ещё не прошли растеризацию.
        // Разводим их по времени. При прерывании всё доступно сразу.
        const view = host.closest('#view');
        view.classList.add('ax-first', 'ax-wait-list');
        const header = setTimeout(() => view.classList.remove('ax-first'), 135);
        const list = setTimeout(() => view.classList.remove('ax-wait-list'), 310);
        signal.addEventListener('abort', () => {
          clearTimeout(header);
          clearTimeout(list);
          view.classList.remove('ax-first', 'ax-wait-list');
        }, { once: true });
      }
      if (!reverse && src !== img.src) {
        const sharpen = () => {
          if (finished || img.naturalWidth <= photo.naturalWidth || !img.naturalHeight) return;
          if (Math.abs(img.naturalWidth / img.naturalHeight - from.width / from.height) < .005) {
            photo.src = img.currentSrc || img.src;
          }
        };
        if (img.complete) sharpen();
        else img.addEventListener('load', sharpen, { signal, once: true });
      }
      const timing = { duration: reverse ? 355 : 465, easing: 'cubic-bezier(.27,.12,.19,1)', fill: 'both' };
      const last = pose(to);
      // Сначала обе картинки совмещаются пиксель в пиксель. Только затем
      // подменяем миниатюру большим портретом. Смещения при смене чёткости нет.
      const settled = .992;
      const frames = [];
      // Дробные ключи компенсируют изменение пропорций окна без чтения DOM в кадрах.
      const small = to.w > 4 * from.w || to.h > 4 * from.h;
      const steps = small ? 40 : 20;
      for (let i = 0; i <= steps; i++) {
        const t = (i / steps) ** (small ? 2 : 1);
        const mix = key => from[key] + (to[key] - from[key]) * t;
        frames.push({ offset: settled * t, transform: pose({ x:mix('x'), y:mix('y'), w:mix('w'), h:mix('h'),
          dx:mix('dx'), dy:mix('dy'), width:mix('width'), height:mix('height'), fade:mix('fade') }).image });
      }
      movement = shell.animate([
        { transform: start.shell, opacity: 1 },
        { transform: last.shell, opacity: 1, offset: settled },
        { opacity: 1, offset: .994 },
        { transform: last.shell, opacity: 0 },
      ], timing);
      mask.animate([{ transform: start.mask }, { transform: last.mask, offset: settled }, { transform: last.mask }], timing);
      frames.push({ transform: last.image });
      photo.animate(frames, timing);
      for (const part of host.querySelectorAll('img')) {
        const reveal = part.animate([{ opacity: 0 }, { opacity: 0, offset: settled }, { opacity: 1, offset: .994 }, { opacity: 1 }], timing);
        signal.addEventListener('abort', () => reveal.cancel(), { once: true });
      }
      movement.onfinish = movement.oncancel = finish;
      // Если человек уже прокручивает страницу, её содержимое должно следовать за ним.
      const sc = document.getElementById('scroller'), top = sc.scrollTop;
      sc.addEventListener('scroll', () => { if (Math.abs(sc.scrollTop - top) > 2) finish(); }, { signal });
    }
  }

  function leave(view, route) {
    const previous = activeRoute;
    activeRoute = route;
    const origin = pending;
    pending = null;
    stop?.();
    const interrupted = flight;
    const picked = origin && origin.source === previous && route.view === 'artist' &&
      origin.id === String(route.params.id);
    if (picked && !('suggestion' in origin)) origins.set(route, origin);
    const reverse = origins.get(previous)?.source === route;
    const entry = picked ? origin : origins.get(reverse ? previous : route);
    const continued = entry && interrupted?.transfer.entry === entry &&
      interrupted.transfer.reverse !== reverse && !interrupted.expired ? interrupted.snapshot() : null;
    interrupted?.finish();
    if (previous === route || !view || !previous || !entry || (!reverse && entry.source !== previous)) return;
    const transfer = { entry, reverse };
    if (!motion()) return transfer;
    const img = reverse ? view.querySelector('.ax-profile img') : entry.suggestion ||
      findCards(view, entry.id)[entry.index]?.querySelector('img');
    const box = continued || (img?.naturalWidth && img.naturalHeight && geometry(img, img.naturalWidth / img.naturalHeight));
    if (box && inView(box)) {
      transfer.src = continued?.src || img.currentSrc || img.src;
      carry(transfer, box, transfer.src);
      entry.suggestion?.closest('#suggest')?.classList.add('hidden');
    }
    return transfer;
  }

  function previewWhileLoading(target, src) {
    if (!src || target.complete || src === target.src) return;
    const preview = new Image();
    preview.alt = '';
    preview.src = src;
    target.before(preview);
    target.addEventListener('load', () => {
      if (!motion() || !target.isConnected || target.closest('.ax-arriving')) {
        preview.remove();
        return;
      }
      const fade = target.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 185, easing: ease });
      fade.onfinish = fade.oncancel = () => preview.remove();
    }, { once: true });
  }

  function enter(view, transition) {
    if (!transition) return;
    const { entry, reverse, src } = transition;
    const current = flight?.transfer === transition ? flight : null;
    let observer, timeout;
    const cleanup = () => {
      observer?.disconnect();
      clearTimeout(timeout);
      if (stop === cleanup) stop = null;
    };
    function locate() {
      if (!view.isConnected) { cleanup(); return; }
      const cards = reverse && findCards(view, entry.id);
      const host = reverse ? cards[entry.index] || cards[0] : view.querySelector('.ax-profile');
      if (!host) return false;
      cleanup();
      const img = host.querySelector('img');
      if (reverse) {
        host.closest('.shelf')?.scrollTo({ left: entry.left, behavior: 'instant' });
        const sc = document.getElementById('scroller');
        sc.scrollTop = activeRoute.scroll || 0;
        // Высота раздела популярных могла измениться после «Ещё».
        const offset = host.getBoundingClientRect().top - entry.top;
        if (Math.abs(offset) > 20) sc.scrollTop += offset;
        host.querySelector('.ax-open')?.focus({ preventScroll: true });
      } else if (img) previewWhileLoading(img, src);
      current?.land(host, img);
      return true;
    }
    if (locate()) return;
    if (!reverse || view.querySelector('[role="alert"]')) { current?.finish(); return; }
    // Отложенные полки главной страницы могут появиться после первого кадра.
    observer = new MutationObserver(locate);
    observer.observe(view, { childList: true, subtree: true });
    timeout = setTimeout(cleanup, 2400);
    stop = cleanup;
  }

  Player.on('track', syncPlaying);
  Player.on('state', syncPlaying);
  return { card, header, stage, remember, leave, enter, motion };
})();
