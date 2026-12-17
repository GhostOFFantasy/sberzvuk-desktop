import { PulseCalibration } from './pulse-calibration.js';
import { fetchAll, findSparks, smoothCurve, curveRange } from './wave-analysis.js';
import {
  bandCurves4, buildBandChart, withSustains, packRhythmAnalysis, unpackRhythmAnalysis,
  FRAME_MS, SPARK_LEAD_MS, MIN_RISE_DB, MAX_RISE_DB,
} from './rhythm-analysis.js';

/* «Ритм» — четыре дорожки, короткие события и измеренные удержания.
   Нет квоты плотности, генератора событий и случайных дорожек. Каждая капсула — атака
   в своей полосе; длина тела — непрерывный уровень не ниже 78% подъёма. */
const STORE_PREFIX = 'zg.rhythm.analysis.v1.';
const PROGRESS_KEY = 'zg.rhythm.progress.v1';
const STORE_LIMIT = 3;
const NOISE_FACTOR = 4;
const MIN_EVENTS = 12;
const MIN_LANES = 2;
const GROUP_SECONDS = 0.045;
const KEYS = ['D', 'F', 'J', 'K'];
const COLORS = ['#f3a8c7', '#f2cf8b', '#bcb2f4', '#8fe8cf'];
const BAND_TEXT = ['< 150 Гц', '150–500 Гц', '500–2000 Гц', '> 2000 Гц'];
const DIFFICULTIES = {
  easy: { label: 'Широкие окна', perfect: 0.11, good: 0.23, release: 0.21, approach: 2.2 },
  normal: { label: 'Точные окна', perfect: 0.08, good: 0.16, release: 0.15, approach: 1.65 },
  hard: { label: 'Узкие окна', perfect: 0.055, good: 0.11, release: 0.105, approach: 1.25 },
};
const ORDER = ['easy', 'normal', 'hard'];
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const $ = (root, key) => root.querySelector('[data-pg="' + key + '"]');
const escapeHtml = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const artistsText = (artists) => {
  if (typeof window.artistsText === 'function') return window.artistsText(artists);
  return (artists || []).map((artist) => artist && (artist.name || artist.title) || artist).filter(Boolean).join(', ');
};
const coverUrl = (track, size) => typeof window.cover === 'function' ? window.cover(track, size) : '';
const iconHtml = (name) => typeof window.icon === 'function' ? window.icon(name) : '';
const reduced = () => document.body.classList.contains('reduce-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches;
function colorWithAlpha(color, alpha) {
  const value = String(color || '').trim();
  if (value[0] === '#') {
    const hex = value.length === 4 ? '#' + value[1] + value[1] + value[2] + value[2] + value[3] + value[3] : value;
    if (/^#[0-9a-f]{6}$/i.test(hex)) {
      const parsed = parseInt(hex.slice(1), 16);
      return 'rgba(' + ((parsed >> 16) & 255) + ',' + ((parsed >> 8) & 255) + ',' + (parsed & 255) + ',' + alpha + ')';
    }
  }
  if (value.indexOf('rgb') === 0) {
    const parts = value.slice(value.indexOf('(') + 1).replace(')', '').replace(/ /g, '').split(',');
    if (parts.length >= 3) return 'rgba(' + parts[0] + ',' + parts[1] + ',' + parts[2] + ',' + alpha + ')';
  }
  return 'rgba(143,232,207,' + alpha + ')';
}
function readJson(key) { try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : null; } catch { return null; } }
function writeJson(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } }
function number(key, fallback, min, max) {
  try {
    const raw = localStorage.getItem(key); if (raw == null || raw === '') return fallback;
    const value = Number(raw); return Number.isFinite(value) ? clamp(value, min, max) : fallback;
  } catch { return fallback; }
}
function loadProgress() {
  const value = readJson(PROGRESS_KEY) || {};
  return { bestScore: clamp(Number(value.bestScore) || 0, 0, 999999999), bestCombo: clamp(Number(value.bestCombo) || 0, 0, 999999), bestAccuracy: clamp(Number(value.bestAccuracy) || 0, 0, 100) };
}
class Refusal extends Error { constructor(message, title = 'Игра остановлена') { super(message); this.name = 'Refusal'; this.title = title; } }

export function mountGame(view) {
  view.classList.add('full', 'pulse-view');
  let destroyed = false;
  let state = 'title';
  let session = 0;
  let raf = 0;
  let resizeRaf = 0;
  let busy = false;
  let internalSeek = false;
  let difficulty = 'normal';
  try { difficulty = localStorage.getItem('zg.rhythm.difficulty') || 'normal'; } catch {}
  if (!DIFFICULTIES[difficulty]) difficulty = 'normal';
  let calibration = number('zg.pulse.offset', 0, -200, 200);
  let sfxEnabled = number('zg.pulse.sfx', 1, 0, 1) === 1;
  let checkEnabled = number('zg.rhythm.check', 0, 0, 1) === 1;
  const progress = loadProgress();

  const memory = new Map();
  let analysisPromise = null;
  let analysisWorker = null;
  let analysis = null;
  let curves = null;
  let visualCurves = null;
  let fluxSmooth = null;
  let fluxRange = { min: 0, max: 1 };
  const bandRanges = [];
  let events = [];
  let groups = [];
  let cursor = 0;
  let drawCursor = 0;
  let thresholds = [0, 0, 0, 0];
  let thresholdRanges = [[0, 0], [0, 0], [0, 0], [0, 0]];
  let forcedThreshold = 0;
  let refusal = '';
  let refusalTitle = 'Игра остановлена';
  let activeTrackId = String(Player.current && Player.current.id || '');

  let score = 0;
  let combo = 0;
  let maxCombo = 0;
  let hits = 0;
  let perfect = 0;
  let good = 0;
  let misses = 0;
  let wrong = 0;
  let empty = 0;
  let holdsCompleted = 0;
  let holdsBroken = 0;
  let linksCompleted = 0;
  let offsetSum = 0;
  let offsetAbsSum = 0;
  let offsetCount = 0;
  let lastJudge = null;
  let lastOffset = 0;
  let resultDue = 0;
  let countdownEnd = 0;
  let countdownValue = 0;
  let countdownRemaining = 0;
  let pausedFrom = 'play';
  let sessionStart = 0;
  let hudAt = 0;
  let verdictTimer = 0;
  let autoPlayer = false;

  const held = [false, false, false, false];
  const pressed = [false, false, false, false];
  const holding = [null, null, null, null];
  const padFlash = new Float64Array(4);
  const effects = [];
  const tones = new Set();

  let width = 1;
  let height = 1;
  let dpr = 1;
  let laneLeft = 1;
  let laneWidth = 1;
  let laneCenters = [1, 1, 1, 1];
  let topY = 130;
  let hitY = 1;
  let pxPerSec = 1;
  let backgroundGradient = null;
  const sprites = new Array(4);
  let lastFrame = performance.now();
  let fps = 0;
  let fpsFrames = 0;
  let fpsAt = performance.now();
  let drawTotal = 0;
  let drawCount = 0;
  let drawMax = 0;
  let frameTotal = 0;
  let frameCount = 0;
  let frameMax = 0;

  view.innerHTML = [
    '<section class="pulse-shell rhythm-shell" data-state="title">',
      '<header class="pulse-head"><div><span class="pulse-kicker">ЧЕТЫРЕ ПОЛОСЫ · РЕАЛЬНЫЙ ЗВУК</span><h1>Ритм</h1></div><div class="pulse-head-status"><i></i><span>Ни одной выдуманной капсулы</span></div></header>',
      '<div class="pulse-layout">',
        '<section class="pulse-stage rhythm-stage" aria-label="Сцена ритм-игры">',
          '<canvas class="pulse-canvas rhythm-canvas" tabindex="0" aria-label="Нажимайте D F J K при касании капсулой нижней линии. Длинные капсулы удерживайте и отпускайте в конце"></canvas>',
          '<div class="rhythm-track"><img data-pg="cover" alt=""><span><b data-pg="track"></b><small data-pg="artist"></small></span></div>',
          '<div class="rhythm-score"><small>ОЧКИ</small><b data-pg="score">0</b></div>',
          '<div class="rhythm-progress"><i data-pg="progress"></i></div>',
          '<div class="rhythm-combo" data-pg="comboBlock"><b data-pg="combo">0</b><small>СЕРИЯ</small></div>',
          '<div class="rhythm-verdict" data-pg="verdict" aria-live="polite"></div>',
          '<button class="rhythm-pad" data-dir="0" aria-label="Дорожка D"><b>D</b><small>ДЕРЖАТЬ · ОТПУСТИТЬ</small></button>',
          '<button class="rhythm-pad" data-dir="1" aria-label="Дорожка F"><b>F</b><small>ДЕРЖАТЬ · ОТПУСТИТЬ</small></button>',
          '<button class="rhythm-pad" data-dir="2" aria-label="Дорожка J"><b>J</b><small>ДЕРЖАТЬ · ОТПУСТИТЬ</small></button>',
          '<button class="rhythm-pad" data-dir="3" aria-label="Дорожка K"><b>K</b><small>ДЕРЖАТЬ · ОТПУСТИТЬ</small></button>',
          '<div class="rhythm-check-legend">Сырые кривые · вертикальная засечка — атака · горизонтальная линия — удержание</div>',
          '<div class="pulse-overlay" data-pg="overlay"></div>',
        '</section>',
        '<aside class="pulse-side">',
          '<section class="pulse-track"><span class="pulse-side-label">ПЕСНЯ</span><div><img data-pg="sideCover" alt=""><span><b data-pg="sideTrack"></b><small data-pg="sideArtist"></small></span></div></section>',
          '<section class="pulse-difficulty rhythm-difficulty"><span class="pulse-side-label">СЛОЖНОСТЬ · ЧАРТ НЕ МЕНЯЕТСЯ</span><div>',
            ORDER.map((id) => '<button data-difficulty="' + id + '" aria-pressed="' + (id === difficulty) + '"><span>' + DIFFICULTIES[id].label + '</span><small>окна после анализа</small></button>').join(''),
          '</div></section>',
          '<section class="pulse-stats"><div><small>РЕКОРД</small><b data-pg="bestScore">0</b></div><div><small>ТОЧНОСТЬ</small><b data-pg="bestAccuracy">—</b></div><div><small>СЕРИЯ</small><b data-pg="bestCombo">0</b></div></section>',
          '<section class="pulse-settings rhythm-settings">',
            '<label><span>Калибровка <output data-pg="offset">' + calibration + ' мс</output></span><input data-pg="calibration" aria-label="Калибровка тайминга" type="range" min="-200" max="200" step="5" value="' + calibration + '"></label>',
            '<button class="pulse-calibrate-button" data-pg-action="calibrate"><span>Пройти калибровку</span><kbd>C</kbd></button>',
            '<button class="pulse-sfx" data-pg-action="sfx" aria-pressed="' + sfxEnabled + '"><span>Звук попаданий</span><i></i></button>',
            '<button class="pulse-sfx" data-pg-action="check" aria-pressed="' + checkEnabled + '"><span>Проверка честности</span><i></i></button>',
            '<small data-pg="rule">Каждая дорожка сохраняет все атаки выше локального порога. Плотность не ограничивается.</small>',
          '</section>',
          '<div class="pulse-diagnostics" data-pg="diagnostics">Звук · ожидание</div>',
        '</aside>',
      '</div>',
      '<footer class="pulse-controls rhythm-controls">',
        '<button data-pg-action="direction" data-dir="0"><kbd>D</kbd><span>ДОРОЖКА 1</span></button>',
        '<button data-pg-action="direction" data-dir="1"><kbd>F</kbd><span>ДОРОЖКА 2</span></button>',
        '<button data-pg-action="direction" data-dir="2"><kbd>J</kbd><span>ДОРОЖКА 3</span></button>',
        '<button data-pg-action="direction" data-dir="3"><kbd>K</kbd><span>ДОРОЖКА 4</span></button>',
        '<button class="pulse-pause" data-pg-action="pause" title="Пауза (P)">' + iconHtml('pause') + '<span class="pulse-pause-label">Пауза</span></button>',
      '</footer>',
    '</section>',
  ].join('');

  const root = view.querySelector('.pulse-shell');
  const stage = root.querySelector('.pulse-stage');
  const canvas = root.querySelector('canvas');
  const context = canvas.getContext('2d', { alpha: true });
  const overlay = $(root, 'overlay');
  const verdictEl = $(root, 'verdict');
  const padEls = [...root.querySelectorAll('.rhythm-pad')];
  const directionButtons = [...root.querySelectorAll('[data-pg-action="direction"]')];
  const difficultyButtons = [...root.querySelectorAll('[data-difficulty]')];
  const elementCache = new Map();
  function element(key) { let el = elementCache.get(key); if (!el || !el.isConnected) { el = $(root, key); if (el) elementCache.set(key, el); } return el; }
  function text(key, value) { const el = element(key); if (el && el.textContent !== String(value)) el.textContent = value; }
  function outputLatency() { const value = Number(AudioFX.ctx && AudioFX.ctx.outputLatency); return Number.isFinite(value) && value > 0 ? Math.min(0.5, value) : 0; }
  function rawTime() { return Math.max(0, (Player.audio.currentTime || 0) - outputLatency()); }
  function clock() { return rawTime() + calibration / 1000; }
  function durationMatches(a, b) {
    if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) return false;
    return Math.abs(a - b) <= Math.max(1.5, b * 0.01);
  }

  /* ---------- Полный звук и четыре полосы ---------- */
  function runAnalysis(decoded, src, onProgress) {
    const fallback = () => Promise.resolve(bandCurves4(decoded, (value, label) => onProgress(0.5 + value * 0.5, label)));
    if (typeof Worker !== 'function') return fallback();
    return new Promise((resolve) => {
      let worker = null;
      try { worker = new Worker('./rhythm-analysis-worker.js', { type: 'module' }); } catch { resolve(fallback()); return; }
      analysisWorker = worker;
      const channels = []; const transfer = [];
      for (let index = 0; index < decoded.numberOfChannels; index++) {
        const copy = new Float32Array(decoded.getChannelData(index)); channels.push(copy.buffer); transfer.push(copy.buffer);
      }
      let settled = false;
      const done = (value) => {
        if (settled) return; settled = true;
        if (analysisWorker === worker) analysisWorker = null;
        try { worker.terminate(); } catch {} resolve(value);
      };
      worker.onmessage = (event) => {
        const data = event.data || {};
        if (data.type === 'progress') onProgress(0.5 + data.value * 0.5, data.label);
        else if (data.type === 'result') done(data.analysis);
        else if (data.type === 'error') done(bandCurves4(decoded, () => {}));
      };
      worker.onerror = () => done(bandCurves4(decoded, () => {}));
      worker.postMessage({ channels, sampleRate: decoded.sampleRate, duration: decoded.duration, src }, transfer);
    });
  }
  async function loadAnalysis(source, audio, onProgress) {
    const key = String(source.id) + ':' + audio.src;
    const cached = memory.get(key);
    if (cached && durationMatches(cached.duration, audio.duration)) { onProgress(1, 'Звук уже разобран'); return cached; }
    const storeKey = STORE_PREFIX + source.id;
    const stored = unpackRhythmAnalysis(readJson(storeKey));
    if (stored && stored.src === audio.src && durationMatches(stored.duration, audio.duration)) {
      memory.set(key, stored); onProgress(1, 'Звук взят из памяти'); return stored;
    }
    const bytes = await fetchAll(audio.src, (value, label) => onProgress(value * 0.4, label));
    const ctx = AudioFX.ctx || new AudioContext();
    onProgress(0.42, 'Декодируем звук целиком');
    const decoded = await ctx.decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    if (!durationMatches(decoded.duration, audio.duration)) {
      throw new Refusal('Декодировано ' + Math.round(decoded.duration) + ' с из ' + Math.round(audio.duration) + ' с. Непрочитанному месту не будем назначать события.', 'Звук прочитан не целиком');
    }
    const result = await runAnalysis(decoded, audio.src, onProgress);
    result.src = audio.src; result.decodedDuration = decoded.duration;
    if (memory.size >= STORE_LIMIT) memory.delete(memory.keys().next().value);
    memory.set(key, result);
    if (writeJson(storeKey, packRhythmAnalysis(result))) {
      const keys = [];
      for (let index = 0; index < localStorage.length; index++) {
        const name = localStorage.key(index); if (!name || !name.startsWith(STORE_PREFIX)) continue;
        keys.push([name, (readJson(name) || {}).at || 0]);
      }
      keys.sort((a, b) => a[1] - b[1]);
      for (const [name] of keys.slice(0, Math.max(0, keys.length - STORE_LIMIT))) { try { localStorage.removeItem(name); } catch {} }
    }
    return result;
  }
  function rebuildChart() {
    events = []; groups = []; cursor = drawCursor = 0;
    if (!analysis) return;
    const all = [];
    for (let lane = 0; lane < 4; lane++) {
      let found;
      if (forcedThreshold > 0) {
        const raw = findSparks(curves[lane], { threshold: forcedThreshold, minGapMs: 110, frameMs: analysis.frameMs });
        found = withSustains(raw.map((item) => ({ ...item, threshold: forcedThreshold, noise: 0 })), curves[lane], analysis.frameMs);
      } else found = buildBandChart(curves[lane], { noiseFactor: NOISE_FACTOR, frameMs: analysis.frameMs });
      let thresholdSum = 0; let minimum = Infinity; let maximum = 0;
      for (const onset of found) {
        thresholdSum += onset.threshold; minimum = Math.min(minimum, onset.threshold); maximum = Math.max(maximum, onset.threshold);
        all.push({
          id: 0, direction: lane, time: onset.time, frame: onset.frame, start: onset.start,
          rise: onset.rise, threshold: onset.threshold, noise: onset.noise,
          floor: onset.floor, peak: onset.peak, sustainLevel: onset.sustainLevel,
          endFrame: onset.endFrame, duration: onset.duration,
          state: 'pending', offset: 0, releaseOffset: 0, headKind: null,
          group: -1, groupSize: 1,
        });
      }
      thresholds[lane] = found.length ? thresholdSum / found.length : 0;
      thresholdRanges[lane] = [found.length ? minimum : 0, found.length ? maximum : 0];
    }
    all.sort((a, b) => a.time - b.time || a.direction - b.direction);
    let group = null;
    for (let index = 0; index < all.length; index++) {
      const event = all[index]; event.id = index + 1;
      if (!group || event.time - group.time > GROUP_SECONDS) {
        group = { id: groups.length, time: event.time, members: [], hits: 0, failed: false, minLane: event.direction, maxLane: event.direction };
        groups.push(group);
      }
      event.group = group.id; group.members.push(event);
      group.minLane = Math.min(group.minLane, event.direction); group.maxLane = Math.max(group.maxLane, event.direction);
    }
    for (const item of groups) for (const event of item.members) event.groupSize = item.members.length;
    events = all;
  }
  function applyAnalysis(value) {
    analysis = value; curves = value.bands;
    visualCurves = curves.map((curve) => smoothCurve(curve, 4));
    fluxSmooth = smoothCurve(value.flux, 2); fluxRange = curveRange(fluxSmooth, 0.04, 0.97);
    for (let lane = 0; lane < 4; lane++) bandRanges[lane] = curveRange(curves[lane], 0.03, 0.97);
    rebuildChart(); refreshDifficultyLabels();
  }
  async function prepare() {
    if (!Player.current) throw new Refusal('Сначала включите песню. Игра прочитает её звук целиком.', 'Нужна песня');
    const source = Player.current; const audio = Player.audio;
    for (let attempt = 0; attempt < 100; attempt++) {
      if (destroyed || Player.current !== source) throw new Refusal('Песня сменилась до анализа. Старый звук не используем.', 'Песня сменилась');
      if (String(audio.dataset.trackId || '') === String(source.id) && audio.src && Number.isFinite(audio.duration) && audio.duration > 0) break;
      text('prepareText', 'Ждём аудиопоток этой песни'); await wait(100);
    }
    if (String(audio.dataset.trackId || '') !== String(source.id) || !audio.src || !Number.isFinite(audio.duration) || audio.duration <= 0) {
      throw new Refusal('Плеер не отдал поток и точную длительность песни. Анализ по чужому звуку не запускаем.', 'Поток не готов');
    }
    const key = String(source.id) + ':' + audio.src;
    if (analysis && analysis.key === key && durationMatches(analysis.duration, audio.duration)) return analysis;
    if (analysis && analysis.key !== key) { analysis = null; curves = null; events = []; groups = []; }
    if (analysisPromise && analysisPromise.key === key) return analysisPromise.promise;
    const promise = loadAnalysis(source, audio, (value, label) => {
      if (destroyed) return;
      text('prepareText', label); const bar = $(root, 'prepareBar'); if (bar) bar.style.width = Math.round(value * 100) + '%';
      text('diagnostics', 'Звук · ' + Math.round(value * 100) + '%');
    }).then((value) => {
      if (destroyed || Player.current !== source || String(Player.current.id) + ':' + Player.audio.src !== key) return value;
      value.key = key; applyAnalysis(value); text('diagnostics', 'Звук · ' + value.frames + ' кадров · полностью'); return value;
    }).finally(() => { if (analysisPromise && analysisPromise.key === key) analysisPromise = null; });
    analysisPromise = { key, promise }; return promise;
  }

  /* ---------- Геометрия и спрайты ---------- */
  function roundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }
  function makeSprite(lane) {
    const sprite = document.createElement('canvas'); sprite.width = 160; sprite.height = 80;
    const ctx = sprite.getContext('2d');
    const glow = ctx.createRadialGradient(80, 40, 4, 80, 40, 73);
    glow.addColorStop(0, colorWithAlpha(COLORS[lane], 0.42)); glow.addColorStop(1, colorWithAlpha(COLORS[lane], 0));
    ctx.fillStyle = glow; ctx.fillRect(0, 0, 160, 80);
    const body = ctx.createLinearGradient(24, 18, 136, 62);
    body.addColorStop(0, '#ffffff'); body.addColorStop(0.16, COLORS[lane]); body.addColorStop(1, colorWithAlpha(COLORS[lane], 0.68));
    roundedRect(ctx, 25, 19, 110, 42, 19); ctx.fillStyle = body; ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = '#10141d'; ctx.font = '700 23px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(KEYS[lane], 80, 41);
    return sprite;
  }
  function resize(force) {
    const rect = stage.getBoundingClientRect();
    const nextWidth = Math.max(1, Math.round(rect.width)); const nextHeight = Math.max(1, Math.round(rect.height));
    const nextDpr = Math.min(2, window.devicePixelRatio || 1);
    if (!force && nextWidth === width && nextHeight === height && nextDpr === dpr) return;
    width = nextWidth; height = nextHeight; dpr = nextDpr;
    canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
    laneLeft = Math.max(18, width * 0.055); laneWidth = (width - laneLeft * 2) / 4;
    for (let lane = 0; lane < 4; lane++) {
      laneCenters[lane] = laneLeft + laneWidth * (lane + 0.5);
      const pad = padEls[lane]; pad.style.left = (laneLeft + laneWidth * lane + laneWidth * 0.09) + 'px'; pad.style.width = (laneWidth * 0.82) + 'px';
    }
    topY = 132; hitY = height - 47;
    pxPerSec = Math.max(40, (hitY - topY) / DIFFICULTIES[difficulty].approach);
    backgroundGradient = context.createRadialGradient(width * 0.5, height * 0.62, 10, width * 0.5, height * 0.62, Math.max(width, height) * 0.68);
    backgroundGradient.addColorStop(0, 'rgba(28,39,61,.28)'); backgroundGradient.addColorStop(0.55, 'rgba(8,14,25,.09)'); backgroundGradient.addColorStop(1, 'rgba(3,7,14,0)');
  }
  function sampleCurve(curve, time) {
    if (!curve || !curve.length || !analysis) return 0;
    const position = time * 1000 / analysis.frameMs;
    if (position <= 0) return curve[0]; const last = curve.length - 1; if (position >= last) return curve[last];
    const index = Math.floor(position); const fraction = position - index;
    return curve[index] + (curve[index + 1] - curve[index]) * fraction;
  }
  function normal(value, range) { return clamp((value - range.min) / Math.max(1e-9, range.max - range.min), 0, 1); }

  /* ---------- Отрисовка ---------- */
  function drawCheck(time) {
    const left = 22; const usable = width - 44; const top = 66; const stripHeight = 45;
    for (let lane = 0; lane < 4; lane++) {
      context.beginPath();
      for (let x = 0; x <= usable; x += 4) {
        const at = time - 0.8 + x / usable * 2.8;
        const y = top + stripHeight - normal(sampleCurve(curves[lane], at), bandRanges[lane]) * stripHeight;
        if (x === 0) context.moveTo(left + x, y); else context.lineTo(left + x, y);
      }
      context.strokeStyle = COLORS[lane]; context.globalAlpha = 0.55; context.lineWidth = 1; context.stroke();
    }
    context.globalAlpha = 1;
    for (let index = Math.max(0, drawCursor - 4); index < events.length; index++) {
      const event = events[index]; const delta = event.time - time + 0.8;
      if (delta < 0) continue; if (delta > 2.8) break;
      const x = left + delta / 2.8 * usable;
      context.strokeStyle = COLORS[event.direction]; context.lineWidth = 1;
      context.beginPath(); context.moveTo(x, top - 4); context.lineTo(x, top + stripHeight + 4); context.stroke();
      if (event.duration > 0) {
        const endX = left + (delta + event.duration) / 2.8 * usable;
        context.beginPath(); context.moveTo(x, top + 7 + event.direction * 8); context.lineTo(endX, top + 7 + event.direction * 8); context.stroke();
      }
    }
    context.strokeStyle = 'rgba(255,255,255,.65)'; context.beginPath();
    const nowX = left + 0.8 / 2.8 * usable; context.moveTo(nowX, top - 5); context.lineTo(nowX, top + stripHeight + 5); context.stroke();
  }
  function draw(now) {
    const started = performance.now();
    context.setTransform(dpr, 0, 0, dpr, 0, 0); context.clearRect(0, 0, width, height);
    if (backgroundGradient) { context.fillStyle = backgroundGradient; context.fillRect(0, 0, width, height); }
    const time = state === 'play' || state === 'pause' || state === 'result' ? clock() : rawTime();
    for (let lane = 0; lane < 4; lane++) {
      const x = laneLeft + laneWidth * lane;
      context.fillStyle = lane % 2 ? 'rgba(255,255,255,.018)' : 'rgba(255,255,255,.028)'; context.fillRect(x, topY, laneWidth, hitY - topY);
      context.strokeStyle = 'rgba(255,255,255,.055)'; context.lineWidth = 1; context.beginPath(); context.moveTo(x + 0.5, topY); context.lineTo(x + 0.5, hitY + 30); context.stroke();
      if (analysis && curves) {
        context.beginPath();
        for (let y = topY; y <= hitY; y += 7) {
          const at = time + (hitY - y) / pxPerSec;
          const energy = normal(sampleCurve(visualCurves[lane], at), bandRanges[lane]);
          const waveX = laneCenters[lane] + (energy - 0.5) * laneWidth * 0.34;
          if (y === topY) context.moveTo(waveX, y); else context.lineTo(waveX, y);
        }
        context.strokeStyle = COLORS[lane]; context.globalAlpha = 0.14; context.lineWidth = laneWidth * 0.09; context.stroke(); context.globalAlpha = 1;
        const current = normal(sampleCurve(curves[lane], time), bandRanges[lane]);
        context.fillStyle = COLORS[lane]; context.globalAlpha = 0.05 + current * 0.12;
        context.fillRect(x + 3, hitY - 3, laneWidth - 6, 42); context.globalAlpha = 1;
      }
    }
    context.strokeStyle = 'rgba(255,255,255,.055)'; context.beginPath(); context.moveTo(laneLeft + laneWidth * 4 - 0.5, topY); context.lineTo(laneLeft + laneWidth * 4 - 0.5, hitY + 30); context.stroke();
    context.strokeStyle = 'rgba(255,255,255,.28)'; context.lineWidth = 1.5; context.beginPath(); context.moveTo(laneLeft, hitY + 0.5); context.lineTo(laneLeft + laneWidth * 4, hitY + 0.5); context.stroke();

    if (analysis && events.length) {
      const approach = DIFFICULTIES[difficulty].approach;
      for (const group of groups) {
        if (group.members.length < 2) continue;
        const until = group.time - time; if (until > approach || until < -0.25) continue;
        const y = hitY - until * pxPerSec;
        context.strokeStyle = 'rgba(255,255,255,.32)'; context.lineWidth = 2; context.beginPath();
        context.moveTo(laneCenters[group.minLane], y); context.lineTo(laneCenters[group.maxLane], y); context.stroke();
      }
      for (let index = drawCursor; index < events.length; index++) {
        const event = events[index]; const until = event.time - time;
        if (until > approach) break;
        const endUntil = until + event.duration;
        if (endUntil < -0.35 || event.state === 'skipped' || event.state === 'hit') continue;
        if (event.state !== 'holding' && until < -0.35) continue;
        const lane = event.direction; const center = laneCenters[lane];
        const headY = event.state === 'holding' ? hitY : hitY - until * pxPerSec;
        const alpha = event.state === 'miss' || event.state === 'broken' ? clamp(1 + until / 0.35, 0, 1) * 0.4 : clamp((approach - until) * 2.5, 0, 1);
        context.globalAlpha = alpha;
        if (event.duration > 0) {
          const tailY = hitY - endUntil * pxPerSec;
          const bodyTop = Math.min(tailY, headY); const bodyHeight = Math.max(5, Math.abs(headY - tailY));
          context.fillStyle = colorWithAlpha(COLORS[lane], event.state === 'holding' ? 0.55 : 0.28);
          roundedRect(context, center - laneWidth * 0.17, bodyTop, laneWidth * 0.34, bodyHeight, laneWidth * 0.12); context.fill();
          context.strokeStyle = COLORS[lane]; context.lineWidth = event.state === 'holding' ? 3 : 1.5;
          context.beginPath(); context.moveTo(center, bodyTop + 3); context.lineTo(center, bodyTop + bodyHeight - 3); context.stroke();
          context.beginPath(); context.arc(center, tailY, 7, 0, Math.PI * 2); context.stroke();
        }
        const spriteWidth = laneWidth * 0.92; const spriteHeight = spriteWidth * 0.5;
        context.drawImage(sprites[lane], center - spriteWidth / 2, headY - spriteHeight / 2, spriteWidth, spriteHeight);
        context.globalAlpha = 1;
      }
      if (checkEnabled) drawCheck(time);
    }
    for (let lane = 0; lane < 4; lane++) {
      const age = now - padFlash[lane]; if (age < 0 || age > 260) continue;
      context.globalAlpha = 1 - age / 260; context.strokeStyle = COLORS[lane]; context.lineWidth = 2.5;
      context.beginPath(); context.arc(laneCenters[lane], hitY, 26 + age / 260 * 42, 0, Math.PI * 2); context.stroke(); context.globalAlpha = 1;
    }
    for (let index = effects.length - 1; index >= 0; index--) {
      const effect = effects[index]; const age = now - effect.at;
      if (age >= effect.life) { effects.splice(index, 1); continue; }
      const share = age / effect.life; context.globalAlpha = 1 - share; context.strokeStyle = effect.bad ? '#ff91a8' : COLORS[effect.lane]; context.lineWidth = 2;
      context.beginPath(); context.arc(laneCenters[effect.lane], hitY, 18 + share * 54, 0, Math.PI * 2); context.stroke();
      if (!effect.bad) {
        for (let ray = 0; ray < 6; ray++) {
          const angle = ray / 6 * Math.PI * 2; const inner = 24 + share * 22; const outer = inner + 9;
          context.beginPath(); context.moveTo(laneCenters[effect.lane] + Math.cos(angle) * inner, hitY + Math.sin(angle) * inner);
          context.lineTo(laneCenters[effect.lane] + Math.cos(angle) * outer, hitY + Math.sin(angle) * outer); context.stroke();
        }
      }
      context.globalAlpha = 1;
    }
    const spent = performance.now() - started; drawTotal += spent; drawCount++; if (spent > drawMax) drawMax = spent;
  }

  /* ---------- HUD ---------- */
  function accuracy() { return hits + misses ? Math.round(hits / (hits + misses) * 1000) / 10 : 0; }
  function multiplier() { return Math.min(5, 1 + Math.floor(combo / 10)); }
  function activeLaneCount() { const counts = [0, 0, 0, 0]; for (const event of events) counts[event.direction]++; return counts.filter((value) => value >= 2).length; }
  function holdsTotal() { let total = 0; for (const event of events) if (event.duration > 0) total++; return total; }
  function linksTotal() { let total = 0; for (const group of groups) if (group.members.length > 1) total++; return total; }
  function ruleText() {
    const average = thresholds.map((value) => value.toFixed(1)).join(' / ');
    return 'Все атаки выше локального порога 4,5 + 4 × RMS изменений за ~0,5 с, максимум 24 дБ. Средние пороги D/F/J/K: ' + average + ' дБ. Дорожки: ' + BAND_TEXT.join(' · ') + '. Плотность не ограничивается; удержание — уровень не ниже 78% подъёма не меньше 0,42 с.';
  }
  function refreshDifficultyLabels() {
    const density = analysis ? Math.round(events.length / Math.max(1e-6, analysis.duration / 60)) : 0;
    for (const button of difficultyButtons) {
      const id = button.dataset.difficulty; const small = button.querySelector('small');
      if (small) small.textContent = analysis ? density + ' событий/мин · ±' + Math.round(DIFFICULTIES[id].good * 1000) + ' мс · отпуск ±' + Math.round(DIFFICULTIES[id].release * 1000) + ' мс' : 'окна после анализа';
    }
  }
  function updateHud(force) {
    const now = performance.now(); if (!force && now - hudAt < 110) return; hudAt = now;
    text('score', Math.round(score).toLocaleString('ru-RU')); text('combo', combo ? combo + ' · ×' + multiplier() : '0');
    text('bestScore', Math.max(progress.bestScore, Math.round(score)).toLocaleString('ru-RU'));
    text('bestAccuracy', progress.bestAccuracy ? progress.bestAccuracy.toLocaleString('ru-RU') + '%' : '—'); text('bestCombo', Math.max(progress.bestCombo, maxCombo));
    const duration = analysis ? analysis.duration : Player.audio.duration || 0;
    const bar = element('progress'); if (bar) bar.style.width = (duration ? clamp(rawTime() / duration * 100, 0, 100) : 0) + '%';
    root.dataset.difficulty = difficulty; root.dataset.check = checkEnabled ? 'on' : 'off';
    for (const button of difficultyButtons) { button.setAttribute('aria-pressed', String(button.dataset.difficulty === difficulty)); button.disabled = !['title', 'result'].includes(state); }
    if (analysis) text('rule', ruleText() + ' Событий: ' + events.length + '; удержаний: ' + holdsTotal() + '; совпадений: ' + linksTotal() + '.');
    else text('rule', 'Новая песня ещё не разобрана. События и пороги появятся только после полного чтения звука.');
    if (state === 'play') text('diagnostics', fps + ' FPS · рисование ' + (drawCount ? (drawTotal / drawCount).toFixed(2) : '—') + ' мс · ' + (autoPlayer ? 'автоплеер · ' : '') + 'аудиочасы');
  }
  function showVerdict(word, kind) {
    verdictEl.textContent = word; verdictEl.dataset.tone = kind; clearTimeout(verdictTimer);
    verdictTimer = setTimeout(() => { verdictEl.textContent = ''; }, 650);
    if (reduced()) return;
    verdictEl.getAnimations().forEach((animation) => animation.cancel());
    verdictEl.animate([{ opacity: 0, transform: 'translate(-50%,8px) scale(.94)' }, { opacity: 1, transform: 'translate(-50%,0) scale(1)' }], { duration: 150, easing: 'ease-out' });
  }
  function tone(kind) {
    if (!sfxEnabled || reduced() || !AudioFX.ctx) return;
    try {
      const ctx = AudioFX.ctx; const oscillator = ctx.createOscillator(); const gain = ctx.createGain(); const at = ctx.currentTime;
      oscillator.type = 'sine'; oscillator.frequency.setValueAtTime(kind === 'perfect' ? 1180 : kind === 'good' ? 920 : 280, at);
      gain.gain.setValueAtTime(0.0001, at); gain.gain.exponentialRampToValueAtTime(kind === 'perfect' || kind === 'good' ? 0.025 : 0.01, at + 0.005); gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.075);
      oscillator.connect(gain).connect(ctx.destination); oscillator.start(at); oscillator.stop(at + 0.085); tones.add(oscillator);
      oscillator.onended = () => { tones.delete(oscillator); oscillator.disconnect(); gain.disconnect(); };
    } catch {}
  }

  /* ---------- Состояния ---------- */
  function setState(next) {
    if (state === 'calibrate' && next !== 'calibrate') calibrator.close();
    state = next; root.dataset.state = next; overlay.dataset.pgState = next;
    const pauseButton = root.querySelector('.pulse-pause'); pauseButton.disabled = !['play', 'countdown', 'pause'].includes(next);
    const pauseLabel = pauseButton.querySelector('.pulse-pause-label'); if (pauseLabel) pauseLabel.textContent = next === 'pause' ? 'Далее' : 'Пауза';
    pauseButton.title = next === 'pause' ? 'Далее (P)' : 'Пауза (P)';
    for (const button of [...padEls, ...directionButtons]) button.disabled = next !== 'play';
    if (next === 'title') {
      const hint = analysis ? 'Четыре клавиши. Короткую капсулу нажмите на нижней линии. Длинную удерживайте и отпустите, когда тело закончится. Белая связь означает одновременные атаки в разных дорожках.' : 'Сначала прочитаем песню целиком. Каждая капсула появится из измеренной атаки, каждое тело — из измеренного уровня звука.';
      overlay.innerHTML = '<div class="pulse-dialog rhythm-dialog"><span class="pulse-kicker">D · F · J · K</span><h2>Сыграйте песню</h2><p>' + escapeHtml(hint) + '</p><div class="rhythm-how"><span><kbd>D</kbd><kbd>F</kbd><kbd>J</kbd><kbd>K</kbd></span><small>нажать на линии · длинную держать · в конце отпустить</small></div><button class="pulse-primary" data-pg-action="start">' + (Player.current ? 'Начать с начала песни' : 'Выбрать песню') + '</button><small>P — пауза · C — калибровка · V — сырые кривые</small></div>';
    } else if (next === 'prepare') {
      overlay.innerHTML = '<div class="pulse-dialog compact rhythm-dialog"><span class="pulse-kicker">ПОЛНЫЙ АНАЛИЗ</span><h2>Читаем четыре полосы</h2><p data-pg="prepareText">Читаем аудиопоток</p><div class="sync-prepare-meter"><i data-pg="prepareBar"></i></div><small>Никакого бюджета плотности и генератора событий.</small></div>';
    } else if (next === 'countdown') {
      countdownValue = 0; overlay.innerHTML = '<div class="pulse-countdown rhythm-countdown"><small>ПРИГОТОВЬТЕСЬ</small><b data-pg="count">3</b><span>D F J K · длинные капсулы держим и отпускаем</span></div>';
    } else if (next === 'play') overlay.innerHTML = '';
    else if (next === 'calibrate') overlay.innerHTML = '';
    else if (next === 'pause') {
      overlay.innerHTML = '<div class="pulse-dialog compact rhythm-dialog"><span class="pulse-kicker">ПАУЗА</span><h2>Линия остановлена</h2><p>Музыка, капсулы и удержания стоят на одних аудиочасах.</p><button class="pulse-primary" data-pg-action="resume">Продолжить</button><button class="pulse-secondary" data-pg-action="calibrate">Калибровать задержку · C</button><button class="pulse-secondary" data-pg-action="restart">Начать заново</button><button class="pulse-secondary" data-pg-action="finish">Завершить и показать итог</button><button class="pulse-secondary" data-pg-action="title">К началу</button></div>';
    } else if (next === 'refused') {
      overlay.innerHTML = '<div class="pulse-dialog rhythm-dialog"><span class="pulse-kicker">НИЧЕГО НЕ ВЫДУМЫВАЕМ</span><h2>' + escapeHtml(refusalTitle) + '</h2><p>' + escapeHtml(refusal) + '</p>' + (Player.current ? '<button class="pulse-primary" data-pg-action="title">Понятно</button>' : '<button class="pulse-primary" data-pg-action="music">Выбрать песню</button>') + '<small>Без полного и подходящего звука игры не будет.</small></div>';
    } else if (next === 'result') {
      const complete = root.dataset.result === 'complete'; const average = offsetCount ? Math.round(offsetSum / offsetCount * 1000) : 0;
      overlay.innerHTML = '<div class="pulse-dialog result rhythm-dialog"><span class="pulse-kicker">' + (complete ? 'ПЕСНЯ ЗАВЕРШЕНА' : 'ИГРА ОСТАНОВЛЕНА') + ' · ' + DIFFICULTIES[difficulty].label.toUpperCase() + '</span><h2>' + (accuracy() >= 95 ? 'Чистая линия' : accuracy() >= 80 ? 'Сильный ритм' : 'Ещё один проход') + '</h2><div class="pulse-result-score">' + Math.round(score).toLocaleString('ru-RU') + '<small>ОЧКОВ</small></div><div class="sync-result-stats"><div><small>СОБЫТИЯ</small><b>' + hits + ' из ' + resultDue + '</b></div><div><small>ТОЧНОСТЬ</small><b>' + accuracy().toLocaleString('ru-RU') + '%</b></div><div><small>В ТОЧКУ</small><b>' + perfect + '</b></div><div><small>ХОРОШО</small><b>' + good + '</b></div><div><small>ПРОПУЩЕНО</small><b>' + misses + '</b></div><div><small>НЕ ТА ДОРОЖКА</small><b>' + wrong + '</b></div><div><small>УДЕРЖАНИЯ</small><b>' + holdsCompleted + '</b></div><div><small>СРЫВЫ УДЕРЖАНИЙ</small><b>' + holdsBroken + '</b></div><div><small>СОВПАДЕНИЯ</small><b>' + linksCompleted + '</b></div><div><small>ЛУЧШАЯ СЕРИЯ</small><b>' + maxCombo + '</b></div><div><small>ЛИШНИЕ НАЖАТИЯ</small><b>' + empty + '</b></div><div><small>СРЕДНИЙ ЗНАК</small><b>' + (average > 0 ? '+' : '') + average + ' мс</b></div></div><small>' + escapeHtml(ruleText()) + '</small><button class="pulse-primary" data-pg-action="restart">Сыграть ещё раз</button><button class="pulse-secondary" data-pg-action="title">К началу</button></div>';
    }
    updateHud(true);
    if (next === 'pause' || next === 'result' || next === 'refused') { stopLoop(); draw(performance.now()); } else startLoop();
  }
  function clearInputs(preserveHolds = false) {
    for (let lane = 0; lane < 4; lane++) {
      held[lane] = false; if (!preserveHolds) holding[lane] = null; setPressed(lane, false);
    }
  }
  function resetStats(startTime = 0) {
    score = combo = maxCombo = hits = perfect = good = misses = wrong = empty = holdsCompleted = holdsBroken = linksCompleted = 0;
    offsetSum = offsetAbsSum = offsetCount = 0; lastJudge = null; lastOffset = 0; resultDue = 0; sessionStart = startTime;
    cursor = drawCursor = 0; effects.length = 0; clearInputs();
    for (const group of groups) { group.hits = 0; group.failed = false; }
    for (const event of events) {
      event.state = event.time < startTime - 0.25 ? 'skipped' : 'pending'; event.offset = 0; event.releaseOffset = 0; event.headKind = null;
      if (event.state === 'skipped') { cursor++; drawCursor++; }
    }
    delete root.dataset.result; updateHud(true);
  }
  function showRefusal(error) {
    if (destroyed) return; refusal = error && error.message ? error.message : 'Не удалось прочитать звук этой песни.';
    refusalTitle = error && error.title ? error.title : 'Звук не прочитан'; clearInputs(); Player.pause(); setState('refused');
  }
  async function begin() {
    if (destroyed || busy || !['title', 'result', 'refused'].includes(state)) return false;
    busy = true; const token = ++session; refusal = '';
    try {
      if (!Player.current) throw new Refusal('Сначала включите песню.', 'Нужна песня');
      setState('prepare'); await prepare();
      if (destroyed || token !== session) return false;
      if (!analysis || events.length < MIN_EVENTS || activeLaneCount() < MIN_LANES) {
        throw new Refusal('Нашлось ' + events.length + ' подходящих событий в ' + activeLaneCount() + ' дорожках. Нужно хотя бы ' + MIN_EVENTS + ' событий и две полосы. Добавлять события или делать вид, что звук разнообразнее, не будем.', 'Подходящих событий нет');
      }
      Player.pause(); internalSeek = true; try { Player.seek(0); } finally { internalSeek = false; }
      resetStats(0); countdownEnd = performance.now() + 3000; setState('countdown'); return true;
    } catch (error) { if (!destroyed && token === session) showRefusal(error); return false; }
    finally { busy = false; }
  }
  function pause(pauseAudio = true) {
    if (!['play', 'countdown'].includes(state)) return false;
    pausedFrom = state; countdownRemaining = state === 'countdown' ? Math.max(0, countdownEnd - performance.now()) : 0;
    clearInputs(true); setState('pause'); if (pauseAudio) Player.pause(); return true;
  }
  function resume() {
    if (state !== 'pause' || destroyed) return false;
    if (pausedFrom === 'countdown') { countdownEnd = performance.now() + countdownRemaining; setState('countdown'); Player.pause(); }
    else { setState('play'); Player.play(); }
    lastFrame = performance.now(); if (AudioFX.ctx && AudioFX.ctx.resume) AudioFX.ctx.resume().catch(() => {}); startLoop(); return true;
  }
  function restart() { if (destroyed) return false; if (!['title', 'result', 'refused'].includes(state)) setState('title'); session++; Player.pause(); return begin(); }
  function showTitle() {
    if (destroyed) return; session++; Player.pause(); refusal = ''; clearInputs(); resetStats(0); setState('title');
    if (Player.current && !analysis) {
      const expected = activeTrackId; prepare().then(() => { if (activeTrackId === expected && state === 'title') setState('title'); }).catch((error) => { if (activeTrackId === expected) showRefusal(error); });
    }
  }
  function dueCount(time = clock()) { let count = 0; for (const event of events) { if (event.state === 'skipped') continue; if (event.time <= time) count++; } return count; }
  function finish(completed = false) {
    if (destroyed || !['play', 'pause', 'countdown'].includes(state)) return false;
    if (state === 'play' && !Player.audio.ended) update(); if (state === 'result') return true;
    root.dataset.result = completed ? 'complete' : 'interrupted'; resultDue = completed ? events.filter((event) => event.state !== 'skipped').length : dueCount();
    if (completed) {
      for (const event of events) if (event.state === 'pending' || event.state === 'holding') {
        if (event.state !== 'skipped') { event.state = 'miss'; misses++; }
      }
    }
    clearInputs(); autoPlayer = false;
    progress.bestScore = Math.max(progress.bestScore, Math.round(score)); progress.bestCombo = Math.max(progress.bestCombo, maxCombo);
    if (hits + misses) progress.bestAccuracy = Math.max(progress.bestAccuracy, accuracy()); writeJson(PROGRESS_KEY, progress);
    Player.pause(); setState('result'); return true;
  }

  /* ---------- Попадания и удержания ---------- */
  function advanceCursor() { while (cursor < events.length && events[cursor].state !== 'pending') cursor++; }
  function completeEvent(event, kind) {
    event.state = 'hit'; hits++; if (kind === 'perfect') perfect++; else good++;
    combo++; maxCombo = Math.max(maxCombo, combo); score += (kind === 'perfect' ? 1000 : 600) * multiplier();
    const group = groups[event.group];
    if (group && !group.failed) {
      group.hits++;
      if (group.hits === group.members.length) {
        if (group.members.length > 1) { linksCompleted++; score += group.members.length * 350 * multiplier(); showVerdict('совпадение ×' + group.members.length, 'link'); }
      }
    }
  }
  function breakHold(event, late = false) {
    if (!event || event.state !== 'holding') return;
    event.state = 'broken'; misses++; holdsBroken++; combo = 0; lastJudge = late ? 'late-release' : 'early-release';
    const group = groups[event.group]; if (group) group.failed = true;
    holding[event.direction] = null; effects.push({ at: performance.now(), lane: event.direction, bad: true, life: 260 });
    showVerdict(late ? 'отпусти раньше' : 'рано отпустил', 'miss'); tone('miss');
  }
  function release(direction, forcedTime = null) {
    direction = Number(direction); if (direction < 0 || direction > 3 || direction % 1 !== 0) return false;
    held[direction] = false; setPressed(direction, false);
    if (state !== 'play') return false;
    const event = holding[direction]; if (!event) return false;
    const time = forcedTime == null ? clock() : Number(forcedTime); if (!Number.isFinite(time)) return false;
    const delta = time - (event.time + event.duration); event.releaseOffset = delta;
    if (Math.abs(delta) <= DIFFICULTIES[difficulty].release) {
      holding[direction] = null; holdsCompleted++; completeEvent(event, event.headKind || 'good');
      lastJudge = 'release'; lastOffset = delta; padFlash[direction] = performance.now();
      effects.push({ at: performance.now(), lane: direction, bad: false, life: 320 }); showVerdict('отпущено', 'good'); tone(event.headKind || 'good'); updateHud(true); return true;
    }
    breakHold(event, delta > 0); updateHud(true); return false;
  }
  function strike(direction, forcedTime = null) {
    direction = Number(direction);
    if (state !== 'play' || destroyed || direction < 0 || direction > 3 || direction % 1 !== 0) return false;
    const time = forcedTime == null ? clock() : Number(forcedTime); if (!Number.isFinite(time)) return false;
    held[direction] = true; setPressed(direction, true); padFlash[direction] = performance.now();
    if (holding[direction]) { showVerdict('держи', 'good'); return true; }
    const goodWindow = DIFFICULTIES[difficulty].good;
    let same = null; let sameDistance = Infinity; let any = null; let anyDistance = Infinity;
    for (let index = Math.max(0, cursor - 1); index < events.length; index++) {
      const event = events[index]; if (event.state !== 'pending') continue;
      const distance = Math.abs(time - event.time);
      if (distance <= goodWindow) {
        if (distance < anyDistance) { any = event; anyDistance = distance; }
        if (event.direction === direction && distance < sameDistance) { same = event; sameDistance = distance; }
      }
      if (event.time > time + goodWindow) break;
    }
    if (!same) {
      combo = 0;
      if (any) { wrong++; lastJudge = 'wrong'; lastOffset = time - any.time; showVerdict('не та дорожка', 'wrong'); }
      else { empty++; lastJudge = 'empty'; lastOffset = 0; showVerdict('без события', 'empty'); }
      effects.push({ at: performance.now(), lane: direction, bad: true, life: 180 }); tone('wrong'); updateHud(true); return false;
    }
    const event = same; const offset = time - event.time; const kind = sameDistance <= DIFFICULTIES[difficulty].perfect ? 'perfect' : 'good';
    event.offset = offset; event.headKind = kind; offsetSum += offset; offsetAbsSum += Math.abs(offset); offsetCount++;
    lastJudge = kind; lastOffset = offset; padFlash[direction] = performance.now();
    effects.push({ at: performance.now(), lane: direction, bad: false, life: kind === 'perfect' ? 400 : 300 });
    if (event.duration > 0) {
      event.state = 'holding'; holding[direction] = event; score += 150 * multiplier(); showVerdict('держи', kind);
    } else {
      completeEvent(event, kind); showVerdict(kind === 'perfect' ? 'в точку' : 'хорошо', kind);
    }
    tone(kind); updateHud(true); return true;
  }
  function runAutoPlayer(now) {
    if (!autoPlayer) return;
    for (let lane = 0; lane < 4; lane++) {
      const event = holding[lane];
      if (event && !held[lane] && now < event.time + event.duration) held[lane] = true;
      if (event && now >= event.time + event.duration - 0.004) release(lane);
    }
    for (let index = cursor; index < events.length; index++) {
      const event = events[index]; if (event.time > now + 0.004) break;
      if (event.state === 'pending' && now >= event.time - 0.004) strike(event.direction);
    }
  }
  function update() {
    const now = clock();
    for (let lane = 0; lane < 4; lane++) {
      const event = holding[lane]; if (event && now > event.time + event.duration + DIFFICULTIES[difficulty].release) breakHold(event, true);
    }
    advanceCursor();
    while (cursor < events.length && events[cursor].state === 'pending' && now > events[cursor].time + DIFFICULTIES[difficulty].good) {
      const event = events[cursor]; event.state = 'miss'; misses++; combo = 0; lastJudge = 'miss'; lastOffset = now - event.time;
      const group = groups[event.group]; if (group) group.failed = true;
      effects.push({ at: performance.now(), lane: event.direction, bad: true, life: 230 }); advanceCursor();
    }
    runAutoPlayer(now);
    while (drawCursor < events.length) {
      const event = events[drawCursor];
      if (event.state === 'holding' || event.state === 'pending' || event.time + event.duration >= now - 0.4) break;
      drawCursor++;
    }
    if (Player.audio.ended && state === 'play') finish(true);
  }

  /* ---------- Цикл ---------- */
  function loop(now) {
    raf = requestAnimationFrame(loop); const rawDelta = Math.max(0, now - lastFrame); lastFrame = now;
    if (rawDelta < 250) { frameTotal += rawDelta; frameCount++; if (rawDelta > frameMax) frameMax = rawDelta; }
    fpsFrames++; if (now - fpsAt >= 500) { fps = Math.round(fpsFrames * 1000 / (now - fpsAt)); fpsFrames = 0; fpsAt = now; }
    if (state === 'countdown') {
      const left = countdownEnd - now; const value = Math.max(1, Math.ceil(left / 1000));
      if (value !== countdownValue) { countdownValue = value; text('count', value); }
      if (left <= 0) {
        setState('play'); drawTotal = drawCount = drawMax = frameTotal = frameCount = frameMax = 0; fps = fpsFrames = 0; fpsAt = performance.now(); Player.play();
        if (AudioFX.ctx && AudioFX.ctx.resume) AudioFX.ctx.resume().catch(() => {});
      }
    } else if (state === 'play') update();
    draw(now); updateHud(false);
  }
  function startLoop() { if (raf || destroyed || document.hidden) return; lastFrame = performance.now(); fpsAt = performance.now(); fpsFrames = 0; raf = requestAnimationFrame(loop); }
  function stopLoop() { if (!raf) return; cancelAnimationFrame(raf); raf = 0; }

  /* ---------- Калибровка ---------- */
  let calibrationReturnState = 'title';
  const calibrator = new PulseCalibration(overlay, {
    context: () => AudioFX.ctx, current: () => calibration,
    apply(value) {
      calibration = clamp(Number(value) || 0, -200, 200); const slider = $(root, 'calibration'); if (slider) slider.value = String(calibration);
      text('offset', calibration + ' мс'); try { localStorage.setItem('zg.pulse.offset', String(calibration)); } catch {}
    },
    close() {
      if (destroyed || state !== 'calibrate') return;
      const back = calibrationReturnState === 'play' || calibrationReturnState === 'countdown' ? 'pause' : calibrationReturnState; setState(back);
    },
  });
  function openCalibration() {
    if (destroyed || state === 'calibrate') return; if (state === 'play' || state === 'countdown') pause(); calibrationReturnState = state; setState('calibrate'); calibrator.open();
  }

  /* ---------- Ввод ---------- */
  function eventClock(event) {
    const current = clock(); const stamp = Number(event && event.timeStamp); const queued = (performance.now() - stamp) / 1000;
    return Number.isFinite(queued) && queued > 0 && queued < 0.25 ? current - queued : current;
  }
  function setPressed(direction, value) {
    pressed[direction] = value;
    for (const button of [...padEls, ...directionButtons]) if (Number(button.dataset.dir) === direction) button.classList.toggle('pressed', value);
  }
  function onDirectionPointer(event) {
    const button = event.target.closest('[data-dir]'); if (!button || !root.contains(button) || state !== 'play') return;
    event.preventDefault(); event.stopPropagation(); strike(Number(button.dataset.dir), eventClock(event));
  }
  function onPointerRelease(event) {
    const button = event.target.closest && event.target.closest('[data-dir]');
    if (button && root.contains(button)) { event.preventDefault(); release(Number(button.dataset.dir), eventClock(event)); return; }
    for (let lane = 0; lane < 4; lane++) if (holding[lane] && held[lane]) release(lane, eventClock(event));
  }
  function onClick(event) {
    const difficultyButton = event.target.closest('button[data-difficulty]'); if (difficultyButton && root.contains(difficultyButton)) { chooseDifficulty(difficultyButton.dataset.difficulty); return; }
    const button = event.target.closest('[data-pg-action]'); if (!button || !root.contains(button)) return; const action = button.dataset.pgAction;
    if (action === 'start') { if (Player.current) begin(); else if (window.App && App.navigate) App.navigate('wave'); }
    else if (action === 'restart') restart(); else if (action === 'resume') resume();
    else if (action === 'pause') { if (state === 'pause') resume(); else pause(); }
    else if (action === 'title') showTitle(); else if (action === 'finish') finish(false);
    else if (action === 'music') { if (window.App && App.navigate) App.navigate('wave'); }
    else if (action === 'calibrate') openCalibration();
    else if (action.startsWith('calibration-') && action !== 'calibration-tap') calibrator.handle(action);
    else if (action === 'sfx') toggleSfx(button); else if (action === 'check') toggleCheck(button);
  }
  function onCalibrationPointer(event) {
    if (state !== 'calibrate' || !event.target.closest('[data-pg-action="calibration-tap"]')) return;
    event.preventDefault(); event.stopImmediatePropagation(); calibrator.tap(event.timeStamp);
  }
  function laneForCode(code) {
    if (code === 'KeyD' || code === 'ArrowLeft') return 0; if (code === 'KeyF' || code === 'ArrowDown') return 1;
    if (code === 'KeyJ' || code === 'ArrowUp') return 2; if (code === 'KeyK' || code === 'ArrowRight') return 3; return -1;
  }
  function onKeyDown(event) {
    if (event.target instanceof Element && event.target.closest('input, textarea, [contenteditable]')) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (state === 'calibrate') { event.preventDefault(); event.stopImmediatePropagation(); calibrator.keyDown(event); return; }
    const code = event.code; const lane = laneForCode(code);
    if (lane < 0 && !['KeyC', 'KeyP', 'KeyV', 'Escape', 'Enter'].includes(code)) return;
    event.preventDefault(); event.stopImmediatePropagation(); if (event.repeat) return;
    if (lane >= 0) { if (state === 'play') strike(lane, eventClock(event)); return; }
    if (code === 'KeyC') { openCalibration(); return; } if (code === 'KeyV') { toggleCheck(root.querySelector('[data-pg-action="check"]')); return; }
    if (code === 'KeyP' || code === 'Escape') { if (state === 'pause') resume(); else pause(); return; }
    if (code === 'Enter') { if (state === 'title') begin(); else if (state === 'refused') showTitle(); else if (state === 'pause') resume(); else if (state === 'result') restart(); }
  }
  function onKeyUp(event) { const lane = laneForCode(event.code); if (lane >= 0) release(lane, eventClock(event)); }
  function toggleSfx(button) { sfxEnabled = !sfxEnabled; try { localStorage.setItem('zg.pulse.sfx', sfxEnabled ? '1' : '0'); } catch {} if (button) button.setAttribute('aria-pressed', String(sfxEnabled)); }
  function toggleCheck(button) {
    checkEnabled = !checkEnabled; try { localStorage.setItem('zg.rhythm.check', checkEnabled ? '1' : '0'); } catch {}
    const target = button || root.querySelector('[data-pg-action="check"]'); if (target) target.setAttribute('aria-pressed', String(checkEnabled)); updateHud(true); draw(performance.now());
  }
  function chooseDifficulty(id) {
    if (!DIFFICULTIES[id] || id === difficulty || !['title', 'result'].includes(state)) return;
    difficulty = id; try { localStorage.setItem('zg.rhythm.difficulty', id); } catch {}
    session++; clearInputs(); resetStats(0); resize(true); refreshDifficultyLabels(); setState('title');
  }
  function updateTrack() {
    const current = Player.current; const title = current && current.title || 'Песня не выбрана'; const artist = current ? artistsText(current.artists) : 'Включите музыку перед игрой';
    text('track', title); text('sideTrack', title); text('artist', artist); text('sideArtist', artist);
    const src = current ? coverUrl(current, 300) : '';
    for (const key of ['cover', 'sideCover']) { const image = element(key); if (image && image.getAttribute('src') !== src) { if (src) image.src = src; else image.removeAttribute('src'); } }
  }
  function onTrackEvent() {
    const id = String(Player.current && Player.current.id || ''); if (id === activeTrackId) { updateTrack(); return; }
    const interrupted = ['prepare', 'countdown', 'play', 'pause'].includes(state); activeTrackId = id; session++;
    analysis = null; curves = null; visualCurves = null; fluxSmooth = null; events = []; groups = []; thresholds = [0, 0, 0, 0]; thresholdRanges = [[0, 0], [0, 0], [0, 0], [0, 0]];
    clearInputs(); resetStats(0); updateTrack(); refreshDifficultyLabels();
    if (interrupted) { refusal = 'Песня сменилась посреди игры. Счёт отменён: переносить события на другой звук нечестно.'; refusalTitle = 'Песня сменилась'; setState('refused'); }
    else {
      refusal = ''; setState('title'); const expected = id;
      if (Player.current) prepare().then(() => { if (activeTrackId === expected && state === 'title') setState('title'); }).catch((error) => { if (activeTrackId === expected) showRefusal(error); });
    }
  }
  function onStateEvent() { if (Player.audio.ended && state === 'play') { finish(true); return; } if (!Player.playing && state === 'play') pause(false); }
  function onSeekEvent() {
    if (internalSeek || !['play', 'countdown', 'pause'].includes(state)) return;
    session++; clearInputs(); refusal = 'Позиция песни изменена извне. Игра остановлена, чтобы не приписать нажатия другому месту звука.'; refusalTitle = 'Позиция изменилась'; Player.pause(); setState('refused');
  }
  function onVisibility() { if (document.hidden) { if (['play', 'countdown'].includes(state)) pause(true); stopLoop(); } else startLoop(); }
  function onWindowResizing() { cancelAnimationFrame(resizeRaf); resizeRaf = requestAnimationFrame(() => { resize(false); draw(performance.now()); }); }
  function onCalibrationInput(event) { calibration = clamp(Number(event.target.value) || 0, -200, 200); text('offset', calibration + ' мс'); }
  function onCalibrationChange() { try { localStorage.setItem('zg.pulse.offset', String(calibration)); } catch {} }

  const resizeObserver = new ResizeObserver(onWindowResizing); resizeObserver.observe(stage);
  root.addEventListener('click', onClick); root.addEventListener('pointerdown', onDirectionPointer); root.addEventListener('pointerup', onPointerRelease); root.addEventListener('pointercancel', onPointerRelease);
  overlay.addEventListener('pointerdown', onCalibrationPointer);
  window.addEventListener('keydown', onKeyDown, true); window.addEventListener('keyup', onKeyUp, true); window.addEventListener('pointerup', onPointerRelease, true);
  window.addEventListener('zg:window-resizing', onWindowResizing); document.addEventListener('visibilitychange', onVisibility);
  Player.events.addEventListener('track', onTrackEvent); Player.events.addEventListener('state', onStateEvent); Player.events.addEventListener('seek', onSeekEvent);
  const calibrationInput = $(root, 'calibration'); calibrationInput.addEventListener('input', onCalibrationInput); calibrationInput.addEventListener('change', onCalibrationChange);

  updateTrack(); resize(true); for (let lane = 0; lane < 4; lane++) sprites[lane] = makeSprite(lane); setState('title');
  if (Player.current && Player.audio.src) prepare().then(() => { if (state === 'title') setState('title'); }).catch(showRefusal);

  const api = {
    get state() { return state; },
    start: begin, restart, pause, resume, finish, strike, release,
    setDifficulty: chooseDifficulty,
    setAutoPlay(value) { autoPlayer = Boolean(value); if (!autoPlayer) clearInputs(); return autoPlayer; },
    resetPerformance() {
      drawTotal = drawCount = drawMax = frameTotal = frameCount = frameMax = 0;
      fps = fpsFrames = 0; fpsAt = lastFrame = performance.now(); return true;
    },
    setCheck(value) { if (Boolean(value) !== checkEnabled) toggleCheck(); },
    setThreshold(value) { forcedThreshold = Number(value) > 0 ? Number(value) : 0; rebuildChart(); resetStats(0); refreshDifficultyLabels(); return events.length; },
    seekForTest(value) {
      if (state !== 'play') return false; const time = clamp(Number(value) || 0, 0, Math.max(0, analysis.duration - 0.25));
      internalSeek = true; try { Player.seek(time); } finally { internalSeek = false; } resetStats(time); return clock();
    },
    openCalibration, calibrationTap: (time) => calibrator.tap(Number(time)), finishCalibration: () => calibrator.finish(),
    events: () => events.map((event) => ({ ...event })),
    band(index) { return curves && curves[index]; },
    sampleAt(time) { return analysis ? { bands: curves.map((curve) => sampleCurve(curve, time)), flux: sampleCurve(analysis.flux, time) } : null; },
    metrics: () => {
      const directions = [0, 0, 0, 0]; for (const event of events) directions[event.direction]++;
      return {
        state, result: root.dataset.result || null, fps, score: Math.round(score), combo, maxCombo,
        hits, perfect, good, misses, wrong, empty, holdsCompleted, holdsBroken, linksCompleted,
        accuracy: accuracy(), resultDue, lastJudge, lastOffset, calibration, difficulty,
        threshold: thresholds[3] || 0, thresholds: [...thresholds], thresholdRanges: thresholdRanges.map((range) => [...range]),
        eventsTotal: events.length, eventsPerMinute: analysis ? Math.round(events.length / Math.max(1e-6, analysis.duration / 60) * 10) / 10 : 0,
        directions, activeLanes: activeLaneCount(), holdsTotal: holdsTotal(), linksTotal: linksTotal(),
        trackTime: rawTime(), gameTime: clock(), playing: Player.playing, playbackRate: Player.audio.playbackRate,
        refusal, refusalTitle, analysisReady: Boolean(analysis), analysisFrames: analysis ? analysis.frames : 0,
        analysisDuration: analysis ? analysis.duration : 0, decodedDuration: analysis ? analysis.decodedDuration || analysis.duration : 0,
        audioDuration: Player.audio.duration || 0, drawAvg: drawCount ? drawTotal / drawCount : 0, drawMax, drawCount,
        frameAvg: frameCount ? frameTotal / frameCount : 0, frameMax, frameCount,
        outputLatency: outputLatency(), check: checkEnabled, autoPlayer, noiseFactor: NOISE_FACTOR,
        calibrationMode: calibrator.metrics(),
      };
    },
  };
  window.__rhythmGameTest = api;
  return {
    ...api,
    destroy() {
      if (destroyed) return; destroyed = true; session++; if (['play', 'countdown'].includes(state)) Player.pause();
      stopLoop(); cancelAnimationFrame(resizeRaf); resizeObserver.disconnect(); calibrator.destroy(); clearTimeout(verdictTimer);
      if (analysisWorker) { try { analysisWorker.terminate(); } catch {} analysisWorker = null; }
      for (const oscillator of tones) { try { oscillator.stop(); } catch {} try { oscillator.disconnect(); } catch {} } tones.clear();
      root.removeEventListener('click', onClick); root.removeEventListener('pointerdown', onDirectionPointer); root.removeEventListener('pointerup', onPointerRelease); root.removeEventListener('pointercancel', onPointerRelease);
      overlay.removeEventListener('pointerdown', onCalibrationPointer); window.removeEventListener('keydown', onKeyDown, true); window.removeEventListener('keyup', onKeyUp, true); window.removeEventListener('pointerup', onPointerRelease, true);
      window.removeEventListener('zg:window-resizing', onWindowResizing); document.removeEventListener('visibilitychange', onVisibility);
      Player.events.removeEventListener('track', onTrackEvent); Player.events.removeEventListener('state', onStateEvent); Player.events.removeEventListener('seek', onSeekEvent);
      calibrationInput.removeEventListener('input', onCalibrationInput); calibrationInput.removeEventListener('change', onCalibrationChange);
      if (window.__rhythmGameTest === api) delete window.__rhythmGameTest;
    },
  };
}
