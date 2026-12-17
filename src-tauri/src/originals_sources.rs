//! Public, versioned indexes. Only fixed origins are queried. No playback URLs supplied by callers.
use super::{permitted, read};
use futures::future::join_all;
use serde_json::{json, Map, Value};
use std::collections::HashSet;

const RAW: &str = "https://raw.githubusercontent.com/";
const FEEDS: &[(&str, &str)] = &[
    ("legacy", "Hazzz895/FckCensorData/main/list_v2.json"),
    ("liberty", "gagayhhad-tech/ym-liberty-db/main/list.json"),
    ("volna", "Kamilhik/Volna-Uncensored-Data/main/catalog.json"),
    (
        "extra",
        "Mag1c3R/Yandex-Music-UnCensored-Data/main/extra.json",
    ),
    ("added", "seuyh/FckCensorDataAdditional/main/list_v2.json"),
    ("yunex", "Yunex-data/Yunex_data03/main/catalog.json"),
    ("ymc", "Sup4ik-cmd/ymc-replacements/main/manifest.json"),
    ("aliases", "wemkk1/SpotifyLibertyDB/main/list.json"),
];

fn numeric(v: &Value) -> Option<String> {
    let s = if let Some(n) = v.as_u64() {
        n.to_string()
    } else {
        v.as_str()?.to_owned()
    };
    (s.len() <= 16 && !s.is_empty() && !s.starts_with('0') && s.bytes().all(|c| c.is_ascii_digit()))
        .then_some(s)
}
fn valid_address(url: &str, id: &str) -> bool {
    let file = url
        .split('?')
        .next()
        .unwrap_or("")
        .rsplit('/')
        .next()
        .unwrap_or("");
    file.trim_end_matches(".mp3") == id && permitted(url, false)
}
fn rows(key: &str, data: &Value) -> Vec<Value> {
    let mut result = vec![];
    let mut seen = HashSet::new();
    let mut add = |id: String, url: String, t: &Value, millis: u64, album: Option<&Value>| {
        if result.len() >= 8000
            || url.len() > 200
            || !seen.insert((
                id.clone(),
                if key == "aliases" {
                    t["title"].as_str().unwrap_or("").to_owned()
                } else {
                    url.clone()
                },
            ))
        {
            return;
        }
        let mut row = json!({"id":id});
        if !url.is_empty() {
            row["url"] = json!(url);
        }
        if millis > 0 && millis < 86400000 {
            row["durationMs"] = json!(millis);
        }
        for name in ["title", "version", "album"] {
            if let Some(v) = t[name].as_str().filter(|s| !s.is_empty() && s.len() < 1024) {
                row[name] = json!(v);
            }
        }
        if let Some(a) = album {
            row["album"] = a["title"].clone();
            row["albumId"] = a["id"].clone();
        }
        let artists = t
            .get("artists")
            .or_else(|| t.get("artist"))
            .or_else(|| album.and_then(|a| a.get("artist")));
        if let Some(a) = artists {
            if a.is_array() || a.is_string() {
                row["artists"] = a.clone();
            }
        }
        result.push(row);
    };
    match key {
        "legacy" | "extra" | "added" => {
            let template = match key {
                "legacy" => "Hazzz895/FckCensorData/refs/heads/main/tracks/",
                "extra" => "Mag1c3R/Yandex-Music-UnCensored-Tracks/refs/heads/main/tracks/",
                _ => "seuyh/FckCensorDataAdditional/refs/heads/main/tracks/",
            };
            let ext = if key == "extra" { ".mp3" } else { "" };
            for source in data["sources"].as_array().into_iter().flatten() {
                for storage in source["tracksStorages"].as_array().into_iter().flatten() {
                    if storage["urlTemplate"].as_str()
                        != Some(&format!("raw.githubusercontent.com/{template}%%{ext}"))
                    {
                        continue;
                    }
                    for v in storage["trackIds"].as_array().into_iter().flatten() {
                        if let Some(id) = numeric(v.get("id").unwrap_or(v)) {
                            let t = &source["tracks"][&id];
                            let ms = v["durationMs"]
                                .as_u64()
                                .or_else(|| t["durationMs"].as_u64())
                                .unwrap_or(0);
                            add(id.clone(), format!("{RAW}{template}{id}{ext}"), t, ms, None);
                        }
                    }
                }
            }
        }
        "volna" | "yunex" => {
            for t in data["tracks"].as_array().into_iter().flatten() {
                if key == "yunex" && t["status"] != "verified" {
                    continue;
                }
                if let (Some(id), Some(url)) = (numeric(&t["id"]), t["url"].as_str()) {
                    if valid_address(url, &id)
                        && !url.starts_with("https://raw.githubusercontent.com/fcensor-data/")
                        && !url.starts_with("https://raw.githubusercontent.com/Hazzz895/")
                        && !url.starts_with("https://raw.githubusercontent.com/seuyh/")
                    {
                        add(
                            id,
                            url.to_owned(),
                            t,
                            t["durationMs"].as_u64().unwrap_or(0),
                            None,
                        );
                    }
                }
            }
        }
        "liberty" => {
            for (id, v) in data["tracks"].as_object().into_iter().flatten() {
                if let Some(url) = v.as_str().filter(|url| {
                    // This particular .mp3 contains a saved HTML page in the published dataset.
                    id != "77381045"
                        && url.starts_with("https://huggingface.co/")
                        && valid_address(url, id)
                }) {
                    add(id.clone(), url.to_owned(), &Value::Null, 0, None);
                }
            }
        }
        "ymc" => {
            // For incomplete records use measured MP4 mvhd durations, keyed by storage object.
            let measured: Value =
                serde_json::from_str(include_str!("originals_ymc.json")).unwrap_or_default();
            // play_id is a different song used as a placeholder by the upstream app, never a match.
            let mut append = |t: &Value, a: Option<&Value>| {
                let (Some(id), Some(file)) = (numeric(&t["id"]), numeric(&t["file"])) else {
                    return;
                };
                if t.get("artist").is_none() && a.is_none() && t.get("duration_ms").is_none() {
                    return;
                }
                let ms = t["duration_ms"]
                    .as_u64()
                    .filter(|&n| n != 120000)
                    .or_else(|| measured[&file].as_u64())
                    .unwrap_or(0);
                add(
                    id,
                    format!("{RAW}Sup4ik-cmd/ymc-replacements/main/tracks/{file}"),
                    t,
                    ms,
                    a,
                );
            };
            for a in data["albums"].as_array().into_iter().flatten() {
                for t in a["tracks"].as_array().into_iter().flatten() {
                    append(t, Some(a));
                }
            }
            for t in data["tracks"].as_array().into_iter().flatten() {
                append(t, None);
            }
        }
        "aliases" => {
            for t in data["tracks"]
                .as_object()
                .into_iter()
                .flatten()
                .map(|(_, t)| t)
            {
                if t["verification"]["status"] != "verified" {
                    continue;
                }
                let Some(url) = t["audioUrl"].as_str() else {
                    continue;
                };
                let file = url
                    .split('?')
                    .next()
                    .unwrap_or("")
                    .rsplit('/')
                    .next()
                    .unwrap_or("");
                let id = file.trim_end_matches(".mp3");
                if !valid_address(url, id) {
                    continue;
                }
                // This is a secondary spelling only. Never create an audio record from it.
                add(
                    id.to_owned(),
                    String::new(),
                    t,
                    t["durationMs"].as_u64().unwrap_or(0),
                    None,
                );
            }
        }
        _ => {}
    }
    result
}
pub(super) async fn refresh(http: &reqwest::Client, old: &Value) -> (Value, Vec<String>) {
    let mut feeds = Map::new();
    let mut issues = vec![];
    for group in FEEDS.chunks(4) {
        let mut requests = Vec::new();
        for &(key, path) in group {
            let http = http.clone();
            requests.push(async move {
                let list = match http.get(format!("{RAW}{path}")).send().await {
                    Ok(response) => read(response)
                        .await
                        .map(|v| rows(key, &v))
                        .unwrap_or_default(),
                    Err(_) => vec![],
                };
                (key, list)
            });
        }
        for (key, list) in join_all(requests).await {
            let v = if list.is_empty() {
                issues.push(key.to_owned());
                old[key].clone()
            } else {
                Value::Array(list)
            };
            if v.is_array() {
                feeds.insert(key.to_owned(), v);
            }
        }
    }
    (Value::Object(feeds), issues)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn no_untrusted_addresses_or_mismatched_audio_ids() {
        let addr =
            "https://raw.githubusercontent.com/Kamilhik/Volna-Uncensored-Data/main/tracks/24";
        let data = json!({"tracks":[{"id":"24","url":addr},{"id":"99","url":addr},
            {"id":"22","url":"https://example.com/tracks/22"},
            {"id":"21","url":format!("{addr}/../21")}]});
        assert_eq!(rows("volna", &data).len(), 1);
        assert!(!permitted(&format!("{addr}?token=x"), false));
        assert!(!permitted(&addr.replace("com/", "com.invalid/"), false));
    }
    #[test]
    fn supplemental_files_keep_their_own_ids_and_times() {
        let data = json!({"albums":[{"id":"24","artist":"Singer","title":"Edition","tracks":[
            {"id":"990646858770","file":"646858770","duration_ms":120000,"play_id":"46237","title":"Song"},
            {"id":"21","file":"../21"}]}],"tracks":[{"id":"990646858770","file":"646858770","artist":"Singer"}]});
        let items = rows("ymc", &data);
        assert_eq!(items.len(), 1);
        assert_eq!(items[0]["id"], "990646858770");
        assert_eq!(items[0]["albumId"], "24");
        assert!(items[0]["durationMs"]
            .as_u64()
            .is_some_and(|n| n > 0 && n != 120000));
        assert!(items[0].get("play_id").is_none());
    }
    #[test]
    fn alias_is_not_music_and_cannot_replace_a_track() {
        let addr="https://raw.githubusercontent.com/fcensor-data/FkCensorData_03/refs/heads/main/tracks/123";
        let data = json!({"tracks":{"a":{"title":"Old","verification":{"status":"verified"},"audioUrl":addr},
            "b":{"title":"New","verification":{"status":"verified"},"audioUrl":addr},
            "c":{"title":"Other","verification":{"status":"pending"},"audioUrl":addr}}});
        let items = rows("aliases", &data);
        assert_eq!(items.len(), 2);
        assert!(items
            .iter()
            .all(|t| t.get("url").is_none() && t["id"] == "123"));
    }
    #[test]
    fn unlisted_mirrors_are_never_inferred() {
        let url = "https://huggingface.co/datasets/naloz/YMliberty/resolve/main/tracks/222.mp3";
        let input = json!({"tracks":{"222":url,"223":url,"225":url.replace("222","225").replace("naloz","unknown")}});
        assert_eq!(rows("liberty", &input).len(), 1);
        assert!(permitted(url, false));
        assert!(!permitted(url, true));
    }
}
