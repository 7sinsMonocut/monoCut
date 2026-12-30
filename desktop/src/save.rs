//! Writing files where the person wants them. The page never names a path: it asks, the person chooses in the
//! dialog of the system, and the page gets numbers for the place and for the job.
use crate::{files, page::quote};
use std::{
    collections::HashMap,
    fs::{self, File},
    io::{self, BufWriter, Write},
    path::{Path, PathBuf},
};

struct Job {
    out: BufWriter<File>,
    temp: PathBuf,
    path: PathBuf,
}
#[derive(Default)]
pub struct Desk {
    /// Files that were opened or saved in this window. A project can be saved to its place again without asking.
    places: Vec<PathBuf>,
    jobs: HashMap<u32, Job>,
    count: u32,
}
/// What the page wants to save: a name, and the place it was saved to before.
pub struct Wish {
    pub name: String,
    pub place: Option<usize>,
}
impl Wish {
    /// "3\nfilm.mp4" or "-\nfilm.mp4"
    pub fn read(body: &[u8]) -> Option<Self> {
        let (place, name) = std::str::from_utf8(body).ok()?.split_once('\n')?;
        // Only the name counts, whatever stands before it.
        let name: String = name.trim().rsplit(['/', '\\']).next()?.chars().filter(|c| !c.is_control() && !"<>:\"|?*".contains(*c)).take(150).collect();
        (!name.trim_matches(['.', ' ']).is_empty()).then(|| Self { name, place: place.parse().ok() })
    }
}

impl Desk {
    pub fn place(&mut self, path: &Path) -> usize {
        self.places.iter().position(|p| p == path).unwrap_or_else(|| {
            self.places.push(path.to_path_buf());
            self.places.len() - 1
        })
    }
    pub fn known(&self, place: usize) -> Option<&PathBuf> {
        self.places.get(place)
    }
    /// Start to write next to the final file, so that a broken save never harms the old one.
    pub fn start(&mut self, path: PathBuf) -> io::Result<String> {
        self.count += 1;
        let job = self.count;
        let temp = path.with_file_name(format!(".{}.{}-{job}.part", files::name(&path), std::process::id()));
        let out = BufWriter::with_capacity(1 << 20, File::create(&temp)?);
        let place = self.place(&path);
        let folder = path.parent().map_or(String::new(), files::name);
        let answer = format!("{{\"job\":{job},\"place\":{place},\"name\":{},\"folder\":{}}}", quote(&files::name(&path)), quote(&folder));
        self.jobs.insert(job, Job { out, temp, path });
        Ok(answer)
    }
    /// Where the file is written until it is whole. ffmpeg writes there itself.
    pub fn temp(&self, job: u32) -> Option<PathBuf> {
        self.jobs.get(&job).map(|j| j.temp.clone())
    }
    pub fn add(&mut self, job: u32, part: &[u8]) -> io::Result<()> {
        let done = self.jobs.get_mut(&job).ok_or(io::ErrorKind::NotFound)?.out.write_all(part);
        if done.is_err() {
            self.stop(job);
        }
        done
    }
    pub fn finish(&mut self, job: u32) -> io::Result<PathBuf> {
        let Job { out, temp, path } = self.jobs.remove(&job).ok_or(io::ErrorKind::NotFound)?;
        let done = out.into_inner().map_err(io::IntoInnerError::into_error).and_then(|f| f.sync_all()).and_then(|()| fs::rename(&temp, &path));
        if done.is_err() {
            let _ = fs::remove_file(temp);
        }
        done.map(|()| path)
    }
    pub fn clear(&mut self) {
        for job in self.jobs.keys().copied().collect::<Vec<_>>() {
            self.stop(job);
        }
    }
    pub fn stop(&mut self, job: u32) {
        if let Some(Job { out, temp, .. }) = self.jobs.remove(&job) {
            drop(out);
            let _ = fs::remove_file(temp);
        }
    }
}
impl Drop for Desk {
    fn drop(&mut self) {
        self.clear();
    }
}

/// The dialogs of the system. Only from the event loop, never from inside a call of the page.
pub fn ask_where(wish: &Wish) -> Option<PathBuf> {
    let end = wish.name.rsplit_once('.').map_or("", |(_, e)| e).to_string();
    let mut dialog = rfd::FileDialog::new().set_title("Save").set_file_name(&wish.name);
    if !end.is_empty() {
        dialog = dialog.add_filter(if end == "monocut" { "monoCut project" } else { &end }, &[&end]);
    }
    if let Some(folder) = files::last_folder(&end) {
        dialog = dialog.set_directory(folder);
    }
    let mut path = dialog.save_file()?;
    // Some systems leave the ending to the program.
    if !end.is_empty() && path.extension().is_none() {
        path.set_extension(&end);
        if path.exists() {
            let same = rfd::MessageDialog::new().set_title("monoCut").set_description(format!("“{}” is already there. Replace it?", files::name(&path))).set_buttons(rfd::MessageButtons::YesNo).show();
            if same != rfd::MessageDialogResult::Yes {
                return None;
            }
        }
    }
    files::keep_folder(&end, &path);
    Some(path)
}
pub fn ask_project() -> Option<PathBuf> {
    let mut dialog = rfd::FileDialog::new().set_title("Open a project").add_filter("Projects", &["monocut", "prproj", "aep", "drp", "drt", "fcpxml", "xml", "otio", "edl"]);
    if let Some(folder) = files::last_folder("monocut") {
        dialog = dialog.set_directory(folder);
    }
    let path = dialog.pick_file()?;
    files::keep_folder("monocut", &path);
    Some(path)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_file_is_replaced_only_when_it_is_whole() {
        let folder = std::env::temp_dir().join(format!("monocut-save-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        let file = folder.join("a.monocut");
        fs::write(&file, "old").unwrap();
        let mut desk = Desk::default();
        assert_eq!(desk.start(file.clone()).unwrap(), format!("{{\"job\":1,\"place\":0,\"name\":\"a.monocut\",\"folder\":{}}}", quote(&files::name(&folder))));
        desk.add(1, b"ne").unwrap();
        assert_eq!(fs::read(&file).unwrap(), b"old");
        desk.stop(1);
        assert_eq!(fs::read_dir(&folder).unwrap().count(), 1);
        desk.start(file.clone()).unwrap();
        desk.add(2, b"ne").unwrap();
        desk.add(2, b"w").unwrap();
        assert_eq!(desk.finish(2).unwrap(), file);
        assert_eq!(fs::read(&file).unwrap(), b"new");
        assert!(desk.add(2, b"x").is_err());
        assert_eq!(desk.known(0), Some(&file));
        desk.start(folder.join("left.mp4")).unwrap();
        drop(desk);
        assert_eq!(fs::read_dir(&folder).unwrap().count(), 1, "nothing half written stays");
        fs::remove_dir_all(folder).unwrap();
    }
    #[test]
    fn a_wish_is_only_a_name() {
        let wish = Wish::read("-\n../../.ssh/keys".as_bytes()).unwrap();
        assert_eq!((wish.name.as_str(), wish.place), ("keys", None));
        assert_eq!(Wish::read(b"2\nC:\\x\\film.mp4").unwrap().name, "film.mp4");
        assert!(Wish::read(b"2\n..").is_none());
        assert!(Wish::read(b"film.mp4").is_none());
    }
}
