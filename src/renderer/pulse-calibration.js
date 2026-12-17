const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
};
const signed = (value) => `${value > 0 ? '+' : ''}${Math.round(value)}`;

export function calculateCalibration(current, samples) {
  if (!Array.isArray(samples) || samples.length < 6) return null;
  const center = median(samples);
  // Отбрасываем только случайные выбросы вокруг медианы, а не целую неудобную серию.
  const inliers = samples.filter((value) => Math.abs(value - center) <= 80);
  const error = median(inliers);
  return {
    offset: clamp(Math.round((current - error) / 5) * 5, -200, 200),
    error,
    samples: samples.length,
    spread: median(samples.map((value) => Math.abs(value - center))),
  };
}

/* Совмещённая звуковая и визуальная калибровка. Звук планируется на часах AudioContext,
   а момент нажатия сравнивается с ожидаемым временем именно слышимого удара. */
export class PulseCalibration {
  constructor(overlay, { context, current, apply, close }) {
    this.overlay = overlay;
    this.context = context;
    this.current = current;
    this.applyOffset = apply;
    this.closeRequest = close;
    this.active = false;
    this.phase = 'intro';
    this.samples = [];
    this.beats = [];
    this.proposal = null;
    this.sources = new Set();
    this.raf = 0;
    this.finishTimer = 0;
  }

  open() {
    this.clearRuntime();
    this.active = true;
    this.phase = 'intro';
    this.samples = [];
    this.proposal = null;
    this.render();
  }

  clearRuntime() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    clearTimeout(this.finishTimer);
    this.finishTimer = 0;
    for (const source of this.sources) {
      source.onended = null;
      try { source.stop(); } catch {}
      try { source.disconnect(); } catch {}
    }
    this.sources.clear();
  }

  close() {
    this.clearRuntime();
    this.active = false;
  }

  destroy() { this.close(); }

  render() {
    if (!this.active) return;
    const current = this.current();
    if (this.phase === 'intro') {
      this.overlay.innerHTML = `<div class="pulse-dialog pulse-calibration"><span class="pulse-kicker">НАСТРОЙКА ТАЙМИНГА</span><h2>Поймайте удар</h2><p>Сначала прозвучат 4 примерочных импульса, затем 12 измерений. Нажимайте <b>D F J K</b>, <b>Space</b> или круг в момент звука и вспышки.</p><div class="calibration-orbit" aria-hidden="true"><i></i><b>${signed(current)}<small> мс · сейчас</small></b></div><button class="pulse-primary" data-pg-action="calibration-start">Начать калибровку</button><button class="pulse-secondary" data-pg-action="calibration-cancel">Отмена · Esc</button><small>Музыка остановлена. Старое значение сохранится, если выйти без применения.</small></div>`;
    } else if (this.phase === 'running') {
      this.overlay.innerHTML = `<div class="pulse-dialog pulse-calibration running"><span class="pulse-kicker">СЛУШАЙТЕ · СМОТРИТЕ · НАЖИМАЙТЕ</span><h2>В такт импульсу</h2><p>Не гонитесь за предыдущим звуком — спокойно попадайте в следующий.</p><button class="calibration-target" data-pg-action="calibration-tap" aria-label="Импульс калибровки"><i></i><b>TAP</b></button><div class="calibration-progress"><span data-cal="count">0 / 12</span><span data-cal="last">4 первых — для привыкания</span></div><button class="pulse-secondary" data-pg-action="calibration-cancel">Отмена · Esc</button></div>`;
      this.tick();
    } else {
      const result = this.proposal;
      this.overlay.innerHTML = `<div class="pulse-dialog pulse-calibration"><span class="pulse-kicker">ИЗМЕРЕНИЕ ЗАВЕРШЕНО</span><h2>${result ? 'Тайминг найден' : 'Нужно ещё раз'}</h2>${result ? `<div class="calibration-result"><small>НОВАЯ КАЛИБРОВКА</small><b>${signed(result.offset)}<i> мс</i></b><span>Медианное отклонение ${signed(result.error)} мс · измерений ${result.samples}</span></div><button class="pulse-primary" data-pg-action="calibration-apply">Применить</button>` : '<p>Получено меньше 6 нажатий. Старое значение не изменилось.</p>'}<button class="pulse-secondary" data-pg-action="calibration-retry">Пройти заново</button><button class="pulse-secondary" data-pg-action="calibration-cancel">${result ? 'Оставить прежнее' : 'Вернуться'}</button></div>`;
    }
  }

  async start() {
    if (!this.active) return;
    this.clearRuntime();
    // Двойной клик не должен создать два наложенных метронома после async resume().
    const run = this.runId = (this.runId || 0) + 1;
    const ctx = this.context();
    if (!ctx) {
      this.phase = 'intro';
      this.render();
      return;
    }
    try { await ctx.resume(); } catch {}
    if (!this.active || this.runId !== run) return;
    this.samples = [];
    this.beats = [];
    this.proposal = null;
    this.phase = 'running';
    this.render();

    const latencyValue = Number(ctx.outputLatency);
    const latency = Number.isFinite(latencyValue) && latencyValue > 0 ? Math.min(.5, latencyValue) : 0;
    const baseContext = ctx.currentTime;
    const basePerformance = performance.now();
    const firstDelay = 900;
    const interval = 600;
    const count = 16;
    for (let index = 0; index < count; index++) {
      const audibleAt = basePerformance + firstDelay + index * interval + latency * 1000;
      const at = baseContext + (firstDelay + index * interval) / 1000;
      this.beats.push({ at: audibleAt, measured: index >= 4, tapped: false });
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.type = index % 4 === 0 ? 'triangle' : 'sine';
      oscillator.frequency.setValueAtTime(index % 4 === 0 ? 920 : 760, at);
      gain.gain.setValueAtTime(.0001, at);
      gain.gain.exponentialRampToValueAtTime(.038, at + .005);
      gain.gain.exponentialRampToValueAtTime(.0001, at + .095);
      oscillator.connect(gain).connect(ctx.destination);
      oscillator.onended = () => { this.sources.delete(oscillator); oscillator.disconnect(); gain.disconnect(); };
      this.sources.add(oscillator);
      oscillator.start(at);
      oscillator.stop(at + .11);
    }
    this.finishTimer = setTimeout(() => this.finish(), firstDelay + (count - 1) * interval + latency * 1000 + 430);
  }

  tick() {
    if (!this.active || this.phase !== 'running') return;
    const now = performance.now();
    const nearest = this.beats.reduce((best, beat) => !best || Math.abs(now - beat.at) < Math.abs(now - best.at) ? beat : best, null);
    const target = this.overlay.querySelector('.calibration-target');
    if (target && nearest) target.classList.toggle('is-beat', Math.abs(now - nearest.at) <= 72);
    const count = this.overlay.querySelector('[data-cal="count"]');
    if (count) count.textContent = `${this.samples.length} / 12`;
    this.raf = requestAnimationFrame(() => this.tick());
  }

  tap(stamp = performance.now()) {
    if (!this.active || this.phase !== 'running') return false;
    const time = Number(stamp);
    if (!Number.isFinite(time)) return false;
    let target = null;
    let distance = 281;
    for (const beat of this.beats) {
      if (!beat.measured || beat.tapped) continue;
      const current = Math.abs(time - beat.at);
      if (current < distance) { target = beat; distance = current; }
    }
    if (!target) return false;
    target.tapped = true;
    const error = time - target.at;
    this.samples.push(error);
    const last = this.overlay.querySelector('[data-cal="last"]');
    if (last) last.textContent = `${signed(error)} мс`;
    const count = this.overlay.querySelector('[data-cal="count"]');
    if (count) count.textContent = `${this.samples.length} / 12`;
    return true;
  }

  finish() {
    if (!this.active || this.phase !== 'running') return;
    this.proposal = calculateCalibration(this.current(), this.samples);
    this.clearRuntime();
    this.phase = 'done';
    this.render();
  }

  cancel() {
    if (!this.active) return;
    this.close();
    this.closeRequest();
  }

  handle(action) {
    if (action === 'calibration-start' || action === 'calibration-retry') this.start();
    else if (action === 'calibration-cancel') this.cancel();
    else if (action === 'calibration-apply' && this.proposal) {
      this.applyOffset(this.proposal.offset);
      this.close();
      this.closeRequest();
    }
  }

  keyDown(event) {
    if (event.repeat) return;
    if (event.code === 'Escape') { this.cancel(); return; }
    if (event.code === 'Enter') {
      if (this.phase === 'intro') this.start();
      else if (this.phase === 'done') this.proposal ? this.handle('calibration-apply') : this.start();
      return;
    }
    if (event.code === 'Space' || ['KeyD', 'KeyF', 'KeyJ', 'KeyK', 'KeyL'].includes(event.code)) this.tap(event.timeStamp);
  }

  metrics() {
    return {
      active: this.active, phase: this.phase, samples: this.samples.length,
      proposal: this.proposal?.offset ?? null, medianError: this.proposal?.error ?? null,
      errors: this.samples.map((value) => Math.round(value * 10) / 10),
      beatTimes: this.beats.filter((beat) => beat.measured).map((beat) => beat.at),
    };
  }
}
