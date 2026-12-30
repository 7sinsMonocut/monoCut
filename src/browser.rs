//! Boundary to the browser media adapter in web/media.ts.
use serde::Deserialize;
use wasm_bindgen::prelude::*;
use web_sys::File;

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_namespace = media, catch, js_name = importManga)]
    pub async fn import_manga(files: Vec<File>) -> Result<JsValue, JsValue>;
    #[wasm_bindgen(js_namespace = media, catch, js_name = searchMangaProvider)]
    pub async fn search_manga_provider(query: &str) -> Result<JsValue, JsValue>;
    #[wasm_bindgen(js_namespace = media, catch, js_name = downloadChapter)]
    pub async fn download_chapter(provider: &str, url: &str) -> Result<JsValue, JsValue>;
    #[wasm_bindgen(js_namespace = media, js_name = cancelChapter)]
    pub fn cancel_chapter();
    #[wasm_bindgen(js_namespace = media, catch, js_name = detectPanels)]
    pub async fn detect_panels(
        page_id: &str,
        url: &str,
        minimum_gutter_px: u32,
        brightness: f32,
    ) -> Result<JsValue, JsValue>;
    #[wasm_bindgen(js_namespace = media, js_name = releaseMangaPage)]
    pub fn release_manga_page(asset_id: &str);
    /// Import one file. Sound goes straight to an audio track.
    #[wasm_bindgen(js_namespace = media, catch, js_name = importFile)]
    pub async fn import_file(file: File, place: bool, at: f64) -> Result<JsValue, JsValue>;
    #[wasm_bindgen(js_namespace = media, js_name = setSequence)]
    pub fn set_sequence(plan: &str);
    #[wasm_bindgen(js_namespace = media)]
    pub fn play(at: f64, rate: f64, repeat: bool);
    #[wasm_bindgen(js_namespace = media)]
    pub fn pause();
    #[wasm_bindgen(js_namespace = media)]
    pub fn seek(at: f64);
    #[wasm_bindgen(js_namespace = media)]
    pub fn redraw();
    /// Refresh the inspector, library shelf and on-screen handles.
    #[wasm_bindgen(js_namespace = media)]
    pub fn panels(kind: &str, id: &str, shelf: &str);
    /// Undo support for the media-side layer settings.
    #[wasm_bindgen(js_namespace = media)]
    pub fn snapshot() -> String;
    #[wasm_bindgen(js_namespace = media)]
    pub fn rollback(json: &str);
    #[wasm_bindgen(js_namespace = media, js_name = layerOp)]
    pub fn layer_op(op: &str, id: &str, json: &str) -> String;
    /// Long-running media work. Results come back as events.
    #[wasm_bindgen(js_namespace = media)]
    pub fn action(name: &str, json: &str);
    #[wasm_bindgen(js_namespace = media)]
    pub fn waveform(url: &str) -> String;
    #[wasm_bindgen(js_namespace = media)]
    pub fn autosave(payload: &str);
    #[wasm_bindgen(js_namespace = media, catch, js_name = localProjects)]
    pub async fn local_projects() -> Result<JsValue, JsValue>;
    #[wasm_bindgen(js_namespace = media, catch, js_name = openLocal)]
    pub async fn open_local(id: String) -> Result<JsValue, JsValue>;
    #[wasm_bindgen(js_namespace = media, js_name = removeLocal)]
    pub fn remove_local(id: &str);
    #[wasm_bindgen(js_namespace = media, js_name = exportNote)]
    pub fn export_note() -> String;
    #[wasm_bindgen(js_namespace = media, js_name = monitorTime)]
    pub fn monitor_time() -> f64;
    #[wasm_bindgen(js_namespace = media, catch)]
    #[wasm_bindgen(js_name = saveProject)]
    pub async fn save_project(plan: String) -> Result<JsValue, JsValue>;
    #[wasm_bindgen(js_namespace = media, catch)]
    #[wasm_bindgen(js_name = openProject)]
    pub async fn open_project(file: File) -> Result<JsValue, JsValue>;
    #[wasm_bindgen(js_namespace = media, js_name = subtitleExport)]
    pub fn subtitle_export(text: String, format: &str) -> String;
    #[wasm_bindgen(js_namespace = media, catch)]
    pub async fn render(plan: String) -> Result<JsValue, JsValue>;
    #[wasm_bindgen(js_namespace = media)]
    pub fn cancel();
    #[wasm_bindgen(js_namespace = media)]
    pub fn clear();
    #[wasm_bindgen(js_namespace = media, js_name = finishOpen)]
    pub fn finish_open(accept: bool);
    #[wasm_bindgen(js_namespace = media, js_name = hasLayers)]
    pub fn has_layers() -> bool;
    #[wasm_bindgen(js_namespace = media, js_name = layerDuration)]
    pub fn layer_duration() -> f64;
    #[wasm_bindgen(js_namespace = media, js_name = layerSummary)]
    pub fn layer_summary() -> String;
    #[wasm_bindgen(js_namespace = media, js_name = addTrack)]
    pub fn add_track(kind: &str);
    #[wasm_bindgen(js_namespace = media, js_name = removeTrack)]
    pub fn remove_track(kind: &str);
    #[wasm_bindgen(js_namespace = media, js_name = toggleTrackFlag)]
    pub fn toggle_track_flag(track_id: &str, flag: &str);
    #[wasm_bindgen(js_namespace = media, js_name = captionsHidden)]
    pub fn captions_hidden() -> bool;
    #[wasm_bindgen(js_namespace = media, js_name = cueLocked)]
    pub fn cue_locked(id: &str) -> bool;
    #[wasm_bindgen(js_namespace = media, js_name = cueHidden)]
    pub fn cue_hidden(id: &str) -> bool;
    #[wasm_bindgen(js_namespace = media, js_name = detachPanel)]
    pub fn detach_panel(id: &str);
    #[wasm_bindgen(js_namespace = media, catch)]
    pub async fn agent(task: &str, json: &str) -> Result<JsValue, JsValue>;
    #[wasm_bindgen(js_namespace = media, catch)]
    pub async fn studio(data: String) -> Result<JsValue, JsValue>;
    #[wasm_bindgen(js_namespace = media, js_name = releaseSource)]
    pub fn release_source(url: &str, thumb: &str);
    #[wasm_bindgen(js_namespace = media)]
    pub fn economical() -> bool;
    /// Commands, and tabs as `tab:Name`, that cannot work on this device.
    #[wasm_bindgen(js_namespace = media)]
    pub fn hides(id: &str) -> bool;
    /// The longest side of an export that is worth offering here.
    #[wasm_bindgen(js_namespace = media, js_name = maxEdge)]
    pub fn max_edge() -> u32;
    /// Kinds of video that only the desktop program can make: hevc, prores, dnxhr.
    #[wasm_bindgen(js_namespace = media, js_name = canMake)]
    pub fn can_make(kind: &str) -> bool;
    /// The desktop program runs on a computer without ffmpeg.
    #[wasm_bindgen(js_namespace = media, js_name = lacksEngine)]
    pub fn lacks_engine() -> bool;
    /// Show the file that was saved last in the file manager.
    #[wasm_bindgen(js_namespace = media, js_name = showSaved)]
    pub fn show_saved();
    #[wasm_bindgen(js_namespace = media)]
    pub fn apple() -> bool;
    #[wasm_bindgen(js_namespace = media)]
    pub fn shareable() -> bool;
    #[wasm_bindgen(js_namespace = media)]
    pub fn share(name: &str);
    #[wasm_bindgen(js_namespace = media)]
    pub fn forget();
}

#[derive(Deserialize)]
pub struct Source {
    pub id: String,
    pub name: String,
    pub url: String,
    pub thumb: String,
    pub width: u32,
    pub height: u32,
    pub duration: u64,
    #[serde(default = "default_source_kind")]
    pub kind: String,
}

impl Source {
    /// Longest usable range. Still pictures can be held as long as anyone needs.
    pub fn limit(&self) -> u64 {
        if self.kind == "image" {
            crate::project::STILL_MS
        } else {
            self.duration
        }
    }
}

fn default_source_kind() -> String { "video".into() }
