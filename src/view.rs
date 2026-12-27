use crate::{
    app::{App, Msg, Panel},
    icons::icon,
    settings::Settings,
    timeline::Edit,
};
use web_sys::{FileList, HtmlInputElement, HtmlSelectElement, PointerEvent};
use yew::prelude::*;

fn time(t: u64) -> String {
    format!("{:02}:{:02}.{:02}", t / 60000, t / 1000 % 60, t / 10 % 100)
}

fn files(list: Option<FileList>) -> Msg {
    Msg::Import(list.map_or_else(Vec::new, |l| {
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

impl App {
    pub fn workspace(&self, ctx: &Context<Self>) -> Html {
        let link = ctx.link();
        let track = &self.editor.track;
        let empty = track.clips.is_empty();
        let picker = self.picker.clone();
        let pick = Callback::from(move |_| picker.cast::<HtmlInputElement>().unwrap().click());
        let mut looping = self.settings.clone();
        looping.repeat = !looping.repeat;
        let (w, h) = self.size();
        html! {
        <main ondragover={Callback::from(|e:DragEvent|e.prevent_default())}
            ondrop={link.callback(|e:DragEvent| {e.prevent_default();files(e.data_transfer().and_then(|d|d.files()))})}>
            <input type="file" hidden=true multiple=true accept="video/*,.mkv,.mov" ref={self.picker.clone()}
                onchange={link.callback(|e:Event|{
                    let node=e.target_unchecked_into::<HtmlInputElement>();
                    let msg=files(node.files());node.set_value("");msg
                })}/>
            <input type="file" hidden=true accept=".monocut,application/vnd.monocut.project+zip" ref={self.project_picker.clone()}
                onchange={link.callback(|e:Event| {
                    let node=e.target_unchecked_into::<HtmlInputElement>();
                    let file=node.files().and_then(|l|l.get(0));node.set_value("");
                    file.map_or(Msg::Error("Choose a .monocut project file.".into()),Msg::OpenProject)
                })}/>
            <input type="file" hidden=true accept=".srt,.vtt,text/vtt,application/x-subrip" ref={self.text_picker.clone()}
                onchange={link.callback(|e:Event| {
                    let node=e.target_unchecked_into::<HtmlInputElement>();
                    let file=node.files().and_then(|l|l.get(0));node.set_value("");
                    file.map_or(Msg::Error("Choose an SRT or WebVTT subtitle file.".into()),Msg::ImportSubtitles)
                })}/>
            <header>
                <div class="brand"><svg width="32" height="26" viewBox="0 0 32 26" fill="currentColor" aria-hidden="true">
                    <path d="M0 23V3h13L6 23zM10 23l7-20h5l-7 20zM19 23l7-20h6v20z"/>
                </svg><strong>{"monoCut"}</strong></div>
                <i class="divider"/>
                <label class="title"><input aria-label="Project name" maxlength="64" value={self.title.clone()} onchange={link.callback(|e:Event|Msg::Title(e.target_unchecked_into::<HtmlInputElement>().value()))}/>{icon("pencil")}</label>
                <div class="space"/>
                {tool("Undo","undo",!self.editor.can_undo(),link.callback(|_|Msg::Undo))}
                {tool("Redo","redo",!self.editor.can_redo(),link.callback(|_|Msg::Redo))}
                <i class="divider"/>
                <button class="text project-action" disabled={self.loading} onclick={link.callback(|_|Msg::SaveProject)}>{"Save project"}</button>
                <button class="text project-action" disabled={self.loading} onclick={{
                    let picker=self.project_picker.clone();Callback::from(move |_|picker.cast::<HtmlInputElement>().unwrap().click())
                }}>{"Open"}</button>
                <button class="text project-action" disabled={self.loading || !self.settings.plugin_enabled("agent-control") || !crate::plugins::find("agent-control").is_some_and(|p|p.compatible())} onclick={link.callback(|_|Msg::Panel(Some(Panel::Agent)))}>{"Agent Control"}</button>
                <button class="text project-action" disabled={self.loading} onclick={link.callback(|_|Msg::Panel(Some(Panel::Text)))}>{"Text"}</button>
                {tool("Settings","settings",self.loading,link.callback(|_|Msg::Panel(Some(Panel::Settings))))}
                <button class="primary export" disabled={empty||self.loading} onclick={link.callback(|_|Msg::Panel(Some(Panel::Export)))}>{icon("upload")}{"Export"}</button>
            </header>
            <div class="work">
                <aside>
                    <div class="bar"><h2>{icon("media")}{"Media"}</h2><small>{self.sources.len()}</small>
                        <div class="space"/>
                        <button class="subtle" disabled={self.loading} onclick={pick.clone()}>{icon("add")}{"Import"}</button>
                    </div>
                    <div class="library">
                    if self.sources.is_empty() {
                        <button class="drop" disabled={self.loading} onclick={pick}>
                            <span class="upload">{icon("upload")}</span>
                            <b>{if self.loading {"Opening video…"} else {"Import media"}}</b>
                            <span>{"Drop videos here or click to browse"}</span>
                            <small>{"MP4  ·  WebM  ·  MOV"}</small>
                        </button>
                    }
                    {for self.sources.iter().enumerate().map(|(i,s)| {
                        let d=s.duration;
                        html!{<button class="source" title={format!("Add {} to timeline",s.name)} onclick={link.callback(move |_|Msg::Edit(Edit::Add(i,d)))}>
                            <img src={s.thumb.clone()} alt=""/><div><b>{&s.name}</b><small>{format!("{} × {}  ·  {}",s.width,s.height,time(d))}</small></div>{icon("add")}
                        </button>}
                    })}
                    if self.loading && !self.sources.is_empty() {<p>{"Opening video…"}</p>}
                    </div>
                    <div class="foot"><span class="dot"/>{"Local session"}<div class="space"/>
                    <button class="text" disabled={self.loading||self.sources.is_empty()} onclick={link.callback(|_|Msg::Panel(Some(Panel::Reset)))}>{"New project"}</button></div>
                </aside>
                <section class="monitor">
                    <div class="bar"><h2>{icon("monitor")}{"Preview"}</h2><div class="space"/>
                        <small>{if empty {"16 : 9".into()}else{format!("{w} × {h}")}}</small>
                    </div>
                    <div class="stage" style={format!("--ratio:{}",w as f64/h as f64)}>
                        <video ref={self.player.clone()} hidden={empty} playsinline=true
                            onclick={link.callback(|_|Msg::Play)}
                            onended={link.callback(|_|Msg::Ended)}
                            ontimeupdate={link.callback(|_|Msg::Tick)}
                            onerror={link.callback(|_|Msg::Error("Preview unavailable. Try another video.".into()))}/>
                        if empty {
                            <button class="sample" disabled={self.loading} onclick={link.callback(|_|Msg::Sample)}>
                                <span>{icon("play")}{"Try sample"}</span>
                            </button>
                        }
                        {for self.active_text().map(|cue| html! {<div class={classes!("text-overlay",cue.kind.clone())} style={format!("font-size:{}px;font-family:{}",cue.font_size,cue.font_family)}>{for cue.text.lines().map(|line|html!{<span>{line}</span>})}</div>})}
                    </div>
                    <div class="transport">
                        <div class="clock">{time(track.position)}<span>{format!(" / {}",time(track.duration()))}</span></div>
                        <div class="controls">
                        {tool("Go to start","first",empty,link.callback(|_|Msg::Seek(0)))}
                        <button class="play" aria-label={if self.playing {"Pause"}else{"Play"}} disabled={empty} onclick={link.callback(|_|Msg::Play)}>{icon(if self.playing{"pause"}else{"play"})}</button>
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
        let link = ctx.link();
        let track = &self.editor.track;
        let empty = track.clips.is_empty();
        let total = track.duration();
        let i = track.selected;
        let zoom = self.zoom;
        let scale = if empty { 30000 } else { total };
        let ticks = 10 * zoom;
        let cursor = track.position as f64 / scale as f64 * 100.;
        let muted = track.current().is_some_and(|c| c.muted);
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
                <div class="space"/>
                {tool("Zoom out","minus",zoom==1,link.callback(move |_|Msg::Zoom(zoom/2)))}
                <span class="zoom">{format!("{zoom}×")}</span>
                {tool("Zoom in","add",zoom==8||empty,link.callback(move |_|Msg::Zoom(zoom*2)))}
            </div>
            <div class="scroll">
            <div class="track" ref={self.timeline_track.clone()} style={format!("width:{}%",zoom*100)}>
                <div class="ruler">
                {for (0..ticks).map(|n|html!{<span>{time(scale*n as u64/ticks as u64).trim_end_matches(".00")}</span>})}
                </div>
                <input class="scrub" type="range" aria-label="Playhead" min="0" max={scale.to_string()} step="1" value={track.position.to_string()} disabled={empty}
                    oninput={link.callback(|e:InputEvent|Msg::Seek(e.target_unchecked_into::<HtmlInputElement>().value_as_number() as u64))}/>
                <div class="lane">
                if empty {<span>{"Add a video to start editing"}</span>}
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
                <div class="needle" style={format!("left:{cursor}%")}/>
            </div>
            </div>
            <div class="trim">
            if let Some(c)=track.current() {
                {self.trim(ctx,c)}
            } else {
                <small>{"No clip selected"}</small>
            }
            <div class="space"/><small>{format!("{} clip{}",track.clips.len(),if track.clips.len()==1{""}else{"s"})}</small>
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
        let filename = format!("{}.{}", self.title.trim(), s.format);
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
        };
        html! {
        <div class="overlay">
        <section role="dialog" aria-modal="true" aria-label={title}>
            <div class="bar"><h2>{title}</h2><div class="space"/>
                if panel!=Panel::Busy {{tool("Close","close",false,link.callback(|_|Msg::Panel(None)))}}
            </div>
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
                <p>{"Add a title or subtitle at the playhead, or import timed cues from SRT or WebVTT. Text is stored in the project and burned into video export."}</p>
                <label>{"Type"}<select value={self.draft_kind.clone()} onchange={link.callback(|e:Event|Msg::DraftKind(e.target_unchecked_into::<HtmlSelectElement>().value()))}>
                    <option value="subtitle">{"Subtitle"}</option><option value="title">{"Title"}</option>
                </select></label>
                <label>{"Font"}<select value={self.draft_font.clone()} onchange={link.callback(|e:Event|Msg::DraftFont(e.target_unchecked_into::<HtmlSelectElement>().value()))}>
                    <option value="sans-serif">{"Sans serif"}</option><option value="serif">{"Serif"}</option><option value="monospace">{"Monospace"}</option><option value="system-ui">{"System UI"}</option>
                </select></label>
                <textarea class="agent-json" aria-label="Text content" value={self.draft_text.clone()} oninput={link.callback(|e:InputEvent|Msg::DraftText(e.target_unchecked_into::<web_sys::HtmlTextAreaElement>().value()))} placeholder="Write a title or subtitle"/>
                <button class="primary" onclick={link.callback(|_|Msg::AddTextCue)}>{"Add 4 second cue at playhead"}</button>
                <button class="subtle" onclick={{let picker=self.text_picker.clone();Callback::from(move |_|picker.cast::<HtmlInputElement>().unwrap().click())}}>{"Import SRT or WebVTT"}</button>
                <div class="text-cues">{for self.text_cues.iter().map(|cue| {
                    let id=cue.id.clone();
                    html!{<div class="text-cue"><span><b>{cue.kind.to_uppercase()}</b>{format!("  {}–{}",time(cue.start_ms),time(cue.end_ms))}<small>{&cue.text}</small></span>
                        {tool("Remove text cue","delete",false,link.callback(move |_|Msg::RemoveTextCue(id.clone())))}</div>}
                })}</div>
                <div class="text-actions">
                    <button class="subtle" disabled={!self.text_cues.iter().any(|cue|cue.kind=="subtitle")} onclick={link.callback(|_|Msg::ExportSubtitles("srt".into()))}>{"Export SRT"}</button>
                    <button class="subtle" disabled={!self.text_cues.iter().any(|cue|cue.kind=="subtitle")} onclick={link.callback(|_|Msg::ExportSubtitles("vtt".into()))}>{"Export WebVTT"}</button>
                </div>
            } else if panel==Panel::Agent {
                <p>{"Copy the edit context for your agent. Paste its JSON batch below, preview the complete change, then apply or undo it as one operation."}</p>
                <button class="subtle" onclick={link.callback(|_|Msg::AgentContext)}>{"Refresh edit context"}</button>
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
                <button class="primary" onclick={link.callback(|_|Msg::Reset)}>{"Close project"}</button>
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
                <p>{format!("{}  ·  {} × {}  ·  {}",filename,w,h,time(self.editor.track.duration()))}</p>
                if !self.error.is_empty() {<p role="alert">{&self.error}</p>}
                <button class="primary" onclick={link.callback(|_|Msg::Export)}>{"Start export"}</button>
            }
        </section></div>}
    }
}
