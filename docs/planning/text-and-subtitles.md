# Text, subtitles and fonts

[Back to the release plan](../roadmap.md) · Basic timed cues are in the current development update; advanced editing follows later.

The editor now saves per-cue font family, screen position, width, alignment, color, outline and background box. It can import timed SRT/WebVTT and untimed TXT draft cues, edit timings and text, split or merge cues, shift all cues, find/replace, and flag overlaps and very short cues. The [Studio preview](../studio.md) adds embedded fonts and named styles.

One text renderer should serve titles, captions and Manga Recap. A title has its own position and duration. A subtitle follows a timed dialogue cue. Both can use the same saved style. Keep typing, font selection and subtitle editing usable offline without installing speech or OCR modules.

## v0.3.1 — Text and fonts

- **Text clips.** Add a title, label, dialogue box or credit. Edit on the canvas, drag to position, resize, align and set start and end times. Support multiline text, wrapping, rotation, opacity and safe-area guides. Allow overlays to span several cuts.
- **Styles.** Start with Title, Caption and Panel label. Save custom styles with font family, weight, size, line height, alignment, text color, outline, shadow and optional background box. Allow per-clip overrides and batch changes. The editor stays monochrome while users choose the colors of their video.
- **Font library.** List built-in choices and allow local TTF, OTF and WOFF2 imports where the platform can load them. Show a preview using the actual text. Identify a missing font by name, preview a fallback and offer relinking. Include a font in a shared project only when the sender elects to include it and has redistribution rights.
- **Languages.** Use Unicode shaping, fallback fonts and right-to-left layout. Test Bengali and English in one line, Arabic direction, Japanese punctuation, emoji and combining marks. Preserve explicit line breaks. Show missing glyphs before rendering.
- **Manga workflow.** Add a label to a panel or keep a title fixed on the canvas as panels move. A panel-attached label follows its crop and transform. A screen caption stays in the safe area.

## v0.3.2 — Subtitles

**Partially implemented:** the current cue editor includes the basic text, timing, split, merge, shift, replace and per-cue presentation controls below. More focused multi-select and locked-track workflows remain.

1. Add an editable subtitle track. Type text directly, paste a script one line at a time or import a UTF-8 SRT or WebVTT file. A plain TXT script starts untimed. Tap while playing to set cue boundaries.
2. Show a transcript list next to the timeline. Drag cue edges, split, merge, shift all timings, search and replace, adjust line breaks and lock reviewed cues. Flag overlaps, very short durations and off-screen text without dropping any lines.
3. Let users choose whether cues stay at absolute project times or follow a linked clip during a move or trim. Preview affected cues before ripple edits. Support a track-wide style with per-cue exceptions.
4. Export selectable SRT or WebVTT sidecar files, burn visible subtitles into the video, or do both. Keep full styles inside the project. Warn when the target format cannot retain styling. Escape markup and treat imported text as data.
5. Later, let OCR supply draft text, speech recognition supply transcript cues and forced alignment update timings. Preview changes as a diff. Never overwrite locked cues automatically.

## Acceptance checks

Reopen a shared project on another device. Verify a custom title, a missing-font warning and two lines of bilingual subtitles. Compare preview and exported frames at cue boundaries. Round-trip SRT and WebVTT text and millisecond timing. Check portrait and landscape layout, shadow, outline and wrapping.

Cache layout and rasterized text until the content, font, scale or style changes. Render only visible cues. Agent Control should expose the same add, edit, import, style and retime operations as the interface, with batch validation and one-step undo.
