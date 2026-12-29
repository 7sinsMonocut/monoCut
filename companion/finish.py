"""Last touches on music from the song model.

It sometimes leaves single clicks, and a piece often comes to its end some seconds before the time that was asked for.
`mend` fills the clicks from the sound around them, `lengthen` plays a passage twice where the music matches itself best.
Runs inside the environment of the song model.
"""
import numpy as np

BEFORE, AFTER, ORDER = 26, 40, 60


def clicks(x):
    """Places where the finest detail jumps and is gone within 1.5 ms. A drum or a plucked string rings longer. `x` is samples by channels."""
    fine = np.abs(np.diff(x, n=3, axis=0)).max(1)
    count = len(fine) // 480
    blocks = fine[:count * 480].reshape(count, 480)
    top, at = blocks.max(1), blocks.argmax(1)
    found = []
    for i in np.flatnonzero(top > 0.006):
        p = i * 480 + int(at[i])
        if 1400 <= p <= len(fine) - 1400 and top[i] > 5 * max(fine[p - 300:p - 24].max(), fine[p + 72:p + 350].max()):
            found.append(p)
    return found


def fill(y, start, end):
    """What belongs between two samples, continued from both sides by linear prediction."""
    from scipy.linalg import lstsq, solve_toeplitz
    edge, n = 1200, end - start
    if start < edge or end + edge > len(y):
        return y[start:end]
    around = y[start - edge:end + edge].copy()
    guess = around.copy()
    guess[edge:edge + n] = 0
    for _ in range(3):
        same = np.correlate(guess, guess, "full")[len(guess) - 1:len(guess) + ORDER].copy()
        if same[0] < 1e-9:
            return guess[edge:edge + n]
        same[0] *= 1 + 1e-7
        rule = np.r_[1, -solve_toeplitz(same[:ORDER], same[1:ORDER + 1])]
        left, right = np.zeros((n + ORDER, n)), np.zeros(n + ORDER)
        for i in range(n + ORDER):
            for j in range(ORDER + 1):
                q = i - j
                if 0 <= q < n:
                    left[i, q] = rule[j]
                else:
                    right[i] -= rule[j] * around[edge + q]
        guess[edge:edge + n] = lstsq(left, right)[0]
    return guess[edge:edge + n]


def mend(x):
    """Removes clicks in place and returns how many there were."""
    first = 0
    for again in range(6):
        found = clicks(x)
        first = first or len(found)
        if not found:
            break
        for p in found:
            start, end = p - BEFORE - 8 * again, p + AFTER + 8 * again
            for side in range(x.shape[1]):
                x[start:end, side] = fill(x[:, side], start, end)
    return first


def last(x, rate):
    """The second in which the music is still playing for the last time."""
    size = rate // 100
    power = (x[:len(x) // size * size] ** 2).mean(1).reshape(-1, size).mean(1)
    loud = 10 * np.log10(np.convolve(power, np.ones(20) / 20, "same") + 1e-12)
    return float(np.flatnonzero(loud > np.percentile(loud, 75) - 17)[-1]) / 100


def lengthen(x, rate, seconds):
    """Music that plays until `seconds` when it ended before. Unchanged when it is long enough or never repeats itself."""
    for _ in range(4):
        longer = repeat(x, rate, seconds)
        if longer is x:
            break
        x = longer
    return x


def repeat(x, rate, seconds):
    """Plays one passage twice, at most half of the music at once."""
    ends = last(x, rate)
    lack = seconds - ends
    if lack <= 0.5 or ends < 9:
        return x
    mono, hop = x.mean(1), rate // 50
    count = (len(mono) - 4096) // hop
    window = np.hanning(4096)
    spectrum = np.stack([np.abs(np.fft.rfft(mono[i * hop:i * hop + 4096] * window)) for i in range(count)])
    edges = np.unique(np.geomspace(4, 1300, 73).astype(int))
    look = np.log(1e-3 + np.stack([spectrum[:, a:b].mean(1) for a, b in zip(edges[:-1], edges[1:])], 1))
    look -= look.mean(0)
    look /= np.linalg.norm(look, axis=1, keepdims=True) + 1e-9
    best = (0.3, 0, 0)
    for back in range(int(min(lack, ends * 0.45) * 50) + 1, int(min(lack + 9, ends * 0.7) * 50)):
        low, high = 100, int((ends - 2.5) * 50) - back
        if high <= low:
            break
        # How alike the second and a half around both places sound. A longer repetition has to earn it.
        alike = np.convolve((look[back:] * look[:-back]).sum(1), np.ones(75) / 75, "same")
        i = low + int(np.argmax(alike[low:high]))
        score = alike[i] - 0.004 * (back / 50 - lack)
        if score > best[0]:
            best = (score, i + back, back)
    _, at, back = best
    if not back:
        return x
    at, back, half = at * hop + 2048, back * hop, rate // 10
    here = mono[at - half:at + half]

    def fits(shift):
        return float(here @ mono[at - back + shift - half:at - back + shift + half])
    near = max(range(-480, 481, 4), key=fits)
    back -= max(range(near - 3, near + 4), key=fits)
    there = mono[at - back - half:at - back + half]
    power = 1 if np.corrcoef(here, there)[0, 1] < 0.3 else 2
    size = rate // 8
    turn = np.linspace(0, np.pi / 2, 2 * size)[:, None]
    joined = x[at - size:at + size] * np.cos(turn) ** power + x[at - back - size:at - back + size] * np.sin(turn) ** power
    out = np.concatenate([x[:at - size], joined, x[at - back + size:]])
    return out / max(1, np.abs(out).max() / 0.999)


def finish(path, seconds=None):
    """Mends a file and, when `seconds` is given, makes sure its music lasts that long."""
    import soundfile
    x, rate = soundfile.read(path, dtype="float64", always_2d=True)
    if len(x) < rate * 3:
        return
    kind = soundfile.info(path).subtype
    changed = mend(x)
    longer = lengthen(x, rate, seconds) if seconds else x
    if changed or longer is not x:
        soundfile.write(path, longer, rate, subtype=kind)
