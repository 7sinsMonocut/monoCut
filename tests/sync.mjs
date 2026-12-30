// A flash and a beep every second have to stay together in the finished file, to the millisecond.
import { assert, ffmpeg, run } from './helper.mjs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

const beeps = (file) => {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', '48000', '-f', 'f32le', '-'], { maxBuffer: 1 << 28 }),
    a = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), out = []
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i]) > 0.03) out.push(i / 48), (i += 30000)
  return out
}
for (const late of [0, 0.5])
  await run(async (t, page, dir) => {
    const picture = join(dir, 'p.mp4'), sound = join(dir, 's.wav'), file = join(dir, 'sync.mp4')
    ffmpeg('-f', 'lavfi', '-i', "color=black:s=320x180:r=30:d=4,drawbox=c=white:t=fill:enable='lt(mod(t,1),0.1)'", '-c:v', 'libx264', '-pix_fmt', 'yuv420p', picture)
    ffmpeg('-f', 'lavfi', '-i', `aevalsrc='0.5*sin(2*PI*880*t)*lt(mod(t+${late},1),0.1)':s=48000:d=${4 - late}`, sound)
    ffmpeg('-i', picture, '-itsoffset', String(late), '-i', sound, '-c:v', 'copy', '-c:a', 'aac', file)
    await t.add(file, 1)
    const made = await t.export('mp4'), at = beeps(made).filter((ms) => ms > 900)
    assert.equal(at.length, 3, 'Beeps: ' + at)
    at.forEach((ms, i) => assert.ok(Math.abs(ms - (i + 1) * 1000) < 1.5, `Beep ${i + 1} is at ${ms} ms, sound ${late} s later than the picture`))
  })
console.log('Flash and beep together, also when the sound starts later: ok')
