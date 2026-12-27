//! Boundary to the browser media adapter in web/media.ts.
use serde::Deserialize;
use wasm_bindgen::prelude::*;
use web_sys::{File, HtmlVideoElement};

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_namespace = media, catch)]
    pub async fn probe(file: Option<File>) -> Result<JsValue, JsValue>;
    #[wasm_bindgen(js_namespace = media)]
    pub fn preview(
        player: &HtmlVideoElement,
        url: &str,
        at: f64,
        end: f64,
        muted: bool,
        play: bool,
        eco: bool,
    );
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
    #[wasm_bindgen(js_namespace = media, js_name = releaseSource)]
    pub fn release_source(url: &str, thumb: &str);
    #[wasm_bindgen(js_namespace = media)]
    pub fn economical() -> bool;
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
    pub sample: bool,
    pub url: String,
    pub thumb: String,
    pub width: u32,
    pub height: u32,
    pub duration: u64,
}
