"""Checks companion/finish.py: clicks go, drums stay, and music that ends early goes on."""
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "companion"))
from finish import clicks, last, lengthen, mend  # noqa: E402

RATE = 48000
seconds, bar = 30, 2.0
t = np.arange(RATE * seconds) / RATE
notes = [220, 262, 330, 294]
note = t % (bar / 4)
shape = np.clip(note / 0.004, 0, 1) * np.clip((bar / 4 - note) / 0.01, 0, 1) * np.exp(-note * 5)
tune = sum(np.sin(2 * np.pi * f * t) * ((t % bar) // (bar / 4) == i) * shape for i, f in enumerate(notes))
noise = np.random.default_rng(1).normal(size=len(t))
drum = noise * np.exp(-(t % 1.0) * 60) * 0.4
music = (tune * 0.3 + drum * 0.3) * np.clip((24 - t) / 0.5, 0, 1)
music = np.stack([music, music * 0.8], 1) + noise[:, None] * 1e-4

clean = music.copy()
assert mend(clean) <= 1, "drums are no clicks"
hurt = music.copy()
places = [int(RATE * s) for s in (3.31, 7.77, 12.4, 15.83, 20.35)]
for p in places:
    hurt[p:p + 3] += [[0.5, 0.4], [-0.6, -0.5], [0.3, 0.2]]
assert len(clicks(hurt)) >= 5, "clicks are found"
mend(hurt)
assert not clicks(hurt), "clicks are gone"
left = max(np.abs(hurt[p - 40:p + 60] - music[p - 40:p + 60]).max() for p in places)
assert left < 0.02, f"filled with what was there: {left}"
away = np.ones(len(hurt), bool)
for p in places:
    away[p - 400:p + 400] = False
assert np.abs(hurt - music)[away].max() < 0.02, "the rest is untouched"

assert abs(last(music, RATE) - 23.8) < 0.7, last(music, RATE)
longer = lengthen(music, RATE, 29)
end = last(longer, RATE)
assert 28.4 < end < 38, f"plays on: {end}"
added = (len(longer) - len(music)) / RATE
assert abs(added / bar - round(added / bar)) < 0.02, f"repeats whole bars: {added}"
level = np.sqrt((longer[:int((end - 1) * RATE)] ** 2).mean(1))[:int(end - 1) * RATE].reshape(-1, RATE).mean(1)
assert level.min() > level.max() * 0.5, "no hole at the join"
assert lengthen(music, RATE, 20) is music, "long enough already"
print(f"Clicks mended, drums kept, {added:.1f} s of music added")
