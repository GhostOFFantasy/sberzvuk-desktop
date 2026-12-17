//! HTDemucs 6s. На входе 2 канала по 7,8 с при 44100 Гц, на выходе
//! шесть моно-партий по 124800 значений. Спектральная и временная ветви
//! объединяются до передискретизации. Данные не покидают процесс.
use rustfft::{num_complex::Complex32 as C, Fft, FftPlanner};
use sha2::{Digest, Sha256};
use std::sync::Arc;
use windows::{
    core::{h, Interface, Result},
    Storage::Streams::*,
    AI::MachineLearning::*,
};
pub const N: usize = 343980;
pub const S: usize = 124800;
// 11.8 s, with context for a 10 s hop. The optional model is a local sidecar.
const VOCAL_N: usize = 520380;
const VOCAL_S: usize = 188800;
const VOCAL_HASH: &str = "bdc16ab6bf6117ddd4842c19e80e40e2be188fc555295064d424616b0224ac97";
const W: usize = 4096;
const T: usize = 336;
const F: usize = W / 2 * T;

pub struct Engine {
    session: LearningModelSession,
    fft: Arc<dyn Fft<f32>>,
    inv: Arc<dyn Fft<f32>>,
    window: Vec<f32>,
    kernel: Vec<f32>,
}
fn view(
    outputs: &LearningModelEvaluationResult,
    name: &windows::core::HSTRING,
    n: usize,
) -> Result<Vec<f32>> {
    let tensor: TensorFloat = outputs.Outputs()?.Lookup(name)?.cast()?;
    let data = tensor.GetAsVectorView()?;
    let mut dst = vec![0.; n];
    if data.Size()? as usize != n || data.GetMany(0, &mut dst)? as usize != n {
        return Err(windows::core::Error::from(
            windows::Win32::Foundation::E_FAIL,
        ));
    }
    Ok(dst)
}
impl Engine {
    pub fn new(gpu: bool) -> Result<Self> {
        Self::open(include_bytes!("../models/resonance.onnx"), gpu)
    }
    fn vocals() -> std::result::Result<Self, String> {
        let path = std::env::current_exe()
            .map_err(|_| "Путь приложения")?
            .with_file_name("Nova-Vocals-v1.onnx");
        if !path
            .metadata()
            .is_ok_and(|m| m.is_file() && m.len() == 39_318_336)
        {
            return Err("Нет модели вокала".into());
        }
        let data = std::fs::read(path).map_err(|_| "Чтение модели вокала")?;
        if format!("{:x}", Sha256::digest(&data)) != VOCAL_HASH {
            return Err("Проверка модели вокала".into());
        }
        Self::open(&data, false).map_err(|e| format!("Windows ML: {e}"))
    }
    fn open(bytes: &[u8], gpu: bool) -> Result<Self> {
        let stream = InMemoryRandomAccessStream::new()?;
        let writer = DataWriter::CreateDataWriter(&stream)?;
        writer.WriteBytes(bytes)?;
        writer.StoreAsync()?.join()?;
        writer.DetachStream()?;
        stream.Seek(0)?;
        let source = RandomAccessStreamReference::CreateFromStream(&stream)?;
        let model = LearningModel::LoadFromStream(&source)?;
        let kind = if gpu {
            LearningModelDeviceKind::DirectXHighPerformance
        } else {
            LearningModelDeviceKind::Cpu
        };
        let dev = LearningModelDevice::Create(kind)?;
        let session = if gpu {
            LearningModelSession::CreateFromModelOnDevice(&model, &dev)?
        } else {
            crate::verse::background_session(&model, &dev)?
        };
        let mut planner = FftPlanner::<f32>::new();
        let window = (0..W)
            .map(|k| (0.5 - 0.5 * (std::f32::consts::TAU * k as f32 / W as f32).cos()) / 64.)
            .collect();
        // Фильтр перед понижением частоты, 160 дробных фаз.
        let mut kernel = Vec::with_capacity(160 * 32);
        for phase in 0..160 {
            let start = kernel.len();
            let mut sum = 0.;
            for j in -15..=16 {
                let x = j as f32 - phase as f32 / 160.;
                let a = std::f32::consts::PI * x;
                let v = if x == 0. {
                    0.337
                } else {
                    (a * 0.337).sin() / a * (0.5 + 0.5 * (a / 16.).cos())
                };
                sum += v;
                kernel.push(v);
            }
            for v in &mut kernel[start..] {
                *v /= sum;
            }
        }
        Ok(Self {
            session,
            fft: planner.plan_fft_forward(W),
            inv: planner.plan_fft_inverse(W),
            window,
            kernel,
        })
    }
    // The vocal-only network consumes stereo magnitudes in [channel, batch,
    // time, bin] order. Reuse the FFT plans, Hann window and decimator from
    // the game. Keep original phase and reconstruct only a mono voice.
    fn vocal(&self, audio: &[f32]) -> Result<Vec<u8>> {
        const BINS: usize = 1024;
        const FRAMES: usize = 512;
        const SIZE: usize = BINS * FRAMES;
        let mut spectrum = Vec::with_capacity(SIZE * 2);
        let mut magnitude = Vec::with_capacity(SIZE * 2);
        let mut buf = vec![C::default(); W];
        let mut scratch = vec![
            C::default();
            self.fft
                .get_inplace_scratch_len()
                .max(self.inv.get_inplace_scratch_len())
        ];
        for channel in audio.chunks_exact(VOCAL_N) {
            for frame in 0..FRAMES {
                for (j, v) in buf.iter_mut().enumerate() {
                    let k = (frame * 1024 + j).abs_diff(W / 2);
                    let sample = channel[if k < VOCAL_N { k } else { 2 * VOCAL_N - 2 - k }];
                    *v = C::new(sample * self.window[j] * 64., 0.);
                }
                self.fft.process_with_scratch(&mut buf, &mut scratch);
                spectrum.extend_from_slice(&buf[..BINS]);
                magnitude.extend(buf[..BINS].iter().map(|z| z.norm()));
            }
        }
        let binding = LearningModelBinding::CreateFromSession(&self.session)?;
        binding.Bind(
            h!("x"),
            &TensorFloat::CreateFromShapeArrayAndDataArray(&[2, 1, 512, 1024], &magnitude)?,
        )?;
        let result = self.session.Evaluate(&binding, h!("vocals"))?;
        let estimates = view(&result, h!("y"), SIZE * 2)?;
        drop(result);
        drop(binding);
        let mut mono = vec![0.; VOCAL_N + 32];
        for frame in 0..FRAMES {
            buf.fill(C::default());
            for bin in 0..BINS {
                let p = frame * BINS + bin;
                let mut sum = C::default();
                for i in [p, p + SIZE] {
                    let v = (estimates[i] / (magnitude[i] + 1e-7)).clamp(0., 1.);
                    // A soft mask reduces backing instruments without requiring
                    // a second network to estimate the accompaniment.
                    let gain = v * v / (v * v + (1. - v) * (1. - v));
                    sum += spectrum[i] * gain;
                }
                buf[bin] = sum;
                if bin > 0 {
                    buf[W - bin] = sum.conj();
                }
            }
            self.inv.process_with_scratch(&mut buf, &mut scratch);
            let pos = (frame * 1024) as isize - (W / 2) as isize;
            if pos >= VOCAL_N as isize {
                break;
            }
            for j in (-pos).max(0) as usize..W.min((VOCAL_N as isize - pos) as usize) {
                mono[(pos + j as isize) as usize + 15] += buf[j].re * self.window[j] / 192.;
            }
        }
        let mut bytes = Vec::with_capacity(VOCAL_S * 4);
        for j in 0..VOCAL_S {
            let i = j * 441 / 160;
            let k = (j * 441 % 160) * 32;
            let v = mono[i..i + 32]
                .iter()
                .zip(&self.kernel[k..k + 32])
                .map(|(x, w)| x * w)
                .sum::<f32>();
            if !v.is_finite() {
                return Err(windows::core::Error::from(
                    windows::Win32::Foundation::E_FAIL,
                ));
            }
            bytes.extend_from_slice(&v.to_le_bytes());
        }
        Ok(bytes)
    }
    pub fn separate(&self, audio: &[f32]) -> Result<Vec<f32>> {
        assert_eq!(audio.len(), N * 2);
        let mut spec = vec![0.; 4 * F];
        let mut buf = vec![C::default(); W];
        let mut scratch = vec![
            C::default();
            self.fft
                .get_inplace_scratch_len()
                .max(self.inv.get_inplace_scratch_len())
        ];
        for ch in 0..2 {
            let channel = &audio[ch * N..(ch + 1) * N];
            for frame in 0..T {
                let pos = (frame * 1024) as isize - 1536;
                for (j, v) in buf.iter_mut().enumerate() {
                    let k = (pos + j as isize).unsigned_abs();
                    *v = C::new(
                        channel[if k < N { k } else { 2 * N - 2 - k }] * self.window[j],
                        0.,
                    );
                }
                self.fft.process_with_scratch(&mut buf, &mut scratch);
                for (k, v) in buf[..W / 2].iter().enumerate() {
                    let i = 2 * ch * F + k * T + frame;
                    spec[i] = v.re;
                    spec[i + F] = v.im;
                }
            }
        }
        let b = LearningModelBinding::CreateFromSession(&self.session)?;
        b.Bind(
            h!("mix"),
            &TensorFloat::CreateFromShapeArrayAndDataArray(&[1, 2, N as i64], audio)?,
        )?;
        b.Bind(
            h!("spec"),
            &TensorFloat::CreateFromShapeArrayAndDataArray(&[1, 4, 2048, T as i64], &spec)?,
        )?;
        drop(spec);
        let result = self.session.Evaluate(&b, h!("resonance"))?;
        let freq = view(&result, h!("freq"), 6 * 4 * F)?;
        let time = view(&result, h!("time"), 6 * 2 * N)?;
        drop(result);
        drop(b);
        let mut stems = vec![0.; S * 6];
        let mut mono = vec![0.; N + 32];
        for stem in 0..6 {
            mono.fill(0.);
            let offset = stem * 2 * N;
            for i in 0..N {
                mono[i + 15] = 0.5 * (time[offset + i] + time[offset + N + i]);
            }
            for frame in 0..T {
                for k in 0..W / 2 {
                    let j = stem * 4 * F + k * T + frame;
                    let v = C::new(freq[j] + freq[j + 2 * F], freq[j + F] + freq[j + 3 * F]);
                    buf[k] = v;
                    if k > 0 {
                        buf[W - k] = v.conj();
                    }
                }
                buf[W / 2] = C::default();
                self.inv.process_with_scratch(&mut buf, &mut scratch);
                let pos = (frame * 1024) as isize - 1536;
                for j in (-pos).max(0) as usize..W.min((N as isize - pos) as usize) {
                    // Два канала и сумма квадратов перекрывающихся окон Ханна 1,5.
                    mono[(pos + j as isize) as usize + 15] += buf[j].re * self.window[j] / 3.;
                }
            }
            for j in 0..S {
                let i = j * 441 / 160;
                let k = (j * 441 % 160) * 32;
                let v = mono[i..i + 32]
                    .iter()
                    .zip(&self.kernel[k..k + 32])
                    .map(|(x, w)| x * w)
                    .sum::<f32>();
                if !v.is_finite() {
                    return Err(windows::core::Error::from(
                        windows::Win32::Foundation::E_FAIL,
                    ));
                }
                stems[stem * S + j] = v;
            }
        }
        Ok(stems)
    }
}

// Единственная очередь исключает одновременную загрузку двух копий сети.
// Выгружаем сессию при завершении анализа или после отмены и простоя.
type Job = (
    Vec<f32>,
    bool,
    bool,
    futures::channel::oneshot::Sender<std::result::Result<Vec<u8>, String>>,
);
use std::sync::{
    mpsc::{sync_channel, Receiver, RecvTimeoutError, SyncSender},
    OnceLock,
};
static WORK: OnceLock<SyncSender<Job>> = OnceLock::new();
pub async fn process(bytes: &[u8]) -> std::result::Result<Vec<u8>, String> {
    let samples = if bytes.get(1) == Some(&2) { VOCAL_N } else { N };
    if bytes.len() != (2 * samples + 1) * 4 {
        return Err("Размер PCM не совпадает".into());
    }
    let audio: Vec<f32> = bytes[4..]
        .chunks_exact(4)
        .map(|v| f32::from_le_bytes(v.try_into().unwrap()))
        .collect();
    if audio.iter().any(|v| !v.is_finite() || v.abs() > 16.) {
        return Err("Неверные значения PCM".into());
    }
    let queue = WORK.get_or_init(|| {
        let (tx, rx) = sync_channel(1);
        let _ = std::thread::Builder::new()
            .name("resonance-6s".into())
            .spawn(move || worker(rx));
        tx
    });
    let (tx, rx) = futures::channel::oneshot::channel();
    queue
        .try_send((audio, bytes[0] != 0, bytes[1] != 0, tx))
        .map_err(|_| "Анализатор занят или недоступен")?;
    rx.await.map_err(|_| "Сеанс прерван")?
}
fn evaluate(state: &mut Option<Engine>, gpu: bool, audio: &[f32], lyrics: bool) -> Result<Vec<u8>> {
    if state.is_none() {
        *state = Some(Engine::new(gpu)?);
    }
    let stems = state.as_ref().unwrap().separate(audio)?;
    // Некоторые драйверы возвращают конечные, но ошибочно усиленные на порядки значения.
    let rms = |a: &[f32]| a.iter().map(|x| x * x).sum::<f32>() / (a.len() as f32);
    if rms(&stems) > rms(audio) * 2. + 1e-6 || stems.iter().any(|x| x.abs() > 20.) {
        return Err(windows::core::Error::from(
            windows::Win32::Foundation::E_FAIL,
        ));
    }
    // Text playback needs only the drum and vocal stems, in this order.
    let mut bytes = Vec::with_capacity((S * if lyrics { 2 } else { 6 } + 1) * 4);
    bytes.extend_from_slice(&(gpu as u32).to_le_bytes());
    for (i, channel) in stems.chunks_exact(S).enumerate() {
        if lyrics && i != 0 && i != 3 {
            continue;
        }
        for v in channel {
            bytes.extend_from_slice(&v.to_le_bytes());
        }
    }
    Ok(bytes)
}
fn worker(rx: Receiver<Job>) {
    use windows::Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED};
    if unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.is_err() {
        return;
    }
    let mut state = None;
    // Keep GPU work off the WebView compositor during karaoke. The game
    // still prefers DirectX. Discard the session when switching devices.
    let mut fast = false;
    let mut gpu = true;
    let mut game_gpu = true;
    let mut lyrics_gpu = false;
    loop {
        let (audio, last, lyrics, tx) = match rx.recv_timeout(std::time::Duration::from_secs(12)) {
            Ok(job) => job,
            Err(RecvTimeoutError::Disconnected) => break,
            Err(RecvTimeoutError::Timeout) => {
                state = None;
                continue;
            }
        };
        crate::verse::priority(lyrics);
        // A single queue also bounds memory if tracks change or the game starts.
        let vocal = audio.len() == 2 * VOCAL_N;
        if fast != vocal {
            state = None;
            fast = vocal
        }
        if fast {
            if state.is_none() {
                match Engine::vocals() {
                    Ok(engine) => state = Some(engine),
                    Err(e) => {
                        let _ = tx.send(Err(e));
                        continue;
                    }
                }
            }
            let result = state.as_ref().unwrap().vocal(&audio);
            if last || result.is_err() {
                state = None
            }
            let _ = tx.send(result.map_err(|e| format!("Windows ML: {e}")));
            continue;
        }
        let preferred = if lyrics { lyrics_gpu } else { game_gpu };
        if preferred != gpu {
            state = None;
            gpu = preferred;
        }
        let mut result = evaluate(&mut state, gpu, &audio, lyrics);
        if result.is_err() && (gpu || lyrics) {
            state = None;
            gpu = !gpu;
            result = evaluate(&mut state, gpu, &audio, lyrics);
            if result.is_ok() {
                if lyrics {
                    lyrics_gpu = gpu;
                } else {
                    game_gpu = gpu;
                }
            }
        }
        let failed = result.is_err();
        let _ = tx.send(result.map_err(|e| format!("Windows ML: {e}")));
        if last || failed {
            state = None
        }
    }
    drop(state);
    unsafe { RoUninitialize() };
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    #[test]
    fn vocal_window() {
        assert_eq!(VOCAL_N * 160, VOCAL_S * 441);
        assert!((VOCAL_S - 1) * 441 / 160 + 32 <= VOCAL_N + 32);
    }

    // Called from the multilingual smoke test inside the same WinRT lifetime.
    pub(crate) fn check_model() {
        let Some(path) = std::env::var_os("VERSE_VOCALS") else {
            return;
        };
        let bytes = std::fs::read(path).unwrap();
        assert_eq!(format!("{:x}", Sha256::digest(&bytes)), VOCAL_HASH);
        {
            let engine = Engine::open(&bytes, false).unwrap();
            // The final padded FFT window starts beyond the last PCM sample.
            let mut pcm = vec![0.; VOCAL_N * 2];
            pcm[VOCAL_N - 1] = 0.6;
            pcm[2 * VOCAL_N - 1] = 0.6;
            let result = engine.vocal(&pcm).unwrap();
            assert_eq!(result.len(), VOCAL_S * 4);
            assert!(result.chunks_exact(4).all(|p| {
                let v = f32::from_le_bytes(p.try_into().unwrap());
                v.is_finite() && v.abs() < 1.
            }));
        }
    }
}
