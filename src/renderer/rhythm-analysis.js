import {
  mixDown, findSparks, SAMPLE_RATE, HOP, MAX_HZ, FRAME_MS, clamp,
} from './wave-analysis.js';

export const RHYTHM_ANALYSIS_VERSION = 3;
export const RHYTHM_FFT_SIZE = 512;
export const SPARK_LEAD_MS = 37;
export const BAND_EDGES = [150, 500, 2000];
export const MIN_RISE_DB = 4.5;
export const MAX_RISE_DB = 24;

/* Четыре независимые полосы. Частотный анализ и часы совпадают с wave-analysis.js,
   поэтому компенсация окна проверяется на той же синтетической дорожке. */
export function bandCurves4(decoded, progress = () => {}) {
  const signal = mixDown(decoded, SAMPLE_RATE);
  const size = RHYTHM_FFT_SIZE;
  const hop = HOP;
  const bins = size / 2;
  const frames = Math.max(0, Math.floor((signal.length - size) / hop));
  const bands = Array.from({ length: 4 }, () => new Float32Array(frames));
  const flux = new Float32Array(frames);
  const previous = new Float32Array(bins);
  const rev = new Uint16Array(size);
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit; rev[i] = j;
  }
  const cos = new Float32Array(size / 2);
  const sin = new Float32Array(size / 2);
  for (let k = 0; k < size / 2; k++) {
    cos[k] = Math.cos(2 * Math.PI * k / size);
    sin[k] = Math.sin(2 * Math.PI * k / size);
  }
  const window = new Float32Array(size);
  for (let i = 0; i < size; i++) window[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (size - 1));
  const re = new Float32Array(size);
  const im = new Float32Array(size);
  for (let f = 0; f < frames; f++) {
    const start = f * hop;
    for (let i = 0; i < size; i++) { re[i] = signal[start + i] * window[i]; im[i] = 0; }
    for (let i = 0; i < size; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    for (let len = 2; len <= size; len <<= 1) {
      const half = len >> 1;
      const step = size / len;
      for (let i = 0; i < size; i += len) {
        for (let k = 0; k < half; k++) {
          const c = cos[k * step]; const s = sin[k * step];
          const a = i + k; const b = a + half;
          const tr = re[b] * c - im[b] * s;
          const ti = re[b] * s + im[b] * c;
          re[b] = re[a] - tr; im[b] = im[a] - ti;
          re[a] += tr; im[a] += ti;
        }
      }
    }
    const sums = [0, 0, 0, 0];
    let attack = 0;
    for (let k = 2; k < bins; k++) {
      const hz = k * SAMPLE_RATE / size;
      if (hz > MAX_HZ) break;
      const magnitude = Math.hypot(re[k], im[k]) / size;
      attack += Math.max(0, magnitude - previous[k]);
      previous[k] = magnitude;
      const band = hz < BAND_EDGES[0] ? 0 : hz < BAND_EDGES[1] ? 1 : hz < BAND_EDGES[2] ? 2 : 3;
      sums[band] += magnitude;
    }
    for (let band = 0; band < 4; band++) bands[band][f] = 20 * Math.log10(Math.max(sums[band], 1e-7));
    flux[f] = attack;
    if (f % 2000 === 0) progress(frames ? f / frames : 1, 'Считаем четыре полосы');
  }
  progress(1, 'Полосы готовы');
  return { version: RHYTHM_ANALYSIS_VERSION, duration: decoded.duration, frameMs: FRAME_MS, frames, bands, flux };
}

/* Локальный шум перед атакой: RMS изменений уровня за предыдущие ~0,5 с.
   Он не зависит от числа желаемых событий и не выбрасывает удары ради бюджета. */
export function noiseCurve(curve, radius = 43) {
  const out = new Float32Array(curve.length);
  let sum = 0;
  for (let f = 0; f < curve.length; f++) {
    const diff = f ? curve[f] - curve[f - 1] : 0;
    sum += diff * diff;
    if (f > radius) {
      const position = f - radius - 1;
      const old = position > 0 ? curve[position] - curve[position - 1] : 0;
      sum -= old * old;
    }
    out[f] = Math.sqrt(Math.max(0, sum) / Math.min(f + 1, radius + 1));
  }
  return out;
}

/* Все измеренные атаки выше локального порога сохраняются. Никакого ограничения
   количества событий в секунду, выбора по квоте или псевдослучайного разброса. */
export function findOnsets(curve, { noiseFactor = 3, minGapMs = 110, frameMs = FRAME_MS } = {}) {
  const candidates = findSparks(curve, { threshold: MIN_RISE_DB, minGapMs, frameMs });
  const noise = noiseCurve(curve);
  const found = [];
  for (const spark of candidates) {
    const noiseAt = noise[Math.max(0, spark.start - 8)] || 0;
    const threshold = clamp(MIN_RISE_DB + noiseAt * noiseFactor, MIN_RISE_DB, MAX_RISE_DB);
    if (spark.rise < threshold) continue;
    found.push({ ...spark, time: (spark.start * frameMs + SPARK_LEAD_MS) / 1000, threshold, noise: noiseAt });
  }
  return found;
}

/* Удержание существует, только если после атаки уровень действительно остаётся
   выше половины измеренного подъёма. Если следующая атака начинается раньше спада,
   остаётся короткое событие: пересекающихся удержаний в одной дорожке нет. */
export function withSustains(onsets, curve, frameMs = FRAME_MS) {
  const result = [];
  for (let index = 0; index < onsets.length; index++) {
    const onset = onsets[index];
    let floor = Infinity;
    for (let f = Math.max(0, onset.frame - 8); f < onset.frame; f++) floor = Math.min(floor, curve[f]);
    if (!Number.isFinite(floor)) floor = curve[onset.frame];
    let peak = curve[onset.frame];
    const peakEnd = Math.min(curve.length, onset.frame + 28);
    for (let f = onset.frame; f < peakEnd; f++) peak = Math.max(peak, curve[f]);
    const sustainLevel = floor + (peak - floor) * 0.78;
    let peakFrame = onset.frame;
    for (let f = onset.frame; f < peakEnd; f++) if (curve[f] >= peak) peakFrame = f;
    let endFrame = -1;
    for (let f = peakFrame + 1; f + 3 < curve.length; f++) {
      if (curve[f] < sustainLevel && curve[f + 1] < sustainLevel && curve[f + 2] < sustainLevel && curve[f + 3] < sustainLevel) {
        endFrame = f; break;
      }
    }
    let duration = 0;
    if (endFrame > onset.frame) {
      const endTime = (endFrame * frameMs + SPARK_LEAD_MS) / 1000;
      const next = onsets[index + 1];
      if (endTime - onset.time >= 0.42 && (!next || next.time >= endTime + 0.08)) duration = endTime - onset.time;
    }
    result.push({ ...onset, floor, peak, sustainLevel, endFrame: duration > 0 ? endFrame : -1, duration });
  }
  return result;
}

export function buildBandChart(curve, options = {}) {
  return withSustains(findOnsets(curve, options), curve, options.frameMs || FRAME_MS);
}

export function packRhythmAnalysis(analysis) {
  const round = (array) => Array.from(array, (value) => Math.round(value * 10) / 10);
  return {
    version: RHYTHM_ANALYSIS_VERSION,
    src: analysis.src || '', duration: analysis.duration, frameMs: analysis.frameMs,
    frames: analysis.frames, bands: analysis.bands.map(round),
    flux: Array.from(analysis.flux, (value) => Math.round(value * 1e5) / 1e5), at: Date.now(),
  };
}
export function unpackRhythmAnalysis(packed) {
  if (!packed || packed.version !== RHYTHM_ANALYSIS_VERSION || !Array.isArray(packed.bands) || packed.bands.length !== 4) return null;
  if (!packed.bands.every((band) => Array.isArray(band) && band.length === packed.frames)) return null;
  if (!Array.isArray(packed.flux) || packed.flux.length !== packed.frames) return null;
  return {
    version: packed.version, src: packed.src || '', duration: packed.duration,
    frameMs: packed.frameMs, frames: packed.frames,
    bands: packed.bands.map((band) => Float32Array.from(band)), flux: Float32Array.from(packed.flux),
  };
}
export { FRAME_MS };
