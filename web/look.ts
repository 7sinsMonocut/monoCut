// One keyframeable property model shared by clips, layers and captions, and by
// preview and export. A look is sparse: anything absent uses the default here.
// Key times are source milliseconds, so trimming or splitting never shifts them.
import { goodAnimators, type Animator } from './animator'
import { goodDrawing, type Drawing } from './drawing'
import { goodFilm, type Film } from './sketch'
import { dollProps, dollStrings } from './doll'
import { LETTERS, letterProps, letterStrings } from './letters'
import { floats, gradeAt, isNodeCurve, nodeProps, nodeStrings, type Grade, type Peek } from './nodes'
import { goodOutlines, type Outline } from './outlines'
import { moveProps, moveStrings } from './moves'
import { personProps, personStrings } from './people'
import { puppetProps } from './puppet'
import { sfxProps, sfxStrings } from './sfx'
import { styleProps, styleStrings } from './stylize'
import { VISUALS } from './visualize'

export type Ease = 'linear' | 'smooth' | 'in' | 'out' | 'hold' | 'overshoot' | 'bounce'
export interface Key {
  t: number
  v: number
  e?: Ease
  /** A curve of its own on the way to the next key, used instead of `e`. See `Handles`. */
  h?: Handles
}
/**
 * The two handles of a curve: where the first one is, as a share of the time between the keys and how far
 * its value lies from this key, and the same for the second one, whose value counts from the next key.
 */
export type Handles = [number, number, number, number]
export type Curve = [number, number][]
export interface Look {
  v?: Record<string, number>
  k?: Record<string, Key[]>
  s?: Record<string, string>
  c?: Record<string, Curve | undefined>
  p?: [number, number][]
  /** Masks of curved lines, from the first to the last. */
  m?: Outline[]
  /** The lines and colors of a drawing. */
  d?: Drawing
  /** Pictures drawn by hand, one after another. */
  f?: Film
  /** What moves the letters of a text one by one. */
  a?: Animator[]
}
export interface Prop {
  label: string
  group: string
  min: number
  max: number
  step: number
  def: number
  unit?: string
}
const prop = (
  group: string,
  label: string,
  def: number,
  min: number,
  max: number,
  step = 1,
  unit = '',
): Prop => ({ group, label, def, min, max, step, unit })
export const PROPS: Record<string, Prop> = {
  x: prop('transform', 'Position X', 50, -5000, 5000, 0.1, '%'),
  y: prop('transform', 'Position Y', 50, -5000, 5000, 0.1, '%'),
  scale: prop('transform', 'Scale', 100, 1, 1000, 0.5, '%'),
  rotation: prop('transform', 'Rotation', 0, -36000, 36000, 0.5, '°'),
  scaleX: prop('transform', 'Stretch sideways', 100, -1000, 1000, 0.5, '%'),
  scaleY: prop('transform', 'Stretch up', 100, -1000, 1000, 0.5, '%'),
  anchorX: prop('transform', 'Turning point X', 50, -2000, 2000, 0.5, '%'),
  anchorY: prop('transform', 'Turning point Y', 50, -2000, 2000, 0.5, '%'),
  opacity: prop('transform', 'Opacity', 100, 0, 100, 1, '%'),
  /** How long the shutter is open, in percent of a film frame. */
  motionBlur: prop('transform', 'Motion blur', 0, 0, 200, 1, '%'),
  backLight: prop('transform', 'Background brightness', 62, 0, 100, 1, '%'),
  /** Of the enlarged copy behind a picture that does not fill the frame. */
  backBlur: prop('transform', 'Blur of the background', 60, 0, 100, 1, '%'),
  cropL: prop('crop', 'Crop left', 0, 0, 95, 0.5, '%'),
  cropR: prop('crop', 'Crop right', 0, 0, 95, 0.5, '%'),
  cropT: prop('crop', 'Crop top', 0, 0, 95, 0.5, '%'),
  cropB: prop('crop', 'Crop bottom', 0, 0, 95, 0.5, '%'),
  exposure: prop('color', 'Exposure', 0, -4, 4, 0.05),
  brightness: prop('color', 'Brightness', 100, 0, 300, 1, '%'),
  contrast: prop('color', 'Contrast', 100, 0, 300, 1, '%'),
  saturation: prop('color', 'Saturation', 100, 0, 300, 1, '%'),
  temperature: prop('color', 'Temperature', 0, -100, 100),
  tint: prop('color', 'Tint', 0, -100, 100),
  hue: prop('color', 'Hue shift', 0, -180, 180, 1, '°'),
  highlights: prop('color', 'Highlights', 0, -100, 100),
  shadows: prop('color', 'Shadows', 0, -100, 100),
  liftR: prop('wheels', 'Lift red', 0, -100, 100),
  liftG: prop('wheels', 'Lift green', 0, -100, 100),
  liftB: prop('wheels', 'Lift blue', 0, -100, 100),
  gammaR: prop('wheels', 'Gamma red', 0, -100, 100),
  gammaG: prop('wheels', 'Gamma green', 0, -100, 100),
  gammaB: prop('wheels', 'Gamma blue', 0, -100, 100),
  gainR: prop('wheels', 'Gain red', 0, -100, 100),
  gainG: prop('wheels', 'Gain green', 0, -100, 100),
  gainB: prop('wheels', 'Gain blue', 0, -100, 100),
  lutMix: prop('color', 'LUT strength', 100, 0, 100, 1, '%'),
  blur: prop('effects', 'Blur', 0, 0, 100, 0.5),
  sharpen: prop('effects', 'Sharpen', 0, 0, 100),
  glow: prop('effects', 'Glow', 0, 0, 100),
  vignette: prop('effects', 'Vignette', 0, 0, 100),
  grain: prop('effects', 'Film grain', 0, 0, 100),
  pixelate: prop('effects', 'Pixelate', 0, 0, 100),
  glitch: prop('effects', 'Glitch', 0, 0, 100),
  wave: prop('effects', 'Wave distortion', 0, 0, 100),
  split: prop('effects', 'Color split (3D glasses)', 0, 0, 100),
  splitX: prop('effects', 'Color split sideways', 0, -100, 100),
  splitY: prop('effects', 'Color split up and down', 0, -100, 100),
  keyTol: prop('key', 'Tolerance', 30, 0, 100),
  keySoft: prop('key', 'Softness', 12, 0, 100),
  keySpill: prop('key', 'Spill removal', 50, 0, 100),
  lightX: prop('light', 'Light X', 50, -50, 150, 0.5, '%'),
  lightY: prop('light', 'Light Y', 50, -50, 150, 0.5, '%'),
  lightSize: prop('light', 'Light size', 45, 1, 200, 1, '%'),
  lightPower: prop('light', 'Light intensity', 0, 0, 300, 1, '%'),
  lightAmbient: prop('light', 'Ambient light', 100, 0, 200, 1, '%'),
  maskX: prop('mask', 'Mask X', 50, -50, 150, 0.1, '%'),
  maskY: prop('mask', 'Mask Y', 50, -50, 150, 0.1, '%'),
  maskW: prop('mask', 'Mask width', 60, 0.5, 300, 0.5, '%'),
  maskH: prop('mask', 'Mask height', 60, 0.5, 300, 0.5, '%'),
  maskRot: prop('mask', 'Mask rotation', 0, -3600, 3600, 0.5, '°'),
  maskFeather: prop('mask', 'Feather', 0, 0, 100, 0.5, '%'),
  cutEdge: prop('cut', 'Tighten or widen', 0, -100, 100),
  cutSoft: prop('cut', 'Soften the edge', 0, 0, 100),
  wrap: prop('cut', 'Light from behind', 0, 0, 300, 1, '%'),
  wrapSize: prop('cut', 'How far it reaches', 35, 1, 100, 1, '%'),
  cutFrom: prop('cut', 'Mask start', 0, -86400000, 86400000, 1, 'ms'),
  ratio: prop('shape', 'Height ratio', 100, 0.1, 1000, 0.5, '%'),
  strokeW: prop('shape', 'Stroke width', 0, 0, 100, 0.5),
  radius: prop('shape', 'Corner radius', 0, 0, 100, 1, '%'),
  sides: prop('shape', 'Points', 5, 3, 32, 1),
  inner: prop('shape', 'Inner radius', 45, 1, 100, 1, '%'),
  angle: prop('shape', 'Gradient angle', 90, -360, 360, 1, '°'),
  draw: prop('shape', 'Draw progress', 100, 0, 100, 1, '%'),
  speed: prop('time', 'Speed ramp', 100, 10, 800, 1, '%'),
  volume: prop('audio', 'Volume', 100, 0, 400, 1, '%'),
  pan: prop('audio', 'Pan', 0, -100, 100),
  fadeIn: prop('fade', 'Fade in', 0, 0, 60000, 50, 'ms'),
  fadeOut: prop('fade', 'Fade out', 0, 0, 60000, 50, 'ms'),
  lowCut: prop('eq', 'Low cut', 0, 0, 2000, 10, 'Hz'),
  bass: prop('eq', 'Bass', 0, -24, 24, 0.5, 'dB'),
  mid: prop('eq', 'Mid', 0, -24, 24, 0.5, 'dB'),
  treble: prop('eq', 'Treble', 0, -24, 24, 0.5, 'dB'),
  compress: prop('eq', 'Compressor', 0, 0, 100),
  gate: prop('eq', 'Noise gate', 0, 0, 100),
  echo: prop('eq', 'Echo', 0, 0, 100),
  highCut: prop('eq', 'High cut', 20000, 200, 20000, 50, 'Hz'),
  reverb: prop('eq', 'Room (reverb)', 0, 0, 100),
  warm: prop('eq', 'Tape warmth', 0, 0, 100),
  wobble: prop('eq', 'Tape wobble', 0, 0, 100),
  crackle: prop('eq', 'Vinyl crackle', 0, 0, 100),
  // Parametric equalizer: frequency, gain and width of four bands.
  ...Object.fromEntries(
    ([[100, 0.7], [400, 1], [2500, 1], [8000, 0.7]] as const).flatMap(([hz, q], i) => [
      [`e${i + 1}f`, prop('bands', `Band ${i + 1} frequency`, hz, 20, 20000, 1, 'Hz')],
      [`e${i + 1}g`, prop('bands', `Band ${i + 1} gain`, 0, -24, 24, 0.1, 'dB')],
      [`e${i + 1}q`, prop('bands', `Band ${i + 1} width`, q, 0.1, 12, 0.05)],
    ]),
  ),
  denoise: prop('clean', 'Noise removal', 0, 0, 100),
  dereverb: prop('clean', 'Less room echo', 0, 0, 100),
  declick: prop('clean', 'Click removal', 0, 0, 100),
  steady: prop('clean', 'Steady volume', 0, 0, 100),
  hum: prop('clean', 'Hum removal', 0, 0, 60, 10, 'Hz'),
  cT: prop('dynamics', 'Threshold', 0, -60, 0, 0.5, 'dB'),
  cR: prop('dynamics', 'Ratio', 3, 1, 20, 0.1),
  cA: prop('dynamics', 'Attack', 10, 0.1, 200, 0.1, 'ms'),
  cS: prop('dynamics', 'Release', 120, 5, 2000, 1, 'ms'),
  cG: prop('dynamics', 'Makeup gain', 0, 0, 24, 0.1, 'dB'),
  cK: prop('dynamics', 'Soft knee', 6, 0, 24, 0.5, 'dB'),
  deess: prop('dynamics', 'De-esser', 0, 0, 100),
  stereo: prop('audio', 'Stereo width', 100, 0, 200, 1, '%'),
  transMs: prop('transition', 'Transition length', 600, 100, 5000, 50, 'ms'),
  transPower: prop('transition', 'Strength of the move', 100, 0, 250, 1, '%'),
  transGlow: prop('transition', 'Light that carries over', 0, 0, 300, 1, '%'),
  focusX: prop('focus', 'Point of interest X', 50, 0, 100, 0.5, '%'),
  focusY: prop('focus', 'Point of interest Y', 50, 0, 100, 0.5, '%'),
  mouthOpen: prop('face', 'Mouth open', 0, 0, 100),
  mouthWide: prop('face', 'Rounded or spread', 0, -100, 100),
  blink: prop('face', 'Eyes closed', 0, 0, 100),
  smile: prop('face', 'Smile', 25, -100, 100),
  hop: prop('face', 'Hop while talking', 0, 0, 100),
  breath: prop('face', 'Breathing and swaying', 0, 0, 100),
  size: prop('words', 'Text size', 60, 1, 4000, 0.5),
  wide: prop('words', 'Line width', 0, 0, 400, 0.5, '%'),
  spacing: prop('type', 'Letter spacing', 0, -20, 100, 0.5),
  leading: prop('type', 'Line height', 124, 60, 300, 1, '%'),
  outlineW: prop('type', 'Outline width', 14, 0, 60, 1),
  shadow: prop('type', 'Shadow', 0, 0, 100),
  textGlow: prop('type', 'Glow', 0, 0, 100),
  boxPad: prop('type', 'Box padding', 15, 0, 100),
  boxRadius: prop('type', 'Box radius', 0, 0, 100),
  boxOpacity: prop('type', 'Box opacity', 73, 0, 100, 1, '%'),
  animIn: prop('anim', 'Animate in', 400, 0, 5000, 50, 'ms'),
  animOut: prop('anim', 'Animate out', 400, 0, 5000, 50, 'ms'),
  reveal: prop('anim', 'Words shown', 100, 0, 100, 1, '%'),
  ...letterProps(),
  // Space. Lengths are percent of the frame height; a larger depth is farther away.
  z: prop('space', 'Depth', 0, -2000, 5000, 0.5, '%'),
  tilt: prop('space', 'Tilt', 0, -3600, 3600, 0.5, '°'),
  turn: prop('space', 'Turn', 0, -3600, 3600, 0.5, '°'),
  deep: prop('solid', 'Thickness', 100, 0.1, 1000, 0.5, '%'),
  bevel: prop('solid', 'Rounded edges', 0, 0, 100, 1, '%'),
  metal: prop('material', 'Metal', 0, 0, 100, 1, '%'),
  rough: prop('material', 'Roughness', 45, 0, 100, 1, '%'),
  shine: prop('material', 'Own light', 0, 0, 400, 1, '%'),
  copies: prop('copies', 'Copies', 1, 1, 200, 1),
  copyX: prop('copies', 'Step sideways', 25, -500, 500, 0.5, '%'),
  copyY: prop('copies', 'Step down', 0, -500, 500, 0.5, '%'),
  copyZ: prop('copies', 'Step into depth', 0, -500, 500, 0.5, '%'),
  copyTurn: prop('copies', 'Turn each copy', 0, -360, 360, 0.5, '°'),
  dist: prop('camera', 'Distance', 100, 1, 2000, 0.5, '%'),
  lens: prop('camera', 'Lens', 50, 8, 400, 1, 'mm'),
  aperture: prop('camera', 'Background blur', 0, 0, 100, 0.5),
  focus: prop('camera', 'Focus distance', 100, 1, 1000, 0.5, '%'),
  shake: prop('camera', 'Hand-held shake', 0, 0, 100, 0.5),
  haze: prop('camera', 'Haze', 0, 0, 100, 0.5),
  power: prop('lamp', 'Brightness', 100, 0, 1000, 1, '%'),
  cone: prop('lamp', 'Cone', 45, 1, 170, 1, '°'),
  soft: prop('lamp', 'Soft edge', 50, 0, 100, 1, '%'),
  sceneSpeed: prop('scene', 'Speed', 100, -500, 500, 1, '%'),
  sceneSize: prop('scene', 'Size', 100, 10, 1000, 1, '%'),
  sceneMany: prop('scene', 'Amount', 50, 0, 100),
  sceneSoft: prop('scene', 'Softness', 20, 0, 100),
  sceneTurn: prop('scene', 'Direction', 0, -360, 360, 1, '°'),
  sceneSeed: prop('scene', 'Variation', 0, 0, 999, 1),
  ...moveProps(),
  ...sfxProps(),
  ...puppetProps(),
  ...personProps(),
  ...dollProps(),
  ...styleProps(),
  ...nodeProps(),
}
const HEARD = new Set(['audio', 'eq', 'bands', 'clean', 'dynamics'])
/** Whether a look changes nothing that can be seen. Only its sound may be different. */
export const unseen = (look?: Look | null) =>
  !look ||
  (!look.p?.length && !look.m?.length && !look.d && !look.f && !look.a?.length && !Object.keys(look.c ?? {}).length &&
    Object.entries(look.v ?? {}).every(([name, v]) => v === PROPS[name]?.def || HEARD.has(PROPS[name]?.group)) &&
    Object.entries(look.k ?? {}).every(([name, keys]) => !keys.length || HEARD.has(PROPS[name]?.group)) &&
    Object.entries(look.s ?? {}).every(([name, v]) => !v || name === 'label' || name === 'pitch' || name === 'noise' || /^e\dt$/.test(name)))
const color = (v: string) => /^#[a-f0-9]{6}$/i.test(v)
const oneOf =
  (...names: string[]) =>
  (v: string) =>
    names.includes(v)
export const BLENDS = [
  'normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn',
  'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity', 'lighter',
]
export const TRANSITIONS: [string, string][] = [
  ['', 'None (cut)'],
  ['dissolve', 'Cross dissolve'],
  ['black', 'Dip to black'],
  ['white', 'Dip to white'],
  ['wipe-left', 'Wipe left'],
  ['wipe-right', 'Wipe right'],
  ['wipe-up', 'Wipe up'],
  ['wipe-down', 'Wipe down'],
  ['push-left', 'Push left'],
  ['push-right', 'Push right'],
  ['push-up', 'Push up'],
  ['push-down', 'Push down'],
  ['slide-left', 'Slide over left'],
  ['slide-right', 'Slide over right'],
  ['iris', 'Circle open'],
  ['clock', 'Clock wipe'],
  ['blinds', 'Blinds'],
  ['zoom', 'Zoom through'],
  ['spin', 'Spin'],
  ['blur', 'Blur dissolve'],
  ['flash', 'Flash hit'],
  ['whip-left', 'Whip left'],
  ['whip-right', 'Whip right'],
  ['pull', 'Pull back'],
  ['whirl', 'Spin blur'],
  ['strips', 'Shifted strips'],
  ['glitch', 'Glitch'],
  ['burn', 'Burn through'],
  ['ink', 'Ink in water'],
  // One camera move through the cut, see flow.ts.
  ['flow-left', 'Flow left'], ['flow-right', 'Flow right'], ['flow-up', 'Flow up'], ['flow-down', 'Flow down'],
  ['flow-in', 'Flow into it'], ['flow-out', 'Flow out of it'], ['flow-turn', 'Flow and turn'], ['flow-back', 'Flow and turn back'],
  ['flow-ember', 'Only the light stays'], ['flow-through', 'Through the eye'],
  // The next character enters before its shot, see lead.ts.
  ['flow-lead-up', 'Character first, from below'], ['flow-lead-down', 'Character first, from above'],
  ['flow-lead-left', 'Character first, from the right'], ['flow-lead-right', 'Character first, from the left'], ['flow-lead-near', 'Character first, from the front'],
]
export const ANIMS: [string, string][] = [
  ['', 'None'],
  ['fade', 'Fade'],
  ['pop', 'Pop'],
  ['rise', 'Rise'],
  ['drop', 'Drop'],
  ['slide-left', 'Slide from right'],
  ['slide-right', 'Slide from left'],
  ['zoom', 'Zoom'],
  ['type', 'Typewriter'],
  ['words', 'Word by word'],
  ['wave', 'Wave (continuous)'],
  ['blur', 'Soft focus'],
  ...Object.entries(LETTERS).map(([id, l]): [string, string] => [id, l.name]),
]
export const SOLIDS: [string, string][] = [
  ['cube', 'Cube'], ['sphere', 'Sphere'], ['cylinder', 'Cylinder'], ['cone', 'Cone'], ['torus', 'Ring'], ['pyramid', 'Pyramid'],
  ['gem', 'Gem'], ['capsule', 'Capsule'], ['plane', 'Plane'], ['star', 'Star'], ['heart', 'Heart'], ['text', '3D text'], ['floor', 'Shadow floor'],
]
export const MASKS = ['', 'rect', 'ellipse', 'star', 'heart', 'path']
const STRINGS: Record<string, (v: string) => boolean> = {
  /** Color on the timeline. */
  label: oneOf('', 'iris', 'violet', 'lavender', 'rose', 'mango', 'yellow', 'caribbean', 'forest', 'cerulean', 'gray'),
  blend: oneOf(...BLENDS),
  fit: oneOf('contain', 'cover', 'blur', 'stretch'),
  flipX: oneOf('', '1'),
  flipY: oneOf('', '1'),
  keyColor: (v) => v === '' || color(v),
  lightColor: color,
  mask: oneOf(...MASKS),
  maskInvert: oneOf('', '1'),
  maskSmooth: oneOf('', '1'),
  smooth: oneOf('', '1'),
  closed: oneOf('', '1'),
  fill: (v) => v === '' || color(v),
  fill2: (v) => v === '' || color(v),
  strokeColor: color,
  lut: (v) => /^[-a-z0-9]{0,80}$/i.test(v),
  parent: (v) => /^[-a-z0-9]{0,80}$/i.test(v),
  matte: oneOf('', 'alpha', 'alpha-invert', 'luma', 'luma-invert'),
  pitch: oneOf('keep', 'shift'),
  /** The outer bands are shelves unless set to a bell. */
  e1t: oneOf('', 'bell'),
  noise: (v) => /^[\w-]{96}$/.test(v),
  e4t: oneOf('', 'bell'),
  /** Red against green and blue, as in paper 3D glasses. Otherwise red and blue move apart. */
  splitWay: oneOf('', 'glasses'),
  /** Picture or video of its own whose white parts stay visible. */
  cut: (v) => /^[-a-z0-9]{0,80}$/i.test(v),
  cutInvert: oneOf('', '1'),
  /** Pictures that take turns with the mouth and the eyes. */
  ...Object.fromEntries(['poseA', 'poseI', 'poseU', 'poseE', 'poseO', 'poseB', 'poseBA'].map((n) => [n, (v: string) => /^[-a-z0-9]{0,80}$/i.test(v)])),
  /** Blinks by itself. */
  lively: oneOf('', '1'),
  mouth: oneOf('', 'bold', 'flat', 'lips'),
  /** Which drawn background, and whether what lies under it shows through. */
  scene: (v) => /^[a-z]{1,20}$/.test(v),
  /** Which nest a layer shows. */
  nest: (v) => /^[-a-z0-9]{0,80}$/i.test(v),
  clear: oneOf('', '1'),
  sound: (v) => v !== 'off' && VISUALS.includes(v),
  /** Lies on the picture, under everything else, and moves with it through a flow cut. A text can also stand in front of the cut-out subject. */
  shot: oneOf('', '1', 'front'),
  trans: (v) => TRANSITIONS.some((t) => t[0] === v),
  transInk: color,
  outlineColor: color,
  boxColor: color,
  /** This picture stands in 3D space and is seen by the camera. */
  space: oneOf('', '1'),
  lit: oneOf('', '1'),
  mesh: (v) => SOLIDS.some((s) => s[0] === v),
  words: (v) => v.length <= 10_000,
  align: oneOf('', 'left', 'center', 'right'),
  outlined: oneOf('', '1'),
  boxed: oneOf('', '1'),
  face: (v) => v.length <= 120,
  finish: oneOf('', 'toon', 'wire', 'flat'),
  tex: (v) => /^[-a-z0-9]{0,80}$/i.test(v),
  lamp: oneOf('sun', 'point', 'spot', 'all'),
  even: oneOf('', '1'),
  shadow: oneOf('', 'off'),
  aim: (v) => /^[-a-z0-9]{0,80}$/i.test(v),
  weight: oneOf('300', '400', '500', '600', '700', '800', '900'),
  italic: oneOf('', '1'),
  upper: oneOf('', '1'),
  anim: (v) => ANIMS.some((t) => t[0] === v),
  ...nodeStrings(),
  ...moveStrings(),
  ...sfxStrings(),
  ...dollStrings(),
  ...personStrings(),
  ...letterStrings(() => ANIMS),
  ...styleStrings(),
}
/** Settings of effects that people made themselves come in while monoCut runs. */
export function learn(props: Record<string, Prop>, strings: Record<string, (v: string) => boolean>) {
  Object.assign(PROPS, props)
  Object.assign(STRINGS, strings)
}
export const EASES: [Ease, string][] = [
  ['linear', 'Linear'],
  ['smooth', 'Smooth'],
  ['in', 'Ease in'],
  ['out', 'Ease out'],
  ['hold', 'Hold'],
  ['overshoot', 'Overshoot'],
  ['bounce', 'Bounce'],
]
export function ease(u: number, kind: Ease = 'smooth') {
  switch (kind) {
    case 'linear':
      return u
    case 'in':
      return u * u * u
    case 'out':
      return 1 - (1 - u) ** 3
    case 'hold':
      return u >= 1 ? 1 : 0
    case 'overshoot':
      return 1 + 2.70158 * (u - 1) ** 3 + 1.70158 * (u - 1) ** 2
    case 'bounce': {
      const n = 7.5625, d = 2.75
      if (u < 1 / d) return n * u * u
      if (u < 2 / d) return n * (u -= 1.5 / d) * u + 0.75
      if (u < 2.5 / d) return n * (u -= 2.25 / d) * u + 0.9375
      return n * (u -= 2.625 / d) * u + 0.984375
    }
    default:
      return u * u * (3 - 2 * u)
  }
}
/** Place on a handle curve, from 0 to 1, at a share of its time. src/warp.rs holds the same steps. */
export function along(x1: number, x2: number, x: number) {
  if (x <= 0) return 0
  if (x >= 1) return 1
  let lo = 0,
    hi = 1
  for (let i = 0; i < 40; i++) {
    const u = (lo + hi) / 2,
      w = 1 - u
    if (3 * w * w * u * x1 + 3 * w * u * u * x2 + u * u * u < x) lo = u
    else hi = u
  }
  return (lo + hi) / 2
}
export function bent(from: number, to: number, [x1, y1, x2, y2]: Handles, x: number) {
  const u = along(x1, x2, x),
    w = 1 - u
  return w * w * w * from + 3 * w * w * u * (from + y1) + 3 * w * u * u * (to + y2) + u * u * u * to
}
/** The same movement drawn with handles. Hold and bounce have none, so they become a plain curve. */
export function handles(a: Key, b: Key): Handles {
  if (a.h) return a.h
  const d = b.v - a.v
  const [y1, y2] = { linear: [1 / 3, -1 / 3], in: [0, -1], out: [1, 0], overshoot: [4.70158 / 3, 0], smooth: [0, 0], hold: [0, 0], bounce: [0, 0] }[a.e ?? 'smooth']
  return [1 / 3, y1 * d, 2 / 3, y2 * d]
}
/** Cut a curve in two at a share of its time without changing its shape. */
export function halved(a: Key, b: Key, x: number): { v: number; before: Handles; after: Handles } {
  const [x1, y1, x2, y2] = handles(a, b),
    u = along(x1, x2, x),
    mix = (p: number[], q: number[]) => [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u],
    p = [0, a.v], q = [x1, a.v + y1], r = [x2, b.v + y2], s = [1, b.v],
    pq = mix(p, q), qr = mix(q, r), rs = mix(r, s), l = mix(pq, qr), m = mix(qr, rs), mid = mix(l, m)
  return {
    v: mid[1],
    before: [pq[0] / x, pq[1] - a.v, l[0] / x, l[1] - mid[1]],
    after: [(m[0] - x) / (1 - x), m[1] - mid[1], (rs[0] - x) / (1 - x), rs[1] - b.v],
  }
}
export function interpolate(keys: Key[], t: number) {
  if (t <= keys[0].t) return keys[0].v
  const last = keys[keys.length - 1]
  if (t >= last.t) return last.v
  let lo = 0,
    hi = keys.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (keys[mid].t <= t) lo = mid
    else hi = mid
  }
  const a = keys[lo],
    b = keys[hi]
  const u = (t - a.t) / Math.max(1, b.t - a.t)
  return a.h ? bent(a.v, b.v, a.h, u) : a.v + (b.v - a.v) * ease(u, a.e)
}
export function value(look: Look | null | undefined, name: string, t: number, base?: number) {
  const keys = look?.k?.[name]
  if (!keys?.length) return look?.v?.[name] ?? base ?? PROPS[name].def
  // A curve may swing past its keys, but not past what the setting can be.
  const v = interpolate(keys, t),
    p = PROPS[name]
  return p ? Math.max(p.min, Math.min(p.max, v)) : v
}
export const text = (look: Look | null | undefined, name: string, base = '') => look?.s?.[name] ?? base
export const animated = (look: Look | null | undefined, name: string) => !!look?.k?.[name]?.length
export function clampProp(name: string, v: number) {
  const p = PROPS[name]
  return Math.max(p.min, Math.min(p.max, v))
}
/** Add or replace the key at a time. Keys closer than half a frame are the same key. */
export function putKey(look: Look, name: string, t: number, v: number, e?: Ease) {
  const keys = ((look.k ??= {})[name] ??= [])
  const time = Math.max(0, Math.round(t))
  const found = keys.find((k) => Math.abs(k.t - time) <= 8)
  if (found) {
    found.v = clampProp(name, v)
    if (e) {
      found.e = e
      delete found.h
    }
  } else {
    const next = keys.findIndex((k) => k.t > time),
      a = keys[next - 1]
    if (a?.h) {
      // The curve goes on through the new key.
      const cut = halved(a, keys[next], (time - a.t) / (keys[next].t - a.t))
      keys.splice(next, 0, { t: time, v: clampProp(name, v), e: e ?? a.e ?? 'smooth', ...(!e && { h: cut.after }) })
      a.h = cut.before
      return
    }
    keys.push({ t: time, v: clampProp(name, v), e: e ?? 'smooth' })
    keys.sort((a, b) => a.t - b.t)
  }
}
/** Put a key onto a curve without changing the movement. */
export function pinned(keys: Key[], t: number): Key[] {
  const i = keys.findIndex((k) => k.t >= t),
    a = keys[i - 1]
  if (!a?.h || keys[i].t === t) return keys
  const cut = halved(a, keys[i], (t - a.t) / (keys[i].t - a.t))
  return [...keys.slice(0, i - 1), { ...a, h: cut.before }, { ...a, t, v: cut.v, h: cut.after }, ...keys.slice(i)]
}
/** Curves go over the gap that a missing key leaves, with the handles that are still there. */
export function mend(all: Key[], left: Key[]) {
  for (let i = 0; i < left.length - 1; i++) {
    const from = all.indexOf(left[i]),
      to = all.indexOf(left[i + 1])
    if (to - from < 2 || !all.slice(from, to).some((k) => k.h)) continue
    const [a, z, b] = [all[from], all[to - 1], all[to]],
      first = handles(a, all[from + 1]),
      last = handles(z, b),
      long = b.t - a.t
    a.h = [(first[0] * (all[from + 1].t - a.t)) / long, first[1], 1 - ((1 - last[2]) * (b.t - z.t)) / long, last[3]]
  }
}
export function dropKey(look: Look, name: string, t: number) {
  const keys = look.k?.[name]
  if (!keys) return
  const left = keys.filter((k) => Math.abs(k.t - t) > 8)
  mend(keys, left)
  if (left.length) look.k![name] = left
  else {
    // Keep the visible value when the last key goes away.
    ;(look.v ??= {})[name] = keys[0].v
    delete look.k![name]
  }
}
export function tidy(look: Look): Look | undefined {
  const out: Look = {}
  const v = Object.entries(look.v ?? {}).filter(([n, x]) => PROPS[n] && x !== PROPS[n].def)
  if (v.length) out.v = Object.fromEntries(v)
  const k = Object.entries(look.k ?? {}).filter(([, keys]) => keys.length)
  if (k.length) out.k = Object.fromEntries(k)
  const s = Object.entries(look.s ?? {}).filter(([, x]) => x !== '')
  if (s.length) out.s = Object.fromEntries(s)
  const c = Object.entries(look.c ?? {}).filter(([, x]) => x?.length)
  if (c.length) out.c = Object.fromEntries(c)
  if (look.p?.length) out.p = look.p
  if (look.m?.length) out.m = look.m
  if (look.d) out.d = look.d
  if (look.f) out.f = look.f
  if (look.a?.length) out.a = look.a
  return Object.keys(out).length ? out : undefined
}
export const goodHandles = (h: unknown): h is Handles =>
  Array.isArray(h) && h.length === 4 && h.every((x) => typeof x === 'number' && Math.abs(x) <= 1e9) && [h[0], h[2]].every((x) => x >= 0 && x <= 1)
export function validateLook(look: unknown): asserts look is Look | undefined | null {
  if (look === undefined || look === null) return
  const fail = (): never => {
    throw Error('Invalid effect or animation settings.')
  }
  if (typeof look !== 'object' || Array.isArray(look)) fail()
  const l = look as Look
  // An effect that somebody made can lose a setting later, or be missing here. That must not lock a project.
  for (const part of [l.v, l.k, l.s]) if (part && typeof part === 'object') for (const n of Object.keys(part)) if (n.startsWith('fxMy') && !Object.hasOwn(PROPS, n) && !Object.hasOwn(STRINGS, n)) delete part[n]
  if (typeof l.s?.fx === 'string' && l.s.fx.includes('my')) l.s.fx = l.s.fx.split(',').filter((id) => !/^!?my/.test(id) || STRINGS.fx(id)).join(',')
  for (const part of [l.v, l.k, l.s, l.c])
    if (part !== undefined && (typeof part !== 'object' || !part || Array.isArray(part))) fail()
  const good = (n: string, x: unknown) =>
    Object.hasOwn(PROPS, n) && typeof x === 'number' && Number.isFinite(x) && x >= PROPS[n].min && x <= PROPS[n].max
  for (const [n, x] of Object.entries(l.v ?? {})) if (!good(n, x)) fail()
  for (const [n, keys] of Object.entries(l.k ?? {})) {
    if (!Array.isArray(keys) || !keys.length || keys.length > 20000) fail()
    let before = -1
    for (const key of keys) {
      if (!key || !good(n, key.v) || !Number.isSafeInteger(key.t) || key.t <= before) fail()
      if (key.e !== undefined && !EASES.some((e) => e[0] === key.e)) fail()
      if (key.h !== undefined && !goodHandles(key.h)) fail()
      before = key.t
    }
  }
  for (const [n, x] of Object.entries(l.s ?? {}))
    if (!Object.hasOwn(STRINGS, n) || typeof x !== 'string' || !STRINGS[n](x)) fail()
  const point = (q: unknown, lo: number, hi: number) =>
    Array.isArray(q) && q.length === 2 && q.every((x) => Number.isFinite(x) && x >= lo && x <= hi)
  for (const [n, curve] of Object.entries(l.c ?? {}))
    if (!(['m', 'r', 'g', 'b'].includes(n) || isNodeCurve(n)) || !Array.isArray(curve) || curve.length < 2 || curve.length > 16 || !curve.every((q) => point(q, 0, 1)))
      fail()
  if (l.p !== undefined && (!Array.isArray(l.p) || l.p.length > 512 || !l.p.every((q) => point(q, -200, 300)))) fail()
  if (l.m !== undefined && !goodOutlines(l.m)) fail()
  if (l.d !== undefined && !goodDrawing(l.d)) fail()
  if (l.f !== undefined && !goodFilm(l.f)) fail()
  if (l.a !== undefined && !goodAnimators(l.a)) fail()
}
export function curveTable(points: Curve | undefined): Uint8Array | undefined {
  const line = floats(points)
  return line && Uint8Array.from(line, (y) => Math.round(Math.max(0, Math.min(1, y)) * 255))
}
/** Everything the pixel pass needs at one instant, or undefined when it is not needed. */
export interface Pixels {
  n: Record<string, number>
  keyColor?: [number, number, number]
  lightColor: [number, number, number]
  curves?: Uint8Array
  curveKey: string
  lut: string
  seed: number
  glasses?: boolean
  /** Its bright parts stay, the rest becomes see-through. */
  cut?: TexImageSource
  cutInvert?: boolean
  grade?: Grade
  /** Stop at one node. Only in the preview. */
  peek?: { node: number; show: Peek }
}
const PIXEL = [
  'exposure', 'brightness', 'contrast', 'saturation', 'temperature', 'tint', 'hue', 'highlights', 'shadows',
  'liftR', 'liftG', 'liftB', 'gammaR', 'gammaG', 'gammaB', 'gainR', 'gainG', 'gainB',
  'blur', 'sharpen', 'glow', 'vignette', 'grain', 'pixelate', 'glitch', 'wave', 'split', 'splitX', 'splitY', 'lightPower', 'lightAmbient',
]
const EXTRA = ['cutEdge', 'cutSoft', 'lutMix', 'keyTol', 'keySoft', 'keySpill', 'lightX', 'lightY', 'lightSize']
export function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}
/** Settings of the pixel pass that change nothing. */
export const neutral = () => Object.fromEntries([...PIXEL, ...EXTRA].map((name) => [name, PROPS[name].def]))
const curveCache = new Map<string, Uint8Array>()
export function pixels(look: Look | null | undefined, t: number): Pixels | undefined {
  if (!look) return
  const grade = gradeAt(look, (name) => value(look, name, t))
  const own = look.c && (look.c.m || look.c.r || look.c.g || look.c.b) ? look.c : undefined
  let needed = !!(look.s?.keyColor || look.s?.lut || look.s?.cut || own || grade)
  const n: Record<string, number> = {}
  for (const name of PIXEL) {
    n[name] = value(look, name, t)
    if (n[name] !== PROPS[name].def) needed = true
  }
  if (!needed) return
  for (const name of EXTRA) n[name] = value(look, name, t)
  let curves: Uint8Array | undefined,
    curveKey = ''
  if (own) {
    curveKey = JSON.stringify([own.m, own.r, own.g, own.b])
    curves = curveCache.get(curveKey)
    if (!curves) {
      curves = new Uint8Array(256 * 4)
      const tables = [own.r, own.g, own.b, own.m].map(curveTable)
      for (let i = 0; i < 256; i++) for (let j = 0; j < 4; j++) curves[i * 4 + j] = tables[j]?.[i] ?? i
      if (curveCache.size > 64) curveCache.clear()
      curveCache.set(curveKey, curves)
    }
  }
  return {
    n,
    grade,
    curves,
    curveKey,
    keyColor: look.s?.keyColor ? rgb(look.s.keyColor) : undefined,
    lightColor: rgb(text(look, 'lightColor', '#ffffff')),
    lut: look.s?.lut ?? '',
    seed: Math.floor(t / 41.7),
    glasses: look.s?.splitWay === 'glasses',
    cutInvert: !!look.s?.cutInvert,
  }
}
