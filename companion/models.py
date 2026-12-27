"""Device-local model profiles. Project files cannot change provider choices."""
import json
import re
from pathlib import Path

ROOT = Path.home() / ".monocut"
CATALOG = ROOT / "models.json"
PREFERENCES = ROOT / "preferences.json"
ENGINES = {"voice": {"flite"}, "ocr": {"tesseract"},
           "transcribe": {"whisper"}, "align": {"whisper"},
           "separate": {"demucs"}}
DEFAULTS = {
    "voice": {"default": {"engine": "flite", "name": "Flite · English"}},
    "ocr": {"default": {"engine": "tesseract", "name": "Tesseract · system"}},
    "transcribe": {"default": {"engine": "whisper", "name": "Whisper · configured"}},
    "align": {"default": {"engine": "whisper", "name": "Whisper · configured"}},
    "separate": {"default": {"engine": "demucs", "name": "Demucs · local repository"}},
}


def registry():
    result = {task: {"off": {"engine": "off", "name": "Disabled"}, **profiles}
              for task, profiles in DEFAULTS.items()}
    cache = Path.home() / ".cache/huggingface/hub"
    for task in ("transcribe", "align"):
        for model in ("tiny", "base", "small", "small.en", "medium"):
            pattern = f"models--Systran--faster-whisper-{model}/snapshots/*/model.bin"
            cached = next(cache.glob(pattern), None)
            if cached and cached.is_file():
                size = cached.stat().st_size // (1024 * 1024)
                result[task][model] = {"engine": "whisper", "name": f"{model} · {size} MiB · CPU",
                                       "model": str(cached.parent)}
    if CATALOG.exists():
        for item in json.loads(CATALOG.read_text(encoding="utf8")):
            task, ident = item["task"], item["id"]
            if (not re.fullmatch("[a-zA-Z0-9_.-]{1,60}", ident) or task not in ENGINES
                    or ident in result[task] or item.get("engine") not in ENGINES[task]
                    or not isinstance(item.get("name"), str)):
                raise ValueError("Invalid or duplicate entry in ~/.monocut/models.json")
            if item["engine"] == "whisper" and not Path(item.get("model", "")).is_dir():
                raise ValueError("Whisper profile folder was not found.")
            result[task][ident] = item
    return result


def selections():
    return json.loads(PREFERENCES.read_text(encoding="utf8")) if PREFERENCES.exists() else {}


def configure(opts):
    profiles, selected = registry(), selections()
    if "task" in opts:
        task, ident = opts["task"], opts["id"]
        if task not in profiles or ident not in profiles[task]:
            raise ValueError("Unknown model profile.")
        selected[task] = ident
        ROOT.mkdir(mode=0o700, exist_ok=True)
        temp = PREFERENCES.with_suffix(".tmp")
        temp.write_text(json.dumps(selected), encoding="utf8")
        temp.chmod(0o600)
        temp.replace(PREFERENCES)
    return {task: dict(selected=selected.get(task, "default")
                       if selected.get(task, "default") in items else "off",
                       choices=[[ident, p["name"]] for ident, p in items.items()])
            for task, items in profiles.items()}


def selected_profile(task):
    if task not in ENGINES:
        raise ValueError("Unknown model task.")
    ident = selections().get(task, "default")
    profile = registry()[task].get(ident)
    if ident == "off" or not profile:
        raise ValueError("Choose a model profile in Studio → Speech.")
    return profile
