"""What this computer can do: memory, graphics card and free disk space. Only the standard library."""
import os
import platform
import shutil
import subprocess
import sys
from pathlib import Path

GB = 1024**3


def memory():
    """Total and available memory in bytes, or None where that is not known."""
    try:
        if sys.platform == "linux":
            lines = dict(line.split(":", 1) for line in Path("/proc/meminfo").read_text().splitlines())
            return int(lines["MemTotal"].split()[0]) * 1024, int(lines["MemAvailable"].split()[0]) * 1024
        if sys.platform == "win32":
            import ctypes

            class Status(ctypes.Structure):
                _fields_ = [("size", ctypes.c_ulong), ("load", ctypes.c_ulong)] + [
                    (name, ctypes.c_ulonglong) for name in ("total", "free", "page", "pagefree", "virtual", "virtualfree", "extended")]
            now = Status(size=ctypes.sizeof(Status))
            if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(now)):
                return now.total, now.free
        if sys.platform == "darwin":
            total = int(subprocess.run(["sysctl", "-n", "hw.memsize"], stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=5).stdout)
            lines = subprocess.run(["vm_stat"], stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=5).stdout
            size = int(lines.split("page size of ")[1].split()[0])
            count = {k.strip(): int(v.strip(" .")) for k, _, v in (line.partition(":") for line in lines.splitlines()[1:]) if v.strip(" .").isdigit()}
            return total, size * (count.get("Pages free", 0) + count.get("Pages inactive", 0) + count.get("Pages speculative", 0))
    except (OSError, ValueError, KeyError, IndexError, subprocess.SubprocessError):
        pass
    return None


def cards():
    """Graphics cards the models can use, best first."""
    try:
        found = subprocess.run(["nvidia-smi", "--query-gpu=name,memory.total,memory.free", "--format=csv,noheader,nounits"],
                               stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=8)
        out = []
        for line in found.stdout.splitlines():
            name, total, free = (part.strip() for part in line.rsplit(",", 2))
            out.append({"name": name, "total": round(int(total) / 1024, 1), "free": round(int(free) / 1024, 1)})
        if out:
            return sorted(out, key=lambda c: -c["total"])
    except (OSError, ValueError, subprocess.SubprocessError):
        pass
    if sys.platform == "darwin" and platform.machine() == "arm64":
        # Apple chips share their memory. About two thirds of it can be used for graphics.
        got = memory()
        if got:
            return [{"name": "Apple graphics", "total": round(got[0] / GB * 0.66, 1), "free": round(got[1] / GB * 0.66, 1)}]
    return []


def look():
    """Everything in GB."""
    ram = memory()
    return {
        "cores": os.cpu_count() or 1, "system": platform.system(),
        "memory": round(ram[0] / GB, 1) if ram else None, "memoryFree": round(ram[1] / GB, 1) if ram else None,
        "cards": cards(), "disk": round(shutil.disk_usage(Path.home()).free / GB, 1),
    }


def power(now, settings):
    """`light`, `balanced` or `full`: how much of this computer jobs may use. The setting wins over the guess."""
    chosen = settings.get("performance.mode", "auto")
    if chosen != "auto":
        return chosen
    card = now["cards"][0]["total"] if now["cards"] else 0
    if card >= 15.5 and (now["memory"] or 0) >= 30:
        return "full"
    return "balanced" if card >= 7.5 and (now["memory"] or 0) >= 15 else "light"


def graphics(now, settings):
    """Graphics memory in GB that jobs may plan with."""
    total = now["cards"][0]["total"] if now["cards"] else 0
    limit = settings.get("performance.maxGraphicsMemory") or 0
    return min(total, limit) if limit else total


def judge(needs, now, settings):
    """Whether a model suits this computer: `good`, `slow` or `no`, and why in plain words."""
    card, ram = graphics(now, settings), now["memory"]
    if ram and ram < needs.get("memory", 0):
        return "no", f"Needs {needs['memory']} GB of memory. This computer has {ram:.0f} GB."
    if card >= needs.get("graphics", 0):
        # Card makers count a little less than the round number.
        full = needs.get("graphicsFull", needs.get("graphics", 0)) - 0.5
        return "good", "Runs at full speed here." if card >= full else "Fits here by loading its parts one after another."
    if needs.get("processor"):
        return "slow", "Runs here without the graphics card, which is slow."
    return "no", f"Needs a graphics card with {needs['graphics']} GB." + (f" This one has {card:.0f} GB." if card else " None was found.")


def busy(needs, now):
    """A warning when other programs hold the memory a job needs right now."""
    out = []
    if now["cards"]:
        card = now["cards"][0]
        if card["total"] >= needs.get("graphics", 0) > card["free"]:
            out.append(f"Other programs use {card['total'] - card['free']:.1f} GB of the graphics memory. Close games, browsers with video or other AI tools if this fails.")
    if now["memoryFree"] is not None and now["memoryFree"] < needs.get("memoryFree", 3):
        out.append(f"Only {now['memoryFree']:.1f} GB of memory is free. Close programs you do not need.")
    return out
