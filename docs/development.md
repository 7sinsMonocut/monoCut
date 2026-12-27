# Development

## Modules

| Path | Responsibility |
| --- | --- |
| `src/project.rs` | Versioned portable document schema, stable asset and clip IDs, validation and safe archive paths.
| `src/agent.rs` | Project-level inspect, preview, transactional apply, revision checks, idempotent requests and batch undo. This core API is not connected to the editor UI yet.
| `web/project.ts` | Portable archive read/write, checksums and project validation.
| `src/timeline.rs` | Integer millisecond source intervals, playhead mapping, edit validation, bounded undo and redo |
| `src/settings.rs` | Defaults, validation, low-power policy and output dimensions |
| `src/app.rs` | Yew component state, shortcuts, event routing, playback and export plans |
| `src/view.rs`, `src/icons.rs` | Rust interface and SVG symbols |
| `src/browser.rs` | Typed wasm-bindgen interface to browser functions |
| `web/media.ts` | Local files, object URLs, thumbnails, native playback and cancellation |
| `web/export.ts` | Mediabunny and WebCodecs input, audio resampling, compositing and muxing |
| `web/save.ts` | Downloads, system sharing and Android document output |
| `web/style.css` | Grayscale theme tokens, responsive and touch layouts |
| `packaging/` | Android Activity, desktop launchers and offline web app |

The UI sends edits to the Rust editor. Each clip names a stable source index and a half-open interval in milliseconds. The end of one clip maps to the start of the next. Undo snapshots hold only metadata. A failed edit leaves history intact. A new successful edit discards redo history.

Playback uses one video element and schedules boundary checks only while playing. Project save packages each imported source once with the versioned timeline manifest and SHA-256 checksums. Opening validates the archive before rebuilding the editor state. Export snapshots source ranges, timed text cues and settings. Frame indices are computed on a single clock across cuts to limit drift. Text is drawn onto each output frame using the same project-relative cue times as the preview. Audio blocks are interleaved with video to respect encoder backpressure. Export does not redraw the timeline. Inputs and object URLs are released on finalization or project reset as appropriate.

## Development loop

Follow the root README for dependencies and initial build. The CLI and crate versions of wasm-bindgen must match. Keep both lockfiles. Run `npm run dev` for a local Vite server. Restart it after Rust changes or run `npm run wasm` separately. A production build replaces `dist/`.

```sh
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo clippy --target wasm32-unknown-unknown -- -D warnings
npm run build
npm test
node tests/mobile.mjs
npx playwright-core install webkit
node tests/mobile.mjs --webkit
```

Rust tests run without a browser via `cargo test`. End-to-end tests need Chrome, FFmpeg with libx264, and ffprobe. Set `CHROME_PATH` for a nonstandard executable in the desktop test. The mobile tests emulate screen size and touch in Chrome and WebKit. They do not certify a device or its media codecs. Verify exports on target devices before distributing a platform release.

To add an edit, extend `Edit`, handle validation and mutations in `Track::apply`, add a unit test, then connect a control in the view. For a new preference, add a serde default, validation and a control. Keep the Rust export plan and TypeScript Plan interface in sync.

## Packaging

Run these from the repository root after `npm run build`.

- **Desktop** — On Linux with NSIS, dpkg-deb and zip installed, run `packaging/desktop/build.sh`. The Debian package installs an application menu entry and a browser launcher. Windows installs into the current user profile. The macOS app contains a shell launcher and bundled HTML. These packages use the installed browser and ship no separate rendering engine.
- **Android** — Use a JDK, Android SDK, OpenSSL and zip. Set `ANDROID_HOME`, put JDK tools on PATH, then run `packaging/android/build.sh`. Defaults are platform `android-36.1` and build tools `36.0.0`. Override with `ANDROID_PLATFORM` and `ANDROID_BUILD_TOOLS`. The APK requests no network or broad storage permissions. A private local signing key and password are created in `.signing/` on first build. Back up that directory securely for future updates. Never commit or publish it. Independently signed builds cannot replace a differently signed installation.
- **iOS and web** — Serve only `dist/site/` from a static HTTPS origin. The manifest and service worker are relative to the site directory. Cache invalidation uses a build hash. The Home Screen version requires no App Store certificate. `npm run build` also refreshes the generated `docs/index.html` and its assets, which GitHub Pages publishes from `main` `/docs`.
- **Offline iOS project** — Run `packaging/ios/build.sh` and open the extracted project in Xcode on macOS. [Signing and testing](../packaging/ios/README.md) require Apple tools.
- **Offline file** — `dist/monoCut.html` is self-contained. Keep generated packages out of the source tree and upload selected files as release assets.

## Regenerate the sample

The procedural sample is original. From the repository root, using a POSIX shell and FFmpeg with libx264, run

```sh
mkdir -p target
rustc -O scripts/stillwater.rs -o target/stillwater
target/stillwater | ffmpeg -f rawvideo -pix_fmt gray -s 960x540 -r 24 -i - -c:v libx264 -crf 23 -pix_fmt yuv420p -movflags faststart web/stillwater.mp4
ffmpeg -i web/stillwater.mp4 -frames:v 1 -q:v 2 web/poster.jpg
```
