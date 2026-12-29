// The 3D part of the right-hand panel: depth and turn for anything, and the settings of solids,
// cameras and lights.
import { emit } from './bus'
import { avatarPanel, isPuppet } from './characters'
import { el } from './controls'
import { family, offered } from './fonts'
import { colored, flag, fonts, group, line, pickOne, press, prop, section, style, sync, tick } from './inspector'
import { layers } from './layers'
import { SOLIDS } from './look'
import { isModel } from './space'
import { LayerTarget, target, type Target } from './target'

const nameOf = (id: string) => {
  const t = layers.tracks.find((x) => x.id === id)
  return t?.name || layers.library.get(t?.assetId ?? '')?.file.name || t?.gen || 'Layer'
}
const pictures = (): [string, string][] => [...layers.library].filter(([, a]) => a.image).map(([id, a]) => [id, a.file.name])
const others = (id: string): [string, string][] =>
  layers.tracks.filter((x) => x.id !== id && !x.panel && x.gen !== 'adjust' && (x.gen || ['overlay', 'model'].includes(layers.library.get(x.assetId)?.kind ?? ''))).map((x) => [x.id, nameOf(x.id)])
/** Point a camera or a light at a layer. */
const aim = (t: Target, label: string) => pickOne(label, [['', 'Nothing'], ...others(t.id)], () => target().text('aim'), (v) => target().setText('aim', v))
const depth = () => prop('z', 'Depth', [-200, 600])
const angles = () => [prop('turn', 'Turn', [-180, 180]), prop('tilt', 'Tilt', [-180, 180])]

/** What decides which 3D controls exist. */
export const shape3d = (t: Target) => [t.text('space'), t.text('mesh'), t.text('lamp'), t.text('finish'), t.text('aim'), layers.library.size]

/** The switch that puts a flat picture, video, shape or text into space. */
export function space3d(t: Target) {
  const on = t.text('space') === '1'
  section(
    '3D', ['space', 'lit', ...group('space')],
    tick('Stand in 3D', () => target().text('space') === '1', (v) => target().setText('space', v ? '1' : '')),
    on && depth(), ...(on ? angles() : []),
    on && flag('Take light and shadow', 'lit'),
    !on && el('small', 'Turn and move it in depth, and see it with a 3D camera.'),
  )
}
function words() {
  const area = el('textarea')
  area.setAttribute('aria-label', '3D text')
  area.maxLength = 500
  area.rows = 2
  area.oninput = () => target().change((look) => ((look.s ??= {}).words = area.value), 'words')
  sync(() => {
    if (document.activeElement !== area) area.value = target().text('words', 'Text')
  })
  return area
}
export function solidPanel(t: LayerTarget) {
  const model = isModel(layers, t.layer),
    mesh = t.text('mesh', 'cube'),
    flat = ['plane', 'floor'].includes(mesh),
    alive = isPuppet(t.layer)
  if (alive) avatarPanel(t)
  section('Turn in 3D', [...group('space'), 'motionBlur'], depth(), ...angles(), prop('motionBlur'))
  if (!model)
    section(
      'Object', ['ratio', ...group('solid')],
      style('Form', 'mesh', SOLIDS, 'cube'),
      ...(mesh === 'text' ? [words(), pickOne('Font', [...fonts(), ...offered()], () => target().text('face', 'sans-serif'), (v) => void family(v).then((f) => target().setText('face', f)))] : []),
      prop('ratio', 'Height', [1, 300]), !flat && prop('deep', 'Thickness', [1, 300]), ['cube', 'star', 'heart', 'text'].includes(mesh) && prop('bevel'),
    )
  if ((mesh !== 'floor' || model) && !alive) {
    const plain = !model || !!layers.library.get(t.layer.assetId)?.model?.plain || !!t.text('finish')
    section(
      'Material', ['fill', 'tex', 'finish', ...group('material')],
      style('Finish', 'finish', [['', model ? 'As in the file' : 'Real'], ['toon', 'Anime'], ['flat', 'Flat color'], ['wire', 'Wire']]),
      plain && colored('Color', 'fill', '#d9d9de'),
      plain && pickOne('Picture on it', [['', 'None'], ...pictures()], () => target().text('tex'), (v) => target().setText('tex', v)),
      ...(plain && !t.text('finish') ? [prop('metal'), prop('rough')] : []),
      plain && t.text('finish') !== 'flat' && prop('shine', 'Own light', [0, 200]),
    )
  }
  if (!alive) section('Copies', group('copies'), prop('copies', 'Copies', [1, 50]), prop('copyX', 'Step sideways', [-100, 100]), prop('copyY', 'Step down', [-100, 100]), prop('copyZ', 'Step into depth', [-100, 100]), prop('copyTurn', 'Turn each copy', [-90, 90]))
  section('Layering', ['blend', 'parent'], style('Blend', 'blend', [['normal', 'Normal'], ['lighter', 'Add']], 'normal'), pickOne('Follow layer', [['', 'None'], ...others(t.id)], () => target().text('parent'), (v) => target().setText('parent', v)))
}
export function cameraPanel(t: LayerTarget) {
  section(
    'Camera', [...group('camera').filter((n) => !['aperture', 'focus', 'haze', 'shake'].includes(n)), ...group('space'), 'rotation', 'aim', 'motionBlur'],
    prop('dist', 'Distance', [5, 400]), prop('lens', 'Lens', [12, 200]), ...angles(), prop('rotation', 'Roll', [-180, 180]), prop('motionBlur'),
    aim(t, 'Look at'),
    ...(t.text('aim') ? [] : [prop('x', 'Look at: across', [-100, 200]), prop('y', 'Look at: down', [-100, 200]), prop('z', 'Look at: depth', [-200, 600])]),
    line(press('Look around…', () => emit('cmd', 'view-free'), 'Turn the view without moving the camera, then use Camera here')),
    el('small', 'At 100 % distance, things at depth 0 have the size they have without a camera, with every lens.'),
  )
  section('Focus', ['aperture', 'focus'], prop('aperture'), prop('focus', 'Focus distance', [10, 400]), el('small', '100 % is sharp at the point the camera looks at.'))
  section('Shake and haze', ['shake', 'haze', 'fill'], prop('shake'), prop('haze'), colored('Haze color', 'fill', '#000000'))
  follow(t)
}
const follow = (t: Target) => section('Layering', ['parent'], pickOne('Follow layer', [['', 'None'], ...others(t.id)], () => target().text('parent'), (v) => target().setText('parent', v)))
export function lightPanel(t: LayerTarget) {
  const kind = t.text('lamp', 'point')
  section(
    'Light', ['lamp', 'fill', 'power', 'cone', 'soft', 'even', 'shadow'],
    style('Kind', 'lamp', [['point', 'Lamp'], ['spot', 'Spotlight'], ['sun', 'Sun'], ['all', 'From everywhere']], 'point'),
    colored('Color', 'fill', '#ffffff'), prop('power', 'Brightness', [0, 400]), kind === 'spot' && prop('cone', 'Cone', [5, 120]), kind === 'spot' && prop('soft'),
    (kind === 'spot' || kind === 'point') && flag('Just as bright far away', 'even'),
    kind !== 'all' && tick('Shadows', () => target().text('shadow') !== 'off', (v) => target().setText('shadow', v ? '' : 'off')),
  )
  if (kind !== 'all') section(
    'Place', ['aim', ...group('space')],
    prop('x', 'Across', [-100, 200]), prop('y', 'Down', [-200, 200]), prop('z', 'Depth', [-400, 400]),
    ...(kind === 'point' ? [] : [aim(t, 'Point at'), ...(t.text('aim') ? [] : angles())]),
  )
  follow(t)
}
