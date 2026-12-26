//! Session intent, rediscovery and sequencing. Fold into the existing reverse
//! history scan. Nothing is learned from tracks merely present in the queue.
use super::{
    acoustic::{self, Audio},
    Connection, HashMap, Track, Value, DAY, R,
};

// Fourteen positions, a gradual lift, a peak, then a breather. These offsets
// move a listener-relative target, never prescribe an absolute genre or BPM.
const ARC: [f64; 14] = [
    0., -0.025, -0.035, -0.015, 0.015, 0.05, 0.085, 0.115, 0.14, 0.13, 0.09, 0.035, -0.012, -0.04,
];
const RECENT: usize = 12;
const LIBRARY: usize = 28;

#[derive(Clone, Copy, Default)]
struct Tone {
    drive: f64,
    brightness: f64,
    voice: f64,
    confidence: f64,
}
impl Tone {
    fn from(a: &Audio) -> Option<Self> {
        if a.raw.len() == 1184 {
            let at = |i: usize| f64::from(a.raw[i]) / 255.;
            return Some(Self {
                drive: 0.62 * a.mood() + 0.20 * at(1178) + 0.18 * at(1181),
                brightness: at(1179),
                voice: at(1182),
                confidence: 1.,
            });
        }
        let n = a.sections.iter().flatten().count();
        if n == 0 {
            return None;
        }
        let avg = |i: usize| {
            a.sections
                .iter()
                .flatten()
                .map(|p| f64::from(p[i]))
                .sum::<f64>()
                / (255. * n as f64)
        };
        Some(Self {
            drive: 0.70 * avg(0) + 0.30 * avg(3),
            brightness: avg(2),
            voice: 0.5,
            confidence: 0.30 + 0.12 * n as f64,
        })
    }
    fn blend(self, b: Self, x: f64) -> Self {
        let f = |a: f64, b: f64| a + (b - a) * x;
        Self {
            drive: f(self.drive, b.drive),
            brightness: f(self.brightness, b.brightness),
            voice: f(self.voice, b.voice),
            confidence: f(self.confidence, b.confidence),
        }
    }
    fn distance(self, rhs: Self) -> f64 {
        let other = self.confidence.min(rhs.confidence);
        (1. - 0.42 * other) * (self.drive - rhs.drive).abs()
            + other
                * (0.25 * (self.brightness - rhs.brightness).abs()
                    + 0.17 * (self.voice - rhs.voice).abs())
    }
}

#[derive(Default)]
struct Center {
    tone: Tone,
    mass: f64,
    spread: f64,
    n: usize,
}
impl Center {
    fn add(&mut self, tone: Tone, weight: f64) {
        let w = weight * tone.confidence;
        if w <= 0. {
            return;
        }
        let x = w / (self.mass + w);
        let d = self.tone.distance(tone);
        self.spread = (1. - x) * (self.spread + x * d * d);
        self.tone = self.tone.blend(tone, x);
        self.mass += w;
        self.n += 1;
    }
    fn confidence(&self) -> f64 {
        (self.mass / 1.7).min(1.) * (1. - 2.7 * self.spread.sqrt()).max(0.12)
    }
}

// One bit per week of listening. A marathon on one day is not a past era.
// Two neighboring months can contribute to one period across a calendar cut.
fn period(weeks: u64) -> (u64, f64) {
    let old = weeks & !7;
    let mut pending = old;
    let mut peak = 0u64;
    while pending != 0 {
        let mask = old & (0b11111u64 << pending.trailing_zeros());
        if mask.count_ones() > peak.count_ones() {
            peak = mask
        }
        pending &= pending - 1;
    }
    let n = peak.count_ones() as f64;
    let focus = n / f64::from(old.count_ones().max(1));
    let recent = 1. / (1. + f64::from((weeks & 7).count_ones()));
    (peak, (n - 1.).clamp(0., 3.) / 3. * focus * recent)
}

struct Heard {
    id: String,
    song: String,
    artists: String,
    weight: f64,
    exhausted: bool,
}

#[derive(Default, Clone, Copy)]
struct Trials {
    successes: f64,
    samples: f64,
}
impl Trials {
    fn bias(self) -> f64 {
        (self.successes - 0.5 * self.samples) / (self.samples + 5.)
    }
}

#[derive(Default)]
pub(super) struct Journey {
    weeks: HashMap<String, u64>,
    periods: u64,
    recent: Vec<Heard>,
    favorites: Vec<(String, f64)>,
    home: Center,
    intent: Center,
    refused: Center,
    declines: HashMap<String, f64>,
    trials: [Trials; 5],
    since_probe: Option<usize>,
    session_plays: usize,
}

impl Journey {
    #[allow(clippy::too_many_arguments)]
    pub(super) fn record(
        &mut self,
        id: &str,
        key: &str,
        artists: &str,
        kind: &str,
        age: i64,
        weight: f64,
        wave: bool,
        short: bool,
        info: &Value,
    ) {
        let play = matches!(kind, "full" | "listen" | "repeat" | "early" | "skip");
        let kept = matches!(kind, "like" | "more" | "playlist") || info["saved"] == true;
        let positive =
            kept || matches!(kind, "full" | "repeat") || (kind == "listen" && weight >= 1.);
        if positive && age < 365 * DAY {
            let mask = 1u64 << (age.max(0) / (7 * DAY));
            for a in artists.split(',').filter(|a| !a.is_empty()) {
                if let Some(bits) = self.weeks.get_mut(a) {
                    *bits |= mask
                } else {
                    self.weeks.insert(a.to_owned(), mask);
                }
            }
        }
        let explicit = info["chosen"] == true || info["comeback"] == true;
        if positive
            && self.favorites.len() < LIBRARY
            && !short
            && (kept || explicit || kind == "repeat" || info["liked"] == true)
            && !self.favorites.iter().any(|(s, _)| s == id)
        {
            self.favorites
                .push((id.to_owned(), if kept { 1.5 } else { 1. }));
        }
        if !play {
            return;
        }
        if !short && (!wave || age >= 90 * DAY) {
            return;
        }
        let skip = matches!(kind, "early" | "skip") || (info["manual"] == true && weight < 0.);
        // Only actual exploration picks train the probe budget. A normally
        // recommended new artist need not have been an experiment.
        if wave && age < 90 * DAY && info["cue"] == "explore" {
            let arm = info["x"][12].as_u64().unwrap_or(2).min(4) as usize;
            let response = if kept {
                1.
            } else if skip {
                0.
            } else if positive {
                0.82
            } else {
                info["ratio"].as_f64().unwrap_or(0.45).clamp(0., 1.)
            };
            let mass = (-(age as f64) / (30. * DAY as f64)).exp();
            self.trials[arm].samples += mass;
            self.trials[arm].successes += mass * response;
            if short {
                self.since_probe.get_or_insert(self.session_plays);
            }
        }
        let live = short && age < 1800;
        if live && wave {
            self.session_plays += 1;
        }
        if (live || (age < 2 * DAY && positive)) && !self.recent.is_empty() {
            if let Some(v) = self.recent.iter_mut().find(|r| r.id == id || r.song == key) {
                // Newest-first order. A skip after a previously completed
                // version is a break from that song, not a style rejection.
                if positive && v.weight < 0. {
                    v.exhausted = true;
                }
                return;
            }
        }
        if live && self.recent.len() < RECENT {
            let returned =
                info["returns"].as_u64().unwrap_or_default() > 0 || info["jumped"] == true;
            let familiar = kept || info["liked"] == true || info["comeback"] == true;
            // A favorite skipped once, a sought passage and a deliberate
            // return all give little evidence against an entire style.
            let strength = if skip {
                if familiar || returned {
                    0.
                } else if explicit {
                    -0.20
                } else if kind == "early" {
                    -1.
                } else if kind == "skip" {
                    -0.72
                } else {
                    -0.35
                }
            } else if positive {
                if explicit || kept {
                    1.7
                } else {
                    1.
                }
            } else if returned && weight >= 0. {
                0.45
            } else {
                0.
            };
            let recency = (1. - age.max(0) as f64 / 1800.) / (1. + 0.26 * self.recent.len() as f64);
            self.recent.push(Heard {
                id: id.to_owned(),
                song: key.to_owned(),
                artists: artists.to_owned(),
                weight: strength * recency,
                exhausted: false,
            });
        }
    }

    pub(super) fn finish(&mut self, db: &Connection, audio: bool) -> R<()> {
        let sounds = if audio {
            let ids = self
                .favorites
                .iter()
                .map(|f| f.0.as_str())
                .chain(self.recent.iter().map(|v| v.id.as_str()))
                .collect::<Vec<_>>();
            acoustic::batch(db, &ids)?
        } else {
            HashMap::new()
        };
        for (id, mass) in self.favorites.drain(..) {
            if let Some(tone) = sounds.get(&id).and_then(Tone::from) {
                self.home.add(tone, mass)
            }
        }
        for r in &self.recent {
            let tone = sounds.get(&r.id).and_then(Tone::from);
            if r.weight > 0. {
                if let Some(tone) = tone {
                    self.intent.add(tone, r.weight)
                }
                if self.periods == 0 {
                    for a in r.artists.split(',') {
                        let (peak, strength) = period(*self.weeks.get(a).unwrap_or(&0));
                        if strength > 0.1 {
                            self.periods = peak;
                            break;
                        }
                    }
                }
            } else if r.weight < 0. && !r.exhausted {
                if let Some(tone) = tone {
                    self.refused.add(tone, -r.weight)
                }
                for a in r.artists.split(',').filter(|a| !a.is_empty()) {
                    *self.declines.entry(a.to_owned()).or_default() -= r.weight;
                }
            }
        }
        Ok(())
    }

    pub(super) fn scene(&self, mode: &str, novelty: f64, streak: usize, data: &Value) -> Scene<'_> {
        let musical = matches!(mode, "auto" | "discover");
        let recent = data["recent"].as_array();
        let offset = data["offset"]
            .as_u64()
            .unwrap_or_else(|| recent.map_or(0, |r| r.len()) as u64);
        let mut trials = Trials::default();
        for t in self.trials {
            trials.samples += t.samples;
            trials.successes += t.successes;
        }
        let budget = if streak >= 2 {
            0
        } else {
            match mode {
                "discover" => 7,
                "surprise" => 5,
                "auto" if novelty >= 0.15 => {
                    if novelty > 0.75 {
                        8
                    } else {
                        11
                    }
                }
                _ => 0,
            }
        };
        let cadence = if budget == 0 {
            0
        } else {
            (budget as f64 - 7. * trials.bias()).round().clamp(5., 15.) as usize
        };
        let until_probe = if cadence == 0 {
            usize::MAX
        } else {
            let pos = (offset % cadence as u64) as usize;
            let wait = (cadence + cadence - 2 - pos) % cadence;
            if self.since_probe.is_some_and(|n| n + wait < 4) {
                wait + cadence
            } else {
                wait
            }
        };
        let mut center = if self.home.n > 0 {
            self.home.tone
        } else {
            Tone {
                drive: 0.5,
                brightness: 0.5,
                voice: 0.5,
                confidence: 0.4,
            }
        };
        let confidence = self.intent.confidence();
        center = center.blend(
            self.intent.tone,
            if self.intent.n == 0 {
                0.
            } else if self.home.n == 0 {
                1.
            } else {
                0.44 + 0.53 * confidence
            },
        );
        let current = data["current"].as_str().unwrap_or_default();
        let avoid = streak >= 2
            || self
                .recent
                .iter()
                .any(|r| r.id == current && r.weight <= 0.);
        Scene {
            journey: self,
            musical,
            auto: mode == "auto",
            past: mode == "past",
            cadence,
            until_probe,
            explore_gain: if mode == "auto" {
                novelty.clamp(0.20, 0.8) + 0.4
            } else {
                1.
            },
            index: (offset % ARC.len() as u64) as usize,
            center,
            confidence: confidence.max(0.46 * self.home.confidence())
                * if streak >= 2 { 0.35 } else { 1. },
            avoid,
        }
    }
}

pub(super) struct Scene<'a> {
    journey: &'a Journey,
    musical: bool,
    auto: bool,
    past: bool,
    cadence: usize,
    until_probe: usize,
    explore_gain: f64,
    index: usize,
    center: Tone,
    confidence: f64,
    avoid: bool,
}

#[derive(Default, Clone, Copy)]
pub(super) struct Fit {
    mood: f64,
    period: f64,
    probe: f64,
    drive: f64,
    confidence: f64,
}

impl Scene<'_> {
    pub(super) fn anchor(&mut self, current: Option<&Audio>) {
        if self.avoid || !self.musical {
            return;
        }
        if let Some(t) = current.and_then(Tone::from) {
            let mass = if self.journey.intent.n == 0 {
                0.60
            } else {
                0.15
            };
            self.center = self.center.blend(t, mass * t.confidence);
            self.confidence = self.confidence.max(0.32 * t.confidence);
        }
    }

    pub(super) fn candidate(
        &self,
        track: &Track,
        audio: Option<&Audio>,
        new_artist: bool,
        similar: Option<f64>,
        age: f64,
    ) -> Fit {
        let mut fit = Fit::default();
        let j = self.journey;
        if (self.past || self.auto) && track.known && (21.0..99999.).contains(&age) {
            for a in &track.artists {
                if let Some(&hits) = j.weeks.get(a) {
                    let (mask, p) = period(hits);
                    // An artist past their peak only identifies an era if the
                    // track itself was heard then, or the artist is a strong match.
                    let direct = if age < 365. && mask & (1u64 << ((age / 7.) as u32)) != 0 {
                        1.
                    } else {
                        0.60
                    };
                    let linked = if (mask & j.periods).count_ones() >= 2 {
                        1.40
                    } else {
                        1.
                    };
                    fit.period = fit
                        .period
                        .max(p * linked * direct * if self.past { 0.64 } else { 0.20 });
                }
            }
        }
        if self.musical {
            let declines = track
                .artists
                .iter()
                .filter_map(|a| j.declines.get(a))
                .copied()
                .fold(0., f64::max);
            fit.mood -= 0.31 * (declines - 1.).clamp(0., 1.4);
            if let Some(t) = audio.and_then(Tone::from) {
                let confidence = self.confidence * t.confidence;
                // Center relative to the listener's usual taste. Availability
                // of a descriptor alone should not win over an unknown song.
                let distance = t.distance(self.center);
                let reference = if j.home.n >= 2 && j.intent.n > 0 {
                    t.distance(j.home.tone)
                } else {
                    0.15
                };
                fit.mood += confidence * (reference - distance).clamp(-0.45, 0.35) * 0.84;
                if j.refused.n >= 2 {
                    let near = (1. - t.distance(j.refused.tone) / 0.28).max(0.);
                    fit.mood -= 0.42 * j.refused.confidence() * near * t.confidence;
                }
                fit.drive = t.drive;
                fit.confidence = confidence;
            }
        }
        if self.cadence > 0 && !track.known && new_artist && track.src != "archive" {
            let lane = if track.fresh {
                4
            } else if similar.is_some_and(|s| s > 0.76) {
                0
            } else if track.src == "explore" {
                3
            } else if track.src == "related" {
                1
            } else {
                2
            };
            let bridge = similar.map_or_else(
                || match track.src.as_str() {
                    "radio" | "related" => 0.77,
                    "explore" => 0.65,
                    _ => 0.35,
                },
                |s| (1. - (s - 0.64).abs() * 2.35).max(0.),
            );
            if bridge >= 0.3 {
                fit.probe = (0.45 * bridge + 0.66 * j.trials[lane].bias()).clamp(0., 0.60)
                    * self.explore_gain;
            }
        }
        fit
    }
    fn arc(&self, fit: Fit, i: usize) -> f64 {
        let d = self.center.drive;
        let target = (d + ARC[(self.index + i) % ARC.len()]).clamp(0., 1.);
        fit.confidence * ((fit.drive - d).abs() - (fit.drive - target).abs()) * 1.35
    }
    pub(super) fn score(&self, fit: Fit, i: usize) -> f64 {
        fit.mood
            + fit.period
            + self.arc(fit, i)
            + if i == self.until_probe { fit.probe } else { 0. }
    }
    pub(super) fn select(&mut self, fit: Fit, i: usize) -> Option<&'static str> {
        if self.until_probe == i {
            self.until_probe += self.cadence;
            if fit.probe >= 0.10 {
                return Some("explore");
            }
        }
        let arc = self.arc(fit, i);
        if fit.period >= 0.06 && fit.period >= fit.mood.max(arc) {
            Some("period")
        } else if arc >= 0.045 && arc >= fit.mood {
            Some("arc")
        } else if fit.mood >= 0.05 {
            Some("mood")
        } else {
            None
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn tone(d: u8) -> Audio {
        let mut a = Audio::default();
        a.raw = vec![0; 1184];
        for i in [1178, 1181, 1183] {
            a.raw[i] = d;
        }
        a.raw[1179] = 114;
        a.raw[1182] = 126;
        a
    }
    fn song(a: &str) -> Track {
        Track {
            artists: vec![a.to_owned()],
            src: "related".into(),
            ..Default::default()
        }
    }
    fn db() -> Connection {
        let d = Connection::open_in_memory().unwrap();
        d.execute_batch(
            "CREATE TABLE sounds(id TEXT PRIMARY KEY,embedding BLOB);
            CREATE TABLE flow_sections(id TEXT,part INTEGER,data BLOB);",
        )
        .unwrap();
        for (i, drive) in [36, 34, 41, 212, 214, 220, 241].into_iter().enumerate() {
            d.execute(
                "INSERT INTO sounds VALUES(?,?)",
                rusqlite::params![i.to_string(), tone(drive).raw],
            )
            .unwrap();
        }
        d
    }
    fn sample() -> Journey {
        let mut j = Journey::default();
        for i in 0..3 {
            j.record(
                &i.to_string(),
                &i.to_string(),
                "b",
                "full",
                i * 120,
                4.,
                false,
                true,
                &json!({"chosen":true}),
            );
            j.record(
                &(i + 3).to_string(),
                &(i + 3).to_string(),
                "a",
                "like",
                30 * DAY,
                10.,
                false,
                false,
                &Value::Null,
            );
        }
        j.finish(&db(), true).unwrap();
        j
    }

    #[test]
    fn current_choices_can_outweigh_usual_energy() {
        let j = sample();
        let s = j.scene("auto", 0.5, 0, &Value::Null);
        let pick = |d| {
            s.score(
                s.candidate(&song("x"), Some(&tone(d)), false, None, 99999.),
                0,
            )
        };
        assert!(pick(36) > pick(214) + 0.3);
        assert_eq!(
            s.score(s.candidate(&song("x"), None, false, None, 99999.), 0),
            0.
        );
        let cold = Journey::default();
        let mut s = cold.scene("auto", 0.5, 0, &Value::Null);
        s.anchor(Some(&tone(35)));
        assert!(
            s.candidate(&song("x"), Some(&tone(35)), false, None, 99999.)
                .mood
                > s.candidate(&song("x"), Some(&tone(214)), false, None, 99999.)
                    .mood
        );
    }
    #[test]
    fn multiple_same_direction_skips_count_but_favorites_and_returns_are_protected() {
        for (info, blocked) in [
            (json!({}), true),
            (json!({"liked":true}), false),
            (json!({"jumped":true}), false),
            (json!({"returns":1}), false),
            (json!({"comeback":true}), false),
        ] {
            let mut j = Journey::default();
            j.record("1", "song1", "a", "early", 0, -4., true, true, &info);
            j.record("2", "song2", "a", "skip", 40, -2., true, true, &info);
            j.finish(&db(), true).unwrap();
            let mut s = j.scene("auto", 0.5, 2, &json!({"current":"2"}));
            s.anchor(Some(&tone(41)));
            assert_eq!(s.confidence, 0.);
            let pick = |a, d| {
                s.candidate(&song(a), Some(&tone(d)), false, None, 99999.)
                    .mood
            };
            assert_eq!(pick("a", 39) < -0.1, blocked);
            assert_eq!(pick("b", 39) < -0.1, blocked);
            assert_eq!(pick("a", 240) < 0., blocked);
            assert_eq!(pick("b", 240), 0.);
            assert_eq!(s.until_probe, usize::MAX);
        }
    }
    #[test]
    fn played_out_reissue_is_not_negative_evidence_on_style() {
        let mut j = Journey::default();
        j.record("1", "first", "a", "early", 0, -4., true, true, &Value::Null);
        j.record(
            "2",
            "other",
            "a",
            "early",
            60,
            -4.,
            true,
            true,
            &Value::Null,
        );
        j.record("3", "first", "a", "full", 120, 2., true, true, &Value::Null);
        j.finish(&db(), true).unwrap();
        assert_eq!(j.refused.n, 1);
        assert!(j.declines["a"] <= 1.);
        let mut s = j.scene("auto", 0.5, 1, &json!({"current":"1"}));
        s.anchor(Some(&tone(36)));
        assert_eq!(s.confidence, 0.);
    }
    #[test]
    fn nostalgia_rewards_recurring_periods_and_follows_an_old_favorite() {
        let mut j = Journey::default();
        j.record(
            "1",
            "1",
            "pivot",
            "full",
            0,
            3.,
            false,
            true,
            &json!({"chosen":true}),
        );
        for i in 0..4 {
            j.record(
                "1",
                "1",
                "pivot,then",
                "full",
                (8 + i) * 7 * DAY,
                3.,
                false,
                false,
                &Value::Null,
            );
            j.record(
                "2",
                "2",
                "other",
                "full",
                (18 + i) * 7 * DAY,
                3.,
                false,
                false,
                &Value::Null,
            );
            j.record(
                "3",
                "3",
                "marathon",
                "full",
                8 * 7 * DAY + i,
                3.,
                false,
                false,
                &Value::Null,
            );
        }
        j.finish(&db(), false).unwrap();
        let mut s = j.scene("past", 0.5, 0, &Value::Null);
        let fit = |a, age| {
            s.candidate(
                &Track {
                    known: true,
                    ..song(a)
                },
                None,
                false,
                None,
                age,
            )
        };
        let a = fit("then", 60.);
        assert!(a.period > fit("other", 130.).period);
        assert_eq!(fit("marathon", 60.).period, 0.);
        assert_eq!(fit("then", 2.).period, 0.);
        assert_eq!(s.select(a, 0), Some("period"));
    }
    #[test]
    fn arc_follows_global_queue_across_truncated_pages() {
        let j = sample();
        let start = j.scene("auto", 0.5, 0, &json!({}));
        let f = start.candidate(&song("x"), Some(&tone(78)), false, None, 99999.);
        assert!(start.score(f, 8) > start.score(f, 0));
        assert!(start.score(f, 0) > start.score(f, 13));
        for offset in [10usize, 21, 222, 509] {
            let p = j.scene("auto", 0.5, 0, &json!({"offset":offset,"recent":[{},{}]}));
            for i in 0..10 {
                assert_eq!(p.score(f, i), start.score(f, offset + i));
            }
        }
        let mut p = j.scene("auto", 0.5, 0, &json!({"offset":8}));
        // Here the current taste differs from the library so much that
        // mood dominates. With neutral taste the phase becomes the reason.
        assert_eq!(p.select(f, 0), Some("mood"));
        assert_eq!(p.select(Fit { mood: 0., ..f }, 0), Some("arc"));
    }
    #[test]
    fn exploration_is_spaced_reversible_and_only_learns_heard_probes() {
        let mut hit = Journey::default();
        let mut miss = Journey::default();
        let mut unobserved = Journey::default();
        let info = json!({"cue":"explore","x":[0,0,0,0,0,0,0,0,0,0,0,0,1,0]});
        for _ in 0..32 {
            hit.record("1", "1", "a", "full", DAY, 3., true, false, &info);
            miss.record("2", "2", "b", "early", DAY, -4., true, false, &info);
            unobserved.record("2", "2", "b", "early", DAY, -4., true, false, &Value::Null);
        }
        let a = hit.scene("auto", 0.5, 0, &Value::Null);
        let b = miss.scene("auto", 0.5, 0, &Value::Null);
        let mut c = unobserved.scene("auto", 0.5, 0, &Value::Null);
        assert!(a.cadence < c.cadence && c.cadence < b.cadence);
        let trial = |s: &Scene| s.candidate(&song("x"), None, true, Some(0.65), 99999.);
        assert!(trial(&a).probe > trial(&c).probe && trial(&b).probe < trial(&c).probe);
        let fit = trial(&c);
        let mut n = 0;
        for i in 0..24 {
            if c.select(fit, i) == Some("explore") {
                n += 1;
            }
        }
        assert_eq!(n, 2);
        for (mode, novelty) in [
            ("same", 0.5),
            ("favorites", 0.5),
            ("past", 0.5),
            ("fixed", 0.5),
            ("auto", 0.0),
        ] {
            let s = hit.scene(mode, novelty, 0, &Value::Null);
            assert_eq!(s.until_probe, usize::MAX);
            assert_eq!(trial(&s).probe, 0.);
        }
    }
}
