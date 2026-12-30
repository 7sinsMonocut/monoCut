//! Making videos with ffmpeg, a free program that is there or not. The page sends finished pictures and the mixed
//! sound; it can only choose between the kinds of video below and never says what ffmpeg is started with.
use crate::{
    files::Shared,
    page::{json, nothing, reply, trouble},
};
use std::{
    collections::{BTreeMap, HashMap},
    ffi::{OsStr, OsString},
    fs::{self, File},
    io::{self, Read, Write},
    path::{Path, PathBuf},
    process::{Child, ChildStdin, Command, Stdio},
    sync::{Arc, Mutex, OnceLock, mpsc},
    thread,
};
use wry::{RequestAsyncResponder as Answer, http::StatusCode};

struct Kind {
    name: &'static str,
    /// The first one that works on this computer is taken. Those of graphics cards come first.
    encoders: &'static [&'static str],
    pixels: &'static str,
    file: &'static [&'static str],
    sound: &'static [&'static str],
}
const KINDS: &[Kind] = &[
    Kind {
        name: "h264",
        encoders: &["h264_nvenc", "h264_videotoolbox", "h264_qsv", "h264_amf", "libx264", "h264_mf", "libopenh264"],
        pixels: "yuv420p",
        file: &["-f", "mp4", "-movflags", "+faststart"],
        sound: &["-c:a", "aac", "-b:a", "256k"],
    },
    Kind {
        name: "hevc",
        encoders: &["hevc_nvenc", "hevc_videotoolbox", "hevc_qsv", "hevc_amf", "libx265", "hevc_mf"],
        pixels: "yuv420p",
        file: &["-tag:v", "hvc1", "-f", "mp4", "-movflags", "+faststart"],
        sound: &["-c:a", "aac", "-b:a", "256k"],
    },
    Kind { name: "prores", encoders: &["prores_ks"], pixels: "yuv422p10le", file: &["-f", "mov"], sound: &["-c:a", "pcm_s24le"] },
    Kind { name: "dnxhr", encoders: &["dnxhd"], pixels: "yuv422p", file: &["-f", "mov"], sound: &["-c:a", "pcm_s24le"] },
];
const LARGEST: u32 = 8192;

/// What a video should be, checked. "h264 1920 1080 30 12000000"
#[derive(Clone, Copy)]
struct Plan {
    kind: &'static Kind,
    width: u32,
    height: u32,
    fps: f64,
    bits: u32,
}
impl Plan {
    fn read(body: &[u8]) -> Option<Self> {
        let words: Vec<&str> = std::str::from_utf8(body).ok()?.split(' ').collect();
        let [kind, width, height, fps, bits] = words[..] else { return None };
        let plan = Self { kind: KINDS.iter().find(|k| k.name == kind)?, width: width.parse().ok()?, height: height.parse().ok()?, fps: fps.parse().ok()?, bits: bits.parse().ok()? };
        let size = |n: u32| (2..=LARGEST).contains(&n) && n.is_multiple_of(2);
        (size(plan.width) && size(plan.height) && (1.0..=240.0).contains(&plan.fps) && (100_000..=400_000_000).contains(&plan.bits)).then_some(plan)
    }
    fn picture(&self) -> usize {
        self.width as usize * self.height as usize * 4
    }
    fn coding(&self, encoder: &str) -> Vec<String> {
        let mut list: Vec<String> = ["-c:v", encoder, "-pix_fmt", self.kind.pixels].map(String::from).to_vec();
        let mut add = |words: &str| list.extend(words.split(' ').map(String::from));
        match self.kind.name {
            "prores" => add("-profile:v 3 -vendor apl0"),
            "dnxhr" => add("-profile:v dnxhr_hq"),
            _ => {
                let bits = self.bits as u64;
                add(&format!("-b:v {bits} -maxrate {} -bufsize {} -g {}", bits * 3 / 2, bits * 2, (self.fps * 2.0).round()));
                match encoder {
                    "h264_nvenc" | "hevc_nvenc" => add("-preset p5 -tune hq -rc vbr -spatial-aq 1"),
                    "libx264" | "libx265" => add("-preset fast"),
                    _ => {}
                }
                if encoder == "libx265" {
                    add("-x265-params log-level=error");
                }
            }
        }
        add("-colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv");
        list
    }
}

/// A program of its own, never one from the folder where monoCut was started, and without a console window.
pub fn command(program: &Path) -> Command {
    #[allow(unused_mut)]
    let mut command = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    command
}
pub fn ffmpeg() -> Option<&'static PathBuf> {
    // Looked for again until there is one, because the AI tools can bring it while the program runs.
    static FOUND: OnceLock<PathBuf> = OnceLock::new();
    if FOUND.get().is_none() {
        let found = || {
            // MONOCUT_FFMPEG names another one, or "none".
            if let Some(own) = std::env::var_os("MONOCUT_FFMPEG").map(PathBuf::from) {
                return Some(own).filter(|p| p.is_absolute() && p.is_file());
            }
            let name = if cfg!(windows) { "ffmpeg.exe" } else { "ffmpeg" };
            let usual = ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"].iter().map(PathBuf::from).filter(|_| !cfg!(windows));
            let path = std::env::var_os("PATH").unwrap_or_default();
            std::env::split_paths(&path).chain(usual).chain([crate::tools::media()]).filter(|p| p.is_absolute()).map(|p| p.join(name)).find(|p| p.is_file())
        };
        if let Some(path) = found() {
            let _ = FOUND.set(path);
        }
    }
    FOUND.get()
}
fn works(ffmpeg: &Path, encoder: &str, plan: &Plan) -> bool {
    let picture = format!("color=c=gray:s={}x{}:r={}", plan.width, plan.height, plan.fps);
    let mut run = command(ffmpeg);
    run.args(["-nostdin", "-v", "quiet", "-f", "lavfi", "-i", &picture, "-frames:v", "3"]).args(plan.coding(encoder)).args(["-f", "null", "-"]);
    run.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status().is_ok_and(|s| s.success())
}
/// The encoders this ffmpeg was built with. Whether the computer can run them is another question.
fn known(ffmpeg: &Path) -> &'static Vec<String> {
    static KNOWN: OnceLock<Vec<String>> = OnceLock::new();
    KNOWN.get_or_init(|| {
        let out = command(ffmpeg).args(["-v", "quiet", "-encoders"]).stdin(Stdio::null()).output();
        out.map_or(vec![], |o| String::from_utf8_lossy(&o.stdout).lines().filter_map(|l| l.split_whitespace().nth(1).map(String::from)).collect())
    })
}
fn encoder(ffmpeg: &Path, plan: &Plan) -> Option<&'static str> {
    plan.kind.encoders.iter().find(|e| known(ffmpeg).iter().any(|k| k == *e) && works(ffmpeg, e, plan)).copied()
}
pub fn encoder_for(ffmpeg: &Path, name: &str, width: u32, height: u32, fps: f64) -> Option<&'static str> {
    encoder(ffmpeg, &Plan { kind: KINDS.iter().find(|k| k.name == name)?, width, height, fps, bits: 8_000_000 })
}
/// The kinds of video this computer can make, with their encoders. Asked once.
fn kinds() -> &'static Vec<(&'static str, &'static str)> {
    static ABLE: OnceLock<Vec<(&'static str, &'static str)>> = OnceLock::new();
    static NONE: Vec<(&'static str, &'static str)> = Vec::new();
    let Some(ffmpeg) = ffmpeg() else { return &NONE };
    ABLE.get_or_init(|| {
        let try_one = |kind: &'static Kind| encoder(ffmpeg, &Plan { kind, width: 1280, height: 720, fps: 30.0, bits: 4_000_000 }).map(|e| (kind.name, e));
        let tries: Vec<_> = KINDS.iter().map(|kind| thread::spawn(move || try_one(kind))).collect();
        tries.into_iter().filter_map(|t| t.join().ok().flatten()).collect()
    })
}

enum Work {
    Sound(Vec<u8>),
    Start(Vec<u8>),
    Picture(u32, Vec<u8>),
    Done,
    Stop,
}
#[derive(Default)]
pub struct Engine {
    jobs: Arc<Mutex<HashMap<u32, (mpsc::Sender<(Work, Answer)>, thread::JoinHandle<()>)>>>,
}
impl Engine {
    /// GET  /video           what can be made here: [["hevc","hevc_nvenc"]]
    /// POST /video/1/sound   the mixed sound first, 48 kHz stereo as 32 bit numbers
    /// POST /video/1/start   a `Plan`
    /// POST /video/1/0       the first picture, and so on; they may arrive in another order
    /// POST /video/1/done    POST /video/1/stop
    /// The number is a job of the desk: the person has chosen the file before.
    pub fn answer(&self, path: &str, body: Vec<u8>, shared: &Shared, answer: Answer) {
        let missing = || reply(StatusCode::NOT_FOUND, "text/plain", &b""[..]);
        if path == "/video" {
            thread::spawn(move || answer.respond(json(format!("[{}]", kinds().iter().map(|(k, e)| format!("[\"{k}\",\"{e}\"]")).collect::<Vec<_>>().join(",")))));
            return;
        }
        let mut words = path.trim_start_matches("/video/").split('/');
        let (Some(job), Some(what)) = (words.next().and_then(|n| n.parse::<u32>().ok()), words.next()) else { return answer.respond(missing()) };
        let work = match what {
            "sound" => Work::Sound(body),
            "start" => Work::Start(body),
            "done" => Work::Done,
            "stop" => Work::Stop,
            n => match n.parse() {
                Ok(n) => Work::Picture(n, body),
                Err(_) => return answer.respond(missing()),
            },
        };
        let mut jobs = self.jobs.lock().unwrap();
        if !jobs.contains_key(&job) {
            let Some(temp) = shared.lock().unwrap().desk.temp(job) else { return answer.respond(missing()) };
            let (send, receive) = mpsc::channel();
            let (shared, all) = (shared.clone(), self.jobs.clone());
            let film = thread::spawn(move || {
                Film::new(temp).run(job, &receive, &shared);
                all.lock().unwrap().remove(&job);
            });
            jobs.insert(job, (send, film));
        }
        if let Err(mpsc::SendError((_, answer))) = jobs[&job].0.send((work, answer)) {
            answer.respond(missing());
        }
    }
    /// The window closes: ffmpeg ends with it, and what it began is removed.
    pub fn close(&self) {
        let all = std::mem::take(&mut *self.jobs.lock().unwrap());
        for (send, film) in all.into_values() {
            drop(send);
            let _ = film.join();
        }
    }
}

/// One video while it is made.
struct Film {
    temp: PathBuf,
    sound: PathBuf,
    plan: Option<Plan>,
    child: Option<(Child, ChildStdin)>,
    /// What ffmpeg complained about.
    words: Arc<Mutex<String>>,
    next: u32,
    early: BTreeMap<u32, (Vec<u8>, Answer)>,
}
impl Film {
    fn new(temp: PathBuf) -> Self {
        let mut sound = temp.clone().into_os_string();
        sound.push(".sound");
        Self { temp, sound: sound.into(), plan: None, child: None, words: Arc::default(), next: 0, early: BTreeMap::new() }
    }
    fn run(mut self, job: u32, work: &mpsc::Receiver<(Work, Answer)>, shared: &Shared) {
        while let Ok((what, answer)) = work.recv() {
            let done = match what {
                Work::Sound(part) => File::options().create(true).append(true).open(&self.sound).and_then(|mut f| f.write_all(&part)),
                Work::Start(plan) => self.start(&plan),
                Work::Picture(n, picture) => {
                    if self.plan.is_none_or(|p| picture.len() != p.picture()) || n < self.next || self.early.len() > 32 {
                        answer.respond(trouble(&io::Error::other("A picture does not fit.")));
                        continue;
                    }
                    self.early.insert(n, (picture, answer));
                    while let Some((picture, answer)) = self.early.remove(&self.next) {
                        self.next += 1;
                        answer.respond(self.child.as_mut().map_or(Err(io::ErrorKind::NotFound.into()), |(_, input)| input.write_all(&picture)).map_or_else(|e| trouble(&self.problem(e)), |()| nothing()));
                    }
                    continue;
                }
                Work::Done => {
                    let done = self.finish().and_then(|()| {
                        let mut files = shared.lock().unwrap();
                        let path = files.desk.finish(job)?;
                        files.saved.push(path);
                        Ok(())
                    });
                    answer.respond(done.map_or_else(|e| trouble(&e), |()| nothing()));
                    break;
                }
                Work::Stop => {
                    answer.respond(nothing());
                    break;
                }
            };
            answer.respond(done.map_or_else(|e| trouble(&e), |()| nothing()));
        }
        drop(self);
        // Nothing happens here when the file is already finished.
        shared.lock().unwrap().desk.stop(job);
    }
    fn start(&mut self, plan: &[u8]) -> io::Result<()> {
        let (Some(plan), None) = (Plan::read(plan), self.plan) else { return Err(io::Error::other("This video cannot be made.")) };
        let ffmpeg = ffmpeg().ok_or_else(|| io::Error::other("ffmpeg is not on this computer."))?;
        let encoder = encoder(ffmpeg, &plan).ok_or_else(|| io::Error::other("No encoder of this computer can make this video. Try a smaller size or another format."))?;
        let mut run = command(ffmpeg);
        run.args(["-hide_banner", "-v", "error", "-y", "-protocol_whitelist", "file,pipe", "-f", "rawvideo", "-pixel_format", "rgb0"]);
        run.args(["-video_size", &format!("{}x{}", plan.width, plan.height), "-framerate", &plan.fps.to_string(), "-i", "pipe:0"]);
        let sound = self.sound.exists();
        if sound {
            run.args(["-protocol_whitelist", "file", "-f", "f32le", "-ar", "48000", "-ac", "2", "-i"]).arg(address(&self.sound)).args(["-map", "0:v", "-map", "1:a"]).args(plan.kind.sound);
        }
        run.args(["-vf", &format!("scale=out_color_matrix=bt709:out_range=tv:flags=bicubic+accurate_rnd+full_chroma_int,format={},setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709", plan.kind.pixels)]);
        run.args(plan.coding(encoder)).args(plan.kind.file).arg(address(&self.temp));
        let mut child = run.stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::piped()).spawn()?;
        let (input, mut errors) = (child.stdin.take().expect("a pipe"), child.stderr.take().expect("a pipe"));
        let words = self.words.clone();
        thread::spawn(move || {
            let mut part = [0; 4096];
            while let Ok(n @ 1..) = errors.read(&mut part) {
                let mut words = words.lock().unwrap();
                if words.len() < 20_000 {
                    words.push_str(&String::from_utf8_lossy(&part[..n]));
                }
            }
        });
        (self.plan, self.child) = (Some(plan), Some((child, input)));
        Ok(())
    }
    fn finish(&mut self) -> io::Result<()> {
        if !self.early.is_empty() || self.next == 0 {
            return Err(io::Error::other("Some pictures are missing."));
        }
        let (mut child, input) = self.child.take().ok_or(io::ErrorKind::NotFound)?;
        drop(input);
        if child.wait()?.success() { Ok(()) } else { Err(self.problem(io::Error::other("The video could not be finished."))) }
    }
    /// The first words of ffmpeg say more than "broken pipe". Its messages can name the file, so that is left out.
    fn problem(&self, error: io::Error) -> io::Error {
        thread::sleep(std::time::Duration::from_millis(100));
        let words = self.words.lock().unwrap();
        let line = words.lines().find(|l| !l.trim().is_empty()).map(|l| l.replace(&*self.temp.to_string_lossy(), "the file"));
        line.map_or(error, |l| io::Error::other(format!("The video encoder stopped: {}", l.chars().take(200).collect::<String>())))
    }
}
impl Drop for Film {
    fn drop(&mut self) {
        if let Some((mut child, _)) = self.child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
        let _ = fs::remove_file(&self.sound);
    }
}
/// A name with a colon or a percent sign stays a name.
pub fn address(path: &Path) -> OsString {
    [OsStr::new("file:"), path.as_os_str()].into_iter().collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn plans_are_checked() {
        let plan = Plan::read(b"hevc 1920 1080 29.97 12000000").unwrap();
        assert_eq!((plan.kind.name, plan.picture()), ("hevc", 1920 * 1080 * 4));
        for bad in ["h264 1920 1080 30", "h264 1921 1080 30 1000000", "h264 1920 99999 30 1000000", "h264 2 2 NaN 1000000", "-i 2 2 30 1000000", "h264 2 2 30 1", "h264  2 2 30 1000000"] {
            assert!(Plan::read(bad.as_bytes()).is_none(), "{bad}");
        }
    }
    #[test]
    fn a_film_is_made() {
        let Some(ffmpeg) = ffmpeg() else { return eprintln!("no ffmpeg here") };
        for (kind, _) in kinds() {
            let folder = std::env::temp_dir().join(format!("monocut-film-{}-{kind}", std::process::id()));
            fs::create_dir_all(&folder).unwrap();
            let mut film = Film::new(folder.join("a: 100% it's.part"));
            fs::write(&film.sound, vec![0u8; 48000 * 8]).unwrap();
            film.start(format!("{kind} 640 360 30 2000000").as_bytes()).unwrap();
            for _ in 0..30 {
                film.child.as_mut().unwrap().1.write_all(&[200, 40, 30, 255].repeat(640 * 360)).unwrap();
                film.next += 1;
            }
            film.finish().unwrap();
            let one = command(ffmpeg).args(["-v", "error", "-i"]).arg(address(&film.temp)).args(["-frames:v", "1", "-vf", "scale=1:1:in_color_matrix=bt709", "-pix_fmt", "rgb24", "-f", "rawvideo", "-"]).output().unwrap();
            let near = one.stdout.iter().zip([200u8, 40, 30]).all(|(a, b)| a.abs_diff(b) < 6);
            assert!(one.stdout.len() == 3 && near, "{kind}: {:?} {}", one.stdout, String::from_utf8_lossy(&one.stderr));
            drop(film);
            assert_eq!(fs::read_dir(&folder).unwrap().count(), 1);
            fs::remove_dir_all(folder).unwrap();
        }
    }
}
