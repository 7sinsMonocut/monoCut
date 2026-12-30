# Set up AI tools

AI tools are optional. With them monoCut can

- write captions from speech, with the time of every word,
- remove the background of pictures and videos,
- separate voice and music,
- make slow motion smooth,
- enlarge pictures, read text aloud, change a voice, make pictures and songs, and more.

Everything runs on your own computer. Nothing is uploaded, and there is no account and no fee. You need the internet only while something is downloaded.

## In the desktop program (Windows, macOS, Linux)

1. [Download monoCut](https://github.com/7sinsMonocut/monoCut/releases), install it and open it.
2. Create or open a project. Choose **Extensions** on the left, then **Set up AI tools…**. It is also under **File**.
3. Choose **Set up**. monoCut downloads two free programs, Python and FFmpeg, about 120 MB.
4. Tick what you want and choose **Install**. monoCut has already ticked what most people need and what runs well on your computer. You can go on editing while it downloads.

That is all. The tools are then where you would look for them:

| You want | Install | Where it is |
| --- | --- | --- |
| Captions from speech | Whisper small, 0.75 GB | **Tools → Captions from speech**, or in the **Text** menu |
| Remove a background | ToonOut (drawings) or BiRefNet (people), 0.4 to 0.8 GB | **Tools → Remove the background** |
| Voice and music apart | BS PolarFormer, 0.1 GB | **Tools → Separate voice and instruments** |
| Smooth slow motion | RIFE, 23 MB | **Tools → Smooth slow motion** |
| Larger pictures | Real-ESRGAN, 3 MB | **Manga recap**, step **Video** |
| Read text in your own voice | Qwen3-TTS, 4.6 GB | **Manga recap** and **Documentary**, step **Voice** |
| Another voice | RVC, 0.6 GB | **Tools → Change the voice** |
| Pictures from words | FLUX.2 klein, 15 GB | **Tools → Make a picture** |
| Songs | ACE-Step, 12.6 GB | **Tools → Song maker** |

The first model also brings software that most models share, up to 6 GB. Reading aloud, songs and enlarging have their own. The window shows the sum before anything is downloaded.

### What does my computer need?

- Captions work on almost any computer from the last ten years.
- The others are quick with an NVIDIA graphics card with 6 GB or more, or on a Mac with an Apple chip. Without one they work slowly, and pictures, songs and 3D avatars do not work at all. **Extensions** says it for every model: *Runs well here*, *Slow here* or *Not for this computer*.

### If something does not work

- **The download did not work.** Check the connection and choose **Set up** again. It continues where it stopped.
- **Not enough room.** The models need space on the disk with your home folder. Remove those you do not use under **Extensions**.
- **Out of memory.** Close games, browsers with video and other AI programs, or choose a smaller model.
- **Start again from nothing.** Close monoCut and delete the folder `.monocut` in your home folder. It also holds your settings and saved voices, so delete only `base` in it to repeat just the setup.

To remove everything, delete the folder `.monocut` in your home folder. Your projects are not in there.

## In the browser, by hand

A web page is not allowed to start programs on your computer. If you want to stay in Chrome or Edge, start the tools yourself:

1. Install [Python 3.11 or newer](https://www.python.org/downloads/) (on Windows tick **Add python.exe to PATH**) and [FFmpeg](https://ffmpeg.org/download.html).
2. Download `monoCut-Local-Tools.zip` from the [releases](https://github.com/7sinsMonocut/monoCut/releases) and extract all of it.
3. Open a terminal in the extracted folder and run `python3 start.py`, on Windows `py start.py`. Your browser opens with the tools connected. Keep the terminal open while you work.
4. Choose **Extensions → Set up AI tools…** and tick what you want.

The browser keeps its projects separately for each address, so save your work as a `.monocut` file to move it.

## What does not work yet

- In the desktop program on Linux, the recorder cannot record the sound of the whole computer. In the browser with the tools started by hand it can.
- Phones and tablets cannot run these models.
- The setup is tested automatically on Windows and Ubuntu. macOS has not been tried on a real Mac.

[Everything the tools can do, model by model](../companion/README.md) · [Studio guide](studio.md) · [Editing guide](editing.md)
