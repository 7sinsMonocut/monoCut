use crate::{
    app::{App, Msg, Panel},
    icons::icon,
    settings::Settings,
    timeline::Edit,
};
use web_sys::{FileList, HtmlElement, HtmlInputElement, HtmlSelectElement, PointerEvent};
use wasm_bindgen::JsCast;
use yew::prelude::*;

fn time(t: u64) -> String {
    format!("{:02}:{:02}.{:02}", t / 60000, t / 1000 % 60, t / 10 % 100)
}

fn files(list: Option<FileList>) -> Msg {
    Msg::Import(list.map_or_else(Vec::new, |l| {
        (0..l.length()).filter_map(|i| l.get(i)).collect()
    }))
}

fn image_files(list: Option<FileList>) -> Msg {
    Msg::ImportManga(list.map_or_else(Vec::new, |l| {
        (0..l.length()).filter_map(|i| l.get(i)).collect()
    }))
}

fn number(e: Event) -> u64 {
    (e.target_unchecked_into::<HtmlInputElement>()
        .value_as_number()
        * 1000.)
        .round() as u64
}

fn tool(title: &'static str, glyph: &str, disabled: bool, onclick: Callback<MouseEvent>) -> Html {
    html! {<button class="icon" {title} aria-label={title} {disabled} {onclick}>{icon(glyph)}</button>}
}

fn hint(text: &'static str) -> Html {
    html! {<span class="hint-wrap">
        <button class="hint-button" type="button" title={text} aria-label={format!("Hint: {text}")} aria-expanded="false"
            onclick={Callback::from(|e:MouseEvent| {
                if let Some(button)=e.target().and_then(|t|t.dyn_into::<HtmlElement>().ok()) {
                    let open=button.get_attribute("aria-expanded").as_deref()!=Some("true");
                    let _=button.set_attribute("aria-expanded",if open{"true"}else{"false"});
                    if let Some(tip)=button.next_element_sibling() {
                        if open {let _=tip.remove_attribute("hidden");} else {let _=tip.set_attribute("hidden","");}
                    }
                }
            })}>{"?"}</button>
        <span class="hint-popup" hidden=true>{text}</span>
    </span>}
}

impl App {
    pub fn project_home(&self, ctx: &Context<Self>) -> Html {
        let link=ctx.link();
        let picker=self.project_picker.clone();
        let open=Callback::from(move |_|picker.cast::<HtmlInputElement>().unwrap().click());
        html! {<main class="project-home">
            <input type="file" hidden=true accept=".monocut,application/vnd.monocut.project+zip" ref={self.project_picker.clone()}
                onchange={link.callback(|e:Event| {
                    let node=e.target_unchecked_into::<HtmlInputElement>();
                    let file=node.files().and_then(|l|l.get(0));node.set_value("");
                    file.map_or(Msg::Error("Choose a .monocut project file.".into()),Msg::OpenProject)
                })}/>
            <header class="home-header">
                <div class="brand"><svg width="32" height="26" viewBox="0 0 32 26" fill="#fff" aria-hidden="true"><path d="M0 23V3h13L6 23zM10 23l7-20h5l-7 20zM19 23l7-20h6v20z"/></svg><strong>{"monoCut"}</strong></div>
                <span class="home-product">{"PROJECT MANAGER"}</span>
                <div class="space"/>
                {hint("Create a new edit, open a .monocut project, or find a recent project by selecting its file again.")}
            </header>
            <section class="home-content">
                <div class="home-intro"><small>{"VIDEO EDITOR"}</small><h1>{"Start a project"}</h1><p>{"Create an edit or open a portable monoCut project."}</p>
                    if self.active_project {
                        <button class="subtle home-continue" title="Return to the current edit without closing it" onclick={link.callback(|_|Msg::ResumeProject)}>{"Continue current edit"}</button>
                    }
                </div>
                <div class="home-actions">
                    <section class="home-card home-new">
                        <div class="home-card-icon">{icon("add")}</div>
                        <div><h2>{"New project"}</h2><p>{"Start with an empty timeline. Import media when you’re ready."}</p></div>
                        <label class="home-label">{"Project name"}<input maxlength="64" value={self.home_title.clone()} oninput={link.callback(|e:InputEvent|Msg::HomeTitle(e.target_unchecked_into::<HtmlInputElement>().value()))}/></label>
                        <button class="primary home-button" disabled={self.loading} onclick={link.callback(|_|Msg::NewProject)}>{"Create project"}</button>
                        {hint("Creates an empty project in the editor. It is not written to disk until you save it.")}
                    </section>
                    <section class="home-card">
                        <div class="home-card-icon">{icon("media")}</div>
                        <div><h2>{"Open a project"}</h2><p>{"Open a shared .monocut file, including its media and timeline."}</p></div>
                        <button class="subtle home-button" disabled={self.loading} onclick={open.clone()}>{if self.loading {"Opening project…"}else{"Browse projects"}}</button>
                        <small class="home-format">{"Project files use the .monocut extension."}</small>
                        {hint("Choose a .monocut project file. Media stored in that project is restored with its edit.")}
                    </section>
                </div>
                <section class="home-recents">
                    <div class="home-section-title"><div><h2>{"Recent projects"}</h2><p>{"Choose a recent name, then locate its .monocut file."}</p></div>{hint("Browsers do not retain normal file paths. Recent names are saved on this device; choose the project file to reopen it.")}</div>
                    if self.recent_projects.is_empty() {
                        <div class="home-empty">{"Projects you open or save will appear here."}</div>
                    } else {
                        <div class="recent-list">{for self.recent_projects.iter().map(|name| {
                            let open=open.clone();
                            html! {<button class="recent-project" title={format!("Locate the .monocut file for {name}")} onclick={open}>
                                <span class="recent-file">{icon("media")}</span><span class="recent-name">{name}</span><span class="recent-action">{"Locate file"}{icon("right")}</span>
                            </button>}
                        })}</div>
                    }
                </section>
                if !self.error.is_empty() {<p class="home-error" role="alert">{&self.error}</p>}
                <footer class="home-footer">{"Projects stay on this device until you choose to share or export them."}</footer>
            </section>
            if self.panel==Some(Panel::Reset) {{self.dialog(ctx,Panel::Reset)}}
        </main>}
    }

    pub fn workspace(&self, ctx: &Context<Self>) -> Html {
        let link = ctx.link();
        let track = &self.editor.track;
        let empty = self.duration()==0;
        let picker = self.picker.clone();
        let pick = Callback::from(move |_| picker.cast::<HtmlInputElement>().unwrap().click());
        let mut looping = self.settings.clone();
        looping.repeat = !looping.repeat;
        let (w, h) = self.size();
        html! {
        <main ondragover={Callback::from(|e:DragEvent|e.prevent_default())}
            ondrop={link.callback(|e:DragEvent| {e.prevent_default();files(e.data_transfer().and_then(|d|d.files()))})}>
            <input type="file" hidden=true multiple=true accept="video/*,image/*,.mkv,.mov" ref={self.picker.clone()}
                onchange={link.callback(|e:Event|{
                    let node=e.target_unchecked_into::<HtmlInputElement>();
                    let msg=files(node.files());node.set_value("");msg
                })}/>
            <input type="file" hidden=true multiple=true accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp,.cbz,.zip" ref={self.manga_picker.clone()}
                onchange={link.callback(|e:Event|{let node=e.target_unchecked_into::<HtmlInputElement>();let msg=image_files(node.files());node.set_value("");msg})}/>
            <input type="file" hidden=true accept=".monocut,application/vnd.monocut.project+zip" ref={self.project_picker.clone()}
                onchange={link.callback(|e:Event| {
                    let node=e.target_unchecked_into::<HtmlInputElement>();
                    let file=node.files().and_then(|l|l.get(0));node.set_value("");
                    file.map_or(Msg::Error("Choose a .monocut project file.".into()),Msg::OpenProject)
                })}/>
            <input type="file" hidden=true accept=".srt,.vtt,.txt,text/vtt,application/x-subrip,text/plain" ref={self.text_picker.clone()}
                onchange={link.callback(|e:Event| {
                    let node=e.target_unchecked_into::<HtmlInputElement>();
                    let file=node.files().and_then(|l|l.get(0));node.set_value("");
                    file.map_or(Msg::Error("Choose an SRT or WebVTT subtitle file.".into()),Msg::ImportSubtitles)
                })}/>
            <header class="editor-header">
                <div class="brand"><svg width="32" height="26" viewBox="0 0 32 26" fill="#fff" aria-hidden="true">
                    <path d="M0 23V3h13L6 23zM10 23l7-20h5l-7 20zM19 23l7-20h6v20z"/>
                </svg><strong>{"monoCut"}</strong></div>
                <label class="title"><input aria-label="Project name" maxlength="64" value={self.title.clone()} onchange={link.callback(|e:Event|Msg::Title(e.target_unchecked_into::<HtmlInputElement>().value()))}/>{icon("pencil")}</label>
                <div class="space"/>
                <nav class="header-group header-files" aria-label="Project">
                    <button class="text project-action" title="Save this edit as a portable .monocut project file" disabled={self.loading} onclick={link.callback(|_|Msg::SaveProject)}>{"Save"}</button>
                    <button class="text project-action" title="Open a .monocut project file" disabled={self.loading} onclick={{
                    let picker=self.project_picker.clone();Callback::from(move |_|picker.cast::<HtmlInputElement>().unwrap().click())
                    }}>{"Open"}</button>
                    <button class="text project-action" title="Return to the project manager" disabled={self.loading} onclick={link.callback(|_|Msg::ProjectHome)}>{"Projects"}</button>
                </nav>
                <nav class="header-group header-tools" aria-label="Editing tools">
                    {tool("Undo last edit","undo",!self.editor.can_undo(),link.callback(|_|Msg::Undo))}
                    {tool("Redo edit","redo",!self.editor.can_redo(),link.callback(|_|Msg::Redo))}
                    <i class="divider"/>
                    <button class="text project-action" title="Open local AI edit controls" disabled={self.loading || !self.settings.plugin_enabled("agent-control") || !crate::plugins::find("agent-control").is_some_and(|p|p.compatible())} onclick={link.callback(|_|Msg::Panel(Some(Panel::Agent)))}>{"Agent"}</button>
                    <button class="text project-action" title="Edit titles and subtitles" disabled={self.loading} onclick={link.callback(|_|Msg::Panel(Some(Panel::Text)))}>{"Captions"}</button>
                if self.settings.plugin_enabled("manga-recap") && crate::plugins::find("manga-recap").is_some_and(|p|p.compatible()) {
                        <button class="text project-action" title="Open the optional page and panel workflow" disabled={self.loading} onclick={link.callback(|_|Msg::Panel(Some(Panel::Manga)))}>{"Pages"}</button>
                }
                {tool("Settings","settings",self.loading,link.callback(|_|Msg::Panel(Some(Panel::Settings))))}
                    <button class="text project-action" title="Open audio, overlay, color, captions and speech tools" disabled={self.loading} onclick={link.callback(|_|Msg::Studio)}>{"Studio"}</button>
                </nav>
                <button class="primary export" disabled={(empty && self.text_cues.is_empty() && crate::browser::layer_duration()==0.)||self.loading} onclick={link.callback(|_|Msg::Panel(Some(Panel::Export)))}>{icon("upload")}{"Export"}</button>
            </header>
            <div class="work">
                <aside>
                    <div class="bar"><h2>{icon("media")}{"Media"}{hint("Imported source files appear here. Click a source to add it to the timeline.")}</h2><small>{self.sources.len()}</small>
                        <div class="space"/>
                        <button class="subtle" disabled={self.loading} onclick={pick.clone()}>{icon("add")}{"Import"}</button>
                    </div>
                    <div class="library">
                    if self.sources.is_empty() {
                        <button class="drop" disabled={self.loading} onclick={pick.clone()}>
                            <span class="upload">{icon("upload")}</span>
                            <b>{if self.loading {"Opening media…"} else {"Import media"}}</b>
                            <span>{"Drop videos or images here, or click to browse"}</span>
                            <small>{"Video: MP4 · WebM · MOV · MKV  |  Images: JPG · PNG · WebP · GIF"}</small>
                        </button>
                    }
                    {for self.sources.iter().enumerate().map(|(i,s)| {
                        let d=s.duration;
                        html!{<button class="source" title={format!("Add {} to timeline",s.name)} onclick={link.callback(move |_|Msg::Edit(Edit::Add(i,d)))}>
                            <img src={s.thumb.clone()} alt=""/><div><b>{&s.name}</b><small>{format!("{} × {}  ·  {}",s.width,s.height,time(d))}</small></div>{icon("add")}
                        </button>}
                    })}
                    if self.loading && !self.sources.is_empty() {<p>{"Opening media…"}</p>}
                    </div>
                    <div class="foot"><span class="dot"/>{"Local session"}<div class="space"/>
                    <button class="text" disabled={self.loading} onclick={link.callback(|_|Msg::Panel(Some(Panel::Reset)))}>{"New project"}</button></div>
                </aside>
                <section class="monitor">
                    <div class="bar"><h2>{icon("monitor")}{"Preview"}</h2><div class="space"/>
                        <small>{if empty {"16 : 9".into()}else{format!("{w} × {h}")}}</small>
                    </div>
                    <div class="stage" style={format!("--ratio:{}",w as f64/h as f64)}>
                        <video ref={self.player.clone()} hidden={track.clips.is_empty() || track.current().is_some_and(|c| self.sources[c.source].kind == "image")} playsinline=true
                            onclick={link.callback(|_|Msg::Play)}
                            onended={link.callback(|_|Msg::Ended)}
                            ontimeupdate={link.callback(|_|Msg::Tick)}
                            onerror={link.callback(|_|Msg::Error("Preview unavailable. Try another video.".into()))}/>
                        <img ref={self.image_player.clone()} class="image-preview" hidden={track.clips.is_empty() || track.current().is_none_or(|c| self.sources[c.source].kind != "image")} alt="Timeline image preview"/>
                        if empty {
                            <div class="empty-stage">
                                <span class="empty-stage-icon">{icon("media")}</span>
                                <b>{"No media on timeline"}</b>
                                <small>{"Import a video, or add audio and overlays in Studio"}</small>
                                <button class="primary" disabled={self.loading} onclick={pick}>{icon("add")}{"Import media"}</button>
                            </div>
                        }
                        <div class="mix-monitor"/>
                        <div class="caption-monitor">
                        {for self.active_text().map(|cue| html! {<div class={classes!("text-overlay",cue.kind.clone())} style={format!("left:{}%;top:{}%;width:{}%;height:auto;transform:translate(-50%,-50%);font-size:calc({} * 100cqh / 540);font-family:{};text-align:{};color:{};text-shadow:{};background:{};padding:{}",cue.position_x,cue.position_y,cue.max_width,cue.font_size,cue.font_family,cue.alignment,cue.color,if cue.outline{"0 2px 5px #000,1px 1px #000"}else{"none"},if cue.background{"#000b"}else{"transparent"},if cue.background{".12em .22em"}else{"0"})}>{for cue.text.lines().map(|line|html!{<span>{line}</span>})}</div>})}
                        </div>
                    </div>
                    <div class="transport">
                        <div class="clock">{time(track.position)}<span>{format!(" / {}",time(self.duration()))}</span></div>
                        <div class="controls">
                        {tool("Go to start","first",empty,link.callback(|_|Msg::Seek(0)))}
                        {tool("Previous frame (,)","left",empty,link.callback(|_|Msg::FrameStep(-1)))}
                        <button class="play" aria-label={if self.playing {"Pause"}else{"Play"}} disabled={empty} onclick={link.callback(|_|Msg::Play)}>{icon(if self.playing{"pause"}else{"play"})}</button>
                        {tool("Next frame (.)","right",empty,link.callback(|_|Msg::FrameStep(1)))}
                        {tool("Go to end","last",empty,link.callback(|_|Msg::Seek(u64::MAX)))}
                        </div>
                        <button title="Loop playback" aria-label="Loop playback" aria-pressed={self.settings.repeat.to_string()} class="icon" onclick={link.callback(move |_|Msg::Config(looping.clone()))}>{icon("loop")}</button>
                    </div>
                </section>
            </div>
            {self.timeline(ctx)}
            if let Some(panel)=self.panel {{self.dialog(ctx,panel)}}
            else if !self.error.is_empty() {<div class="toast" role="alert">{&self.error}{tool("Dismiss","close",false,link.callback(|_|Msg::Error(String::new())))}</div>}
        </main>
        }
    }

    fn timeline(&self, ctx: &Context<Self>) -> Html {
        #[derive(serde::Deserialize, Default)]
        #[serde(rename_all = "camelCase")]
        struct LayerItem {
            name: String,
            kind: String,
            track_id: String,
            start: u64,
            end: u64,
            muted: bool,
            solo: bool,
            hidden: bool,
        }
        #[derive(serde::Deserialize, Default)]
        #[serde(rename_all = "camelCase")]
        struct TrackFlagView {
            #[serde(default)]
            muted: bool,
            #[serde(default)]
            solo: bool,
            #[serde(default)]
            hidden: bool,
        }
        #[derive(serde::Deserialize, Default)]
        #[serde(rename_all = "camelCase")]
        struct Summary {
            #[serde(default)]
            items: Vec<LayerItem>,
            #[serde(default)]
            flags: std::collections::BTreeMap<String, TrackFlagView>,
            #[serde(default = "default_two")]
            video_tracks: usize,
            #[serde(default = "default_two")]
            audio_tracks: usize,
        }
        fn default_two() -> usize { 2 }
        let summary: Summary = serde_json::from_str(&crate::browser::layer_summary()).unwrap_or_default();
        let link = ctx.link();
        let track = &self.editor.track;
        let empty = track.clips.is_empty();
        let total = self.duration();
        let i = track.selected;
        let zoom = self.zoom;
        let scale = if total==0 { 30000 } else { total };
        let ticks = 10 * zoom;
        let cursor = track.position as f64 / scale as f64 * 100.;
        let muted = track.current().is_some_and(|c| c.muted);
        let flag_of = |id: &str| summary.flags.get(id);
        let header_btn = |label: &'static str, title: String, active: bool, cb: Callback<MouseEvent>| {
            html!{<button class="trk-btn" title={title.clone()} aria-label={title} aria-pressed={active.to_string()} onclick={cb}>{label}</button>}
        };
        let render_layer_bars = |tid: &str, kind: &str| -> Html {
            let bars: Vec<_> = summary.items.iter().filter(|it| it.track_id == tid && it.kind == kind).collect();
            html!{
                <div class={classes!("mt-lane", (kind == "overlay").then_some("mt-video"))}>
                    {for bars.into_iter().map(|it| {
                        let start = it.start.min(scale);
                        let end = it.end.min(scale);
                        let width = ((end.saturating_sub(start)) as f64 / scale as f64 * 100.).max(1.2);
                        let left = start as f64 / scale as f64 * 100.;
                        let at = it.start;
                        let overflow = it.end > scale && total > 0;
                        html!{
                            <button class={classes!("mt-bar", it.muted.then_some("muted"), it.solo.then_some("solo"), it.hidden.then_some("hidden"), overflow.then_some("clipped"))}
                                style={format!("left:{left}%;width:{width}%")}
                                title={format!("{} · {}–{}", it.name, time(it.start), time(it.end))}
                                onclick={link.callback(move |_| Msg::Seek(at))}>
                                <span>{&it.name}</span>
                            </button>
                        }
                    })}
                </div>
            }
        };
        let v_count = summary.video_tracks.max(2);
        let a_count = summary.audio_tracks.max(2);
        let v1_flag = flag_of("V1");
        let t1_flag = flag_of("T1");
        html! {
        <section class="timeline">
            <div class="bar tools">
                <h2>{icon("timeline")}{"Timeline"}</h2><i class="divider"/>
                <button title="Split at playhead (S)" disabled={!track.can_split()} onclick={link.callback(|_|Msg::Edit(Edit::Split))}>{icon("cut")}{"Split"}</button>
                {tool("Duplicate","copy",empty,link.callback(|_|Msg::Edit(Edit::Duplicate)))}
                {tool(if muted{"Unmute"}else{"Mute"},if muted{"mute"}else{"sound"},empty,link.callback(|_|Msg::Edit(Edit::Mute)))}
                {tool("Delete","delete",empty,link.callback(|_|Msg::Edit(Edit::Remove)))}
                <i class="divider"/>
                {tool("Move left","left",i==0,link.callback(move |_|Msg::Edit(Edit::Move(i.saturating_sub(1)))))}
                {tool("Move right","right",i+1>=track.clips.len(),link.callback(move |_|Msg::Edit(Edit::Move(i+1))))}
                <i class="divider"/>
                <button title="Add marker at playhead (M)" disabled={total==0} onclick={link.callback(|_|Msg::AddMarker)}>{"Marker"}</button>
                <button title="Snap playhead to clips, markers and cues" aria-pressed={self.snap.to_string()} onclick={link.callback(|_|Msg::ToggleSnap)}>{"Snap"}</button>
                <button title="Add video overlay track" onclick={link.callback(|_|Msg::AddTimelineTrack("video"))}>{"+V"}</button>
                <button title="Add audio track" onclick={link.callback(|_|Msg::AddTimelineTrack("audio"))}>{"+A"}</button>
                <div class="space"/>
                {tool("Zoom out","minus",zoom==1,link.callback(move |_|Msg::Zoom(zoom/2)))}
                <span class="zoom">{format!("{zoom}×")}</span>
                {tool("Zoom in","add",zoom==8||total==0,link.callback(move |_|Msg::Zoom(zoom*2)))}
            </div>
            <div class="mt-wrap">
            <div class="mt-headers">
                <div class="mt-ruler-spacer"/>
                {for (2..=v_count).rev().map(|n| {
                    let tid = format!("V{n}");
                    let (f_hid, f_mut, f_sol) = flag_of(&tid).map_or((false, false, false), |f| (f.hidden, f.muted, f.solo));
                    let can_rm = n > 2 && !summary.items.iter().any(|it| it.track_id == tid);
                    let (t_h, t_m, t_s) = (tid.clone(), tid.clone(), tid.clone());
                    html!{
                        <div class="mt-head mt-head-overlay">
                            <button class="mt-label" title={format!("Open Studio to edit {tid}")} onclick={link.callback(|_| Msg::Studio)}>{&tid}</button>
                            {header_btn("V", format!("Toggle {tid} visibility"), f_hid, link.callback(move |_| Msg::ToggleTrackFlag(t_h.clone(), "hidden")))}
                            {header_btn("M", format!("Mute {tid}"), f_mut, link.callback(move |_| Msg::ToggleTrackFlag(t_m.clone(), "muted")))}
                            {header_btn("S", format!("Solo {tid}"), f_sol, link.callback(move |_| Msg::ToggleTrackFlag(t_s.clone(), "solo")))}
                            if can_rm && n == v_count {
                                {header_btn("×", format!("Remove empty track {tid}"), false, link.callback(|_| Msg::RemoveTimelineTrack("video")))}
                            }
                        </div>
                    }
                })}
                <div class="mt-head mt-head-v1">
                    <span class="mt-label">{"V1"}</span>
                    {header_btn("V", "Toggle V1 visibility".into(), v1_flag.is_some_and(|f| f.hidden), link.callback(|_| Msg::ToggleTrackFlag("V1".into(), "hidden")))}
                    {header_btn("M", "Mute V1".into(), v1_flag.is_some_and(|f| f.muted), link.callback(|_| Msg::ToggleTrackFlag("V1".into(), "muted")))}
                    {header_btn("S", "Solo V1".into(), v1_flag.is_some_and(|f| f.solo), link.callback(|_| Msg::ToggleTrackFlag("V1".into(), "solo")))}
                </div>
                <div class="mt-head mt-head-t">
                    <button class="mt-label" title="Edit titles and subtitles" onclick={link.callback(|_| Msg::Panel(Some(Panel::Text)))}>{"T1"}</button>
                    {header_btn("V", "Toggle T1 captions visibility".into(), t1_flag.is_some_and(|f| f.hidden), link.callback(|_| Msg::ToggleTrackFlag("T1".into(), "hidden")))}
                </div>
                {for (1..=a_count).map(|n| {
                    let tid = format!("A{n}");
                    let (f_mut, f_sol) = flag_of(&tid).map_or((false, false), |f| (f.muted, f.solo));
                    let can_rm = n > 2 && !summary.items.iter().any(|it| it.track_id == tid);
                    let (t_m, t_s) = (tid.clone(), tid.clone());
                    html!{
                        <div class="mt-head mt-head-audio">
                            <button class="mt-label" title={format!("Open Studio to edit {tid}")} onclick={link.callback(|_| Msg::Studio)}>{&tid}</button>
                            {header_btn("M", format!("Mute {tid}"), f_mut, link.callback(move |_| Msg::ToggleTrackFlag(t_m.clone(), "muted")))}
                            {header_btn("S", format!("Solo {tid}"), f_sol, link.callback(move |_| Msg::ToggleTrackFlag(t_s.clone(), "solo")))}
                            if can_rm && n == a_count {
                                {header_btn("×", format!("Remove empty track {tid}"), false, link.callback(|_| Msg::RemoveTimelineTrack("audio")))}
                            }
                        </div>
                    }
                })}
            </div>
            <div class="scroll">
            <div class="track" ref={self.timeline_track.clone()} style={format!("width:{}%",zoom*100)}>
                <div class="ruler">
                {for (0..ticks).map(|n|html!{<span>{time(scale*n as u64/ticks as u64).trim_end_matches(".00")}</span>})}
                </div>
                {for self.markers.iter().map(|marker| {
                    let seek_id = marker.id.clone();
                    let left = (marker.at_ms.min(scale) as f64 / scale as f64) * 100.;
                    html!{<button class="marker-pin" style={format!("left:{left}%")} title={format!("{} · {}", marker.label, time(marker.at_ms))} aria-label={format!("Jump to marker {} at {}", marker.label, time(marker.at_ms))} onclick={link.callback(move |_| Msg::SeekMarker(seek_id.clone()))}/>}
                })}
                <input class="scrub" type="range" aria-label="Playhead" min="0" max={scale.to_string()} step="1" value={track.position.to_string()} disabled={total==0}
                    oninput={link.callback(|e:InputEvent|Msg::Seek(e.target_unchecked_into::<HtmlInputElement>().value_as_number() as u64))}/>
                {for (2..=v_count).rev().map(|n| render_layer_bars(&format!("V{n}"), "overlay"))}
                <div class="lane mt-v1">
                if empty {<span>{if total==0{"Add an image or video to start editing"}else{"Studio mix and captions"}}</span>}
                {for track.clips.iter().enumerate().map(|(idx,c)|{
                    let s=&self.sources[c.source];
                    let left_ref=self.timeline_track.clone();
                    let right_ref=self.timeline_track.clone();
                    let left=Callback::from({ let link=link.clone(); move |e:PointerEvent| {
                        e.prevent_default();e.stop_propagation();
                        let width=left_ref.cast::<web_sys::HtmlElement>().map_or(0,|el|el.client_width()) as f64;
                        link.send_message(Msg::TrimStart(idx,crate::app::TrimEdge::In,e.client_x() as f64,width));
                    }});
                    let right=Callback::from({ let link=link.clone(); move |e:PointerEvent| {
                        e.prevent_default();e.stop_propagation();
                        let width=right_ref.cast::<web_sys::HtmlElement>().map_or(0,|el|el.client_width()) as f64;
                        link.send_message(Msg::TrimStart(idx,crate::app::TrimEdge::Out,e.client_x() as f64,width));
                    }});
                    html!{<button class="clip" aria-pressed={(i==idx).to_string()} title={format!("{} · {}",s.name,time(c.duration()))}
                        style={format!("width:{}%;background-image:linear-gradient(0deg,#080808df,transparent 90%),url('{}')",100.*c.duration() as f64/total as f64,s.thumb)}
                        onclick={link.callback(move |_|Msg::Select(idx))}>
                            <span class="trim-handle trim-in" role="slider" aria-label={format!("Trim start of {}",s.name)} onpointerdown={left}/>
                            <span>{if c.muted {"[Muted] "}else{""}}{&s.name}{"  ·  "}{time(c.duration())}</span>
                            <span class="trim-handle trim-out" role="slider" aria-label={format!("Trim end of {}",s.name)} onpointerdown={right}/>
                    </button>}
                })}
                </div>
                <div class="mt-lane mt-text">
                    {for self.text_cues.iter().map(|cue| {
                        let start = cue.start_ms.min(scale);
                        let end = cue.end_ms.min(scale);
                        let width = ((end.saturating_sub(start)) as f64 / scale as f64 * 100.).max(1.2);
                        let left = start as f64 / scale as f64 * 100.;
                        let at = cue.start_ms;
                        let hidden = crate::browser::cue_hidden(&cue.id) || t1_flag.is_some_and(|f| f.hidden);
                        html!{
                            <button class={classes!("mt-bar", "mt-bar-text", hidden.then_some("hidden"))}
                                style={format!("left:{left}%;width:{width}%")}
                                title={format!("{} · {}–{}", cue.text, time(cue.start_ms), time(cue.end_ms))}
                                onclick={link.callback(move |_| Msg::Seek(at))}>
                                <span>{&cue.text}</span>
                            </button>
                        }
                    })}
                </div>
                {for (1..=a_count).map(|n| render_layer_bars(&format!("A{n}"), "audio"))}
                <div class="needle" style={format!("left:{cursor}%")}/>
            </div>
            </div>
            </div>
            <div class="trim">
            if let Some(c)=track.current() {
                {self.trim(ctx,c)}
            } else {
                <small>{"No clip selected"}</small>
            }
            <div class="space"/>
            if !self.markers.is_empty() {
                <div class="markers-strip" aria-label="Markers">
                {for self.markers.iter().map(|marker| {
                    let seek_id = marker.id.clone();
                    let remove_id = marker.id.clone();
                    html!{<span class="marker-chip">
                        <button title={format!("Jump to {}", marker.label)} onclick={link.callback(move |_| Msg::SeekMarker(seek_id.clone()))}>{format!("{} {}", marker.label, time(marker.at_ms))}</button>
                        <button title={format!("Remove {}", marker.label)} aria-label={format!("Remove marker {}", marker.label)} onclick={link.callback(move |_| Msg::RemoveMarker(remove_id.clone()))}>{"×"}</button>
                    </span>}
                })}
                </div>
            }
            <small>{format!("{} clip{}",track.clips.len(),if track.clips.len()==1{""}else{"s"})}</small>
            </div>
        </section>
        }
    }

    fn trim(&self, ctx: &Context<Self>, c: crate::timeline::Clip) -> Html {
        let link = ctx.link();
        let limit = self.sources[c.source].duration;
        let at = self.editor.track.source_time();
        let seconds = |ms: u64| format!("{:.3}", ms as f64 / 1000.);
        html! {<>
            <b>{"Trim"}</b>
            <label>{"In"}<input aria-label="In seconds" type="number" step="0.001" min="0" max={seconds(c.end-100)} value={seconds(c.start)}
                onchange={link.callback(move |e|Msg::Edit(Edit::Trim(number(e),c.end,limit)))}/>{"s"}</label>
            <button title="Set in at playhead" disabled={at<=c.start||c.end-at<100} onclick={link.callback(move |_|Msg::Edit(Edit::Trim(at,c.end,limit)))}>{"Set in"}</button>
            <label>{"Out"}<input aria-label="Out seconds" type="number" step="0.001" min={seconds(c.start+100)} max={seconds(limit)} value={seconds(c.end)}
                onchange={link.callback(move |e|Msg::Edit(Edit::Trim(c.start,number(e),limit)))}/>{"s"}</label>
            <button title="Set out at playhead" disabled={at>=c.end||at-c.start<100} onclick={link.callback(move |_|Msg::Edit(Edit::Trim(c.start,at,limit)))}>{"Set out"}</button>
            {tool("Restore full clip","reset",c.start==0 && c.end==limit,link.callback(move |_|Msg::Edit(Edit::Trim(0,limit,limit))))}
        </>}
    }

    fn dialog(&self, ctx: &Context<Self>, panel: Panel) -> Html {
        let link = ctx.link();
        let s = &self.settings;
        let (w, h) = self.size();
        let select = |label: &'static str,
                      opts: Vec<(&'static str, &'static str)>,
                      value: String,
                      set: fn(&mut Settings, String)| {
            let initial = s.clone();
            html! {<label>{label}<select onchange={link.callback(move |e:Event|{
                let mut s=initial.clone();
                set(&mut s,e.target_unchecked_into::<HtmlSelectElement>().value());
                Msg::Config(s)
            })}>{for opts.into_iter().map(|(id,text)|html!{<option value={id} selected={id==value}>{text}</option>})}</select></label>}
        };
        let mut repeat = s.clone();
        repeat.repeat = !repeat.repeat;
        let mut append = s.clone();
        append.append = !append.append;
        let mut eco = s.clone();
        eco.eco = !eco.eco;
        let low_power = html! {<label>{"Low power"}<input type="checkbox" checked={s.eco} onchange={link.callback(move |_|Msg::Config(eco.clone()))}/></label>};
        let filename = if panel==Panel::Download && self.project_download {format!("{}.monocut",self.title.trim())}
            else if panel==Panel::Download && self.subtitle_download {format!("{}.{}",self.title.trim(),self.subtitle_format)}
            else {format!("{}.{}", self.title.trim(), s.format)};
        let pending_new=self.pending_new_title.is_some();
        let title = match panel {
            Panel::Settings => "Settings",
            Panel::Export => "Export video",
            Panel::Busy => "Exporting…",
            Panel::Saving => "Saving project…",
            Panel::Download if self.project_download => "Project ready",
            Panel::Download if self.subtitle_download => "Subtitles ready",
            Panel::Download => "Video ready",
            Panel::Reset => "Start a new project?",
            Panel::Agent => "Agent Control",
            Panel::Text => "Text and subtitles",
            Panel::Manga => "Manga Recap",
        };
        html! {
        <div class="overlay">
        <section role="dialog" aria-modal="true" aria-label={title}>
            <div class="bar"><h2>{title}</h2><div class="space"/>
                if panel!=Panel::Busy {{tool("Close","close",false,link.callback(|_|Msg::Panel(None)))}}
            </div>
            if matches!(panel,Panel::Text|Panel::Manga){
                <button class="subtle" onclick={link.callback(|_|Msg::Studio)}>{if panel==Panel::Text{"Fonts, styles and timing"}else{"Compose, narrate and preview"}}</button>
                if !self.error.is_empty(){<p role="alert">{&self.error}</p>}
            }
            if panel==Panel::Settings {
                {low_power.clone()}
                <label>{"Add imports to timeline"}<input type="checkbox" checked={s.append} onchange={link.callback(move |_|Msg::Config(append.clone()))}/></label>
                <label>{"Loop playback"}<input type="checkbox" checked={s.repeat} onchange={link.callback(move |_|Msg::Config(repeat.clone()))}/></label>
                <h3>{"Plugins"}</h3>
                {for crate::plugins::BUILTINS.iter().map(|plugin| {
                    let id=plugin.id.to_string();
                    let mut updated=s.clone();
                    updated.set_plugin_enabled(&id,!s.plugin_enabled(&id));
                    let compatible=plugin.compatible();
                    html! {<label title={plugin.permission}>{format!("{} · v{}",plugin.name,plugin.version)}
                        <input type="checkbox" checked={s.plugin_enabled(&id)} disabled={!compatible}
                            onchange={link.callback(move |_|Msg::Config(updated.clone()))}/></label>}
                })}
                <p>{"Plugin permissions stay on this device. Agent Control uses a local edit context and does not send data to a service."}</p>
                {select("Arrow key step",vec![("1","1 second"),("5","5 seconds"),("10","10 seconds")],s.step.to_string(),|s,v|s.step=v.parse().unwrap_or(1))}
                <p>{"Space plays or pauses. S splits at the playhead. Delete removes a clip. Ctrl or ⌘ with Z undoes an edit."}</p>
                <p>{"Settings stay on this device. Closing the tab clears the project."}</p>
                <button class="primary" onclick={link.callback(|_|Msg::Panel(None))}>{"Done"}</button>
            } else if panel==Panel::Text {
                <p>{"Add a title or subtitle at the playhead. Import timed SRT/WebVTT, or import a TXT script as three-second draft cues and adjust the timing."}</p>
                <label>{"Type"}<select value={self.draft_kind.clone()} onchange={link.callback(|e:Event|Msg::DraftKind(e.target_unchecked_into::<HtmlSelectElement>().value()))}>
                    <option value="subtitle">{"Subtitle"}</option><option value="title">{"Title"}</option>
                </select></label>
                <label>{"Font"}<select value={self.draft_font.clone()} onchange={link.callback(|e:Event|Msg::DraftFont(e.target_unchecked_into::<HtmlSelectElement>().value()))}>
                    <option value="sans-serif">{"Sans serif"}</option><option value="serif">{"Serif"}</option><option value="monospace">{"Monospace"}</option><option value="system-ui">{"System UI"}</option>
                </select></label>
                <textarea class="agent-json" aria-label="Text content" value={self.draft_text.clone()} oninput={link.callback(|e:InputEvent|Msg::DraftText(e.target_unchecked_into::<web_sys::HtmlTextAreaElement>().value()))} placeholder="Write a title or subtitle"/>
                <button class="primary" onclick={link.callback(|_|Msg::AddTextCue)}>{"Add 4 second cue at playhead"}</button>
                <button class="subtle" onclick={{let picker=self.text_picker.clone();Callback::from(move |_|picker.cast::<HtmlInputElement>().unwrap().click())}}>{"Import SRT, WebVTT or TXT"}</button>
                <div class="text-batch">
                    <input aria-label="Find text" value={self.text_search.clone()} oninput={link.callback(|e:InputEvent|Msg::TextSearch(e.target_unchecked_into::<HtmlInputElement>().value()))} placeholder="Find text"/>
                    <input aria-label="Replace text" value={self.text_replace.clone()} oninput={link.callback(|e:InputEvent|Msg::TextReplace(e.target_unchecked_into::<HtmlInputElement>().value()))} placeholder="Replace with"/>
                    <button class="subtle" disabled={self.text_search.is_empty()} onclick={link.callback(|_|Msg::ReplaceTextAll)}>{"Replace all"}</button>
                    <input aria-label="Shift cue timings in milliseconds" value={self.text_shift.clone()} oninput={link.callback(|e:InputEvent|Msg::TextShift(e.target_unchecked_into::<HtmlInputElement>().value()))} placeholder="Shift ms"/>
                    <button class="subtle" disabled={self.text_cues.is_empty()} onclick={link.callback(|_|Msg::ShiftTextCues)}>{"Shift cues"}</button>
                </div>
                <div class="text-cues">{for self.text_cues.iter().map(|cue| {
                    let id=cue.id.clone();
                    let split=cue.id.clone();let merge=cue.id.clone();let remove=cue.id.clone();let start=cue.id.clone();let end=cue.id.clone();let font=cue.id.clone();let align=cue.id.clone();let size=cue.id.clone();let x=cue.id.clone();let y=cue.id.clone();let width=cue.id.clone();let color=cue.id.clone();let outline=cue.id.clone();let background=cue.id.clone();
                    let warnings=if cue.end_ms.saturating_sub(cue.start_ms)<500{" · very short"}else{""};
                    let overlaps=self.text_cues.iter().any(|other|other.id!=cue.id&&other.start_ms<cue.end_ms&&other.end_ms>cue.start_ms);
                    let warning=if crate::browser::cue_locked(&cue.id){" · locked in Studio"}else if overlaps{" · overlaps"}else{warnings};
                    html!{<div class="text-cue"><div class="text-cue-edit"><b>{format!("{}  {}–{}{}",cue.kind.to_uppercase(),time(cue.start_ms),time(cue.end_ms),warning)}</b>
                        <textarea aria-label="Subtitle text" value={cue.text.clone()} oninput={link.callback(move |e:InputEvent|Msg::EditTextCue(id.clone(),"text".into(),e.target_unchecked_into::<web_sys::HtmlTextAreaElement>().value()))}/>
                        <div class="cue-layout">
                            <label>{"In ms"}<input type="number" min="0" step="100" value={cue.start_ms.to_string()} onchange={link.callback(move |e:Event|Msg::EditTextCue(start.clone(),"start".into(),e.target_unchecked_into::<HtmlInputElement>().value()))}/></label>
                            <label>{"Out ms"}<input type="number" min="1" step="100" value={cue.end_ms.to_string()} onchange={link.callback(move |e:Event|Msg::EditTextCue(end.clone(),"end".into(),e.target_unchecked_into::<HtmlInputElement>().value()))}/></label>
                            <label>{"Font"}<select value={cue.font_family.clone()} onchange={link.callback(move |e:Event|Msg::EditTextCue(font.clone(),"fontFamily".into(),e.target_unchecked_into::<HtmlSelectElement>().value()))}>{if cue.font_family.starts_with("mc-"){html!{<option value={cue.font_family.clone()}>{"Embedded"}</option>}}else{html!{}}}<option value="sans-serif">{"Sans"}</option><option value="serif">{"Serif"}</option><option value="monospace">{"Mono"}</option><option value="system-ui">{"System"}</option></select></label>
                            <label>{"Align"}<select value={cue.alignment.clone()} onchange={link.callback(move |e:Event|Msg::EditTextCue(align.clone(),"alignment".into(),e.target_unchecked_into::<HtmlSelectElement>().value()))}><option value="left">{"Left"}</option><option value="center">{"Center"}</option><option value="right">{"Right"}</option></select></label>
                            <label>{"Size"}<input type="number" min="8" max="512" value={cue.font_size.to_string()} onchange={link.callback(move |e:Event|Msg::EditTextCue(size.clone(),"size".into(),e.target_unchecked_into::<HtmlInputElement>().value()))}/></label>
                            <label>{"Color"}<input type="color" value={cue.color.clone()} onchange={link.callback(move |e:Event|Msg::EditTextCue(color.clone(),"color".into(),e.target_unchecked_into::<HtmlInputElement>().value()))}/></label>
                            <label>{"X"}<input type="range" min="0" max="100" value={cue.position_x.to_string()} oninput={link.callback(move |e:InputEvent|Msg::EditTextCue(x.clone(),"x".into(),e.target_unchecked_into::<HtmlInputElement>().value()))}/></label>
                            <label>{"Y"}<input type="range" min="0" max="100" value={cue.position_y.to_string()} oninput={link.callback(move |e:InputEvent|Msg::EditTextCue(y.clone(),"y".into(),e.target_unchecked_into::<HtmlInputElement>().value()))}/></label>
                            <label>{"Width"}<input type="range" min="10" max="100" value={cue.max_width.to_string()} oninput={link.callback(move |e:InputEvent|Msg::EditTextCue(width.clone(),"width".into(),e.target_unchecked_into::<HtmlInputElement>().value()))}/></label>
                            <label>{"Outline"}<input type="checkbox" checked={cue.outline} onchange={link.callback(move |e:Event|Msg::EditTextCue(outline.clone(),"outline".into(),e.target_unchecked_into::<HtmlInputElement>().checked().to_string()))}/></label>
                            <label>{"Box"}<input type="checkbox" checked={cue.background} onchange={link.callback(move |e:Event|Msg::EditTextCue(background.clone(),"background".into(),e.target_unchecked_into::<HtmlInputElement>().checked().to_string()))}/></label>
                        </div>
                    </div><div class="cue-actions">
                        {tool("Split cue","cut",cue.text.split_whitespace().count()<2,link.callback(move |_|Msg::SplitTextCue(split.clone())))}
                        {tool("Merge with next cue","copy",false,link.callback(move |_|Msg::MergeTextCue(merge.clone())))}
                        {tool("Remove text cue","delete",false,link.callback(move |_|Msg::RemoveTextCue(remove.clone())))}
                    </div></div>}
                })}</div>
                <div class="text-actions">
                    <button class="subtle" disabled={!self.text_cues.iter().any(|cue|cue.kind=="subtitle")} onclick={link.callback(|_|Msg::ExportSubtitles("srt".into()))}>{"Export SRT"}</button>
                    <button class="subtle" disabled={!self.text_cues.iter().any(|cue|cue.kind=="subtitle")} onclick={link.callback(|_|Msg::ExportSubtitles("vtt".into()))}>{"Export WebVTT"}</button>
                </div>
            } else if panel==Panel::Manga {
                <p>{"Import local page images, review suggested panels, and attach narration. Pages and panel data are saved inside the shared project."}</p>
                <div class="manga-actions">
                    <button class="subtle" disabled={self.loading} onclick={{let picker=self.manga_picker.clone();Callback::from(move |_|picker.cast::<HtmlInputElement>().unwrap().click())}}>{"Import pages"}</button>
                    <button class="subtle" disabled={self.loading||self.manga.pages.is_empty()} onclick={link.callback(|_|Msg::MangaChapterPicker)}>{"New chapter"}</button>
                    <label class="manga-check">{"Show source pages"}<input type="checkbox" checked={self.manga.source_visible} onchange={link.callback(|e:Event|Msg::MangaVisibility(e.target_unchecked_into::<HtmlInputElement>().checked()))}/></label>
                </div>
                <div class="manga-provider-search">
                    <input aria-label="Search manga or paste provider URL" value={self.manga_search.clone()} placeholder="Search MangaDex or paste a supported series URL" oninput={link.callback(|e:InputEvent|Msg::MangaSearchText(e.target_unchecked_into::<HtmlInputElement>().value()))}/>
                    <button class="subtle" disabled={self.manga_provider_busy||self.manga_search.trim().is_empty()} onclick={link.callback(|_|Msg::MangaProviderSearch)}>{if self.manga_provider_busy{"Loading…"}else{"Search"}}</button>
                </div>
                if !self.manga_series.is_empty() {
                    <div class="manga-provider-results">
                    {for self.manga_series.iter().map(|series|{
                        let id=series.id.clone();let title=series.title.clone();let url=series.url.clone();let provider=series.provider.clone();
                        let can_use=series.id!="mangadex-search";
                        let (source,href,name)=(provider.clone(),url.clone(),title.clone());
                        html!{<div class="manga-provider-row"><span><b>{&series.title}</b><small>{&series.provider}</small></span>
                            <a class="subtle" href={series.url.clone()} target="_blank" rel="noopener noreferrer">{"Open provider"}</a>
                            if series.id=="browse" {
                                <button class="subtle" disabled={self.loading} onclick={link.callback(move |_|Msg::BrowseSeries(href.clone()))}>{"Chapters"}</button>
                            } else if series.id=="download" {
                                <button class="primary" disabled={self.loading} onclick={link.callback(move |_|Msg::DownloadChapter(source.clone(),href.clone(),name.clone()))}>{"Import chapter"}</button>
                            }
                            if can_use {
                                <button class="subtle" onclick={link.callback(move |_|Msg::MangaSelectChapter(provider.clone(),id.clone(),title.clone(),url.clone(),String::new()))}>{"Use link"}</button>
                            }
                        </div>}
                    })}
                    </div>
                }
                if self.loading {<button class="subtle" onclick={Callback::from(|_|crate::browser::cancel_chapter())}>{"Cancel download"}</button>}
                if self.manga_provider_busy {<p role="status">{"Preparing provider link…"}</p>}
                if !self.manga_series.is_empty() {<p class="manga-note">{"Save a provider link or import images and CBZ archives. Local Tools can retrieve public chapters where available."}</p>}
                if !self.manga.chapters.is_empty() {
                    <div class="manga-chapter-list">{for self.manga.chapters.iter().map(|chapter|{
                        let id=chapter.id.clone();let active=self.active_chapter==chapter.id;
                        let count=chapter.page_ids.len();
                        html!{<button class={classes!("manga-chapter",active.then_some("active"))} onclick={link.callback(move |_|Msg::MangaActivateChapter(id.clone()))}>
                            <b>{&chapter.title}</b><small>{format!("{} · {} page{}",if chapter.provider.is_empty(){"local"}else{&chapter.provider},count,if count==1{""}else{"s"})}</small>
                        </button>}
                    })}</div>
                }
                <div class="manga-actions">
                    <label>{"Source view"}<select value={self.manga.source_view.clone()} onchange={link.callback(|e:Event|Msg::MangaView(e.target_unchecked_into::<HtmlSelectElement>().value()))}>
                        <option value="strip">{"Vertical strip"}</option><option value="pages">{"Page list"}</option><option value="cards">{"Panel cards"}</option>
                    </select></label>
                    <label>{"Composition"}<select value={self.manga.composition.layout.clone()} onchange={link.callback(|e:Event|Msg::MangaLayout(e.target_unchecked_into::<HtmlSelectElement>().value()))}>
                        <option value="scroll">{"Simple scroll"}</option><option value="focus-card">{"Focus card"}</option><option value="free">{"Free layout"}</option>
                    </select></label>
                    <label>{"Frame"}<select value={self.manga.composition.aspect_ratio.clone()} onchange={link.callback(|e:Event|Msg::MangaAspect(e.target_unchecked_into::<HtmlSelectElement>().value()))}>
                        <option value="landscape">{"Landscape 16:9"}</option><option value="portrait">{"Portrait 9:16"}</option><option value="square">{"Square 1:1"}</option>
                    </select></label>
                </div>
                <div class="manga-actions">
                    <label class="manga-check">{"Blur panel background"}<input type="checkbox" checked={self.manga.composition.blur_background} onchange={link.callback(|e:Event|Msg::MangaBlur(e.target_unchecked_into::<HtmlInputElement>().checked()))}/></label>
                    <label>{"Blur strength"}<input type="range" min="0" max="48" step="1" value={self.manga.composition.blur_radius.to_string()} oninput={link.callback(|e:InputEvent|Msg::MangaBlurRadius(e.target_unchecked_into::<HtmlInputElement>().value()))}/></label>
                </div>
                if self.manga.pages.is_empty() {
                    <div class="manga-empty">{"No pages yet. Choose PNG, JPEG or WebP files to start a chapter."}</div>
                } else if !self.manga.source_visible {
                    <div class="manga-empty">{format!("Source pages hidden · {} pages · {} panels",self.manga.pages.len(),self.manga.panels.len())}</div>
                } else {
                    <div class="manga-page-window">
                        <small>{format!("Pages {}–{} of {}",self.manga_page_start+1,(self.manga_page_start+30).min(self.manga_pages.len()),self.manga_pages.len())}</small>
                        <button class="subtle" disabled={self.manga_page_start==0} onclick={link.callback(|_|Msg::MangaPageWindow(-1))}>{"Previous"}</button>
                        <button class="subtle" disabled={self.manga_page_start+30>=self.manga_pages.len()} onclick={link.callback(|_|Msg::MangaPageWindow(1))}>{"Next"}</button>
                    </div>
                    <div class={classes!("manga-pages",if self.manga.source_view=="strip"{"manga-strip"}else{"manga-cards"})}>
                    {for self.manga_pages.iter().skip(self.manga_page_start).take(30).map(|page|{
                        let page_id=page.id.clone();let detect_id=page.id.clone();
                        let related:Vec<_>=self.manga.panels.iter().filter(|panel|panel.page_id==page.id).collect();
                        html!{<article class="manga-page" key={page.id.clone()}>
                            <div class="manga-page-head"><img src={page.thumb.clone()} alt=""/><span><b>{&page.name}</b><small>{format!("Chapter {} · Page {} · {} × {} · {} panels",page.chapter_id.chars().take(12).collect::<String>(),page.order+1,page.width,page.height,related.len())}</small></span>
                                <button class="subtle" disabled={self.loading} onclick={link.callback(move |_|Msg::MangaDetect(detect_id.clone()))}>{"Suggest panels"}</button>
                                {tool("Add panel","add",false,link.callback({let id=page.id.clone();move |_|Msg::MangaAddPanel(id.clone())}))}
                                {tool("Remove page","delete",false,link.callback(move |_|Msg::MangaRemovePage(page_id.clone())))}
                            </div>
                            if self.manga.source_view!="cards" {
                                <img class="manga-page-full" src={page.url.clone()} alt={page.name.clone()} loading="lazy"/>
                            }
                            <div class="manga-panel-list">{for related.into_iter().map(|panel|{
                                let top_id=panel.id.clone();let bottom_id=panel.id.clone();let left_id=panel.id.clone();let right_id=panel.id.clone();let narration_id=panel.id.clone();let approve=panel.id.clone();let remove=panel.id.clone();let shape_id=panel.id.clone();let focus_id=panel.id.clone();
                                let text=self.manga.narration.iter().find(|cue|cue.panel_ids.contains(&panel.id)).map(|cue|cue.text.clone()).unwrap_or_default();
                                let keys:Vec<_>=self.manga.keyframes.iter().filter(|keyframe|keyframe.panel_id==panel.id).collect();
                                let top=panel.polygon.iter().map(|point|point.y).fold(1.0_f32,f32::min);let bottom=panel.polygon.iter().map(|point|point.y).fold(0.0_f32,f32::max);let left=panel.polygon.iter().map(|point|point.x).fold(1.0_f32,f32::min);let right=panel.polygon.iter().map(|point|point.x).fold(0.0_f32,f32::max);
                                html!{<><div class="manga-panel"><div><b>{format!("Panel {} · {} · {}",panel.order+1,panel.state,panel.crop_shape)}</b>
                                    <div class="manga-bounds"><label>{"Top"}<input type="range" min="0" max="0.99" step="0.01" value={top.to_string()} oninput={link.callback(move |e:InputEvent|Msg::MangaPanelTop(top_id.clone(),e.target_unchecked_into::<HtmlInputElement>().value()))}/></label>
                                        <label>{"Bottom"}<input type="range" min="0.01" max="1" step="0.01" value={bottom.to_string()} oninput={link.callback(move |e:InputEvent|Msg::MangaPanelBottom(bottom_id.clone(),e.target_unchecked_into::<HtmlInputElement>().value()))}/></label>
                                        <label>{"Left"}<input type="range" min="0" max="0.99" step="0.01" value={left.to_string()} oninput={link.callback(move |e:InputEvent|Msg::MangaPanelLeft(left_id.clone(),e.target_unchecked_into::<HtmlInputElement>().value()))}/></label>
                                        <label>{"Right"}<input type="range" min="0.01" max="1" step="0.01" value={right.to_string()} oninput={link.callback(move |e:InputEvent|Msg::MangaPanelRight(right_id.clone(),e.target_unchecked_into::<HtmlInputElement>().value()))}/></label>
                                    </div>
                                    <select aria-label="Panel crop shape" value={panel.crop_shape.clone()} onchange={link.callback(move |e:Event|Msg::MangaCrop(shape_id.clone(),e.target_unchecked_into::<HtmlSelectElement>().value()))}>
                                        <option value="rectangle">{"Rectangle"}</option><option value="square">{"Square"}</option><option value="circle">{"Circle"}</option><option value="polygon">{"Custom polygon"}</option>
                                    </select>
                                    <textarea aria-label="Panel narration" value={text} placeholder="Write narration for this panel" oninput={link.callback(move |e:InputEvent|Msg::MangaNarration(narration_id.clone(),e.target_unchecked_into::<web_sys::HtmlTextAreaElement>().value()))}/></div>
                                    {tool("Approve panel","check",panel.state=="approved",link.callback(move |_|Msg::MangaApprove(approve.clone())))}
                                    {tool("Remove panel","delete",false,link.callback(move |_|Msg::MangaRemovePanel(remove.clone())))}</div>
                                    <button class="subtle manga-focus" onclick={link.callback(move |_|Msg::MangaAddFocus(focus_id.clone()))}>{"Add focus at playhead"}</button>
                                    {for keys.into_iter().map(|keyframe|{let id=keyframe.id.clone();html!{<div class="manga-keyframe"><span>{format!("Focus · {} ms · {:.1}×",keyframe.at_ms,keyframe.scale)}</span>{tool("Remove focus keyframe","delete",false,link.callback(move |_|Msg::MangaRemoveKeyframe(id.clone())))}</div>}})}
                                </>}
                            })}</div>
                        </article>}
                    })}
                    </div>
                }
                <p class="manga-note">{"Suggestions are editable starting points. Review them before using a panel. The source image is preserved."}</p>
                <button class="primary manga-export" disabled={!self.manga.panels.iter().any(|panel|panel.state=="approved")||self.loading} onclick={link.callback(|_|Msg::MangaExport)}>{"Export approved panels"}</button>
            } else if panel==Panel::Agent {
                <p>{"Copy the edit context for your agent. Paste its JSON batch below, preview the complete change, then apply or undo it as one operation."}</p>
                <button class="subtle" onclick={link.callback(|_|Msg::AgentContext)}>{"Refresh edit context"}</button>
                <div class="agent-actions">
                    <button class="subtle" onclick={link.callback(|_|Msg::AgentLink("open"))}>{"Share with local agent"}</button>
                    <button class="subtle" onclick={link.callback(|_|Msg::AgentLink("take"))}>{"Review proposal"}</button>
                    <button class="subtle" onclick={link.callback(|_|Msg::AgentLink("close"))}>{"Stop sharing"}</button>
                </div>
                <textarea class="agent-json" aria-label="Edit context" readonly=true value={self.agent_context.clone()} placeholder="Refresh edit context to create a compact timeline snapshot."/>
                <textarea class="agent-json" aria-label="Agent edit batch" value={self.agent_input.clone()} oninput={link.callback(|e:InputEvent|Msg::AgentText(e.target_unchecked_into::<web_sys::HtmlTextAreaElement>().value()))} placeholder="Paste a version 1 edit batch JSON here."/>
                <div class="agent-actions">
                    <button class="subtle" onclick={link.callback(|_|Msg::AgentPreview)}>{"Preview batch"}</button>
                    <button class="primary" onclick={link.callback(|_|Msg::AgentApply)}>{"Apply batch"}</button>
                    <button class="subtle" onclick={link.callback(|_|Msg::AgentUndo)}>{"Undo agent batch"}</button>
                </div>
                <pre class="agent-result" role="status">{self.agent_output.clone()}</pre>
            } else if panel==Panel::Reset {
                <p>{"Close this project and clear its timeline and media from memory? Save a .monocut copy first if you want to reopen it later."}</p>
                <button class="primary" onclick={link.callback(move |_|if pending_new{Msg::ConfirmNewProject}else{Msg::Reset})}>{if pending_new{"Close and start new project"}else{"Close project"}}</button>
            } else if panel==Panel::Saving {
                <progress max="1" value="0"/>
                <p>{"Packaging the project and its media files…"}</p>
            } else if panel==Panel::Busy {
                <progress max="1" value="0"/>
                <p>{"Keep this tab open until your video is ready."}</p>
                <button class="subtle" onclick={link.callback(|_|Msg::Cancel)}>{"Cancel export"}</button>
            } else if panel==Panel::Download {
                <p>{&filename}</p>
                if crate::browser::shareable() {
                    <button class="subtle share" onclick={Callback::from({let name=filename.clone();move |_|crate::browser::share(&name)})}>{icon("upload")}{"Share or save"}</button>
                }
                <a class="primary" href={self.download.clone()} download={if self.project_download {format!("{}.monocut",self.title.trim())} else if self.subtitle_download {format!("{}.{}",self.title.trim(),self.subtitle_format)} else {filename.clone()}}>{icon("download")}{if self.project_download {"Download project"} else if self.subtitle_download {"Download subtitles"} else {"Download video"}}</a>
            } else {
                {select("Format",vec![("webm","WebM"),("mp4","MP4")],s.format.clone(),|s,v|s.format=v)}
                {low_power}
                if s.eco {<p>{"Low power limits export to 854 px, 24 fps and 1 Mbps."}</p>} else {
                {select("Longest side",vec![("854","854 px"),("1280","1280 px"),("1920","1920 px"),("3840","3840 px")],s.edge.to_string(),|s,v|s.edge=v.parse().unwrap_or(1280))}
                {select("Frame rate",vec![("24","24 fps"),("25","25 fps"),("30","30 fps"),("60","60 fps")],s.fps.to_string(),|s,v|s.fps=v.parse().unwrap_or(30))}
                {select("Video bitrate",vec![("1","1 Mbps"),("3","3 Mbps"),("6","6 Mbps"),("12","12 Mbps"),("24","24 Mbps")],s.mbps.to_string(),|s,v|s.mbps=v.parse().unwrap_or(3))}
                }
                <p>{format!("{}  ·  {} × {}  ·  {}",filename,w,h,time(if self.editor.track.clips.is_empty(){(crate::browser::layer_duration() as u64).max(self.text_cues.iter().map(|c|c.end_ms).max().unwrap_or_default())}else{self.editor.track.duration()}))}</p>
                if !self.error.is_empty() {<p role="alert">{&self.error}</p>}
                <button class="primary" onclick={link.callback(|_|Msg::Export)}>{"Start export"}</button>
            }
        </section></div>}
    }
}
