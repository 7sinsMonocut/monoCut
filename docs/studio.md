# Documentaries, manga recap, music videos and Studio

[Editing guide](editing.md) · [Local Tools](../companion/README.md)

Find all of these under **Tools**. Each one ends in an ordinary timeline, so everything it makes can be changed by hand.

## Documentary

**Create → Make a documentary from a script** turns a written script into a film with pictures, a voice, names, places, chapters and sources. It is saved with the project.

1. **Script** — One paragraph is one part of the film and is read aloud. Lines in brackets are seen instead. **Start with the example** shows all of them.

   | Write | What it does |
   | --- | --- |
   | `# The rock` | Starts a chapter with a title card and a marker |
   | `[title: The long light \| A short film]` | Opening title and a second line |
   | `[picture: a lighthouse in a storm]` | What you would like to see. Several lines give several pictures |
   | `[name: Anna Berg \| Keeper of the light]` | Name and role at the lower left |
   | `[place: North coast, 1901]` | Place and time at the upper left |
   | `[source: Harbour log, 1901]` | Small line in the corner, and the list at the end |
   | `[quote: The sea is quiet. \| Anna Berg]` | The words are shown large and read aloud |
   | `[check: the year]` | A reminder for you. It is never shown in the film |

   **Let an AI write the script** makes a prompt for an AI chat you already use. It asks for sources and forbids made-up facts, but an AI can still be wrong, so check them. monoCut does not send anything itself.
2. **Pictures** — Add pictures and videos to each part, or **Add many in order**. **Search free pictures** opens Wikimedia Commons in a new tab with your words. With [Local Tools](../companion/README.md#extensions) and a picture model, **Make the missing pictures** draws them on your computer. The film says that these were made with AI. Write under each picture whom it is from.
3. **Voice** — Record each part, add files, split one long reading, or let Local Tools read with a built-in voice or a copy of your own.
4. **Video** — Choose the shape, captions, pauses and music, then **Build the film**. Still pictures move slowly, tall ones stand on a blurred copy of themselves, and short videos are slowed down or repeated until their part is over. Sound in the videos is off.
5. **Finish** — Music with its own mood for every chapter, a thumbnail, and the chapter times and sources for the description.

You can change the script later. Parts that stay the same keep their voice, and a changed part keeps its pictures. Then build the film again.

Only use pictures and recordings that you may use.

## Manga recap

Six steps, saved with the project. You can close the window and carry on later.

1. **Pages** — Add images, a CBZ or a ZIP. Long webtoon slices are joined and cut again at the gaps between panels.
2. **Panels** — Panels are found and numbered in reading order, including leaning ones and ones where a figure crosses the gap. Pages drawn as one montage come out as a single panel, so look through them. Drag on a page to add one, drag corners to adjust, press Delete to remove.
3. **Script** — Save a PDF of numbered panels and a prompt, and give both to an AI chat you already use. monoCut does not contact any AI service itself. Paste the answer back. It is checked for missing panels, wrong numbers, repeated lines and wording that talks about the page. If something is wrong you get a short request to paste into the same chat. You can also write every line yourself.
4. **Voice** — Add one file per line, or one long reading that is split at the pauses. With [Local Tools](../companion/README.md#cloned-voice) running, a built-in voice or a copy of your own voice can read the lines. Lines it may have misread are marked, and **Read again** repeats one line without touching the others.
5. **Video** — Choose the shape, captions, framing and music. Voices are matched to −14 LUFS and music sits below them.
   - **Chapters** makes one video of every chapter that has a script, with a marker where each begins. It shows up once two chapters are written. **Publish** then adds the chapter times to the description.
   - Several songs play one after another, each at the same loudness.
   - **Whole panel, still** shows every panel complete and centered on a dimmed, blurred copy of itself, with a margin. A small panel is enlarged at most three times, so it stays smaller instead of turning soft.
   - **Whole panel, slow zoom** lets every panel slowly grow or shrink a little.
   - **Slow zoom, tall panels scroll** also travels down tall panels.
   - **Sharpen small panels** redraws panels that would be stretched to twice their size with a model on your computer. It needs [Local Tools](../companion/README.md#panel-enlarger).
6. **Publish** — Titles, description, thumbnails and export.

Story notes from the answer (characters, places, open questions) go into the prompt for the next chapter, so names stay the same.

Only use pages you have the right to use.

## Music video

Choose a song. Title, artist and cover are read from the file when present. Paste the lyrics, then time them in one of these ways.

- **Tap the times** — Press Space at the start of each line while the song plays.
- Paste LRC, SRT or WebVTT that already has times.
- **Find the times by listening**, with the [AI tools](ai-tools.md) set up. This uses the listener that comes with the song maker, or your own speech model.

Choose a layout, a sound and the frame shape, then build.

- **Full picture** and **Cover card** put the words over the picture or beside the cover.
- **Nightcore: lyric bar, 3D glasses colors and skyline** puts the words in a blurred bar at the top and the names on a glowing skyline at the bottom. The picture moves with the bass, and on each beat red slides away from green and blue as in 3D glasses. The words stay sharp. It picks the nightcore sound for you.
- **Lofi: small swinging picture, handwriting and a singing line** is a quiet layout for calm songs. A flat color comes from the picture. Each word appears when it is sung, and the line at the bottom rises at the notes of the voice. ♪♪♪ stands where nobody sings for a while. A picture with a see-through background hangs freely; any other gets a paper edge. **Gentle movement** makes it swing. The layout keeps the sound you chose.

**Character and background apart** puts the character on a layer of its own that moves a little more than what is behind it. The background is painted in where the character was, or choose another picture or a video to go behind. This needs [Local Tools](../companion/README.md#extensions) with a background remover, or a picture that is already cut out.

**Move with the beat** turns the bass of the song into keyframes for size and position. It works with **Full picture**, **Cover card** and the nightcore layout.

**Make one with AI** paints the picture, or only what is behind the character, from your words.

**Speed** changes how much faster or slower the song plays. The glow color comes from the picture.

Everything lands on the timeline as normal layers. Select *Sound picture*, *3D glasses colors* or *Lyric bar* to change or remove it.

## Song maker

**Tools → Song maker** writes a new song, or remakes one in another style, on your own computer. Open monoCut through [Local Tools](../companion/README.md#song-maker) and choose **Get the song model** once.

**New song** — Say what it is about and choose **Write it for me**, or copy a prompt for an AI you already use and paste its answer. Style and lyrics stay editable. Then make up to four takes and listen to each.

**Remake a song** — Choose a song and a style. *Lofi* turns loud vocals into a calm, steady voice and replaces the heavy instruments with soft keys and dusty drums. The words are needed: paste them, or choose **Listen for the words** and correct what it heard. **Keep the original melody** decides how closely the remake follows. A *Lofi* remake separates the singer first, evens out loud and quiet words, and gets a new soft beat on the song's own pulse. **Short version** keeps only the chorus, for about a minute and a half: voice and keys, then drums and bass, a break without the singer, and a low, quiet ending. It uses the part under a `[Chorus]` heading, or the longest part that comes back. Remake songs you made or are allowed to change.

A take can go straight into **Make a music video**, usually with its lyrics already timed, or onto the timeline.

Without the model, the sounds *Lofi tape* and *Soft tape* on the right side give any song a worn tape sound. They do not change the singing or the instruments.

## Thumbnail

Makes a 1280 × 720 picture from the current frame or a panel, with your text. Drag the picture to move it, and use **Picture size** to zoom in on a face.

## Studio

Studio holds the layer list, caption groups, embedded fonts, recipes and the speech tools. **Apply** sends its changes to the project as one step that Undo reverses. **Discard** drops them.

**Preview 5 s** renders a short piece with the real encoder.

## Further tools

On supported browsers, **Export to disk** writes the entire selected timeline or panel sequence to a file in chunks. The time field affects the five-second preview only. The stream is committed after the encoder finishes. For the speech panel, online chapter import, recipes, native command-line export and MCP, see [Local Tools](../companion/README.md). Import CBZ and ZIP files through the Pages picker with or without the companion.

## Compatibility

Projects from older versions open here. Older versions ignore or reject newer settings, so keep a copy before you go back. Output and archive size are limited by device memory. Decoders, installed fonts and available encoders differ by platform.
