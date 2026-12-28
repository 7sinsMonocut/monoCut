//! Keep overlays, captions and markers attached to the footage under them when
//! the primary track changes.
use crate::timeline::Clip;
use serde::{Deserialize, Serialize};

pub struct TimeMap<'a> {
    old: &'a [Clip],
    new: &'a [Clip],
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Attached {
    pub id: String,
    pub start: u64,
    pub from: u64,
    pub to: u64,
    #[serde(default = "crate::project::default_speed")]
    pub speed: f64,
    #[serde(default)]
    pub link: Option<String>,
    /// Keyframes of its speed, or null.
    #[serde(default)]
    pub ramp: serde_json::Value,
    /// Detached sound copies every trim of its picture.
    #[serde(default)]
    pub sync: bool,
}

fn starts(clips: &[Clip]) -> impl Iterator<Item = (u64, &Clip)> {
    clips.iter().scan(0, |at, c| {
        let start = *at;
        *at += c.duration();
        Some((start, c))
    })
}

impl<'a> TimeMap<'a> {
    pub fn new(old: &'a [Clip], new: &'a [Clip]) -> Self {
        Self { old, new }
    }

    /// Where the footage shown at `time` before the edit is now.
    /// None means that footage is gone or nothing was there.
    pub fn time(&self, time: u64) -> Option<u64> {
        let (start, clip) = starts(self.old).find(|(s, c)| time >= *s && time < s + c.duration())?;
        let source = clip.source_at(time - start);
        let place = |(s, c): (u64, &Clip)| s + c.time_of(source).round() as u64;
        let holds = |c: &Clip| c.source == clip.source && c.start <= source && source < c.end;
        starts(self.new)
            .find(|(_, c)| c.id == clip.id && holds(c))
            .map(place)
            .or_else(|| {
                starts(self.new)
                    .filter(|(_, c)| holds(c))
                    .map(place)
                    .min_by_key(|t| t.abs_diff(time))
            })
            .or_else(|| {
                // Trimmed past the anchor: stay at the nearest edge of the clip.
                starts(self.new).find(|(_, c)| c.id == clip.id).map(|(s, c)| {
                    if c.source != clip.source {
                        // Other footage in the same place: keep the distance to its start.
                        s + (time - start).min(c.duration().saturating_sub(1))
                    } else if source < c.start {
                        s
                    } else {
                        s + c.duration().saturating_sub(1)
                    }
                })
            })
    }

    /// New placement for a layer. `Err(())` asks the caller to remove it.
    #[allow(clippy::result_unit_err)]
    pub fn layer(&self, t: &Attached, ripple: bool) -> Result<Option<Attached>, ()> {
        let mut next = t.clone();
        if let Some(link) = &t.link {
            let now = starts(self.new).find(|(_, c)| &c.id == link);
            if t.sync {
                let Some((start, c)) = now else {
                    return if self.old.iter().any(|c| &c.id == link) {
                        Err(())
                    } else {
                        Ok(None)
                    };
                };
                next.start = start;
                next.from = c.start;
                next.to = c.end;
                next.speed = c.speed;
                next.ramp = c.look["k"]["speed"].clone();
            } else if let (Some((new, _)), Some((old, _))) =
                (now, starts(self.old).find(|(_, c)| &c.id == link))
            {
                next.start = (t.start + new).saturating_sub(old);
            }
        } else if ripple {
            next.start = self.time(t.start).unwrap_or(t.start);
        }
        Ok((next != *t).then_some(next))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::timeline::{Edit, Track};

    fn track() -> Track {
        let mut t = Track::default();
        t.edit(Edit::Add(0, 4000)).unwrap();
        t.edit(Edit::Add(1, 4000)).unwrap();
        t
    }
    fn layer(start: u64, link: Option<&str>, sync: bool) -> Attached {
        Attached {
            id: "l".into(),
            start,
            from: 0,
            to: 1000,
            speed: 1.,
            ramp: serde_json::Value::Null,
            link: link.map(Into::into),
            sync,
        }
    }

    #[test]
    fn overlays_stay_in_place_when_the_footage_is_replaced() {
        let old = track();
        let mut new = old.clone();
        new.select(1);
        new.edit(Edit::Replace(2, 0, 2000)).unwrap();
        let map = TimeMap::new(&old.clips, &new.clips);
        assert_eq!(map.time(4000), Some(4000));
        assert_eq!(map.time(4500), Some(4500));
        assert_eq!(map.time(7900), Some(5999));
        assert_eq!(map.time(1200), Some(1200));
    }

    #[test]
    fn overlays_stay_on_their_footage() {
        let old = track();
        let mut new = old.clone();
        new.select(0);
        new.edit(Edit::Trim(1000, 4000, 4000)).unwrap();
        let map = TimeMap::new(&old.clips, &new.clips);
        assert_eq!(map.time(5000), Some(4000));
        assert_eq!(map.time(2000), Some(1000));
        assert_eq!(map.time(500), Some(0));
        assert_eq!(map.time(9000), None);
        let moved = map.layer(&layer(5000, None, false), true).unwrap().unwrap();
        assert_eq!(moved.start, 4000);
        assert_eq!(map.layer(&layer(5000, None, false), false), Ok(None));
    }

    #[test]
    fn a_split_does_not_move_anything() {
        let old = track();
        let mut new = old.clone();
        new.seek(2000);
        new.edit(Edit::Split).unwrap();
        let map = TimeMap::new(&old.clips, &new.clips);
        for t in [0, 1999, 2000, 3999, 4000, 7999] {
            assert_eq!(map.time(t), Some(t));
        }
    }

    #[test]
    fn detached_sound_copies_trims_and_leaves_with_its_clip() {
        let old = track();
        let id = old.clips[1].id.clone();
        let mut new = old.clone();
        new.select(1);
        new.edit(Edit::Trim(500, 2500, 4000)).unwrap();
        new.edit(Edit::Move(0)).unwrap();
        let sound = layer(4000, Some(&id), true);
        let map = TimeMap::new(&old.clips, &new.clips);
        let next = map.layer(&sound, false).unwrap().unwrap();
        assert_eq!((next.start, next.from, next.to), (0, 500, 2500));
        new.edit(Edit::Remove).unwrap();
        let map = TimeMap::new(&old.clips, &new.clips);
        assert_eq!(map.layer(&sound, false), Err(()));
    }
}
