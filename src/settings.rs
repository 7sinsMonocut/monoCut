use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub format: String,
    /// For MP4: hevc, prores or dnxhr where the desktop program can make them. Everywhere else it stays an MP4.
    pub movie: String,
    pub edge: u32,
    pub fps: u32,
    pub mbps: u32,
    pub step: u32,
    pub repeat: bool,
    pub eco: bool,
    #[serde(default)]
    pub plugins: BTreeMap<String, bool>,
    pub append: bool,
    /// Keep a copy of the open project in this browser.
    pub autosave: bool,
    /// Output frame: source, or a fixed ratio such as 9:16.
    pub frame: String,
    /// "mono" for a gray interface, anything else for the usual colors.
    pub colors: String,
    /// "premiere" for the keys of Premiere Pro, anything else for the usual ones.
    pub keys: String,
    /// The person's own keys: command to keys.
    pub own_keys: BTreeMap<String, String>,
    /// Arrangement of the panels, empty for editing.
    pub workspace: String,
}

/// Belong to the device and never to a project.
pub const DEVICE: &[&str] = &["plugins", "colors", "keys", "own_keys", "workspace"];

pub const FRAMES: &[(&str, u32, u32)] = &[
    ("source", 0, 0),
    ("16:9", 1920, 1080),
    ("9:16", 1080, 1920),
    ("1:1", 1080, 1080),
    ("4:5", 1080, 1350),
    ("4:3", 1440, 1080),
    ("21:9", 2520, 1080),
];

/// A frame of any size, written as "2048x858".
pub fn own_frame(name: &str) -> Option<(u32, u32)> {
    let (w, h) = name.split_once('x')?;
    let size = |n: &str| n.parse::<u32>().ok().filter(|n| (16..=8192).contains(n));
    Some((size(w)?, size(h)?))
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            format: "webm".into(),
            movie: String::new(),
            edge: 1280,
            fps: 30,
            mbps: 3,
            step: 1,
            repeat: false,
            append: true,
            autosave: true,
            eco: false,
            plugins: BTreeMap::new(),
            frame: "source".into(),
            colors: String::new(),
            keys: String::new(),
            own_keys: BTreeMap::new(),
            workspace: String::new(),
        }
    }
}

#[cfg(target_arch = "wasm32")]
use crate::browser::can_make;
/// Tests run without a browser, which makes none of the special kinds.
#[cfg(not(target_arch = "wasm32"))]
fn can_make(_: &str) -> bool {
    false
}

impl Settings {
    pub fn plugin_enabled(&self, id: &str) -> bool {
        self.plugins.get(id).copied().unwrap_or(false)
    }

    pub fn set_plugin_enabled(&mut self, id: &str, enabled: bool) {
        self.plugins.insert(id.to_string(), enabled);
    }

    /// The settings of a project, with what belongs to this device kept.
    pub fn on_device(self, device: &Self) -> Self {
        Self {
            plugins: device.plugins.clone(),
            colors: device.colors.clone(),
            keys: device.keys.clone(),
            own_keys: device.own_keys.clone(),
            workspace: device.workspace.clone(),
            ..self
        }
    }

    pub fn keymap(&self) -> crate::keys::Keymap {
        crate::keys::Keymap { set: self.keys.clone(), own: self.own_keys.clone() }
    }

    pub fn valid(&self) -> bool {
        matches!(self.format.as_str(), "mp4" | "webm" | "wav" | "gif")
            && matches!(self.movie.as_str(), "" | "hevc" | "prores" | "dnxhr")
            && (own_frame(&self.frame).is_some() || FRAMES.iter().any(|f| f.0 == self.frame))
            && [854, 1280, 1920, 2560, 3840].contains(&self.edge)
            && [24, 25, 30, 48, 60].contains(&self.fps)
            && [1, 3, 6, 12, 24, 50].contains(&self.mbps)
            && [1, 5, 10].contains(&self.step)
    }

    /// The special kind of video that is made, or nothing.
    pub fn kind(&self) -> &str {
        if self.format == "mp4" && !self.movie.is_empty() && can_make(&self.movie) { &self.movie } else { "" }
    }

    pub fn ending(&self) -> &str {
        if matches!(self.kind(), "prores" | "dnxhr") { "mov" } else { &self.format }
    }

    /// A bitrate that keeps this size clean, in Mbps.
    fn enough(edge: u32) -> u32 {
        match edge {
            0..=1280 => 3,
            1281..=1920 => 6,
            1921..=2560 => 12,
            _ => 24,
        }
    }

    /// Change the size. The bitrate goes along, unless a higher one was chosen by hand.
    pub fn resize(&mut self, edge: u32) {
        if self.mbps <= Self::enough(self.edge) {
            self.mbps = Self::enough(edge);
        }
        self.edge = edge;
    }

    /// Keep manual values intact for when low-power mode is turned off.
    pub fn effective(&self) -> Self {
        if self.eco {
            Self {
                edge: 854,
                fps: 24,
                mbps: 1,
                ..self.clone()
            }
        } else {
            self.clone()
        }
    }

    /// Source size, or a fixed frame large enough to hold it.
    pub fn frame_size(&self, w: u32, h: u32) -> (u32, u32) {
        if let Some(own) = own_frame(&self.frame) {
            return own;
        }
        let Some((_, fw, fh)) = FRAMES.iter().find(|f| f.0 == self.frame && f.1 > 0) else {
            return (w, h);
        };
        let scale = (w.max(h) as f64 / *fw.max(fh) as f64).max(1.);
        (
            (*fw as f64 * scale).round() as u32,
            (*fh as f64 * scale).round() as u32,
        )
    }

    /// The clip that decides the size: the first one gives its own shape,
    /// but in a fixed frame a small first picture must not hold back the rest.
    pub fn source_size(&self, clips: impl Iterator<Item = (u32, u32)>) -> Option<(u32, u32)> {
        let mut clips = clips;
        let first = clips.next()?;
        if !FRAMES.iter().any(|f| f.0 == self.frame && f.1 > 0) {
            return Some(first);
        }
        Some(clips.fold(first, |a, b| {
            if b.0.max(b.1) > a.0.max(a.1) {
                b
            } else {
                a
            }
        }))
    }

    /// Preserve aspect ratio and even pixel dimensions, never upscale.
    pub fn dimensions(&self, w: u32, h: u32) -> (u32, u32) {
        let scale = (self.effective().edge as f64 / w.max(h) as f64).min(1.);
        // A little slack, so a rounded frame gives 1440 lines and not 1438.
        let even = |n| ((n as f64 * scale / 2. + 0.2).floor() as u32 * 2).max(2);
        (even(w), even(h))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_larger_size_brings_its_bitrate() {
        let mut s = Settings::default();
        s.resize(3840);
        assert_eq!((s.edge, s.mbps), (3840, 24));
        s.resize(1920);
        assert_eq!(s.mbps, 6);
        s.mbps = 50;
        s.resize(3840);
        assert_eq!(s.mbps, 50);
        assert!(s.valid());
    }

    #[test]
    fn low_power_reduces_work() {
        let s = Settings {
            eco: true,
            ..Settings::default()
        };
        assert_eq!(s.dimensions(1920, 1080), (854, 480));
        assert_eq!(s.effective().fps, 24);
        assert_eq!(s.effective().mbps, 1);
        assert_eq!(s.edge, 1280);
    }
    #[test]
    fn defaults_and_dimensions() {
        let s: Settings = serde_json::from_str("{}").unwrap();
        assert!(s.valid());
        assert_eq!(s.dimensions(1080, 1920), (720, 1280));
        assert_eq!(s.dimensions(641, 481), (640, 480));
        assert!(!Settings { fps: 0, ..s }.valid());
    }

    #[test]
    fn a_small_first_clip_keeps_the_size_of_a_fixed_frame() {
        let mut s = Settings::default();
        let clips = || [(500, 900), (2400, 1600), (640, 480)].into_iter();
        assert_eq!(s.source_size(clips()), Some((500, 900)));
        s.frame = "16:9".into();
        s.edge = 2560;
        assert_eq!(s.source_size(clips()), Some((2400, 1600)));
        assert_eq!(s.source_size([].into_iter()), None);
        let (w, h) = s.source_size(clips()).unwrap();
        let (w, h) = s.frame_size(w, h);
        assert_eq!(s.dimensions(w, h), (2400, 1350));
        let (w, h) = s.frame_size(4134, 900);
        assert_eq!(s.dimensions(w, h), (2560, 1440));
    }

    #[test]
    fn fixed_frames_keep_source_detail() {
        let mut s = Settings::default();
        assert_eq!(s.frame_size(640, 360), (640, 360));
        s.frame = "9:16".into();
        assert!(s.valid());
        assert_eq!(s.frame_size(1920, 1080), (1080, 1920));
        assert_eq!(s.frame_size(3840, 2160), (2160, 3840));
        s.frame = "7:3".into();
        assert!(!s.valid());
        // Any size of its own, as other editors have it.
        s.frame = "2048x858".into();
        assert!(s.valid());
        assert_eq!(s.frame_size(640, 360), (2048, 858));
        s.frame = "2048x9".into();
        assert!(!s.valid());
    }

    #[test]
    fn plugin_permissions_default_off_and_are_stable_by_id() {
        let mut s = Settings::default();
        assert!(!s.plugin_enabled("agent-control"));
        s.set_plugin_enabled("agent-control", true);
        assert!(s.plugin_enabled("agent-control"));
        assert!(!s.plugin_enabled("future-plugin"));
    }
}
