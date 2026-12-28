// The avatar acts out the captions: by built-in rules, or directed by a language model of your choice.
import { extra } from './actions'
import { direct, HOW_MUCH, readActing, rehearse, type Act, type Line } from './actor'
import { emit, toast } from './bus'
import { character, setMood } from './characters'
import { button, check, el, select } from './controls'
import { sheet } from './jobs'
import { layerEnd, type Layer } from './layers'
import { lay, singFor } from './lips'
import { clampProp, PROPS, type Key, type Look } from './look'
import { sequence } from './monitor'
import { GESTURES, gestureKeys, MOODS } from './puppet'
import type { LayerTarget } from './target'
import { sourceAt } from './warp'

/** Everything acting may move. The mouth belongs to the voice. */
const PLAYED = [...new Set([...Object.values(GESTURES).flatMap((g) => Object.keys(g.keys)), ...MOODS.map((m) => m[0]).filter(Boolean), 'lookX', 'headYaw', 'headPitch', 'headRoll'])]
const kept = { how: 'rules', much: 'usual', about: '', lips: true }

export function linesFor(t: Layer): Line[] {
  const end = layerEnd(t)
  return sequence().cues.filter((c) => c.kind !== 'title' && c.endMs > t.start && c.startMs < end && c.text.trim()).map((c) => ({ from: Math.max(c.startMs, t.start), to: Math.min(c.endMs, end), text: c.text })).sort((a, b) => a.from - b.from)
}
/** Write the acts as keyframes over the time of the lines. What was there before gives way. */
export function play(t: LayerTarget, acts: Act[], lines: Line[]) {
  const { layer } = t,
    end = layerEnd(layer),
    own = (ms: number) => Math.max(0, Math.round(sourceAt(layer, Math.max(0, Math.min(ms, end) - layer.start)))),
    a = own(Math.max(layer.start, lines[0].from - 300)), b = own(Math.min(end, lines[lines.length - 1].to + 1500))
  t.change((look) => {
    const part: Look = { v: look.v ?? {}, k: {} },
      rest = (n: string) => look.v?.[n] ?? PROPS[n].def
    for (const x of acts) if (x.mood !== undefined) setMood(part, x.mood, own(x.at), own(x.at + 260), 85)
    // Gestures move some of the same settings, such as the smile of a wave, and come back to the mood.
    const calm = structuredClone(part.k!)
    const at = (n: string, ms: number) => {
      let v = rest(n)
      for (const k of calm[n] ?? []) if (k.t <= ms) v = k.v
      return v
    }
    for (const x of acts) {
      if (x.gesture) gestureKeys(part, x.gesture, (n) => at(n, own(x.at)), (ms) => own(x.at + ms), 0.9, clampProp)
      if (x.look !== undefined) {
        const list = ((part.k!.lookX ??= []) as Key[]).filter((k) => k.t < own(x.at)),
          v = clampProp('lookX', rest('lookX') + x.look * 45)
        list.push({ t: own(x.at), v: list[list.length - 1]?.v ?? rest('lookX'), e: 'smooth' }, { t: own(x.at + 130), v, e: 'smooth' })
        part.k!.lookX = list.filter((k, i) => !i || k.t > list[i - 1].t)
      }
    }
    // A small nod or tilt with each line keeps the head from standing still.
    lines.forEach((l, i) => {
      const s = own(l.from), e = own(Math.min(l.to, l.from + 900)), way = [1, -0.6, -1, 0.7][i % 4]
      for (const [n, v] of [['headRoll', 4 * way], ['headYaw', 5 * way], ['headPitch', -3]] as const) {
        const list = (part.k![n] ??= [])
        if (e <= s + 200 || list.some((k) => k.t > s - 500 && k.t < e + 400)) continue
        const m = Math.round((s + e) / 2)
        list.push({ t: s, v: rest(n), e: 'smooth' }, { t: m, v: rest(n) + v, e: 'smooth' }, { t: e, v: rest(n) + (n === 'headPitch' ? 0 : v * 0.4), e: 'smooth' })
        list.sort((p, q) => p.t - q.t)
      }
    })
    const k = (look.k ??= {})
    for (const n of PLAYED) {
      const fresh = part.k![n] ?? []
      if (!fresh.length && !k[n]?.length) continue
      // Keys before and after keep their value at the borders.
      if (fresh.length) {
        if (fresh[0].t > a) fresh.unshift({ t: a, v: rest(n), e: 'smooth' })
        const last = fresh[fresh.length - 1]
        if (last.t < b) fresh.push({ t: b, v: rest(n), e: 'smooth' })
      }
      k[n] = lay(k[n], fresh, a, b)
      if (!k[n].length) delete k[n]
      if (MOODS.some((m) => m[0] === n)) delete look.v?.[n]
    }
  })
}
extra.act = async (_c, files) => {
  const t = character()
  if (!t) return toast('Select an avatar first, or add one in the Avatar tab')
  if (t.locked) return emit('error', 'This item is locked. Unlock it to edit.')
  const lines = linesFor(t.layer)
  if (!lines.length) throw Error('There are no captions while this avatar is visible. Write them, import them or let the computer listen to the voice first.')
  let answer = '', go = false
  await sheet('Act out the captions', (body, close) => {
    const show = () => {
      const note = el('textarea'), reply = el('textarea')
      note.rows = 2
      note.maxLength = 400
      note.value = kept.about
      note.placeholder = 'Who is it? For example: a shy cat girl who gets loud when she is excited'
      note.setAttribute('aria-label', 'About the character')
      note.oninput = () => (kept.about = note.value)
      reply.rows = 5
      reply.placeholder = 'Paste the answer here'
      reply.setAttribute('aria-label', 'Answer of the AI')
      reply.oninput = () => (answer = reply.value)
      body.replaceChildren(
        el('p', `The avatar gets moods, gestures and glances that fit ${lines.length === 1 ? 'the line' : `the ${lines.length} lines`}. All of it becomes keyframes you can change.`),
        select('Directed by', kept.how, [['rules', 'monoCut, at once'], ['ai', 'An AI of your choice']], (v) => ((kept.how = v), show())),
        ...(kept.how === 'rules'
          ? [select('How much', kept.much, HOW_MUCH, (v) => (kept.much = v)), el('small', 'It looks for English words. In other languages it goes by question marks, exclamation marks and emoji.')]
          : [note, button('Copy the instructions', async () => {
              await navigator.clipboard.writeText(direct(lines, GESTURES, kept.about))
              toast('Copied. Paste it into your AI chat, then bring the answer back.')
            }), reply, el('small', 'The instructions contain your captions. monoCut itself sends nothing.')]),
        check('Move the lips with the voice below', kept.lips, (v) => (kept.lips = v)),
        button('Act', () => ((go = true), close()), true),
      )
    }
    show()
  })
  if (!go) return
  const { acts, dropped } = kept.how === 'rules' ? { acts: rehearse(lines, kept.much, 3 + t.id.charCodeAt(0)), dropped: 0 } : readActing(answer, lines, GESTURES)
  if (!acts.length) return toast('Nothing in these lines asks for a gesture. Choose "Lively" or add some by hand.')
  play(t, acts, lines)
  if (kept.lips) await singFor(t.id, files).catch(() => {})
  toast(`${acts.filter((a) => a.gesture).length} gestures and ${acts.filter((a) => a.mood !== undefined).length} moods` + (dropped ? `. ${dropped} steps did not fit` : ''))
}
