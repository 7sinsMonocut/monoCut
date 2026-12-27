// Browser downloads, Apple share sheet and Android's document picker.
interface Android {
  choose(name: string, mime: string): void
  append(base64: string): boolean
  finish(success: boolean): void
}
declare global {
  interface Window { MonoCutFiles?: Android; writeMovie?: () => Promise<void> }
}
let movie: Blob | undefined
export function remember(blob: Blob) {
  movie = blob
  return URL.createObjectURL(blob)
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
    const blob = movie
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
        }
        android.finish(true)
      } catch { android.finish(false) }
      finally { delete window.writeMovie }
    }
    android.choose(a.getAttribute('download')!,blob.type)
  })
}
