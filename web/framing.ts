// How large a still panel is shown. Whole and centered, with a margin, and never
// stretched so far that it turns soft: a small panel simply stays smaller.
export const MOST = 3
/** Panels stretched more than this gain from an enlarger. */
export const SOFT = 1.2

/** `scale` is a percentage of the largest size that fits the frame. `stretch` is what a full fit would need. */
export function framePanel(w: number, h: number, frameW: number, frameH: number) {
  // Sizes are judged on a frame whose short side is 1080 pixels.
  const k = 1080 / Math.min(frameW, frameH),
    W = frameW * k,
    H = frameH * k
  const aspect = w / h,
    // Squarish panels keep a little more air at the sides.
    share = aspect > 0.9 && aspect < 1.6 ? 0.95 : 1
  const stretch = Math.min(((W - 96) * share) / w, (H - 72) / h)
  return { scale: (100 * Math.min(stretch, MOST)) / Math.min(W / w, H / h), stretch }
}
