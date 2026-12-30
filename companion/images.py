"""Make a picture from words, or change one, with the model chosen in Extensions.

The parts of a model take turns on the graphics card: first the reader of the words, then the painter. Each leaves before the next one loads.
"""
import json
import sys
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent)) if sys.argv[1:] == ["run"] else None
import ai  # noqa: E402
from progress import tell  # noqa: E402

ready, prepare = ai.ready, ai.prepare


def check(options):
    many = options.get("prompts", [options.get("prompt")])
    if not isinstance(many, list) or not 1 <= len(many) <= 12:
        raise ValueError("Between 1 and 12 different pictures can be made in one go.")
    out = {"prompts": [str(p or "").strip() for p in many], "avoid": str(options.get("avoid") or "").strip()}
    if not all(out["prompts"]) or max(map(len, [*out["prompts"], out["avoid"]])) > 4000:
        raise ValueError("Describe the picture in up to 4000 characters.")
    for name, low, high, fallback in (("width", 256, 2048, 1024), ("height", 256, 2048, 1024), ("count", 1, 4, 1), ("seed", 0, 2**31 - 1, 0)):
        value = options.get(name, fallback)
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not low <= value <= high:
            raise ValueError(f"{name.capitalize()} has to be between {low} and {high}.")
        out[name] = int(value)
    if out["width"] * out["height"] > 2_400_000:
        raise ValueError("Choose a picture of at most 2.4 megapixels. It can be enlarged afterwards.")
    out["width"], out["height"] = (round(out[k] / 16) * 16 for k in ("width", "height"))
    return out


def job(options):
    """Called by the worker: `input` may hold a picture to change. `result.zip` holds the new pictures.

    `prompts` asks for several different pictures, which is much faster than one job for each: the model loads once.
    """
    import extensions
    import machine
    import settings
    want = check(options)
    entry = extensions.find(options["model"]) if options.get("model") else extensions.choose("images")
    if not entry or entry["kind"] != "images" or not extensions.installed(entry):
        raise ValueError("Install a model for making pictures in Extensions first.")
    want["fill"] = options.get("fill") is True
    want["change"] = options.get("change") is True or want["fill"]
    if want["change"] and not entry["options"].get("change"):
        raise ValueError(entry["name"] + " can only make new pictures. Choose a model that can change pictures.")
    if want["fill"] and not entry["options"].get("fill"):
        raise ValueError(entry["name"] + " cannot fill a part of a picture. Choose FLUX.2 klein.")
    now, wish = machine.look(), settings.values()
    want = {**entry["options"], **want}
    want.update(folder=str(extensions.folder(entry)), graphics=machine.graphics(now, wish), power=machine.power(now, wish))
    Path("images.json").write_text(json.dumps(want), encoding="utf8")
    ai.run(__file__, "The picture could not be made")
    with zipfile.ZipFile("result.part", "w", zipfile.ZIP_STORED) as out:
        for path in sorted(Path(".").glob("picture*.png")):
            out.write(path, path.name)
    Path("result.part").replace("result.zip")


class Around:
    """Holds everything outside the hole at the original picture while the model paints inside it."""

    def __init__(self, pipe, want, picture, alpha, device):
        import numpy
        import torch
        self.open = numpy.asarray(alpha) < 8
        self.pipe, self.device, self.size = pipe, device, (want["height"], want["width"])
        ready = pipe.image_processor.preprocess(picture, height=want["height"], width=want["width"])
        with torch.inference_mode():
            self.clean, _ = pipe.prepare_image_latents([ready], 1, None, device, pipe.vae.dtype)
        self.clean = self.clean.float()
        # One number for each 16 x 16 pixels, in the order the model reads them.
        rows, columns = want["height"] // 16, want["width"] // 16
        open_part = 1 - numpy.asarray(alpha, dtype="float32") / 255
        blocks = open_part.reshape(rows, 16, columns, 16).max(axis=(1, 3))
        self.inside = torch.from_numpy(blocks.reshape(1, rows * columns, 1)).to(device)

    def start(self, generator):
        import torch
        rows, columns = self.size[0] // 16, self.size[1] // 16
        noise = torch.randn((1, self.clean.shape[-1], rows, columns), generator=generator)
        self.noise = noise.flatten(2).transpose(1, 2).to(self.device)
        return noise.to(self.device, self.pipe.transformer.dtype)

    def __call__(self, kept, number):
        left = float(self.pipe.scheduler.sigmas[number + 1])
        now = kept["latents"]
        around = (1 - left) * self.clean + left * self.noise
        kept["latents"] = (self.inside * now.float() + (1 - self.inside) * around).to(now.dtype)
        return kept

    def untouched(self, picture):
        """Now and then the model leaves the gray as it is."""
        import numpy
        inside = numpy.asarray(picture.convert("RGB"), dtype="float32")[self.open]
        return len(inside) > 0 and abs(inside.mean(0) - 128).max() < 24 and inside.std(0).max() < 9


def hole(pipe, want, device):
    """The picture with its see-through part painted gray, and what keeps the rest as it is."""
    from PIL import Image
    source = Image.open("input").convert("RGBA").resize((want["width"], want["height"]), Image.LANCZOS)
    alpha, picture = source.getchannel("A"), source.convert("RGB")
    given = Image.composite(picture, Image.new("RGB", picture.size, (128, 128, 128)), alpha)
    return given, Around(pipe, want, given, alpha, device)


def paint():
    import gc

    import diffusers
    import torch
    from PIL import Image
    want = json.loads(Path("images.json").read_text(encoding="utf8"))
    device = "cuda" if torch.cuda.is_available() else "mps" if torch.backends.mps.is_available() else "cpu"
    exact = torch.bfloat16 if want.get("exact") == "bfloat16" else torch.float16
    exact = exact if device != "cpu" else torch.float32
    folder = Path(want["folder"])
    Kind = getattr(diffusers, want["pipeline"])
    # With little graphics memory the weights are kept in 8 bits and widened while they are used.
    small = device == "cuda" and want["graphics"] < want.get("roomy", 0)

    def shrink(model):
        diffusers.hooks.apply_layerwise_casting(model, torch.float8_e4m3fn, exact, skip_modules_pattern=("norm", "embed"))

    def clear():
        gc.collect()
        if device == "cuda":
            torch.cuda.empty_cache()

    call = {"width": want["width"], "height": want["height"], "num_inference_steps": want["steps"], "guidance_scale": want["guidance"]}
    if "reader" in want:
        tell("Reading your words")
        from transformers import Qwen3ForCausalLM
        reader = Qwen3ForCausalLM.from_pretrained(folder / "text_encoder", dtype=exact, device_map=device, local_files_only=True)
        if small and want["graphics"] < 9:
            shrink(reader)
        pipe = Kind.from_pretrained(folder, text_encoder=reader, transformer=None, vae=None, local_files_only=True)
        with torch.inference_mode():
            asked = [{"prompt_embeds": pipe.encode_prompt(words, device=device, **want["reader"])[0]} for words in want["prompts"]]
        del pipe, reader
        clear()
        tell("Loading the model")
        part = getattr(diffusers, want["painter"])
        if want.get("weights"):
            painter = part.from_single_file(str(folder / want["weights"]), config=str(folder / "transformer"), torch_dtype=exact, local_files_only=True)
        else:
            painter = part.from_pretrained(folder / "transformer", torch_dtype=exact, local_files_only=True)
        if small:
            shrink(painter)
        pipe = Kind.from_pretrained(folder, text_encoder=None, tokenizer=None, transformer=painter, torch_dtype=exact, local_files_only=True)
        pipe.to(device)
    else:
        tell("Loading the model")
        pipe = Kind.from_pretrained(folder, torch_dtype=exact, local_files_only=True, add_watermarker=False)
        asked = [{"prompt": words + want.get("always", "")} for words in want["prompts"]]
        call.update(negative_prompt=", ".join(filter(None, [want["avoid"], want.get("never")])))
        if small:
            pipe.enable_model_cpu_offload()
        else:
            pipe.to(device)
    pipe.vae.enable_tiling()
    keep = None
    if want["fill"]:
        call["image"], keep = hole(pipe, want, device)
    elif want["change"]:
        call["image"] = Image.open("input").convert("RGB")
        call["image"].thumbnail((1440, 1440))
    pictures = [words for words in asked for _ in range(want["count"])]
    total = want["steps"] * len(pictures)
    for i, words in enumerate(pictures):
        tell(f"Painting {i + 1} of {len(pictures)}" if len(pictures) > 1 else "Painting", i / len(pictures))

        def step(_pipe, number, _time, kept, i=i):
            tell(None, (i * want["steps"] + number + 1) / total)
            return keep(kept, number) if keep else kept

        for again in range(3):
            noise = torch.Generator("cpu").manual_seed(want["seed"] + i + again * 1000)
            if keep:
                call["latents"] = keep.start(noise)
            picture = pipe(**call, **words, generator=noise, callback_on_step_end=step).images[0]
            if not keep or not keep.untouched(picture):
                break
        picture.save(f"picture{i:02}.png")


if __name__ == "__main__":
    try:
        paint()
    except Exception as exc:
        sys.exit(str(exc) or type(exc).__name__)
