// Pure analysis code, run directly in Node.
import assert from 'node:assert/strict'
import { Loudness, silences, beats, sceneCuts } from '../web/dsp.ts'
const rate = 48000
const sine = (hz, amp, seconds) => Float32Array.from({ length: rate * seconds }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / rate))
{
  // EBU 3341: 1 kHz stereo at -23 dBFS reads -23 LUFS.
  const m = new Loudness(), x = sine(1000, 10 ** (-23 / 20), 10)
  m.push(x, x)
  assert.ok(Math.abs(m.integrated() + 23) < 0.1, 'loudness ' + m.integrated())
  assert.ok(Math.abs(m.peakDb() + 23) < 0.2, 'peak ' + m.peakDb())
  assert.equal(new Loudness().integrated(), -Infinity)
}
{
  // Quarter-rate sine at 45 degrees: sample peaks read 3 dB low, true peak does not.
  const m = new Loudness()
  const x = Float32Array.from({ length: rate }, (_, i) => Math.sin((Math.PI / 2) * i + Math.PI / 4))
  m.push(x, x)
  assert.ok(Math.abs(m.peakDb()) < 0.6, 'true peak ' + m.peakDb())
}
{
  const levels = [...Array(100).fill(-20), ...Array(100).fill(-70), ...Array(100).fill(-20)]
  assert.deepEqual(silences(levels, 10, { threshold: -40, min: 300, pad: 100 }), [[1100, 1900]])
  assert.deepEqual(silences(levels, 10, { threshold: -40, min: 1500, pad: 0 }), [])
}
{
  const flux = Array.from({ length: 1000 }, (_, i) => (i % 50 === 5 ? 1 : 0.02))
  const r = beats(flux, 10)
  assert.ok(Math.abs(r.bpm - 120) < 1.5, 'tempo ' + r.bpm)
  assert.ok(r.times.length > 15)
}
console.log('Loudness, true peak, silence and tempo')
