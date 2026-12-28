// Numbers behind automatic balance and matching: measure a picture, then find the wheel settings
// that turn one set of levels into another. The formulas mirror the node shader.
export interface Levels {
  /** Dark, middle and bright level of red, green and blue, 0 to 1. */
  low: number[]
  mid: number[]
  high: number[]
  /** Average color strength. */
  chroma: number
}
export function measure(d: Uint8ClampedArray): Levels {
  const bins = [0, 1, 2].map(() => new Uint32Array(256))
  let chroma = 0,
    n = 0
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 128) continue
    for (let c = 0; c < 3; c++) bins[c][d[i + c]]++
    chroma += Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2])
    n++
  }
  const level = (part: number) =>
    bins.map((list) => {
      let sum = 0
      for (let v = 0; v < 256; v++) if ((sum += list[v]) >= n * part) return v / 255
      return 1
    })
  return { low: level(0.02), mid: level(0.5), high: level(0.98), chroma: n ? chroma / n / 255 : 0 }
}
/** A balanced version of the same picture: neutral ends, a calm middle, the mood kept. */
export function fit(l: Levels): Omit<Levels, 'chroma'> {
  const mean = (v: number[]) => (v[0] + v[1] + v[2]) / 3
  const mid = mean(l.mid),
    span = mean(l.high) - mean(l.low),
    floor = Math.min(0.04, mean(l.low)),
    room = Math.max(0.94, mean(l.high)) - floor
  // A picture with hardly any contrast, like a plain wall or fog, is not torn apart.
  const wide = Math.min(room, span * 3),
    sure = wide / room,
    part = span > 0.01 ? (mid - mean(l.low)) / span : 0.5
  // Where the middle lands by stretching alone, pulled a little to a medium gray.
  const there = mid * (1 - sure) + (floor + part * room) * sure,
    goal = there + (0.44 - there) * 0.15 * Math.min(1, mid / 0.15),
    low = Math.max(floor, Math.min(floor + room - wide, goal - part * wide)),
    high = low + wide
  // Colored light is usually meant, so most of it stays. Strong colors are a style, weak ones a mistake.
  const kept = Math.min(0.9, 0.3 + l.chroma * 2),
    cast = (from: number[], strength: number) => from.map((v) => (v - mean(from)) * strength),
    middle = cast(l.mid, kept),
    ends = (from: number[], v: number) => cast(from, kept).map((c, i) => v + c * sure + middle[i] * (1 - sure))
  return { low: ends(l.low, low), high: ends(l.high, high), mid: middle.map((c) => goal + c) }
}
/** Average color strength of a picture after these wheel settings. */
function strength(d: Uint8ClampedArray, wheels: Record<string, number>) {
  const tables = ['r', 'g', 'b'].map((name) => {
    const gain = 2 ** ((wheels['gain.' + name] / 100) * 1.2),
      lift = (wheels['lift.' + name] / 100) * 0.35,
      e = 2 ** ((-wheels['gamma.' + name] / 100) * 1.6)
    return Float32Array.from({ length: 256 }, (_, v) => Math.min(1, Math.max(0, (v / 255) * gain + lift * (1 - v / 255)) ** e))
  })
  let sum = 0,
    n = 0
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 128) continue
    const r = tables[0][d[i]], g = tables[1][d[i + 1]], b = tables[2][d[i + 2]]
    sum += Math.max(r, g, b) - Math.min(r, g, b)
    n++
  }
  return n ? sum / n : 0
}
/** Wheel settings that take a picture with the levels `from` to the levels `to`. */
export function solve(data: Uint8ClampedArray, from: Levels, to: Omit<Levels, 'chroma'> & { chroma?: number }): Record<string, number> {
  const out: Record<string, number> = {},
    round = (v: number) => Math.round(Math.max(-100, Math.min(100, v)) * 10) / 10
  const clean = (v: number) => Math.max(0.004, Math.min(0.996, v))
  ;['r', 'g', 'b'].forEach((name, c) => {
    const a = clean(from.low[c]),
      b = Math.max(a + 0.04, clean(from.high[c])),
      m = Math.max(a + 0.004, Math.min(b - 0.004, from.mid[c]))
    let e = 1,
      gain = 1,
      lift = 0
    for (let i = 0; i < 24; i++) {
      // Before the power, the ends have to be here.
      const low = clean(to.low[c]) ** (1 / e),
        high = Math.max(low + 0.02, clean(to.high[c]) ** (1 / e))
      lift = (high * a - low * b) / (a - b)
      gain = (low * (1 - b) - high * (1 - a)) / (a - b)
      const mid = Math.max(0.002, m * gain + lift * (1 - m))
      e = Math.max(0.4, Math.min(2.5, Math.log(clean(to.mid[c])) / Math.log(Math.min(0.995, mid))))
    }
    out[`gain.${name}`] = round((Math.log2(Math.max(0.05, gain)) / 1.2) * 100)
    out[`lift.${name}`] = round((lift / 0.35) * 100)
    out[`gamma.${name}`] = round((-Math.log2(e) / 1.6) * 100)
  })
  // Color strength once the wheels have done their work. A color cast is not strength.
  const now = strength(data, out)
  // Without a wish, pale pictures get a little more.
  const goal = to.chroma ?? Math.min(now * 1.15, Math.max(now, 0.35))
  if (now > 0.004) out.saturation = Math.round(Math.max(40, Math.min(180, (goal / now) * 100)))
  return out
}
/** Correction for a shot in a row of shots: balanced levels, and color strength pulled to the same middle. */
export function even(data: Uint8ClampedArray): Record<string, number> {
  const now = measure(data)
  // Night stays night, and a glare stays bright: only half of the way.
  const to = fit(now), half = (a: number[], b: number[], k: number) => a.map((v, i) => v + (b[i] - v) * k)
  return solve(data, now, { low: half(now.low, to.low, 0.8), mid: half(now.mid, to.mid, 0.6), high: half(now.high, to.high, 0.45), chroma: now.chroma > 0.22 ? 0.22 + (now.chroma - 0.22) * 0.55 : now.chroma * 1.08 })
}
