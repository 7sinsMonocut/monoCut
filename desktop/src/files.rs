//! Files and folders of the person: where things are saved, and what is shown in the file manager.
use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
    sync::{Arc, Mutex},
};
use tao::window::Window;

#[derive(Default)]
pub struct Files {
    /// Files the person asked to open. The page can read these and no others.
    pub open: Vec<PathBuf>,
    pub saved: Vec<PathBuf>,
    pub desk: crate::save::Desk,
}
pub type Shared = Arc<Mutex<Files>>;

pub fn home() -> PathBuf {
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map_or_else(std::env::temp_dir, PathBuf::from)
}
pub fn name(path: &Path) -> String {
    path.file_name().map_or(String::new(), |n| n.to_string_lossy().into_owned())
}

/// Autosaved projects and settings. A check gets a folder of its own.
pub fn data_folder(check: bool) -> PathBuf {
    if check {
        return std::env::temp_dir().join(format!("monocut-check-{}", std::process::id()));
    }
    let base = if cfg!(windows) {
        std::env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or_else(|| home().join("AppData/Local"))
    } else if cfg!(target_os = "macos") {
        home().join("Library/Application Support")
    } else {
        std::env::var_os("XDG_DATA_HOME").map(PathBuf::from).unwrap_or_else(|| home().join(".local/share"))
    };
    let folder = base.join("monoCut");
    let _ = fs::create_dir_all(&folder);
    folder
}

fn downloads() -> PathBuf {
    #[cfg(target_os = "linux")]
    if let Ok(out) = Command::new("xdg-user-dir").arg("DOWNLOAD").output() {
        let path = PathBuf::from(String::from_utf8_lossy(&out.stdout).trim());
        if path.is_dir() {
            return path;
        }
    }
    home().join("Downloads")
}

/// A name in the Downloads folder that is not taken: "film.mp4", then "film (2).mp4".
pub fn free_name(suggested: &Path, url: &str, check: bool) -> Option<PathBuf> {
    let folder = if check { data_folder(true) } else { downloads() };
    fs::create_dir_all(&folder).ok()?;
    let from_url = || url.rsplit('/').next().unwrap_or("").chars().filter(|c| c.is_alphanumeric() || ".-_ ".contains(*c)).collect::<String>();
    let whole = Some(name(suggested)).filter(|n| !n.is_empty()).unwrap_or_else(from_url);
    let (stem, end) = whole.rsplit_once('.').map_or((whole.as_str(), String::new()), |(a, b)| (a, format!(".{b}")));
    // Some engines already number the name for a folder of their own.
    (1..10_000).map(|n| folder.join(if n == 1 { format!("{stem}{end}") } else { format!("{stem} ({n}){end}") })).find(|p| !p.exists())
}

/// The folder where files of this kind were last.
pub fn last_folder(kind: &str) -> Option<PathBuf> {
    let list = fs::read_to_string(data_folder(false).join("folders")).ok()?;
    list.lines().filter_map(|l| l.split_once('\t')).find(|(k, _)| *k == kind).map(|(_, f)| PathBuf::from(f)).filter(|f| f.is_dir())
}
pub fn keep_folder(kind: &str, file: &Path) {
    let Some(folder) = file.parent() else { return };
    let note = data_folder(false).join("folders");
    let old = fs::read_to_string(&note).unwrap_or_default();
    let others = old.lines().filter(|l| l.split_once('\t').is_some_and(|(k, _)| k != kind)).map(|l| format!("{l}\n"));
    let _ = fs::write(note, others.chain([format!("{kind}\t{}\n", folder.display())]).collect::<String>());
}

fn run(program: &str, args: &[&std::ffi::OsStr]) {
    let _ = Command::new(program).args(args).spawn();
}
/// Show a saved file in the file manager.
pub fn show(path: &Path) {
    if cfg!(windows) {
        let mut both = std::ffi::OsString::from("/select,");
        both.push(path);
        run("explorer", &[&both]);
    } else if cfg!(target_os = "macos") {
        run("open", &["-R".as_ref(), path.as_ref()]);
    } else if let Some(folder) = path.parent() {
        run("xdg-open", &[folder.as_ref()]);
    }
}
/// Web pages belong in the browser.
pub fn browse(url: &str) {
    if !(url.starts_with("https://") || url.starts_with("http://")) || url.contains(['"', ' ', '\n']) {
        return;
    }
    if cfg!(windows) {
        run("rundll32", &["url.dll,FileProtocolHandler".as_ref(), url.as_ref()]);
    } else {
        run(if cfg!(target_os = "macos") { "open" } else { "xdg-open" }, &[url.as_ref()]);
    }
}

/// The address of Local Tools with its key, from the note that a running one leaves for this person only.
pub fn tools_address() -> Option<String> {
    let note = fs::read_to_string(home().join(".monocut/session.json")).ok()?;
    let field = |key: &str| Some(note.split(&format!("\"{key}\"")).nth(1)?.split('"').nth(1)?.to_string());
    let (origin, token) = (field("origin")?, field("token")?);
    (loopback(&origin) && token.chars().all(|c| c.is_ascii_alphanumeric() || "-_".contains(c))).then(|| format!("{origin}/#local={token}"))
}
/// An address on this computer, and not one that only looks like it.
pub fn loopback(url: &str) -> bool {
    url.strip_prefix("http://127.0.0.1:").is_some_and(|rest| {
        let port = rest.split('/').next().unwrap_or("");
        !port.is_empty() && port.chars().all(|c| c.is_ascii_digit())
    })
}

pub fn keep_place(window: &Window, file: &Path) {
    if window.is_minimized() || window.fullscreen().is_some() {
        return;
    }
    let (size, full) = (window.inner_size(), window.is_maximized() as i32);
    let at = window.outer_position().map_or((0, 0), |p| (p.x, p.y));
    let _ = fs::write(file, format!("{} {} {} {} {full}", at.0, at.1, size.width, size.height));
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_this_computer_is_local() {
        assert!(loopback("http://127.0.0.1:8123/#local=a"));
        assert!(!loopback("http://127.0.0.1:8123.example.com/"));
        assert!(!loopback("http://127.0.0.1:80@example.com/"));
        assert!(!loopback("https://example.com/"));
    }
    #[test]
    fn names_are_never_taken_twice() {
        let first = free_name(Path::new("/tmp/film.mp4"), "", true).unwrap();
        fs::write(&first, "x").unwrap();
        let second = free_name(Path::new("film.mp4"), "", true).unwrap();
        assert_eq!((name(&first), name(&second)), ("film.mp4".into(), "film (2).mp4".into()));
        fs::remove_dir_all(data_folder(true)).unwrap();
    }
}
