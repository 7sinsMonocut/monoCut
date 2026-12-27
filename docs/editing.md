# Editing guide

## Import and preview

Choose **Import** or drop local image and video files into monoCut. Common JPEG, PNG and WebP images become five second still clips; trim them on the timeline like video. Click any item in Media to append another copy to the track. Disable **Add imports to timeline** in Settings to build the media library before arranging clips. MP4, WebM, MOV and MKV containers are accepted, but the codecs inside them must be supported by the browser and operating system. If a video fails to open or export, try H.264 MP4.

Click a timeline clip to select it and jump to its start. Drag **on the ruler above the thumbnails** to scrub. The white line shows the edit position. The thumbnail strip repeats the first frame of each source. Check the actual preview when making a cut.

The clock shows minutes, seconds and hundredths. Zoom changes the ruler scale. Scroll sideways when zoomed in. The loop button repeats the whole timeline. Preview may pause briefly when switching files.

## Cut and arrange

- **Split** divides the selected clip at the white line. Leave at least 0.1 seconds on both sides.
- **In** and **Out** are positions in the original file in seconds. Type a value such as `1.250`, then leave the field. **Set in** or **Set out** uses the current frame position.
- **Restore full clip** resets the selected copy to the complete original range. Delete adjacent copies if needed.
- **Marker** (or `M`) pins the current playhead time on the ruler. Click a marker pin or chip to jump back to it, or remove it from the marker strip. Markers are saved inside the `.monocut` project.
- Use **+V** and **+A** to add as many video overlay (`V2`, `V3`, …) or audio (`A1`, `A2`, …) tracks as needed alongside **V1** (primary video) and **T1** (titles/subtitles). Empty extra tracks can be removed with **×**.
- Each track header offers **V** (hide/show visual track), **M** (mute audio), and **S** (solo audio) toggles that apply to both live preview and export.
- **Snap** (enabled by default) snaps playhead seeks near clip edges, markers, cues, and layer edges. Use **<** / **>** in the transport (or `,` / `.`) to step by one frame.
- Use the left and right buttons to move a clip one place. Duplicate inserts a copy immediately after it. Mute affects only the selected copy.
- Delete removes a timeline item. The media library and original files stay intact.
- **New project** asks before clearing the timeline, library and undo history.

| Keyboard | Action |
| --- | --- |
| Space | Play or pause with focus on the editor or ruler |
| Left / Right | Seek by the configured 1, 5 or 10 seconds |
| , / . | Step backward or forward one frame |
| S | Split |
| M | Add or remove marker at playhead |
| Delete / Backspace | Remove selection |
| Ctrl or Command + Z | Undo |
| Ctrl or Command + Shift + Z | Redo |
| Escape | Close a dialog except while encoding |

## Export

The first clip sets the output aspect ratio. Later clips are fitted inside it with black bars if necessary. A longest-side limit never enlarges the first source. Output dimensions are even. Set a frame rate and target video bitrate or use Low power. Manual values return when you disable Low power.

WebM uses VP9 or VP8 video and Opus audio. MP4 uses H.264 and AAC. Audio is stereo at 48 kHz when any unmuted source has audio. Mono is copied to both channels. For multichannel sources the first two channels are used. Export includes silence for muted or silent segments. A fully muted timeline produces a video-only file.

Keep the app visible during export. Use **Cancel export** to stop. The result is available until the download dialog closes. On iOS choose **Share or save** when available, then select Files or another destination.

## If something fails

- **No preview** — Try a short local H.264 MP4. A MOV container may contain HEVC or another codec unavailable on the device.
- **No encoder** — Update the browser or Android System WebView. Switch format and try Low power. On the web use HTTPS or localhost. Some older devices support editing and preview only.
- **Audio error** — Try WebM. Muting the affected clips allows a silent export if sound is unnecessary.
- **Slow preview or memory pressure** — Try shorter 720p inputs. Low power reduces UI and export work, while decoding still uses the original resolution.
- **Offline launch** — For the Home Screen app, first load over HTTPS and allow caching. Clearing site data removes the cache and preferences. The desktop HTML and packaged versions include all assets.
