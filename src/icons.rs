use yew::prelude::*;

pub fn icon(name: &str) -> Html {
    let path=match name {
        "upload"=>"M12 16V3m-5 5 5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4",
        "download"=>"M12 3v13m-5-5 5 5 5-5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3",
        "undo"=>"M4 10h11a5 5 0 0 1 0 10h-4M9 5l-5 5 5 5",
        "redo"=>"M20 10H9a5 5 0 0 0 0 10h4m2-15 5 5-5 5",
        "settings"=>"M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0m6 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0",
        "media"=>"M3 5h18v14H3zM7 5v14M17 5v14M3 10h4m10 0h4M3 14h4m10 0h4",
        "add"=>"M12 5v14M5 12h14",
        "minus"=>"M5 12h14",
        "close"=>"M6 6l12 12M18 6 6 18",
        "play"=>"M6 4l13 8-13 8z",
        "pause"=>"M6 4h4v16H6zM14 4h4v16h-4z",
        "first"=>"M5 5v14M19 5 8 12l11 7z",
        "last"=>"M19 5v14M5 5l11 7-11 7z",
        "cut"=>"M9 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0m0 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0M8 8l12 12M8 16 20 4",
        "copy"=>"M9 9h12v12H9zM15 6V3H3v12h3",
        "delete"=>"M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7",
        "check"=>"m5 12 4 4L19 6",
        "left"=>"M15 6l-6 6 6 6",
        "right"=>"M9 6l6 6-6 6",
        "sound"=>"M3 9h4l5-4v14l-5-4H3zM16 9q3 3 0 6m3-9q6 6 0 12",
        "mute"=>"M3 9h4l5-4v14l-5-4H3zM16 10l5 5m0-5-5 5",
        "pencil"=>"M4 16 16 4l4 4L8 20H4zM14 6l4 4",
        "reset"=>"M4 10a8 8 0 1 1 1 7M4 4v6h6",
        "loop"=>"M4 11V9a3 3 0 0 1 3-3h13l-3-3m3 3-3 3M20 13v2a3 3 0 0 1-3 3H4l3 3m-3-3 3-3",
        "timeline"=>"M3 4h18M3 9h10v5H3zM16 9h5v5h-5zM3 19h18",
        _=>"M3 4h18v14H3zM8 21h8",
    };
    html! {<svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill={if matches!(name,"play"|"pause"){"currentColor"}else{"none"}} aria-hidden="true"><path d={path}/></svg>}
}
