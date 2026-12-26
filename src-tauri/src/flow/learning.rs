//! Per-owner, chronological learning. The actual decision features are recorded
//! when a recommendation is heard. Never train on an unplayed queue position.
use super::*;

pub(super) const N: usize = 12;
pub(super) type Features = [f64; N];
#[derive(Clone, Default)]
pub(super) struct Learner {
    weights: [[f64; N]; 5],
    arms: [[[f64; 2]; 6]; 4],
    examples: usize,
    outcomes: [[usize; 2]; 5],
}
impl Learner {
    fn predict(&self, x: &Features, n: usize) -> f64 {
        let z = self.weights[n]
            .iter()
            .zip(x)
            .map(|(w, f)| w * f)
            .sum::<f64>();
        1. / (1. + (-z.clamp(-12., 12.)).exp())
    }
    pub(super) fn train(
        &mut self,
        x: &Features,
        labels: [Option<bool>; 5],
        arm: usize,
        ctx: usize,
        decay: f64,
    ) {
        let mut reward = 0.;
        let mut mass = 0.;
        for (i, y) in labels.into_iter().enumerate() {
            let Some(y) = y else { continue };
            let v = if y { 1. } else { 0. };
            let err = v - self.predict(x, i);
            let rate = 0.11 * decay / (1. + self.examples as f64 / 180.).sqrt();
            for (p, f) in self.weights[i].iter_mut().zip(x) {
                *p = (*p * (1. - rate * 0.02) + rate * err * f).clamp(-2., 2.);
            }
            self.outcomes[i][usize::from(y)] += 1;
            let unit = [0.35, 0.28, 0.17, 0.12, 0.08][i];
            reward += unit * if i == 0 { 1. - v } else { v };
            mass += unit;
        }
        let a = &mut self.arms[ctx][arm];
        a[0] += decay * reward / mass.max(0.01);
        a[1] += decay;
        self.examples += 1;
    }
    pub(super) fn preference(&self, x: &Features, arm: usize, ctx: usize) -> f64 {
        let count = self.examples as f64;
        if count == 0. {
            return 0.;
        }
        let mut reward = 0.;
        for (n, w) in [-0.38, 0.30, 0.18, 0.09, 0.05].iter().enumerate() {
            // A recent listen has no negative label for a possible future return yet.
            let [no, yes] = self.outcomes[n];
            let support = no.min(yes).min(6) as f64 / 6.;
            if support > 0. {
                let prior = 1. / (1. + (-self.weights[n][0]).exp());
                reward += w * support * (self.predict(x, n) - prior);
            }
        }
        // Contextual UCB, with a prior and bounded exploration. No forced random track.
        let [sum, k] = self.arms[ctx][arm];
        let total: f64 = self.arms[ctx].iter().map(|a| a[1]).sum();
        let bandit = (sum + 4.) / (k + 8.) - 0.5 + 0.12 * ((1. + total).ln() / (k + 8.)).sqrt();
        (reward * 1.35 + bandit * 0.42).clamp(-0.45, 0.45) * (count / 32.).min(1.)
    }
}

pub(super) fn outcome(
    db: &Connection,
    song: &Track,
    kind: &str,
    data: &Value,
    ts: i64,
) -> R<(&'static str, f64)> {
    let ratio = data["ratio"]
        .as_f64()
        .unwrap_or(if kind == "full" { 1. } else { 0. })
        .clamp(0., 1.);
    let wave = data["wave"] == true;
    let comeback = data["comeback"] == true;
    let choice = data["selected"] == true || data["search"] == true || comeback;
    let back = data["returns"].as_u64().unwrap_or(0).min(3) as f64;
    let again=kind=="full" && db.query_row("SELECT EXISTS(SELECT 1 FROM signals WHERE song=?1 AND kind IN ('full','repeat') AND date>?2)",params![song.key,ts-30*DAY],|r|r.get::<_,bool>(0)).map_err(sql)?;
    let explicit = again && (choice || data["explicitRepeat"] == true);
    let touches = if choice { 1.8 * ratio } else { 0. } + back * 0.55;
    let score = match kind {
        "early" => -4.5,
        "skip" => -2.6 * (1. - ratio).max(0.15),
        "listen" => {
            let manual = if data["manual"] == true {
                (ratio - 0.46) * 3.2
            } else {
                (ratio - 0.42).max(0.) * 2.6
            };
            manual + touches * ratio
        }
        "full" if explicit => 7.5 + back * 0.4,
        "full" if again && wave => 1.15 + touches,
        "full" => {
            if wave {
                2.8 + touches
            } else {
                3.1 + touches
            }
        }
        _ => return Err("Нет прослушивания".into()),
    };
    // A skip of a favourite is strong evidence about this moment, weak
    // evidence about the artist. A deliberate return must be listened to.
    let score = if score < 0. {
        score
            * if data["liked"] == true || data["saved"] == true {
                0.28
            } else if back > 0. || data["jumped"] == true || comeback {
                0.45
            } else {
                1.
            }
    } else if comeback && ratio >= 0.4 && !explicit {
        score + ratio * 1.6
    } else {
        score
    };
    Ok((
        if explicit {
            "repeat"
        } else if kind == "full" {
            "full"
        } else if kind == "early" {
            "early"
        } else if kind == "skip" {
            "skip"
        } else {
            "listen"
        },
        score,
    ))
}
pub(super) fn store_observation(db: &Connection, seq: i64, data: &Value) -> R<()> {
    let mut obs = json!({"album":data["album"].as_str().filter(|x|valid_id(x)),
        "chosen":data["selected"]==true||data["explicitRepeat"]==true||data["comeback"]==true,
        "liked":data["liked"]==true,"jumped":data["jumped"]==true,"comeback":data["comeback"]==true,
        "returns":data["returns"].as_u64().unwrap_or(0).min(3),
        "cue":data["cue"].as_str().filter(|v| matches!(*v,"mood"|"period"|"arc"|"explore")),
        "heard":data["heard"].as_f64().map(|x|x.clamp(0.,86400.)),
        "ratio":data["ratio"].as_f64().map(|x|x.clamp(0.,1.)),
        "search":data["search"]==true,"manual":data["manual"]==true,"saved":data["saved"]==true});
    if data["wave"] == true {
        if let Some(x) = data["learn"].as_array().filter(|x| {
            x.len() == N + 2 && x.iter().all(|v| v.as_f64().is_some_and(|n| n.abs() <= 6.))
        }) {
            obs["x"] = json!(x);
        }
    }
    super::shadow::record(&mut obs, data);
    db.execute(
        "INSERT OR REPLACE INTO flow_observation(seq,info) VALUES(?1,?2)",
        params![seq, obs.to_string()],
    )
    .map_err(sql)?;
    Ok(())
}

#[derive(Default)]
pub(super) struct Taste {
    pub short: HashMap<String, f64>,
    pub immediate: HashMap<String, f64>,
    pub strain: HashMap<String, f64>,
    pub albums: HashMap<String, f64>,
    pub repeats: HashMap<String, f64>,
    pub streak: usize,
    pub learner: Learner,
    labels: Vec<[Option<bool>; 5]>,
    pub artist_hits: HashMap<String, f64>,
    pub groups: Vec<super::acoustic::Group>,
    pub context: usize,
    pub local_rate: f64,
}
struct Outcome {
    x: Features,
    labels: [Option<bool>; 5],
    arm: usize,
    ctx: usize,
    decay: f64,
}
pub(super) struct History {
    pub taste: Taste,
    decided: bool,
    returned: HashMap<String, i64>,
    saved: HashMap<String, i64>,
    artist_choices: HashMap<String, i64>,
    examples: Vec<Outcome>,
    plays: usize,
    skips: usize,
    likes: usize,
}
impl Default for History {
    fn default() -> Self {
        Self {
            taste: Taste::default(),
            decided: false,
            returned: HashMap::new(),
            saved: HashMap::new(),
            artist_choices: HashMap::new(),
            examples: Vec::new(),
            plays: 0,
            skips: 0,
            likes: 0,
        }
    }
}
impl History {
    pub fn record(
        &mut self,
        song: &str,
        artists: &str,
        kind: &str,
        age: i64,
        weight: f64,
        wave: bool,
        session: bool,
        live: usize,
        info: &Value,
    ) {
        let play = matches!(kind, "full" | "repeat" | "early" | "skip" | "listen");
        let skip = matches!(kind, "early" | "skip");
        let good = matches!(kind, "more" | "like" | "playlist");
        let chosen = info["chosen"] == true;
        let pressure = (-(age as f64) / (DAY as f64 * 1.6)).exp();
        let selected = chosen || good;
        let artist_weight = if skip && wave { weight * 0.4 } else { weight };
        let a = artists.split(',').filter(|v| !v.is_empty());
        if play && wave && age < 30 * DAY {
            self.plays += 1;
            self.skips += usize::from(skip)
        }
        if kind == "like" && age < 30 * DAY {
            self.likes += 1
        }
        if play && session && !self.decided {
            if wave && skip && age < 600 {
                self.taste.streak += 1
            } else {
                self.decided = true
            }
        }
        if play && wave && !chosen {
            *self.taste.repeats.entry(song.into()).or_default() += pressure;
            if let Some(album) = info["album"].as_str() {
                *self.taste.albums.entry(album.into()).or_default() += pressure;
            }
        }
        for artist in a.clone() {
            if play && wave && !chosen {
                *self.taste.strain.entry(artist.into()).or_default() += pressure;
            }
            if weight > 0. {
                *self.taste.artist_hits.entry(artist.into()).or_default() += 1.;
            }
            if age < 21 * DAY {
                *self.taste.short.entry(artist.into()).or_default() +=
                    artist_weight * (-(age as f64) / (DAY as f64 * 5.)).exp();
            }
            if session && live < 4 && age < 1200 {
                *self.taste.immediate.entry(artist.into()).or_default() +=
                    artist_weight / (1. + live as f64);
            }
        }
        if play && wave {
            if let Some(f) = info["x"].as_array().filter(|x| x.len() == N + 2) {
                let x = std::array::from_fn(|i| f[i].as_f64().unwrap_or(0.).clamp(-1., 1.));
                let future = |v: Option<&i64>| v.is_some_and(|t| age - *t <= 7 * DAY);
                let label = |yes| {
                    if yes || age >= 7 * DAY {
                        Some(yes)
                    } else {
                        None
                    }
                };
                self.examples.push(Outcome {
                    x,
                    labels: [
                        Some(skip),
                        Some(matches!(kind, "full" | "repeat")),
                        label(info["saved"] == true || future(self.saved.get(song))),
                        label(future(self.returned.get(song))),
                        label(a.clone().any(|k| future(self.artist_choices.get(k)))),
                    ],
                    arm: f[N].as_u64().unwrap_or(0).min(5) as usize,
                    ctx: f[N + 1].as_u64().unwrap_or(0).min(3) as usize,
                    decay: (-(age as f64) / (DAY as f64 * 45.)).exp(),
                });
            }
        }
        if good {
            self.saved.insert(song.into(), age);
        }
        if chosen && weight > 1. {
            self.returned.insert(song.into(), age);
        }
        if selected && weight > 1. {
            for k in a {
                self.artist_choices.insert(k.into(), age);
            }
        }
    }
    pub fn complete(mut self, previous: Option<&Taste>) -> Taste {
        // Only append training if no stored example changed. A new like or
        // replay may resolve a previous delayed target, so compare all labels.
        self.taste.labels = self.examples.iter().rev().map(|x| x.labels).collect();
        let mut skip = 0;
        if let Some(old) = previous.filter(|p| self.taste.labels.starts_with(&p.labels)) {
            self.taste.learner = old.learner.clone();
            skip = old.labels.len();
        }
        for y in self.examples.iter().rev().skip(skip) {
            self.taste
                .learner
                .train(&y.x, y.labels, y.arm, y.ctx, y.decay)
        }
        self.taste.local_rate = (self.skips as f64 + 2.) / (self.plays as f64 + 10.);
        if self.taste.local_rate > 0.6 && self.taste.streak >= 2 {
            self.taste.streak -= 1
        }
        self.taste.context = if self.taste.streak >= 2 {
            3
        } else if self.plays < 8 {
            0
        } else if self.likes * 4 > self.plays {
            1
        } else {
            2
        };
        self.taste
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn incremental_and_full_training_agree_after_append_and_late_like() {
        let history = |n: usize, liked: bool| {
            let mut h = History::default();
            for i in (0..n).rev() {
                let mut x = [0.; N];
                x[0] = 1.;
                x[1] = if i % 3 == 0 { 1. } else { -1. };
                h.examples.push(Outcome {
                    x,
                    labels: [
                        Some(i % 4 == 0),
                        Some(i % 4 != 0),
                        if liked && i == 1 { Some(true) } else { None },
                        None,
                        None,
                    ],
                    arm: i % 6,
                    ctx: i % 4,
                    decay: 1.,
                });
            }
            h
        };
        let early = history(20, false).complete(None);
        let later = history(30, false).complete(Some(&early));
        assert_eq!(
            later.learner.weights,
            history(30, false).complete(None).learner.weights
        );
        let resolved = history(30, true).complete(Some(&later));
        assert_eq!(
            resolved.learner.weights,
            history(30, true).complete(None).learner.weights
        );
        assert_ne!(resolved.learner.weights, later.learner.weights);
    }
    #[test]
    fn pending_returns_do_not_count_as_rejections() {
        let mut model = Learner::default();
        let mut saved = [0.; N];
        saved[0] = 1.;
        saved[1] = 1.;
        let mut unseen = saved;
        unseen[1] = -1.;
        for _ in 0..24 {
            model.train(&saved, [None, None, Some(true), None, None], 0, 0, 1.);
            model.train(&unseen, [None; 5], 0, 0, 1.);
        }
        let score = |m: &Learner, x: &Features| m.preference(x, 0, 0);
        assert_eq!(score(&model, &saved), score(&model, &unseen));
        for _ in 0..12 {
            model.train(&unseen, [None, None, Some(false), None, None], 0, 0, 1.);
        }
        assert!(score(&model, &saved) > score(&model, &unseen));
    }
}
