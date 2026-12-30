# Development

## Modules

| Path | Responsibility |
| --- | --- |
| `src/project.rs` | Versioned portable document schema, stable IDs, validation and safe archive paths |
| `src/timeline.rs`, `src/follow.rs` | Primary track edits in integer milliseconds, and keeping other tracks beside their picture |
| `src/history.rs` | Undo and redo for the whole document, stored as differences |
| `src/app.rs`, `src/commands.rs` | Component state, event routing, commands, clipboard and export plans |
| `src/view.rs`, `src/timeline_view.rs`, `src/icons.rs` | Interface and SVG symbols |
| `src/subtitle.rs`, `src/manga.rs`, `src/agent.rs`, `src/plugins.rs` | Captions, manga records, reviewed batches, optional modules |
| `web/draw.ts`, `web/fx.ts`, `web/text.ts` | The only compositor. Preview and export both call `Renderer.render`. Pixel effects use WebGL2 |
| `web/look.ts` | Every animatable setting with its default and limits, keyframes and easing |
| `web/audio.ts`, `web/dsp.ts` | Sound processing shared by preview and export, loudness, silence, beats and scene cuts |
| `web/vowels.ts`, `web/lips.ts`, `web/face.ts` | Lip sync. `vowels.ts` measures a voice, `lips.ts` writes keyframes, `face.ts` draws mouths and picks pictures from `mouthOpen`, `mouthWide` and `blink` |
| `web/graph.ts` | Motion graph. A key may carry two handles (`Handles` in `look.ts`), which `src/warp.rs` reads as well |
| `web/smear.ts` | Motion blur of flat items in one shader pass. Items in space are averaged in `Space.shoot` in `scene.ts` |
| `web/sketch.ts`, `web/flipbook.ts` | Drawing by hand. A film in `look.f` holds pictures, a picture holds strokes with packed points. `sketch.ts` draws them and has the paint bucket, `flipbook.ts` is the surface and the strip |
| `web/before.ts` | Before and after. A second `Renderer` draws the same moment from looks without colors and effects |
| `web/mixer.ts`, `web/tone.ts` | Mixer of the Audio workspace, equalizer curve, dynamics and ready-made sounds. A channel is a look too, on timeline time |
| `web/monitor.ts`, `web/export.ts` | Live playback, and encoding through Mediabunny and WebCodecs |
| `web/inspector.ts`, `web/shelf.ts`, `web/gizmo.ts`, `web/palette.ts` | Settings, left-hand tabs, handles on the preview, command search |
| `web/recap.ts`, `web/strip.ts`, `web/story.ts` | Manga recap window, panel finding, prompt and answer checking |
| `web/documentary.ts`, `web/tale.ts` | Documentary window. `tale.ts` is plain: it reads the script, finds the parts that stayed the same and plans camera moves. Script and pictures are kept in `layers.tale` |
| `web/narrate.ts` | What the recap and the documentary share: one sound for each line, read, recorded or split, and music below them |
| `web/song.ts`, `web/lyrics.ts` | Music video window and lyric timing |
| `web/compose.ts`, `web/hear.ts` | Song maker window (`REMAKES` lists the styles) and listening for words |
| `web/nodes.ts`, `web/gradefx.ts` | Grade settings inside a look, and the shaders that draw them |
| `web/grade.ts`, `web/stills.ts`, `web/match.ts` | Color page, gallery, automatic balance and matching |
| `web/tables.ts` | Color tables as text for projects, and the ones that presets and stills keep in this browser |
| `web/space.ts` | Places, parents and the 3D camera as plain maths. One unit is a hundredth of the frame height |
| `web/scene.ts`, `web/solids.ts`, `web/trace.ts`, `web/models.ts` | The 3D renderer (three.js), its objects, letters from any font and 3D files |
| `web/workshop.ts`, `web/shelf3d.ts`, `web/inspector3d.ts` | Free view, handles and keys, the 3D library and the 3D settings |
| `src/warp.rs`, `web/warp.ts`, `web/shapes.ts` | Speed ramps. Both languages compute the same lengths; the unit tests share their numbers |
| `web/slow.ts`, `web/bake.ts`, `companion/smooth.py` | Speed window, reverse and slow motion. `bake.ts` writes a changed copy of a video, `smooth.py` runs RIFE |
| `web/puppet.ts` | Controls every avatar shares (head, eyes, moods, arms), what it does by itself, `POSES`, which hold, and `GESTURES`: one entry is one card and one key while live |
| `web/avatar.ts`, `web/characters.ts` | VRM characters posed from those controls with swinging hair, and their tab and settings |
| `web/doll.ts` | Characters drawn by monoCut. `FRONT`, `BACK`, `EYES`, `TOPS`, `BOTTOMS`, `HEADWEAR` and `FACEWEAR` hold one entry per part. A part draws with a `Pen`, whose points have a depth, so it turns with the head |
| `web/host.ts` | The figure in a suit with a picture as its head. It is a `doll` layer whose `dollBody` is set, reads the same `Body` as every avatar and has its own proportions in `stageOf`. `dollPic` and `dollPhoto` name media of the project; a video head is loaded under the layer's id with `CUT`, as masks are |
| `web/live.ts`, `web/webcam.ts`, `web/mimic.ts` | Live control. One entry in `SOURCES` gives settings for each moment; `live.ts` turns them into keyframes. `mimic.ts` is the plain maths from a tracked face |
| `web/actor.ts`, `web/act.ts` | Acting from captions. `actor.ts` is plain text work: word rules for moods (`FEELINGS`) and gestures (`MOVES`), the instructions for an AI and the reading of its answer. `act.ts` is the window and writes the keyframes |
| `web/stream.ts` | The avatar in a window of its own for streaming programs. It draws a copy of the layer with its own `Renderer` and clock. `Player` moves the copy and keeps only the last 1.5 seconds of keys |
| `web/packs.ts` | Extra parts for the browser: fixed address, size and checksum, downloaded only after a yes |
| `web/track.ts` | Following a part of a video |
| `web/check.ts`, `web/scopes.ts`, `web/thumbnail.ts` | Finished-file check, color scopes, thumbnails |
| `web/settings.ts` | The settings list (`SETTINGS`), its JSON text with comments, and the window |
| `web/desktop.ts` | Opened and saved files of the desktop program |
| `web/glass.ts`, `web/glass.css` | The liquid glass look. `:where(:root[data-look])` keeps each rule as weak as the one it replaces, so the usual look stays the base. `glass.ts` switches it and makes the lenses. `LOOK=glass` runs any browser check in this look |
| `web/extensions.ts` | Extensions tab. The catalogue itself is `companion/extensions.py` and one JSON file per model |
| `web/cutout.ts`, `web/images.ts`, `web/stems.ts`, `web/revoice.ts` | Windows for background removal, pictures, separated sound and changed voices. The models run in `companion` modules with the same names |
| `web/drawing.ts`, `web/drawings.ts` | Drawings: a list of lines, colors and steps (`Step`), read from top to bottom. The first file draws, the second is the panel and the ready-made ones |
| `web/nle/` | Projects of other editors. `prproj.ts`, `aep.ts` and `drp.ts` read a file into the plain description in `model.ts`, `build.ts` turns that into a timeline, `fxmap.ts` says which of our effects stands for which of theirs. `rifx.ts` and `cos.ts` know the file format of After Effects, `vectors.ts` its shape layers. `formula.ts` is the interpreter for expressions, with a fixed list of what they may use, and `express.ts` what they see of the project. For DaVinci Resolve, `packed.ts` unpacks the binary blocks, `davinci.ts` says what the settings of an item mean, `drx.ts` reads grades, `graderules.ts` puts them on our color nodes and `fusion.ts` reads the tables of compositions without running them. `exchanged.ts` picks the reader for a timeline in an exchange format: `fcpxml.ts`, `xmeml.ts`, `otio.ts` or `edl.ts`, with what they share in `exchange.ts` and Apple's effects in `applefx.ts`. They read twice, because sizes, lengths and timecodes (`web/timecode.ts`) are only known once the media is chosen. `recipes.ts` turns presets into looks and `letters.ts` reads the text animators of After Effects. `templates.ts` opens templates, whose graphics `web/templates.ts` puts into the open project as a nest. Project files come from strangers: never run anything in them, and never trust a size or a number |
| `web/stylize.ts`, `web/shade.ts`, `web/stack.ts` | Stacked effects. One entry in `EFFECTS` is a name, its settings and a few lines of shader; sliders, keyframes, checks and the library card follow from it. `shade.ts` runs them, `stack.ts` is the panel |
| `web/moves.ts`, `web/letters.ts`, `web/animate.ts` | Animations. One entry in `ENTER` or `LOOP` moves a whole item, one in `LETTERS` or `SWINGS` moves pieces of text. `animate.ts` is the tab and the panel |
| `web/animator.ts`, `web/animators.ts` | Letter animators (`look.a`): the first file works out every letter at a moment, the second is the panel and the ready-made ones. Formulas run in the interpreter of `web/nle/formula.ts` only |
| `web/titles.ts` | Text styles, one entry each in `STYLES`. The card draws the real thing |
| `web/sfx.ts`, `web/soundfx.ts` | Sound effects, one recipe each in `SFX`. A sound is a normal audio file whose settings stay in its look, so it can be made again |
| `web/presets.ts` | Own presets. A new setting belongs to a part of a preset through its group |
| `web/edits.ts` | Effects made for fast edits, part of `EFFECTS`, with the ready-made shakes and finishes. Shaders know `since`, the seconds since the item began, and `left`, until it ends |
| `web/overlays.ts` | Light overlays, part of `BACKDROPS`. Each adds light to black |
| `web/grades.ts` | Ready-made grades of the Color page |
| `web/backdrop.ts` | Drawn backgrounds, one entry each in `BACKDROPS`, as layers of the kind `scene` |
| `web/art.ts` | The pictures that come with monoCut (`web/art/*.webp`): sample scenes for the cards, ready-made heads and the photo suit. They were made with an image generator. `dollPic` and `dollPhoto` can name them in place of a file of the project; exports and cards wait for `artReady` |
| `web/gallery.ts` | Library cards that draw the real effect, moving under the pointer, and the search field |
| `web/fill.ts` | Filling an area: the area tool's window, the cropped question for the model, matching colors at the border, the layer that comes out. The model side is `Around` in `companion/images.py`, which holds everything outside the area |
| `web/react.ts` | Keyframes made from the bass of a song |
| `web/project.ts`, `web/autosave.ts`, `web/save.ts` | Archives and checksums, the copy kept on the device, downloads |
| `packaging/` | Android Activity, desktop launchers and offline web app |

TypeScript sends events to Rust with `emit(type, data)` from `web/bus.ts`, handled in `App::host`. Rust calls TypeScript with `browser::action(name, context)`, handled in `web/actions.ts` or by a module that registers itself in `extra`.

Every change goes through `App::update`, which compares the document before and after and records one undo step. A slider drag counts as one step. A failed edit leaves the document and history as they were.

To add a setting, add a line to `PROPS` in `web/look.ts` and use it in the compositor or the sound chain. The inspector, keyframes, undo, saving and export then follow from that. Values at their default are not stored, so older projects stay valid. The schema version is still 1.

To add a preference, push an entry to `SETTINGS`. It then appears in the window, in the JSON text and in search. To add a model, add a JSON file to `companion/extensions`. A new kind of model needs an engine: a module in `companion` with `ready()`, `prepare()` and `job()`, listed in `ENGINES`.

`strip.ts`, `story.ts`, `lyrics.ts` and `dsp.ts` import nothing at run time, so Node tests them directly.

## Development loop

Follow the root README for dependencies and initial build. The CLI and crate versions of wasm-bindgen must match. Keep both lockfiles. Run `npm run dev` for a local Vite server. Restart it after Rust changes or run `npm run wasm` separately. A production build replaces `dist/`.

```sh
cargo clippy --target wasm32-unknown-unknown
npm run build
npm test
node tests/run.mjs look sound            # only these
SHOTS=/some/folder node tests/run.mjs    # keep screenshots
```

`tests/run.mjs` runs the browser tests side by side, at most four at once. They need a completed build in `dist/`, Chrome, FFmpeg with libx264, and ffprobe. Set `CHROME_PATH` for another executable. Tests decode the exported files and compare pixels and sound levels, and fail on any page error or network request. The phone test only imitates a phone in Chrome. It does not certify a device or its codecs.

To add an edit, extend `Edit`, handle validation and mutations in `Track::apply`, add a unit test, then connect a control in the view. For a new preference, add a serde default, validation and a control. Keep the Rust export plan and TypeScript Plan interface in sync.

## Packaging

Run these from the repository root after `npm run build`.

- **Desktop** — `desktop/` is a small Rust program around `dist/monoCut.html`, a Cargo project of its own because the editor itself is WebAssembly. `src/main.rs` has the window, `src/page.rs` what the page may read, `src/save.rs` and `src/files.rs` saving, `src/engine.rs` videos made with `ffmpeg`, `src/reader.rs` copies of files that the page cannot read. `web/desktop.ts` and `web/native.ts` are the side of the page. `packaging/desktop/build.sh` makes the installer of the system it runs on. `monocut --check result.json` makes a project, exports it and writes what the engine can do. The workflow `.github/workflows/desktop.yml` builds for Windows, macOS and Linux, installs each package on a fresh machine and runs that check.
- **Android** — Use a JDK, Android SDK, OpenSSL and zip. Set `ANDROID_HOME`, put JDK tools on PATH, then run `packaging/android/build.sh`. Defaults are platform `android-36.1` and build tools `36.0.0`. Override with `ANDROID_PLATFORM` and `ANDROID_BUILD_TOOLS`. The APK requests no network or broad storage permissions. A private local signing key and password are created in `.signing/` on first build. Back up that directory securely for future updates. Never commit or publish it. Independently signed builds cannot replace a differently signed installation.
- **iOS and web** — Serve only `dist/site/` from a static HTTPS origin. The manifest and service worker are relative to the site directory. Cache invalidation uses a build hash. The Home Screen version requires no App Store certificate. `npm run build` also refreshes the generated `docs/index.html` and its assets, which GitHub Pages publishes from `main` `/docs`.
- **Offline iOS project** — Run `packaging/ios/build.sh` and open the extracted project in Xcode on macOS. [Signing and testing](../packaging/ios/README.md) require Apple tools.
- **Offline file** — `dist/monoCut.html` is self-contained. Keep generated packages out of the source tree and upload selected files as release assets.
