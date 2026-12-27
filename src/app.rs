use crate::browser::{cancel, clear, open_project, preview, probe, render, save_project, Source};
use crate::{
    project::Project,
    settings::Settings,
    timeline::{Edit, Editor},
};
use gloo_events::EventListener;
use wasm_bindgen::prelude::*;
use wasm_bindgen_futures::spawn_local;
use web_sys::{File, HtmlVideoElement, KeyboardEvent};
use yew::prelude::*;

#[derive(PartialEq, Clone, Copy)]
pub enum Panel {
    Settings,
    Export,
    Busy,
    Saving,
    Download,
    Reset,
}

pub enum Msg {
    Import(Vec<File>),
    Sample,
    Loaded(Result<Source, String>, bool),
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
}

pub struct App {
    pub editor: Editor,
    pub sources: Vec<Source>,
    pub settings: Settings,
    pub title: String,
    pub project_id: String,
    pub project_revision: u64,
    pub player: NodeRef,
    pub picker: NodeRef,
    pub project_picker: NodeRef,
    pub project_download: bool,
    pub playing: bool,
    pub loading: bool,
    pub panel: Option<Panel>,
    pub error: String,
    pub download: String,
    pub zoom: u32,
    _keys: EventListener,
}

const KEY: &str = "monocut.settings.v1";

fn storage() -> Option<web_sys::Storage> {
    web_sys::window()?.local_storage().ok()?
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
        "delete" | "backspace" => Some(Msg::Edit(Edit::Remove)),
        "arrowleft" => Some(Msg::Step(-1)),
        "arrowright" => Some(Msg::Step(1)),
        _ => None,
    }
}

impl App {
    fn sync(&self) {
        let player = self.player.cast::<HtmlVideoElement>().unwrap();
        let track = &self.editor.track;
        if let Some(c) = track.current() {
            preview(
                &player,
                &self.sources[c.source].url,
                track.source_time() as f64,
                c.end as f64,
                c.muted,
                self.playing,
                self.settings.eco,
            );
        } else {
            preview(&player, "", 0., 0., true, false, false);
        }
    }

    pub fn size(&self) -> (u32, u32) {
        self.editor.track.clips.first().map_or((16, 9), |c| {
            let s = &self.sources[c.source];
            self.settings.dimensions(s.width, s.height)
        })
    }

    fn load(&mut self, ctx: &Context<Self>, files: Vec<Option<File>>, sample: bool) {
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
                link.send_message(Msg::Loaded(result, sample));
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
        Self {
            editor: Editor::default(),
            sources: vec![],
            settings,
            title: "Untitled project".into(),
            project_id: crate::project::fresh_id("project"),
            project_revision: 0,
            picker: NodeRef::default(),
            project_picker: NodeRef::default(),
            project_download: false,
            player: NodeRef::default(),
            playing: false,
            loading: false,
            error: String::new(),
            download: String::new(),
            panel: None,
            zoom: 1,
            _keys: keys,
        }
    }

    fn update(&mut self, ctx: &Context<Self>, msg: Msg) -> bool {
        use Msg::*;
        if self.panel.is_some()
            && !matches!(
                msg,
                Panel(_)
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
        let track = &mut self.editor.track;
        match msg {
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
            Import(files) if !self.loading && !files.is_empty() => {
                self.error.clear();
                self.load(ctx, files.into_iter().map(Some).collect(), false);
            }
            Sample if !self.loading => {
                if let Some(i) = self.sources.iter().position(|s| s.sample) {
                    ctx.link().send_message(Edit(crate::timeline::Edit::Add(
                        i,
                        self.sources[i].duration,
                    )));
                    return false;
                }
                self.load(ctx, vec![None], true);
            }
            Import(_) | Sample => return false,
            Loaded(result, sample) => match result {
                Ok(source) => {
                    let edit = crate::timeline::Edit::Add(self.sources.len(), source.duration);
                    self.sources.push(source);
                    if self.settings.append || sample {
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
                if let Err(e) = self.editor.edit(edit) {
                    self.error = e.into();
                }
            }
            Select(i) => track.select(i),
            Undo => self.editor.undo(),
            Redo => self.editor.redo(),
            Seek(t) => track.seek(t),
            Step(n) => track.seek(
                track
                    .position
                    .saturating_add_signed(n * self.settings.step as i64 * 1000),
            ),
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
                self.panel = p;
                if p.is_none() {
                    self.release_output();
                }
            }
            SaveProject => {
                if self.sources.is_empty() {
                    return false;
                }
                self.project_revision += 1;
                let project_metadata = serde_json::json!({
                    "projectId":self.project_id,
                    "revision":self.project_revision
                });
                let mut payload = serde_json::json!({
                    "title":self.title,
                    "assets":self.sources.iter().map(|s|serde_json::json!({"id":s.id,"name":s.name,"url":s.url,"duration":s.duration})).collect::<Vec<_>>(),
                    "clips":self.editor.track.clips,"exportSettings":self.settings
                });
                if let Some(o) = payload.as_object_mut() {
                    o.insert("projectMetadata".into(), project_metadata);
                }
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
                self.release_output();
                self.download = url;
                self.project_download = true;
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
                #[derive(serde::Deserialize)]
                struct Opened {
                    project: Project,
                    sources: Vec<Source>,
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
                if opened.sources.len() != opened.project.assets.len()
                    || opened
                        .sources
                        .iter()
                        .zip(&opened.project.assets)
                        .any(|(source, asset)| source.id != asset.id)
                {
                    self.loading = false;
                    self.error = "Project media does not match its manifest.".into();
                    return true;
                }
                for source in &self.sources {
                    crate::browser::release_source(&source.url, &source.thumb);
                }
                let mut track = crate::timeline::Track::default();
                for clip in &opened.project.clips {
                    let Some(source) = opened
                        .project
                        .assets
                        .iter()
                        .position(|a| a.id == clip.asset_id)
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
                self.title = opened.project.title;
                if let Ok(s) = serde_json::from_value::<Settings>(opened.project.export_settings) {
                    if s.valid() {
                        self.settings = s;
                    }
                }
                self.loading = false;
                self.panel = None;
                self.project_download = false;
                self.release_output();
                self.sync();
                return true;
            }
            Reset => {
                self.editor = Editor::default();
                self.sources.clear();
                self.title = "Untitled project".into();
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
                    "clips":self.editor.track.clips, "width":width,"height":height,"settings":self.settings.effective()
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
        self.workspace(ctx)
    }
}
