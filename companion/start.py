"""Serve one offline editor on loopback, with optional local media workers.

    python3 start.py                 opens the editor in the browser
    python3 start.py --serve         only the workers, for the desktop program: says its address and key in one line of
                                     JSON and ends when its input does
    python3 start.py press record    a shortcut for the recorder
"""
import json
import os
import secrets
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
EDITOR = ROOT / "monoCut.html"
if not EDITOR.exists():
    EDITOR = ROOT.parent / "dist" / "monoCut.html"
TOKEN = secrets.token_urlsafe(32)
# One job that uses a model at a time: each is its own process, so its memory is free again before the next one loads.
SLOT = threading.Lock()
# Downloads may run beside a job.
FETCH = threading.Lock()
ACTIVE = {}
ACTIVE_LOCK = threading.Lock()
AGENT = {"context": None, "batch": None}
AGENT_LOCK = threading.Lock()
MODELS_LOCK = threading.Lock()
# Which kind of extension a job uses.
KINDS = {"stems": "stems", "cutout": "cutout", "image": "images", "smooth": "motion", "avatar": "avatar", "revoice": "revoice", "revoice-learn": "revoice", "song": "song", "speak": "voice", "upscale": "upscale", "transcribe": "listen", "align": "listen"}


def content_length(headers, maximum):
    try:
        size = int(headers.get("Content-Length", 0))
    except ValueError:
        return None
    return size if 0 <= size <= maximum else None


def stop(process):
    if process.poll() is None:
        if os.name == "posix":
            os.killpg(process.pid, signal.SIGTERM)
        else:
            # The model runs in a program below the worker, which has to go as well.
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(process.pid)], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def workspace():
    """Folder for job files. The usual temporary folder is memory on many Linux systems, too precious for whole songs."""
    folder = Path.home() / ".monocut" / "work"
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    for old in folder.glob("job-*"):
        # Left behind by a crash. Jobs end after an hour.
        if time.time() - old.stat().st_mtime > 86400:
            shutil.rmtree(old, ignore_errors=True)
    return folder


def free_memory():
    """Share of memory still available, or None where that is not known."""
    try:
        lines = dict(line.split(":", 1) for line in Path("/proc/meminfo").read_text().splitlines())
        return int(lines["MemAvailable"].split()[0]) / int(lines["MemTotal"].split()[0])
    except (OSError, KeyError, ValueError):
        return None


def least_memory():
    """A job stops when less than this share of the memory is left."""
    import settings
    value = settings.values().get("performance.keepMemoryFree", 8)
    return max(3, min(50, value)) / 100 if isinstance(value, (int, float)) else 0.08


def warning(kind):
    """What the user should know before a model loads, or an empty text."""
    import extensions
    import machine
    entry = extensions.choose(kind)
    return " ".join(machine.busy(entry["needs"], machine.look())) if entry else ""


def watch(process, seconds):
    """Wait for a job. It is stopped before the computer runs out of memory, which would take other programs down with it."""
    end, least = time.monotonic() + seconds, least_memory()
    while time.monotonic() < end:
        try:
            return process.wait(timeout=0.25)
        except subprocess.TimeoutExpired:
            free = free_memory()
            if free is not None and free < least:
                stop(process)
                raise ValueError("This job was stopped because the computer was almost out of memory. Close other programs or use a shorter file.")
    raise ValueError("The job took too long.")


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def respond(self, value, code=200, mime="application/json"):
        if isinstance(value, Path):
            size = value.stat().st_size
        else:
            if not isinstance(value, bytes):
                value = json.dumps(value).encode()
            size = len(value)
        self.send_response(code)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(size))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.end_headers()
        if isinstance(value, Path):
            with value.open("rb") as src:
                shutil.copyfileobj(src, self.wfile)
        else:
            self.wfile.write(value)

    def do_GET(self):
        # The page itself holds nothing private, and a browser cannot send the token when it opens one.
        # Every job below still needs it.
        if self.headers.get("Host") != HOST or self.path != "/" or not EDITOR.exists():
            return self.send_error(404)
        return self.respond(EDITOR, mime="text/html;charset=utf-8")

    def do_POST(self):
        if (self.headers.get("Host") != HOST or
                self.headers.get("Origin", ORIGIN) != ORIGIN or
                self.headers.get("X-MonoCut") != TOKEN):
            return self.send_error(403)
        self.connection.settimeout(60)
        task = self.path.removeprefix("/local/")
        job = self.headers.get("X-Job", "")
        if task == "models":
            size = content_length(self.headers, 65536)
            if size is None:
                return self.send_error(413)
            with MODELS_LOCK:
                try:
                    from models import configure
                    return self.respond(configure(json.loads(self.rfile.read(size) or b"{}")))
                except Exception as error:
                    return self.respond(str(error)[:500], 400)
        if task == "settings":
            size = content_length(self.headers, 512 * 1024)
            if size is None:
                return self.send_error(413)
            import settings
            try:
                body = json.loads(self.rfile.read(size) or b"{}")
                return self.respond(settings.write(body["text"]) if "text" in body else settings.read())
            except (ValueError, OSError) as error:
                return self.respond(str(error)[:500], 400)
        if task == "status":
            return self.status(job)
        if task == "cancel":
            if job:
                with ACTIVE_LOCK:
                    process = ACTIVE.get(job, {}).get("process")
                if process:
                    stop(process)
            return self.respond({})
        if task.startswith("live/"):
            import live
            return live.handle(self, task[5:], content_length)
        if task.startswith("agent/"):
            return self.agent(task)
        # Asking what is installed is quick, so it never waits for, or blocks, a real job.
        lock = None if task.endswith("-state") else FETCH if task.endswith(("-setup", "-install")) else SLOT
        if lock and not lock.acquire(blocking=False):
            with ACTIVE_LOCK:
                now = next((a["task"] for a in ACTIVE.values() if a["lock"] is lock), "")
            return self.respond("Another download is still running." if lock is FETCH else f"monoCut is still busy with another job{f' ({now})' if now else ''}. It finishes or can be cancelled first, so two models never fill the memory together.", 409)
        try:
            with tempfile.TemporaryDirectory(prefix="job-", dir=workspace()) as tmp:
                self.work(task, job, Path(tmp), lock)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception as error:
            self.respond(str(error)[:500], 400)
        finally:
            if lock:
                lock.release()

    def status(self, job):
        """What a running job does, for the window that waits for it."""
        with ACTIVE_LOCK:
            entry = ACTIVE.get(job)
        if not entry:
            return self.respond({})
        try:
            now = json.loads((entry["folder"] / "progress").read_text(encoding="utf8"))
        except (OSError, ValueError):
            now = {}
        self.respond({**now, "warning": entry["warning"]})

    def agent(self, task):
        size = content_length(self.headers, 1024 * 1024)
        if size is None:
            return self.send_error(413)
        try:
            body = json.loads(self.rfile.read(size) or b"{}")
        except ValueError:
            return self.send_error(400)
        with AGENT_LOCK:
            if task == "agent/open":
                AGENT.update(context=body, batch=None)
            elif task == "agent/close":
                AGENT.update(context=None, batch=None)
            elif AGENT["context"] is None:
                return self.respond("Share context from Agent Control first.", 409)
            elif task == "agent/context":
                return self.respond(AGENT["context"])
            elif task == "agent/offer":
                if AGENT["batch"] is not None:
                    return self.respond("A proposal is pending review.", 409)
                AGENT["batch"] = body
            elif task == "agent/take":
                batch = AGENT["batch"]
                AGENT.update(batch=None, context=None)
                return self.respond(batch)
            else:
                return self.send_error(404)
        self.respond({"ok": True})

    def work(self, task, job, folder, lock=None):
        size = content_length(self.headers, 512 * 1024**2)
        if size is None or size < 2 or task not in {
            "voice", "ocr", "transcribe", "align", "separate", "stereo", "search", "chapters", "pages",
            "upscale", "upscale-setup", "upscale-state",
            "speak", "voices-state", "voices-setup", "voices-add", "voices-remove",
            "song", "song-state", "song-setup",
            "media-state", "media-setup",
            "extensions-state", "extensions-install", "extensions-remove", "stems", "cutout", "image", "smooth", "avatar",
            "revoice", "revoice-state", "revoice-add", "revoice-learn", "revoice-remove",
        }:
            raise ValueError("Unknown job or file over 512 MiB.")
        header = self.rfile.readline(min(size, 65536))
        options = json.loads(header)
        (folder / "options").write_bytes(header)
        (folder / "script").write_text(options.get("script", ""), encoding="utf8")
        remaining = size - len(header)
        with (folder / "input").open("wb") as output:
            while remaining:
                part = self.rfile.read(min(remaining, 256 * 1024))
                if not part:
                    raise ValueError("Incomplete upload.")
                remaining -= len(part)
                output.write(part)
        # Its own empty input: with --serve this program waits on the input it has, and on Windows whoever shares it waits too.
        process = subprocess.Popen([sys.executable, str(ROOT / "worker.py"), task], stdin=subprocess.DEVNULL,
                                   cwd=folder, start_new_session=True, env={**os.environ, "MONOCUT_PROGRESS": str(folder / "progress")})
        entry = {"process": process, "task": task, "folder": folder, "lock": lock, "warning": ""}
        if job:
            with ACTIVE_LOCK:
                ACTIVE[job] = entry
        try:
            if task in KINDS:
                entry["warning"] = warning(KINDS[task])
            # Large models can take hours on a slow connection, and so does learning on a slow card.
            if watch(process, 6 * 3600 if lock is FETCH or task == "revoice-learn" else 3600):
                error = folder / "error"
                raise ValueError(error.read_text(encoding="utf8") if error.exists() else "Job stopped.")
        finally:
            if job:
                with ACTIVE_LOCK:
                    ACTIVE.pop(job, None)
            stop(process)
        for ext, mime in [("wav", "audio/wav"), ("zip", "application/zip"), ("json", "application/json")]:
            path = folder / ("result." + ext)
            if path.exists():
                return self.respond(path, mime=mime)
        raise ValueError("The worker produced no result.")


def listen(serve):
    """The same address at every start, because a browser keeps autosaved projects for each address on its own."""
    if serve:
        # The desktop program keeps its projects itself, so any address will do.
        return ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    note = Path.home() / ".monocut" / "port"
    try:
        port = int(note.read_text())
        server = ThreadingHTTPServer(("127.0.0.1", port if 1024 < port < 65536 else 0), Handler)
    except (OSError, ValueError):
        # The first start, or something else uses that port now.
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    try:
        note.write_text(str(server.server_port))
    except OSError:
        pass
    return server


if __name__ == "__main__":
    if sys.argv[1:2] == ["press"]:
        import live
        live.command(" ".join(sys.argv[2:]))
        sys.exit()
    serve = sys.argv[1:2] == ["--serve"]
    if not serve and not EDITOR.exists():
        sys.exit("Build the editor or put monoCut.html next to start.py.")
    config_dir = Path.home() / ".monocut"
    config_dir.mkdir(mode=0o700, exist_ok=True)
    import media
    media.paths()
    server = listen(serve)
    HOST = "127.0.0.1:" + str(server.server_port)
    ORIGIN = "http://" + HOST
    session = config_dir / "session.json"
    if session.exists():
        session.unlink()
    with os.fdopen(os.open(session, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as f:
        json.dump(dict(origin=ORIGIN, token=TOKEN), f)
    try:
        if serve:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            print(json.dumps({"port": server.server_port, "token": TOKEN}), flush=True)
            # The other end closes with the desktop program, however that ends.
            sys.stdin.buffer.read()
        else:
            print("monoCut local tools running. Close this terminal or use Ctrl+C to stop.", flush=True)
            webbrowser.open(ORIGIN + "/#local=" + TOKEN)
            server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        with ACTIVE_LOCK:
            running = [entry["process"] for entry in ACTIVE.values()]
        for process in running:
            stop(process)
        if "live" in sys.modules:
            sys.modules["live"].end()
        server.server_close()
        if session.exists() and json.loads(session.read_text())["token"] == TOKEN:
            session.unlink()
