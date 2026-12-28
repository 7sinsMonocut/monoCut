// Pure analysis code, run directly in Node.
import assert from 'node:assert/strict'
import { Loudness, silences, beats, sceneCuts } from '../web/dsp.ts'
import { framePanel } from '../web/framing.ts'
import { runnerImport } from 'vite'
const load = async (path) => (await runnerImport(path, { logLevel: 'error', configFile: false })).module
const { spanOf, Warp } = await load('./web/warp.ts')
const { pulses, RAMPS, shaped } = await load('./web/shapes.ts')
const rate = 48000
{
  // The same numbers as in src/warp.rs.
  const hero = { k: { speed: [{ t: 1000, v: 300, e: 'smooth' }, { t: 2500, v: 30, e: 'out' }, { t: 4000, v: 250 }] } }
  assert.equal(spanOf({ from: 500, to: 5500, look: hero }), 3280)
  assert.equal(spanOf({ from: 500, to: 5500, speed: 1.5, look: hero }), 2186)
  assert.equal(spanOf({ from: 0, to: 4000, look: { v: { speed: 50 } } }), 8000)
  assert.equal(spanOf({ from: 0, to: 4000, speed: 2 }), 2000)
  // Ready-made ramps keep the length, and marks keep their frame.
  for (const [name, , shape] of RAMPS) {
    const w = new Warp(shaped(shape, 1000, 7000), 1000, 7000, 1)
    assert.ok(Math.abs(w.length - 6000) < 3, `${name}: ${w.length}`)
  }
  const w = new Warp(pulses([2000, 2500, 3300], 1000, 5000, 260), 1000, 5000, 1)
  for (const mark of [2000, 2500, 3300, 5000]) assert.ok(Math.abs(w.time(mark) - (mark - 1000)) < 3, `mark ${mark}: ${w.time(mark)}`)
  assert.ok(w.rate(1010) > 2 && w.rate(1350) < 0.9, 'fast at a mark, slow after it')
}
{
  // Shown size in pixels on a 1920x1080 frame.
  const shown = (w, h) => (framePanel(w, h, 1920, 1080).scale / 100) * Math.min(1920 / w, 1080 / h)
  const near = (a, b, what) => assert.ok(Math.abs(a - b) < 0.001, `${what}: ${a} instead of ${b}`)
  near(shown(1000, 1500) * 1500, 1080 - 72, 'a tall panel keeps its top and bottom margin')
  near(shown(1600, 400) * 1600, 1920 - 96, 'a wide panel keeps its side margins')
  near(shown(200, 150), 3, 'a small panel is not stretched further')
  near(shown(400, 300), 3, 'an enlarged small panel fills more')
  near(shown(800, 520) * 800, Math.min((1920 - 96) * 0.95, (1008 / 520) * 800), 'a squarish panel')
  assert.ok(framePanel(200, 150, 1920, 1080).stretch > 6)
  // The same picture on a vertical frame is judged by its width.
  near((framePanel(1000, 1000, 9, 16).scale / 100) * 1080, (1080 - 96) * 0.95, 'vertical')
}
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
{
  const { matchGain } = await import('../web/dsp.ts')
  assert.equal(matchGain(-20, -9), 6)
  assert.equal(matchGain(-20, 0), 6, 'rare peaks are left to the limiter')
  assert.equal(matchGain(-30, 0), 7, 'but not all of it')
  assert.equal(matchGain(-Infinity, -Infinity), 0)
}
console.log('Loudness, true peak, silence and tempo')
const { findPanels, pageCuts, readingOrder } = await import('../web/strip.ts')
{
  // A page: two panels on top, one wide below, on white paper, with a dark band inside the art.
  const w = 200, h = 300, d = new Uint8Array(w * h).fill(255)
  let seed = 1
  const art = (x0, y0, x1, y1) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) d[y * w + x] = (seed = (seed * 16807) % 2147483647) % 200
  }
  art(10, 10, 95, 140), art(105, 10, 190, 140), art(10, 155, 190, 290)
  for (let y = 200; y < 210; y++) d.fill(20, y * w + 10, y * w + 190)
  const g = { w, h, d }
  assert.deepEqual(findPanels(g), [[10, 10, 85, 130], [105, 10, 85, 130], [10, 155, 180, 135]])
  assert.deepEqual(findPanels(g, { rightToLeft: true })[0], [105, 10, 85, 130])
  // A strip: black gutters, one very tall drawing with a calm row to cut at.
  const sh = 1600, s = new Uint8Array(w * sh)
  const strip = (y0, y1) => { for (let y = y0; y < y1; y++) for (let x = 0; x < w; x++) s[y * w + x] = 60 + ((seed = (seed * 16807) % 2147483647) % 190) }
  strip(30, 230), strip(270, 470), strip(520, 1500)
  for (let y = 960; y < 963; y++) for (let x = 0; x < w; x++) s[y * w + x] = 90 + (x >> 2)
  const found = findPanels({ w, h: sh, d: s })
  assert.equal(found.length, 4, JSON.stringify(found))
  assert.ok(Math.abs(found[3][1] - 961) <= 2, 'cut at the calm row')
  assert.ok(pageCuts({ w, h: sh, d: s }, 400).every((y) => y < 30 || (y > 230 && y < 270) || (y > 470 && y < 520) || y > 1500))
}
{
  // Drawn panels with ink borders on white paper. `cut` says which side of a leaning gutter a pixel is on.
  const w = 300, h = 420
  let seed = 7
  const noise = () => (seed = (seed * 16807) % 2147483647) % 120
  const page = (inside) => {
    const d = new Uint8Array(w * h).fill(255)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inside(x, y)) d[y * w + x] = noise()
    return { w, h, d }
  }
  const frame = (x, y) => x >= 10 && x < 290 && y >= 10 && y < 410
  // A gutter that leans 40 pixels over the height of the page.
  const leaning = findPanels(page((x, y) => frame(x, y) && Math.abs(x - (130 + (y / h) * 40)) > 4))
  assert.equal(leaning.length, 2, 'leaning gutter ' + JSON.stringify(leaning))
  assert.ok(leaning[0][0] < 15 && leaning[1][0] + leaning[1][2] > 285)
  // Hair that covers a fifth of a straight gutter.
  const crossed = findPanels(page((x, y) => frame(x, y) && (Math.abs(y - 200) > 4 || (x > 120 && x < 180))))
  assert.equal(crossed.length, 2, 'crossed gutter ' + JSON.stringify(crossed))
  assert.ok(Math.abs(crossed[1][1] - 200) < 9)
  // Two stacked on the right, one tall on the left, one wide below.
  const boxes = [[0, 5, 50, 55], [55, 0, 45, 28], [55, 32, 45, 28], [0, 62, 100, 38]]
  assert.deepEqual(readingOrder(boxes, (b) => b, true), [boxes[1], boxes[2], boxes[0], boxes[3]])
  assert.deepEqual(readingOrder(boxes, (b) => b, false), boxes)
}
const S = await import('../web/story.ts')
{
  const codes = ['001_001_01', '001_001_02', '001_002_01', '001_002_02']
  const panels = { [codes[0]]: 'skip merged', [codes[1]]: 'A boy named “Riku” wakes up [1] late.', [codes[2]]: 'He runs, shouting "I will be late again today, wait for me please".', [codes[3]]: 'skip merged_prev' }
  const raw = 'Sure! ```json\n' + JSON.stringify({ narration: { chapter: '1', problems: [], panels }, memory: { characters: { Riku: 'hero' } } }, null, 1).replace(/\n\s*}\s*}$/, ',}}') + '\n```'
  const r = S.readReply(raw)
  assert.equal(r.cut, false)
  assert.equal(S.autofix(r, ['Riku']), 1)
  assert.equal(r.lines.get(codes[1]), 'A boy named Riku wakes up late.')
  const issues = S.check(r, codes)
  assert.equal(issues.length, 1)
  assert.match(issues[0].text, /quotation/)
  assert.match(S.fixRequest(issues, codes, '1'), /Panels to send: 001_002_01/)
  const fixed = S.merge(r, S.readReply(`{"patch":{"chapter":"1","panels":{"${codes[2]}":"He runs to school."}}}`))
  assert.deepEqual(S.check(fixed, codes), [])
  assert.deepEqual(S.groups(codes, fixed), [{ code: codes[1], pictures: [codes[0], codes[1]] }, { code: codes[2], pictures: [codes[2], codes[3]] }])
  const partial = S.readReply('{"narration":{"panels":{"001_001_01":"One thing.","001_001_02":"Two thi')
  assert.ok(partial.cut)
  assert.deepEqual([...partial.lines.keys()], ['001_001_01'])
  for (const bad of ['In this panel he falls.', 'We see a man.', 'The narrator lies.']) assert.equal(S.check({ lines: new Map([['a', bad]]), skips: new Map() }, ['a']).length, 1, bad)
  assert.equal(S.check({ lines: new Map([['a', 'He crosses the first gate and we lose sight of him.']]), skips: new Map() }, ['a']).length, 0)
  assert.equal(S.check({ lines: new Map(), skips: new Map([['a', 'merged']]) }, ['a']).length, 2)
  assert.equal(S.speakable('Café costs $5 — 3/4 of #1 fans agree!!! 😀 50%'), 'Cafe costs 5 dollars, 3 out of 4 of number 1 fans agree! 50 percent')
  assert.equal(S.speakable('রিকু দেরিতে জেগে ওঠে।'), 'রিকু দেরিতে জেগে ওঠে।'.normalize('NFC'))
  assert.equal(S.speakable('A loud ドーン shakes the hall'), 'A loud shakes the hall')
  assert.deepEqual(S.foldMemory([{ characters: { A: 'x', B: 'y' } }, { characters: { A: null, B: 'z' } }]).characters, { B: 'z' })
  const cues = S.captions('Short one. ' + 'word '.repeat(30).trim() + '.', 1000, 9000)
  assert.equal(cues[0].start, 1000)
  assert.equal(cues.at(-1).end, 10000)
  assert.ok(cues.every((c) => c.text.length <= 70))
  // Texts of 1:3:1, with a tempting short pause inside the long one.
  assert.deepEqual(S.splitTakes([[1900, 2500], [5000, 5200], [8000, 8600]], 10000, [20, 60, 20]), [[0, 1900], [2500, 8000], [8600, 10000]])
  assert.match(S.prompt({ series: 'X', chapter: '2', codes, language: 'English', earlier: [{ title: 'Chapter 1', memory: { events: ['Riku wakes'] } }], upload: true }), /Riku wakes/)
}
console.log('Panels, reply checking, story notes, spoken text and takes')
const Y = await import('../web/lyrics.ts')
{
  assert.deepEqual(Y.tidyLyrics('[Verse 1]\nHello *there* (x2)\n\nChorus:\nSolo hearts keep beating\n(Guitar solo)\n[Bridge: Anna]\nGoodbye'), ['Hello there', 'Solo hearts keep beating', '(Guitar solo)', 'Goodbye'])
  assert.deepEqual(Y.timedLyrics('[ti:x]\n[00:01.50]One\n[00:03.00][00:09.00]Two\n[00:05.00]', 12000), [
    { text: 'One', start: 1500, end: 3000 }, { text: 'Two', start: 3000, end: 5000 }, { text: 'Two', start: 9000, end: 12000 }])
  assert.deepEqual(Y.timedLyrics('1\n00:00:01,000 --> 00:00:02,000\n<i>Hi</i>\nyou\n\n2\n00:00:03,000 --> 00:00:04,500\nBye\n', 9000), [
    { text: 'Hi you', start: 1000, end: 2000 }, { text: 'Bye', start: 3000, end: 4500 }])
  assert.deepEqual(Y.timedLyrics('plain words', 5000), [])
  const say = (t, at) => t.split(' ').map((text, i) => ({ text, start: at + i * 300, end: at + i * 300 + 250 }))
  const heard = [...say('the morning light is falling', 1000), ...say('come bak to me tonite', 9000)]
  const lines = Y.alignLyrics(['The morning light is falling', 'Nobody heard this one', 'Come back to me tonight'], heard, 20000)
  assert.equal(lines[0].start, 1000)
  assert.ok(lines[1].start >= 2400 && lines[1].end <= 9000, JSON.stringify(lines))
  assert.equal(lines[2].start, 9000)
  assert.equal(Y.wordsToLines(heard).length, 2)
  const said = (t) => t.split(' ').map((text, i) => ({ text, start: i * 300, end: i * 300 + 280 }))
  assert.equal(Y.wordsHeard(['So burn it all', 'to nothing'], said('so burn it all to nothing')), 1)
  assert.equal(Y.wordsHeard(['one two three four'], said('three four one')), 0.5)
  assert.equal(Y.wordsHeard(['one two'], []), 0)
  // The first word stretches over the intro; the line still starts where it is sung.
  const late = [{ text: 'every', start: 0, end: 28000 }, ...said('window is a warning every one a scar').map((w) => ({ ...w, start: w.start + 28200, end: w.end + 28200 }))]
  assert.equal(Y.alignLyrics(['Every window is a warning', 'Every one a scar'], late, 60000)[0].start, 28200)
  const sung = 'every warning is a scar, I can hear the sirens calling, from the wreck So burn it all with Tom'.split(' ').map((text, i) => ({ text, start: i * 300, end: i * 300 + 280 }))
  assert.deepEqual(Y.wordsToLines(sung).map((l) => l.text), ['every warning is a scar', 'I can hear the sirens calling', 'from the wreck', 'So burn it all with', 'Tom'])
  // Each word keeps its own time; a word nobody heard goes between its neighbours.
  assert.deepEqual(Y.alignLyrics(['one hundred two three'], [...said('one'), { text: 'two', start: 1200, end: 1400 }, { text: 'three', start: 1500, end: 1900 }], 9000)[0].words, [0, 600, 1200, 1500])
  assert.deepEqual(Y.wordTimes({ text: 'ab ab', start: 1000, end: 3000 }), [1000, 1800])
  const song = ['a quiet verse to start', 'so burn it all to nothing', 'and never let you go', 'another verse comes by', 'So burn it all to nothing', 'and never let you go!'].map((text, i) => ({ text, start: i * 4000, end: i * 4000 + 3000 }))
  assert.deepEqual(Y.findChorus(song.map((l) => l.text).join('\n'), song), { from: 1, to: 3 })
  assert.deepEqual(Y.findChorus('[Verse]\nx\n[Chorus 1]\ny\n[Outro]\nz', song.slice(0, 3)), { from: 1, to: 2 })
  assert.equal(Y.findChorus('', song.slice(0, 3)), undefined)
  assert.deepEqual(Y.loopOf(song, { from: 1, to: 3 }, 120, 24000), { start: 3800, end: 11800 })
  const plan = Y.shortPlan({ start: 1000, end: 29000 }, 80)
  assert.deepEqual(plan.map((p) => [p.kind, p.end - p.start]), [['bare', 28000], ['full', 28000], ['break', 12000], ['low', 28000]])
  const s = Y.spread(['aa', 'bbbb'], 1000, 5000)
  assert.equal(s[0].start, 1000)
  assert.equal(s[1].end, 5000)
}
{
  // Every sound effect is heard, clean, and the same again. Extreme settings do not break it.
  const S = await load('./web/sfx.ts')
  for (const id in S.SFX) {
    for (const v of [{}, { sfxMs: 60, sfxPitch: 24, sfxPower: 200, sfxTone: 100, sfxRoom: 100 }, { sfxMs: 900, sfxPitch: -24, sfxPower: 10, sfxTone: -100, sfxRoom: 0, sfxSeed: 7 }]) {
      const r = S.recipeOf({ s: { sfx: id }, v }),
        [L, R] = S.sfxSound({ ...r, ms: Math.min(r.ms, 2500) }, 24000)
      let top = 0, sum = 0
      for (const c of [L, R]) for (const x of c) (top = Math.max(top, Math.abs(x))), (sum += x)
      assert.ok(Number.isFinite(sum) && top <= 0.9, `${id} ${JSON.stringify(v)}: ${top}`)
      assert.ok(top > 0.02, `${id} ${JSON.stringify(v)} is silent: ${top}`)
      if (!v.sfxMs) assert.deepEqual(S.sfxSound({ ...r, ms: Math.min(r.ms, 2500) }, 24000)[0], L, id + ' again')
      assert.match(S.sfxId(r), /^[-a-z0-9]{1,80}$/i)
    }
  }
  assert.notEqual(S.sfxId(S.recipeOf({ s: { sfx: 'pop' }, v: { sfxPitch: 1 } })), S.sfxId(S.recipeOf({ s: { sfx: 'pop' }, v: { sfxPitch: -1 } })))
  assert.notEqual(S.sfxId(S.recipeOf({ s: { sfx: 'pop' }, v: { sfxPitch: 1.5 } })), S.sfxId(S.recipeOf({ s: { sfx: 'pop' }, v: { sfxPitch: 15 } })))
}
console.log('Lyric clean-up, timing files and alignment')
