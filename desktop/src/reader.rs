//! Files that the page cannot read, such as ProRes, AVI or on Linux H.265: ffmpeg makes a copy to work with.
use crate::{
    engine::{address, command, encoder_for, ffmpeg},
    files::{self, Shared},
    page::{json, nothing, reply, trouble},
};
use std::{
    collections::HashMap,
    fs::{self, File},
    io::{self, BufRead, BufReader, Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
    process::{Child, Stdio},
    sync::{Arc, Mutex},
    thread,
};
use wry::{RequestAsyncResponder as Answer, http::StatusCode};

/// Containers with media inside. Playlists and lists of files are left out: they could name other files.
const CONTAINERS: &str = "aac,ac3,aiff,amr,ape,asf,avi,caf,dv,eac3,flac,flv,gxf,h264,hevc,ivf,m4v,matroska,webm,mov,mp4,m4a,3gp,3g2,mj2,mp3,mpeg,mpegts,mpegvideo,mxf,nut,ogg,rm,tta,w64,wav,wv,yuv4mpegpipe";

#[derive(Default)]
struct Copy {
    folder: PathBuf,
    source: PathBuf,
    made: PathBuf,
    /// From 0 to 1000.
    done: u32,
    child: Option<Child>,
    stopped: bool,
}
#[derive(Default)]
pub struct Reader {
    copies: Arc<Mutex<HashMap<u32, Copy>>>,
    count: Mutex<u32>,
}
/// On the disk of the person: the folder for temporary files is often kept in memory.
fn room(check: bool) -> PathBuf {
    files::data_folder(check).join("reading")
}
impl Reader {
    /// What an earlier window left behind, for example after a power cut. Others may still be open.
    pub fn new(check: bool) -> Self {
        let old = |e: &fs::DirEntry| e.metadata().and_then(|m| m.modified()).is_ok_and(|t| t.elapsed().is_ok_and(|t| t.as_secs() > 86_400));
        for e in fs::read_dir(room(check)).into_iter().flatten().flatten().filter(old) {
            let _ = fs::remove_dir_all(e.path());
        }
        Self::default()
    }
    /// POST /read           "open 0" for an opened file, or "new" for one that follows; answers its number
    /// POST /read/1         a part of the file
    /// POST /read/1/go      make the copy: {"size":1000,"end":"mp4"}
    /// POST /read/1/drop    not needed any more, also while it is made
    /// GET  /read/1/done    how far it is, in thousandths
    /// GET  /read/1?0&1000  a part of the copy
    pub fn answer(&self, path: &str, query: &str, body: Vec<u8>, shared: &Shared, check: bool, answer: Answer) {
        let missing = || reply(StatusCode::NOT_FOUND, "text/plain", &b""[..]);
        if path == "/read" {
            return answer.respond(self.begin(&body, shared, check).map_or_else(|e| trouble(&e), |n| json(n.to_string())));
        }
        let mut words = path.trim_start_matches("/read/").split('/');
        let Some(number) = words.next().and_then(|n| n.parse::<u32>().ok()) else { return answer.respond(missing()) };
        let mut copies = self.copies.lock().unwrap();
        let Some(copy) = copies.get_mut(&number) else { return answer.respond(missing()) };
        match words.next() {
            Some("go") => {
                let (source, folder, all) = (copy.source.clone(), copy.folder.clone(), self.copies.clone());
                drop(copies);
                thread::spawn(move || {
                    let made = make(&source, &folder, number, &all);
                    let made = made.and_then(|path| Ok((path.metadata()?.len(), path)));
                    answer.respond(match made {
                        Ok((size, path)) => {
                            let end = path.extension().unwrap_or_default().to_string_lossy().into_owned();
                            if let Some(copy) = all.lock().unwrap().get_mut(&number) {
                                copy.made = path;
                            }
                            json(format!("{{\"size\":{size},\"end\":\"{end}\"}}"))
                        }
                        Err(e) => trouble(&e),
                    });
                });
            }
            Some("done") => answer.respond(json(copy.done.to_string())),
            Some("drop") => {
                stop(copy);
                copies.remove(&number);
                answer.respond(nothing());
            }
            None if !query.is_empty() => {
                let made = copy.made.clone();
                drop(copies);
                let part = || {
                    let (from, size) = query.split_once('&')?;
                    let mut file = File::open(made).ok()?;
                    file.seek(SeekFrom::Start(from.parse().ok()?)).ok()?;
                    let mut part = Vec::new();
                    file.take(size.parse::<u64>().ok()?.min(64 << 20)).read_to_end(&mut part).ok()?;
                    Some(reply(StatusCode::OK, "application/octet-stream", part))
                };
                answer.respond(part().unwrap_or_else(missing));
            }
            None if copy.source.starts_with(&copy.folder) => {
                let done = File::options().create(true).append(true).open(&copy.source).and_then(|mut f| f.write_all(&body));
                answer.respond(done.map_or_else(|e| trouble(&e), |()| nothing()));
            }
            _ => answer.respond(missing()),
        }
    }
    fn begin(&self, body: &[u8], shared: &Shared, check: bool) -> io::Result<u32> {
        let number = {
            let mut count = self.count.lock().unwrap();
            *count += 1;
            *count
        };
        let folder = room(check).join(format!("{}-{number}", std::process::id()));
        fs::create_dir_all(&folder)?;
        let open = std::str::from_utf8(body).ok().and_then(|b| b.strip_prefix("open ")).and_then(|n| n.parse::<usize>().ok());
        let source = match open {
            Some(n) => shared.lock().unwrap().open.get(n).cloned().ok_or(io::ErrorKind::NotFound)?,
            None => folder.join("source"),
        };
        self.copies.lock().unwrap().insert(number, Copy { folder, source, ..Copy::default() });
        Ok(number)
    }
    pub fn close(&self) {
        self.copies.lock().unwrap().drain().for_each(|(_, mut copy)| stop(&mut copy));
    }
}
fn stop(copy: &mut Copy) {
    copy.stopped = true;
    if let Some(mut child) = copy.child.take() {
        let _ = child.kill();
        let _ = child.wait();
    }
    let _ = fs::remove_dir_all(&copy.folder);
}

/// What ffprobe says about the first picture and the first sound.
#[derive(Default, Debug)]
struct About {
    width: u32,
    height: u32,
    fps: f64,
    seconds: f64,
    clear: bool,
    bright: bool,
    sound: bool,
}
fn about(ffmpeg: &Path, source: &Path) -> io::Result<About> {
    let ffprobe = ffmpeg.with_file_name(if cfg!(windows) { "ffprobe.exe" } else { "ffprobe" });
    let mut run = command(&ffprobe);
    run.args(["-v", "error", "-protocol_whitelist", "file", "-format_whitelist", CONTAINERS]);
    run.args(["-show_entries", "stream=codec_type,width,height,pix_fmt,color_transfer,avg_frame_rate:stream_disposition=attached_pic:format=duration", "-of", "flat=s=."]).arg(address(source));
    let out = run.stdin(Stdio::null()).output()?;
    let text = String::from_utf8_lossy(&out.stdout);
    let value = |key: &str| text.lines().find_map(|l| l.strip_prefix(key)?.strip_prefix('=')).map(|v| v.trim_matches('"').to_string());
    let of = |n: usize, key: &str| value(&format!("streams.stream.{n}.{key}")).unwrap_or_default();
    let mut all = About { seconds: value("format.duration").and_then(|v| v.parse().ok()).unwrap_or(0.0), ..About::default() };
    for n in 0..64 {
        match of(n, "codec_type").as_str() {
            "video" if all.width == 0 && of(n, "disposition.attached_pic") != "1" => {
                (all.width, all.height) = (of(n, "width").parse().unwrap_or(0), of(n, "height").parse().unwrap_or(0));
                let pixels = of(n, "pix_fmt");
                all.clear = ["yuva", "rgba", "bgra", "argb", "abgr", "gbrap", "ya8", "ya16"].iter().any(|a| pixels.starts_with(a));
                all.bright = matches!(of(n, "color_transfer").as_str(), "smpte2084" | "arib-std-b67");
                all.fps = of(n, "avg_frame_rate").split_once('/').and_then(|(a, b)| Some(a.parse::<f64>().ok()? / b.parse::<f64>().ok()?)).filter(|f| (1.0..=240.0).contains(f)).unwrap_or(30.0);
            }
            "audio" => all.sound = true,
            "" => break,
            _ => {}
        }
    }
    if all.width == 0 && !all.sound { Err(io::Error::other("There is no picture and no sound in this file that ffmpeg can read.")) } else { Ok(all) }
}
fn make(source: &Path, folder: &Path, number: u32, all: &Mutex<HashMap<u32, Copy>>) -> io::Result<PathBuf> {
    let ffmpeg = ffmpeg().ok_or_else(|| io::Error::other("ffmpeg is not on this computer."))?;
    let about = about(ffmpeg, source)?;
    let mut run = command(ffmpeg);
    run.args(["-nostdin", "-v", "error", "-y", "-progress", "pipe:1", "-protocol_whitelist", "file,pipe", "-format_whitelist", CONTAINERS, "-i"]).arg(address(source));
    let end = if about.width == 0 {
        run.args(["-map", "0:a:0", "-vn", "-c:a", "pcm_s16le", "-f", "wav"]);
        "wav"
    } else {
        run.args(["-map", "0:V:0", "-map", "0:a:0?"]);
        let (w, h) = (about.width / 2 * 2, about.height / 2 * 2);
        let mut filter = String::from("scale=trunc(iw/2)*2:trunc(ih/2)*2:out_color_matrix=bt709:out_range=tv");
        if about.bright {
            // The brighter picture of a phone, brought into the range of an ordinary screen.
            filter = format!("zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt709,tonemap=mobius:desat=0,zscale=t=bt709:m=bt709:r=tv,{}", "scale=trunc(iw/2)*2:trunc(ih/2)*2");
        }
        if about.clear {
            run.args(["-vf", &format!("{filter},format=yuva420p"), "-c:v", "libvpx-vp9", "-crf", "18", "-b:v", "0", "-deadline", "realtime", "-cpu-used", "5", "-row-mt", "1", "-g", "30", "-c:a", "libopus", "-b:a", "256k", "-f", "webm"]);
            "webm"
        } else {
            let encoder = encoder_for(ffmpeg, "h264", w, h, about.fps).ok_or_else(|| io::Error::other("This computer has no encoder for a working copy."))?;
            run.args(["-vf", &format!("{filter},format=yuv420p,setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709"), "-c:v", encoder, "-g", "30"]);
            let bits = ((w as f64 * h as f64 * about.fps * 0.2) as u64).clamp(4_000_000, 200_000_000).to_string();
            match encoder {
                "h264_nvenc" => run.args(["-preset", "p4", "-rc", "vbr", "-cq", "16", "-b:v", "0"]),
                "libx264" => run.args(["-preset", "veryfast", "-crf", "15"]),
                _ => run.args(["-b:v", &bits]),
            };
            run.args(["-c:a", "aac", "-b:a", "320k", "-f", "mp4", "-movflags", "+faststart"]);
            "mp4"
        }
    };
    let made = folder.join(format!("copy.{end}"));
    let mut child = run.arg(address(&made)).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn()?;
    let (told, mut errors) = (child.stdout.take().expect("a pipe"), child.stderr.take().expect("a pipe"));
    {
        let mut all = all.lock().unwrap();
        match all.get_mut(&number) {
            Some(copy) if !copy.stopped => copy.child = Some(child),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(io::Error::other("Stopped."));
            }
        }
    }
    let words = thread::spawn(move || {
        let mut text = Vec::new();
        let _ = (&mut errors).take(20_000).read_to_end(&mut text);
        let _ = io::copy(&mut errors, &mut io::sink());
        String::from_utf8_lossy(&text).into_owned()
    });
    for line in BufReader::new(told).lines().map_while(Result::ok) {
        if let Some(at) = line.strip_prefix("out_time_us=").and_then(|t| t.parse::<f64>().ok())
            && let Some(copy) = all.lock().unwrap().get_mut(&number)
        {
            copy.done = (at / 1000.0 / about.seconds.max(0.001)).clamp(0.0, 1000.0) as u32;
        }
    }
    let child = all.lock().unwrap().get_mut(&number).and_then(|c| c.child.take());
    let Some(mut child) = child else { return Err(io::Error::other("Stopped.")) };
    let good = child.wait()?.success();
    let words = words.join().unwrap_or_default();
    if good && made.metadata().is_ok_and(|m| m.len() > 0) {
        if let Some(copy) = all.lock().unwrap().get_mut(&number) {
            copy.done = 1000;
        }
        return Ok(made);
    }
    let line = words.lines().find(|l| !l.trim().is_empty()).unwrap_or("The file is damaged.").replace(&*source.to_string_lossy(), "the file");
    Err(io::Error::other(line.chars().take(200).collect::<String>()))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn copy(name: &str, make_it: &[&str]) -> Option<(About, io::Result<PathBuf>, PathBuf)> {
        let ffmpeg = ffmpeg()?;
        let folder = std::env::temp_dir().join(format!("monocut-read-{}-{name}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        let source = folder.join("source");
        assert!(command(ffmpeg).args(["-v", "error", "-y"]).args(make_it).arg(&source).status().unwrap().success());
        let all = Mutex::new(HashMap::from([(1, Copy::default())]));
        let made = make(&source, &folder, 1, &all);
        if made.is_ok() {
            assert_eq!(all.lock().unwrap()[&1].done, 1000);
        }
        Some((about(ffmpeg, &source).unwrap_or_default(), made, folder))
    }
    const RED: &str = "color=c=0xc82820:s=321x181:r=25:d=1";
    #[test]
    fn copies_are_made() {
        for (name, args, end) in [
            ("prores", &["-f", "lavfi", "-i", RED, "-f", "lavfi", "-i", "sine", "-t", "1", "-c:v", "prores_ks", "-c:a", "pcm_s16le", "-f", "mov"][..], "mp4"),
            ("avi", &["-f", "lavfi", "-i", RED, "-c:v", "mpeg4", "-f", "avi"], "mp4"),
            ("clear", &["-f", "lavfi", "-i", "color=c=red@0.5:s=320x180:r=25:d=1,format=rgba", "-c:v", "qtrle", "-f", "mov"], "webm"),
            ("sound", &["-f", "lavfi", "-i", "sine=d=1", "-c:a", "ac3", "-f", "ac3"], "wav"),
        ] {
            let Some((_, made, folder)) = copy(name, args) else { return eprintln!("no ffmpeg here") };
            let made = made.unwrap_or_else(|e| panic!("{name}: {e}"));
            assert_eq!(made.extension().unwrap(), end);
            let again = about(ffmpeg().unwrap(), &made).unwrap();
            assert!((again.seconds - 1.0).abs() < 0.08, "{name}: {again:?}");
            fs::remove_dir_all(folder).unwrap();
        }
    }
    #[test]
    fn lists_of_other_files_are_refused() {
        let Some(ffmpeg) = ffmpeg() else { return };
        let file = std::env::temp_dir().join(format!("monocut-list-{}.m3u8", std::process::id()));
        fs::write(&file, "#EXTM3U\n#EXTINF:1,\n/etc/hostname\n#EXT-X-ENDLIST\n").unwrap();
        assert!(about(ffmpeg, &file).is_err());
        fs::remove_file(file).unwrap();
    }
}
