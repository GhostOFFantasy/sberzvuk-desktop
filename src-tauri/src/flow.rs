//! Per-listener signals, local ranking and bounded audio cache for My Flow.
use rusqlite::{params, Connection, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

const DAY: i64 = 86400;
type R<T> = Result<T, String>;
fn now() -> i64 {
    chrono::Utc::now().timestamp()
}
fn sql(e: rusqlite::Error) -> String {
    format!("База потока: {e}")
}
fn folder(dir: &Path, owner: &str) -> PathBuf {
    dir.join(format!("flow-{:x}.db", Sha256::digest(owner.as_bytes())))
}
fn open(path: &Path) -> R<Connection> {
    let db = Connection::open(path).map_err(sql)?;
    db.busy_timeout(std::time::Duration::from_secs(2))
        .map_err(sql)?;
    db.execute_batch(
        "PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
    CREATE TABLE IF NOT EXISTS prefs(k TEXT PRIMARY KEY, v TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS signals(
      seq INTEGER PRIMARY KEY, date INTEGER, id TEXT, song TEXT, artists TEXT, kind TEXT,
      weight REAL, wave INTEGER, novel INTEGER, session TEXT, experiment TEXT, origin TEXT NOT NULL DEFAULT '');
    CREATE INDEX IF NOT EXISTS recent ON signals(date DESC);
    CREATE TABLE IF NOT EXISTS choices(
      target TEXT PRIMARY KEY, kind TEXT, until INTEGER, info TEXT);
    CREATE TABLE IF NOT EXISTS sounds(id TEXT PRIMARY KEY, date INTEGER, embedding BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS imports(id TEXT PRIMARY KEY, info TEXT);
    ",
    )
    .map_err(sql)?;
    Ok(db)
}
fn pref(db: &Connection) -> R<Value> {
    let text: Option<String> = db
        .query_row("SELECT v FROM prefs WHERE k='config'", [], |r| r.get(0))
        .optional()
        .map_err(sql)?;
    Ok(text
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or(json!({})))
}
fn modes(v: &str) -> bool {
    matches!(
        v,
        "auto" | "discover" | "favorites" | "past" | "same" | "surprise"
    )
}
fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 24 && id.bytes().all(|b| b.is_ascii_digit())
}

#[derive(Default, Deserialize, Clone)]
#[serde(default)]
struct Track {
    id: String,
    key: String,
    artists: Vec<String>,
    src: String,
    seed: String,
    liked: bool,
    known: bool,
    age: Option<f64>,
    affinity: f64,
    imported: bool,
}
impl Track {
    fn valid(&self) -> bool {
        valid_id(&self.id)
            && !self.key.is_empty()
            && self.key.len() < 1024
            && self.artists.len() <= 16
            && self.artists.iter().all(|s| s.len() <= 70)
    }
    fn blocked(&self, choices: &HashMap<String, String>) -> bool {
        choices.contains_key(&format!("t:{}", self.id))
            || choices.contains_key(&format!("k:{}", self.key))
            || self
                .artists
                .iter()
                .any(|a| choices.contains_key(&format!("a:{a}")))
    }
}
fn state(db: &Connection) -> R<Value> {
    let entries = |q: &str| -> R<Vec<Value>> {
        let mut st = db.prepare(q).map_err(sql)?;
        let rows = st.query_map([], |r| r.get::<_, String>(0)).map_err(sql)?;
        Ok(rows
            .filter_map(|row| serde_json::from_str(&row.ok()?).ok())
            .collect())
    };
    let choices =
        entries("SELECT info FROM choices WHERE until=0 OR until>unixepoch() ORDER BY rowid DESC")?;
    let imports = entries("SELECT info FROM imports ORDER BY rowid DESC LIMIT 1000")?;
    let count: i64 = db
        .query_row("SELECT count(*) FROM sounds", [], |r| r.get(0))
        .map_err(sql)?;
    let metrics = entries(
        "SELECT json_object('mode',experiment,'total',count(*),
       'skips',sum(kind IN ('early','skip')),'full',sum(kind IN ('full','repeat')),
       'new',sum(novel),'repeat',sum(kind='repeat'))
       FROM signals WHERE date>unixepoch()-2592000 AND wave=1
       AND kind IN ('early','skip','listen','full','repeat') GROUP BY experiment",
    )?;
    let discoveries:i64=db.query_row("SELECT count(DISTINCT id) FROM signals WHERE date>unixepoch()-2592000 AND wave=1 AND novel=1 AND kind IN ('like','more','playlist')",[],|r|r.get(0)).map_err(sql)?;
    let seeds=entries("SELECT json_object('id',id,'value',sum(weight)) FROM signals WHERE date>unixepoch()-7776000
       GROUP BY id HAVING sum(weight)>1 ORDER BY max(date) DESC LIMIT 70")?;
    Ok(
        json!({"prefs":pref(db)?,"choices":choices,"imports":imports,"sounds":count,"metrics":metrics,"discoveries":discoveries,"seeds":seeds}),
    )
}

fn weight(kind: &str) -> Option<f64> {
    Some(match kind {
        "like" => 10.,
        "unlike" => -10.,
        "repeat" => 8.,
        "playlist" => 7.,
        "search" => 6.,
        "full" => 3.,
        "early" => -5.,
        "skip" => -2.,
        "more" => 9.,
        "less" => -9.,
        "listen" => 0.,
        "import" => 5.,
        _ => return None,
    })
}
fn handle(db: &mut Connection, op: &str, data: &Value) -> R<Value> {
    if op == "license" {
        return Ok(Value::String(
            include_str!("../models/YAMNet-LICENSE.txt").into(),
        ));
    }
    let ts = now();
    if op == "init" {
        db.execute(
            "DELETE FROM signals WHERE date<?1 OR seq<=(SELECT max(seq) FROM signals)-20000",
            [ts - 365 * DAY],
        )
        .map_err(sql)?;
        db.execute("DELETE FROM choices WHERE until>0 AND until<=?1", [ts])
            .map_err(sql)?;
        return state(db);
    }
    if op == "state" {
        return state(db);
    }
    if op == "config" {
        let mode = data["mode"].as_str().filter(|v| modes(v)).unwrap_or("auto");
        let v = json!({"mode":mode,"novelty":data["novelty"].as_u64().unwrap_or(50).min(100),
        "private":data["private"]==true,"audio":data["audio"]!=false});
        let tx = db.transaction().map_err(sql)?;
        tx.execute("REPLACE INTO prefs VALUES('config',?1)", [v.to_string()])
            .map_err(sql)?;
        let version: i64 = tx
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .map_err(sql)?;
        tx.pragma_update(None, "user_version", version + 1)
            .map_err(sql)?;
        tx.commit().map_err(sql)?;
        return Ok(v);
    }
    if op == "clear" {
        let tx = db.transaction().map_err(sql)?;
        tx.execute_batch(
            "DELETE FROM signals;DELETE FROM imports;DELETE FROM sounds;DELETE FROM choices;",
        )
        .map_err(sql)?;
        let version: i64 = tx
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .map_err(sql)?;
        tx.pragma_update(None, "user_version", version + 1)
            .map_err(sql)?;
        tx.commit().map_err(sql)?;
        return state(db);
    }
    if op == "rank" {
        return rank(db, data, ts);
    }
    if op == "allow" {
        let target = data["target"].as_str().ok_or("Нет записи")?;
        db.execute("DELETE FROM choices WHERE target=?1", [target])
            .map_err(sql)?;
        return state(db);
    }

    if pref(db)?["private"] == true {
        return Err("Включено приватное прослушивание".into());
    }
    if op == "import" {
        let rows = data.as_array().ok_or("Нет списка")?;
        let tx = db.transaction().map_err(sql)?;
        for v in rows.iter().take(500) {
            let t: Track = serde_json::from_value(v.clone()).map_err(|_| "Формат")?;
            if !t.valid() || v.to_string().len() > 3000 {
                continue;
            }
            tx.execute(
                "REPLACE INTO imports VALUES(?1,?2)",
                params![t.id, v.to_string()],
            )
            .map_err(sql)?;
        }
        tx.execute("DELETE FROM imports WHERE rowid NOT IN (SELECT rowid FROM imports ORDER BY rowid DESC LIMIT 1000)",[]).map_err(sql)?;
        tx.commit().map_err(sql)?;
        return state(db);
    }
    if op == "forget_imports" {
        db.execute("DELETE FROM imports", []).map_err(sql)?;
        return state(db);
    }
    if op != "signal" {
        return Err("Нет такой команды".into());
    }
    let song: Track = serde_json::from_value(data.clone()).map_err(|_| "Нет трека")?;
    if !song.valid() {
        return Err("Проверьте трек".into());
    }
    let kind = data["kind"].as_str().unwrap_or("");
    if matches!(kind, "block" | "artist" | "later") {
        let target = if kind == "artist" {
            let a = data["artist"]
                .as_str()
                .filter(|a| song.artists.iter().any(|b| b == a))
                .ok_or("Исполнитель")?;
            format!("a:{a}")
        } else {
            format!("k:{}", song.key)
        };
        let until = if kind == "later" { ts + 24 * 3600 } else { 0 };
        let label = data["label"]
            .as_str()
            .unwrap_or("")
            .chars()
            .take(155)
            .collect::<String>();
        let info = json!({"target":target,"id":song.id,"kind":kind,"label":label,"until":until,"artists":song.artists,"at":ts});
        db.execute(
            "REPLACE INTO choices VALUES(?1,?2,?3,?4)",
            params![target, kind, until, info.to_string()],
        )
        .map_err(sql)?;
        return state(db);
    }
    let mut k = kind;
    if k=="full" && db.query_row("SELECT EXISTS(SELECT 1 FROM signals WHERE song=?1 AND kind IN ('full','repeat') AND date>?2)",params![song.key,ts-30*DAY],|r|r.get::<_,bool>(0)).map_err(sql)?{k="repeat"}
    let score = weight(k).ok_or("Нет оценки")?;
    let mode = data["mode"].as_str().filter(|v| modes(v)).unwrap_or("auto");
    let session = data["session"]
        .as_str()
        .filter(|s| s.len() < 64)
        .unwrap_or("");
    if matches!(k, "more" | "less") {
        db.execute(
            "DELETE FROM signals WHERE song=?1 AND kind IN ('more','less')",
            [&song.key],
        )
        .map_err(sql)?;
    }
    db.execute(
        "INSERT INTO signals(date,id,song,artists,kind,weight,wave,novel,session,experiment,origin)
      VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)",
        params![
            ts,
            song.id,
            song.key,
            song.artists.join(","),
            k,
            score,
            data["wave"] == true,
            data["novel"] == true,
            session,
            mode,
            data["origin"]
                .as_str()
                .filter(|x| SOURCES.contains(x))
                .unwrap_or("")
        ],
    )
    .map_err(sql)?;
    Ok(json!({"kind":k,"weight":score}))
}

fn cosine(a: &[u8], b: &[u8]) -> f64 {
    let (mut aa, mut ab, mut bb) = (0u64, 0u64, 0u64);
    for (&x, &y) in a.iter().zip(b) {
        let (x, y) = (x as u64, y as u64);
        aa += x * x;
        ab += x * y;
        bb += y * y;
    }
    ab as f64 / ((aa * bb) as f64).sqrt().max(1.)
}
fn sound(a: &[u8], b: &[u8]) -> f64 {
    if a.len() != 1184 || b.len() != 1184 {
        return 0.;
    }
    let emb = cosine(&a[..1024], &b[..1024]);
    let tags = cosine(&a[1024..1176], &b[1024..1176]);
    let diff = |i: usize| a[i].abs_diff(b[i]) as f64 / 255.;
    let spec = (1178..1184).map(diff).sum::<f64>() / 6.;
    let tempo = if a[1177].min(b[1177]) >= 50 {
        let ratio = (a[1176] as f64 + 1.) / (b[1176] as f64 + 1.);
        let oct = ratio.log2();
        (oct - oct.round()).abs() * 2.
    } else {
        0.25
    };
    (0.50 * emb + 0.29 * tags + 0.16 * (1. - 2. * spec) + 0.05 * (1. - tempo)).clamp(0., 1.)
}
#[derive(Default)]
struct Profile {
    song: HashMap<String, f64>,
    artist: HashMap<String, f64>,
    live: HashMap<String, f64>,
    last: HashMap<String, i64>,
    skip: HashMap<String, i64>,
    blocked: HashMap<String, String>,
    anchors: Vec<(String, f64)>,
    gains: [f64; 5],
}
impl Profile {
    fn load(db: &Connection, time: i64, session: &str) -> R<Self> {
        let mut p = Profile::default();
        let mut query=db.prepare("SELECT date,id,song,artists,kind,weight,session,origin FROM signals ORDER BY seq DESC LIMIT 6000").map_err(sql)?;
        let mut rows = query.query([]).map_err(sql)?;
        let mut live = 0;
        while let Some(row) = rows.next().map_err(sql)? {
            let ts: i64 = row.get(0).map_err(sql)?;
            let id: String = row.get(1).map_err(sql)?;
            let key: String = row.get(2).map_err(sql)?;
            let artists: String = row.get(3).map_err(sql)?;
            let kind: String = row.get(4).map_err(sql)?;
            let weight: f64 = row.get(5).map_err(sql)?;
            let age = (time - ts).max(0);
            let short = !session.is_empty()
                && row.get::<_, String>(6).map_err(sql)? == session
                && age < 7200
                && live < 12;
            let origin: String = row.get(7).map_err(sql)?;
            if let Some(bucket) = SOURCES.iter().position(|v| *v == origin) {
                p.gains[bucket] += weight.clamp(-5., 5.) * (-(age as f64) / (14. * 86400.)).exp();
            }
            // Similar times of day are a mild preference, never a hard constraint.
            let delta = (age % DAY).min(DAY - age % DAY);
            let context = if age > DAY && delta < 3 * 3600 {
                1.15
            } else {
                1.
            };
            let factor = 0.55 * (-(age as f64) / (120. * 86400.)).exp()
                + 0.45 * (-(age as f64) / (14. * 86400.)).exp();
            *p.song.entry(key.clone()).or_default() += weight * factor;
            if matches!(
                kind.as_str(),
                "early" | "skip" | "full" | "listen" | "repeat"
            ) {
                p.last.entry(key.clone()).or_insert(age);
            }
            if matches!(kind.as_str(), "early" | "skip" | "less")
                && age
                    < if kind == "less" {
                        14 * DAY
                    } else if kind == "early" {
                        3 * DAY
                    } else {
                        DAY
                    }
            {
                p.skip.entry(key).or_insert(age);
            }
            for a in artists.split(',').filter(|v| !v.is_empty()) {
                *p.artist.entry(a.to_string()).or_default() += weight * factor * context;
                if short {
                    *p.live.entry(a.to_string()).or_default() += weight * (1. - live as f64 / 15.);
                }
            }
            if short {
                live += 1
            }
            if weight != 0. && p.anchors.len() < 12 && !p.anchors.iter().any(|(s, _)| *s == id) {
                p.anchors
                    .push((id, weight * factor * if short { 1.5 } else { 1. }))
            }
        }
        let mut st = db
            .prepare("SELECT target,kind,info FROM choices WHERE until=0 OR until>?1")
            .map_err(sql)?;
        let mut rows = st.query([time]).map_err(sql)?;
        while let Some(r) = rows.next().map_err(sql)? {
            let why: String = r.get(1).map_err(sql)?;
            let info: String = r.get(2).map_err(sql)?;
            if let Some(id) = serde_json::from_str::<Value>(&info)
                .ok()
                .and_then(|v| v["id"].as_str().map(String::from))
                .filter(|_| why != "artist")
            {
                p.blocked.insert(format!("t:{id}"), why.clone());
            }
            if why == "block" {
                if let Ok(v) = serde_json::from_str::<Value>(&info) {
                    let age = (time - v["at"].as_i64().unwrap_or(time)).max(0);
                    for artist in v["artists"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter_map(Value::as_str)
                    {
                        *p.artist.entry(artist.to_owned()).or_default() -=
                            15. * (-(age as f64) / (30. * 86400.)).exp();
                    }
                }
            }
            p.blocked.insert(r.get(0).map_err(sql)?, why);
        }
        Ok(p)
    }
}
fn mix(mode: &str) -> [f64; 5] {
    match mode {
        "discover" => [0.29, 0.28, 0.09, 0.34, 0.],
        "favorites" => [0.16, 0.17, 0.13, 0.02, 0.52],
        "past" => [0.10, 0.10, 0.07, 0.03, 0.70],
        "same" => [0.10, 0.46, 0.32, 0.07, 0.05],
        "surprise" => [0.16, 0.21, 0.09, 0.50, 0.04],
        _ => [0.35, 0.25, 0.15, 0.15, 0.10],
    }
}
const SOURCES: [&str; 5] = ["wave", "related", "radio", "explore", "archive"];
fn read_audio(db: &Connection, id: &str) -> Option<Vec<u8>> {
    db.prepare_cached("SELECT embedding FROM sounds WHERE id=?1")
        .ok()?
        .query_row([id], |row| row.get::<_, Vec<u8>>(0))
        .ok()
        .filter(|v| v.len() == 1184)
}
struct Item {
    t: Track,
    base: f64,
    bucket: usize,
    why: &'static str,
    similar: Option<f64>,
    cached: bool,
}
fn rank(db: &Connection, data: &Value, ts: i64) -> R<Value> {
    let mode = data["mode"].as_str().unwrap_or("auto");
    let prefs = pref(db)?;
    let private = prefs["private"] == true;
    let audio = prefs["audio"] != false && !private && data["audio"] != false;
    let novelty = (data["novelty"].as_f64().unwrap_or(50.) / 100.).clamp(0., 1.);
    let session = if private {
        ""
    } else {
        data["session"].as_str().unwrap_or("")
    };
    let p = Profile::load(db, ts, session)?;
    let mut anchors = Vec::new();
    if audio {
        if let Some(id) = data["anchor"].as_str().filter(|id| valid_id(id)) {
            if let Some(a) = read_audio(db, id) {
                anchors.push((id.to_string(), a, if mode == "same" { 22. } else { 9. }))
            }
        }
        for (id, m) in &p.anchors {
            if anchors.len() >= 8 {
                break;
            }
            if !anchors.iter().any(|(i, _, _)| i == id) {
                if let Some(a) = read_audio(db, id) {
                    anchors.push((id.clone(), a, *m))
                }
            }
        }
    }
    let mut items = Vec::new();
    let mut keys = HashSet::new();
    let mut ids = HashSet::new();
    let mut recent = Vec::new();
    let mut seen = [0usize; 5];
    let (mut sampled, mut new_count) = (0usize, 0usize);
    if let Some(h) = data["recent"].as_array() {
        for raw in h.iter().rev().take(200) {
            if let Ok(t) = serde_json::from_value::<Track>(raw.clone()) {
                if !t.valid() {
                    continue;
                }
                if recent.len() < 10 {
                    recent.push(t.artists.clone());
                }
                if ids.len() < 20 {
                    if let Some(i) = SOURCES.iter().position(|k| *k == t.src) {
                        seen[i] += 1;
                        sampled += 1;
                        new_count += usize::from(!t.known);
                    }
                }
                ids.insert(t.id);
                keys.insert(t.key);
            }
        }
    }
    let mut unique = HashSet::new();
    for (pos, row) in data["rows"]
        .as_array()
        .ok_or("Нет треков")?
        .iter()
        .take(240)
        .enumerate()
    {
        let Ok(mut t) = serde_json::from_value::<Track>(row.clone()) else {
            continue;
        };
        if !t.valid()
            || t.blocked(&p.blocked)
            || keys.contains(&t.key)
            || ids.contains(&t.id)
            || !unique.insert(t.id.clone())
        {
            continue;
        }
        let local_age = p.last.get(&t.key).map(|s| *s as f64 / DAY as f64);
        let age = t.age.unwrap_or(99999.).min(local_age.unwrap_or(99999.));
        if age < 0.25 || p.skip.contains_key(&t.key) || data["anchor"] == t.id && mode == "same" {
            continue;
        }
        let bucket = SOURCES.iter().position(|k| *k == t.src).unwrap_or(0);
        let history = *p.song.get(&t.key).unwrap_or(&0.);
        t.known |= t.liked || age < 99999. || t.imported || history > 0.;
        let artist = t
            .artists
            .iter()
            .map(|k| p.artist.get(k).copied().unwrap_or(0.))
            .sum::<f64>();
        let live = t
            .artists
            .iter()
            .map(|k| p.live.get(k).copied().unwrap_or(0.))
            .sum::<f64>();
        let bias = t.affinity.clamp(-1., 1.);
        let mut score = 0.45 * bias
            + 0.42 * (artist / 25.).tanh()
            + 0.62 * (live / 12.).tanh()
            + 0.46 * (history / 14.).tanh()
            + 0.16 / (1. + pos as f64 / 12.);
        score += if t.known {
            0.5 - novelty
        } else {
            novelty - 0.5
        };
        if age < 2. {
            score -= 1.4
        } else if age < 7. {
            score -= 0.5
        }
        if t.imported {
            score += 0.21
        }
        if t.liked {
            score += 0.24
        }
        let mut why = match bucket {
            1 => "related",
            2 => "radio",
            3 => "explore",
            4 => {
                if t.imported {
                    "import"
                } else if t.liked {
                    "liked"
                } else {
                    "old"
                }
            }
            _ => "wave",
        };
        if live >= 4. {
            why = "session"
        } else if artist >= 8. || bias > 0.65 {
            why = "artist"
        }
        match mode {
            "discover" if t.known => continue,
            "favorites" => {
                score += if t.liked {
                    1.15
                } else if t.known {
                    0.64
                } else {
                    0.
                }
            }
            "past" => {
                let old = age >= 21. && age < 99999.;
                score += if old {
                    why = "old";
                    1.6
                } else if t.known && age > 7. {
                    0.44
                } else {
                    -0.4
                }
            }
            "same" if matches!(bucket, 1 | 2) => {
                score += if data["anchor"] == t.seed { 1.35 } else { 0.33 }
            }
            "surprise" => {
                score += if t.known {
                    -0.8
                } else {
                    0.5 - 0.75 * bias.max(0.)
                }
            }
            _ => {}
        }
        let desc = if audio { read_audio(db, &t.id) } else { None };
        let mut similar = None;
        if let Some(a) = &desc {
            let (mut affinity, mut scale) = (0., 0.);
            for (id, vec, w) in &anchors {
                if *id == t.id {
                    continue;
                }
                let s = sound(a, vec);
                if *w > 0. && s > similar.unwrap_or(0.) {
                    similar = Some(s)
                }
                // Treat the middle range as weak evidence. Long-term feedback may override it.
                affinity += (s - 0.67) * w;
                scale += w.abs();
            }
            if scale > 0. {
                let gain = (affinity / scale * 2.7).clamp(-0.88, 0.88);
                score += gain * if mode == "same" { 2. } else { 1. };
                if gain > 0.18 && similar.is_some_and(|v| v > 0.70) {
                    why = "sound"
                }
            }
        }
        items.push(Item {
            t,
            base: score,
            bucket,
            why,
            similar,
            cached: desc.is_some(),
        })
    }
    let mut answer = Vec::new();
    let mut distribution = mix(mode);
    if mode == "auto" {
        let change = (novelty - 0.5) * 0.18;
        distribution[3] += change;
        distribution[4] -= change;
    }
    // Bound adaptation to each source to avoid a single-source feedback loop.
    for (bucket, share) in distribution.iter_mut().enumerate() {
        *share *= 1. + 0.40 * (p.gains[bucket] / 20.).tanh();
    }
    let mass = distribution.iter().sum::<f64>();
    for share in &mut distribution {
        *share /= mass
    }
    let limit = data["limit"].as_u64().unwrap_or(10).min(60) as usize;
    for _ in 0..limit {
        let count = seen.iter().sum::<usize>() as f64;
        let mut best = None;
        let mut best_score = f64::NEG_INFINITY;
        for (i, u) in items.iter().enumerate() {
            if keys.contains(&u.t.key) {
                continue;
            }
            let distance = recent
                .iter()
                .position(|a| u.t.artists.iter().any(|b| a.contains(b)))
                .unwrap_or(12);
            let penalty = match distance {
                0 => 12.,
                1 => 5.,
                2 => 2.,
                3 => 1.,
                4..=6 => 0.45,
                _ => 0.,
            };
            let target = distribution[u.bucket];
            let debt = (target * (count + 1.) - seen[u.bucket] as f64).clamp(-2., 2.);
            // Soft rolling target. Keep the novelty control useful even for a big library.
            let balance = if mode == "auto" {
                let lack = (novelty * (sampled + 1) as f64 - new_count as f64).clamp(-1.5, 1.5);
                if u.t.known {
                    -0.33 * lack
                } else {
                    0.33 * lack
                }
            } else {
                0.
            };
            let s = u.base + balance + 0.52 * debt + 0.26 * target - penalty;
            if s > best_score {
                best = Some(i);
                best_score = s;
            }
        }
        let Some(i) = best else { break };
        let u = &items[i];
        keys.insert(u.t.key.clone());
        seen[u.bucket] += 1;
        sampled += 1;
        new_count += usize::from(!u.t.known);
        recent.insert(0, u.t.artists.clone());
        recent.truncate(10);
        answer.push(
            json!({"id":u.t.id,"why":u.why,"known":u.t.known,"cached":u.cached,
           "similar":u.similar.map(|v|(v*1000.).round()/1000.),"source":u.t.src}),
        );
    }
    Ok(Value::Array(answer))
}

fn cache(db: &Connection, id: &str, bytes: &[u8]) -> R<()> {
    if bytes.len() != 1184 {
        return Err("Размер дескриптора".into());
    }
    db.execute(
        "REPLACE INTO sounds VALUES(?1,?2,?3)",
        params![id, now(), bytes],
    )
    .map_err(sql)?;
    db.execute("DELETE FROM sounds WHERE rowid IN (SELECT rowid FROM sounds ORDER BY rowid DESC LIMIT -1 OFFSET 4000)",[]).map_err(sql)?;
    Ok(())
}
pub async fn dispatch(
    root: &Path,
    client: &crate::zvuk::ZvukClient,
    owner: &str,
    op: String,
    data: Value,
) -> R<Value> {
    let path = folder(root, owner);
    let epoch = client.session_epoch();
    if op != "audio" {
        return tauri::async_runtime::spawn_blocking(move || handle(&mut open(&path)?, &op, &data))
            .await
            .map_err(|_| "Нет базы потока")?;
    }
    #[cfg(not(windows))]
    return Err("Модель недоступна".into());
    #[cfg(windows)]
    {
        static LIMIT: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(1);
        let _permit = LIMIT.try_acquire().map_err(|_| "Анализ занят")?;
        let id = data["id"]
            .as_str()
            .filter(|x| valid_id(x))
            .ok_or("Не указан трек")?;
        let duration = data["duration"]
            .as_u64()
            .filter(|d| (15..=900).contains(d))
            .ok_or("Длительность")?;
        let active = |db: &Connection| -> R<bool> {
            let p = pref(db)?;
            Ok(p["private"] != true && p["audio"] != false)
        };
        let generation = {
            let db = open(&path)?;
            if !active(&db)? {
                return Err("Анализ отключён".into());
            }
            if read_audio(&db, id).is_some() {
                return Ok(json!({"cached":true}));
            }
            db.query_row("PRAGMA user_version", [], |row| row.get::<_, i64>(0))
                .map_err(sql)?
        };
        let v = crate::flow_audio::extract(client, id, duration).await?;
        let mut connection = open(&path)?;
        let db = connection
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
            .map_err(sql)?;
        if client.session_epoch() != epoch
            || !active(&db)?
            || generation
                != db
                    .query_row("PRAGMA user_version", [], |row| row.get::<_, i64>(0))
                    .map_err(sql)?
        {
            return Err("Анализ отменён".into());
        }
        cache(&db, id, &v)?;
        db.commit().map_err(sql)?;
        Ok(json!({"cached":false,"bytes":v.len()}))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn db() -> Connection {
        open(Path::new(":memory:")).unwrap()
    }
    fn row(id: usize, artist: usize) -> Value {
        json!({"id":id.to_string(),"key":format!("track{id}"),"artists":[artist.to_string()],"src":"wave"})
    }
    fn event(db: &mut Connection, kind: &str) {
        let mut r = row(1, 1);
        r["kind"] = json!(kind);
        r["session"] = json!("s");
        r["wave"] = json!(true);
        r["novel"] = json!(true);
        r["origin"] = json!("radio");
        handle(db, "signal", &r).unwrap();
    }
    #[test]
    fn controls_are_reversible_and_cover_reissues() {
        let mut d = db();
        let mut copy = row(99, 1);
        copy["key"] = json!("track1");
        let req = json!({"rows":[row(1,1),copy,row(2,1),row(3,3)]});
        assert_eq!(rank(&d, &req, now()).unwrap().as_array().unwrap().len(), 3);
        event(&mut d, "block");
        assert_eq!(rank(&d, &req, now()).unwrap().as_array().unwrap().len(), 2);
        handle(&mut d, "allow", &json!({"target":"k:track1"})).unwrap();
        event(&mut d, "later");
        assert_eq!(
            rank(&d, &req, now() + DAY + 1)
                .unwrap()
                .as_array()
                .unwrap()
                .len(),
            3
        );
        let mut a = row(1, 1);
        a["kind"] = json!("artist");
        a["artist"] = json!("1");
        handle(&mut d, "signal", &a).unwrap();
        assert_eq!(rank(&d, &req, now()).unwrap().as_array().unwrap().len(), 1);
    }
    #[test]
    fn private_metrics_and_profiles() {
        let mut d = db();
        assert_ne!(folder(Path::new("x"), "ab"), folder(Path::new("x"), "ba"));
        for k in [
            "like", "early", "skip", "full", "full", "playlist", "search",
        ] {
            event(&mut d, k)
        }
        let s = state(&d).unwrap();
        assert_eq!(s["metrics"][0]["total"], 4);
        assert_eq!(s["metrics"][0]["repeat"], 1);
        assert_eq!(s["metrics"][0]["skips"], 2);
        assert_eq!(s["discoveries"], 1);
        handle(&mut d, "config", &json!({"private":true})).unwrap();
        assert!(handle(&mut d, "signal", &row(1, 1)).is_err());
        assert!(handle(&mut d, "import", &json!([row(1, 2)])).is_err());
        assert_eq!(state(&d).unwrap()["metrics"], s["metrics"]);
        let cleared = handle(&mut d, "clear", &json!({})).unwrap();
        assert_eq!(cleared["prefs"]["private"], true);
        assert_eq!(cleared["metrics"], json!([]));
    }
    #[test]
    fn short_and_long_taste_and_cooldown() {
        let mut d = db();
        let req = json!({"rows":[row(4,4),row(2,1),row(1,1)],"session":"s"});
        assert_eq!(rank(&d, &req, now()).unwrap()[0]["id"], "4");
        event(&mut d, "like");
        event(&mut d, "full");
        let out = rank(&d, &req, now()).unwrap();
        assert_eq!(out[0]["id"], "2");
        assert_eq!(out.as_array().unwrap().len(), 2);
        let p = Profile::load(&d, now(), "s").unwrap();
        assert!(p.gains[2] > 0. && p.live["1"] > 0.);
        assert!(Profile::load(&d, now() + DAY, "s").unwrap().live.is_empty());
        event(&mut d, "early");
        assert_eq!(
            rank(&d, &req, now() + DAY)
                .unwrap()
                .as_array()
                .unwrap()
                .len(),
            2
        );
        assert_eq!(
            rank(&d, &req, now() + 4 * DAY)
                .unwrap()
                .as_array()
                .unwrap()
                .len(),
            3
        );
    }
    #[test]
    fn discoveries_exclude_familiar_and_history() {
        let d = db();
        let mut liked = row(1, 1);
        liked["liked"] = json!(true);
        let mut familiar = row(2, 2);
        familiar["known"] = json!(true);
        let mut imported = row(3, 3);
        imported["imported"] = json!(true);
        let req = json!({"mode":"discover","rows":[liked,familiar,imported,row(4,1),row(5,2)],"recent":[row(4,1)]});
        let out = rank(&d, &req, now()).unwrap();
        assert_eq!(out.as_array().unwrap().len(), 1);
        assert_eq!(out[0]["id"], "5");
    }
    #[test]
    fn model_is_used_and_can_be_turned_off() {
        let d = db();
        let mut one = vec![0u8; 1184];
        one[0] = 255;
        one[1050] = 170;
        let mut two = vec![0u8; 1184];
        two[1] = 255;
        two[1051] = 170;
        cache(&d, "1", &one).unwrap();
        cache(&d, "2", &two).unwrap();
        cache(&d, "3", &one).unwrap();
        let mut req = json!({"mode":"same","anchor":"1","rows":[row(2,2),row(3,3)]});
        let out = rank(&d, &req, now()).unwrap();
        assert_eq!(out[0]["id"], "3");
        assert_eq!(out[0]["why"], "sound");
        req["audio"] = json!(false);
        assert_eq!(rank(&d, &req, now()).unwrap()[0]["id"], "2");
    }
    #[test]
    fn rolling_novelty_is_responsive_and_history_aware() {
        let d = db();
        let rows = (1..=90)
            .map(|i| {
                let mut r = row(i, i);
                r["liked"] = json!(i % 2 == 0);
                r
            })
            .collect::<Vec<_>>();
        let mut req = json!({"rows":rows,"limit":20});
        let new = |req: &Value| {
            rank(&d, req, now())
                .unwrap()
                .as_array()
                .unwrap()
                .iter()
                .filter(|v| v["known"] == false)
                .count()
        };
        assert!((9..=11).contains(&new(&req)));
        req["novelty"] = json!(10);
        assert!(new(&req) <= 3);
        req["novelty"] = json!(90);
        assert!(new(&req) >= 17);
        req["novelty"] = json!(50);
        req["limit"] = json!(2);
        let mut old = row(200, 201);
        old["known"] = json!(true);
        req["recent"] = json!([old, old, old]);
        assert_eq!(new(&req), 2);
    }
    #[test]
    fn stable_mix_and_artist_spacing() {
        let d = db();
        let rows = (1..=200)
            .map(|i| {
                let mut t = row(i, i % 20);
                t["src"] = json!(SOURCES[i % 5]);
                t
            })
            .collect::<Vec<_>>();
        let req = json!({"rows":rows,"limit":20});
        let out = rank(&d, &req, now()).unwrap();
        let list = out.as_array().unwrap();
        assert!(list
            .windows(2)
            .all(
                |p| p[0]["id"].as_str().unwrap().parse::<usize>().unwrap() % 20
                    != p[1]["id"].as_str().unwrap().parse::<usize>().unwrap() % 20
            ));
        for (src, want) in SOURCES.iter().zip([7, 5, 3, 3, 2]) {
            let actual = list.iter().filter(|v| v["source"] == *src).count();
            assert!(actual.abs_diff(want) <= 1, "{src} {actual}");
        }
    }
}
