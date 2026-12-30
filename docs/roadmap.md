# monoCut release plan

The current release is the [0.10.0 preview](https://github.com/7sinsMonocut/monoCut/releases/tag/v0.10.0-preview.1).

| Area | Works in 0.10.0 | Not built yet |
| --- | --- | --- |
| Timeline | Any number of tracks, ripple, roll, slip, ranges, markers, nests made of any layers, whole-document undo, autosave | Opening a nest in its own timeline, multicamera, sync by sound, grouping, source monitor, bins |
| Picture | Shapes, paths, masks, mattes, blend modes, chroma key, background removal and filling of areas by model, adjustment layers, motion parents, motion blur | Combining several masks, stabilization |
| 3D | Objects, 3D text and files, lights, shadows, camera with lens and focus, ready-made moves, free view with handles | Editing single points of a mesh, bones, particles |
| Motion | Keyframes with easing on every number, motion graph with handles and speed view, own presets, animated titles, transitions, movement from the bass of a song, speed ramps, reverse, smooth slow motion by model | Motion paths |
| Color | Nodes, wheels, hue curves, color selection, tracked windows, stills and matching, before and after view, LUTs, relighting, scopes | Parallel nodes, group grades, 10-bit export |
| Sound | Mixer with buses, graphic EQ, compressor, gate, de-esser, echo, reverb, tape and vinyl sound, ducking, loudness, beats, silence removal, recording, pitch-safe speed | Sends, noise reduction by model |
| Characters | Drawing by hand frame by frame, lip sync for drawn mouths and sets of pictures, drawn and VRM avatars, avatars from one picture, gestures and moods, live control with mouse and webcam, acting from captions, a window for streaming programs | Several drawing layers in one film |
| Captions | SRT, WebVTT, ASS, LRC, styles, karaoke | Word-by-word editing, SBV |
| Documentary | Script with chapters, names, places, sources and quotations, pictures from files or a model, narration, moving stills, credits | Maps, archive search inside monoCut |
| Manga recap | Panel finding, strip joining, AI hand-off with checks, takes, captions, thumbnails | Non-rectangular panel finding, online source checks |
| Music video | Tags, tapped or imported lyric times, sound styles, layouts, sound pictures as layers, song writing and remakes on your own computer | Remaking only part of a song |
| Tracking | Color windows follow an object, items follow something in the video | Faces and people |
| Library | Built-in effects, titles and shapes, installable models | Installable effect packs |
| Platforms | Linux, tested. Windows and Ubuntu installers, tested on machines of GitHub. Setup of the AI tools from inside the program | macOS, Android and iOS on real devices |

Local Tools: transcription was tried with 0.10.0 on Linux, forced alignment and OCR were not.

## Planned for later: video from words

Models that make moving pictures need far more graphics memory and time than most home computers have. monoCut will add them as optional extensions once a good one runs on common hardware. Until then the way to a moving scene is a made picture, taken apart into layers and moved with keyframes, the 3D camera or the music.

## Release gates

- Check the repository, the website and every download of a release from a signed-out session. For the 0.8.0 preview all of them worked.
- Exercise installation and editing on each OS. Apple signing and distribution require a Mac and signing credentials.
- Compare output and memory use on older physical devices. Keep unverified builds labeled as previews.

[Studio guide](studio.md) · [Local Tools](../companion/README.md) · [Project and agent design](planning/projects-and-agents.md) · [Workflow module map](planning/media-modules.md)

## Performance rules for every release

- Keep disabled plugins idle. Download no model weights at startup. Show model size, estimated memory and whether a job sends content off-device before enabling it.
- Use one heavy job at a time in Low power. Support cancellation, progress, retry and cached results. Keep direct editing available without an account.
- Keep asset references separate from timeline history. Never duplicate an entire source for a split or crop. Limit thumbnail caches and release decoded images outside the viewport.
- Benchmark the same inputs before and after a change. Record device, peak memory, dropped preview frames, export time, output quality and installed size. Include an older physical Android phone and an iPhone in release checks. Emulation alone cannot verify their codecs or speed.
- A browser engine is a compatibility and distribution choice, not an automatic compute optimization. Keep browser support while gathering measurements; consider streaming native render adapters only when they show a clear benefit on representative older devices.
