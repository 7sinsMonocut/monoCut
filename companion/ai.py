"""One environment for the models under Extensions, in ~/.monocut/ai. The song, voice and upscale packs keep their own."""
import os
import subprocess
from pathlib import Path

HOME = Path.home() / ".monocut" / "ai"
# The versions match the song pack, so both share one copy of the large files when `uv` installs them.
PACKAGES = [
    "torch==2.10.0", "torchaudio==2.10.0", "numpy==2.3.5", "scipy==1.17.0", "soundfile==0.13.1", "einops==0.8.2",
    "beartype==0.23.1", "rotary-embedding-torch==0.9.2", "PoPE-pytorch==0.2.2", "librosa==0.11.0", "packaging",
    "torchvision==0.25.0", "timm==1.0.24", "kornia==0.8.2", "diffusers==0.37.1", "transformers==4.57.6", "accelerate==1.12.0", "safetensors==0.8.0", "pillow==12.1.0",
]


def ready():
    """Installed, and with the packages of this version of monoCut."""
    import pack
    return pack.ready(HOME) and (HOME / "env" / "packages").is_file() and (HOME / "env" / "packages").read_text() == " ".join(PACKAGES)


def prepare():
    from pack import environment
    if ready():
        return
    (HOME / "env" / "ready").unlink(missing_ok=True)
    environment(HOME, PACKAGES, "import torch, torchaudio, diffusers, transformers, librosa, soundfile, PoPE_pytorch, rotary_embedding_torch, torchvision, timm, kornia", 12)
    (HOME / "env" / "packages").write_text(" ".join(PACKAGES))


def run(script, sorry):
    """Start a module here inside the environment. It ends with the job, so its model leaves the memory."""
    from pack import python
    done = subprocess.run([str(python(HOME)), "-I", str(Path(script).resolve()), "run"],
                          stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
                          env={**os.environ, "HF_HUB_OFFLINE": "1", "TRANSFORMERS_OFFLINE": "1", "PYTORCH_CUDA_ALLOC_CONF": "expandable_segments:True"})
    if done.returncode:
        said = done.stderr.decode(errors="replace").strip()
        if "out of memory" in said.lower():
            raise ValueError(sorry + ": the graphics card ran out of memory. Close other programs that use it, or choose a smaller model in Extensions.")
        raise ValueError(sorry + ": " + said.splitlines()[-1][-400:] if said else sorry + ".")
