"""Settings as one text file, ~/.monocut/settings.json. Comments and a comma after the last entry are allowed."""
import json
import os
import re
from pathlib import Path

FILE = Path.home() / ".monocut" / "settings.json"
LONGEST = 200_000


def plain(text):
    """JSON without `//` and `/* */` comments or trailing commas. Text in quotes stays as it is."""
    parts = re.findall(r'"(?:\\.|[^"\\])*"|//[^\n]*|/\*.*?\*/|[^"/]+|/', text, re.S)
    clean = "".join(" " if p.startswith(("//", "/*")) else p for p in parts)
    return re.sub(r'("(?:\\.|[^"\\])*")|,(\s*[}\]])', lambda m: m[1] or m[2], clean)


def parse(text):
    if not text.strip():
        return {}
    try:
        got = json.loads(plain(text))
    except ValueError as error:
        raise ValueError(f"settings.json has a mistake: {error}") from error
    if not isinstance(got, dict):
        raise ValueError("settings.json has to be one object in { }.")
    return got


def read():
    """The text, and its values. A broken file counts as empty and says why, so nothing stops working."""
    try:
        text = FILE.read_text(encoding="utf8")
    except OSError:
        return {"text": "", "values": {}, "problem": ""}
    try:
        return {"text": text, "values": parse(text), "problem": ""}
    except ValueError as error:
        return {"text": text, "values": {}, "problem": str(error)}


def values():
    return read()["values"]


def write(text):
    if not isinstance(text, str) or len(text) > LONGEST:
        raise ValueError("These settings are too long.")
    parse(text)
    FILE.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    part = FILE.with_suffix(".part")
    part.write_text(text, encoding="utf8")
    os.replace(part, FILE)
    return read()
