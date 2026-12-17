import { PulseCalibration } from './pulse-calibration.js';
import {
  bandCurves, findSparks, smoothCurve, curveRange, packAnalysis, unpackAnalysis, fetchAll,
} from './wave-analysis.js';

/* «Стеклянная волна» — игра на основе играющей песни.
   Всё, что видно на сцене, посчитано из звука: волна — уровень нижней полосы частот,
   искры — резкие подъёмы верхней полосы. Игра не называет инструменты, ноты и секции
   и не показывает того, чего нет в песне. */

const STORE_PREFIX = 'zg.wave.analysis.v2.';
const STORE_LIMIT = 6;
const PROGRESS_KEY = 'zg.wave.progress.v1';

const DIFFICULTIES = {
  easy: { label: 'Лёгкий', crest: 46, hint: 'шире гребень' },
  normal: { label: 'Средний', crest: 34, hint: 'обычный гребень' },
  hard: { label: 'Сложный', crest: 24, hint: 'узкий гребень' },
};
const DIFFICULTY_ORDER = ['easy', 'normal', 'hard'];
/* Порог искр подбирается под плотность песни: на разных песнях один и тот же порог даёт
   от 30 до 220 искр в минуту. Выбранный порог всегда показывается игроку. */
/* Ниже 4,5 дБ подъём верхней полосы уже трудно услышать в плотном миксе — ниже не опускаемся. */
const THRESHOLD_LADDER = [4.5, 6, 7.5, 9, 12, 15, 18, 21, 24];
const TARGET_DENSITY = { easy: 30, normal: 55, hard: 90 };
const WINDOWS = Object.freeze({ perfect: 0.06, good: 0.12, silence: 0.18 });
const LOOKAHEAD = 2.0;
const SPARK_ROW = 0.17;
const CHECK_TOP = 0.26;
const CHECK_HEIGHT = 0.08;
/* Сглаживание волны: 290 мс. Измерено на шести песнях: при таком сглаживании волна из силы атак
   ведёт себя одинаково (обычно 12–14 пикселей за 0,1 с, в 90% случаев не быстрее 40).
   Сырая кривая видна в режиме проверки. */
const WAVE_SMOOTH_RADIUS = 12;
const WAVE_BASE = 0.84;
const WAVE_HEIGHT = 0.44;
const KEY_SPEED = 520;
const CREST_GRACE = 0.25;

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const $ = (root, key) => root.querySelector('[data-pg="' + key + '"]');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const escapeHtml = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const artistsText = (artists) => {
  if (typeof window.artistsText === 'function') return window.artistsText(artists);
  return (artists || []).map((artist) => (artist && (artist.name || artist.title)) || artist).filter(Boolean).join(', ');
};
const coverUrl = (track, size) => (typeof window.cover === 'function' ? window.cover(track, size) : '');
const showToast = (message, options) => { if (typeof window.toast === 'function') window.toast(message, options); };
const iconHtml = (name) => (typeof window.icon === 'function' ? window.icon(name) : '');
const reduced = () => document.body.classList.contains('reduce-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches;

function readJson(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}
function writeJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}
function number(key, fallback, min, max) {
  try {
    const raw = localStorage.getItem(key);
    if (raw == null || raw === '') return fallback;
    const value = Number(raw);
    return Number.isFinite(value) ? clamp(value, min, max) : fallback;
  } catch { return fallback; }
}
function loadProgress() {
  const value = readJson(PROGRESS_KEY) || {};
  return {
    clears: [...new Set((value.clears || []).map(String))].slice(0, 500),
    bestScore: clamp(Number(value.bestScore) || 0, 0, 999999999),
    bestCrest: clamp(Number(value.bestCrest) || 0, 0, 100),
    bestCombo: clamp(Number(value.bestCombo) || 0, 0, 999999),
  };
}

/* Отказ — это не ошибка игры, а честный ответ: звук прочитать не удалось, играть не будем. */
class Refusal extends Error {
  constructor(message) { super(message); this.name = 'Refusal'; }
}

export function mountWave(view) {
  let destroyed = false;
  let state = 'title';
  let session = 0;
  let raf = 0;
  let resizeRaf = 0;

  const track = Player.current;
  let difficulty = 'normal';
  try { difficulty = localStorage.getItem('zg.wave.difficulty') || 'normal'; } catch {}
  if (!DIFFICULTIES[difficulty]) difficulty = 'normal';
  let calibration = number('zg.pulse.offset', 0, -200, 200);
  let sfxEnabled = number('zg.pulse.sfx', 1, 0, 1) === 1;
  let checkEnabled = number('zg.wave.check', 0, 0, 1) === 1;
  const progress = loadProgress();

  const memory = new Map();
  let analysisPromise = null;
  let analysisWorker = null;
  let analysis = null;
  let waveRaw = null;
  let waveSmooth = null;
  let highRaw = null;
  let waveRange = { min: 0, max: 1 };
  let sparks = [];
  let sparkCursor = 0;
  let refusal = '';
  let activeTrackId = String((track && track.id) || '');
  let customThreshold = 0;
  let chosenThreshold = 0;

  let score = 0;
  let combo = 0;
  let maxCombo = 0;
  let hits = 0;
  let perfect = 0;
  let good = 0;
  let misses = 0;
  let silence = 0;
  let crestTime = 0;
  let playTime = 0;
  let crestStreak = 0;
  let offTime = 0;
  let offsetSum = 0;
  let offsetCount = 0;
  let lastJudge = null;
  let lastOffset = 0;
  let countdownEnd = 0;
  let countdownValue = 0;
  let hudAt = 0;
  let verdictTimer = 0;
  const effects = [];

  let width = 1;
  let height = 1;
  let dpr = 1;
  let nowX = 1;
  let pxPerSec = 1;
  let waveBase = 1;
  let waveHeight = 1;
  let sparkRowY = 1;
  let targetY = 0;
  let dropletY = 0;
  let keyUp = false;
  let keyDown = false;
  let lastFrame = performance.now();
  let fps = 60;
  let fpsFrames = 0;
  let fpsAt = performance.now();
  let drawTotal = 0;
  let drawCount = 0;
  let drawMax = 0;
  let accent = '#8feaff';
  let accentAt = 0;

  view.innerHTML = `<section class="pulse-shell wave-shell" data-state="title">
    <header class="pulse-head"><div><span class="pulse-kicker">ИГРА НА ЗВУКЕ ПЕСНИ</span><h1>Стеклянная волна</h1></div><div class="pulse-head-status"><i></i><span>Волна и искры считаются из звука</span></div></header>
    <div class="pulse-layout">
      <section class="pulse-stage wave-stage" aria-label="Сцена игры">
        <canvas class="pulse-canvas wave-canvas" tabindex="0" aria-label="Ведите каплю по волне и бейте по вспышкам. Мышь или палец — капля и удар, стрелки и пробел — с клавиатуры."></canvas>
        <div class="sync-now"><img data-pg="cover" alt=""><span><b data-pg="track"></b><small data-pg="artist"></small></span></div>
        <div class="wave-hud" data-pg="hud">
          <div><small>НА ГРЕБНЕ</small><b data-pg="crest">—</b></div>
          <div><small>ИСКРЫ</small><b data-pg="sparks">0 / 0</b></div>
          <div><small>СЕРИЯ</small><b data-pg="combo">0</b></div>
          <div><small>В ТИШИНУ</small><b data-pg="silence">0</b></div>
        </div>
        <div class="wave-verdict" data-pg="verdict" aria-live="polite"></div>
        <div class="pulse-overlay" data-pg="overlay"></div>
      </section>
      <aside class="pulse-side">
        <section class="pulse-track"><span class="pulse-side-label">ПЕСНЯ</span><div><img data-pg="sideCover" alt=""><span><b data-pg="sideTrack"></b><small data-pg="sideArtist"></small></span></div></section>
        <section class="pulse-difficulty"><span class="pulse-side-label">СЛОЖНОСТЬ</span><div data-pg="difficulties">${DIFFICULTY_ORDER.map((id) => `<button data-difficulty="${id}" aria-pressed="${id === difficulty}"><span>${DIFFICULTIES[id].label}</span><small>${DIFFICULTIES[id].hint}</small></button>`).join('')}</div></section>
        <section class="pulse-stats"><div><small>РЕКОРД</small><b data-pg="bestScore">0</b></div><div><small>НА ГРЕБНЕ</small><b data-pg="bestCrest">—</b></div><div><small>СЕРИЯ</small><b data-pg="bestCombo">0</b></div></section>
        <section class="pulse-settings">
          <label><span>Калибровка <output data-pg="offset">${calibration} мс</output></span><input data-pg="calibration" aria-label="Калибровка тайминга" type="range" min="-200" max="200" step="5" value="${calibration}"></label>
          <button class="pulse-calibrate-button" data-pg-action="calibrate"><span>Пройти калибровку</span><kbd>C</kbd></button>
          <button class="pulse-sfx" data-pg-action="sfx" aria-pressed="${sfxEnabled}"><span>Звук попаданий</span><i></i></button>
          <button class="pulse-sfx" data-pg-action="check" aria-pressed="${checkEnabled}"><span>Проверка честности</span><i></i></button>
          <small data-pg="rule">Проверка показывает сырые кривые и каждую искру на реальном подъёме.</small>
        </section>
        <div class="pulse-diagnostics" data-pg="diagnostics">Звук · готово</div>
      </aside>
    </div>
    <footer class="pulse-controls wave-controls"><button class="wave-strike" data-pg-action="strike" title="Удар (Пробел или клик)"><kbd>SPACE</kbd><span>УДАР</span></button><button class="wave-move" data-pg-action="move-up" title="Капля выше (↑)"><kbd>↑</kbd><span>ВЫШЕ</span></button><button class="wave-move" data-pg-action="move-down" title="Капля ниже (↓)"><kbd>↓</kbd><span>НИЖЕ</span></button><button class="pulse-pause" data-pg-action="pause" title="Пауза (P)">${iconHtml('pause')}<span class="pulse-pause-label">Пауза</span></button></footer>
  </section>`;

  const root = view.querySelector('.pulse-shell');
  const stage = root.querySelector('.pulse-stage');
  const canvas = root.querySelector('canvas');
  const context = canvas.getContext('2d', { alpha: true });
  const overlay = $(root, 'overlay');
  const verdictEl = $(root, 'verdict');
  const difficultyButtons = [...root.querySelectorAll('[data-difficulty]')];
  const elementCache = new Map();

  function element(key) {
    let el = elementCache.get(key);
    if (!el || !el.isConnected) {
      el = $(root, key);
      if (el) elementCache.set(key, el);
    }
    return el;
  }
  function text(key, value) {
    const el = element(key);
    if (el && el.textContent !== String(value)) el.textContent = value;
  }

  /* ---------- Диалоги ---------- */
  const ghost = document.createElement('div');
  ghost.className = 'pulse-overlay-ghost';
  ghost.setAttribute('aria-hidden', 'true');
  let ghostTimer = 0;
  let dimTimer = 0;
  const stripState = (node) => {
    if (node.nodeType !== 1) return;
    for (const attr of [...node.attributes]) if (attr.name.startsWith('data-pg')) node.removeAttribute(attr.name);
    for (const child of node.children) stripState(child);
  };
  const beginSwap = () => {
    const live = [...overlay.childNodes].filter((node) => node !== ghost);
    if (!live.length) return false;
    clearTimeout(ghostTimer);
    if (reduced()) { live.forEach((node) => node.remove()); return true; }
    ghost.replaceChildren(...live);
    live.forEach(stripState);
    ghost.classList.remove('is-out');
    void ghost.offsetWidth;
    ghost.classList.add('is-out');
    ghostTimer = setTimeout(() => {
      ghost.replaceChildren();
      ghost.classList.remove('is-out');
      if (![...overlay.childNodes].some((node) => node !== ghost)) { ghost.remove(); overlay.classList.remove('is-in'); }
    }, 240);
    return true;
  };
  const swapOverlay = (html, nextState, render) => {
    const had = beginSwap();
    const wasOut = overlay.classList.contains('is-out');
    if (render) render(); else overlay.innerHTML = html;
    overlay.insertBefore(ghost, overlay.firstChild);
    overlay.dataset.pgState = nextState;
    if (!had || wasOut) {
      overlay.classList.remove('is-out');
      overlay.classList.add('is-in');
      clearTimeout(dimTimer);
      dimTimer = setTimeout(() => overlay.classList.remove('is-in'), 320);
    } else overlay.classList.remove('is-out');
    if (!html && !render) overlay.classList.add('is-out');
  };

  /* ---------- Время ---------- */
  function outputLatency() {
    const value = Number(AudioFX.ctx && AudioFX.ctx.outputLatency);
    return Number.isFinite(value) && value > 0 ? Math.min(0.5, value) : 0;
  }
  function rawTime() { return Math.max(0, (Player.audio.currentTime || 0) - outputLatency()); }
  function clock() { return rawTime() + calibration / 1000; }

  /* ---------- Анализ ---------- */
  function durationMatches(a, b) {
    if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) return true;
    return Math.abs(a - b) <= Math.max(1.5, b * 0.01);
  }
  function runAnalysis(decoded, src, progress) {
    const fallback = () => Promise.resolve(bandCurves(decoded, (value, label) => progress(0.5 + value * 0.5, label)));
    if (typeof Worker !== 'function') return fallback();
    return new Promise((resolve) => {
      let worker = null;
      try { worker = new Worker('./wave-analysis-worker.js', { type: 'module' }); } catch { resolve(fallback()); return; }
      analysisWorker = worker;
      const channels = [];
      const transfer = [];
      for (let index = 0; index < decoded.numberOfChannels; index++) {
        const copy = new Float32Array(decoded.getChannelData(index));
        channels.push(copy.buffer);
        transfer.push(copy.buffer);
      }
      const done = (value) => { if (analysisWorker === worker) analysisWorker = null; try { worker.terminate(); } catch {} resolve(value); };
      worker.onmessage = (event) => {
        const data = event.data || {};
        if (data.type === 'progress') progress(0.5 + data.value * 0.5, data.label);
        else if (data.type === 'result') done(data.analysis);
        else if (data.type === 'error') done(bandCurves(decoded, () => {}));
      };
      worker.onerror = () => done(bandCurves(decoded, () => {}));
      worker.postMessage({ channels, sampleRate: decoded.sampleRate, duration: decoded.duration, src }, transfer);
    });
  }
  async function loadAnalysis(source, audio, progress) {
    const key = String(source.id) + ':' + audio.src;
    const cached = memory.get(key);
    if (cached && durationMatches(cached.duration, audio.duration)) { progress(1, 'Звук уже разобран'); return cached; }
    const storeKey = STORE_PREFIX + source.id;
    const stored = unpackAnalysis(readJson(storeKey));
    if (stored && stored.src === audio.src && durationMatches(stored.duration, audio.duration)) {
      memory.set(key, stored);
      progress(1, 'Звук взят из памяти');
      return stored;
    }
    const bytes = await fetchAll(audio.src, (value, label) => progress(value * 0.4, label));
    const ctx = AudioFX.ctx || new AudioContext();
    progress(0.42, 'Декодируем звук');
    const decoded = await ctx.decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    if (!durationMatches(decoded.duration, audio.duration)) {
      throw new Refusal('Не удалось прочитать песню целиком: декодировано ' + Math.round(decoded.duration) + ' с из ' + Math.round(audio.duration) + ' с. Игра не будет придумывать то, чего не слышно.');
    }
    const result = await runAnalysis(decoded, audio.src, progress);
    result.src = audio.src;
    if (memory.size >= STORE_LIMIT) memory.delete(memory.keys().next().value);
    memory.set(key, result);
    if (writeJson(storeKey, packAnalysis(result))) {
      const keys = [];
      for (let index = 0; index < localStorage.length; index++) {
        const name = localStorage.key(index);
        if (!name || !name.startsWith(STORE_PREFIX)) continue;
        const at = (readJson(name) || {}).at || 0;
        keys.push([name, at]);
      }
      keys.sort((a, b) => a[1] - b[1]);
      for (const [name] of keys.slice(0, Math.max(0, keys.length - STORE_LIMIT))) { try { localStorage.removeItem(name); } catch {} }
    }
    return result;
  }

  function chooseThreshold() {
    if (customThreshold > 0) return customThreshold;
    if (!analysis || !highRaw) return THRESHOLD_LADDER[0];
    const minutes = Math.max(1e-6, analysis.duration / 60);
    const target = TARGET_DENSITY[difficulty] || TARGET_DENSITY.normal;
    let best = THRESHOLD_LADDER[0];
    let bestDistance = Infinity;
    for (const threshold of THRESHOLD_LADDER) {
      const density = findSparks(highRaw, { threshold, frameMs: analysis.frameMs }).length / minutes;
      const distance = Math.abs(density - target);
      if (distance < bestDistance) { bestDistance = distance; best = threshold; }
    }
    return best;
  }
  function activeThreshold() { return customThreshold > 0 ? customThreshold : (chosenThreshold || THRESHOLD_LADDER[0]); }
  function rebuildSparks() {
    if (!analysis) { sparks = []; sparkCursor = 0; chosenThreshold = 0; return; }
    chosenThreshold = chooseThreshold();
    const found = findSparks(highRaw, { threshold: activeThreshold(), frameMs: analysis.frameMs });
    sparks = found.map((spark, index) => ({ id: index + 1, time: spark.time, rise: spark.rise, frame: spark.frame, state: 'pending', offset: 0 }));
    sparkCursor = 0;
  }
  /* Подписи сложности показывают фактические числа этой песни, а не обещания. */
  function refreshDifficultyLabels() {
    if (!analysis || !highRaw) return;
    const minutes = Math.max(1e-6, analysis.duration / 60);
    for (const button of difficultyButtons) {
      const id = button.dataset.difficulty;
      const target = TARGET_DENSITY[id] || TARGET_DENSITY.normal;
      let best = THRESHOLD_LADDER[0];
      let bestDistance = Infinity;
      let bestCount = 0;
      for (const threshold of THRESHOLD_LADDER) {
        const count = findSparks(highRaw, { threshold, frameMs: analysis.frameMs }).length;
        const distance = Math.abs(count / minutes - target);
        if (distance < bestDistance) { bestDistance = distance; best = threshold; bestCount = count; }
      }
      const small = button.querySelector('small');
      if (small) small.textContent = Math.round(bestCount / minutes) + ' искр в минуту · гребень ±' + DIFFICULTIES[id].crest + ' px · порог ' + best + ' дБ';
    }
  }

  function applyAnalysis(value) {
    analysis = value;
    waveRaw = value.flux;
    highRaw = value.high;
    waveSmooth = smoothCurve(value.flux, WAVE_SMOOTH_RADIUS);
    waveRange = curveRange(waveSmooth, 0.05, 0.96);
    rebuildSparks();
    refreshDifficultyLabels();
  }

  async function prepare() {
    if (!Player.current) throw new Refusal('Сначала включите песню');
    const source = Player.current;
    const audio = Player.audio;
    const key = String(source.id) + ':' + audio.src;
    /* Готовый разбор годится, только если это тот же поток и та же длина звука. */
    if (analysis && analysis.key === key && durationMatches(analysis.duration, audio.duration)) return analysis;
    if (analysis && analysis.key === key) { analysis = null; waveRaw = waveSmooth = highRaw = null; sparks = []; sparkCursor = 0; }
    if (analysisPromise && analysisPromise.key === key) return analysisPromise.promise;
    const promise = loadAnalysis(source, audio, (value, label) => {
      if (destroyed) return;
      text('prepareText', label);
      const bar = $(root, 'prepareBar');
      if (bar) bar.style.width = Math.round(value * 100) + '%';
    }).then((value) => {
      if (destroyed || Player.current !== source || String(Player.current.id) + ':' + Player.audio.src !== key) return value;
      value.key = key;
      applyAnalysis(value);
      return value;
    }).finally(() => { if (analysisPromise && analysisPromise.key === key) analysisPromise = null; });
    analysisPromise = { key, promise };
    return promise;
  }

  /* ---------- Геометрия и кривые ---------- */
  function resize(force) {
    const rect = stage.getBoundingClientRect();
    const nextWidth = Math.max(1, Math.round(rect.width));
    const nextHeight = Math.max(1, Math.round(rect.height));
    const nextDpr = Math.min(2, window.devicePixelRatio || 1);
    if (!force && nextWidth === width && nextHeight === height && nextDpr === dpr) return;
    width = nextWidth;
    height = nextHeight;
    dpr = nextDpr;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    nowX = Math.round(width * 0.28);
    pxPerSec = Math.max(40, (width - nowX - 18) / LOOKAHEAD);
    waveBase = Math.round(height * WAVE_BASE);
    waveHeight = Math.round(height * WAVE_HEIGHT);
    sparkRowY = Math.round(height * SPARK_ROW);
    if (!targetY) { targetY = waveBase; dropletY = waveBase; }
    if (verdictEl) { verdictEl.style.left = (nowX + 26) + 'px'; verdictEl.style.top = (sparkRowY + 22) + 'px'; }
  }
  function sampleCurve(curve, time) {
    if (!curve || !curve.length) return waveRange.min;
    const position = (time * 1000) / analysis.frameMs;
    if (position <= 0) return curve[0];
    const last = curve.length - 1;
    if (position >= last) return curve[last];
    const index = Math.floor(position);
    const fraction = position - index;
    return curve[index] + (curve[index + 1] - curve[index]) * fraction;
  }
  function norm(value) { return clamp((value - waveRange.min) / (waveRange.max - waveRange.min), 0, 1); }
  function surfaceY(time) { return waveBase - norm(sampleCurve(waveSmooth, time)) * waveHeight; }
  function timeAtX(x, now) { return now + (x - nowX) / pxPerSec; }

  /* ---------- Статистика ---------- */
  function crestShare() { return playTime > 0 ? Math.round((crestTime / playTime) * 1000) / 10 : 0; }
  function multiplier() { return Math.min(4, 1 + Math.floor(crestStreak / 5)); }
  function sparksTotal() { return hits + misses; }
  function resetStats() {
    score = combo = maxCombo = hits = perfect = good = misses = silence = 0;
    crestTime = playTime = crestStreak = offTime = offsetSum = offsetCount = 0;
    lastJudge = null;
    lastOffset = 0;
    effects.length = 0;
    keyUp = keyDown = false;
    if (analysis) {
      const now = rawTime();
      for (const spark of sparks) spark.state = spark.time < now - WINDOWS.silence ? 'skipped' : 'pending';
      sparkCursor = 0;
    }
    delete root.dataset.result;
    updateHud(true);
  }

  /* ---------- Игра ---------- */
  function verdictWord() {
    const share = crestShare();
    const ratio = sparksTotal() ? hits / sparksTotal() : 0;
    if (share >= 80 && ratio >= 0.85) return 'Сыграно чисто';
    if (share >= 60 && ratio >= 0.6) return 'Почти в такт';
    return 'Мимо грува';
  }
  function ruleText() {
    return 'Искры: подъём верхней полосы не меньше ' + activeThreshold() + ' дБ за 0,1 с · волна: сила атак';
  }
  function showVerdict(word, kind) {
    if (!verdictEl) return;
    verdictEl.textContent = word;
    verdictEl.dataset.tone = kind;
    clearTimeout(verdictTimer);
    verdictTimer = setTimeout(() => { if (verdictEl) verdictEl.textContent = ''; }, 700);
    if (reduced()) return;
    verdictEl.getAnimations().forEach((animation) => animation.cancel());
    verdictEl.animate([
      { opacity: 0.3, transform: 'translateY(6px) scale(0.94)' },
      { opacity: 1, transform: 'translateY(0) scale(1.05)', offset: 0.6 },
      { opacity: 1, transform: 'translateY(0) scale(1)' },
    ], { duration: 180, easing: 'ease-out' });
  }
  function tone(kind) {
    if (!sfxEnabled || reduced()) return;
    const ctx = AudioFX.ctx;
    if (!ctx) return;
    try {
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      const at = ctx.currentTime;
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(kind === 'perfect' ? 1180 : kind === 'good' ? 940 : 320, at);
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(kind === 'silence' ? 0.02 : 0.035, at + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.09);
      oscillator.connect(gain).connect(ctx.destination);
      oscillator.start(at);
      oscillator.stop(at + 0.1);
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
    } catch { /* звук попаданий не обязателен */ }
  }

  function strike(forcedTime = null) {
    if (state !== 'play' || destroyed) return false;
    const time = forcedTime == null ? clock() : forcedTime;
    let target = null;
    let distance = Infinity;
    for (let index = sparkCursor; index < sparks.length; index++) {
      const spark = sparks[index];
      if (spark.state !== 'pending') continue;
      const delta = Math.abs(time - spark.time);
      if (delta <= WINDOWS.silence && delta < distance) { target = spark; distance = delta; }
      if (spark.time > time + WINDOWS.silence) break;
    }
    if (!target) {
      silence++;
      combo = 0;
      lastJudge = 'silence';
      lastOffset = 0;
      effects.push({ at: performance.now(), kind: 'silence', y: dropletY, life: 320 });
      showVerdict('тишина', 'silence');
      tone('silence');
      updateHud(true);
      return false;
    }
    const offset = time - target.time;
    if (distance <= WINDOWS.good) {
      const kind = distance <= WINDOWS.perfect ? 'perfect' : 'good';
      target.state = 'hit';
      target.offset = offset;
      hits++;
      if (kind === 'perfect') perfect++; else good++;
      combo++;
      maxCombo = Math.max(maxCombo, combo);
      score += (kind === 'perfect' ? 500 : 300) * multiplier();
      offsetSum += offset;
      offsetCount++;
      lastJudge = kind;
      lastOffset = offset;
      effects.push({ at: performance.now(), kind, y: dropletY, life: kind === 'perfect' ? 460 : 380 });
      showVerdict(kind === 'perfect' ? 'в точку' : 'попал', kind);
      tone(kind);
      updateHud(true);
      return true;
    }
    target.state = 'miss';
    misses++;
    combo = 0;
    lastJudge = 'miss';
    lastOffset = offset;
    effects.push({ at: performance.now(), kind: 'miss', y: dropletY, life: 300 });
    showVerdict('мимо', 'miss');
    tone('miss');
    updateHud(true);
    return false;
  }

  function advanceCursor() {
    while (sparkCursor < sparks.length && sparks[sparkCursor].state !== 'pending') sparkCursor++;
  }

  function update(dt) {
    const now = clock();
    if (keyUp) targetY -= KEY_SPEED * dt;
    if (keyDown) targetY += KEY_SPEED * dt;
    targetY = clamp(targetY, 12, height - 12);
    dropletY += (targetY - dropletY) * (1 - Math.exp(-dt / 0.07));
    if (!Number.isFinite(dropletY)) dropletY = targetY;

    const surface = surfaceY(now);
    const onCrest = Math.abs(dropletY - surface) <= DIFFICULTIES[difficulty].crest;
    playTime += dt;
    if (onCrest) {
      crestTime += dt;
      crestStreak += dt;
      offTime = 0;
      score += 100 * multiplier() * dt;
    } else {
      offTime += dt;
      if (offTime > CREST_GRACE) crestStreak = 0;
    }
    advanceCursor();
    while (sparkCursor < sparks.length && sparks[sparkCursor].state === 'pending' && now > sparks[sparkCursor].time + WINDOWS.good) {
      sparks[sparkCursor].state = 'miss';
      misses++;
      combo = 0;
      lastJudge = 'miss';
      advanceCursor();
    }
    if (Player.audio.ended) finish(true);
  }

  /* ---------- Отрисовка ---------- */
  function readAccent(now) {
    if (now - accentAt < 2000) return;
    accentAt = now;
    const value = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
    if (value) accent = value;
  }
  function withAlpha(color, alpha) {
    if (color.startsWith('#')) {
      const hex = color.length === 4
        ? '#' + color[1] + color[1] + color[2] + color[2] + color[3] + color[3]
        : color;
      const value = parseInt(hex.slice(1), 16);
      return 'rgba(' + ((value >> 16) & 255) + ',' + ((value >> 8) & 255) + ',' + (value & 255) + ',' + alpha + ')';
    }
    return color;
  }

  function draw(now) {
    const started = performance.now();
    readAccent(now);
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, width, height);

    const time = state === 'play' || state === 'pause' ? clock() : rawTime();
    const hasCurve = Boolean(analysis && waveSmooth);
    const crest = DIFFICULTIES[difficulty].crest;

    // направляющая искр
    context.strokeStyle = 'rgba(255,255,255,.07)';
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(0, sparkRowY + 0.5);
    context.lineTo(width, sparkRowY + 0.5);
    context.stroke();

    // линия «сейчас»
    context.strokeStyle = 'rgba(255,255,255,.2)';
    context.beginPath();
    context.moveTo(nowX + 0.5, 12);
    context.lineTo(nowX + 0.5, height - 12);
    context.stroke();

    if (hasCurve) {
      const surfaceAt = (x) => surfaceY(timeAtX(x, time));

      // полоса гребня: в ней нужно держать каплю
      context.beginPath();
      for (let x = 0; x <= width; x += 4) {
        const y = surfaceAt(x) - crest;
        if (x === 0) context.moveTo(x, y); else context.lineTo(x, y);
      }
      for (let x = width; x >= 0; x -= 4) context.lineTo(x, surfaceAt(x) + crest);
      context.closePath();
      context.fillStyle = withAlpha(accent, 0.12);
      context.fill();

      // тело волны
      context.beginPath();
      context.moveTo(0, height);
      for (let x = 0; x <= width; x += 4) context.lineTo(x, surfaceAt(x));
      context.lineTo(width, height);
      context.closePath();
      const body = context.createLinearGradient(0, waveBase - waveHeight, 0, height);
      body.addColorStop(0, withAlpha(accent, 0.26));
      body.addColorStop(0.55, withAlpha(accent, 0.08));
      body.addColorStop(1, 'rgba(6,12,24,0)');
      context.fillStyle = body;
      context.fill();

      // гребень: мягкий ореол и чёткая кромка
      context.beginPath();
      for (let x = 0; x <= width; x += 4) {
        const y = surfaceAt(x);
        if (x === 0) context.moveTo(x, y); else context.lineTo(x, y);
      }
      context.strokeStyle = withAlpha(accent, 0.28);
      context.lineWidth = 9;
      context.stroke();
      context.strokeStyle = 'rgba(255,255,255,.95)';
      context.lineWidth = 2;
      context.stroke();

      if (checkEnabled) {
        const stripTop = Math.round(height * CHECK_TOP);
        const stripHeight = Math.round(height * CHECK_HEIGHT);
        context.beginPath();
        for (let x = 0; x <= width; x += 3) {
          const y = waveBase - norm(sampleCurve(waveRaw, timeAtX(x, time))) * waveHeight;
          if (x === 0) context.moveTo(x, y); else context.lineTo(x, y);
        }
        context.strokeStyle = 'rgba(255,214,102,.8)';
        context.lineWidth = 1;
        context.stroke();
        context.beginPath();
        for (let x = 0; x <= width; x += 3) {
          const db = sampleCurve(highRaw, timeAtX(x, time));
          const y = stripTop + stripHeight - clamp((db + 40) / 40, 0, 1) * stripHeight;
          if (x === 0) context.moveTo(x, y); else context.lineTo(x, y);
        }
        context.strokeStyle = 'rgba(160,220,255,.75)';
        context.lineWidth = 1;
        context.stroke();
      }
    }

    // искры
    if (hasCurve) {
      const stripTop = Math.round(height * CHECK_TOP);
      const stripHeight = Math.round(height * CHECK_HEIGHT);
      for (let index = sparkCursor; index < sparks.length; index++) {
        const spark = sparks[index];
        const x = nowX + (spark.time - time) * pxPerSec;
        if (x > width + 24) break;
        if (x < -24 || spark.state === 'skipped') continue;
        const pending = spark.state === 'pending';
        const near = Math.abs(spark.time - time) <= WINDOWS.good;
        const size = pending ? (near ? 16 : 12) : 7;
        context.save();
        context.translate(x, sparkRowY);
        context.rotate(Math.PI / 4);
        if (pending) {
          context.fillStyle = withAlpha(accent, near ? 0.3 : 0.14);
          context.fillRect(-size * 0.9, -size * 0.9, size * 1.8, size * 1.8);
          context.fillStyle = near ? '#ffffff' : withAlpha(accent, 0.85);
        } else {
          context.fillStyle = spark.state === 'hit' ? 'rgba(255,255,255,.9)' : 'rgba(255,120,140,.5)';
        }
        context.fillRect(-size / 2, -size / 2, size, size);
        context.restore();
        if (pending) {
          context.strokeStyle = withAlpha(accent, near ? 0.5 : 0.16);
          context.lineWidth = 1;
          context.beginPath();
          context.moveTo(x, sparkRowY + 14);
          context.lineTo(x, surfaceY(spark.time));
          context.stroke();
        }
        if (checkEnabled) {
          context.strokeStyle = 'rgba(255,255,255,.85)';
          context.lineWidth = 1;
          context.beginPath();
          context.moveTo(x, stripTop);
          context.lineTo(x, stripTop + stripHeight);
          context.stroke();
        }
      }
      // зона удара
      context.beginPath();
      context.arc(nowX, sparkRowY, 17, 0, Math.PI * 2);
      context.strokeStyle = 'rgba(255,255,255,.35)';
      context.lineWidth = 1.5;
      context.stroke();
    }

    // капля
    const surfaceNow = hasCurve ? surfaceY(time) : waveBase;
    const onCrest = hasCurve && Math.abs(dropletY - surfaceNow) <= crest;
    const drop = context.createRadialGradient(nowX - 5, dropletY - 6, 2, nowX, dropletY, 17);
    drop.addColorStop(0, 'rgba(255,255,255,.98)');
    drop.addColorStop(1, onCrest ? withAlpha(accent, 0.9) : 'rgba(190,205,230,.55)');
    context.beginPath();
    context.arc(nowX, dropletY, 16, 0, Math.PI * 2);
    context.fillStyle = drop;
    context.fill();
    context.strokeStyle = onCrest ? '#ffffff' : 'rgba(255,255,255,.4)';
    context.lineWidth = onCrest ? 2.5 : 1.5;
    context.stroke();

    // отклик на удар
    for (let index = effects.length - 1; index >= 0; index--) {
      const effect = effects[index];
      const age = performance.now() - effect.at;
      if (age >= effect.life) { effects.splice(index, 1); continue; }
      const value = age / effect.life;
      const radius = 16 + value * 46;
      context.beginPath();
      context.arc(nowX, effect.y, radius, 0, Math.PI * 2);
      context.strokeStyle = effect.kind === 'silence' ? 'rgba(255,255,255,.28)' : effect.kind === 'miss' ? 'rgba(255,120,140,.6)' : withAlpha(accent, 0.85 * (1 - value));
      context.lineWidth = 2;
      context.stroke();
    }

    const spent = performance.now() - started;
    drawTotal += spent;
    drawCount++;
    if (spent > drawMax) drawMax = spent;
  }

  function updateHud(force) {
    const now = performance.now();
    if (!force && now - hudAt < 110) return;
    hudAt = now;
    text('crest', playTime > 0 ? crestShare().toLocaleString('ru-RU') + '%' : '—');
    text('sparks', hits + ' / ' + sparksTotal());
    text('combo', combo);
    text('silence', silence);
    text('bestScore', Math.max(progress.bestScore, Math.round(score)).toLocaleString('ru-RU'));
    text('bestCrest', progress.bestCrest ? progress.bestCrest.toLocaleString('ru-RU') + '%' : '—');
    text('bestCombo', Math.max(maxCombo, progress.bestCombo));
    root.dataset.difficulty = difficulty;
    difficultyButtons.forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.difficulty === difficulty));
      button.disabled = !['title', 'result'].includes(state);
    });
    text('rule', 'Искры: подъём верхней полосы не меньше ' + activeThreshold() + ' дБ за 0,1 с · порог подобран под плотность песни. Проверка показывает сырые кривые и каждую искру на реальном подъёме.');
    if (state === 'play') {
      text('diagnostics', fps + ' FPS · кадр ' + (drawCount ? (drawTotal / drawCount).toFixed(2) : '—') + ' мс · аудиочасы');
    }
  }

  function loop(now) {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.1, Math.max(0, (now - lastFrame) / 1000));
    lastFrame = now;
    fpsFrames++;
    if (now - fpsAt >= 500) { fps = Math.round((fpsFrames * 1000) / (now - fpsAt)); fpsFrames = 0; fpsAt = now; }
    if (state === 'countdown') {
      const left = countdownEnd - now;
      const value = Math.max(1, Math.ceil(left / 1000));
      if (value !== countdownValue) { countdownValue = value; text('count', value); }
      if (left <= 0) {
        setState('play');
        Player.play();
        AudioFX.ctx && AudioFX.ctx.resume && AudioFX.ctx.resume().catch(() => {});
      }
    } else if (state === 'play') update(dt);
    draw(now);
    updateHud(false);
  }
  function startLoop() {
    if (raf || destroyed) return;
    lastFrame = performance.now();
    raf = requestAnimationFrame(loop);
  }
  function stopLoop() {
    if (!raf) return;
    cancelAnimationFrame(raf);
    raf = 0;
  }

  /* ---------- Состояния ---------- */
  function setState(next) {
    if (state === 'calibrate' && next !== 'calibrate') calibrator.close();
    state = next;
    root.dataset.state = next;
    const pause = root.querySelector('.pulse-pause');
    if (pause) {
      pause.disabled = !['play', 'countdown', 'pause'].includes(next);
      const paused = next === 'pause';
      const label = pause.querySelector('.pulse-pause-label');
      if (label) label.textContent = paused ? 'Далее' : 'Пауза';
      pause.title = paused ? 'Далее (P)' : 'Пауза (P)';
    }
    for (const button of root.querySelectorAll('.wave-strike, .wave-move')) button.disabled = next !== 'play';
    if (next === 'title') {
      const hint = refusal || 'Волна показывает, насколько резко меняется звук песни. Держите каплю на гребне и бейте по вспышкам: они вспыхивают, когда в верхней полосе звук резко вырос.';
      swapOverlay('<div class="pulse-dialog"><span class="pulse-kicker">СТЕКЛЯННАЯ ВОЛНА</span><h2>Ведите каплю по звуку</h2><p>' + escapeHtml(hint) + '</p><button class="pulse-primary" data-pg-action="start">Начать</button><small>Мышь или палец — капля и удар · стрелки и пробел — с клавиатуры · P — пауза · C — калибровка</small></div>', next);
    } else if (next === 'prepare') {
      swapOverlay('<div class="pulse-dialog compact"><span class="pulse-kicker">ЧИТАЕМ ПЕСНЮ</span><h2>Считаем полосы</h2><p data-pg="prepareText">Читаем аудиопоток</p><div class="sync-prepare-meter"><i data-pg="prepareBar"></i></div><small>Ничего не придумываем: волна и искры появятся только из звука.</small></div>', next);
    } else if (next === 'countdown') {
      countdownValue = 0;
      swapOverlay('<div class="pulse-countdown"><small>ПРИГОТОВЬТЕСЬ</small><b data-pg="count">3</b><span>Держите каплю на гребне · бейте по вспышкам</span></div>', next);
    } else if (next === 'play') {
      swapOverlay('', next);
    } else if (next === 'calibrate') {
      swapOverlay('', next, () => calibrator.render());
    } else if (next === 'pause') {
      swapOverlay('<div class="pulse-dialog compact"><span class="pulse-kicker">ПАУЗА</span><h2>Остановлено</h2><p>Музыка и волна стоят в одной точке.</p><button class="pulse-primary" data-pg-action="resume">Продолжить</button><button class="pulse-secondary" data-pg-action="calibrate">Калибровать задержку · C</button><button class="pulse-secondary" data-pg-action="restart">Начать заново</button><button class="pulse-secondary" data-pg-action="title">К началу</button></div>', next);
    } else if (next === 'refused') {
      swapOverlay('<div class="pulse-dialog"><span class="pulse-kicker">ИГРАТЬ НЕ БУДЕМ</span><h2>Звук не прочитан</h2><p>' + escapeHtml(refusal) + '</p><button class="pulse-primary" data-pg-action="title">Понятно</button><small>Игра не показывает то, чего не может прочитать из песни.</small></div>', next);
    } else if (next === 'result') {
      const total = sparksTotal();
      const average = offsetCount ? Math.round((offsetSum / offsetCount) * 1000) : 0;
      const share = total ? Math.round((hits / total) * 100) : 0;
      swapOverlay('<div class="pulse-dialog result"><span class="pulse-kicker">ПЕСНЯ ПРОЙДЕНА · ' + DIFFICULTIES[difficulty].label.toUpperCase() + '</span><h2>' + verdictWord() + '</h2><div class="pulse-result-score">' + crestShare().toLocaleString('ru-RU') + '%<small>ВРЕМЕНИ НА ГРЕБНЕ</small></div><div class="sync-result-stats"><div><small>ИСКР ВЗЯТО</small><b>' + hits + ' из ' + total + ' · ' + share + '%</b></div><div><small>В ТОЧКУ</small><b>' + perfect + '</b></div><div><small>ПОПАЛ</small><b>' + good + '</b></div><div><small>МИМО</small><b>' + misses + '</b></div><div><small>В ТИШИНУ</small><b>' + silence + '</b></div><div><small>ЛУЧШАЯ СЕРИЯ</small><b>' + maxCombo + '</b></div><div><small>СРЕДНЕЕ ОТКЛОНЕНИЕ</small><b>' + (average > 0 ? '+' : '') + average + ' мс</b></div><div><small>ОЧКИ</small><b>' + Math.round(score).toLocaleString('ru-RU') + '</b></div></div><small>' + escapeHtml(ruleText()) + ' · волна: уровень нижней полосы</small><button class="pulse-primary" data-pg-action="restart">Сыграть ещё раз</button><button class="pulse-secondary" data-pg-action="title">К началу</button></div>', next);
    }
    for (const button of overlay.querySelectorAll('[data-pg-action]')) {
      button.addEventListener('click', (event) => { event.stopPropagation(); onClick(event); });
    }
    updateHud(true);
    if (next === 'pause' || next === 'result') { stopLoop(); draw(performance.now()); } else startLoop();
  }

  function updateTrack() {
    const current = Player.current;
    const title = (current && current.title) || 'Песня не выбрана';
    const artist = current ? artistsText(current.artists) : 'Включите музыку перед игрой';
    text('track', title); text('sideTrack', title);
    text('artist', artist); text('sideArtist', artist);
    const src = current ? coverUrl(current, 300) : '';
    for (const key of ['cover', 'sideCover']) {
      const image = element(key);
      if (image && image.getAttribute('src') !== src) { if (src) image.src = src; else image.removeAttribute('src'); }
    }
  }

  let calibrationReturnState = 'title';
  const calibrator = new PulseCalibration(overlay, {
    context: () => AudioFX.ctx,
    current: () => calibration,
    apply(value) {
      calibration = clamp(Number(value) || 0, -200, 200);
      const slider = $(root, 'calibration');
      if (slider) slider.value = String(calibration);
      text('offset', calibration + ' мс');
      try { localStorage.setItem('zg.pulse.offset', String(calibration)); } catch {}
    },
    close: () => closeCalibration(),
  });
  function openCalibration() {
    if (destroyed || state === 'calibrate') return false;
    if (['play', 'countdown'].includes(state)) { pause(); calibrationReturnState = 'pause'; }
    else if (state === 'prepare') { session++; calibrationReturnState = 'title'; }
    else calibrationReturnState = state === 'refused' ? 'title' : state;
    Player.pause();
    calibrator.open();
    setState('calibrate');
    return true;
  }
  function closeCalibration() {
    if (state !== 'calibrate') return;
    calibrator.close();
    setState(calibrationReturnState);
  }

  async function begin() {
    if (destroyed || ['prepare', 'countdown'].includes(state)) return false;
    if (!Player.current) { showToast('Сначала включите песню', { iconName: 'note' }); return false; }
    activeTrackId = String(Player.current.id);
    const token = ++session;
    refusal = '';
    resetStats();
    setState('prepare');
    try {
      const expectedId = String(Player.current.id);
      const streamReady = () => Boolean(Player.audio.src) && Player.audio.dataset.trackId === expectedId;
      if (!streamReady()) {
        if (!Player.audio.src) Player.playAt(Player.index);
        for (let index = 0; index < 150 && !streamReady(); index++) await wait(100);
      }
      if (destroyed || token !== session) return false;
      if (!streamReady()) throw new Refusal('Поток песни не загрузился. Проверьте соединение и повторите.');
      await prepare();
      if (destroyed || token !== session) return false;
      if (!sparks.length) {
        throw new Refusal('В этой песне не нашлось ни одного резкого подъёма верхней полосы даже при пороге ' + THRESHOLD_LADDER[0] + ' дБ. Игра не будет придумывать вспышки.');
      }
      resetStats();
      Player.seek(0);
      Player.pause();
      countdownEnd = performance.now() + 3000;
      setState('countdown');
      AudioFX.ctx && AudioFX.ctx.resume && AudioFX.ctx.resume().catch(() => {});
      return true;
    } catch (error) {
      if (destroyed || token !== session) return false;
      if (error instanceof Refusal) { refusal = error.message; setState('refused'); return false; }
      refusal = (error && error.message) || 'Не удалось прочитать звук';
      setState('title');
      showToast(refusal, { error: true });
      return false;
    }
  }

  let pausedFrom = 'play';
  let countdownRemaining = 0;
  function pause(pauseAudio = true) {
    if (!['play', 'countdown'].includes(state)) return false;
    pausedFrom = state;
    countdownRemaining = state === 'countdown' ? Math.max(0, countdownEnd - performance.now()) : 0;
    keyUp = keyDown = false;
    setState('pause');
    if (pauseAudio) Player.pause();
    return true;
  }
  function resume() {
    if (state !== 'pause' || destroyed) return false;
    if (pausedFrom === 'countdown') {
      countdownEnd = performance.now() + countdownRemaining;
      setState('countdown');
      Player.pause();
    } else {
      setState('play');
      Player.play();
    }
    lastFrame = performance.now();
    AudioFX.ctx && AudioFX.ctx.resume && AudioFX.ctx.resume().catch(() => {});
    startLoop();
    return true;
  }
  function restart() {
    if (destroyed) return false;
    Player.pause();
    return begin();
  }
  function showTitle() {
    if (destroyed) return;
    session++;
    Player.pause();
    refusal = '';
    resetStats();
    setState('title');
  }
  function finish(completed = true) {
    if (destroyed || state === 'result') return false;
    keyUp = keyDown = false;
    root.dataset.result = completed ? 'complete' : 'interrupted';
    if (completed) {
      const id = String((Player.current && Player.current.id) || 'unknown');
      if (!progress.clears.includes(id)) progress.clears.push(id);
      progress.bestCrest = Math.max(progress.bestCrest, crestShare());
    }
    progress.bestScore = Math.max(progress.bestScore, Math.round(score));
    progress.bestCombo = Math.max(progress.bestCombo, maxCombo);
    writeJson(PROGRESS_KEY, progress);
    setState('result');
    Player.pause();
    return true;
  }

  /* ---------- Ввод ---------- */
  function eventClock(event) {
    const current = clock();
    const stamp = Number(event && event.timeStamp);
    const queued = (performance.now() - stamp) / 1000;
    return Number.isFinite(queued) && queued > 0 && queued < 0.25 ? current - queued : current;
  }
  function pointerY(event) {
    const rect = canvas.getBoundingClientRect();
    return clamp(event.clientY - rect.top, 12, height - 12);
  }
  function onPointerMove(event) {
    if (state !== 'play') return;
    targetY = pointerY(event);
  }
  function onPointerDown(event) {
    if (state !== 'play') return;
    event.preventDefault();
    targetY = pointerY(event);
    strike(eventClock(event));
  }
  function onClick(event) {
    const difficultyButton = event.target.closest('button[data-difficulty]');
    if (difficultyButton && root.contains(difficultyButton)) { chooseDifficulty(difficultyButton.dataset.difficulty); return; }
    const button = event.target.closest('[data-pg-action]');
    if (!button || !root.contains(button)) return;
    const action = button.dataset.pgAction;
    if (action === 'start') begin();
    else if (action === 'restart') restart();
    else if (action === 'resume') resume();
    else if (action === 'pause') { if (state === 'pause') resume(); else pause(); }
    else if (action === 'title') showTitle();
    else if (action === 'music') App.navigate('wave');
    else if (action === 'strike') strike();
    else if (action === 'move-up') { keyUp = true; }
    else if (action === 'move-down') { keyDown = true; }
    else if (action === 'calibrate') openCalibration();
    else if (action.startsWith('calibration-') && action !== 'calibration-tap') calibrator.handle(action);
    else if (action === 'sfx') toggleSfx(button);
    else if (action === 'check') toggleCheck(button);
  }
  function onCalibrationPointer(event) {
    if (state !== 'calibrate' || !event.target.closest('[data-pg-action="calibration-tap"]')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    calibrator.tap(event.timeStamp);
  }
  function onKeyDown(event) {
    if (event.target instanceof Element && event.target.closest('input, textarea, [contenteditable]')) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (state === 'calibrate') {
      event.preventDefault();
      event.stopImmediatePropagation();
      calibrator.keyDown(event);
      return;
    }
    const code = event.code;
    if (!['ArrowUp', 'ArrowDown', 'KeyW', 'KeyS', 'KeyC', 'KeyP', 'KeyV', 'Escape', 'Enter', 'Space'].includes(code)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.repeat) return;
    if (code === 'KeyC') { openCalibration(); return; }
    if (code === 'KeyV') { toggleCheck(root.querySelector('[data-pg-action="check"]')); return; }
    if (code === 'KeyP' || code === 'Escape') { if (state === 'pause') resume(); else pause(); return; }
    if (code === 'Enter') {
      if (state === 'title' || state === 'refused') { if (state === 'refused') showTitle(); else begin(); }
      else if (state === 'pause') resume();
      else if (state === 'result') restart();
      return;
    }
    if (code === 'Space') {
      if (state === 'play') strike(eventClock(event));
      else if (state === 'title') begin();
      else if (state === 'pause') resume();
      else if (state === 'result') restart();
      return;
    }
    if (code === 'ArrowUp' || code === 'KeyW') keyUp = true;
    else if (code === 'ArrowDown' || code === 'KeyS') keyDown = true;
  }
  function onKeyUp(event) {
    if (event.code === 'ArrowUp' || event.code === 'KeyW') keyUp = false;
    else if (event.code === 'ArrowDown' || event.code === 'KeyS') keyDown = false;
  }
  function toggleSfx(button) {
    sfxEnabled = !sfxEnabled;
    try { localStorage.setItem('zg.pulse.sfx', sfxEnabled ? '1' : '0'); } catch {}
    if (button) button.setAttribute('aria-pressed', String(sfxEnabled));
  }
  function toggleCheck(button) {
    checkEnabled = !checkEnabled;
    try { localStorage.setItem('zg.wave.check', checkEnabled ? '1' : '0'); } catch {}
    const target = button || root.querySelector('[data-pg-action="check"]');
    if (target) target.setAttribute('aria-pressed', String(checkEnabled));
    draw(performance.now());
  }
  function chooseDifficulty(id) {
    if (!DIFFICULTIES[id] || id === difficulty) return;
    if (!['title', 'result'].includes(state)) Player.pause();
    difficulty = id;
    try { localStorage.setItem('zg.wave.difficulty', id); } catch {}
    session++;
    rebuildSparks();
    resetStats();
    setState('title');
  }

  function onTrackEvent() {
    const id = String((Player.current && Player.current.id) || '');
    if (id === activeTrackId && ['prepare', 'countdown'].includes(state)) { updateTrack(); return; }
    activeTrackId = id;
    session++;
    analysis = null;
    waveRaw = waveSmooth = highRaw = null;
    sparks = [];
    sparkCursor = 0;
    resetStats();
    updateTrack();
    setState('title');
  }
  function onStateEvent() {
    if (Player.audio.ended && state === 'play') { finish(true); return; }
    if (!Player.playing && state === 'play') pause(false);
  }
  function onSeekEvent() {
    if (!['play', 'pause'].includes(state)) return;
    resetStats();
  }
  function onVisibility() {
    if (document.hidden) {
      if (['play', 'countdown'].includes(state)) pause(true);
      stopLoop();
    } else startLoop();
  }
  function onWindowResizing() {
    cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(() => { resize(false); draw(performance.now()); });
  }
  function onCalibrationInput(event) {
    calibration = clamp(Number(event.target.value) || 0, -200, 200);
    text('offset', calibration + ' мс');
  }
  function onCalibrationChange() {
    try { localStorage.setItem('zg.pulse.offset', String(calibration)); } catch {}
  }

  const resizeObserver = new ResizeObserver(() => onWindowResizing());
  resizeObserver.observe(stage);

  root.addEventListener('click', onClick);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerdown', onPointerDown);
  overlay.addEventListener('pointerdown', onCalibrationPointer);
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('keyup', onKeyUp, true);
  window.addEventListener('zg:window-resizing', onWindowResizing);
  document.addEventListener('visibilitychange', onVisibility);
  Player.events.addEventListener('track', onTrackEvent);
  Player.events.addEventListener('state', onStateEvent);
  Player.events.addEventListener('seek', onSeekEvent);
  const calibrationInput = $(root, 'calibration');
  calibrationInput.addEventListener('input', onCalibrationInput);
  calibrationInput.addEventListener('change', onCalibrationChange);

  updateTrack();
  resize(true);
  setState('title');
  if (Player.current && Player.audio.src) prepare().catch(() => {});

  const api = {
    get state() { return state; },
    setDifficulty: chooseDifficulty,
    start: begin,
    restart,
    pause,
    resume,
    finish,
    strike,
    setPointer(y) { targetY = clamp(Number(y) || 0, 12, height - 12); },
    setCheck(value) { if (Boolean(value) !== checkEnabled) toggleCheck(); },
    setThreshold(value) { customThreshold = Number(value) > 0 ? Number(value) : 0; rebuildSparks(); return sparks.length; },
    openCalibration,
    calibrationTap: (time) => calibrator.tap(Number(time)),
    finishCalibration: () => calibrator.finish(),
    progress: () => ({ ...progress, clears: [...progress.clears] }),
    sparks: () => sparks.map((spark) => ({ ...spark })),
    metrics: () => ({
      state,
      result: root.dataset.result || null,
      fps,
      score: Math.round(score),
      crestShare: crestShare(),
      crestTime,
      playTime,
      combo,
      maxCombo,
      multiplier: multiplier(),
      hits,
      perfect,
      good,
      misses,
      silence,
      sparksTotal: sparks.length,
      sparksPlayed: sparksTotal(),
      lastJudge,
      lastOffset,
      calibration,
      sfxEnabled,
      check: checkEnabled,
      difficulty,
      threshold: activeThreshold(),
      sparksPerMinute: analysis ? Math.round((sparks.length / Math.max(1e-6, analysis.duration / 60)) * 10) / 10 : 0,
      waveSource: 'flux',
      trackTime: rawTime(),
      playing: Player.playing,
      refusal,
      analysisReady: Boolean(analysis),
      analysisFrames: analysis ? analysis.frames : 0,
      analysisDuration: analysis ? analysis.duration : 0,
      drawAvg: drawCount ? drawTotal / drawCount : 0,
      drawMax,
      drawCount,
      dropletY,
      targetY,
      surfaceY: analysis ? surfaceY(clock()) : null,
      calibrationMode: calibrator.metrics(),
    }),
  };
  window.__waveTest = api;

  return {
    ...api,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      session++;
      stopLoop();
      cancelAnimationFrame(resizeRaf);
      resizeObserver.disconnect();
      calibrator.destroy();
      clearTimeout(ghostTimer);
      clearTimeout(dimTimer);
      clearTimeout(verdictTimer);
      if (analysisWorker) { try { analysisWorker.terminate(); } catch {} analysisWorker = null; }
      root.removeEventListener('click', onClick);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerdown', onPointerDown);
      overlay.removeEventListener('pointerdown', onCalibrationPointer);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('zg:window-resizing', onWindowResizing);
      document.removeEventListener('visibilitychange', onVisibility);
      Player.events.removeEventListener('track', onTrackEvent);
      Player.events.removeEventListener('state', onStateEvent);
      Player.events.removeEventListener('seek', onSeekEvent);
      calibrationInput.removeEventListener('input', onCalibrationInput);
      calibrationInput.removeEventListener('change', onCalibrationChange);
      if (window.__waveTest === api) delete window.__waveTest;
    },
  };
}
