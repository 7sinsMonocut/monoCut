"""One local job per process. All input and output paths belong to the job."""
import json
import os
import re
import subprocess
import sys
from pathlib import Path


def run(*args):
    result = subprocess.run(args, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                            stderr=subprocess.PIPE, check=False)
    if result.returncode:
        raise ValueError(result.stderr.decode(errors="replace")[-500:])


def convert(options):
    start = int(options.get("from", 0))
    length = int(options["to"]) - start
    if start < 0 or not 1 <= length <= 3600000:
        raise ValueError("Trim the recording to between 1 ms and one hour.")
    run("ffmpeg", "-nostdin", "-v", "error", "-protocol_whitelist", "file,pipe",
        "-format_whitelist", "wav,mp3,flac,ogg,matroska,webm,mov,mp4,m4a,3gp,3g2,mj2,aac",
        "-ss", str(start / 1000), "-i", "input", "-t", str(length / 1000),
        "-vn", "-ac", "1", "-ar", "16000", "speech.wav")


def timed(text, start, end):
    begin = max(0, round(float(start) * 1000))
    return dict(text=text.strip(), start=begin, end=max(begin + 1, round(float(end) * 1000)))


def speech(task, opts, profile):
    import listen
    from progress import tell
    if listen.elsewhere():
        return listen.run(task)
    try:
        from faster_whisper import WhisperModel
    except ImportError:
        raise ValueError("Turning speech into words needs a model. Install Whisper small under Extensions.") from None
    from faster_whisper.audio import decode_audio, pad_or_trim
    from faster_whisper.tokenizer import Tokenizer

    convert(opts)
    model_path = profile.get("model") or os.getenv("MONOCUT_LISTEN") or os.getenv("MONOCUT_WHISPER", "small")
    model = WhisperModel(model_path,
                         device="cpu", cpu_threads=min(4, os.cpu_count() or 1),
                         compute_type="int8", local_files_only=True)
    lang = opts.get("language") or profile.get("language") or None
    if task == "transcribe":
        # Skipping what is not speech keeps the model from inventing words. Songs need all of it.
        segments, about = model.transcribe("speech.wav", language=lang, word_timestamps=True,
                                           beam_size=1, condition_on_previous_text=False, vad_filter=bool(opts.get("speech")))
        words = []
        for seg in segments:
            tell("Listening", min(1, seg.end / max(1, about.duration)))
            if seg.words:
                words.extend(timed(w.word, w.start, w.end) for w in seg.words if w.word.strip())
            elif seg.text.strip():
                words.append(timed(seg.text, seg.start, seg.end))
        return words

    script = Path("script").read_text(encoding="utf8").strip()
    audio = decode_audio("speech.wav")
    if len(audio) > 30 * 16000 or not script:
        raise ValueError("Align a nonempty script with a trimmed passage up to 30 seconds.")
    lang = lang or model.detect_language(audio=audio)[0]
    tokenizer = Tokenizer(model.hf_tokenizer, model.model.is_multilingual,
                          task="transcribe", language=lang)
    tokens = tokenizer.encode(" " + script)
    if len(tokens) > 400:
        raise ValueError("Shorten this passage to 400 tokens or fewer.")
    features = pad_or_trim(model.feature_extractor(audio))
    output = model.encode(features)
    aligned = model.find_alignment(tokenizer, [tokens], output, max(1, len(audio) // 160))[0]
    return [timed(w["word"], w["start"], w["end"]) for w in aligned if w["word"].strip()]


def work(task, opts):
    from models import selected_profile
    profile = None
    if task in ("voice", "ocr", "transcribe", "align", "separate"):
        profile = selected_profile(task)
        if task == "voice":
            opts["voice"] = profile.get("voice", opts.get("voice", "slt"))
        if task == "ocr":
            opts["lang"] = profile.get("language", opts.get("lang", "eng"))
    if task == "ocr":
        language = opts.get("lang", "eng")
        if not re.fullmatch(r"[a-zA-Z_+]{2,40}", language):
            raise ValueError("Invalid Tesseract language.")
        run("tesseract", "input", "draft", "-l", language, "--psm", "6")
        return {"text": Path("draft.txt").read_text(encoding="utf8").strip()}
    if task == "voice":
        voice = opts.get("voice", "slt")
        if voice not in ("slt", "kal", "awb", "rms", "kal16"):
            raise ValueError("Unknown Flite voice.")
        try:
            run("ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i",
                "flite=textfile=input:voice=" + voice, "-ar", "48000", "result.wav")
        except ValueError as error:
            if "No such filter" not in str(error):
                raise
            raise ValueError("The simple English voice is not part of this FFmpeg. Install Qwen3-TTS under Extensions for a better one.") from None
        return None
    if task == "stereo":
        # A quick mid/side split. Instruments panned to the center remain audible.
        sign = "+" if opts.get("vocals") else "-"
        run("ffmpeg", "-nostdin", "-v", "error", "-protocol_whitelist", "file,pipe",
            "-format_whitelist", "wav,mp3,flac,ogg,matroska,webm,mov,mp4,m4a,3gp,3g2,mj2,aac",
            "-i", "input", "-vn", "-t", "3600", "-af",
            "pan=mono|c0=0.5*c0" + sign + "0.5*c1", "-ar", "48000", "result.wav")
        return None
    if task == "separate":
        # Use only a model explicitly provisioned by the operator or selected profile.
        model_dir = (profile or {}).get("model") or os.environ.get("MONOCUT_STEMS")
        if not model_dir or not Path(model_dir).is_dir():
            raise ValueError("Set MONOCUT_STEMS or configure a Demucs profile directory first.")
        run(sys.executable, "-m", "demucs", "--repo", model_dir, "-n", "htdemucs",
            "--two-stems", "vocals", "--device", "cpu", "-j", "1", "input")
        stem = "vocals" if opts.get("vocals") else "no_vocals"
        Path("separated/htdemucs/input", stem + ".wav").rename("result.wav")
        return None
    if task.startswith("media-"):
        import media
        return media.setup() if task == "media-setup" else media.state()
    if task in ("transcribe", "align"):
        return speech(task, opts, profile or {})
    if task.startswith("upscale"):
        import upscale
        if task == "upscale-state":
            return upscale.state()
        if task == "upscale-setup":
            return upscale.setup(opts.get("model"))
        return upscale.job(opts)
    if task == "speak" or task.startswith("voices-"):
        import clone
        if task == "voices-state":
            return clone.state()
        if task == "voices-setup":
            return clone.setup()
        return {"speak": clone.job, "voices-add": clone.add, "voices-remove": clone.remove}[task](opts)
    if task.startswith("song"):
        import compose
        return {"song-state": compose.state, "song-setup": compose.setup, "song": lambda: compose.job(opts)}[task]()
    if task.startswith("extensions-"):
        import extensions
        if task == "extensions-state":
            return extensions.state()
        return {"extensions-install": extensions.install, "extensions-remove": extensions.remove}[task](opts.get("id"))
    if task == "stems":
        import stems
        return stems.job(opts)
    if task == "cutout":
        import cutout
        return cutout.job(opts)
    if task == "image":
        import images
        return images.job(opts)
    if task == "smooth":
        import smooth
        return smooth.job(opts)
    if task.startswith("revoice"):
        import revoice
        if task == "revoice-state":
            return revoice.state()
        return {"revoice": revoice.job, "revoice-add": revoice.add, "revoice-learn": revoice.learn, "revoice-remove": revoice.remove}[task](opts)
    if task == "avatar":
        import character
        return character.job(opts)
    if task in ("search", "chapters", "pages"):
        from providers import fetch
        return fetch(task, opts)
    raise ValueError("Unknown job.")


if __name__ == "__main__":
    try:
        settings = json.loads(Path("options").read_text(encoding="utf8"))
        result = work(sys.argv[1], settings)
        if result is not None:
            Path("result.json").write_text(json.dumps(result), encoding="utf8")
    except Exception as exc:
        Path("error").write_text(str(exc)[:800], encoding="utf8")
        sys.exit(1)
