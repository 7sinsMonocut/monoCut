# monoCut

A video editor that runs entirely on your own device. Cut and layer video, pictures, titles, shapes and sound, grade color, animate anything with keyframes, and export. Rust handles the timeline, history and interface. WebAssembly runs the same editor on desktop and mobile. Nothing is uploaded.

[Open in the browser](https://7sinsmonocut.github.io/monoCut/) · [Download the 0.10.0 preview](https://github.com/7sinsMonocut/monoCut/releases/tag/v0.10.0-preview.1) · [Set up AI tools](docs/ai-tools.md) · [All releases](https://github.com/7sinsMonocut/monoCut/releases) · [Studio guide](docs/studio.md) · [Editing guide](docs/editing.md) · [Build and architecture](docs/development.md) · [Release plan](docs/roadmap.md) · [Workflow modules](docs/planning/media-modules.md)

![monoCut editor](docs/editor.png)

## Install

| Platform | Package | How to start |
| --- | --- | --- |
| Windows | `monoCut-Setup.exe` | Open it and click through the installer. It needs no administrator. monoCut is then in Start and, if you like, on the desktop. |
| Android | `monoCut.apk` | Open the file on the phone and allow the installation. |
| macOS | [the website](https://7sinsmonocut.github.io/monoCut/) or `monoCut.html` | Open it in Chrome or Edge. A program for the Mac is written but has not been built on one yet. |
| Linux | `monoCut.deb` | On Debian or Ubuntu double-click it or run `sudo apt install ./monoCut.deb`. Other distributions can use the HTML edition. |
| iPhone and iPad | [Home Screen app](https://7sinsmonocut.github.io/monoCut/) | Open in Safari, choose Share → Add to Home Screen and enable Open as Web App if offered. Open once online to cache the editor. |
| Desktop browser | `monoCut.html` | Open the downloaded file in a recent Chrome or Edge. No server is needed. |

The desktop editions are a program written in Rust with a window of its own. They open `.monocut` files with a double click, save to your Downloads folder and work without a browser and without internet. The page inside is shown by the web engine of the system: WebView2 on Windows, WebKit on Linux. That keeps the download below 10 MB. On Linux some features depend on what WebKit offers there.

Coming from 0.9.0 or older? Those versions ran in a browser window and kept autosaved projects there. Save them as `.monocut` files first, or open them with “monoCut (older projects)” in the Start menu, or on Linux with a right click on the icon.

For a Linux user install from a checkout, run `npm run build` and then `sh packaging/desktop/install-user.sh`. Repeating the install replaces the offline build and preserves your browser profile. Reopen monoCut from Applications to pick up changes.

**Version 0.10.0 is a preview.** It is tested on Linux. The Windows and Ubuntu installers are installed, started and used to make a video on test machines before each release, but have not been tried by many people yet. The Android and iOS packages have not been tried on real devices. The website always has the newest build from `main`, so it can be ahead of the downloads.

Captions from speech, removed backgrounds, separated voices and other AI tools are optional and run on your own computer. In the desktop program choose **Extensions → Set up AI tools…**; the [guide](docs/ai-tools.md) shows every step. The [Local Tools guide](companion/README.md) has the details, also for OCR, online chapter import and the review-only MCP bridge.

## First cut

1. Choose **Create project**, then **Import** or drop files into the window. Videos and pictures join the main track, music and recordings go to a sound track.
2. Drag the ends of a clip to trim it. Press **S** to split at the playhead and **Delete** to remove a piece. **Ctrl Z** undoes anything.
3. Select a clip to see its settings on the right. Click the empty timeline or press **Esc** to change the whole video instead.
4. Add titles, shapes, effects and transitions from the tabs on the left. Hover or tap to preview, click to add.
5. Choose **Export**, pick a format and download the result.

Press **Ctrl K** to find any command by typing part of its name.

## What it does

- **Timeline** — Unlimited video, title and sound tracks, ripple and roll trims, slip, markers, in and out marks, snapping, copy and paste of clips or only their effects, full undo.
- **Picture** — Position, crop, speed ramps, smooth slow motion, reverse, freeze, 17 blend modes, masks with feathering, chroma key, several masks with curved lines, track mattes, layers inside a layer, adjustment layers, motion parents, shapes and drawn paths. Drawings with groups, gradients, dashes, lines that draw themselves and repeats.
- **Pictures by AI, on your computer** — Make pictures and cut-out objects from words, remove things from a shot, put something there, extend a picture past its edges, take a character off its background.
- **Effects and backgrounds** — 97 effects to stack, reorder and animate on clips, layers, text or the whole video, 14 ready-made shakes, an effect maker for your own, 36 moving backgrounds and 36 light overlays drawn on your device, and 28 ready-made grades.
- **Animations and text styles** — Ways to come in, leave and keep moving that survive trimming, text that moves letter by letter with animators you can build yourself, and over 30 text styles.
- **Sound effects** — 82 sounds made on your device, each with length, pitch, character and room to change.
- **Your own presets** — Save effects, colors, animation, text style or sound settings and use them in every project. Presets of Premiere Pro (`.prfpset`) and After Effects (`.ffx`) can be imported too, and templates: `.mogrt`, Fusion `.setting` and `.drfx`, Resolve grades (`.drx`).
- **Plug-ins** — Shader plug-ins work as real effects and transitions with sliders and keyframes: ISF (`.fs`), DaVinci Resolve DCTL (`.dctl`), GL Transitions (`.glsl`) and Shadertoy code. For compiled plug-ins, monoCut names its closest effect.
- **Color** — A grading page with nodes, primary and log wheels, RGB and hue curves, color selection, tracked windows, stills with matching, camera log profiles, `.cube` LUTs, relighting, waveform, parade, vectorscope and histogram.
- **3D** — Objects, 3D text and 3D files, lights and shadows, a camera with lens, focus and ready-made moves, and a free view with move, turn and size handles.
- **Motion** — Keyframes with seven kinds of easing on every numeric setting, 43 transitions, animated titles. Flow cuts run one camera move through a cut, let the next character enter before its shot, or keep only the light.
- **Sound** — A mixer with buses, meters and loudness, a graphic equalizer, compressor, gate, de-esser, room, echo and tape, noise, hum, click and echo removal, steady volume, volume and pan curves, fades, pitch-safe speed, ducking under speech, music for every scene, −14 LUFS matching, beat markers, silence removal, voice-over recording. With Local Tools a recording or song can get another voice, also your own, learned from some minutes of recording.
- **Recorder** — Screen, windows, cameras, pictures, words and sound in scenes, with a mixer, live zoom, drawing, hidden areas, instant replay, markers and a sound track for every channel. A recording that is cut off can be rescued. With Local Tools it can also stream live. [How it works](docs/editing.md#recorder)
- **Lip sync** — A drawn mouth or a set of pictures speaks with any voice, blinks and breathes. No model needed.
- **Drawing by hand** — Frame-by-frame animation on the preview with pens, fills and the pictures before shining through
- **Avatars** — A figure in a suit whose head is your own picture or video, for videos without showing your face, with poses, gestures and small movements. The suit comes as photos or drawn, with ready-made heads to start from. VTuber characters on the timeline, designed in monoCut from hair, eyes, clothes and colors, made from one picture on a PC with a strong graphics card, or brought in as VRM files, with gestures, moods, lip sync and swinging hair. Steer them live with the mouse, a webcam, keys and your voice, or let them act out the captions, and get keyframes. A window of their own on one color works with OBS.
- **Realistic people** — Eight people with skin that glows from light below it, wet eyes and tens of thousands of single hairs, drawn live in the browser. They speak, blink, feel, gesture and pose with the same controls as every other avatar. Hair, skin, eyes and clothes can be changed.
- **Captions** — Written from speech on your own computer, SRT, WebVTT, ASS and LRC, styles and karaoke.
- **Documentary** — A script, pictures and a voice become a film with chapters, names, places, quotations and sources. [How it works](docs/studio.md#documentary)
- **Manga recap** — Pages to panels to narration to an edited video, with thumbnail and upload text. [How it works](docs/studio.md#manga-recap)
- **Music video** — Song, lyrics and cover art to a lyric video. [How it works](docs/studio.md#music-video)
- **Another world** — Take a character out of its shot and put it in a new place, in the same light and colors. [How it works](docs/editing.md#another-world)
- **Beat edit** — A song and some clips become a fast edit on the beat, in which every shot leads into the next. [How it works](docs/editing.md#beat-edit)
- **Projects of Premiere Pro, After Effects, DaVinci Resolve and Final Cut Pro** — Open a `.prproj`, `.aep`, `.drp`, `.drt` or `.fcpxml` with its cuts, keyframes, effects, colors, masks, titles, shape layers, cameras, parents and expressions. monoCut rebuilds them with its own effects and lists what is only close and what is missing. Timelines in `.xml`, `.otio` and `.edl` open too. [How it works](docs/editing.md#projects-of-other-editors)
- **Export** — MP4, WebM, GIF, WAV and PNG stills, plus a check of the finished file for loudness, silence, black and frozen pictures.

### Start and manage projects

monoCut opens in the **Project Manager**. Enter a name and choose **Create project**, or choose **Browse projects** to open a portable `.monocut` file or a project of Premiere Pro or After Effects. Your work is also kept on this device as you edit, so a closed tab or a crash does not lose it. From the editor, **Projects** returns to the manager, and **Continue current edit** returns without clearing the edit in memory.

Choose **Save** to package the timeline and imported media into one portable `.monocut` file. **Open** restores that project. Starting a new project asks before clearing an edit that already has content. Project contents stay on the device while saving and opening. Keep the archive to reopen the edit or share it with someone else.

## Older hardware

Turn on **Low power** in Settings or Export. It reduces playhead updates, prefers VP8 for WebM and limits encoding to 854 pixels on the long side, 24 fps and 1 Mbps. A 16∶9 export then processes about 9.8 million output pixels per second, compared with 27.6 million at the normal 720p30 limit. These are pixel counts, not measured speedups.

Preview uses one primary video element and creates additional players only for layers that are currently active. Exports decode selected ranges, reuse canvases and process audio in quarter-second blocks. Regular downloads keep compressed output in memory. **Studio → Export to disk** streams it directly to a file in browsers with a save picker. Use short clips and lower-resolution sources on older phones. A browser or WebView makes one editor build portable across these systems, while actual speed depends on the device’s codecs, thermal limits and memory. A native wrapper alone would not reduce that work.

## Compatibility and scope

Export requires WebCodecs with working decoders and encoders. A browser may play a file it cannot encode. Try H.264 MP4 sources and WebM output, or MP4 on Apple devices. Use a current OS browser or WebView. Video containers and codecs depend on the browser and operating system; MP4, WebM, MOV and MKV files are accepted, but an accepted file may still contain an unsupported codec. Still images include common browser supported formats such as JPEG, PNG and WebP. Agent Control and online chapter search stay off until you enable them in Settings.

Stabilization, multicamera editing and background rendering are not built yet. Windows, macOS, Android and iOS have not been checked on real devices for this version. See the [release plan](docs/roadmap.md).

## Build from source

Install Rust stable, Node.js 22.12+ with npm, and Python 3. From the project root run

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.131 --locked
npm ci
npm run build
```

Open `dist/monoCut.html`. See the [development guide](docs/development.md) for tests, packaging and architecture.

## Credits

The realistic people stand on two open projects:

- [Humanoit](https://github.com/azakhary/humanoit) by Avetis Zakharyan and contributors (MIT) — how light spreads in skin, and the fine surface of skin. The license is in [LICENSES/humanoit.txt](LICENSES/humanoit.txt).
- [GNM](https://github.com/google/GNM) by Google (Apache-2.0) — the shape of the body, its joints, its faces and their movements, changed for monoCut. The license is in [LICENSES/gnm.txt](LICENSES/gnm.txt).

Hair, clothes, shoes, eyes, poses and gestures are monoCut's own.

## License

[MIT](LICENSE) for monoCut. Dependency licenses remain in effect. The HTML distribution includes notices and the source location for the unmodified MPL-2.0 [Mediabunny](https://github.com/Vanilagy/mediabunny) media toolkit and its AAC encoder, which contains LGPL-2.1 FFmpeg code.
