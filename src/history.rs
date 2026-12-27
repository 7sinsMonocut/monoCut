//! Whole-document undo. The document is compared after every action, so any
//! edit that changes it becomes undoable without its own bookkeeping.
use std::collections::VecDeque;

const LIMIT: usize = 100;
/// Repeated edits with the same tag inside this window become one step.
const MERGE_MS: f64 = 900.;

pub struct History<T> {
    current: T,
    past: VecDeque<T>,
    future: Vec<T>,
    tag: String,
    at: f64,
    held: bool,
}

impl<T: Default> Default for History<T> {
    fn default() -> Self {
        Self {
            current: T::default(),
            past: VecDeque::new(),
            future: vec![],
            tag: String::new(),
            at: f64::NEG_INFINITY,
            held: false,
        }
    }
}

impl<T: Clone + PartialEq> History<T> {
    pub fn reset(&mut self, now: T) {
        self.current = now;
        self.past.clear();
        self.future.clear();
        self.tag.clear();
    }

    pub fn current(&self) -> &T {
        &self.current
    }

    /// One press of the pointer is one step: a new press starts another, and a pause while
    /// holding does not split it.
    pub fn press(&mut self, down: bool) {
        self.held = down;
        if down {
            self.tag.clear();
        }
    }

    /// Record a finished edit. An empty tag never merges with its neighbour.
    pub fn commit(&mut self, now: T, tag: &str, at: f64) -> bool {
        if now == self.current {
            return false;
        }
        let merge = !tag.is_empty() && tag == self.tag && (self.held || at - self.at < MERGE_MS);
        let before = std::mem::replace(&mut self.current, now);
        if !merge {
            if self.past.len() == LIMIT {
                self.past.pop_front();
            }
            self.past.push_back(before);
        }
        self.future.clear();
        self.tag = tag.into();
        self.at = at;
        true
    }

    pub fn can_undo(&self) -> bool {
        !self.past.is_empty()
    }
    pub fn can_redo(&self) -> bool {
        !self.future.is_empty()
    }

    pub fn undo(&mut self) -> Option<T> {
        let prev = self.past.pop_back()?;
        self.future
            .push(std::mem::replace(&mut self.current, prev));
        self.tag.clear();
        Some(self.current.clone())
    }

    pub fn redo(&mut self) -> Option<T> {
        let next = self.future.pop()?;
        self.past
            .push_back(std::mem::replace(&mut self.current, next));
        self.tag.clear();
        Some(self.current.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn undo_redo_and_new_edit_clears_future() {
        let mut h = History::default();
        h.reset(0);
        assert!(!h.commit(0, "", 0.));
        h.commit(1, "", 0.);
        h.commit(2, "", 0.);
        assert_eq!(h.undo(), Some(1));
        assert_eq!(h.undo(), Some(0));
        assert_eq!(h.undo(), None);
        assert_eq!(h.redo(), Some(1));
        h.commit(9, "", 0.);
        assert!(!h.can_redo());
        assert_eq!(h.undo(), Some(1));
    }

    #[test]
    fn typing_merges_until_a_pause() {
        let mut h = History::default();
        h.reset(0);
        h.commit(1, "text", 0.);
        h.commit(2, "text", 100.);
        h.commit(3, "text", 5000.);
        assert_eq!(h.undo(), Some(2));
        assert_eq!(h.undo(), Some(0));
    }

    #[test]
    fn each_drag_is_one_step() {
        let mut h = History::default();
        h.reset(0);
        h.press(true);
        h.commit(1, "opacity", 0.);
        h.commit(2, "opacity", 5000.);
        h.press(false);
        // The last change of a drag can arrive just after the release.
        h.commit(3, "opacity", 5050.);
        h.press(true);
        h.commit(4, "opacity", 5200.);
        h.press(false);
        assert_eq!(h.undo(), Some(3));
        assert_eq!(h.undo(), Some(0));
    }

    #[test]
    fn history_is_bounded() {
        let mut h = History::default();
        h.reset(0);
        for i in 1..=500 {
            h.commit(i, "", 0.);
        }
        let mut n = 0;
        while h.undo().is_some() {
            n += 1;
        }
        assert_eq!(n, LIMIT);
    }
}
