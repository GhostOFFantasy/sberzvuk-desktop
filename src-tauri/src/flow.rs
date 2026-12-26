//! Per-listener signals, local ranking and bounded audio cache for My Flow.
use rusqlite::{params, Connection, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

mod acoustic;
mod collection;
mod journey;
mod learning;
mod shadow;
use learning::Taste;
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
    CREATE TABLE IF NOT EXISTS flow_observation(seq INTEGER PRIMARY KEY,info TEXT NOT NULL);
    CREATE TRIGGER IF NOT EXISTS flow_observation_cleanup AFTER DELETE ON signals BEGIN
      DELETE FROM flow_observation WHERE seq=OLD.seq;
    END;
    CREATE TABLE IF NOT EXISTS flow_library(id TEXT PRIMARY KEY, song TEXT NOT NULL, artists TEXT NOT NULL, album TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS flow_catalog(id TEXT PRIMARY KEY,date INTEGER NOT NULL,origin TEXT NOT NULL, route TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS flow_sections(id TEXT,part INTEGER,data BLOB NOT NULL, PRIMARY KEY(id,part));
    CREATE TABLE IF NOT EXISTS choices(
      target TEXT PRIMARY KEY, kind TEXT, until INTEGER, info TEXT);
    CREATE TABLE IF NOT EXISTS sounds(id TEXT PRIMARY KEY, date INTEGER, embedding BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS imports(id TEXT PRIMARY KEY, info TEXT);
    CREATE TABLE IF NOT EXISTS flow_revision(id INTEGER PRIMARY KEY, value INTEGER NOT NULL);
    INSERT OR IGNORE INTO flow_revision VALUES(1,0);
    CREATE TRIGGER IF NOT EXISTS flow_rewrite AFTER DELETE ON signals BEGIN UPDATE flow_revision SET value=value+1; END;
    CREATE TRIGGER IF NOT EXISTS flow_correct AFTER UPDATE ON signals BEGIN UPDATE flow_revision SET value=value+1; END;
    CREATE TRIGGER IF NOT EXISTS flow_hide AFTER INSERT ON choices BEGIN UPDATE flow_revision SET value=value+1; END;
    CREATE TRIGGER IF NOT EXISTS flow_reveal AFTER DELETE ON choices BEGIN UPDATE flow_revision SET value=value+1; END;
    CREATE TRIGGER IF NOT EXISTS flow_library_remove AFTER DELETE ON flow_library BEGIN UPDATE flow_revision SET value=value+1; END;
    CREATE TRIGGER IF NOT EXISTS flow_library_insert AFTER INSERT ON flow_library BEGIN UPDATE flow_revision SET value=value+1; END;
    CREATE TRIGGER IF NOT EXISTS flow_library_edit AFTER UPDATE ON flow_library BEGIN UPDATE flow_revision SET value=value+1; END;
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
    album: String,
    fresh: bool,
    route: String,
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
    state_inner(db, false)
}
fn state_inner(db: &Connection, comparison: bool) -> R<Value> {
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
    let catalogue=entries("SELECT json_object('id',id,'source',origin,'route',route) FROM flow_catalog WHERE date>unixepoch()-864000 ORDER BY date DESC,rowid DESC LIMIT 400")?;
    let sources=entries("SELECT json_object('source',origin,'total',count(*),'early',sum(kind='early'),
          'skips',sum(kind in ('skip','early')),'full',sum(kind in ('full','repeat')),
          'heard',round(avg(json_extract(info,'$.ratio'))*100),
          'measured',count(json_extract(info,'$.ratio')))
       FROM signals LEFT JOIN flow_observation USING(seq) WHERE date>unixepoch()-2592000 AND wave=1
       AND kind IN ('early','skip','listen','full','repeat') GROUP BY origin ORDER BY count(*) DESC")?;
    let quality=entries("WITH plays AS (
       SELECT seq,date,artists,song,kind,novel,json_extract(info,'$.ratio') AS coverage,json_extract(info,'$.heard') AS seconds,
         sum(CASE WHEN kind in ('skip','early') OR json_extract(info,'$.manual')=1 OR kind='listen' THEN 1 ELSE 0 END)
           OVER(PARTITION BY session ORDER BY seq) AS run,session
       FROM signals LEFT JOIN flow_observation USING(seq) WHERE wave=1 AND date>unixepoch()-2592000 AND kind in ('early','skip','full','repeat','listen'))
       SELECT json_object('early',sum(kind='early'),'heard',round(avg(coverage)*100),'samples',count(coverage),
           'repeatPlays',count(*)-count(distinct song),'run',(select max(seconds) from (select sum(seconds) seconds from plays group by session,run)),
           'artists',(SELECT count(distinct substr(artists,1,instr(artists||',',',')-1)) FROM plays WHERE novel=1 AND kind IN ('full','repeat') AND artists!=''))
       FROM plays")?;
    let discoveries:i64=db.query_row("SELECT count(DISTINCT id) FROM signals WHERE date>unixepoch()-2592000 AND wave=1 AND novel=1 AND kind IN ('like','more','playlist')",[],|r|r.get(0)).map_err(sql)?;
    let seeds=entries("SELECT json_object('id',id,'value',sum(weight)) FROM signals WHERE date>unixepoch()-7776000 AND kind!='search'
       GROUP BY id HAVING sum(weight)>1 ORDER BY max(date) DESC LIMIT 70")?;
    Ok(
        json!({"prefs":pref(db)?,"choices":choices,"imports":imports,"sounds":count,"metrics":metrics,"discoveries":discoveries,"seeds":seeds,"catalogue":catalogue,"quality":quality.first(),"sources":sources,"shadow":if comparison {shadow::summary(db)?}else{Value::Null}}),
    )
}

fn weight(kind: &str) -> Option<f64> {
    Some(match kind {
        "like" => 10.,
        "unlike" => -10.,
        "repeat" => 8.,
        "playlist" => 7.,
        "search" => 0.,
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
        db.execute("DELETE FROM flow_catalog WHERE date<?1", [ts - 10 * DAY])
            .map_err(sql)?;
        db.execute("DELETE FROM choices WHERE until>0 AND until<=?1", [ts])
            .map_err(sql)?;
        return state(db);
    }
    if op == "state" {
        return state_inner(db, true);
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
            "DELETE FROM signals;DELETE FROM flow_library;DELETE FROM flow_catalog;DELETE FROM flow_sections;DELETE FROM flow_observation;DELETE FROM imports;DELETE FROM sounds;DELETE FROM choices;",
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
    if op == "collection" {
        return collection::sync(db, data);
    }
    if op == "collection_add" {
        return collection::append(db, data);
    }
    if op == "candidates" {
        let tracks = data.as_array().ok_or("Нет треков")?;
        let tx = db.transaction().map_err(sql)?;
        for row in tracks.iter().take(64) {
            let Some(id) = row["id"].as_str().filter(|v| valid_id(v)) else {
                continue;
            };
            let Some(source) = row["source"].as_str().filter(|v| SOURCES.contains(v)) else {
                continue;
            };
            let route = row["route"]
                .as_str()
                .filter(|v| matches!(*v, "radio" | "artist" | "playlist" | "shelf" | "related"))
                .unwrap_or("");
            tx.execute(
                "REPLACE INTO flow_catalog VALUES(?1,?2,?3,?4)",
                params![id, ts, source, route],
            )
            .map_err(sql)?;
        }
        tx.execute("DELETE FROM flow_catalog WHERE date<?1 OR rowid IN (SELECT rowid FROM flow_catalog ORDER BY rowid DESC LIMIT -1 OFFSET 400)",[ts-10*DAY]).map_err(sql)?;
        tx.commit().map_err(sql)?;
        return Ok(json!(true));
    }
    if op == "section" {
        if pref(db)?["audio"] == false {
            return Err("Анализ отключён".into());
        }
        return acoustic::save_section(db, data);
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
    let play = matches!(kind, "full" | "listen" | "early" | "skip");
    let (k, score) = if play {
        learning::outcome(db, &song, kind, data, ts)?
    } else {
        (kind, weight(kind).ok_or("Нет оценки")?)
    };
    let tx = db.transaction().map_err(sql)?;
    let db = &tx;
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
    if play {
        learning::store_observation(db, db.last_insert_rowid(), data)?
    }
    tx.commit().map_err(sql)?;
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
    // Independent timbral families keep a strong vocal or a single generic
    // "rock" tag from drowning out the rest. The offsets are AudioSet class IDs.
    let instruments = |x: &[u8]| {
        let peak = |lo: usize, hi: usize| {
            x[1032 + lo - 133..=1032 + hi - 133]
                .iter()
                .copied()
                .max()
                .unwrap_or(0) as f64
                / 255.
        };
        [
            peak(135, 140),
            peak(157, 166),
            peak(215, 216),
            peak(271, 276),
            peak(143, 151),
            x[1182] as f64 / 255.,
            peak(271, 271) - peak(272, 273),
            peak(274, 276),
        ]
    };
    let delta = instruments(a)
        .iter()
        .zip(instruments(b))
        .map(|(x, y)| (x - y).abs())
        .sum::<f64>()
        / 8.;
    (0.50 * emb + 0.29 * tags + 0.16 * (1. - 2. * spec) + 0.05 * (1. - tempo) - 0.07 * delta)
        .clamp(0., 1.)
}
#[derive(Default)]
struct Profile {
    journey: journey::Journey,
    song: HashMap<String, f64>,
    artist: HashMap<String, f64>,
    live: HashMap<String, f64>,
    last: HashMap<String, i64>,
    skip: HashMap<String, i64>,
    blocked: HashMap<String, String>,
    anchors: Vec<(String, f64)>,
    gains: [f64; 5],
    taste: Taste,
}
impl Profile {
    #[cfg(test)]
    fn load(db: &Connection, time: i64, session: &str) -> R<Self> {
        Self::build(db, time, session, true, None)
    }
    fn build(
        db: &Connection,
        time: i64,
        session: &str,
        audio: bool,
        previous: Option<&Taste>,
    ) -> R<Self> {
        let mut learner = learning::History::default();
        let offset = i64::from(chrono::Local::now().offset().local_minus_utc());
        let weekend = |t: i64| ((t + offset).div_euclid(DAY) + 3).rem_euclid(7) >= 5;
        let mut seeds = Vec::new();
        let mut unique = HashSet::new();
        let mut returned = HashSet::new();
        let mut p = Profile::default();
        let mut query=db.prepare("SELECT date,id,song,artists,kind,weight,session,origin,wave,info FROM signals LEFT JOIN flow_observation USING(seq) ORDER BY signals.seq DESC LIMIT 6000").map_err(sql)?;
        let mut rows = query.query([]).map_err(sql)?;
        let mut live = 0;
        while let Some(row) = rows.next().map_err(sql)? {
            let ts: i64 = row.get(0).map_err(sql)?;
            let id: String = row.get(1).map_err(sql)?;
            let key: String = row.get(2).map_err(sql)?;
            let artists: String = row.get(3).map_err(sql)?;
            let kind: String = row.get(4).map_err(sql)?;
            let base: f64 = row.get(5).map_err(sql)?;
            let wave = row.get::<_, bool>(8).map_err(sql)?;
            let info: Value = row
                .get::<_, Option<String>>(9)
                .map_err(sql)?
                .and_then(|v| serde_json::from_str(&v).ok())
                .unwrap_or_default();
            // The old 'search' event was emitted before we knew the outcome.
            let weight = match kind.as_str() {
                "search" => 0.,
                "repeat" if wave && info.is_null() => 1.15,
                _ => base,
            };
            let age = (time - ts).max(0);
            let short = !session.is_empty()
                && row.get::<_, String>(6).map_err(sql)? == session
                && age < 7200
                && live < 12;
            let origin: String = row.get(7).map_err(sql)?;
            learner.record(&key, &artists, &kind, age, weight, wave, short, live, &info);
            p.journey
                .record(&id, &key, &artists, &kind, age, weight, wave, short, &info);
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
            let context = context
                * if age > DAY && weekend(time) == weekend(ts) {
                    1.06
                } else {
                    1.
                };
            let skip = matches!(kind.as_str(), "early" | "skip");
            let fatigue = *learner.taste.repeats.get(&key).unwrap_or(&0.);
            let artist_weight = if skip {
                weight * 0.28 / (1. + fatigue)
            } else {
                weight
            };
            if audio && seeds.len() < 96 && weight.abs() > 0.6 && unique.insert(id.clone()) {
                let w = if skip && fatigue > 1.2 {
                    0.
                } else {
                    weight * factor
                };
                if w.abs() > 0.2 {
                    seeds.push((id.clone(), artists.clone(), w, short, wave && age < 2 * DAY))
                }
            }
            *p.song.entry(key.clone()).or_default() += weight * factor;
            if matches!(
                kind.as_str(),
                "early" | "skip" | "full" | "listen" | "repeat"
            ) {
                p.last.entry(key.clone()).or_insert(age);
            }
            if info["comeback"] == true
                && weight > 0.
                && info["ratio"].as_f64().unwrap_or(0.) >= 0.4
            {
                returned.insert(key.clone());
            }
            if matches!(kind.as_str(), "early" | "skip" | "less")
                && (kind == "less" || !returned.contains(&key))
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
                *p.artist.entry(a.to_string()).or_default() += artist_weight * factor * context;
                if short {
                    *p.live.entry(a.to_string()).or_default() +=
                        artist_weight * (1. - live as f64 / 15.);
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
        p.taste = learner.complete(previous);
        p.journey.finish(db, audio)?;
        if audio {
            collection::enrich(db, &mut p, &mut seeds, &mut unique)?;
            acoustic::cluster(db, &mut p, seeds)?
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
    fit: journey::Fit,
    rotation: f64,
    t: Track,
    base: f64,
    bucket: usize,
    why: &'static str,
    similar: Option<f64>,
    cached: bool,
    group: Option<usize>,
    arm: usize,
    x: learning::Features,
}
fn rank(db: &Connection, data: &Value, ts: i64) -> R<Value> {
    rank_inner(db, data, ts, &mut None)
}
struct Memo {
    session: String,
    audio: bool,
    at: i64,
    revision: i64,
    seq: i64,
    sound: (i64, i64),
    trained: i64,
    profile: Profile,
}
fn rank_inner(db: &Connection, data: &Value, ts: i64, memo: &mut Option<Memo>) -> R<Value> {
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
    // Candidate cache writes must not invalidate training. Changes to
    // actual feedback, exclusions and collection do. A replacement in
    // either audio table always receives a new rowid.
    let (revision,seq,max_sound,max_part) = db.prepare_cached(
        "SELECT value,(SELECT coalesce(max(seq),0) FROM signals),
        (SELECT coalesce(max(rowid),0) FROM sounds),(SELECT coalesce(max(rowid),0) FROM flow_sections)
        FROM flow_revision WHERE id=1"
    ).map_err(sql)?.query_row([],|r|Ok((r.get::<_,i64>(0)?,r.get::<_,i64>(1)?,r.get::<_,i64>(2)?,r.get::<_,i64>(3)?))).map_err(sql)?;
    let sound = if audio { (max_sound, max_part) } else { (0, 0) };
    let valid = memo
        .as_ref()
        .filter(|m| m.session == session && m.audio == audio && m.revision == revision);
    if !valid.is_some_and(|m| m.seq == seq && m.sound == sound && (0..45).contains(&(ts - m.at))) {
        // Re-anchor age decay periodically, or when the 6000-event window
        // may have shifted. Drop the checkpoint when events are removed.
        let prior = valid.filter(|m| {
            (0..900).contains(&(ts - m.trained)) && seq >= m.seq && (seq == m.seq || seq <= 6000)
        });
        *memo = Some(Memo {
            session: session.to_owned(),
            audio,
            at: ts,
            revision,
            seq,
            sound,
            trained: prior.map_or(ts, |m| m.trained),
            profile: Profile::build(db, ts, session, audio, prior.map(|m| &m.profile.taste))?,
        });
    }
    let p = &memo.as_ref().unwrap().profile;
    let taste = &p.taste;
    let streak = if mode == "auto" {
        taste.streak.min(5)
    } else {
        0
    };
    let anchor = data["anchor"].as_str().unwrap_or("");
    let rows = data["rows"].as_array().ok_or("Нет треков")?;
    let mut probe = Vec::new();
    if audio {
        probe.extend(
            rows.iter()
                .take(360)
                .filter_map(|r| r["id"].as_str())
                .filter(|s| valid_id(s)),
        );
        probe.extend(
            data["recent"]
                .as_array()
                .into_iter()
                .flatten()
                .rev()
                .take(8)
                .filter_map(|r| r["id"].as_str())
                .filter(|s| valid_id(s)),
        );
        probe.extend(p.anchors.iter().map(|(id, _)| id.as_str()));
        if let Some(id) = data["current"].as_str().filter(|v| valid_id(v)) {
            probe.push(id)
        }
        if valid_id(anchor) {
            probe.push(anchor)
        }
    }
    let sounds = acoustic::batch(db, &probe)?;
    let heard: Vec<_> = p
        .anchors
        .iter()
        .filter_map(|(id, w)| {
            if id == anchor {
                return None;
            }
            Some((id, sounds.get(id)?, *w))
        })
        .take(8)
        .collect();
    let personalize = !private
        && data["filtered"] != true
        && matches!(mode, "auto" | "past" | "discover" | "surprise");
    let mut scene = p.journey.scene(
        if personalize { mode } else { "fixed" },
        novelty,
        streak,
        data,
    );
    scene.anchor(sounds.get(data["current"].as_str().unwrap_or("")));
    let previous = data["current"]
        .as_str()
        .filter(|s| valid_id(s))
        .or_else(|| data["recent"].as_array()?.last()?["id"].as_str())
        .unwrap_or("")
        .to_owned();
    let mut items = Vec::new();
    let mut keys = HashSet::new();
    let mut ids = HashSet::new();
    let mut recent = Vec::new();
    let mut frequency = HashMap::<String, u16>::new();
    let mut seen = [0usize; 5];
    let (mut sampled, mut new_count) = (0usize, 0usize);
    if let Some(h) = data["recent"].as_array() {
        for raw in h.iter().rev().take(200) {
            if let Ok(t) = serde_json::from_value::<Track>(raw.clone()) {
                if !t.valid() {
                    continue;
                }
                if ids.len() < 50 && personalize && mode != "past" {
                    for a in &t.artists {
                        *frequency.entry(a.clone()).or_default() += 1;
                    }
                }
                if recent.len() < 7 {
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
        .take(360)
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
        let desc = sounds.get(&t.id);
        let mut similar = None;
        let mut best = 0.;
        let mut group = None;
        for (i, g) in taste.groups.iter().enumerate() {
            let sim = desc.and_then(|a| g.center.similarity(a));
            if let Some(s) = sim {
                similar = Some(s.max(similar.unwrap_or(0.)))
            }
            let v = sim
                .unwrap_or(0.)
                .max(if t.artists.iter().any(|a| g.artists.contains(a)) {
                    0.76
                } else {
                    0.
                });
            if v > best {
                best = v;
                group = Some(i)
            }
        }
        let direct = desc.and_then(|a| sounds.get(anchor)?.similarity(a));
        if let Some(v) = direct {
            similar = Some(v.max(similar.unwrap_or(0.)))
        }
        // Keep the signed recent reference signal. A single nearest centroid is
        // especially misleading after skips and in a small, mixed library.
        let mut signed = 0.;
        let mut mass = 0.;
        if let Some(a) = desc {
            for (id, v, w) in &heard {
                if **id == t.id {
                    continue;
                }
                if let Some(s) = v.similarity(a) {
                    signed += (s - 0.67) * w;
                    mass += w.abs();
                    if *w > 0. {
                        similar = Some(s.max(similar.unwrap_or(0.)))
                    }
                }
            }
        }
        if let Some(v) = direct {
            let w = if mode == "same" {
                22.
            } else if streak >= 2 {
                2.
            } else {
                9.
            };
            signed += (v - 0.67) * w;
            mass += w;
        }
        // A nearest group is always positive, even when the listener just
        // skipped a very similar song. Require signed support before giving
        // the group a bonus. A missing descriptor stays neutral.
        let gain = if mass > 0. {
            (signed / mass * 2.7).clamp(-0.88, 0.88)
        } else {
            0.
        };
        if mass > 0. {
            score += if mode == "same" {
                gain * 1.65 + direct.map_or(0., |s| (s - 0.67) * 0.9)
            } else {
                gain
            };
            if gain > 0.16 && similar.is_some_and(|s| s > 0.7) {
                why = "sound"
            }
        }
        if best < 0.6 {
            group = None
        }
        if let Some(g) = group.map(|i| &taste.groups[i]) {
            let support = if mass > 0. {
                (gain * 3.).clamp(0., 1.)
            } else if t.artists.iter().any(|a| g.artists.contains(a)) {
                0.35
            } else {
                0.
            };
            score += support * 0.07 * (g.mass / 14.).tanh();
            score += if streak < 2 {
                support * 0.12 * (g.recent / 6.).tanh()
            } else {
                -0.21 * (g.recent / 5.).tanh()
            };
            score -= 0.16 * ((g.strain - 2.).max(0.) / 8.).tanh();
        }
        let sum = |m: &HashMap<String, f64>| t.artists.iter().filter_map(|a| m.get(a)).sum::<f64>();
        let short = sum(&taste.short);
        let near = sum(&taste.immediate);
        let fatigue = 0.16 * (sum(&taste.strain) - 1.5).clamp(0., 4.)
            + 0.48 * taste.repeats.get(&t.key).copied().unwrap_or(0.).min(2.)
            + 0.16 * taste.albums.get(&t.album).copied().unwrap_or(0.).min(3.);
        score += 0.20 * (short / 16.).tanh() + 0.26 * (near / 6.).tanh() - fatigue;
        let new_artist = bias == 0. && sum(&taste.artist_hits) == 0.;
        let arm = if t.known && age >= 21. && age < 99999. {
            5
        } else if t.fresh && !t.known {
            4
        } else if t.known || best > 0.76 || bias > 0.65 {
            0
        } else if bucket == 3 {
            3
        } else if new_artist && bucket == 1 {
            1
        } else {
            2
        };
        if arm == 4 {
            score += 0.18;
            why = "fresh"
        }
        if t.route == "playlist" {
            why = "playlist"
        }
        if t.route == "shelf" {
            why = "shelf"
        }
        if t.route == "artist" && why == "radio" {
            why = "catalog"
        }
        if streak >= 2 {
            score -= 0.46 * (live / 12.).tanh().max(0.);
            if streak >= 3 && near < 0. {
                score -= 0.52
            }
            if streak >= 4 && t.liked {
                score += 0.84;
                why = "liked"
            }
        }
        let x: learning::Features = [
            1.,
            if t.known { 1. } else { -1. },
            bias,
            (artist / 25.).tanh(),
            (short / 16.).tanh(),
            (live / 12.).tanh(),
            (history / 14.).tanh(),
            (similar.unwrap_or(0.67) - 0.67) * 1.4,
            if new_artist { 1. } else { 0. },
            fatigue.min(1.),
            desc.map_or(0., |a| a.mood() - 0.5),
            if t.liked { 1. } else { 0. },
        ];
        let context = taste.context;
        score += taste.learner.preference(&x, arm, context);
        let fit = scene.candidate(&t, desc, new_artist, similar, age);
        // Prefer a different lead artist when two nearby options fit equally well.
        let rotation = t
            .artists
            .first()
            .and_then(|a| frequency.get(a))
            .map_or(0., |&n| {
                let weight = if mode == "auto" {
                    0.06 + 0.12 * novelty
                } else {
                    0.16
                };
                weight * f64::from(n.min(3))
            });
        items.push(Item {
            fit,
            rotation,
            t,
            base: score,
            bucket,
            why,
            similar,
            cached: desc.is_some_and(|v| !v.raw.is_empty()),
            group,
            arm,
            x,
        })
    }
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
    // The reference shares input rows, exclusions, frozen decision features
    // and continuity costs. Most pages agree completely so only replay if an
    // actual divergence occurred. Never let the shadow order drive playback.
    // Convert artist IDs only once. The two orderings can share this index.
    let mut artists = HashMap::new();
    let mut artist_ids = Vec::with_capacity(items.len());
    let mut offsets = Vec::with_capacity(items.len() + 1);
    offsets.push(0);
    for item in &items {
        for a in &item.t.artists {
            let next = artists.len();
            artist_ids.push(*artists.entry(a.as_str()).or_insert(next));
        }
        offsets.push(artist_ids.len());
    }
    let mut initial_seen = vec![0usize; artists.len()];
    for (d, group) in recent.iter().enumerate().rev() {
        for a in group {
            if let Some(&j) = artists.get(a.as_str()) {
                initial_seen[j] = 7 - d;
            }
        }
    }
    let mut choose = |adapt: bool, prefix: &[(usize, Option<&'static str>)]| {
        let mut previous = previous.clone();
        let mut positions = initial_seen.clone();
        let (mut seen, mut sampled, mut new_count) = (seen, sampled, new_count);
        let mut keys = HashSet::<&str>::new();
        let mut picked = Vec::with_capacity(limit);
        let mut divergence = None;
        let mut last_group = None;
        let mut used = [0usize; 6];
        let mut last_album = String::new();
        let mut last_arm = None;
        for _ in 0..limit {
            let count = seen.iter().sum::<usize>() as f64;
            let mut ref_best = None;
            let mut best = prefix.get(picked.len()).map(|r| r.0);
            if best.is_none() {
                let mut best_score = f64::NEG_INFINITY;
                let mut ref_score = f64::NEG_INFINITY;
                let prev = sounds.get(&previous);
                for (i, u) in items.iter().enumerate() {
                    if keys.contains(u.t.key.as_str()) {
                        continue;
                    }
                    let last = artist_ids[offsets[i]..offsets[i + 1]]
                        .iter()
                        .map(|&j| positions[j])
                        .max()
                        .unwrap_or(0);
                    let distance = 7 + picked.len() - last;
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
                        let lack =
                            (novelty * (sampled + 1) as f64 - new_count as f64).clamp(-1.5, 1.5);
                        if u.t.known {
                            -0.33 * lack
                        } else {
                            0.33 * lack
                        }
                    } else {
                        0.
                    };
                    let transition = prev
                        .and_then(|a| sounds.get(&u.t.id).map(|b| a.continuity(b)))
                        .unwrap_or(0.);
                    let stale = u.group.is_some() && u.group == last_group;
                    let contrast = mode == "surprise" || streak >= 3 || picked.len() % 6 == 5;
                    let repeat_album = if !u.t.album.is_empty() && last_album == u.t.album {
                        0.42
                    } else {
                        0.
                    };
                    let diversity = if !u.t.known && mode != "same" {
                        0.08 * used[u.arm].min(4) as f64
                            + if last_arm == Some(u.arm) { 0.08 } else { 0. }
                    } else {
                        0.
                    };
                    let s = u.base + balance + 0.52 * debt + 0.26 * target - penalty
                        + if contrast {
                            transition * 0.15
                        } else {
                            transition
                        }
                        - if stale && mode != "same" { 0.14 } else { 0. }
                        - repeat_album
                        - diversity;
                    let s = if adapt {
                        if divergence.is_none() && s > ref_score {
                            ref_score = s;
                            ref_best = Some(i);
                        }
                        s + scene.score(u.fit, picked.len()) - u.rotation
                    } else {
                        s
                    };
                    if s > best_score {
                        best = Some(i);
                        best_score = s;
                    }
                }
            }
            let Some(i) = best else { break };
            let u = &items[i];
            if adapt && divergence.is_none() && ref_best != Some(i) {
                divergence = Some(picked.len());
            }
            let cue = if adapt {
                scene.select(u.fit, picked.len())
            } else {
                None
            };
            picked.push((i, cue));
            previous.clone_from(&u.t.id);
            last_album.clone_from(&u.t.album);
            last_group = u.group;
            used[u.arm] += 1;
            last_arm = Some(u.arm);
            keys.insert(&u.t.key);
            seen[u.bucket] += 1;
            sampled += 1;
            new_count += usize::from(!u.t.known);
            for &j in &artist_ids[offsets[i]..offsets[i + 1]] {
                positions[j] = 7 + picked.len();
            }
        }
        (picked, divergence)
    };
    let (selected, diverged) = choose(personalize, &[]);
    let mut answer = Vec::with_capacity(selected.len());
    for &(i, cue) in &selected {
        let u = &items[i];
        let mut learn: Vec<Value> =
            u.x.iter()
                .map(|v| json!((v * 100.).round() / 100.))
                .collect();
        learn.extend([json!(u.arm), json!(taste.context)]);
        answer.push(
            json!({"cue":cue,"id":u.t.id,"why":u.why,"known":u.t.known,"cached":u.cached,"learn":learn,
           "similar":u.similar.map(|v|(v*1000.).round()/1000.),"source":u.t.src,"category":if u.t.known{if u.arm==5{"return"}else{"library"}}else{["close","artist","neighbor","rare","fresh","return"][u.arm]}}),
        );
    }
    if personalize && !selected.is_empty() {
        let order = if let Some(n) = diverged {
            choose(false, &selected[..n]).0
        } else {
            selected
        };
        let reference: Vec<_> = order.iter().map(|(i, _)| items[*i].t.id.clone()).collect();
        shadow::annotate(&mut answer, &reference);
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
// Reuse one read connection for sequential reranks. rank_inner checks the
// profile revision, feedback sequence and sound table cursors on every call.
fn cached_rank(path: &Path, data: &Value) -> R<Value> {
    type Slot = Option<(PathBuf, Connection, Option<Memo>)>;
    static CACHE: std::sync::Mutex<Slot> = std::sync::Mutex::new(None);
    let mut guard = CACHE.lock().map_err(|_| "Профиль занят")?;
    if !guard.as_ref().is_some_and(|v| v.0 == path) {
        *guard = Some((path.to_owned(), open(path)?, None));
    }
    let (_, db, memo) = guard.as_mut().unwrap();
    rank_inner(db, data, now(), memo)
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
    if op == "rank" {
        return tauri::async_runtime::spawn_blocking(move || cached_rank(&path, &data))
            .await
            .map_err(|_| "Ошибка подбора")?;
    }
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
    fn catalog_writes_keep_profile_feedback_and_erasure_refresh_it() {
        let mut d = db();
        let mut memo = None;
        let req = json!({"rows":[row(1,1),row(2,2)],"session":"s"});
        let t = now();
        rank_inner(&d, &req, t, &mut memo).unwrap();
        handle(
            &mut d,
            "candidates",
            &json!([{"id":"7","source":"radio","route":"artist"}]),
        )
        .unwrap();
        assert_eq!(
            d.query_row("SELECT count(*) FROM flow_catalog", [], |r| r
                .get::<_, usize>(0))
                .unwrap(),
            1
        );
        rank_inner(&d, &req, t + 1, &mut memo).unwrap();
        assert_eq!(memo.as_ref().unwrap().at, t);
        event(&mut d, "early");
        let v = rank_inner(&d, &req, t + 2, &mut memo).unwrap();
        assert_eq!(v.as_array().unwrap().len(), 1);
        assert!(v[0]["shadow"].is_string());
        assert_eq!(memo.as_ref().unwrap().at, t + 2);
        handle(&mut d, "collection_add", &json!([row(3, 3)])).unwrap();
        rank_inner(&d, &req, t + 3, &mut memo).unwrap();
        assert_eq!(memo.as_ref().unwrap().at, t + 3);
        handle(&mut d, "clear", &json!({})).unwrap();
        assert_eq!(
            rank_inner(&d, &req, t + 4, &mut memo)
                .unwrap()
                .as_array()
                .unwrap()
                .len(),
            2
        );
        assert_eq!(memo.unwrap().trained, t + 4);
    }
    #[test]
    fn explicit_return_overrides_early_skip_but_not_explicit_exclusion() {
        let mut d = db();
        let mut t = row(1, 1);
        let song: Track = serde_json::from_value(t.clone()).unwrap();
        let weight = |data| {
            learning::outcome(&d, &song, "early", &data, now())
                .unwrap()
                .1
        };
        assert!(weight(json!({"liked":true})) > weight(json!({"jumped":true})));
        assert!(weight(json!({"jumped":true})) > weight(json!({})));
        event(&mut d, "early");
        t["kind"] = json!("full");
        t["comeback"] = json!(true);
        t["ratio"] = json!(0.95);
        handle(&mut d, "signal", &t).unwrap();
        assert!(!Profile::load(&d, now() + DAY, "s")
            .unwrap()
            .skip
            .contains_key("track1"));
        event(&mut d, "less");
        handle(&mut d, "signal", &t).unwrap();
        assert!(Profile::load(&d, now() + DAY, "s")
            .unwrap()
            .skip
            .contains_key("track1"));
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
        // Two full passive plays do not imply an explicit replay.
        assert_eq!(s["metrics"][0]["repeat"], 0);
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

#[cfg(test)]
mod feedback_tests {
    use super::*;
    fn testdb() -> Connection {
        open(Path::new(":memory:")).unwrap()
    }
    fn item(n: usize) -> Value {
        json!({"id":n.to_string(),"key":format!("s{n}"),"artists":[n.to_string()],"origin":"related","src":"related","wave":true,"session":"one","mode":"auto"})
    }
    fn play(db: &mut Connection, n: usize, k: &str, pct: f64, chosen: bool) -> Value {
        let mut v = item(n);
        v["kind"] = json!(k);
        v["ratio"] = json!(pct);
        v["heard"] = json!(200. * pct);
        v["selected"] = json!(chosen);
        v["manual"] = json!(pct < 0.90);
        handle(db, "signal", &v).unwrap()
    }
    #[test]
    fn search_scored_once_and_only_after_listening() {
        let mut db = testdb();
        for (i, p) in [0.02, 0.06, 0.145, 0.15, 0.175].into_iter().enumerate() {
            let k = if p < 0.025 {
                "early"
            } else if p < 0.15 {
                "skip"
            } else {
                "listen"
            };
            assert!(play(&mut db, i, k, p, true)["weight"].as_f64().unwrap() < 0.);
        }
        let first = play(&mut db, 8, "full", 1., false);
        let passive = play(&mut db, 8, "full", 1., false);
        let repeat = play(&mut db, 8, "full", 1., true);
        assert!(passive["weight"].as_f64() < first["weight"].as_f64());
        assert_eq!(repeat["kind"], "repeat");
        assert_eq!(state(&db).unwrap()["quality"]["samples"], 8);
        assert_eq!(state(&db).unwrap()["sources"][0]["early"], 1);
    }
    #[test]
    fn history_replay_learns_opposite_preferences() {
        let mut learner = learning::Learner::default();
        let mut a = [0.; learning::N];
        a[0] = 1.;
        a[2] = 1.;
        let mut b = a;
        b[2] = -1.;
        for _ in 0..52 {
            learner.train(
                &a,
                [Some(false), Some(true), Some(true), None, None],
                1,
                2,
                1.,
            );
            learner.train(
                &b,
                [Some(true), Some(false), Some(false), None, None],
                2,
                2,
                1.,
            );
        }
        assert!(learner.preference(&a, 1, 2) > learner.preference(&b, 2, 2) + 0.4);
    }
    #[test]
    fn segments_affect_transitions_and_respect_opt_out() {
        let mut db = testdb();
        let mut frame = vec![0.4, 0.3, 0.2, 0.1];
        frame.extend([1., 0., 0., 0., 1., 0., 0., 1., 0., 0., 0., 0., 0.88]);
        let mut section = json!({"id":"1","part":2,"frames":vec![frame.clone();16]});
        handle(&mut db, "section", &section).unwrap();
        section["part"] = json!(0);
        section["id"] = json!("2");
        handle(&mut db, "section", &section).unwrap();
        frame[16] = 0.1;
        section["id"] = json!("3");
        section["frames"] = json!(vec![frame; 16]);
        handle(&mut db, "section", &section).unwrap();
        let a = acoustic::batch(&db, &["1", "2", "3"]).unwrap();
        assert!(a["1"].continuity(&a["2"]) > a["1"].continuity(&a["3"]));
        let req = json!({"current":"1","rows":[item(3),item(2)]});
        assert_eq!(rank(&db, &req, now()).unwrap()[0]["id"], "2");
        handle(&mut db, "config", &json!({"audio":false})).unwrap();
        assert!(handle(&mut db, "section", &section).is_err());
        assert_eq!(rank(&db, &req, now()).unwrap()[0]["id"], "3");
        handle(&mut db, "clear", &json!({})).unwrap();
        assert!(acoustic::batch(&db, &["1", "2"]).unwrap().is_empty())
    }
    #[test]
    fn stream_skips_affect_this_session_without_hiding_artist() {
        let mut db = testdb();
        for i in 1..=4 {
            play(&mut db, i, "skip", 0.08, false);
        }
        let p = Profile::load(&db, now(), "one").unwrap();
        assert!(p.taste.streak >= 3);
        assert!(p.artist["1"].abs() < 1.0);
        assert!(p.blocked.is_empty());
        assert_eq!(Profile::load(&db, now(), "two").unwrap().taste.streak, 0);
        play(&mut db, 5, "full", 1., false);
        assert_eq!(Profile::load(&db, now(), "one").unwrap().taste.streak, 0);
        handle(&mut db, "clear", &json!({})).unwrap();
        assert_eq!(
            db.query_row("SELECT count(*) FROM flow_observation", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            0
        );
    }
    #[test]
    fn existing_db_schema_and_cache_invalidation() {
        let p = std::env::temp_dir().join(format!(
            "nova-rank-{}-{}.db",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        {
            let d = Connection::open(&p).unwrap();
            d.execute_batch("CREATE TABLE signals(seq INTEGER PRIMARY KEY,date INTEGER,id TEXT,song TEXT,artists TEXT,kind TEXT,weight REAL,wave INTEGER,novel INTEGER,session TEXT,experiment TEXT,origin TEXT NOT NULL DEFAULT '');
              INSERT INTO signals VALUES(1,unixepoch(),'1','s1','1','search',6,0,0,'one','auto','');").unwrap();
            let read = open(&p).unwrap();
            let mut write = open(&p).unwrap();
            let mut memo = None;
            let q = json!({"rows":[item(1),item(2)],"session":"one"});
            assert_eq!(
                rank_inner(&read, &q, now(), &mut memo).unwrap()[0]["known"],
                false
            );
            play(&mut write, 1, "skip", 0.05, true);
            assert_eq!(
                rank_inner(&read, &q, now(), &mut memo).unwrap()[0]["id"],
                "2"
            );
            handle(&mut write, "clear", &json!({})).unwrap();
            assert_eq!(
                rank_inner(&read, &q, now(), &mut memo).unwrap()[0]["id"],
                "1"
            );
        }
        std::fs::remove_file(p).unwrap()
    }
}
