//! Portable data for the optional Manga Recap plugin.
//!
//! Pages remain image assets; panels and compositions refer to normalized
//! coordinates so projects scale cleanly across preview and export sizes.
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

pub const DATA_VERSION: u32 = 1;
pub const MAX_PAGES: usize = 10_000;
pub const MAX_PANELS: usize = 100_000;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MangaProject {
    pub schema_version: u32,
    #[serde(default)]
    pub chapters: Vec<Chapter>,
    #[serde(default)]
    pub pages: Vec<Page>,
    #[serde(default)]
    pub panels: Vec<Panel>,
    #[serde(default)]
    pub narration: Vec<NarrationCue>,
    #[serde(default)]
    pub keyframes: Vec<FocusKeyframe>,
    #[serde(default)]
    pub source_view: String,
    #[serde(default = "default_true")]
    pub source_visible: bool,
    #[serde(default)]
    pub composition: Composition,
    #[serde(default)]
    pub detection: DetectionSettings,
}

fn default_true() -> bool { true }

impl Default for MangaProject {
    fn default() -> Self {
        Self {
            schema_version: DATA_VERSION,
            chapters: vec![],
            pages: vec![],
            panels: vec![],
            narration: vec![],
            keyframes: vec![],
            source_view: "strip".into(),
            source_visible: true,
            composition: Composition::default(),
            detection: DetectionSettings::default(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Chapter {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub provider: String,
    #[serde(default)]
    pub source_url: String,
    #[serde(default)]
    pub language: String,
    #[serde(default = "default_reading_order")]
    pub reading_order: String,
    #[serde(default)]
    pub page_ids: Vec<String>,
    /// Story notes, skip reasons and upload texts from the recap workspace.
    #[serde(default, skip_serializing_if = "serde_json::Value::is_null")]
    pub memory: serde_json::Value,
}

fn default_reading_order() -> String { "top-to-bottom".into() }

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Page {
    pub id: String,
    pub chapter_id: String,
    pub asset_id: String,
    pub order: u32,
    pub width: u32,
    pub height: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Point {
    pub x: f32,
    pub y: f32,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Panel {
    pub id: String,
    pub page_id: String,
    pub order: u32,
    pub polygon: Vec<Point>,
    #[serde(default = "default_crop")]
    pub crop_shape: String,
    #[serde(default = "default_panel_state")]
    pub state: String,
    #[serde(default)]
    pub confidence: Option<f32>,
}

fn default_crop() -> String { "rectangle".into() }
fn default_panel_state() -> String { "suggested".into() }

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NarrationCue {
    pub id: String,
    pub panel_ids: Vec<String>,
    pub text: String,
    #[serde(default)]
    pub speaker: String,
    #[serde(default)]
    pub start_ms: Option<u64>,
    #[serde(default)]
    pub end_ms: Option<u64>,
    #[serde(default)]
    pub locked: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FocusKeyframe {
    pub id: String,
    pub panel_id: String,
    pub at_ms: u64,
    pub center_x: f32,
    pub center_y: f32,
    #[serde(default = "default_scale")]
    pub scale: f32,
    #[serde(default)]
    pub hold_ms: u64,
    #[serde(default = "default_easing")]
    pub easing: String,
}

fn default_scale() -> f32 { 1.0 }
fn default_easing() -> String { "ease-in-out".into() }

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Composition {
    #[serde(default = "default_layout")]
    pub layout: String,
    #[serde(default = "default_true")]
    pub blur_background: bool,
    #[serde(default = "default_blur")]
    pub blur_radius: f32,
    #[serde(default = "default_true")]
    pub shadow: bool,
    #[serde(default = "default_duration")]
    pub panel_duration_ms: u64,
    #[serde(default = "default_aspect")]
    pub aspect_ratio: String,
}

fn default_layout() -> String { "focus-card".into() }
fn default_blur() -> f32 { 18.0 }
fn default_duration() -> u64 { 3500 }
fn default_aspect() -> String { "landscape".into() }

impl Default for Composition {
    fn default() -> Self {
        Self { layout: default_layout(), blur_background: true, blur_radius: default_blur(), shadow: true, panel_duration_ms: default_duration(), aspect_ratio: default_aspect() }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectionSettings {
    #[serde(default = "default_gap")]
    pub minimum_gutter_px: u32,
    #[serde(default = "default_brightness")]
    pub gutter_brightness: f32,
}

fn default_gap() -> u32 { 12 }
fn default_brightness() -> f32 { 0.92 }

impl Default for DetectionSettings {
    fn default() -> Self { Self { minimum_gutter_px: default_gap(), gutter_brightness: default_brightness() } }
}

impl MangaProject {
    pub fn validate(&self, assets: &HashMap<&str, (&str, u64)>) -> Result<(), String> {
        if self.schema_version != DATA_VERSION { return Err("Unsupported Manga Recap data version.".into()); }
        if self.pages.len() > MAX_PAGES || self.panels.len() > MAX_PANELS { return Err("Manga project exceeds supported page or panel count.".into()); }
        if !matches!(self.source_view.as_str(), "strip" | "pages" | "cards") { return Err("Unsupported manga source view.".into()); }
        if !matches!(self.composition.layout.as_str(), "scroll" | "focus-card" | "free")
            || !self.composition.blur_radius.is_finite() || !(0.0..=128.0).contains(&self.composition.blur_radius)
            || !(100..=600_000).contains(&self.composition.panel_duration_ms)
            || !matches!(self.composition.aspect_ratio.as_str(), "landscape" | "portrait" | "square") {
            return Err("Invalid manga composition settings.".into());
        }
        if self.detection.minimum_gutter_px > 10_000 || !self.detection.gutter_brightness.is_finite()
            || !(0.0..=1.0).contains(&self.detection.gutter_brightness) {
            return Err("Invalid panel detection settings.".into());
        }

        let mut ids = HashSet::new();
        let mut chapter_ids = HashSet::new();
        for chapter in &self.chapters {
            if chapter.id.is_empty() || !ids.insert(chapter.id.as_str()) || chapter.title.chars().count() > 256
                || !matches!(chapter.provider.as_str(), "" | "mangadex" | "asura-scans" | "comix" | "local")
                || !matches!(chapter.reading_order.as_str(), "top-to-bottom" | "right-to-left" | "left-to-right") {
                return Err("Invalid or duplicate manga chapter.".into());
            }
            chapter_ids.insert(chapter.id.as_str());
        }
        let mut page_ids = HashSet::new();
        for page in &self.pages {
            let Some((kind, _)) = assets.get(page.asset_id.as_str()) else { return Err("Manga page refers to a missing image asset.".into()); };
            if *kind != "image" || page.width == 0 || page.height == 0 || !chapter_ids.contains(page.chapter_id.as_str())
                || page.id.is_empty() || !ids.insert(page.id.as_str()) || !page_ids.insert(page.id.as_str()) {
                return Err("Invalid manga page or image asset.".into());
            }
        }
        for chapter in &self.chapters {
            let mut seen = HashSet::new();
            let mut orders = HashSet::new();
            for id in &chapter.page_ids {
                let Some(page)=self.pages.iter().find(|p|p.id==*id&&p.chapter_id==chapter.id) else {
                    return Err("Chapter page order contains an invalid page reference.".into());
                };
                if !page_ids.contains(id.as_str()) || !seen.insert(id.as_str()) || !orders.insert(page.order) {
                    return Err("Chapter page order contains a duplicate or invalid page.".into());
                }
            }
            if self.pages.iter().any(|page|page.chapter_id==chapter.id&&!seen.contains(page.id.as_str())) {
                return Err("A manga page is missing from its chapter order.".into());
            }
        }

        let mut panel_ids = HashSet::new();
        for panel in &self.panels {
            if panel.id.is_empty() || !ids.insert(panel.id.as_str()) || !panel_ids.insert(panel.id.as_str())
                || !page_ids.contains(panel.page_id.as_str()) || panel.polygon.len() < 3 || panel.polygon.len() > 64
                || !matches!(panel.crop_shape.as_str(), "rectangle" | "square" | "circle" | "polygon")
                || !matches!(panel.state.as_str(), "suggested" | "approved" | "skipped")
                || panel.confidence.is_some_and(|c| !c.is_finite() || !(0.0..=1.0).contains(&c))
                || panel.polygon.iter().any(|p| !p.x.is_finite() || !p.y.is_finite() || !(0.0..=1.0).contains(&p.x) || !(0.0..=1.0).contains(&p.y)) {
                return Err("Invalid manga panel geometry or page reference.".into());
            }
        }
        for cue in &self.narration {
            if cue.id.is_empty() || !ids.insert(cue.id.as_str()) || cue.text.trim().is_empty() || cue.text.chars().count() > 10_000
                || cue.panel_ids.is_empty() || cue.panel_ids.iter().any(|id| !panel_ids.contains(id.as_str()))
                || cue.start_ms.zip(cue.end_ms).is_some_and(|(a,b)| b <= a) {
                return Err("Invalid manga narration cue.".into());
            }
        }
        for keyframe in &self.keyframes {
            if keyframe.id.is_empty() || !ids.insert(keyframe.id.as_str()) || !panel_ids.contains(keyframe.panel_id.as_str())
                || !keyframe.center_x.is_finite() || !(0.0..=1.0).contains(&keyframe.center_x)
                || !keyframe.center_y.is_finite() || !(0.0..=1.0).contains(&keyframe.center_y)
                || !keyframe.scale.is_finite() || !(0.25..=8.0).contains(&keyframe.scale)
                || keyframe.hold_ms > 600_000 || !matches!(keyframe.easing.as_str(), "linear" | "ease-in-out" | "ease-out") {
                return Err("Invalid manga focus keyframe.".into());
            }
        }
        Ok(())
    }
}

/// Turn a low-resolution row scan into editable panel-band suggestions.
/// `content[row]` is true when the row is not a likely blank gutter.
pub fn suggest_vertical_bands(content: &[bool], minimum_gutter_rows: usize, max_panels: usize) -> Vec<(f32, f32)> {
    if content.is_empty() || max_panels == 0 { return vec![]; }
    let mut bands = Vec::new();
    let mut start = None;
    let mut gap = 0usize;
    for (row, has_content) in content.iter().copied().enumerate() {
        if has_content {
            if let Some(begin) = start {
                if gap >= minimum_gutter_rows.max(1) {
                    let end = row - gap;
                    bands.push((begin as f32 / content.len() as f32, end as f32 / content.len() as f32));
                    start = Some(row);
                }
            } else {
                start = Some(row);
            }
            gap = 0;
        } else if start.is_some() {
            gap += 1;
        }
    }
    if let Some(begin) = start {
        let end = content.len() - gap;
        if end > begin { bands.push((begin as f32 / content.len() as f32, end as f32 / content.len() as f32)); }
    }
    if bands.len() > max_panels { bands.truncate(max_panels); }
    bands
}
