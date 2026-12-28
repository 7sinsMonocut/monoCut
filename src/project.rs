//! Portable, versioned document data. Asset bytes are stored once in the archive.
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    sync::atomic::{AtomicU64, Ordering},
};

pub const SCHEMA_VERSION: u32 = 1;
pub const MAX_ASSETS: usize = 10_000;
pub const MAX_CLIPS: usize = 100_000;
pub const MAX_TEXT_CUES: usize = 100_000;
pub const STILL_MS: u64 = 3_600_000;
pub const MAX_NAME: usize = 256;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Asset {
    pub id: String,
    pub name: String,
    /// Media role. Older project documents omit this and are treated as video.
    #[serde(default = "default_asset_kind")]
    pub kind: String,
    /// Canonical relative archive path such as media/a1.mp4.
    pub path: String,
    pub size: u64,
    pub sha256: String,
    pub duration_ms: u64,
}

fn default_asset_kind() -> String {
    "video".into()
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimelineMarker {
    pub id: String,
    pub at_ms: u64,
    pub label: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Clip {
    pub id: String,
    pub asset_id: String,
    pub in_ms: u64,
    pub out_ms: u64,
    #[serde(default)]
    pub muted: bool,
    #[serde(default = "default_speed", skip_serializing_if = "is_normal_speed")]
    pub speed: f64,
    /// Effects and keyframes, validated by the media layer.
    #[serde(default, skip_serializing_if = "serde_json::Value::is_null")]
    pub look: serde_json::Value,
}

pub fn default_speed() -> f64 {
    1.
}
pub fn is_normal_speed(speed: &f64) -> bool {
    *speed == 1.
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TextCue {
    pub id: String,
    pub text: String,
    pub start_ms: u64,
    pub end_ms: u64,
    #[serde(default = "default_cue_kind")]
    pub kind: String,
    #[serde(default = "default_font_size")]
    pub font_size: u16,
    #[serde(default)]
    pub font_family: String,
    #[serde(default = "default_position_x")]
    pub position_x: u8,
    #[serde(default = "default_position_y")]
    pub position_y: u8,
    #[serde(default = "default_width")]
    pub max_width: u8,
    #[serde(default = "default_alignment")]
    pub alignment: String,
    #[serde(default = "default_text_color")]
    pub color: String,
    #[serde(default = "default_true")]
    pub outline: bool,
    #[serde(default)]
    pub background: bool,
    #[serde(default, skip_serializing_if = "serde_json::Value::is_null")]
    pub look: serde_json::Value,
}

fn default_cue_kind() -> String {
    "subtitle".into()
}
fn default_font_size() -> u16 {
    32
}
fn default_position_x() -> u8 {
    50
}
fn default_position_y() -> u8 {
    84
}
fn default_width() -> u8 {
    90
}
fn default_alignment() -> String {
    "center".into()
}
fn default_text_color() -> String {
    "#ffffff".into()
}
fn default_true() -> bool {
    true
}

impl Clip {
    pub fn duration_ms(&self) -> u64 {
        crate::warp::span(&self.look, self.in_ms, self.out_ms, self.speed)
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub schema_version: u32,
    pub project_id: String,
    #[serde(default)]
    pub revision: u64,
    pub title: String,
    pub assets: Vec<Asset>,
    pub clips: Vec<Clip>,
    #[serde(default)]
    pub text_cues: Vec<TextCue>,
    #[serde(default)]
    pub export_settings: serde_json::Value,
    #[serde(default)]
    pub plugins: serde_json::Value,
}

impl Project {
    pub fn new(title: impl Into<String>) -> Self {
        Self {
            schema_version: SCHEMA_VERSION,
            project_id: fresh_id("project"),
            revision: 0,
            title: title.into(),
            assets: vec![],
            clips: vec![],
            text_cues: vec![],
            export_settings: serde_json::json!({}),
            plugins: serde_json::json!({}),
        }
    }

    pub fn duration_ms(&self) -> u64 {
        self.clips.iter().map(Clip::duration_ms).sum()
    }

    pub fn validate(&self) -> Result<(), String> {
        if self.schema_version != SCHEMA_VERSION {
            return Err(format!(
                "Unsupported project version {}.",
                self.schema_version
            ));
        }
        if self.project_id.is_empty() || self.project_id.len() > 128 {
            return Err("Invalid project ID.".into());
        }
        if self.title.trim().is_empty() || self.title.chars().count() > MAX_NAME {
            return Err("Project name must contain 1 to 256 characters.".into());
        }
        if self.assets.len() > MAX_ASSETS || self.clips.len() > MAX_CLIPS {
            return Err("Project exceeds supported asset or clip count.".into());
        }
        if self.text_cues.len() > MAX_TEXT_CUES {
            return Err("Project exceeds supported text cue count.".into());
        }
        let mut ids = HashSet::new();
        let mut paths = HashSet::new();
        for asset in &self.assets {
            if asset.id.is_empty() || !ids.insert(asset.id.as_str()) {
                return Err("Asset IDs must be present and unique.".into());
            }
            if !safe_archive_path(&asset.path) || !paths.insert(asset.path.as_str()) {
                return Err("Asset paths must be unique safe relative paths.".into());
            }
            if asset.size == 0
                || asset.sha256.len() != 64
                || !asset.sha256.bytes().all(|x| x.is_ascii_hexdigit())
            {
                return Err(format!("Asset {} has invalid size or SHA-256.", asset.id));
            }
            if !matches!(
                asset.kind.as_str(),
                "video" | "image" | "audio" | "overlay" | "font" | "model"
            ) {
                return Err(format!("Asset {} has an unsupported media kind.", asset.id));
            }
        }
        let assets: std::collections::HashMap<_, _> =
            self.assets.iter().map(|a| (a.id.as_str(), a)).collect();
        let mut clip_ids = HashSet::new();
        for clip in &self.clips {
            if clip.id.is_empty() || !clip_ids.insert(clip.id.as_str()) {
                return Err("Clip IDs must be present and unique.".into());
            }
            let asset = assets
                .get(clip.asset_id.as_str())
                .ok_or_else(|| format!("Clip {} refers to a missing asset.", clip.id))?;
            if asset.kind != "video" && asset.kind != "image" {
                return Err(format!("Clip {} must refer to a visual asset.", clip.id));
            }
            // Stills have no natural end, and older projects recorded five seconds.
            let limit = if asset.kind == "image" {
                asset.duration_ms.max(STILL_MS)
            } else {
                asset.duration_ms
            };
            if !(0.1..=16.).contains(&clip.speed)
                || !(clip.look.is_null() || clip.look.is_object())
            {
                return Err(format!("Clip {} has invalid speed or effects.", clip.id));
            }
            if clip.out_ms.saturating_sub(clip.in_ms) < 100 || clip.out_ms > limit {
                return Err(format!("Clip {} has an invalid source range.", clip.id));
            }
        }
        let mut cue_ids = HashSet::new();
        for cue in &self.text_cues {
            if cue.id.is_empty() || !cue_ids.insert(cue.id.as_str()) {
                return Err("Text cue IDs must be present and unique.".into());
            }
            if cue.text.trim().is_empty() || cue.text.chars().count() > 10_000 {
                return Err(format!(
                    "Text cue {} must contain 1 to 10000 characters.",
                    cue.id
                ));
            }
            if cue.end_ms <= cue.start_ms || cue.font_size == 0 || cue.font_size > 512 {
                return Err(format!(
                    "Text cue {} has invalid timing or font size.",
                    cue.id
                ));
            }
            if !matches!(cue.kind.as_str(), "title" | "subtitle") {
                return Err(format!("Text cue {} has an unsupported type.", cue.id));
            }
            if !matches!(
                cue.font_family.as_str(),
                "" | "sans-serif" | "serif" | "monospace" | "system-ui"
            ) && !cue.font_family.strip_prefix("mc-").is_some_and(|id| {
                assets.get(id).is_some_and(|a| a.kind == "font")
                    && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
            }) {
                return Err(format!(
                    "Text cue {} has an unsupported font family.",
                    cue.id
                ));
            }
            if !(cue.look.is_null() || cue.look.is_object()) {
                return Err(format!("Text cue {} has invalid effects.", cue.id));
            }
            if cue.position_x > 100
                || cue.position_y > 100
                || !(10..=100).contains(&cue.max_width)
                || !matches!(cue.alignment.as_str(), "left" | "center" | "right")
                || cue.color.len() != 7
                || !cue.color.starts_with('#')
                || !cue.color[1..].bytes().all(|b| b.is_ascii_hexdigit())
            {
                return Err(format!(
                    "Text cue {} has invalid layout or color settings.",
                    cue.id
                ));
            }
        }
        if !self.plugins.is_object() {
            return Err("Plugin data must be a JSON object.".into());
        }
        if let Some(markers) = self.plugins.get("markers") {
            let items: Vec<TimelineMarker> = serde_json::from_value(markers.clone())
                .map_err(|_| "Timeline markers are invalid.".to_string())?;
            if items.len() > 500 {
                return Err("Project exceeds supported timeline marker count.".into());
            }
            let mut marker_ids = HashSet::new();
            for marker in &items {
                if marker.id.is_empty()
                    || !marker_ids.insert(marker.id.as_str())
                    || marker.label.chars().count() > 80
                {
                    return Err("Invalid or duplicate timeline marker.".into());
                }
            }
        }
        if let Some(manga) = self.plugins.get("manga-recap") {
            let data: crate::manga::MangaProject = serde_json::from_value(manga.clone())
                .map_err(|_| "Manga Recap project data is invalid.".to_string())?;
            let assets: std::collections::HashMap<_, _> = self
                .assets
                .iter()
                .map(|asset| (asset.id.as_str(), (asset.kind.as_str(), asset.duration_ms)))
                .collect();
            data.validate(&assets)?;
        }
        Ok(())
    }

    pub fn asset(&self, id: &str) -> Option<&Asset> {
        self.assets.iter().find(|a| a.id == id)
    }
}

pub fn safe_archive_path(path: &str) -> bool {
    !path.is_empty()
        && path.len() <= 1024
        && !path.starts_with('/')
        && !path.contains('\\')
        && !path.contains(':')
        && path
            .split('/')
            .all(|c| !c.is_empty() && c != "." && c != "..")
}

pub fn fresh_id(prefix: &str) -> String {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    #[cfg(target_arch = "wasm32")]
    let nonce = (js_sys::Math::random() * u64::MAX as f64) as u64;
    #[cfg(not(target_arch = "wasm32"))]
    let nonce = {
        use std::time::{SystemTime, UNIX_EPOCH};
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos() as u64
    };
    format!(
        "{}-{:016x}-{:016x}",
        prefix,
        nonce,
        NEXT.fetch_add(1, Ordering::Relaxed)
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    fn demo() -> Project {
        let mut p = Project::new("Demo");
        p.assets.push(Asset {
            id: "asset-1".into(),
            name: "clip.mp4".into(),
            kind: "video".into(),
            path: "media/asset-1.mp4".into(),
            size: 1,
            sha256: "a".repeat(64),
            duration_ms: 6000,
        });
        p.clips.push(Clip {
            id: "clip-1".into(),
            asset_id: "asset-1".into(),
            in_ms: 1000,
            out_ms: 5000,
            muted: false,
            speed: 1.,
            look: serde_json::Value::Null,
        });
        p
    }
    #[test]
    fn validates_roundtrip_and_duration() {
        let p = demo();
        assert_eq!(p.duration_ms(), 4000);
        let q: Project = serde_json::from_str(&serde_json::to_string(&p).unwrap()).unwrap();
        assert_eq!(q, p);
        assert!(q.validate().is_ok());
    }
    #[test]
    fn speed_and_looks_are_optional_and_survive_a_roundtrip() {
        let mut p = demo();
        assert!(!serde_json::to_string(&p.clips).unwrap().contains("speed"));
        p.clips[0].speed = 2.;
        p.clips[0].look = serde_json::json!({"v":{"blur":4}});
        assert_eq!(p.duration_ms(), 2000);
        let q: Project = serde_json::from_str(&serde_json::to_string(&p).unwrap()).unwrap();
        assert_eq!(q, p);
        assert!(q.validate().is_ok());
        p.clips[0].speed = 0.;
        assert!(p.validate().is_err());
    }
    #[test]
    fn rejects_paths_and_dangling_ranges() {
        assert!(!safe_archive_path("../media/a.mp4"));
        assert!(!safe_archive_path("/media/a.mp4"));
        assert!(!safe_archive_path("media\\a.mp4"));
        let mut p = demo();
        p.clips[0].out_ms = 7000;
        assert!(p.validate().is_err());
        p = demo();
        p.clips[0].asset_id = "missing".into();
        assert!(p.validate().is_err());
    }
    #[test]
    fn rejects_duplicate_ids_and_future_schema() {
        let mut p = demo();
        p.clips.push(p.clips[0].clone());
        assert!(p.validate().is_err());
        p = demo();
        p.schema_version = 99;
        assert!(p.validate().is_err());
    }

    #[test]
    fn validates_markers_in_plugins() {
        let mut p = demo();
        p.plugins = serde_json::json!({
            "markers": [{ "id": "m1", "atMs": 500, "label": "Beat" }]
        });
        assert!(p.validate().is_ok());
        p.plugins = serde_json::json!({
            "markers": [
                { "id": "m1", "atMs": 500, "label": "A" },
                { "id": "m1", "atMs": 900, "label": "B" }
            ]
        });
        assert!(p.validate().is_err());
    }
}
