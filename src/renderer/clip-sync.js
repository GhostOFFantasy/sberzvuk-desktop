'use strict';
/* Математика автосинхронизации клипа: общая шкала времени, подтверждение кандидатов и фильтр дрейфа.
   Не обращается к DOM, сети или аудио — отдельно проверяется синтетическими последовательностями. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ClipSync = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  const VERSION = 2;
  const DEAD_ZONE = 0.065;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const finite = (x) => typeof x === 'number' && Number.isFinite(x);
  const validRate = (r) => finite(r) && r >= 0.97 && r <= 1.03;

  function median(values) {
    const a = values.filter(finite).slice().sort((x, y) => x - y);
    if (!a.length) return NaN;
    const m = a.length >> 1;
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  }

  function weightedMedian(items, value, weight) {
    const a = items.slice().sort((x, y) => value(x) - value(y));
    const total = a.reduce((s, x) => s + Math.max(0, weight(x)), 0);
    if (!a.length || total <= 0) return NaN;
    let acc = 0;
    for (const x of a) {
      acc += Math.max(0, weight(x));
      if (acc >= total / 2) return value(x);
    }
    return value(a[a.length - 1]);
  }

  /** Точки [мс эпохи, секунды плеера] → положение на общей шкале, скорость и ошибку регрессии. */
  function fitAt(points, at, expectedRate = 1) {
    const p = (points || []).filter((x) => Array.isArray(x) && finite(x[0]) && finite(x[1])).sort((a, b) => a[0] - b[0]);
    if (!p.length) return null;
    const rate0 = validRate(expectedRate) ? expectedRate : 1;
    if (p.length === 1) return { value: p[0][1] + ((at - p[0][0]) / 1000) * rate0, rate: rate0, error: 0, n: 1 };
    const xy = p.map((x) => [(x[0] - at) / 1000, x[1]]);
    const mx = xy.reduce((s, x) => s + x[0], 0) / xy.length;
    const my = xy.reduce((s, x) => s + x[1], 0) / xy.length;
    let xx = 0;
    let xySum = 0;
    for (const x of xy) {
      xx += (x[0] - mx) ** 2;
      xySum += (x[0] - mx) * (x[1] - my);
    }
    let rate = xx > 1e-6 ? xySum / xx : rate0;
    // Скачок времени при перемотке/буферизации не должен превращаться в другую скорость.
    if (!(rate > rate0 * 0.85 && rate < rate0 * 1.15)) rate = rate0;
    const intercept = median(xy.map((x) => x[1] - rate * x[0]));
    const error = median(xy.map((x) => Math.abs(x[1] - (intercept + rate * x[0]))));
    return { value: intercept, rate, error, n: p.length };
  }

  // Зафиксированный темп даёт начальную привязку. На удалённых окнах точнее
  // оценить его прямо по расстоянию между совпавшими музыкальными моментами.
  function anchors(shots) {
    const points = [], ambiguous = [];
    for (const s of shots || []) {
      if (!finite(s.v)) continue;
      const cs = (s.cands || []).filter(c => finite(c.off) && finite(c.score) && validRate(c.rate ?? 1))
        .sort((a, b) => b.score - a.score);
      if (!cs.length || cs[0].score < 0.46) continue;
      // Сравниваем центры окон. Небольшая ошибка оценки темпа внутри двух
      // секунд не должна умножаться на всю длительность трека.
      const v = s.v + (s.seconds || 0) / 2;
      const candidates = cs.filter(c => c.score >= 0.46 && cs[0].score - c.score <= 0.08).map(c => {
        const rate = c.rate ?? 1;
        return { v, t: (v - c.off) / rate, rate, score: c.score, margin: cs[0].score - (cs[1]?.score || 0) };
      }).filter(p => p.t >= 0);
      if (candidates.length === 1 && candidates[0].margin >= 0.085 && candidates[0].score >= 0.55) {
        points.push(candidates[0]);
      } else if (candidates.length) ambiguous.push(candidates);
    }
    if (points.length < 2) return points.sort((a, b) => a.v - b.v);
    // Повтор припева может подтвердить однозначное место, но не создаёт
    // свою привязку. Проверяем все близкие по оценке варианты, а не только первый.
    const clear = points.slice();
    for (const cs of ambiguous) {
      const same = cs.filter(c => clear.some(p => Math.abs(p.v - c.v) >= 6 &&
        Math.abs((p.v - p.t) - (c.v - c.t)) <= 0.055 && Math.abs(p.rate - c.rate) <= 0.011));
      if (same.length === 1) points.push({ ...same[0], confirmedByNeighbour: true });
    }
    return points.sort((a, b) => a.v - b.v);
  }

  function line(points) {
    const slopes = [];
    for (const a of points) for (const b of points) {
      if (b.t - a.t >= 6) slopes.push((b.v - a.v) / (b.t - a.t));
    }
    if (!slopes.length) return null;
    let rate = median(slopes);
    // Сетка FFT имеет шаг 0,005. Шум на один шаг не отменяет совпадение
    // двух удалённых позиций. Для устойчивого темпа 1× оставляем ровно 1×.
    if (!validRate(rate) || Math.abs(median(points.map(p => p.rate)) - rate) > 0.0065) return null;
    const offsets = points.map(p => p.v - p.t);
    const range = Math.max(...offsets) - Math.min(...offsets);
    if (Math.abs(rate - 1) <= 0.00025 || (range <= 0.055 && Math.abs(rate - 1) <= 0.0045)) rate = 1;
    const offset = median(points.map(p => p.v - rate * p.t));
    const spread = Math.max(...points.map(p => Math.abs(p.v - rate * p.t - offset)));
    if (spread > 0.072 || Math.abs(offset) > 900) return null;
    return { offset, rate, spread };
  }

  function supported(points, fit) {
    if (points.length < 2 || points.every(p => p.confirmedByNeighbour)) return false;
    if (points.length > 2) return true;
    const [a, b] = points;
    // Не экстраполируем небольшой наклон двух соседних окон на целую песню.
    if (fit.rate !== 1 && b.t - a.t < 25) return false;
    if (a.score + b.score >= 1.45) return true;
    return a.score + b.score >= 1.21 && Math.min(a.score, b.score) >= 0.54 &&
      Math.max(a.margin, b.margin) >= 0.12 && b.t - a.t >= 10 && fit.rate === 1 && fit.spread <= 0.027;
  }

  // Сегменты разделяются только при подтверждении с обеих сторон.
  // Одиночный выброс на границе нельзя превратить в новую точку перемотки.
  function buildMap(shots) {
    const points = anchors(shots);
    // На стыке короткая реприза может повторять ту же долю. Разрешаем
    // только погрешность до четверти секунды, сам стык по-прежнему
    // должен быть подтверждён независимыми окнами с каждой стороны.
    if (points.length < 2 || points.some((p, i) => i && p.t < points[i - 1].t - 0.25)) return null;
    const groups = [];
    for (let i = 0; i < points.length;) {
      let end = i + 2;
      let fit = line(points.slice(i, end));
      if (!fit) return null;
      while (end < points.length) {
        const next = line(points.slice(i, end + 1));
        if (!next) break;
        fit = next;
        end++;
      }
      const group = points.slice(i, end);
      const independent = [];
      for (const p of group) {
        if (!independent.length || p.t - independent[independent.length - 1].t >= 6) independent.push(p);
      }
      if (!supported(independent, fit)) return null;
      const a = group[0].t, b = group[group.length - 1].t;
      const prev = groups[groups.length - 1];
      const start = prev ? (a + prev.last) / 2 : 0;
      fit.uncertainty = prev ? Math.abs(a - prev.last) / 2 : 0;
      fit.count = independent.length;
      if (prev) {
        const jump = start * (fit.rate - prev.rate) + fit.offset - prev.offset;
        if (Math.abs(jump) < 0.3 || Math.abs(jump) > 120) return null;
        // В клипе вырезан кусок песни. Скрываем его на время пропуска,
        // иначе на стыке пришлось бы проиграть один и тот же кадр дважды.
        if (jump < 0) {
          const gap = -jump / (prev.rate + fit.rate);
          prev.until = start - gap;
          if (prev.until < prev.last || start + gap > a) return null;
          groups.push({ ...fit, start: start + gap, first: a, last: b });
        } else groups.push({ ...fit, start, first: a, last: b });
      } else groups.push({ ...fit, start, first: a, last: b });
      i = end;
    }
    const score = points.reduce((s, p) => s + p.score, 0) / points.length;
    return {
      offset: groups[0].offset, rate: groups[0].rate, score, n: groups.reduce((n, s) => n + s.count, 0),
      spread: Math.max(...groups.map(g => g.spread)),
      confidence: Math.min(0.98, score * 0.8 + 0.06 * Math.min(3, points.length)),
      by: groups.length > 1 ? 'sections' : 'fit', sections: groups,
    };
  }

  function sectionAt(model, t) {
    let section = model;
    if (Array.isArray(model?.sections)) for (const s of model.sections) {
      if (!finite(s.start) || s.start > t) break;
      if (validRate(s.rate) && finite(s.offset)) section = s;
    }
    return section;
  }

  function position(model, t) {
    const s = sectionAt(model, t);
    if (finite(s?.until) && t >= s.until) return -1;
    return t * (s?.rate || 1) + (s?.offset || 0);
  }

  // Пересекаем участки монтажа с реальными границами видео и песни.
  // Действие всегда указывает время в песне, даже при отрицательном сдвиге.
  function videoGap(model, time, videoEnd, trackEnd) {
    const now = position(model, time);
    if (now >= 0 && now < videoEnd) return null;
    const starts = [0];
    if (Array.isArray(model.sections)) for (const s of model.sections) {
      if (finite(s.start) && s.start > starts[starts.length - 1] && s.start < trackEnd) starts.push(s.start);
    }
    let first = null;
    for (let i = 0; i < starts.length; ++i) {
      const start = starts[i], s = sectionAt(model, start);
      const rate = s.rate || 1, off = s.offset || 0;
      const from = Math.max(start, -off / rate);
      const to = Math.min(starts[i + 1] ?? trackEnd, finite(s.until) ? s.until : Infinity, (videoEnd - off) / rate);
      if (!(to > from)) continue;
      // Округление времени аудиодекодером не должно вернуть нас в разрыв.
      const target = from === 0 ? 0 : from + Math.min(.01, (to - from) / 2);
      if (from > time) return { kind: first == null ? 'before' : 'between', time: target };
      if (first == null) first = target;
    }
    return first == null ? { kind: 'none', time: null } : { kind: 'after', time: first };
  }

  function reliableShort(shot) {
    const scores = (shot.cands || []).map(c => c.score).sort((a, b) => b - a);
    return scores[0] >= 0.60 && scores[0] - (scores[1] || 0) >= 0.10;
  }

  // Рассчитываем план в координатах видео. При длинных сюжетных вставках
  // вторую половину песни бессмысленно искать в пределах длительности аудио.
  function probePlan(T, D, current) {
    const duration = D || T;
    if (!(duration > 0)) return [null];
    const long = T > 0 && D > T * 1.65;
    const edited = T > 0 && D > T * 1.12;
    const fractions = long ? [0.36, 0.84, 0.68, 0.43, 0.90, 0.655, 0.53, 0.75]
      : edited ? [0.25, 0.66, 0.46, 0.75, 0.18, 0.57] : [0.28, 0.72, 0.50, 0.17];
    const plan = [];
    if (!edited && current > 20 && current < duration - 12) {
      plan.push(null);
      fractions.sort((a, b) => Math.abs(b * duration - current) - Math.abs(a * duration - current));
    }
    for (const f of fractions) {
      const t = f * duration;
      if (t <= duration - 4 && plan.every(x => Math.abs((x ?? current) - t) >= 6)) plan.push(t);
    }
    return plan.length ? plan : [null];
  }

  // При конфликте собираем независимое подтверждение рядом с каждым
  // музыкальным участком. Это сокращает число попаданий в диалоги.
  function nextProbe(shots, T, D, used) {
    // Подтверждение по слабому припеву улучшает расчёт линии, но не
    // отменяет поиск второго самостоятельного замера для каждого участка.
    const pts = anchors(shots).filter(p => !p.confirmedByNeighbour);
    if (pts.length < 2 || !D || !T) return null;
    const available = v => v > 2 && v < D - 4 && used.every(x => Math.abs(v - x) >= 6);
    const isolated = pts.filter(p => !pts.some(b => Math.abs(b.v - p.v) >= 6 &&
      Math.abs((p.v - p.t) - (b.v - b.t)) < 0.12));
    if (!isolated.length || line(pts)) return null;
    // Сначала ищем пропущенную главу внутри очень длинной сюжетной паузы.
    if (pts.length === 2 && used.length === 2 && Math.abs((pts[1].v - pts[1].t) - (pts[0].v - pts[0].t)) > 120) return null;
    for (const p of isolated) {
      const i = pts.indexOf(p);
      const direction = i < pts.length - 1 ? 1 : -1;
      const room = Math.abs(pts[i + direction].t - p.t);
      const preferred = room > 60 && direction > 0 ? Math.min(44, room * 0.54) : 12;
      for (const step of [preferred, -preferred, 12, -12, 23, -23]) {
        const t = p.t + direction * step;
        const v = p.v + direction * step - 1.3;
        if (t >= 3 && t < T - 4 && available(v)) return v;
      }
    }
    return null;
  }

  function resolve(shots) {
    const model = buildMap(shots);
    if (model) {
      // При двух замерах дрейф темпа легко спутать с монтажной склейкой.
      if (model.sections.some(s => s.count === 2 && Math.abs(s.rate - 1) > 0.0005)) return null;
      return model;
    }
    const clean = anchors(shots);
    if (clean.length >= 2) return null;
    // Для повторяющегося припева остаётся согласование нескольких кандидатов.
    return decide(shots.filter(s => s.seconds !== 2 || reliableShort(s)));
  }

  // Запись ведётся на номинальной скорости. Остановки после перемотки,
  // поздние сообщения и фрагменты с буферизацией не должны смещать привязку.
  function measurementClock(ticks, startMs, endMs) {
    const p = ticks.filter(x => finite(x[0]) && finite(x[1]) && x[0] >= startMs - 450 && x[0] <= endMs);
    const fit = fitAt(p, startMs);
    if (!fit || fit.n < 3 || fit.error > 0.06 || Math.abs(fit.rate - 1) > 0.047) return null;
    if (p.at(-1)[0] - p[0][0] < (endMs - startMs) * 0.55 || p.at(-1)[0] < endMs - 720) return null;
    const times = p.map(x => x[1] - (x[0] - startMs) / 1000);
    const value = median(times);
    if (median(times.map(t => Math.abs(t - value))) > 0.045) return null;
    return { ...fit, value };
  }

  // Две независимые проверки для обычного клипа. Добавляем точки по мере
  // необходимости, не превышая лимит для данной длины ролика.
  class Survey {
    constructor(T, D, current, fixed = null) {
      this.T = T;
      this.D = D;
      this.fixed = Array.isArray(fixed);
      this.queue = this.fixed ? fixed.slice() : probePlan(T, D, current);
      this.limit = this.fixed ? this.queue.length : T && D > T * 1.65 ? 10 : T && D > T * 1.12 ? 7 : 5;
      this.current = current;
      this.used = [];
      this.shots = [];
      this.result = null;
      this.long = false;
      this.refinements = 0;
    }
    next() {
      if (this.used.length >= this.limit || this.reordered) return null;
      let target = null;
      if (!this.fixed && this.result) {
        // Берём самую неопределённую склейку. Попадание в диалог
        // не аннулирует подтверждённые с обеих сторон участки.
        const cuts = this.result.sections || [];
        let largest = 5;
        for (let i = 1; i < cuts.length; i++) {
          const a = cuts[i - 1], b = cuts[i];
          if (!(b.uncertainty > largest)) continue;
          const middle = a.until ?? b.start;
          // При длинной сцене с диалогом проверяем четверти интервала:
          // у краёв музыки больше шансов, чем в середине паузы.
          const left = middle * a.rate + a.offset;
          const right = b.start * b.rate + b.offset;
          const earlier = (a.last * a.rate + a.offset + left) / 2;
          const later = (right + b.first * b.rate + b.offset) / 2;
          const variants = right - left > 30 && b.uncertainty > 12
            ? [earlier, later, left, right]
            : [left, right, earlier, later];
          const probe = variants.map(v => v - 1.35).find(v => this.used.every(u => Math.abs(v - u) >= 5));
          if (probe == null) continue;
          largest = b.uncertainty;
          target = probe;
        }
        if (target == null || this.refinements >= 2) return null;
        this.refinements++;
      } else if (this.result) return null;
      else if (!this.fixed) target = nextProbe(this.shots, this.T, this.D, this.used);
      if (target == null) {
        do {
          if (!this.queue.length) return null;
          target = this.queue.shift();
        } while (!this.fixed && this.used.some(v => Math.abs(v - target) < 6));
      }
      const seconds = this.long && !this.result ? 4 : 2;
      this.used.push(target ?? this.current);
      return { target, seconds, index: this.used.length, limit: this.limit, refine: Boolean(this.result) };
    }
    add(shot) {
      this.shots.push(shot);
      const top = Math.max(0, ...shot.cands.map(c => c.score));
      // При тишине или диалоге меняем место. Для похожих припевов удлиняем окно.
      this.long = top >= 0.32 && !reliableShort(shot) && shot.seconds === 2;
      const clear = anchors(this.shots).filter(p => !p.confirmedByNeighbour && p.margin >= 0.10);
      if (!this.fixed && clear.length >= 3 && clear.some((p, i) => i && p.t + 3 < clear[i - 1].t)) {
        this.result = null;
        this.reordered = true;
        return;
      }
      const fit = resolve(this.shots);
      if (!fit) {
        if (this.result && anchors([shot]).length) this.result = null;
        return;
      }
      if (!this.fixed && fit.sections?.length === 1 && this.T > 40) {
        const s = fit.sections[0];
        if (s.last - s.first < Math.min(35, this.T * 0.26)) return;
        if (this.D > this.T * 1.35 && (s.first > this.T * 0.36 || s.last < this.T * 0.64)) return;
      }
      this.result = fit;
    }
  }

  /** Согласование разных музыкальных фрагментов; одиночный аккорд или припев результата не даёт. */
  function decide(shots) {
    const items = [];
    const clear = anchors(shots);
    (shots || []).forEach((s, k) => {
      for (const c of s.cands || []) {
        if (finite(c.off) && c.score >= 0.32 && validRate(c.rate == null ? 1 : c.rate)) {
          items.push({ k, at: finite(s.v) ? s.v : k * 20, off: c.off, rate: c.rate == null ? 1 : c.rate, score: c.score });
        }
      }
    });
    const clusters = [];
    for (const anchor of items) {
      const best = new Map();
      for (const it of items) {
        if (Math.abs(it.off - anchor.off) > 0.13 || Math.abs(it.rate - anchor.rate) > 0.0025) continue;
        const old = best.get(it.k);
        if (!old || old.score < it.score) best.set(it.k, it);
      }
      const members = [...best.values()];
      // Два замера одного и того же места — не независимое подтверждение.
      const distinct = members.filter((x, i) => members.findIndex((y) => Math.abs(y.at - x.at) < 6) === i);
      const sum = distinct.reduce((s, x) => s + x.score, 0);
      if (!sum) continue;
      clusters.push({
        n: distinct.length,
        sum,
        mean: sum / distinct.length,
        offset: weightedMedian(distinct, (x) => x.off, (x) => x.score),
        rate: median(distinct.map((x) => x.rate)),
        spread: Math.max(...distinct.map((x) => x.off)) - Math.min(...distinct.map((x) => x.off)),
        members: distinct,
      });
    }
    clusters.sort((a, b) => b.sum - a.sum || a.spread - b.spread);
    const best = clusters.find((x) => x.n >= 2);
    if (!best) return null;
    const rival = clusters.find((x) => Math.abs(x.offset - best.offset) > 0.3 || Math.abs(x.rate - best.rate) > 0.004);
    const margin = rival ? best.sum - rival.sum : best.sum;
    // Два очень чистых разных фрагмента достаточно; в остальных случаях слушаем третий.
    const strong = best.n >= 3 || (best.sum >= 1.45 && best.spread <= 0.04 && margin >= 0.45);
    if (!strong || best.sum < 0.95 || margin < 0.18 || best.spread > 0.18) return null;
    if (clear.some(p => Math.abs(p.v - (p.t * best.rate + best.offset)) > 0.20)) return null;
    const confidence = clamp((best.mean / 0.75) * 0.55 + Math.min(3, best.n) * 0.1 + clamp(margin / 0.5, 0, 1) * 0.15, 0, 0.99);
    return {
      offset: best.offset,
      rate: best.rate,
      score: best.mean,
      confidence,
      spread: best.spread,
      n: best.n,
      by: `agree${best.n}`,
    };
  }

  /** Медиана и согласованные подтверждения: одиночный скачок сообщения не приводит к коррекции. */
  class DriftFilter {
    constructor() {
      this.samples = [];
      this.pending = null;
    }
    reset() {
      this.samples.length = 0;
      this.pending = null;
    }
    push(value, at, valid = true) {
      if (!valid || !finite(value)) {
        this.reset();
        return null;
      }
      this.samples = this.samples.filter((x) => at - x.at <= 1000 && Math.abs(x.value - value) < 0.4);
      this.samples.push({ value, at });
      if (this.samples.length > 7) this.samples.shift();
      if (this.samples.length < 4) return null;
      const drift = median(this.samples.map((x) => x.value));
      const deviation = median(this.samples.map((x) => Math.abs(x.value - drift)));
      if (deviation > 0.075) {
        this.pending = null;
        return null;
      }
      const p = this.pending;
      if (p && Math.sign(p.drift) === Math.sign(drift) && Math.abs(p.drift - drift) < 0.12) {
        p.n++;
        p.drift = median([p.drift, drift]);
      } else this.pending = { drift, n: 1 };
      if (this.pending.n < 3) return null;
      const out = this.pending.drift;
      this.pending = null;
      return { drift, deviation, samples: this.samples.length };
    }
  }

  // После холодной перемотки YouTube иногда начинает отсчёт с уже устаревшей
  // позиции. Учитываем только свежие сообщения с идущими часами плеера.
  function lateSeek(ticks, now, since, expected, rate = 1) {
    const from = Math.max(since, now - 800);
    const p = ticks.filter(([at, v]) => at > from && at <= now && finite(v));
    if (p.length < 3 || now - p.at(-1)[0] > 340) return false;
    const dt = (p.at(-1)[0] - p[0][0]) / 1000;
    if (dt < 0.24 || Math.abs((p.at(-1)[1] - p[0][1]) / dt - rate) > 0.08) return false;
    const errors = p.map(([at, v]) => v + (now - at) * rate / 1000 - expected);
    return Math.max(...errors) < -0.145 && Math.max(...errors) - Math.min(...errors) < 0.04;
  }

  // Закладываем в следующую команду лишь устойчивую задержку этого плеера.
  // Остаточное отставание складывается с применённым упреждением.
  function seekLead(applied, { drift, deviation }) {
    if (!finite(drift) || !finite(deviation) || deviation > 0.018) return applied;
    const lag = applied - drift;
    if (lag > 0.125 || lag < -0.025) return applied;
    return clamp(lag, 0, 0.095);
  }

  /** Скорость меняется только на незаметные 5 %, и лишь когда плеер подтвердил такую возможность. */
  function correction(drift, { fineRate = false } = {}) {
    const ad = Math.abs(drift);
    if (ad < DEAD_ZONE) return { kind: 'none' };
    if (fineRate && ad <= 0.4) {
      const delta = 0.05;
      return { kind: 'rate', rate: drift > 0 ? 1 - delta : 1 + delta, ms: clamp((ad / delta) * 1000, 1000, 6500) };
    }
    // Без подтверждённой микроскорости небольшую ошибку оставляем в мёртвой зоне,
    // а заметную исправляем редкой перемоткой вместо слышимых ×0,75 / ×1,25.
    if (ad < 0.24) return { kind: 'none' };
    return { kind: 'seek' };
  }

  function summarize(history) {
    const a = (history || []).map((x) => Math.abs(x.drift)).filter(finite).sort((x, y) => x - y);
    if (!a.length) return { samples: 0, medianMs: null, maxMs: null, p95Ms: null };
    return {
      samples: a.length,
      medianMs: Math.round(median(a) * 1000),
      maxMs: Math.round(a[a.length - 1] * 1000),
      p95Ms: Math.round(a[Math.min(a.length - 1, Math.floor(a.length * 0.95))] * 1000),
    };
  }

  function selfTest() {
    const results = [];
    const check = (name, ok, detail = '') => {
      results.push({ name, ok: Boolean(ok), detail });
      if (!ok) throw new Error(`${name}: ${detail}`);
    };
    const pts = Array.from({ length: 50 }, (_, i) => [1000000 + i * 200, 40 + i * 0.2 + (i === 9 ? 0.16 : 0)]);
    const fit = fitAt(pts, 1009800);
    check('timeline', Math.abs(fit.value - 49.8) < 0.025, JSON.stringify(fit));
    const shot = (v, off, score, rate = 1, wrong = null) => ({ v, cands: [{ off, score, rate }, ...(wrong == null ? [] : [{ off: wrong, score: score + 0.05, rate }])] });
    const known = decide([shot(35, 12.345, 0.76), shot(105, 12.35, 0.74)]);
    check('known-offset', known && Math.abs(known.offset - 12.345) < 0.005, JSON.stringify(known));
    const chorus = decide([shot(30, 8, 0.58, 1, 48), shot(90, 8.01, 0.61, 1, 88), shot(155, 7.995, 0.59, 1, 128)]);
    check('repeated-chorus', chorus && Math.abs(chorus.offset - 8) < 0.01 && chorus.n === 3, JSON.stringify(chorus));
    check('one-shot-rejected', decide([shot(30, 5, 0.95)]) === null);
    const mismatch = decide([shot(30, 5, 0.22), shot(90, 17, 0.25), shot(155, -4, 0.28)]);
    check('mismatch-rejected', mismatch === null, JSON.stringify(mismatch));
    const tempo = decide([shot(32, 4.5, 0.7, 1.008), shot(92, 4.505, 0.69, 1.008), shot(160, 4.495, 0.7, 1.008)]);
    check('tempo-drift', tempo && Math.abs(tempo.rate - 1.008) < 0.0001, JSON.stringify(tempo));
    const filter = new DriftFilter();
    [0.02, 0.025, 0.32, 0.021, 0.024, 0.022].forEach((x, i) => filter.push(x, i * 100));
    check('jitter-filter', !filter.pending || Math.abs(filter.pending.drift) < DEAD_ZONE, JSON.stringify(filter.pending));
    filter.push(0.7, 700);
    filter.push(0.7, 800, false);
    check('pause-reset', filter.samples.length === 0 && filter.pending === null);
    check('dead-zone', correction(0.064, { fineRate: true }).kind === 'none');
    check('no-audible-rate-jump', correction(0.2, { fineRate: false }).kind === 'none' && correction(-0.2, { fineRate: true }).rate === 1.05);
    check('confirmed-seek', correction(-0.5, { fineRate: false }).kind === 'seek');
    return { ok: true, version: VERSION, tests: results };
  }

  return { VERSION, DEAD_ZONE, median, fitAt, decide, buildMap, sectionAt, position, videoGap, reliableShort, probePlan, nextProbe, resolve, Survey, measurementClock, DriftFilter, seekLead, lateSeek, correction, summarize, selfTest };
});
