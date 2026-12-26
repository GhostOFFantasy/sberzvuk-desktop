//! Musical context. Stored sound vectors from 5.1.0 remain readable as-is.
use super::*;
pub(super) fn save_section(db: &Connection, data: &Value) -> R<Value> {
    let id = data["id"]
        .as_str()
        .filter(|s| valid_id(s))
        .ok_or("Нет трека")?;
    let part = data["part"].as_u64().filter(|v| *v <= 2).ok_or("Участок")?;
    let rows = data["frames"]
        .as_array()
        .filter(|r| r.len() == 16)
        .ok_or("Длина")?;
    let mut mean = [0.; 17];
    let (mut low, mut high) = (1.0_f64, 0.0_f64);
    for row in rows {
        for (i, v) in mean.iter_mut().enumerate() {
            let p = row[i]
                .as_f64()
                .filter(|x| (0.0..=32.).contains(x))
                .ok_or("Спектр")?;
            *v += p / 16.;
            if i == 16 {
                low = low.min(p);
                high = high.max(p)
            }
        }
    }
    let chroma = &mean[4..16];
    let norm = chroma.iter().map(|x| x * x).sum::<f64>().sqrt().max(1e-6);
    // Compare major/minor pitch-class templates. Ignore ambiguous estimates.
    let mut best = (0., 0usize);
    let mut second = 0.;
    for tonic in 0..24 {
        let triad = [0, if tonic < 12 { 4 } else { 3 }, 7];
        let value =
            triad.iter().map(|i| chroma[(tonic + i) % 12]).sum::<f64>() / (norm * 3_f64.sqrt());
        if value > best.0 {
            second = best.0;
            best = (value, tonic)
        } else if value > second {
            second = value
        }
    }
    let key = if best.0 > 0.67 && best.0 - second > 0.065 {
        best.1 + 1
    } else {
        0
    };
    let mut bytes = Vec::new();
    for x in [mean[16], mean[0], mean[3], high - low] {
        bytes.push((x.clamp(0., 1.) * 255.).round() as u8)
    }
    bytes.push(key as u8);
    db.execute(
        "REPLACE INTO flow_sections(id,part,data) VALUES(?1,?2,?3)",
        params![id, part, bytes],
    )
    .map_err(sql)?;
    db.execute("DELETE FROM flow_sections WHERE rowid IN (SELECT rowid FROM flow_sections ORDER BY rowid DESC LIMIT -1 OFFSET 12000)",[]).map_err(sql)?;
    Ok(json!(true))
}
#[derive(Default, Clone)]
pub(super) struct Audio {
    pub raw: Vec<u8>,
    pub sections: [Option<[u8; 5]>; 3],
}
impl Audio {
    fn average(&self, i: usize) -> Option<f64> {
        let mut sum = 0.;
        let mut n = 0.;
        for p in self.sections.iter().flatten() {
            sum += p[i] as f64;
            n += 1.
        }
        (n > 0.).then(|| sum / (255. * n))
    }
    fn edge(&self, i: usize, last: bool) -> Option<f64> {
        self.sections[if last { 2 } else { 0 }]
            .map(|s| s[i] as f64 / 255.)
            .or_else(|| self.average(i))
    }
    pub fn mood(&self) -> f64 {
        let drive = self.raw.get(1183).map(|v| *v as f64 / 255.);
        match (drive, self.average(0)) {
            (Some(d), Some(e)) => d * 0.6 + 0.4 * e,
            (Some(d), _) => d,
            (_, Some(e)) => e,
            _ => 0.5,
        }
    }
    pub fn similarity(&self, other: &Self) -> Option<f64> {
        let neural =
            (!self.raw.is_empty() && !other.raw.is_empty()).then(|| sound(&self.raw, &other.raw));
        if let (Some(a), Some(b)) = (self.average(0), other.average(0)) {
            let delta = (a - b).abs() * 0.4
                + (1..4)
                    .map(|i| {
                        (self.average(i).unwrap_or(0.) - other.average(i).unwrap_or(0.)).abs() * 0.2
                    })
                    .sum::<f64>();
            let parts = (0.87 - delta).clamp(0.35, 0.88);
            Some(neural.map_or(parts, |v| v * 0.75 + parts * 0.25))
        } else {
            neural
        }
    }
    pub fn continuity(&self, rhs: &Self) -> f64 {
        let mut c = 0.;
        if self.raw.len() == 1184 && rhs.raw.len() == 1184 {
            let (a, b) = (&self.raw, &rhs.raw);
            if a[1177].min(b[1177]) > 58 {
                let d = ((a[1176] as f64 + 1.) / (b[1176] as f64 + 1.)).log2();
                c += 0.12 - 0.60 * (d - d.round()).abs()
            }
            c += 0.12 - 0.40 * (self.mood() - rhs.mood()).abs();
            c += 0.08 - 0.23 * (a[1182].abs_diff(b[1182]) as f64 / 255.);
            c += 0.22 * (cosine(&a[1024..1176], &b[1024..1176]) - 0.6);
        }
        if let (Some(a), Some(b)) = (self.edge(0, true), rhs.edge(0, false)) {
            c += 0.09 - 0.45 * (a - b).abs();
        }
        if let (Some(a), Some(b)) = (self.sections[2], rhs.sections[0]) {
            if a[4] > 0 && b[4] > 0 {
                let d = a[4].abs_diff(b[4]) % 12;
                c += if matches!(d, 0 | 5 | 7) || a[4].abs_diff(b[4]) == 9 {
                    0.07
                } else {
                    -0.025
                };
            }
        }
        c.clamp(-0.45, 0.36)
    }
}
pub(super) fn batch(db: &Connection, ids: &[&str]) -> R<HashMap<String, Audio>> {
    if ids.is_empty() {
        return Ok(HashMap::new());
    }
    let mut result = HashMap::<String, Audio>::new();
    let input = json!(ids).to_string();
    let mut query=db.prepare_cached("SELECT id,embedding,-1 FROM sounds WHERE id IN (SELECT value FROM json_each(?1))
      UNION ALL SELECT id,data,part FROM flow_sections WHERE id IN (SELECT value FROM json_each(?1))").map_err(sql)?;
    let mut rows = query.query([input]).map_err(sql)?;
    while let Some(row) = rows.next().map_err(sql)? {
        let id: String = row.get(0).map_err(sql)?;
        let bytes: Vec<u8> = row.get(1).map_err(sql)?;
        let part: i64 = row.get(2).map_err(sql)?;
        let a = result.entry(id).or_default();
        if part < 0 && bytes.len() == 1184 {
            a.raw = bytes
        } else if (0..3).contains(&part) {
            a.sections[part as usize] = bytes.try_into().ok()
        }
    }
    Ok(result)
}
// Incremental bounded spherical clustering. Representatives are weighted means of
// the stored feature vectors, with artists as a fallback for uncached candidates.
pub(super) struct Group {
    pub center: Audio,
    pub mass: f64,
    pub recent: f64,
    pub artists: HashSet<String>,
    pub strain: f64,
}
impl Group {
    fn merge(&mut self, a: &Audio, weight: f64) {
        if self.center.raw.is_empty() {
            self.center = a.clone()
        } else if !a.raw.is_empty() {
            for (x, y) in self.center.raw.iter_mut().zip(&a.raw) {
                *x = ((*x as f64 * self.mass + *y as f64 * weight) / (self.mass + weight)).round()
                    as u8;
            }
        }
    }
}
pub(super) fn cluster(
    db: &Connection,
    p: &mut Profile,
    refs: Vec<(String, String, f64, bool, bool)>,
) -> R<()> {
    // Skips already have a signed weight in the recent references.
    let ids = refs
        .iter()
        .filter(|r| r.2 > 0.)
        .map(|r| r.0.as_str())
        .collect::<Vec<_>>();
    let sounds = batch(db, &ids)?;
    for (id, artists, weight, live, automatic) in refs {
        let group = &mut p.taste.groups;
        let a = sounds.get(&id);
        if weight < 0. {
            continue;
        }
        let artists: HashSet<String> = artists
            .split(',')
            .filter(|v| !v.is_empty())
            .map(String::from)
            .collect();
        if a.is_none() && artists.is_empty() {
            continue;
        }
        let (ix, similarity) = group
            .iter()
            .enumerate()
            .map(|(i, g)| {
                let same = if !g.artists.is_disjoint(&artists) {
                    0.78
                } else {
                    0.
                };
                (
                    i,
                    a.and_then(|v| g.center.similarity(v))
                        .unwrap_or(0.)
                        .max(same),
                )
            })
            .max_by(|a, b| a.1.total_cmp(&b.1))
            .unwrap_or((0, 0.));
        if similarity < 0.72 && group.len() < 8 {
            group.push(Group {
                center: a.cloned().unwrap_or_default(),
                mass: weight,
                recent: if live { weight } else { 0. },
                artists,
                strain: if automatic { 1. } else { 0. },
            })
        } else if similarity > 0.53 {
            let g = &mut group[ix];
            if let Some(v) = a {
                g.merge(v, weight)
            }
            g.mass += weight;
            if live {
                g.recent += weight
            }
            if automatic {
                g.strain += 1.
            }
            g.artists.extend(artists)
        }
    }
    Ok(())
}
