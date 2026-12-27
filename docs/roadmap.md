# monoCut release plan

The stable release is v0.1.0. The [v0.7 Studio preview](https://github.com/milfyfk/monoCut/releases/tag/v0.7.0-preview.1) combines work from the milestones below. Preview numbers indicate feature coverage. They do not certify device support.

| Area | In the preview | Further work |
| --- | --- | --- |
| v0.2 Projects and agents | Portable archives, streamed checksums, relinking, staged opening, local batch review, undo and opt-in MCP | Cross-device and interrupted-save checks |
| v0.3 Pages | Ordered chapters, CBZ/ZIP, panel suggestions, custom crops, source visibility, scrolling, card layouts and camera animation | More complex panel detection and integrated timeline scenes |
| v0.3.1 Providers | MangaDex search and English feeds in Local Tools, public HTML link adapters for Asura and Comix | Live provider verification and additional supported sources |
| v0.3.2–3 Typography | Embedded fonts, named styles, locks, group shifts, SRT, VTT, TXT and timed highlighting | More timing controls and full caption preview parity |
| v0.4 Sound | Multi-file mix, gain, fades, audio trims, suggested panel assignments, panel duration sync | Long-session testing and real-time multitrack playback |
| v0.5 Voice | Desktop Tesseract OCR and FFmpeg Flite speech | More voices and on-device mobile inference |
| v0.6 Alignment | Desktop Whisper transcription and alignment, phrase and word cues, narration matching | Long-form alignment beyond 30-second passages |
| v0.7 Music | Waveform, spectrum, pulse, stereo split and optional Demucs integration | Model provisioning and quality review |
| v0.8 Performance | Direct-to-disk browser export and experimental native straight-cut CLI | Compare real-device performance and quality before changing defaults |
| Extensions | Built-in registry, JSON recipes and local MCP proposals | Broader extension API and compatibility checks |

## Release gates

- Recheck public visibility of the account, repository, releases and GitHub Pages from signed-out sessions. The owner account can see releases but public requests returned 404.
- Exercise installation and editing on each OS. Apple signing and distribution require a Mac and signing credentials.
- Compare output and memory use on older physical devices. Keep unverified builds labeled as previews.

[Studio guide](studio.md) · [Local Tools](../companion/README.md) · [Project and agent design](planning/projects-and-agents.md) · [Workflow module map](planning/media-modules.md)

## Performance rules for every release

- Keep disabled plugins idle. Download no model weights at startup. Show model size, estimated memory and whether a job sends content off-device before enabling it.
- Use one heavy job at a time in Low power. Support cancellation, progress, retry and cached results. Keep direct editing available without an account.
- Keep asset references separate from timeline history. Never duplicate an entire source for a split or crop. Limit thumbnail caches and release decoded images outside the viewport.
- Benchmark the same inputs before and after a change. Record device, peak memory, dropped preview frames, export time, output quality and installed size. Include an older physical Android phone and an iPhone in release checks. Emulation alone cannot verify their codecs or speed.
- A browser engine is a compatibility and distribution choice, not an automatic compute optimization. Keep browser support while gathering measurements; consider streaming native render adapters only when they show a clear benefit on representative older devices.
