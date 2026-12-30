"""After `monocut --check-tools dist/check-tools.json`: install the speech model as the editor does, and let it hear dist/speech.wav."""
import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

got = json.loads(Path("dist/check-tools.json").read_text(encoding="utf8"))
base = Path.home() / ".monocut" / "base"
env = {**os.environ, "PATH": os.pathsep.join([str(base / "bin"), str(base / "media"), os.environ["PATH"]]),
       "UV_PYTHON_INSTALL_DIR": str(base / "python"), "UV_PYTHON_PREFERENCE": "only-managed"}
sound = Path("dist/speech.wav").resolve()
with tempfile.TemporaryDirectory() as folder:
    job = Path(folder)

    def work(task, options):
        (job / "options").write_text(json.dumps(options))
        if subprocess.run([got["python"], "-E", "-s", os.path.join(got["tools"], "worker.py"), task], cwd=job, env=env).returncode:
            raise SystemExit(task + ": " + (job / "error").read_text(encoding="utf8"))
        return json.loads((job / "result.json").read_text(encoding="utf8"))

    work("extensions-install", {"id": "whisper-small"})
    shutil.copy(sound, job / "input")
    (job / "script").write_text("")
    words = [w["text"].strip(" .,").lower() for w in work("transcribe", {"from": 0, "to": 5000, "language": "en"})]
print("heard:", " ".join(words))
if not {"window", "table"} <= set(words):
    raise SystemExit("The sentence was not understood.")
