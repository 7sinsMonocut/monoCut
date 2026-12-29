//! Editing logic is platform independent. Only the UI and browser bridge need WASM.
pub mod agent;
pub mod follow;
pub mod history;
pub mod keys;
pub mod looks;
pub mod manga;
pub mod plugins;
pub mod project;
pub mod settings;
pub mod subtitle;
pub mod timeline;

#[cfg(target_arch = "wasm32")]
mod app;
#[cfg(target_arch = "wasm32")]
mod browser;
#[cfg(target_arch = "wasm32")]
mod commands;
#[cfg(target_arch = "wasm32")]
mod icons;
#[cfg(target_arch = "wasm32")]
mod timeline_view;
#[cfg(target_arch = "wasm32")]
mod view;
pub mod warp;

#[cfg(target_arch = "wasm32")]
#[wasm_bindgen::prelude::wasm_bindgen(start)]
pub fn start() {
    yew::Renderer::<app::App>::new().render();
}
