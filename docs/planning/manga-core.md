# Manga Recap core status

The built-in `manga-recap` plugin is the first module in the v0.3 work. Enable it in **Settings → Plugins**, then use **Pages → Import pages** to add local PNG, JPEG or WebP files. Images are decoded for thumbnails only and page rows are shown in bounded windows to keep long chapters manageable.

**Available in the current development build:**

- A versioned project model stores chapters, ordered image pages, editable normalized panel polygons, narration cues, focus keyframes, reading view, and composition choices.
- Panel suggestions look for large near-white horizontal gutters. Treat them as starting points: adjust the four bounds, change the crop shape, add a panel manually, approve it, or remove it.
- Add narration to each panel and place a focus keyframe at the video playhead. Hide source pages or switch between strip, page list and panel-card views.
- `.monocut` archives include page image bytes once, with their SHA-256 checksums. Opened projects rebuild page thumbnails locally and work without the source site.
- The provider module creates MangaDex title-search links and accepts pasted MangaDex, Asura Scans and Comix URLs as chapter references. After opening the provider, paste the chapter URL to add it to the project, then import page files the user is permitted to use.

The offline build accepts individual images and CBZ or ZIP archives. The optional [desktop companion](../../companion/README.md) adds English MangaDex feeds and limited public HTML chapter adapters. External hosts, dynamic readers and access restrictions can prevent listing or retrieval.

[Studio](../studio.md) adds manual polygon drawing, camera keyframes, adjustable gutter detection, ordered panels, scroll motion between pages, panel-specific blurred backgrounds, voice assignment and a short preview. The detector uses brightness thresholds. Complex overlapping panels require manual adjustment. The panel sequence has a separate export from the primary video timeline.

[Full workflow design and acceptance plan](manga-and-speech.md) · [Release plan](../roadmap.md)
