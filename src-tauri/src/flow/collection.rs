//! An account-local index of the user's favourites. Only compact metadata;
//! sound descriptors live in the existing bounded sound store.
use super::*;

const LIMIT: usize = 20_000;

pub(super) fn sync(db: &mut Connection, data: &Value) -> R<Value> {
    let ids = data["ids"]
        .as_array()
        .filter(|v| v.len() <= LIMIT)
        .ok_or("Размер коллекции")?;
    if ids.iter().any(|id| !id.as_str().is_some_and(valid_id)) {
        return Err("Неизвестный формат трека".into());
    }
    let ids = data["ids"].to_string();
    let tx = db
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(sql)?;
    if pref(&tx)?["private"] == true {
        return Err("Включено приватное прослушивание".into());
    }
    tx.execute(
        "DELETE FROM flow_library WHERE id NOT IN (SELECT value FROM json_each(?1))",
        [&ids],
    )
    .map_err(sql)?;
    let mut rows = vec![];
    let mut sounds = vec![];
    {
        let mut query=tx.prepare("SELECT i.value,l.song,l.artists,l.album,s.id IS NOT NULL
            FROM json_each(?1) i LEFT JOIN flow_library l ON l.id=i.value LEFT JOIN sounds s ON s.id=i.value").map_err(sql)?;
        let mut iter = query.query([&ids]).map_err(sql)?;
        while let Some(row) = iter.next().map_err(sql)? {
            let id: String = row.get(0).map_err(sql)?;
            let has: bool = row.get(4).map_err(sql)?;
            if let Some(song) = row.get::<_, Option<String>>(1).map_err(sql)? {
                let artists: String = row.get(2).map_err(sql)?;
                let album: String = row.get(3).map_err(sql)?;
                rows.push(json!({"id":id,"artists":artists.split(',').filter(|v|!v.is_empty()).collect::<Vec<_>>(),
                    "album":album,"key":song,"sound":has}));
            }
            if has {
                sounds.push(id);
            }
        }
    }
    tx.commit().map_err(sql)?;
    Ok(json!({"rows":rows,"total":data["ids"].as_array().unwrap().len(),"soundIds":sounds}))
}
pub(super) fn append(db: &mut Connection, data: &Value) -> R<Value> {
    let rows = data
        .as_array()
        .filter(|v| v.len() <= 100)
        .ok_or("Пакет коллекции")?;
    let tx = db
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(sql)?;
    if pref(&tx)?["private"] == true {
        return Err("Включено приватное прослушивание".into());
    }
    {
        let mut insert=tx.prepare("INSERT INTO flow_library(id,song,artists,album) VALUES(?1,?2,?3,?4)
          ON CONFLICT(id) DO UPDATE SET song=excluded.song,artists=excluded.artists,album=excluded.album
          WHERE song!=excluded.song OR artists!=excluded.artists OR album!=excluded.album").map_err(sql)?;
        for row in rows {
            let t: Track = serde_json::from_value(row.clone()).map_err(|_| "Формат коллекции")?;
            if !t.valid() || t.artists.iter().any(|s| s.contains(',')) {
                return Err("Неверная запись коллекции".into());
            }
            insert
                .execute(params![
                    t.id,
                    t.key,
                    t.artists.join(","),
                    if valid_id(&t.album) { &t.album } else { "" }
                ])
                .map_err(sql)?;
        }
    }
    let size: usize = tx
        .query_row("SELECT count(*) FROM flow_library", [], |row| row.get(0))
        .map_err(sql)?;
    if size > LIMIT {
        return Err("Превышен размер индекса".into());
    }
    tx.commit().map_err(sql)?;
    Ok(json!(true))
}

// Add positive references missing from the playback journal. Walk the bounded
// sound cache, with at most two records for one primary artist. The listener's
// last explicit decisions always take precedence.
pub(super) fn enrich(
    db: &Connection,
    p: &mut Profile,
    seeds: &mut Vec<(String, String, f64, bool, bool)>,
    seen: &mut HashSet<String>,
) -> R<()> {
    let mut query = db
        .prepare(
            "SELECT l.id,l.artists,l.song FROM sounds s
        CROSS JOIN flow_library l ON l.id=s.id ORDER BY s.rowid DESC LIMIT 4000",
        )
        .map_err(sql)?;
    let mut iter = query.query([]).map_err(sql)?;
    let mut counts = HashMap::<String, usize>::new();
    let mut added = 0usize;
    while let Some(r) = iter.next().map_err(sql)? {
        let id: String = r.get(0).map_err(sql)?;
        if seen.contains(&id) || p.blocked.contains_key(&format!("t:{id}")) {
            continue;
        }
        let key: String = r.get(2).map_err(sql)?;
        if p.skip.contains_key(&key)
            || p.song.get(&key).is_some_and(|x| *x < 0.)
            || p.blocked.contains_key(&format!("k:{key}"))
        {
            continue;
        }
        let artists: String = r.get(1).map_err(sql)?;
        let Some(main) = artists.split(',').next().filter(|s| !s.is_empty()) else {
            continue;
        };
        if artists
            .split(',')
            .any(|a| p.blocked.contains_key(&format!("a:{a}")))
        {
            continue;
        }
        let n = counts.entry(main.to_owned()).or_default();
        if *n >= 2 {
            continue;
        }
        *n += 1;
        added += 1;
        if p.anchors.len() < 8 && *n == 1 {
            p.anchors.push((id.clone(), 2.));
        }
        seen.insert(id.clone());
        seeds.push((id, artists, 2., false, false));
        if added == 48 {
            break;
        }
    }
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn coverage_includes_unindexed_likes_and_prunes_removed_likes() {
        let mut db = open(Path::new(":memory:")).unwrap();
        let data = json!([{"id":"10","key":"a","artists":["2"],"album":"14"},{"id":"11","key":"b","artists":["3"]}]);
        append(&mut db, &data).unwrap();
        cache(&db, "12", &vec![123; 1184]).unwrap();
        cache(&db, "10", &vec![148; 1184]).unwrap();
        let out = sync(&mut db, &json!({"ids":["10","12"]})).unwrap();
        assert_eq!(out["rows"].as_array().unwrap().len(), 1);
        assert_eq!(out["rows"][0]["album"], "14");
        assert_eq!(out["soundIds"], json!(["10", "12"]));
        assert_eq!(Profile::load(&db, now(), "").unwrap().anchors[0].0, "10");
        assert_eq!(
            sync(&mut db, &json!({"ids":["11"]})).unwrap()["rows"],
            json!([])
        );
        append(&mut db, &data).unwrap();
        handle(&mut db, "config", &json!({"private":true})).unwrap();
        assert!(handle(&mut db, "collection", &json!({"ids":[]})).is_err());
        assert!(handle(&mut db, "collection_add", &data).is_err());
        handle(&mut db, "clear", &json!({})).unwrap();
        assert_eq!(
            db.query_row("SELECT COUNT(*) FROM flow_library", [], |r| r
                .get::<_, usize>(0))
                .unwrap(),
            0
        );
    }
}
