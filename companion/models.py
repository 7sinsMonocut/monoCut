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


def _read_json(path, fallback):
    if not path.exists():
        return fallback
    try:
        return json.loads(path.read_text(encoding="utf8"))
    except (OSError, ValueError) as exc:
        raise ValueError(f"Could not read {path.name}: {exc}") from exc


def registry():
    result = {task: {"off": {"engine": "off", "name": "Disabled"}, **profiles}
              for task, profiles in DEFAULTS.items()}
    cache = Path.home() / ".cache/huggingface/hub"
    if cache.is_dir():
        for model in ("tiny", "base", "small", "small.en", "medium"):
            pattern = f"models--Systran--faster-whisper-{model}/snapshots/*/model.bin"
            cached = next((p for p in cache.glob(pattern) if p.is_file()), None)
            if cached:
                size = cached.stat().st_size // (1024 * 1024)
                entry = {"engine": "whisper", "name": f"{model} · {size} MiB · CPU",
                         "model": str(cached.parent)}
                result["transcribe"][model] = entry
                result["align"][model] = entry
    catalog = _read_json(CATALOG, [])
    if not isinstance(catalog, list):
        raise ValueError("~/.monocut/models.json must contain a JSON array.")
    for item in catalog:
        if not isinstance(item, dict):
            raise ValueError("Each entry in ~/.monocut/models.json must be an object.")
        task, ident = item.get("task"), item.get("id")
        if (not isinstance(task, str) or task not in ENGINES
                or not isinstance(ident, str)
                or not re.fullmatch(r"[a-zA-Z0-9_.-]{1,60}", ident)
                or ident in result[task] or item.get("engine") not in ENGINES[task]
                or not isinstance(item.get("name"), str) or not item["name"].strip()):
            raise ValueError("Invalid or duplicate entry in ~/.monocut/models.json")
        if item["engine"] in ("whisper", "demucs"):
            model_dir = item.get("model", "")
            if not isinstance(model_dir, str) or not model_dir or not Path(model_dir).is_dir():
                label = "Whisper" if item["engine"] == "whisper" else "Demucs"
                raise ValueError(f"{label} profile folder was not found.")
        if item["engine"] == "voice" and "voice" in item:
            if item["voice"] not in ("slt", "kal", "awb", "rms", "kal16"):
                raise ValueError("Unknown Flite voice in ~/.monocut/models.json")
        if item["engine"] == "tesseract" and "language" in item:
            if not isinstance(item["language"], str) or not re.fullmatch(r"[a-zA-Z_+]{2,40}", item["language"]):
                raise ValueError("Invalid Tesseract language in ~/.monocut/models.json")
        result[task][ident] = item
    return result


def selections():
    data = _read_json(PREFERENCES, {})
    return data if isinstance(data, dict) else {}


def configure(opts):
    if not isinstance(opts, dict):
        raise ValueError("Model configuration payload must be a JSON object.")
    profiles, selected = registry(), selections()
    if "task" in opts:
        task, ident = opts.get("task"), opts.get("id")
        if not isinstance(task, str) or not isinstance(ident, str):
            raise ValueError("Model task and profile id must be strings.")
        if task not in profiles or ident not in profiles[task]:
            raise ValueError("Unknown model profile.")
        selected[task] = ident
        ROOT.mkdir(mode=0o700, exist_ok=True)
        temp = PREFERENCES.with_suffix(".tmp")
        temp.write_text(json.dumps(selected, indent=2), encoding="utf8")
        temp.chmod(0o600)
        temp.replace(PREFERENCES)
    return {task: dict(selected=selected.get(task, "default")
                       if isinstance(selected.get(task, "default"), str) and selected.get(task, "default") in items else "off",
                       choices=[[ident, p["name"]] for ident, p in items.items()])
            for task, items in profiles.items()}


def selected_profile(task):
    if not isinstance(task, str) or task not in ENGINES:
        raise ValueError("Unknown model task.")
    ident = selections().get(task, "default")
    profile = registry()[task].get(ident) if isinstance(ident, str) else None
    if ident == "off" or not profile:
        raise ValueError("Choose a model profile in Studio → Speech.")
    return profile
