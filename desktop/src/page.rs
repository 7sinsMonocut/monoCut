//! What the window gives to the page: the editor itself, the files the person opened, and a few words of script.
use crate::{
    files::{self, Shared},
    save::Wish,
};
use std::{
    borrow::Cow,
    fs::File,
    io::{Read, Seek, SeekFrom},
};
use wry::http::{Method, Request, Response, StatusCode, header::CONTENT_TYPE};

const EDITOR: &[u8] = include_bytes!("../../dist/monoCut.html");
/// Always the same, because autosaved projects belong to an address.
pub const HOME: &str = if cfg!(windows) { "https://monocut.localhost/" } else { "monocut://localhost/" };
pub const NEEDS: &str = if cfg!(windows) {
    "monoCut needs the Microsoft Edge WebView2 Runtime, a free part of Windows:\nhttps://go.microsoft.com/fwlink/p/?LinkId=2124703"
} else if cfg!(target_os = "macos") {
    "monoCut needs macOS 13.3 or newer."
} else {
    "monoCut needs WebKitGTK 4.1."
};
/// The page says whether something is still running, such as a recording.
pub const LEAVE: &str = "(()=>{const e=new Event('beforeunload',{cancelable:true});dispatchEvent(e);setTimeout(()=>ipc.postMessage(e.defaultPrevented?'leave:busy':'leave'),150)})()";

pub fn script(check: bool) -> String {
    let mut base = format!(
        "window.MonoCutDesktop={{version:'{}',system:'{}',tools:{}}};document.addEventListener('fullscreenchange',()=>ipc.postMessage('fullscreen:'+(document.fullscreenElement?1:0)));",
        env!("CARGO_PKG_VERSION"),
        std::env::consts::OS,
        // A check works with a fresh program.
        !check && crate::tools::ready()
    );
    // WebKitGTK 2.50 uses GStreamer for WebCodecs without starting it, and the page dies. This question starts it.
    if cfg!(target_os = "linux") {
        base.push_str("document.createElement('video').canPlayType('video/mp4');");
    }
    if check { base + include_str!("check.js") } else { base }
}

pub fn quote(text: &str) -> String {
    let mut out = String::from('"');
    for c in text.chars() {
        match c {
            '"' | '\\' => out.extend(['\\', c]),
            c if c < ' ' || c == '\u{2028}' || c == '\u{2029}' || c == '<' => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out + "\""
}

type Answer = Response<Cow<'static, [u8]>>;
pub fn reply(status: StatusCode, kind: &str, body: impl Into<Cow<'static, [u8]>>) -> Answer {
    Response::builder().status(status).header(CONTENT_TYPE, kind).header("Cache-Control", "no-store").body(body.into()).expect("a plain answer")
}
pub fn json(text: String) -> Answer {
    reply(StatusCode::OK, "application/json", text.into_bytes())
}
pub fn trouble(problem: &std::io::Error) -> Answer {
    reply(StatusCode::INTERNAL_SERVER_ERROR, "text/plain; charset=utf-8", problem.to_string().into_bytes())
}
pub fn nothing() -> Answer {
    reply(StatusCode::NO_CONTENT, "text/plain", &b""[..])
}

/// A question that only the person can answer, in a dialog of the system.
pub enum Ask {
    Where(Wish),
    Project,
}
pub enum Reply {
    Now(Answer),
    Later(Ask),
}
/// GET  /               the editor
/// GET  /open           the opened files: name, size and place
/// GET  /open/0?from&n  a part of one
/// POST /ask            let the person choose a project, which is then at the end of /open
/// POST /save           "place\nname": asks where, unless the place is known
/// POST /save/1         a part of the file   POST /save/1/done   POST /save/1/stop
pub fn answer(request: &Request<Vec<u8>>, shared: &Shared) -> Reply {
    let path = request.uri().path();
    let post = request.method() == Method::POST;
    let mut files = shared.lock().unwrap();
    let missing = || reply(StatusCode::NOT_FOUND, "text/plain", &b""[..]);
    Reply::Now(match path {
        "/" | "/index.html" if !post => reply(StatusCode::OK, "text/html; charset=utf-8", EDITOR),
        "/open" if !post => {
            let open = files.open.clone();
            let list: Vec<String> = open.iter().map(|p| format!("{{\"name\":{},\"size\":{},\"place\":{}}}", quote(&files::name(p)), p.metadata().map_or(0, |m| m.len()), files.desk.place(p))).collect();
            json(format!("[{}]", list.join(",")))
        }
        "/ask" if post => return Reply::Later(Ask::Project),
        "/save" if post => {
            let Some(wish) = Wish::read(request.body()) else { return Reply::Now(missing()) };
            match wish.place.and_then(|n| files.desk.known(n).cloned()) {
                Some(place) => files.desk.start(place).map_or_else(|e| trouble(&e), json),
                None => return Reply::Later(Ask::Where(wish)),
            }
        }
        _ if post => {
            let mut words = path.trim_start_matches("/save/").split('/');
            let Some(job) = words.next().and_then(|n| n.parse().ok()).filter(|_| path.starts_with("/save/")) else { return Reply::Now(missing()) };
            match words.next() {
                None => files.desk.add(job, request.body()).map_or_else(|e| trouble(&e), |()| nothing()),
                Some("done") => match files.desk.finish(job) {
                    Ok(path) => {
                        files.saved.push(path);
                        nothing()
                    }
                    Err(e) => trouble(&e),
                },
                _ => {
                    files.desk.stop(job);
                    nothing()
                }
            }
        }
        _ => path
            .strip_prefix("/open/")
            .and_then(|n| {
                let file = files.open.get(n.parse::<usize>().ok()?)?;
                let (from, size) = request.uri().query()?.split_once('&')?;
                let mut file = File::open(file).ok()?;
                file.seek(SeekFrom::Start(from.parse().ok()?)).ok()?;
                let mut part = Vec::new();
                file.take(size.parse::<u64>().ok()?.min(64 << 20)).read_to_end(&mut part).ok()?;
                Some(reply(StatusCode::OK, "application/octet-stream", part))
            })
            .unwrap_or_else(missing),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_opened_files_can_be_read() {
        let file = std::env::temp_dir().join(format!("monocut-page-{}", std::process::id()));
        std::fs::write(&file, "0123456789").unwrap();
        let shared = Shared::default();
        let get = |path: &str| {
            let Reply::Now(a) = answer(&Request::builder().uri(format!("{HOME}{path}")).body(vec![]).unwrap(), &shared) else { panic!("no question") };
            (a.status().as_u16(), a.body().to_vec())
        };
        assert_eq!(get("open/0?0&5").0, 404);
        shared.lock().unwrap().open.push(file.clone());
        assert_eq!(get("open/0?2&3"), (200, b"234".to_vec()));
        assert_eq!(get("open/1?0&5").0, 404);
        assert_eq!(get("open/..%2f0?0&5").0, 404);
        assert_eq!(get("").0, 200);
        std::fs::remove_file(file).unwrap();
    }
    #[test]
    fn names_cannot_leave_their_quotes() {
        assert_eq!(quote("a\"b\\</script>\n"), "\"a\\\"b\\\\\\u003c/script>\\u000a\"");
    }
}
