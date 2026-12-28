//! Commands, events from the media side and pointer edits on the timeline.
use crate::{
    app::{App, Clipboard, Drag, DragMode, Msg, Panel, Selection, Target, LANE},
    browser,
    project::{fresh_id, TextCue, TimelineMarker},
    settings::Settings,
    timeline::{Clip, Edit, MIN_CLIP},
    warp,
};
use serde::Deserialize;
use serde_json::{json, Value};
use yew::prelude::*;

#[derive(Clone, Default, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct LayerItem {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub track_id: String,
    pub asset: String,
    /// Name of a generated shape, or empty for media.
    pub shape: String,
    pub start: u64,
    pub end: u64,
    pub from: u64,
    pub to: u64,
    pub limit: u64,
    pub speed: f64,
    /// Keyframes of its speed, or null.
    pub ramp: serde_json::Value,
    pub lane: i64,
    pub still: bool,
    pub muted: bool,
    pub solo: bool,
    pub hidden: bool,
    pub locked: bool,
    /// Chosen timeline color, or empty.
    pub label: String,
    pub keys: Vec<u64>,
}

#[derive(Clone, Default, Debug, Deserialize)]
#[serde(default)]
pub struct TrackFlagView {
    pub muted: bool,
    pub solo: bool,
    pub hidden: bool,
}

#[derive(Default, Debug, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Summary {
    pub items: Vec<LayerItem>,
    pub flags: std::collections::BTreeMap<String, TrackFlagView>,
    pub video_tracks: usize,
    pub audio_tracks: usize,
}

/// A look that keeps the label color of another one: the color marks an item, it is no effect.
fn labelled(mut look: Value, owner: &Value) -> Value {
    let label = owner["s"]["label"].as_str().unwrap_or_default();
    if let Some(s) = look.get_mut("s").and_then(Value::as_object_mut) {
        s.remove("label");
    }
    if !label.is_empty() {
        if !look.is_object() {
            look = json!({});
        }
        look["s"]["label"] = label.into();
    }
    plain(look)
}

/// Speed that fits a piece of the source into a length on the timeline.
fn stretched(source: f64, length: u64) -> f64 {
    let speed = (source / length as f64).clamp(0.1, 16.);
    (speed * 1000.).round() / 1000.
}

/// Open the file dialog of a hidden input.
fn press(input: &yew::NodeRef) {
    if let Some(input) = input.cast::<web_sys::HtmlElement>() {
        input.click();
    }
}

pub fn new_cue(text: &str, kind: &str, start_ms: u64, length: u64) -> TextCue {
    let title = kind == "title";
    TextCue {
        id: fresh_id("cue"),
        text: text.into(),
        start_ms,
        end_ms: start_ms.saturating_add(length.max(1)),
        kind: kind.into(),
        font_size: if title { 56 } else { 32 },
        font_family: "sans-serif".into(),
        position_x: 50,
        position_y: if title { 40 } else { 84 },
        max_width: 90,
        alignment: "center".into(),
        color: "#ffffff".into(),
        outline: true,
        background: false,
        look: Value::Null,
    }
}

/// A clip as the media side describes it. `source` indexes the sent sources.
#[derive(Deserialize)]
struct NewClip {
    #[serde(default)]
    source: usize,
    start: u64,
    end: u64,
    #[serde(default)]
    muted: bool,
    #[serde(default = "crate::project::default_speed")]
    speed: f64,
    #[serde(default)]
    look: Value,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct NewTimeline {
    #[serde(default)]
    sources: Vec<browser::Source>,
    #[serde(default)]
    clips: Vec<NewClip>,
    #[serde(default)]
    cues: Vec<TextCue>,
    #[serde(default)]
    markers: Vec<TimelineMarker>,
    #[serde(default)]
    replace: bool,
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    frame: Option<String>,
}

#[derive(Deserialize)]
struct ClipPatch {
    id: String,
    #[serde(default)]
    tag: String,
    start: Option<u64>,
    end: Option<u64>,
    speed: Option<f64>,
    muted: Option<bool>,
    look: Option<Value>,
}

#[derive(Deserialize)]
struct CuePatch {
    cue: TextCue,
    #[serde(default)]
    tag: String,
}

#[derive(Deserialize)]
struct SourceEvent {
    source: browser::Source,
    #[serde(default)]
    insert: bool,
    /// Put it at the end of the main track.
    #[serde(default)]
    append: bool,
    /// Replace this clip with the new source.
    #[serde(default)]
    replace: Option<String>,
    /// The new source stands in for the old one: same length, speed and look, without sound.
    #[serde(default)]
    keep: bool,
    /// What changes on the clip when it stays the same clip with other footage.
    #[serde(default)]
    swap: Option<Swap>,
    /// The part of the source that is shown, when it is not all of it.
    #[serde(default)]
    part: Option<(u64, u64)>,
}

#[derive(Deserialize)]
struct Swap {
    speed: Option<f64>,
    look: Option<Value>,
}

/// Short message that clears itself.
fn say(text: &str) {
    browser::action("toast", &json!(text).to_string());
}

/// An empty look is the same as none, so it never becomes an undo step.
fn plain(look: Value) -> Value {
    match look.as_object() {
        Some(map) if map.is_empty() => Value::Null,
        _ => look,
    }
}

impl App {
    /// Move the playhead. Without footage the overlays and captions set the length.
    pub fn go(&mut self, time: u64) {
        let time = time.min(self.duration());
        if self.track.clips.is_empty() {
            self.track.position = time;
        } else {
            self.track.seek(time);
        }
    }

    pub fn cut_edit(&mut self, edit: Edit) {
        self.error.clear();
        self.selection = Selection::Clip;
        if let Err(e) = self.track.edit(edit) {
            self.error = e.into();
        }
        self.playing = false;
        self.sync();
    }

    fn layer(&self) -> Option<LayerItem> {
        match &self.selection {
            Selection::Layer(id) => self.summary().items.into_iter().find(|t| &t.id == id),
            _ => None,
        }
    }

    fn set_look(&mut self, look: Value) {
        match self.selection.clone() {
            Selection::None => {}
            Selection::Clip => {
                if let Some(c) = self.track.clips.get_mut(self.track.selected) {
                    c.look = look;
                }
            }
            Selection::Cue(id) => {
                if let Some(c) = self.text_cues.iter_mut().find(|c| c.id == id) {
                    c.look = look;
                }
            }
            Selection::Layer(id) => self.patch(&id, json!({ "look": look })),
        }
    }

    fn patch(&self, id: &str, value: Value) {
        browser::layer_op("patch", id, &value.to_string());
    }

    fn refuse(&mut self, why: &str) -> bool {
        self.error = why.into();
        true
    }

    fn delete(&mut self) {
        match self.selection.clone() {
            Selection::Layer(id) => {
                if self.layer().is_some_and(|t| t.locked) {
                    self.error = "This layer is locked.".into();
                    return;
                }
                browser::layer_op("delete", &id, "");
                self.selection = Selection::None;
                self.sync();
            }
            Selection::Cue(id) => {
                if browser::cue_locked(&id) {
                    self.error = "This caption is locked.".into();
                    return;
                }
                self.text_cues.retain(|c| c.id != id);
                self.selection = Selection::None;
                self.sync();
            }
            Selection::Clip => self.cut_edit(Edit::Remove),
            Selection::None => {}
        }
    }

    fn copy(&mut self) -> bool {
        self.clipboard = match &self.selection {
            Selection::Layer(id) => Some(Clipboard::Layer(browser::layer_op("copy", id, ""))),
            Selection::Cue(id) => self
                .text_cues
                .iter()
                .find(|c| &c.id == id)
                .cloned()
                .map(|c| Clipboard::Cue(Box::new(c))),
            Selection::Clip => self.track.current().map(|c| Clipboard::Clip(Box::new(c))),
            Selection::None => return false,
        };
        self.clipboard.is_some()
    }

    fn paste(&mut self, at: u64) {
        match &self.clipboard {
            Some(Clipboard::Clip(clip)) => {
                let clip = clip.as_ref().clone();
                self.cut_edit(Edit::Paste(vec![clip]));
            }
            Some(Clipboard::Layer(json)) => {
                let id = browser::layer_op("paste", &at.to_string(), json);
                if !id.is_empty() {
                    self.selection = Selection::Layer(id);
                }
            }
            Some(Clipboard::Cue(cue)) => {
                let mut cue = cue.as_ref().clone();
                cue.id = fresh_id("cue");
                cue.end_ms = at + (cue.end_ms - cue.start_ms);
                cue.start_ms = at;
                self.selection = Selection::Cue(cue.id.clone());
                self.text_cues.push(cue);
            }
            None => self.error = "Copy something first.".into(),
        }
    }

    fn look(&self) -> Value {
        match &self.selection {
            Selection::None => Value::Null,
            Selection::Clip => self.track.current().map_or(Value::Null, |c| c.look),
            Selection::Cue(id) => self
                .text_cues
                .iter()
                .find(|c| &c.id == id)
                .map_or(Value::Null, |c| c.look.clone()),
            Selection::Layer(id) => {
                serde_json::from_str(&browser::layer_op("look", id, "")).unwrap_or(Value::Null)
            }
        }
    }

    fn split(&mut self) {
        let at = self.track.position;
        match self.selection.clone() {
            // With nothing selected, S cuts the main track.
            Selection::None | Selection::Clip => self.cut_edit(Edit::Split),
            Selection::Layer(id) => {
                let next = browser::layer_op("split", &id, &at.to_string());
                if next.is_empty() {
                    self.error = "Move the playhead inside the selected layer first.".into();
                } else {
                    self.selection = Selection::Layer(next);
                }
            }
            Selection::Cue(id) => {
                let Some(i) = self.text_cues.iter().position(|c| c.id == id) else {
                    return;
                };
                let cue = self.text_cues[i].clone();
                if at <= cue.start_ms + 50 || at + 50 >= cue.end_ms {
                    self.error = "Move the playhead inside the selected text first.".into();
                    return;
                }
                let mut right = cue.clone();
                right.id = fresh_id("cue");
                right.start_ms = at;
                let words: Vec<_> = cue.text.split_whitespace().collect();
                if words.len() > 1 {
                    let share = (at - cue.start_ms) as f64 / (cue.end_ms - cue.start_ms) as f64;
                    let n = ((words.len() as f64 * share).round() as usize)
                        .clamp(1, words.len() - 1);
                    self.text_cues[i].text = words[..n].join(" ");
                    right.text = words[n..].join(" ");
                }
                self.text_cues[i].end_ms = at;
                self.selection = Selection::Cue(right.id.clone());
                self.text_cues.insert(i + 1, right);
            }
        }
    }

    /// Cut away everything before or after the playhead in the selected item.
    fn trim_here(&mut self, start: bool) {
        let at = self.track.position;
        match self.selection.clone() {
            Selection::None | Selection::Clip => {
                let Some(c) = self.track.current() else {
                    return;
                };
                let limit = self.sources[c.source].limit();
                let t = self.track.source_time();
                self.cut_edit(if start {
                    Edit::Trim(t, c.end, limit)
                } else {
                    Edit::Trim(c.start, t, limit)
                });
            }
            Selection::Layer(_) => {
                if let Some(item) = self.layer() {
                    let mode = if start { DragMode::In } else { DragMode::Out };
                    self.trim_layer(&item, mode, at);
                }
            }
            Selection::Cue(id) => {
                if let Some(c) = self.text_cues.iter_mut().find(|c| c.id == id) {
                    if start && at < c.end_ms {
                        c.start_ms = at;
                    } else if !start && at > c.start_ms {
                        c.end_ms = at;
                    }
                }
            }
        }
    }

    /// Put one edge of a layer at a timeline position.
    fn trim_layer(&self, item: &LayerItem, mode: DragMode, at: u64) {
        let speed = if item.speed > 0. { item.speed } else { 1. };
        let look = json!({"k": {"speed": item.ramp}});
        if mode == DragMode::In {
            // Media cannot start before its first frame; stills can grow freely.
            let earliest = if item.still {
                0
            } else {
                let before = warp::warp(&look, 0, item.from.max(1), speed).map_or(item.from as f64 / speed, |w| w.time(item.from as f64));
                item.start.saturating_sub(before.floor() as u64)
            };
            let start = at.clamp(earliest, item.end.saturating_sub(MIN_CLIP).max(earliest));
            let moved = start as f64 - item.start as f64;
            let from = warp::along(&look, speed, item.from, moved, 0, item.to);
            let extra = (-from).max(0.);
            self.patch(
                &item.id,
                json!({"start": start, "from": from.max(0.).round() as u64,
                       "to": (item.to as f64 + extra).round() as u64}),
            );
        } else {
            let end = at.max(item.start + MIN_CLIP);
            let to = warp::along(&look, speed, item.from, (end - item.start) as f64, item.from, item.limit.max(item.to));
            self.patch(
                &item.id,
                json!({"to": (to.round() as u64).min(item.limit.max(item.from + 1))}),
            );
        }
    }

    pub fn extract(&mut self, mut ranges: Vec<(u64, u64)>) {
        ranges.sort_unstable();
        let at = self.track.position;
        let mut removed = 0;
        for (a, b) in ranges.iter().rev() {
            if self.track.edit(Edit::Extract(*a, *b)).is_ok() {
                removed += 1;
            }
        }
        if removed == 0 {
            self.error = "Nothing could be removed there.".into();
        }
        let before: u64 = ranges
            .iter()
            .filter(|(a, _)| *a < at)
            .map(|(a, b)| b.min(&at) - a)
            .sum();
        self.go(at.saturating_sub(before));
        self.playing = false;
        self.sync();
    }

    pub fn command(&mut self, ctx: &Context<Self>, name: &str) -> bool {
        let menu = self.menu.take().is_some() | self.bar.take().is_some();
        self.error.clear();
        let at = self.track.position;
        match name {
            "delete" => self.delete(),
            "lift" => {
                let ripple = std::mem::replace(&mut self.ripple, false);
                self.delete();
                self.commit(true);
                self.ripple = ripple;
            }
            "extract" => {
                let Some((a, b)) = self.range_ms() else {
                    return self.refuse("Mark a range first: I sets the start, O sets the end.");
                };
                self.range = (None, None);
                self.extract(vec![(a, b)]);
            }
            "copy" => {
                if self.copy() {
                    say("Copied");
                }
            }
            "cut" => {
                if self.copy() {
                    self.delete();
                }
            }
            "paste" => self.paste(at),
            "duplicate" => match self.selection.clone() {
                Selection::None => {}
                Selection::Clip => self.cut_edit(Edit::Duplicate),
                _ => {
                    let end = match &self.selection {
                        Selection::Cue(id) => {
                            self.text_cues.iter().find(|c| &c.id == id).map(|c| c.end_ms)
                        }
                        _ => self.layer().map(|t| t.end),
                    };
                    let kept = self.clipboard.take();
                    self.copy();
                    self.paste(end.unwrap_or(at));
                    self.clipboard = kept;
                }
            },
            "escape" => {
                if menu {
                } else if self.panel.is_some() {
                    ctx.link().send_message(Msg::Panel(None));
                } else if self.tool != "select" {
                    self.tool = "select";
                } else {
                    self.selection = Selection::None;
                }
            }
            "copy-look" => {
                self.copied_look = self.look();
                say("Effects copied");
            }
            "paste-look" => {
                if self.selection == Selection::None {
                    say("Select something first");
                }
                self.set_look(labelled(self.copied_look.clone(), &self.look()));
            }
            "paste-look-all" => {
                for c in &mut self.track.clips {
                    c.look = labelled(self.copied_look.clone(), &c.look);
                }
            }
            _ if name.starts_with("label-") => {
                let look = labelled(self.look(), &json!({"s": {"label": &name[6..]}}));
                self.set_look(look);
                self.send();
            }
            "split" => self.split(),
            "split-all" => {
                let _ = self.track.edit(Edit::Split);
                for item in self.summary().items {
                    if !item.locked && item.start < at && at < item.end {
                        browser::layer_op("split", &item.id, &at.to_string());
                    }
                }
                self.sync();
            }
            "trim-start" => self.trim_here(true),
            "trim-end" => self.trim_here(false),
            "in" => {
                self.range.0 = Some(at);
                if self.range.1.is_some_and(|b| b <= at) {
                    self.range.1 = None;
                }
                self.send();
            }
            "out" => {
                self.range.1 = Some(at);
                if self.range.0.is_some_and(|a| a >= at) {
                    self.range.0 = None;
                }
                self.send();
            }
            "clear-range" => {
                self.range = (None, None);
                self.send();
            }
            "prev-edit" | "next-edit" => {
                let points = self.snap_points(None);
                let next = if name == "prev-edit" {
                    points.into_iter().filter(|p| *p < at).max()
                } else {
                    points.into_iter().filter(|p| *p > at).min()
                };
                if let Some(t) = next {
                    self.go(t);
                    self.sync();
                }
            }
            "shuttle-stop" => {
                self.rate = 1.;
                self.playing = false;
                self.sync();
            }
            "shuttle-on" | "shuttle-back" => {
                let way = if name == "shuttle-on" { 1. } else { -1. };
                self.rate = if self.playing && self.rate * way > 0. {
                    (self.rate * 2.).clamp(-8., 8.)
                } else {
                    way
                };
                self.playing = self.duration() > 0;
                browser::pause();
                self.sync();
            }
            "add-title" | "add-caption" => {
                let title = name == "add-title";
                let cue = new_cue(
                    if title { "Your title" } else { "Your caption" },
                    if title { "title" } else { "subtitle" },
                    at,
                    if title { 4000 } else { 3000 },
                );
                self.selection = Selection::Cue(cue.id.clone());
                self.text_cues.push(cue);
            }
            "fit" => {
                self.fitted = true;
                self.zoom = self.fit_zoom();
            }
            "zoom-in" => return self.zoom_to(self.zoom * 1.5, None),
            "zoom-out" => return self.zoom_to(self.zoom / 1.5, None),
            "mute" => match self.selection.clone() {
                Selection::Clip => self.cut_edit(Edit::Mute),
                Selection::Layer(id) => {
                    if let Some(t) = self.layer() {
                        self.patch(&id, json!({ "muted": !t.muted }));
                    }
                }
                Selection::Cue(_) | Selection::None => {}
            },
            "hide" => {
                if let (Selection::Layer(id), Some(t)) = (self.selection.clone(), self.layer()) {
                    self.patch(&id, json!({ "hidden": !t.hidden }));
                }
            }
            "lock" => {
                if let (Selection::Layer(id), Some(t)) = (self.selection.clone(), self.layer()) {
                    self.patch(&id, json!({ "locked": !t.locked }));
                }
            }
            "move-left" | "move-right" => {
                let i = self.track.selected;
                if name == "move-left" && i > 0 {
                    self.cut_edit(Edit::Move(i - 1));
                } else if name == "move-right" && i + 1 < self.track.clips.len() {
                    self.cut_edit(Edit::Move(i + 1));
                }
            }
            "ripple" => self.ripple = !self.ripple,
            "next-marker" | "prev-marker" => {
                let times = self.markers.iter().map(|m| m.at_ms);
                let next = if name == "next-marker" {
                    times.filter(|t| *t > at).min()
                } else {
                    times.filter(|t| *t < at).max()
                };
                if let Some(t) = next {
                    self.go(t);
                    self.sync();
                }
            }
            "select-here" => {
                if !self.track.clips.is_empty() {
                    self.track.seek(at);
                    self.selection = Selection::Clip;
                }
            }
            "transition" => {
                let i = self.track.selected;
                if self.selection != Selection::Clip || i == 0 || i >= self.track.clips.len() {
                    return self.refuse("Select a clip that follows another one first.");
                }
                let look = &mut self.track.clips[i].look;
                if !look.is_object() {
                    *look = json!({});
                }
                let none = look["s"]["trans"].as_str().unwrap_or_default().is_empty();
                look["s"]["trans"] = if none { "dissolve" } else { "" }.into();
                self.send();
            }
            "open" => press(&self.project_picker),
            "import" => press(&self.picker),
            "import-captions" => press(&self.text_picker),
            _ if name.starts_with("tool-") => {
                if let Some(tool) = crate::timeline_view::TOOLS.iter().find(|t| t.0 == name) {
                    self.tool = &tool.0[5..];
                }
            }
            _ if crate::view::SPACES.iter().any(|s| s.0 == name) => {
                let space = crate::view::SPACES.iter().find(|s| s.0 == name).unwrap();
                if !space.2.is_empty() {
                    self.shelf = space.2;
                }
                let mut next = self.settings.clone();
                next.workspace = if name == "space-edit" { "" } else { &name[6..] }.into();
                ctx.link().send_message(Msg::Config(next));
            }
            "studio" => {
                ctx.link().send_message(Msg::Studio);
            }
            "captions" => ctx.link().send_message(Msg::Panel(Some(Panel::Text))),
            "export" => ctx.link().send_message(Msg::Panel(Some(Panel::Export))),
            "save" => ctx.link().send_message(Msg::SaveProject),
            "pages" => ctx.link().send_message(Msg::Panel(Some(Panel::Manga))),
            "recap" => {
                // Opening the workspace is the opt-in for its module.
                if !self.settings.plugin_enabled("manga-recap") {
                    let mut next = self.settings.clone();
                    next.set_plugin_enabled("manga-recap", true);
                    ctx.link().send_message(Msg::Config(next));
                }
                let mut context: Value = serde_json::from_str(&self.context()).unwrap_or_default();
                context["title"] = self.title.clone().into();
                context["manga"] = serde_json::to_value(&self.manga).unwrap_or_default();
                context["pages"] = serde_json::to_value(&self.manga_pages).unwrap_or_default();
                context["chapter"] = self.active_chapter.clone().into();
                browser::action(name, &context.to_string());
            }
            "palette" => {
                let map = self.settings.keymap();
                let list: Vec<_> = crate::keys::COMMANDS
                    .iter()
                    .flat_map(|(_, list)| list.iter())
                    .filter(|c| c.id != "palette" && !browser::hides(c.id))
                    .map(|c| (c.id, c.label, map.shown(c.id).join("  ")))
                    .collect();
                browser::action(name, &json!({ "commands": list }).to_string());
            }
            _ => browser::action(name, &self.context()),
        }
        true
    }

    /// Zoom around a screen position, or around the playhead.
    pub fn zoom_to(&mut self, zoom: f64, x: Option<f64>) -> bool {
        let zoom = zoom.clamp(0.05, 1200.);
        let Some(scroll) = self.scroll.cast::<web_sys::HtmlElement>() else {
            return false;
        };
        let left = scroll.get_bounding_client_rect().left();
        let pad = crate::timeline_view::PAD;
        let (time, view) = match x {
            Some(x) => (
                (x - left - pad + scroll.scroll_left() as f64).max(0.) / self.zoom,
                x - left - pad,
            ),
            None => {
                let time = self.track.position as f64 / 1000.;
                (time, time * self.zoom - scroll.scroll_left() as f64)
            }
        };
        self.zoom = zoom;
        self.fitted = false;
        self.scroll_next = Some((time * zoom - view).max(0.));
        true
    }

    pub fn range_ms(&self) -> Option<(u64, u64)> {
        match self.range {
            (None, None) => None,
            (a, b) => Some((a.unwrap_or(0), b.unwrap_or(self.duration()))),
        }
        .filter(|(a, b)| a < b)
    }

    pub fn grab(&mut self, target: Target, mode: DragMode, x: f64, y: f64) -> bool {
        self.menu = None;
        self.error.clear();
        self.selection = match &target {
            Target::Clip(_) => Selection::Clip,
            Target::Layer(id) => Selection::Layer(id.clone()),
            Target::Cue(id) => Selection::Cue(id.clone()),
        };
        let item = self.layer();
        let locked = match &target {
            Target::Cue(id) => browser::cue_locked(id),
            _ => item.as_ref().is_some_and(|t| t.locked),
        };
        // A press also shows the item, unless the playhead is already inside it.
        let span = match &target {
            Target::Clip(i) => {
                let start = self.track.offset(*i);
                self.track.clips.get(*i).map(|c| (start, start + c.duration()))
            }
            Target::Layer(_) => item.as_ref().map(|t| (t.start, t.end)),
            Target::Cue(id) => self
                .text_cues
                .iter()
                .find(|c| &c.id == id)
                .map(|c| (c.start_ms, c.end_ms)),
        };
        let Some((start, end)) = span else {
            return false;
        };
        let inside = (start..end).contains(&self.track.position);
        let before = self.doc();
        if let Target::Clip(i) = &target {
            if inside {
                self.track.selected = *i;
            } else {
                self.track.select(*i);
                self.sync();
            }
        } else if !inside && !self.playing {
            self.go(start);
            self.sync();
        }
        if !locked {
            self.drag = Some(Drag {
                target,
                mode,
                x,
                y,
                moving: false,
                before,
                item,
                drop: None,
                rest: if mode == DragMode::Push {
                    self.summary()
                        .items
                        .into_iter()
                        .filter(|t| !t.locked && t.start >= start)
                        .map(|t| (t.id, t.start))
                        .collect()
                } else {
                    vec![]
                },
            });
        }
        true
    }

    pub fn drag_to(&mut self, x: f64, y: f64) -> bool {
        let Some(mut drag) = self.drag.take() else {
            return false;
        };
        let (dx, dy) = (x - drag.x, y - drag.y);
        if !drag.moving && dx.abs() < 4. && dy.abs() < 4. {
            self.drag = Some(drag);
            return false;
        }
        drag.moving = true;
        let delta = dx / self.zoom * 1000.;
        let moved = |t: u64| (t as f64 + delta).round().max(0.) as u64;
        if drag.mode == DragMode::Push {
            self.push_later(&drag, delta);
            self.drag = Some(drag);
            self.send();
            return true;
        }
        match drag.target.clone() {
            Target::Clip(i) => self.drag_clip(&mut drag, i, x, delta),
            Target::Layer(_) => {
                if let Some(item) = drag.item.clone() {
                    let points = self.snap_points(Some(&drag.target));
                    if drag.mode == DragMode::Move {
                        let start = self.snap_span(moved(item.start), item.end - item.start, &points);
                        let step = (dy / LANE).round() as i64;
                        let lane = item.lane + if item.kind == "audio" { step } else { -step };
                        self.patch(&item.id, json!({"start": start, "lane": lane.clamp(0, 62)}));
                    } else if drag.mode == DragMode::Slip {
                        if !item.still {
                            let by = (-delta * item.speed)
                                .round()
                                .clamp(-(item.from as f64), item.limit.saturating_sub(item.to) as f64);
                            let shift = |t: u64| (t as f64 + by) as u64;
                            self.patch(&item.id, json!({"from": shift(item.from), "to": shift(item.to)}));
                        }
                    } else if drag.mode == DragMode::Stretch && !item.still {
                        // The other end stays put, so the length sets the speed.
                        let end = self.snap_to(moved(item.end), &points).max(item.start + 1);
                        let speed = stretched((item.end - item.start) as f64 * item.speed, end - item.start);
                        self.patch(&item.id, json!({ "speed": speed }));
                    } else if drag.mode == DragMode::StretchIn && !item.still {
                        let start = self.snap_to(moved(item.start), &points).min(item.end - 1);
                        let speed = stretched((item.end - item.start) as f64 * item.speed, item.end - start);
                        let length = ((item.end - item.start) as f64 * item.speed / speed).round() as u64;
                        self.patch(&item.id, json!({"speed": speed, "start": item.end.saturating_sub(length)}));
                    } else {
                        let edge = if drag.mode == DragMode::In {
                            item.start
                        } else {
                            item.end
                        };
                        let at = self.snap_to(moved(edge), &points);
                        self.trim_layer(&item, drag.mode, at);
                    }
                }
            }
            Target::Cue(id) => {
                let points = self.snap_points(Some(&drag.target));
                let Some(old) = drag.before.cues.iter().find(|c| c.id == id).cloned() else {
                    return false;
                };
                let (mut a, mut b) = (old.start_ms, old.end_ms);
                match drag.mode {
                    DragMode::In => a = self.snap_to(moved(a), &points).min(b.saturating_sub(100)),
                    DragMode::Out => b = self.snap_to(moved(b), &points).max(a + 100),
                    _ => {
                        a = self.snap_span(moved(a), b - a, &points);
                        b = a + (old.end_ms - old.start_ms);
                    }
                }
                if let Some(c) = self.text_cues.iter_mut().find(|c| c.id == id) {
                    c.start_ms = a;
                    c.end_ms = b;
                }
            }
        }
        self.drag = Some(drag);
        self.send();
        true
    }

    /// Snap whichever end of a moving item is closest to an edge.
    fn snap_span(&self, start: u64, length: u64, points: &[u64]) -> u64 {
        let a = self.snap_to(start, points);
        let end = self.snap_to(start + length, points);
        let b = end.saturating_sub(length);
        let (da, db) = (a.abs_diff(start), b.abs_diff(start));
        if da == 0 && db > 0 || db > 0 && db < da {
            b
        } else {
            a
        }
    }

    fn drag_clip(&mut self, drag: &mut Drag, i: usize, x: f64, delta: f64) {
        let mut track = self.track.clone();
        track.clips = drag.before.clips.clone();
        let Some(c) = track.clips.get(i).cloned() else {
            return;
        };
        let limit = self.sources[c.source].limit();
        match drag.mode {
            DragMode::Move => {
                let t = self.timeline_ms(x);
                let mut start = 0;
                let mut to = 0;
                for clip in &track.clips {
                    if t > start + clip.duration() / 2 {
                        to += 1;
                    }
                    start += clip.duration();
                }
                drag.drop = Some(to);
                return;
            }
            DragMode::Roll => track.roll(i, delta as i64, limit),
            DragMode::Slip => track.slip(i, -delta as i64, limit),
            DragMode::Stretch => {
                let start = track.offset(i);
                let end = (start + c.duration()) as f64 + delta;
                let end = self.snap_to(end.round().max(0.) as u64, &self.still_points());
                track.clips[i].speed = c.speed_for(end.saturating_sub(start));
                track.position = (start + track.clips[i].duration()).saturating_sub(1);
            }
            DragMode::StretchIn => {
                let length = (c.duration() as f64 - delta).round().max(1.) as u64;
                track.clips[i].speed = c.speed_for(length);
                track.position = track.offset(i);
            }
            DragMode::Push => return,
            DragMode::In | DragMode::Out => {
                let start = track.offset(i);
                let edge = if drag.mode == DragMode::In {
                    start
                } else {
                    start + c.duration()
                };
                let points = self.still_points();
                let raw = (edge as f64 + delta).round().max(0.) as u64;
                let by = self.snap_to(raw, &points) as f64 - edge as f64;
                let along = |source, low, high| warp::along(&c.look, c.speed, source, by, low, high);
                let short = (MIN_CLIP as f64).min((c.end - c.start) as f64);
                let clip = &mut track.clips[i];
                if drag.mode == DragMode::In {
                    clip.start = along(c.start, 0, c.end).clamp(0., c.end as f64 - short) as u64;
                    track.position = start;
                } else {
                    clip.end = along(c.end, c.start, limit.max(c.end))
                        .clamp(c.start as f64 + short, limit.max(c.end) as f64)
                        as u64;
                    track.position = (start + track.clips[i].duration()).saturating_sub(1);
                }
            }
        }
        track.selected = i;
        self.track = track;
        browser::seek(self.track.position as f64);
    }

    /// Later cuts move with a dragged edge, so it snaps to everything else.
    fn still_points(&self) -> Vec<u64> {
        self.markers
            .iter()
            .map(|m| m.at_ms)
            .chain(self.text_cues.iter().flat_map(|c| [c.start_ms, c.end_ms]))
            .chain(self.summary().items.iter().flat_map(|t| [t.start, t.end]))
            .collect()
    }

    /// Move every overlay, sound, text and marker from the pressed item on. The main
    /// track has no gaps, so its clips stay.
    fn push_later(&mut self, drag: &Drag, delta: f64) {
        let from = match &drag.target {
            Target::Clip(i) => self.track.offset(*i),
            Target::Layer(_) => drag.item.as_ref().map_or(0, |t| t.start),
            Target::Cue(id) => {
                drag.before.cues.iter().find(|c| &c.id == id).map_or(0, |c| c.start_ms)
            }
        };
        let to = self.snap_to((from as f64 + delta).round().max(0.) as u64, &self.cut_points());
        let by = |t: u64| (t + to).saturating_sub(from);
        for (id, start) in &drag.rest {
            self.patch(id, json!({ "start": by(*start) }));
        }
        for (now, old) in self.text_cues.iter_mut().zip(&drag.before.cues) {
            if old.start_ms >= from && !browser::cue_locked(&old.id) {
                now.start_ms = by(old.start_ms);
                now.end_ms = by(old.end_ms);
            }
        }
    }

    /// Cuts of the main track and the playhead.
    fn cut_points(&self) -> Vec<u64> {
        (0..=self.track.clips.len())
            .map(|i| self.track.offset(i))
            .chain([self.track.position])
            .collect()
    }

    /// Cut an item where it was clicked. The playhead stays.
    pub fn razor(&mut self, target: Target, x: f64, every: bool) {
        self.error.clear();
        if matches!(&target, Target::Cue(id) if browser::cue_locked(id)) && !every {
            return;
        }
        let keep = self.track.position;
        let at = self.snap_to(self.timeline_ms(x), &[self.cut_points(), self.still_points()].concat());
        self.track.seek(at);
        if every {
            let _ = self.track.edit(Edit::Split);
            for item in self.summary().items {
                if !item.locked && item.start < at && at < item.end {
                    browser::layer_op("split", &item.id, &at.to_string());
                }
            }
        } else {
            self.selection = match target {
                Target::Clip(_) => Selection::Clip,
                Target::Layer(id) => Selection::Layer(id),
                Target::Cue(id) => Selection::Cue(id),
            };
            self.split();
        }
        self.track.seek(keep);
        self.sync();
    }

    pub fn drop_item(&mut self) -> bool {
        let Some(drag) = self.drag.take() else {
            return false;
        };
        if let (Target::Clip(i), Some(to), true) = (&drag.target, drag.drop, drag.moving) {
            let to = if to > *i { to - 1 } else { to };
            if to != *i {
                self.track.selected = *i;
                self.cut_edit(Edit::Move(to));
            }
        }
        true
    }

    /// Results and edits from the media side: `"type\n<json or text>"`.
    pub fn host(&mut self, ctx: &Context<Self>, message: &str) -> bool {
        let (kind, data) = message.split_once('\n').unwrap_or((message, ""));
        fn read<'a, T: Deserialize<'a>>(data: &'a str) -> Result<T, String> {
            serde_json::from_str(data).map_err(|e| format!("Unexpected editor data: {e}"))
        }
        let result: Result<(), String> = (|| {
            match kind {
                "notice" => self.notice = data.into(),
                "error" => self.error = data.into(),
                "edit" => {
                    self.tag = data.into();
                    self.send();
                }
                "clip" => {
                    let p: ClipPatch = read(data)?;
                    let Some(i) = self.track.clips.iter().position(|c| c.id == p.id) else {
                        return Ok(());
                    };
                    self.tag = p.tag;
                    if let Some(speed) = p.speed {
                        let selected = std::mem::replace(&mut self.track.selected, i);
                        let result = self.track.edit(Edit::Speed(speed));
                        self.track.selected = selected;
                        result?;
                    }
                    let limit = self.sources[self.track.clips[i].source].limit();
                    let clip = &mut self.track.clips[i];
                    let (start, end) = (p.start.unwrap_or(clip.start), p.end.unwrap_or(clip.end));
                    if end > limit.max(clip.end) || end < start + MIN_CLIP {
                        return Err("Keep at least 0.1 seconds within the original clip.".into());
                    }
                    clip.start = start;
                    clip.end = end;
                    if let Some(muted) = p.muted {
                        clip.muted = muted;
                    }
                    if let Some(look) = p.look {
                        // While a ramp changes, the playhead stays on the same frame.
                        let shown = (i == self.track.selected).then(|| self.track.source_time());
                        self.track.clips[i].look = plain(look);
                        let clip = &self.track.clips[i];
                        if let Some(shown) = shown.filter(|t| clip.look["k"]["speed"].is_array() && *t >= clip.start && *t < clip.end) {
                            let at = (clip.time_of(shown).round() as u64).min(clip.duration() - 1);
                            self.track.position = self.track.offset(i) + at;
                        }
                    }
                    self.go(self.track.position);
                    self.send();
                }
                "looks" => {
                    // One look for every clip: {"look":…,"merge":bool}
                    let v: Value = read(data)?;
                    for c in &mut self.track.clips {
                        c.look = plain(v["look"].clone());
                    }
                }
                "cue" => {
                    let mut p: CuePatch = read(data)?;
                    p.cue.end_ms = p.cue.end_ms.max(p.cue.start_ms + 1);
                    if browser::cue_locked(&p.cue.id) {
                        return Err("This caption is locked.".into());
                    }
                    self.tag = p.tag;
                    p.cue.look = plain(p.cue.look);
                    if let Some(c) = self.text_cues.iter_mut().find(|c| c.id == p.cue.id) {
                        *c = p.cue;
                    } else {
                        self.selection = Selection::Cue(p.cue.id.clone());
                        self.text_cues.push(p.cue);
                    }
                    self.send();
                }
                "cues" => {
                    #[derive(Deserialize)]
                    struct Cues {
                        cues: Vec<TextCue>,
                        #[serde(default)]
                        replace: bool,
                    }
                    let next: Cues = read(data)?;
                    if next.replace {
                        self.text_cues.retain(|c| c.kind != "subtitle");
                    }
                    self.text_cues.extend(next.cues);
                }
                "subtitles" => {
                    let v: Value = read(data)?;
                    let (name, text) = (v["name"].as_str(), v["text"].as_str());
                    let cues = crate::subtitle::read(name.unwrap_or(""), text.unwrap_or(""))?;
                    say(&format!("{} captions added", cues.len()));
                    self.text_cues.extend(cues);
                }
                "select" => {
                    let v: Value = read(data)?;
                    let id = v["id"].as_str().unwrap_or_default().to_string();
                    self.selection = match v["kind"].as_str() {
                        Some("layer") => Selection::Layer(id),
                        Some("cue") => Selection::Cue(id),
                        Some("none") => Selection::None,
                        _ => {
                            if let Some(i) = self.track.clips.iter().position(|c| c.id == id) {
                                if i != self.track.selected {
                                    self.track.select(i);
                                    self.sync();
                                }
                            }
                            Selection::Clip
                        }
                    };
                }
                "seek" => {
                    let t: f64 = read(data)?;
                    self.go(t.max(0.) as u64);
                    self.sync();
                }
                "source" => {
                    let e: SourceEvent = read(data)?;
                    let length = e.source.duration;
                    // Media that is already in the project is used again.
                    let known = self.sources.iter().position(|s| s.id == e.source.id);
                    let index = known.unwrap_or(self.sources.len());
                    if known.is_none() {
                        self.sources.push(e.source);
                    }
                    if let Some(id) = e.replace {
                        let i = self.track.clips.iter().position(|c| c.id == id);
                        self.track.selected = i.ok_or("That clip is no longer on the timeline.")?;
                        let old = self.track.clips[self.track.selected].clone();
                        let before = old.duration();
                        self.track.edit(Edit::Replace(index, 0, length))?;
                        if let Some(swap) = e.swap {
                            let i = self.track.selected;
                            // Rounding may leave the new file a little shorter or longer than the part it replaces.
                            let start = e.part.map_or(0, |p| p.0.min(length.saturating_sub(MIN_CLIP)));
                            let end = (start + (old.end - old.start).max(MIN_CLIP)).min(length);
                            let speed = swap.speed.filter(|s| (0.1..=16.).contains(s)).unwrap_or(old.speed);
                            let look = swap.look.map_or(old.look.clone(), plain);
                            self.track.clips[i] = Clip { source: index, start, end, speed, look, ..old };
                            if self.track.clips[i].duration() != before {
                                self.go(self.track.position);
                            }
                            self.sync();
                            return Ok(());
                        }
                        if e.keep && old.end <= length {
                            let i = self.track.selected;
                            self.track.clips[i] = Clip { source: index, muted: true, ..old };
                        }
                    } else if e.insert {
                        self.track.edit(Edit::Insert(index, length))?;
                    } else if e.append {
                        self.track.edit(Edit::Add(index, length))?;
                    }
                    self.sync();
                }
                "timeline" => {
                    let t: NewTimeline = read(data)?;
                    // Pictures that are already in the library are used again.
                    let mut index = vec![];
                    for s in t.sources {
                        let at = self.sources.iter().position(|x| x.id == s.id);
                        index.push(at.unwrap_or(self.sources.len()));
                        if at.is_none() {
                            self.sources.push(s);
                        }
                    }
                    if t.clips.iter().any(|c| c.source >= index.len() || c.end < c.start + MIN_CLIP) {
                        return Err("The new timeline has an invalid clip.".into());
                    }
                    let clips: Vec<Clip> = t
                        .clips
                        .into_iter()
                        .map(|c| Clip {
                            id: fresh_id("clip"),
                            source: index[c.source],
                            start: c.start,
                            end: c.end,
                            muted: c.muted,
                            speed: c.speed,
                            look: c.look,
                        })
                        .collect();
                    if t.replace {
                        self.track.clips = clips;
                        self.text_cues = t.cues;
                        self.markers = t.markers;
                        self.go(0);
                    } else {
                        self.track.clips.extend(clips);
                        self.text_cues.extend(t.cues);
                        self.markers.extend(t.markers);
                    }
                    self.markers.sort_by_key(|m| m.at_ms);
                    self.markers.truncate(500);
                    if let Some(title) = t.title.filter(|t| !t.trim().is_empty()) {
                        self.title = title.chars().take(200).collect();
                    }
                    if let Some(frame) = t.frame {
                        let mut s = self.settings.clone();
                        s.frame = frame;
                        if s.valid() {
                            self.settings = s;
                        }
                    }
                    self.selection = Selection::Clip;
                    self.fitted = true;
                    self.playing = false;
                    self.follow_next = false;
                    self.sync();
                }
                "extract" => self.extract(read(data)?),
                "shelf" => {
                    if let Some(shelf) = crate::view::SHELVES.iter().find(|s| s.0 == data) {
                        ctx.link().send_message(Msg::Shelf(shelf.0));
                    }
                }
                "splits" => {
                    let times: Vec<u64> = read(data)?;
                    let at = self.track.position;
                    for t in times {
                        self.track.seek(t);
                        let _ = self.track.edit(Edit::Split);
                    }
                    self.go(at);
                    self.sync();
                }
                "markers" => {
                    #[derive(Deserialize)]
                    struct Marks {
                        markers: Vec<TimelineMarker>,
                        /// Replace earlier markers whose label starts with this.
                        #[serde(default)]
                        prefix: String,
                    }
                    let m: Marks = read(data)?;
                    if !m.prefix.is_empty() {
                        self.markers.retain(|x| !x.label.starts_with(&m.prefix));
                    }
                    self.markers.extend(m.markers);
                    self.markers.sort_by_key(|m| m.at_ms);
                    self.markers.truncate(500);
                }
                "manga" => {
                    #[derive(Deserialize)]
                    struct Pages {
                        manga: crate::manga::MangaProject,
                        /// Page pictures, sent only when pages were added or removed.
                        pages: Option<Vec<crate::app::MangaPageView>>,
                    }
                    let next: Pages = read(data)?;
                    self.manga = next.manga;
                    if let Some(pages) = next.pages {
                        self.manga_pages = pages;
                        self.manga_page_start = 0;
                    }
                    if !self.manga.chapters.iter().any(|c| c.id == self.active_chapter) {
                        self.active_chapter =
                            self.manga.chapters.first().map(|c| c.id.clone()).unwrap_or_default();
                    }
                    self.project_revision += 1;
                }
                "cmd" => match crate::keys::find(data).map(|c| crate::app::message(c.id)) {
                    None | Some(Msg::Cmd(_)) => {
                        self.command(ctx, data);
                    }
                    Some(msg) => ctx.link().send_message(msg),
                },
                "title" => self.title = data.chars().take(200).collect(),
                "wheel" => {
                    let [x, dy]: [f64; 2] = read(data)?;
                    self.zoom_to(self.zoom * (-dy * 0.0016).exp(), Some(x));
                }
                "refit" => {
                    // A new scale in the middle of a drag would pull the edge away from the pointer.
                    if self.fitted && self.drag.is_none() {
                        self.zoom = self.fit_zoom();
                    }
                }
                "settings" => {
                    let patch: Value = read(data)?;
                    let mut now = serde_json::to_value(&self.settings).unwrap_or_default();
                    if let (Some(now), Some(patch)) = (now.as_object_mut(), patch.as_object()) {
                        now.extend(patch.clone());
                    }
                    let next: Settings = serde_json::from_value(now).map_err(|e| e.to_string())?;
                    ctx.link().send_message(Msg::Config(next));
                }
                _ => {}
            }
            Ok(())
        })();
        if let Err(e) = result {
            self.error = e;
        }
        true
    }
}
