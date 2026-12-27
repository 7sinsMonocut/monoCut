"""Experimental, bounded-memory native export of monoCut straight cuts."""
import argparse
import hashlib
import json
import subprocess
import tempfile
import time
import zipfile
from pathlib import Path


def checked_asset(archive, asset, dest):
    entry = archive.getinfo(asset["path"])
    if entry.file_size != asset["size"] or entry.file_size > 2 << 30:
        raise ValueError("Incorrect media size.")
    digest = hashlib.sha256()
    with archive.open(entry) as src, dest.open("wb") as out:
        while chunk := src.read(1024 * 1024):
            digest.update(chunk)
            out.write(chunk)
    if digest.hexdigest() != asset["sha256"].lower():
        raise ValueError("Checksum failed for " + asset["name"])


def render(project, output, work):
    with zipfile.ZipFile(project) as archive:
        if archive.getinfo("project.json").file_size > 32 << 20:
            raise ValueError("Project manifest too large.")
        p = json.loads(archive.read("project.json"))
        studio = p.get("plugins", {}).get("studio", {})
        if p.get("schemaVersion") != 1 or not p.get("clips"):
            raise ValueError("Choose a timeline with video clips.")
        if (p.get("textCues") or studio.get("tracks") or studio.get("blur") or
                studio.get("visual", "off") != "off"):
            raise ValueError("Use Studio export to include layers, visualizers, blur or captions.")
        assets = {a["id"]: a for a in p["assets"]}
        settings = p.get("exportSettings", {})
        eco = settings.get("eco", False)
        edge = 854 if eco else min(3840, max(128, int(settings.get("edge", 1280))))
        fps = 24 if eco else min(60, max(1, int(settings.get("fps", 30))))
        mbps = 1 if eco else min(24, max(1, int(settings.get("mbps", 3))))
        paths = {}
        parts = []
        common = ["-v", "error", "-protocol_whitelist", "file,pipe", "-format_whitelist",
                  "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm"]
        for idx, clip in enumerate(p["clips"]):
            asset = assets[clip["assetId"]]
            start, end = int(clip["inMs"]), int(clip["outMs"])
            if asset.get("kind", "video") != "video" or not 0 <= start < end <= asset["durationMs"]:
                raise ValueError("Invalid source range.")
            if asset["id"] not in paths:
                if sum(path.stat().st_size for path, _ in paths.values()) + asset["size"] > 2 << 30:
                    raise ValueError("Project exceeds the 2 GiB asset budget.")
                path = work / f"source-{idx}"
                checked_asset(archive, asset, path)
                probe = subprocess.check_output(["ffprobe", *common, "-show_streams", "-of", "json", str(path)])
                streams = json.loads(probe)["streams"]
                paths[asset["id"]] = (path, streams)
            path, streams = paths[asset["id"]]
            if not idx:
                video = next(s for s in streams if s["codec_type"] == "video")
                scale = min(1, edge / max(video["width"], video["height"]))
                w, h = (max(2, int(video[k] * scale / 2) * 2) for k in ("width", "height"))
            sound = not clip.get("muted") and any(s["codec_type"] == "audio" for s in streams)
            args = ["ffmpeg", "-nostdin", *common, "-ss", str(start / 1000), "-i", str(path)]
            if not sound:
                args += ["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"]
            name = f"part-{idx}.mkv"
            args += ["-t", str((end - start) / 1000), "-map", "0:v:0", "-map", "0:a:0" if sound else "1:a:0",
                     "-vf", f"scale={w}:{h}:force_original_aspect_ratio=decrease,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps={fps}",
                     "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-threads", "2",
                     "-b:v", f"{mbps}M", "-af", "apad", "-c:a", "pcm_s16le", "-ar", "48000", "-ac", "2", str(work / name)]
            print(f"Rendering clip {idx+1}/{len(p['clips'])}", flush=True)
            subprocess.run(args, check=True)
            parts.append(f"file '{name}'")
    listing = work / "clips.txt"
    listing.write_text("\n".join(parts), encoding="utf8")
    completed = work / "output.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-nostdin", "-f", "concat", "-safe", "1",
                    "-i", str(listing), "-c:v", "copy", "-c:a", "aac", "-movflags", "+faststart", str(completed)], check=True)
    output.hardlink_to(completed)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    if args.output.exists() or args.output.suffix.lower() != ".mp4":
        parser.error("Choose an unused .mp4 output name.")
    start = time.monotonic()
    with tempfile.TemporaryDirectory(dir=args.output.resolve().parent) as tmp:
        render(args.project, args.output, Path(tmp))
    print(f"Finished in {time.monotonic()-start:.1f} s, {args.output.stat().st_size} bytes")
