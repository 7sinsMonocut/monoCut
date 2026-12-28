//! Primary track with non-destructive edits. Times are integer milliseconds.
//! Each clip owns the half-open interval [start, end) in its original file and
//! occupies that interval divided by its speed on the timeline.
use crate::project::{default_speed, fresh_id, is_normal_speed};
use crate::warp;
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const MIN_CLIP: u64 = 100;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Clip {
    pub id: String,
    pub source: usize,
    pub start: u64,
    pub end: u64,
    pub muted: bool,
    #[serde(default = "default_speed", skip_serializing_if = "is_normal_speed")]
    pub speed: f64,
    /// Effects and keyframes. The media layer owns and validates the format.
    #[serde(default, skip_serializing_if = "Value::is_null")]
    pub look: Value,
}

impl Clip {
    pub fn new(source: usize, start: u64, end: u64) -> Self {
        Self {
            id: fresh_id("clip"),
            source,
            start,
            end,
            muted: false,
            speed: 1.,
            look: Value::Null,
        }
    }
    /// Length on the timeline.
    pub fn duration(&self) -> u64 {
        warp::span(&self.look, self.start, self.end, self.speed)
    }
    /// Source position after `offset` timeline milliseconds.
    pub fn source_at(&self, offset: u64) -> u64 {
        match warp::warp(&self.look, self.start, self.end, self.speed) {
            Some(w) => (w.source(offset as f64).round() as u64).clamp(self.start, self.end),
            None => (self.start + (offset as f64 * self.speed).round() as u64).min(self.end),
        }
    }
    /// Timeline milliseconds from the start of the clip to a source position inside it.
    pub fn time_of(&self, source: u64) -> f64 {
        match warp::warp(&self.look, self.start, self.end, self.speed) {
            Some(w) => w.time(source as f64),
            None => (source as f64 - self.start as f64) / self.speed,
        }
    }
    /// Timeline length of some of the material, also outside the clip.
    fn length_of(&self, from: u64, to: u64) -> f64 {
        if to <= from {
            return 0.;
        }
        warp::warp(&self.look, from, to, self.speed)
            .map_or((to - from) as f64 / self.speed, |w| w.time(to as f64))
    }
    /// The speed that gives this clip a new length.
    pub fn speed_for(&self, length: u64) -> f64 {
        let speed = (self.length_of(self.start, self.end) * self.speed / length.max(1) as f64).clamp(0.1, 16.);
        (speed * 1000.).round() / 1000.
    }
}

/// Edge-only settings stay with their edge when a clip is cut.
fn drop_settings(look: &mut Value, names: &[&str]) {
    for part in ["v", "s"] {
        if let Some(map) = look.get_mut(part).and_then(Value::as_object_mut) {
            for name in names {
                map.remove(*name);
            }
        }
    }
}

#[derive(Clone, Default, Debug, PartialEq)]
pub struct Track {
    pub clips: Vec<Clip>,
    pub selected: usize,
    pub position: u64,
}

impl Track {
    pub fn offset(&self, index: usize) -> u64 {
        self.clips.iter().take(index).map(|c| c.duration()).sum()
    }

    pub fn duration(&self) -> u64 {
        self.offset(self.clips.len())
    }

    pub fn current(&self) -> Option<Clip> {
        self.clips.get(self.selected).cloned()
    }

    /// Index and start of the clip covering a time.
    pub fn at(&self, time: u64) -> Option<(usize, u64)> {
        let mut start = 0;
        for (i, c) in self.clips.iter().enumerate() {
            if time < start + c.duration() {
                return Some((i, start));
            }
            start += c.duration();
        }
        None
    }

    pub fn source_time(&self) -> u64 {
        self.current().map_or(0, |c| {
            c.source_at(self.position.saturating_sub(self.offset(self.selected)))
        })
    }

    pub fn can_split(&self) -> bool {
        self.current().is_some_and(|c| {
            let t = self.source_time();
            t.saturating_sub(c.start) >= MIN_CLIP && c.end.saturating_sub(t) >= MIN_CLIP
        })
    }

    pub fn seek(&mut self, time: u64) {
        self.position = time.min(self.duration());
        self.selected = self
            .at(time)
            .map_or(self.clips.len().saturating_sub(1), |(i, _)| i);
    }

    pub fn select(&mut self, index: usize) {
        if index < self.clips.len() {
            self.selected = index;
            self.position = self.offset(index);
        }
    }

    /// Cut at a timeline position. Returns the index where new material goes.
    fn open_at(&mut self, time: u64) -> usize {
        let Some((i, start)) = self.at(time) else {
            return self.clips.len();
        };
        let c = &self.clips[i];
        let cut = c.source_at(time - start);
        if cut - c.start < MIN_CLIP {
            return i;
        }
        if c.end - cut < MIN_CLIP {
            return i + 1;
        }
        self.cut(i, cut);
        i + 1
    }

    fn cut(&mut self, i: usize, at: u64) {
        let mut right = self.clips[i].clone();
        right.id = fresh_id("clip");
        right.start = at;
        drop_settings(&mut right.look, &["fadeIn", "trans", "transMs"]);
        let left = &mut self.clips[i];
        left.end = at;
        drop_settings(&mut left.look, &["fadeOut"]);
        self.clips.insert(i + 1, right);
    }

    fn apply(&mut self, edit: Edit) -> Result<(), &'static str> {
        const SHORT: &str = "Clips must be at least 0.1 seconds long.";
        let i = self.selected;
        match edit {
            Edit::Add(_, end) | Edit::Insert(_, end) if end < MIN_CLIP => return Err(SHORT),
            Edit::Add(source, end) => {
                self.clips.push(Clip::new(source, 0, end));
                self.select(self.clips.len() - 1);
                return Ok(());
            }
            Edit::Insert(source, end) => {
                let to = self.open_at(self.position);
                self.clips.insert(to, Clip::new(source, 0, end));
                self.select(to);
                return Ok(());
            }
            Edit::Paste(clips) => {
                let to = self.open_at(self.position);
                for (n, mut clip) in clips.into_iter().enumerate() {
                    clip.id = fresh_id("clip");
                    self.clips.insert(to + n, clip);
                }
                self.select(to);
                return Ok(());
            }
            Edit::Extract(from, to) => {
                if to <= from || self.clips.is_empty() {
                    return Err("Set an in point and an out point first.");
                }
                let a = self.open_at(from);
                let b = self.open_at(to.min(self.duration()));
                if b <= a {
                    return Err("That range is too short to remove.");
                }
                self.clips.drain(a..b);
                self.seek(from);
                return Ok(());
            }
            _ => {}
        }
        let c = self.current().ok_or("Add a clip first.")?;
        match edit {
            Edit::Split if self.can_split() => {
                let at = self.source_time();
                self.cut(i, at);
                self.select(i + 1);
            }
            Edit::Split => return Err("Leave at least 0.1 seconds on both sides of the cut."),
            Edit::Trim(start, end, limit) => {
                if end > limit || end.saturating_sub(start) < MIN_CLIP {
                    return Err("Keep at least 0.1 seconds within the original clip.");
                }
                self.clips[i] = Clip { start, end, ..c };
                self.select(i);
            }
            Edit::Remove => {
                self.clips.remove(i);
                self.selected = i.min(self.clips.len().saturating_sub(1));
                self.position = self.offset(self.selected);
            }
            Edit::Duplicate => {
                self.clips.insert(
                    i + 1,
                    Clip {
                        id: fresh_id("clip"),
                        ..c
                    },
                );
                self.select(i + 1);
            }
            Edit::Move(to) if to < self.clips.len() => {
                self.clips.remove(i);
                self.clips.insert(to, c);
                self.select(to);
            }
            Edit::Mute => self.clips[i].muted = !c.muted,
            Edit::Speed(speed) => {
                if !(0.1..=16.).contains(&speed) {
                    return Err("Choose a speed from 0.1× to 16×.");
                }
                let at = self.source_time();
                self.clips[i].speed = speed;
                self.position = self.offset(i) + self.clips[i].time_of(at).round() as u64;
                self.position = self
                    .position
                    .min(self.offset(i + 1).saturating_sub(1));
            }
            Edit::Replace(source, start, end) => {
                if end.saturating_sub(start) < MIN_CLIP {
                    return Err(SHORT);
                }
                self.clips[i] = Clip {
                    source,
                    start,
                    end,
                    speed: 1.,
                    ..c
                };
            }
            _ => return Err("Invalid edit."),
        }
        Ok(())
    }

    pub fn edit(&mut self, edit: Edit) -> Result<(), &'static str> {
        // Multi-step edits must not leave a half-applied track behind.
        let mut next = self.clone();
        next.apply(edit)?;
        *self = next;
        Ok(())
    }

    /// Move the cut between clip `i` and the next one, keeping total length.
    pub fn roll(&mut self, i: usize, delta: i64, limit: u64) {
        if i + 1 >= self.clips.len() {
            return;
        }
        let (a, b) = (self.clips[i].clone(), self.clips[i + 1].clone());
        let keep = |c: &Clip| MIN_CLIP.min(c.end - c.start);
        let lowest = -(a.length_of(a.start + keep(&a), a.end) as i64).min(b.length_of(0, b.start) as i64);
        let highest = (a.length_of(a.end, limit) as i64).min(b.length_of(b.start, b.end - keep(&b)) as i64);
        let d = delta.clamp(lowest.min(0), highest.max(0)) as f64;
        self.clips[i].end = warp::along(&a.look, a.speed, a.end, d, a.start, limit.max(a.end)).round() as u64;
        self.clips[i + 1].start = warp::along(&b.look, b.speed, b.start, d, 0, b.end).round().max(0.) as u64;
    }

    /// Show a different part of the source in the same place.
    pub fn slip(&mut self, i: usize, delta: i64, limit: u64) {
        if let Some(c) = self.clips.get_mut(i) {
            let d = ((delta as f64 * c.speed) as i64)
                .clamp(-(c.start as i64), limit.saturating_sub(c.end) as i64)
                // A ramp stays in its place on the timeline, so it moves with the footage.
                .max(warp::first(&c.look).map_or(i64::MIN, |t| -(t as i64)));
            warp::shift(&mut c.look, d);
            c.start = c.start.saturating_add_signed(d);
            c.end = c.end.saturating_add_signed(d);
        }
    }
}

#[derive(Clone, Debug)]
pub enum Edit {
    Add(usize, u64),
    Insert(usize, u64),
    Paste(Vec<Clip>),
    Extract(u64, u64),
    Trim(u64, u64, u64),
    Split,
    Remove,
    Duplicate,
    Move(usize),
    Mute,
    Speed(f64),
    Replace(usize, u64, u64),
}

#[cfg(test)]
mod tests {
    use super::*;
    use Edit::*;

    #[test]
    fn trimmed_split_preserves_source_and_duration() {
        let mut t = Track::default();
        t.edit(Add(2, 9000)).unwrap();
        t.edit(Trim(1000, 6000, 9000)).unwrap();
        t.edit(Mute).unwrap();
        t.seek(1750);
        t.edit(Split).unwrap();
        assert_eq!(t.clips[0].end, 2750);
        let right = t.current().unwrap();
        assert_eq!((right.source, right.start, right.end, right.muted), (2, 2750, 6000, true));
        assert_eq!(t.duration(), 5000);
        assert_eq!(t.selected, 1);
        t.seek(u64::MAX);
        assert_eq!(t.source_time(), 6000);
    }

    #[test]
    fn a_ramp_survives_cuts_and_trims() {
        let mut t = Track::default();
        t.edit(Add(0, 10000)).unwrap();
        t.edit(Trim(1000, 7000, 10000)).unwrap();
        t.clips[0].look = serde_json::json!({"k": {"speed": [{"t": 2000, "v": 200}, {"t": 4000, "v": 40}, {"t": 6000, "v": 200}]}});
        let (whole, frame) = (t.duration(), t.clips[0].source_at(2000));
        t.seek(2000);
        t.edit(Split).unwrap();
        assert!(t.duration().abs_diff(whole) <= 1);
        assert_eq!(t.clips[1].start, frame);
        // Both sides of a rolled cut keep the total length.
        t.roll(0, 300, 10000);
        assert!(t.duration().abs_diff(whole) <= 2);
        assert_ne!(t.clips[0].end, frame);
        // Slipping shows other footage at the same speeds.
        t.slip(1, -200, 10000);
        assert!(t.duration().abs_diff(whole) <= 2);
        // A new length keeps the shape of the ramp.
        let c = &t.clips[1];
        let half = Clip { speed: c.speed_for(c.duration() / 2), ..c.clone() };
        assert!(half.duration().abs_diff(c.duration() / 2) <= 2);
    }

    #[test]
    fn invalid_edits_change_nothing() {
        let mut t = Track::default();
        t.edit(Add(0, 500)).unwrap();
        let before = t.clone();
        assert!(t.edit(Split).is_err());
        assert!(t.edit(Trim(500, 250, 500)).is_err());
        assert!(t.edit(Trim(0, 700, 500)).is_err());
        assert!(t.edit(Speed(99.)).is_err());
        assert!(t.edit(Extract(300, 300)).is_err());
        assert_eq!(t, before);
    }

    #[test]
    fn move_and_remove_keep_selection_valid() {
        let mut t = Track::default();
        t.edit(Add(0, 500)).unwrap();
        t.edit(Add(1, 800)).unwrap();
        t.edit(Move(0)).unwrap();
        t.seek(800);
        assert_eq!(t.current().unwrap().source, 0);
        t.edit(Remove).unwrap();
        t.edit(Remove).unwrap();
        assert_eq!(t, Track::default());
    }

    #[test]
    fn speed_changes_length_but_not_source_range() {
        let mut t = Track::default();
        t.edit(Add(0, 4000)).unwrap();
        t.seek(1000);
        t.edit(Speed(2.)).unwrap();
        assert_eq!(t.duration(), 2000);
        assert_eq!(t.source_time(), 1000);
        t.seek(500);
        t.edit(Split).unwrap();
        assert_eq!((t.clips[0].end, t.clips[1].start), (1000, 1000));
        assert_eq!(t.duration(), 2000);
    }

    #[test]
    fn insert_opens_the_clip_under_the_playhead() {
        let mut t = Track::default();
        t.edit(Add(0, 4000)).unwrap();
        t.seek(1500);
        t.edit(Insert(1, 1000)).unwrap();
        let order: Vec<_> = t.clips.iter().map(|c| c.source).collect();
        assert_eq!(order, [0, 1, 0]);
        assert_eq!(t.duration(), 5000);
        assert_eq!(t.position, 1500);
    }

    #[test]
    fn extract_removes_a_range_across_clips() {
        let mut t = Track::default();
        t.edit(Add(0, 2000)).unwrap();
        t.edit(Add(1, 2000)).unwrap();
        t.edit(Extract(1000, 3000)).unwrap();
        assert_eq!(t.duration(), 2000);
        assert_eq!((t.clips[0].end, t.clips[1].start), (1000, 1000));
    }

    #[test]
    fn edge_settings_stay_on_their_edge() {
        let mut t = Track::default();
        t.edit(Add(0, 4000)).unwrap();
        t.clips[0].look = serde_json::json!({"v":{"fadeIn":200,"fadeOut":300,"blur":4},"s":{"trans":"dissolve"}});
        t.seek(2000);
        t.edit(Split).unwrap();
        assert_eq!(t.clips[0].look, serde_json::json!({"v":{"fadeIn":200,"blur":4},"s":{"trans":"dissolve"}}));
        assert_eq!(t.clips[1].look, serde_json::json!({"v":{"fadeOut":300,"blur":4},"s":{}}));
    }

    #[test]
    fn roll_and_slip_keep_total_length_and_stay_in_bounds() {
        let mut t = Track::default();
        t.edit(Add(0, 4000)).unwrap();
        t.edit(Trim(500, 3000, 4000)).unwrap();
        t.edit(Add(1, 4000)).unwrap();
        t.edit(Trim(1000, 3000, 4000)).unwrap();
        let total = t.duration();
        t.roll(0, 700, 4000);
        assert_eq!((t.clips[0].end, t.clips[1].start), (3700, 1700));
        t.roll(0, 9000, 4000);
        assert_eq!((t.clips[0].end, t.clips[1].start), (4000, 2000));
        t.roll(0, -9000, 4000);
        assert_eq!(t.clips[1].start, 0);
        assert_eq!(t.duration(), total);
        t.slip(1, 99999, 4000);
        assert_eq!(t.clips[1].end, 4000);
        assert_eq!(t.duration(), total);
    }
}
