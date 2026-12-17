//! Медиа через свои протоколы WebView:
//! * `zgs` — аудиопотоки Zvuk. Отдаются кусками по Range с заголовком CORS, чтобы Web Audio
//!   (эквалайзер, визуализатор) мог их анализировать. Наружу торчат только номера, выданные getStream.
//! * `zgm` — свои файлы пользователя (аватар, обои, видео) с поддержкой перемотки.

use std::collections::HashMap;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tauri::http::{Request, Response, StatusCode};

use crate::store::Store;

/// Потоки и свои файлы читает только страница приложения: клип YouTube (тоже внутри окна)
/// не сможет прочитать их скриптом.
const APP_ORIGIN: &str = "http://tauri.localhost";

/// Сколько отдаём за один запрос. Плеер сам дозапрашивает следующие куски.
const STREAM_CHUNK: u64 = 2 * 1024 * 1024;
// Первый ответ нужен для старта. Последующие запросы остаются крупными.
const FIRST_CHUNK: u64 = 384 * 1024;
const NEXT_HEAD: u64 = 1024 * 1024;
const HEAD_TTL: Duration = Duration::from_secs(60);

struct PreparedHead {
    id: u64,
    at: Instant,
    response: Response<Vec<u8>>,
}

fn stream_end(start: u64, requested: Option<u64>) -> u64 {
    let count = if start == 0 {
        FIRST_CHUNK
    } else if start < NEXT_HEAD {
        NEXT_HEAD
    } else {
        STREAM_CHUNK
    };
    requested
        .unwrap_or(u64::MAX)
        .min(start.saturating_add(count - 1))
}
const FILE_CHUNK: u64 = 4 * 1024 * 1024;

pub const MEDIA_KEYS: [&str; 5] = ["avatar", "wallImage", "wallVideo", "vizVideo", "vizImage"];

pub fn mime_of(ext: &str) -> Option<&'static str> {
    Some(match ext {
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        "avif" => "image/avif",
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "mkv" => "video/x-matroska",
        "mov" => "video/quicktime",
        _ => return None,
    })
}

// ---------- Аудиопотоки ----------
pub struct Streams {
    http: reqwest::Client,
    catalog: reqwest::Client,
    map: Mutex<HashMap<u64, (String, Instant)>>,
    next: Mutex<u64>,
    prepared: Mutex<Option<PreparedHead>>,
    warming: tokio::sync::Mutex<()>,
}

impl Streams {
    pub fn new() -> Self {
        let http = crate::net::builder()
            .user_agent(crate::zvuk::user_agent())
            .connect_timeout(Duration::from_secs(15))
            .build()
            .expect("http client");
        Self {
            http,
            catalog: crate::net::builder()
                .redirect(crate::originals::media_redirects())
                .timeout(Duration::from_secs(18))
                .user_agent("ZvukNova")
                .build()
                .expect("catalogue media"),
            map: Mutex::new(HashMap::new()),
            next: Mutex::new(1),
            prepared: Mutex::new(None),
            warming: tokio::sync::Mutex::new(()),
        }
    }

    /// Регистрирует ссылку CDN и возвращает адрес для плеера.
    pub fn register(&self, url: &str) -> String {
        let id = {
            let mut n = self.next.lock().unwrap();
            *n += 1;
            *n
        };
        let mut m = self.map.lock().unwrap();
        // старые ссылки всё равно истекают — не копим их бесконечно
        m.retain(|_, (_, at)| at.elapsed() < Duration::from_secs(6 * 3600));
        m.insert(id, (url.to_string(), Instant::now()));
        format!("http://zgs.localhost/s/{id}")
    }

    // Только уже зарегистрированный адрес плеера. В памяти один начальный
    // фрагмент, без записи на диск и без второго проигрывателя.
    pub async fn prepare(&self, source: &str, compact: bool) -> bool {
        let size = if compact { FIRST_CHUNK } else { NEXT_HEAD };
        let Some(id) = source
            .strip_prefix("http://zgs.localhost/s/")
            .and_then(|s| s.parse::<u64>().ok())
        else {
            return false;
        };
        let Some(url) = self.map.lock().unwrap().get(&id).map(|(u, _)| u.clone()) else {
            return false;
        };
        let Ok(_guard) = self.warming.try_lock() else {
            return false;
        };
        let Ok(response) =
            tokio::time::timeout(Duration::from_secs(10), self.fetch(&url, 0, size - 1, true))
                .await
        else {
            return false;
        };
        if response.status() != StatusCode::PARTIAL_CONTENT || response.body().len() as u64 != size
        {
            return false;
        }
        let expected = format!("bytes 0-{}/", size - 1);
        if !response
            .headers()
            .get("content-range")
            .and_then(|v| v.to_str().ok())
            .is_some_and(|s| s.starts_with(&expected))
        {
            return false;
        }
        *self.prepared.lock().unwrap() = Some(PreparedHead {
            id,
            at: Instant::now(),
            response,
        });
        true
    }

    fn take_head(&self, id: u64, start: u64, end: Option<u64>) -> Option<Response<Vec<u8>>> {
        let mut slot = self.prepared.lock().unwrap();
        let head = slot.as_ref()?;
        if head.at.elapsed() >= HEAD_TTL {
            *slot = None;
            return None;
        }
        if head.id != id
            || start != 0
            || end.is_some_and(|v| v < head.response.body().len() as u64 - 1)
        {
            return None;
        }
        slot.take().map(|head| head.response)
    }

    pub async fn serve(&self, req: Request<Vec<u8>>) -> Response<Vec<u8>> {
        let id: Option<u64> = req
            .uri()
            .path()
            .strip_prefix("/s/")
            .and_then(|s| s.parse().ok());
        let Some(id) = id else {
            return plain(StatusCode::NOT_FOUND);
        };
        let url = self.map.lock().unwrap().get(&id).map(|(u, _)| u.clone());
        let Some(url) = url else {
            return plain(StatusCode::NOT_FOUND);
        };
        let (start, end) = parse_range(req.headers().get("range").and_then(|v| v.to_str().ok()));
        let start = start.unwrap_or(0);
        if req.method() == "GET" {
            if let Some(head) = self.take_head(id, start, end) {
                return head;
            }
        }
        self.fetch(&url, start, stream_end(start, end), false).await
    }

    async fn fetch(&self, url: &str, start: u64, end: u64, warming: bool) -> Response<Vec<u8>> {
        let catalog = crate::originals::permitted(url, false);
        let client = if catalog { &self.catalog } else { &self.http };
        let mut res = match client
            .get(url)
            .header("Range", format!("bytes={start}-{end}"))
            .send()
            .await
        {
            Ok(r) => r,
            Err(_) => return plain(StatusCode::BAD_GATEWAY),
        };
        let status = res.status();
        if warming
            && (status != StatusCode::PARTIAL_CONTENT
                || res.content_length() != Some(end - start + 1))
        {
            return plain(StatusCode::BAD_GATEWAY);
        }
        let mut ctype = if catalog {
            if url.contains("/ymc-replacements/") {"audio/mp4"}
            else if url.contains("/kotzillac/") {"audio/webm"}
            else {"audio/mpeg"}.to_owned()
        } else {
            res.headers()
                .get("content-type")
                .and_then(|v| v.to_str().ok())
                .unwrap_or("audio/mpeg")
                .to_string()
        };
        let crange = res
            .headers()
            .get("content-range")
            .and_then(|v| v.to_str().ok())
            .map(String::from);
        let body = if catalog {
            if status != StatusCode::PARTIAL_CONTENT || end < start
                || !crange.as_deref().is_some_and(|s| s.starts_with(&format!("bytes {start}-")))
            {
                return plain(StatusCode::BAD_GATEWAY);
            }
            let mut data = Vec::new();
            loop {
                match res.chunk().await {
                    Ok(Some(part)) if (data.len() + part.len()) as u64 <= end - start + 1 => {
                        data.extend_from_slice(&part);
                    }
                    Ok(None) => break,
                    _ => return plain(StatusCode::BAD_GATEWAY),
                }
            }
            if start==0 {
                if data.starts_with(b"<") || data.starts_with(b"version https://git-lfs") || data.is_empty(){
                    return plain(StatusCode::BAD_GATEWAY);
                }
                if data.get(4..8)==Some(b"ftyp") {ctype="audio/mp4".to_owned();}
                else if data.starts_with(&[0x1a,0x45,0xdf,0xa3]) {ctype="audio/webm".to_owned();}
                else if data.starts_with(b"fLaC"){ctype="audio/flac".to_owned();}
                else if data.starts_with(b"OggS"){ctype="audio/ogg".to_owned();}
            }
            data
        } else {
            match res.bytes().await {
                Ok(b) => b.to_vec(),
                Err(_) => return plain(StatusCode::BAD_GATEWAY),
            }
        };
        let mut b = Response::builder()
            .status(status.as_u16())
            .header("Content-Type", ctype)
            .header("Accept-Ranges", "bytes")
            .header("Access-Control-Allow-Origin", APP_ORIGIN)
            .header("Access-Control-Expose-Headers", "Content-Range")
            .header("Cache-Control", "no-store")
            .header("Content-Length", body.len().to_string());
        if let Some(cr) = crange {
            b = b.header("Content-Range", cr);
        }
        b.body(body)
            .unwrap_or_else(|_| plain(StatusCode::INTERNAL_SERVER_ERROR))
    }
}

/// "bytes=a-b" → (Some(a), Some(b)); суффиксные диапазоны ("bytes=-500") здесь не нужны плееру.
fn parse_range(h: Option<&str>) -> (Option<u64>, Option<u64>) {
    let Some(r) = h.and_then(|h| h.trim().strip_prefix("bytes=")) else {
        return (None, None);
    };
    let r = r.split(',').next().unwrap_or("");
    let mut it = r.splitn(2, '-');
    let a = it.next().and_then(|s| s.trim().parse().ok());
    let b = it.next().and_then(|s| s.trim().parse().ok());
    (a, b)
}

fn plain(code: StatusCode) -> Response<Vec<u8>> {
    Response::builder()
        .status(code)
        .header("Access-Control-Allow-Origin", APP_ORIGIN)
        .body(Vec::new())
        .unwrap()
}

// ---------- Свои файлы ----------
pub fn media_url(store: &Store, key: &str) -> Value {
    let m = store.get("media");
    let e = &m[key];
    match e.get("path").and_then(Value::as_str) {
        Some(p) if Path::new(p).exists() => json!(format!(
            "http://zgm.localhost/{key}?v={}",
            e.get("v").map(|v| v.to_string()).unwrap_or_default()
        )),
        _ => Value::Null,
    }
}

pub fn media_urls(store: &Store) -> Value {
    Value::Object(
        MEDIA_KEYS
            .iter()
            .map(|k| (k.to_string(), media_url(store, k)))
            .collect(),
    )
}

pub fn drop_media(store: &Store, key: &str) {
    store.update(|d| {
        if let Some(Value::Object(m)) = d.get_mut("media") {
            if let Some(old) = m.remove(key) {
                if old.get("copied").and_then(Value::as_bool).unwrap_or(false) {
                    if let Some(p) = old.get("path").and_then(Value::as_str) {
                        let _ = std::fs::remove_file(p);
                    }
                }
            }
        }
        true
    });
}

/// Сохраняет выбранный файл: небольшие копирует к себе (переживут удаление оригинала), большие видео — используем на месте.
/// Замена транзакционна: прежний файл и его запись удаляются только после полной готовности нового.
pub fn adopt_media(store: &Store, key: &str, src: &Path) -> Result<Value, String> {
    let ext = src
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();
    let mime = mime_of(&ext).ok_or("Неподдерживаемый формат файла")?;
    let size = std::fs::metadata(src).map_err(|e| e.to_string())?.len();
    let mut file = src.to_path_buf();
    let mut copied = false;
    let now = crate::clips::now_ms();
    if size < 60 * 1024 * 1024 {
        let dir = store.dir.join("media");
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let final_file = dir.join(format!("{key}-{now}-{}.{ext}", std::process::id()));
        let temp_file = dir.join(format!("{key}-{now}-{}.tmp", std::process::id()));
        if let Err(error) = std::fs::copy(src, &temp_file) {
            let _ = std::fs::remove_file(&temp_file);
            return Err(error.to_string());
        }
        if let Err(error) = std::fs::rename(&temp_file, &final_file) {
            let _ = std::fs::remove_file(&temp_file);
            return Err(error.to_string());
        }
        file = final_file;
        copied = true;
    }
    store.update(|d| {
        let m = d.entry("media").or_insert_with(|| json!({}));
        if !m.is_object() {
            *m = json!({});
        }
        let old = m.as_object_mut().unwrap().insert(
            key.to_string(),
            json!({ "path": file.to_string_lossy(), "mime": mime, "copied": copied, "v": now }),
        );
        if let Some(old) = old {
            if old.get("copied").and_then(Value::as_bool).unwrap_or(false) {
                if let Some(path) = old.get("path").and_then(Value::as_str) {
                    let _ = std::fs::remove_file(path);
                }
            }
        }
        true
    });
    Ok(media_url(store, key))
}

/// Отдаёт свой файл с поддержкой Range — нужно для перемотки и зацикливания видео.
pub fn serve_file(store: &Store, req: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let key = req.uri().path().trim_start_matches('/').to_string();
    if !MEDIA_KEYS.contains(&key.as_str()) {
        return plain(StatusCode::NOT_FOUND);
    }
    let m = store.get("media");
    let (Some(path), mime) = (
        m[&key].get("path").and_then(Value::as_str),
        m[&key]
            .get("mime")
            .and_then(Value::as_str)
            .unwrap_or("application/octet-stream"),
    ) else {
        return plain(StatusCode::NOT_FOUND);
    };
    let Ok(mut f) = std::fs::File::open(path) else {
        return plain(StatusCode::NOT_FOUND);
    };
    let size = f.metadata().map(|m| m.len()).unwrap_or(0);
    let range = req.headers().get("range").and_then(|v| v.to_str().ok());
    let base = |code: u16| {
        Response::builder()
            .status(code)
            .header("Content-Type", mime)
            .header("Accept-Ranges", "bytes")
            .header("Cache-Control", "no-cache")
            .header("Access-Control-Allow-Origin", APP_ORIGIN)
    };
    if range.is_none() {
        // картинки и прочее без Range — целиком (видео плеер всегда просит кусками)
        let mut buf = Vec::with_capacity(size as usize);
        if f.read_to_end(&mut buf).is_err() {
            return plain(StatusCode::INTERNAL_SERVER_ERROR);
        }
        return base(200)
            .header("Content-Length", buf.len().to_string())
            .body(buf)
            .unwrap();
    }
    let (a, b) = parse_range(range);
    let start = a.unwrap_or(0);
    if size == 0 || start >= size {
        return Response::builder()
            .status(416)
            .header("Content-Range", format!("bytes */{size}"))
            .body(Vec::new())
            .unwrap();
    }
    let end = b
        .unwrap_or(size - 1)
        .min(size - 1)
        .min(start + FILE_CHUNK - 1);
    let len = (end - start + 1) as usize;
    let mut buf = vec![0u8; len];
    if f.seek(SeekFrom::Start(start)).is_err() || f.read_exact(&mut buf).is_err() {
        return plain(StatusCode::INTERNAL_SERVER_ERROR);
    }
    base(206)
        .header("Content-Range", format!("bytes {start}-{end}/{size}"))
        .header("Content-Length", len.to_string())
        .body(buf)
        .unwrap()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn first_read_is_short_and_explicit_range_is_respected() {
        assert_eq!(stream_end(0, None), FIRST_CHUNK - 1);
        assert_eq!(stream_end(0, Some(99)), 99);
        assert_eq!(stream_end(FIRST_CHUNK, None), FIRST_CHUNK + NEXT_HEAD - 1);
        assert_eq!(stream_end(NEXT_HEAD, None), NEXT_HEAD + STREAM_CHUNK - 1);
        assert_eq!(stream_end(u64::MAX - 10, None), u64::MAX);
    }

    #[test]
    fn prepared_audio_is_bound_to_one_stream_and_expires() {
        let streams = Streams::new();
        let make = |at| PreparedHead {
            id: 8,
            at,
            response: Response::new(vec![1; NEXT_HEAD as usize]),
        };
        *streams.prepared.lock().unwrap() = Some(make(Instant::now()));
        assert!(streams.take_head(9, 0, None).is_none());
        assert!(streams.take_head(8, 1024, None).is_none());
        assert!(streams.take_head(8, 0, Some(20)).is_none());
        assert!(streams.take_head(8, 0, Some(NEXT_HEAD - 1)).is_some());
        assert!(streams.take_head(8, 0, None).is_none());
        let mut compact = make(Instant::now());
        compact.response.body_mut().truncate(FIRST_CHUNK as usize);
        *streams.prepared.lock().unwrap() = Some(compact);
        assert!(streams.take_head(8, 0, Some(FIRST_CHUNK - 2)).is_none());
        assert!(streams.take_head(8, 0, Some(FIRST_CHUNK - 1)).is_some());
        *streams.prepared.lock().unwrap() = Some(make(Instant::now() - HEAD_TTL));
        assert!(streams.take_head(8, 0, None).is_none());
    }

    #[test]
    fn failed_replacement_preserves_previous_media_and_success_removes_it_only_after_ready() {
        let root = std::env::temp_dir().join(format!("zvuk-media-adopt-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        let store = Store::open(&root);
        let first = root.join("first.png");
        std::fs::write(&first, vec![1u8]).unwrap();
        let first_url = adopt_media(&store, "wallImage", &first).unwrap();
        let first_path = store.get("media")["wallImage"]["path"]
            .as_str()
            .unwrap()
            .to_string();
        assert!(Path::new(&first_path).exists());

        // Каталог с расширением картинки проходит проверку расширения, но не может быть скопирован как файл.
        let broken = root.join("broken.png");
        std::fs::create_dir(&broken).unwrap();
        assert!(adopt_media(&store, "wallImage", &broken).is_err());
        assert_eq!(media_url(&store, "wallImage"), first_url);
        assert!(Path::new(&first_path).exists());

        let second = root.join("second.png");
        std::fs::write(&second, vec![2u8]).unwrap();
        let second_url = adopt_media(&store, "wallImage", &second).unwrap();
        assert_ne!(first_url, second_url);
        assert!(!Path::new(&first_path).exists());
        let second_path = store.get("media")["wallImage"]["path"]
            .as_str()
            .unwrap()
            .to_string();
        assert!(Path::new(&second_path).exists());

        drop(store);
        std::thread::sleep(Duration::from_millis(350));
        let _ = std::fs::remove_dir_all(root);
    }
}
