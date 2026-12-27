"""The clean-up of cloned readings: a stray pop goes, real sounds stay. Needs numpy; run by tests/tidy.mjs."""
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "companion"))
from clone import RATE, tidy  # noqa: E402

rng = np.random.default_rng(1)


def sound(ms, level):
    return (rng.uniform(-1, 1, RATE * ms // 1000) * level).astype(np.float32)


def seconds(*parts):
    return len(tidy(np.concatenate(parts))) / RATE


speech, hush = sound(1500, 0.3), lambda ms: sound(ms, 0.0003)
plain = seconds(hush(300), speech, hush(300))
assert 1.5 <= plain <= 1.65, plain
# A pop, silence, then speech: as long as without the pop.
assert abs(seconds(sound(30, 0.03), hush(60), speech, hush(100)) - plain) < 0.06
assert abs(seconds(sound(20, 0.2), hush(300), speech, hush(100)) - plain) < 0.06
# A short loud word at the start, and the t that ends a word after its brief pause, stay.
assert seconds(hush(100), sound(80, 0.3), hush(60), speech, hush(300)) > plain + 0.08
assert seconds(hush(300), speech, hush(60), sound(30, 0.03), hush(300)) > plain + 0.06
# One level, no jump at either end, and nothing breaks on silence or a tiny sound.
done = tidy(np.concatenate([speech * 0.1, hush(50)]))
assert 0.08 < np.sqrt(np.mean(done**2)) < 0.12
assert abs(done[0]) < 0.001 and abs(done[-1]) < 0.001
tidy(np.zeros(RATE, np.float32)), tidy(np.zeros(5, np.float32))
print("Pops removed, word endings kept, one level")
