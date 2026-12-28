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
    words = {k: str(options.get(k) or "").strip() for k in ("prompt", "avoid")}
    if not words["prompt"] or max(map(len, words.values())) > 4000:
        raise ValueError("Describe the picture in up to 4000 characters.")
    out = {**words}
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
    """Called by the worker: `input` may hold a picture to change. `result.zip` holds the new pictures."""
    import extensions
    import machine
    import settings
    want = check(options)
    entry = extensions.find(options["model"]) if options.get("model") else extensions.choose("images")
    if not entry or entry["kind"] != "images" or not extensions.installed(entry):
        raise ValueError("Install a model for making pictures in Extensions first.")
    want["change"] = options.get("change") is True
    if want["change"] and not entry["options"].get("change"):
        raise ValueError(entry["name"] + " can only make new pictures. Choose a model that can change pictures.")
    now, wish = machine.look(), settings.values()
    want = {**entry["options"], **want}
    want.update(folder=str(extensions.folder(entry)), graphics=machine.graphics(now, wish), power=machine.power(now, wish))
    Path("images.json").write_text(json.dumps(want), encoding="utf8")
    ai.run(__file__, "The picture could not be made")
    with zipfile.ZipFile("result.part", "w", zipfile.ZIP_STORED) as out:
        for path in sorted(Path(".").glob("picture*.png")):
            out.write(path, path.name)
    Path("result.part").replace("result.zip")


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
    if want.get("reader"):
        tell("Reading your words")
        from transformers import Qwen3ForCausalLM
        reader = Qwen3ForCausalLM.from_pretrained(folder / "text_encoder", dtype=exact, device_map=device, local_files_only=True)
        if small and want["graphics"] < 9:
            shrink(reader)
        pipe = Kind.from_pretrained(folder, text_encoder=reader, transformer=None, vae=None, local_files_only=True)
        with torch.inference_mode():
            call["prompt_embeds"] = pipe.encode_prompt(want["prompt"], device=device, **want["reader"])[0]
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
        call.update(prompt=want["prompt"] + want.get("always", ""), negative_prompt=", ".join(filter(None, [want["avoid"], want.get("never")])))
        if small:
            pipe.enable_model_cpu_offload()
        else:
            pipe.to(device)
    pipe.vae.enable_tiling()
    if want["change"]:
        call["image"] = Image.open("input").convert("RGB")
        call["image"].thumbnail((1440, 1440))
    total = want["steps"] * want["count"]
    for i in range(want["count"]):
        tell(f"Painting {i + 1} of {want['count']}" if want["count"] > 1 else "Painting", i / want["count"])

        def step(_pipe, number, _time, kept, i=i):
            tell(None, (i * want["steps"] + number + 1) / total)
            return kept

        noise = torch.Generator("cpu").manual_seed(want["seed"] + i)
        picture = pipe(**call, generator=noise, callback_on_step_end=step).images[0]
        picture.save(f"picture{i}.png")


if __name__ == "__main__":
    try:
        paint()
    except Exception as exc:
        sys.exit(str(exc) or type(exc).__name__)
