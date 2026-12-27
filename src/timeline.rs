//! Single-track, non-destructive edits. Times are integer milliseconds.
//! Each clip owns the half-open interval [start, end) in its original file.
use crate::project::fresh_id;
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;

pub const MIN_CLIP: u64 = 100;
const HISTORY: usize = 64;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Clip {
    pub id: String,
    pub source: usize,
    pub start: u64,
    pub end: u64,
    pub muted: bool,
}

impl Clip {
    pub fn duration(&self) -> u64 {
        self.end - self.start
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

    pub fn source_time(&self) -> u64 {
        self.current()
            .map_or(0, |c| c.start + self.position - self.offset(self.selected))
    }

    pub fn can_split(&self) -> bool {
        self.current().is_some_and(|c| {
            let t = self.source_time();
            t - c.start >= MIN_CLIP && c.end - t >= MIN_CLIP
        })
    }

    pub fn seek(&mut self, time: u64) {
        self.position = time.min(self.duration());
        let mut end = 0;
        self.selected = self
            .clips
            .iter()
            .position(|c| {
                end += c.duration();
                time < end
            })
            .unwrap_or(self.clips.len().saturating_sub(1));
    }

    pub fn select(&mut self, index: usize) {
        if index < self.clips.len() {
            self.selected = index;
            self.position = self.offset(index);
        }
    }

    fn apply(&mut self, edit: Edit) -> Result<(), &'static str> {
        let i = self.selected;
        if let Edit::Add(source, end) = edit {
            if end < MIN_CLIP {
                return Err("Clips must be at least 0.1 seconds long.");
            }
            self.clips.push(Clip {
                id: fresh_id("clip"),
                source,
                start: 0,
                end,
                muted: false,
            });
            self.select(self.clips.len() - 1);
            return Ok(());
        }
        let c = self.current().ok_or("Add a clip first.")?;
        match edit {
            Edit::Split if self.can_split() => {
                let t = self.source_time();
                self.clips[i].end = t;
                self.clips.insert(
                    i + 1,
                    Clip {
                        id: fresh_id("clip"),
                        start: t,
                        ..c
                    },
                );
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
            _ => return Err("Invalid edit."),
        }
        Ok(())
    }
}

#[derive(Clone, Copy, Debug)]
pub enum Edit {
    Add(usize, u64),
    Trim(u64, u64, u64),
    Split,
    Remove,
    Duplicate,
    Move(usize),
    Mute,
}

#[derive(Default)]
pub struct Editor {
    pub track: Track,
    past: VecDeque<Track>,
    future: Vec<Track>,
}

impl Editor {
    pub fn replace_track(&mut self, track: Track) {
        self.track = track;
        self.past.clear();
        self.future.clear();
    }

    /// Commit a sequence of live pointer updates as one undoable edit.
    pub fn commit_live_edit(&mut self, before: Track) {
        if self.track != before {
            if self.past.len() == HISTORY {
                self.past.pop_front();
            }
            self.past.push_back(before);
            self.future.clear();
        }
    }

    pub fn edit(&mut self, edit: Edit) -> Result<(), &'static str> {
        let before = self.track.clone();
        self.track.apply(edit)?;
        if self.track != before {
            if self.past.len() == HISTORY {
                self.past.pop_front();
            }
            self.past.push_back(before);
            self.future.clear();
        }
        Ok(())
    }

    pub fn can_undo(&self) -> bool {
        !self.past.is_empty()
    }
    pub fn can_redo(&self) -> bool {
        !self.future.is_empty()
    }

    pub fn undo(&mut self) {
        if let Some(prev) = self.past.pop_back() {
            self.future.push(std::mem::replace(&mut self.track, prev));
        }
    }

    pub fn redo(&mut self) {
        if let Some(next) = self.future.pop() {
            self.past
                .push_back(std::mem::replace(&mut self.track, next));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use Edit::*;

    #[test]
    fn trimmed_split_preserves_source_and_duration() {
        let mut e = Editor::default();
        e.edit(Add(2, 9000)).unwrap();
        e.edit(Trim(1000, 6000, 9000)).unwrap();
        e.edit(Mute).unwrap();
        e.track.seek(1750);
        e.edit(Split).unwrap();
        assert_eq!(e.track.clips[0].end, 2750);
        assert_eq!(
            e.track.current(),
            Some(Clip {
                id: e.track.current().unwrap().id,
                source: 2,
                start: 2750,
                end: 6000,
                muted: true
            })
        );
        assert_eq!(e.track.duration(), 5000);
        assert_eq!(e.track.selected, 1);
        e.track.seek(u64::MAX);
        assert_eq!(e.track.source_time(), 6000);
    }

    #[test]
    fn invalid_edits_preserve_redo() {
        let mut e = Editor::default();
        e.edit(Add(0, 500)).unwrap();
        e.edit(Duplicate).unwrap();
        e.undo();
        assert!(e.edit(Split).is_err());
        assert!(e.edit(Trim(500, 250, 500)).is_err());
        assert!(e.edit(Trim(0, 700, 500)).is_err());
        assert!(e.can_redo());
        e.redo();
        e.undo();
        e.edit(Mute).unwrap();
        assert!(!e.can_redo());
    }

    #[test]
    fn move_and_remove_keep_selection_valid() {
        let mut e = Editor::default();
        e.edit(Add(0, 500)).unwrap();
        e.edit(Add(1, 800)).unwrap();
        e.edit(Move(0)).unwrap();
        e.track.seek(800);
        assert_eq!(e.track.current().unwrap().source, 0);
        e.edit(Remove).unwrap();
        e.edit(Remove).unwrap();
        assert_eq!(e.track, Track::default());
        e.undo();
        assert_eq!(e.track.duration(), 800);
    }

    #[test]
    fn history_is_bounded() {
        let mut e = Editor::default();
        e.edit(Add(0, 500)).unwrap();
        for _ in 0..100 {
            e.edit(Mute).unwrap();
        }
        for _ in 0..100 {
            e.undo();
        }
        assert_eq!(e.track.duration(), 500);
        assert!(!e.can_undo());
    }
}
