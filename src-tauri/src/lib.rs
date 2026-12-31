//! Zvuk Glass — общий код для Windows и Android. На Android часть возможностей Windows недоступна
//! (миниатюра в панели задач, снимки окна, автосинхронизация клипа по звуку) — там свои реализации.
#![cfg_attr(
    not(windows),
    allow(unused_imports, dead_code, unused_variables, unused_mut)
)]

#[cfg_attr(windows, path = "auth_webview_windows.rs")]
#[cfg_attr(not(windows), path = "auth_webview_other.rs")]
mod auth_webview;
mod clips;
mod games;
mod flow;
#[cfg(windows)]
mod flow_audio;
#[cfg(windows)]
mod separator;
#[cfg(windows)]
mod verse;

#[tauri::command]
async fn verse_model(webview: tauri::Webview, app: S<'_>, install: bool) -> Result<bool, String> {
    if !main_only(webview.label()) { return Err("Доступ запрещён".into()); }
    #[cfg(windows)]
    return verse::available(app.store.dir.clone(), install, |percent| {
        let _ = webview.emit("verse:download", percent);
    }).await;
    #[cfg(not(windows))]
    Ok(false)
}

#[tauri::command]
async fn verse_analyze(webview: tauri::Webview, app: S<'_>, request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    if !main_only(webview.label()) { return Err("Доступ запрещён".into()); }
    #[cfg(windows)]
    {
        let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else { return Err("Нужен блок PCM".into()); };
        return verse::process(app.store.dir.clone(), bytes).await.map(tauri::ipc::Response::new);
    }
    #[cfg(not(windows))]
    Err("Для этой модели требуется Windows".into())
}

#[tauri::command]
async fn resonance_demix(
    webview: tauri::Webview,
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    if !main_only(webview.label()) {
        return Err("Доступ запрещён".into());
    }
    #[cfg(windows)]
    {
        let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
            return Err("Нужен блок PCM".into());
        };
        return separator::process(bytes).await.map(tauri::ipc::Response::new);
    }
    #[cfg(not(windows))]
    Err("Для разделения партий требуется Windows".into())
}
#[cfg_attr(windows, path = "crypt_windows.rs")]
#[cfg_attr(not(windows), path = "crypt_other.rs")]
mod crypt;
mod lyrics;
mod media;
#[cfg(target_os = "android")]
mod mobile;
mod net;
mod originals;
mod recap;
mod annual;
mod store;
#[cfg_attr(windows, path = "sync_windows.rs")]
#[cfg_attr(not(windows), path = "sync_other.rs")]
mod sync;
mod translation;
#[cfg_attr(windows, path = "updates_windows.rs")]
#[cfg_attr(not(windows), path = "updates_android.rs")]
mod updates;
#[cfg_attr(windows, path = "winx_windows.rs")]
#[cfg_attr(not(windows), path = "winx_other.rs")]
mod winx;
#[cfg(windows)]
mod app_icons;
mod zvuk;

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{json, Value};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, RunEvent, State, WebviewUrl,
    WebviewWindow, WebviewWindowBuilder, WindowEvent,
};
use tokio::sync::watch;

use crate::store::Store;
use crate::translation::lyrics_translate;
use crate::zvuk::{ApiError, Profile, ZvukClient};

// ---------- Аргументы запуска ----------
#[derive(Default, Clone)]
struct Args {
    /// путь к PNG — служебный режим проверки интерфейса (анонимный вход, временные настройки)
    screenshot: Option<PathBuf>,
    route: Option<String>,
    extra: Option<String>,
    vizstyle: Option<String>,
    login_preview: bool,
    updtest: bool,
    /// Переносной тест: отдельные данные, свой экземпляр и никакой установки обновлений.
    portable: bool,
    /// Проверка реального аккаунта на заранее скопированном профиле внутри рабочей папки.
    account_test: Option<PathBuf>,
}

impl Args {
    fn parse() -> Self {
        let mut a = Args::default();
        for x in std::env::args().skip(1) {
            let (k, v) = match x.split_once('=') {
                Some((k, v)) => (k.to_string(), Some(v.to_string())),
                None => (x.clone(), None),
            };
            match k.as_str() {
                "--screenshot" => {
                    a.screenshot = Some(
                        v.map(PathBuf::from)
                            .unwrap_or_else(|| PathBuf::from("screenshot.png")),
                    )
                }
                "--route" => a.route = v,
                "--extra" => a.extra = v,
                "--vizstyle" => a.vizstyle = v,
                "--login-preview" => a.login_preview = true,
                "--updtest" => a.updtest = true,
                "--portable" => a.portable = true,
                "--account-test" => a.account_test = v.map(PathBuf::from),
                _ => {}
            }
        }
        if cfg!(feature = "preview-build") {
            // Ручной тестовый EXE обязан работать автономно даже без аргументов командной строки.
            a.portable = true;
        }
        a
    }
    fn demo(&self) -> bool {
        self.screenshot.is_some() && self.account_test.is_none()
    }
}

// ---------- Состояние ----------
struct App {
    args: Args,
    store: Store,
    client: ZvukClient,
    profile: Mutex<Option<Profile>>,
    auth_ready: watch::Receiver<bool>,
    embedded_auth: auth_webview::EmbeddedAuth,
    clips: clips::Clips,
    games: games::Games,
    sync: sync::Sync,
    lyrics: lyrics::Lyrics,
    streams: media::Streams,
    recap: recap::Library,
    updates: Arc<updates::Updates>,
    shot_taken: AtomicBool,
}

type S<'a> = State<'a, Arc<App>>;

fn err(code: &str, msg: impl Into<String>) -> ApiError {
    ApiError::new(code, msg)
}

/// Метка главного окна приложения.
const MAIN_LABEL: &str = "main";

/// Команды приложения по умолчанию доступны любому вебвью, а встроенное окно входа грузит чужой сайт.
/// Поэтому всё, что трогает аккаунт, токен, ключи, настройки, файлы, буфер и обновление, принимаем только от главного окна.
fn main_only(label: &str) -> bool {
    label == MAIN_LABEL
}

fn forbidden() -> ApiError {
    err("FORBIDDEN", "Команда доступна только главному окну приложения")
}

#[tauri::command]
async fn app_icon(
    app: S<'_>,
    webview: tauri::Webview,
    window: WebviewWindow,
    mode: Option<String>,
    png: Option<String>,
    refresh: Option<bool>,
) -> Result<Value, String> {
    if !main_only(webview.label()) || !main_only(window.label()) {
        return Err("Доступно только в главном окне".into());
    }
    #[cfg(windows)]
    {
        let state = app.inner().clone();
        return tauri::async_runtime::spawn_blocking(move || {
            app_icons::update(&state, window, mode, png, refresh.unwrap_or(false))
        }).await.map_err(|_| "Не удалось обновить значок")?;
    }
    #[cfg(not(windows))]
    {
        let _ = (app, window, mode, png, refresh);
        Err("Доступно в Windows".into())
    }
}

#[tauri::command]
async fn flow_action(app: S<'_>, webview: tauri::Webview, owner: String, op: String, data: Value) -> Result<Value, String> {
    let allowed = || app.profile.lock().unwrap().as_ref().is_some_and(|p|
        !p.is_anonymous && !p.offline && !p.id.is_empty() && p.id == owner);
    if !main_only(webview.label()) || !allowed() { return Err("Сменился профиль".into()) }
    let value = flow::dispatch(&app.store.dir, &app.client, &owner, op, data).await?;
    if !allowed() { return Err("Сменился профиль".into()) }
    Ok(value)
}

// ---------- Игры ----------
#[tauri::command]
async fn games_config(
    app: S<'_>,
    webview: tauri::Webview,
    check: Option<bool>,
) -> Result<Value, ApiError> {
    if !main_only(webview.label()) {
        return Err(forbidden());
    }
    Ok(app.games.list(check.unwrap_or(true)))
}
#[tauri::command]
async fn games_download(app: S<'_>, webview: tauri::Webview, id: String) -> Result<(), ApiError> {
    if !main_only(webview.label()) {
        return Err(forbidden());
    }
    app.games
        .install(&id)
        .await
        .map_err(|e| err("GAMES_DOWNLOAD", e))
}
#[tauri::command]
fn games_remove(app: S<'_>, webview: tauri::Webview, id: String) -> Result<(), ApiError> {
    if !main_only(webview.label()) {
        return Err(forbidden());
    }
    app.games.remove(&id).map_err(|e| err("GAMES_REMOVE", e))
}

// ---------- Вход ----------
async fn init_auth(app: &App) {
    if app.args.login_preview {
        return;
    }
    if app.args.demo() {
        if let Ok(Some(t)) = app.client.anonymous_token().await {
            app.client.set_token(Some(t));
            if let Ok(p) = app.client.profile_with(app.client.token().as_deref()).await {
                *app.profile.lock().unwrap() = Some(p);
            }
        }
        return;
    }
    let Some(token) = app.store.read_secret("token") else {
        return;
    };
    app.client.set_token(Some(token.clone()));
    match app.client.profile_with(Some(&token)).await {
        Ok(p) if p.is_anonymous => {
            app.client.set_token(None);
        }
        Ok(p) => {
            if !p.id.is_empty() {
                let key=recap::owner_key(&p.id);
                // Only an already authenticated upgrade may adopt the untagged database.
                let _ = app.recap.journal(&app.store.dir, &key, true);
                app.store.set("recapLastOwner",json!(key));
            }
            *app.profile.lock().unwrap() = Some(p)
        },
        // Нет сети или временная блокировка — работаем с сохранённым токеном, профиль подтянем позже
        Err(_) => {
            *app.profile.lock().unwrap() = Some(Profile {
                id: String::new(),
                name: None,
                image: None,
                is_anonymous: false,
                token: None,
                offline: true,
            })
        }
    }
}

fn auth_json(app: &App) -> Value {
    let demo = app.args.demo();
    let p = app.profile.lock().unwrap();
    match (app.client.token(), p.as_ref()) {
        (Some(_), Some(p)) => json!({
            "authorized": true, "demo": demo,
            "profile": { "id": p.id, "name": p.name, "image": p.image, "isAnonymous": p.is_anonymous, "offline": p.offline }
        }),
        _ => json!({ "authorized": false, "demo": demo }),
    }
}

#[tauri::command]
async fn auth_state(app: S<'_>) -> Result<Value, ApiError> {
    let mut rx = app.auth_ready.clone();
    let _ = rx.wait_for(|r| *r).await;
    Ok(auth_json(&app))
}

async fn authenticate_token(app: &App, token: String) -> Result<Value, ApiError> {
    let token = token.trim().to_string();
    let ok = token.len() >= 16
        && token
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'));
    if !ok {
        return Err(err("BAD_TOKEN", "Похоже, это не токен Zvuk"));
    }
    let p = app.client.profile_with(Some(&token)).await?;
    if p.is_anonymous {
        return Err(err(
            "ANON",
            "Сессия пока гостевая — завершите вход в аккаунт на открытой странице",
        ));
    }
    {
        let mut current = app.profile.lock().unwrap();
        app.client.set_token(Some(token.clone()));
        if !p.id.is_empty() && !app.args.demo() {
            app.store.set("recapLastOwner",json!(recap::owner_key(&p.id)));
        }
        *current = Some(p);
    }
    if !app.args.demo() {
        app.store
            .write_secret("token", Some(&token))
            .map_err(|e| err("SECRET_STORAGE", e))?;
    }
    Ok(auth_json(app))
}

#[tauri::command]
async fn auth_token(
    app: S<'_>,
    webview: tauri::Webview,
    token: String,
) -> Result<Value, ApiError> {
    if !main_only(webview.label()) {
        return Err(forbidden());
    }
    authenticate_token(&app, token).await
}

#[tauri::command]
fn auth_logout(app: S<'_>, handle: AppHandle, webview: tauri::Webview) -> Value {
    if !main_only(webview.label()) {
        return Value::Null;
    }
    auth_webview::logout(&handle, &app);
    app.store.set("recapLastOwner",Value::Null);
    app.store.set("recapWebOwner",Value::Null);
    app.client.set_token(None);
    *app.profile.lock().unwrap() = None;
    let _ = app.store.write_secret("token", None);
    auth_json(&app)
}

// ---------- API Zvuk ----------
#[tauri::command]
async fn zvuk_call(
    app: S<'_>,
    webview: tauri::Webview,
    method: String,
    args: Vec<Value>,
) -> Result<Value, ApiError> {
    // Чужой странице нельзя ходить в аккаунт с токеном пользователя.
    if !main_only(webview.label()) {
        return Err(forbidden());
    }
    if method == "originalAudio" || method == "originalLyrics" {
        let url = args.first().and_then(Value::as_str).unwrap_or_default();
        if method == "originalLyrics" {
            return Ok(json!(originals::lyrics(url).await));
        }
        if !originals::permitted(url, false) {
            return Err(forbidden());
        }
        return Ok(json!({ "url": app.streams.register(url), "quality": "original", "original": "catalog" }));
    }
    if method == "prepareNextAudio" {
        let Some(source) = args.first().and_then(Value::as_str) else {
            return Ok(Value::Bool(false));
        };
        let compact = args.get(1).and_then(Value::as_bool) == Some(true);
        return Ok(Value::Bool(app.streams.prepare(source, compact).await));
    }
    let mut r = app.client.call(&method, &args).await?;
    // Поток идёт через свой протокол: так Web Audio может его анализировать
    if method == "getStream" {
        if let Some(url) = r.get("url").and_then(Value::as_str).map(String::from) {
            r["url"] = json!(app.streams.register(&url));
        }
    }
    Ok(r)
}

// ---------- Годовые итоги: локальный журнал + бережный импорт истории Zvuk ----------
fn recap_period(year: u32) -> Option<(i64, i64)> {
    use chrono::{Local, TimeZone};
    let (start, end): ((i32, u32, u32), (i32, u32, u32)) = if year == 2026 {
        // Первый выпуск использует доступную серверную историю и не притворяется полным годом.
        ((2026, 1, 1), (2026, 12, 1))
    } else if year >= 2027 {
        (((year - 1) as i32, 12, 1), (year as i32, 12, 1))
    } else {
        return None;
    };
    let local_ms = |(y, m, d): (i32, u32, u32)| {
        Local
            .with_ymd_and_hms(y, m, d, 0, 0, 0)
            .single()
            .map(|v| v.timestamp_millis())
    };
    Some((local_ms(start)?, local_ms(end)?))
}

fn current_recap_year(now_ms: i64) -> u32 {
    use chrono::{Datelike, Local, TimeZone};
    Local
        .timestamp_millis_opt(now_ms)
        .single()
        .map(|now| {
            if now.month() == 12 {
                now.year() as u32 + 1
            } else {
                now.year() as u32
            }
        })
        .unwrap_or(2027)
}

/// Сколько записей истории берём за один запрос. Zvuk отдаёт всю доступную историю за один
/// вызов, а на границе страницы может вернуть на запись меньше запрошенного — поэтому о конце
/// истории судим только по пустой странице, а не по «меньше лимита».
const RECAP_PAGE: i64 = 5000;
/// Страховка от бесконечной пагинации: 40 страниц — это 200 тысяч записей.
const RECAP_MAX_PAGES: usize = 40;

fn recap_key(app:&App) -> Result<String,ApiError> {
    if app.args.demo() { return Ok(recap::owner_key("demo")); }
    let guard=app.profile.lock().unwrap();
    if let Some(p)=guard.as_ref().filter(|p| !p.is_anonymous) {
        if !p.id.is_empty() { return Ok(recap::owner_key(&p.id)); }
        if p.offline {
            if let Some(key)=app.store.get("recapLastOwner").as_str() { return Ok(key.to_owned()); }
        }
    }
    Err(err("RECAP_ACCOUNT","Профиль для итогов пока недоступен"))
}

fn recap_journal(app:&App) -> Result<Arc<recap::RecapStore>,ApiError> {
    app.recap.journal(&app.store.dir, &recap_key(app)?, false)
        .map_err(|e|err("RECAP_DB",e.to_string()))
}

async fn recap_sync_remote(app: &App, journal: &recap::RecapStore, session: u64, force: bool) -> Result<Value, ApiError> {
    if app.client.token().is_none() {
        return Ok(json!({ "skipped": true, "reason": "unauthorized" }));
    }
    let mut last = journal.remote_sync.lock().await;
    if app.client.session_epoch()!=session { return Err(err("STALE","Сменился профиль")); }
    // Проверяем под блокировкой: первый переход и фоновый импорт могут совпасть.
    // Данные из SQLite при этом всегда читаются заново, включая текущий трек.
    if !force && last.is_some_and(|(epoch, at)| {
        epoch == session && at.elapsed() < Duration::from_secs(60)
    }) {
        return Ok(json!({ "skipped": true, "reason": "recent", "lastSyncMs": journal.last_sync() }));
    }
    let mut offset = 0i64;
    let mut imported = 0usize;
    let mut fetched = 0usize;
    let mut pages = 0usize;
    loop {
        let page = app.client.listening_history_page(RECAP_PAGE, offset).await?;
        if session != app.client.session_epoch() {
            return Err(err("STALE", "Сессия изменилась во время синхронизации"));
        }
        let raw_count = page.get("rawCount").and_then(Value::as_i64).unwrap_or(0);
        // Пустая страница — единственный надёжный признак конца истории.
        if raw_count <= 0 {
            break;
        }
        let empty = Vec::new();
        let items = page
            .get("items")
            .and_then(Value::as_array)
            .unwrap_or(&empty);
        imported += journal
            .import_remote(items)
            .map_err(|e| err("RECAP_DB", e.to_string()))?;
        fetched += raw_count as usize;
        pages += 1;
        offset += RECAP_PAGE;
        if pages >= RECAP_MAX_PAGES {
            return Err(err("RECAP_HISTORY_LIMIT", "История слишком велика для одного импорта. Сохранённые события останутся, а следующий импорт продолжит работу."));
        }
    }
    let now = chrono::Utc::now().timestamp_millis();
    journal.set_last_sync(now);
    *last = Some((session, std::time::Instant::now()));
    let (_, remote_total) = journal.counts();
    Ok(
        json!({ "imported": imported, "fetched": fetched, "pages": pages, "remoteTotal": remote_total, "lastSyncMs": now }),
    )
}

#[tauri::command]
async fn recap_sync(webview: tauri::Webview, app: S<'_>) -> Result<Value, ApiError> {
    if !main_only(webview.label()) { return Err(forbidden()); }
    let epoch=app.client.session_epoch();
    let journal=recap_journal(&app)?;
    recap_sync_remote(&app, &journal, epoch, false).await
}

#[tauri::command]
fn recap_local_upsert(webview: tauri::Webview, app: S<'_>, event: Value) -> Result<bool, ApiError> {
    if !main_only(webview.label()) { return Err(forbidden()); }
    if !app.store.get("recapEnabled").as_bool().unwrap_or(true) {
        return Ok(false);
    }
    let Some((collection_start, _)) = recap_period(2027) else {
        return Ok(false);
    };
    if event.get("startedMs").and_then(Value::as_i64).unwrap_or(0) < collection_start {
        return Ok(false);
    }
    recap_journal(&app)?
        .upsert_local(&event)
        .map_err(|e| err("RECAP_DB", e.to_string()))?;
    Ok(true)
}

/// Открываем только новые файлы в системной папке загрузок. Путь не приходит из WebView.
#[tauri::command]
async fn recap_sleeve(
    handle: AppHandle,
    webview: tauri::Webview,
    year: u16,
    movie: bool,
    data: String,
) -> Result<String, ApiError> {
    use std::io::Write;
    if !main_only(webview.label()) {
        return Err(forbidden());
    }
    let fail = |message: String| err("RECAP_EXPORT", message);
    if data.len() > 32 * 1024 * 1024 || !(1990..=2200).contains(&year) {
        return Err(fail("Проверьте размер выпуска и год".into()));
    }
    let bytes = base64::Engine::decode(&base64::engine::general_purpose::STANDARD, data)
        .map_err(|e| fail(e.to_string()))?;
    let (ext, magic): (&str, &[u8]) = if movie {
        ("webm", &[0x1a, 0x45, 0xdf, 0xa3])
    } else {
        ("png", b"\x89PNG\r\n\x1a\n")
    };
    if !bytes.starts_with(magic) {
        return Err(fail("Неизвестный формат".into()));
    }
    let dir = handle.path().download_dir().map_err(|e| fail(e.to_string()))?;
    for n in 0..1000 {
        let suffix = if n == 0 { String::new() } else { format!(" ({n})") };
        let path = dir.join(format!("Zvuk Nova - {year}{suffix}.{ext}"));
        let mut file = match std::fs::OpenOptions::new().create_new(true).write(true).open(&path) {
            Ok(f) => f,
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(fail(e.to_string())),
        };
        file.write_all(&bytes).map_err(|e| fail(e.to_string()))?;
        return Ok(path.to_string_lossy().to_string());
    }
    Err(fail("Нет свободного имени для файла".into()))
}

#[tauri::command]
fn recap_state(webview: tauri::Webview, app: S<'_>) -> Result<Value, ApiError> {
    if !main_only(webview.label()) { return Err(forbidden()); }
    let journal=recap_journal(&app)?;
    let now = chrono::Utc::now().timestamp_millis();
    let current_year = current_recap_year(now);
    let (_, release_ms) = recap_period(current_year)
        .ok_or_else(|| err("RECAP_PERIOD", "Некорректный период итогов"))?;
    let (local_total, remote_total) = journal.counts();
    Ok(json!({
        "enabled": app.store.get("recapEnabled").as_bool().unwrap_or(true),
        "availableYear": current_year - 1,
        "currentYear": current_year,
        "nextReleaseMs": release_ms,
        "localTotal": local_total,
        "remoteTotal": remote_total,
        "lastSyncMs": journal.last_sync(),
    }))
}

#[tauri::command]
async fn recap_build(
    webview: tauri::Webview,
    app: S<'_>,
    year: u32,
    force: Option<bool>,
) -> Result<Value, ApiError> {
    if !main_only(webview.label()) { return Err(forbidden()); }
    let epoch=app.client.session_epoch();
    let journal=recap_journal(&app)?;
    let (start_ms, end_ms) = recap_period(year)
        .ok_or_else(|| err("RECAP_PERIOD", "Итоги доступны начиная с 2026 года"))?;
    let mut remote = Value::Null;
    let mut warning = None;
    if app.client.token().is_some() {
        match recap_sync_remote(&app, &journal, epoch, force.unwrap_or(false)).await {
            Ok(value) => remote = value,
            Err(error) => warning = Some(error.message),
        }
    } else {
        warning = Some("Войдите в аккаунт Zvuk, чтобы добавить серверную историю.".into());
    }
    if app.client.session_epoch()!=epoch { return Err(err("STALE","Сменился профиль")); }
    let missing_tracks = journal.remote_ids_missing_metadata();
    if app.client.token().is_some() && !missing_tracks.is_empty() {
        match app.client.get_tracks(&missing_tracks).await {
            Ok(tracks) => {
                journal
                    .update_remote_tracks(&tracks)
                    .map_err(|e| err("RECAP_DB", e.to_string()))?;
            }
            Err(_) => {
                if warning.is_none() {
                    warning = Some(
                        "Часть карточек треков не обновилась. События и даты сохранены.".into(),
                    );
                }
            }
        }
    }
    let (events, matched) = journal.canonical_events(start_ms, end_ms);
    let mut release_ids = events
        .iter()
        .filter_map(|event| {
            event
                .pointer("/track/release/id")
                .and_then(Value::as_str)
                .map(String::from)
        })
        .collect::<Vec<_>>();
    release_ids.sort();
    release_ids.dedup();
    let mut genres = journal.genre_map(&release_ids);
    let missing = release_ids
        .iter()
        .filter(|id| !genres.contains_key(*id))
        .cloned()
        .collect::<Vec<_>>();
    if app.client.token().is_some() && !missing.is_empty() {
        for chunk in missing.chunks(40) {
            match app.client.release_genres(chunk).await {
                Ok(releases) => {
                    for release in releases.as_array().into_iter().flatten() {
                        let Some(id) = release.get("id").and_then(Value::as_str) else {
                            continue;
                        };
                        let names = release
                            .get("genres")
                            .and_then(Value::as_array)
                            .map(|items| {
                                items
                                    .iter()
                                    .filter_map(|g| {
                                        g.get("name").and_then(Value::as_str).map(String::from)
                                    })
                                    .collect::<Vec<_>>()
                            })
                            .unwrap_or_default();
                        let _ = journal.save_genres(
                            id,
                            &names,
                            chrono::Utc::now().timestamp_millis(),
                        );
                        genres.insert(id.to_owned(), names);
                    }
                }
                Err(_) => break,
            }
        }
    }
    let actual_start = events
        .iter()
        .filter_map(|event| event.get("playedMs").and_then(Value::as_i64))
        .min();
    let actual_end = events
        .iter()
        .filter_map(|event| event.get("playedMs").and_then(Value::as_i64))
        .max();
    let now = chrono::Utc::now().timestamp_millis();
    let (local_total, remote_total) = journal.counts();
    let mut result = json!({
        "year": year,
        "period": {
            "startMs": start_ms, "endMs": end_ms,
            "actualStartMs": actual_start, "actualEndMs": actual_end,
            "partial": year == 2026,
            "ready": year == 2026 || now >= end_ms,
            "current": now >= start_ms && now < end_ms,
        },
        "genres": genres,
        "stats": { "matched": matched, "localTotal": local_total, "remoteTotal": remote_total },
        "sync": remote,
        "warning": warning,
    });
    if app.client.session_epoch()!=epoch { return Err(err("STALE","Сменился профиль")); }
    result["events"] = Value::Array(events);
    Ok(result)
}

// ---------- Настройки ----------
#[tauri::command]
fn settings_get(app: S<'_>) -> Value {
    let mut p = app.store.public();
    p.insert("mediaUrls".into(), media::media_urls(&app.store));
    p.insert("freshInstall".into(), json!(app.store.fresh));
    Value::Object(p)
}

#[tauri::command]
fn settings_set(app: S<'_>, webview: tauri::Webview, patch: Value) -> bool {
    if !main_only(webview.label()) {
        return false;
    }
    if let Some(o) = patch.as_object() {
        app.store.update(|d| {
            for k in store::PUBLIC_KEYS {
                if let Some(v) = o.get(k) {
                    d.insert(k.to_string(), v.clone());
                }
            }
            true
        });
    }
    true
}

#[tauri::command]
async fn originals_catalog(
    app: S<'_>,
    webview: tauri::Webview,
    force: bool,
) -> Result<Value, ApiError> {
    if !main_only(webview.label()) {
        return Err(forbidden());
    }
    originals::catalog(&app.store.dir, force)
        .await
        .map_err(|message| err("ORIGINALS", message))
}

// Обложки на CDN могут быть доступны для <img>, но не для пикселей WebGL.
// Этот резервный путь не передаёт cookies, токены и заголовки плеера.
fn artwork_url(raw: &str) -> Option<url::Url> {
    let url = url::Url::parse(raw).ok()?;
    let host = url.domain()?;
    let trusted = ["zvuk.com", "zvooq.com"]
        .iter()
        .any(|base| host == *base || host.ends_with(&format!(".{base}")));
    (trusted
        && url.scheme() == "https"
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none())
    .then_some(url)
}

#[tauri::command]
async fn track_artwork(webview: tauri::Webview, url: String) -> Result<tauri::ipc::Response, ApiError> {
    if !main_only(webview.label()) {
        return Err(forbidden());
    }
    const LIMIT: usize = 6 * 1024 * 1024;
    let url = artwork_url(&url).ok_or_else(forbidden)?;
    let unavailable = || err("ARTWORK", "Обложка недоступна");
    let client = crate::net::builder()
        .timeout(Duration::from_secs(8))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| unavailable())?;
    let mut res = client.get(url).send().await.map_err(|_| unavailable())?;
    let mime = res.headers().get("content-type").and_then(|v| v.to_str().ok())
        .and_then(|s| s.split(';').next()).unwrap_or_default().trim();
    if !res.status().is_success()
        || !matches!(mime, "image/jpeg" | "image/png" | "image/webp" | "image/avif" | "image/gif")
        || res.content_length().is_some_and(|n| n > LIMIT as u64)
    {
        return Err(unavailable());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(|_| unavailable())? {
        if chunk.len() > LIMIT - bytes.len() {
            return Err(unavailable());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(tauri::ipc::Response::new(bytes))
}

// ---------- Свои файлы ----------
#[tauri::command]
async fn media_pick(
    app: S<'_>,
    window: WebviewWindow,
    key: String,
    kind: String,
) -> Result<Value, ApiError> {
    if !main_only(window.label()) {
        return Err(forbidden());
    }
    if !media::MEDIA_KEYS.contains(&key.as_str()) {
        return Err(err("BAD_KEY", "bad key"));
    }
    #[cfg(windows)]
    {
        let video = kind == "video";
        let mut dlg = rfd::AsyncFileDialog::new().set_title(if video {
            "Выберите видео"
        } else {
            "Выберите изображение"
        });
        dlg = if video {
            dlg.add_filter("Видео", &["mp4", "webm", "m4v", "mkv", "mov"])
        } else {
            dlg.add_filter(
                "Изображения",
                &["jpg", "jpeg", "png", "webp", "gif", "bmp", "avif"],
            )
        };
        dlg = dlg.set_parent(&window);
        let Some(file) = dlg.pick_file().await else {
            return Ok(Value::Null);
        };
        media::adopt_media(&app.store, &key, file.path()).map_err(|m| err("MEDIA", m))
    }
    #[cfg(not(windows))]
    Err(err(
        "UNSUPPORTED",
        "Свои обои и видео пока доступны только в версии для Windows",
    ))
}

#[tauri::command]
fn media_clear(app: S<'_>, webview: tauri::Webview, key: String) -> bool {
    if !main_only(webview.label()) {
        return false;
    }
    if media::MEDIA_KEYS.contains(&key.as_str()) {
        media::drop_media(&app.store, &key);
    }
    true
}

// ---------- Плеер и окно ----------
#[tauri::command]
fn player_state(window: WebviewWindow, st: Value) {
    #[cfg(windows)]
    {
        let playing = st.get("playing").and_then(Value::as_bool).unwrap_or(false);
        winx::update_thumbar(&window, playing);
        let title = match st
            .get("title")
            .and_then(Value::as_str)
            .filter(|t| !t.is_empty())
        {
            Some(t) => format!(
                "{t} — {} · Zvuk Nova",
                st.get("artist").and_then(Value::as_str).unwrap_or("")
            ),
            None => "Zvuk Nova".into(),
        };
        let _ = window.set_title(&title);
    }
    // Android: уведомление «Сейчас играет» и экран блокировки
    #[cfg(target_os = "android")]
    mobile::call_bg(window.app_handle(), "update", st);
}


#[tauri::command]
fn thumbar_icons(window: WebviewWindow, icons: Value) {
    winx::set_thumb_icons(&window, &icons);
}

#[cfg(mobile)]
#[tauri::command]
fn win_action(_window: WebviewWindow, _action: String) -> bool {
    false
}

#[cfg(mobile)]
#[tauri::command]
fn win_state(_window: WebviewWindow) -> Value {
    json!({ "maximized": false, "mobile": true })
}

#[cfg(mobile)]
#[tauri::command]
fn set_zoom(_window: WebviewWindow, _factor: f64) {}

static COVER_BOUNDS: std::sync::Mutex<Option<(tauri::PhysicalPosition<i32>, tauri::PhysicalSize<u32>)>> =
    std::sync::Mutex::new(None);

#[cfg(desktop)]
#[tauri::command]
fn win_action(handle: AppHandle, action: String) -> bool {
    let Some(window) = handle.get_window("main") else {
        return false;
    };
    match action.as_str() {
        "minimize" => {
            let _ = window.minimize();
        }
        "toggleMaximize" => {
            if window.is_maximized().unwrap_or(false) {
                let _ = window.unmaximize();
            } else {
                let _ = window.maximize();
            }
        }
        "close" => {
            let _ = window.close();
        }
        "drag" => {
            let _ = window.start_dragging();
        }
        "fullscreen" => {
            let _ = window.set_fullscreen(true);
        }
        "windowed" => {
            let _ = window.set_fullscreen(false);
        }
        "cover" => {
            // Полноэкранный режим без системного перехода: окно на весь монитор и поверх остальных.
            // В системном полноэкранном режиме курсор замирал, а отключать композитинг нельзя —
            // визуализатор теряет кадры.
            if let Ok(Some(monitor)) = window.current_monitor() {
                if let (Ok(position), Ok(size)) = (window.outer_position(), window.outer_size()) {
                    if let Ok(mut guard) = COVER_BOUNDS.lock() {
                        *guard = Some((position, size));
                    }
                }
                let _ = window.unmaximize();
                // Невидимая рамка окна сдвигает содержимое внутрь — компенсируем, чтобы оно встало
                // ровно по границам монитора, а не со сдвигом вправо и вниз.
                let border = match (window.outer_position(), window.inner_position()) {
                    (Ok(outer), Ok(inner)) => (outer.x - inner.x, outer.y - inner.y),
                    _ => (0, 0),
                };
                let target = monitor.position();
                let _ = window.set_position(tauri::PhysicalPosition::new(target.x - border.0, target.y - border.1));
                let _ = window.set_size(*monitor.size());
                let _ = window.set_always_on_top(true);
            }
        }
        "uncover" => {
            let _ = window.set_always_on_top(false);
            if let Ok(mut guard) = COVER_BOUNDS.lock() {
                if let Some((position, size)) = guard.take() {
                    let _ = window.set_position(position);
                    let _ = window.set_size(size);
                }
            }
        }
        "cursor" => {
            // В полноэкранном режиме курсор замирал на экране, хотя указатель продолжал двигаться:
            // повторная установка позиции заставляет систему перерисовать его на том же месте.
            if let Ok(position) = window.cursor_position() {
                let _ = window.set_cursor_position(position);
            }
        }
        _ => {}
    }
    window.is_maximized().unwrap_or(false)
}

#[cfg(desktop)]
#[tauri::command]
fn win_shift(handle: AppHandle, dx: i32, dy: i32) -> bool {
    let Some(window) = handle.get_window("main") else {
        return false;
    };
    if let Ok(position) = window.outer_position() {
        let _ = window.set_position(tauri::PhysicalPosition::new(position.x + dx, position.y + dy));
    }
    true
}

#[cfg(desktop)]
#[tauri::command]
fn env_flag(name: String) -> bool {
    std::env::var(name)
        .map(|value| value == "1" || value.eq_ignore_ascii_case("true"))
        .unwrap_or(false)
}

#[cfg(desktop)]
#[tauri::command]
fn win_state(handle: AppHandle) -> Value {
    let window = handle.get_window("main");
    let maximized = window
        .as_ref()
        .and_then(|window| window.is_maximized().ok())
        .unwrap_or(false);
    let fullscreen = window
        .as_ref()
        .and_then(|window| window.is_fullscreen().ok())
        .unwrap_or(false);
    let monitor = window
        .as_ref()
        .and_then(|window| window.current_monitor().ok().flatten())
        .map(|monitor| {
            json!({
                "x": monitor.position().x,
                "y": monitor.position().y,
                "width": monitor.size().width,
                "height": monitor.size().height
            })
        });
    json!({ "maximized": maximized, "fullscreen": fullscreen, "monitor": monitor })
}

#[cfg(desktop)]
#[tauri::command]
fn set_zoom(handle: AppHandle, factor: f64) {
    let f = if factor.is_finite() {
        factor.clamp(0.75, 1.4)
    } else {
        1.0
    };
    if let Some(webview) = handle.get_webview("main") {
        let _ = webview.set_zoom(f);
    }
}

#[tauri::command]
#[allow(unused_variables)]
fn clipboard_write(handle: AppHandle, webview: tauri::Webview, text: String) -> bool {
    // Чужая страница не должна подменять буфер обмена.
    if !main_only(webview.label()) {
        return false;
    }
    #[cfg(windows)]
    return arboard::Clipboard::new()
        .and_then(|mut c| c.set_text(text))
        .is_ok();
    #[cfg(target_os = "android")]
    {
        use tauri_plugin_clipboard_manager::ClipboardExt;
        handle.clipboard().write_text(text).is_ok()
    }
}

/// Буфер обмена читается только по кнопке «Вставить» на экране входа.
#[tauri::command]
#[allow(unused_variables)]
fn clipboard_read(app: S<'_>, handle: AppHandle, webview: tauri::Webview) -> String {
    // В буфере может лежать только что вставленный токен — читать его можно только из главного окна.
    if !main_only(webview.label()) {
        return String::new();
    }
    if app.profile.lock().unwrap().is_some() {
        return String::new();
    }
    #[cfg(windows)]
    return arboard::Clipboard::new()
        .and_then(|mut c| c.get_text())
        .unwrap_or_default();
    #[cfg(target_os = "android")]
    {
        use tauri_plugin_clipboard_manager::ClipboardExt;
        handle.clipboard().read_text().unwrap_or_default()
    }
}

/// Открыть адрес в обычном браузере (только из белого списка — см. external_ok).
fn open_external(handle: &AppHandle, url: &str) {
    #[cfg(windows)]
    {
        let _ = handle;
        let _ = open::that_detached(url);
    }
    #[cfg(target_os = "android")]
    {
        use tauri_plugin_opener::OpenerExt;
        let _ = handle.opener().open_url(url, None::<&str>);
    }
}

/// Какие адреса можно открыть в обычном браузере: Zvuk, YouTube, GitHub (обновления) и консоль Google (ключ YouTube).
/// Всё остальное — даже если страница (или клип) попробует перейти по ссылке — не открывается.
fn external_ok(url: &str) -> bool {
    static RE: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
    RE.get_or_init(|| regex::Regex::new(r"^https://((www\.)?zvuk\.com|console\.cloud\.google\.com|(www\.|m\.)?youtube\.com|youtu\.be|github\.com|t\.me)/").unwrap()).is_match(url)
}

#[tauri::command]
fn shell_open(handle: AppHandle, url: String) -> bool {
    let ok = external_ok(&url);
    if ok {
        open_external(&handle, &url);
    }
    ok
}

// ---------- Клипы ----------
#[tauri::command]
fn yt_state(app: S<'_>) -> Value {
    json!({ "hasKey": app.store.has_secret("ytKey"), "cached": app.clips.size() })
}

#[tauri::command]
async fn yt_set_key(
    app: S<'_>,
    webview: tauri::Webview,
    key: String,
) -> Result<bool, ApiError> {
    if !main_only(webview.label()) {
        return Err(forbidden());
    }
    let key = key.trim().to_string();
    if key.len() < 20
        || !key
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err(err("BAD_KEY", "Похоже, это не ключ API"));
    }
    app.clips.check_key(&key).await?;
    app.store
        .write_secret("ytKey", Some(&key))
        .map_err(|message| err("SECRET_STORAGE", message))?;
    Ok(true)
}

#[tauri::command]
fn yt_clear_key(app: S<'_>, webview: tauri::Webview) -> bool {
    if !main_only(webview.label()) {
        return false;
    }
    let _ = app.store.write_secret("ytKey", None);
    true
}

/// track: { id, title, artists: [названия], duration }. force — искать заново.
#[tauri::command]
async fn yt_find(
    app: S<'_>,
    track: Value,
    force: Option<bool>,
    cached: Option<bool>,
) -> Result<Value, ApiError> {
    let id = zvuk::id_str(&track["id"]);
    let prev = app.clips.get(&id);
    // клип не нашёлся прежним подбором — один раз ищем заново улучшенным
    let stale = prev.as_ref().is_some_and(|p| {
        p["pick"].is_null()
            && p["manual"].is_null()
            && (p.get("v").and_then(Value::as_i64) != Some(clips::SEARCH_V)
                || clips::now_ms().saturating_sub(p["at"].as_i64().unwrap_or(0)) >= 86_400_000)
    });
    if let Some(p) = &prev {
        if !force.unwrap_or(false) && !stale {
            return Ok(p.clone());
        }
    }
    // только из кэша (уведомление о клипе): не тратим квоту YouTube на треки, которые просто слушают
    if cached.unwrap_or(false) {
        return Ok(match prev {
            Some(p) if !stale => p,
            _ => json!({ "uncached": true }),
        });
    }
    let Some(key) = app.store.read_secret("ytKey") else {
        let mut r = prev.unwrap_or(json!({}));
        r["error"] = json!("NO_KEY");
        return Ok(r);
    };
    let cands = app.clips.search(&key, &track).await?;
    // Ручной поиск возвращает варианты для выбора, не заменяя текущий клип.
    if track["query"].as_str().is_some_and(|q| !q.trim().is_empty()) {
        return Ok(json!({"cands": cands}));
    }
    let pick = clips::pick_index(&cands);
    let prev = app.clips.get(&id).or(prev).unwrap_or(json!({"offset":0}));
    let mut patch = json!({
        "cands": cands, "pick": pick, "at": clips::now_ms(), "v": clips::SEARCH_V
    });
    if prev["auto"]["locked"] == true && prev["manual"].is_null() {
        if let Some(i) = prev["pick"].as_u64() {
            let current = &prev["cands"][i as usize];
            patch["manual"] = current["id"].clone();
            patch["selected"] = current.clone();
        }
    }
    let entry = clips::update_entry(prev, &patch);
    Ok(app.clips.set(&id, entry))
}

#[tauri::command]
fn yt_update(app: S<'_>, track_id: Value, patch: Value) -> Value {
    let id = zvuk::id_str(&track_id);
    let e = app.clips.get(&id).unwrap_or_else(
        || json!({ "cands": [], "pick": null, "manual": null, "offset": 0, "at": clips::now_ms() }),
    );
    let mut allowed = json!({});
    for k in ["pick", "manual", "offset", "auto", "selected"] {
        if let Some(v) = patch.get(k) {
            allowed[k] = v.clone();
        }
    }
    app.clips.set(&id, clips::update_entry(e, &allowed))
}

// ---------- Тексты из LRCLIB ----------
/// Текст песни из открытой базы LRCLIB, если в Zvuk его нет или он без времени строк.
/// В LRCLIB уходят только исполнитель, название и длительность трека.
#[tauri::command]
async fn lyrics_external(
    app: S<'_>,
    id: Value,
    artist: String,
    title: String,
    duration: f64,
) -> Result<Value, ApiError> {
    let artist: String = artist.trim().chars().take(200).collect();
    let title: String = title.trim().chars().take(300).collect();
    if artist.is_empty() || title.is_empty() {
        return Ok(Value::Null);
    }
    Ok(app
        .lyrics
        .find(
            &zvuk::id_str(&id),
            &artist,
            &title,
            duration.clamp(0.0, 7200.0),
        )
        .await)
}

// ---------- Автосинхронизация клипа ----------
#[tauri::command]
async fn sync_file(
    app: S<'_>,
    webview: tauri::Webview,
    request: tauri::ipc::Request<'_>,
) -> Result<Value, ApiError> {
    if !main_only(webview.label()) {
        return Err(forbidden());
    }
    #[cfg(windows)]
    {
        let id = request.headers().get("x-nova-file").and_then(|h| h.to_str().ok()).unwrap_or("");
        let tauri::ipc::InvokeBody::Raw(data) = request.body() else { return Err(forbidden()) };
        if !id.starts_with("nova-file-") || id.len() > 60 || !(24000..=43200000).contains(&data.len()) {
            return Err(forbidden());
        }
        app.sync.prepare_data(id, data.clone(), true).await
    }
    #[cfg(not(windows))]
    Err(forbidden())
}

#[tauri::command]
async fn sync_prepare(app: S<'_>, webview: tauri::Webview, track_id: Value) -> Result<Value, ApiError> {
    if !main_only(webview.label()) {
        return Err(forbidden());
    }
    app.sync
        .prepare(&app.client, &zvuk::id_str(&track_id))
        .await
}

/// Устройство вывода звука сейчас (для запомненной задержки тракта).
#[tauri::command]
async fn sync_device() -> String {
    sync::output_device().await
}

#[tauri::command]
async fn sync_measure(
    app: S<'_>,
    track_id: Value,
    seconds: f64,
    lo: f64,
    hi: f64,
) -> Result<Value, ApiError> {
    app.sync
        .measure(&zvuk::id_str(&track_id), seconds, lo, hi)
        .await
}

/// Короткое моно-окно выбранного локального файла. Сеть и захват устройства не нужны.
#[tauri::command]
async fn sync_local(
    app: S<'_>,
    webview: tauri::Webview,
    track_id: Value,
    samples: Vec<i16>,
) -> Result<Value, ApiError> {
    if !main_only(webview.label()) {
        return Err(forbidden());
    }
    #[cfg(windows)]
    return app.sync.local(&zvuk::id_str(&track_id), samples).await;
    #[cfg(not(windows))]
    {
        let _ = (app, track_id, samples);
        Err(ApiError::new("SYNC", "Сравнение доступно только в Windows"))
    }
}

#[tauri::command]
fn yt_clear_cache(app: S<'_>) -> bool {
    app.clips.clear();
    true
}

#[tauri::command]
fn yt_parse(text: String) -> Option<String> {
    clips::parse_video_id(&text)
}

// ---------- Обновления ----------
#[tauri::command]
fn update_state(app: S<'_>, handle: AppHandle) -> Value {
    let mut state = app.updates.state(&handle);
    if app.args.portable || app.args.account_test.is_some() {
        state["state"] = json!("portable");
        state["portable"] = json!(true);
    }
    state
}

#[tauri::command]
async fn update_check(app: S<'_>, handle: AppHandle) -> Result<Value, ApiError> {
    // Тестовые копии не обращаются к релизам и ничего не скачивают.
    if app.args.portable || app.args.account_test.is_some() {
        return Ok(update_state(app, handle));
    }
    Ok(app.updates.check(&handle).await)
}

/// Скачивание найденного обновления — только по явному запросу пользователя.
/// Сама проверка метаданных идёт автоматически, а установщик (десятки мегабайт) — нет.
#[tauri::command]
fn update_download(app: S<'_>, handle: AppHandle, webview: tauri::Webview) -> bool {
    if !main_only(webview.label()) {
        return false;
    }
    if app.args.portable || app.args.account_test.is_some() {
        return false;
    }
    let u = app.updates.clone();
    // скачивание идёт в фоне, прогресс приходит событиями update:status
    tauri::async_runtime::spawn(async move {
        u.download(&handle).await;
    });
    true
}

#[tauri::command]
fn update_install(app: S<'_>, handle: AppHandle, webview: tauri::Webview) -> bool {
    if !main_only(webview.label()) {
        return false;
    }
    if !app.updates.has_ready() || app.updates.test || app.args.account_test.is_some() {
        return false;
    }
    app.store.flush();
    #[cfg(windows)]
    {
        let u = app.updates.clone();
        // установщик закрывает приложение сам; отвечаем интерфейсу сразу
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(150));
            let _ = handle;
            u.install(true);
        });
        true
    }
    // Android: системное окно установки APK (подтверждает пользователь)
    #[cfg(target_os = "android")]
    {
        let Some(path) = app.updates.ready_path() else {
            return false;
        };
        std::thread::spawn(move || {
            mobile::install_apk(&handle, &path);
        });
        true
    }
}

// ---------- Служебный режим снимков ----------
#[tauri::command]
fn debug_api_stats(app: S<'_>) -> Value {
    if app.args.screenshot.is_some() {
        json!({ "httpSent": crate::zvuk::http_sent() })
    } else {
        json!({})
    }
}

#[tauri::command]
fn screenshot_ready(app: S<'_>, window: WebviewWindow, delay: Option<u64>) {
    let Some(out) = app.args.screenshot.clone() else {
        return;
    };
    if app.shot_taken.swap(true, Ordering::SeqCst) {
        return;
    }
    let handle = window.app_handle().clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(delay.unwrap_or(1200)));
        let h2 = handle.clone();
        let path = out.clone();
        winx::capture_png(&window, out, move |r| {
            match r {
                Ok(()) => println!("SCREENSHOT_SAVED {}", path.display()),
                Err(e) => println!("SCREENSHOT_FAILED {e}"),
            }
            h2.exit(0);
        });
    });
}

/// Служебно: сообщение интерфейса в вывод (только в режиме снимков).
#[tauri::command]
fn debug_log(app: S<'_>, msg: String) {
    if app.args.screenshot.is_some() {
        println!("LOG {msg}");
    }
}

/// Служебно: настоящее движение мыши внутри окна (через DevTools-протокол), чтобы проверять :hover и т. п.
#[tauri::command]
fn debug_mouse(app: S<'_>, window: WebviewWindow, x: f64, y: f64, kind: Option<String>) {
    if app.args.screenshot.is_none() {
        return;
    }
    let kind = kind.unwrap_or_else(|| "mouseMoved".into());
    let (event_type, button, buttons) = match kind.as_str() {
        "mouseDragged" => ("mouseMoved", "left", 1),
        "rightPressed" => ("mousePressed", "right", 2),
        "rightDrag" => ("mouseMoved", "right", 2),
        "rightReleased" => ("mouseReleased", "right", 0),
        "mousePressed" => ("mousePressed", "left", 1),
        "mouseReleased" => ("mouseReleased", "left", 0),
        _ => (kind.as_str(), "left", 0),
    };
    let mut p = json!({ "type": event_type, "x": x, "y": y, "pointerType": "mouse" });
    if event_type != "mouseMoved" || buttons > 0 {
        p["button"] = json!(button);
        p["buttons"] = json!(buttons);
    }
    if matches!(event_type, "mousePressed" | "mouseReleased") {
        p["clickCount"] = json!(1);
    }
    winx::cdp(&window, "Input.dispatchMouseEvent", p.to_string());
}

/// Служебно: размер окна для проверки адаптивности. В обычном запуске команда ничего не делает.
#[tauri::command]
fn debug_resize(app: S<'_>, handle: AppHandle, width: f64, height: f64) {
    if app.args.screenshot.is_some() || app.args.account_test.is_some() {
        if let Some(window) = handle.get_window("main") {
            let _ = window.set_size(tauri::LogicalSize::new(width, height));
        }
    }
}

/// Яркость того, что сейчас видно в окне: уменьшенная серая копия кадра (ширина `width`, байт на точку,
/// base64). По ней интерфейс подбирает светлый или тёмный цвет над клипом. Кадр никуда не уходит и не сохраняется.
#[tauri::command]
async fn ui_probe(window: WebviewWindow, width: u32) -> Option<Value> {
    // Кадр окна отдаём только главному окну.
    if !main_only(window.label()) {
        return None;
    }
    use base64::Engine;
    let jpeg = winx::capture_jpeg(&window).await.ok()??;
    let w = width.clamp(32, 640);
    let (tw, th, gray) = tauri::async_runtime::spawn_blocking(move || winx::gray_thumb(&jpeg, w))
        .await
        .ok()??;
    Some(
        json!({ "w": tw, "h": th, "data": base64::engine::general_purpose::STANDARD.encode(gray) }),
    )
}

// ---------- Окно ----------
#[cfg(windows)]
fn windows_data_dir(args: &Args) -> PathBuf {
    if let Some(dir) = &args.account_test {
        return dir.clone();
    }
    if args.screenshot.is_some() && !args.portable {
        return std::env::temp_dir().join("zvuk-glass-screenshot");
    }
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    base.join(if args.portable {
        "Zvuk Glass Observatory Test"
    } else {
        "Zvuk Glass"
    })
}

#[cfg(windows)]
fn data_dir(_handle: &AppHandle, args: &Args) -> PathBuf {
    windows_data_dir(args)
}

#[cfg(not(windows))]
fn data_dir(handle: &AppHandle, args: &Args) -> PathBuf {
    if args.screenshot.is_some() {
        return std::env::temp_dir().join("zvuk-glass-screenshot");
    }
    // Android: закрытая папка приложения
    handle
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("zvuk-glass"))
}

/// Общие для платформ данные для страницы: маршрут и служебные флаги.
fn init_script(a: &Args) -> String {
    let mut init = serde_json::Map::new();
    if let Some(r) = &a.route {
        init.insert("route".into(), json!(r));
    }
    if a.screenshot.is_some() {
        init.insert("screenshot".into(), json!("1"));
    }
    if let Some(e) = &a.extra {
        init.insert("extra".into(), json!(e));
    }
    if let Some(v) = &a.vizstyle {
        init.insert("vizstyle".into(), json!(v));
    }
    if cfg!(mobile) {
        init.insert("mobile".into(), json!(true));
    }
    format!("window.__ZG_ARGS__ = {};", Value::Object(init))
}

/// Переход внутри окна: свои адреса — можно, внешние из белого списка — в браузер, остальное — нельзя.
fn navigation_allowed(handle: &AppHandle, url: &url::Url) -> bool {
    let local = url
        .host_str()
        .map(|h| h == "tauri.localhost" || h.ends_with(".localhost"))
        .unwrap_or(false);
    if !local && external_ok(url.as_str()) {
        open_external(handle, url.as_str());
    }
    local || url.scheme() == "about" || url.scheme() == "tauri"
}

#[cfg(mobile)]
fn create_window(handle: &AppHandle, app: &Arc<App>) -> tauri::Result<WebviewWindow> {
    let packs = app.clone();
    let h = handle.clone();
    WebviewWindowBuilder::new(handle, "main", WebviewUrl::App("index.html".into()))
        .on_web_resource_request(move |req, res| packs.games.serve(req, res))
        .initialization_script(init_script(&app.args))
        .on_navigation(move |url| navigation_allowed(&h, url))
        .build()
}

/// Внутри плеера YouTube (фрейм клипа): прячем всё, кроме самого видео — кнопку паузы и полоску,
/// которые YouTube показывает при каждом запуске и перемотке даже без элементов управления. Тогда клип
/// можно показывать сразу, а не ждать, пока YouTube уберёт их сам. Приложению сообщаем, что стиль на месте.
const YT_FRAME_JS: &str = r#"(function () {
  if (!/(^|\.)youtube(-nocookie)?\.com$/.test(location.hostname) || location.pathname.indexOf('/embed/') !== 0) return;
  // Просмотр с оригинальным звуком использует стандартный плеер без модификаций.
  if (location.hash.indexOf('#zgq=') !== 0) return;
  // YouTube читает сохранённое качество ещё до готовности IFrame API. Это только выбор качества,
  // без доступа к аккаунту; обычные команды API продолжают применяться и после запуска.
  var allowed = /^(auto|tiny|small|medium|large|hd720|hd1080|hd1440|hd2160|highres)$/;
  var saveQuality = function (q) {
    if (!allowed.test(q)) return;
    try {
      if (q === 'auto') localStorage.removeItem('yt-player-quality');
      else {
        var now = Date.now();
        localStorage.setItem('yt-player-quality', JSON.stringify({ data: q, creation: now, expiration: now + 2419200000 }));
      }
    } catch (e) {}
  };
  var applyQuality = function (q) {
    if (!allowed.test(q)) return;
    saveQuality(q);
    // IFrame API иногда молча пропускает смену качества после запуска. Тот же ограниченный
    // набор команд отправляем непосредственно проигрывателю, сохраняя сам iframe и позицию.
    var p = document.getElementById('movie_player');
    if (!p) return;
    try {
      if (p.setPlaybackQualityRange) {
        if (q === 'auto') p.setPlaybackQualityRange('default', 'highres');
        else p.setPlaybackQualityRange(q, q);
      }
      if (p.setPlaybackQuality) p.setPlaybackQuality(q === 'auto' ? 'default' : q);
    } catch (e) {}
  };
  var initial = /^#zgq=(auto|tiny|small|medium|large|hd720|hd1080|hd1440|hd2160|highres)$/.exec(location.hash);
  if (initial) saveQuality(initial[1]);
  window.addEventListener('message', function (e) {
    if (e.source !== parent) return;
    try {
      var d = JSON.parse(e.data);
      if (d && d.event === 'zgQuality') applyQuality(d.quality);
    } catch (e) {}
  });
  // новый интерфейс встроенного плеера (слой #player-controls поверх видео) и классический (.ytp-*)
  var css = '#player-controls, .ytPlayerControlsContainerHost, ytm-custom-control, #player-control-overlay,'
    + ' .html5-video-player > :not(.html5-video-container) { opacity: 0 !important; pointer-events: none !important; transition: none !important; }';
  var add = function () {
    var s = document.createElement('style');
    s.textContent = css;
    (document.head || document.documentElement).appendChild(s);
    try { parent.postMessage(JSON.stringify({ event: 'zgChrome' }), '*'); } catch (e) {}
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', add); else add();
})();"#;

#[cfg(desktop)]
fn create_window(handle: &AppHandle, app: &Arc<App>) -> tauri::Result<WebviewWindow> {
    let packs = app.clone();
    let a = &app.args;
    let shot = a.screenshot.is_some();
    let bounds = app.store.get("bounds");
    let num = |k: &str| bounds.get(k).and_then(Value::as_f64);

    // Аргументы движка: без «засыпания» в фоне (музыка, визуализатор), автозапуск звука и видео
    // На Windows первая отрисовка эффектов в Graphite вызывала длительную
    // компиляцию конвейеров Dawn. Оставляем ускорение D3D и WebGL включёнными.
    let gfx = if cfg!(windows) { "SkiaGraphite," } else { "" };
    let mut browser_args = format!(
        "--disable-features={gfx}msWebOOUI,msPdfOOUI,msSmartScreenProtection,CalculateNativeWinOcclusion --autoplay-policy=no-user-gesture-required --disable-background-timer-throttling --disable-renderer-backgrounding",
    );
    if shot {
        browser_args.push_str(" --disable-backgrounding-occluded-windows");
    }
    // Очередь представления кадров: с ней в полноэкранном режиме курсор не замирает,
    // а визуализатор держит 120 кадров в секунду.
    browser_args.push_str(" --enable-features=BufferQueue");

    let mut b = WebviewWindowBuilder::new(handle, "main", WebviewUrl::App("index.html".into()))
        .on_web_resource_request(move |req, res| packs.games.serve(req, res))
        .title("Zvuk Nova")
        .inner_size(
            if shot {
                1400.0
            } else {
                num("width").unwrap_or(1360.0)
            },
            if shot {
                900.0
            } else {
                num("height").unwrap_or(880.0)
            },
        )
        .min_inner_size(980.0, 640.0)
        .decorations(false)
        .shadow(true)
        .visible(false)
        .background_color(tauri::window::Color(11, 11, 16, 255))
        .additional_browser_args(&browser_args)
        .disable_drag_drop_handler()
        .zoom_hotkeys_enabled(false)
        .initialization_script(init_script(a))
        .initialization_script_for_all_frames(YT_FRAME_JS)
        .on_navigation({
            let h = handle.clone();
            move |url| navigation_allowed(&h, url)
        })
        .on_new_window({
            let h = handle.clone();
            move |url, _| {
                if external_ok(url.as_str()) {
                    open_external(&h, url.as_str());
                }
                tauri::webview::NewWindowResponse::Deny
            }
        });
    if shot || a.portable {
        b = b.data_directory(data_dir(handle, a).join("webview"));
    }
    if shot {
        b = b.focused(false).skip_taskbar(true).shadow(false).position(-20000., -20000.);
    } else if let (Some(x), Some(y)) = (num("x"), num("y")) {
        b = b.position(x, y);
    } else {
        b = b.center();
    }
    let win = b.build()?;
    #[cfg(windows)]
    if !shot && a.account_test.is_none() {
        app_icons::restore(&win, &app.store, a.portable);
    }
    if shot {
        winx::make_invisible(&win);
    } else if bounds
        .get("maximized")
        .and_then(Value::as_bool)
        .unwrap_or(false)
    {
        let _ = win.maximize();
    }
    let _ = win.show();
    winx::install_hooks(handle, &win);
    auth_webview::bind_window(handle, &win);

    // Положение окна запоминается (как раньше); свёрнутое окно — интерфейс останавливает
    // визуализатор, клип и анимации (музыка играет дальше)
    {
        let app2 = app.clone();
        let w2 = win.clone();
        let hidden = std::sync::atomic::AtomicBool::new(false);
        let bounds_generation = std::sync::Arc::new(std::sync::atomic::AtomicU64::new(0));
        win.on_window_event(move |e| match e {
            WindowEvent::Moved(_) | WindowEvent::Resized(_) | WindowEvent::Focused(_) => {
                if !shot && !matches!(e, WindowEvent::Focused(_)) {
                    // Не делаем Win32-запросы геометрии на каждый пиксель перетаскивания.
                    // Только последний отложенный запрос сохраняет итоговые границы окна.
                    let ticket =
                        bounds_generation.fetch_add(1, std::sync::atomic::Ordering::Relaxed) + 1;
                    let generation = bounds_generation.clone();
                    let app3 = app2.clone();
                    let w3 = w2.clone();
                    tauri::async_runtime::spawn(async move {
                        tokio::time::sleep(std::time::Duration::from_millis(220)).await;
                        if generation.load(std::sync::atomic::Ordering::Relaxed) != ticket {
                            return;
                        }
                        let w4 = w3.clone();
                        let _ = w3.run_on_main_thread(move || save_bounds(&app3, &w4));
                    });
                }
                // При восстановлении Windows не всегда присылает Resized: Focused снимает
                // ложный win-hidden, иначе видимое окно могло остаться с остановленной сценой.
                let min = w2.is_minimized().unwrap_or(false);
                if hidden.swap(min, std::sync::atomic::Ordering::SeqCst) != min {
                    let _ = w2.emit("win:hidden", min);
                }
            }
            WindowEvent::CloseRequested { .. } => {
                if !shot {
                    save_bounds(&app2, &w2);
                }
            }
            _ => {}
        });
    }
    Ok(win)
}

#[cfg(desktop)]
fn save_bounds(app: &App, w: &WebviewWindow) {
    let maximized = w.is_maximized().unwrap_or(false);
    if w.is_minimized().unwrap_or(false) || w.is_fullscreen().unwrap_or(false) {
        return;
    }
    let scale = w.scale_factor().unwrap_or(1.0);
    let mut b = app.store.get("bounds");
    if !b.is_object() {
        b = json!({});
    }
    if !maximized {
        if let (Ok(p), Ok(s)) = (w.outer_position(), w.inner_size()) {
            let p: LogicalPosition<f64> = p.to_logical(scale);
            let s: LogicalSize<f64> = s.to_logical(scale);
            b["x"] = json!(p.x.round());
            b["y"] = json!(p.y.round());
            b["width"] = json!(s.width.round());
            b["height"] = json!(s.height.round());
        }
    }
    b["maximized"] = json!(maximized);
    app.store.set("bounds", b);
}

/// Служебная проверка переноса из Electron-версии: только сообщает, читаются ли сохранённые секреты.
/// Ничего не меняет и не печатает сами значения.
#[cfg(windows)]
fn diag(dir: &std::path::Path) {
    let text = std::fs::read_to_string(dir.join("settings.json")).unwrap_or_default();
    let s: Value = serde_json::from_str(&text).unwrap_or(json!({}));
    for p in ["token", "ytKey"] {
        let state = if let Some(v) = s[format!("{p}Dpapi")].as_str() {
            if crypt::open(v).is_some() {
                "новый формат: читается"
            } else {
                "новый формат: НЕ читается"
            }
        } else if let Some(v) = s[format!("{p}Enc")].as_str() {
            match crypt::open_electron_steps(dir, v) {
                Ok(x) if !x.is_empty() => "из Electron: читается",
                Ok(_) => "из Electron: пусто",
                Err(step) => {
                    println!("{p}: из Electron: НЕ читается ({step})");
                    continue;
                }
            }
        } else {
            "нет"
        };
        println!("{p}: {state}");
    }
}

/// Старый ярлык после обновления ведёт в актуальную установку. При выборе
/// отдельной сборки запускаем именно её с обычным профилем пользователя.
#[cfg(windows)]
fn run_installed_if_newer() -> bool {
    if cfg!(debug_assertions) {
        return false;
    }
    let Ok(me) = std::env::current_exe() else {
        return false;
    };
    let Some((dir, ver)) = winx::installed_copy() else {
        return false;
    };
    if !winx::should_redirect_exe(&me, env!("CARGO_PKG_VERSION"), &ver) {
        return false;
    }
    let target = dir.join("zvuk-glass.exe");
    match (me.canonicalize(), target.canonicalize()) {
        (Ok(a), Ok(b)) if a != b => {}
        _ => return false,
    }
    std::process::Command::new(&target)
        .args(std::env::args_os().skip(1))
        .spawn()
        .is_ok()
}

/// Служебные режимы Windows-версии (--diag…): проверка переноса, захвата звука и т. п. true — выйти.
#[cfg(windows)]
fn windows_service_modes(args: &Args) -> bool {
    if !args.portable
        && args.account_test.is_none()
        && args.screenshot.is_none()
        && std::env::args().all(|a| !a.starts_with("--diag"))
        && run_installed_if_newer()
    {
        return true;
    }
    // служебно: где установлена программа по записи установщика (--diag-installed)
    if std::env::args().any(|a| a == "--diag-installed") {
        println!(
            "installed: {:?} | this: {} | exe: {:?}",
            winx::installed_copy(),
            env!("CARGO_PKG_VERSION"),
            std::env::current_exe().ok()
        );
        return true;
    }
    let dir = windows_data_dir(args);
    if std::env::args().any(|a| a == "--diag") {
        diag(&dir);
        return true;
    }
    // служебно: проверка захвата звука с устройства вывода (--diag-capture)
    if let Some(d) =
        std::env::args().find_map(|a| a.strip_prefix("--diag-match=").map(String::from))
    {
        println!("{}", sync::diag_match(std::path::Path::new(&d)));
        return true;
    }
    if std::env::args().any(|a| a == "--diag-capture") {
        println!("capture: {}", sync::diag_capture(3.0));
        return true;
    }
    // служебно: расшифровать строку, зашифрованную Electron safeStorage (из файла), — проверка совместимости
    if let Some(f) =
        std::env::args().find_map(|a| a.strip_prefix("--diag-probe=").map(String::from))
    {
        let b64 = std::fs::read_to_string(f).unwrap_or_default();
        match crypt::open_electron_steps(&dir, b64.trim()) {
            Ok(v) => println!("probe: OK, длина {}", v.len()),
            Err(step) => println!("probe: НЕ читается ({step})"),
        }
        return true;
    }
    false
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let args = Args::parse();
    #[cfg(windows)]
    {
        if let Some(dir) = &args.account_test {
            let live = std::env::var_os("APPDATA")
                .map(PathBuf::from)
                .unwrap_or_else(std::env::temp_dir)
                .join("Zvuk Glass");
            let same = match (dir.canonicalize(), live.canonicalize()) {
                (Ok(a), Ok(b)) => a == b,
                _ => dir == &live,
            };
            if same {
                eprintln!("Для --account-test нужна отдельная копия профиля, а не рабочая папка приложения");
                return;
            }
        }
        if windows_service_modes(&args) {
            return;
        }
        // запросы к Zvuk идут с User-Agent установленного движка WebView2 (до создания HTTP-клиентов)
        if let Some(v) = winx::webview_version() {
            zvuk::set_engine_version(&v);
        }
    }
    let shot = args.screenshot.is_some();

    let mut builder = tauri::Builder::default();
    #[cfg(windows)]
    {
        if !shot && !args.portable && args.account_test.is_none() {
            // Обычный второй запуск показывает открытое окно. Тестовая копия не перехватывает основную.
            builder = builder.plugin(tauri_plugin_single_instance::init(|h, _, _| {
                if let Some(w) = h.get_window("main") {
                    let _ = w.unminimize();
                    let _ = w.show();
                    let _ = w.set_focus();
                }
            }));
        }
        builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    }
    #[cfg(target_os = "android")]
    {
        builder = builder
            .plugin(tauri_plugin_opener::init())
            .plugin(tauri_plugin_clipboard_manager::init())
            .plugin(mobile::plugin());
    }

    let (ready_tx, ready_rx) = watch::channel(false);
    let tauri_app = builder
        .register_asynchronous_uri_scheme_protocol("zgs", |ctx, req, responder| {
            let Some(a) = ctx
                .app_handle()
                .try_state::<Arc<App>>()
                .map(|s| s.inner().clone())
            else {
                return responder.respond(
                    tauri::http::Response::builder()
                        .status(503)
                        .body(Vec::new())
                        .unwrap(),
                );
            };
            tauri::async_runtime::spawn(async move {
                responder.respond(a.streams.serve(req).await);
            });
        })
        .register_asynchronous_uri_scheme_protocol("zgm", |ctx, req, responder| {
            let Some(a) = ctx
                .app_handle()
                .try_state::<Arc<App>>()
                .map(|s| s.inner().clone())
            else {
                return responder.respond(
                    tauri::http::Response::builder()
                        .status(503)
                        .body(Vec::new())
                        .unwrap(),
                );
            };
            std::thread::spawn(move || responder.respond(media::serve_file(&a.store, &req)));
        })
        .invoke_handler(tauri::generate_handler![
            app_icon,
            resonance_demix,
            verse_model,
            verse_analyze,
            auth_state,
            auth_token,
            auth_logout,
            auth_webview::auth_embedded_start,
            auth_webview::auth_embedded_stop,
            auth_webview::auth_embedded_reload,
            zvuk_call,
            originals_catalog,
            recap_sync,
            annual::annual_web,
            annual::annual_read,
            annual::annual_save,
            annual::annual_import,
            recap_local_upsert,
            recap_state,
            recap_sleeve,
            recap_build,
            settings_get,
            settings_set,
            track_artwork,
            media_pick,
            media_clear,
            player_state,
            thumbar_icons,
            win_action,
            win_state,
            win_shift,
            env_flag,
            set_zoom,
            clipboard_write,
            clipboard_read,
            shell_open,
            yt_state,
            yt_set_key,
            yt_clear_key,
            yt_find,
            yt_update,
            yt_clear_cache,
            yt_parse,
            sync_prepare,
            sync_file,
            sync_measure,
            sync_local,
            sync_device,
            update_state,
            update_check,
            update_download,
            update_install,
            screenshot_ready,
            debug_log,
            debug_api_stats,
            debug_mouse,
            debug_resize,
            ui_probe,
            lyrics_external,
            lyrics_translate,
            flow_action,
            games_config,
            games_download,
            games_remove,
        ])
        .setup(move |tapp| {
            let handle = tapp.handle().clone();
            // Папка данных известна только здесь (на Android её выдаёт система)
            let dir = data_dir(&handle, &args);
            let _ = std::fs::create_dir_all(&dir);
            let app = Arc::new(App {
                updates: Arc::new(updates::Updates::new(shot && args.updtest)),
                clips: clips::Clips::new(&dir),
                games: games::Games::new(&dir),
                sync: sync::Sync::new(),
                lyrics: lyrics::Lyrics::new(),
                streams: media::Streams::new(),
                recap: recap::Library::default(),
                client: ZvukClient::new(),
                profile: Mutex::new(None),
                auth_ready: ready_rx,
                embedded_auth: auth_webview::EmbeddedAuth::default(),
                store: Store::open(&dir),
                args,
                shot_taken: AtomicBool::new(false),
            });
            tapp.manage(app.clone());
            // Вход проверяется параллельно с открытием окна; интерфейс дождётся результата
            {
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    init_auth(&app).await;
                    let _ = ready_tx.send(true);
                });
            }
            create_window(&handle, &app)?;
            if (!shot || app.args.updtest) && !app.args.portable && app.args.account_test.is_none()
            {
                app.updates
                    .clone()
                    .start(handle.clone(), updates::first_check(shot));
            }
            if shot {
                // страховка: служебный запуск не висит вечно
                let h = handle.clone();
                let long = app.args.updtest
                    || app.args.extra.as_deref().is_some_and(|e| {
                        e.starts_with("clipsync")
                            || e.starts_with("account")
                            || e == "lyrext"
                            || e == "pulsetest"
                    });
                let limit = if long { 300 } else { 60 };
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_secs(limit));
                    println!("SCREENSHOT_TIMEOUT");
                    h.exit(1);
                });
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("не удалось запустить Zvuk Nova");

    tauri_app.run(move |handle, event| {
        if let RunEvent::Exit = event {
            if let Some(a) = handle.try_state::<Arc<App>>() {
                a.store.flush();
                // скачанное обновление ставится при выходе, без перезапуска
                #[cfg(windows)]
                if a.updates.has_ready() && !a.updates.test {
                    a.updates.install(false);
                }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::{current_recap_year, external_ok, main_only, recap_period};

    #[test]
    fn recap_changes_season_at_local_december_midnight() {
        use chrono::{Local, TimeZone};
        let midnight = |year, month| {
            Local
                .with_ymd_and_hms(year, month, 1, 0, 0, 0)
                .single()
                .unwrap()
                .timestamp_millis()
        };
        assert_eq!(recap_period(2025), None);
        assert_eq!(
            recap_period(2026),
            Some((midnight(2026, 1), midnight(2026, 12)))
        );
        for year in 2026..=2029 {
            let boundary = midnight(year, 12);
            assert_eq!(current_recap_year(boundary - 1), year as u32);
            assert_eq!(current_recap_year(boundary), year as u32 + 1);
            assert_eq!(recap_period(year as u32).unwrap().1, boundary);
            assert_eq!(recap_period(year as u32 + 1).unwrap().0, boundary);
        }
    }

    #[test]
    fn telegram_channel_is_allowed_without_opening_lookalikes() {
        assert!(external_ok("https://t.me/sberzvukpc"));
        assert!(!external_ok("http://t.me/sberzvukpc"));
        assert!(!external_ok("https://t.me.evil.example/sberzvukpc"));
    }

    #[test]
    fn existing_external_destinations_remain_allowed() {
        assert!(external_ok("https://zvuk.com/"));
        assert!(external_ok("https://github.com/GhostOFFantasy/sberzvuk-desktop"));
        assert!(external_ok("https://www.youtube.com/watch?v=test"));
    }

    #[test]
    fn installer_picks_the_newest_installation_and_retires_the_other() {
        let hooks = include_str!("../installer-hooks.nsh");
        let pre = hooks
            .split("!macro NSIS_HOOK_PREINSTALL")
            .nth(1)
            .and_then(|part| part.split("!macroend").next())
            .expect("preinstall hook");
        // обе записи читаются до выбора папки, вместе с версией
        for name in ["\"Zvuk Nova\"", "\"Zvuk Glass\""] {
            assert!(pre.contains(&format!("ZG_READ_ENTRY {name}")));
        }
        assert!(hooks.contains("Uninstall\\${name}"));
        assert!(hooks.contains("\"DisplayVersion\""));
        assert!(pre.contains("FileExists} \"$R0\\zvuk-glass.exe\""));
        // папка выбирается по версии — так же, как installed_copy() в Rust
        assert!(pre.contains("ZG_VER_KEY $ZG_NOVA_KEY $ZG_NOVA_VER"));
        assert!(pre.contains("${If} $ZG_NOVA_KEY >= $ZG_GLASS_KEY"));
        let apply_path = pre.find("StrCpy $INSTDIR $R9").expect("selected path");
        assert!(pre[apply_path..].contains("SetOutPath $INSTDIR"));
        // до копирования файлов ничего не удаляется
        assert!(!pre[apply_path..].contains("RMDir \"$ZG_DEFAULT_DIR\""));

        let post = hooks
            .split("!macro NSIS_HOOK_POSTINSTALL")
            .nth(1)
            .and_then(|part| part.split("!macroend").next())
            .expect("postinstall hook");
        // вторая установка: запись убираем, ярлыки перенаправляем, папку не трогаем
        assert!(post.contains("Uninstall\\Zvuk Glass"));
        assert!(post.contains("ZG_REPOINT_SHORTCUTS $ZG_RETIRE_DIR"));
        assert!(!post.contains("RMDir /r \"$ZG_RETIRE_DIR\""));
        // пустой каталог нового имени убирается только после установки
        assert!(post.contains("RMDir \"$ZG_DEFAULT_DIR\""));
    }

    #[cfg(windows)]
    #[test]
    fn login_window_stays_on_trusted_hosts() {
        use crate::auth_webview::allowed_url;
        let url = |s: &str| s.parse::<url::Url>().expect("url");
        assert!(allowed_url(&url("https://zvuk.com/")));
        assert!(allowed_url(&url("https://id.zvuk.com/?redirect_url=x")));
        assert!(allowed_url(&url("https://cdn.zvooq.com/a")));
        // Официальный вход уводит на Sber ID — этот домен тоже доверенный.
        assert!(allowed_url(&url("https://id.sber.ru/")));
        assert!(allowed_url(&url("https://sber.ru/")));
        assert!(allowed_url(&url("about:blank")));
        assert!(!allowed_url(&url("https://evilzvuk.com/")));
        assert!(!allowed_url(&url("https://zvuk.com.evil.example/")));
        assert!(!allowed_url(&url("http://zvuk.com/")));
        assert!(!allowed_url(&url("https://example.com/")));
        assert!(!allowed_url(&url("https://sber.ru.evil.example/")));
        assert!(!allowed_url(&url("https://evilsber.ru/")));
    }

    #[test]
    fn artwork_only_accepts_zvuk_https() {
        assert!(super::artwork_url("https://cdn.zvooq.com/cover.jpg").is_some());
        assert!(super::artwork_url("https://img.zvuk.com/cover?size=640").is_some());
        for url in [
            "https://notzvuk.com/x",
            "https://zvuk.com.example.org/x",
            "https://zvuk.com@localhost/x",
            "https://cdn.zvuk.com:8080/x",
            "http://cdn.zvuk.com/x",
            "file:///cover.png",
        ] {
            assert!(super::artwork_url(url).is_none());
        }
    }

    #[test]
    fn sensitive_commands_only_accept_the_main_window() {
        assert!(main_only("main"));
        assert!(!main_only("zvuk-auth"));
        // Каждая команда, которая трогает аккаунт, файлы, буфер, кадр окна или обновление,
        // обязана проверять метку: иначе её вызовет страница во встроенном окне входа.
        let src = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/src/lib.rs"))
            .expect("исходник lib.rs")
            .replace("\r\n", "\n");
        for name in [
            "auth_token",
            "auth_logout",
            "settings_set",
            "track_artwork",
            "resonance_demix",
            "verse_model",
            "verse_analyze",
            "media_pick",
            "media_clear",
            "sync_local",
            "clipboard_read",
            "clipboard_write",
            "yt_set_key",
            "yt_clear_key",
            "flow_action",
            "zvuk_call",
            "recap_build",
            "recap_sync",
            "recap_state",
            "recap_local_upsert",
            "ui_probe",
            "update_install",
            "update_download",
        ] {
            let start = src
                .find(&format!("fn {name}("))
                .unwrap_or_else(|| panic!("команда {name} не найдена"));
            let rest = &src[start..];
            let end = rest.find("\n}\n").unwrap_or(rest.len());
            assert!(
                rest[..end].contains("main_only("),
                "команда {name} не проверяет метку окна"
            );
        }
    }
}
