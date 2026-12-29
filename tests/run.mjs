// Run independent browser checks side by side. Each owns its browser and temp folder.
// Usage: node tests/run.mjs [name ...]   JOBS=4 and TEST_TIMEOUT=60 (seconds) are optional.
import { spawn } from 'node:child_process'
import { readdir } from 'node:fs/promises'
import { availableParallelism } from 'node:os'

const skip = new Set(['run', 'helper', 'made', 'swap'])
const all = (await readdir('tests')).filter((f) => f.endsWith('.mjs')).map((f) => f.slice(0, -4))
const names = process.argv.length > 2 ? process.argv.slice(2) : all.filter((n) => !skip.has(n))
const unknown = names.filter((n) => !all.includes(n))
if (unknown.length) throw Error('Unknown test: ' + unknown.join(', '))
// Video encoding is multi-threaded, so leave headroom instead of one job per core.
const jobs = Number(process.env.JOBS) || Math.max(1, Math.min(4, Math.floor(availableParallelism() / 3)))
const limit = (Number(process.env.TEST_TIMEOUT) || 60) * 1000
const queue = names.slice()
let failed = 0
async function worker() {
  for (let name; (name = queue.shift()); ) {
    const began = Date.now()
    const code = await new Promise((done) => {
      const child = spawn(process.execPath, ['tests/' + name + '.mjs'], { env: { ...process.env, SHOT: process.env.SHOTS ? process.env.SHOTS + '/' + name + '.png' : '' }, stdio: ['ignore', 'pipe', 'pipe'] })
      let log = '', late = false
      child.stdout.on('data', (d) => (log += d))
      child.stderr.on('data', (d) => (log += d))
      const timer = setTimeout(() => { late = true; child.kill('SIGTERM') }, limit)
      child.on('close', (exit) => {
        clearTimeout(timer)
        const ok = exit === 0 && !late
        console.log(`${ok ? 'PASS' : late ? 'TIMEOUT' : 'FAIL'} ${name} ${((Date.now() - began) / 1000).toFixed(1)}s\n${log.trim().split('\n').slice(ok ? -3 : -25).join('\n')}`)
        done(ok ? 0 : 1)
      })
    })
    failed += code
  }
}
await Promise.all(Array.from({ length: Math.min(jobs, names.length) }, worker))
console.log(failed ? `${failed} of ${names.length} failed` : `All ${names.length} passed`)
process.exitCode = failed ? 1 : 0
