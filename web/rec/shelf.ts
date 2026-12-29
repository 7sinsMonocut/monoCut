// Where recordings live: written in small pieces while they are made, so a crash or an empty battery
// costs seconds and not hours. A folder on the computer is optional.
export interface Take {
  id: string
  name: string
  at: number
  ext: string
  mime: string
  width: number
  height: number
  ms: number
  size: number
  /** Markers in ms. */
  marks: number[]
  /** What each sound track holds. */
  sounds: string[]
  done: boolean
  thumb: string
}
let opening: Promise<IDBDatabase> | undefined
const open = () =>
  (opening ??= new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open('monocut-recordings', 1)
    r.onupgradeneeded = () => {
      r.result.createObjectStore('takes', { keyPath: 'id' })
      r.result.createObjectStore('parts')
      r.result.createObjectStore('files')
      r.result.createObjectStore('misc')
    }
    r.onsuccess = () => ok(r.result)
    r.onerror = () => no(r.error)
  }))
async function use<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const tx = (await open()).transaction(store, mode), request = fn(tx.objectStore(store))
  return new Promise((ok, no) => {
    tx.oncomplete = () => ok(request ? request.result : undefined)
    tx.onerror = tx.onabort = () => no(tx.error ?? Error('This device has no room left for the recording.'))
  })
}
const range = (id: string) => IDBKeyRange.bound([id, 0], [id, Infinity])
export const shelf = {
  takes: async () => ((await use<Take[]>('takes', 'readonly', (s) => s.getAll())) ?? []).sort((a, b) => b.at - a.at),
  put: (t: Take) => use('takes', 'readwrite', (s) => void s.put(t)),
  part: (id: string, n: number, blob: Blob) => use('parts', 'readwrite', (s) => void s.put(blob, [id, n])),
  parts: async (id: string) => (await use<Blob[]>('parts', 'readonly', (s) => s.getAll(range(id)))) ?? [],
  file: (id: string) => use<Blob>('files', 'readonly', (s) => s.get(id)),
  /** The finished file takes the place of its pieces. */
  async finish(t: Take, file: Blob) {
    await use('files', 'readwrite', (s) => void s.put(file, t.id))
    await shelf.put(t)
    await use('parts', 'readwrite', (s) => void s.delete(range(t.id)))
  },
  async remove(id: string) {
    await use('takes', 'readwrite', (s) => void s.delete(id))
    await use('files', 'readwrite', (s) => void s.delete(id))
    await use('parts', 'readwrite', (s) => void s.delete(range(id)))
  },
  folder: () => use<FileSystemDirectoryHandle>('misc', 'readonly', (s) => s.get('folder')).catch(() => undefined),
  setFolder: (h?: FileSystemDirectoryHandle) => use('misc', 'readwrite', (s) => void (h ? s.put(h, 'folder') : s.delete('folder'))),
  keep: (name: string, blob: Blob) => use('misc', 'readwrite', (s) => void s.put(blob, name)),
  kept: (name: string) => use<Blob>('misc', 'readonly', (s) => s.get(name)).catch(() => undefined),
  forget: (name: string) => use('misc', 'readwrite', (s) => void s.delete(name)).catch(() => undefined),
}
/** Takes the stream of a growing file and puts it away every few seconds. */
export class Pieces {
  private waiting: Uint8Array<ArrayBuffer>[] = []
  private held = 0
  private at = performance.now()
  private n = 0
  private queue: Promise<unknown> = Promise.resolve()
  size = 0
  failed?: Error
  constructor(private id: string) {}
  readonly stream = new WritableStream<{ data: Uint8Array<ArrayBuffer>; position: number }>({
    write: ({ data, position }) => {
      if (position !== this.size) throw Error('The recording was written out of order.')
      this.waiting.push(data.slice())
      this.size += data.length
      this.held += data.length
      if (this.held > 4e6 || performance.now() - this.at > 3000) this.flush()
      if (this.failed) throw this.failed
    },
    close: () => {
      this.flush()
      return this.queue as Promise<void>
    },
  })
  /** Puts away what is still waiting, after the file ended early. */
  rest() {
    this.flush()
    return this.queue
  }
  private flush() {
    if (!this.held) return
    const blob = new Blob(this.waiting), n = this.n++
    this.waiting = []
    this.held = 0
    this.at = performance.now()
    this.queue = this.queue.then(() => shelf.part(this.id, n, blob)).catch((e) => (this.failed ??= e?.name === 'QuotaExceededError' ? Error('This device has no room left for the recording.') : e))
  }
}
/** A file that is written mostly from front to back, with a few places filled in later. Never whole in memory. */
export class Patchwork {
  private parts: Blob[] = []
  private waiting: Uint8Array<ArrayBuffer>[] = []
  private held = 0
  private size = 0
  readonly stream = new WritableStream<{ data: Uint8Array<ArrayBuffer>; position: number }>({
    write: ({ data, position }) => {
      if (position > this.size) this.push(new Uint8Array(position - this.size))
      const over = this.size - position
      if (over > 0) this.patch(position, over >= data.length ? data.slice() : data.slice(0, over))
      if (data.length > over) this.push(data.slice(Math.max(0, over)))
    },
  })
  private push(data: Uint8Array<ArrayBuffer>) {
    this.waiting.push(data)
    this.size += data.length
    this.held += data.length
    if (this.held > 8e6) this.settle()
  }
  private settle() {
    if (this.held) this.parts.push(new Blob(this.waiting))
    this.waiting = []
    this.held = 0
  }
  private patch(at: number, data: Uint8Array<ArrayBuffer>) {
    this.settle()
    const out: Blob[] = []
    let from = 0, put = false
    for (const b of this.parts) {
      const to = from + b.size
      if (to <= at || from >= at + data.length) out.push(b)
      else {
        if (from < at) out.push(b.slice(0, at - from))
        if (!put) out.push(new Blob([data]))
        put = true
        if (to > at + data.length) out.push(b.slice(at + data.length - from))
      }
      from = to
    }
    this.parts = out
  }
  blob(type: string) {
    this.settle()
    return new Blob(this.parts, { type })
  }
}
