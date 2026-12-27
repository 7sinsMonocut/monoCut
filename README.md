# monoCut

A local video editor with a primary timeline, video overlays, narration and caption tracks. Rust handles the timeline, edit history, settings and interface. WebAssembly runs the same editor on desktop and mobile. Video and audio stay on the device.

[Download Studio preview](https://github.com/milfyfk/monoCut/releases/tag/v0.7.1-preview.1) · [Download latest stable release](https://github.com/milfyfk/monoCut/releases/latest) · [Current release page](https://github.com/milfyfk/monoCut/releases) · [Studio guide](docs/studio.md) · [Editing guide](docs/editing.md) · [Build and architecture](docs/development.md) · [Release plan](docs/roadmap.md) · [Workflow modules](docs/planning/media-modules.md)

![monoCut editor](docs/editor.png)

## Install

| Platform | Package | How to start |
| --- | --- | --- |
| Android | `monoCut.apk` | Open the APK with the system installer. It uses Android System WebView and system file pickers. |
| Windows | `monoCut-Setup.exe` | Run the per-user installer. Launch monoCut from Start. It uses Edge when available. |
| Linux | `monoCut.deb` | On Debian or Ubuntu run `sudo apt install ./monoCut.deb`. Launch monoCut from Applications. Other distributions can open the HTML edition. |
| macOS | `monoCut-macOS.zip` | Extract and move monoCut.app to Applications. This unsigned launcher opens the offline editor in the default browser. Use the HTML edition if Gatekeeper blocks it. |
| iPhone and iPad | [Home Screen app](https://milfyfk.github.io/monoCut/) | Open in Safari, choose Share → Add to Home Screen and enable Open as Web App if offered. Open once online to cache the editor. |
| Desktop browser | `monoCut.html` | Open the downloaded file in a recent Chrome or Edge. No server is needed. |

The installers use the browser engine already provided by each operating system, so monoCut does not bundle another browser. This helps keep downloads small; it does not make encoding inherently use less CPU or memory. Windows and macOS packages are currently unsigned, so the OS may show its standard first-run publisher prompt. Android installs are signed with the project’s local key. The iPhone and iPad web app depends on GitHub Pages, which is currently unavailable. If the website is unavailable, the [offline Xcode project](packaging/ios/README.md) offers another route for developers with a Mac. It requires signing and device testing. There is no App Store or IPA distribution.

For a Linux user install from a checkout, run `npm run build` and then `sh packaging/desktop/install-user.sh`. Repeating the install replaces the offline build and preserves your browser profile. Reopen monoCut from Applications to pick up changes.

The **Studio preview** adds video layers, multitrack sound, keyframed panel compositions, caption styles, embedded fonts and visualizers. For desktop OCR, speech, online chapter import and the review-only MCP bridge, download `monoCut-Local-Tools.zip` and follow the [Local Tools guide](companion/README.md). Speech models are optional and installed separately. The mobile and HTML editions support local CBZ/ZIP chapter imports and work without a helper.

## First cut

1. Click **Import** (or drop image and video files into the editor). Imported media appears in the timeline by default. Still images hold for five seconds; trim the clip with the timeline handles.
2. Drag across the time ruler, press **Split**, select a section and press **Delete**. Undo restores it.
3. Use **In** and **Out** for precise source times. Use the arrows to move clips.
4. Name the project at the top. Choose **Export**, select a format, start encoding and download the result. On supported devices use **Share or save**.

### Start and manage projects

monoCut opens in the **Project Manager**. Enter a name and choose **Create project**, or choose **Browse projects** to open a portable `.monocut` file. Recent project names are kept on this device; browser security requires you to locate the file again when reopening one. From the editor, **Projects** returns to the manager, and **Continue current edit** returns without clearing the edit in memory.

Choose **Save** to package the timeline and imported media into one portable `.monocut` file. **Open** restores that project. Starting a new project asks before clearing an edit that already has content. Project contents stay on the device while saving and opening. Keep the archive to reopen the edit or share it with someone else.

## Older hardware

Turn on **Low power** in Settings or Export. It reduces playhead updates, prefers VP8 for WebM and limits encoding to 854 pixels on the long side, 24 fps and 1 Mbps. A 16∶9 export then processes about 9.8 million output pixels per second, compared with 27.6 million at the normal 720p30 limit. These are pixel counts, not measured speedups.

Preview uses one primary video element and creates additional players only for layers that are currently active. Exports decode selected ranges, reuse canvases and process audio in quarter-second blocks. Regular downloads keep compressed output in memory. **Studio → Export to disk** streams it directly to a file in browsers with a save picker. Use short clips and lower-resolution sources on older phones. A browser or WebView makes one editor build portable across these systems, while actual speed depends on the device’s codecs, thermal limits and memory. A native wrapper alone would not reduce that work.

## Compatibility and scope

Export requires WebCodecs with working decoders and encoders. A browser may play a file it cannot encode. Try H.264 MP4 sources and WebM output, or MP4 on Apple devices. Use a current OS browser or WebView. Video containers and codecs depend on the browser and operating system; MP4, WebM, MOV and MKV files are accepted, but an accepted file may still contain an unsupported codec. Still images include common browser supported formats such as JPEG, PNG and WebP. Audio recordings and video layers can be added in Studio. The editor supports straight cuts, a primary track, video overlays, mixed audio, per-clip audio mute, timed title and subtitle cues, SRT/WebVTT import and export, and direct timeline trim handles. The Studio preview also includes portable project files and local Agent Control with review, batch apply and undo. Agent Control is disabled until enabled in Settings. Full transition stacks and background rendering remain on the roadmap.

## Build from source

Install Rust stable, Node.js 22.12+ with npm, and Python 3. From the project root run

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.131 --locked
npm ci
npm run build
```

Open `dist/monoCut.html`. See the [development guide](docs/development.md) for tests, packaging, architecture and the original sample generator.

## License

[MIT](LICENSE) for monoCut, including the sample. Dependency licenses remain in effect. The HTML distribution includes notices and the source location for the unmodified MPL-2.0 [Mediabunny](https://github.com/Vanilagy/mediabunny) media toolkit.
