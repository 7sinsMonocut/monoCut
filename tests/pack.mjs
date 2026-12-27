// Downloads for the optional packs: a dropped connection continues, a changed file is refused.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import http from 'node:http'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const body = randomBytes(3_500_000), asked = []
const server = http.createServer((q, r) => {
  const from = Number(/bytes=(\d+)-/.exec(q.headers.range ?? '')?.[1] ?? 0)
  asked.push(from)
  r.writeHead(from ? 206 : 200, { 'Content-Length': body.length - from })
  // The first answer breaks off after 2 MB.
  if (asked.length === 1) r.write(body.subarray(0, 2_097_152), () => setTimeout(() => r.destroy(), 100))
  else r.end(body.subarray(from))
})
await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
const dir = await mkdtemp(join(tmpdir(), 'monocut-pack-'))
const fetch = (digest, name) => new Promise((ok) => execFile('python3', ['-c', 'import sys, pathlib; sys.path.insert(0, "companion"); import pack; pack.fetch(sys.argv[1], sys.argv[2], pathlib.Path(sys.argv[3]))', `http://127.0.0.1:${server.address().port}/`, digest, join(dir, name)], (error, _, log) => ok({ error, log })))
try {
  const good = await fetch(createHash('sha256').update(body).digest('hex'), 'good')
  assert.equal(good.error, null, good.log)
  assert.ok((await readFile(join(dir, 'good'))).equals(body))
  assert.equal(asked.length, 2)
  assert.ok(asked[1] > 0, 'continued from ' + asked[1])
  const bad = await fetch('0'.repeat(64), 'bad')
  assert.match(bad.log, /not the expected file/)
  assert.ok(!existsSync(join(dir, 'bad')) && !existsSync(join(dir, 'bad.part')))
  console.log('Resumed download and refused file')
} finally {
  server.close()
  await rm(dir, { recursive: true, force: true })
}
