# Manga Recap, effects and narration

**Proposed workflow for v0.3 and later.** [Back to the release plan](../roadmap.md)

## What the reference suggests

I sampled the [2 h 32 min reference video](https://www.youtube.com/watch?v=OggDQNGIXBs) across its duration and inspected shorter passages with narration. These are observations from selected moments. The settings below are starting points for monoCut, not measurements of the original editor.

| Moment | Observed edit | Useful control |
| --- | --- | --- |
| [0:16](https://youtu.be/OggDQNGIXBs?t=16) and [0:41](https://youtu.be/OggDQNGIXBs?t=41) | A sharp, slightly tilted panel sits above a soft full-frame image with a visible shadow. | One-click **Focus** layout with fit, margin, angle and shadow. |
| [0:21–0:28](https://youtu.be/OggDQNGIXBs?t=21) | New panels arrive from the right as the speaker moves between ideas. Previous panels shift left and darken. | **Stack** layout with direction, overlap and previous-panel dimming. |
| [0:47–0:53](https://youtu.be/OggDQNGIXBs?t=47) | The active panel moves upward to reveal the next. The shot then cuts to an edge-to-edge close-up. | **Vertical reveal**, then **Fill** with a focal point. |
| [0:01:06](https://youtu.be/OggDQNGIXBs?t=66) and [0:01:15](https://youtu.be/OggDQNGIXBs?t=75) | Tight detail crops punctuate the card layouts. | Save more than one framing of the same source. |
| [0:19:00](https://youtu.be/OggDQNGIXBs?t=1140) and [1:04:00](https://youtu.be/OggDQNGIXBs?t=3840) | Narrow portraits stay readable inside a widescreen canvas. | Fit tall panels by height with a background that follows the active crop. |
| [1:18:58–1:19:07](https://youtu.be/OggDQNGIXBs?t=4738) | A new panel enters from the left. The framing moves down to the lower part of the same artwork before another panel arrives. | **Add next focus point** inside a panel, with a hold time and a pan between points. |
| [2:30:00](https://youtu.be/OggDQNGIXBs?t=9000) | Two panels share the screen, one much darker than the other. | Move emphasis between visible panels without rebuilding the composition. |

**Most useful shortcut:** play narration, tap **Next panel** at the start of each phrase, then drag the resulting markers to correct timing. A second action, **Next focus**, changes the crop within the same panel. Both should work before any speech model is installed.

## Plugin 2 — Manga Recap

### First usable version

1. Import ordered JPG, PNG or WebP pages from the device. Use natural filename order and allow manual correction. Add CBZ as a follow-up. Keep chapter, page and source credit metadata.
2. Present pages as one continuous vertical strip. Store page offsets and load only the visible tiles plus a small buffer. Avoid allocating a chapter-sized bitmap. A selection crossing a page boundary references both page rectangles.
3. Drag a rectangle to select a panel. Offer trim whitespace, split, merge, reorder, skip and editable reading order. Ship manual selection first. Whitespace-based suggestions can follow, with a review screen for mistakes.
4. Add a selection as an ordinary still clip with an editable duration, crop and layout. Allow batch application of a preset and per-panel overrides. One source may produce several shots without duplicating pixels.
5. Choose **Focus** or **Fill**. Preview the result, scrub, export and reopen the shared project. Store the resulting crop and effect parameters in editor-owned fields so the recipient can edit the sequence without installing the manga tool.

### Shared effects

The editor owns **Blur**. It works on an entire clip or on the background layer of a composition, including ordinary photos and video. Manga Recap sets the effect parameters using the public command interface.

| Layer | Suggested Focus preset | Editable parameters |
| --- | --- | --- |
| Background | Duplicate the active crop, fill the canvas, blur and darken | Fit, blur radius, brightness, opacity, source |
| Separation | Soft drop shadow behind the panel | Strength, softness and offset |
| Foreground | Sharp panel fitted to 90% of frame height, constrained by available width | Crop, anchor, scale, rotation, margin, border |
| Motion in v0.4 | Short eased slide with an optional slow push-in | Start and end framing, duration, easing and hold time |

Use the same composition model in preview and export. Express distances relative to the frame and scale them with output size. Test landscape, portrait and very tall inputs. Blur a reduced-resolution background and cache it while its source is stationary. Render the foreground separately at output resolution. Under Low power, limit history to one dimmed prior panel and offer reduced preview motion. Never silently remove saved effects from the final export.

### Independent source adapters

All adapters should return the same ordered chapter data, including source URL, attribution, language, chapter ID, ordered page references and download status. Keep search, chapter selection, download, cancellation and retry separate from strip editing. Store downloaded media locally when permitted. Do not make opening a shared project depend on the source website still being online.

| Requested provider | First step | Fallback |
| --- | --- | --- |
| [MangaDex](https://mangadex.org/) | First integration candidate. Verify the [current API documentation](https://api.mangadex.org/docs/), access conditions, image retrieval, limits and browser compatibility before implementing downloads. | Keep the chapter link and import local pages. |
| [Asura Scans](https://asurascans.com/comics) | Its [terms](https://asurascans.com/terms-of-service/) restrict scraping or copying without permission. Enable downloads only through an authorized route. | Open the reader and import permitted files locally. |
| [Comix](https://comix.li/) | A supported automated download interface was not verified. Investigate it separately and test with permitted sample material. | Save the reference link and accept local pages. |

Start with these three provider entries. Publish a download button only for a working, permitted integration. Each adapter must fail independently. Network outages, access errors or changing site layouts should leave the existing timeline intact. Do not package provider credentials or a user's browsing session.

### Acceptance example

Use original test art with two narrow panels, one wide panel, a tall page and a panel split across two source files. Create a 16∶9 recap and a 9∶16 variant. Check sharp foreground text, no blurred seams, readable shadows and consistent framing after export. Reopen on another device with Manga Recap disabled. Confirm that all clips render and that scrolling through 100 pages stays within the configured cache limit.

## Narration and language modules

A shared cue has a stable ID, text, an optional audio range in milliseconds, linked panel IDs, language, confidence and a manual-lock flag. Hand edits take priority. Changing one line should invalidate only its dependent audio, timings and captions.

| Module | Input | Output | Essential review action |
| --- | --- | --- | --- |
| Narration track | Local recording or generated audio | Audio clip and editable cue markers | Listen, trim, move and lock phrase boundaries |
| OCR | Selected crop or speech bubble plus language | Text, reading order, bounding boxes and confidence | Correct text and order before it enters a script |
| Text-to-speech | Reviewed script and voice settings | One audio asset per line, with optional timing marks | Audition or regenerate selected lines |
| Speech-to-text | Existing narration without a script | Draft transcript and segment or word timings | Fix words and split or merge phrases |
| Forced alignment | Existing script and matching recording | Timed words, unmatched spans and confidence | Review mismatches while preserving the supplied wording |
| Caption integration | Approved timed cues | Updates to the existing [subtitle track](text-and-subtitles.md) | Preserve manually locked timings, styling and line breaks |

Three useful paths should work independently.

- **Recorded voice with script.** Import the recording and text, align them, review unmatched phrases, and snap selected panels to approved cues.
- **Recorded voice without script.** Transcribe the recording, correct the transcript, optionally realign, and generate captions.
- **Pages and a written recap.** Optionally extract dialogue with OCR. Write or edit the narration, generate speech per line, and use timing marks or alignment to place panels.

Every model provider is optional. Offer an explicit local or remote choice, disclose what leaves the device and keep secrets outside projects. Put generated audio, corrected text, cue timings and final layout in the shared project. Recipients should be able to play and export it without the original voice model, paid account or provider plugin.
