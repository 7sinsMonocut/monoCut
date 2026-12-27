# Working in Studio

Use **Studio** in the toolbar or enter from **Text** or **Pages**. Apply transfers the changes to the project. Discard closes the draft. Save a .monocut file before closing the app. Studio edits currently have one draft boundary and no separate undo after Apply.

## Mixing and overlays

Add recordings and video layers at the time in **From ms**. Multiple files in a batch follow each other. Change the start times to overlap them. In and Out trim source media. Volume mixes into stereo, fade ramps both ends, and Snap rounds a start to an output frame. Use **Mute** or **Solo** on any layer to isolate audio during preview and export. Video overlays start muted. Position is measured from the top left to the center of the overlay as percentages of the output. Width is relative to the output width. Duplicate reuses the same asset. Lock protects a row from edits. Video blur affects the primary track. **Brightness**, **Contrast** and **Saturation** adjust video preview and export together. **Reset color** restores neutral values.

Choose a waveform, spectrum or pulse to visualize the mix. A recording can be exported on its own with a visualizer or captions. When a primary timeline or panel sequence exists it determines the end of the movie. Extra audio beyond that point is trimmed.

**Preview 5 s** renders a short segment from the selected time at up to 640 pixels and 24 fps. It requires a compatible encoder. The main transport plays the primary track, audible layers and overlays. It also runs for audio-only and caption-only projects. Live volume is capped at 100% per track. Use the rendered preview to check boosted audio, visualizers, karaoke and panel motion. Use **Export** for the timeline or **Export approved panels** in Pages for that sequence.

## Captions

Create cues or import SRT, VTT or TXT in Text. In Studio, select captions to shift together, choose fonts, save a named style from a selection or apply it to a group. Hide excludes a cue from rendering. Lock protects it from editing. Unlock cues before bulk changes in Text. Karaoke sweep highlights the line progressively across the cue duration. Embedded fonts are included in the archive.

## Panels

Enable Manga Recap in Settings. Import a chapter in Pages. Set the gutter sensitivity and reading direction in Studio before suggesting panels. Review and approve the result. In Studio, click at least three points in sequence to draw a custom crop. Camera keyframes use milliseconds within each panel and normalized page coordinates. Set zoom, hold and easing to animate between points. Scroll joins adjacent pages. The card layout blurs the selected crop.

Assign a recording to an approved panel using Destination. Its trimmed duration sets the panel length. Multiple voices on one panel start together. Unassigned tracks follow absolute time. Filename suggestions use matching words, falling back to reading order. Review allocations before applying. Deleting a panel detaches and mutes its recording.

## Further tools

On supported browsers, **Export to disk** writes the entire selected timeline or panel sequence to a file in chunks. The time field affects the five-second preview only. The stream is committed after the encoder finishes. For the speech panel, online chapter import, recipes, native command-line export and MCP, see [Local Tools](../companion/README.md). Import CBZ and ZIP files through the Pages picker with or without the companion.

## Compatibility

New media kinds require the Studio build to reopen. Keep a copy before editing older projects. Output and archive size are limited by device memory. Decoders, installed fonts and available encoders differ by platform.
