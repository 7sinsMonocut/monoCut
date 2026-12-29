"""What a job is doing, for the window that waits for it. Kept in a small file beside the job."""
import json
import os
from pathlib import Path

NOW = {"text": "", "share": None}


def said(place):
    try:
        return json.loads(Path(place).read_text(encoding="utf8"))["text"]
    except (OSError, TypeError, ValueError, KeyError):
        return ""


def tell(text=None, share=None):
    """`text` says what happens, `share` is how much is done from 0 to 1. Leave one out to keep it."""
    place = os.environ.get("MONOCUT_PROGRESS")
    # A job inside another one fills only its span, and the outer one says what happens.
    span = os.environ.get("MONOCUT_SPAN")
    if span:
        if share is None:
            return
        low, high = map(float, span.split())
        text, share = None, low + (high - low) * float(share)
        NOW["text"] = NOW["text"] or said(place)
    if text is not None:
        NOW.update(text=text, share=None)
    if share is not None:
        NOW["share"] = round(float(share), 3)
    if place:
        part = Path(place + ".part")
        try:
            part.write_text(json.dumps(NOW), encoding="utf8")
            part.replace(place)
        except OSError:
            pass
