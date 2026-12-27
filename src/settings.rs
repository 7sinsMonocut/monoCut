use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub format: String,
    pub edge: u32,
    pub fps: u32,
    pub mbps: u32,
    pub step: u32,
    pub repeat: bool,
    pub eco: bool,
    #[serde(default)]
    pub plugins: BTreeMap<String, bool>,
    pub append: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            format: "webm".into(),
            edge: 1280,
            fps: 30,
            mbps: 3,
            step: 1,
            repeat: false,
            append: true,
            eco: false,
            plugins: BTreeMap::new(),
        }
    }
}

impl Settings {
    pub fn plugin_enabled(&self, id: &str) -> bool {
        self.plugins.get(id).copied().unwrap_or(false)
    }

    pub fn set_plugin_enabled(&mut self, id: &str, enabled: bool) {
        self.plugins.insert(id.to_string(), enabled);
    }

    pub fn valid(&self) -> bool {
        matches!(self.format.as_str(), "mp4" | "webm")
            && [854, 1280, 1920, 3840].contains(&self.edge)
            && [24, 25, 30, 60].contains(&self.fps)
            && [1, 3, 6, 12, 24].contains(&self.mbps)
            && [1, 5, 10].contains(&self.step)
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

    /// Preserve aspect ratio and even pixel dimensions, never upscale.
    pub fn dimensions(&self, w: u32, h: u32) -> (u32, u32) {
        let scale = (self.effective().edge as f64 / w.max(h) as f64).min(1.);
        let even = |n| ((n as f64 * scale / 2.).floor() as u32 * 2).max(2);
        (even(w), even(h))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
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
    fn plugin_permissions_default_off_and_are_stable_by_id() {
        let mut s = Settings::default();
        assert!(!s.plugin_enabled("agent-control"));
        s.set_plugin_enabled("agent-control", true);
        assert!(s.plugin_enabled("agent-control"));
        assert!(!s.plugin_enabled("future-plugin"));
    }
}
