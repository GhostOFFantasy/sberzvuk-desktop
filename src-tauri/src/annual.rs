//! Musical highlights only. No raw image, complete page or account secret is persisted.
use super::{forbidden, main_only, recap_journal, recap_key, S};
use serde_json::{json, Value};

const SLOT: &str = "highlights-2026-v1";
const FIELDS: [&str; 8] = [
    "minutes",
    "genre",
    "hit",
    "by",
    "hitMinutes",
    "artist",
    "first",
    "firstBy",
];

fn valid(v: &Value) -> bool {
    let Some(map) = v.as_object() else {
        return false;
    };
    if map.is_empty() || map.len() > FIELDS.len() + 1 {
        return false;
    }
    if !matches!(v["source"].as_str(), Some("cards" | "sber")) {
        return false;
    }
    if !FIELDS.iter().any(|key| map.contains_key(*key)) {
        return false;
    }
    if let (Some(a), Some(b)) = (v["minutes"].as_u64(), v["hitMinutes"].as_u64()) {
        if b > a {
            return false;
        }
    }
    map.iter().all(|(k, f)| match k.as_str() {
        "source" => true,
        "minutes" | "hitMinutes" => f.as_u64().is_some_and(|n| (1..=527040).contains(&n)),
        "hit" | "by" | "genre" | "artist" | "first" | "firstBy" => f.as_str().is_some_and(|s| {
            !s.trim().is_empty() && s.chars().count() <= 280 && !s.chars().any(char::is_control)
        }),
        _ => false,
    })
}
fn allowed(app: &crate::App, owner: &str) -> bool {
    !app.args.demo() && recap_key(app).is_ok_and(|v| v == owner)
}
#[tauri::command]
pub async fn annual_read(webview: tauri::Webview, app: S<'_>) -> Result<Value, String> {
    if !main_only(webview.label()) {
        return Err(forbidden().message);
    }
    if app.args.demo() {
        return Ok(Value::Null);
    }
    let owner = recap_key(&app).map_err(|e| e.message)?;
    let db = recap_journal(&app).map_err(|e| e.message)?;
    let value = db.meta(SLOT);
    let suppressed = value.as_deref() == Some("null");
    let saved = value
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .filter(valid);
    let binding = app.store.get("recapWebOwner");
    let linked = binding.as_str() == Some(owner.as_str());
    let existing = cfg!(windows)
        && (binding.is_null() || linked)
        && app.store.dir.join("auth-webview/EBWebView").is_dir()
        && app.store.get("embeddedAuthReset") != true
        && app.args.account_test.is_none()
        && app
            .profile
            .lock()
            .unwrap()
            .as_ref()
            .is_some_and(|p| !p.offline && !p.is_anonymous);
    if !allowed(&app, &owner) {
        return Ok(Value::Null);
    }
    Ok(
        json!({"owner":owner,"saved":saved,"windows":cfg!(windows),"existing":existing,"linked":linked,"suppressed":suppressed}),
    )
}

#[tauri::command]
pub async fn annual_save(
    webview: tauri::Webview,
    app: S<'_>,
    owner: String,
    fields: Value,
) -> Result<(), String> {
    if !main_only(webview.label()) {
        return Err(forbidden().message);
    }
    let db = recap_journal(&app).map_err(|e| e.message)?;
    if !allowed(&app, &owner) {
        return Err("Профиль изменился".into());
    }
    if !fields.is_null() && !valid(&fields) {
        return Err("Проверьте значения в карточках".into());
    }
    db.set_meta(SLOT, &fields.to_string())
        .map_err(|_| "Не удалось сохранить итоги".to_string())
}

#[cfg(windows)]
fn recognize(raw: &[u8]) -> windows::core::Result<Vec<Vec<String>>> {
    use windows::{
        core::HSTRING, Globalization::Language, Graphics::Imaging::*, Media::Ocr::OcrEngine,
        Storage::Streams::*,
    };
    let mut scans = Vec::new();
    let stream = InMemoryRandomAccessStream::new()?;
    let writer = DataWriter::CreateDataWriter(&stream)?;
    writer.WriteBytes(raw)?;
    writer.StoreAsync()?.join()?;
    writer.DetachStream()?;
    stream.Seek(0)?;
    let decoder = BitmapDecoder::CreateAsync(&stream)?.join()?;
    let (w, h) = (decoder.PixelWidth()?, decoder.PixelHeight()?);
    if w < 100 || h < 100 || u64::from(w) * u64::from(h) > 32_000_000 {
        return Ok(scans);
    }
    let max = OcrEngine::MaxImageDimension()?.min(2880);
    let engines = ["ru", "en-US"]
        .iter()
        .filter_map(|s| Language::CreateLanguage(&HSTRING::from(*s)).ok())
        .filter_map(|lang| OcrEngine::TryCreateFromLanguage(&lang).ok())
        .collect::<Vec<_>>();
    let mut last = 0;
    for size in [
        ((w.max(h) as f64) * 1.25) as u32,
        w.max(h) * 2,
        ((w.max(h) as f64) * 1.55) as u32,
    ] {
        let extent = size.min(max);
        if last == extent {
            continue;
        }
        last = extent;
        let bt = BitmapTransform::new()?;
        let scale = extent as f64 / w.max(h) as f64;
        bt.SetScaledWidth(((w as f64 * scale).round() as u32).max(1))?;
        bt.SetScaledHeight(((h as f64 * scale).round() as u32).max(1))?;
        let bm = decoder
            .GetSoftwareBitmapTransformedAsync(
                BitmapPixelFormat::Bgra8,
                BitmapAlphaMode::Ignore,
                &bt,
                ExifOrientationMode::IgnoreExifOrientation,
                ColorManagementMode::DoNotColorManage,
            )?
            .join()?;
        for engine in &engines {
            let r = engine.RecognizeAsync(&bm)?.join()?;
            let mut lines = Vec::new();
            for line in r.Lines()?.into_iter().take(42) {
                let text = line.Text()?.to_string();
                if !text.is_empty() && text.len() <= 600 {
                    lines.push(text);
                }
            }
            scans.push(lines);
        }
        bm.Close()?;
    }
    Ok(scans)
}

#[tauri::command]
pub async fn annual_import(
    webview: tauri::Webview,
    app: S<'_>,
    owner: String,
) -> Result<Value, String> {
    if !main_only(webview.label()) {
        return Err(forbidden().message);
    }
    if !allowed(&app, &owner) {
        return Err("Профиль изменился".into());
    }
    #[cfg(windows)]
    {
        let Some(files) = rfd::AsyncFileDialog::new()
            .set_title("Музыкальные карточки итогов Сбера • до 8 снимков")
            .add_filter("Карточки", &["png", "jpg", "jpeg"])
            .pick_files()
            .await
        else {
            return Ok(Value::Null);
        };
        if files.len() > 8 {
            return Err("Выберите не больше восьми снимков за один раз".into());
        }
        let result = tauri::async_runtime::spawn_blocking(move || {
            let mut images = Vec::new();
            for file in files {
                let path = file.path();
                if !path
                    .metadata()
                    .is_ok_and(|m| m.is_file() && m.len() <= 16 * 1024 * 1024)
                {
                    continue;
                }
                let Some(scans) = std::fs::read(path).ok().and_then(|v| recognize(&v).ok()) else {
                    continue;
                };
                if !scans.is_empty() {
                    images.push(scans);
                }
            }
            images
        })
        .await
        .map_err(|_| "Не удалось прочитать изображения".to_string())?;
        if !allowed(&app, &owner) {
            return Err("Профиль изменился".into());
        }
        if result.is_empty() {
            return Err("Не удалось распознать карточки. Проверьте языки распознавания Windows или введите значения вручную.".into());
        }
        Ok(json!(result))
    }
    #[cfg(not(windows))]
    Ok(Value::Null)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_music_fields() {
        assert!(valid(
            &json!({"source":"cards","minutes":340,"artist":"Пример"})
        ));
        for data in [
            json!({"source":"sber","minutes":20,"hitMinutes":21}),
            json!({"source":"cards","genre":""}),
            json!({"source":"cards","url":"other"}),
            json!({"source":"sber","artist":"ok","extra":3}),
            json!({"source":"cards","minutes":-120}),
        ] {
            assert!(!valid(&data));
        }
    }
    #[test]
    #[cfg(windows)]
    #[ignore = "Manually supplied local screenshots"]
    fn check_cards() {
        let root = std::env::var("NOVA_MUSIC_FIXTURES").unwrap();
        let paths: Vec<String> = serde_json::from_str(&root).unwrap();
        let scans = paths
            .iter()
            .map(|p| recognize(&std::fs::read(p).unwrap()).unwrap())
            .collect::<Vec<_>>();
        assert!(scans.iter().all(|s| !s.is_empty()));
        let dest = std::env::var("NOVA_MUSIC_RESULT").unwrap();
        std::fs::write(dest, serde_json::to_vec(&scans).unwrap()).unwrap();
    }
}

// Dedicated WebView for the official musical slides. Deny login redirects,
// pop-ups and permissions. Never provide an app token or read session data.
#[cfg(any(test, windows))]
fn presentation_url(url: &url::Url) -> bool {
    url.scheme() == "https"
        && url.host_str() == Some("digital.sber.ru")
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
        && matches!(
            url.path().trim_end_matches('/'),
            "/promo/itogi_goda" | "/promo/itogi_goda/report"
        )
}

#[cfg(windows)]
async fn music_cards(handle: tauri::AppHandle, app: &crate::App, owner: &str) -> Option<Value> {
    use std::sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    };
    use std::time::Duration;
    use tauri::{
        webview::{NewWindowResponse, PermissionResponse},
        Manager, WebviewUrl, WebviewWindowBuilder,
    };
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2_8;
    use windows::core::Interface;
    let label = "recap-music";
    if handle.get_webview(label).is_some() || handle.get_webview("zvuk-auth").is_some() {
        return None;
    }
    let epoch = app.client.session_epoch();
    let url="https://digital.sber.ru/promo/itogi_goda/?utm_source=dzo_zvuk&utm_medium=free&utm_campaign=itogi_goda2026";
    let stopped = Arc::new(AtomicBool::new(false));
    let nav = stopped.clone();
    let window = WebviewWindowBuilder::new(
        &handle,
        label,
        WebviewUrl::External("about:blank".parse().ok()?),
    )
    .visible(false)
    .focused(false)
    .skip_taskbar(true)
    .inner_size(460.0, 815.0)
    .data_directory(app.store.dir.join("auth-webview"))
    .disable_drag_drop_handler()
    .on_navigation(move |url| {
        if url.as_str() == "about:blank" || presentation_url(url) {
            return true;
        }
        nav.store(true, Ordering::Relaxed);
        false
    })
    .on_new_window(|_, _| NewWindowResponse::Deny)
    .on_permission_request(|_, _| PermissionResponse::Deny)
    .on_download(|_, _| false)
    .build()
    .ok()?;
    struct Close(tauri::WebviewWindow);
    impl Drop for Close {
        fn drop(&mut self) {
            let _ = self.0.destroy();
        }
    }
    let _close = Close(window.clone());
    let (tx, rx) = tokio::sync::oneshot::channel();
    window
        .with_webview(move |w| {
            let muted = unsafe {
                w.controller()
                    .CoreWebView2()
                    .and_then(|core| core.cast::<ICoreWebView2_8>())
                    .and_then(|audio| audio.SetIsMuted(true))
            }
            .is_ok();
            let _ = tx.send(muted);
        })
        .ok()?;
    if !tokio::time::timeout(Duration::from_secs(2), rx)
        .await
        .ok()?
        .ok()?
    {
        return None;
    }
    window.navigate(url.parse().ok()?).ok()?;
    let mut fields = json!({"source":"sber"});
    for _ in 0..28 {
        tokio::time::sleep(Duration::from_millis(550)).await;
        if stopped.load(Ordering::Relaxed)
            || !allowed(app, owner)
            || epoch != app.client.session_epoch()
            || app.store.get("recapEnabled") == false
            || handle.get_webview("main").is_none()
        {
            return None;
        }
        if !presentation_url(&window.url().ok()?) {
            continue;
        }
        let (tx, mut rx) = tokio::sync::mpsc::channel(1);
        window
            .eval_with_callback(include_str!("annual_slide.js"), move |raw| {
                let _ = tx.try_send(raw);
            })
            .ok()?;
        let raw = tokio::time::timeout(Duration::from_secs(1), rx.recv())
            .await
            .ok()??;
        if raw.len() > 6144 {
            return None;
        }
        let entry: Value = serde_json::from_str(&raw).ok()?;
        if let Some(map) = entry["fields"].as_object() {
            for name in FIELDS {
                if let Some(value) = map.get(name).filter(|v| v.as_str() != Some("")) {
                    fields[name] = value.clone();
                }
            }
        }
        if entry["end"] == true {
            break;
        }
    }
    (valid(&fields)
        && fields["minutes"].is_number()
        && fields["hit"].is_string()
        && fields["artist"].is_string()
        && allowed(app, owner)
        && epoch == app.client.session_epoch())
    .then_some(fields)
}

#[tauri::command]
pub async fn annual_web(
    webview: tauri::Webview,
    handle: tauri::AppHandle,
    app: S<'_>,
    owner: String,
    manual: bool,
) -> Result<Value, String> {
    if !main_only(webview.label()) {
        return Err(forbidden().message);
    }
    if !allowed(&app, &owner)
        || app.args.account_test.is_some()
        || app.store.get("recapEnabled") == false
        || app.store.get("embeddedAuthReset") == true
        || !app.store.dir.join("auth-webview/EBWebView").is_dir()
        || !app
            .profile
            .lock()
            .unwrap()
            .as_ref()
            .is_some_and(|p| !p.offline && !p.is_anonymous)
        || match app.store.get("recapWebOwner").as_str() {
            Some(bound) => bound != owner,
            None => !manual,
        }
    {
        return Ok(Value::Null);
    }
    #[cfg(windows)]
    if let Some(fields) = music_cards(handle, &app, &owner).await {
        return Ok(fields);
    }
    Ok(Value::Null)
}

#[cfg(test)]
#[test]
fn presentation_is_scoped() {
    for ok in [
        "https://digital.sber.ru/promo/itogi_goda/",
        "https://digital.sber.ru/promo/itogi_goda/report?year=2026",
    ] {
        assert!(presentation_url(&url::Url::parse(ok).unwrap()));
    }
    for bad in [
        "https://id.sber.ru/",
        "https://digital.sber.ru/",
        "https://digital.sber.ru/promo/itogi_goda/login",
        "https://digital.sber.ru.other.test/promo/itogi_goda",
        "http://digital.sber.ru/promo/itogi_goda",
    ] {
        assert!(!presentation_url(&url::Url::parse(bad).unwrap()));
    }
}
