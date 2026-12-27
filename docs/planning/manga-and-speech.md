# Manga Recap, effects and narration

**Proposed workflow for v0.3 and later.** [Back to the release plan](../roadmap.md)

## Workflow reference and module boundaries

The local `remanga` project is a workflow reference for this plan. Its useful sequence is: choose a series and chapters, collect ordered pages, suggest and review panels, write narration per panel, optionally create voice takes, align speech to words, then compose and render. Its chapter queue, resumable steps and kept render versions also suggest a later job and recipe-history layer. monoCut will express those steps as optional modules over shared project assets, clips, text cues and audio cues; it will not depend on the `remanga` application or its code.

| monoCut module | Responsibility | Shared result |
| --- | --- | --- |
| Source providers | Search or resolve a link, list chapters, report attribution and availability, fetch only through a permitted route | Chapter record and ordered source assets |
| Page layout | Identify page-spread or long-strip reading layout and preserve page order | Layout metadata on chapter assets |
| Panel suggestions | Propose page-coordinate rectangles or polygons, confidence and reading order | Editable panel records linked to source pages |
| Panel review | Correct, split, merge, reorder or remove suggestions with undo | Approved panel records, still usable with the module disabled |
| Narration | Store text, language, speaker and links for any panel or ordinary clip | Stable text cues and review status |
| Voice adapters | Generate one replaceable audio asset per approved narration cue | Ordinary audio assets and cue-to-audio references |
| Speech timing | Transcribe or align a supplied script, with confidence and manual locks | Word and phrase ranges linked to narration and subtitles |
| Composition presets | Turn page and panel references into ordinary clips, crops, blur backgrounds and keyframes | Editable timeline clips and effect parameters |
| Queue and recipe history | Run cancellable multi-step jobs and reuse an exact prior result | Project-local job state and content-addressed output metadata |

Each module declares a stable ID, version, host API, permissions, settings schema and project namespace. Modules exchange versioned data rather than owning one another's UI or files. A module may be off, missing or incompatible while the project's ordinary clips and saved cue data remain editable. Heavy detectors and voice models load only when the user starts that operation. Network providers, remote LLMs and hosted voices stay opt-in and disclose what they send.

The build order is manual and local first: source-page import and layout choice; adjustable panel suggestions and review; narration and composition; independent provider adapters; optional OCR, TTS, transcription and alignment; then cancellable queue and render-history support. That makes the useful editing path work without a model download, account or provider connection.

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

The user flow starts with a search or a pasted link. A source adapter returns available series and chapters. The user chooses one or more chapters and downloads them through an authorized route. The project records the source and chapter details alongside the downloaded pages. The editor keeps a local content copy so an offline project does not depend on the source website remaining available.

**The source view and the video composition are separate choices.** A long vertical strip is one way to inspect and navigate source pages. Users can collapse or hide it and work with detected panel cards instead. The final video can be a simple scroll, a focused panel over a blurred copy of itself, a stack, a crop animation, or a custom composition. No project or preset should force one way to view or use the pages.

### 1. Find and select

- Search a supported provider or paste a series or chapter URL. Show provider, title, language, chapter number, page count, availability and attribution before download.
- Fetch a chapter list and let the user select individual chapters or a range. Resume, cancel and retry downloads. Keep a per chapter progress and error state.
- Provide separate provider adapters for MangaDex, Asura Scans and Comix. Adapters use a documented, authorized download route. When a provider does not permit automation or no supported route exists, open its link and let the user import files they are allowed to use. Never work around access controls.
- Give the user a manual source option for Webtoon style vertical images and page style books. Support ordered local JPG, PNG and WebP first. Add CBZ later.

### 2. Organize source pages

A chapter has ordered source pages. The source browser offers **Vertical scroll**, **Page spread**, and **Panel cards** views. The first two help inspect the original pages. Panel cards provide an overview of detected regions. The user can hide or collapse the browser and keep working from the panel list or timeline. Keep original page files separate from detected panels.

- **Vertical scroll** puts the source pages on one continuous, vertically scrollable canvas. Preserve the reading order and page boundaries. Let the user scroll, zoom, place markers and scrub through a tall chapter without making one enormous bitmap.
- **Page spread** shows one or two source pages at a time. Track left-to-right or right-to-left reading order, including separate page and panel ordering.
- **Panel cards** show adjustable thumbnails, numbers, narration status and duration. Filter or reorder cards, select many for a preset, and show their source-page context on demand. The strip and card view can be toggled independently of the output layout.
- Use virtualized pages and a bounded decoded-image cache. Project history stores references and coordinates, never another copy of the page pixels.
- Display download and local storage size before packaging. Track each file by stable ID, byte length and content digest so the project can check that a relink is correct.

### 3. Detect and edit panels

Offer detection for both vertical-scroll and page-spread material. First create suggestions, then let the user correct them before creating timeline clips.

1. Find likely panel boundaries using whitespace gutters and page edges. Webtoon suggestions can also use large vertical gaps and repeated column width. Page-style suggestions can use horizontal and vertical gutters.
2. Show numbered outlines in reading order over the original page or long strip. Let the user drag, resize, delete, split, merge, reorder, skip or create an arbitrary polygon. Always allow manual selection if detection finds nothing.
3. Keep the original page coordinate system. A detection result is an editable polygon or rectangle linked to a page ID. It is never a destructively cropped image.
4. Explain when a suggestion is uncertain. Detection quality changes with background colour, bleed, speech bubbles and art that touches the page edge. Ask the user to review suggestions instead of claiming automatic panel detection is perfect.
5. Let the user set the default framing, crop shape and minimum gutter. Remember those values per project. An optional later local detection model must be downloaded only when requested and offer a manual fallback.

Crop shapes include **Rectangle**, **Square**, **Circle** and **Custom polygon**. Fit and fill behaviour, feather, border, rotation and the custom points remain editable. A circle can be a display mask while preserving the entire page source underneath. Export the shape with a correctly masked transparent foreground.

### 4. Build a flexible composition

Each approved panel can become a normal still clip on the video timeline. A manga sequence uses the same clip and effect types as ordinary editing. The user can start from a preset or make a blank custom composition. Changing source browser visibility does not change the composition or timeline.

| Preset | Result | Starting point |
| --- | --- | --- |
| **Focus card** | A sharp panel over the same image enlarged, blurred and darkened to fill the frame, with a soft shadow under the panel. | The prominent look in the reference video. |
| **Simple scroll** | A smooth move down a Webtoon strip or through a page. | One scroll position and zoom curve across selected pages. |
| **Page view** | One whole page or a two-page spread fitted to the canvas. | Keep page layout visible without selecting panel crops. |
| **Panel sequence** | One panel at a time, with an optional fill, focus or detail crop. | Follow narration markers or reading order. |
| **Stack** | Multiple sharp panels, shifted or dimmed as new panels arrive. | Overlap, entry direction and previous-panel dimming. |
| **Free layout** | Arrange, mask, crop, layer and keyframe any selected panels. | Rectangle, square, circle or custom polygon masks. |

The preset is only a starting point. Users can change the background source, turn blur off, replace it with a solid colour or another image, remove the shadow, change the shape, put multiple panels on screen or choose a different transition. Keep every result editable.

- A selected panel has a timeline duration, clip start and end, crop shape, reading-order position and optional narration cue.
- Add **Next panel** while narration plays. It creates a panel marker at the playhead. **Next focus** adds a new crop keyframe within the current panel. Review and drag either marker afterward.
- Keyframe chapter scroll position and zoom when using a continuous scroll composition. Keyframe a crop shape, position, scale, rotation, opacity and hold duration for an individual panel in any composition.
- Apply presets for **Focus**, **Fill**, **Stack**, **Vertical reveal** and **Detail**. Presets add editable keyframes. A saved project keeps the actual values, so a recipient can adjust them without the Manga Recap plugin.
- Allow one or more prior panels in a stack. Set entry direction, overlap, dimming and transition time. Keep effect distances relative to output size.
- Preview all keyframes and cuts at the same frame times used by export. Make an edit to a panel update only dependent shots, thumbnails and narration markers.

### 5. Narrate each panel and align audio

Every panel can hold editable narration text. The user can write it, paste a script, use OCR as a draft, or leave the panel without speech. Each line gets an optional language, speaker, notes, subtitle styling, linked panel IDs and a review status.

**Audio files in batches:**

1. Import multiple narration files together. Preserve each original file as one asset. Probe duration and optionally read a user supplied filename order.
2. Show a match table with audio filename, duration, detected transcript if requested, suggested narration line, suggested panel, confidence and timing. Nothing is assigned or trimmed until approved.
3. Match an audio file to one or several panel narration lines. The user can drag rows, reorder them, combine lines or split a line across files. A panel may be silent, and narration can cover more than one panel.
4. Place approved audio on a narration track. Set each panel duration from the approved audio range by default. Trim, extend, overlap or leave silence deliberately. Do not speed up or cut the speaker automatically.
5. Run speech-to-text for candidate transcripts and forced alignment when a matching script exists. Use duration, transcript similarity and user-provided order as signals for matching audio to a panel. Display the suggested matches for review. Never promise correct panel assignment from sound alone when it contains no story-specific reference.
6. Allow optional TTS from approved panel text. Generate replaceable audio per line and let users choose local or remote voice modules. Keep generated files and selected voice settings in the project.
7. Save alignment confidence, reviewed words, panel-to-audio links and manual timing locks. Re-running recognition should not overwrite approved edits.

The example project manifest at [manga-project.json](examples/manga-project.json) shows provider and chapter metadata, an editable panel polygon, a crop shape and keyframes, audio references, alignment state and plugin data. It is a planning example, not a schema supported by v0.1.0.

This design makes three separate operations available: turn a panel's text into TTS, transcribe imported speech into text, and align supplied text to existing speech. They can be used independently or in a combined recap workflow.

### Shared effects

The editor owns **Blur**. It works on an entire clip or on the background layer of a composition, including ordinary photos and video. Manga Recap sets the effect parameters through the same public command interface used by other plugins.

| Layer | Suggested Focus preset | Editable parameters |
| --- | --- | --- |
| Background | Optional duplicate of the active panel crop, enlarged to fill the canvas, softly blurred and darkened | Enabled, source panel or page, fit, blur radius, brightness, opacity, tint |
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

Use original test art in vertical-scroll and page-spread source views. Hide the source browser and continue editing from panel cards. Create focus-card, simple-scroll, page-view and free-layout outputs from the same chapter. Toggle same-panel blur, change its strength and shadow, and export each layout. Correct an intentionally wrong detection. Add square, circle and custom polygon crops, a scroll keyframe and a detail keyframe. Import several narration files, review suggested panel matches and correct one. Align a supplied script and create one TTS line. Export landscape and portrait. Reopen the project on another device with the Manga Recap plugin disabled. Confirm every panel, composition, audio link and keyframe still renders. Verify that scrolling 100 source pages stays inside the configured cache limit.

## Narration and language modules

A panel narration cue has its own stable ID, panel IDs, text, language, optional speaker, one or more audio ranges, linked transcript and subtitle IDs, confidence and a manual-lock flag. Hand edits take priority. Changing one line should invalidate only its dependent audio, timings and captions.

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
