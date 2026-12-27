# Reusable media workflows

[Back to the release plan](../roadmap.md) · Design notes from the local `remanga`, `mangaEasy`, `milfyfk`, `mVideo`, `AiSongTool` and `Syrex` projects.

## What the projects have in common

The manga projects share a staged path: acquire or import sources, organize chapters, detect and review panels, write narration, create speech, align the recording, compose, render and review. `remanga` is the newest manga workflow and its plugin boundaries are the best starting point. `mangaEasy` adds strong validation, review records and resumable jobs. `milfyfk` and `mVideo` emphasize a small handoff to a model, incremental story memory, speech parts, word timing and music-aware rendering.

`AiSongTool` has a different source but a useful pipeline boundary: optional song generation, optional vocal separation, transcription, forced alignment, subtitle formats and a lyric video. Its heavy tools live in separate environments and are installed only when selected. `Syrex` contributes a parameter-driven audio visualizer: decode audio, compute frequency bands, build an original animated overlay and render it with an image background. Its automatic Whisper lyrics are transcription; `AiSongTool`'s WhisperX and the manga workflows provide the forced-alignment reference.

## Shared module contracts

| Module | Reusable operation | Project data it returns |
| --- | --- | --- |
| Source | Import media, or use an optional provider adapter to find permitted source material | Asset ID, metadata, attribution and local bytes when included |
| Chapter organizer | Group ordered page assets and retain provider, language and chapter metadata | Namespaced chapter record and ordered asset references |
| Layout | Describe page spread, vertical strip or another reading layout | Layout profile, page order and reading direction |
| Panel review | Suggest regions, then allow people to correct, split, merge, reorder and approve them | Panel IDs, source-page coordinates, polygon and review state |
| Narration | Write, import or revise text for a clip or panel | Stable text cue, language, speaker, panel links and review state |
| Speech timing | Transcribe an existing recording or align supplied words against it | Timed phrase and word ranges, confidence and manual-lock state |
| Voice | Turn an approved cue into replaceable speech, one cue at a time | Ordinary audio asset plus cue and voice metadata |
| Composition | Build scroll, focus-card, page, stack or free layouts from ordinary assets and clips | Editable clips, transforms, effects and keyframes |
| Music analysis | Analyze local audio into time-aligned frequency-band levels | Compact amplitude and spectrum envelopes; no decoded song copy in timeline history |
| Visualizer | Draw an original waveform, spectrum or audio-reactive shape behind titles and captions | Reusable effect parameters and deterministic render settings |
| Job runner | Run long work with progress, cancellation, retry and dependency-aware reuse | Job status and hashes of the inputs and outputs |

Modules exchange versioned data through the host API. They do not own the project file, directly mutate another module's state, or require their model at playback time. A recipient can open and render ordinary clips, approved text, audio assets and saved effects while the generating plugin is disabled. Unknown plugin metadata is preserved by project save.

## Staged implementation

1. **Editor foundation:** ordinary clips, direct trims, text cues and subtitles. These are useful without a plugin.
2. **Manga Recap core:** local ordered-page import, page/strip views, editable panel suggestions, narration cues and a small set of composition presets.
3. **Providers:** separate modules for MangaDex, Asura Scans and Comix. Each needs an allowed route; local file import remains available when a provider cannot be automated.
4. **Narration tools:** optional voice adapters, multi-file audio import, transcript editing, speech-to-text and forced alignment. Keep manual placement and captions available when models are absent.
5. **Music and visualization:** local audio analysis, independent visualizer presets, lyric timing through imported LRC/SRT/VTT or an opt-in alignment module, and synchronized title/caption rendering. Song generation and vocal separation remain optional model-backed tools.
6. **Long jobs and reuse:** cancellable chapter batches and content-addressed render recipes after the single-project flow is reliable.

## Resource and review rules

- Keep page and audio imports as file-backed assets. Store panel coordinates and cue ranges instead of copying source data for edits.
- Virtualize long page strips and cap decoded-image caches. Analyze audio in bounded windows and keep only the band envelope needed by the visualizer.
- Keep one heavy model job active by default on low-memory devices. Install weights only after the user asks for that module.
- Make OCR, panel detection, transcription, alignment and generative narration proposals. Let the user review and correct them; never silently replace locked text or cue times.
- Save a render recipe from source hashes, timeline data, cue data and module parameters. Reuse only an exact compatible result and retain prior versions.
- Keep publishing, cloud generation and provider access outside the normal editing permission. Show the destination and data transfer before any such operation.

## Music visualizer design target

The visualizer module should accept any imported audio and image/video background. Its first original presets should include waveform, mirrored spectrum and a filled low-profile spectrum with configurable band count, smoothing, gain, height, color, glow and motion. Lyrics stay on the shared text cue track. The visualizer consumes decoded sample windows and writes frames into the same export clock as clips and captions. Preview quality can reduce analysis resolution; final export uses the saved project settings. No song, melody or signature visual arrangement is bundled as a preset.
