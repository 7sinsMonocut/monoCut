use crate::{
    app::{App, Msg, Panel},
    icons::icon,
    settings::Settings,
    timeline::Edit,
};
use web_sys::{FileList, HtmlInputElement, HtmlSelectElement};
use yew::prelude::*;

pub fn time(t: u64) -> String {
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

pub fn tool(title: impl Into<AttrValue>, glyph: &str, disabled: bool, onclick: Callback<MouseEvent>) -> Html {
    let title = title.into();
    html! {<button class="icon" title={title.clone()} aria-label={title} {disabled} {onclick}>{icon(glyph)}</button>}
}

/// Arrangements of the panels: command, name, shelf to open. The stylesheet holds the sizes.
pub const SPACES: &[(&str, &str, &str)] = &[
    ("space-edit", "Editing", ""),
    ("space-color", "Color", ""),
    ("space-effects", "Effects", "Effects"),
    ("space-3d", "3D", "3D"),
    ("space-audio", "Audio", "Audio"),
    ("space-text", "Text", "Text"),
    ("space-review", "Review", ""),
];

pub const SHELVES: &[(&str, &str)] = &[
    ("Media", "media"),
    ("Audio", "sound"),
    ("Text", "text"),
    ("Shapes", "shape"),
    ("3D", "cube"),
    ("Avatar", "person"),
    ("Backgrounds", "backdrop"),
    ("Effects", "effects"),
    ("Animations", "animate"),
    ("Transitions", "transition"),
    ("Tools", "tools"),
    ("Extensions", "extensions"),
];

const FRAME_NAMES: &[(&str, &str)] = &[
    ("source", "Same as first clip"),
    ("16:9", "16:9 landscape"),
    ("9:16", "9:16 vertical"),
    ("1:1", "1:1 square"),
    ("4:5", "4:5 portrait"),
    ("4:3", "4:3 classic"),
    ("21:9", "21:9 cinema"),
];

/// What the mouse does on the timeline, for the help window.
const MOUSE: &[(&str, &str)] = &[
    ("Ctrl wheel", "Zoom the timeline at the pointer"),
    ("Alt drag a clip", "Slide the footage inside the clip"),
    ("Ctrl drag a clip's end", "Move the cut between two clips"),
    ("Shift click with the razor", "Cut every track"),
    ("Drag a panel border", "Change the size of the panels, double-click to reset"),
    ("Esc", "Back to the selection tool, then select nothing to change the whole video"),
];

/// Files that "Open" takes: our own, and projects of other editors.
const PROJECTS: &str = ".monocut,application/vnd.monocut.project+zip,.prproj,.aep,.drp,.drt,.fcpxml,.xml,.otio,.edl";

impl App {
    pub fn project_home(&self, ctx: &Context<Self>) -> Html {
        let link=ctx.link();
        let picker=self.project_picker.clone();
        let open=Callback::from(move |_|picker.cast::<HtmlInputElement>().unwrap().click());
        html! {<main class="project-home" data-colors={self.settings.colors.clone()}>
            <input type="file" hidden=true accept={PROJECTS} ref={self.project_picker.clone()}
                onchange={link.callback(|e:Event| {
                    let node=e.target_unchecked_into::<HtmlInputElement>();
                    let file=node.files().and_then(|l|l.get(0));node.set_value("");
                    file.map_or(Msg::Error("Choose a project file.".into()),Msg::OpenProject)
                })}/>
            <header class="home-header">
                <div class="brand"><svg width="32" height="26" viewBox="0 0 32 26" fill="#fff" aria-hidden="true"><path d="M0 23V3h13L6 23zM10 23l7-20h5l-7 20zM19 23l7-20h6v20z"/></svg><strong>{"monoCut"}</strong></div>
                <span class="home-product">{"PROJECT MANAGER"}</span>
                <div class="space"/>
                {tool("Settings","settings",false,link.callback(|_|Msg::Cmd("settings")))}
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
                        
                    </section>
                    <section class="home-card">
                        <div class="home-card-icon">{icon("media")}</div>
                        <div><h2>{"Open a project"}</h2><p>{"Open a .monocut file with its media and timeline, or a project of Premiere Pro, After Effects, DaVinci Resolve or Final Cut Pro."}</p></div>
                        <button class="subtle home-button" disabled={self.loading} onclick={open.clone()}>{if self.loading {"Opening project…"}else{"Browse projects"}}</button>
                        <small class="home-format">{".monocut, .prproj, .aep, .drp, .fcpxml, .xml, .otio or .edl"}</small>
                        
                    </section>
                    <section class="home-card">
                        <div class="home-card-icon">{icon("record")}</div>
                        <div><h2>{"Record"}</h2><p>{"Your screen, a window, a camera and sound, with scenes and a mixer. Then edit it here."}</p></div>
                        <button class="subtle home-button" onclick={link.callback(|_|Msg::Cmd("recorder"))}>{"Open the recorder"}</button>
                    </section>
                </div>
                <section class="home-recents">
                    <div class="home-section-title"><div><h2>{"Recent projects"}</h2><p>{"Kept on this device while you work. Save a .monocut file to move or back up a project."}</p></div></div>
                    if self.locals.is_empty() {
                        <div class="home-empty">{"Projects you work on will appear here."}</div>
                    } else {
                        <div class="recent-list">{for self.locals.iter().map(|p| {
                            let (id,gone)=(p.id.clone(),p.id.clone());
                            html! {<div class="recent-project" key={p.id.clone()}>
                                <button class="recent-open" disabled={self.loading} title={format!("Open {}",p.title)} onclick={link.callback(move |_|Msg::OpenLocal(id.clone()))}>
                                    if p.thumb.is_empty() {<span class="recent-file">{icon("media")}</span>} else {<img src={p.thumb.clone()} alt=""/>}
                                    <span class="recent-name"><b>{&p.title}</b><small>{&p.when}</small></span>
                                </button>
                                {tool("Remove from this device","delete",false,link.callback(move |_|Msg::RemoveLocal(gone.clone())))}
                            </div>}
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
        let track = &self.track;
        let empty = self.duration()==0;
        let picker = self.picker.clone();
        let pick = Callback::from(move |_| picker.cast::<HtmlInputElement>().unwrap().click());
        let mut looping = self.settings.clone();
        looping.repeat = !looping.repeat;
        let (w, h) = self.size();
        let map = self.settings.keymap();
        let tip = |text: &str, id: &str| map.tip(text, id);
        html! {
        <main class="editor" data-colors={self.settings.colors.clone()} data-space={self.settings.workspace.clone()} ondragover={Callback::from(|e:DragEvent|e.prevent_default())}
            ondrop={link.callback(|e:DragEvent| {e.prevent_default();files(e.data_transfer().and_then(|d|d.files()))})}>
            <input type="file" hidden=true multiple=true accept="video/*,image/*,audio/*,.mkv,.mov,.avi,.mxf,.mts,.m2ts,.wmv,.flv,.srt,.vtt,.ass,.lrc,.cube,.prfpset,.ffx,.mogrt,.setting,.drfx,.drx,.fs,.vs,.isf,.glsl,.frag,.dctl,.h,.aex,.prm,.ofx,.plugin,.ttf,.otf,.woff,.woff2,.glb,.gltf,.obj,.stl" ref={self.picker.clone()}
                onchange={link.callback(|e:Event|{
                    let node=e.target_unchecked_into::<HtmlInputElement>();
                    let msg=files(node.files());node.set_value("");msg
                })}/>
            <input type="file" hidden=true multiple=true accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp,.cbz,.zip" ref={self.manga_picker.clone()}
                onchange={link.callback(|e:Event|{let node=e.target_unchecked_into::<HtmlInputElement>();let msg=image_files(node.files());node.set_value("");msg})}/>
            <input type="file" hidden=true accept={PROJECTS} ref={self.project_picker.clone()}
                onchange={link.callback(|e:Event| {
                    let node=e.target_unchecked_into::<HtmlInputElement>();
                    let file=node.files().and_then(|l|l.get(0));node.set_value("");
                    file.map_or(Msg::Error("Choose a project file.".into()),Msg::OpenProject)
                })}/>
            <input type="file" hidden=true accept=".srt,.vtt,.ass,.lrc,.txt,text/vtt,application/x-subrip,text/plain" ref={self.text_picker.clone()}
                onchange={link.callback(|e:Event| {
                    let node=e.target_unchecked_into::<HtmlInputElement>();
                    let file=node.files().and_then(|l|l.get(0));node.set_value("");
                    file.map_or(Msg::Error("Choose an SRT, WebVTT, ASS, LRC or text file.".into()),Msg::ImportSubtitles)
                })}/>
            <header class="editor-header">
                <button class="brand" title="Back to your projects" disabled={self.loading} onclick={link.callback(|_|Msg::ProjectHome)}><svg width="32" height="26" viewBox="0 0 32 26" fill="#fff" aria-hidden="true">
                    <path d="M0 23V3h13L6 23zM10 23l7-20h5l-7 20zM19 23l7-20h6v20z"/>
                </svg><strong>{"monoCut"}</strong></button>
                {self.menu_bar(ctx)}
                <nav class="spaces" aria-label="Workspaces">{for SPACES.iter().filter(|s|!crate::browser::hides(s.0)).map(|(name,label,_)| {
                    let on = if *name=="space-edit" {self.settings.workspace.is_empty()} else {self.settings.workspace==name[6..]};
                    html!{<button title={tip(&format!("{label} workspace"),name)} aria-pressed={on.to_string()} onclick={link.callback(move |_|Msg::Cmd(name))}>{*label}</button>}
                })}</nav>
                <label class="title"><input aria-label="Project name" maxlength="64" value={self.title.clone()} onchange={link.callback(|e:Event|Msg::Title(e.target_unchecked_into::<HtmlInputElement>().value()))}/>{icon("pencil")}</label>
                <nav class="header-group header-tools" aria-label="Editing tools">
                    {tool(tip("Undo last edit","undo"),"undo",!self.history.can_undo(),link.callback(|_|Msg::Undo))}
                    {tool(tip("Redo edit","redo"),"redo",!self.history.can_redo(),link.callback(|_|Msg::Redo))}
                    {tool(tip("Find a command","palette"),"search",false,link.callback(|_|Msg::Cmd("palette")))}
                    {tool("Settings","settings",self.loading,link.callback(|_|Msg::Cmd("settings")))}
                </nav>
                <button class="primary export" disabled={empty||self.loading} onclick={link.callback(|_|Msg::Panel(Some(Panel::Export)))}>{icon("upload")}{"Export"}</button>
            </header>
            <div class="work">
                if self.settings.workspace=="color" {
                <aside class="shelf stills" key="stills" aria-label="Gallery">
                    <header class="panel-title"><h2>{"Gallery"}</h2></header>
                    <div class="shelf-body" id="stills"/>
                </aside>
                } else {
                <aside class="shelf" key="shelf" aria-label="Library">
                    <nav class="shelf-tabs">{for SHELVES.iter().filter(|(name,_)|!crate::browser::hides(&format!("tab:{name}"))).map(|(name,glyph)| html!{
                        <button aria-pressed={(self.shelf==*name).to_string()} onclick={link.callback(move |_|Msg::Shelf(name))}>{icon(glyph)}<span>{*name}</span></button>
                    })}</nav>
                    <header class="panel-title" key="title"><h2>{if self.shelf=="Media" {"Project media"} else {self.shelf}}</h2></header>
                    if self.shelf=="Media" {
                    <div class="shelf-body" key="media">
                        <button class="primary wide" disabled={self.loading} onclick={pick.clone()}>{icon("add")}{if self.loading {"Opening media…"} else {"Import"}}</button>
                        <div class="library">
                        if self.sources.is_empty() {
                            <button class="drop" disabled={self.loading} onclick={pick.clone()}>
                                <span class="upload">{icon("upload")}</span>
                                <b>{"Import media"}</b>
                                <span>{"Drop files here, or click to browse"}</span>
                                <small>{"Video, pictures, music, 3D files, subtitles, fonts and .cube LUTs"}</small>
                            </button>
                        }
                        {for self.sources.iter().enumerate().map(|(i,s)| {
                            let d=s.duration;
                            html!{<button class="source" key={s.id.clone()} title={format!("Add {} to timeline",s.name)} onclick={link.callback(move |_|Msg::Edit(Edit::Add(i,d)))}>
                                <span class="source-pic"><img src={s.thumb.clone()} alt=""/><small>{if s.kind=="image" {"Still".to_string()} else {time(d).trim_end_matches(".00").to_string()}}</small></span>
                                <b>{&s.name}</b>
                            </button>}
                        })}
                        </div>
                        <div id="bin" class="bin"/>
                    </div>
                    } else {
                        <div class="shelf-body" id="shelf" key="tools"/>
                    }
                </aside>
                }
                <i class="splitter" data-size="left" aria-hidden="true"/>
                <section class="monitor" aria-label="Preview">
                    <header class="panel-title"><h2>{"Program"}</h2><small>{&self.title}</small><span class="space"/>
                        if !empty {<small>{format!("{w} × {h}  ·  {} fps",self.settings.effective().fps)}</small>}
                    </header>
                    <div class="stage" id="stage" style={format!("--ratio:{}",w as f64/h as f64)}>
                        <canvas id="monitor" aria-label="Video preview"/>
                        <div id="gizmo"/>
                        if empty {
                            <div class="empty-stage">
                                <span class="empty-stage-icon">{icon("media")}</span>
                                <b>{"Start with a video, a picture or a song"}</b>
                                <small>{"Drop it anywhere, or pick a ready-made start below."}</small>
                                <div class="empty-actions">
                                    <button class="primary" disabled={self.loading} onclick={pick}>{icon("add")}{"Import media"}</button>
                                    <button class="subtle" disabled={self.loading} onclick={link.callback(|_|Msg::Cmd("song"))}>{"Music video"}</button>
                                    <button class="subtle" disabled={self.loading} onclick={link.callback(|_|Msg::Cmd("beatcut"))}>{"Beat edit"}</button>
                                    <button class="subtle" disabled={self.loading} onclick={link.callback(|_|Msg::Cmd("recap"))}>{"Manga recap"}</button>
                                    <button class="subtle" disabled={self.loading} onclick={link.callback(|_|Msg::Cmd("documentary"))}>{"Documentary"}</button>
                                </div>
                            </div>
                        }
                    </div>
                    <div class="transport">
                        <div class="clock">{time(track.position)}<span>{format!(" / {}",time(self.duration()))}</span></div>
                        <div class="controls">
                        {tool(tip("Mark in","in"),"mark-in",empty,link.callback(|_|Msg::Cmd("in")))}
                        {tool(tip("Mark out","out"),"mark-out",empty,link.callback(|_|Msg::Cmd("out")))}
                        {tool("Go to start (Home)","first",empty,link.callback(|_|Msg::Seek(0)))}
                        {tool("Previous frame (,)","frame-back",empty,link.callback(|_|Msg::FrameStep(-1)))}
                        <button class="play" title="Play or pause (Space)" aria-label={if self.playing {"Pause"}else{"Play"}} disabled={empty} onclick={link.callback(|_|Msg::Play)}>{icon(if self.playing{"pause"}else{"play"})}</button>
                        {tool("Next frame (.)","frame-next",empty,link.callback(|_|Msg::FrameStep(1)))}
                        {tool("Go to end (End)","last",empty,link.callback(|_|Msg::Seek(u64::MAX)))}
                        {tool(tip("Next cut","next-edit"),"next-cut",empty,link.callback(|_|Msg::Cmd("next-edit")))}
                        {tool(tip("Add marker here","marker"),"marker",empty,link.callback(|_|Msg::ToggleMarker))}
                        </div>
                        <div class="transport-end">
                            if self.rate != 1. {<small>{format!("{}×",self.rate)}</small>}
                            <canvas id="meter" width="90" height="14" aria-label="Sound level"/>
                            <button title="Loop playback" aria-label="Loop playback" aria-pressed={self.settings.repeat.to_string()} class="icon" onclick={link.callback(move |_|Msg::Config(looping.clone()))}>{icon("loop")}</button>
                            <button class="icon" id="before-button" title={tip("Before and after: compare with the picture without colors and effects","before-after")} aria-label="Before and after" disabled={empty} onclick={link.callback(|_|Msg::Cmd("before-after"))}>{icon("compare")}</button>
                            {tool("Save this frame as a picture","camera",empty,link.callback(|_|Msg::Cmd("still")))}
                            {tool("Full screen (F)","full",empty,link.callback(|_|Msg::Cmd("fullscreen")))}
                        </div>
                    </div>
                </section>
                <i class="splitter" data-size="right" aria-hidden="true"/>
                <aside class="controls-panel" aria-label="Effect controls">
                    <header class="panel-title"><h2>{"Effect controls"}</h2></header>
                    <div class="inspector" id="inspector"/>
                </aside>
            </div>
            if self.settings.workspace=="color" {<section class="grade" id="grade" aria-label="Color grading"/>}
            <i class="splitter across" data-size="bottom" aria-hidden="true"/>
            {self.timeline(ctx)}
            if self.settings.workspace=="audio" {<section class="mixer" id="mixer" aria-label="Mixer"/>}
            if let Some(at)=self.menu {{self.context_menu(ctx,at)}}
            if let Some(panel)=self.panel {{self.dialog(ctx,panel)}}
            else if !self.error.is_empty() {<div class="toast" role="alert">{&self.error}{tool("Dismiss","close",false,link.callback(|_|Msg::Error(String::new())))}</div>}
            else if !self.notice.is_empty() {<div class="toast calm" role="status">{&self.notice}</div>}
        </main>
        }
    }

    /// File, Edit, Clip and so on, built from the command list.
    fn menu_bar(&self, ctx: &Context<Self>) -> Html {
        let link = ctx.link();
        let map = self.settings.keymap();
        let allowed = |id: &str| match id {
            "agent" => self.settings.plugin_enabled("agent-control") && crate::plugins::find("agent-control").is_some_and(|p| p.compatible()),
            "pages" => self.settings.plugin_enabled("manga-recap") && crate::plugins::find("manga-recap").is_some_and(|p| p.compatible()),
            _ => !crate::browser::hides(id),
        };
        let checked = |id: &str| match id {
            "snap" => Some(self.snap),
            "ripple" => Some(self.ripple),
            "space-edit" => Some(self.settings.workspace.is_empty()),
            _ => SPACES.iter().find(|s| s.0 == id).map(|s| self.settings.workspace == s.0[6..]),
        };
        html! {
            <nav class="menu-bar" role="menubar" aria-label="Menus">
                if self.bar.is_some() {<div class="menu-back" onpointerdown={link.callback(|_:PointerEvent|Msg::Bar(None))}/>}
                {for crate::keys::MENUS.iter().filter_map(|(name, list)| {
                    let list = crate::keys::shown(list, |id| !allowed(id));
                    if list.is_empty() {
                        return None;
                    }
                    let open = self.bar == Some(*name);
                    let other = self.bar.is_some() && !open;
                    Some(html!{<div class="menu-place" key={*name}>
                        <button role="menuitem" aria-haspopup="menu" aria-expanded={open.to_string()} disabled={self.loading}
                            onclick={link.callback(move |_|Msg::Bar((!open).then_some(*name)))}
                            onpointerenter={link.batch_callback(move |e:PointerEvent|(other && e.pointer_type()=="mouse").then_some(Msg::Bar(Some(*name))))}>{*name}</button>
                        if open {<div class="menu drop-menu" role="menu" aria-label={*name}>{for list.iter().map(|id| {
                            let Some(c) = crate::keys::find(id) else { return html!{<hr/>} };
                            let mark = checked(id);
                            html!{<button role={if mark.is_some() {"menuitemcheckbox"} else {"menuitem"}} aria-checked={mark.map(|m|m.to_string())}
                                onclick={link.batch_callback(move |_|vec![Msg::Bar(None),crate::app::message(c.id)])}>
                                <span>{c.label}</span><kbd>{map.shown(c.id).into_iter().next().unwrap_or_default()}</kbd></button>}
                        })}</div>}
                    </div>})
                })}
            </nav>
        }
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
        let mut eco = s.clone();
        eco.eco = !eco.eco;
        let low_power = html! {<label>{"Low power"}<input type="checkbox" checked={s.eco} onchange={link.callback(move |_|Msg::Config(eco.clone()))}/></label>};
        let filename = if panel==Panel::Download && self.project_download {format!("{}.monocut",self.title.trim())}
            else if panel==Panel::Download && self.subtitle_download {format!("{}.{}",self.title.trim(),self.subtitle_format)}
            else {self.film_name()};
        let pending_new=self.pending_new_title.is_some();
        let title = match panel {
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
            Panel::Keys => "Keyboard shortcuts",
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
            if panel==Panel::Keys {
                <label>{"Key set"}<select onchange={{let now=self.settings.clone();link.callback(move |e:Event|{let mut next=now.clone();next.keys=e.target_unchecked_into::<HtmlSelectElement>().value();Msg::Config(next)})}}>
                    <option value="" selected={self.settings.keys!="premiere"}>{"monoCut"}</option>
                    <option value="premiere" selected={self.settings.keys=="premiere"}>{"Premiere Pro"}</option>
                </select></label>
                <div class="keys">{for crate::keys::COMMANDS.iter().map(|(name,list)| {
                    let map=self.settings.keymap();
                    let rows:Vec<_>=list.iter().map(|c|(map.shown(c.id).join("   "),c.label)).filter(|r|!r.0.is_empty()).collect();
                    if rows.is_empty() {return html!{}}
                    html!{<><h3>{*name}</h3>{for rows.into_iter().map(|(key,what)| html!{<div><kbd>{key}</kbd><span>{what}</span></div>})}</>}
                })}
                <h3>{"Mouse"}</h3>{for MOUSE.iter().map(|(key,what)| html!{<div><kbd>{*key}</kbd><span>{*what}</span></div>})}
                </div>
                <p>{"Your own keys go into the settings as JSON, for example \"keyboard.custom\": { \"split\": \"S, Ctrl B\" }."}</p>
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
                <button class="subtle" onclick={{let picker=self.text_picker.clone();Callback::from(move |_|picker.cast::<HtmlInputElement>().unwrap().click())}}>{"Import SRT, WebVTT, ASS, LRC or TXT"}</button>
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
                    <button class="subtle" disabled={!self.text_cues.iter().any(|cue|cue.kind=="subtitle")} onclick={link.callback(|_|Msg::ExportSubtitles("ass".into()))}>{"Export ASS"}</button>
                    <button class="subtle" disabled={!self.text_cues.iter().any(|cue|cue.kind=="subtitle")} onclick={link.callback(|_|Msg::ExportSubtitles("lrc".into()))}>{"Export LRC"}</button>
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
                <p class="export-left"></p>
                <p>{"Keep this tab open until your video is ready."}</p>
                <button class="subtle" onclick={link.callback(|_|Msg::Cancel)}>{"Cancel export"}</button>
            } else if let Some(place)=self.download.strip_prefix("saved:").filter(|_|panel==Panel::Download) {
                <p role="status">{format!("Saved in {place}")}</p>
                <button class="primary" onclick={Callback::from(|_|crate::browser::show_saved())}>{"Show in folder"}</button>
            } else if panel==Panel::Download {
                <p>{&filename}</p>
                if !self.project_download && !self.subtitle_download && !crate::browser::export_note().is_empty() {<p role="status">{crate::browser::export_note()}</p>}
                if !self.project_download && !self.subtitle_download {<button class="subtle" onclick={link.callback(|_|Msg::Cmd("check"))}>{"Check the finished file"}</button>}
                if crate::browser::shareable() {
                    <button class="subtle share" onclick={Callback::from({let name=filename.clone();move |_|crate::browser::share(&name)})}>{icon("upload")}{"Share or save"}</button>
                }
                <a class="primary" href={self.download.clone()} download={if self.project_download {format!("{}.monocut",self.title.trim())} else if self.subtitle_download {format!("{}.{}",self.title.trim(),self.subtitle_format)} else {filename.clone()}}>{icon("download")}{if self.project_download {"Download project"} else if self.subtitle_download {"Download subtitles"} else {"Download video"}}</a>
            } else {
                {select("Format",[("mp4","MP4 video"),("hevc","MP4 video, H.265 (smaller file)"),("prores","MOV, ProRes 422 HQ (for other editors)"),("dnxhr","MOV, DNxHR HQ (for other editors)"),("webm","WebM video"),("gif","Animated GIF"),("wav","WAV sound only")].into_iter().filter(|(v,_)|!matches!(*v,"hevc"|"prores"|"dnxhr") || crate::browser::can_make(v)).collect(),if s.kind().is_empty(){s.format.clone()}else{s.movie.clone()},|s,v|{
                    let special=matches!(v.as_str(),"hevc"|"prores"|"dnxhr");
                    s.format=if special{"mp4".into()}else{v.clone()};
                    s.movie=if special{v}else{String::new()};
                })}
                {select("Frame shape",FRAME_NAMES.iter().copied().chain(crate::settings::own_frame(&s.frame).map(|_|("own","Its own size"))).collect(),if crate::settings::own_frame(&s.frame).is_some(){"own".into()}else{s.frame.clone()},|s,v|if v!="own"{s.frame=v})}
                {low_power}
                if s.eco {<p>{"Low power limits export to 854 px, 24 fps and 1 Mbps."}</p>} else {
                {select("Longest side",vec![("854","854 px"),("1280","1280 px"),("1920","1920 px"),("2560","2560 px"),("3840","3840 px (4K)")].into_iter().filter(|(v,_)|v.parse::<u32>().is_ok_and(|v|v<=crate::browser::max_edge().max(s.edge))).collect(),s.edge.to_string(),|s,v|s.resize(v.parse().unwrap_or(1280)))}
                {select("Frame rate",vec![("24","24 fps"),("25","25 fps"),("30","30 fps"),("48","48 fps (smooth film)"),("60","60 fps")],s.fps.to_string(),|s,v|s.fps=v.parse().unwrap_or(30))}
                if s.ending()!="mov" {{select("Video bitrate",vec![("1","1 Mbps"),("3","3 Mbps"),("6","6 Mbps"),("12","12 Mbps"),("24","24 Mbps"),("50","50 Mbps")],s.mbps.to_string(),|s,v|s.mbps=v.parse().unwrap_or(3))}}
                }
                <p>{format!("{}  ·  {} × {}  ·  {}",filename,w,h,time(self.range_ms().map_or(self.duration(),|(a,b)|b-a)))}</p>
                if self.range_ms().is_some() {<p>{"Only the marked range will be exported. Clear the In and Out marks to export everything."}</p>}
                if crate::browser::lacks_engine() {<p>{"With "}<a href="https://ffmpeg.org/download.html" target="_blank" rel="noreferrer">{"ffmpeg"}</a>{" on this computer, monoCut also makes H.265, ProRes and DNxHR. Start monoCut again after installing it."}</p>}
                if !self.error.is_empty() {<p role="alert">{&self.error}</p>}
                <button class="primary" onclick={link.callback(|_|Msg::Export)}>{"Start export"}</button>
            }
        </section></div>}
    }
}
