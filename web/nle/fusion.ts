// Compositions of Fusion, the part of DaVinci Resolve where titles and effects are put together from
// tools. They are written down as Lua tables. Only the values in them are read here, scripts and
// expressions are never run. What the last tool shows becomes items that lie on each other.
import type { RawAnimator } from './letters'
import { Curve, curve, join, map, stand, type Effect, type Knot, type Mask, type Num, type Param, type Piece, type Words } from './model'

// --- The tables ---------------------------------------------------------------------------------
export class Table {
  /** The word before the brace: "Input", "TextPlus". */
  kind = ''
  keys = new Map<string, Value>()
  list: Value[] = []
  get = (key: string) => this.keys.get(key)
  table(...way: string[]): Table | undefined {
    let t: Value | undefined = this
    for (const key of way) t = t instanceof Table ? t.keys.get(key) : undefined
    return t instanceof Table ? t : undefined
  }
}
export type Value = number | string | boolean | Table
export function readTables(s: string): Table {
  let at = 0
  const stop = (): never => { throw Error('This composition is damaged.') }
  const long = () => {
    const open = /^\[(=*)\[/.exec(s.slice(at, at + 40))
    if (!open) return
    const end = s.indexOf(']' + open[1] + ']', at)
    if (end < 0) stop()
    const text = s.slice(at + open[0].length, end)
    at = end + open[0].length
    return text.replace(/^\r?\n/, '')
  }
  const gap = () => {
    for (;;) {
      while (at < s.length && s.charCodeAt(at) <= 32) at++
      if (!s.startsWith('--', at)) return
      at += 2
      if (long() === undefined) while (at < s.length && s[at] !== '\n') at++
    }
  }
  const text = () => {
    const quote = s[at++]
    let out = ''
    for (;;) {
      if (at >= s.length) stop()
      const c = s[at++]
      if (c === quote) return out
      if (c !== '\\') {
        out += c
        continue
      }
      const e = s[at++], digits = /^\d{1,3}/.exec(s.slice(at - 1, at + 2))
      if (digits) (out += String.fromCharCode(Number(digits[0]))), (at += digits[0].length - 1)
      else out += ({ n: '\n', t: '\t', r: '\r' } as Record<string, string>)[e] ?? e
    }
  }
  const NAME = /[A-Za-z_][\w.]*/y, NUMBER = /[-+]?(?:0x[\da-f]+|(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)/iy
  const word = (re: RegExp) => {
    re.lastIndex = at
    const m = re.exec(s)
    if (m) at += m[0].length
    return m?.[0]
  }
  const table = (kind: string, deep: number): Table => {
    if (deep > 200) stop()
    const t = new Table()
    t.kind = kind
    at++
    for (;;) {
      gap()
      if (at >= s.length) stop()
      if (s[at] === '}') return at++, t
      if (s[at] === ',' || s[at] === ';') {
        at++
        continue
      }
      let key: string | undefined
      if (s[at] === '[' && !/^\[=*\[/.test(s.slice(at, at + 40))) {
        at++
        gap()
        key = s[at] === '"' || s[at] === "'" ? text() : String(Number(word(NUMBER) ?? NaN))
        gap()
        if (s[at++] !== ']') stop()
        gap()
        if (s[at++] !== '=') stop()
      } else {
        const from = at, name = word(NAME)
        gap()
        if (name && s[at] === '=' && s[at + 1] !== '=') (key = name), at++
        else at = from
      }
      const v = value(deep + 1)
      if (v === undefined) continue
      if (key === undefined) t.list.push(v)
      else t.keys.set(key, v)
    }
  }
  const value = (deep: number): Value | undefined => {
    gap()
    const c = s[at]
    if (c === '{') return table('', deep)
    if (c === '"' || c === "'") return text()
    if (c === '[') return long() ?? stop()
    const n = word(NUMBER)
    if (n !== undefined) return Number(n)
    const name = word(NAME)
    if (name === undefined) return stop()
    gap()
    if (s[at] === '(' ) {
      at++
      gap()
      if (s[at++] !== ')') stop()
      gap()
    }
    if (s[at] === '{') return table(name, deep)
    // A name followed by one text is that text as well.
    if (s[at] === '"') return text()
    return name === 'nil' ? undefined : name === 'true' || (name !== 'false' && name)
  }
  const top = value(0)
  return top instanceof Table ? top : stop()
}

// --- The tools ----------------------------------------------------------------------------------
const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('')
/** Ways to lay the front of a merge over its back. */
const MODES: Record<string, string> = { Normal: 'normal', Screen: 'screen', Dissolve: 'dissolve', Darken: 'darken', Multiply: 'multiply', 'Color Burn': 'color-burn', 'Linear Burn': 'linear-burn', 'Darker Color': 'darker-color', Lighten: 'lighten', 'Color Dodge': 'color-dodge', 'Linear Dodge': 'add', 'Lighter Color': 'lighter-color', Overlay: 'overlay', 'Soft Light': 'soft-light', 'Hard Light': 'hard-light', 'Vivid Light': 'vivid-light', 'Linear Light': 'linear-light', 'Pin Light': 'pin-light', 'Hard Mix': 'hard-mix', Difference: 'difference', Exclusion: 'exclusion', Hue: 'hue', Saturation: 'saturation', Color: 'color', Luminosity: 'luminosity' }
/** Where a tool takes the picture from that it changes. */
const INTO = ['Input', 'Background', 'Keyframes', 'MainInput', 'MainInput1', 'SceneInput', 'Source', 'Foreground']
/** Tools that only pass on what they get, as far as one picture goes. */
const THROUGH = /^(MediaOut|Saver|KeyStretcher|TimeStretcher|PipeRouter|ChangeDepth|CineonLog|Letterbox|BetterResize|Resize|SetDomain|AutoDomain|RunCommand|OCIO.*)$/
const LETTERS = 'Letters'
export interface Composed {
  pieces: Piece[]
  /** Tools that are not there, or only in part. */
  notes: string[]
  /** How many different clips come in. A transition has two. */
  clips: number
}
/**
 * What a composition shows, from the lowest item to the highest. `base` gives the times, and what the clip itself is.
 * A template (`open`) was saved without the clip it is made for, so what is missing at its entrance is the clip.
 */
export function compose(text: string, base: Piece, W: number, H: number, fps: number, open = false): Composed {
  const top = readTables(text), notes = new Set<string>(), tools = new Map<string, Table>()
  const inner = (t: Table) => t.table('Tools') ?? t.table('Children')
  // Groups hold tools of their own. All of them lie in one list, a group stands for what comes out of it.
  const list = (t: Table | undefined, deep = 0) => {
    for (const [name, tool] of t?.keys ?? []) if (tool instanceof Table && deep < 40) (tools.has(name) || tools.set(name, tool), list(inner(tool), deep + 1))
  }
  list(top.table('Tools') ?? top)
  const ms = (frame: number) => (frame * 1000) / fps
  const input = (tool: Table, name: string) => {
    const v = tool.table('Inputs', name)
    if (v?.get('Expression') !== undefined) notes.add('Movements by expressions are left out')
    return v
  }
  const linked = (i: Table | undefined): Table | undefined => {
    const name = i?.get('SourceOp')
    return typeof name === 'string' ? tools.get(name) : undefined
  }
  const word = (tool: Table, name: string): string => {
    const v = input(tool, name)?.get('Value')
    return typeof v === 'string' ? v : v instanceof Table && typeof v.list[0] === 'string' ? v.list[0] : ''
  }
  /** The keys of a movement. */
  function spline(t: Table): Num | undefined {
    const keys = t.table('KeyFrames')
    if (!keys) return
    const knots: Knot[] = []
    for (const [name, k] of keys.keys) {
      const f = Number(name), v = k instanceof Table ? k.list[0] : k
      if (!Number.isFinite(f) || typeof v !== 'number') continue
      const side = (which: string, way: 1 | -1): [number, number] | undefined => {
        const h = k instanceof Table ? k.table(which)?.list : undefined
        return h && typeof h[0] === 'number' && typeof h[1] === 'number' ? [Math.max(0, ms((h[0] - f) * way)), (h[1] - v) * way] : undefined
      }
      const flags = k instanceof Table ? k.table('Flags') : undefined
      knots.push({ t: ms(f), v, hold: !!(flags?.get('StepIn') ?? flags?.get('StepOut') ?? flags?.get('Hold')), out: side('RH', 1), in: side('LH', -1) })
    }
    return knots.length ? curve(knots) : undefined
  }
  function num(tool: Table, name: string, def = 0): Num {
    const i = input(tool, name), v = i?.get('Value')
    if (typeof v === 'number') return v
    if (typeof v === 'boolean') return Number(v)
    const from = linked(i)
    if (!from) return def
    const own = spline(from)
    if (own !== undefined) return own
    notes.add(`“${from.kind}” does not move anything here`)
    return def
  }
  const still = (n: Num) => (typeof n === 'number' ? n : n.at(n.times[0])), now = (tool: Table, name: string, def = 0) => still(num(tool, name, def))
  const pair = (v: Value | undefined) => (v instanceof Table && typeof v.list[0] === 'number' && typeof v.list[1] === 'number' ? ([v.list[0], v.list[1]] as const) : undefined)
  /** A place as shares of the frame, counted from the lower left. */
  function point(tool: Table, name: string, x = 0.5, y = 0.5): { x: Num; y: Num } {
    const i = input(tool, name), v = pair(i?.get('Value')), from = linked(i)
    if (v) return { x: v[0], y: v[1] }
    if (from?.kind === 'XYPath') return { x: num(from, 'X', x), y: num(from, 'Y', y) }
    const line = from && input(from, 'PolyLine')?.table('Value', 'Points')?.list.filter((p): p is Table => p instanceof Table)
    if (!from || !line?.length) return { x, y }
    // Steps along the line, so that a share of its length can be found.
    const at = (p: Table, k: string) => Number(p.get(k) ?? 0) || 0, middle = pair(input(from, 'Center')?.get('Value')) ?? [0.5, 0.5], way: [number, number, number][] = [[0, at(line[0], 'X'), at(line[0], 'Y')]]
    for (let n = 0; n + 1 < line.length; n++) {
      const a = line[n], b = line[n + 1], one = (k: string, u: number) => { const w = 1 - u, p = at(a, k), q = at(b, k); return w * w * w * p + 3 * w * w * u * (p + at(a, 'R' + k)) + 3 * w * u * u * (q + at(b, 'L' + k)) + u * u * u * q }
      for (let s = 1; s <= 24; s++) {
        const last = way[way.length - 1], [px, py] = [one('X', s / 24), one('Y', s / 24)]
        way.push([last[0] + Math.hypot((px - last[1]) * W, (py - last[2]) * H), px, py])
      }
    }
    const whole = way[way.length - 1][0] || 1, spot = (k: 1 | 2) => (share: number) => {
      const far = Math.max(0, Math.min(1, share)) * whole
      let n = 1
      while (n < way.length - 1 && way[n][0] < far) n++
      const a = way[n - 1], b = way[n] ?? a, u = b[0] > a[0] ? (far - a[0]) / (b[0] - a[0]) : 0
      return middle[k - 1] + a[k] + (b[k] - a[k]) * Math.max(0, Math.min(1, u))
    }
    const share = num(from, 'Displacement')
    return { x: map(share, spot(1)), y: map(share, spot(2)) }
  }
  const color = (tool: Table, names: [string, string, string], def = 1) => hex(now(tool, names[0], def), now(tool, names[1], def), now(tool, names[2], def))

  /** Masks that a tool is limited to, in pixels of the frame. */
  function masks(tool: Table, name = 'EffectMask'): Mask[] {
    const out: Mask[] = []
    for (let from = linked(input(tool, name)), n = 0; from && n < 16; from = linked(input(from, 'EffectMask')), n++) {
      const c = point(from, 'Center'), a = (-now(from, 'Angle') * Math.PI) / 180, w = now(from, 'Width', 0.5) * W, h = now(from, 'Height', 0.5) * H, soft = now(from, 'SoftEdge') * W * 2
      const spin = (x: number, y: number): [number, number] => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)], k = 0.5523
      let points: { x: number; y: number; in: [number, number]; out: [number, number] }[]
      if (from.kind === 'RectangleMask') {
        const r = Math.min(w, h) * 0.5 * Math.max(0, Math.min(1, now(from, 'CornerRadius'))), x = w / 2, y = h / 2
        points = r < 0.5
          ? [[-x, -y], [x, -y], [x, y], [-x, y]].map(([px, py]) => { const p = spin(px, py); return { x: p[0], y: p[1], in: [0, 0], out: [0, 0] } })
          : ([[-x + r, -y, 0, 0, 1, 0], [x - r, -y, 1, 0, 0, 0], [x, -y + r, 0, 0, 0, 1], [x, y - r, 0, 1, 0, 0], [x - r, y, 0, 0, -1, 0], [-x + r, y, -1, 0, 0, 0], [-x, y - r, 0, 0, 0, -1], [-x, -y + r, 0, -1, 0, 0]] as const).map(([px, py, ox, oy], n) => {
              const p = spin(px, py), leave = spin(ox * r * k, oy * r * k), come = [[-1, 0], [0, 0], [0, -1], [0, 0], [1, 0], [0, 0], [0, 1], [0, 0]][n], enter = spin(come[0] * r * k, come[1] * r * k)
              return { x: p[0], y: p[1], in: enter, out: leave }
            })
      } else if (from.kind === 'EllipseMask') {
        // Its height counts on the width, so that equal numbers make a circle.
        const y = (now(from, 'Height', 0.5) * W) / 2
        points = ([[1, 0], [0, 1], [-1, 0], [0, -1]] as const).map(([px, py]) => { const p = spin((px * w) / 2, py * y), o = spin((-py * w * k) / 2, px * y * k); return { x: p[0], y: p[1], in: [-o[0], -o[1]], out: o } })
      } else if (/^(Polyline|BSpline)Mask$/.test(from.kind)) {
        const line = input(from, 'Polyline')?.table('Value', 'Points')?.list.filter((p): p is Table => p instanceof Table), at = (p: Table, key: string, by: number) => (Number(p.get(key) ?? 0) || 0) * by
        if (!line || line.length < 3) {
          notes.add('A drawn mask that moves is left out')
          continue
        }
        points = line.map((p) => { const q = spin(at(p, 'X', W), at(p, 'Y', -H)); return { x: q[0], y: q[1], in: spin(at(p, 'LX', W), at(p, 'LY', -H)), out: spin(at(p, 'RX', W), at(p, 'RY', -H)) } })
      } else {
        notes.add(`A mask of the kind “${from.kind}” is left out`)
        continue
      }
      const moving = c.x instanceof Curve || c.y instanceof Curve, mode = word(from, 'PaintMode'), x = map(c.x, (v) => v * W), y = map(c.y, (v) => (1 - v) * H)
      out.push({
        name: from.kind.replace('Mask', ' mask'), line: { closed: true, points: moving ? points : points.map((p) => ({ ...p, x: p.x + still(x), y: p.y + still(y) })) }, feather: soft, opacity: map(num(from, 'Level', 1), (v) => v * 100), grow: map(num(from, 'BorderWidth'), (v) => v * W), invert: now(from, 'Invert') > 0,
        mode: mode === 'Subtract' ? 'subtract' : mode === 'Multiply' || mode === 'Minimum' ? 'intersect' : 'add', ...(moving && { x, y }),
      })
    }
    return out.reverse()
  }

  let made = 0
  const piece = (what: Piece['what'], name: string): Piece => ({ ...base, id: `${base.id}/${++made}`, name, what, place: stand(W, H), blend: 'normal', effects: [], masks: [], head: undefined, tail: undefined, own: true, loud: false, notes: [] })
  /** Everything in a list moved, turned and sized as one picture as large as the frame. */
  function moved(all: Piece[], c: { x: Num; y: Num }, pivot: { x: Num; y: Num }, sx: Num, sy: Num, angle: Num, alpha: Num): Piece[] {
    const plain = [c.x, c.y, pivot.x, pivot.y].every((v) => v === 0.5) && sx === 1 && sy === 1 && angle === 0
    if (plain && alpha === 1) return all
    const to = [c.x, c.y, pivot.x, pivot.y, sx, sy, angle] as const
    return all.map((p) => {
      const a = p.place, spot = (k: 0 | 1) => join([a.x, a.y, ...to], (x, y, cx, cy, px, py, kx, ky, deg) => {
        const r = (-deg * Math.PI) / 180, dx = (x - px * W) * kx, dy = (y - (1 - py) * H) * ky
        return k ? (1 - cy) * H + dx * Math.sin(r) + dy * Math.cos(r) : cx * W + dx * Math.cos(r) - dy * Math.sin(r)
      })
      return { ...p, place: { ...a, ...(!plain && { x: spot(0), y: spot(1), sx: join([a.sx, sx], (v, k) => v * k), sy: join([a.sy, sy], (v, k) => v * k), turn: join([a.turn, angle], (v, d) => v - d) }), alpha: join([a.alpha, alpha], (v, k) => v * Math.max(0, Math.min(1, k))) } }
    })
  }
  function letters(tool: Table, name: string): Piece[] {
    const said = (t: Table, n: string) => word(t, n) || (input(t, n)?.table('Value')?.get('Value') as string | undefined) || ''
    // The words may come through tools that style them or let the letters follow each other.
    let text = said(tool, 'StyledText'), from = linked(input(tool, 'StyledText')), follow: Table | undefined
    for (let n = 0; !text && from && n < 8; n++) {
      if (from.kind === 'StyledTextFollower') follow ??= from
      text = said(from, 'Text') || said(from, 'StyledText')
      from = linked(input(from, 'Text') ?? input(from, 'StyledText'))
    }
    if (!text.trim()) return notes.add('A title whose text is made by another tool is left out'), []
    const size = now(tool, 'Size', 0.08) * W, style = word(tool, 'Style'), across = now(tool, 'HorizontalJustificationNew', 3), side = now(tool, 'HorizontalLeftCenterRight'), align: Words['align'] = across === 0 || side < -0.5 ? 'left' : across === 2 || side > 0.5 ? 'right' : 'center'
    const lines = text.split('\n').length, gap = now(tool, 'LineSpacing', 1), upper = now(tool, 'VerticalTopCenterBottom')
    const words: Words = {
      text, font: (word(tool, 'Font') || 'Open Sans') + (style && !/^regular$/i.test(style) ? '-' + style : ''), size, color: color(tool, ['Red1', 'Green1', 'Blue1'].map((n) => (input(tool, n) ? n : n.slice(0, -1))) as [string, string, string]), align, bold: /bold|black|heavy/i.test(style), italic: /ital|obli/i.test(style),
      ...(Math.abs(now(tool, 'CharacterSpacing', 1) - 1) > 1e-3 && { tracking: (now(tool, 'CharacterSpacing', 1) - 1) * 500 }), ...(Math.abs(gap - 1) > 1e-3 && { leading: gap * 100 }),
    }
    // Each part of the letters is one of eight elements: filled, a line around them, a box behind them.
    for (let n = 2; n <= 8; n++) {
      if (now(tool, 'Enabled' + n) <= 0) continue
      const kind = now(tool, 'ElementShape' + n, [0, 0, 1, 0, 2][n] ?? 0), own = color(tool, ['Red' + n, 'Green' + n, 'Blue' + n], 0)
      if (n === 3 && kind === 0) words.shadow = 70
      else if (kind === 1 && !words.outline) words.outline = { color: own, width: now(tool, 'Thickness' + n, 0.05) * size * 0.5 }
      else if (kind >= 2 && !words.box) words.box = { color: own, opacity: now(tool, 'Opacity' + n, 1) * now(tool, 'Alpha' + n, 1) * 100, pad: Math.max(0, now(tool, 'ExtendHorizontal' + n, 0.1)) * size }
      else notes.add('More than one shadow, line or box of a title')
    }
    if (word(tool, 'LayoutType') || now(tool, 'LayoutType') > 1) notes.add('Titles along a line stand straight')
    // Letters outside of its beginning and end are not written yet.
    const moves: RawAnimator[] = [], [start, stop] = [num(tool, 'Start', 0), num(tool, 'End', 1)], share = (v: Num) => map(v, (x) => Math.max(0, Math.min(1, x)) * 100)
    if (stop instanceof Curve || stop < 1) moves.push({ name: 'Written', alpha: 0, pick: [{ is: 'range', by: 'sign', from: share(stop), to: 100 }] })
    if (start instanceof Curve || start > 0) moves.push({ name: 'Written off', alpha: 0, pick: [{ is: 'range', by: 'sign', from: 0, to: share(start) }] })
    if (follow) moves.push(...followed(follow, text.replace(/\n/g, '').length))
    const p = piece({ kind: 'text', words }, name || LETTERS), c = point(tool, 'Center'), middle = ((lines - 1) * size * 1.2 * gap) / 2 - size * 0.35, reach = (lines * size * 1.2 * gap) / 2
    // It is held in the middle of its lines, or at their upper or lower edge.
    p.place = { x: map(c.x, (v) => v * W), y: map(c.y, (v) => (1 - v) * H), ax: 0, ay: middle + upper * reach, sx: 100, sy: 100, turn: join([num(tool, 'LayoutRotation'), num(tool, 'AngleZ')], (a, b) => -a - b), alpha: join([num(tool, input(tool, 'Alpha1') ? 'Alpha1' : 'Alpha', 1), num(tool, 'Opacity1', 1), num(tool, 'Blend', 1)], (a, b, d) => Math.max(0, Math.min(1, a * b * d)) * 100) }
    p.masks = masks(tool)
    if (moves.length) p.letters = moves
    return [p]
  }
  /** Letters that all do the same, each a little later than the one before. */
  function followed(tool: Table, count: number): RawAnimator[] {
    const out: RawAnimator = { name: 'Follower', pick: [] }, has = (n: string) => input(tool, n) !== undefined, delay = now(tool, 'Delay'), late = Math.round(ms(delay) / (now(tool, 'DelayType') > 0 ? Math.max(1, count - 1) : 1)), order = (['', 'back', 'middle', 'edges', 'mixed', 'mixed'] as const)[now(tool, 'Order')]
    if (has('Opacity1')) out.alpha = map(num(tool, 'Opacity1', 1), (v) => Math.max(0, Math.min(1, v)) * 100)
    if (has('CharacterOffset')) {
      const at = point(tool, 'CharacterOffset', 0, 0)
      out.x = map(at.x, (v) => v * W)
      out.y = map(at.y, (v) => -v * H)
    }
    for (const [n, to] of [['CharacterAngleX', 'tilt'], ['CharacterAngleY', 'spin'], ['CharacterAngleZ', 'turn']] as const) if (has(n)) out[to] = map(num(tool, n), (v) => -v)
    for (const [n, to] of [['CharacterSizeX', 'sx'], ['CharacterSizeY', 'sy']] as const) if (has(n)) out[to] = map(num(tool, n, 1), (v) => v * 100)
    if (now(tool, 'SoftnessX1') || num(tool, 'SoftnessX1') instanceof Curve) out.blur = map(num(tool, 'SoftnessX1'), Math.abs)
    const known = /^(Text|Delay|DelayType|Order|Opacity1|SoftnessX1|SoftnessY1|CharacterOffset|CharacterAngle[XYZ]|CharacterSize[XY])$/
    if ([...(tool.table('Inputs')?.keys.keys() ?? [])].some((n) => !known.test(n) && linked(input(tool, n)))) notes.add('A part of how its letters follow each other is missing')
    if (Object.keys(out).length < 3) return []
    return [{ ...out, ...(late && { late: Math.min(10000, late) }), ...(order && { order }) }]
  }
  function ground(tool: Table, name: string): Piece[] {
    const kind = word(tool, 'Type'), alpha = num(tool, 'TopLeftAlpha', 1)
    let p: Piece
    const ramp = input(tool, 'Gradient')?.table('Value', 'Colors')
    if (ramp && /Gradient/i.test(kind)) {
      const stops = [...ramp.keys].map(([at, v]) => ({ at: Number(at), c: v instanceof Table ? v.list.map(Number) : [0, 0, 0] })).sort((a, b) => a.at - b.at), a = point(tool, 'Start', 0, 0.5), b = point(tool, 'End', 1, 0.5)
      const tone = (c: number[]) => hex(c[0] ?? 0, c[1] ?? 0, c[2] ?? 0), way = (Math.atan2(-(still(b.y) - still(a.y)) * H, (still(b.x) - still(a.x)) * W) * 180) / Math.PI
      p = piece({ kind: 'shape', parts: [{ shape: { kind: 'rect', w: W, h: H }, paint: { color: tone(stops[0].c), to: tone(stops[stops.length - 1].c), angle: way }, x: 0, y: 0 }] }, name)
      if (stops.length > 2) notes.add('Gradients keep their first and last color')
    } else {
      p = piece({ kind: 'solid', color: color(tool, ['TopLeftRed', 'TopLeftGreen', 'TopLeftBlue'], 0), w: W, h: H }, name)
      if (['TopRightRed', 'BottomLeftRed'].some((n) => input(tool, n)) && kind && kind !== 'Solid') notes.add('Backgrounds with four colors have one')
    }
    p.place.alpha = map(alpha, (v) => Math.max(0, Math.min(1, v)) * 100)
    p.masks = masks(tool)
    return [p]
  }
  const busy = new Set<string>()
  const gate = new Set<string>()
  /** The clip as it comes in, laid into the frame before anything else happens to it. */
  function clip(name: string): Piece[] {
    if (base.what.kind === 'unknown') return notes.add('A file that the composition loads by itself is left out'), []
    gate.add(name)
    return [{ ...piece(base.what, base.name), place: base.place, fit: base.fit, loud: gate.size === 1 && base.loud }]
  }
  function out(i: Table | undefined): Piece[] {
    const name = i?.get('SourceOp')
    return typeof name === 'string' ? (open && !tools.has(name) ? clip(name) : shown(name)) : []
  }
  /** Entrances of a template, by the tool and the name of its input. */
  const doors = new Map<string, string>()
  if (open) for (const t of tools.values()) for (const [n, v] of t.table('Inputs')?.keys ?? []) if (/^(Main)?Input\d*$/.test(n) && v instanceof Table && v.kind === 'InstanceInput' && [...INTO, 'Foreground'].includes(String(v.get('Source')))) doors.set(`${v.get('SourceOp')}/${v.get('Source')}`, n)
  /** Only tools that change a picture, without a picture: the first of them is the entrance. */
  const bare = open && !doors.size && ![...tools.values()].some((t) => /^(MediaIn|Loader|TextPlus|Background)$/.test(t.kind))
  /** What comes into a tool from the first of these inputs that is used. */
  function into(tool: Table, name: string, names: string[]): Piece[] {
    const i = names.map((n) => input(tool, n)).find((x) => x?.get('SourceOp') !== undefined && x.kind !== 'InstanceInput')
    if (i) return out(i)
    const door = names.map((n) => doors.get(`${name}/${n}`)).find((x) => x !== undefined)
    return door || (bare && names === INTO) ? clip(door ?? 'MainInput1') : []
  }
  function shown(name: string): Piece[] {
    const tool = tools.get(name)
    // What leads back to itself shows nothing.
    if (!tool || busy.has(name) || busy.size > 150) return []
    busy.add(name)
    try {
      if (inner(tool)) {
        const outs = [...(tool.table('Outputs')?.keys ?? [])].map(([, v]) => v).filter((v): v is Table => v instanceof Table)
        return outs.length ? out(outs[0]) : []
      }
      if (tool.get('PassThrough') === true) return into(tool, name, INTO)
      const { kind } = tool
      if (kind === 'TextPlus') return letters(tool, name)
      if (kind === 'Background') return ground(tool, name)
      if (kind === 'MediaIn' || kind === 'Loader') {
        if (kind === 'Loader') return notes.add('A file that the composition loads by itself is left out'), []
        return clip(name)
      }
      if (kind === 'Merge') {
        const front = moved(into(tool, name, ['Foreground']), point(tool, 'Center'), { x: 0.5, y: 0.5 }, num(tool, 'Size', 1), num(tool, 'Size', 1), num(tool, 'Angle'), num(tool, 'Blend', 1)), mode = MODES[word(tool, 'ApplyMode')] ?? 'normal', limits = masks(tool)
        if (mode !== 'normal') for (const p of front) p.blend = mode
        if (now(tool, 'SubtractiveAdditive', 1) === 0 && mode === 'normal') for (const p of front) p.blend = 'add'
        for (const p of front) p.masks = [...p.masks, ...limits]
        return [...into(tool, name, ['Background']), ...front]
      }
      const under = into(tool, name, INTO)
      if (THROUGH.test(kind)) return under
      if (kind === 'Transform') {
        const both = num(tool, 'Size', 1), apart = now(tool, 'UseSizeAndAspect', 1) === 0, sx = apart ? num(tool, 'XSize', 1) : join([both, num(tool, 'Aspect', 1)], (a, b) => a * b), sy = apart ? num(tool, 'YSize', 1) : both
        const flip = (v: Num, on: string) => (now(tool, on) > 0 ? map(v, (x) => -x) : v)
        const open = now(tool, 'MotionBlur') > 0 ? Math.min(200, now(tool, 'ShutterAngle', 180) / 3.6) : 0, out = moved(under, point(tool, 'Center'), point(tool, 'Pivot'), flip(sx, 'FlipHoriz'), flip(sy, 'FlipVert'), num(tool, 'Angle'), 1)
        return open ? out.map((p) => ({ ...p, open })) : out
      }
      if (kind === 'ofx.com.blackmagicdesign.resolvefx.Transform') {
        const zoom = num(tool, 'zoom', 1), side = (n: string, on: string) => join([zoom, num(tool, n, 1)], (a, b) => a * b * (now(tool, on) > 0 ? -1 : 1)), place = { x: map(num(tool, 'posX'), (v) => v + 0.5), y: map(num(tool, 'posY'), (v) => v + 0.5) }
        return moved(under, place, { x: 0.5, y: 0.5 }, side('scaleX', 'flipH'), side('scaleY', 'flipV'), num(tool, 'rotate'), 1)
      }
      if (kind === 'Dissolve') return notes.add('A mix of two pictures shows only one of them'), under
      if (kind === 'MatteControl' || /Keyer$|^Primatte/.test(kind)) notes.add(`“${kind}”: use “Remove a color” for that here`)
      else if (under.length) {
        const p: Record<string, Param> = {}
        for (const [n] of tool.table('Inputs')?.keys ?? []) {
          const i = input(tool, n), v = i?.get('Value'), at = pair(v)
          if (at) p[n] = { x: at[0], y: 1 - at[1] }
          else if (typeof v === 'number' || typeof v === 'boolean' || linked(i)?.kind === 'BezierSpline') p[n] = num(tool, n)
          else if (typeof v === 'string') p[n] = v
        }
        const id = kind.replace(/^ofx\./, ''), e: Effect = { match: /^com\./.test(id) ? id : 'Fusion ' + id, name: id.split('.').pop()!.replace(/([a-z])([A-Z])/g, '$1 $2'), on: true, p }, limits = masks(tool)
        for (const q of under) q.effects = [...q.effects, limits.length ? { ...e, masks: limits } : e]
      } else notes.add(`The tool “${kind}” is left out`)
      return under
    } finally {
      busy.delete(name)
    }
  }
  // The last tool: what goes out of the composition, or else one that no other tool uses.
  const used = new Set<string>(), look = (v: Value) => {
    if (!(v instanceof Table)) return
    const from = v.get('SourceOp')
    if (typeof from === 'string') used.add(from)
    v.keys.forEach(look)
    v.list.forEach(look)
  }
  look(top)
  const names = [...(top.table('Tools') ?? top).keys.keys()], end = names.find((n) => tools.get(n)?.kind === 'MediaOut') ?? names.filter((n) => !used.has(n) && tools.get(n)?.table('Inputs')).pop() ?? names[0]
  const pieces = end ? shown(end) : []
  return { pieces, notes: [...notes], clips: gate.size }
}
