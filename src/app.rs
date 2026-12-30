use crate::browser::{
    cancel, clear, import_file, open_project, render, save_project, subtitle_export, Source,
};
use crate::{
    agent::{AgentControl, Batch},
    commands::{LayerItem, Summary},
    follow::{Attached, TimeMap},
    history::History,
    manga::{Chapter, MangaProject, Page, Panel as MangaPanel},
    project::Project,
    settings::Settings,
    timeline::{Clip, Edit, Track},
};
use gloo_events::{EventListener, EventListenerOptions};
use wasm_bindgen::prelude::*;
use wasm_bindgen_futures::{spawn_local, JsFuture};
use web_sys::{CustomEvent, File, HtmlElement, HtmlInputElement, KeyboardEvent, PointerEvent};
use yew::prelude::*;

#[derive(PartialEq, Clone, Copy)]
pub enum Panel {
    Export,
    Busy,
    Saving,
    Download,
    Reset,
    Agent,
    Text,
    Manga,
    Keys,
}

/// What the inspector, handles and commands act on.
#[derive(Clone, PartialEq, Debug)]
pub enum Selection {
    /// Nothing; the inspector then shows the whole video.
    None,
    Clip,
    Layer(String),
    Cue(String),
}

#[derive(Clone, PartialEq, Debug)]
pub enum Target {
    Clip(usize),
    Layer(String),
    Cue(String),
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum DragMode {
    Move,
    In,
    Out,
    Roll,
    Slip,
    /// Change the speed by dragging an end.
    Stretch,
    StretchIn,
    /// Move everything from here on.
    Push,
}

pub struct Drag {
    pub target: Target,
    pub mode: DragMode,
    pub(crate) x: f64,
    pub(crate) y: f64,
    /// Pointer travel is ignored until it is clearly not a click.
    pub moving: bool,
    pub(crate) before: Doc,
    /// The dragged layer as it was before the drag.
    pub(crate) item: Option<LayerItem>,
    pub drop: Option<usize>,
    /// Layers that move along in `DragMode::Push`, with their first start.
    pub(crate) rest: Vec<(String, u64)>,
}

/// Everything one undo step restores.
#[derive(Clone, Default, PartialEq)]
pub struct Doc {
    pub(crate) clips: Vec<Clip>,
    pub(crate) cues: Vec<crate::project::TextCue>,
    markers: Vec<crate::project::TimelineMarker>,
    layers: String,
}

pub enum Clipboard {
    Clip(Box<Clip>),
    Layer(String),
    Cue(Box<crate::project::TextCue>),
}

#[derive(Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalProject {
    pub id: String,
    pub title: String,
    pub when: String,
    #[serde(default)]
    pub thumb: String,
}

/// Height of an overlay or audio lane. Matches `--lane` in the stylesheet.
pub const LANE: f64 = 34.;

pub enum Msg {
    Studio,
    StudioDone(Result<String, String>),
    Import(Vec<File>),
    /// Sound goes to an audio track instead of the media list.
    Loaded(Result<Option<Source>, String>),
    Imported,
    Edit(Edit),
    Undo,
    Redo,
    Seek(u64),
    Step(i64),
    Play,
    Error(String),
    Title(String),
    HomeTitle(String),
    NewProject,
    ConfirmNewProject,
    ProjectHome,
    ResumeProject,
    SyncProject,
    Panel(Option<Panel>),
    Config(Settings),
    Export,
    Cancel,
    Finished(Result<String, String>),
    Reset,
    SaveProject,
    SaveFinished(Result<String, String>),
    OpenProject(File),
    ProjectOpened(Result<String, String>),
    AgentText(String),
    AgentContext,
    AgentLink(&'static str),
    AgentResult(&'static str, Result<String, String>),
    AgentPreview,
    AgentApply,
    AgentUndo,
    ImportSubtitles(File),
    ImportManga(Vec<File>),
    MangaChapterPicker,
    MangaImported(Result<String, String>),
    MangaSearchText(String),
    MangaProviderSearch,
    BrowseSeries(String),
    DownloadChapter(String, String, String),
    MangaProviderSearched(Result<String, String>),
    MangaSelectChapter(String, String, String, String, String),
    MangaActivateChapter(String),
    MangaDetect(String),
    MangaDetected(String, Result<Vec<MangaPanel>, String>),
    MangaView(String),
    MangaVisibility(bool),
    MangaLayout(String),
    MangaAspect(String),
    MangaExport,
    MangaBlur(bool),
    MangaBlurRadius(String),
    MangaNarration(String, String),
    MangaApprove(String),
    MangaPanelTop(String, String),
    MangaPanelBottom(String, String),
    MangaPanelLeft(String, String),
    MangaPanelRight(String, String),
    MangaCrop(String, String),
    MangaRemovePanel(String),
    MangaAddFocus(String),
    MangaAddPanel(String),
    MangaRemoveKeyframe(String),
    MangaRemovePage(String),
    MangaPageWindow(i32),
    SubtitlesOpened(Result<Vec<crate::project::TextCue>, String>),
    DraftText(String),
    DraftKind(String),
    DraftFont(String),
    AddTextCue,
    RemoveTextCue(String),
    EditTextCue(String, String, String),
    SplitTextCue(String),
    MergeTextCue(String),
    TextSearch(String),
    TextReplace(String),
    TextShift(String),
    ShiftTextCues,
    ReplaceTextAll,
    ExportSubtitles(String),
    Grab(Target, DragMode, f64, f64),
    /// Cut at a screen position, through every track when true.
    Razor(Target, f64, bool),
    Tool(&'static str),
    Bar(Option<&'static str>),
    PointerMove(f64, f64),
    PointerUp,
    /// The pointer went down anywhere, or was let go.
    Press(bool),
    Host(String),
    Cmd(&'static str),
    Shelf(&'static str),
    Menu(Option<(f64, f64)>),
    Locals(Vec<LocalProject>),
    OpenLocal(String),
    RemoveLocal(String),
    AddMarker,
    ToggleMarker,
    SeekMarker(String),
    RemoveMarker(String),
    FrameStep(i64),
    ToggleSnap,
    AddTimelineTrack(&'static str),
    RemoveTimelineTrack(&'static str),
    ToggleTrackFlag(String, &'static str),
}

pub struct App {
    pub track: Track,
    pub history: History<Doc>,
    pub selection: Selection,
    pub drag: Option<Drag>,
    pub clipboard: Option<Clipboard>,
    pub range: (Option<u64>, Option<u64>),
    pub ripple: bool,
    pub rate: f64,
    pub notice: String,
    pub shelf: &'static str,
    pub menu: Option<(f64, f64)>,
    /// The open menu of the menu bar.
    pub bar: Option<&'static str>,
    /// What a press on the timeline does.
    pub tool: &'static str,
    pub locals: Vec<LocalProject>,
    pub scroll: NodeRef,
    /// Fit the whole edit until someone zooms.
    pub fitted: bool,
    sent: std::cell::RefCell<String>,
    pub(crate) tag: String,
    pub copied_look: serde_json::Value,
    /// Scroll position to apply once the new zoom is on screen.
    pub(crate) scroll_next: Option<f64>,
    /// False for one commit when a whole new timeline was installed.
    pub(crate) follow_next: bool,
    pub sources: Vec<Source>,
    pub settings: Settings,
    pub title: String,
    pub home_title: String,
    pub home: bool,
    pub active_project: bool,
    pub pending_new_title: Option<String>,
    pub studio_active: bool,
    pub project_id: String,
    pub project_revision: u64,
    pub picker: NodeRef,
    pub project_picker: NodeRef,
    pub project_download: bool,
    pub playing: bool,
    pub loading: bool,
    pub panel: Option<Panel>,
    pub error: String,
    pub download: String,
    /// Timeline scale in pixels per second.
    pub zoom: f64,
    pub agent_input: String,
    pub agent_context: String,
    pub agent_output: String,
    pub agent_host: AgentControl,
    pub text_cues: Vec<crate::project::TextCue>,
    pub text_picker: NodeRef,
    pub draft_text: String,
    pub draft_kind: String,
    pub draft_font: String,
    pub text_search: String,
    pub text_replace: String,
    pub text_shift: String,
    pub subtitle_download: bool,
    pub subtitle_format: String,
    pub manga: MangaProject,
    pub manga_pages: Vec<MangaPageView>,
    pub manga_picker: NodeRef,
    pub manga_page_start: usize,
    pub new_manga_chapter: bool,
    pub active_chapter: String,
    pub manga_search: String,
    pub manga_series: Vec<MangaSeriesView>,
    pub manga_provider: String,
    pub manga_provider_busy: bool,
    pub timeline_track: NodeRef,
    pub markers: Vec<crate::project::TimelineMarker>,
    pub snap: bool,
    _host: EventListener,
    _keys: EventListener,
    _pointer_move: EventListener,
    _pointer_up: EventListener,
    _presses: Vec<EventListener>,
}

#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MangaPageView {
    pub id: String,
    pub asset_id: String,
    pub chapter_id: String,
    pub order: u32,
    pub width: u32,
    pub height: u32,
    pub name: String,
    pub url: String,
    pub thumb: String,
}

#[derive(Clone, Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MangaSeriesView {
    pub id: String,
    pub title: String,
    pub url: String,
    pub provider: String,
}

const KEY: &str = "monocut.settings.v1";

/// What this device starts with.
fn usual_settings() -> Settings {
    Settings {
        format: if crate::browser::apple() { "mp4" } else { "webm" }.into(),
        eco: crate::browser::economical(),
        ..Settings::default()
    }
}

fn storage() -> Option<web_sys::Storage> {
    web_sys::window()?.local_storage().ok()?
}

thread_local! {
    /// The keys in use, for the listener that has to decide at once.
    static KEYS: std::cell::RefCell<crate::keys::Keymap> = Default::default();
}

fn shortcuts(e: &KeyboardEvent) -> Option<Msg> {
    if e.key() == "Escape" {
        // A window over the editor closes itself, also when none of its fields has the focus.
        let window = web_sys::window()?.document()?.query_selector("dialog:modal").ok()?;
        return window.is_none().then_some(Msg::Cmd("escape"));
    }
    let element = e.target()?.dyn_into::<web_sys::Element>().ok()?;
    let tag = element.tag_name();
    let kind = element.get_attribute("type").unwrap_or_default();
    let typing = matches!(tag.as_str(), "SELECT" | "TEXTAREA")
        || (tag == "INPUT" && !matches!(kind.as_str(), "range" | "checkbox" | "color"));
    // An open dialog owns the keyboard.
    let covered = web_sys::window()?
        .document()?
        .query_selector("[role=dialog],dialog[open]")
        .ok()?
        .is_some();
    let chord = crate::keys::chord(&e.key(), e.ctrl_key() || e.meta_key(), e.alt_key(), e.shift_key());
    if typing && !covered && (kind == "number" || tag == "SELECT") {
        // A number field or a menu has nothing of its own worth undoing, so this takes back the edit.
        let id = KEYS.with(|k| k.borrow().command(&chord)).filter(|id| matches!(*id, "undo" | "redo"))?;
        element.dyn_into::<HtmlElement>().ok()?.blur().ok()?;
        return Some(message(id));
    }
    if typing || covered {
        return None;
    }
    let slider = tag == "INPUT" && kind == "range" && element.class_name() != "scrub";
    if slider && (e.key().starts_with("Arrow") || matches!(e.key().as_str(), "Home" | "End")) {
        return None;
    }
    KEYS.with(|k| k.borrow().command(&chord)).map(message)
}

/// The message behind a command of [`crate::keys`].
pub fn message(id: &'static str) -> Msg {
    match id {
        "play" => Msg::Play,
        "undo" => Msg::Undo,
        "redo" => Msg::Redo,
        "start" => Msg::Seek(0),
        "end" => Msg::Seek(u64::MAX),
        "frame-back" => Msg::FrameStep(-1),
        "frame-next" => Msg::FrameStep(1),
        "step-back" => Msg::Step(-1),
        "step-next" => Msg::Step(1),
        "marker" => Msg::ToggleMarker,
        "snap" => Msg::ToggleSnap,
        "save" => Msg::SaveProject,
        "home" => Msg::ProjectHome,
        "studio" => Msg::Studio,
        "keys" => Msg::Panel(Some(Panel::Keys)),
        "captions" => Msg::Panel(Some(Panel::Text)),
        "agent" => Msg::Panel(Some(Panel::Agent)),
        "pages" => Msg::Panel(Some(Panel::Manga)),
        "export" => Msg::Panel(Some(Panel::Export)),
        "add-video-track" => Msg::AddTimelineTrack("video"),
        "add-audio-track" => Msg::AddTimelineTrack("audio"),
        _ => Msg::Cmd(id),
    }
}

fn clock() -> f64 {
    js_sys::Date::now()
}

impl App {
    fn agent_control_available(&self) -> bool {
        crate::plugins::find("agent-control").is_some_and(|plugin| plugin.compatible())
            && self.settings.plugin_enabled("agent-control")
    }

    fn agent_project(&self) -> Project {
        let mut project = Project::new(self.title.clone());
        project.project_id = self.project_id.clone();
        project.revision = self.project_revision;
        project.export_settings = serde_json::to_value(&self.settings).unwrap_or_default();
        project.assets = self
            .sources
            .iter()
            .map(|source| crate::project::Asset {
                id: source.id.clone(),
                name: source.name.clone(),
                kind: source.kind.clone(),
                path: format!("media/{}.bin", source.id),
                size: 1,
                sha256: "0".repeat(64),
                duration_ms: source.limit(),
            })
            .collect();
        project.clips = self
            .track
            .clips
            .iter()
            .map(|clip| crate::project::Clip {
                id: clip.id.clone(),
                asset_id: self.sources[clip.source].id.clone(),
                in_ms: clip.start,
                out_ms: clip.end,
                muted: clip.muted,
                speed: clip.speed,
                look: clip.look.clone(),
            })
            .collect();
        project
    }

    /// Edges the playhead and dragged items stick to.
    pub(crate) fn snap_points(&self, skip: Option<&Target>) -> Vec<u64> {
        let mut points = vec![0, self.duration()];
        let mut offset = 0;
        for c in &self.track.clips {
            offset += c.duration();
            points.push(offset);
        }
        points.extend(self.markers.iter().map(|m| m.at_ms));
        points.extend([self.range.0, self.range.1].into_iter().flatten());
        for cue in &self.text_cues {
            if skip != Some(&Target::Cue(cue.id.clone())) {
                points.extend([cue.start_ms, cue.end_ms]);
            }
        }
        for item in self.layer_items() {
            if skip != Some(&Target::Layer(item.id.clone())) {
                points.extend([item.start, item.end]);
            }
        }
        if skip.is_some() {
            points.push(self.track.position);
        }
        points
    }

    pub(crate) fn snap_to(&self, raw: u64, points: &[u64]) -> u64 {
        if !self.snap {
            return raw;
        }
        // Eight pixels at any zoom level.
        let reach = (8000. / self.zoom).clamp(1., 2000.) as u64;
        points
            .iter()
            .copied()
            .filter(|p| p.abs_diff(raw) <= reach)
            .min_by_key(|p| p.abs_diff(raw))
            .unwrap_or(raw)
    }

    pub fn summary(&self) -> Summary {
        serde_json::from_str(&crate::browser::layer_summary()).unwrap_or_default()
    }

    fn layer_items(&self) -> Vec<LayerItem> {
        self.summary().items
    }

    pub(crate) fn doc(&self) -> Doc {
        Doc {
            clips: self.track.clips.clone(),
            cues: self.text_cues.clone(),
            markers: self.markers.clone(),
            layers: crate::browser::snapshot(),
        }
    }

    fn restore(&mut self, doc: Doc) {
        self.track.clips = doc.clips;
        self.text_cues = doc.cues;
        self.markers = doc.markers;
        crate::browser::rollback(&doc.layers);
        self.track.position = self.track.position.min(self.duration());
        if !self.track.clips.is_empty() {
            self.track.seek(self.track.position);
        }
        self.check_selection();
        self.touch();
        self.playing = false;
        self.sync();
        self.save_locally();
    }

    fn check_selection(&mut self) {
        let alive = match &self.selection {
            Selection::None | Selection::Clip => true,
            Selection::Layer(id) => self.layer_items().iter().any(|t| &t.id == id),
            Selection::Cue(id) => self.text_cues.iter().any(|c| &c.id == id),
        };
        if !alive {
            self.selection = Selection::None;
        }
    }

    fn touch(&mut self) {
        self.project_revision = self.project_revision.saturating_add(1);
        self.agent_host = AgentControl::default();
    }

    /// Finish an edit: move attached items, record undo, refresh and autosave.
    pub(crate) fn commit(&mut self, touch: bool) {
        let follow = std::mem::replace(&mut self.follow_next, true);
        let before = &self.history.current().clips;
        if follow && before != &self.track.clips && !before.is_empty() {
            let map = TimeMap::new(before, &self.track.clips);
            let attached: Vec<Attached> =
                serde_json::from_str(&crate::browser::layer_op("attached", "", ""))
                    .unwrap_or_default();
            let mut moved = vec![];
            for t in &attached {
                match map.layer(t, self.ripple) {
                    Ok(None) => {}
                    Ok(Some(next)) => {
                        let json = serde_json::to_string(&next).unwrap_or_default();
                        crate::browser::layer_op("patch", &t.id, &json);
                        moved.push(&t.id);
                    }
                    Err(()) => {
                        crate::browser::layer_op("delete", &t.id, "");
                    }
                }
            }
            if !moved.is_empty() {
                let json = serde_json::to_string(&moved).unwrap_or_default();
                crate::browser::layer_op("apart", "", &json);
            }
            if self.ripple {
                for cue in &mut self.text_cues {
                    if let Some(at) = map.time(cue.start_ms) {
                        cue.end_ms = at + (cue.end_ms - cue.start_ms);
                        cue.start_ms = at;
                    }
                }
                for marker in &mut self.markers {
                    marker.at_ms = map.time(marker.at_ms).unwrap_or(marker.at_ms);
                }
                self.markers.sort_by_key(|m| m.at_ms);
            }
        }
        let doc = self.doc();
        let tag = std::mem::take(&mut self.tag);
        if self.history.commit(doc, &tag, clock()) {
            if touch {
                self.touch();
            }
            self.check_selection();
            self.send();
            self.save_locally();
        }
    }

    fn payload(&self) -> serde_json::Value {
        let mut export_settings = serde_json::to_value(&self.settings).unwrap_or_default();
        if let Some(settings) = export_settings.as_object_mut() {
            for name in crate::settings::DEVICE {
                settings.remove(*name);
            }
        }
        serde_json::json!({
            "title": self.title,
            "assets": self.sources.iter().map(|s| serde_json::json!({
                "id": s.id, "name": s.name, "url": s.url, "duration": s.limit(), "kind": s.kind
            })).collect::<Vec<_>>(),
            "clips": self.track.clips,
            "exportSettings": export_settings,
            "textCues": self.text_cues,
            "mangaData": self.manga,
            "markers": self.markers,
            "thumb": self.sources.first().map(|s| s.thumb.clone()).unwrap_or_default(),
            "projectMetadata": { "projectId": self.project_id, "revision": self.project_revision }
        })
    }

    pub fn has_content(&self) -> bool {
        !self.sources.is_empty()
            || !self.manga.chapters.is_empty()
            || !self.text_cues.is_empty()
            || !self.markers.is_empty()
            || crate::browser::has_layers()
    }

    fn save_locally(&self) {
        if self.settings.autosave && self.active_project && self.has_content() {
            crate::browser::autosave(&self.payload().to_string());
        }
    }

    fn load_locals(ctx: &Context<Self>) {
        let link = ctx.link().clone();
        spawn_local(async move {
            if let Ok(list) = crate::browser::local_projects().await {
                let list = serde_json::from_str(&list.as_string().unwrap_or_default());
                link.send_message(Msg::Locals(list.unwrap_or_default()));
            }
        });
    }

    /// What the exported file is called.
    pub fn film_name(&self) -> String {
        format!("{}.{}", self.title.trim(), self.settings.ending())
    }

    pub fn plan(&self) -> serde_json::Value {
        let (width, height) = self.size();
        serde_json::json!({
            "urls": self.sources.iter().map(|s| &s.url).collect::<Vec<_>>(),
            "kinds": self.sources.iter().map(|s| &s.kind).collect::<Vec<_>>(),
            "clips": self.track.clips, "textCues": self.text_cues,
            "width": width, "height": height, "title": self.film_name(), "settings": self.settings.effective(),
            "range": self.range_ms(),
        })
    }

    /// Send the edit to the monitor, only when it changed.
    pub(crate) fn send(&self) {
        let mut plan = self.plan();
        plan["total"] = self.duration().into();
        plan["eco"] = self.settings.eco.into();
        let json = plan.to_string();
        if *self.sent.borrow() != json {
            crate::browser::set_sequence(&json);
            *self.sent.borrow_mut() = json;
        } else {
            crate::browser::redraw();
        }
    }

    /// Selected item and playhead context for media-side actions.
    pub(crate) fn context(&self) -> String {
        let clip = self.track.current();
        let source = clip.as_ref().map(|c| &self.sources[c.source]);
        let (width, height) = self.size();
        serde_json::json!({
            "kind": self.selection_kind().0, "id": self.selection_kind().1,
            "position": self.track.position, "total": self.duration(),
            "clip": clip, "clipAt": self.track.offset(self.track.selected),
            "sourceTime": self.track.source_time(),
            "url": source.map(|s| &s.url), "name": source.map(|s| &s.name),
            "sourceKind": source.map(|s| &s.kind),
            "width": width, "height": height, "fps": self.settings.effective().fps,
            "mbps": self.settings.effective().mbps, "range": self.range_ms(),
            "markers": self.markers.iter().map(|m| m.at_ms).collect::<Vec<_>>(),
        })
        .to_string()
    }

    pub fn selection_kind(&self) -> (&'static str, String) {
        match &self.selection {
            Selection::None => ("", String::new()),
            Selection::Layer(id) => ("layer", id.clone()),
            Selection::Cue(id) => ("cue", id.clone()),
            Selection::Clip => match self.track.current() {
                Some(c) => ("clip", c.id),
                None => ("", String::new()),
            },
        }
    }

    pub fn fit_zoom(&self) -> f64 {
        let width = self
            .scroll
            .cast::<HtmlElement>()
            .map_or(900, |el| el.client_width()) as f64;
        let total = self.duration().max(5000) as f64 / 1000.;
        ((width - 60.).max(120.) / total).clamp(0.05, 400.)
    }

    pub(crate) fn timeline_ms(&self, client_x: f64) -> u64 {
        let left = self
            .timeline_track
            .cast::<HtmlElement>()
            .map_or(0., |el| el.get_bounding_client_rect().left());
        ((client_x - left) / self.zoom * 1000.).max(0.) as u64
    }

    fn install_agent_project(&mut self, project: Project) -> Result<(), String> {
        project.validate()?;
        let mut track = crate::timeline::Track::default();
        for clip in &project.clips {
            let source = project
                .assets
                .iter()
                .position(|a| a.id == clip.asset_id)
                .ok_or_else(|| "Agent edit refers to a missing source.".to_string())?;
            track.clips.push(crate::timeline::Clip {
                id: clip.id.clone(),
                source,
                start: clip.in_ms,
                end: clip.out_ms,
                muted: clip.muted,
                speed: clip.speed,
                look: clip.look.clone(),
            });
        }
        track.selected = self
            .track
            .selected
            .min(track.clips.len().saturating_sub(1));
        track.select(track.selected);
        self.track = track;
        self.project_revision = project.revision;
        self.sync();
        Ok(())
    }

    pub fn duration(&self) -> u64 {
        if self.track.clips.is_empty() {
            (crate::browser::layer_duration() as u64).max(
                self.text_cues
                    .iter()
                    .map(|c| c.end_ms)
                    .max()
                    .unwrap_or_default(),
            )
        } else {
            self.track.duration()
        }
    }

    pub(crate) fn sync(&self) {
        self.send();
        let at = self.track.position as f64;
        if self.playing {
            crate::browser::play(at, self.rate, self.settings.repeat);
        } else {
            crate::browser::pause();
            crate::browser::seek(at);
        }
    }

    pub fn size(&self) -> (u32, u32) {
        let clips = self.track.clips.iter().map(|c| {
            let s = &self.sources[c.source];
            (s.width, s.height)
        });
        let (w, h) = self.settings.source_size(clips).unwrap_or((1920, 1080));
        let (w, h) = self.settings.frame_size(w, h);
        self.settings.dimensions(w, h)
    }

    fn load(&mut self, ctx: &Context<Self>, files: Vec<File>) {
        self.loading = true;
        let link = ctx.link().clone();
        let place = self.settings.append;
        let at = self.track.position as f64;
        spawn_local(async move {
            for file in files {
                let result = import_file(file, place, at)
                    .await
                    .map_err(|e| e.as_string().unwrap_or_default())
                    .and_then(|json| {
                        serde_json::from_str(&json.as_string().unwrap_or_default())
                            .map_err(|e| e.to_string())
                    });
                link.send_message(Msg::Loaded(result));
            }
            link.send_message(Msg::Imported);
        });
    }

    fn release_output(&mut self) {
        if !self.download.is_empty() {
            let _ = web_sys::Url::revoke_object_url(&self.download);
            crate::browser::forget();
            self.download.clear();
        }
    }
}

impl Component for App {
    type Message = Msg;
    type Properties = ();

    fn create(ctx: &Context<Self>) -> Self {
        let settings = storage()
            .and_then(|s| s.get_item(KEY).ok().flatten())
            .and_then(|s| serde_json::from_str::<Settings>(&s).ok())
            .filter(Settings::valid)
            .unwrap_or_else(usual_settings);
        let link = ctx.link().clone();
        // Not passive, so Ctrl+S, Space and undo replace what the browser would do.
        let keys = EventListener::new_with_options(
            &web_sys::window().unwrap(),
            "keydown",
            EventListenerOptions::enable_prevent_default(),
            move |event| {
                if let Some(msg) = shortcuts(event.unchecked_ref()) {
                    event.prevent_default();
                    link.send_message(msg);
                }
            },
        );
        let link = ctx.link().clone();
        let pointer_move =
            EventListener::new(&web_sys::window().unwrap(), "pointermove", move |event| {
                link.send_message(Msg::PointerMove(
                    event.unchecked_ref::<PointerEvent>().client_x() as f64,
                    event.unchecked_ref::<PointerEvent>().client_y() as f64,
                ));
            });
        let link = ctx.link().clone();
        let pointer_up = EventListener::new(&web_sys::window().unwrap(), "pointerup", move |_| {
            link.send_message(Msg::PointerUp)
        });
        // Seen before the controls act on it, so each drag or click is its own undo step.
        let presses = [("pointerdown", true), ("pointerup", false), ("pointercancel", false), ("blur", false)]
            .map(|(name, down)| {
                let link = ctx.link().clone();
                EventListener::new_with_options(
                    &web_sys::window().unwrap(),
                    name,
                    // Without this, a field losing focus would look like the window losing it.
                    if name == "blur" { EventListenerOptions::default() } else { EventListenerOptions::run_in_capture_phase() },
                    move |_| link.send_message(Msg::Press(down)),
                )
            })
            .into();
        let link = ctx.link().clone();
        let host = EventListener::new(&web_sys::window().unwrap(), "monocut", move |event| {
            if let Some(text) = event.unchecked_ref::<CustomEvent>().detail().as_string() {
                link.send_message(Msg::Host(text));
            }
        });
        Self::load_locals(ctx);
        Self {
            track: Track::default(),
            history: History::default(),
            selection: Selection::Clip,
            drag: None,
            clipboard: None,
            range: (None, None),
            ripple: true,
            rate: 1.,
            notice: String::new(),
            shelf: "Media",
            menu: None,
            bar: None,
            tool: "select",
            locals: vec![],
            scroll: NodeRef::default(),
            fitted: true,
            sent: Default::default(),
            tag: String::new(),
            copied_look: serde_json::Value::Null,
            scroll_next: None,
            follow_next: true,
            sources: vec![],
            settings,
            title: "Untitled project".into(),
            home_title: "Untitled project".into(),
            home: true,
            active_project: false,
            pending_new_title: None,
            studio_active: false,
            project_id: crate::project::fresh_id("project"),
            project_revision: 0,
            picker: NodeRef::default(),
            project_picker: NodeRef::default(),
            project_download: false,
            playing: false,
            loading: false,
            error: String::new(),
            download: String::new(),
            panel: None,
            zoom: 40.,
            agent_input: String::new(),
            agent_context: String::new(),
            agent_output: String::new(),
            agent_host: AgentControl::default(),
            text_cues: vec![],
            text_picker: NodeRef::default(),
            draft_text: String::new(),
            draft_kind: "subtitle".into(),
            draft_font: "sans-serif".into(),
            text_search: String::new(),
            text_replace: String::new(),
            text_shift: String::new(),
            subtitle_download: false,
            subtitle_format: "srt".into(),
            manga: MangaProject::default(),
            manga_pages: vec![],
            manga_picker: NodeRef::default(),
            manga_page_start: 0,
            new_manga_chapter: false,
            active_chapter: String::new(),
            manga_search: String::new(),
            manga_series: vec![],
            manga_provider: String::new(),
            manga_provider_busy: false,
            timeline_track: NodeRef::default(),
            markers: vec![],
            snap: true,
            _host: host,
            _keys: keys,
            _pointer_move: pointer_move,
            _pointer_up: pointer_up,
            _presses: presses,
        }
    }

    fn update(&mut self, ctx: &Context<Self>, msg: Msg) -> bool {
        use Msg::*;
        // Playback, scrolling and scrubbing never change the document.
        let passive = match &msg {
            PointerMove(..) | Press(_) | Seek(_) | Menu(_) | Shelf(_) | Tool(_) | Bar(_)
            | Step(_) | FrameStep(_) | Play | Locals(_) | Grab(..) => true,
            Host(m) => ["tick", "ended", "notice", "error", "seek", "select", "wheel", "refit", "scrolled"]
                .iter()
                .any(|name| m.split('\n').next() == Some(name)),
            _ => false,
        };
        let agent = matches!(msg, AgentApply | AgentUndo);
        let revision = self.project_revision;
        let redraw = self.handle(ctx, msg);
        if !passive && !self.home && !self.studio_active && self.drag.is_none() {
            self.commit(!agent);
            if self.project_revision != revision {
                self.save_locally();
            }
        }
        redraw
    }

    fn view(&self, ctx: &Context<Self>) -> Html {
        if self.home {
            self.project_home(ctx)
        } else {
            self.workspace(ctx)
        }
    }

    fn rendered(&mut self, ctx: &Context<Self>, first: bool) {
        if first {
            // The settings file may hold newer values. They come back as a "settings" event.
            let plugins: Vec<_> = crate::plugins::BUILTINS
                .iter()
                .filter(|p| p.compatible())
                .map(|p| serde_json::json!({"id": p.id, "name": p.name, "version": p.version, "about": p.permission}))
                .collect();
            let start = serde_json::json!({"now": self.settings, "usual": usual_settings(), "plugins": plugins});
            crate::browser::action("settings-start", &start.to_string());
        }
        KEYS.with(|k| *k.borrow_mut() = self.settings.keymap());
        if self.home {
            return;
        }
        if let Some(scroll) = self.scroll.cast::<HtmlElement>() {
            if let Some(left) = self.scroll_next.take() {
                scroll.set_scroll_left(left.round() as i32);
            } else if self.playing && !self.fitted {
                // Keep the playhead in view, one page at a time.
                let x = self.track.position as f64 / 1000. * self.zoom;
                let (left, width) = (scroll.scroll_left() as f64, scroll.client_width() as f64);
                if x < left || x > left + width - 40. {
                    scroll.set_scroll_left((x - 40.).max(0.) as i32);
                }
            }
        }
        if self.fitted && self.drag.is_none() && (self.fit_zoom() / self.zoom - 1.).abs() > 0.002 {
            ctx.link().send_message(Msg::Host("refit\n".into()));
        }
        let (kind, id) = self.selection_kind();
        crate::browser::panels(kind, &id, self.shelf);
    }
}

impl App {
    fn handle(&mut self, ctx: &Context<Self>, msg: Msg) -> bool {
        use Msg::*;
        if self.studio_active && !matches!(msg, StudioDone(_)) {
            return false;
        }
        let settings = match &msg {
            Host(m) => m.starts_with("settings\n") || m.starts_with("error\n"),
            Config(_) | Cmd("settings" | "recorder") => true,
            _ => false,
        };
        if self.home
            && !settings
            && !matches!(
                msg,
                HomeTitle(_)
                    | NewProject
                    | ConfirmNewProject
                    | ProjectHome
                    | ResumeProject
                    | SyncProject
                    | OpenProject(_)
                    | ProjectOpened(_)
                    | Panel(_)
                    | Error(_)
                    | Reset
                    | Locals(_)
                    | OpenLocal(_)
                    | RemoveLocal(_)
            )
        {
            return false;
        }
        if self.panel.is_some()
            && !matches!(
                msg,
                HomeTitle(_)
                    | NewProject
                    | ConfirmNewProject
                    | ProjectHome
                    | ResumeProject
                    | Studio
                    | StudioDone(_)
                    | Panel(_)
                    | AgentText(_)
                    | AgentLink(_)
                    | AgentResult(_, _)
                    | AgentContext
                    | AgentPreview
                    | AgentApply
                    | AgentUndo
                    | DraftText(_)
                    | DraftKind(_)
                    | DraftFont(_)
                    | ImportManga(_)
                    | MangaChapterPicker
                    | MangaSearchText(_)
                    | MangaProviderSearch
                    | BrowseSeries(_)
                    | DownloadChapter(_, _, _)
                    | MangaProviderSearched(_)
                    | MangaSelectChapter(_, _, _, _, _)
                    | MangaActivateChapter(_)
                    | MangaImported(_)
                    | MangaDetect(_)
                    | MangaDetected(_, _)
                    | MangaView(_)
                    | MangaVisibility(_)
                    | MangaLayout(_)
                    | MangaAspect(_)
                    | MangaExport
                    | MangaBlur(_)
                    | MangaBlurRadius(_)
                    | MangaNarration(_, _)
                    | MangaApprove(_)
                    | MangaPanelTop(_, _)
                    | MangaPanelBottom(_, _)
                    | MangaPanelLeft(_, _)
                    | MangaPanelRight(_, _)
                    | MangaCrop(_, _)
                    | MangaRemovePanel(_)
                    | MangaAddFocus(_)
                    | MangaAddPanel(_)
                    | MangaRemoveKeyframe(_)
                    | MangaRemovePage(_)
                    | MangaPageWindow(_)
                    | AddTextCue
                    | RemoveTextCue(_)
                    | EditTextCue(_, _, _)
                    | SplitTextCue(_)
                    | MergeTextCue(_)
                    | TextSearch(_)
                    | TextReplace(_)
                    | TextShift(_)
                    | ShiftTextCues
                    | ReplaceTextAll
                    | ImportSubtitles(_)
                    | SubtitlesOpened(_)
                    | ExportSubtitles(_)
                    | Cancel
                    | Finished(_)
                    | SaveFinished(_)
                    | Config(_)
                    | Export
                    | Reset
                    | Error(_)
                    | Host(_)
                    | Cmd("check" | "escape")
                    | PointerUp
                    | Press(_)
                    | SyncProject
                    | ProjectOpened(_)
                    | Loaded(_)
                    | Imported
                    | Locals(_)
            )
        {
            return false;
        }
        if matches!(
            self.panel,
            Some(crate::app::Panel::Busy | crate::app::Panel::Saving)
        ) && !matches!(msg, Cancel | Finished(_) | SaveFinished(_) | Host(_))
        {
            return false;
        }
        if self.loading && matches!(msg, OpenProject(_) | Reset | SaveProject | ImportManga(_)) {
            // Somebody who asked to save has to know that it did not happen.
            if matches!(msg, SaveProject) {
                self.error = "Media is still loading. Save again when it is done.".into();
                return true;
            }
            return false;
        }
        match &msg {
            EditTextCue(id, _, _) | RemoveTextCue(id) | SplitTextCue(id)
                if crate::browser::cue_locked(id) =>
            {
                return false
            }
            MergeTextCue(_) | ShiftTextCues | ReplaceTextAll
                if self
                    .text_cues
                    .iter()
                    .any(|c| crate::browser::cue_locked(&c.id)) =>
            {
                self.error = "Unlock captions in Studio before using batch edits.".into();
                return true;
            }
            _ => {}
        }
        match msg {
            HomeTitle(value) => {
                self.home_title = value.chars().take(64).collect();
            }
            ProjectHome => {
                self.playing = false;
                self.menu = None;
                self.save_locally();
                crate::browser::pause();
                self.home = true;
                Self::load_locals(ctx);
                return true;
            }
            ResumeProject => {
                self.home = false;
                ctx.link().send_message(SyncProject);
            }
            SyncProject => {
                self.sync();
                return false;
            }
            NewProject => {
                let title = self.home_title.trim().to_string();
                // With autosave on, the open project is already kept on this device.
                if self.has_content() && !self.settings.autosave {
                    self.pending_new_title = Some(if title.is_empty() { "Untitled project".into() } else { title });
                    self.panel = Some(crate::app::Panel::Reset);
                    return true;
                }
                self.handle(ctx, Reset);
                self.title = if title.is_empty() { "Untitled project".into() } else { title };
                self.home_title = self.title.clone();
                self.home = false;
                self.active_project = true;
                return true;
            }
            ConfirmNewProject => {
                let title=self.pending_new_title.take().unwrap_or_else(||"Untitled project".into());
                self.handle(ctx, Reset);
                self.title=title;
                self.home_title=self.title.clone();
                self.home=false;
                self.active_project=true;
                return true;
            }
            Studio => {
                if self.loading {
                    return false;
                }
                self.error.clear();
                self.playing = false;
                self.sync();
                let (pw, ph) = match self.manga.composition.aspect_ratio.as_str() {
                    "portrait" => (1080, 1920),
                    "square" => (1080, 1080),
                    _ => (1920, 1080),
                };
                let mut data = self.plan();
                data["pages"] = serde_json::json!(self.manga);
                data["pageSize"] = serde_json::json!(self.settings.dimensions(pw, ph));
                data["position"] = self.track.position.into();
                data["usePages"] = (self.panel == Some(crate::app::Panel::Manga)).into();
                data["useText"] = (self.panel == Some(crate::app::Panel::Text)).into();
                self.studio_active = true;
                let link = ctx.link().clone();
                spawn_local(async move {
                    let result = crate::browser::studio(data.to_string())
                        .await
                        .map(|v| v.as_string().unwrap_or_default())
                        .map_err(|e| {
                            e.as_string()
                                .unwrap_or_else(|| "Could not open the studio.".into())
                        });
                    link.send_message(StudioDone(result));
                });
                return true;
            }
            StudioDone(result) => {
                self.studio_active = false;
                #[derive(serde::Deserialize)]
                struct Change {
                    cues: Vec<crate::project::TextCue>,
                    pages: MangaProject,
                }
                match result {
                    Ok(json) if json.is_empty() => {}
                    Ok(json) => match serde_json::from_str::<Change>(&json) {
                        Ok(data) => {
                            self.manga = data.pages;
                            for view in &mut self.manga_pages {
                                if let Some(page) =
                                    self.manga.pages.iter().find(|p| p.id == view.id)
                                {
                                    view.order = page.order;
                                }
                            }
                            self.manga_pages.sort_by_key(|view| {
                                (
                                    self.manga
                                        .chapters
                                        .iter()
                                        .position(|c| c.id == view.chapter_id),
                                    view.order,
                                )
                            });
                            self.text_cues = data.cues;
                            self.track.position =
                                self.track.position.min(self.duration());
                            self.sync();
                            self.project_revision += 1;
                            self.agent_host = AgentControl::default();
                        }
                        Err(err) => self.error = err.to_string(),
                    },
                    Err(err) => self.error = err,
                }
                return true;
            }
            Error(e) => {
                self.error = e;
                self.playing = false;
                crate::browser::pause();
                return true;
            }
            Title(t) => {
                self.title = if t.trim().is_empty() {
                    "Untitled project".into()
                } else {
                    t
                };
                self.project_revision = self.project_revision.saturating_add(1);
                self.agent_host = AgentControl::default();
                return true;
            }
            Config(s) => {
                if s.valid() {
                    if let Some(store) = storage() {
                        let _ = store.set_item(KEY, &serde_json::to_string(&s).unwrap());
                    }
                    // Only what was changed goes into the settings file, not what a project brought along.
                    let old = serde_json::to_value(&self.settings).unwrap_or_default();
                    let mut changed = serde_json::to_value(&s).unwrap_or_default();
                    if let (Some(old), Some(changed)) = (old.as_object(), changed.as_object_mut()) {
                        changed.retain(|name, value| old.get(name) != Some(value));
                        if !changed.is_empty() {
                            crate::browser::action("settings-changed", &serde_json::json!(changed).to_string());
                        }
                    }
                    self.settings = s;
                }
                if !self.home {
                    self.send();
                }
                return true;
            }
            AgentText(text) => {
                self.agent_input = text;
                return true;
            }
            AgentLink(task) => {
                if !self.agent_control_available() {
                    return false;
                }
                let context = self
                    .agent_host
                    .inspect(&self.agent_project())
                    .unwrap_or_default();
                self.agent_context = context.clone();
                let link = ctx.link().clone();
                spawn_local(async move {
                    let result =
                        crate::browser::agent(task, if task == "open" { &context } else { "{}" })
                            .await
                            .map(|v| v.as_string().unwrap_or_default())
                            .map_err(|e| {
                                e.as_string()
                                    .unwrap_or_else(|| "Local tools unavailable.".into())
                            });
                    link.send_message(AgentResult(task, result));
                });
                return true;
            }
            AgentResult(task, result) => {
                if !self.agent_control_available() || self.panel != Some(crate::app::Panel::Agent) {
                    return false;
                }
                self.agent_output = match result {
                    Err(err) => err,
                    Ok(data) if task == "take" && data != "null" => {
                        self.agent_input = data;
                        ctx.link().send_message(AgentPreview);
                        "Review this proposal before applying.".into()
                    }
                    Ok(_) if task == "open" => {
                        "Timeline shared with the local bridge until this window closes.".into()
                    }
                    Ok(_) if task == "take" => {
                        "No proposal yet. Share again to start a new session.".into()
                    }
                    _ => "Sharing stopped.".into(),
                };
                return true;
            }
            AgentContext => {
                if !self.agent_control_available() {
                    return false;
                }
                self.agent_context = self
                    .agent_host
                    .inspect(&self.agent_project())
                    .unwrap_or_else(|e| e);
                return true;
            }
            AgentPreview => {
                if !self.agent_control_available() {
                    return false;
                }
                self.agent_output = match serde_json::from_str::<Batch>(&self.agent_input) {
                    Ok(batch) => serde_json::to_string_pretty(
                        &self.agent_host.preview(&self.agent_project(), &batch),
                    )
                    .unwrap_or_default(),
                    Err(e) => format!("Invalid edit batch: {e}"),
                };
                return true;
            }
            AgentApply => {
                if !self.agent_control_available() {
                    return false;
                }
                let mut project = self.agent_project();
                let result = serde_json::from_str::<Batch>(&self.agent_input)
                    .map_err(|e| format!("Invalid edit batch: {e}"))
                    .and_then(|batch| self.agent_host.apply(&mut project, &batch).map(|_| ()))
                    .and_then(|_| self.install_agent_project(project));
                self.agent_output = result.err().unwrap_or_else(|| {
                    "Changes applied. Use Undo agent batch to reverse this update.".into()
                });
                return true;
            }
            AgentUndo => {
                if !self.agent_control_available() {
                    return false;
                }
                let mut project = self.agent_project();
                self.agent_output = if self.agent_host.undo(&mut project) {
                    match self.install_agent_project(project) {
                        Ok(()) => "Agent batch undone.".into(),
                        Err(e) => e,
                    }
                } else {
                    "There is no agent batch to undo.".into()
                };
                return true;
            }
            DraftText(text) => {
                self.draft_text = text;
                return true;
            }
            DraftKind(kind) => {
                self.draft_kind = kind;
                return true;
            }
            DraftFont(font) => {
                self.draft_font = font;
                return true;
            }
            AddTextCue => {
                let text = self.draft_text.trim();
                if text.is_empty() {
                    self.error = "Enter text first.".into();
                    return true;
                }
                let start_ms = self.track.position;
                let mut cue = crate::commands::new_cue(text, &self.draft_kind, start_ms, 4000);
                cue.font_family = self.draft_font.clone();
                self.text_cues.push(cue);
                self.draft_text.clear();
                return true;
            }
            RemoveTextCue(id) => {
                let before = self.text_cues.len();
                self.text_cues.retain(|cue| cue.id != id);
                if self.text_cues.len() != before {
                    self.project_revision = self.project_revision.saturating_add(1);
                }
                return true;
            }
            EditTextCue(id, field, value) => {
                if let Some(cue) = self.text_cues.iter_mut().find(|cue| cue.id == id) {
                    match field.as_str() {
                        "text" => cue.text = value.chars().take(10_000).collect(),
                        "start" | "end" => {
                            if let Ok(time) = value.parse::<u64>() {
                                if field == "start" {
                                    cue.start_ms = time.min(cue.end_ms.saturating_sub(1));
                                } else {
                                    cue.end_ms = time.max(cue.start_ms.saturating_add(1));
                                }
                            }
                        }
                        "fontFamily" => {
                            if matches!(
                                value.as_str(),
                                "sans-serif" | "serif" | "monospace" | "system-ui"
                            ) {
                                cue.font_family = value
                            }
                        }
                        "alignment" => {
                            if matches!(value.as_str(), "left" | "center" | "right") {
                                cue.alignment = value
                            }
                        }
                        "size" => {
                            if let Ok(size) = value.parse::<u16>() {
                                if (1..=512).contains(&size) {
                                    cue.font_size = size
                                }
                            }
                        }
                        "x" => {
                            if let Ok(position) = value.parse::<u8>() {
                                cue.position_x = position.min(100)
                            }
                        }
                        "y" => {
                            if let Ok(position) = value.parse::<u8>() {
                                cue.position_y = position.min(100)
                            }
                        }
                        "width" => {
                            if let Ok(width) = value.parse::<u8>() {
                                cue.max_width = width.clamp(10, 100)
                            }
                        }
                        "color" => {
                            if value.len() == 7
                                && value.starts_with('#')
                                && value[1..].bytes().all(|b| b.is_ascii_hexdigit())
                            {
                                cue.color = value
                            }
                        }
                        "outline" => cue.outline = value == "true",
                        "background" => cue.background = value == "true",
                        _ => return false,
                    }
                    self.project_revision = self.project_revision.saturating_add(1);
                }
                return true;
            }
            SplitTextCue(id) => {
                if let Some(index) = self.text_cues.iter().position(|cue| cue.id == id) {
                    let cue = self.text_cues[index].clone();
                    let words: Vec<String> =
                        cue.text.split_whitespace().map(str::to_string).collect();
                    let midpoint = cue.start_ms + (cue.end_ms - cue.start_ms) / 2;
                    if words.len() >= 2 && midpoint > cue.start_ms && midpoint < cue.end_ms {
                        let split = words.len() / 2;
                        self.text_cues[index].text = words[..split].join(" ");
                        self.text_cues[index].end_ms = midpoint;
                        let mut second = cue;
                        second.id = crate::project::fresh_id("text");
                        second.text = words[split..].join(" ");
                        second.start_ms = midpoint;
                        self.text_cues.push(second);
                        self.project_revision = self.project_revision.saturating_add(1);
                    }
                }
                return true;
            }
            MergeTextCue(id) => {
                let mut order: Vec<_> = self.text_cues.iter().enumerate().collect();
                order.sort_by_key(|(_, cue)| cue.start_ms);
                if let Some(pos) = order.iter().position(|(_, cue)| cue.id == id) {
                    if pos + 1 < order.len() {
                        let first = order[pos].0;
                        let second = order[pos + 1].0;
                        if self.text_cues[first].kind == self.text_cues[second].kind {
                            let next = self.text_cues[second].clone();
                            let current = &mut self.text_cues[first];
                            current.text = format!("{} {}", current.text.trim(), next.text.trim());
                            current.end_ms = current.end_ms.max(next.end_ms);
                            self.text_cues.remove(second);
                            self.project_revision = self.project_revision.saturating_add(1);
                        }
                    }
                }
                return true;
            }
            TextSearch(value) => {
                self.text_search = value;
                return true;
            }
            TextReplace(value) => {
                self.text_replace = value;
                return true;
            }
            TextShift(value) => {
                self.text_shift = value;
                return true;
            }
            ReplaceTextAll => {
                if !self.text_search.is_empty() {
                    for cue in &mut self.text_cues {
                        if cue.text.contains(&self.text_search) {
                            cue.text = cue.text.replace(&self.text_search, &self.text_replace);
                        }
                    }
                    self.project_revision = self.project_revision.saturating_add(1);
                }
                return true;
            }
            ShiftTextCues => {
                if let Ok(delta) = self.text_shift.parse::<i64>() {
                    for cue in &mut self.text_cues {
                        cue.start_ms = cue.start_ms.saturating_add_signed(delta);
                        cue.end_ms = cue
                            .end_ms
                            .saturating_add_signed(delta)
                            .max(cue.start_ms.saturating_add(1));
                    }
                    self.project_revision = self.project_revision.saturating_add(1);
                }
                return true;
            }
            ImportSubtitles(file) => {
                if file.size() > 16.0 * 1024.0 * 1024.0 {
                    self.error = "Subtitle files are limited to 16 MB.".into();
                    return true;
                }
                let name = file.name();
                let link = ctx.link().clone();
                spawn_local(async move {
                    let result = JsFuture::from(file.text())
                        .await
                        .map_err(|_| "Could not read subtitle file.".to_string())
                        .and_then(|value| {
                            crate::subtitle::read(&name, &value.as_string().unwrap_or_default())
                        });
                    link.send_message(SubtitlesOpened(result));
                });
                return true;
            }
            SubtitlesOpened(Ok(cues)) => {
                self.project_revision = self.project_revision.saturating_add(1);
                self.agent_host = AgentControl::default();
                self.text_cues.extend(cues);
                return true;
            }
            SubtitlesOpened(Err(error)) => {
                self.error = error;
                return true;
            }
            ExportSubtitles(format) => {
                let subtitles: Vec<_> = self
                    .text_cues
                    .iter()
                    .filter(|cue| cue.kind == "subtitle")
                    .cloned()
                    .collect();
                let content = crate::subtitle::export(&subtitles, &format);
                self.release_output();
                self.download = subtitle_export(content, &format);
                self.subtitle_download = true;
                self.subtitle_format = format;
                self.project_download = false;
                self.panel = Some(crate::app::Panel::Download);
                return true;
            }
            Grab(target, mode, x, y) => return self.grab(target, mode, x, y),
            Razor(target, x, every) => self.razor(target, x, every),
            Tool(name) => {
                let changed = self.tool != name;
                self.tool = name;
                return changed;
            }
            Bar(name) => {
                let changed = self.bar != name;
                self.bar = name;
                return changed;
            }
            PointerMove(x, y) => return self.drag_to(x, y),
            PointerUp => return self.drop_item(),
            Press(down) => {
                self.history.press(down);
                return false;
            }
            Cmd(name) => return self.command(ctx, name),
            Shelf(name) => {
                self.shelf = name;
                return true;
            }
            Menu(at) => {
                let changed = self.menu != at;
                self.menu = at;
                return changed;
            }
            Locals(list) => {
                self.locals = list;
                return true;
            }
            OpenLocal(id) => {
                if self.loading {
                    return false;
                }
                self.loading = true;
                self.error.clear();
                let link = ctx.link().clone();
                spawn_local(async move {
                    let result = crate::browser::open_local(id)
                        .await
                        .map(|v| v.as_string().unwrap_or_default())
                        .map_err(|v| v.as_string().unwrap_or("Could not open project.".into()));
                    link.send_message(ProjectOpened(result));
                });
                return true;
            }
            RemoveLocal(id) => {
                crate::browser::remove_local(&id);
                self.locals.retain(|p| p.id != id);
                return true;
            }
            Host(message) => match message.split('\n').next().unwrap_or_default() {
                "tick" => {
                    if !self.playing {
                        return false;
                    }
                    let at = (crate::browser::monitor_time().max(0.) as u64).min(self.duration());
                    if at == self.track.position {
                        return false;
                    }
                    self.track.position = at;
                    if let Some((i, _)) = self.track.at(at) {
                        self.track.selected = i;
                    }
                    return true;
                }
                "ended" => {
                    if self.settings.repeat && self.rate > 0. {
                        return false;
                    }
                    self.playing = false;
                    self.rate = 1.;
                    let at = crate::browser::monitor_time().max(0.) as u64;
                    self.go(at);
                    return true;
                }
                "scrolled" => return self.track.clips.len() + self.text_cues.len() + self.summary().items.len() > crate::timeline_view::BUSY,
                _ => return self.host(ctx, &message),
            },
            Import(files) if !self.loading && !files.is_empty() => {
                self.error.clear();
                self.load(ctx, files);
            }
            ImportManga(files) => {
                if !self.settings.plugin_enabled("manga-recap") || files.is_empty() {
                    return false;
                }
                self.loading = true;
                let link = ctx.link().clone();
                spawn_local(async move {
                    let result = crate::browser::import_manga(files)
                        .await
                        .map(|v| v.as_string().unwrap_or_default())
                        .map_err(|e| {
                            e.as_string()
                                .unwrap_or_else(|| "Could not import manga pages.".into())
                        });
                    link.send_message(MangaImported(result));
                });
                return true;
            }
            MangaChapterPicker => {
                if self.settings.plugin_enabled("manga-recap") {
                    self.new_manga_chapter = true;
                    if let Some(input) = self.manga_picker.cast::<HtmlInputElement>() {
                        input.click();
                    }
                }
                return true;
            }
            MangaSearchText(query) => {
                self.manga_search = query;
                return true;
            }
            BrowseSeries(url) => {
                self.manga_search = url;
                ctx.link().send_message(MangaProviderSearch);
                return true;
            }
            DownloadChapter(provider, url, title) => {
                if self.loading || !self.settings.plugin_enabled("manga-recap") {
                    return false;
                }
                self.loading = true;
                self.error.clear();
                let link = ctx.link().clone();
                spawn_local(async move {
                    let result = crate::browser::download_chapter(&provider, &url)
                        .await
                        .map(|v| v.as_string().unwrap_or_default())
                        .map_err(|e| {
                            e.as_string().unwrap_or_else(|| {
                                "Chapter unavailable. Import a local CBZ.".into()
                            })
                        });
                    if result.is_ok() {
                        link.send_message(MangaSelectChapter(
                            provider,
                            String::new(),
                            title,
                            url,
                            String::new(),
                        ));
                    }
                    link.send_message(MangaImported(result));
                });
                return true;
            }
            MangaProviderSearch => {
                if !self.settings.plugin_enabled("manga-recap")
                    || self.manga_search.trim().is_empty()
                {
                    return false;
                }
                self.manga_provider_busy = true;
                self.manga_series.clear();
                self.error.clear();
                let query = self.manga_search.clone();
                let link = ctx.link().clone();
                spawn_local(async move {
                    let result = crate::browser::search_manga_provider(&query)
                        .await
                        .map(|v| v.as_string().unwrap_or_default())
                        .map_err(|e| {
                            e.as_string()
                                .unwrap_or_else(|| "Provider search failed.".into())
                        });
                    link.send_message(MangaProviderSearched(result));
                });
                return true;
            }
            MangaProviderSearched(Err(error)) => {
                self.manga_provider_busy = false;
                self.error = error;
                return true;
            }
            MangaProviderSearched(Ok(json)) => {
                #[derive(serde::Deserialize)]
                #[serde(rename_all = "camelCase")]
                struct Results {
                    provider: String,
                    series: Vec<MangaSeriesView>,
                }
                match serde_json::from_str::<Results>(&json) {
                    Ok(results) => {
                        self.manga_provider = results.provider;
                        self.manga_series = results.series;
                        self.manga_provider_busy = false;
                    }
                    Err(error) => {
                        self.error = error.to_string();
                        self.manga_provider_busy = false;
                    }
                }
                return true;
            }
            MangaSelectChapter(provider, id, title, url, language) => {
                let chapter_id = crate::project::fresh_id("chapter");
                self.manga.chapters.push(Chapter {
                    id: chapter_id.clone(),
                    title: title.chars().take(256).collect(),
                    provider,
                    source_url: url,
                    language,
                    reading_order: "top-to-bottom".into(),
                    page_ids: vec![],
                        memory: serde_json::Value::Null,
                });
                self.new_manga_chapter = false;
                self.active_chapter = chapter_id;
                self.project_revision = self.project_revision.saturating_add(1);
                let _ = id;
                self.manga_page_start = self.manga_pages.len() / 30 * 30;
                return true;
            }
            MangaActivateChapter(id) => {
                if self.manga.chapters.iter().any(|chapter| chapter.id == id) {
                    self.active_chapter = id.clone();
                    self.manga_page_start = self
                        .manga
                        .pages
                        .iter()
                        .take_while(|page| page.chapter_id != id)
                        .count()
                        / 30
                        * 30;
                }
                return true;
            }
            MangaImported(Err(error)) => {
                self.loading = false;
                self.error = error;
                return true;
            }
            MangaImported(Ok(json)) => {
                #[derive(serde::Deserialize)]
                #[serde(rename_all = "camelCase")]
                struct ImportedPage {
                    asset_id: String,
                    name: String,
                    url: String,
                    thumb: String,
                    width: u32,
                    height: u32,
                }
                let imported: Vec<ImportedPage> = match serde_json::from_str(&json) {
                    Ok(x) => x,
                    Err(e) => {
                        self.loading = false;
                        self.error = e.to_string();
                        return true;
                    }
                };
                if imported.is_empty() {
                    self.loading = false;
                    self.error = "Choose PNG, JPEG or WebP page images.".into();
                    return true;
                }
                let create_chapter = self.new_manga_chapter || self.manga.chapters.is_empty();
                self.new_manga_chapter = false;
                let chapter_id = if create_chapter {
                    crate::project::fresh_id("chapter")
                } else {
                    self.manga
                        .chapters
                        .iter()
                        .find(|c| c.id == self.active_chapter)
                        .unwrap_or(&self.manga.chapters[0])
                        .id
                        .clone()
                };
                self.active_chapter = chapter_id.clone();
                if create_chapter {
                    let title = if self.manga.chapters.is_empty() {
                        "Imported pages".into()
                    } else {
                        format!("Chapter {}", self.manga.chapters.len() + 1)
                    };
                    self.manga.chapters.push(Chapter {
                        id: chapter_id.clone(),
                        title,
                        provider: "local".into(),
                        source_url: String::new(),
                        language: String::new(),
                        reading_order: "top-to-bottom".into(),
                        page_ids: vec![],
                        memory: serde_json::Value::Null,
                    });
                }
                let chapter = self
                    .manga
                    .chapters
                    .iter_mut()
                    .find(|c| c.id == chapter_id)
                    .unwrap();
                let base = self
                    .manga
                    .pages
                    .iter()
                    .filter(|p| p.chapter_id == chapter_id)
                    .map(|p| p.order)
                    .max()
                    .map_or(0, |n| n.saturating_add(1));
                for (i, item) in imported.into_iter().enumerate() {
                    let id = crate::project::fresh_id("page");
                    let order = base + i as u32;
                    chapter.page_ids.push(id.clone());
                    self.manga.pages.push(Page {
                        id: id.clone(),
                        chapter_id: chapter_id.clone(),
                        asset_id: item.asset_id.clone(),
                        order,
                        width: item.width,
                        height: item.height,
                    });
                    self.manga_pages.push(MangaPageView {
                        id,
                        asset_id: item.asset_id,
                        chapter_id: chapter_id.clone(),
                        order,
                        width: item.width,
                        height: item.height,
                        name: item.name,
                        url: item.url,
                        thumb: item.thumb,
                    });
                }
                self.project_revision = self.project_revision.saturating_add(1);
                self.loading = false;
                self.error.clear();
                return true;
            }
            MangaDetect(page_id) => {
                let Some(page) = self.manga_pages.iter().find(|p| p.id == page_id) else {
                    return false;
                };
                let url = page.url.clone();
                let min = self.manga.detection.minimum_gutter_px;
                let brightness = self.manga.detection.gutter_brightness;
                let link = ctx.link().clone();
                spawn_local(async move {
                    let result = crate::browser::detect_panels(&page_id, &url, min, brightness)
                        .await
                        .map_err(|e| {
                            e.as_string().unwrap_or_else(|| {
                                "Panel suggestions could not be generated.".into()
                            })
                        })
                        .and_then(|v| {
                            serde_json::from_str::<Vec<MangaPanel>>(
                                &v.as_string().unwrap_or_default(),
                            )
                            .map_err(|e| e.to_string())
                        });
                    link.send_message(MangaDetected(page_id, result));
                });
                return false;
            }
            MangaDetected(page_id, Ok(mut panels)) => {
                if !self.manga.pages.iter().any(|page| page.id == page_id) {
                    return false;
                }
                self.manga.panels.retain(|p| {
                    p.page_id != page_id
                        || p.state != "suggested"
                        || self
                            .manga
                            .narration
                            .iter()
                            .any(|cue| cue.panel_ids.contains(&p.id))
                        || self.manga.keyframes.iter().any(|key| key.panel_id == p.id)
                });
                if self
                    .manga
                    .pages
                    .iter()
                    .find(|page| page.id == page_id)
                    .and_then(|page| self.manga.chapters.iter().find(|c| c.id == page.chapter_id))
                    .is_some_and(|c| c.reading_order == "right-to-left")
                {
                    panels.sort_by(|a, b| {
                        a.polygon[0]
                            .y
                            .total_cmp(&b.polygon[0].y)
                            .then_with(|| b.polygon[0].x.total_cmp(&a.polygon[0].x))
                    });
                }
                for (index, panel) in panels.iter_mut().enumerate() {
                    panel.page_id = page_id.clone();
                    panel.order = index as u32;
                }
                self.manga.panels.extend(panels);
                self.project_revision = self.project_revision.saturating_add(1);
                return true;
            }
            MangaDetected(_, Err(error)) => {
                self.error = error;
                return true;
            }
            MangaView(view) => {
                if matches!(view.as_str(), "strip" | "pages" | "cards") {
                    self.manga.source_view = view;
                    self.project_revision = self.project_revision.saturating_add(1);
                }
                return true;
            }
            MangaVisibility(visible) => {
                self.manga.source_visible = visible;
                self.project_revision = self.project_revision.saturating_add(1);
                return true;
            }
            MangaLayout(layout) => {
                if matches!(layout.as_str(), "scroll" | "focus-card" | "free") {
                    self.manga.composition.layout = layout;
                    self.project_revision = self.project_revision.saturating_add(1);
                }
                return true;
            }
            MangaAspect(aspect) => {
                if matches!(aspect.as_str(), "landscape" | "portrait" | "square") {
                    self.manga.composition.aspect_ratio = aspect;
                    self.project_revision = self.project_revision.saturating_add(1);
                }
                return true;
            }
            MangaBlur(enabled) => {
                self.manga.composition.blur_background = enabled;
                self.project_revision = self.project_revision.saturating_add(1);
                return true;
            }
            MangaBlurRadius(value) => {
                if let Ok(radius) = value.parse::<f32>() {
                    if radius.is_finite() {
                        self.manga.composition.blur_radius = radius.clamp(0., 128.);
                        self.project_revision = self.project_revision.saturating_add(1);
                    }
                }
                return true;
            }
            MangaNarration(panel_id, text) => {
                let existing = self
                    .manga
                    .narration
                    .iter()
                    .position(|cue| cue.panel_ids.iter().any(|id| id == &panel_id));
                if text.trim().is_empty() {
                    if let Some(i) = existing {
                        self.manga.narration.remove(i);
                    }
                } else if let Some(i) = existing {
                    self.manga.narration[i].text = text.chars().take(10000).collect();
                } else {
                    self.manga.narration.push(crate::manga::NarrationCue {
                        id: crate::project::fresh_id("narration"),
                        panel_ids: vec![panel_id],
                        text: text.chars().take(10000).collect(),
                        speaker: String::new(),
                        start_ms: None,
                        end_ms: None,
                        locked: false,
                    });
                }
                self.project_revision = self.project_revision.saturating_add(1);
                return true;
            }
            MangaApprove(panel_id) => {
                if let Some(panel) = self.manga.panels.iter_mut().find(|p| p.id == panel_id) {
                    panel.state = "approved".into();
                    self.project_revision = self.project_revision.saturating_add(1);
                }
                return true;
            }
            MangaPanelTop(panel_id, value) => {
                if let (Some(panel), Ok(top)) = (
                    self.manga.panels.iter_mut().find(|p| p.id == panel_id),
                    value.parse::<f32>(),
                ) {
                    if panel.polygon.len() >= 4 && top.is_finite() {
                        let bottom = panel.polygon.iter().map(|p| p.y).fold(0.0_f32, f32::max);
                        let y = top.clamp(0.0, (bottom - 0.01).max(0.0));
                        panel.polygon[0].y = y;
                        panel.polygon[1].y = y;
                        self.project_revision = self.project_revision.saturating_add(1);
                    }
                }
                return true;
            }
            MangaPanelBottom(panel_id, value) => {
                if let (Some(panel), Ok(bottom)) = (
                    self.manga.panels.iter_mut().find(|p| p.id == panel_id),
                    value.parse::<f32>(),
                ) {
                    if panel.polygon.len() >= 4 && bottom.is_finite() {
                        let top = panel.polygon.iter().map(|p| p.y).fold(1.0_f32, f32::min);
                        let y = bottom.clamp((top + 0.01).min(1.0), 1.0);
                        panel.polygon[2].y = y;
                        panel.polygon[3].y = y;
                        self.project_revision = self.project_revision.saturating_add(1);
                    }
                }
                return true;
            }
            MangaPanelLeft(panel_id, value) => {
                if let (Some(panel), Ok(left)) = (
                    self.manga.panels.iter_mut().find(|p| p.id == panel_id),
                    value.parse::<f32>(),
                ) {
                    if panel.polygon.len() >= 4 && left.is_finite() {
                        let right = panel.polygon.iter().map(|p| p.x).fold(0.0_f32, f32::max);
                        let x = left.clamp(0.0, (right - 0.01).max(0.0));
                        panel.polygon[0].x = x;
                        panel.polygon[3].x = x;
                        self.project_revision = self.project_revision.saturating_add(1);
                    }
                }
                return true;
            }
            MangaPanelRight(panel_id, value) => {
                if let (Some(panel), Ok(right)) = (
                    self.manga.panels.iter_mut().find(|p| p.id == panel_id),
                    value.parse::<f32>(),
                ) {
                    if panel.polygon.len() >= 4 && right.is_finite() {
                        let left = panel.polygon.iter().map(|p| p.x).fold(1.0_f32, f32::min);
                        let x = right.clamp((left + 0.01).min(1.0), 1.0);
                        panel.polygon[1].x = x;
                        panel.polygon[2].x = x;
                        self.project_revision = self.project_revision.saturating_add(1);
                    }
                }
                return true;
            }
            MangaCrop(panel_id, shape) => {
                if let Some(panel) = self.manga.panels.iter_mut().find(|p| p.id == panel_id) {
                    if matches!(
                        shape.as_str(),
                        "rectangle" | "square" | "circle" | "polygon"
                    ) {
                        panel.crop_shape = shape;
                        self.project_revision = self.project_revision.saturating_add(1);
                    }
                }
                return true;
            }
            MangaRemovePanel(panel_id) => {
                crate::browser::detach_panel(&panel_id);
                self.manga.keyframes.retain(|key| key.panel_id != panel_id);
                self.manga.panels.retain(|p| p.id != panel_id);
                self.manga
                    .narration
                    .retain(|cue| !cue.panel_ids.contains(&panel_id));
                self.project_revision = self.project_revision.saturating_add(1);
                return true;
            }
            MangaAddFocus(panel_id) => {
                if let Some(panel) = self.manga.panels.iter().find(|p| p.id == panel_id) {
                    let center_x =
                        panel.polygon.iter().map(|p| p.x).sum::<f32>() / panel.polygon.len() as f32;
                    let center_y =
                        panel.polygon.iter().map(|p| p.y).sum::<f32>() / panel.polygon.len() as f32;
                    self.manga.keyframes.push(crate::manga::FocusKeyframe {
                        id: crate::project::fresh_id("focus"),
                        panel_id,
                        at_ms: self.track.position,
                        center_x,
                        center_y,
                        scale: 1.0,
                        hold_ms: 1000,
                        easing: "ease-in-out".into(),
                    });
                    self.project_revision = self.project_revision.saturating_add(1);
                }
                return true;
            }
            MangaAddPanel(page_id) => {
                if self.manga.pages.iter().any(|page| page.id == page_id) {
                    let order = self
                        .manga
                        .panels
                        .iter()
                        .filter(|panel| panel.page_id == page_id)
                        .map(|panel| panel.order)
                        .max()
                        .map_or(0, |order| order + 1);
                    self.manga.panels.push(MangaPanel {
                        id: crate::project::fresh_id("panel"),
                        page_id,
                        order,
                        polygon: vec![
                            crate::manga::Point { x: 0., y: 0. },
                            crate::manga::Point { x: 1., y: 0. },
                            crate::manga::Point { x: 1., y: 1. },
                            crate::manga::Point { x: 0., y: 1. },
                        ],
                        crop_shape: "rectangle".into(),
                        state: "approved".into(),
                        confidence: None,
                    });
                    self.project_revision = self.project_revision.saturating_add(1);
                }
                return true;
            }
            MangaRemoveKeyframe(id) => {
                self.manga.keyframes.retain(|keyframe| keyframe.id != id);
                self.project_revision = self.project_revision.saturating_add(1);
                return true;
            }
            MangaExport => {
                let (base_width, base_height) = match self.manga.composition.aspect_ratio.as_str() {
                    "portrait" => (1080, 1920),
                    "square" => (1080, 1080),
                    _ => (1920, 1080),
                };
                let (width, height) = self.settings.dimensions(base_width, base_height);
                let plan = serde_json::json!({"urls":[],"clips":[],"textCues":self.text_cues,"pages":self.manga,"width":width,"height":height,"title":self.film_name(),"settings":self.settings.effective()});
                self.panel = Some(crate::app::Panel::Busy);
                self.error.clear();
                let link = ctx.link().clone();
                spawn_local(async move {
                    let result = render(plan.to_string())
                        .await
                        .map(|v| v.as_string().unwrap_or_default())
                        .map_err(|v| {
                            v.as_string()
                                .unwrap_or_else(|| "Manga export failed.".into())
                        });
                    link.send_message(Finished(result));
                });
                return true;
            }
            MangaRemovePage(page_id) => {
                let asset = self
                    .manga
                    .pages
                    .iter()
                    .find(|p| p.id == page_id)
                    .map(|p| p.asset_id.clone());
                if let Some(asset_id) = asset.as_deref() {
                    crate::browser::release_manga_page(asset_id);
                }
                for p in self.manga.panels.iter().filter(|p| p.page_id == page_id) {
                    crate::browser::detach_panel(&p.id);
                }
                self.manga.pages.retain(|p| p.id != page_id);
                self.manga.panels.retain(|p| p.page_id != page_id);
                let panel_ids: std::collections::HashSet<_> =
                    self.manga.panels.iter().map(|p| p.id.as_str()).collect();
                self.manga
                    .keyframes
                    .retain(|key| panel_ids.contains(key.panel_id.as_str()));
                self.manga.narration.retain(|cue| {
                    !cue.panel_ids
                        .iter()
                        .any(|id| !panel_ids.contains(id.as_str()))
                });
                for chapter in &mut self.manga.chapters {
                    chapter.page_ids.retain(|id| id != &page_id);
                }
                if let Some(asset) = asset {
                    self.manga_pages
                        .retain(|p| p.id != page_id && p.asset_id != asset);
                }
                self.manga_page_start = self
                    .manga_page_start
                    .min(self.manga_pages.len().saturating_sub(1) / 30 * 30);
                self.project_revision += 1;
                return true;
            }
            MangaPageWindow(delta) => {
                let max = self.manga_pages.len().saturating_sub(1) / 30 * 30;
                self.manga_page_start = if delta < 0 {
                    self.manga_page_start.saturating_sub(30)
                } else {
                    (self.manga_page_start + 30).min(max)
                };
                return true;
            }
            Import(_) => return false,
            Loaded(result) => match result {
                Ok(None) => return true,
                Ok(Some(source)) => {
                    let edit = crate::timeline::Edit::Add(self.sources.len(), source.duration);
                    self.sources.push(source);
                    if self.settings.append {
                        self.cut_edit(edit);
                    }
                    return true;
                }
                Err(e) => {
                    self.error = e;
                    return true;
                }
            },
            Imported => {
                self.loading = false;
                return true;
            }
            Edit(edit) => {
                self.cut_edit(edit);
                return true;
            }
            Undo | Redo => {
                let doc = if matches!(msg, Undo) {
                    self.history.undo()
                } else {
                    self.history.redo()
                };
                if let Some(doc) = doc {
                    self.restore(doc);
                }
                return true;
            }
            Seek(t) => {
                let t = t.min(self.duration());
                let points = self.snap_points(None);
                self.go(self.snap_to(t, &points));
                self.sync();
                return true;
            }
            Step(n) => {
                let by = n * self.settings.step as i64 * 1000;
                self.go(self.track.position.saturating_add_signed(by));
                self.sync();
                return true;
            }
            FrameStep(n) => {
                // Work in whole frames so repeated steps never drift.
                let fps = self.settings.effective().fps.max(1) as f64;
                let frame = (self.track.position as f64 * fps / 1000.).round() + n as f64;
                self.go((frame.max(0.) * 1000. / fps).round() as u64);
                self.playing = false;
                self.sync();
                return true;
            }
            ToggleSnap => {
                self.snap = !self.snap;
                return true;
            }
            AddTimelineTrack(kind) => {
                crate::browser::add_track(kind);
                self.project_revision = self.project_revision.saturating_add(1);
                return true;
            }
            RemoveTimelineTrack(kind) => {
                crate::browser::remove_track(kind);
                self.project_revision = self.project_revision.saturating_add(1);
                self.sync();
                return true;
            }
            ToggleTrackFlag(track_id, flag) => {
                crate::browser::toggle_track_flag(&track_id, flag);
                self.project_revision = self.project_revision.saturating_add(1);
                self.sync();
                return true;
            }
            Play => {
                let end = self.range_ms().map_or(self.duration(), |r| r.1);
                if self.duration() == 0 {
                    return false;
                }
                if !self.playing && self.track.position + 1 >= end {
                    self.go(self.range_ms().map_or(0, |r| r.0));
                }
                self.rate = 1.;
                self.playing = !self.playing;
                self.sync();
                return true;
            }
            Panel(p) => {
                if self.loading {
                    return false;
                }
                self.error.clear();
                self.menu = None;
                if p.is_some() && self.playing {
                    self.playing = false;
                    self.sync();
                }
                if p.is_none() && self.panel == Some(crate::app::Panel::Reset) {
                    self.pending_new_title = None;
                }
                if self.panel == Some(crate::app::Panel::Agent) && p.is_none() {
                    spawn_local(async {
                        let _ = crate::browser::agent("close", "{}").await;
                    });
                }
                self.panel = p;
                if p.is_none() {
                    self.release_output();
                }
            }
            AddMarker => {
                if self.duration() == 0 || self.markers.len() >= 500 {
                    return false;
                }
                let at_ms = self.track.position;
                let n = self.markers.len() + 1;
                self.markers.push(crate::project::TimelineMarker {
                    id: crate::project::fresh_id("marker"),
                    at_ms,
                    label: format!("M{n}"),
                });
                self.markers.sort_by_key(|m| m.at_ms);
                self.project_revision = self.project_revision.saturating_add(1);
                return true;
            }
            ToggleMarker => {
                let at_ms = self.track.position;
                if let Some(pos) = self.markers.iter().position(|m| m.at_ms.abs_diff(at_ms) <= 1) {
                    self.markers.remove(pos);
                    self.project_revision = self.project_revision.saturating_add(1);
                    return true;
                }
                ctx.link().send_message(AddMarker);
                return false;
            }
            SeekMarker(id) => {
                if let Some(at_ms) = self.markers.iter().find(|m| m.id == id).map(|m| m.at_ms) {
                    ctx.link().send_message(Seek(at_ms));
                }
                return false;
            }
            RemoveMarker(id) => {
                let before = self.markers.len();
                self.markers.retain(|m| m.id != id);
                if self.markers.len() != before {
                    self.project_revision = self.project_revision.saturating_add(1);
                    return true;
                }
                return false;
            }
            SaveProject => {
                self.playing = false;
                self.sync();
                if !self.has_content() {
                    self.error = "Add something to the project first.".into();
                    return true;
                }
                let payload = self.payload();
                self.release_output();
                self.panel = Some(crate::app::Panel::Saving);
                let link = ctx.link().clone();
                spawn_local(async move {
                    let r = save_project(payload.to_string())
                        .await
                        .map(|v| v.as_string().unwrap_or_default())
                        .map_err(|v| {
                            v.as_string().unwrap_or_else(|| {
                                js_sys::Reflect::get(&v, &JsValue::from_str("message"))
                                    .ok()
                                    .and_then(|m| m.as_string())
                                    .unwrap_or_else(|| "Could not save project.".into())
                            })
                        });
                    link.send_message(SaveFinished(r));
                });
                return true;
            }
            SaveFinished(Ok(url)) => {
                self.download = url;
                self.project_download = true;
                self.subtitle_download = false;
                self.panel = Some(crate::app::Panel::Download);
                return true;
            }
            SaveFinished(Err(e)) => {
                self.error = e;
                self.panel = None;
                return true;
            }
            OpenProject(file) => {
                self.loading = true;
                self.error.clear();
                let link = ctx.link().clone();
                spawn_local(async move {
                    let result = open_project(file)
                        .await
                        .map(|v| v.as_string().unwrap_or_default())
                        .map_err(|v| v.as_string().unwrap_or("Could not open project.".into()));
                    link.send_message(ProjectOpened(result));
                });
                return true;
            }
            ProjectOpened(Err(e)) => {
                self.loading = false;
                self.error = e;
                return true;
            }
            ProjectOpened(Ok(json)) => {
                struct PendingOpen;
                impl Drop for PendingOpen {
                    fn drop(&mut self) {
                        crate::browser::finish_open(false);
                    }
                }
                let _pending = PendingOpen;
                #[derive(serde::Deserialize)]
                struct Opened {
                    project: Project,
                    sources: Vec<Source>,
                    #[serde(default)]
                    pages: Vec<MangaPageView>,
                    manga: Option<MangaProject>,
                    #[serde(default)]
                    markers: Vec<crate::project::TimelineMarker>,
                }
                let opened: Opened = match serde_json::from_str(&json) {
                    Ok(x) => x,
                    Err(e) => {
                        self.loading = false;
                        self.error = e.to_string();
                        return true;
                    }
                };
                if let Err(e) = opened.project.validate() {
                    self.loading = false;
                    self.error = e;
                    return true;
                }
                let manga_asset_ids: Vec<&str> = opened.project.plugins.get("manga-recap")
                    .and_then(|m| m.get("pages"))
                    .and_then(|pages| pages.as_array())
                    .into_iter().flatten()
                    .filter_map(|page| page.get("assetId").and_then(|id| id.as_str()))
                    .collect();
                let visual_assets: Vec<_> = opened
                    .project
                    .assets
                    .iter()
                    .filter(|a| a.kind == "video" || (a.kind == "image" && !manga_asset_ids.contains(&a.id.as_str())))
                    .collect();
                if opened.sources.len() != visual_assets.len()
                    || opened
                        .sources
                        .iter()
                        .zip(&visual_assets)
                        .any(|(source, asset)| {
                            source.id != asset.id
                                || source.kind != asset.kind
                                || (asset.kind == "video" && source.duration.abs_diff(asset.duration_ms) > 100)
                        })
                {
                    self.loading = false;
                    self.error = "Project media does not match its manifest.".into();
                    return true;
                }
                crate::browser::finish_open(true);
                self.agent_host = AgentControl::default();
                self.agent_context.clear();
                self.agent_input.clear();
                self.agent_output.clear();
                self.playing = false;
                for source in &self.sources {
                    crate::browser::release_source(&source.url, &source.thumb);
                }
                let mut track = crate::timeline::Track::default();
                for clip in &opened.project.clips {
                    let Some(source) = visual_assets.iter().position(|a| a.id == clip.asset_id)
                    else {
                        self.loading = false;
                        self.error = "Missing project source.".into();
                        return true;
                    };
                    track.clips.push(crate::timeline::Clip {
                        id: clip.id.clone(),
                        source,
                        start: clip.in_ms,
                        end: clip.out_ms,
                        muted: clip.muted,
                speed: clip.speed,
                look: clip.look.clone(),
                    });
                }
                self.track = track;
                self.project_id = opened.project.project_id.clone();
                self.project_revision = opened.project.revision;
                self.sources = opened.sources;
                self.manga = opened.manga.unwrap_or_default();
                self.active_chapter = self
                    .manga
                    .chapters
                    .first()
                    .map(|c| c.id.clone())
                    .unwrap_or_default();
                self.manga_pages = opened.pages;
                self.manga_series.clear();
                self.manga_search.clear();
                self.manga_provider_busy = false;
                self.manga_page_start = 0;
                self.new_manga_chapter = false;
                self.title = opened.project.title;
                self.home_title = self.title.clone();
                self.home = false;
                self.active_project = true;
                self.text_cues = opened.project.text_cues;
                self.markers = opened.markers;
                self.markers.sort_by_key(|m| m.at_ms);
                if let Ok(s) =
                    serde_json::from_value::<Settings>(opened.project.export_settings)
                {
                    if s.valid() {
                        self.settings = s.on_device(&self.settings);
                    }
                }
                self.loading = false;
                self.panel = None;
                self.project_download = false;
                self.subtitle_download = false;
                self.release_output();
                self.selection = Selection::Clip;
                self.drag = None;
                self.range = (None, None);
                self.fitted = true;
                self.history.reset(self.doc());
                self.sent.borrow_mut().clear();
                self.save_locally();
                ctx.link().send_message(Msg::SyncProject);
                return true;
            }
            Reset => {
                self.agent_host = AgentControl::default();
                self.agent_context.clear();
                self.agent_input.clear();
                self.agent_output.clear();
                self.track = Track::default();
                self.selection = Selection::Clip;
                self.drag = None;
                self.range = (None, None);
                self.notice.clear();
                self.playing = false;
                self.sources.clear();
                self.manga = MangaProject::default();
                self.active_chapter.clear();
                self.manga_series.clear();
                self.manga_search.clear();
                self.new_manga_chapter = false;
                self.manga_pages.clear();
                self.manga_page_start = 0;
                self.manga_provider_busy = false;
                self.text_cues.clear();
                self.markers.clear();
                self.title = "Untitled project".into();
                self.home_title = "Untitled project".into();
                self.home = true;
                self.active_project = false;
                self.project_id = crate::project::fresh_id("project");
                self.project_revision = 0;
                self.project_download = false;
                self.release_output();
                self.fitted = true;
                self.zoom = 40.;
                self.panel = None;
                clear();
                self.sent.borrow_mut().clear();
                self.history.reset(self.doc());
                Self::load_locals(ctx);
                return true;
            }
            Export => {
                let plan = self.plan();
                self.playing = false;
                self.sync();
                self.panel = Some(crate::app::Panel::Busy);
                self.error.clear();
                let link = ctx.link().clone();
                spawn_local(async move {
                    let result = render(plan.to_string())
                        .await
                        .map(|v| v.as_string().unwrap_or_default())
                        .map_err(|v| v.as_string().unwrap_or_else(|| "Export failed.".into()));
                    link.send_message(Finished(result));
                });
                return true;
            }
            Cancel => {
                cancel();
                return false;
            }
            Finished(Ok(url)) => {
                self.project_download = false;
                self.subtitle_download = false;
                self.download = url;
                self.panel = Some(crate::app::Panel::Download);
                return true;
            }
            Finished(Err(e)) => {
                self.error = e;
                self.panel = Some(crate::app::Panel::Export);
                return true;
            }
        }
        true
    }
}
