# Editing guide

[Studio, documentaries, manga recap and music videos](studio.md) · [Development](development.md)

## The window

Tabs on the left hold media, sound, titles, shapes, effects, transitions, tools and extensions. The preview is in the middle and the timeline below it. Settings for whatever you select are on the right. With nothing selected, the right side changes the whole video.

**Ctrl K** finds any command by name. The keyboard button in the header lists every shortcut.

## Import and preview

Choose **Import** or drop files anywhere. Pictures become five-second clips. Click an item in Media to add another copy. The tab also lists the sounds, layers and 3D files of the project; the × on a card removes one that is not used. Turn off **Add imports to timeline** in Settings to collect media first.

Buttons that ask for a file show what the project already has, and **From your computer…** for anything else. Tools that need something to work on take the item at the playhead. If there is none, they ask which file of the project you mean and put it on the timeline.

MP4, WebM, MOV and MKV files are accepted, but the codecs inside them must be supported by the browser and operating system. If a video fails to open or export, try H.264 MP4.

What you see in the preview is drawn by the same code that writes the export, at a smaller size.

## Recorder

Open it with **Record** on the start page or **File → Record the screen, a camera and sound…**. Everything stays on your device.

- **Sources** — A screen, window or tab, cameras, pictures, videos, words, colors, areas that hide something, and a layer to draw on. Drag them on the picture, pull the corners to resize, the middle of an edge to crop, and the round handle to turn. Hold Ctrl to move without snapping, Shift to resize freely. Each source has its own place, shape, border, shadow, colors and green screen.
- **Words** can hold `{time}`, `{date}`, `{timer}` for the recorded time and `{down:5:00}` for a countdown.
- **Scenes** — Different arrangements of the same sources. Change them with a click or the number keys, also while you record. **Move** lets sources glide from one place to the next. **Studio mode** prepares a scene before it goes on air.
- **Sound** — Up to eight channels. Each has volume, mute, listening, delay, noise removal, a gate, rumble cut and steady volume. The mix never clips. Every channel also gets its own track, and **Edit in monoCut** puts these tracks below the clip.
- **While you record** — Pause, markers, zoom at the mouse (Z), drawing (D), and small controls that stay in front of other windows. Shortcuts can be changed. They work while the recorder or its small controls are in front.
- **Instant replay** keeps the last 15 seconds to 5 minutes at all times. One click saves them.
- **Settings** — Size up to 8K, up to 144 pictures a second, MP4, MKV or WebM with H.264, HEVC, AV1 or VP9 as far as the device can encode them, quality or an own bitrate, a new file every few minutes, a time to stop, and a folder that gets every recording.
- **If something goes wrong** — A recording is stored every few seconds. After a crash the recorder offers to rescue it.

With [monoCut Local Tools](../companion/README.md) running, the recorder can do three more things:

- **Sound of the whole computer on Linux.** Browsers there bring a screen without its sound, so the recorder adds a **Computer** channel by itself.
- **Go live** on YouTube, Twitch, Facebook or any RTMP or SRT server, with or without a recording beside it. This needs `ffmpeg`. The stream key stays in memory unless you choose to keep it.
- **Shortcuts that work in front of other programs.** In the keyboard settings of your desktop, add a shortcut with the command `monocut-tools press record`. Other words are `pause`, `mark`, `replay`, `mute`, `zoom`, `swap` and `scene1` to `scene9`.

What works where:

| | Screen | Sound of the computer | Camera and microphone |
|---|---|---|---|
| Chrome, Edge | yes | tabs everywhere, the whole computer on Windows and newer macOS, on Linux with Local Tools | yes |
| Firefox, Safari on a computer | yes | no | yes |
| Phones and tablets, in the browser | no, browsers there do not allow it | no | yes |

On an iPhone or iPad, use Screen Recording in the Control Center and import the video. The first time, monoCut measures the device and chooses a size and speed that it can keep up with. Firefox encodes slowly, so Chrome or Edge is better for Full HD with 60 pictures a second.

### Other kinds of video in the desktop program

With `ffmpeg` on the computer, the desktop program also opens what its web engine cannot play: ProRes, DNxHR, AVI, MXF, WMV, and H.265 where the system has no decoder. It makes a copy to work with, in high quality and at full size, and tells you how far it is. Your file stays as it is, and the project keeps the copy. HDR recordings become ordinary colors, see-through video stays see-through.

## Cut and arrange

- Drag a clip to move it, or an end to trim it. **Ctrl** and drag an end moves the cut between two neighbors. **Alt** and drag slides the footage inside the clip.
- **Follow cuts** keeps titles, sound and overlays beside the picture they belong to when you cut earlier in the video. Turn it off to leave them in place. **Shift Delete** does that once.
- **Snap** catches the playhead, clip ends and markers. Press **N** to switch it.
- **I** and **O** mark a range. **Remove range** then cuts it out of the video.
- Right-click a clip, or hold it on a touch screen, for split, speed, reverse, freeze and detach.
- **+V** and **+A** add tracks. Track headers hide, mute or solo a track, in the preview and in the export.

| Keyboard | Action |
| --- | --- |
| Space | Play or pause |
| J / K / L | Play backwards, stop, play forwards. Press again to go faster |
| Left / Right | Seek by the configured 1, 5 or 10 seconds |
| , / . | One frame back or forward |
| S | Split at the playhead |
| Q / W | Trim the start or end to the playhead |
| I / O / X | Mark in, mark out, clear the marks |
| T | Add a title |
| M | Add or remove a marker |
| Delete | Remove the selection |
| Ctrl C / X / V / D | Copy, cut, paste, duplicate |
| Ctrl Shift C / V | Copy or paste effects |
| Ctrl Z, Ctrl Shift Z | Undo, redo |
| Esc | Close a panel, then select nothing |

On a Mac use Command in place of Ctrl.

## Settings and keyframes

Drag a slider, drag the blue number sideways, or click the number to type. Hold **Shift** while dragging for ten times faster and **Ctrl** for ten times finer. Double-click a name to reset it. Each drag is one undo step. The diamond beside a setting adds a keyframe at the playhead. After that, every change at another time adds the next one, and the value moves between them. Choose the kind of movement under **Motion between keyframes**. **Previous key** and **Next key** jump between them.

### Motion graph

Press **G**, or **Graph** above the timeline, to see the keyframes of the selected item as curves. The settings that move are on the left. The chosen one is drawn in blue, the others lie thin behind it. **Animate…** begins with another setting.

- Drag a key to change its time and value. **Shift** keeps one of the two. Click with Shift, or drag a box, to choose several. A double-click on the curve adds a key without changing the movement, a double-click on a key removes it, and so does **Delete**.
- The orange handles of a chosen key bend the curve. Both sides stay in line where the curve has no corner. **Alt** moves one side alone, **Shift** keeps the handle level.
- The small pictures at the top are ready-made ways from the chosen key to the next, from linear to very strong, swinging and bouncing. **Round** leads the curve through the keys without corners.
- **Speed** shows how fast the value changes. Raise a handle there to pass a key faster, pull it sideways to slow down over a longer time.
- Click the numbers at the top to move the playhead, turn the wheel to zoom, and use **Show all** to see everything again.

Curves of After Effects, Premiere Pro and DaVinci Resolve projects come in with their handles where monoCut can keep them as they are.

Drag the picture in the preview to move it, its corners to scale it and the top handle to turn it.

## Motion blur

What moves fast looks blurred along its way in a film, because the shutter stays open for a moment. **Motion blur** under **Position and size** does the same for keyframes, animations, spins and zooms. 50 % is what most films have, 100 % lasts as long as a whole film frame. Without a selection, the setting under **Whole video** gives it to everything that has none of its own.

Items that stand in 3D have it as well. A 3D camera has its own setting, which blurs what the camera passes. The movement inside a video stays as it was filmed, and captions stay sharp. After Effects layers with the motion blur switch on, and Transform tools of Fusion, bring it along.

## Speed, slow motion and reverse

Press **Ctrl R**, or choose **Speed and length** in the Clip menu, to set the speed in percent or the length in seconds. It works for clips, layers and sound. **Play backwards** turns the picture and the sound around, and choosing it again brings the original back.

Slow motion stutters when a video has too few frames. **Smooth slow motion** makes the missing ones. The window says how many different frames per second would show without it. **Mixing neighbors** needs nothing extra and blends two frames. A model such as RIFE follows the movement and looks much better. It runs in [Local Tools](../companion/README.md) and handles up to three minutes at a time. Leave **skip repeated frames** on for anime, where one drawing is often held for two or three frames.

## Speed ramps

Open **Speed ramp** on the right and pick a shape: slow in the middle, fast in the middle, slow down, speed up or montage. The clip keeps its length, so nothing else moves. **On the markers** adds a burst of speed at every marker over the clip and slow motion between them. Set markers with **M** on the beat, or let **Beat markers** in Tools find them. Each marker keeps the frame it had.

For your own ramp use **Speed here** and the diamond beside it, like any other keyframe. This changes the length of the clip. Sound follows the ramp and keeps its pitch unless you switch **Keep the pitch** off.

## 3D

Open the **3D** workspace (**Alt 7**) or the **3D** tab of the library.

- **Objects.** Cube, sphere, ring, gem, star, heart, 3D text and more. Each is an ordinary layer with keyframes. On the right you set its form, thickness, rounded edges, color, metal, roughness, own light and a picture on its surface. **Anime** gives it two-tone shading. **Copies** makes a row, a stair or a spiral.
- **3D files.** Import GLB, OBJ or STL files like any other media. Animations inside a GLB file play along. A `.gltf` file has to contain its own data.
- **Pictures, clips, shapes and text.** Switch on **Stand in 3D** to give them depth and let them turn. At depth 0 nothing changes until you move something. **Spread the layers in depth** puts everything at the playhead one behind the other and keeps the front view as it is, ready for a camera move.
- **Camera.** Add a camera move such as push in, swing around, dolly zoom or pull focus. Each one adds keyframes you can edit. A camera has distance, lens, background blur, focus, hand-held shake and haze, and can keep looking at a layer. Without a camera layer, 3D items are seen from the front. A camera only affects what stands in 3D.
- **Lights.** Lamp, spotlight, sun and light from everywhere, with color, brightness and shadows. **Just as bright far away** keeps a lamp from getting weaker with distance, and a spotlight can have a soft edge. **Shadow floor** is invisible and only catches shadows. Pictures take part once **Take light and shadow** is on.

In the 3D workspace, pull the arrows to move along one direction, or switch to **Turn** or **Size**. **Free view** lets you look around without moving the camera: drag beside the objects or with the middle mouse button, hold Shift with the middle button to slide, and use the wheel to come closer. It shows only what stands in 3D. **Camera here** puts the camera where you are looking from.

With the pointer over the preview the keys of Blender work: **G** move, **R** turn, **S** size, then **X**, **Y** or **Z** for one direction and a number for an exact amount. Click or press Enter to finish, Esc to cancel. **0** is the camera, **1**, **3** and **7** are front, side and top, and **.** centers the selected item.

Neighboring 3D items share one space, so they can stand in front of and behind each other. A flat layer between two of them splits that space in two.

## Color and effects

Click a card in **Effects** to use it on the selected clip, or on the whole video when nothing is selected. Fine-tune it on the right. **Adjustment** adds a layer that changes everything below it for as long as it lasts. Load a `.cube` file to use your own LUT. **Color scopes** in Tools shows waveform, RGB parade, vectorscope and histogram.

Chroma key removes a backdrop color. Masks limit a clip to a rectangle, ellipse, star, heart or a path you draw. A layer can also use the layer above it as its matte, by its shape, by what is around it, by its brightness or its darkness.

**Masks** in the inspector holds a list of masks with curved lines. Each one adds to what is seen, takes away from it or keeps only what lies inside, and has its own softness, size and strength.

**Tools → Remove the background** finds the character or subject with a model on your own computer. In a picture it becomes a layer of its own and the background is painted in behind it. In a video a mask follows it, and you can tighten, soften or turn around that mask under **Background**. This needs [Local Tools](../companion/README.md#extensions).

**Tools → Make a picture** paints from your words with a model on your computer. It can also change a picture you have, or the frame at the playhead: *make it night, with rain*. Put the result on the main track, on a layer, or save it. **Only the object** cuts the thing out, so you get a prop with nothing around it.

**Tools → Fill an area** changes one part of the frame and leaves the rest alone. It is also in the Clip menu.

- **Draw around it** or **Drag a box** in the preview. Include shadows and loose hair.
- Leave the words empty to **remove** what is there, or write what should be **put there**: *a red balloon*.
- **Fill the empty edges** appears when a clip does not cover the frame. The picture is painted on until it does.

You choose from two pictures. The one you take becomes a layer exactly over the area, for the whole shot or from the playhead on, and it moves along when you move, scale or turn the picture under it. A filled area is a still picture: it suits drawings and shots with a resting camera. When the camera moves, select the layer and use **Follow the video**. Things that pass in front of the area are covered by it. This needs FLUX.2 klein from [Extensions](../companion/README.md#extensions).

### Effects and backgrounds

**Effects** holds 97 effects with live previews: outlines, shadows, glow and rim light around a cut-out, raised, rough, tighter or wider edges, flares and beams for eyes and lamps, distortions, blurs, light, drawing styles, screens, colors, and ways to appear. **Beat zoom** pushes the picture on every beat: enter the beats per minute of your song and the second of its first beat. One click adds one to the selected clip, layer or text, or to the whole video when nothing is selected.

**Shakes** are 14 ready settings of the effect **Hit shake**: the clip is thrown in on the cut with a twist, a punch, a bounce, a flash or colors that run after each other, and then drifts on. The clock starts where the clip starts, also after trimming. Some pull away in the last moment before the next cut. For a shake on every beat of one long clip or of the whole video, set **Again every** to the length of a beat, which is 60 divided by the beats per minute. **Finishes** put several effects on at once: only the eyes stay bright, on fire, pale light, gray negative, ink black and blue television. Flashes and flickering light can be unpleasant or even dangerous for people with epilepsy, so use them sparingly.

On the right, **Added effects** lists them from first to last. Tick one off to compare, move it up or down, reset it, or set a keyframe on any of its numbers. Outlines and shadows follow the shape of see-through pictures, masks and text.

**Backgrounds** are drawn by monoCut: northern lights, rain, snow, cherry petals, focus lines, neon grid, paper and many more. They fit any size and never repeat. Colors, amount, size, speed, softness and direction are on the right. **See-through** puts rain or petals over your video. The same moment always looks the same, in the preview and in the export.

**Overlay**, the last group there, holds 36 pictures of light for the top of a video: film burns and light leaks, broken tape, light tunnels, sparks, hearts, bursts, energy rings, balls of dots, flames and smoke. Black is see-through in them from the start. **Blend** on the right set to *Add* makes them brighter.

**Follow something in the picture…** beside the place of an effect lets it stick to an eye, a blade or a lamp: click the thing in the preview once.

### Effect maker

**Effects → Make an effect…** builds an effect from blocks, without code. Start from one of six examples or from nothing, add blocks for moving, blurring, coloring, light and patterns, and put them in order. Each block can be limited to an area, and driven by time, by a beat or by a slider of your own. The *paint* block takes formulas such as `green*0.5 + blue*0.2`. The preview shows the result at once, and mistakes are explained in words.

What you make appears under **Made by you**, with its own sliders and keyframes. The pencil beside it in **Added effects** opens it again. **Save as a file** writes a `.monoeffect` for somebody else. Projects carry the effects they use.

### Plug-ins

**Import plug-ins…** in Effects and Transitions, or a drop into the window, adds shader plug-ins to your library:

- **ISF** (`.fs`, with its `.vs` when there is one): effects, transitions and pictures that draw themselves, which become a layer of their own.
- **DCTL** of DaVinci Resolve (`.dctl`): choose the `.h` files that it names together with it.
- **GL Transitions** (`.glsl`): they appear under Transitions, and their settings under **Transition in** on the right.
- **Shadertoy** code saved as `.glsl` or `.frag`, when it needs one picture at most.

Their settings become sliders with keyframes, choices and colors. A project carries the plug-ins it uses, so it opens on another computer too. Their code can only calculate colors on the graphics card. Before you share a project, check that the license of a plug-in allows it.

Some cannot work here, and monoCut says why: those that need their own earlier pictures, a second picture or a sound. Compiled plug-ins (`.aex`, `.prm`, `.plugin`, `.ofx`) are programs for After Effects, Premiere Pro or Resolve and only run there. monoCut then names its closest effect of its own.

### Animations

**Animations** has ready moves for clips, layers and text. Point at a card to see it move.

- **Come in** and **Leave** hang on the start and the end of the item. Trim it, and they are still there. Set their time and power on the right.
- **Keep moving** goes on all the time: float, sway, heartbeat, hop, tremble, turn. It adds to keyframes instead of replacing them. Put one on a **Motion parent**, and everything that follows it moves along.
- **Letters** brings text in by letter, word or line, and **Living letters** keeps it moving: wave, hand drawn, bad lamp, rainbow. *Stagger* sets how much of a pause lies between two letters, *Order* where it begins. Letters that join, as in Arabic or Bengali, move word by word.
- **With keyframes** writes normal keyframes you can change one by one.

### Drawings

**Shapes → Drawings** has eight moving drawings, such as rays, rings and a box that draws itself. A drawing is a list of lines, colors and steps. Under **Drawing** on the right you change every one of them, add more, put them in order and group them.

- **Lines** are rectangles, ellipses, stars, polygons and paths.
- **Colors** fill them or draw along them: one color or a gradient, with dashes, ends and corners as you like.
- **Steps** change what stands above them: **Trim** draws a line bit by bit, **Repeat** makes copies in a row or a circle, and others round corners, join areas, move the edge in or out, or make it wavy.

The diamond beside a number sets a keyframe.

### Letter animators

A letter animator says what is different about a letter and which letters it is true for. **Animations → Letter animators** has ready ones for the selected text: typewriter, soft rise, code that sorts itself out, a color that runs through, water, letters that tumble together from afar, swing in from above, light up like lamps or fly apart, and more. All of them are made of the same settings, so you can change any of them or build your own under **Letter animators** on the right.

- **What changes:** place, size, turn, slant, opacity, blur, distance, color, outline, or another letter of the alphabet.
- **For which letters:** *Part of the text* runs through it when its From, To or Shift has keyframes. *Chance* lets every letter go its own way. *Formula* is a calculation for every letter, such as `Math.sin(time * 4 - textIndex) * 100`. Several of them can be added, taken away from each other or multiplied, by letter, word or line.
- **Each one later by ms** needs no picker: every letter goes through the same keys a little after the one before it, from the first, the last, the middle or both ends.

Distances are in percent of the letter height, so they stay right at every text size.

### Templates of other editors

Drop a file onto **Media**, or choose it there:

- **Motion graphics templates** (`.mogrt`) made in After Effects or Premiere Pro become one layer at the playhead.
- **Fusion templates** (`.setting`) and packs of them (`.drfx`): titles and generators become a layer each, effects go to **My presets**. From a pack you choose the graphics you want. Transitions of Fusion are left out.
- **Grades** saved in the gallery of DaVinci Resolve (`.drx`) become a color preset.

Select such a layer and change its words and colors under **Words and colors** on the right. This works for every nest. A copy shows the same nest until you choose **Make this one independent**. **Take it apart** puts all of its layers on the timeline. A list says what is only close and what is missing.

### Drawing by hand, frame by frame

**Create → Draw by hand, frame by frame** puts an empty drawing at the playhead and opens the pens. You draw on the preview, over the video if you like, with a mouse, a finger or a pen.

- **Pen** draws an even line. **Ink** gets thicker with the pressure of the pen, or with slow movement of a mouse. **Marker** shows what is under it. **Shape** fills what you draw around. **Fill** colors an area with lines around it, also when the lines have small holes, and gives a filled area another color. **Rubber** rubs out. **Behind** puts new lines under what is there.
- **+ New** (`N`) makes the next picture, **Copy** (`D`) repeats this one so that you can change a little. `←` and `→` go from picture to picture, `Delete` removes one.
- The picture before shines through in red, and those after it in blue. **Show before** and **after** say how many.
- **Hold** is for how many frames a picture stays. **Per second** is the pace of all of them: 12 looks like most hand-drawn animation. **Then** says what comes after the last picture.

Letters choose a tool: `P` pen, `B` ink, `M` marker, `S` shape, `G` fill, `E` rubber. `[` and `]` change the width, `O` turns the shine on or off, and `Esc` goes back to the timeline.

The drawing is a layer like any other. It can be moved, animated, colored and put into a nest, and stays sharp at every size. **Draw…** on the right opens it again.

### Nests: several layers as one

**Clip → Put layers into a nest** (`Alt+G`, or right-click a layer) opens a list of everything above the main track. Tick what belongs together and give it a name. The nest stands where the layers stood and the picture stays the same, but now you can move, grow, color, mask, blur and animate all of it at once.

- With In and Out set, everything inside the marked range is ticked at the start.
- Layers that follow or point at each other are always ticked together.
- The sound of a video goes to an audio track of its own, because a nest is only seen.
- Blend modes and adjustments inside a nest only reach what is inside with them. 3D items need their camera and lights in the same nest.
- Copies of a nest show the same layers until you choose **Make this one independent**.
- **Take it apart** puts the layers back, moved the way the nest was. Change them there and nest them again.

Clips of the main track can go in after **Clip → Move the clip to an overlay track**. Captions stay on their own track.

### Text styles

**Text** has titles, comic and anime lettering, neon and screen looks, name strips and captions. With text selected, a card restyles it and keeps your words.

### Sound effects

**Audio → Sound effects** has 82 sounds: whooshes, hits, risers, chimes, buttons, cartoon and game sounds, rooms and weather. Listen with the play button, click the picture to add one at the playhead. monoCut makes them itself, so there is nothing to download and no license to think about.

Afterwards change the kind, length, pitch, character, brightness and room on the right. **Another variation** gives the same sound with other chances, so ten footsteps are ten different ones.

### My presets

The star at the top of the right panel, or **Edit → Save as preset**, keeps the effects, colors, animation, text style or sound settings of the selected item. You choose which of them. Your presets appear first in Effects, Animations, Text and Audio, in every project. **Export presets** writes them to a file for another computer. The LUTs that a preset uses come along with it.

**Import presets** also takes effect presets of Premiere Pro (`.prfpset`) and animation presets of After Effects (`.ffx`). They are rebuilt with monoCut's own effects, keyframes and letter animators and then are presets like yours, with a note on what is missing. Presets that were made to stretch over a clip, or to end with it, still do.

**Color split** moves red and blue apart. Under **Split colors** choose *Red against cyan* for the look of paper 3D glasses.

**Move with the music** turns the bass of your song into keyframes for the selected clip, layer or text: size, position and 3D glasses colors. Change or delete the keyframes like any others.

**Follow the video…** makes the selected text or layer stick to something that moves. Click the thing in the preview; the result is keyframes.

## Color grading

Open **Color** at the top (Alt+2) and select a clip. **Whole video** grades everything at once.

- **Nodes** — A grade is a row of up to sixteen steps, each working on the result of the one before. **+** adds one, a double-click switches it off and on. **Strength** fades a node.
- **Wheels** — Drag the point towards a color. Lift changes the dark parts most, Gamma the middle, Gain the bright parts, Offset everything. The bar below changes the level. **Log wheels** keep the three ranges apart more strictly. **Keep brightness** lets the wheels change only the color. **RGB mixer** makes each of the three colors out of all of them, for swapped colors or a black and white picture of your own.
- **Curves** — For all colors, or red, green and blue alone. The other curves change one thing depending on another, such as the saturation of a single hue. **Pick** marks the color you click in the preview.
- **Color selection** — Click **Pick**, then a color in the preview, and the node changes only that color. **Add** widens the selection and **Show** displays it on gray.
- **Window** — Limits a node to a circle, box or gradient. Put it around a face and click **Track**: it follows forwards and backwards through the clip, with size and turn.
- **Auto** evens out the levels and part of a color cast. **White** does it from something you click that should be gray.
- **Color space** — A node can take the picture from one color space to another, such as S-Gamut3.Cine/S-Log3, ARRI, DaVinci Wide Gamut, ACES, P3 or Rec.2020, before it does anything else. **Laid over** puts the result of the node over the picture it got, for example as Screen or Soft light. **Table** sends the result of the node through a `.cube` file.
- **Camera** — Turns flat S-Log3, LogC3 and V-Log pictures into ordinary ones before the first node.
- **Gallery** — **Grab a still** keeps the picture with its grade. **Apply** uses the grade on another clip, **Match** finds one that makes the clip look like the still, **Compare** lays the still over half of the preview. Stills stay on this device and are not part of the project file.

**To all clips** copies the grade, and Shift+G shows the picture without it. **Shift+B**, or the button with the divided picture under the preview, compares before and after: split with an edge to drag, side by side, or only before. It leaves out all colors and effects of every item, also while playing, and never changes the export. The diamond beside a wheel or number adds a keyframe, so a grade can change over time.

**Color → Balance every clip by itself** gives all clips the same middle brightness, contrast and color balance, each with a correction of its own. Use it when clips come from different places, before you give them one look.

## Transitions

Select a clip and click a transition. It plays where that clip meets the one before it. Set its length on the right. Point at a card to see it, or type in **Search transitions**. For fast cuts to music there are flash hit, whips, spin blur, glitch, shifted strips, burn through and ink in water; 200 to 400 ms suit them.

**Flow cuts** are one camera move that runs through the cut. The old shot gathers speed, the new one arrives with the same speed. They bring the *point of interest* of one shot to that of the next, so the eye does not have to search. Set that point under **Point of interest** on the right, or let it follow something. **Light that carries over** adds a light that crosses the cut.

Some of them take the shots apart:

- **Only the light stays** — Everything goes dark except what shines near the point of interest. The next picture grows out of that light. Good from eyes to eyes, or from a blade to a lamp.
- **Character first** — The next character enters while the old shot still runs, and then the picture behind changes. Choose it, then click **Bring the character in before the cut**. When the character is not cut out yet, that comes first and needs [Local Tools](../companion/README.md#extensions). If the picture cuts the character off on one side, monoCut takes a way on which that does not show.
- **Through the eye** — The next shot opens inside the point of interest of the old one. Choose it, then click **Open this shot inside the old one**.

What these add are ordinary layers. Move, time or change them like any other.

### Depth in a flat shot

**Remove the background** can keep *the background with the subject painted over*. The clip becomes an empty stage and the character a layer in front of it. With **Depth** on, both move at their own pace. Put a title, sparks or fog between them, blur or darken the back, and give the character a **Rim light**.

### Another world

**Another world…** (under **Background** for a clip, or in **Tools**) takes a character out of its shot and puts it somewhere else. Choose a picture of your project, a file, a place you let the picture model paint, or one of the moving backgrounds. The character gets light from behind and from the new place on its edges, snow or sparks fall behind and in front of it, and a **color world** gives everything the same shadows, lights and highlights. The clip keeps its length and its sound, and every part is a layer you can change. Run it again to try another place. It needs Local Tools and a background remover.

- **Color worlds** (in **Effects**) give every brightness its own color, so shots from anywhere belong together. One color can stay, such as the red of a cape. Select nothing to color the whole video.
- **Hit frames** (in **Effects**) are single frames for a strong beat: turned colors, glowing lines, light that is pulled down, or split colors. They are added at the playhead.
- **Fly through the cut** (on a selected layer) sends a thing into the lens at the next cut and out of it in the next shot, through every cut it is long enough for. **Add a trail** lets faint copies follow it.
- **Follow the video…** makes something stick to a head or hand, with its size and turn.

## Beat edit

**Create → Beat edit** cuts your clips to a song. It finds the beat, takes the best moments between the cuts of your clips, and puts them in an order in which movement, color and place lead from one shot to the next. The hits in the clips fall on the beats, and their own sounds stay in.

With a background remover installed, the characters of up to seven shots step out of them on the strongest beats and stand in front of the title. That takes about half a minute for each on a graphics card. With smooth slow motion installed, the shots get faster and slower without stutter. The result is a normal timeline with keyframes and layers that you can go on editing.

## Sound

Every clip and sound layer has volume, pan, fades, EQ, compressor, gate, echo, room, tape warmth, tape wobble and vinyl crackle. **Sound preset** sets them together: nightcore, slowed, lofi tape, old radio or concert hall. **Lower music under speech** writes the dips as keyframes you can edit. **Match loudness** aims for −14 LUFS without clipping. **Mark the beats** puts markers on the beat so that cuts snap to it. **Remove silent parts** cuts pauses out of the selected clip. **Separate voice and instruments** puts the voice, the instruments, or drums, bass and the rest on tracks of their own, in the place of the original. This needs [Local Tools](../companion/README.md#extensions).

**Equalizer** draws the curve over the frequencies you hear. Drag a dot for frequency and strength, turn the wheel over it for the width, and double-click it to reset it. **Dynamics** has a compressor with threshold, ratio, attack, release, soft knee and makeup gain, a gate and a de-esser. **Ready-made** sets all of this at once, for example for a clear voice, a telephone or music that leaves room for a voice.

### Music for every scene

**Music for every scene** in the Audio library divides your video into scenes and lays fitting music under each one. A scene starts at every marker. Without markers, the captions are read: a new scene begins at a long pause or at a sentence after about 40 seconds, and its words suggest a mood. **Copy a prompt for your AI** gives the whole story with its times to an AI of your choice, which usually judges feelings better. Paste its answer back.

For each scene you choose the mood or one of your own songs, what the music should sound like, how loud it is against the others, and how it begins: it flows out of the scene before, starts hard after a moment of silence, or comes in very softly. New music is written by the [song model](../companion/README.md) on your own computer, in about half a minute for each scene. Everything is placed as normal sounds on two tracks, which play into a **Music** bus that leaves room for a voice. Where nobody speaks, the music comes up by itself. Run it again and it replaces its own music.

Pieces from the song model are checked before they reach your timeline: single clicks are mended, and a piece that ends before its scene repeats a passage where it matches itself best. If the graphics card runs out of memory, the finished pieces are kept and only the others are made again.

### Clean up a recording

**Clean up a voice** in the Audio library, or **Clean voice** in the panel of a clip or recording, listens to the recording and sets everything at once: noise and hum go, clicks are mended when there are any, and every sentence gets about the same volume. The **Clean up** section shows what was set, and every value can be changed.

- **Noise removal** takes away hiss, fans and computers. **Learn the noise** finds the quietest moments of the recording by itself. When there are none, put the playhead where only the noise is heard and press **Noise is here**. 30 to 60 sounds natural; more can make a voice thin.
- **Steady volume** raises quiet sentences and lowers loud ones. It follows whole sentences, not single words, and does not raise the room in a pause.
- **Click removal** draws the wave anew where there was a tick, such as mouth clicks or scratches on a record.
- **Less room echo** shortens the echo of an empty room.
- **Hum removal** takes out the mains, 50 Hz or 60 Hz, and its overtones.
- **Same for the whole track** gives these settings to everything else on the track.

The strips of the mixer have the same section. There the noise is guessed while it plays, which is enough for a steady hiss.

### Change a voice

**Change the voice…** in **Audio** and **Sequence** lets another voice say or sing a recording. Words, timing, feeling and melody stay. It runs on your computer through [monoCut Local Tools](../companion/README.md); install **RVC** in **Extensions** once.

- Select a clip or a sound, choose a voice and press **Listen to 8 seconds**. When you like it, press **Change the voice**. The new voice gets its own track in the same place, and the original is muted.
- **Move the pitch to where this voice is at home** makes a low voice high or a high voice low when the new voice needs it. **Higher or lower** changes it further, in half tones.
- For a song, turn on **There is music with the voice**. Voice and instruments are taken apart, the voice is changed, and the music comes back under it. The song stays in its key.
- **Learn a voice…** makes a voice from a recording, for example your own: 3 to 20 minutes of one person talking, without music, echo or noise. **Good** practice takes about 9 minutes on a middle-class graphics card with 6 GB or more. If you cancel after a while, what was learned so far is kept. The voice stays on your computer.
- Eight studio voices come with it. **Add a voice file…** takes RVC voices from elsewhere, as `.pth` or `.zip`. Only the numbers in the file are kept; a file that holds anything else is refused. Use only voices whose owner agreed.
- One part can be up to 20 minutes long. It also works without a graphics card, but slower.

### Mixer

The **Audio** workspace (**Alt 4**) adds a mixer with a strip for each track with sound and one for the whole mix. Each strip has a fader, a level meter, pan, mute and solo. Click the name of a strip to give the whole track an equalizer, dynamics and effects.

- **Buses** carry several tracks at once. Choose **New bus** in the list under a strip's name, then send other tracks there as well. One fader then moves all voices or all music.
- **Riding a fader** — Click the diamond beside the level, play, and move the fader. The moves are written as keyframes.
- **Loudness** at the top shows the last three seconds, the whole time since **Reset** and the highest peak. Online video aims for −14 LUFS and a peak below −1 dB.

What you hear in the preview is what the export contains.

## Lip sync

**Clip → Lip sync** lets a drawn mouth or a picture speak with a voice from the timeline. It listens to the sound itself, so it works in any language, needs no model and nothing leaves your computer.

- **A drawn mouth** — Without a selected picture, a mouth layer is added. With one, the mouth follows that picture. Drag it into place and choose **Skin under it** to cover the old mouth. There are four styles.
- **Changing pictures** — Select the picture layer of a character and choose **By changing between pictures**. Give it pictures with other mouths and closed eyes, all the same size. Files named `a`, `i`, `u`, `e`, `o`, `talk` or `blink` go to the right place. Two pictures are enough for a start.
- **Alive between words** — In the **Talking** settings, **Blink by itself**, **Hop while talking** and **Breathing** move the character without keyframes.

The result is keyframes for **Mouth open** and **Round or spread**, which you can change like any others. Doing it again for another line of the voice leaves the rest alone. Separate the voice from music first.

## Avatars

The **Avatar** tab brings a VTuber character into the timeline as a normal layer. There are several kinds, and everything below works with all of them.

**Your picture as the head** is a figure for videos without showing your face, as many talking videos use one.

1. Click a figure. **Real suit**, **Finger up** and **Thinking** are photos, **Dark suit**, **Blue suit**, **Bow tie** and **Open collar** are drawn, and **Only the head** has no body.
2. Click **Choose the head picture** and take a picture or a video, or take one of the eight **Ready-made heads**. A video plays along without its sound. Zoom, place, ring and shape are under **Head picture**; **As it is** takes a cut-out head without a circle.
3. Move the playhead and click a **Pose** (arms crossed, finger up, hand at the chin, open hands and more). It holds until the next pose. At the very start of the figure it sets how it stands.
4. Click **Gestures** for small movements: nod, shake head, look left, lean in, sway, shake the shoulders, explain, fix the tie, shake hands. **How strong** makes them small or big. Every angle of head, body, arms and fingers is also a slider with keyframes.
5. **With a voice on the timeline** makes it bounce while it speaks, and **Live** lets it follow your mouse or webcam.

The photo figures have five stances: arms hanging, arms crossed, finger up, hand at the chin and open hands. A pose takes the stance that is closest to it. They breathe, bend and lean, and the head does every movement. For arms that move joint by joint, take a drawn figure, or change **Body** under **Figure**. Suit, shirt, tie, pocket square and skin of a drawn figure have their own colors there. The white line around it is the effect **Sticker outline**. **Studio grid behind it** adds the black grid with drifting light; **Grid paper** is the white one. **With your own body picture** puts your head on a cut-out photo of a body instead.

The ready-made heads, the photo suit and the sample scenes on the cards were made with an image generator for monoCut. They show no real person, and you can use them in your videos.

**Drawn by monoCut** has eight characters to start from. Click one and open **Design** in its settings to choose hair, eyes, mouth, clothes, things to wear and every color, or let **Surprise me** make one. The drawing belongs to you: there is no file and no license to think about. The star at the top of the settings keeps your design for other projects.

### Realistic people

**Avatar → Realistic people** adds one of eight people. The first time, monoCut asks before it downloads their shapes (about 2 MB). After that they work without internet.

- They use the same moods, poses, gestures, voices and live control as every other avatar.
- **Design** in the settings changes the haircut, stubble, freckles and the colors of skin, hair, eyes, lips and clothes.
- They stand in 3D, so lamps and cameras of the **3D** tab work on them. A lamp from the side shows the skin best.
- They need a computer or a strong phone with WebGL 2. Weak phones do not show them. The drawn characters work everywhere.
- The haircuts are short, buzz cut, to the shoulders and long. Clothes are a sweater, trousers and shoes. There are no other clothes yet.

**Add a VRM character** takes `.vrm` files, the open format of 3D avatars. The free VRoid Studio makes them with sliders. The license of the character stays with the file, so check it before publishing.

**Make one from a picture** turns one drawing of a character into a VRM avatar that speaks, blinks, waves and swings its hair and clothes. It runs on your computer through [monoCut Local Tools](../companion/README.md) and takes some minutes. The first time, install the two models it names in **Extensions**; a graphics card with 8 GB or more is needed.

- Choose a picture with one character, best seen from the front. If only the upper body is visible, the rest is drawn for you.
- The same picture again gives another try. **Make a picture first** lets you describe a character in words.
- **Save the character as a file** in its settings gives you the VRM for other projects and programs.
- Sides and hidden places are guessed from the front and the back, so they are simpler than a character made by hand. The hands have no single fingers to move.

- **Framing** — **Whole body**, **Upper body** or **Face** in the settings. Position, size, rotation, camera, lights, masks and effects work as on other layers.
- **Gestures and moods** — Click a card to wave, nod, think, bow or be happy at the playhead. They are keyframes on top of what the character does already.
- **By hand** — Head, eyes, brows, mouth, body, arms and fists each have a setting with keyframes. Left and right are meant as seen in the picture.
- **With a voice** — **With a voice on the timeline** is lip sync for the whole character.
- **From the captions** — **Act out the captions** reads the captions under the character and gives it moods, gestures and glances that fit. monoCut does this at once by looking for English words; in other languages it goes by question marks, exclamation marks and emoji. **How much** goes from calm to lively. Or choose **An AI of your choice**: copy the instructions into any AI chat and paste its answer back. The instructions contain your captions, and monoCut itself sends nothing. Everything becomes keyframes, and one undo removes them.
- **Live** — **Live, with mouse or webcam** plays the timeline while the character follows you. Number keys set moods and letter keys play gestures. With **Record my voice as well** your voice becomes a sound layer and the mouth is matched to it afterwards. One undo removes the whole take. A second take over the same time replaces only what it controls.
- **For streaming** — **Own window for streaming (OBS)** opens a window with nothing but the character on green, blue, pink or black. Add it in OBS as a window capture and remove the color with a color key filter. The mouse over that window or your webcam leads the character, your voice opens the mouth, and the same number and letter keys work there. Nothing is recorded, and your project stays as it is. Do not minimize the window, or the browser stops drawing it.
- **By itself** — Breathing, blinking and small glances need no keyframes. Hair and clothes swing with every movement.

The webcam needs an extra part, downloaded once (14 MB) when you first choose it. It runs on your computer, and no picture is stored or sent. Look straight ahead when you press **Start**, and press **C** later to set that again. The character is your mirror.

Up to eight copies of one 3D character can be seen at the same time.

## Captions

Add titles from the **Text** tab. **Tools → Captions from speech** listens to the clips, a recording or everything that is heard, and writes captions where the words are said: whole sentences, short lines for vertical videos, or one word at a time. It runs on your own computer with the [AI tools](ai-tools.md). **Captions** in the header edits all of them as a list and imports or exports SRT, WebVTT, ASS and LRC. **Words shown**, under Animation, can have keyframes, so words appear one after another without moving the line.

## Settings

**Look** changes the whole interface. **Classic** is the usual one. **Liquid glass** has rounded, see-through panels, floating bars and switches like an iPhone, and on phones a floating bar with the tabs at the bottom. **Liquid glass, tinted** is darker behind the words. **Android 17** has bold, round shapes in one color, thick sliders and buttons that change their shape when pressed; **Android colors** picks the color. **Window → Next look** goes from one to the next. In both of them menus, tabs, switches and windows move; **Animations** follows your system, or is always on or off. The Color workspace keeps a gray surround, and weak devices get the same shapes without blur. Your picture and exports are the same in every look.

Open **Settings** from the header or the start page. Type to search, and use **Reset** to go back to the usual value. **Edit as JSON** shows the same settings as text, where comments are allowed. With [AI tools](ai-tools.md) set up the text is the file `.monocut/settings.json` in your home folder, so you can copy it to another computer. Without them it stays in this browser.

## Phones, tablets and small computers

### 4K on a phone

- **Light copies.** A video larger than 1080p gets a small copy (1280 px) in the background, which the preview plays. The note in the corner of the preview shows how far it is. Playing and exporting come first. Exports, stills and freeze frames always read the original file. The copies stay in the storage of the app or browser, together at most about 3 GB, and unused ones go after 30 days. **Settings → Playback → Light copies of large videos** turns them on for every computer, or off.
- **Sizes that work.** Shortly after the first start monoCut lets the video chip code a few pictures, and then offers the largest size it makes fast enough, up to 4K. Phones with 2 GB of memory or less stop at 1080p.
- **Plain cuts are faster.** When the whole film shows only video clips in their own size, without effects, text or other layers, each picture goes straight from the decoder to the encoder. Speed, volume and sound tools do not matter for this, but every clip has to have the same size and colors.
- **H.265** is offered under **Format** when the video chip makes it. The file is about half as large.
- The screen stays on during an export. Keep the app in front, because Android and iOS stop apps in the background. A 4K film needs about 180 MB a minute at 24 Mbps, and in the Android app twice that while it is being saved.

monoCut leaves out what cannot work on the device: tools that need a local model when the [AI tools](ai-tools.md) are not set up, voice recording and webcam control in the Android app, 3D and other heavy work on phones with little memory, and export sizes that are too large for it. **Tools → more tools on other devices** lists what is missing and why. **Settings → Tools to show** brings everything back.

While playing, the preview becomes smaller when the device cannot keep up. It is sharp again when you pause, and exports are not affected.

## Projects

Work is saved on this device while you edit. **Save** writes a portable `.monocut` file with the media inside, for a backup or another device. Clearing the browser's site data removes the copy on the device but not saved files.

### Projects of other editors

**Browse projects** and **Open** also take projects of Premiere Pro (`.prproj`), After Effects (`.aep`) and DaVinci Resolve (`.drp`, `.drt`), and the files with which editors pass on a timeline: Final Cut Pro (`.fcpxml`), `.xml`, OpenTimelineIO (`.otio`) and edit lists (`.edl`).

1. Choose the project file. If it has several sequences or compositions, choose one. Those inside of it come along.
2. A project only remembers where its media was. Show monoCut the files or the folder, and it finds them by their names. A file of the same name with another ending counts too, so a clip that browsers cannot play, such as ProRes, can be converted to MP4 first.
3. **What came over** lists what is the same, what is only close and what is left out. **Save this list** keeps it.

Cuts, speed, movement, masks, blend modes, transitions, titles, captions, markers, volume and nested sequences become ordinary clips, layers and keyframes that you can go on editing. Effects are rebuilt with monoCut's own ones, not run from the other program. A plug-in that is not known gets monoCut's nearest effect of that kind when its name tells what it does. A clip whose file is missing becomes a card with its name.

**From Premiere Pro:** the curves of Lumetri Color come over, a `.cube` look when you add its file, its color wheels and the second color selection do not yet.

**From After Effects:** every composition becomes a timeline and every layer an item on a track of its own. Text, shape layers, solids, null objects, adjustment layers, masks, track mattes, layer styles, time stretch and time remapping, cameras, lights, parents and layers in space come over with their keyframes.

- Expressions are worked out while the project opens and become keyframes, one for each frame where that is needed. monoCut reads them with a small interpreter of its own, which knows the usual words such as `time`, `wiggle`, `loopOut`, `linear`, `valueAtTime`, `effect` and `thisComp.layer`. Code in a project never runs as a program. Where an expression uses something else, the keyframes below it are used and the list says so. `wiggle` shakes with the same speed and size, but goes its own way.
- Animators of text become letter animators, with their selectors and expressions.
- Not yet: waves in a line and lines that get thinner, 3D models, and effects that work with earlier or later pictures, such as Echo.
- A layer that follows a parent of uneven width and height and is turned as well is slanted there. Here it keeps its corners.

**From DaVinci Resolve:** use **File → Export Project** for a `.drp`, or export a timeline as `.drt`. Timelines, compound clips, clips with several cameras, speed changes and ramps, keyframes, transitions, generators, adjustment clips, subtitles, markers and the levels of tracks and clips come over.

- Grades become color nodes: wheels, curves, HDR zones, the RGB mixer, qualifiers, windows with their tracking, color space transforms and most sliders. Nodes that lie side by side run one after another here. A project only names its LUTs and DCTL scripts, so they are in the list of files that monoCut asks for. Choose the `.cube` and `.dctl` files (with their `.h` files) or the LUT folder of Resolve: tables go to the same node, and scripts run after all nodes. Locked `.dctle` scripts, noise reduction and repairs are left out.
- Titles and compositions of Fusion come over as text, shapes, masks and movements where they use the common tools. 3D, particles and expressions are left out.
- Sound effects, equalizers and buses of Fairlight, Magic Mask and dynamic zoom are not there yet.
- Recordings of ATEM video mixers end in `.drp` as well. They open with the cuts between the cameras.

**From Final Cut Pro and other editors:** use **File → Export XML** in Final Cut Pro. If you get an `.fcpxmld`, which is a folder, choose the `Info.fcpxml` inside of it. Many other editors write one of these files too, which is a way to bring over a project that monoCut cannot open itself.

- `.fcpxml` and `.xml` hold the most: cuts, connected clips, speed, positions, opacity, blend modes, volume, transitions, titles, markers and common effects.
- `.otio` holds cuts, tracks, speed, transitions and markers. Further settings come over when DaVinci Resolve wrote the file.
- `.edl` holds only one line of cuts with their speeds, dissolves and basic color values. It does not say how many frames a second has, so monoCut works that out and tells you. Check the first and last cut.
- These files count in the timecode of the recordings. monoCut reads that from MP4 and MOV files once you have chosen them.

This part is new. It was made by studying files, without the other programs at hand, so compare the result with your original.

## Export

The first clip sets the output shape unless you choose one under **Frame shape** in the project settings or in Export. Later clips are fitted inside it with black bars if necessary. A longest-side limit never enlarges the first source. Output dimensions are even. Set a frame rate and target video bitrate or use Low power. Large soft areas, such as a blurred background, show squares when the bitrate is low: use 12 Mbps or more for 1080p, and 24 Mbps for a file that will be compressed again by a video site. Manual values return when you disable Low power.

WebM uses VP9 or VP8 video and Opus audio. MP4 uses H.264 and AAC. Audio is stereo at 48 kHz when any unmuted source has audio. Mono is copied to both channels. For multichannel sources the first two channels are used. Export includes silence for muted or silent segments. A fully muted timeline produces a video-only file. Sound at any other rate is converted without false high tones, and the limiter turns loud peaks down before they come, so it does not click.

The graphics card draws every picture. Where the browser cannot also encode on it, several software encoders share the work on computers with enough processor cores and memory. From about 200 MB on, the video is written to the disk of the browser while it is made, so length is not limited by memory.

Keep the app visible during export. Use **Cancel export** to stop. The result is available until the download dialog closes. On iOS choose **Share or save** when available, then select Files or another destination.

The desktop program uses `ffmpeg` when it is on the computer. The Linux package brings it along; on Windows and macOS install it from [ffmpeg.org](https://ffmpeg.org/download.html). Then **Format** also offers:

- **H.265**, the same quality in a smaller MP4. The graphics card codes it where it can.
- **ProRes 422 HQ** and **DNxHR HQ** as MOV, for further work in another editor. These files are large.

You choose the place first, and the video is written straight into that file. MP4 files above about 200 MB are made this way too. Pictures have 8 bits for each color, also inside the 10 bits of ProRes. Set `MONOCUT_FFMPEG` to use another `ffmpeg`, or to `none`.

GIF, WAV and PNG stills are also available. **Check the finished file** measures loudness and looks for silence, black or frozen pictures and sound that ends early.

## If something fails

- **No preview** — Try a short local H.264 MP4. A MOV container may contain HEVC or another codec unavailable on the device.
- **No encoder** — Update the browser or Android System WebView. Switch format and try Low power. On the web use HTTPS or localhost. Some older devices support editing and preview only.
- **Audio error** — Try WebM. Muting the affected clips allows a silent export if sound is unnecessary.
- **Effects are slow** — Color and effects use the graphics chip through WebGL2. Without one the browser falls back to the processor, and moving video with effects exports slowly.
- **Slow preview or memory pressure** — Try shorter 720p inputs. Low power reduces UI and export work, while decoding still uses the original resolution.
- **Offline launch** — For the Home Screen app, first load over HTTPS and allow caching. Clearing site data removes the cache and preferences. The desktop HTML and packaged versions include all assets.
