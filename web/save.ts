// Browser downloads, Apple share sheet and Android's document picker.
interface Android {
  choose(name: string, mime: string): void
  append(base64: string): boolean
  finish(success: boolean): void
  /** Newer apps can keep the screen on. */
  awake?(on: boolean): void
}
declare global {
  interface Window { MonoCutFiles?: Android; writeMovie?: () => Promise<void> }
}
let movie: Blob | undefined
export function remember(blob: Blob) {
  movie = blob
  return URL.createObjectURL(blob)
}
/** Keep the screen on while a video is made. A phone that goes to sleep stops the page. Returns how to end it. */
export async function awake() {
  window.MonoCutFiles?.awake?.(true)
  const lock = await navigator.wakeLock?.request('screen').catch(() => undefined)
  return () => {
    window.MonoCutFiles?.awake?.(false)
    void lock?.release().catch(() => {})
  }
}
const DRAFT = /^export-.*\.(mp4|webm)$/
type Folder = FileSystemDirectoryHandle & { entries(): AsyncIterable<[string, FileSystemHandle]> }
/**
 * A place on the disk of this browser for a long video. Browsers refuse very large files that were
 * put together in memory, and phones run out of it. Undefined where the browser has no such place,
 * or not enough room in it for `size` bytes, as in a private window.
 */
export async function draft(format: string, size: number) {
  try {
    const folder = (await navigator.storage.getDirectory()) as Folder
    // An earlier export may still be on its way to the downloads, so only old ones go.
    for await (const [name, handle] of folder.entries())
      if (DRAFT.test(name) && Date.now() - (await (handle as FileSystemFileHandle).getFile()).lastModified > 3600000) await folder.removeEntry(name).catch(() => {})
    const { quota = 0, usage = 0 } = await navigator.storage.estimate()
    if (quota - usage < size * 1.3) return undefined
    const name = `export-${crypto.randomUUID()}.${format}`,
      handle = await folder.getFileHandle(name, { create: true }),
      stream = await handle.createWritable()
    return {
      stream,
      async done() {
        await stream.close()
        return handle.getFile()
      },
      async drop() {
        await stream.abort().catch(() => {})
        await folder.removeEntry(name).catch(() => {})
      },
    }
  } catch {
    return undefined
  }
}
/** A video the browser could not keep looks fine until somebody saves it, so read its end first. */
export async function sound(blob: Blob) {
  try {
    await blob.slice(-64).arrayBuffer()
    return blob
  } catch {
    throw Error('The video is too large for the memory of this browser. Choose a lower bitrate, or export it in parts with In and Out marks.')
  }
}
export function forget() { movie = undefined }
export const finished = () => movie
export function shareable() {
  return !!movie && !!navigator.canShare?.({ files: [new File([movie], 'video.' + movie.type.split('/')[1], {type:movie.type})] })
}
export function share(name: string) {
  if (!movie) return
  const file = new File([movie], name, {type:movie.type})
  void navigator.share({files:[file]}).catch(e => {
    if (e.name !== 'AbortError') alert('Sharing is unavailable. Use Download video.')
  })
}

if (window.MonoCutFiles) {
  const android = window.MonoCutFiles
  document.addEventListener('click', e => {
    const a = (e.target as Element)?.closest('a[download]')
    if (!a || !movie) return
    e.preventDefault()
    const blob = movie, words = a.lastChild, label = words?.nodeType === 3 ? words.textContent : null
    // Send bounded chunks to the selected file, never the whole movie as Base64.
    window.writeMovie = async () => {
      const chunk = 192 * 1024
      try {
        for (let offset = 0; offset < blob.size; offset += chunk) {
          const data = await new Promise<string>((resolve,reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve(String(reader.result).split(',')[1])
            reader.onerror = reject
            reader.readAsDataURL(blob.slice(offset, offset + chunk))
          })
          if (!android.append(data)) throw Error('write failed')
          // A long video takes a while to copy.
          if (label !== null) words!.textContent = `Saving ${Math.floor((Math.min(blob.size, offset + chunk) / blob.size) * 100)}%`
        }
        android.finish(true)
      } catch { android.finish(false) }
      finally {
        delete window.writeMovie
        if (label !== null) words!.textContent = label
      }
    }
    android.choose(a.getAttribute('download')!,blob.type)
  })
}
