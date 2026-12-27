// One event channel from the media side to the Rust application.
export function emit(type: string, data: unknown = '') {
  window.dispatchEvent(
    new CustomEvent('monocut', { detail: type + '\n' + (typeof data === 'string' ? data : JSON.stringify(data)) }),
  )
}
let fading = 0
/** Short message that clears itself. */
export function toast(message: string) {
  emit('notice', message)
  clearTimeout(fading)
  fading = window.setTimeout(() => emit('notice', ''), 4500)
}
