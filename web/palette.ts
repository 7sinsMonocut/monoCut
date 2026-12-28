// Find any command by typing part of its name.
import { emit } from './bus'
import { el } from './controls'

export const COMMANDS: [string, string, string?][] = [
  ['split', 'Split at playhead', 'S'],
  ['split-all', 'Split every track at playhead'],
  ['delete', 'Delete selected item', 'Del'],
  ['lift', 'Delete, keep other tracks in place', 'Shift Del'],
  ['extract', 'Remove the marked range'],
  ['duplicate', 'Duplicate selected item', 'Ctrl D'],
  ['trim-start', 'Trim start to playhead', 'Q'],
  ['trim-end', 'Trim end to playhead', 'W'],
  ['add-title', 'Add a title', 'T'],
  ['add-caption', 'Add a caption'],
  ['captions', 'Edit all captions'],
  ['style-all', 'Use this text style everywhere'],
  ['silence', 'Remove silent parts from the clip'],
  ['scenes', 'Split the clip at scene changes'],
  ['beats', 'Mark the beats of the music'],
  ['duck', 'Lower music under speech'],
  ['loudness', 'Match loudness to −14 LUFS'],
  ['detach', 'Detach sound from the clip'],
  ['freeze', 'Freeze this frame'],
  ['reverse', 'Reverse the clip'],
  ['lift-to-overlay', 'Move the clip to an overlay track'],
  ['images', 'Make or change a picture with a local model'],
  ['cutout', 'Remove the background with a local model'],
  ['stems', 'Separate voice and instruments'],
  ['react', 'Move with the music: turn the bass into keyframes'],
  ['record', 'Record a voice-over'],
  ['still', 'Save this frame as a picture'],
  ['scopes', 'Show color scopes'],
  ['song', 'Make a music video from a song'],
  ['compose', 'Song maker: write a song or remake one as lofi'],
  ['recap', 'Make a manga recap'],
  ['thumbnail', 'Make a thumbnail'],
  ['check-file', 'Check a finished video file'],
  ['copy-look', 'Copy effects', 'Ctrl Shift C'],
  ['paste-look', 'Paste effects', 'Ctrl Shift V'],
  ['paste-look-all', 'Paste effects on every clip'],
  ['ripple', 'Follow cuts on or off'],
  ['fit', 'Fit the timeline', 'Shift Z'],
  ['fullscreen', 'Full-screen preview', 'F'],
  ['studio', 'Open Studio: speech, recipes, layer list'],
  ['extensions', 'Extensions: models and optional features'],
  ['settings', 'Settings'],
  ['save', 'Save a project file', 'Ctrl S'],
  ['export', 'Export the video'],
]
export function palette() {
  if (document.querySelector('.palette')) return
  const dialog = el('dialog', '', 'palette'),
    input = el('input'),
    list = el('div')
  input.placeholder = 'Type what you want to do'
  input.setAttribute('aria-label', 'Find a command')
  list.setAttribute('role', 'listbox')
  let found: typeof COMMANDS = [],
    at = 0
  const run = (name: string) => {
    dialog.close()
    emit('cmd', name)
  }
  const draw = () => {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean)
    found = COMMANDS.filter(([, label]) => words.every((w) => label.toLowerCase().includes(w)))
    at = Math.max(0, Math.min(found.length - 1, at))
    list.replaceChildren(
      ...found.map(([name, label, key], i) => {
        const b = el('button')
        b.setAttribute('role', 'option')
        b.setAttribute('aria-selected', String(i === at))
        b.append(el('span', label), el('kbd', key ?? ''))
        b.onclick = () => run(name)
        return b
      }),
    )
    list.children[at]?.scrollIntoView({ block: 'nearest' })
  }
  input.oninput = () => {
    at = 0
    draw()
  }
  dialog.onkeydown = (e) => {
    e.stopPropagation()
    if (e.key === 'ArrowDown') at++
    else if (e.key === 'ArrowUp') at--
    else if (e.key === 'Enter') {
      e.preventDefault()
      if (found[at]) run(found[at][0])
      return
    } else return
    e.preventDefault()
    draw()
  }
  dialog.onclick = (e) => e.target === dialog && dialog.close()
  dialog.onclose = () => dialog.remove()
  dialog.append(input, list)
  document.body.append(dialog)
  draw()
  dialog.showModal()
}
