# monoCut Local Tools

> Looking for the easy way? In the desktop program choose **Extensions → Set up AI tools…**. [The guide](../docs/ai-tools.md) shows every step. This page has the details.

The normal monoCut editor is self-contained. The desktop companion adds optional processing on your computer and online catalogue access. Extract the entire Local Tools zip, then run `python3 start.py` (Windows `py start.py`). On Linux a source install adds the `monocut-tools` command. Keep its terminal open while working. Save the project before stopping the server with Ctrl+C. Use the browser window the command opens.

The server binds only to 127.0.0.1. It keeps the same port from start to start, so your browser finds its autosaved projects again. If another program uses that port, it takes a new one and projects autosaved under the old address do not appear until the old port is free. The editor passes a session token on each job. Settings are kept in `~/.monocut/settings.json`. Imported projects never turn on an agent connection. The page itself opens without the token and holds nothing private. A worker handles one job at a time in temporary storage. Media jobs accept files up to 512 MiB. Cancel stops the active local process on supported systems.

## Desktop dependencies

- Install Python 3.11 or newer and put FFmpeg and ffprobe on PATH. Use an FFmpeg build with Flite for English speech synthesis. Native rendering requires libx264.
- OCR uses Tesseract. Install language packs separately. Use `eng`, `jpn` or another installed Tesseract code.
- For speech to words, install **Whisper small** under [Extensions](#extensions). To use your own instead, install `faster-whisper==1.2.1` in the Python environment used to start the app. Set `MONOCUT_WHISPER` to a local CTranslate2 Whisper model directory or populate the faster-whisper small cache first. For example, provision the model once using `python3 -c "from faster_whisper import WhisperModel; WhisperModel('small', device='cpu', compute_type='int8')"`. This step downloads roughly 0.5 GB. The editor itself loads only cached files. CPU inference uses INT8 and up to four threads.
- Studio's stereo mid/side splitting uses FFmpeg. For clean voices install a separation model under [Extensions](#extensions). Studio can still use your own Demucs install through `MONOCUT_STEMS`.

## Extensions

Open **Extensions** on the left to install, choose and remove models. monoCut looks at your graphics card, memory and free disk space and says which models suit your computer. Nothing is downloaded until you choose **Install**, and you can go on editing while it downloads. Every file is checked against its SHA-256.

| For | Models |
| --- | --- |
| Captions from speech | Whisper small |
| Separating voice and instruments | BS PolarFormer, BS RoFormer with four parts, Mel-Band RoFormer, Hybrid Demucs |
| Removing backgrounds | ToonOut for drawings, BiRefNet, BiRefNet lite |
| Smooth slow motion | RIFE 4.26 |
| Pictures | FLUX.2 klein 4B, Z-Anime, Animagine XL 4 |
| Another voice for speech and songs | RVC with ContentVec and RMVPE |
| 3D avatar from a picture | TripoSG with ViTPose, together with FLUX.2 klein |
| Songs, voices, larger pictures | ACE-Step, Qwen3-TTS, MangaJaNai, Real-ESRGAN |

The details of each model show its maker, licence, size and needs. In the editor they are under **Tools**: *Remove the background*, *Change the voice*, *Separate voice and instruments*, *Smooth slow motion*, *Make a picture*, *A 3D character from a picture*, *Fill an area* and *Song maker*. Filling needs a model with `"fill": true` in its options, at the moment FLUX.2 klein.

- One model works at a time. Each job is a program of its own, so its model leaves the memory when the job ends or is cancelled.
- A job is stopped before the computer runs out of memory. **Settings → Local models** changes how much of the computer may be used.
- The first model also installs PyTorch and its libraries in `~/.monocut/ai`, about 6 GB. The other models share them. Models are in `~/.monocut/models`.

**Add your own model:** put a JSON file in `~/.monocut/extensions`. It names one of the engines `roformer`, `hdemucs`, `birefnet`, `rife` or `diffusers` and the files to use, either as an `https` address with its SHA-256 or as a `path` on your computer. The files in [extensions](extensions) are examples, and the start of [extensions.py](extensions.py) explains each entry. An entry never holds program code.

## Screen recorder

With Local Tools running, the recorder of monoCut can do more:

- On Linux it records the sound of the whole computer. This uses `pw-record` or `parec`, which desktops with PipeWire or PulseAudio already have.
- **Go live…** sends the picture and sound to an RTMP or SRT server through `ffmpeg`. The stream key is never written to a log.
- `monocut-tools press record` starts or stops a recording from outside, so a shortcut of your desktop works in front of every program. The other words are `pause`, `mark`, `replay`, `mute`, `zoom`, `swap` and `scene1` to `scene9`. From the unpacked zip, use `python3 start.py press record`.

## Cloned voice

Manga recap can read the script in a voice copied from a short recording. Open monoCut through Local Tools, go to the **Voice** step and choose **Get voice cloning**. Nothing is downloaded until you do. `python3 clone.py setup` does the same from a terminal.

- It uses [Qwen3-TTS](https://github.com/QwenLM/Qwen3-TTS) 1.7B Base (Apache-2.0), pinned to one revision with checked SHA-256. The model is about 4.5 GB and PyTorch with its libraries up to 6 GB more. Everything goes into `~/.monocut/voice`.
- Record 10 to 30 seconds of one person talking, without music. Typing the exact words makes the copy closer.
- **Only copy your own voice, or one whose owner agreed.** monoCut asks you to confirm this.
- Saved voices stay in `~/.monocut/voice/voices` on this computer. The recording never enters a project; only the lines read with it do. **Remove this voice** deletes one.
- Readings at an odd pace, or that drift away from the voice, are read again up to two times. Lines that still look wrong are marked, so listen to those.
- It reads English, Chinese, Japanese, Korean, German, French, Russian, Portuguese, Spanish and Italian. A graphics card with 8 GB is recommended. Without one it runs on the processor and is very slow.

## Song maker

Writes songs and remakes existing ones. Open **Tools → Song maker** and choose **Get the song model**, or run `python3 compose.py setup`. Nothing is downloaded until you do.

- It uses [ACE-Step 1.5](https://github.com/ace-step/ACE-Step-1.5) to sing and [Whisper](https://huggingface.co/openai/whisper-large-v3-turbo) large-v3-turbo to listen. Both are MIT licensed, pinned to one revision and checked with SHA-256.
- The models are about 12 GB, with up to 5 GB of shared software. Everything goes into `~/.monocut/song`.
- Measured on an RTX 3060 with 12 GB: a three-minute song took 111 seconds and 9.1 GB of graphics memory. A four-minute remake took 39 seconds and 8 GB. Making a one-minute song used 8.4 GB of normal memory.
- The built-in writer is small. Its lyrics are usable drafts, and a large AI writes better ones.
- Every take is listened to, which times its lyrics and shows how many of the words are clear. Remakes vary, so make two or more. In a test with a shouted rock song, keeping 90 % of the melody left 36 to 43 of 47 words clear, and 70 % only 17 to 21.
- A lofi remake follows a guide made on your computer: the separated singer (with the model chosen under Extensions, or Hybrid Demucs, about 320 MB), softened chords, a deep bass and a slow beat. In tests with two songs it kept 93 to 98 % of the melody. Other styles hear only the singer, keep less of the melody and vary more.
- Listening makes mistakes, most of all with shouted vocals. Check the words before a remake.

Local Tools stops a job when less than 8 % of the computer's memory is left (Linux only). Job files are kept in `~/.monocut/work` and removed when the job ends.

## Panel enlarger

Manga recap can redraw small panels at twice the size before they go into the video. Open monoCut through Local Tools, go to the **Video** step and choose one. Nothing is downloaded until you do. The same setup runs from a terminal with `python3 upscale.py setup manga` or `python3 upscale.py setup anime`.

| Enlarger | Good at | Licence |
| --- | --- | --- |
| [MangaJaNai](https://github.com/the-database/MangaJaNai) and IllustrationJaNai | Scanned manga. Keeps screentone, picks a model for the page height, and uses a separate one for color | CC BY-NC 4.0. **No commercial use** |
| [Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN) `realesr-animevideov3` | Clean, bold lines. Turns screentone into smooth gray. Small and fast | BSD 3-Clause. Any use |

The models are not part of monoCut. Each download is checked against a known SHA-256. Everything goes into `~/.monocut/upscale`, which you can delete at any time. The first setup also installs PyTorch there, up to 6 GB with an NVIDIA card. Without a supported graphics card it runs on the processor and is much slower. Setup needs Python 3.11 or newer and uses [uv](https://docs.astral.sh/uv/) when it is installed.

## Speech and narration

1. In Studio, add recordings to Tracks. In Pages, approve panels before using them for speech.
2. In Speech choose a panel. OCR reads its bounding box. Review and edit the draft. Save narration or generate an English voice. Review new tracks before applying.
3. Select a recording. Transcribe for a draft transcript, or provide an exact script and align up to 30 seconds of trimmed audio. Use a two-letter Whisper language code or leave the field empty for detection. The word option produces one editable cue per word. For longer scripts trim separate copies of the same track to the relevant passages.
4. Match voices to panels compares recognized words with written panel narration. It skips locked tracks and ambiguous best scores. Review each suggestion. Captions use the approved panel offsets at generation time. Regenerate or shift them if you change the arrangement.

## Online catalogues

Enable Manga Recap and use Pages. A title search goes to MangaDex. Open a title to list its English chapters. Paste a series or chapter URL for MangaDex, Asura Scans or Comix. Online jobs send the search or selected link to the provider and retrieve public results. Imported pages are stored when you save. Provider availability, access rules and page markup vary. The HTML adapters read only directly available links and images on the provider domain. They cannot use login sessions, scripts, external CDNs or blocked pages. Import a CBZ, ZIP or individual images when needed.

## Agent and recipes

Use a local MCP client with command `python3` and the absolute path to `agent.py` as its argument. Enable Agent Control in Settings. Choose **Share with local agent** to expose a snapshot including media names, clip IDs, timings and project title. The bridge offers `inspect_edit` and `propose_edit`. Choose **Review proposal** to collect a batch, then review the preview and apply or dismiss it. Collecting or closing ends sharing. Closing a browser unexpectedly may leave a snapshot until the local server exits. Only share with clients you trust. The agent client may send the shared context to its configured model.

Studio → Recipes accepts local JSON files with API 1. Try the included clean-captions.json. Each file declares a unique id, name, semantic version and up to 32 operations. Supported values are visual (off, wave, spectrum, pulse, arc), blur (0–64), karaoke (boolean), panelLayout (scroll, focus-card, free), panelShadow (boolean), captionSize (1–512), captionColor (#rrggbb) and volume (0–2). Recipes can change unlocked caption and audio data. They contain no executable code.

## Experimental desktop render

Run `python3 native.py edit.monocut movie.mp4` to render a primary video timeline using FFmpeg. The destination must be new, on a drive with hard-link support. Allow temporary space for source files, intermediate clips and the final movie. The renderer respects cuts and mute states. It always exports H.264/AAC MP4 and ignores separate panel compositions. For overlays, captions, visualization and panel sequences use the browser exporter. The command prints elapsed seconds and output size. No speed advantage is established.
