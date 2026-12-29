//! The timeline panel: ruler, tracks, clips and their drag handles.
use crate::{
    app::{App, DragMode, Msg, Panel, Selection, Target, LANE},
    browser,
    commands::LayerItem,
    icons::icon,
    view::{time, tool},
};
use web_sys::{HtmlElement, HtmlInputElement, PointerEvent};
use yew::prelude::*;

/// Space before time zero, so the first trim handle is reachable.
pub const PAD: f64 = 14.;
/// Draw only what is near the visible part once a timeline gets this busy.
pub const BUSY: usize = 250;
/// More overlapping text than this shares the last row.
const TEXT_ROWS: usize = 6;

const STEPS: &[u64] = &[
    100, 200, 500, 1000, 2000, 5000, 10_000, 15_000, 30_000, 60_000, 120_000, 300_000, 600_000,
    1_800_000, 3_600_000,
];

/// Command, icon and name of the tools beside the timeline.
pub const TOOLS: &[(&str, &str, &str)] = &[
    ("tool-select", "pointer", "Selection"),
    ("tool-push", "push", "Track select: move everything from here on"),
    ("tool-stretch", "stretch", "Rate stretch: drag an end to change the speed"),
    ("tool-razor", "razor", "Razor: click to cut, Shift for every track"),
    ("tool-slip", "slip", "Slip: move the footage inside a clip"),
    ("tool-roll", "roll", "Rolling edit: move the cut between two clips"),
];
/// Colors a person can give an item. The values are in the stylesheet.
const LABELS: &[(&str, &str, &str)] = &[
    ("label-", "", "Usual color"),
    ("label-iris", "iris", "Iris"),
    ("label-cerulean", "cerulean", "Cerulean"),
    ("label-violet", "violet", "Violet"),
    ("label-lavender", "lavender", "Lavender"),
    ("label-rose", "rose", "Rose"),
    ("label-mango", "mango", "Mango"),
    ("label-yellow", "yellow", "Yellow"),
    ("label-caribbean", "caribbean", "Caribbean"),
    ("label-forest", "forest", "Forest"),
    ("label-gray", "gray", "Gray"),
];
fn label(look: &serde_json::Value) -> Option<String> {
    look["s"]["label"].as_str().filter(|l| !l.is_empty()).map(|l| format!("label-{l}"))
}

fn grab(ctx: &Context<App>, tool: &'static str, target: Target, mode: DragMode, chosen: bool) -> Callback<PointerEvent> {
    let link = ctx.link().clone();
    Callback::from(move |e: PointerEvent| {
        if e.button() != 0 {
            return;
        }
        e.stop_propagation();
        let (x, y) = (e.client_x() as f64, e.client_y() as f64);
        let text = matches!(target, Target::Cue(_));
        let mut target = target.clone();
        // Alt slides the footage inside its place, Ctrl on an edge moves the cut.
        let mode = match (&target, mode, tool) {
            (_, _, "razor") => {
                link.send_message(Msg::Razor(target, x, e.shift_key()));
                return;
            }
            (_, _, "push") => DragMode::Push,
            (_, DragMode::Out, "stretch") if !text => DragMode::Stretch,
            (_, DragMode::In, "stretch") if !text => DragMode::StretchIn,
            (_, DragMode::Move, "slip") if !text => DragMode::Slip,
            (Target::Clip(_), DragMode::Out, "roll") => DragMode::Roll,
            (Target::Clip(i), DragMode::In, "roll") if *i > 0 => {
                target = Target::Clip(i - 1);
                DragMode::Roll
            }
            (Target::Clip(_), DragMode::Move, _) if e.alt_key() => DragMode::Slip,
            (Target::Clip(_), DragMode::Out, _) if e.ctrl_key() || e.meta_key() => DragMode::Roll,
            _ => mode,
        };
        link.send_message(Msg::Grab(target, mode, x, y));
        // On touch screens the first press selects, so swiping still scrolls.
        if e.pointer_type() == "touch" && mode == DragMode::Move && !chosen {
            link.send_message(Msg::PointerUp);
        }
    })
}

fn menu(ctx: &Context<App>, target: Target) -> Callback<MouseEvent> {
    let link = ctx.link().clone();
    Callback::from(move |e: MouseEvent| {
        e.prevent_default();
        e.stop_propagation();
        let (x, y) = (e.client_x() as f64, e.client_y() as f64);
        link.send_message(Msg::Grab(target.clone(), DragMode::Move, x, y));
        link.send_message(Msg::PointerUp);
        link.send_message(Msg::Menu(Some((x, y))));
    })
}

/// Keyboard activation; pointer presses are handled by `grab`.
fn press(ctx: &Context<App>, target: Target) -> Callback<MouseEvent> {
    let link = ctx.link().clone();
    Callback::from(move |e: MouseEvent| {
        if e.detail() == 0 {
            link.send_message(Msg::Grab(target.clone(), DragMode::Move, 0., 0.));
            link.send_message(Msg::PointerUp);
        }
    })
}

fn key_times(look: &serde_json::Value) -> Vec<u64> {
    let mut out: Vec<u64> = look["k"]
        .as_object()
        .into_iter()
        .flat_map(|map| map.values())
        .filter_map(|keys| keys.as_array())
        .flatten()
        .filter_map(|key| key["t"].as_u64())
        .collect();
    out.sort_unstable();
    out.dedup();
    out
}

/// Part of a whole-file waveform picture that belongs to one clip.
fn wave_style(url: &str, from: u64, to: u64, limit: u64) -> Option<String> {
    let picture = browser::waveform(url);
    if picture.is_empty() || to <= from || limit == 0 {
        return None;
    }
    let part = (to - from) as f64 / limit as f64;
    let shift = if part < 1. { from as f64 / limit as f64 / (1. - part) * 100. } else { 0. };
    Some(format!(
        "background-image:url('{picture}');background-size:{:.4}% 100%;background-position:{shift:.4}% 0",
        100. / part
    ))
}

impl App {
    /// Visible time range, or everything for ordinary projects.
    fn window(&self, count: usize) -> (u64, u64) {
        let Some(scroll) = self.scroll.cast::<HtmlElement>().filter(|_| count > BUSY) else {
            return (0, u64::MAX);
        };
        let ms = |x: f64| (x.max(0.) / self.zoom * 1000.) as u64;
        let (left, width) = (scroll.scroll_left() as f64, scroll.client_width() as f64);
        (ms(left - width), ms(left + width * 2.))
    }

    pub fn timeline(&self, ctx: &Context<Self>) -> Html {
        let link = ctx.link();
        let track = &self.track;
        let summary = self.summary();
        let total = self.duration();
        let empty = total == 0;
        let zoom = self.zoom;
        let px = |ms: u64| ms as f64 / 1000. * zoom;
        let has = |kind: &str| self.selection_kind().0 == kind;
        let nothing = self.selection_kind().0.is_empty();
        let muted = track.current().is_some_and(|c| c.muted);
        let count = track.clips.len() + self.text_cues.len() + summary.items.len();
        let window = self.window(count);
        let seen = |a: u64, b: u64| b >= window.0 && a <= window.1;
        let width = px(total.max(5000)) + 160.;
        let cmd = |name: &'static str| link.callback(move |_: MouseEvent| Msg::Cmd(name));

        let map = self.settings.keymap();
        let tip = |text: &str, id: &str| map.tip(text, id);

        let step = STEPS
            .iter()
            .copied()
            .find(|s| px(*s) >= 76. && total / s < 700)
            .unwrap_or(3_600_000);
        let marks = (total.max(5000) + (160. / zoom * 1000.) as u64) / step;

        let bars = |tid: &str| -> Html {
            summary
                .items
                .iter()
                .filter(|t| t.track_id == tid && seen(t.start, t.end))
                .map(|t| self.layer_bar(ctx, t))
                .collect()
        };
        let flag = |tid: &str| summary.flags.get(tid).cloned().unwrap_or_default();
        let toggle = |tid: &str, name: &'static str, glyph: Html, on: bool, title: String| {
            let id = tid.to_string();
            html! {<button class="trk-btn" title={title.clone()} aria-label={title} aria-pressed={on.to_string()}
                onclick={link.callback(move |_| Msg::ToggleTrackFlag(id.clone(), name))}>{glyph}</button>}
        };
        let v_count = summary.video_tracks.max(2);
        let a_count = summary.audio_tracks.max(2);
        let used = |tid: &str| summary.items.iter().any(|t| t.track_id == tid);
        let head = |tid: String, class: &'static str, picture: bool, sound: bool, remove: Option<&'static str>| {
            let f = flag(&tid);
            html! {<div class={classes!("mt-head", class)}>
                <b class="mt-label">{&tid}</b>
                if picture {{toggle(&tid,"hidden",icon(if f.hidden{"hidden"}else{"eye"}),f.hidden,format!("Toggle {tid} visibility"))}}
                if sound {
                    {toggle(&tid,"muted",icon(if f.muted{"mute"}else{"sound"}),f.muted,format!("Mute {tid}"))}
                    {toggle(&tid,"solo",html!{"S"},f.solo,format!("Solo {tid}"))}
                }
                if let Some(kind) = remove {
                    <button class="trk-btn" title={format!("Remove empty track {tid}")} aria-label={format!("Remove empty track {tid}")}
                        onclick={link.callback(move |_| Msg::RemoveTimelineTrack(kind))}>{"×"}</button>
                }
            </div>}
        };
        let lane_ref = self.timeline_track.clone();
        let razor = self.tool == "razor";
        let seek_empty = link.batch_callback(move |e: MouseEvent| -> Vec<Msg> {
            // The clip under a cut is a new element, so the click lands on the lane.
            if razor {
                return vec![];
            }
            let lane = e.target_dyn_into::<HtmlElement>();
            if !lane.is_some_and(|l| l.class_list().contains("mt-lane")) {
                return vec![];
            }
            let Some(track) = lane_ref.cast::<HtmlElement>() else {
                return vec![];
            };
            let left = track.get_bounding_client_rect().left();
            let ms = (e.client_x() as f64 - left) / zoom * 1000.;
            vec![
                Msg::Host("select\n{\"kind\":\"none\"}".into()),
                Msg::Host(format!("seek\n{}", ms.max(0.).round())),
            ]
        });
        // Text that overlaps in time gets its own row, so nothing hides underneath.
        let mut rows: Vec<u64> = vec![];
        let mut order: Vec<usize> = (0..self.text_cues.len()).collect();
        order.sort_by_key(|i| self.text_cues[*i].start_ms);
        let mut row_of = vec![0; order.len()];
        for i in order {
            let cue = &self.text_cues[i];
            let row = rows.iter().position(|end| *end <= cue.start_ms).unwrap_or(rows.len());
            if row == rows.len() && row < TEXT_ROWS {
                rows.push(0);
            }
            row_of[i] = row.min(TEXT_ROWS - 1);
            rows[row_of[i]] = rows[row_of[i]].max(cue.end_ms);
        }
        let text_height = format!("height:{}px", LANE as usize + 26 * (rows.len().max(1) - 1));
        let drop_at = self.drag.as_ref().filter(|d| d.moving).and_then(|d| d.drop).map(|i| track.offset(i));
        let range = self.range_ms();
        html! {
        <section class="timeline" aria-label="Timeline" data-tool={self.tool}>
            <div class="bar tools">
                <button title={tip("Split at playhead","split")} disabled={empty} onclick={cmd("split")}>{icon("cut")}<span>{"Split"}</span></button>
                {tool(tip("Delete selected","delete"),"delete",nothing,cmd("delete"))}
                {tool(tip("Duplicate","duplicate"),"copy",nothing,cmd("duplicate"))}
                {tool(if muted && has("clip") {"Unmute"} else {"Mute"},if muted && has("clip") {"mute"}else{"sound"},nothing||has("cue"),cmd("mute"))}
                <i class="divider"/>
                {tool(tip("Trim start to playhead","trim-start"),"trim-start",nothing,cmd("trim-start"))}
                {tool(tip("Trim end to playhead","trim-end"),"trim-end",nothing,cmd("trim-end"))}
                {tool("Move clip earlier","left",!has("clip")||track.selected==0,cmd("move-left"))}
                {tool("Move clip later","right",!has("clip")||track.selected+1>=track.clips.len(),cmd("move-right"))}
                <i class="divider"/>
                <button title={tip("Add marker at playhead","marker")} disabled={empty} onclick={link.callback(|_|Msg::ToggleMarker)}>{icon("marker")}<span>{"Marker"}</span></button>
                <button title={tip("Mark in","in")} disabled={empty} onclick={cmd("in")} aria-pressed={self.range.0.is_some().to_string()}>{"In"}</button>
                <button title={tip("Mark out","out")} disabled={empty} onclick={cmd("out")} aria-pressed={self.range.1.is_some().to_string()}>{"Out"}</button>
                if self.range != (None, None) {
                    <button title="Cut the marked range out of the video" disabled={range.is_none()||track.clips.is_empty()} onclick={cmd("extract")}>{"Remove range"}</button>
                    <button title={tip("Clear in and out marks","clear-range")} onclick={cmd("clear-range")}>{"Clear"}</button>
                }
                <i class="divider"/>
                <button title={tip("Snap to clips, markers and text","snap")} aria-pressed={self.snap.to_string()} onclick={link.callback(|_|Msg::ToggleSnap)}>{icon("magnet")}<span>{"Snap"}</span></button>
                <button title="Keep overlays, music and text attached to the footage while cutting" aria-pressed={self.ripple.to_string()} onclick={cmd("ripple")}>{icon("link")}<span>{"Follow cuts"}</span></button>
                <button id="graph-button" title={tip("Motion graph: shape keyframes as curves","graph")} disabled={empty} onclick={cmd("graph")}>{icon("graph")}<span>{"Graph"}</span></button>
                <div class="space"/>
                <button title="Add video overlay track" onclick={link.callback(|_|Msg::AddTimelineTrack("video"))}>{"+V"}</button>
                <button title="Add audio track" onclick={link.callback(|_|Msg::AddTimelineTrack("audio"))}>{"+A"}</button>
                <i class="divider"/>
                {tool(tip("Zoom out","zoom-out"),"minus",empty,cmd("zoom-out"))}
                <button title={tip("Fit the whole edit","fit")} aria-pressed={self.fitted.to_string()} onclick={cmd("fit")}>{"Fit"}</button>
                {tool(tip("Zoom in","zoom-in"),"add",empty,cmd("zoom-in"))}
            </div>
            <div class="mt-body">
            <nav class="tool-strip" aria-label="Timeline tools">{for TOOLS.iter().map(|(name,glyph,title)| {
                let (id, title) = (&name[5..], tip(title, name));
                html!{<button class="icon" title={title.clone()} aria-label={title} aria-pressed={(self.tool==id).to_string()} onclick={link.callback(move |_|Msg::Tool(id))}>{icon(glyph)}</button>}
            })}
                <button class="icon" title={tip("Type: add a title at the playhead","add-title")} aria-label="Type tool" onclick={cmd("add-title")}>{icon("text")}</button>
            </nav>
            <div class="mt-wrap">
            <div class="mt-headers">
                <div class="mt-ruler-spacer" title="Playhead">{time(track.position)}</div>
                {for (2..=v_count).rev().map(|n| {
                    let tid = format!("V{n}");
                    let gone = (n > 2 && n == v_count && !used(&tid)).then_some("video");
                    head(tid, "mt-head-overlay", true, true, gone)
                })}
                {head("V1".into(), "mt-head-v1", true, true, None)}
                <div class="mt-head mt-head-t" style={text_height.clone()}>
                    <button class="mt-label" title="Edit titles and subtitles" onclick={link.callback(|_| Msg::Panel(Some(Panel::Text)))}>{"T1"}</button>
                    {toggle("T1","hidden",icon(if flag("T1").hidden{"hidden"}else{"eye"}),flag("T1").hidden,"Toggle T1 captions visibility".into())}
                </div>
                {for (1..=a_count).map(|n| {
                    let tid = format!("A{n}");
                    let gone = (n > 2 && n == a_count && !used(&tid)).then_some("audio");
                    head(tid, "mt-head-audio", false, true, gone)
                })}
            </div>
            <div class="scroll" id="timeline-scroll" ref={self.scroll.clone()} onscroll={link.callback(|_:Event|Msg::Host("scrolled\n".into()))}>
            <div class="track" ref={self.timeline_track.clone()} style={format!("width:{width:.1}px;margin-left:{PAD}px")} onclick={seek_empty}>
                <div class="ruler">
                {for (0..=marks).filter(|n| seen(n*step,n*step)).map(|n|html!{
                    <span style={format!("left:{:.1}px",px(n*step))}>{if step<1000 {format!("{:.1}s",(n*step) as f64/1000.)} else {time(n*step).trim_end_matches(".00").to_string()}}</span>
                })}
                </div>
                if let Some((a,b)) = range {
                    <div class="mt-range" style={format!("left:{:.1}px;width:{:.1}px",px(a),px(b-a))}/>
                }
                {for self.markers.iter().map(|marker| {
                    let (seek_id, remove_id) = (marker.id.clone(), marker.id.clone());
                    html!{<button class="marker-pin" style={format!("left:{:.1}px",px(marker.at_ms))}
                        title={format!("{} · {}. Double-click to remove.", marker.label, time(marker.at_ms))}
                        aria-label={format!("Jump to marker {} at {}", marker.label, time(marker.at_ms))}
                        onclick={link.callback(move |_| Msg::SeekMarker(seek_id.clone()))}
                        ondblclick={link.callback(move |_| Msg::RemoveMarker(remove_id.clone()))}/>}
                })}
                <input class="scrub" type="range" aria-label="Playhead" min="0" max={total.max(5000).to_string()} step="1" style={format!("width:{:.1}px",px(total.max(5000))+14.)}
                    value={track.position.to_string()} disabled={empty}
                    oninput={link.callback(|e:InputEvent|Msg::Seek(e.target_unchecked_into::<HtmlInputElement>().value_as_number() as u64))}/>
                {for (2..=v_count).rev().map(|n| html!{<div class="mt-lane mt-video">{bars(&format!("V{n}"))}</div>})}
                <div class={classes!("mt-lane","lane","mt-v1",flag("V1").hidden.then_some("hidden"))}>
                if track.clips.is_empty() {<span class="lane-hint">{if empty {"Import media to start. Everything you add lands here."} else {"Main video track"}}</span>}
                {self.clip_bars(ctx, &seen)}
                if let Some(at) = drop_at {<i class="mt-drop" style={format!("left:{:.1}px",px(at))}/>}
                </div>
                <div class="mt-lane mt-text" style={text_height}>
                    {for self.text_cues.iter().zip(row_of).filter(|(c,_)| seen(c.start_ms,c.end_ms)).map(|(cue,row)| {
                        let chosen = self.selection == Selection::Cue(cue.id.clone());
                        let target = Target::Cue(cue.id.clone());
                        let hidden = browser::cue_hidden(&cue.id) || flag("T1").hidden;
                        html!{
                            <button key={cue.id.clone()} class={classes!("mt-bar", "mt-bar-text", label(&cue.look), hidden.then_some("hidden"))} aria-pressed={chosen.to_string()}
                                style={format!("left:{:.1}px;width:{:.1}px;top:{}px",px(cue.start_ms),px(cue.end_ms-cue.start_ms).max(3.),3+26*row)}
                                title={format!("{} · {}–{}", cue.text, time(cue.start_ms), time(cue.end_ms))}
                                onpointerdown={grab(ctx,self.tool,target.clone(),DragMode::Move,chosen)} onclick={press(ctx,target.clone())} oncontextmenu={menu(ctx,target.clone())}
                                ondblclick={link.callback(|_|Msg::Cmd("edit-text"))}>
                                <i class="trim-handle trim-in" onpointerdown={grab(ctx,self.tool,target.clone(),DragMode::In,true)}/>
                                <span>{&cue.text}</span>
                                <i class="trim-handle trim-out" onpointerdown={grab(ctx,self.tool,target,DragMode::Out,true)}/>
                            </button>
                        }
                    })}
                </div>
                {for (1..=a_count).map(|n| html!{<div class="mt-lane mt-sound">{bars(&format!("A{n}"))}</div>})}
                <div class="needle" style={format!("transform:translateX({:.1}px)",px(track.position))}/>
            </div>
            </div>
            </div>
            </div>
            <section class="graph" id="graph" aria-label="Motion graph" hidden=true/>
            <section class="graph flip" id="flip" aria-label="Drawing by hand" hidden=true/>
        </section>
        }
    }

    fn clip_bars(&self, ctx: &Context<Self>, seen: &dyn Fn(u64, u64) -> bool) -> Html {
        let zoom = self.zoom;
        let px = |ms: u64| ms as f64 / 1000. * zoom;
        let mut at = 0;
        self.track.clips.iter().enumerate().map(|(i, c)| {
            let start = at;
            at += c.duration();
            if !seen(start, at) {
                return html! {};
            }
            let s = &self.sources[c.source];
            let chosen = self.selection == Selection::Clip && i == self.track.selected;
            let target = Target::Clip(i);
            let dragging = self.drag.as_ref().is_some_and(|d| d.moving && d.target == target && d.mode == DragMode::Move);
            let wave = (s.kind == "video").then(|| wave_style(&s.url, c.start, c.end, s.limit())).flatten();
            let trans = c.look["s"]["trans"].as_str().is_some_and(|t| !t.is_empty());
            let fx = c.look["v"].is_object() || c.look["k"].is_object() || c.look["c"].is_object();
            let trans_width = px(c.look["v"]["transMs"].as_f64().unwrap_or(600.) as u64);
            let keys = if chosen { key_times(&c.look) } else { vec![] };
            html! {<button key={c.id.clone()} class={classes!("clip",label(&c.look),dragging.then_some("dragging"),c.muted.then_some("muted"))} aria-pressed={chosen.to_string()}
                title={format!("{} · {}",s.name,time(c.duration()))}
                style={format!("left:{:.1}px;width:{:.1}px;--thumb:url('{}')",px(start),px(c.duration()).max(3.),s.thumb)}
                onpointerdown={grab(ctx,self.tool,target.clone(),DragMode::Move,chosen)} onclick={press(ctx,target.clone())} oncontextmenu={menu(ctx,target.clone())}>
                if let Some(style) = wave {<i class="wave" {style}/>}
                if trans {<i class="trans-badge" title="Transition" style={format!("width:{trans_width:.1}px")}>{icon("transition")}</i>}
                <span class="trim-handle trim-in" role="slider" aria-label={format!("Trim start of {}",s.name)} onpointerdown={grab(ctx,self.tool,target.clone(),DragMode::In,true)}/>
                <span class="clip-name">
                    if c.muted {{icon("mute")}}
                    if fx {<em>{"FX"}</em>}
                    if c.speed != 1. {<em>{format!("{}×",(c.speed*100.).round()/100.)}</em>}
                    {&s.name}
                </span>
                {for keys.into_iter().filter(|t| *t >= c.start && *t <= c.end).map(|t| html!{
                    <i class="key-dot" style={format!("left:{:.1}px",px(c.time_of(t).max(0.) as u64))}/>
                })}
                <span class="trim-handle trim-out" role="slider" aria-label={format!("Trim end of {}",s.name)} onpointerdown={grab(ctx,self.tool,target,DragMode::Out,true)}/>
            </button>}
        }).collect()
    }

    fn layer_bar(&self, ctx: &Context<Self>, t: &LayerItem) -> Html {
        let zoom = self.zoom;
        let px = |ms: u64| ms as f64 / 1000. * zoom;
        let chosen = self.selection == Selection::Layer(t.id.clone());
        let target = Target::Layer(t.id.clone());
        let wave = (t.kind == "audio").then(|| wave_style(&t.asset, t.from, t.to, t.limit)).flatten();
        let total = self.duration();
        html! {<button key={t.id.clone()} aria-pressed={chosen.to_string()}
            class={classes!("mt-bar",(!t.label.is_empty()).then(||format!("label-{}",t.label)),(!t.shape.is_empty()).then_some("mt-bar-shape"),t.muted.then_some("muted"),t.solo.then_some("solo"),t.hidden.then_some("hidden"),t.locked.then_some("locked"),(t.end>total).then_some("clipped"))}
            style={format!("left:{:.1}px;width:{:.1}px",px(t.start),px(t.end.saturating_sub(t.start)).max(3.))}
            title={format!("{} · {}–{}", t.name, time(t.start), time(t.end))}
            onpointerdown={grab(ctx,self.tool,target.clone(),DragMode::Move,chosen)} onclick={press(ctx,target.clone())} oncontextmenu={menu(ctx,target.clone())}>
            if let Some(style) = wave {<i class="wave" {style}/>}
            <i class="trim-handle trim-in" onpointerdown={grab(ctx,self.tool,target.clone(),DragMode::In,true)}/>
            <span>{&t.name}</span>
            if chosen {{for t.keys.iter().map(|k| html!{<i class="key-dot" style={format!("left:{:.1}px",px(*k))}/>})}}
            <i class="trim-handle trim-out" onpointerdown={grab(ctx,self.tool,target,DragMode::Out,true)}/>
        </button>}
    }

    /// Right-click commands for the selected item.
    pub fn context_menu(&self, ctx: &Context<Self>, at: (f64, f64)) -> Html {
        let link = ctx.link();
        let kind = self.selection_kind().0;
        let map = self.settings.keymap();
        let item = |name: &'static str, label: &'static str| {
            let keys = map.shown(name).into_iter().next().unwrap_or_default();
            html! {<button role="menuitem" onclick={link.callback(move |_|Msg::Cmd(name))}><span>{label}</span><kbd>{keys}</kbd></button>}
        };
        let footage = kind == "clip"
            && self.track.current().is_some_and(|c| self.sources[c.source].kind == "video");
        html! {
            <div class="menu-back" onpointerdown={link.callback(|_:PointerEvent|Msg::Menu(None))} oncontextmenu={link.callback(|e:MouseEvent|{e.prevent_default();Msg::Menu(None)})}>
            <div class="menu" role="menu" style={format!("--x:{}px;--y:{}px",at.0,at.1)} onpointerdown={Callback::from(|e:PointerEvent|e.stop_propagation())}>
                {item("split","Split at playhead")}
                {item("trim-start","Trim start to playhead")}
                {item("trim-end","Trim end to playhead")}
                <hr/>
                {item("copy","Copy")}
                {item("cut","Cut")}
                {item("paste","Paste at playhead")}
                {item("duplicate","Duplicate")}
                <hr/>
                {item("copy-look","Copy effects")}
                {item("paste-look","Paste effects")}
                if kind == "clip" {
                    {item("paste-look-all","Paste effects on every clip")}
                    <hr/>
                    {item("mute","Mute or unmute")}
                    if footage {
                        {item("detach","Detach sound")}
                        {item("freeze","Freeze this frame")}
                        {item("reverse","Reverse clip")}
                        {item("silence","Remove silent parts")}
                        {item("scenes","Split at scene changes")}
                    }
                    {item("lift-to-overlay","Move to overlay track")}
                }
                if kind == "layer" {
                    <hr/>
                    {item("mute","Mute or unmute")}
                    {item("hide","Hide or show")}
                    {item("lock","Lock or unlock")}
                    <hr/>
                    {item("nest","Put into a nest…")}
                }
                if !kind.is_empty() {
                    <hr/>
                    <div class="labels" role="group" aria-label="Label color">{for LABELS.iter().map(|(name,color,title)| html!{
                        <button role="menuitem" class={classes!("swatch",(!color.is_empty()).then(||name.to_string()))} title={*title} aria-label={*title} onclick={link.callback(move |_|Msg::Cmd(name))}/>
                    })}</div>
                }
                <hr/>
                {item("delete","Delete")}
                {item("lift","Delete, keep other tracks in place")}
            </div></div>
        }
    }
}
