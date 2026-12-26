//! Passive comparison on the same slate. Call annotate AFTER ranking, record
//! only on a play outcome, and summary from state. Nothing here changes the
//! order, writes on preview, trains a model, or labels an unplayed track.
//! This is an observational diagnostic on exposed songs, not a causal A/B test.
use super::*;
use std::collections::VecDeque;
use std::sync::atomic::{AtomicU32, Ordering};

// The normal page holds ten tracks. Bound even oversized preview/prefetch pages.
const PEERS: usize = 9;
const MAX_PAGE: usize = 60;
const HORIZON: i64 = 30 * 60;
const MAX_WIRE: usize = 300;

/// Stamp a heard track with the relative order of its nearest shared neighbours.
/// Wire format: version|batch|page size|intersection|id|bits+otherId|...
/// The low two bits mean "this track ahead of other" in live and reference
/// order respectively. Keep the two original opinions together across reranks.
pub(super) fn annotate(answer: &mut [Value], reference: &[String]) {
    let n = answer.len();
    if n == 0 || n > MAX_PAGE || reference.is_empty() {
        return;
    }
    let ids: Vec<_> = answer
        .iter()
        .filter_map(|row| row["id"].as_str())
        .filter(|id| valid_id(id))
        .collect();
    if ids.len() != n || ids.iter().collect::<HashSet<_>>().len() != n {
        return;
    }
    let order: HashMap<_, _> = reference
        .iter()
        .take(n)
        .enumerate()
        .map(|(i, id)| (id.as_str(), i))
        .collect();
    if order.len() != n.min(reference.len()) {
        return;
    }
    let shared: Vec<_> = ids
        .iter()
        .enumerate()
        .filter_map(|(i, id)| Some((i, *order.get(id)?)))
        .collect();
    // The session UUID acts as a namespace across app restarts.
    static SERIAL: AtomicU32 = AtomicU32::new(1);
    let stamp = SERIAL.fetch_add(1, Ordering::Relaxed);
    let mut snapshots = Vec::with_capacity(n);
    for (i, id) in ids.iter().enumerate() {
        let mut wire = format!("1|{stamp}|{n}|{}|{id}", shared.len());
        if let Some(&j) = order.get(id) {
            wire.reserve(12 * PEERS.min(shared.len() - 1));
            // Include earlier slots too. Playback might be shuffled.
            let mut left = shared.partition_point(|&(p, _)| p < i);
            let mut right = left + 1;
            for _ in 0..PEERS {
                let slot = if left > 0
                    && (right == shared.len() || i - shared[left - 1].0 <= shared[right].0 - i)
                {
                    left -= 1;
                    left
                } else if right < shared.len() {
                    right += 1;
                    right - 1
                } else {
                    break;
                };
                let (p, q) = shared[slot];
                let bits = u8::from(i < p) | (u8::from(j < q) << 1);
                wire.push('|');
                wire.push(char::from(b'0' + bits));
                wire.push_str(ids[p]);
            }
        }
        snapshots.push(wire);
    }
    for (row, stamp) in answer.iter_mut().zip(snapshots) {
        row["shadow"] = Value::String(stamp);
    }
}

type Id = [u8; 24];
fn exact_id(id: &str) -> Option<Id> {
    let mut key = [0; 24];
    if !valid_id(id) {
        return None;
    }
    key.get_mut(..id.len())?.copy_from_slice(id.as_bytes());
    Some(key)
}

struct Stamp {
    batch: u32,
    n: usize,
    shared: usize,
    peers: Vec<(Id, u8)>,
}

fn parse(wire: &str, id: &str) -> Option<Stamp> {
    if wire.len() > MAX_WIRE {
        return None;
    }
    let mut fields = wire.split('|');
    if fields.next()? != "1" {
        return None;
    }
    let batch = fields.next()?.parse().ok()?;
    let n = fields.next()?.parse().ok()?;
    let shared = fields.next()?.parse().ok()?;
    if !(1..=MAX_PAGE).contains(&n) || shared > n || fields.next()? != id || !valid_id(id) {
        return None;
    }
    let mut peers = Vec::with_capacity(PEERS);
    for pair in fields {
        let (bits, row) = pair.split_at_checked(1)?;
        if !matches!(bits, "0" | "1" | "2" | "3")
            || id == row
            || peers.len() >= PEERS
            || peers.len() + 1 >= shared
        {
            return None;
        }
        let num = exact_id(row)?;
        if peers.iter().any(|&(k, _)| k == num) {
            return None;
        }
        peers.push((num, bits.as_bytes()[0] - b'0'));
    }
    Some(Stamp {
        batch,
        n,
        shared,
        peers,
    })
}

/// The caller already checks the account and private mode before storing.
pub(super) fn record(obs: &mut Value, data: &Value) {
    if data["wave"] != true
        || data["selected"] == true
        || data["search"] == true
        || data["explicitRepeat"] == true
        || data["comeback"] == true
        || data["private"] == true
        || !data["session"]
            .as_str()
            .is_some_and(|s| !s.is_empty() && s.len() < 64)
    {
        return;
    }
    if let (Some(wire), Some(id)) = (data["shadow"].as_str(), data["id"].as_str()) {
        if parse(wire, id).is_some() {
            obs["shadow"] = Value::String(wire.to_owned());
        }
    }
}

#[derive(Deserialize)]
struct Observation<'a> {
    shadow: &'a str,
    saved: bool,
}
struct Played {
    time: i64,
    song: u32,
    good: Option<bool>,
    comparison: Stamp,
}

#[derive(Default)]
struct Seen {
    songs: HashMap<String, u32>,
    pages: HashSet<u32>,
    plays: HashSet<(u32, u32)>,
    pairs: HashSet<(u32, u32)>,
}

#[derive(Default)]
struct Counts {
    plays: usize,
    saved: usize,
    early: usize,
    pages: usize,
    opportunities: usize,
    overlap: usize,
    wins: usize,
    losses: usize,
    ties: usize,
    both_right: usize,
    equal: usize,
}
impl Counts {
    fn compare(&mut self, bits: u8, prefer_first: bool) {
        let right = if prefer_first { bits } else { bits ^ 3 };
        match right {
            1 => self.wins += 1,
            2 => self.losses += 1,
            _ => {
                self.ties += 1;
                self.both_right += usize::from(right == 3)
            }
        }
    }

    fn result(self) -> Value {
        let pairs = self.wins + self.losses + self.ties;
        let pct = |x: usize, n: usize| (n > 0).then(|| (1000. * x as f64 / n as f64).round() / 10.);
        json!({
            "plays":self.plays,"saved":self.saved,"early":self.early,"batches":self.pages,
            "overlap":pct(self.overlap,self.opportunities),"pairs":pairs,
            "wins":self.wins,"losses":self.losses,"ties":self.ties,"equal":self.equal,
            "currentPct":pct(self.wins+self.both_right,pairs),
            "referencePct":pct(self.losses+self.both_right,pairs)
        })
    }
}

/// Compare only co-exposed tracks and keep the first reaction to each pair.
/// Ratings are pooled per pair, not per playback. Equal reactions bring no
/// evidence. Equal *predictions* credit both models or neither, as appropriate.
pub(super) fn summary(db: &Connection) -> R<Value> {
    // Both tables are bounded at 20k rows. Scanning plays in rowid order
    // avoids a temporary sort of every JSON observation via the date index.
    let mut st = db
        .prepare_cached(
            "SELECT s.date,s.session,s.experiment,s.song,s.id,s.kind,o.info
         FROM flow_observation o JOIN signals s NOT INDEXED USING(seq)
         WHERE s.wave=1 AND s.date>unixepoch()-2592000 AND s.session!=''
           AND s.kind IN ('early','skip','full','listen') AND instr(o.info,'\"shadow\"')>0
         ORDER BY o.seq ASC",
        )
        .map_err(sql)?;
    let mut rows = st.query([]).map_err(sql)?;
    let mut counts = Counts::default();
    let mut prev = VecDeque::<Played>::with_capacity(PEERS);
    let mut sessions = HashMap::<String, u32>::new();
    let mut seen = HashMap::<(u32, usize), Seen>::new();
    let mut active = None;
    let intern = |pool: &mut HashMap<String, u32>, key: &str| {
        if let Some(ix) = pool.get(key) {
            return *ix;
        }
        let ix = pool.len() as u32;
        pool.insert(key.to_owned(), ix);
        ix
    };
    while let Some(row) = rows.next().map_err(sql)? {
        let field = |i: usize| row.get_ref(i).ok()?.as_str().ok();
        let Some(info) = field(6).and_then(|v| serde_json::from_str::<Observation>(v).ok()) else {
            continue;
        };
        let id = field(4).unwrap_or_default();
        let Some(comparison) = parse(info.shadow, id) else {
            continue;
        };
        let Some(num) = exact_id(id) else {
            continue;
        };
        let session = intern(&mut sessions, field(1).unwrap_or_default());
        let Some(mode) = field(2).and_then(|m| {
            ["auto", "discover", "past", "same", "favorites", "surprise"]
                .iter()
                .position(|v| *v == m)
        }) else {
            continue;
        };
        let scope = (session, mode);
        let history = seen.entry(scope).or_default();
        let song = intern(&mut history.songs, field(3).unwrap_or(id));
        if !history.plays.insert((comparison.batch, song)) {
            continue;
        }
        let time: i64 = row.get(0).map_err(sql)?;
        if active != Some(scope) {
            prev.clear();
            active = Some(scope)
        }
        if history.pages.insert(comparison.batch) {
            counts.pages += 1;
            counts.opportunities += comparison.n;
            counts.overlap += comparison.shared;
        }
        let kind = field(5).unwrap_or_default();
        counts.plays += 1;
        counts.saved += usize::from(info.saved);
        counts.early += usize::from(kind == "early");
        let good = if info.saved || kind == "full" {
            Some(true)
        } else if kind == "early" || kind == "skip" {
            Some(false)
        } else {
            None
        };
        if let Some(liked) = good {
            for earlier in &prev {
                if earlier.song == song
                    || !(0..=HORIZON).contains(&time.saturating_sub(earlier.time))
                {
                    continue;
                }
                let Some(before) = earlier.good else { continue };
                let Some(&(_, bits)) = earlier.comparison.peers.iter().find(|r| r.0 == num) else {
                    continue;
                };
                if !history
                    .pairs
                    .insert((earlier.song.min(song), earlier.song.max(song)))
                {
                    continue;
                }
                if before == liked {
                    counts.equal += 1
                } else {
                    counts.compare(bits, before)
                }
            }
        }
        if prev.len() >= PEERS {
            prev.pop_front();
        }
        prev.push_back(Played {
            time,
            song,
            good,
            comparison,
        });
    }
    Ok(counts.result())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn page(ids: &[u32], old: &[u32]) -> Vec<Value> {
        let mut rows: Vec<_> = ids.iter().map(|i| json!({"id":i.to_string()})).collect();
        let check = rows.clone();
        annotate(
            &mut rows,
            &old.iter().map(u32::to_string).collect::<Vec<_>>(),
        );
        let mut live = rows.clone();
        for r in &mut live {
            r.as_object_mut().unwrap().remove("shadow");
        }
        assert_eq!(live, check);
        rows
    }

    fn play(db: &Connection, row: &Value, kind: &str, saved: bool, user_session: &str) {
        let id = row["id"].as_str().unwrap();
        let data = json!({"id":id,"session":user_session,"wave":true,"shadow":row["shadow"]});
        let mut obs = json!({"saved":saved});
        record(&mut obs, &data);
        db.execute(
            "INSERT INTO signals(date,id,song,kind,session,wave,experiment)
            VALUES(unixepoch(),?1,?1,?2,?3,1,'auto')",
            params![id, kind, user_session],
        )
        .unwrap();
        db.execute(
            "INSERT INTO flow_observation(seq,info) VALUES(?1,?2)",
            params![db.last_insert_rowid(), obs.to_string()],
        )
        .unwrap();
    }

    #[test]
    fn unchanged_queue_and_shuffled_playback_score_the_same() {
        let rows = page(&[1, 2, 3, 4], &[2, 1, 3, 4]);
        for order in [[0, 1, 2, 3], [2, 3, 1, 0]] {
            let db = open(std::path::Path::new(":memory:")).unwrap();
            for i in order {
                play(
                    &db,
                    &rows[i],
                    ["listen", "early", "full", "skip"][i],
                    i == 0,
                    "a",
                );
            }
            let m = summary(&db).unwrap();
            assert_eq!(
                m,
                json!({"plays":4,"batches":1,"pairs":4,"equal":2,"early":1,"saved":1,
                "overlap":100.,"currentPct":75.,"referencePct":50.,"wins":1,"losses":0,"ties":3})
            );
            assert_eq!(summary(&db).unwrap(), m);
        }
    }

    #[test]
    fn partial_intersection_uses_pre_feedback_snapshot_once() {
        let db = open(std::path::Path::new(":memory:")).unwrap();
        let first = page(&[1, 2, 3, 4], &[2, 1, 8, 7]);
        let next = page(&[2, 3, 4, 5], &[2, 3, 4, 5]);
        play(&db, &first[0], "early", false, "a");
        play(&db, &first[0], "early", false, "a");
        play(&db, &next[0], "full", false, "a");
        let result = summary(&db).unwrap();
        assert_eq!(result["plays"], 2);
        assert_eq!(result["overlap"], 75.);
        assert_eq!(result["losses"], 1);
        assert_eq!(result["pairs"], 1);
        let again = page(&[1, 2], &[2, 1]);
        play(&db, &again[0], "full", false, "a");
        play(&db, &again[1], "early", false, "a");
        assert_eq!(summary(&db).unwrap()["pairs"], 1);
        play(&db, &again[0], "full", false, "b");
        play(&db, &again[1], "early", false, "b");
        assert_eq!(summary(&db).unwrap()["pairs"], 2);
    }

    #[test]
    fn no_vote_on_unheard_unresolved_disjoint_or_expired_tracks() {
        let db = open(std::path::Path::new(":memory:")).unwrap();
        let rows = page(&[1, 2, 3, 4, 5], &[5, 4, 3, 8, 1]);
        play(&db, &rows[0], "early", false, "a");
        play(&db, &rows[1], "full", false, "a"); // absent in reference
        play(&db, &rows[2], "listen", false, "a"); // interrupted
        play(&db, &rows[3], "full", false, "b"); // unrelated session
        db.execute("UPDATE signals SET date=date-?1", [HORIZON + 1])
            .unwrap();
        play(&db, &rows[4], "skip", false, "b");
        let m = summary(&db).unwrap();
        assert_eq!(m["pairs"], 0);
        assert!(m["currentPct"].is_null() && m["referencePct"].is_null());
        db.execute("UPDATE signals SET date=date-?1", [31 * DAY])
            .unwrap();
        assert_eq!(summary(&db).unwrap()["plays"], 0);
    }

    #[test]
    fn single_remaining_item_can_finish_an_earlier_pair_but_modes_do_not_mix() {
        let db = open(std::path::Path::new(":memory:")).unwrap();
        let first = page(&[1, 2], &[2, 1]);
        let last = page(&[2], &[2]);
        play(&db, &first[0], "full", false, "a");
        play(&db, &last[0], "skip", false, "a");
        assert_eq!(summary(&db).unwrap()["wins"], 1);
        db.execute("UPDATE signals SET experiment='past' WHERE id='2'", [])
            .unwrap();
        assert_eq!(summary(&db).unwrap()["pairs"], 0);
    }

    #[test]
    fn bounded_and_validated_metadata_only_on_automatic_plays() {
        let ids: Vec<_> = (1..=60).map(|id| format!("{id:024}")).collect();
        let mut rows: Vec<_> = ids.iter().map(|id| json!({"id":id})).collect();
        annotate(&mut rows, &ids);
        for r in &rows {
            let wire = r["shadow"].as_str().unwrap();
            assert!(wire.len() <= MAX_WIRE);
            assert_eq!(
                parse(wire, r["id"].as_str().unwrap()).unwrap().peers.len(),
                PEERS
            );
        }
        let mut d = rows[0].clone();
        d["wave"] = json!(true);
        d["session"] = json!("a");
        for key in [
            "private",
            "selected",
            "search",
            "explicitRepeat",
            "comeback",
        ] {
            d[key] = json!(true);
            let mut obs = json!({});
            record(&mut obs, &d);
            assert!(obs["shadow"].is_null());
            d[key] = json!(false);
        }
        for s in [
            "1|1|1|2|1",
            "1|1|2|2|1|ж2",
            "1|1|2|2|1|12|23",
            "1|1|2|2|1|31",
        ] {
            assert!(parse(s, "1").is_none());
        }
    }
}
