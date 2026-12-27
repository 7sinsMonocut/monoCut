use crate::browser::{
    cancel, clear, open_project, preview, probe, render, save_project, subtitle_export, Source,
};
use crate::{
    agent::{AgentControl, Batch},
    manga::{Chapter, MangaProject, Page, Panel as MangaPanel},
    project::Project,
    settings::Settings,
    timeline::{Edit, Editor},
};
use gloo_events::EventListener;
use wasm_bindgen::prelude::*;
use wasm_bindgen_futures::{spawn_local, JsFuture};
use web_sys::{File, HtmlImageElement, HtmlInputElement, HtmlVideoElement, KeyboardEvent, PointerEvent};
use yew::prelude::*;

#[derive(PartialEq, Clone, Copy)]
pub enum Panel {
    Settings,
    Export,
    Busy,
    Saving,
    Download,
    Reset,
    Agent,
    Text,
    Manga,
}

#[derive(Clone, Copy)]
pub enum TrimEdge {
    In,
    Out,
}

struct TrimDrag {
    index: usize,
    edge: TrimEdge,
    x: f64,
    width: f64,
    start: u64,
    end: u64,
    before: crate::timeline::Track,
}

pub enum Msg {
    Studio,
    StudioDone(Result<String, String>),
    Import(Vec<File>),
    Loaded(Result<Source, String>),
    Imported,
    Edit(Edit),
    Select(usize),
    Undo,
    Redo,
    Seek(u64),
    Step(i64),
    Play,
    Tick,
    Ended,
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
    Zoom(u32),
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
    TrimStart(usize, TrimEdge, f64, f64),
    TrimMove(f64),
    TrimEnd,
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
    pub editor: Editor,
    pub sources: Vec<Source>,
    pub settings: Settings,
    pub title: String,
    pub home_title: String,
    pub home: bool,
    pub active_project: bool,
    pub recent_projects: Vec<String>,
    pub pending_new_title: Option<String>,
    pub studio_active: bool,
    pub project_id: String,
    pub project_revision: u64,
    pub player: NodeRef,
    pub image_player: NodeRef,
    pub picker: NodeRef,
    pub project_picker: NodeRef,
    pub project_download: bool,
    pub playing: bool,
    pub loading: bool,
    pub panel: Option<Panel>,
    pub error: String,
    pub download: String,
    pub zoom: u32,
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
    trim_drag: Option<TrimDrag>,
    _keys: EventListener,
    _pointer_move: EventListener,
    _pointer_up: EventListener,
}

#[derive(Clone, Debug, serde::Deserialize)]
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
const PROJECTS_KEY: &str = "monocut.recent-projects";

fn storage() -> Option<web_sys::Storage> {
    web_sys::window()?.local_storage().ok()?
}

fn recent_projects() -> Vec<String> {
    storage()
        .and_then(|s| s.get_item(PROJECTS_KEY).ok().flatten())
        .and_then(|value| serde_json::from_str::<Vec<String>>(&value).ok())
        .unwrap_or_default()
}

fn remember_project(title: &str) -> Vec<String> {
    let mut recent = recent_projects();
    recent.retain(|name| name != title);
    recent.insert(0, title.to_string());
    recent.truncate(8);
    if let (Some(s), Ok(value)) = (storage(), serde_json::to_string(&recent)) {
        let _ = s.set_item(PROJECTS_KEY, &value);
    }
    recent
}

fn shortcuts(e: &KeyboardEvent) -> Option<Msg> {
    if e.key() == "Escape" {
        return Some(Msg::Panel(None));
    }
    let element = e.target()?.dyn_into::<web_sys::Element>().ok()?;
    let tag = element.tag_name();
    if (matches!(tag.as_str(), "INPUT" | "SELECT" | "TEXTAREA") && element.class_name() != "scrub")
        || e.alt_key()
    {
        return None;
    }
    let key = e.key().to_lowercase();
    if e.ctrl_key() || e.meta_key() {
        return match key.as_str() {
            "z" if !e.shift_key() => Some(Msg::Undo),
            "z" | "y" => Some(Msg::Redo),
            _ => None,
        };
    }
    match key.as_str() {
        " " if tag != "BUTTON" => Some(Msg::Play),
        "s" => Some(Msg::Edit(Edit::Split)),
        "m" => Some(Msg::ToggleMarker),
        "," => Some(Msg::FrameStep(-1)),
        "." => Some(Msg::FrameStep(1)),
        "delete" | "backspace" => Some(Msg::Edit(Edit::Remove)),
        "arrowleft" => Some(Msg::Step(-1)),
        "arrowright" => Some(Msg::Step(1)),
        _ => None,
    }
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
                duration_ms: source.duration,
            })
            .collect();
        project.clips = self
            .editor
            .track
            .clips
            .iter()
            .map(|clip| crate::project::Clip {
                id: clip.id.clone(),
                asset_id: self.sources[clip.source].id.clone(),
                in_ms: clip.start,
                out_ms: clip.end,
                muted: clip.muted,
            })
            .collect();
        project
    }

    pub fn active_text(&self) -> impl Iterator<Item = &crate::project::TextCue> {
        let hide_all = crate::browser::captions_hidden();
        self.text_cues.iter().filter(move |cue| {
            !hide_all
                && !crate::browser::cue_hidden(&cue.id)
                && cue.start_ms <= self.editor.track.position
                && self.editor.track.position < cue.end_ms
        })
    }

    fn snap_time(&self, raw: u64, total: u64) -> u64 {
        if !self.snap || total == 0 {
            return raw.min(total);
        }
        let threshold = (total / 80).clamp(40, 250);
        let mut best = raw.min(total);
        let mut best_dist = threshold + 1;
        let mut consider = |point: u64| {
            let d = point.abs_diff(raw);
            if d < best_dist {
                best_dist = d;
                best = point.min(total);
            }
        };
        consider(0);
        consider(total);
        let mut offset = 0;
        for c in &self.editor.track.clips {
            offset += c.duration();
            consider(offset);
        }
        for m in &self.markers {
            consider(m.at_ms);
        }
        for cue in &self.text_cues {
            consider(cue.start_ms);
            consider(cue.end_ms);
        }
        if let Ok(summary) = serde_json::from_str::<serde_json::Value>(&crate::browser::layer_summary()) {
            if let Some(items) = summary.get("items").and_then(|v| v.as_array()) {
                for item in items {
                    if let Some(s) = item.get("start").and_then(|v| v.as_u64()) {
                        consider(s);
                    }
                    if let Some(e) = item.get("end").and_then(|v| v.as_u64()) {
                        consider(e);
                    }
                }
            }
        }
        best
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
            });
        }
        track.selected = self
            .editor
            .track
            .selected
            .min(track.clips.len().saturating_sub(1));
        track.select(track.selected);
        self.editor.replace_track(track);
        self.project_revision = project.revision;
        self.sync();
        Ok(())
    }

    pub fn duration(&self) -> u64 {
        if self.editor.track.clips.is_empty() {
            (crate::browser::layer_duration() as u64).max(
                self.text_cues
                    .iter()
                    .map(|c| c.end_ms)
                    .max()
                    .unwrap_or_default(),
            )
        } else {
            self.editor.track.duration()
        }
    }

    fn sync(&self) {
        let Some(player) = self.player.cast::<HtmlVideoElement>() else {
            return;
        };
        let track = &self.editor.track;
        if let Some(c) = track.current() {
            let source = &self.sources[c.source];
            if source.kind == "image" {
                if let Some(image) = self.image_player.cast::<HtmlImageElement>() {
                    if image.src() != source.url { image.set_src(&source.url); }
                }
                preview(&player, "", track.position as f64, c.end as f64, true, self.playing, self.settings.eco, track.position as f64);
                return;
            }
            if let Some(image) = self.image_player.cast::<HtmlImageElement>() { image.set_src(""); }
            preview(
                &player,
                &source.url,
                track.source_time() as f64,
                c.end as f64,
                c.muted,
                self.playing,
                self.settings.eco,
                track.position as f64,
            );
        } else {
            let end = self.duration();
            let at = track.position.min(end) as f64;
            preview(
                &player,
                "",
                at,
                end as f64,
                true,
                self.playing && end > 0,
                self.settings.eco,
                at,
            );
        }
    }

    pub fn size(&self) -> (u32, u32) {
        self.editor.track.clips.first().map_or_else(
            || self.settings.dimensions(1920, 1080),
            |c| {
                let s = &self.sources[c.source];
                self.settings.dimensions(s.width, s.height)
            },
        )
    }

    fn load(&mut self, ctx: &Context<Self>, files: Vec<File>) {
        self.loading = true;
        let link = ctx.link().clone();
        spawn_local(async move {
            for file in files {
                let result = probe(file)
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
            .unwrap_or_else(|| Settings {
                format: if crate::browser::apple() {
                    "mp4"
                } else {
                    "webm"
                }
                .into(),
                eco: crate::browser::economical(),
                ..Settings::default()
            });
        let link = ctx.link().clone();
        let keys = EventListener::new(&web_sys::window().unwrap(), "keydown", move |event| {
            if let Some(msg) = shortcuts(event.unchecked_ref()) {
                event.prevent_default();
                link.send_message(msg);
            }
        });
        let link = ctx.link().clone();
        let pointer_move =
            EventListener::new(&web_sys::window().unwrap(), "pointermove", move |event| {
                link.send_message(Msg::TrimMove(
                    event.unchecked_ref::<PointerEvent>().client_x() as f64,
                ));
            });
        let link = ctx.link().clone();
        let pointer_up = EventListener::new(&web_sys::window().unwrap(), "pointerup", move |_| {
            link.send_message(Msg::TrimEnd)
        });
        Self {
            editor: Editor::default(),
            sources: vec![],
            settings,
            title: "Untitled project".into(),
            home_title: "Untitled project".into(),
            home: true,
            active_project: false,
            recent_projects: recent_projects(),
            pending_new_title: None,
            studio_active: false,
            project_id: crate::project::fresh_id("project"),
            project_revision: 0,
            picker: NodeRef::default(),
            project_picker: NodeRef::default(),
            project_download: false,
            player: NodeRef::default(),
            image_player: NodeRef::default(),
            playing: false,
            loading: false,
            error: String::new(),
            download: String::new(),
            panel: None,
            zoom: 1,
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
            trim_drag: None,
            _keys: keys,
            _pointer_move: pointer_move,
            _pointer_up: pointer_up,
        }
    }

    fn update(&mut self, ctx: &Context<Self>, msg: Msg) -> bool {
        use Msg::*;
        if self.studio_active && !matches!(msg, StudioDone(_)) {
            return false;
        }
        if self.home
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
            )
        {
            return false;
        }
        if matches!(
            self.panel,
            Some(crate::app::Panel::Busy | crate::app::Panel::Saving)
        ) && !matches!(msg, Cancel | Finished(_) | SaveFinished(_))
        {
            return false;
        }
        if self.loading && matches!(msg, OpenProject(_) | Reset | SaveProject | ImportManga(_)) {
            return false;
        }
        let mix_duration = if self.editor.track.clips.is_empty()
            && matches!(msg, Seek(_) | Step(_) | FrameStep(_) | Play | Tick | Ended)
        {
            self.duration()
        } else {
            0
        };
        let snap_seek = matches!(msg, Seek(_));
        let track_total = if snap_seek { self.duration() } else { 0 };
        let snapped_target = if let Seek(t) = msg {
            if t == u64::MAX {
                track_total
            } else {
                self.snap_time(t, track_total)
            }
        } else {
            0
        };
        let track = &mut self.editor.track;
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
                self.home = true;
            }
            ResumeProject => {
                self.home = false;
            }
            SyncProject => {
                self.sync();
                return false;
            }
            NewProject => {
                let title = self.home_title.trim().to_string();
                if !self.sources.is_empty() || !self.text_cues.is_empty() || !self.markers.is_empty() || !self.manga.pages.is_empty() || crate::browser::has_layers() {
                    self.pending_new_title = Some(if title.is_empty() { "Untitled project".into() } else { title });
                    self.panel = Some(crate::app::Panel::Reset);
                    return true;
                }
                let _ = yew::Component::update(self, ctx, Reset);
                self.title = if title.is_empty() { "Untitled project".into() } else { title };
                self.home_title = self.title.clone();
                self.home = false;
                self.active_project = true;
                return true;
            }
            ConfirmNewProject => {
                let title=self.pending_new_title.take().unwrap_or_else(||"Untitled project".into());
                let _=yew::Component::update(self,ctx,Reset);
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
                let (width, height) = self.size();
                let (pw, ph) = match self.manga.composition.aspect_ratio.as_str() {
                    "portrait" => (1080, 1920),
                    "square" => (1080, 1080),
                    _ => (1920, 1080),
                };
                let data = serde_json::json!({
                    "urls": self.sources.iter().map(|s| &s.url).collect::<Vec<_>>(),
                    "kinds": self.sources.iter().map(|s| &s.kind).collect::<Vec<_>>(),
                    "clips":self.editor.track.clips,"textCues":self.text_cues,
                    "width":width,"height":height,"settings":self.settings.effective(),
                    "pages":self.manga,"pageSize":self.settings.dimensions(pw,ph),
                    "position":self.editor.track.position,
                    "usePages":self.panel==Some(crate::app::Panel::Manga),
                    "useText":self.panel==Some(crate::app::Panel::Text)
                });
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
                            self.editor.track.position =
                                self.editor.track.position.min(self.duration());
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
                if let Some(p) = self.player.cast::<HtmlVideoElement>() {
                    let _ = p.pause();
                }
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
            Zoom(n) => {
                self.zoom = n.clamp(1, 8);
                return true;
            }
            Config(s) => {
                if s.valid() {
                    if let Some(store) = storage() {
                        let _ = store.set_item(KEY, &serde_json::to_string(&s).unwrap());
                    }
                    self.settings = s;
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
                let start_ms = self.editor.track.position;
                self.text_cues.push(crate::project::TextCue {
                    id: crate::project::fresh_id("cue"),
                    text: text.into(),
                    start_ms,
                    end_ms: start_ms.saturating_add(4000),
                    kind: self.draft_kind.clone(),
                    font_size: if self.draft_kind == "title" { 48 } else { 32 },
                    font_family: self.draft_font.clone(),
                    position_x: 50,
                    position_y: if self.draft_kind == "title" { 35 } else { 84 },
                    max_width: 90,
                    alignment: "center".into(),
                    color: "#ffffff".into(),
                    outline: true,
                    background: false,
                });
                self.project_revision = self.project_revision.saturating_add(1);
                self.agent_host = AgentControl::default();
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
                let plain_text = file.name().to_lowercase().ends_with(".txt");
                let link = ctx.link().clone();
                spawn_local(async move {
                    let result = JsFuture::from(file.text())
                        .await
                        .map_err(|_| "Could not read subtitle file.".to_string())
                        .and_then(|value| {
                            let text = value.as_string().unwrap_or_default();
                            if plain_text {
                                crate::subtitle::parse_plain_text(&text)
                            } else {
                                crate::subtitle::parse(&text)
                            }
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
                let content = if format == "vtt" {
                    crate::subtitle::export_vtt(&subtitles)
                } else {
                    crate::subtitle::export_srt(&subtitles)
                };
                self.release_output();
                self.download = subtitle_export(content, &format);
                self.subtitle_download = true;
                self.subtitle_format = format;
                self.project_download = false;
                self.panel = Some(crate::app::Panel::Download);
                return true;
            }
            TrimStart(index, edge, x, width) => {
                let Some(clip) = self.editor.track.clips.get(index) else {
                    return false;
                };
                if width <= 0.0 {
                    return false;
                }
                self.trim_drag = Some(TrimDrag {
                    index,
                    edge,
                    x,
                    width,
                    start: clip.start,
                    end: clip.end,
                    before: self.editor.track.clone(),
                });
                return true;
            }
            TrimMove(x) => {
                let Some(drag) = self.trim_drag.as_ref() else {
                    return false;
                };
                let timeline_duration = drag.before.duration();
                let Some(clip) = track.clips.get_mut(drag.index) else {
                    return false;
                };
                let delta = (x - drag.x) / drag.width * timeline_duration as f64;
                match drag.edge {
                    TrimEdge::In => {
                        let max_start = drag.end.saturating_sub(crate::timeline::MIN_CLIP);
                        clip.start = (drag.start as f64 + delta)
                            .round()
                            .clamp(0.0, max_start as f64)
                            as u64;
                    }
                    TrimEdge::Out => {
                        let source_end = self.sources[clip.source].duration;
                        let min_end = drag
                            .start
                            .saturating_add(crate::timeline::MIN_CLIP)
                            .min(source_end);
                        clip.end = (drag.end as f64 + delta)
                            .round()
                            .clamp(min_end as f64, source_end as f64)
                            as u64;
                    }
                }
                track.seek(track.position);
                self.sync();
                return true;
            }
            TrimEnd => {
                if let Some(drag) = self.trim_drag.take() {
                    let changed = self.editor.track != drag.before;
                    self.editor.commit_live_edit(drag.before);
                    if changed {
                        self.project_revision = self.project_revision.saturating_add(1);
                        self.agent_host = AgentControl::default();
                    }
                    return true;
                }
                return false;
            }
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
                        at_ms: self.editor.track.position,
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
                let plan = serde_json::json!({"urls":[],"clips":[],"textCues":self.text_cues,"pages":self.manga,"width":width,"height":height,"settings":self.settings.effective()});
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
                Ok(source) => {
                    self.project_revision = self.project_revision.saturating_add(1);
                    self.agent_host = AgentControl::default();
                    let edit = crate::timeline::Edit::Add(self.sources.len(), source.duration);
                    self.sources.push(source);
                    if self.settings.append {
                        let _ = self.editor.edit(edit);
                    }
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
                self.error.clear();
                let before = self.editor.track.clone();
                if let Err(e) = self.editor.edit(edit) {
                    self.error = e.into();
                } else if self.editor.track != before {
                    self.agent_host = AgentControl::default();
                    self.project_revision = self.project_revision.saturating_add(1);
                }
            }
            Select(i) => track.select(i),
            Undo => {
                let before = self.editor.track.clone();
                self.editor.undo();
                if self.editor.track != before {
                    self.agent_host = AgentControl::default();
                    self.project_revision = self.project_revision.saturating_add(1);
                }
            }
            Redo => {
                let before = self.editor.track.clone();
                self.editor.redo();
                if self.editor.track != before {
                    self.agent_host = AgentControl::default();
                    self.project_revision = self.project_revision.saturating_add(1);
                }
            }
            Seek(_) if track.clips.is_empty() => track.position = snapped_target.min(mix_duration),
            Step(n) if track.clips.is_empty() => {
                track.position = track
                    .position
                    .saturating_add_signed(n * self.settings.step as i64 * 1000)
                    .min(mix_duration)
            }
            FrameStep(n) => {
                let frame_ms = (1000.0 / self.settings.effective().fps.max(1) as f64).round() as i64;
                let max_t = if track.clips.is_empty() {
                    mix_duration
                } else {
                    track.duration()
                };
                let next = track.position.saturating_add_signed(n * frame_ms.max(1)).min(max_t);
                if track.clips.is_empty() {
                    track.position = next;
                } else {
                    track.seek(next);
                }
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
            Seek(_) => track.seek(snapped_target),
            Step(n) => track.seek(
                track
                    .position
                    .saturating_add_signed(n * self.settings.step as i64 * 1000),
            ),
            Play if track.clips.is_empty() && mix_duration > 0 => {
                if track.position >= mix_duration {
                    track.position = 0;
                }
                self.playing = !self.playing;
                self.sync();
                return true;
            }
            Play => {
                if track.clips.is_empty() {
                    return false;
                }
                if track.position == track.duration() {
                    track.seek(0);
                }
                self.playing = !self.playing;
                self.sync();
                return true;
            }
            Tick if self.playing && track.clips.is_empty() => {
                track.position = (crate::browser::monitor_time() as u64).min(mix_duration);
                return true;
            }
            Ended if self.playing && track.clips.is_empty() => {
                self.playing = self.settings.repeat && mix_duration > 0;
                track.position = if self.playing { 0 } else { mix_duration };
                self.sync();
                return true;
            }
            Tick if self.playing => {
                if let Some(c) = track.current() {
                    let p = self.player.cast::<HtmlVideoElement>().unwrap();
                    if p.seeking() || p.paused() {
                        return false;
                    }
                    let t = (p.current_time() * 1000.).round() as u64;
                    let position = track.offset(track.selected) + t.clamp(c.start, c.end) - c.start;
                    if position == track.position {
                        return false;
                    }
                    track.position = position;
                    return true;
                }
                return false;
            }
            Ended if self.playing => {
                if track.selected + 1 < track.clips.len() {
                    track.select(track.selected + 1);
                } else if self.settings.repeat {
                    track.seek(0);
                } else {
                    track.seek(track.duration());
                    self.playing = false;
                }
                self.sync();
                return true;
            }
            Tick | Ended => return false,
            Panel(p) => {
                if self.loading {
                    return false;
                }
                self.error.clear();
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
                let at_ms = self.editor.track.position;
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
                let at_ms = self.editor.track.position;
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
                if self.sources.is_empty()
                    && self.manga.chapters.is_empty()
                    && self.text_cues.is_empty()
                    && self.markers.is_empty()
                    && !crate::browser::has_layers()
                {
                    return false;
                }
                let project_metadata = serde_json::json!({
                    "projectId":self.project_id,
                    "revision":self.project_revision
                });
                let mut export_settings = serde_json::to_value(&self.settings).unwrap_or_default();
                if let Some(settings) = export_settings.as_object_mut() {
                    settings.remove("plugins");
                }
                let mut payload = serde_json::json!({
                    "title":self.title,
                    "assets":self.sources.iter().map(|s|serde_json::json!({"id":s.id,"name":s.name,"url":s.url,"duration":s.duration,"kind":s.kind})).collect::<Vec<_>>(),
                    "clips":self.editor.track.clips,"exportSettings":export_settings
                    ,"textCues":self.text_cues,"mangaData":self.manga,"markers":self.markers
                });
                if let Some(o) = payload.as_object_mut() {
                    o.insert("projectMetadata".into(), project_metadata);
                }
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
                self.recent_projects = remember_project(&self.title);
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
                                || source.duration.abs_diff(asset.duration_ms) > 100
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
                    });
                }
                self.editor.replace_track(track);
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
                self.recent_projects = remember_project(&self.title);
                self.home = false;
                self.active_project = true;
                self.text_cues = opened.project.text_cues;
                self.markers = opened.markers;
                self.markers.sort_by_key(|m| m.at_ms);
                if let Ok(mut s) =
                    serde_json::from_value::<Settings>(opened.project.export_settings)
                {
                    if s.valid() {
                        s.plugins = self.settings.plugins.clone();
                        self.settings = s;
                    }
                }
                self.loading = false;
                self.panel = None;
                self.project_download = false;
                self.subtitle_download = false;
                self.release_output();
                self.sync();
                ctx.link().send_message(Msg::SyncProject);
                return true;
            }
            Reset => {
                self.agent_host = AgentControl::default();
                self.agent_context.clear();
                self.agent_input.clear();
                self.agent_output.clear();
                self.editor = Editor::default();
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
                self.zoom = 1;
                self.panel = None;
                clear();
            }
            Export => {
                let (width, height) = self.size();
                let plan = serde_json::json!({
                    "urls": self.sources.iter().map(|s| &s.url).collect::<Vec<_>>(),
                    "kinds": self.sources.iter().map(|s| &s.kind).collect::<Vec<_>>(),
                    "clips":self.editor.track.clips, "textCues":self.text_cues,
                    "width":width,"height":height,"settings":self.settings.effective()
                });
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
        self.playing = false;
        self.sync();
        true
    }

    fn view(&self, ctx: &Context<Self>) -> Html {
        if self.home { self.project_home(ctx) } else { self.workspace(ctx) }
    }
}
