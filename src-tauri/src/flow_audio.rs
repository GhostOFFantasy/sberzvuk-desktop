//! Bounded, local music descriptors. Audio exists only for this job.
//! Model and labels: see models/YAMNet.md. No token, URL or waveform in SQLite.
use rustfft::{num_complex::Complex32, FftPlanner};
use std::sync::{
    mpsc::{sync_channel, RecvTimeoutError, SyncSender},
    OnceLock,
};
use std::time::Duration;
use windows::{
    core::{h, Interface},
    Storage::Streams::*,
    AI::MachineLearning::*,
};

fn open() -> windows::core::Result<LearningModelSession> {
    let s = InMemoryRandomAccessStream::new()?;
    let w = DataWriter::CreateDataWriter(&s)?;
    w.WriteBytes(include_bytes!("../models/flow.onnx"))?;
    w.StoreAsync()?.join()?;
    w.DetachStream()?;
    s.Seek(0)?;
    let model = LearningModel::LoadFromStream(&RandomAccessStreamReference::CreateFromStream(&s)?)?;
    let device = LearningModelDevice::Create(LearningModelDeviceKind::Cpu)?;
    crate::verse::background_session(&model, &device)
}
fn run(s: &LearningModelSession, mel: &[f32]) -> windows::core::Result<Vec<f32>> {
    let b = LearningModelBinding::CreateFromSession(s)?;
    b.Bind(
        h!("mel"),
        &TensorFloat::CreateFromShapeArrayAndDataArray(&[4, 1, 96, 64], mel)?,
    )?;
    let output = s.Evaluate(&b, h!("flow"))?;
    let t: TensorFloat = output.Outputs()?.Lookup(h!("embedding"))?.cast()?;
    let v = t.GetAsVectorView()?;
    let mut dst = vec![0f32; 4 * 1545];
    if v.GetMany(0, &mut dst)? as usize != dst.len() || dst.iter().any(|x| !x.is_finite()) {
        return Err(windows::core::Error::from(
            windows::Win32::Foundation::E_FAIL,
        ));
    }
    Ok(dst)
}

fn resample(x: &[f32], hz: u32) -> Vec<f32> {
    if hz == 16000 {
        return x.to_vec();
    }
    let cutoff = (15100. / hz as f32).min(1.);
    let kernels: Vec<[f32; 32]> = (0..160)
        .map(|p| {
            let mut row = [0.; 32];
            for (k, c) in row.iter_mut().enumerate() {
                let a = std::f32::consts::PI * (k as f32 - 15. - p as f32 / 160.);
                *c = if a == 0. {
                    cutoff
                } else {
                    (a * cutoff).sin() / a * (0.5 + 0.5 * (a / 16.).cos())
                };
            }
            let sum = row.iter().sum::<f32>();
            for c in &mut row {
                *c /= sum
            }
            row
        })
        .collect();
    (0..x.len().saturating_sub(32) * 16000 / hz as usize)
        .map(|i| {
            let z = i * hz as usize;
            let y = &x[z / 16000..][..32];
            y.iter()
                .zip(kernels[(z % 16000) / 100].iter())
                .map(|(a, b)| a * b)
                .sum()
        })
        .collect()
}

// Spectral flux with a tempo prior. Low confidence gives a neutral tempo contribution.
fn rhythm(f: &[f32]) -> (f32, f32) {
    let mean = f.iter().sum::<f32>() / f.len() as f32;
    let x = f.iter().map(|v| (v - mean).max(0.)).collect::<Vec<_>>();
    let energy = x.iter().map(|v| v * v).sum::<f32>() + 1e-8;
    let mut best = (0., 0.);
    for lag in 31..=94 {
        let r = x[lag..].iter().zip(&x).map(|(a, b)| a * b).sum::<f32>() / energy;
        if r > best.1 {
            best = (6000. / lag as f32, r)
        }
    }
    best
}
fn describe(m: &LearningModelSession, x: &[f32], hz: u32) -> Result<Vec<u8>, String> {
    let x = resample(x, hz);
    if x.len() < 40000 || x.iter().any(|v| !v.is_finite()) {
        return Err("Короткий фрагмент".into());
    }
    let rms = (x.iter().map(|v| v * v).sum::<f32>() / x.len() as f32).sqrt();
    if rms < 0.0007 {
        return Err("Тишина".into());
    }
    let mel = |hz: f32| (1. + hz / 700.).ln();
    let mut filters = Vec::new();
    for k in 1..257 {
        let bin = (mel(k as f32 * 31.25) - mel(125.)) / (mel(7500.) - mel(125.)) * 65. - 1.;
        for j in [bin.floor() as i32, bin.ceil() as i32] {
            if (0..64).contains(&j) {
                filters.push((k, j as usize, 1. - (bin - j as f32).abs()))
            }
            if bin.fract() == 0. {
                break;
            }
        }
    }
    let win: Vec<_> = (0..400)
        .map(|i| 0.5 - 0.5 * (std::f32::consts::TAU * i as f32 / 400.).cos())
        .collect();
    let fft = FftPlanner::<f32>::new().plan_fft_forward(512);
    let mut buf = [Complex32::default(); 512];
    let mut scratch = vec![Complex32::default(); fft.get_inplace_scratch_len()];
    let mut spec = Vec::new();
    let mut flux = Vec::new();
    let mut last = [0f32; 64];
    let (mut bass, mut top, mut total) = (0., 0., 1e-6);
    for f in x.windows(400).step_by(160) {
        buf.fill(Complex32::default());
        for i in 0..400 {
            buf[i].re = win[i] * f[i]
        }
        fft.process_with_scratch(&mut buf, &mut scratch);
        for (i, c) in buf[..257].iter_mut().enumerate() {
            c.re = c.norm();
            total += c.re;
            if i < 7 {
                bass += c.re
            }
            if i > 80 {
                top += c.re
            }
        }
        let mut row = [0f32; 64];
        for &(i, j, a) in &filters {
            row[j] += buf[i].re * a
        }
        let mut onset = 0.;
        for i in 0..64 {
            row[i] = (row[i] + 0.001).ln();
            onset += (row[i] - last[i]).max(0.);
        }
        flux.push(onset / 64.);
        last = row;
        spec.push(row);
    }
    let mut patches = Vec::with_capacity(4 * 96 * 64);
    for j in 0..4 {
        let p = (spec.len() - 96) * j / 3;
        for frame in &spec[p..p + 96] {
            patches.extend_from_slice(frame)
        }
    }
    let out = run(m, &patches).map_err(|e| format!("WinML {e}"))?;
    let mut mean = [0f32; 1545];
    for frame in out.chunks_exact(1545) {
        for (a, b) in mean.iter_mut().zip(frame) {
            *a += 0.25 * b
        }
    }
    let mut desc = Vec::with_capacity(1184);
    let peak = mean[..1024].iter().copied().fold(0.0001, f32::max);
    for v in &mean[..1024] {
        desc.push((255. * (v / peak).sqrt()).round() as u8)
    }
    let scores = &mean[1024..];
    // Skip generic Music/Song tags so that timbre, instruments and style dominate.
    for i in (24..32).chain(133..277) {
        let s = if matches!(i, 261..=264) {
            0.
        } else {
            scores[i]
        };
        desc.push((s.sqrt() * 255.).round() as u8)
    }
    let (bpm, confidence) = rhythm(&flux);
    let energy = (((rms + 0.0001).log10() + 2.1) * 0.63).clamp(0., 1.);
    let brightness = (top / total * 2.7).min(1.);
    let attack = (flux.iter().sum::<f32>() / flux.len() as f32 * 3.5).min(1.);
    let vocal = scores[24..32].iter().copied().fold(0., f32::max).sqrt();
    let drive = (scores[215] + scores[216] + scores[275]).sqrt().min(1.) * 0.45
        + brightness * 0.2
        + attack * 0.2
        + energy * 0.15;
    for v in [
        bpm / 255.,
        confidence,
        energy,
        brightness,
        (bass / total * 2.5).min(1.),
        attack,
        vocal,
        drive,
    ] {
        desc.push((v * 255.).round() as u8)
    }
    Ok(desc)
}

type Job = (
    Vec<u8>,
    futures::channel::oneshot::Sender<Result<Vec<u8>, String>>,
);
async fn analyze(bytes: Vec<u8>) -> Result<Vec<u8>, String> {
    static QUEUE: OnceLock<SyncSender<Job>> = OnceLock::new();
    let queue = QUEUE.get_or_init(|| {
        let (tx, rx) = sync_channel::<Job>(1);
        let _ = std::thread::Builder::new()
            .name("nova-sound".into())
            .spawn(move || {
                use windows::Win32::System::WinRT::{
                    RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED,
                };
                if unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.is_err() {
                    return;
                }
                crate::verse::priority(true);
                let mut session = None;
                loop {
                    let (raw, reply) = match rx.recv_timeout(Duration::from_secs(38)) {
                        Ok(job) => job,
                        Err(RecvTimeoutError::Disconnected) => break,
                        Err(RecvTimeoutError::Timeout) => {
                            session = None;
                            continue;
                        }
                    };
                    if reply.is_canceled() {
                        continue;
                    }
                    let result = (|| {
                        let (x, hz) = crate::sync::decode_mono(raw)?;
                        if !(8000..=192000).contains(&hz) {
                            return Err("Частота".into());
                        }
                        if session.is_none() {
                            session = Some(open().map_err(|e| format!("Модель {e}"))?)
                        }
                        describe(
                            session.as_ref().unwrap(),
                            &x[..x.len().min(hz as usize * 10)],
                            hz,
                        )
                    })();
                    let _ = reply.send(result);
                }
                drop(session);
                unsafe { RoUninitialize() };
            });
        tx
    });
    let (tx, rx) = futures::channel::oneshot::channel();
    queue.try_send((bytes, tx)).map_err(|_| "Анализ занят")?;
    rx.await.map_err(|_| "Анализ недоступен")?
}

pub async fn extract(
    client: &crate::zvuk::ZvukClient,
    id: &str,
    duration: u64,
) -> Result<Vec<u8>, String> {
    static HTTP: OnceLock<reqwest::Client> = OnceLock::new();
    let http = HTTP.get_or_init(|| {
        reqwest::Client::builder()
            .user_agent(crate::zvuk::user_agent())
            .connect_timeout(Duration::from_secs(4))
            .timeout(Duration::from_secs(10))
            .build()
            .unwrap()
    });
    let stream = client
        .call(
            "getStream",
            &[serde_json::json!(id), serde_json::json!("mid")],
        )
        .await
        .map_err(|_| "Нет потока")?;
    if stream["preview"].as_bool() == Some(true) {
        return Err("Демо".into());
    }
    let url = stream["url"]
        .as_str()
        .filter(|v| v.starts_with("https://"))
        .ok_or("Нет адреса")?;
    // One bounded range of the compact 128 kbit/s stream. Never fall back to a full song.
    const MAX: usize = 144 * 1024;
    let offset = (duration / 4).clamp(0, 55) * 16000;
    let mut res = http
        .get(url)
        .header(
            "Range",
            format!("bytes={offset}-{}", offset + MAX as u64 - 1),
        )
        .send()
        .await
        .map_err(|_| "Нет связи")?;
    if res.status().as_u16() != 206 {
        return Err(format!("Диапазон недоступен {}", res.status().as_u16()));
    }
    let mut data = Vec::with_capacity(MAX);
    while let Some(bytes) = res.chunk().await.map_err(|_| "Загрузка")? {
        data.extend_from_slice(&bytes[..bytes.len().min(MAX - data.len())]);
        if data.len() == MAX {
            break;
        }
    }
    analyze(data).await
}

#[cfg(test)]
mod tests {
    #[test]
    fn native_model_and_tempo() {
        use windows::Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED};
        unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.unwrap();
        let m = super::open().unwrap();
        let encode = |tone: f32| {
            let v = (0..96000)
                .map(|i| {
                    (i as f32 * tone * std::f32::consts::TAU / 16000.).sin()
                        * 0.13
                        * (if i % 8000 < 1500 { 1. } else { 0.25 })
                })
                .collect::<Vec<_>>();
            super::describe(&m, &v, 16000).unwrap()
        };
        let a = encode(240.);
        assert_eq!(a.len(), 1184);
        assert!(a[1176].abs_diff(120) < 4);
        assert_ne!(a, encode(1200.));
        assert_eq!(a, encode(240.));
        drop(m);
        unsafe { RoUninitialize() };
    }
}
