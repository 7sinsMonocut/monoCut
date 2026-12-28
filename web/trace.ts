// Outlines of a drawn picture, so that text in any font and any script can become a solid.
export type Loop = [number, number][]
/** Closed outlines where the values cross one half. Filled areas lie on the same side of every loop. */
export function outlines(a: ArrayLike<number>, w: number, h: number, half = 127.5): Loop[] {
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : a[y * w + x])
  // An edge between two neighboring points: horizontal ones are even, vertical ones odd.
  const W = w + 2,
    key = (x: number, y: number, down: number) => ((y + 1) * W + x + 1) * 2 + down
  const next = new Map<number, number>(),
    place = new Map<number, [number, number]>()
  const mid = (p: number, q: number) => (half - p) / (q - p)
  for (let y = -1; y < h; y++)
    for (let x = -1; x < w; x++) {
      const tl = at(x, y), tr = at(x + 1, y), br = at(x + 1, y + 1), bl = at(x, y + 1),
        code = (tl > half ? 1 : 0) | (tr > half ? 2 : 0) | (br > half ? 4 : 0) | (bl > half ? 8 : 0)
      if (!code || code === 15) continue
      const T = key(x, y, 0), B = key(x, y + 1, 0), L = key(x, y, 1), R = key(x + 1, y, 1)
      const point = (k: number) => {
        if (place.has(k)) return
        place.set(k, k === T ? [x + mid(tl, tr), y] : k === B ? [x + mid(bl, br), y + 1] : k === L ? [x, y + mid(tl, bl)] : [x + 1, y + mid(tr, br)])
      }
      const go = (from: number, to: number) => (point(from), point(to), next.set(from, to))
      const joined = tl + tr + br + bl > half * 4
      switch (code) {
        case 1: go(T, L); break
        case 2: go(R, T); break
        case 3: go(R, L); break
        case 4: go(B, R); break
        case 5: joined ? (go(T, R), go(B, L)) : (go(T, L), go(B, R)); break
        case 6: go(B, T); break
        case 7: go(B, L); break
        case 8: go(L, B); break
        case 9: go(T, B); break
        case 10: joined ? (go(L, T), go(R, B)) : (go(R, T), go(L, B)); break
        case 11: go(R, B); break
        case 12: go(L, R); break
        case 13: go(T, R); break
        case 14: go(L, T); break
      }
    }
  const out: Loop[] = []
  while (next.size) {
    const first = next.keys().next().value!
    const loop: Loop = []
    let k: number | undefined = first
    while (k !== undefined && next.has(k)) {
      loop.push(place.get(k)!)
      const to: number = next.get(k)!
      next.delete(k)
      k = to
    }
    if (loop.length > 2) out.push(loop)
  }
  return out
}
export const area = (l: Loop) => l.reduce((sum, [x, y], i) => { const [u, v] = l[(i + 1) % l.length]; return sum + x * v - u * y }, 0) / 2
/** The same loop with fewer points, none farther than `off` from the original. */
export function simple(loop: Loop, off: number): Loop {
  // Start at the point farthest from the first one, so that no corner is lost at the seam.
  let far = 0, best = 0
  loop.forEach(([x, y], i) => { const d = Math.hypot(x - loop[0][0], y - loop[0][1]); if (d > best) (best = d), (far = i) })
  const run = (from: number, to: number): Loop => {
    const [ax, ay] = loop[from], [bx, by] = loop[to % loop.length], length = Math.hypot(bx - ax, by - ay) || 1
    let worst = off, at = -1
    for (let i = from + 1; i < to; i++) {
      const [x, y] = loop[i], d = Math.abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / length
      if (d > worst) (worst = d), (at = i)
    }
    return at < 0 ? [loop[from]] : [...run(from, at), ...run(at, to)]
  }
  return [...run(0, far), ...run(far, loop.length)]
}
const inside = ([x, y]: [number, number], l: Loop) => {
  let hit = false
  for (let i = 0, j = l.length - 1; i < l.length; j = i++) if (l[i][1] > y !== l[j][1] > y && x < ((l[j][0] - l[i][0]) * (y - l[i][1])) / (l[j][1] - l[i][1]) + l[i][0]) hit = !hit
  return hit
}
/** Filled areas with the holes that belong to each. */
export function areas(loops: Loop[]): { outer: Loop; holes: Loop[] }[] {
  const biggest = loops.reduce((a, b) => (Math.abs(area(b)) > Math.abs(area(a)) ? b : a), loops[0]),
    side = biggest ? Math.sign(area(biggest)) : 1
  const out = loops.filter((l) => Math.sign(area(l)) === side).map((outer) => ({ outer, holes: [] as Loop[], size: Math.abs(area(outer)) }))
  out.sort((a, b) => a.size - b.size)
  for (const l of loops) if (Math.sign(area(l)) !== side) out.find((o) => o.size > Math.abs(area(l)) && inside(l[0], o.outer))?.holes.push(l)
  return out
}
