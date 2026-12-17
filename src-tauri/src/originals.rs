//! Public catalogue only. No account credentials, file paths or Zvuk library entries are sent.
use serde_json::{json, Map, Value};
use std::collections::BTreeSet;
use std::path::Path;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

#[path = "originals_sources.rs"]
mod sources;

const MANIFEST: &str =
    "https://raw.githubusercontent.com/fcensor-data/FkCensorData/refs/heads/main/list_v2.json";
const TRACKS: &str = "https://api.music.yandex.net/tracks";
const LIMIT: usize = 8 * 1024 * 1024;
static LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

async fn read(mut response: reqwest::Response) -> Option<Value> {
    if !response.status().is_success() || response.content_length().unwrap_or(0) > LIMIT as u64 {
        return None;
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.ok()? {
        if body.len() + chunk.len() > LIMIT {
            return None;
        }
        body.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&body).ok()
}

fn keys(source: &Value) -> BTreeSet<String> {
    let mut ids = BTreeSet::new();
    let mut add = |s: String| {
        if !s.is_empty() && s.len() <= 10 && s.bytes().all(|c| c.is_ascii_digit()) {
            ids.insert(s);
        }
    };
    let id = |x: &Value| {
        let v = x.get("id").unwrap_or(x);
        v.as_str()
            .map(str::to_owned)
            .unwrap_or_else(|| v.as_u64().unwrap_or(0).to_string())
    };
    for storage in source["tracksStorages"].as_array().into_iter().flatten() {
        for track in storage["trackIds"].as_array().into_iter().flatten() {
            add(id(track));
        }
    }
    if let Some(tracks) = source["tracks"].as_object() {
        for key in tracks.keys() {
            add(key.clone());
        }
    }
    if let Some(albums) = source["albums"].as_object() {
        for album in albums.values() {
            for disc in album["volumes"].as_array().into_iter().flatten() {
                for track in disc.as_array().into_iter().flatten() {
                    add(id(track));
                }
            }
        }
    }
    ids.remove("0");
    ids
}

fn public_track(t: &Value) -> Value {
    let artists: Vec<_> = t["artists"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|a| a["name"].as_str())
        .collect();
    json!({"title":t["title"],"artists":artists,"duration":t["durationMs"],"version":t["version"],"album":t["albums"][0]["title"]})
}

pub async fn catalog(dir: &Path, force: bool) -> Result<Value, &'static str> {
    let _guard = LOCK.lock().await;
    let path = dir.join("originals-v2.json");
    let mut cache: Value = std::fs::read(&path)
        .or_else(|_| std::fs::read(dir.join("originals-v1.json")))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default();
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let age = now.saturating_sub(cache["saved"].as_u64().unwrap_or(0));
    let usable = cache["source"]["tracksStorages"].is_array() && cache["meta"].is_object();
    let ttl = if cache["partial"] == true {
        3600
    } else {
        43200
    };
    if usable && cache["feeds"].is_object() && !force && age < ttl {
        return Ok(cache);
    }
    let http = crate::net::builder()
        .user_agent("ZvukNova/4.4.6")
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(12))
        .build()
        .map_err(|_| "Не удалось подключиться к каталогу")?;
    let main = async {
        let response = http.get(MANIFEST).send().await.ok()?;
        let m = read(response).await?;
        let s = m["sources"].get(0)?;
        let n = keys(s).len();
        (n > 0 && n <= 10000 && s["tracksStorages"].is_array()).then(|| s.clone())
    };
    let (primary, (feeds, mut issues)) =
        futures::join!(main, sources::refresh(&http, &cache["feeds"]));
    let stale = primary.is_none();
    let source = primary.unwrap_or_else(|| {
        issues.push("main".to_string());
        if usable {
            cache["source"].clone()
        } else {
            json!({"tracksStorages":[]})
        }
    });
    let mut ids = keys(&source);
    for (name, rows) in feeds.as_object().into_iter().flatten() {
        if name == "aliases" {
            continue;
        }
        for row in rows.as_array().into_iter().flatten() {
            if let Some(id) = row["id"]
                .as_str()
                .filter(|s| !s.is_empty() && s.len() <= 10 && s.bytes().all(|b| b.is_ascii_digit()))
            {
                if ids.len() < 10000 {
                    ids.insert(id.to_owned());
                }
            }
        }
    }
    if ids.is_empty() {
        return Err("Каталоги замен недоступны. Проверьте сеть и повторите обновление.");
    }
    let mut meta = Map::new();
    let mut missing = vec![];
    for key in ids {
        if let Some(val) = cache["meta"].get(&key).filter(|v| v["title"].is_string()) {
            meta.insert(key, val.clone());
        } else {
            missing.push(key);
        }
    }
    let mut errors = 0;
    for batch in missing.chunks(100) {
        let response = http
            .post(TRACKS)
            .header("Content-Type", "application/x-www-form-urlencoded")
            .body(format!("track-ids={}", batch.join("%2C")))
            .send()
            .await;
        let v = match response {
            Ok(r) => read(r).await,
            Err(_) => None,
        };
        if let Some(rows) = v.as_ref().and_then(|d| d["result"].as_array()) {
            for t in rows {
                let key = t["id"]
                    .as_str()
                    .map(str::to_owned)
                    .unwrap_or_else(|| t["id"].to_string());
                if t["title"].is_string() && batch.contains(&key) {
                    meta.insert(key, public_track(t));
                }
            }
        } else {
            errors += 1;
            if errors >= 2 {
                break;
            }
        }
        tokio::time::sleep(Duration::from_millis(220)).await;
    }
    if errors > 0 && meta.is_empty() && usable {
        cache["stale"] = json!(true);
        return Ok(cache);
    }
    let result = json!({"source":source,"feeds":feeds,"meta":meta,"saved":now,"partial":errors>0 || !issues.is_empty(),"stale":stale,"issues":issues});
    let temp = path.with_extension("tmp");
    if serde_json::to_vec(&result).is_ok_and(|bytes| std::fs::write(&temp, bytes).is_ok()) {
        let _ = std::fs::rename(temp, path);
    }
    Ok(result)
}

pub fn permitted(value: &str, lyrics: bool) -> bool {
    use std::sync::LazyLock;
    static LRC: LazyLock<regex::Regex> = LazyLock::new(|| {
        regex::Regex::new(r"\Ahttps://raw\.githubusercontent\.com/fcensor-data/FkCensorData/refs/heads/main/lyrics/[0-9]{1,16}\.(?:lrc|txt)(?:\?v=[0-9]{1,16})?\z").unwrap()
    });
    static MEDIA: LazyLock<regex::Regex> = LazyLock::new(|| {
        regex::Regex::new(concat!(
        r"\Ahttps://(?:raw\.githubusercontent\.com/(?:",
        r"fcensor-data/FkCensorData_[0-9]{2,3}/refs/heads/main/tracks/[0-9]{1,16}(?:\?v=[0-9]{1,16})?",
        r"|(?:Hazzz895/FckCensorData|S4YN3X/FkCensorData|seuyh/FckCensorDataAdditional|Yunex-data/Yunex_data03|(?:kotzillac|artikl95-source|d1343243423234)/FckCensorData)/refs/heads/main/tracks/[0-9]{1,16}",
        r"|(?:Kamilhik/Volna-Uncensored-Data|Sup4ik-cmd/ymc-replacements)/main/tracks/[0-9]{1,16}",
        r"|Mag1c3R/Yandex-Music-UnCensored-Tracks/refs/heads/main/tracks/[0-9]{1,16}\.mp3)",
        r"|huggingface\.co/datasets/naloz/YMliberty/resolve/main/tracks/[0-9]{1,16}\.mp3)\z"
    )).unwrap()
    });
    value.len() < 200
        && if lyrics {
            LRC.is_match(value)
        } else {
            MEDIA.is_match(value)
        }
}

/// Only the public dataset uses redirects. Never forward a request from a GitHub file.
pub fn media_redirects() -> reqwest::redirect::Policy {
    reqwest::redirect::Policy::custom(|attempt| {
        let url = attempt.url();
        let dataset =
            attempt.previous().first().and_then(|u| u.host_str()) == Some("huggingface.co");
        if dataset
            && attempt.previous().len() <= 3
            && url.scheme() == "https"
            && url.port().is_none()
            && url.username().is_empty()
            && url.password().is_none()
            && url
                .host_str()
                .is_some_and(|s| s.ends_with(".cdn.hf.co") || s == "huggingface.co")
        {
            attempt.follow()
        } else {
            attempt.stop()
        }
    })
}

/// Only used after the user requests clip calibration. Playback itself uses bounded ranges.
pub async fn reference(url: &str) -> Option<Vec<u8>> {
    if !permitted(url, false) {
        return None;
    }
    let mut response = crate::net::builder()
        .timeout(Duration::from_secs(45))
        .redirect(media_redirects())
        .build()
        .ok()?
        .get(url)
        .send()
        .await
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    let mut data = Vec::new();
    while let Some(chunk) = response.chunk().await.ok()? {
        if data.len() + chunk.len() > 48 * 1024 * 1024 {
            return None;
        }
        data.extend_from_slice(&chunk);
    }
    Some(data)
}

pub async fn lyrics(url: &str) -> Option<String> {
    if !permitted(url, true) {
        return None;
    }
    let mut response = crate::net::builder()
        .timeout(Duration::from_secs(6))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .ok()?
        .get(url)
        .send()
        .await
        .ok()?
        .error_for_status()
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    let mut buffer = Vec::new();
    while let Some(part) = response.chunk().await.ok()? {
        if buffer.len() + part.len() > 512000 {
            return None;
        }
        buffer.extend_from_slice(&part);
    }
    String::from_utf8(buffer).ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_media_paths_from_the_public_catalog_are_allowed() {
        let u="https://raw.githubusercontent.com/fcensor-data/FkCensorData_03/refs/heads/main/tracks/123?v=345";
        assert!(permitted(u, false));
        assert!(!permitted(u, true));
        assert!(!permitted(&u.replace("123", "../123"), false));
        assert!(!permitted(&u.replace("com/", "com.invalid/"), false));
        assert!(!permitted(&format!("{u}&a=1"), false));
        assert!(permitted("https://raw.githubusercontent.com/fcensor-data/FkCensorData/refs/heads/main/lyrics/123.lrc",true));
    }
    #[test]
    fn both_storage_formats_and_album_ids_are_public_numbers_only() {
        let source = json!({"tracksStorages":[{"trackIds":[1,{"id":2},"3",null,{"id":"4&x"},6000000000001i64]}],
            "tracks":{"4":{},"?a":{}},"albums":{"12":{"volumes":[[{"id":"5"},2]]}}});
        assert_eq!(
            keys(&source).into_iter().collect::<Vec<_>>(),
            ["1", "2", "3", "4", "5"]
        );
    }
    #[test]
    fn metadata_does_not_save_other_service_fields() {
        let track = json!({"title":"track","durationMs":3000,"artists":[{"name":"A"}],"albums":[{"title":"B"}],"storageDir":"discard"});
        let r = public_track(&track);
        assert!(r.get("storageDir").is_none());
        assert_eq!(r["album"], "B");
        assert_eq!(r["artists"], json!(["A"]));
    }
}
