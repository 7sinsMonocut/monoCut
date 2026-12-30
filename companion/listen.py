"""Whisper small, which writes down what is said. Its own environment and model are in ~/.monocut/listen."""
import os
import shutil
import subprocess
from pathlib import Path

HOME = Path.home() / ".monocut" / "listen"
MODEL = HOME / "model"
# The parts it needs are fixed too: newer ones have broken it.
PACKAGES = ["faster-whisper==1.2.1", "av==15.1.0", "ctranslate2==4.6.3", "onnxruntime==1.23.2", "tokenizers==0.22.1", "numpy==2.3.5"]
SOURCE = "https://huggingface.co/Systran/faster-whisper-small/resolve/536b0662742c02347bc0e980a01041f333bce120/"
FILES = {
    "config.json": "b55496ac7940a7ae47d2c01eab40edfd8701feec1229d9cce3b40014383fb828",
    "tokenizer.json": "fb7b63191e9bb045082c79fd742a3106a12c99513ab30df4a0d47fa6cb6fd0ab",
    "vocabulary.txt": "34ce3fe1c5041027b3f8d42912270993f986dbc4bb34cf27f951e34a1e453913",
    "model.bin": "3e305921506d8872816023e4c273e75d2419fb89b24da97b4fe7bce14170d671",
}


def state():
    from pack import ready
    return {"ready": ready(HOME) and all((MODEL / name).is_file() for name in FILES)}


def setup():
    from pack import environment, fetch
    from progress import tell
    environment(HOME, PACKAGES, "import faster_whisper", 2)
    for name, digest in FILES.items():
        if not (MODEL / name).is_file():
            tell("Downloading Whisper small", 0)
            fetch(SOURCE + name, digest, MODEL / name, lambda share: tell(None, share))
    return state()


def uninstall():
    shutil.rmtree(HOME, ignore_errors=True)
    return state()


def elsewhere():
    """Whether the job has to move into the environment of this model."""
    return "MONOCUT_LISTEN" not in os.environ and state()["ready"]


def run(task):
    """The same job again inside the environment, in the same folder."""
    from pack import python
    done = subprocess.run([str(python(HOME)), "-E", "-s", str(Path(__file__).resolve().parent / "worker.py"), task],
                          stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
                          env={**os.environ, "MONOCUT_LISTEN": str(MODEL), "HF_HUB_OFFLINE": "1"})
    if done.returncode:
        error = Path("error")
        raise ValueError(error.read_text(encoding="utf8") if error.exists() else "Listening failed: " + done.stderr.decode(errors="replace")[-300:])
