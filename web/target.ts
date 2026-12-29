// The selected clip, layer or caption behind one interface, so the inspector and
// the on-canvas handles never care which kind they are editing.
import { emit } from './bus'
import { clipTime, layerTime, type SeqClip } from './draw'
import { layers, type Layer } from './layers'
import { animated, clampProp, dropKey, PROPS, putKey, tidy, value, type Ease, type Look } from './look'
import { monitorTime, sequence } from './monitor'
import type { TextCue } from './project'

export type Kind = '' | 'clip' | 'layer' | 'cue' | 'master' | 'channel'
export let selection: { kind: Kind; id: string } = { kind: '', id: '' }
/** Called when something else is selected. */
export const onSelection = new Set<() => void>()
/** The mixer channel being edited. Only the Audio workspace sets it, and picking an item leaves it. */
let channel = ''
export const channelSelected = () => channel
export function selectChannel(id: string) {
  if (channel === id) return
  channel = id
  if (id && selection.kind) emit('select', { kind: 'none', id: '' })
  if (id) selection = { kind: '', id: '' }
  for (const hook of onSelection) hook()
}
export function select(kind: Kind, id: string) {
  if (kind) channel = ''
  selection = { kind, id }
  for (const hook of onSelection) hook()
}
export const choose = (kind: Kind, id: string) => emit('select', { kind, id })

export abstract class Target {
  abstract kind: Kind
  abstract id: string
  abstract look: Look | null | undefined
  /** Item time under the playhead. Keys live on this clock. */
  abstract time: number
  abstract locked: boolean
  protected abstract store(look: Look, tag: string): void
  /** Settings older projects keep outside the look. */
  base(_name: string): number | undefined {
    return undefined
  }
  protected setBase(_name: string, _v: number): boolean {
    return false
  }
  get(name: string) {
    return value(this.look, name, this.time, this.base(name))
  }
  text(name: string, base = '') {
    return this.look?.s?.[name] ?? base
  }
  keyed(name: string) {
    return animated(this.look, name)
  }
  hasKey(name: string) {
    return !!this.look?.k?.[name]?.some((k) => Math.abs(k.t - this.time) <= 8)
  }
  change(fn: (look: Look) => void, tag = '') {
    if (this.locked) return emit('error', 'This item is locked. Unlock it to edit.')
    const look = structuredClone(this.look ?? {}) as Look
    fn(look)
    this.store(tidy(look) ?? {}, tag && this.id + tag)
  }
  set(name: string, v: number, tag = name) {
    this.setAll({ [name]: v }, tag)
  }
  setAll(values: Record<string, number>, tag: string) {
    this.change((look) => {
      for (const [name, raw] of Object.entries(values)) {
        const v = clampProp(name, raw)
        if (look.k?.[name]?.length) putKey(look, name, this.time, v)
        else if (this.setBase(name, v)) delete look.v?.[name]
        else (look.v ??= {})[name] = v
      }
    }, tag)
  }
  setText(name: string, v: string) {
    this.change((look) => {
      ;(look.s ??= {})[name] = v
    })
  }
  toggleKey(name: string) {
    const now = this.get(name)
    this.change((look) => {
      if (this.hasKey(name)) {
        dropKey(look, name, this.time)
        // The last key hands its value back to the plain setting.
        if (!look.k?.[name] && this.setBase(name, now)) delete look.v?.[name]
      } else putKey(look, name, this.time, now)
    })
  }
  setEase(name: string, e: Ease) {
    this.change((look) => {
      const keys = look.k?.[name]
      if (!keys) return
      // The curve belongs to the key before the playhead.
      const key = keys.filter((k) => k.t <= this.time + 8).pop() ?? keys[0]
      key.e = e
      delete key.h
    })
  }
  reset(names: string[]) {
    this.change((look) => {
      for (const n of names) {
        delete look.v?.[n]
        delete look.k?.[n]
        delete look.s?.[n]
        if (PROPS[n] && this.base(n) !== undefined) this.setBase(n, PROPS[n].def)
      }
      if (names.includes('curves')) for (const n of ['m', 'r', 'g', 'b']) delete look.c?.[n]
      for (const n of names) if (n.includes('.')) delete look.c?.[n]
    })
  }
}
export class ClipTarget extends Target {
  kind = 'clip' as const
  locked = false
  constructor(public clip: SeqClip) {
    super()
  }
  get id() {
    return this.clip.id
  }
  get look() {
    return this.clip.look
  }
  get time() {
    return Math.max(this.clip.from, Math.min(this.clip.to, clipTime(this.clip, monitorTime())))
  }
  protected store(look: Look, tag: string) {
    this.clip.look = look
    emit('clip', { id: this.id, look, tag })
  }
}
export class LayerTarget extends Target {
  kind = 'layer' as const
  constructor(public layer: Layer) {
    super()
  }
  get id() {
    return this.layer.id
  }
  get locked() {
    return this.layer.locked
  }
  get look() {
    return this.layer.look
  }
  get time() {
    return Math.max(this.layer.from, Math.min(this.layer.to, layerTime(this.layer, monitorTime())))
  }
  base(name: string) {
    const t = this.layer
    return name === 'x' ? t.x : name === 'y' ? t.y : name === 'opacity' ? t.opacity * 100 : name === 'volume' ? t.gain * 100 : undefined
  }
  get(name: string) {
    // Volume of a layer is its gain unless it is animated.
    if (name === 'volume' && !this.keyed('volume')) return this.layer.gain * 100
    return super.get(name)
  }
  protected setBase(name: string, v: number) {
    const t = this.layer
    if (name === 'x') t.x = v
    else if (name === 'y') t.y = v
    else if (name === 'opacity') t.opacity = v / 100
    else if (name === 'volume') t.gain = Math.min(4, v / 100)
    else return false
    return true
  }
  protected store(look: Look, tag: string) {
    if (Object.keys(look).length) this.layer.look = look
    else delete this.layer.look
    emit('edit', tag)
  }
  /** Change plain layer fields as one undo step. */
  patch(fields: Partial<Layer>, tag = '') {
    if (this.locked && !('locked' in fields)) return emit('error', 'This item is locked. Unlock it to edit.')
    Object.assign(this.layer, fields)
    emit('edit', tag && this.id + tag)
  }
}
export class CueTarget extends Target {
  kind = 'cue' as const
  constructor(public cue: TextCue) {
    super()
  }
  get id() {
    return this.cue.id
  }
  get locked() {
    return layers.locked.includes(this.cue.id)
  }
  get look() {
    return this.cue.look
  }
  get time() {
    return Math.max(0, Math.min(this.cue.endMs - this.cue.startMs, monitorTime() - this.cue.startMs))
  }
  base(name: string) {
    return name === 'x' ? this.cue.positionX : name === 'y' ? this.cue.positionY : undefined
  }
  protected setBase(name: string, v: number) {
    // Whole percentages stay in the original fields; finer positions use the look.
    if (name !== 'x' && name !== 'y') return false
    const whole = Math.max(0, Math.min(100, Math.round(v)))
    this.cue[name === 'x' ? 'positionX' : 'positionY'] = whole
    return whole === v
  }
  protected store(look: Look, tag: string) {
    // A precise position wins over the rounded field; drop it when they agree.
    if (look.v?.x === this.cue.positionX) delete look.v.x
    if (look.v?.y === this.cue.positionY) delete look.v.y
    this.cue.look = look
    emit('cue', { cue: { ...this.cue, look }, tag })
  }
  patch(fields: Partial<TextCue>, tag = '') {
    if (this.locked) return emit('error', 'This caption is locked. Unlock it in Studio.')
    Object.assign(this.cue, fields)
    emit('cue', { cue: this.cue, tag: tag && this.id + tag })
  }
}
/** Settings for the whole finished picture. */
export class MasterTarget extends Target {
  kind = 'master' as const
  id = 'master'
  locked = false
  get look() {
    return layers.master
  }
  get time() {
    return monitorTime()
  }
  protected store(look: Look, tag: string) {
    if (Object.keys(look).length) layers.master = look
    else delete layers.master
    emit('edit', tag)
  }
}
/** A track, a bus or the whole mix. Keys run on timeline time. */
export class ChannelTarget extends Target {
  kind = 'channel' as const
  locked = false
  constructor(public id: string) {
    super()
  }
  get look() {
    return layers.mixer?.[this.id]?.look
  }
  get time() {
    return monitorTime()
  }
  protected store(look: Look, tag: string) {
    const mixer = (layers.mixer ??= {}),
      c = (mixer[this.id] ??= {})
    if (Object.keys(look).length) c.look = look
    else delete c.look
    // Buses exist by being listed. Tracks need no entry without settings.
    if (!Object.keys(c).length && this.id[0] !== 'B') delete mixer[this.id]
    emit('edit', tag)
  }
}
export function target(): Target {
  const { kind, id } = selection
  if (channel) return new ChannelTarget(channel)
  if (kind === 'clip') {
    const clip = sequence().clips.find((c) => c.id === id)
    if (clip) return new ClipTarget(clip)
  }
  if (kind === 'layer') {
    const layer = layers.tracks.find((t) => t.id === id)
    if (layer) return new LayerTarget(layer)
  }
  if (kind === 'cue') {
    const cue = sequence().cues.find((c) => c.id === id)
    if (cue) return new CueTarget(cue)
  }
  return new MasterTarget()
}
