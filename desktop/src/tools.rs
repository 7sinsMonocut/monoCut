//! Local Tools for people who never opened a terminal: one button fetches a Python of its own, and from then on the
//! program runs the scripts of `companion/` itself and hands the jobs of the page to them.
use crate::{
    engine::command,
    files,
    page::{json, quote, reply},
};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::{self, BufRead, BufReader, Read, Write},
    net::TcpStream,
    path::{Path, PathBuf},
    process::{Child, Stdio},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    thread,
    time::Duration,
};
use wry::{RequestAsyncResponder as Answer, http::StatusCode};

mod inside {
    include!(concat!(env!("OUT_DIR"), "/tools.rs"));
}

/// uv, a small free program (MIT or Apache-2.0) that installs Python for one person, without an administrator.
/// Its file for this computer, the SHA-256 of that file and its size.
const UV: &str = "https://github.com/astral-sh/uv/releases/download/0.14.0/";
const PACK: Option<(&str, &str, u64)> = if cfg!(all(windows, target_arch = "x86_64")) {
    Some(("uv-x86_64-pc-windows-msvc.zip", "4599e5fcab7f4eb1c1524c2ead0a95f825971b5d32015cdc22477193b4b7e27f", 15809813))
} else if cfg!(all(target_os = "macos", target_arch = "aarch64")) {
    Some(("uv-aarch64-apple-darwin.tar.gz", "9f29a3f22aff771cb5695eb5e3f77e359177e6d09ea0278b0aa3928ec6b63fb1", 14761448))
} else if cfg!(all(target_os = "macos", target_arch = "x86_64")) {
    Some(("uv-x86_64-apple-darwin.tar.gz", "07fdb9ee2c47f75a690aa112499a47795d16f4d4c6003e1fb039d129a7f75f45", 17705571))
} else if cfg!(all(target_os = "linux", target_arch = "x86_64")) {
    Some(("uv-x86_64-unknown-linux-gnu.tar.gz", "5ef099434875a9c9178db4c6d058b829f9b0619aaf9258ee38dec848acc216b9", 17300110))
} else if cfg!(all(target_os = "linux", target_arch = "aarch64")) {
    Some(("uv-aarch64-unknown-linux-gnu.tar.gz", "8c02faed8eca1fba99194a9ee56c4795ff78d894bb28559cc2898257d7a88fef", 16372297))
} else {
    None
};
const PYTHON: &str = "3.12";

fn base() -> PathBuf {
    files::home().join(".monocut").join("base")
}
fn uv() -> PathBuf {
    base().join("bin").join(if cfg!(windows) { "uv.exe" } else { "uv" })
}
/// The Python that was set up here, when it is still there.
fn python() -> Option<PathBuf> {
    fs::read_to_string(base().join("python-path")).ok().map(|p| PathBuf::from(p.trim())).filter(|p| p.is_absolute() && p.is_file())
}
pub fn ready() -> bool {
    python().is_some()
}
/// Where the setup keeps ffmpeg.
pub fn media() -> PathBuf {
    base().join("media")
}
/// curl and tar are part of Windows, macOS and Linux. On Windows a path is given, because other tools bring a tar of their own.
fn system(name: &str) -> PathBuf {
    let windows = std::env::var_os("SystemRoot").filter(|_| cfg!(windows));
    windows.map_or_else(|| name.into(), |root| PathBuf::from(root).join("System32").join(format!("{name}.exe")))
}
/// Keeps Python and its list inside our folder, and away from the registry and the PATH of the person.
fn apart(run: &mut std::process::Command) -> &mut std::process::Command {
    run.env("UV_PYTHON_INSTALL_DIR", base().join("python")).env("UV_PYTHON_INSTALL_BIN", "0").env("UV_PYTHON_INSTALL_REGISTRY", "0").env("UV_PYTHON_PREFERENCE", "only-managed").env("UV_NO_CONFIG", "1")
}

struct Server {
    child: Child,
    port: u16,
    token: String,
}
impl Drop for Server {
    fn drop(&mut self) {
        // The scripts stop their jobs and end when nobody is at the other end any more.
        drop(self.child.stdin.take());
        for _ in 0..30 {
            if !matches!(self.child.try_wait(), Ok(None)) {
                return;
            }
            thread::sleep(Duration::from_millis(100));
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
#[derive(Default)]
struct Setup {
    running: bool,
    text: String,
    /// From 0 to 1, or below 0 when nobody knows.
    share: f64,
    problem: String,
}
#[derive(Default, Clone)]
pub struct Tools {
    server: Arc<Mutex<Option<Server>>>,
    setup: Arc<Mutex<Setup>>,
    stop: Arc<AtomicBool>,
}
fn wrong(text: impl Into<String>) -> io::Error {
    io::Error::other(text.into())
}

impl Tools {
    /// GET  /tools          what is there, and how far the setup is
    /// POST /tools/setup    POST /tools/stop
    /// POST /local/cutout?job=1   a job for the scripts, as in a browser
    pub fn answer(&self, path: &str, query: &str, body: Vec<u8>, answer: Answer) {
        if let Some(task) = path.strip_prefix("/local/") {
            let word = |text: &str| !text.is_empty() && text.len() < 60 && text.chars().all(|c| c.is_ascii_alphanumeric() || "-/".contains(c));
            let job = query.strip_prefix("job=").unwrap_or("");
            // The sound of the computer has no end, and an answer here needs one.
            if !word(task) || !(job.is_empty() || word(job)) || task == "live/sound" {
                return answer.respond(reply(StatusCode::NOT_FOUND, "application/json", &b"\"This does not work in the desktop program.\""[..]));
            }
            let (tools, task, job) = (self.clone(), task.to_string(), job.to_string());
            thread::spawn(move || match tools.pass(&task, &job, &body) {
                Ok((code, kind, body)) => answer.respond(reply(StatusCode::from_u16(code).unwrap_or(StatusCode::BAD_GATEWAY), &kind, body)),
                Err(e) => answer.respond(reply(StatusCode::BAD_GATEWAY, "application/json", quote(&format!("The AI tools do not answer: {e}")).into_bytes())),
            });
            return;
        }
        match path {
            "/tools/setup" => self.begin(),
            "/tools/stop" => self.stop.store(true, Ordering::Relaxed),
            _ => {}
        }
        let now = self.setup.lock().unwrap();
        let share = if now.share < 0.0 { "null".into() } else { format!("{:.3}", now.share) };
        answer.respond(json(format!("{{\"ready\":{},\"running\":{},\"text\":{},\"share\":{share},\"problem\":{}}}", ready(), now.running, quote(&now.text), quote(&now.problem))));
    }
    pub fn close(&self) {
        self.stop.store(true, Ordering::Relaxed);
        self.server.lock().unwrap().take();
    }

    // --- Jobs ---
    /// The running scripts. They are started when they are first needed, and again when they ended.
    fn reach(&self) -> io::Result<(u16, String)> {
        let mut server = self.server.lock().unwrap();
        if let Some(now) = server.as_mut()
            && matches!(now.child.try_wait(), Ok(None))
        {
            return Ok((now.port, now.token.clone()));
        }
        *server = None;
        let python = python().ok_or_else(|| wrong("they are not set up"))?;
        let folder = unpack(&base().join("tools"))?;
        let mut run = command(&python);
        apart(&mut run).args(["-E", "-s", "-u"]).arg(folder.join("start.py")).arg("--serve").current_dir(&folder);
        let mut child = run.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn()?;
        let mut line = String::new();
        let mut said = BufReader::new(child.stdout.take().ok_or_else(|| wrong("no output"))?);
        said.read_line(&mut line)?;
        let field = |key: &str| line.split(&format!("\"{key}\": ")).nth(1).map(|rest| rest.trim_start_matches('"').chars().take_while(|c| c.is_ascii_alphanumeric() || "-_".contains(*c)).collect::<String>());
        let place = field("port").and_then(|p| p.parse().ok()).zip(field("token").filter(|t| t.len() > 20));
        let Some((port, token)) = place else {
            let _ = child.kill();
            let _ = child.wait();
            return Err(wrong("they did not start"));
        };
        *server = Some(Server { child, port, token: token.clone() });
        Ok((port, token))
    }
    fn pass(&self, task: &str, job: &str, body: &[u8]) -> io::Result<(u16, String, Vec<u8>)> {
        let (port, token) = self.reach()?;
        let mut line = TcpStream::connect(("127.0.0.1", port))?;
        let host = format!("127.0.0.1:{port}");
        let job = if job.is_empty() { String::new() } else { format!("X-Job: {job}\r\n") };
        write!(line, "POST /local/{task} HTTP/1.0\r\nHost: {host}\r\nOrigin: http://{host}\r\nX-MonoCut: {token}\r\n{job}Content-Length: {}\r\n\r\n", body.len())?;
        // A refused job closes the line early and still says why.
        let sent = line.write_all(body);
        let mut said = Vec::new();
        let read = line.read_to_end(&mut said);
        let Some(end) = said.windows(4).position(|w| w == b"\r\n\r\n") else {
            sent?;
            read?;
            return Err(wrong("no answer"));
        };
        let head = String::from_utf8_lossy(&said[..end]).into_owned();
        let code = head.split(' ').nth(1).and_then(|c| c.parse().ok()).ok_or_else(|| wrong("a strange answer"))?;
        let value = |name: &str| head.lines().find_map(|l| l.split_once(": ").filter(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v.to_string()));
        let body = said.split_off(end + 4);
        if value("Content-Length").and_then(|n| n.parse::<usize>().ok()).is_some_and(|n| n != body.len()) {
            return Err(wrong("the answer was cut off"));
        }
        Ok((code, value("Content-Type").unwrap_or_else(|| "application/octet-stream".into()), body))
    }

    // --- Setup ---
    fn begin(&self) {
        let mut now = self.setup.lock().unwrap();
        if now.running || ready() {
            return;
        }
        *now = Setup { running: true, text: "Starting".into(), share: -1.0, problem: String::new() };
        self.stop.store(false, Ordering::Relaxed);
        let tools = self.clone();
        thread::spawn(move || {
            let done = tools.install();
            let mut now = tools.setup.lock().unwrap();
            now.running = false;
            if let Err(e) = done
                && !tools.stop.load(Ordering::Relaxed)
            {
                now.problem = e.to_string();
            }
        });
    }
    fn say(&self, text: &str, share: f64) {
        let mut now = self.setup.lock().unwrap();
        now.text = text.into();
        now.share = share;
    }
    /// Runs a program to its end, unless the person changes their mind.
    fn run(&self, run: &mut std::process::Command, mut each: impl FnMut()) -> io::Result<String> {
        let mut child = run.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn()?;
        let listen = |mut from: Box<dyn Read + Send>| {
            thread::spawn(move || {
                let mut text = Vec::new();
                let _ = from.read_to_end(&mut text);
                String::from_utf8_lossy(&text).into_owned()
            })
        };
        let out = listen(Box::new(child.stdout.take().expect("a pipe")));
        let bad = listen(Box::new(child.stderr.take().expect("a pipe")));
        let status = loop {
            if let Some(status) = child.try_wait()? {
                break status;
            }
            if self.stop.load(Ordering::Relaxed) {
                let _ = child.kill();
                let _ = child.wait();
                return Err(wrong("Stopped."));
            }
            each();
            thread::sleep(Duration::from_millis(200));
        };
        if status.success() { Ok(out.join().unwrap_or_default()) } else { Err(wrong(bad.join().unwrap_or_default().trim().lines().last().unwrap_or("It ended early.").to_string())) }
    }
    fn install(&self) -> io::Result<()> {
        let (name, digest, size) = PACK.ok_or_else(|| wrong("There is no Python for this kind of computer here. The guide shows the way by hand."))?;
        let bin = base().join("bin");
        fs::create_dir_all(&bin)?;
        if !uv().is_file() {
            let text = "Downloading the installer of Python";
            self.say(text, 0.0);
            let pack = bin.join(name);
            let mut get = command(&system("curl"));
            get.args(["-fsSL", "--proto", "=https", "--proto-redir", "=https", "--retry", "5", "--connect-timeout", "30", "-o"]).arg(&pack).arg(format!("{UV}{name}"));
            self.run(&mut get, || self.say(text, pack.metadata().map_or(0.0, |m| m.len() as f64 / size as f64).min(1.0)))
                .map_err(|e| if e.kind() == io::ErrorKind::NotFound { wrong("The program curl is missing. Install it and try again.") } else { wrong(format!("The download did not work. Is there a connection to the internet? {e}")) })?;
            let same = sum(&pack)? == digest;
            let new = bin.join("new");
            let _ = fs::remove_dir_all(&new);
            if same {
                fs::create_dir_all(&new)?;
                self.run(command(&system("tar")).arg("-xf").arg(&pack).arg("-C").arg(&new), || ())?;
            }
            let _ = fs::remove_file(&pack);
            if !same {
                return Err(wrong("The download is not the expected file. Nothing was installed."));
            }
            // It is in a folder of its own in some packs.
            let own = uv();
            let file = own.file_name().expect("a name");
            let found = [new.join(file), new.join(name.trim_end_matches(".tar.gz")).join(file)].into_iter().find(|p| p.is_file()).ok_or_else(|| wrong("The installer of Python is missing in its pack."))?;
            fs::rename(found, &own)?;
            let _ = fs::remove_dir_all(&new);
        }
        self.say("Installing Python for monoCut", -1.0);
        self.run(apart(&mut command(&uv())).args(["python", "install", PYTHON]), || ())?;
        let path = self.run(apart(&mut command(&uv())).args(["python", "find", "--no-project", PYTHON]), || ())?;
        let path = PathBuf::from(path.trim());
        if !path.is_file() {
            return Err(wrong("Python was not found after its installation."));
        }
        self.say("Starting the tools", -1.0);
        fs::write(base().join("python-path"), path.to_string_lossy().as_bytes())?;
        self.reach().map(|_| ()).inspect_err(|_| drop(fs::remove_file(base().join("python-path"))))
    }
}
fn sum(file: &Path) -> io::Result<String> {
    let mut hash = Sha256::new();
    let mut from = File::open(file)?;
    let mut part = vec![0; 1 << 20];
    loop {
        match from.read(&mut part)? {
            0 => break,
            n => hash.update(&part[..n]),
        }
    }
    Ok(hash.finalize().iter().map(|b| format!("{b:02x}")).collect())
}
/// Writes the scripts of this version, unless they are there already.
fn unpack(folder: &Path) -> io::Result<PathBuf> {
    let mut hash = Sha256::new();
    for (name, text) in inside::FILES {
        hash.update(name);
        hash.update(text);
    }
    let mark: String = hash.finalize().iter().take(12).map(|b| format!("{b:02x}")).collect();
    // A folder for each version: another window may still run the older one, so that stays for a day.
    let place = folder.join(&mark);
    if place.join("complete").is_file() {
        return Ok(place);
    }
    for (name, text) in inside::FILES {
        let path = place.join(name);
        fs::create_dir_all(path.parent().expect("a folder"))?;
        fs::write(path, text)?;
    }
    fs::write(place.join("complete"), "")?;
    let yesterday = |p: &Path| p.metadata().and_then(|m| m.modified()).is_ok_and(|t| t.elapsed().is_ok_and(|age| age > Duration::from_secs(86400)));
    for old in fs::read_dir(folder)?.flatten().filter(|e| e.file_name() != mark.as_str() && yesterday(&e.path())) {
        let _ = fs::remove_dir_all(old.path());
    }
    Ok(place)
}

/// `monocut --check-tools FILE`: the setup without a window, and a first question to the scripts.
pub fn check(file: &Path) -> bool {
    let tools = Tools::default();
    let said = tools.install().and_then(|()| tools.pass("media-setup", "", b"{}\n")).and_then(|(code, _, body)| {
        let text = String::from_utf8_lossy(&body).into_owned();
        if code == 200 { Ok(text) } else { Err(wrong(text)) }
    });
    let ok = said.as_ref().is_ok_and(|text| text.contains("\"ready\": true"));
    let text = said.unwrap_or_else(|e| e.to_string());
    let python = python().map_or(String::new(), |p| p.to_string_lossy().into_owned());
    let folder = unpack(&base().join("tools")).map_or(String::new(), |p| p.to_string_lossy().into_owned());
    let _ = fs::write(file, format!("{{\"ok\":{ok},\"said\":{},\"python\":{},\"tools\":{}}}\n", quote(&text), quote(&python), quote(&folder)));
    tools.close();
    ok
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn the_scripts_are_inside_and_come_out_once() {
        let folder = std::env::temp_dir().join(format!("monocut-tools-{}", std::process::id()));
        let place = unpack(&folder).unwrap();
        assert!(place.join("start.py").is_file() && place.join("extensions/whisper-small.json").is_file());
        assert_eq!(unpack(&folder).unwrap(), place);
        fs::remove_dir_all(folder).unwrap();
    }
    #[test]
    fn sums_are_sha256() {
        let file = std::env::temp_dir().join(format!("monocut-sum-{}", std::process::id()));
        fs::write(&file, "abc").unwrap();
        assert_eq!(sum(&file).unwrap(), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
        fs::remove_file(file).unwrap();
    }
}
