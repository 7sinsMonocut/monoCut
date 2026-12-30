// The fine surface of skin and how light spreads below it.
// Both parts come from Humanoit, https://github.com/azakhary/humanoit (MIT License),
// Copyright (c) 2026 Avetis Zakharyan and Humanoit contributors. The full text is in LICENSES/humanoit.txt.
// Written over in TypeScript and shortened for monoCut.
import { DataTexture, DataUtils, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat } from 'three'

/** Six soft bells that together spread light as skin does: width in millimetres, share of red, green and blue. */
const PROFILE = [
  [0.08, 0.233, 0.455, 0.649], [0.22, 0.1, 0.336, 0.344], [0.432, 0.118, 0.198, 0],
  [0.753, 0.113, 0.007, 0.007], [1.411, 0.358, 0.004, 0], [2.722, 0.078, 0, 0],
]
const WIDE = 129, HIGH = 65
let spread: DataTexture | undefined
/** What light around a curve adds, by the angle to the light (across) and the curve (up). */
export function diffusion() {
  if (spread) return spread
  const data = new Uint16Array(WIDE * HIGH * 4)
  for (let j = 0; j < HIGH; j++) {
    const curve = 1.5 * (j / (HIGH - 1)) ** 2, samples: number[][] = []
    for (const [sigma, r, g, b] of PROFILE)
      for (let i = -32; i <= 32; i++) {
        const t = i / 8, angle = curve * sigma * t
        if (Math.abs(angle) <= Math.PI) samples.push([Math.cos(angle), Math.sin(angle), Math.exp(-0.5 * t * t), r, g, b])
      }
    for (let i = 0; i < WIDE; i++) {
      const cos = (i * 2) / (WIDE - 1) - 1, sin = Math.sqrt(1 - cos * cos), sum = [0, 0, 0], all = [0, 0, 0]
      for (const [x, y, w, ...rgb] of samples) {
        const light = w * (Math.max(0, x * cos + y * sin) - Math.max(0, cos))
        for (let c = 0; c < 3; c++) (sum[c] += light * rgb[c]), (all[c] += w * rgb[c])
      }
      for (let c = 0; c < 3; c++) data[(j * WIDE + i) * 4 + c] = DataUtils.toHalfFloat(sum[c] / all[c])
    }
  }
  spread = new DataTexture(data, WIDE, HIGH, RGBAFormat, HalfFloatType)
  spread.magFilter = spread.minFilter = LinearFilter
  spread.needsUpdate = true
  return spread
}

const TILE = 55, TAU = Math.PI * 2
export function chances(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
/** Slow waves that fit together at the edges, about −1 to 1. */
function waves(r: () => number, n: number, count: number, most: number) {
  const out = new Float32Array(n * n)
  let norm = 0
  for (let w = 0; w < count; w++) {
    const kx = Math.round((r() * 2 - 1) * most), ky = Math.round((r() * 2 - 1) * most) || 1, phase = r() * TAU, amp = 1 / (1 + Math.hypot(kx, ky))
    norm += amp
    for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i++) out[i] += Math.cos((TAU * (kx * x + ky * y)) / n + phase) * amp
  }
  return out.map((v) => v / norm)
}
let tile: DataTexture | undefined
/** A seamless piece of skin, 55 mm wide: slopes in red and green, depth of lines and pores in blue. */
export function relief(n = 512) {
  if (tile) return tile
  const r = chances(Math.imul(3, 0x9e3779b9)), px = TILE / n,
    gx = 30 + Math.floor(r() * 16), gy = Math.max(8, Math.round(gx * (0.75 + r() * 0.5))),
    lineWide = 0.2 + r() * 0.14, lineDeep = 0.018 + r() * 0.02, pores = 120 + Math.floor(r() * 300), soft = 0.006 + r() * 0.008,
    low = waves(r, n, 6, 4), mod = waves(r, n, 5, 6), points = Float32Array.from({ length: gx * gy * 2 }, r), deep = new Float32Array(n * n), sx = TILE / gx, sy = TILE / gy
  // Small fields with lines between them.
  for (let y = 0, i = 0; y < n; y++) {
    const cv = (y / n) * gy, cy = Math.floor(cv)
    for (let x = 0; x < n; x++, i++) {
      const cu = (x / n) * gx, cx = Math.floor(cu)
      let f1 = 1e9, f2 = 1e9
      for (let oy = -1; oy <= 1; oy++) {
        const row = ((cy + oy + gy) % gy) * gx
        for (let ox = -1; ox <= 1; ox++) {
          const k = (row + ((cx + ox + gx) % gx)) * 2, d = ((cx + ox + points[k] - cu) * sx) ** 2 + ((cy + oy + points[k + 1] - cv) * sy) ** 2
          if (d < f1) (f2 = f1), (f1 = d)
          else if (d < f2) f2 = d
        }
      }
      const t = (Math.sqrt(f2) - Math.sqrt(f1)) / lineWide
      if (t < 1) deep[i] = lineDeep * (0.65 + 0.35 * mod[i]) * (1 - t) ** 2
    }
  }
  for (let p = 0; p < pores; p++) {
    const cx = r() * n, cy = r() * n, rad = (0.1 + r() * r() * 0.22) / px, d0 = 0.015 + r() * 0.045, span = Math.ceil(rad * 2.6), x0 = Math.floor(cx), y0 = Math.floor(cy)
    for (let oy = -span; oy <= span; oy++)
      for (let ox = -span; ox <= span; ox++) deep[((((y0 + oy) % n) + n) % n) * n + ((((x0 + ox) % n) + n) % n)] += d0 * Math.exp(-((x0 + ox - cx) ** 2 + (y0 + oy - cy) ** 2) / (rad * rad))
  }
  const h = deep.map((d, i) => low[i] * soft - d), out = new Uint8ClampedArray(n * n * 4), k = 254 / (2 * px)
  for (let y = 0, i = 0; y < n; y++)
    for (let x = 0; x < n; x++, i++)
      out.set([128 + (h[y * n + ((x + 1) % n)] - h[y * n + ((x + n - 1) % n)]) * k, 128 + (h[((y + 1) % n) * n + x] - h[((y + n - 1) % n) * n + x]) * k, (deep[i] * 255) / 0.06, 255], i * 4)
  tile = new DataTexture(new Uint8Array(out.buffer), n, n)
  tile.wrapS = tile.wrapT = RepeatWrapping
  tile.magFilter = LinearFilter
  tile.minFilter = LinearMipmapLinearFilter
  tile.generateMipmaps = true
  tile.anisotropy = 8
  tile.needsUpdate = true
  return tile
}
