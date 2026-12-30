/** Pictures without holes, for the blurred background behind them. */
const made = new WeakMap<ImageBitmap, ImageBitmap | null>()
const STEPS = [2, 6, 18, 54, 160]

/** A small copy of a picture whose transparent parts take the colors around them; `undefined` when it has none. */
export function filled(image: CanvasImageSource, w: number, h: number): ImageBitmap | undefined {
  if (!(image instanceof ImageBitmap)) return
  const known = made.get(image)
  if (known !== undefined) return known ?? undefined
  const k = Math.min(1, 640 / Math.max(w, h)), size = (n: number): [number, number] => [Math.max(1, Math.round(w * n)), Math.max(1, Math.round(h * n))]
  const sheet = (a: number, b: number) => {
    const ctx = new OffscreenCanvas(a, b).getContext('2d', { willReadFrequently: true })!
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image, 0, 0, a, b)
    return ctx
  }
  const own = sheet(...size(k)), { width, height } = own.canvas
  const data = own.getImageData(0, 0, width, height).data
  let open = false, seen = false
  for (let i = 3; i < data.length; i += 4) data[i] < 250 ? (open = true) : (seen = true)
  if (!open || !seen) return made.set(image, null), undefined
  // From coarse to fine: what a finer copy leaves open shows the coarser one below it.
  let below: OffscreenCanvas | undefined
  for (const n of [...STEPS.map((s) => (s / Math.max(w, h))).filter((s) => s < k), k]) {
    const ctx = n === k ? own : sheet(...size(n)), c = ctx.canvas
    ctx.globalCompositeOperation = 'destination-over'
    if (below) ctx.drawImage(below, 0, 0, c.width, c.height)
    // The coarsest copy has nothing below it: laid over itself until it is solid.
    else for (let i = 0; i < 12; i++) ctx.drawImage(c, 0, 0)
    below = c
  }
  const out = below!.transferToImageBitmap()
  made.set(image, out)
  return out
}
