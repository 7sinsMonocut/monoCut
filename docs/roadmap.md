# monoCut release plan

**Proposal for the next releases.** These features are planned. The current release is v0.1.0. Version numbers after v0.2 describe a suggested order and can change with testing.

## Before starting v0.2

Confirm that a signed-out visitor can see the [source](https://github.com/milfyfk/monoCut), fetch the [v0.1.0 release](https://github.com/milfyfk/monoCut/releases/tag/v0.1.0) and open the [Home Screen app](https://milfyfk.github.io/monoCut/). Record which platforms have been tested on hardware. Keep the current installers and source archive available independently of hosting.

## v0.2 — Share an edit and let an agent change it

The release should let one person send a project to a second person, who can open it offline, review an agent's proposed changes and undo them together. That is the smallest useful test of the project format, plugin host and first default plugin.

| Order | Deliverable | Acceptance check |
| --- | --- | --- |
| 1 | Versioned project document and stable asset and clip IDs | Save, reopen, relink moved files and preserve trims and mute states. |
| 2 | Portable `.monocut` archive | A different device opens it offline. Reused source media appears once. |
| 3 | Bundled plugin registry, version checks, settings and permissions | Disabling a plugin unloads its commands. Ordinary projects remain editable. |
| 4 | **Plugin 1 — Agent Control** | An agent reads compact state and submits an edit batch through files or a local CLI. The user previews, applies and undoes it once. |
| 5 | Cross-platform and low-memory testing | Test missing media, invalid archives, interrupted saves, stale agent edits and a low-memory fallback on mobile. |

**Scope limit.** Keep the current single video track. Use built-in modules first. Defer a live MCP bridge, arbitrary plugin installation, hosted model calls, media analysis and new render effects. If delivery slips, move the CLI to v0.2.1 while retaining file-based agent control and portable sharing.

[Read the project and agent design, examples and test cases](planning/projects-and-agents.md)

## Later releases

| Release | Module | What becomes possible |
| --- | --- | --- |
| v0.3 | Still images, reusable blur and shadow effects, **Plugin 2 — Manga Recap** | Import ordered local pages, browse a continuous strip, crop panels and export a sequence with a sharp foreground over a softened background. |
| v0.3.1 | Text overlays and fonts | Add timed titles, labels and dialogue. Load local fonts and reuse named styles. |
| v0.3.2 | Subtitle track | Enter timed captions, import and export SRT or WebVTT, and burn captions into video. |
| After v0.3 | Source adapters, one provider at a time | Bring chapters into the same strip from MangaDex, Asura Scans or Comix where a supported download route is available. Each adapter ships independently. |
| v0.4 | Narration track, cue markers and motion presets | Record or import narration, tap to advance panels, and adjust timing. Add vertical reveals, overlapping panels and close-ups. |
| v0.5 | Independent OCR and text-to-speech modules | Extract editable text from selected panels, correct it, write a script and generate replaceable voice clips. |
| v0.6 | Speech-to-text and forced alignment | Produce a transcript from audio or time an existing script against the recording. Link panels and captions to words or phrases. |
| Later | Live agent transport and third-party plugin tooling | Connect an external agent interactively through the existing command API. Test an isolated third-party module against a published compatibility suite. |

[Reference analysis and Manga Recap](planning/manga-and-speech.md) · [Text, subtitles and fonts](planning/text-and-subtitles.md)

## Performance rules for every release

- Keep disabled plugins idle. Download no model weights at startup. Show model size, estimated memory and whether a job sends content off-device before enabling it.
- Use one heavy job at a time in Low power. Support cancellation, progress, retry and cached results. Keep direct editing available without an account.
- Keep asset references separate from timeline history. Never duplicate an entire source for a split or crop. Limit thumbnail caches and release decoded images outside the viewport.
- Benchmark the same inputs before and after a change. Record device, peak memory, dropped preview frames, export time, output quality and installed size. Include an older physical Android phone and an iPhone in release checks. Emulation alone cannot verify their codecs or speed.
