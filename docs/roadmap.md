# monoCut release plan

**Current release:** v0.1.0. **Studio preview** builds on v0.2. See [Studio](studio.md) for layer editing, embedded fonts, panel composition, audio and visualizer features now available in the development build. The portable project model, archive read/write, editor Open/Save/Close controls, versioned built-in plugin registry, local Agent Control, timed text and subtitles, and direct clip-edge trimming are implemented. Agent Control starts disabled and requires an explicit local setting. Cross-device archive checks and validation hardening remain before v0.2 is ready. Version numbers after v0.2 describe a suggested order and can change with testing.

## Before starting v0.2

Confirm that a signed-out visitor can see the [source](https://github.com/milfyfk/monoCut), fetch the [v0.1.0 release](https://github.com/milfyfk/monoCut/releases/tag/v0.1.0) and open the [Home Screen app](https://milfyfk.github.io/monoCut/). Record which platforms have been tested on hardware. Keep the current installers and source archive available independently of hosting.

## v0.2 — Share an edit and let an agent change it

The release should let one person send a project to a second person, who can open it offline, review an agent's proposed changes and undo them together. Establish stable sources, chapters, clips and cue data so the Manga Recap plugin can add pages and narration in later releases.

| Order | Deliverable | Acceptance check |
| --- | --- | --- |
| 1 | Versioned project document and stable asset and clip IDs | Save, reopen, relink moved files and preserve trims and mute states. |
| 2 | Portable `.monocut` archive | A different device opens it offline. Reused source media appears once. |
| 3 | Bundled plugin registry, version checks, settings and permissions | **Implemented:** built-ins declare stable IDs, versions, host API and permission descriptions. Agent Control defaults off; disabling it blocks commands. Preferences stay local. |
| 4 | **Plugin 1 — Agent Control** | An agent reads compact state and submits an edit batch through the local interface. The user previews, applies and undoes it once. |
| 5 | Cross-platform and low-memory testing | Test missing media, invalid archives, interrupted saves, stale agent edits and a low-memory fallback on mobile. |

**Scope limit.** Keep the current single video track. Use built-in modules first. Defer a live MCP bridge, arbitrary plugin installation, hosted model calls, media analysis and new render effects. If delivery slips, move the CLI to v0.2.1 while retaining file-based agent control and portable sharing.

[Read the project and agent design, examples and test cases](planning/projects-and-agents.md)

## v0.2 editor update — Text, subtitles and trim handles

- **Implemented:** save Unicode title and subtitle cues in shared project files with four built-in system font families.
- **Implemented:** import and export SRT and WebVTT, preview cues and burn them into video exports.
- **Implemented:** drag a clip's in and out edges on the timeline, ripple following clips and record one undo step per drag.
- **In progress:** denser editor layout and selected-clip text inspector.

## Manga workflow as optional modules

The next major module follows the workflow reviewed in the local `remanga` project: organize chapters and ordered pages, propose and correct panels, attach narration, optionally create and align speech, then build a reusable composition. monoCut will keep source providers, page layout, panel review, narration, voice, speech timing, composition, queue and recipe history in separate modules over common project data. The editor remains useful when any module is disabled. See the [module map and staged workflow](planning/manga-and-speech.md#workflow-reference-and-module-boundaries).

The related local `mangaEasy`, `milfyfk` and `mVideo` projects inform the staged review and speech workflow. `AiSongTool` informs optional vocal separation, lyric alignment and subtitle interchange. `Syrex` informs a future parameterized music visualizer. See [reusable media workflows](planning/media-modules.md).

## Later releases

| Release | Module | What becomes possible |
| --- | --- | --- |
| v0.3 | **Plugin 2 — Manga Recap core** | **In progress:** local image-page import, project-contained page bytes, bounded source views, editable gutter suggestions, narration cues, and saved composition/focus-keyframe data. Approved panels can be exported. Studio adds short composition previews, editable keys, polygon crops and ordering. |
| v0.3.1 | Manga provider adapters | **Partial:** MangaDex search links and project chapter bookmarks for MangaDex, Asura Scans and Comix. Keep manual local import available. Inline chapter lists and downloads require an authorized route that works from the app origin. |
| v0.3.2 | Text and typography | **Partial:** per-cue layout, system fonts, alignment, color, outline, box and screen position are saved and exported. Named styles and embedded fonts are available in Studio. |
| v0.3.3 | Subtitle editing | **Partial:** edit cue text/times, split, merge with next, shift all, find/replace, inspect overlap warnings, and retain cue style overrides. Studio supports multiple selection, cue locks and timing adjustments. |
| v0.4 | Narration and audio matching | Import multiple audio files, review suggested cue and panel matches, and place approved segments on a narration track. |
| v0.5 | OCR and text-to-speech | Extract draft text from a selected panel and generate replaceable speech from reviewed narration. |
| v0.6 | Speech-to-text and forced alignment | Transcribe existing audio and align a supplied script. Review and lock phrase or word times, then link cues to panels and captions. |
| v0.7 | Music and visualizer modules | Add original waveform and spectrum presets, audio-reactive backgrounds, optional vocal separation and imported or aligned lyric cues. |
| v0.8 | Render backend evaluation | Benchmark the current browser renderer on older desktop and mobile hardware. If measurements justify it, add a streaming native desktop backend behind the same project and export interfaces, with the browser renderer as the cross-platform fallback. |
| Later | Live agent transport and third-party plugin tooling | Connect an external agent interactively through the existing command API. Test an isolated third-party module against a published compatibility suite. |

[Manga Recap implementation status](planning/manga-core.md) · [Reference analysis and Manga Recap](planning/manga-and-speech.md) · [Text, subtitles and fonts](planning/text-and-subtitles.md)

## Performance rules for every release

- Keep disabled plugins idle. Download no model weights at startup. Show model size, estimated memory and whether a job sends content off-device before enabling it.
- Use one heavy job at a time in Low power. Support cancellation, progress, retry and cached results. Keep direct editing available without an account.
- Keep asset references separate from timeline history. Never duplicate an entire source for a split or crop. Limit thumbnail caches and release decoded images outside the viewport.
- Benchmark the same inputs before and after a change. Record device, peak memory, dropped preview frames, export time, output quality and installed size. Include an older physical Android phone and an iPhone in release checks. Emulation alone cannot verify their codecs or speed.
- A browser engine is a compatibility and distribution choice, not an automatic compute optimization. Keep browser support while gathering measurements; consider streaming native render adapters only when they show a clear benefit on representative older devices.
