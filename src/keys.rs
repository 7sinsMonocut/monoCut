//! Every command with its name and keys. Shortcuts, menus, tooltips, the palette and the
//! help window all read this list, so a command is described in one place.
use std::collections::BTreeMap;

pub struct Command {
    pub id: &'static str,
    pub label: &'static str,
    /// Keys as `"Ctrl Shift K"`. The first one is shown.
    pub usual: &'static [&'static str],
    pub premiere: &'static [&'static str],
}

const fn cmd(
    id: &'static str,
    label: &'static str,
    usual: &'static [&'static str],
    premiere: &'static [&'static str],
) -> Command {
    Command { id, label, usual, premiere }
}
/// The same keys in both sets.
const fn both(id: &'static str, label: &'static str, keys: &'static [&'static str]) -> Command {
    cmd(id, label, keys, keys)
}
const fn plain(id: &'static str, label: &'static str) -> Command {
    both(id, label, &[])
}

/// Sections of the help window. The palette leaves out what only makes sense as a key.
pub const COMMANDS: &[(&str, &[Command])] = &[
    ("Playing", &[
        both("play", "Play or pause", &["Space"]),
        both("shuttle-back", "Play backwards, again to go faster", &["J"]),
        both("shuttle-stop", "Stop", &["K"]),
        both("shuttle-on", "Play forwards, again to go faster", &["L"]),
        both("frame-back", "One frame back", &["Left", ","]),
        both("frame-next", "One frame forward", &["Right", "."]),
        both("step-back", "One step back", &["Shift Left"]),
        both("step-next", "One step forward", &["Shift Right"]),
        both("prev-edit", "Previous cut", &["Up"]),
        both("next-edit", "Next cut", &["Down"]),
        both("start", "Go to the start", &["Home"]),
        both("end", "Go to the end", &["End"]),
        both("fullscreen", "Full-screen preview", &["F"]),
    ]),
    ("Tools", &[
        cmd("tool-select", "Selection tool", &["V"], &["V", "B"]),
        both("tool-push", "Track select tool: move everything after a point", &["A"]),
        both("tool-stretch", "Rate stretch tool: drag an end to change speed", &["R"]),
        both("tool-razor", "Razor tool: cut where you click", &["C"]),
        both("tool-slip", "Slip tool: move the footage inside a clip", &["Y"]),
        cmd("tool-roll", "Rolling edit tool: move the cut between two clips", &["U"], &["N"]),
    ]),
    ("Cutting", &[
        cmd("split", "Split at playhead", &["S", "Ctrl B"], &["Ctrl K"]),
        cmd("split-all", "Split every track at playhead", &["Shift S"], &["Ctrl Shift K"]),
        both("trim-start", "Trim start to playhead", &["Q"]),
        both("trim-end", "Trim end to playhead", &["W"]),
        both("delete", "Delete selected item", &["Delete"]),
        both("lift", "Delete, keep other tracks in place", &["Shift Delete"]),
        both("select-here", "Select the clip at the playhead", &["D"]),
        cmd("transition", "Add or remove a crossfade before the clip", &["Shift D"], &["Ctrl D"]),
        both("speed-dialog", "Speed and length", &["Ctrl R"]),
        plain("move-left", "Move clip earlier"),
        plain("move-right", "Move clip later"),
        plain("mute", "Mute or unmute"),
        both("hide", "Hide or show the layer", &["Shift E"]),
        plain("lock", "Lock or unlock the layer"),
    ]),
    ("Marks", &[
        both("in", "Mark in", &["I"]),
        both("out", "Mark out", &["O"]),
        cmd("clear-range", "Clear the in and out marks", &["X"], &["Ctrl Shift X"]),
        cmd("extract", "Remove the marked range", &["'"], &["'"]),
        both("marker", "Add or remove a marker", &["M"]),
        both("next-marker", "Next marker", &["Shift M"]),
        both("prev-marker", "Previous marker", &["Ctrl Shift M"]),
    ]),
    ("Editing", &[
        both("undo", "Undo last edit", &["Ctrl Z"]),
        both("redo", "Redo edit", &["Ctrl Shift Z", "Ctrl Y"]),
        both("copy", "Copy", &["Ctrl C"]),
        both("cut", "Cut", &["Ctrl X"]),
        both("paste", "Paste at playhead", &["Ctrl V"]),
        cmd("duplicate", "Duplicate selected item", &["Ctrl D"], &["Ctrl Shift D"]),
        both("copy-look", "Copy effects", &["Ctrl Shift C"]),
        cmd("paste-look", "Paste effects", &["Ctrl Shift V"], &["Ctrl Alt V", "Ctrl Shift V"]),
        plain("paste-look-all", "Paste effects on every clip"),
        plain("save-preset", "Save as preset…"),
    ]),
    ("Timeline", &[
        cmd("snap", "Snapping on or off", &["N"], &["S"]),
        plain("ripple", "Follow cuts on or off"),
        both("zoom-in", "Zoom in", &["=", "+"]),
        both("zoom-out", "Zoom out", &["-"]),
        cmd("fit", "Fit the timeline", &["Shift Z"], &["\\", "Shift Z"]),
        both("graph", "Motion graph: shape keyframes as curves", &["G"]),
        both("maximize", "Fill the window with the panel under the pointer", &["`"]),
        plain("add-video-track", "Add a video track"),
        plain("add-audio-track", "Add an audio track"),
    ]),
    ("Text", &[
        both("add-title", "Add a title", &["T"]),
        plain("add-caption", "Add a caption"),
        plain("captions", "Edit all captions"),
        plain("style-all", "Use this text style everywhere"),
        plain("import-captions", "Import a subtitle file"),
        plain("speech-captions", "Captions from speech…"),
    ]),
    ("Clip", &[
        plain("detach", "Detach sound from the clip"),
        plain("freeze", "Freeze this frame"),
        plain("reverse", "Play backwards"),
        plain("slow-motion", "Smooth slow motion"),
        plain("silence", "Remove silent parts from the clip"),
        plain("scenes", "Split the clip at scene changes"),
        plain("lift-to-overlay", "Move the clip to an overlay track"),
        plain("ramp-beat", "Speed ramp on the markers"),
        plain("react", "Move with the music: turn the bass into keyframes"),
        plain("follow", "Follow something in the video with text or a layer"),
        plain("cutout", "Remove the background with a local model"),
        plain("lead", "Let the next character enter before the cut"),
        plain("world", "Another world: put the character somewhere else…"),
        plain("through", "Let this layer fly through the cut"),
        plain("trail", "Add a trail to this layer"),
        plain("lips", "Lip sync: let a picture or a drawn mouth speak"),
        plain("perform", "Control an avatar live…"),
        plain("act", "Let an avatar act out the captions…"),
        plain("stream", "Avatar window for streaming (OBS)…"),
        plain("fill", "Fill an area with AI: remove, add or extend"),
        plain("sketch", "Draw by hand, frame by frame"),
        both("nest", "Put layers into a nest: move and color them as one…", &["Alt G"]),
        plain("unnest", "Take a nest apart into its layers"),
    ]),
    ("Color", &[
        both("grade-node", "Add a grade node", &["Alt S"]),
        plain("grade-auto", "Balance levels and colors"),
        plain("grade-white", "Pick what should be white"),
        plain("grade-track", "Track the window through the clip"),
        both("grade-matte", "Show the color selection", &["Shift H"]),
        both("grade-off", "Grade on or off, to compare", &["Shift G"]),
        both("grade-still", "Grab a still with its grade", &["Ctrl Alt G"]),
        both("before-after", "Before and after: compare with the picture without colors and effects", &["Shift B"]),
        plain("grade-all", "Copy the grade to every clip"),
        plain("grade-each", "Balance every clip by itself"),
    ]),
    ("Sound", &[
        plain("beats", "Mark the beats of the music"),
        plain("duck", "Lower music under speech"),
        plain("clean-sound", "Clean up a voice recording: noise, hum, steady volume"),
        plain("loudness", "Match loudness to −14 LUFS"),
        plain("score", "Music for every scene…"),
        plain("revoice", "Change the voice…"),
        plain("stems", "Separate voice and instruments"),
        plain("record", "Record a voice-over"),
        plain("recorder", "Record the screen, a camera and sound…"),
        plain("add-bus", "Add a bus to the mixer"),
    ]),
    ("Make", &[
        plain("song", "Make a music video from a song"),
        plain("beatcut", "Beat edit: cut clips to a song"),
        plain("craft", "Effect maker: build your own effect"),
        plain("compose", "Song maker: write a song or remake one as lofi"),
        plain("documentary", "Make a documentary from a script"),
        plain("recap", "Make a manga recap"),
        plain("images", "Make or change a picture with a local model"),
        plain("thumbnail", "Make a thumbnail"),
        plain("studio", "Open Studio: speech, recipes, layer list"),
    ]),
    ("3D", &[
        plain("add-camera", "Add a 3D camera"),
        plain("add-light", "Add a 3D light"),
        plain("stand", "Selected item in 3D on or off"),
        plain("spread", "Spread the layers in depth"),
        plain("view-camera", "Look through the 3D camera"),
        plain("view-free", "Look around freely in 3D"),
        plain("camera-here", "Put the 3D camera where I am looking from"),
    ]),
    ("Window", &[
        both("space-edit", "Editing workspace", &["Alt 1"]),
        both("space-color", "Color workspace", &["Alt 2"]),
        both("space-effects", "Effects workspace", &["Alt 3"]),
        both("space-audio", "Audio workspace", &["Alt 4"]),
        both("space-text", "Text workspace", &["Alt 5"]),
        both("space-review", "Review workspace", &["Alt 6"]),
        both("space-3d", "3D workspace", &["Alt 7"]),
        plain("space-reset", "Reset the panel sizes"),
        plain("scopes", "Show color scopes"),
        plain("look", "Next look: classic, liquid glass, Android 17"),
        cmd("palette", "Find a command", &["Ctrl K"], &["Ctrl F"]),
        both("keys", "Keyboard shortcuts", &["?"]),
        plain("extensions", "Extensions: models and optional features"),
        plain("ai-setup", "Set up AI tools"),
        both("settings", "Settings", &["Ctrl ,"]),
    ]),
    ("Project", &[
        plain("home", "Back to your projects"),
        both("open", "Open a project file", &["Ctrl O"]),
        both("save", "Save a project file", &["Ctrl S"]),
        both("save-as", "Save as another project file", &["Ctrl Shift S"]),
        both("import", "Import media", &["Ctrl I"]),
        both("export", "Export the video", &["Ctrl M"]),
        plain("still", "Save this frame as a picture"),
        plain("check-file", "Check a finished video file"),
        plain("agent", "Local AI edit controls"),
        plain("pages", "Pages and panels"),
    ]),
];

/// The menu bar. `-` draws a line.
pub const MENUS: &[(&str, &[&str])] = &[
    ("File", &["home", "open", "save", "save-as", "-", "import", "import-captions", "recorder", "-", "export", "still", "check-file", "-", "ai-setup", "extensions", "settings"]),
    ("Edit", &["undo", "redo", "-", "cut", "copy", "paste", "duplicate", "delete", "lift", "-", "copy-look", "paste-look", "paste-look-all", "save-preset", "-", "palette", "keys"]),
    ("Clip", &["split", "split-all", "trim-start", "trim-end", "transition", "speed-dialog", "slow-motion", "ramp-beat", "-", "mute", "hide", "lock", "-", "detach", "reverse", "freeze", "silence", "scenes", "lift-to-overlay", "-", "react", "follow", "lips", "perform", "act", "stream", "cutout", "world", "lead", "through", "trail", "fill", "-", "nest", "unnest"]),
    ("Sequence", &["snap", "ripple", "-", "in", "out", "clear-range", "extract", "-", "add-video-track", "add-audio-track", "add-bus", "-", "clean-sound", "duck", "score", "loudness", "revoice", "stems", "record", "-", "zoom-in", "zoom-out", "fit"]),
    ("Color", &["space-color", "-", "grade-node", "grade-auto", "grade-white", "grade-track", "-", "grade-matte", "grade-off", "before-after", "scopes", "-", "grade-still", "grade-all", "grade-each"]),
    ("3D", &["space-3d", "-", "add-camera", "add-light", "-", "stand", "spread", "-", "view-camera", "view-free", "camera-here"]),
    ("Markers", &["marker", "prev-marker", "next-marker", "-", "beats"]),
    ("Text", &["add-title", "add-caption", "speech-captions", "captions", "style-all", "import-captions"]),
    ("Create", &["song", "beatcut", "sketch", "craft", "compose", "documentary", "recap", "images", "fill", "thumbnail", "-", "studio", "pages", "agent"]),
    ("Window", &["space-edit", "space-color", "space-effects", "space-3d", "space-audio", "space-text", "space-review", "-", "space-reset", "maximize", "fullscreen", "graph", "scopes", "-", "look"]),
];

/// A menu without the commands in `hidden`, and without lines that separate nothing.
pub fn shown(list: &[&'static str], hidden: impl Fn(&str) -> bool) -> Vec<&'static str> {
    let mut out: Vec<&'static str> = vec![];
    for id in list.iter().filter(|id| **id == "-" || !hidden(id)) {
        if *id != "-" || out.last().is_some_and(|last| *last != "-") {
            out.push(id);
        }
    }
    if out.last() == Some(&"-") {
        out.pop();
    }
    out
}

fn all() -> impl Iterator<Item = &'static Command> {
    COMMANDS.iter().flat_map(|(_, list)| list.iter())
}
pub fn find(id: &str) -> Option<&'static Command> {
    all().find(|c| c.id == id)
}

/// The chosen key set and the person's own keys.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Keymap {
    /// `"premiere"`, anything else for the usual keys.
    pub set: String,
    /// Command to keys, such as `"split": "S, Ctrl B"`. An empty text takes the keys away.
    pub own: BTreeMap<String, String>,
}

impl Keymap {
    fn keys(&self, c: &'static Command) -> Vec<String> {
        match self.own.get(c.id) {
            Some(own) => own.split(", ").map(tidy).filter(|k| !k.is_empty()).collect(),
            None if self.set == "premiere" => c.premiere.iter().map(|k| k.to_string()).collect(),
            None => c.usual.iter().map(|k| k.to_string()).collect(),
        }
    }
    /// What a pressed chord does. The person's own keys win over a set.
    pub fn command(&self, chord: &str) -> Option<&'static str> {
        let has = |c: &&'static Command| self.keys(c).iter().any(|k| k == chord);
        all()
            .filter(|c| self.own.contains_key(c.id))
            .find(has)
            .or_else(|| all().find(has))
            .map(|c| c.id)
    }
    /// All keys that really reach this command.
    pub fn shown(&self, id: &str) -> Vec<String> {
        let mut keys = find(id).map(|c| self.keys(c)).unwrap_or_default();
        keys.retain(|k| self.command(k) == Some(id));
        keys
    }
    /// `"Split at playhead (S)"`
    pub fn tip(&self, text: &str, id: &str) -> String {
        match self.shown(id).first() {
            Some(key) => format!("{text} ({})", key.replace(' ', "+")),
            None => text.into(),
        }
    }
}

/// `ctrl+shift+k` and `Shift Ctrl K` both become `Ctrl Shift K`.
pub fn tidy(chord: &str) -> String {
    let (mut ctrl, mut alt, mut shift, mut key) = (false, false, false, String::new());
    let chord = chord.trim();
    // A plus of its own is a key, not a separator.
    let (body, plus) = match chord.strip_suffix('+') {
        Some(rest) if rest.is_empty() || rest.ends_with([' ', '+']) => (rest, true),
        _ => (chord, false),
    };
    for part in body.split([' ', '+']).filter(|p| !p.is_empty()) {
        match part.to_lowercase().as_str() {
            "ctrl" | "control" | "cmd" | "meta" => ctrl = true,
            "alt" | "option" => alt = true,
            "shift" => shift = true,
            _ => {
                let mut letters = part.chars();
                key = letters
                    .next()
                    .map(|first| first.to_uppercase().chain(letters.flat_map(char::to_lowercase)).collect())
                    .unwrap_or_default();
            }
        }
    }
    if plus {
        key = "+".into();
    }
    if key.is_empty() { key } else { chord_of(&key, ctrl, alt, shift) }
}

fn chord_of(key: &str, ctrl: bool, alt: bool, shift: bool) -> String {
    let mut out = String::new();
    for (on, name) in [(ctrl, "Ctrl "), (alt, "Alt "), (shift, "Shift ")] {
        if on {
            out += name;
        }
    }
    out + key
}

/// The chord of a key event. Shift is only named where it does not already change the sign.
pub fn chord(key: &str, ctrl: bool, alt: bool, shift: bool) -> String {
    let name = match key {
        " " => "Space".into(),
        "Backspace" => "Delete".into(),
        _ => match key.strip_prefix("Arrow") {
            Some(way) => way.to_string(),
            None if key.chars().count() == 1 => key.to_uppercase(),
            None => key.to_string(),
        },
    };
    let sign = name.chars().count() == 1 && !name.chars().all(char::is_alphanumeric);
    chord_of(&name, ctrl, alt, shift && !sign)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeSet;

    #[test]
    fn menus_leave_out_what_does_not_work_here() {
        let list = ["a", "-", "b", "-", "c", "d", "-", "e"];
        let without = |gone: &'static [&'static str]| shown(&list, |id| gone.contains(&id));
        assert_eq!(without(&[]), list);
        assert_eq!(without(&["b"]), ["a", "-", "c", "d", "-", "e"]);
        assert_eq!(without(&["a", "e"]), ["b", "-", "c", "d"]);
        assert!(without(&["a", "b", "c", "d", "e"]).is_empty());
    }
    #[test]
    fn lists_agree() {
        let mut seen = BTreeSet::new();
        for c in all() {
            assert!(seen.insert(c.id), "{} is listed twice", c.id);
            for k in c.usual.iter().chain(c.premiere) {
                assert_eq!(&tidy(k), k, "{}", c.id);
            }
        }
        for id in MENUS.iter().flat_map(|(_, list)| list.iter()).filter(|id| **id != "-") {
            assert!(find(id).is_some(), "{id} is in a menu but not in the list");
        }
    }

    #[test]
    fn no_key_does_two_things() {
        for set in ["", "premiere"] {
            let map = Keymap { set: set.into(), ..Default::default() };
            for c in all() {
                assert_eq!(map.shown(c.id), map.keys(c), "{} in {set:?}", c.id);
            }
        }
    }

    #[test]
    fn sets_and_own_keys() {
        let mut map = Keymap::default();
        assert_eq!(map.command("S"), Some("split"));
        assert_eq!(map.tip("Undo last edit", "undo"), "Undo last edit (Ctrl+Z)");
        map.set = "premiere".into();
        assert_eq!(map.command("S"), Some("snap"));
        assert_eq!(map.command("Ctrl K"), Some("split"));
        map.own.insert("split".into(), "shift+s, S".into());
        assert_eq!(map.command("S"), Some("split"));
        assert_eq!(map.command("Shift S"), Some("split"));
        assert_eq!(map.command("Ctrl K"), None);
        assert!(map.shown("snap").is_empty(), "its key was taken");
        map.own.insert("split".into(), String::new());
        assert_eq!(map.command("S"), Some("snap"));
        assert_eq!(map.tip("Split", "split"), "Split");
    }

    #[test]
    fn events_become_chords() {
        assert_eq!(chord("k", true, false, true), "Ctrl Shift K");
        assert_eq!(chord("?", false, false, true), "?");
        assert_eq!(chord("ArrowLeft", false, false, true), "Shift Left");
        assert_eq!(chord("Backspace", false, false, false), "Delete");
        assert_eq!(chord("1", false, true, false), "Alt 1");
        assert_eq!(tidy("ctrl++"), "Ctrl +");
        assert_eq!(tidy("+"), "+");
        assert_eq!(tidy("shift+delete"), "Shift Delete");
    }
}
