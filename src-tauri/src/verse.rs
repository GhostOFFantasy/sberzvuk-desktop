//! Local NeMo FastConformer CTC inference. One bounded worker, no recording on disk.
use rustfft::{num_complex::Complex32, FftPlanner};
use sha2::{Digest, Sha256};
use std::{
    path::{Path, PathBuf},
    sync::{
        mpsc::{sync_channel, RecvTimeoutError, SyncSender},
        OnceLock,
    },
    time::Duration,
};
use windows::{
    core::{h, Interface},
    AI::MachineLearning::*,
};
pub fn priority(background: bool) {
    use windows::Win32::System::Threading::{
        GetCurrentThread, SetThreadPriority, THREAD_PRIORITY_BELOW_NORMAL, THREAD_PRIORITY_NORMAL,
    };
    let level = if background {
        THREAD_PRIORITY_BELOW_NORMAL
    } else {
        THREAD_PRIORITY_NORMAL
    };
    // Only the two dedicated inference threads call this. No process-wide changes.
    let _ = unsafe { SetThreadPriority(GetCurrentThread(), level) };
}
const NAME: &str = "Nova-Voice-v1.onnx";
const LENGTH: usize = 132445134;
const HASH: &str = "e3ea888bcc90cafdeeedeea26f6e8ca2186d8af7939236e0eb246206f5098c00";
const ARCHIVE: &str = "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-nemo-fast-conformer-ctc-be-de-en-es-fr-hr-it-pl-ru-uk-20k-int8.tar.bz2";
const ARCHIVE_SIZE: usize = 102261698;
const ARCHIVE_HASH: &str = "2116eebbfc923ee3332a244e8c933ccc1b7e6783070f7bf842d0b5fc64f6ae33";

// Read the only needed member of this exact, pinned archive. Never extract paths
// from a download or run an external process. The model is the first regular file.
fn unpack(input: &[u8]) -> Result<Vec<u8>, String> {
    use std::io::Read;
    if input.len() != ARCHIVE_SIZE || format!("{:x}", Sha256::digest(input)) != ARCHIVE_HASH {
        return Err("Контрольная сумма архива не совпадает".into());
    }
    let mut stream = bzip2::read::BzDecoder::new(input);
    let mut headers = [0u8; 1024];
    stream
        .read_exact(&mut headers)
        .map_err(|_| "Повреждён заголовок модели")?;
    let name = headers[512..612]
        .split(|&b| b == 0)
        .next()
        .unwrap_or_default();
    if !name.ends_with(b"/model.int8.onnx") {
        return Err("Изменился формат модели".into());
    }
    let mut bytes = vec![0u8; LENGTH];
    stream
        .read_exact(&mut bytes)
        .map_err(|_| "Модель загружена не полностью")?;
    Ok(bytes)
}
fn find(dir: &Path) -> Option<PathBuf> {
    let next = std::env::current_exe().ok().map(|p| p.with_file_name(NAME));
    [Some(dir.join(NAME)), next]
        .into_iter()
        .flatten()
        .find(|p| {
            p.metadata()
                .is_ok_and(|m| m.is_file() && m.len() == LENGTH as u64)
        })
}
fn valid(b: &[u8]) -> bool {
    b.len() == LENGTH && format!("{:x}", Sha256::digest(b)) == HASH
}
pub async fn available(
    dir: PathBuf,
    install: bool,
    progress: impl Fn(u32) + Send,
) -> Result<bool, String> {
    static INSTALL: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    if !install {
        return Ok(find(&dir).is_some());
    }
    let _guard = INSTALL.lock().await;
    if let Some(p) = find(&dir) {
        if tauri::async_runtime::spawn_blocking(move || std::fs::read(p).is_ok_and(|b| valid(&b)))
            .await
            .unwrap_or(false)
        {
            return Ok(true);
        }
    }
    let fail = || "Не удалось загрузить модель. Проверьте подключение.".to_string();
    let mut res = crate::net::builder()
        .connect_timeout(Duration::from_secs(20))
        .read_timeout(Duration::from_secs(45))
        .timeout(Duration::from_secs(1200))
        .build()
        .map_err(|_| fail())?
        .get(ARCHIVE)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|_| fail())?;
    let mut bytes = Vec::with_capacity(ARCHIVE_SIZE);
    let mut percent = 0;
    while let Some(chunk) = res.chunk().await.map_err(|_| fail())? {
        if bytes.len() + chunk.len() > ARCHIVE_SIZE {
            return Err(fail());
        }
        bytes.extend_from_slice(&chunk);
        let done = (bytes.len() * 100 / ARCHIVE_SIZE) as u32;
        if done > percent {
            percent = done;
            progress(done)
        }
    }
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = unpack(&bytes)?;
        if !valid(&bytes) {
            return Err("Проверка модели не пройдена".to_string());
        }
        let tmp = dir.join(format!("voice-{}.part", std::process::id()));
        use std::io::Write;
        let mut f = std::fs::File::create_new(&tmp).map_err(|_| "Нет доступа к папке модели")?;
        let result = f.write_all(&bytes).and_then(|_| f.sync_all());
        drop(f);
        if result
            .and_then(|_| std::fs::rename(&tmp, dir.join(NAME)))
            .is_err()
        {
            let _ = std::fs::remove_file(tmp);
            return Err("Не удалось сохранить модель".into());
        }
        Ok(true)
    })
    .await
    .map_err(|_| fail())?
}
// 16 kHz, preemphasis, 25 ms Hann, 10 ms hop, 80 Slaney-normalized mel bands.
fn features(x: &[f32]) -> (usize, Vec<f32>) {
    let n = x.len() / 160;
    let fft = FftPlanner::<f32>::new().plan_fft_forward(512);
    let mut scratch = vec![Complex32::default(); fft.get_inplace_scratch_len()];
    let window: Vec<f32> = (0..400)
        .map(|i| 0.5 - 0.5 * (i as f32 * std::f32::consts::TAU / 399.).cos())
        .collect();
    let mut bins = vec![Vec::<(usize, f32)>::new(); 80];
    let edge = |i: usize| {
        let v = i as f32 / 81. * (15. + 8_f32.ln() * 27. / 6.4_f32.ln());
        if v < 15. {
            v * 200. / 3.
        } else {
            1000. * (6.4_f32.ln() * (v - 15.) / 27.).exp()
        }
    };
    for (i, b) in bins.iter_mut().enumerate() {
        let (l, c, r) = (edge(i), edge(i + 1), edge(i + 2));
        for k in 0..257 {
            let hz = k as f32 * 31.25;
            let w = ((hz - l) / (c - l)).min((r - hz) / (r - c));
            if w > 0. {
                b.push((k, 2. * w / (r - l)))
            }
        }
    }
    let mut a = [Complex32::default(); 512];
    let mut out = vec![0.; 80 * n];
    for t in 0..n {
        a.fill(Complex32::default());
        for (i, &w) in window.iter().enumerate() {
            let k = (t * 160 + i) as isize - 200;
            if k >= 0 && (k as usize) < x.len() {
                let k = k as usize;
                a[i].re = w * (x[k] - if k > 0 { 0.97 * x[k - 1] } else { 0. });
            }
        }
        fft.process_with_scratch(&mut a, &mut scratch);
        for (j, b) in bins.iter().enumerate() {
            let e = b.iter().map(|&(k, w)| a[k].norm_sqr() * w).sum::<f32>();
            out[j * n + t] = (e + 5.9604645e-8).ln();
        }
    }
    for band in out.chunks_mut(n) {
        let mean = band.iter().sum::<f32>() / n as f32;
        let sd = (band.iter().map(|v| (v - mean) * (v - mean)).sum::<f32>() / (n - 1) as f32)
            .sqrt()
            + 1e-5;
        for v in band {
            *v = (*v - mean) / sd
        }
    }
    (n, out)
}
// Reserve most cores for audio and compositing. On older Windows builds
// the native options are optional, so keep the standard CPU session available.
pub fn background_session(
    model: &LearningModel,
    device: &LearningModelDevice,
) -> windows::core::Result<LearningModelSession> {
    use windows::Win32::System::WinRT::ML::{
        ILearningModelSessionOptionsNative, ILearningModelSessionOptionsNative1,
    };
    if let Ok(opts) = LearningModelSessionOptions::new() {
        let cpus = std::thread::available_parallelism().map_or(2, |n| n.get());
        let threads = (cpus / 4).clamp(1, 3) as u32;
        if let Ok(native) = opts.cast::<ILearningModelSessionOptionsNative>() {
            let _ = unsafe { native.SetIntraOpNumThreadsOverride(threads) };
        }
        if let Ok(native) = opts.cast::<ILearningModelSessionOptionsNative1>() {
            let _ = unsafe { native.SetIntraOpThreadSpinning(0) };
        }
        if let Ok(session) = LearningModelSession::CreateFromModelOnDeviceWithSessionOptions(
            model, device, &opts,
        ) {
            return Ok(session);
        }
    }
    LearningModelSession::CreateFromModelOnDevice(model, device)
}
fn load(path: &Path) -> Result<LearningModelSession, String> {
    let b = std::fs::read(path).map_err(|_| "Модель недоступна")?;
    if !valid(&b) {
        return Err("Проверка модели не пройдена".into());
    }
    fn open(b: &[u8]) -> windows::core::Result<LearningModelSession> {
        use windows::Storage::Streams::*;
        let stream = InMemoryRandomAccessStream::new()?;
        let writer = DataWriter::CreateDataWriter(&stream)?;
        writer.WriteBytes(b)?;
        writer.StoreAsync()?.join()?;
        writer.DetachStream()?;
        stream.Seek(0)?;
        let m = LearningModel::LoadFromStream(&RandomAccessStreamReference::CreateFromStream(
            &stream,
        )?)?;
        let dev = LearningModelDevice::Create(LearningModelDeviceKind::Cpu)?;
        background_session(&m, &dev)
    }
    open(&b).map_err(|e| format!("Windows ML: {e}"))
}
fn infer(s: &LearningModelSession, x: &[f32]) -> windows::core::Result<Vec<f32>> {
    let (n, f) = features(x);
    let b = LearningModelBinding::CreateFromSession(s)?;
    b.Bind(
        h!("audio_signal"),
        &TensorFloat::CreateFromShapeArrayAndDataArray(&[1, 80, n as i64], &f)?,
    )?;
    b.Bind(
        h!("length"),
        &TensorInt64Bit::CreateFromShapeArrayAndDataArray(&[1], &[n as i64])?,
    )?;
    let y = s.Evaluate(&b, h!("verse"))?;
    let tensor: TensorFloat = y.Outputs()?.Lookup(h!("logprobs"))?.cast()?;
    let data = tensor.GetAsVectorView()?;
    let mut dst = vec![0f32; data.Size()? as usize];
    if dst.len() % 2561 != 0
        || data.GetMany(0, &mut dst)? as usize != dst.len()
        || dst.iter().any(|v| !v.is_finite())
    {
        return Err(windows::core::Error::from(
            windows::Win32::Foundation::E_FAIL,
        ));
    }
    // Keep the blank and 24 best emissions per frame. Never persist logits or audio.
    let mut compact = Vec::new();
    let mut order: Vec<usize> = (0..2560).collect();
    for row in dst.chunks_exact(2561) {
        order.select_nth_unstable_by(24, |&a, &b| row[b].total_cmp(&row[a]));
        order[..24].sort_unstable_by(|&a, &b| row[b].total_cmp(&row[a]));
        compact.push(row[2560]);
        for &k in &order[..24] {
            compact.extend([k as f32, row[k]])
        }
    }
    Ok(compact)
}
type Job = (
    PathBuf,
    Vec<f32>,
    bool,
    futures::channel::oneshot::Sender<Result<Vec<u8>, String>>,
);
pub async fn process(dir: PathBuf, bytes: &[u8]) -> Result<Vec<u8>, String> {
    static QUEUE: OnceLock<SyncSender<Job>> = OnceLock::new();
    if !(32004..=3840004).contains(&bytes.len()) || bytes.len() % 4 != 0 {
        return Err("Размер PCM".into());
    }
    let x: Vec<f32> = bytes[4..]
        .chunks_exact(4)
        .map(|s| f32::from_le_bytes(s.try_into().unwrap()))
        .collect();
    if x.iter().any(|v| !v.is_finite() || v.abs() > 16.) {
        return Err("Ошибка PCM".into());
    }
    let path = find(&dir).ok_or("Модель не установлена")?;
    let queue = QUEUE.get_or_init(|| {
        let (tx, rx) = sync_channel::<Job>(1);
        let _ = std::thread::Builder::new()
            .name("nova-ctc".into())
            .spawn(move || {
                use windows::Win32::System::WinRT::{
                    RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED,
                };
                if unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.is_err() {
                    return;
                }
                priority(true);
                let mut session = None;
                loop {
                    let (p, x, last, reply) = match rx.recv_timeout(Duration::from_secs(9)) {
                        Ok(job) => job,
                        Err(RecvTimeoutError::Disconnected) => break,
                        Err(RecvTimeoutError::Timeout) => {
                            session = None;
                            continue;
                        }
                    };
                    if session.is_none() {
                        match load(&p) {
                            Ok(s) => session = Some(s),
                            Err(e) => {
                                let _ = reply.send(Err(e));
                                continue;
                            }
                        }
                    }
                    let result = infer(session.as_ref().unwrap(), &x)
                        .map(|r| r.into_iter().flat_map(f32::to_le_bytes).collect())
                        .map_err(|e| format!("Windows ML: {e}"));
                    if last || result.is_err() {
                        session = None
                    }
                    let _ = reply.send(result);
                }
                drop(session);
                unsafe { RoUninitialize() };
            });
        tx
    });
    let (tx, rx) = futures::channel::oneshot::channel();
    queue
        .try_send((path, x, bytes[0] != 0, tx))
        .map_err(|_| "Анализатор занят")?;
    rx.await.map_err(|_| "Модель недоступна")?
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn silence() {
        assert!(unpack(&[0; 32]).is_err());
        let (n, x) = features(&vec![0.; 16000]);
        assert_eq!(n, 100);
        assert!(x.iter().all(|v| v.is_finite()));
        assert!(!valid(&[]));
    }
    #[test]
    fn multilingual() {
        if let Some(path) = std::env::var_os("VERSE_ARCHIVE") {
            assert!(valid(&unpack(&std::fs::read(path).unwrap()).unwrap()));
        }
        let Some(dir) = std::env::var_os("VERSE_SAMPLE") else {
            return;
        };
        let p = PathBuf::from(dir);
        unsafe {
            windows::Win32::System::WinRT::RoInitialize(
                windows::Win32::System::WinRT::RO_INIT_MULTITHREADED,
            )
        }
        .unwrap();
        let s = load(&p.join("model.int8.onnx")).unwrap();
        let tokens: Vec<_> = include_str!("../../src/renderer/verse-tokens.txt")
            .lines()
            .map(|s| s.split_once(' ').unwrap().0)
            .collect();
        for name in ["ru-russian", "en-english", "de-german"] {
            let wav = std::fs::read(p.join(format!("test_wavs/{name}.wav"))).unwrap();
            let start = wav.windows(4).position(|w| w == b"data").unwrap() + 8;
            let x: Vec<_> = wav[start..]
                .chunks_exact(2)
                .map(|v| i16::from_le_bytes(v.try_into().unwrap()) as f32 / 32768.)
                .collect();
            let r = infer(&s, &x).unwrap();
            let mut decoded = String::new();
            let mut prev = 2560;
            for frame in r.chunks_exact(49) {
                let k = if frame[0] > frame[2] {
                    2560
                } else {
                    frame[1] as usize
                };
                if k != prev && k != 2560 {
                    decoded += tokens[k]
                }
                prev = k;
            }
            println!("{name}: {decoded}");
            assert!(decoded.len() > 2);
        }
        crate::separator::tests::check_model();
        drop(s);
        unsafe { windows::Win32::System::WinRT::RoUninitialize() };
    }
}
