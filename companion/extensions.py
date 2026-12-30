"""Models and tools that can be added and removed, one JSON file each.

Those that come with monoCut are in `extensions/`. Files with the same shape in ~/.monocut/extensions are added to them:

    {
      "id": "my-separator", "kind": "stems", "engine": "roformer", "name": "My separator", "version": "1.0",
      "by": "Me", "license": "MIT", "about": "What it does.",
      "needs": {"graphics": 4, "memory": 8, "processor": true}, "rank": 50,
      "files": [{"to": "model.ckpt", "url": "https://…", "sha256": "…", "size": 102}],
      "options": {"model": "bs_roformer", "weights": "model.ckpt", "config": "model.yaml"}
    }

An entry never holds code. It chooses one of the engines below and the files for it. A file can also have `path`, a file you already have.
"""
import importlib
import json
import os
import re
import shutil
from pathlib import Path

import machine
import settings

HOME = Path.home() / ".monocut"
OWN = HOME / "extensions"
SUPPLIED = Path(__file__).resolve().parent / "extensions"
# Each engine is a module here with `ready()`, `prepare()` and jobs. `pack` engines look after their own files.
ENGINES = {"roformer": "stems", "hdemucs": "stems", "birefnet": "cutout", "diffusers": "images", "rife": "smooth", "triposg": "character", "rvc": "revoice", "pack": None}
KINDS = {
    "listen": "Turn speech into words", "stems": "Separate voice and instruments", "cutout": "Remove backgrounds", "images": "Make pictures", "motion": "Smooth slow motion", "song": "Make and remake songs",
    "avatar": "Make a 3D avatar from one picture",
    "voice": "Read aloud with a cloned voice", "revoice": "Change a voice into another one", "upscale": "Enlarge pictures",
}
NAME = re.compile(r"[a-z0-9][a-z0-9.-]{0,59}")


def folder(entry):
    return HOME / "models" / entry["id"]


def checked(entry, own):
    """An entry with the right shape, or a reason in plain words."""
    if not isinstance(entry, dict):
        raise ValueError("it has to be one object in { }")
    for key in ("id", "kind", "engine", "name", "license"):
        if not isinstance(entry.get(key), str) or not entry[key].strip():
            raise ValueError(f'"{key}" is missing')
    if not NAME.fullmatch(entry["id"]):
        raise ValueError('"id" may hold small letters, digits, dots and dashes')
    if entry["kind"] not in KINDS:
        raise ValueError('"kind" has to be one of ' + ", ".join(KINDS))
    if entry["engine"] not in ENGINES or (own and entry["engine"] == "pack"):
        raise ValueError('"engine" has to be one of ' + ", ".join(e for e in ENGINES if e != "pack"))
    for key, kind in (("needs", dict), ("options", dict), ("files", list)):
        if not isinstance(entry.setdefault(key, kind()), kind):
            raise ValueError(f'"{key}" has the wrong shape')
    if any(isinstance(v, bool) != (k == "processor") or not isinstance(v, (int, float)) for k, v in entry["needs"].items()):
        raise ValueError('"needs" holds numbers in GB')
    for item in entry["files"]:
        to = item.get("to") if isinstance(item, dict) else None
        if not isinstance(to, str) or not re.fullmatch(r"(?!.*\.\.)[\w.-]+(/[\w.-]+)*", to):
            raise ValueError('every file needs a simple "to"')
        if "path" in item:
            if not own or not Path(str(item["path"])).expanduser().is_file():
                raise ValueError(f'the file for "{to}" was not found')
        elif not str(item.get("url", "")).startswith("https://") or not re.fullmatch(r"[0-9a-f]{64}", str(item.get("sha256", ""))):
            raise ValueError(f'"{to}" needs an https "url" and its "sha256"')
    return entry


def catalog():
    """All entries by id, and what is wrong with files that could not be used."""
    found, problems = {}, []
    for own, place in ((False, SUPPLIED), (True, OWN)):
        for file in sorted(place.glob("*.json")) if place.is_dir() else []:
            try:
                entry = checked(json.loads(file.read_text(encoding="utf8")), own)
                if entry["id"] in found:
                    raise ValueError("this id is already used")
                found[entry["id"]] = {**entry, "own": own}
            except (OSError, ValueError) as error:
                problems.append(f"{file.name}: {error}")
    return found, problems


def engine(entry):
    return importlib.import_module(entry["options"]["module"] if entry["engine"] == "pack" else ENGINES[entry["engine"]])


def installed(entry):
    if entry["engine"] == "pack":
        got = engine(entry).state()
        return bool(got.get(entry["options"].get("part", "ready")))
    return engine(entry).ready() and all(file(entry, item["to"]).is_file() for item in entry["files"])


def file(entry, name):
    """Where a file of an entry is on this computer."""
    for item in entry["files"]:
        if item["to"] == name and "path" in item:
            return Path(item["path"]).expanduser()
    return folder(entry) / name


def choose(kind, found=None, now=None):
    """The entry for a kind of work: the one set in the settings, or the best one that is installed and fits."""
    found = found or catalog()[0]
    now, wish = now or machine.look(), settings.values()
    asked = wish.get("models." + kind, "auto")
    own = [e for e in found.values() if e["kind"] == kind]
    if asked != "auto":
        entry = next((e for e in own if e["id"] == asked), None)
        if entry and installed(entry):
            return entry
    order = {"good": 0, "slow": 1}
    fitting = [(order[level], -e.get("rank", 0), e["id"]) for e in own if (level := machine.judge(e["needs"], now, wish)[0]) in order and installed(e)]
    return found[min(fitting)[2]] if fitting else None


def state():
    """Everything the Extensions panel shows."""
    found, problems = catalog()
    now, wish = machine.look(), settings.values()
    out, best = [], {}
    for e in found.values():
        level, why = machine.judge(e["needs"], now, wish)
        have = installed(e)
        out.append({
            **{k: e.get(k) for k in ("id", "kind", "name", "version", "by", "license", "about", "link", "needs", "own")},
            "kept": bool(e["files"]) and all("path" in item for item in e["files"]), "noSale": bool(e.get("noSale")), "size": e.get("size") or sum(item.get("size", 0) for item in e["files"]),
            "parts": e["options"].get("parts"), "change": bool(e["options"].get("change")), "fill": bool(e["options"].get("fill")),
            "installed": have, "fits": level, "why": why, "busy": machine.busy(e["needs"], now) if have else [],
        })
        # Recommended: the best one that runs well here.
        if level != "no" and (e["kind"] not in best or (level == "good", e.get("rank", 0)) > best[e["kind"]][0]):
            best[e["kind"]] = ((level == "good", e.get("rank", 0)), e["id"])
    used = {kind: (choose(kind, found, now) or {}).get("id") for kind in KINDS}
    return {
        "machine": {**now, "power": machine.power(now, wish)}, "kinds": KINDS, "extensions": out, "problems": problems,
        "best": {k: v[1] for k, v in best.items()}, "used": used, "folder": str(OWN),
        "shared": bool(importlib.import_module("ai").ready()),
    }


def find(ident):
    entry = catalog()[0].get(ident)
    if not entry:
        raise ValueError("This extension was not found.")
    return entry


def borrowed(entry, item):
    """Two models can use the same file. A second name for it takes no space, and stays when the other model is removed."""
    for other in catalog()[0].values():
        for same in other["files"]:
            there, here = file(other, same["to"]), file(entry, item["to"])
            if same.get("sha256") == item["sha256"] and there != here and "path" not in same and there.is_file():
                here.parent.mkdir(parents=True, exist_ok=True)
                try:
                    os.link(there, here)
                except OSError:
                    shutil.copyfile(there, here)
                return True
    return False


def install(ident):
    from pack import fetch
    from progress import tell
    entry = find(ident)
    if entry["engine"] == "pack":
        tell("Downloading " + entry["name"])
        engine(entry).setup(*([entry["options"]["part"]] if entry["options"].get("part") else []))
        return state()
    size = sum(item.get("size", 0) for item in entry["files"]) / 1024
    if shutil.disk_usage(Path.home()).free / 1024**3 < size + 2:
        raise ValueError(f"This needs {size + 2:.0f} GB of free space.")
    if not engine(entry).ready():
        tell("Preparing the shared software. This happens once.")
        engine(entry).prepare()
    missing = [item for item in entry["files"] if not file(entry, item["to"]).is_file() and not borrowed(entry, item)]
    for i, item in enumerate(missing):
        tell(f"Downloading {entry['name']}, file {i + 1} of {len(missing)}", 0)
        fetch(item["url"], item["sha256"], file(entry, item["to"]), lambda share: tell(None, share))
    return state()


def remove(ident):
    """Delete the files of an entry. Recordings and entries of the user stay."""
    entry = find(ident)
    if entry["engine"] == "pack":
        engine(entry).uninstall(*([entry["options"]["part"]] if entry["options"].get("part") else []))
    else:
        shutil.rmtree(folder(entry), ignore_errors=True)
    return state()
