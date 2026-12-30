"""What a web page cannot do for the recorder: the sound of the whole computer on Linux, live streaming,
and shortcuts that work while another program is in front."""
import json
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

PRESSES = ("record", "pause", "mark", "replay", "mute", "zoom", "swap") + tuple(f"scene{n}" for n in range(1, 10))
_waiting = []
_news = threading.Condition()
_streams = {}
_streams_lock = threading.Lock()


def recorder():
    """A command that writes what the loudspeakers play as 48 kHz stereo, 16 bit, to its output."""
    if not sys.platform.startswith("linux"):
        return None
    if shutil.which("pw-record"):
        return ["pw-record", "-P", "{ stream.capture.sink=true, node.name=monoCut }", "--rate", "48000", "--channels", "2", "--format", "s16", "--raw", "--latency", "10ms", "-"]
    if shutil.which("parec"):
        return ["parec", "-d", "@DEFAULT_MONITOR@", "--rate=48000", "--channels=2", "--format=s16le", "--raw", "--latency-msec=10", "--client-name=monoCut"]
    return None


def can():
    return {"sound": recorder() is not None, "stream": shutil.which("ffmpeg") is not None}


def sound(handler):
    """Sends the sound for as long as the page listens."""
    command = recorder()
    if not command:
        return handler.respond("The sound of the computer cannot be recorded here.", 400)
    process = subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    try:
        handler.send_response(200)
        handler.send_header("Content-Type", "application/octet-stream")
        handler.send_header("Cache-Control", "no-store")
        handler.end_headers()
        handler.close_connection = True
        while part := process.stdout.read1(8192):
            handler.wfile.write(part)
            handler.wfile.flush()
    except OSError:
        pass  # The page stopped listening.
    finally:
        process.terminate()
        process.wait(timeout=5)


class Stream:
    """One live broadcast. The page sends finished video, ffmpeg only packs it for the service."""

    def __init__(self, address, kbps):
        self.log = []
        self.process = subprocess.Popen(
            ["ffmpeg", "-hide_banner", "-loglevel", "warning", "-nostdin", "-fflags", "+genpts", "-f", "matroska", "-i", "pipe:0",
             "-map", "0:v:0", "-map", "0:a:0?", "-c:v", "copy", "-c:a", "aac", "-b:a", f"{kbps}k", "-ar", "48000", "-flvflags", "no_duration_filesize",
             "-f", "mpegts" if address.startswith("srt:") else "flv", address],
            stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        self.secret = address
        self.lock = threading.Lock()
        threading.Thread(target=self.listen, daemon=True).start()

    def listen(self):
        for line in self.process.stderr:
            self.log = [*self.log[-7:], line.decode("utf8", "replace").strip()]

    def why(self):
        time.sleep(0.2)
        # The address holds the private key of the channel, so it never shows up in a message.
        text = " ".join(self.log[-3:]).replace(self.secret, "the service")
        for part in filter(None, re.split(r"[/?]", self.secret.split("://", 1)[1])[2:]):
            text = text.replace(part, "…")
        return ("The service ended the broadcast. " + text)[:500]

    def write(self, data):
        with self.lock:
            if self.process.poll() is not None:
                raise ValueError(self.why())
            try:
                self.process.stdin.write(data)
                self.process.stdin.flush()
            except OSError:
                raise ValueError(self.why()) from None

    def close(self):
        try:
            self.process.stdin.close()
            self.process.wait(timeout=8)
        except (OSError, subprocess.TimeoutExpired):
            self.process.kill()


def stream_open(options):
    address = str(options.get("address", ""))
    if not re.fullmatch(r"(rtmps?|srt)://[^\s\x00-\x1f]{3,600}", address):
        raise ValueError("The address of the service has to begin with rtmp://, rtmps:// or srt://.")
    if not shutil.which("ffmpeg"):
        raise ValueError("Live streaming needs ffmpeg on this computer.")
    name = str(options.get("id", ""))
    if not re.fullmatch(r"[0-9a-f-]{36}", name):
        raise ValueError("Unknown broadcast.")
    with _streams_lock:
        for old in list(_streams):
            _streams.pop(old).close()
        _streams[name] = Stream(address, max(64, min(320, int(options.get("kbps", 160)))))
    return {}


def stream_part(name, data):
    with _streams_lock:
        stream = _streams.get(name)
    if not stream:
        raise ValueError("The broadcast is over.")
    stream.write(data)
    return {}


def stream_close(name):
    with _streams_lock:
        stream = _streams.pop(name, None)
    if stream:
        stream.close()
    return {}


def press(what):
    if what not in PRESSES:
        raise ValueError("Use one of: " + ", ".join(PRESSES))
    with _news:
        _waiting.append((time.monotonic(), what))
        _news.notify_all()
    return {}


def presses(seconds=25):
    """Waits for the next presses. Old ones do not count."""
    end = time.monotonic() + seconds
    with _news:
        while True:
            now = time.monotonic()
            got = [what for at, what in _waiting if now - at < 3]
            _waiting.clear()
            if got or now >= end:
                return got
            _news.wait(end - now)


def end():
    for name in list(_streams):
        stream_close(name)


def handle(handler, task, length):
    """Answers everything below /local/live/."""
    try:
        if task == "sound":
            return sound(handler)
        size = length(handler.headers, 64 * 1024**2 if task == "part" else 65536)
        if size is None:
            return handler.send_error(413)
        body = handler.rfile.read(size)
        if task == "part":
            return handler.respond(stream_part(handler.headers.get("X-Job", ""), body))
        options = json.loads(body or b"{}")
        if task == "can":
            return handler.respond(can())
        if task == "open":
            return handler.respond(stream_open(options))
        if task == "close":
            return handler.respond(stream_close(handler.headers.get("X-Job", "")))
        if task == "press":
            return handler.respond(press(str(options.get("what", ""))))
        if task == "presses":
            return handler.respond(presses())
        handler.send_error(404)
    except (ValueError, OSError) as error:
        try:
            handler.respond(str(error)[:500], 400)
        except OSError:
            pass


def command(what):
    """`monocut-tools press record` from a shortcut of the desktop reaches the running monoCut."""
    try:
        session = json.loads((Path.home() / ".monocut" / "session.json").read_text())
        request = urllib.request.Request(session["origin"] + "/local/live/press", json.dumps({"what": what}).encode(), {"X-MonoCut": session["token"]})
        urllib.request.urlopen(request, timeout=3).read()
    except urllib.error.HTTPError as error:
        sys.exit(json.loads(error.read()))
    except (OSError, ValueError, KeyError):
        sys.exit("monoCut Local Tools are not running.")
