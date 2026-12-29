//! Speed ramps. A ramp is a list of keyframes for the speed in percent, at positions of the source,
//! multiplied with the plain speed of the item. `web/warp.ts` holds the same arithmetic: both sides
//! have to agree on every length.
use serde_json::Value;
use std::cell::RefCell;
use std::rc::Rc;

#[derive(Clone, Copy, Debug, PartialEq)]
struct Key {
    t: f64,
    v: f64,
    ease: Ease,
    /// A curve of its own with two handles, see `Handles` in web/look.ts.
    bend: Option<[f64; 4]>,
}
#[derive(Clone, Copy, Debug, PartialEq)]
enum Ease {
    Linear,
    Smooth,
    In,
    Out,
    Hold,
    Overshoot,
    Bounce,
}
impl Ease {
    fn read(name: Option<&str>) -> Self {
        match name {
            Some("linear") => Self::Linear,
            Some("in") => Self::In,
            Some("out") => Self::Out,
            Some("hold") => Self::Hold,
            Some("overshoot") => Self::Overshoot,
            Some("bounce") => Self::Bounce,
            _ => Self::Smooth,
        }
    }
    fn at(self, u: f64) -> f64 {
        match self {
            Self::Linear => u,
            Self::Smooth => u * u * (3. - 2. * u),
            Self::In => u * u * u,
            Self::Out => 1. - (1. - u).powi(3),
            Self::Hold => {
                if u >= 1. {
                    1.
                } else {
                    0.
                }
            }
            Self::Overshoot => 1. + 2.70158 * (u - 1.).powi(3) + 1.70158 * (u - 1.).powi(2),
            Self::Bounce => {
                let (n, d) = (7.5625, 2.75);
                let part = |by: f64, up: f64| n * (u - by / d) * (u - by / d) + up;
                if u < 1. / d {
                    n * u * u
                } else if u < 2. / d {
                    part(1.5, 0.75)
                } else if u < 2.5 / d {
                    part(2.25, 0.9375)
                } else {
                    part(2.625, 0.984375)
                }
            }
        }
    }
}

fn bent(from: f64, to: f64, [x1, y1, x2, y2]: [f64; 4], x: f64) -> f64 {
    let u = if x <= 0. {
        0.
    } else if x >= 1. {
        1.
    } else {
        let (mut lo, mut hi) = (0., 1.);
        for _ in 0..40 {
            let u: f64 = (lo + hi) / 2.;
            let w = 1. - u;
            if 3. * w * w * u * x1 + 3. * w * u * u * x2 + u * u * u < x {
                lo = u;
            } else {
                hi = u;
            }
        }
        (lo + hi) / 2.
    };
    let w = 1. - u;
    w * w * w * from + 3. * w * w * u * (from + y1) + 3. * w * u * u * (to + y2) + u * u * u * to
}

fn read(look: &Value) -> Vec<Key> {
    if let Some(keys) = look["k"]["speed"].as_array().filter(|k| !k.is_empty()) {
        return keys
            .iter()
            .filter_map(|k| {
                Some(Key {
                    t: k["t"].as_f64()?,
                    v: k["v"].as_f64()?,
                    ease: Ease::read(k["e"].as_str()),
                    bend: k["h"].as_array().and_then(|h| h.iter().map(Value::as_f64).collect::<Option<Vec<_>>>()?.try_into().ok()),
                })
            })
            .collect();
    }
    let still = look["v"]["speed"].as_f64().map(|v| Key { t: 0., v, ease: Ease::Linear, bend: None });
    still.into_iter().collect()
}

fn percent(keys: &[Key], t: f64) -> f64 {
    let next = keys.partition_point(|k| k.t <= t);
    if next == 0 {
        return keys[0].v;
    }
    let a = keys[next - 1];
    let Some(b) = keys.get(next) else {
        return a.v;
    };
    let u = (t - a.t) / (b.t - a.t).max(1.);
    match a.bend {
        Some(bend) => bent(a.v, b.v, bend, u),
        None => a.v + (b.v - a.v) * a.ease.at(u),
    }
}

/// Timeline milliseconds for every small step through a part of the source.
#[derive(Debug)]
pub struct Warp {
    from: f64,
    step: f64,
    at: Vec<f64>,
}
impl Warp {
    fn new(keys: &[Key], from: f64, to: f64, speed: f64) -> Self {
        let length = (to - from).max(1.);
        let n = (length / (length / 20000.).max(4.)).ceil();
        let step = length / n;
        let mut at = Vec::with_capacity(n as usize + 1);
        let mut sum = 0.;
        at.push(sum);
        for i in 0..n as usize {
            let rate = speed * percent(keys, from + (i as f64 + 0.5) * step) / 100.;
            sum += step / rate.clamp(0.05, 16.);
            at.push(sum);
        }
        Self { from, step, at }
    }
    /// Timeline milliseconds from the start to a source position. The speed at an edge goes on outside.
    pub fn time(&self, source: f64) -> f64 {
        let x = (source - self.from) / self.step;
        let i = (x.floor().max(0.) as usize).min(self.at.len() - 2);
        self.at[i] + (x - i as f64) * (self.at[i + 1] - self.at[i])
    }
    /// Source position after some timeline milliseconds.
    pub fn source(&self, time: f64) -> f64 {
        let i = self
            .at
            .partition_point(|t| *t <= time)
            .saturating_sub(1)
            .min(self.at.len() - 2);
        self.from + (i as f64 + (time - self.at[i]) / (self.at[i + 1] - self.at[i])) * self.step
    }
    fn length(&self) -> f64 {
        self.at[self.at.len() - 1]
    }
}

type Entry = (Vec<Key>, [f64; 3], Rc<Warp>);
thread_local! { static RECENT: RefCell<Vec<Entry>> = const { RefCell::new(vec![]) }; }

/// The ramp of an item between two source positions, or None at an even speed.
pub fn warp(look: &Value, from: u64, to: u64, speed: f64) -> Option<Rc<Warp>> {
    let keys = read(look);
    if keys.is_empty() {
        return None;
    }
    let range = [from as f64, to as f64, speed];
    RECENT.with_borrow_mut(|list| {
        if let Some(i) = list.iter().position(|(k, r, _)| *r == range && *k == keys) {
            return Some(list[i].2.clone());
        }
        let made = Rc::new(Warp::new(&keys, range[0], range[1], speed));
        if list.len() >= 64 {
            list.remove(0);
        }
        list.push((keys, range, made.clone()));
        Some(made)
    })
}

/// Length on the timeline.
pub fn span(look: &Value, from: u64, to: u64, speed: f64) -> u64 {
    let length = match warp(look, from, to, speed) {
        // Both languages add up the same way. This hides the last bits all the same.
        Some(w) => (w.length() * 1e4).round() / 1e4,
        None => to.saturating_sub(from) as f64 / speed,
    };
    (length.round() as u64).max(1)
}

/// Where a source position lands when it moves along the timeline by `by` milliseconds.
/// `low` and `high` are the ends of the material.
pub fn along(look: &Value, speed: f64, source: u64, by: f64, low: u64, high: u64) -> f64 {
    match warp(look, low, high.max(low + 1), speed) {
        Some(w) => w.source(w.time(source as f64) + by),
        None => source as f64 + by * speed,
    }
}

/// Move a ramp together with its footage.
pub fn shift(look: &mut Value, by: i64) {
    if let Some(keys) = look["k"]["speed"].as_array_mut() {
        for key in keys {
            if let Some(t) = key["t"].as_u64() {
                key["t"] = t.saturating_add_signed(by).into();
            }
        }
    }
}
/// The earliest keyframe, which may not move below zero.
pub fn first(look: &Value) -> Option<u64> {
    look["k"]["speed"][0]["t"].as_u64()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// `tests/unit.mjs` checks the same numbers against web/warp.ts.
    #[test]
    fn lengths_match_the_media_layer() {
        let ramp = |keys: Value| json!({"k": {"speed": keys}});
        let hero = ramp(json!([{"t": 1000, "v": 300, "e": "smooth"}, {"t": 2500, "v": 30, "e": "out"}, {"t": 4000, "v": 250}]));
        assert_eq!(span(&hero, 500, 5500, 1.), 3280);
        assert_eq!(span(&hero, 500, 5500, 1.5), 2186);
        assert_eq!(span(&ramp(json!([{"t": 0, "v": 100}])), 0, 4000, 1.), 4000);
        assert_eq!(span(&json!({"v": {"speed": 50}}), 0, 4000, 1.), 8000);
        assert_eq!(span(&json!(null), 0, 4000, 2.), 2000);
        let own = ramp(json!([{"t": 500, "v": 100, "h": [0.6, 0, 0.2, 40]}, {"t": 3000, "v": 400, "h": [0.1, -350, 0.9, 0]}, {"t": 5000, "v": 60}]));
        assert_eq!(span(&own, 500, 5500, 1.), 4077);
        let w = warp(&hero, 500, 5500, 1.).unwrap();
        for t in [0., 700., 1900., 3200.] {
            assert!((w.time(w.source(t)) - t).abs() < 1e-6);
        }
        // Outside, the speed at the edge goes on.
        assert!((w.source(-100.) - 200.).abs() < 1e-6);
    }
}
