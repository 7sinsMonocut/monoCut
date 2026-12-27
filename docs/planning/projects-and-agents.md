# Project files and Agent Control

**v0.2 development design and current implementation.** The public v0.1 release cannot open these examples. The current development build includes project archives and Agent Control preview/apply/undo. Use the [release plan](../roadmap.md) for remaining acceptance checks.

## Current Agent Control interface

Enable **Agent Control** from Settings. It is disabled by default and the permission stays on the local device. Select **Agent Control** in the header, refresh the compact edit context, and copy it into the agent you use. Paste the returned JSON batch, preview it, and apply it after reviewing the result. Undo reverses the entire batch as one editor operation. monoCut makes no model request and sends no data to a service.

The batch protocol uses `apiVersion`, `projectId`, `baseRevision`, `requestId` and `commands`. Operations and fields use camel case, for example `{"op":"setMute","clipId":"clip-1","muted":true}`. Edits are limited to the current project and the existing trim, split, duplicate, mute, move and remove commands. A failed operation rejects the complete batch.

## One project model

Today a clip refers to an index in the current media array. The browser uses temporary blob URLs. Neither makes a reliable reference in a file someone else opens. Give each project, source and clip its own persistent ID. Keep the current single-track model, integer milliseconds and half-open trim ranges. Reordering keeps IDs. After a split the left clip keeps its ID and the right clip gets a new one.

Start with [the example manifest](examples/project.json). Its clip uses seconds 1 through 5 of the six-second Stillwater sample. The timeline plays for four seconds. The file stores export settings and stable timed text cues, including their text, type, timing and font choice. Hardware-specific low-power and plugin preferences, undo history, access tokens, local paths, temporary URLs and plugin executables stay on the originating device. Manga chapter pages, narration recordings, TTS audio and permitted font files are included once in the media folder when the user chooses a portable package.

| User action | File | Intended use |
| --- | --- | --- |
| Save project | `.monocut.json` | Tiny editable manifest. Reopen and relink when the originals are available locally. |
| Share project | `.monocut` | ZIP with `project.json` and one copy of each referenced original under `media/`. Opens offline on another device. |
| Export video | `.mp4` or `.webm` | Finished movie for viewing. |

Show total size, asset names and a reminder that **full originals include trimmed-out material** before creating an archive. Default to referenced media only. Store already-compressed media without recompressing it. Keep IDs independent of filenames. A portable package uses canonical paths such as `media/src-1.mp4`. A linked file omits the archive path. Use file size and a content digest to confirm relinks. If bytes differ, show the difference and require an explicit replacement decision. Check trim ranges against the actual replacement duration.

### Opening a project

1. Read the manifest and validate schema version, unique IDs, clip order, references, trim limits and finite numeric bounds before changing the active project.
2. Validate archive entries without extracting arbitrary paths. Reject absolute or escaping names, duplicate entries, unsupported encodings, unreasonable counts and oversized data. Use bounded reads. On a platform without streaming writes, offer linked save above a tested safe limit before allocating an archive.
3. Probe media individually. Keep missing items as placeholders with their original durations. Show **Relink missing media** and block final export until resolved. Never silently drop a clip.
4. Stage the complete import, then replace the current project on success. A cancelled or invalid open leaves the existing edit untouched.
5. Treat `schemaVersion` separately from the app and plugin versions. Reject unsupported newer project versions without overwriting them. Preserve unknown plugin data in a namespaced object. Store basic edits as ordinary clips so disabling Agent Control never breaks playback.

## Plugin boundary

Start with a small registry of bundled, individually switchable Rust modules. Each entry declares ID, display name, version, supported host API major version, settings and capabilities. Enable and disable from Settings. A disabled module registers no tools and starts no workers. Third-party code loading and a plugin marketplace can wait until isolation, updates and compatibility are tested.

| Component | Owns | Does not need |
| --- | --- | --- |
| Editor core | Document, selection, validated edits, history and rendering primitives | An LLM, account or network connection |
| Plugin host | Registration, lifecycle, capability checks, commands and cancellation | Manga sites or AI models |
| Agent Control | Compact queries, command schemas, validation previews and structured results | Screenshots or individual UI clicks |
| Future tools | Crop selection, provider access or speech jobs | Direct writes to internal editor state |

Put document conversion in `src/project.rs`, command handling in `src/commands.rs`, registration in `src/plugins/mod.rs` and the first plugin in `src/plugins/agent.rs`. Use a browser adapter for file pickers and streaming. Extend the Android picker and save bridge beyond video MIME types. Make the iOS host handle project downloads as documents. The existing timeline stays the only authority for edits.

## Plugin 1 — Agent Control

An agent should be able to shorten ten clips in one request and undo that operation in one step. Bundle the plugin. Keep access off until the user enables a session. Start with **Export edit context** and **Review agent edits** for file-based exchange on every platform. Expose the same commands through a small local Rust CLI for agents with filesystem access. A later desktop MCP adapter can reuse the same commands for live interaction. No model download or API key is required for the command interface.

1. **Inspect** returns a paginated list of clip IDs, source durations, timeline offsets, edit ranges, mute state and document revision. Omit original filenames by default and never include raw media by default.
2. **Plan** accepts a bounded batch. Support trim, split, duplicate, move, remove and set mute. Use explicit IDs and units. A split position is measured from the selected clip's start. Trim points refer to the original source. Muting sets a boolean to avoid accidental toggles on retries.
3. **Preview** evaluates the batch against a copy and returns a change summary, total duration, affected clip IDs and any errors by operation index. No side effects.
4. **Apply** checks session permission, project ID, base revision and request ID, then commits once. Reject stale state or partial failure. A retry with the same ID and payload returns the original result. Reusing the ID with new contents is an error.
5. **Undo** restores the previous edit as one step and advances the revision. Keep opening files, exporting, uploads, shell commands and model calls outside the initial edit permission.

[Example request](examples/agent-edit.json) · [Expected result](examples/agent-result.json)

The example splits four seconds into two equal parts and mutes only the second. The agent picks an unused ID for the right clip and references it later in the same batch. The runtime must reject ID collisions. A human can inspect the diff before applying. If someone changes the timeline before approval, the agent needs a new snapshot.

### Minimum contract tests

- Save, close, reopen and export on a second device with no access to the sender's paths. Confirm clip order, mute, settings and duration.
- Split and duplicate an asset ten times. Its packaged media appears exactly once. Test two different videos sharing a filename.
- Load with optional plugins disabled. Unknown optional data survives another save. A missing required renderer produces a visible warning before export.
- Confirm that a bad second edit rolls back the first, a stale revision leaves state intact, retries are idempotent and a disabled plugin refuses calls.
- Verify Android and iOS project pickers, cancellation, interrupted writes and the low-memory linked-save fallback. Test direct user edits and agent edits against the same Rust fixtures.
