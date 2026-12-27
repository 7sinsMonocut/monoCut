# Manga Recap core status

The built-in `manga-recap` plugin is the first module in the v0.3 work. Enable it in **Settings → Plugins**, then use **Pages → Import pages** to add local PNG, JPEG or WebP files. Images are decoded for thumbnails only and page rows are shown in bounded windows to keep long chapters manageable.

**Available in the current development build:**

- A versioned project model stores chapters, ordered image pages, editable normalized panel polygons, narration cues, focus keyframes, reading view, and composition choices.
- Panel suggestions look for large near-white horizontal gutters. Treat them as starting points: adjust the four bounds, change the crop shape, add a panel manually, approve it, or remove it.
- Add narration to each panel and place a focus keyframe at the video playhead. Hide source pages or switch between strip, page list and panel-card views.
- `.monocut` archives include page image bytes once, with their SHA-256 checksums. Opened projects rebuild page thumbnails locally and work without the source site.
- The provider module creates MangaDex title-search links and accepts pasted MangaDex, Asura Scans and Comix URLs as chapter references. After opening the provider, paste the chapter URL to add it to the project, then import page files the user is permitted to use.

The MangaDex API does not allow requests from the GitHub Pages origin through CORS, so monoCut does not proxy or work around that restriction. It opens the provider's own catalogue and chapter reader instead. Asura Scans and Comix also use their own sites. The current gutter detector produces editable row and column suggestions; a user still reviews them. Scroll and free-layout remain simple panel sequences in export. The focus-card export applies a low-resolution same-page background, blur and shadow, and burns in the narration text. Narration speech audio, model-based detection, provider chapter API lists, panel-to-timeline clips and manual polygon-point editing remain future work.

[Full workflow design and acceptance plan](manga-and-speech.md) · [Release plan](../roadmap.md)
