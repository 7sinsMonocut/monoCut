//! monoCut in a window of its own. The editor is inside the program, nothing is loaded from the internet.
//!
//! monocut [file]          open a project or media files
//! monocut --tools         use the running Local Tools of this computer
//! monocut --check FILE    try the whole way from a picture to a finished video and write what happened
//! monocut --check-tools FILE   set up the AI tools without a window and write what happened
#![cfg_attr(windows, windows_subsystem = "windows")]

mod engine;
mod files;
mod page;
mod reader;
mod save;
mod tools;

use engine::Engine;
use files::Shared;
use reader::Reader;
use tools::Tools;
use std::{path::PathBuf, sync::Arc};
use tao::{
    dpi::{LogicalSize, PhysicalPosition, PhysicalSize},
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoop, EventLoopBuilder, EventLoopProxy},
    window::{Fullscreen, Window, WindowBuilder},
};
use wry::{NewWindowResponse, RequestAsyncResponder, PermissionKind, PermissionResponse, WebContext, WebViewBuilder};

/// What the page and the engine tell the window.
enum Told {
    Page(String),
    Ask(page::Ask, RequestAsyncResponder),
    Saved { path: Option<PathBuf>, ok: bool },
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let check = args.iter().position(|a| a == "--check").map(|i| PathBuf::from(args.get(i + 1).map_or("check.json", |s| s)));
    if let Some(at) = args.iter().position(|a| a == "--check-tools") {
        std::process::exit(!tools::check(&PathBuf::from(args.get(at + 1).map_or("check-tools.json", |s| s))) as i32);
    }
    let tools = args.iter().any(|a| a == "--tools");
    let asked = if check.is_some() { vec![] } else { args.iter().filter(|a| !a.starts_with("--")).map(PathBuf::from).filter(|p| p.is_file()).collect() };
    if let Err(problem) = start(check, tools, asked) {
        rfd::MessageDialog::new().set_level(rfd::MessageLevel::Error).set_title("monoCut cannot start").set_description(format!("{problem}\n\n{}", page::NEEDS)).show();
        std::process::exit(1);
    }
}

fn start(check: Option<PathBuf>, tools: bool, asked: Vec<PathBuf>) -> Result<(), Box<dyn std::error::Error>> {
    let mut builder = EventLoopBuilder::<Told>::with_user_event();
    #[cfg(target_os = "linux")]
    {
        use tao::platform::unix::EventLoopBuilderExtUnix;
        // The same name as its .desktop file, so that the dock shows the right icon. Every start is a window of its own.
        builder.with_app_id("io.github._7sinsMonocut.monoCut").with_any_thread(false);
    }
    let events: EventLoop<Told> = builder.build();
    let home = files::data_folder(check.is_some());
    let place = home.join("window");
    let window = window(&events, &std::fs::read_to_string(&place).unwrap_or_default())?;
    let tell = events.create_proxy();
    let shared: Shared = Shared::default();
    shared.lock().unwrap().open = asked;
    let address = if tools { files::tools_address().ok_or("monoCut Local Tools are not running.")? } else { page::HOME.to_string() };
    let engine = Arc::new((Engine::default(), Reader::new(check.is_some()), Tools::default()));
    let mut context = WebContext::new(Some(home.join("web")));
    let view = view(&mut context, &window, tell.clone(), shared.clone(), &address, check.is_some(), engine.clone())?;
    #[cfg(target_os = "macos")]
    let _menu = menu();

    // A check always ends, and says how far it came.
    if check.is_some() {
        let late = events.create_proxy();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_secs(150));
            let _ = late.send_event(Told::Page("late:".into()));
        });
    }
    let mut stage = String::from("nothing was heard from the page");
    let mut leaving = false;
    let mut until = None;
    events.run(move |event, _, flow| {
        *flow = until.map_or(ControlFlow::Wait, ControlFlow::WaitUntil);
        match event {
            Event::WindowEvent { event: WindowEvent::CloseRequested, .. } => {
                files::keep_place(&window, &place);
                if leaving || view.evaluate_script(page::LEAVE).is_err() {
                    *flow = ControlFlow::Exit;
                }
                // A page that does not answer must not keep the window open.
                leaving = true;
                until = Some(std::time::Instant::now() + std::time::Duration::from_secs(3));
                if *flow != ControlFlow::Exit {
                    *flow = ControlFlow::WaitUntil(until.unwrap());
                }
            }
            Event::NewEvents(tao::event::StartCause::ResumeTimeReached { .. }) if leaving => *flow = ControlFlow::Exit,
            // Half-made files go away with the window.
            Event::LoopDestroyed => {
                engine.0.close();
                engine.1.close();
                engine.2.close();
                shared.lock().unwrap().desk.clear();
            }
            Event::Opened { urls } => {
                let paths = urls.iter().filter_map(|u| u.to_file_path().ok()).filter(|p| p.is_file());
                shared.lock().unwrap().open.extend(paths);
                let _ = view.evaluate_script("dispatchEvent(new Event('monocut-open'))");
            }
            Event::UserEvent(Told::Saved { path, ok }) => {
                let path = path.filter(|p| p.is_file()).or_else(|| shared.lock().unwrap().saved.last().cloned());
                let (name, size) = path.as_deref().map_or_else(Default::default, |p| (files::name(p), p.metadata().map_or(0, |m| m.len())));
                let _ = view.evaluate_script(&format!("dispatchEvent(new CustomEvent('monocut-saved',{{detail:{{name:{},size:{size},ok:{ok}}}}}))", page::quote(&name)));
            }
            Event::UserEvent(Told::Ask(ask, responder)) => responder.respond(match ask {
                page::Ask::Where(wish) => {
                    let place = if check.is_some() { files::free_name(wish.name.as_ref(), "", true) } else { save::ask_where(&wish) };
                    place.map_or_else(page::nothing, |path| shared.lock().unwrap().desk.start(path).map_or_else(|e| page::trouble(&e), page::json))
                }
                page::Ask::Project => save::ask_project().map_or_else(page::nothing, |path| {
                    shared.lock().unwrap().open.push(path);
                    page::json("true".into())
                }),
            }),
            Event::UserEvent(Told::Page(text)) => match text.split_once(':').unwrap_or((&text, "")) {
                ("leave", "") => *flow = ControlFlow::Exit,
                ("leave", _) => {
                    let stop = rfd::MessageDialog::new().set_title("monoCut").set_description("monoCut is still working on something. Close it anyway?").set_buttons(rfd::MessageButtons::YesNo).show();
                    leaving = stop == rfd::MessageDialogResult::Yes;
                    until = None;
                    *flow = if leaving { ControlFlow::Exit } else { ControlFlow::Wait };
                }
                ("fullscreen", on) if cfg!(windows) => window.set_fullscreen((on == "1").then_some(Fullscreen::Borderless(None))),
                ("show", _) => shared.lock().unwrap().saved.last().map_or((), |path| files::show(path)),
                ("stage", now) => {
                    eprintln!("check: {now}");
                    stage = now.to_string();
                }
                ("late", _) => {
                    if let Some(file) = &check {
                        let _ = std::fs::write(file, format!("{{\"file\":\"\",\"result\":{{\"error\":\"It took too long.\",\"stage\":{}}}}}\n", page::quote(&stage)));
                    }
                    *flow = ControlFlow::Exit;
                }
                ("check", result) => {
                    if let Some(file) = &check {
                        let saved = shared.lock().unwrap().saved.last().map_or(String::new(), |path| path.to_string_lossy().into_owned());
                        let _ = std::fs::write(file, format!("{{\"file\":{},\"result\":{result}}}\n", page::quote(&saved)));
                        *flow = ControlFlow::Exit;
                    }
                }
                _ => {}
            },
            _ => {}
        }
    })
}

fn window(events: &EventLoop<Told>, place: &str) -> Result<Window, tao::error::OsError> {
    let n: Vec<i32> = place.split_whitespace().filter_map(|n| n.parse().ok()).collect();
    let new = WindowBuilder::new().with_title("monoCut").with_background_color((12, 12, 12, 255)).with_min_inner_size(LogicalSize::new(480, 420));
    #[cfg(windows)]
    let new = {
        use tao::{platform::windows::IconExtWindows, window::Icon};
        new.with_window_icon(Icon::from_resource(1, None).ok()).with_theme(Some(tao::window::Theme::Dark))
    };
    // Only a place that is still on a screen.
    let seen = |x: i32, y: i32| {
        events.available_monitors().any(|m| {
            let (p, s) = (m.position(), m.size());
            x + 80 >= p.x && y >= p.y && x + 80 < p.x + s.width as i32 && y + 40 < p.y + s.height as i32
        })
    };
    match n[..] {
        [x, y, w, h, full] if w >= 480 && h >= 420 => {
            let new = new.with_inner_size(PhysicalSize::new(w, h)).with_maximized(full == 1);
            if seen(x, y) { new.with_position(PhysicalPosition::new(x, y)) } else { new }.build(events)
        }
        _ => new.with_inner_size(LogicalSize::new(1280, 800)).with_maximized(true).build(events),
    }
}

fn view(context: &mut WebContext, window: &Window, tell: EventLoopProxy<Told>, shared: Shared, address: &str, check: bool, engine: Arc<(Engine, Reader, Tools)>) -> wry::Result<wry::WebView> {
    let (page_tell, ask_tell, saved_tell) = (tell.clone(), tell.clone(), tell);
    let (served, downloads) = (shared.clone(), shared);
    let own = |url: &str| url.starts_with(page::HOME) || files::loopback(url) || url.starts_with("blob:") || url.starts_with("about:");
    let builder = WebViewBuilder::new_with_web_context(context)
        .with_background_color((12, 12, 12, 255))
        .with_devtools(true)
        .with_autoplay(true)
        .with_clipboard(true)
        .with_initialization_script_for_main_only(page::script(check), true)
        .with_asynchronous_custom_protocol("monocut".into(), move |_, request, responder| {
            let path = request.uri().path();
            if path == "/video" || path.starts_with("/video/") {
                let path = path.to_string();
                return engine.0.answer(&path, request.into_body(), &served, responder);
            }
            if path == "/read" || path.starts_with("/read/") {
                let (path, query) = (path.to_string(), request.uri().query().unwrap_or("").to_string());
                return engine.1.answer(&path, &query, request.into_body(), &served, check, responder);
            }
            if path == "/tools" || path.starts_with("/tools/") || path.starts_with("/local/") {
                let (path, query) = (path.to_string(), request.uri().query().unwrap_or("").to_string());
                return engine.2.answer(&path, &query, request.into_body(), responder);
            }
            match page::answer(&request, &served) {
            page::Reply::Now(answer) => responder.respond(answer),
            page::Reply::Later(ask) => {
                let _ = ask_tell.send_event(Told::Ask(ask, responder));
            }
            }
        })
        .with_ipc_handler(move |message| {
            // Only the editor itself may talk to the window.
            if own(&message.uri().to_string()) {
                let _ = page_tell.send_event(Told::Page(message.into_body()));
            }
        })
        // Microphone, camera and screen are asked for by buttons of the editor, and the system asks as well.
        .with_permission_handler(|kind| match kind {
            PermissionKind::Geolocation | PermissionKind::Notifications => PermissionResponse::Deny,
            _ => PermissionResponse::Allow,
        })
        .with_navigation_handler(move |url| {
            let stay = own(&url);
            if !stay {
                files::browse(&url);
            }
            stay
        })
        .with_new_window_req_handler(move |url, _| {
            if own(&url) || url.is_empty() {
                return NewWindowResponse::Allow;
            }
            files::browse(&url);
            NewWindowResponse::Deny
        })
        .with_download_started_handler(move |url, path| {
            let Some(target) = files::free_name(path, &url, check) else { return false };
            path.clone_from(&target);
            downloads.lock().unwrap().saved.push(target);
            true
        })
        .with_download_completed_handler(move |_, path, ok| {
            let _ = saved_tell.send_event(Told::Saved { path, ok });
        })
        .with_url(address);
    #[cfg(windows)]
    let builder = {
        use wry::WebViewBuilderExtWindows;
        builder.with_https_scheme(true).with_theme(wry::Theme::Dark)
    };
    #[cfg(target_os = "linux")]
    {
        use tao::platform::unix::WindowExtUnix;
        use wry::WebViewBuilderExtUnix;
        builder.build_gtk(window.default_vbox().expect("a window with a box"))
    }
    #[cfg(not(target_os = "linux"))]
    builder.build(window)
}

/// Copy, paste and quit only work with a menu on a Mac.
#[cfg(target_os = "macos")]
fn menu() -> muda::Menu {
    use muda::{Menu, PredefinedMenuItem as Item, Submenu};
    let bar = Menu::new();
    let app = Submenu::with_items("monoCut", true, &[&Item::about(None, None), &Item::separator(), &Item::hide(None), &Item::hide_others(None), &Item::separator(), &Item::quit(None)]);
    let edit = Submenu::with_items("Edit", true, &[&Item::cut(None), &Item::copy(None), &Item::paste(None), &Item::select_all(None)]);
    for part in [app, edit].into_iter().flatten() {
        let _ = bar.append(&part);
    }
    bar.init_for_nsapp();
    bar
}
