// Pure analysis code, run directly in Node.
import assert from 'node:assert/strict'
import { Loudness, silences, beats, sceneCuts } from '../web/dsp.ts'
import { framePanel } from '../web/framing.ts'
import { avc, shares } from '../web/encoders.ts'
import { runnerImport } from 'vite'
const load = async (path) => (await runnerImport(path, { logLevel: 'error', configFile: false })).module
const { spanOf, Warp } = await load('./web/warp.ts')
const { pulses, RAMPS, shaped } = await load('./web/shapes.ts')
const rate = 48000
{
  // The same numbers as in src/warp.rs.
  const own = { k: { speed: [{ t: 500, v: 100, h: [0.6, 0, 0.2, 40] }, { t: 3000, v: 400, h: [0.1, -350, 0.9, 0] }, { t: 5000, v: 60 }] } }
  assert.equal(spanOf({ from: 500, to: 5500, look: own }), 4077)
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
  // Panels that touch: only the drawn line between them, or two lines without paper in between, divide them.
  const lined = page(frame)
  for (let y = 10; y < 410; y++) for (let x = 10; x < 290; x++) lined.d[y * w + x] = 170 + (noise() >> 1)
  for (let y = 198; y < 201; y++) lined.d.fill(0, y * w + 10, y * w + 290)
  const touching = findPanels(lined)
  assert.equal(touching.length, 2, 'one line between two panels ' + JSON.stringify(touching))
  assert.ok(Math.abs(touching[1][1] - 199) < 5)
  // A line that ends in the drawing is part of it.
  for (let y = 198; y < 201; y++) for (let x = 150; x < 290; x++) lined.d[y * w + x] = 170 + (noise() >> 1)
  assert.equal(findPanels(lined).length, 1, 'half a line divides nothing')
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
  const many = [...'abcdefgh'], half = { lines: new Map(many.slice(4).map((c) => [c, 'He runs home as fast as he can.'])), skips: new Map(many.slice(0, 4).map((c) => [c, 'merged'])) }
  assert.deepEqual(S.check(half, many).map((i) => [i.code, i.note]), [['a', true]], 'panels without words are pointed out')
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
  // Crickets chirp without ticks: nothing in them starts or stops at once.
  for (const sfxPower of [50, 100, 200]) {
    const [L] = S.sfxSound({ ...S.recipeOf({ s: { sfx: 'night' }, v: { sfxPower } }), room: 0, ms: 6000 }, 48000), fine = L.map((v, i) => (i > 2 && i < L.length - 2000 ? Math.abs(v - 3 * L[i - 1] + 3 * L[i - 2] - L[i - 3]) : 0))
    let worst = 0
    for (let i = 2000; i < fine.length - 2000; i++) if (fine[i] > 0.05) worst = Math.max(worst, fine[i] / (1e-3 + Math.max(...fine.subarray(i - 200, i - 20)) + Math.max(...fine.subarray(i + 72, i + 250))))
    assert.ok(worst < 4, 'ticks in the night: ' + worst)
  }
  assert.notEqual(S.sfxId(S.recipeOf({ s: { sfx: 'pop' }, v: { sfxPitch: 1 } })), S.sfxId(S.recipeOf({ s: { sfx: 'pop' }, v: { sfxPitch: -1 } })))
  assert.notEqual(S.sfxId(S.recipeOf({ s: { sfx: 'pop' }, v: { sfxPitch: 1.5 } })), S.sfxId(S.recipeOf({ s: { sfx: 'pop' }, v: { sfxPitch: 15 } })))
}
{
  // Beat edit: tempo, hits in clips, colors of lights and an order that starts calm.
  const B = await load('./web/beatplan.ts')
  assert.equal(B.pace(353.5), 2, 'counted twice as fast')
  assert.equal(B.pace(700), 1)
  const db = Array.from({ length: 200 }, (_, i) => (i < 120 ? -45 : -10 - (i - 120) * 0.4))
  assert.ok(Math.abs(B.hit(db, 10) - 120) <= 4, 'hit at ' + B.hit(db, 10))
  assert.equal(B.hit(Array(200).fill(-40), 10), -1, 'silence has no hit')
  assert.equal(B.hit(Array(200).fill(-12), 10), -1, 'an even sound has no hit')
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(B.lightOf([0.5, 0.1, 0.1], [0.6, 0.1, 0.05]).slice(i, i + 2), 16))
  assert.ok(r === 255 && g < 130 && b < 130, `a red light: ${r} ${g} ${b}`)
  assert.match(B.lightOf([0, 0, 0], [0, 0, 0]), /^#[0-9a-f]{6}$/)
  const shot = (clip, light, x) => ({ clip, from: 0, to: 700, first: [x, 0.5], last: [1 - x, 0.5], in: [light, light, light], out: [light, light, light], move: [0, 0], lively: light })
  const row = [shot(0, 0.9, 0.2), shot(1, 0.1, 0.5), shot(2, 0.6, 0.8), shot(3, 0.5, 0.3)], order = B.opening(row)
  assert.equal(order[0].clip, 1, 'the dark one carries the title')
  assert.deepEqual(order.map((s) => s.clip).sort(), [0, 1, 2, 3])

  // A flow cut: both sides meet in the middle, nothing is left far from it, and the light is brightest on it.
  const F = await load('./web/flow.ts')
  const clip = (at, trans, v = {}) => ({ at, dur: 1000, from: 0, to: 1000, speed: 1, look: { s: trans ? { trans } : {}, v: { transMs: 400, transGlow: 100, focusX: 30, focusY: 40, ...v } } })
  const same = [clip(0, ''), clip(1000, 'flow-left')], two = [clip(0, ''), clip(1000, 'flow-left', { focusX: 70 })]
  assert.equal(F.flowAt(two, 0, 700), undefined)
  assert.equal(F.flowAt(two, 1, 1300), undefined)
  const [before, after] = [F.flowAt(same, 0, 999).steps[0].n, F.flowAt(same, 1, 1001).steps[0].n]
  // The shutter opens before and closes after the moment, so its start on one side mirrors its end on the other.
  assert.ok(Math.abs(Math.abs(before.x) - Math.abs(after.x2)) < 1, `equally far: ${before.x} ${after.x2}`)
  // The character came first: after the cut only the picture behind it still moves. The light stays when the rest is dark.
  const lead = [clip(0, ''), clip(1000, 'flow-lead-up')]
  assert.equal(F.flowAt(lead, 0, 950).under, undefined)
  assert.equal(F.flowAt(lead, 1, 1050).under, true)
  const dark = [clip(0, ''), clip(1000, 'flow-ember')], power = (i, ms) => F.flowAt(dark, i, ms).steps[1].n.power
  assert.ok(power(0, 995) > 95 && power(1, 1005) > 95 && power(0, 850) < 40)
  assert.equal(F.flowAt([clip(0, ''), clip(1000, 'flow-through')], 1, 1010), undefined)
  // Whatever enters early stands exactly where its own shot begins, and ends on the cut.
  const E = await load('./web/enter.ts'), Lk = await load('./web/look.ts')
  const sub = { id: 'a', assetId: 'b', start: 5000, from: 200, to: 900, speed: 1, x: 50, y: 52, width: 100, opacity: 1, gain: 0, fade: 0, panel: '', locked: false, look: { v: { cutFrom: 0 }, s: { cut: 'c', shot: '1' }, k: { scale: [{ t: 200, v: 104 }, { t: 900, v: 112 }] } } }
  for (const kind of ['up', 'down', 'left', 'right', 'near']) {
    const l = E.leadLayer(sub, 'flow-lead-' + kind), at = (name, base) => Lk.value(l.look, name, l.to, base)
    assert.equal(l.start + (l.to - l.from) / l.speed, 5000, 'ends on the cut')
    assert.deepEqual([at('x', l.x), at('y', l.y), at('scale')], [50, 52, 104], kind)
    assert.equal(l.look.s.shot, undefined)
    Lk.validateLook(l.look)
  }
  const mask = (f) => E.cropped(Array.from({ length: 64 * 36 }, (_, i) => (f(i % 64, Math.floor(i / 64)) ? 255 : 0)), 64, 36)
  assert.equal(E.wayFor(mask((x, y) => y > 10 && x > 20 && x < 40), 'up'), 'up')
  assert.equal(E.wayFor(mask((x) => x > 20 && x < 40), 'up'), 'right', 'the head is cut off')
  assert.equal(E.wayFor(mask(() => true), 'up'), 'near')
  const w = E.windowLayer(sub, [70, 30])
  assert.deepEqual([Lk.value(w.look, 'x', w.from), Lk.value(w.look, 'y', w.from), Lk.value(w.look, 'x', w.to), Lk.value(w.look, 'scale', w.to)], [70, 32, 50, 104])
  assert.equal(w.look.s.cut, undefined)
  Lk.validateLook(w.look)
  // Through the lens: as before outside of the cut, huge at the cut, and it can be done to several cuts.
  const thing = { ...sub, start: 1000, from: 0, to: 4000, speed: 1, x: 20, y: 60, look: { v: { rotation: 10 }, k: { x: [{ t: 0, v: 10, e: 'linear' }, { t: 4000, v: 90, e: 'linear' }] } } },
    flown = E.throughLens(thing, [2000, 4000]), read = (name, at, base) => Lk.value(flown, name, at, base)
  Lk.validateLook(flown)
  assert.deepEqual([read('scale', 1000), read('scale', 3000), read('scale', 2000), read('x', 1000, 0), read('blur', 2000)], [800, 800, 100, 50, 0])
  assert.ok(Math.abs(read('x', 2000, 0) - 50) < 0.5 && Math.abs(read('x', 3999, 0) - 90) < 0.5, 'the path stays')
  assert.deepEqual([read('rotation', 0), read('rotation', 2000), read('rotation', 4000)], [10, 370, 730])
  const late = E.trail({ ...thing, look: flown })
  assert.deepEqual(late.map((x) => x.start), [1048, 1032, 1016])
  assert.ok(late[0].opacity < late[2].opacity)
  late.forEach((x) => Lk.validateLook(x.look))
  const Hits = await load('./web/hits.ts'), frames = Hits.hitLayers('spark', 5000)
  assert.deepEqual(frames.map((x) => [x.start, x.start + x.to]), [[5000, 5042], [5042, 5083], [5083, 5125]], 'one frame each, no gap')
  Object.keys(Hits.HITS).forEach((id) => Hits.hitLayers(id, 0).forEach((x) => Lk.validateLook(x.look)))
  Hits.WORLDS.forEach((_, i) => Lk.validateLook(Hits.worldLook(i)))
  const glow = (i, ms) => F.lightAt(two, i, ms)?.steps[0].n
  assert.equal(glow(0, 500), undefined)
  assert.ok(glow(0, 995).power > glow(0, 850).power && glow(1, 1005).power > glow(1, 1150).power)
  assert.ok(Math.abs(glow(0, 999).x - glow(1, 1001).x) < 2, 'the light does not jump at the cut')
  assert.ok(Math.abs(glow(0, 999).x - 50) < 2, 'half way between both points')
}
{
  // Own effects: only arithmetic gets into a shader, and broken recipes are refused in words.
  const R = await load('./web/recipe.ts')
  assert.equal(R.formula('x*2 + sin(y*10)/3.5'), 'x*2. + sin(y*10.)/3.5')
  assert.equal(R.formula('mix(red, 0, k)'), 'mix(red, 0., k)')
  for (const bad of ['', 'x;', 'x}', 'tex', 'x = 2', 'x += 1', 'x++', 'texture(tex,uv)', '#define', '(x', 'x)', 'gl_FragCoord', '/* */ x', 'a'.repeat(500)]) assert.throws(() => R.formula(bad), undefined, bad)
  const good = { id: 'myabcdef', name: 'Test', about: '', parts: [R.fresh('zoom', 'a'), R.fresh('glow', 'b')] }
  const e = R.brew(good)
  assert.equal(e.passes.length, 2)
  assert.ok('strength' in e.set && 'x' in e.set && 'asize' in e.set && 'bink' in e.colors)
  R.addRecipe(good)
  const L = await load('./web/look.ts')
  for (const change of [{ id: 'spark' }, { name: '' }, { parts: [] }, { parts: [{ ...good.parts[0], kind: 'constructor' }] }, { parts: [good.parts[0], good.parts[0]] }, { parts: [{ ...good.parts[0], set: { size_: { v: 1e9 } } }] }, { parts: [{ ...good.parts[0], set: { size_: { v: 100, by: 'evil' } } }] }])
    assert.throws(() => R.checkRecipe({ ...good, ...change }), undefined, JSON.stringify(change).slice(0, 60))
  // A setting that a later version of the effect no longer has does not lock the project.
  const old = { s: { fx: 'spark,mygone12' }, v: { fxMygone12A: 5 } }
  L.validateLook(old)
  assert.deepEqual(old, { s: { fx: 'spark' }, v: {} })
}
{
  // Curves with handles: the named ways are the same curves, and a new or a missing key keeps the movement.
  const L = await load('./web/look.ts')
  const keys = (e) => [{ t: 200, v: 40, e }, { t: 1200, v: -60 }]
  for (const e of ['linear', 'smooth', 'in', 'out', 'overshoot']) {
    const plain = keys(e), drawn = [{ ...plain[0], h: L.handles(...plain) }, plain[1]]
    for (let t = 150; t <= 1250; t += 13) assert.ok(Math.abs(L.interpolate(plain, t) - L.interpolate(drawn, t)) < 1e-4, `${e} at ${t}`)
  }
  const old = () => [{ t: 0, v: 10, h: [0.8, 0, 0.3, 30] }, { t: 1000, v: 90, h: [0.2, -60, 0.6, 5] }, { t: 1700, v: 20 }]
  for (const at of [120, 640, 990, 1300]) {
    const look = { k: { x: old() } }
    L.putKey(look, 'x', at, L.interpolate(old(), at))
    L.validateLook(look)
    const cut = L.pinned(old(), at)
    assert.equal(look.k.x.length, 4)
    for (let t = 0; t <= 1700; t += 17) for (const now of [look.k.x, cut]) assert.ok(Math.abs(L.interpolate(now, t) - L.interpolate(old(), t)) < 0.01, `a key at ${at} changes ${t}`)
    L.dropKey(look, 'x', at)
    L.validateLook(look)
    // It leaves and arrives in the same direction as before.
    const lean = (list, t) => (L.interpolate(list, t + 0.5) - L.interpolate(list, t)) * 2
    for (const t of [0, 1000, 1699]) assert.ok(Math.abs(lean(look.k.x, t) - lean(old(), t)) < 0.03, `another direction at ${t} without ${at}`)
  }
  assert.equal(L.value({ k: { opacity: [{ t: 0, v: 0, h: [0.3, 300, 0.3, 300] }, { t: 100, v: 100 }] } }, 'opacity', 50), 100, 'never past what a setting can be')
  for (const h of [[0, 0, 0], [2, 0, 1, 0], [0, NaN, 1, 0], 'x', [0, 0, 1, '3']]) assert.throws(() => L.validateLook({ k: { x: [{ t: 0, v: 1, h }] } }))
}
{
  // Projects of other editors: movements become keys, retimed items stretches, files are found by their name.
  const M = await load('./web/nle/model.ts'), B = await load('./web/nle/build.ts'), O = await load('./web/nle/find.ts'), P = await load('./web/nle/paint.ts'), X = await load('./web/nle/xml.ts'), Fx = await load('./web/nle/fxmap.ts'), L = await load('./web/look.ts')
  const line = M.curve([{ t: 100, v: 0 }, { t: 1100, v: 50 }])
  assert.deepEqual(M.keysOf(line, 0.05), [{ t: 100, v: 0, e: 'linear' }, { t: 1100, v: 50, e: 'linear' }])
  // Handles of any shape are followed as closely as the length of a frame allows.
  const bent = M.curve([{ t: 0, v: 0, out: [700, 0] }, { t: 1000, v: 300, in: [100, 200] }, { t: 1500, v: 300, hold: true }, { t: 2000, v: -40 }]), keys = M.keysOf(bent, 0.5)
  for (let ms = 0; ms <= 2000; ms += 7) if (Math.abs(ms - 2000) > 1) assert.ok(Math.abs(L.interpolate(keys, ms) - bent.at(ms)) < 4, `at ${ms}: ${L.interpolate(keys, ms)} instead of ${bent.at(ms)}`)
  assert.deepEqual([keys.length, keys.filter((k) => k.h).length], [4, 1], 'the handles are kept: ' + JSON.stringify(keys))
  assert.equal(L.interpolate(keys, 1900), 300, 'stands still until the next key')
  const S = P.traced((x) => x * x * (3 - 2 * x))
  assert.ok(S.length <= 16 && S.every(([x], i) => !i || x > S[i - 1][0]))
  // Twice as fast, a rest, and backwards.
  const item = { start: 1000, end: 4000, from: 0, speed: 1, remap: M.curve([{ t: 0, v: 500 }, { t: 1000, v: 2500 }, { t: 2000, v: 2500 }, { t: 3000, v: 1500 }]) }, runs = B.runs(item)
  assert.deepEqual(runs.map((r) => [r.way, r.start, r.end, r.from, r.to, r.speed]), [['on', 1000, 2000, 500, 2500, 2], ['still', 2000, 3000, 2500, 2500, 1], ['back', 3000, 4000, 1500, 2500, 1]])
  const files = [['a.mp4', 'x/a.mp4'], ['a.mp4', 'Day 2/a.mp4'], ['B.MOV', 'B.MOV'], ['c.mp4', 'c.mp4']].map(([name, webkitRelativePath]) => ({ name, webkitRelativePath }))
  assert.equal(O.match({ name: 'a.mp4', path: 'E:\\Trip\\Day 2\\a.mp4' }, files), files[1], 'the one in the folder of the same name')
  assert.equal(O.match({ name: 'b.mov', path: '/Volumes/b.mov' }, files), files[2])
  assert.equal(O.match({ name: 'c.mov', path: 'c.mov' }, files), files[3], 'converted under the same name')
  assert.equal(O.match({ name: 'd.mov', path: 'd.mov' }, files), undefined)
  assert.deepEqual(X.said(X.readXml('<a><b c="1 &amp; 2">x &lt; y<![CDATA[<z>]]></b></a>'), 'b'), 'x < y<z>')
  for (const bad of ['', '<a>', 'plain text']) assert.throws(() => X.readXml(bad), undefined, bad)
  // The table of effects only uses settings that exist, whatever stands in the file.
  const use = (match, p) => {
    const paint = new P.Paint(1920, 1080, 1080), said = Fx.translate({ match, name: match, on: true, p }, paint), look = paint.look()
    L.validateLook(look)
    return { ...said, look }
  }
  assert.equal(use('ADBE Gaussian Blur 2', { 1: 20 }).look.v.blur, 6.9444)
  assert.equal(use('ADBE Nobody Knows', {}).how, 'left')
  assert.equal(use('S_Shake', {}).how, 'close')
  for (const match of ['ADBE Pro Levels2', 'ADBE Drop Shadow', 'ADBE Geometry2', 'ADBE Corner Pin', 'ADBE Lumetri', 'ADBE Linear Wipe', 'ADBE Tile', 'ADBE Channel Mixer', 'ADBE Ultra Key'])
    for (const v of [{}, 0, 3, -1e9, NaN, '#ff0000', { x: 0.5, y: 2 }, new Uint8Array(2080), line]) use(match, Object.fromEntries(Array.from({ length: 60 }, (_, i) => [i + 1, v])))
}
{
  // Expressions of After Effects are read by an interpreter of our own. It knows a few things and nothing else.
  const F = await load('./web/nle/formula.ts'), known = new Map(Object.entries({ time: 2.5, value: [100, 50] }))
  const worth = (source, left = 200000) => F.worth(F.formula(source)((name) => known.get(name) ?? F.COMMON.get(name), { left }))
  for (const [source, want] of [
    ['time * 36', 90], ['value + [10, 5]', [110, 55]], ['value * 2', [200, 100]], ['x = 5; y = x * 2\nx + y', 15], ['time > 3 ? 1 : time > 2 ? 2 : 3', 2], ['if (time > 2) 10; else 20', 10],
    ['var s = 0; for (var i = 0; i < 10; i++) { if (i == 3) continue; if (i > 5) break; s += i }; s', 12], ['f = function (n) { return n <= 1 ? 1 : n * f(n - 1) }; f(5)', 120], ['const g = (a, b = 2) => a ** b; g(3)', 9],
    ['`t=${time * 2}!`', 't=5!'], ['[1, 2, 3].map(x => x * 2)', [2, 4, 6]], ['var [x, y] = value; y', 50], ['switch (2) { case 1: r = "a"; break; case 2: r = "b"; break; default: r = "c" } r', 'b'], ['x = 3\ny = 4\nx * y', 12], ['"abc".toUpperCase().split("").join("-")', 'A-B-C'], ['2 ** 3 ** 2', 512],
  ]) assert.deepEqual(worth(source), want, source)
  // Nothing of the page can be reached, and nothing runs forever.
  for (const source of ['window', 'document.cookie', 'fetch("x")', 'globalThis', 'eval("1")', '[].constructor', '"".constructor("return 1")()', '(function () {}).constructor("return 1")()', '[].map.call', 'value.__proto__.x = 1', 'while (true) {}', 'r = function () { return r() }; r()', 'x = "a"; while (true) x += x', 'a = [1]; while (true) a = a.concat(a)', '((((', 'x = ', '"open'])
    assert.throws(() => worth(source), undefined, source)
  assert.equal({}.x, undefined)

  // A project of After Effects as numbers: what an expression reads, what follows what, and what is told.
  const { afterEffects } = await import('./made.mjs'), A = await load('./web/nle/aep.ts'), at = (n, t) => (typeof n === 'number' ? n : n.at(t)), move = (...more) => ['ADBE Transform Group', more]
  const solid = (id, name, props, more) => ({ id, name, source: 2, out: 4, props, ...more }), slider = (n) => ['ADBE Effect Parade', [['ADBE Slider Control', { effect: 'ADBE Slider Control', name: 'Reach', p: { 1: n }, names: { 1: 'Slider' } }]]]
  const read = (layers) => A.readAfterEffects(new Uint8Array(afterEffects([{ id: 2, solid: 'Box', color: '#ff0000', w: 100, h: 100 }, { id: 9, comp: 'Main', w: 1000, h: 500, fps: 25, seconds: 4, layers }])), 'x.aep')
  const pieces = (layers) => {
    const all = read(layers).lines.get('9').pieces
    return (name) => all.find((p) => p.name === name)
  }
  const get = pieces([
    solid(1, 'Lead', [slider([25]), move(['ADBE Position', { keys: [[0, [100, 100, 0]], [2, [300, 100, 0]]] }])]),
    solid(2, 'Late', [move(['ADBE Position', { v: [0, 0, 0], script: 'thisComp.layer("Lead").transform.position.valueAtTime(time - 0.5) + [0, thisComp.layer(1).effect("Reach")("Slider")]' }])]),
    solid(3, 'Loop', [move(['ADBE Opacity', { keys: [[0, 0], [1, 1]], script: 'loopOut("pingpong")' }], ['ADBE Rotate Z', { v: 0, script: 'linear(time, 1, 2, 0, 90)' }])]),
    solid(4, 'Broken', [move(['ADBE Rotate Z', { v: 7, script: 'thisComp.layer("Nobody").transform.rotation' }])]),
    solid(5, 'Slow', [move(['ADBE Rotate Z', { keys: [[0, 0], [1, 100]] }])], { start: 1, stretch: 2 }),
  ])
  // An expression is worked out once for every frame, so a bend may lie up to a frame beside its place.
  const near = (a, b, what) => assert.ok(Math.abs(a - b) < 2.1, `${what}: ${a} instead of ${b}`)
  for (const [t, x] of [[0, 100], [500, 100], [1500, 200], [3500, 300]]) near(at(get('Late').place.x, t), x, `half a second behind at ${t}`), near(at(get('Late').place.y, t), 125, 'and as far below as the slider says')
  for (const [t, a] of [[500, 50], [1000, 100], [1500, 50], [2000, 0], [2500, 50]]) near(at(get('Loop').place.alpha, t), a, `there and back at ${t}`)
  for (const [t, a] of [[500, 0], [1500, 45], [3000, 90]]) near(at(get('Loop').place.turn, t), a, `a range at ${t}`)
  assert.equal(at(get('Broken').place.turn, 500), 7)
  assert.match(get('Broken').notes.join(), /expression did not come over.*Nobody/)
  assert.equal(get('Late').notes, undefined)
  // Its keys lie on its own clock: they begin a second late and take twice as long.
  for (const [t, a] of [[1000, 0], [2000, 50], [3000, 100]]) near(at(get('Slow').place.turn, t - get('Slow').start), a, `stretched at ${t}`)
  // Whatever stands in the file, it ends with a project or with a reason.
  const good = afterEffects([{ id: 2, solid: 'Box', color: '#ff0000', w: 100, h: 100 }, { id: 9, comp: 'Main', w: 1000, h: 500, fps: 25, seconds: 4, layers: [solid(1, 'Lead', [slider([25]), move(['ADBE Position', { keys: [[0, [100, 100, 0]], [2, [300, 100, 0]]] }])]), { id: 2, name: 'Words', kind: 'text', out: 4, props: [['ADBE Text Properties', [['ADBE Text Document', { words: 'Hi', font: 'Arial', size: 40 }]]]] }] }])
  let seed = 7, fine = 0
  const some = (n) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff), (seed >> 8) % n)
  for (let i = 0; i < 400; i++) {
    const b = new Uint8Array(good)
    for (let k = 0; k <= i % 6; k++) b[12 + some(b.length - 12)] = some(256)
    try {
      A.readAfterEffects(i % 5 ? b : b.subarray(0, 12 + some(b.length - 12)), 'x.aep')
      fine++
    } catch (e) {
      assert.ok(e instanceof Error && !(e instanceof RangeError && /call stack/.test(e.message)), String(e))
    }
  }
  assert.ok(fine > 200, fine + ' of 400 damaged files can still be read')
}
{
  // DaVinci Resolve: speed maps, keys, levels, cameras, layers of settings, and files that are damaged.
  const { resolve } = await import('./made.mjs'), D = await load('./web/nle/drp.ts'), at = (n, t) => (typeof n === 'number' ? n : n.at(t)), near = (a, b, what, by = 0.5) => assert.ok(Math.abs(a - b) < by, `${what}: ${a} instead of ${b}`)
  const film = { id: 'film', file: 'a.mp4', w: 1920, h: 1080, fps: 25, frames: 250 }, high = { id: 'high', file: 'b.png', w: 500, h: 1000, fps: 25, frames: 1 }, base = { id: 'main', name: 'Main', w: 1000, h: 500, fps: 25 }
  const read = async (line, more = []) => { const f = await D.resolveProject(resolve({ name: 'X', media: [film, high], lines: [{ ...base, ...line }, ...more] }), 'x.drp'); return { f, line: f.lines.get('seq-main') } }
  const one = async (item, more) => (await read({ video: [[{ start: 0, frames: 100, media: 'film', ...item }]] }, more)).line.pieces[0]

  // The first frame of the timeline has the number of one hour.
  const plain = await one({ start: 10, in: 50, map: [10] })
  assert.deepEqual([plain.start, plain.end, plain.from, plain.speed, plain.fit], [400, 4400, 2000, 1, 'contain'])
  const half = await one({ in: 25, map: [[0, 0], [20, 10]] })
  near(half.speed, 0.5, 'half as fast', 1e-6), near(half.from, 500, 'from the first second of the map')
  const back = await one({ map: [[0, 9], [9, 0]] })
  assert.equal(back.back, true), near(back.speed, 1, 'backwards', 1e-6), near(back.from, 5000, 'and as low as it gets')
  assert.equal((await one({ map: [[0, 3], [9, 3]] })).speed, 0)
  // A ramp with a rounded corner: straight away from it, and inside of it beside the corner.
  const ramp = await one({ map: [[0, 0], [2, 1, -0.5, -0.25, 0.5, 1], [4, 5]] })
  for (const [t, s] of [[1000, 500], [2000, 1000 + (-250 + 1000) / 8], [3000, 3000], [4000, 5000]]) near(ramp.remap.at(t), s, 'the ramp at ' + t, 2)

  // A high picture is fitted into the frame, and steps count in shares of what is seen of it.
  const put = await one({ media: 'high', set: { 4: { 40: 0.5, 41: 0.1, 42: 2, 47: 30, 48: { pair: [0.5, 0] }, 50: { on: true } }, 2: { 0: { choice: 5 }, 1: 40 }, 72: { 137: 25 }, 6: { 54: 0.1 } } })
  assert.equal(put.blend, 'screen')
  near(at(put.place.x, 0), 500 + 250 * 1, 'across'), near(at(put.place.y, 0), 250 - 50, 'up'), near(at(put.place.ax, 0), 0, 'the anchor of a mirrored picture'), near(at(put.place.sx, 0), -200, 'mirrored'), near(at(put.place.sy, 0), 200, 'as high as wide'), near(at(put.place.turn, 0), -30, 'turned')
  near(at(put.place.alpha, 500), 20, 'half of the way in'), near(at(put.place.alpha, 2000), 40, 'its strength'), near(at(put.place.crop.l, 0), 10, 'crop')
  // Keys count like the source does, so an item that begins later in it has them earlier.
  const moving = await one({ in: 25, map: [10], set: { 4: { 47: { keys: [[25, 0], [75, 90]] } } } })
  near(at(moving.place.turn, 0), 0, 'the first key'), near(at(moving.place.turn, 1000), -45, 'between'), near(at(moving.place.turn, 2000), -90, 'the last key')

  // Levels of the mixer, and sound that is switched off there.
  const heard = (await read({ levels: [-20, null, 0], audio: [1, 2, 3].map(() => [{ start: 0, frames: 100, media: 'film', set: { 124: { 95: 6.0206 } } }]) })).line.sounds
  near(at(heard[0].gain, 0), 0.2, 'level', 1e-3), near(at(heard[2].gain, 0), 2, 'level', 1e-3)
  assert.deepEqual(heard.map((s) => s.hidden), [false, true, false])

  // One of two cameras, captions, markers and a grade over everything.
  const cameras = { id: 'cams', name: 'Cameras', w: 1000, h: 500, fps: 25, compound: 'cameras', video: [{ angle: 'one', items: [{ start: 0, frames: 200, media: 'film' }] }, { angle: 'two', items: [{ start: 0, frames: 200, media: 'high' }] }] }
  const show = await read({ marks: [[50, 'Here']], words: [{ start: 25, frames: 25, text: 'A <i>word</i>' }], grade: { '6000005': 0 }, video: [[{ start: 0, frames: 100, line: 'cams', angle: 'two', map: [8] }]] }, [cameras])
  assert.deepEqual(show.f.lines.get(show.line.pieces[0].what.id).pieces.map((p) => p.what.id), ['high'])
  assert.deepEqual(show.line.marks, [{ at: 2000, label: 'Here' }])
  assert.deepEqual(show.line.captions.map((c) => [c.from, c.to, c.words.text]), [[1000, 2000, 'A word']])
  assert.deepEqual([show.line.pieces[1].what.kind, show.line.pieces[1].effects.map((e) => e.match)], ['adjust', ['Resolve node']])
  assert.deepEqual(show.f.order, ['seq-main', 'seq-cams'])

  // Tables in compositions are only read. What looks like a program is a value or a reason to stop, never run.
  const { readTables } = await load('./web/nle/fusion.ts')
  assert.equal(readTables('{ A = 1, ["b c"] = "x\\n", D = { 1, 2; -3.5e1 } }').get('b c'), 'x\n')
  assert.throws(() => readTables('{ '.repeat(100000)), (e) => !/call stack/.test(e.message))

  const good = resolve({ name: 'X', media: [film], lines: [{ ...base, levels: [0], marks: [[1, 'a']], grade: { '6000005': 0.5 }, video: [[{ start: 0, frames: 100, media: 'film', map: [[0, 0], [2, 1, -0.5, -0.25, 0.5, 1], [4, 5]], comp: '{ T = TextPlus { Inputs = { StyledText = Input { Value = "A" } } } }', set: { 4: { 40: { keys: [[0, 1], [9, 2]] } } } }]], audio: [[{ start: 0, frames: 100, media: 'film' }]] }] })
  let seed = 11, fine = 0
  const some = (n) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff), (seed >> 8) % n)
  for (let i = 0; i < 300; i++) {
    const files = new Map([...good].map(([path, text]) => [path, text.replace(/>([0-9a-f]{16,})</g, (all, h) => {
      if (some(3)) return all
      const c = [...h]
      for (let k = 0; k <= i % 5; k++) c[some(c.length)] = some(16).toString(16)
      return `>${(i % 7 ? c : c.slice(0, some(c.length))).join('')}<`
    })]))
    try {
      await D.resolveProject(files, 'x.drp')
      fine++
    } catch (e) {
      assert.ok(e instanceof Error && !/call stack/.test(e.message), String(e))
    }
  }
  assert.ok(fine > 250, fine + ' of 300 damaged projects can still be read')
  await assert.rejects(D.readResolve(new Blob(['nothing']), 'x.drp'), /not a project of DaVinci Resolve/)
}
console.log('Lyric clean-up, timing files and alignment')

// Several encoders share a long export, but only where the processor and the memory allow it.
assert.deepEqual(shares(12, 8, 1920, 1080), { count: 4, length: 26 })
assert.equal(shares(4, 8, 1920, 1080), undefined, 'a small processor keeps one')
assert.equal(shares(12, 4, 1920, 1080), undefined, 'little memory keeps one')
assert.equal(shares(16, 8, 3840, 2160), undefined, '4K pictures are too large to wait in memory')
assert.equal(avc(1920, 1080, 30, 6e6), 'avc1.640028')
assert.equal(avc(1920, 1080, 60, 12e6), 'avc1.64002a')
assert.equal(avc(3840, 2160, 60, 50e6), 'avc1.640034')
{
  // Layers put into a nest and taken out again are the same layers at the same place.
  const { gather, apart, linked } = await load('./web/nest.ts')
  const layer = (id, lane, start, to, look) => ({ id, name: id, assetId: '', gen: 'rect', start, from: 0, to, gain: 0, panel: '', locked: false, lane, x: 50, y: 50, width: 20, opacity: 1, fade: 0, ...(look && { look }) })
  const fresh = () => ({ tracks: [layer('a', 0, 1000, 2000, { s: { parent: 'c' } }), layer('b', 1, 0, 9000), layer('c', 2, 1500, 3000), layer('d', 3, 0, 9000), layer('e', 5, 4000, 1000)], trackFlags: { V5: { hidden: true }, A3: { muted: true } }, mixer: { V5: { name: 'four' } } })
  assert.deepEqual([...linked(fresh().tracks, ['a'])].sort(), ['a', 'c'])
  const size = { width: 1920, height: 1080 }, all = () => true, lanes = (d) => Object.fromEntries(d.tracks.map((t) => [t.name, t.lane]))
  let d = fresh(), made = gather(d, new Set(['a', 'c']), size, 'two', all)
  assert.deepEqual([made.start, made.to, made.lane], [1000, 3500, 2], 'above b, which lies between')
  const inside = d.nests[made.look.s.nest]
  assert.deepEqual(inside.tracks.map((t) => [t.id, t.start, t.lane]), [['a', 0, 0], ['c', 500, 1]])
  assert.deepEqual(apart(d, made).map((t) => [t.name, t.start, t.from, t.to]), [['a', 1000, 0, 2000], ['c', 1500, 0, 3000]])
  const [one, two] = apart(d, made)
  assert.equal(one.look.s.parent, two.id)
  // Nothing in between: it lies at the bottom.
  d = fresh()
  d.tracks.splice(1, 1)
  assert.equal(gather(d, new Set(['a', 'c']), size, 'two', all).lane, 0)
  // Its own track is taken for a part of the time and so is the next one: those above move up with their settings.
  d = fresh()
  d.tracks.push(layer('f', 2, 0, 1200))
  made = gather(d, new Set(['a', 'c']), size, 'two', all)
  assert.deepEqual(lanes(d), { two: 3, b: 1, d: 4, e: 6, f: 2 })
  assert.deepEqual([d.trackFlags, d.mixer], [{ V6: { hidden: true }, A3: { muted: true } }, { V6: { name: 'four' } }])
  // What was hidden with its track stays hidden.
  d = fresh()
  made = gather(d, new Set(['d']), size, 'one', all)
  assert.equal(d.nests[made.look.s.nest].tracks[0].hidden, true)
  assert.equal(gather(d, new Set(['none']), size, 'none', all), undefined)
}
{
  // Drawing by hand: packed points, the picture at a time, and the paint bucket.
  const { pack, unpack, celAt, startOf, lengthOf, goodFilm, flood, calm } = await load('./web/sketch.ts')
  const dots = [[0, 0, 1], [10.25, -7.5, 0.5], [1900, 1080, 0], [-300.75, 2.25, 1]], back = unpack(pack(dots))
  back.forEach((d, i) => d.forEach((v, n) => assert.ok(Math.abs(v - dots[i][n]) < 0.01, `${v} for ${dots[i][n]}`)))
  const cel = (n) => ({ n, s: [] }), film = { w: 100, h: 50, fps: 12, cels: [cel(1), cel(3), cel(2)] }
  assert.deepEqual([0, 83, 84, 333, 334, 499, 500, 9000].map((t) => celAt(film, t)), [0, 0, 1, 1, 2, 2, 2, 2])
  assert.deepEqual([500, 584].map((t) => celAt({ ...film, end: 'loop' }, t)), [0, 1])
  assert.equal(celAt({ ...film, end: 'gone' }, 500), -1)
  for (const fps of [1, 7, 12, 24, 30, 60]) for (let i = 0; i < 3; i++) assert.equal(celAt({ ...film, fps }, startOf({ ...film, fps }, i)), i, `${fps} a second, picture ${i}`)
  assert.equal(lengthOf(film), 500)
  assert.ok(goodFilm({ ...film, cels: [{ n: 1, s: [{ c: '#ff0000', w: 3, p: pack(dots) }] }] }))
  for (const bad of [{ ...film, cels: [] }, { ...film, fps: 0 }, { ...film, end: 'x' }, { ...film, cels: [{ n: 0, s: [] }] }, { ...film, cels: [{ n: 1, s: [{ c: 'red', w: 3, p: 'AAA' }] }] }, { ...film, cels: [{ n: 1, s: [{ c: '#ff0000', w: 3, p: '<' }] }] }]) assert.ok(!goodFilm(bad), JSON.stringify(bad))
  // A frame of lines from 10 to 50 with a hole of 4 points in it.
  const W = 64, H = 60, px = new Uint8ClampedArray(W * H * 4), ink = (x, y) => (px[(y * W + x) * 4 + 3] = 255)
  for (let i = 10; i <= 50; i++) for (const k of [0, 1]) ink(i, 10 + k), ink(i, 49 + k), ink(10 + k, i), (i < 28 || i > 31) && ink(49 + k, i)
  const count = (a) => a.reduce((n, v) => n + (v > 127 ? 1 : 0), 0), shut = flood(px, W, H, 30, 30, 4)
  assert.ok(count(shut) > 37 * 37 && count(shut) < 46 * 46, 'stays inside: ' + count(shut))
  assert.ok(count(flood(px, W, H, 30, 30, 0)) > W * H * 0.8, 'without closing the hole it runs out')
  assert.equal(flood(px, W, H, 80, 30, 4), undefined)
  // A corner stays one however many points there are.
  const way = (step) => [...Array.from({ length: 200 / step + 1 }, (_, i) => [i * step, 0, 1]), ...Array.from({ length: 200 / step }, (_, i) => [200, (i + 1) * step, 1])]
  for (const step of [1, 5, 20]) assert.ok(Math.min(...calm(way(step), 4).map(([x, y]) => Math.hypot(200 - x, y))) < 6, 'corner with steps of ' + step)
}
console.log('Shared encoders')
{
  // The limiter hears a peak before it comes: nothing gets over the limit, and the gain never jumps.
  const { Limiter } = await load('./web/audio.ts'), limiter = new Limiter(rate), n = rate, L = new Float32Array(n), R = new Float32Array(n)
  for (let i = 0; i < n; i++) L[i] = (i % 12000 > 6000 ? 1.8 : 0.5) * Math.sin((i * 2 * Math.PI * 220) / rate), (R[i] = 0.4)
  for (let i = 0; i < n; i += 480) limiter.process(L.subarray(i, i + 480), R.subarray(i, i + 480))
  let top = 0, jump = 0
  for (let i = 200; i < n; i++) (top = Math.max(top, Math.abs(L[i]))), (jump = Math.max(jump, Math.abs(R[i] - R[i - 1])))
  assert.ok(top <= 0.8605 && top > 0.8, 'limit: ' + top)
  assert.ok(jump < 0.004, 'step in level: ' + jump)
  const calm = new Limiter(rate), a = Float32Array.from({ length: 4800 }, (_, i) => Math.sin(i / 9) * 0.7), b = a.slice()
  calm.process(a, a.slice())
  for (let i = 96; i < a.length; i++) assert.ok(Math.abs(a[i] - b[i - 96]) < 1e-6, 'quiet sound passes unchanged')
}
{
  // The cleaner: exact when nothing is asked of it, and always equally late.
  const { Cleaner, LATE, noiseOf, humOf } = await load('./web/clean.ts'), n = rate * 3, off = { noise: 0, room: 0, clicks: 0, print: '' }
  let seed = 9
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) | 0) / 2147483648
  const run = (x, s, c = new Cleaner(rate)) => {
    const L = new Float32Array(n + LATE), R = new Float32Array(n + LATE)
    L.set(x), R.set(x.map((v) => -v / 2))
    for (let i = 0; i < L.length; i += 128) c.process(L, R, i, Math.min(L.length, i + 128), s)
    for (let i = 0; i < 2000; i++) assert.ok(Math.abs(R[LATE + i] + L[LATE + i] / 2) < 1e-4, 'both sides stay apart')
    return L.slice(LATE)
  }
  const power = (x, a, b) => 10 * Math.log10(x.subarray(a, b).reduce((s, v) => s + v * v, 0) / (b - a) + 1e-12)
  const tone = Float32Array.from({ length: n }, (_, i) => (i > rate ? 0.2 * Math.sin((i * 2 * Math.PI * 440) / rate) : 0)), noisy = tone.map((v) => v + rnd() * 0.02), same = run(noisy, off)
  for (let i = 0; i < n; i++) assert.ok(Math.abs(same[i] - noisy[i]) < 1e-5, 'untouched')
  const c = new Cleaner(rate)
  c.notes = []
  run(noisy, off, c)
  const print = noiseOf(c.notes), clean = run(noisy, { ...off, noise: 0.8, print })
  assert.match(print, /^[\w-]{96}$/)
  assert.ok(power(clean, 9600, 38400) < power(noisy, 9600, 38400) - 18, 'noise goes: ' + power(clean, 9600, 38400))
  assert.ok(Math.abs(power(clean, 72000, 140000) - power(tone, 72000, 140000)) < 0.4, 'the tone stays')
  assert.equal(noiseOf(c.notes.slice(120)), undefined, 'nothing quiet, nothing learned')
  const hit = tone.slice()
  for (let i = 60000; i < n - 5000; i += 9001) for (let k = 0; k < 10; k++) hit[i + k] += 0.4 * Math.exp(-k / 3)
  const mended = run(hit, { ...off, clicks: 0.5 })
  for (let i = 60000; i < n - 5000; i++) assert.ok(Math.abs(mended[i] - tone[i]) < 0.05, 'click at ' + i)
  const hum = (hz) => humOf(Float32Array.from({ length: 14400 }, (_, i) => rnd() * 0.01 + 0.02 * Math.sin((i * 2 * Math.PI * hz) / rate) + 0.01 * Math.sin((i * 6 * Math.PI * hz) / rate)))
  assert.deepEqual([hum(50), hum(60), hum(437)], [50, 60, 0])
  console.log('Noise, clicks and hum')
}
{
  // Scene music: where scenes start, what they feel like, and how the pieces lie under a voice.
  const { arrange, findScenes, lengths, moodOf, readScenes } = await load('./web/moods.ts')
  assert.deepEqual([moodOf('He swings his sword and the dragon strikes back'), moodOf('She cries, all alone, her tears fall'), moodOf('Um.', 'love')], ['battle', 'sad', 'love'])
  const said = Array.from({ length: 30 }, (_, i) => ({ start: i * 4000, end: i * 4000 + 3600, text: i % 2 ? 'and then he fights.' : 'He looks around' }))
  const found = findScenes(said, [], 120000)
  assert.ok(found.length >= 2 && found.length <= 4 && found[0].at === 0 && found.every((s) => s.at % 8000 === 0), 'whole sentences: ' + found.map((s) => s.at))
  assert.deepEqual(findScenes(said, [30000, 60000], 120000).map((s) => s.at), [0, 30000, 60000])
  assert.deepEqual(readScenes('x {"scenes":[{"at":41,"mood":"sad","join":"cut"},{"at":0,"mood":"nonsense","level":99}]} y', said, 120000).map((s) => [s.at, s.mood, s.join, s.level]), [[0, 'calm', 'blend', 6], [40000, 'sad', 'cut', 0]])
  assert.throws(() => readScenes('no idea', said, 120000), /No scenes/)
  const scenes = [0, 30000, 60000].map((at, i) => ({ at, name: '', mood: 'calm', style: '', tempo: 90, join: ['soft', 'cut', 'blend'][i], level: 0 })), talk = [[500, 28000], [30000, 58000], [60000, 88000]]
  const [a, b, c] = arrange(scenes, talk, 90000, scenes.map((_, i) => ({ duration: 60000, loud: -15, lead: i === 1 ? 2000 : 0 })), -30, 5), end = (p) => p.start + p.to - p.from
  assert.ok(end(a) <= 29200 && b.start === 30000 && b.from === 2000, 'silence before the cut, and no silence at its start')
  assert.ok(c.start < 58000 && end(b) > 60000, 'the last two overlap')
  assert.equal(end(c), 90000)
  const loud = (p, ms) => { const k = p.look.k.volume, t = ms - p.start + p.from, n = k.findIndex((x) => x.t >= t); return n < 0 ? k.at(-1).v : k[n].v }
  assert.ok(Math.abs(loud(b, 45000) - 17.78) < 0.1 && loud(b, 59000) > 30, 'comes up when nobody speaks')
  for (const p of [a, b, c]) assert.ok(p.look.k.volume.every((k, i, l) => !i || k.t > l[i - 1].t), 'keys in order')
  assert.deepEqual(lengths(scenes, 90000), [34, 34, 34])
  console.log('Music for every scene')
}
{
  // One cut, passed on in four ways.
  const T = await import('./swap.mjs'), { readExchange } = await load('./web/nle/exchanged.ts'), near = (a, b, what, by = 0.5) => assert.ok(Math.abs(a - b) < by, `${what}: ${a} instead of ${b}`)
  const read = (kind, code = 3600) => {
    const f = readExchange(T[kind], 'swap.' + (kind === 'xmeml' ? 'xml' : kind)), g = f.again(new Map([...f.media.keys()].map((id) => [id, { width: 640, height: 360, length: 6000, code }])))
    assert.equal(f.order.length, 1), assert.deepEqual([...f.media.values()].map((m) => m.name), ['film.mov'])
    return { f: g, line: g.lines.get(g.order[0]), first: f.lines.get(f.order[0]) }
  }
  for (const kind of ['fcpxml', 'xmeml', 'otio', 'edl']) {
    const { line } = read(kind, kind === 'edl' ? 36000 : 3600), [a, b] = line.pieces.filter((p) => p.what.kind === 'media')
    assert.deepEqual([a.start, a.end, a.from, a.speed], [0, 2000, 1000, 1], kind)
    if (kind !== 'edl') assert.deepEqual([b.start, b.end, b.from, b.speed], kind === 'otio' ? [3000, 4000, 2000, 2] : [2000, 3000, 2000, 2], kind)
    if (kind !== 'edl') assert.deepEqual(line.marks, [{ at: 1000, label: 'look' }], kind)
    if (kind === 'fcpxml' || kind === 'xmeml') {
      const { x, y, sx, turn, alpha } = a.place
      for (const [is, want, what] of [[x, 1500, 'x'], [y, 270, 'y'], [sx, 50, 'size'], [turn, -10, 'turn'], [alpha, 50, 'opacity']]) near(is, want, `${kind} ${what}`)
      assert.equal(a.blend, 'screen')
      assert.equal(line.width, 1920)
    } else assert.equal(line.width, 640, 'the frame is taken from the film')
  }
  const cut = read('fcpxml').line, title = cut.pieces.find((p) => p.what.kind === 'text')
  assert.deepEqual([title.start, title.end, title.track, title.what.words.text, title.what.words.color], [1000, 2000, 1, 'Hello', '#ff0000'])
  near(cut.sounds[0].gain, 0.501, '-6 dB', 0.001)
  assert.equal(read('xmeml').line.sounds.length, 1, 'both sides of a stereo sound are one')
  const list = read('edl', 36000).line
  assert.equal(list.pieces[1].head.name, 'Cross Dissolve')
  assert.deepEqual([list.pieces[0].effects[0].match, list.pieces[0].effects[0].p.sr], ['ASC CDL', 1.2])
  near(list.pieces[1].from, 4000, 'the edit list counts from the timecode of the film')
  // Damaged files end with a sentence, not with a crash.
  let seed = 11, fine = 0
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let n = 0; n < 400; n++) {
    const kind = ['fcpxml', 'xmeml', 'otio', 'edl'][n % 4], c = [...T[kind]]
    for (let k = 0; k < 4; k++) c.splice(Math.floor(random() * c.length), Math.floor(random() * 12), ...(random() < 0.5 ? ['9'] : []))
    try {
      const f = readExchange(c.join(''), 'x.' + (kind === 'xmeml' ? 'xml' : kind))
      f.again(new Map())
      for (const l of f.lines.values()) for (const p of [...l.pieces, ...l.sounds]) assert.ok(Number.isFinite(p.start) && p.end > p.start && Number.isFinite(p.from), kind + ' has a broken item')
      fine++
    } catch (e) {
      assert.ok(e instanceof Error && !(e instanceof TypeError) && !(e instanceof RangeError) && e.code !== 'ERR_ASSERTION', `${kind}: ${e.stack}`)
    }
  }
  assert.ok(fine > 80, fine + ' of 400 damaged timelines can still be read')
  console.log('Timelines in four exchange formats')
}
{
  // Letter animators: how much of a change every letter gets.
  const { inside, told, animate, goodAnimators, tinted, stepped, reach, turnOf } = await load('./web/animator.ts'), near = (a, b, what, by = 0.001) => assert.ok(Math.abs(a - b) < by, `${what}: ${a} instead of ${b}`)
  const row = (n) => [Array.from({ length: n }, (_, i) => ({ sign: i, mark: i, word: i >> 2, line: 0 })), { sign: n, mark: n, word: Math.ceil(n / 4), line: 1 }]
  assert.deepEqual([0, 1, 2, 3].map((i) => inside('square', i, 1, 2.5)), [0, 1, 0.5, 0])
  assert.deepEqual([0, 1, 2, 3].map((i) => inside('square', i, 1, 2.5, 0)), [0, 1, 1, 0], 'a hard edge')
  assert.deepEqual([0, 1, 2, 3].map((i) => inside('up', i, 0, 4)), [0.125, 0.375, 0.625, 0.875])
  for (const shape of ['triangle', 'round', 'smooth']) near(inside(shape, 0, 0, 4), inside(shape, 3, 0, 4), shape + ' is the same on both sides')
  // Eight letters appear one after another.
  const [spots, count] = row(8), typed = [{ pick: [{ is: 'range', from: [{ t: 0, v: 0 }, { t: 800, v: 100 }] }], alpha: 0 }]
  assert.deepEqual(animate(typed, spots, count, 400, 2000).map((b) => b.alpha), [1, 1, 1, 1, 0, 0, 0, 0])
  assert.deepEqual(animate([{ pick: [{ is: 'range', by: 'word', to: 50 }], y: 200 }], spots, count, 0, 2000).map((b) => b.y), [2, 2, 2, 2, 0, 0, 0, 0], 'by words')
  const odd = animate([{ pick: [{ is: 'chance', seed: 3 }], x: 100 }], spots, count, 700, 2000).map((b) => b.x)
  assert.ok(new Set(odd).size === 8 && odd.every((v) => Math.abs(v) <= 1), 'every letter its own way')
  assert.deepEqual(odd, animate([{ pick: [{ is: 'chance', seed: 3 }], x: 100 }], spots, count, 700, 2000).map((b) => b.x), 'and the same again')
  // The same keys for every letter, 100 ms after the one before it.
  const later = (order) => animate([{ pick: [], late: 100, order, x: [{ t: 0, v: 0, e: 'hold' }, { t: 100, v: 100 }] }], spots, count, 350, 2000).map((b) => b.x)
  assert.deepEqual([later(), later('back')], [[1, 1, 1, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 1, 1, 1]])
  assert.deepEqual([[0, 1, 2, 3, 4].map((i) => turnOf(i, 5, 'middle')), [0, 1, 2, 3].map((i) => turnOf(i, 4, 'edges')), [0, 1, 2, 3].map((i) => turnOf(i, 4, 'mixed')).sort()], [[2, 1, 0, 1, 2], [0, 1, 1, 0], [0, 1, 2, 3]])
  assert.deepEqual(told('textIndex / textTotal * 100', 0, 1, 4, 0, 1000), [50])
  assert.equal(told('fetch("x")', 0, 0, 4, 0, 1000), undefined, 'a formula knows only its own words')
  assert.equal(told('while(true){}', 0, 0, 4, 0, 1000), undefined, 'a formula that never ends is stopped')
  assert.deepEqual([stepped('z', 1), stepped('A', -1), stepped('9', 2), stepped('!', 5)], ['a', 'Z', '1', '!'])
  assert.equal(tinted('#000000', [['#ffffff', 0.5]]), '#808080')
  assert.ok(reach([{ pick: [], x: 300 }]) >= 3)
  assert.ok(goodAnimators(typed) && goodAnimators([]) && goodAnimators([{ pick: [], late: 60, order: 'middle', lateBy: 'word' }]))
  for (const bad of [{}, [null], [{ pick: [{ is: 'toString' }] }], [{ pick: [{ is: 'formula' }] }], [{ pick: [], x: NaN }], [{ pick: [], late: [] }], [{ pick: [], order: 'first' }], [{ pick: [], color: 'url(x)' }], [{ pick: [], x: [{ t: 5, v: 1 }, { t: 5, v: 2 }] }]]) assert.ok(!goodAnimators(bad), JSON.stringify(bad))
  console.log('Letter animators')

  // Presets of other editors, whole and damaged.
  const { animationPreset, premierePresets } = await import('./made.mjs'), { readRecipes } = await load('./web/nle/recipes.ts')
  const files = {
    'a.prfpset': Buffer.from(premierePresets([{ name: 'In', type: 2, seconds: 1, parts: [{ match: 'AE.ADBE Opacity', p: { 1: [[0, 0], [1, 100]] } }] }, { name: 'Other', parts: [{ match: 'AE.ADBE Invert', p: {} }] }])),
    'a.ffx': animationPreset([[['ADBE Text Properties', 'ADBE Text Animators', 'ADBE Text Animator'], [
      ['ADBE Text Selectors', [['ADBE Text Selector', [['ADBE Text Percent Start', { keys: [[1, 0], [2, 100]] }]]]]],
      ['ADBE Text Animator Properties', [['ADBE Text Opacity', 0]]],
    ]]]),
  }
  const both = readRecipes(files['a.prfpset'], 'a.prfpset')
  assert.deepEqual(both.order.map((id) => both.lines.get(id).name), ['In', 'Other'])
  assert.equal(both.lines.get(both.order[0]).fit, 'end')
  const moved = readRecipes(files['a.ffx'], 'a.ffx'), letters = moved.lines.get(moved.order[0]).pieces[0].letters
  assert.equal(letters.length, 1)
  let seed = 5, fine = 0
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let n = 0; n < 300; n++) {
    const name = Object.keys(files)[n % 2], c = Buffer.from(files[name])
    for (let k = 0; k < 3; k++) c[Math.floor(random() * c.length)] = Math.floor(random() * 256)
    try {
      const f = readRecipes(random() < 0.2 ? c.subarray(0, Math.floor(random() * c.length)) : c, name)
      for (const l of f.lines.values()) for (const p of l.pieces) assert.ok(Number.isFinite(p.start) && Number.isFinite(p.end), name + ' has a broken item')
      fine++
    } catch (e) {
      assert.ok(e instanceof Error && !(e instanceof TypeError) && !(e instanceof RangeError) && e.code !== 'ERR_ASSERTION', `${name}: ${e.stack}`)
    }
  }
  assert.ok(fine > 60, fine + ' of 300 damaged presets can still be read')
  console.log('Presets of other editors')
}
{
  // Templates: what a macro of Fusion does to a clip, and what it draws itself.
  const { TITLE, EFFECT, JOINS, gradeStill } = await import('./made.mjs'), { readSetting, readTemplates } = await load('./web/nle/templates.ts')
  const [title, ...more] = readSetting(TITLE, 'Bar'), [bar, words] = title.f.lines.get('own').pieces
  assert.deepEqual([title.as, more.length, bar.what.kind, bar.what.color, bar.masks.length, words.what.words.text, words.what.words.color], ['scene', 0, 'solid', '#2040bf', 1, 'HHHHHHHH', '#00ff00'])
  assert.equal(words.letters[0].late, 200)
  const [small] = readSetting(EFFECT, 'Half')
  assert.deepEqual([small.as, small.f.lines.get('own').pieces[0].place.sx], ['preset', 50])
  const [joins] = readSetting(JOINS, 'Mix')
  assert.ok(!joins.f.order.length && /two clips/.test(joins.f.notes[0]))
  const [still] = await readTemplates(new File([gradeStill('1.4', { '860000a7': 0.5 })], 'Warm.drx'))
  assert.deepEqual([still.name, still.as, still.f.lines.get('own').pieces[0].effects.length > 0], ['Warm', 'preset', true])
  await assert.rejects(readTemplates(new File(['nothing'], 'x.drfx')), /not a pack/)
  await assert.rejects(readTemplates(new File(['nothing'], 'x.mogrt')))
  let seed = 3, fine = 0
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let n = 0; n < 300; n++) {
    const c = [...[TITLE, EFFECT, JOINS][n % 3]]
    for (let k = 0; k < 3; k++) c.splice(Math.floor(random() * c.length), Math.floor(random() * 14), ...(random() < 0.5 ? ['9'] : []))
    try {
      for (const x of readSetting(c.join(''), 'x')) for (const l of x.f.lines.values()) for (const p of l.pieces) assert.ok(Number.isFinite(p.start) && p.end > p.start)
      fine++
    } catch (e) {
      assert.ok(e instanceof Error && !(e instanceof TypeError) && !(e instanceof RangeError) && e.code !== 'ERR_ASSERTION', e.stack)
    }
  }
  assert.ok(fine > 60, fine + ' of 300 damaged templates can still be read')
  // What gives another layer its shape goes where its own parent goes.
  const { afterEffects } = await import('./made.mjs'), { readAfterEffects } = await load('./web/nle/aep.ts'), { sceneOf } = await load('./web/nle/build.ts')
  const f = readAfterEffects(afterEffects([
    { id: 1, solid: 'White', color: '#ffffff', w: 100, h: 100 },
    { id: 9, comp: 'Part', w: 640, h: 360, fps: 25, seconds: 3, layers: [
      { id: 1, name: 'Window', source: 1, out: 3, parent: 3, props: [] },
      { id: 2, name: 'Seen', source: 1, out: 3, matte: 1, by: 1, props: [] },
      { id: 3, name: 'Holder', source: 1, out: 3, props: [] },
    ] },
  ]), 'a.aep')
  const kit = { found: () => undefined, card: async (n) => new File(['c'], n), letters: () => ({ w: 1, h: 1, size: 1, advance: 1, base: 1 }), face: async () => false }
  const made = await sceneOf(f, f.order[0], kit, 1920, 1080), [nest] = Object.values(made.nests), one = (n) => nest.tracks.find((x) => x.name === n)
  assert.equal(made.layers.length, 1)
  assert.equal(one('Seen').look.s.matte, 'alpha')
  assert.equal(one('Window').look.s.parent, one('Holder').id)
  console.log('Templates of other editors')
}
{
  // Plug-ins that are shaders: only what is used gets written, whole numbers become fractions, and the rest is refused in words.
  const P = await load('./web/plug.ts'), C = await load('./web/clike.ts'), R = await load('./web/recipe.ts')
  const isf = (inputs, body, more = {}) => ({ from: 'isf', code: `/*{ "INPUTS": ${JSON.stringify(inputs)}, ${Object.entries(more).map(([k, v]) => `"${k}": ${JSON.stringify(v)},`).join(' ')} }*/\n${body}` })
  const image = { NAME: 'inputImage', TYPE: 'image' }
  const got = P.plugged(isf([image, { NAME: 'much', TYPE: 'float', DEFAULT: 0.5, MIN: 0, MAX: 2 }, { NAME: 'spot', TYPE: 'point2D', DEFAULT: [0.25, 0.25] }, { NAME: 'kind', TYPE: 'long', VALUES: [3, 7], LABELS: ['Three', 'Seven'], DEFAULT: 7 }, { NAME: 'ink', TYPE: 'color', DEFAULT: [1, 0, 0, 1] }],
    '#define TWICE(x) ((x)*2)\nfloat unused(float a) { return nothing; }\nvoid main() { float size = TWICE(1); gl_FragColor = IMG_THIS_PIXEL(inputImage) * much * size + float(kind); }'))
  assert.deepEqual(got.set.n0, ['Much', 0.5, 0, 2, 0.01])
  assert.deepEqual([got.set.x[1], got.set.y[1]], [25, 75], 'points count from the top')
  assert.deepEqual([got.pick.n1, got.set.n1[1], got.colors.c2[1]], [['Three', 'Seven'], 1, '#ff0000'])
  assert.ok(!/unused|nothing/.test(got.runs[0].frag) && /n_size = float\(\(1 \* 2\)\)/.test(got.runs[0].frag), got.runs[0].frag)
  for (const [bad, why] of [[isf([image], '', { PASSES: [{ TARGET: 'a', PERSISTENT: true }] }), /earlier pictures/], [isf([image, { NAME: 'other', TYPE: 'image' }], ''), /second picture/], [isf([{ NAME: 'a', TYPE: 'audio' }], ''), /sound/], [isf([{ NAME: 'a b', TYPE: 'float' }], ''), /name/], [{ from: 'isf', code: 'void main(){}' }, /description/], [{ from: 'glt', code: 'uniform sampler2D map; vec4 transition(vec2 p){ return vec4(1.); }' }, /another picture/],
    [{ from: 'dctl', code: '#include "Help.h"\nfloat3 transform(int a,int b,int c,int d,float r,float g,float b2){ return make_float3(r,g,b2); }' }, /Help\.h/], [{ from: 'dctl', code: 'float f(float x){ return f(x); } float3 transform(int a,int b,int c,int d,float r,float g,float e){ return make_float3(f(r),g,e); }' }, /calls itself/], [{ from: 'dctl', code: 'float3 transform(int a,' }, /ends too early|missing/]])
    assert.throws(() => P.plugged(bad), why)
  const dctl = P.plugged({ from: 'dctl', more: { 'Help.h': 'typedef struct { float a, b[2]; } Two;\n__DEVICE__ float half_(float x) { return x / 2; }' }, code: `#include "Help.h"
DEFINE_UI_PARAMS(gain, Gain (all), DCTLUI_SLIDER_FLOAT, 1.5, 0.0, 4.0, 0.1)
DEFINE_UI_PARAMS(mode, Mode, DCTLUI_COMBO_BOX, 1, {PLAIN, SWAP}, {Plain, Swap it})
__CONSTANT__ float M[2][2] = {{1, 2}, {3, 4}};
__DEVICE__ void add(__PRIVATE__ float* v, int n) { *v += n; }
__DEVICE__ float3 transform(int p_Width, int p_Height, int p_X, int p_Y, float p_R, float p_G, float p_B) {
  Two t = {1, {2, 3}}; __PRIVATE__ float* q = &t.a; add(q, 1); gain *= 1;
  float r = mode == SWAP ? p_B : p_R; if (p_X & 1) r = half_(r * gain) * M[1][0] + t.b[1] * 0;
  return make_float3(r, _powf(p_G, 2), 1 / 2); }` })
  assert.deepEqual([dctl.set.n0.slice(0, 4), dctl.pick.n1, dctl.needs], [['Gain (all)', 1.5, 0, 4], ['Plain', 'Swap it'], ['help.h']])
  const text = dctl.runs[0].frag
  for (const part of ['inout float n_v', 'n_M[1*2+0]', 'n_gain = mc_n0;', '(1 / 2)', 'if (bool((n_p_X & 1)))']) assert.ok(text.includes(part), part + ' in ' + text)
  // #if, #elif and macros that name other macros.
  const words = new C.Reader(new Map(), { A: '1' }).read('#if defined(B) && 1\nx\n#elif A == 1\n#define F(a,b) a##b + G\n#define G 3\nF(q, r)\n#else\ny\n#endif').map((t) => t.t).join(' ')
  assert.equal(words, 'qr + 3')
  // A transition travels with the project and is known again.
  const trans = { id: 'myplugin01', name: 'Slide test', about: '', parts: [], plug: { from: 'glt', code: 'uniform float push; // = 0.3\nvec4 transition(vec2 uv) { return uv.x < progress + push * 0 ? getToColor(uv) : getFromColor(uv); }' } }
  R.addRecipe(trans)
  assert.equal(R.brew(trans).two, true)
  assert.deepEqual(R.usedRecipes([{ s: { trans: 'myplugin01' } }]).map((r) => r.id), ['myplugin01'])
  for (const plug of [{ from: 'exe', code: '' }, { from: 'glt', code: 5 }, { from: 'glt', code: 'x'.repeat(500000) }, { from: 'dctl', code: '', more: { a: 1 } }]) assert.throws(() => R.checkRecipe({ ...trans, plug }))
  console.log('Plug-ins that are shaders')
}
{
  const M = await load('./web/rec/model.ts'), near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-6, `${what}: ${a} instead of ${b}`)
  // Levels are high enough for the size and speed, so no encoder refuses them.
  assert.equal(M.codecString('h264', 1920, 1080, 60, 17e6), 'avc1.64002a')
  assert.equal(M.codecString('h264', 1920, 1080, 30, 9e6), 'avc1.640028')
  assert.equal(M.codecString('h264', 3840, 2160, 60, 5e7), 'avc1.640034')
  assert.equal(M.codecString('vp9', 1280, 720, 30, 4e6), 'vp09.00.31.08')
  const full = { width: 1920, height: 1080, fps: 60, codec: 'h264', quality: 'high', mbps: 20 }
  assert.ok(M.bitrate(full) > 16e6 && M.bitrate(full) < 19e6)
  assert.ok(M.bitrate({ ...full, fps: 30 }) > M.bitrate(full) / 2, 'slow pictures get more bits each')
  assert.equal(M.bitrate({ ...full, quality: 'own' }), 20e6)
  // Where a picture lands: all of it, or a filled frame with its middle.
  const box = { x: 0, y: 0, w: 1, h: 1, crop: [0, 0, 0, 0] }, tall = { w: 1080, h: 1920 }
  const fit = M.place({ ...box, fit: 'fit' }, tall, 1920, 1080).box
  near(fit.w, 607.5, 'width'), near(fit.x, 656.25, 'left')
  const fill = M.place({ ...box, fit: 'fill' }, tall, 1920, 1080).part
  near(fill.w, 1, 'width seen'), near(fill.h, 0.31640625, 'height seen'), near(fill.y * 2 + fill.h, 1, 'the middle')
  // The zoom never shows what is beyond the edge.
  assert.deepEqual(M.view(0.99, 0.01, 2), { x: 0.5, y: 0, w: 0.5, h: 0.5 })
  assert.equal(M.snap(0.49, [0, 0.5, 1], 0.02), 0.5)
  assert.equal(M.snap(0.4, [0, 0.5, 1], 0.02), 0.4)
  // Sound history: a gap is silent, an overlap is cut, old sound goes.
  const tape = new M.Tape(1, 100)
  tape.add(10, new Float32Array(5).fill(1))
  tape.add(20, new Float32Array(5).fill(2))
  tape.add(22, new Float32Array(5).fill(3))
  assert.deepEqual([...tape.read(8, 28)], [0, 0, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 2, 2, 2, 2, 2, 3, 3, 0])
  for (let i = 0; i < 50; i++) tape.add(27 + i * 10, new Float32Array(10))
  assert.ok(tape.from > 400 && tape.to === 527)
  // Pauses are not in the file.
  const spans = new M.Spans()
  spans.open(1000), spans.close(3000), spans.open(5000)
  assert.deepEqual([spans.at(2000), spans.at(4000), spans.at(5500), spans.length(6000)], [1000, undefined, 2500, 3000])
  assert.deepEqual(spans.between(2500, 5200), [{ from: 2500, to: 3000, at: 1500 }, { from: 5000, to: 5200, at: 2000 }])
  // Words, clocks and names.
  assert.equal(M.words('{timer} {down:1:00} {x}', new Date(), 15000), '00:15 00:45 {x}')
  assert.equal(M.clock(3723000), '1:02:03')
  assert.equal(M.fileName('A/B: {date} {time}', new Date(2026, 0, 2, 3, 4, 5)), 'A-B- 2026-01-02 03.04.05')
  // A strange setup is put right, a good one stays as it is.
  const good = M.setup()
  good.sources.push({ id: 'a', kind: 'screen', name: 'Screen', opts: {} })
  good.scenes[0].items.push(M.item('a'))
  assert.deepEqual(M.readSetup(JSON.parse(JSON.stringify(good))), good)
  const odd = M.readSetup({ ...good, scene: 'nowhere', settings: { width: 1e9, height: 'x', codec: '__proto__', fps: -5 }, scenes: [{ id: 'q', color: 'url(x)', items: [{ source: 'gone' }, { source: 'a', w: NaN, x: 99 }] }] })
  assert.deepEqual([odd.settings.width, odd.settings.height, odd.settings.codec, odd.settings.fps, odd.scene, odd.scenes[0].color, odd.scenes[0].items.length, odd.scenes[0].items[0].w, odd.scenes[0].items[0].x], [7680, 1080, 'h264', 1, 'q', '#000000', 1, 1, 4])
  assert.equal(M.readSetup('nonsense').scenes.length, 1)
  console.log('Recorder')
}
{
  // The script of a documentary: what is said, what is seen, and what stays the same after a change.
  const T = await load('./web/tale.ts'), parts = (text) => T.readTale(text).items.filter(T.isPart)
  const { items, problems } = T.readTale('```\n[title: Tea | A film]\n\n# One\n[picture: a hill]\n[name: Ada | Farmer]\n**Tea** grew here [1].\nFor *years*.\n\n[quote: We were happy. | Ada]\n[check: the year]\n\n## Two\nNarrator: The end.\n[source: Book, 1900]\n---\n[mood: sad]\n```')
  assert.deepEqual(items.map((i) => (i.kind === 'card' ? [i.film, i.title, i.sub] : [i.text, i.quote])), [[true, 'Tea', 'A film'], [false, 'One', ''], ['Tea grew here. For years.', undefined], ['We were happy.', 'Ada'], [false, 'Two', ''], ['The end.', undefined]])
  assert.deepEqual([items[2].wishes, items[2].names, items[5].sources], [['a hill'], [{ name: 'Ada', role: 'Farmer' }], ['Book, 1900']])
  assert.equal(problems.length, 2), assert.match(problems[0], /Line 11: the writer was not sure\. the year/), assert.match(problems[1], /"mood"/)
  assert.deepEqual(T.readTale('   \n\n').items, [])
  // The same words twice are two parts. Long paragraphs are divided between sentences, and every picture finds a place.
  const twice = parts('Again.\n\nAgain.')
  assert.ok(twice[0].key !== twice[1].key && twice[1].key.endsWith('-2'))
  const long = parts('[picture: a]\n[picture: b]\n[picture: c]\n' + 'This sentence has about fifty letters in all of it. '.repeat(20))
  assert.ok(long.length === 3 && long.every((p) => p.text.length < 460 && /^This.*it\.$/.test(p.text)), long.map((p) => p.text.length).join())
  assert.deepEqual(long.flatMap((p) => p.wishes), ['a', 'b', 'c'])
  // A changed sentence is known again, a new one is not.
  const before = parts('The lamp was lit every evening.\n\nThree men rowed out at first light.'), now = parts('Something entirely different happened.\n\nThree men rowed out before first light.\n\nThe lamp was lit every evening.')
  assert.deepEqual([...T.carry(before, now)], [[now[1].key, before[1].key]])
  // The frame is always covered, however long a picture stays.
  for (const wide of [0.62, 0.8, 1, 1.19, 1.21, 1.31, 2, 5]) for (const ms of [1000, 9000, 60000]) for (const move of ['', 'in', 'out', 'left', 'right', 'still']) for (const turn of [0, 1]) {
    const c = T.camera(wide, ms, turn, move)
    assert.equal(c.fit, 'cover')
    for (const i of [0, 1]) {
      const w = Math.max(1, wide) * c.scale[i], h = Math.max(1, 1 / wide) * c.scale[i]
      assert.ok(c.x[i] - w / 2 <= 0.01 && c.x[i] + w / 2 >= 99.99 && c.y - h / 2 <= 0.01 && c.y + h / 2 >= 99.99, `gap: ${[wide, ms, move, turn]}`)
    }
  }
  assert.equal(T.camera(0.4, 5000, 0).fit, 'blur')
  // Pictures share a part without gaps, and a short film clip fills its time.
  assert.deepEqual(T.shares(6000, 2), [{ picture: 0, view: 0, from: 0, to: 3000 }, { picture: 1, view: 0, from: 3000, to: 6000 }])
  assert.deepEqual(T.shares(20000, 1).map((s) => [s.view, s.from]), [[0, 0], [1, 10000]])
  for (const [length, need] of [[10000, 4000], [3000, 4000], [1500, 9000], [100, 5000]]) {
    const pieces = T.fill(length, need), took = pieces.reduce((n, p) => n + (p.to - p.from) / p.speed, 0)
    assert.ok(Math.abs(took - need) < pieces.length + 5 && pieces.every((p) => p.speed >= 0.59 && p.to <= length + 1), JSON.stringify([length, need, took, pieces[0]]))
  }
  assert.match(T.talePrompt({ about: 'Tea', minutes: 4, language: 'Bangla', notes: '' }), /about 540 spoken words/)
  // What a project says is put right.
  assert.equal(T.readKept('x'), undefined)
  assert.deepEqual(T.readKept({ script: 5, shots: { ab: [{ id: 'q', move: 'fly', credit: 'Me' }, null, { id: 3 }], '../x': [{ id: 'q' }] } }), { script: '', shots: { ab: [{ id: 'q', credit: 'Me' }] } })
  console.log('Documentary scripts')
}
{
  // Color tables: three kinds of files, other ranges, damaged ones, and the coarser copy for projects with many.
  const { parseCube, coarser } = await load('./web/fx.ts'), text = (size, f) => { let out = ''; for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) out += f(...[r, g, b].map((v) => v / (size - 1))).join(' ') + '\n'; return out }
  const look = (lut, ...c) => { const [r, g, b] = c.map((v) => Math.round(v * (lut.size - 1))); return [...lut.data.subarray((r + (g + b * lut.size) * lut.size) * 3).subarray(0, 3)] }
  const swap = parseCube('# made here\nTITLE "Swap"\nLUT_3D_SIZE 3\n' + text(3, (r, g, b) => [b, g, r]), 'Swap.cube')
  assert.deepEqual([swap.size, look(swap, 1, 0.5, 0)], [3, [0, 128, 255]])
  const curve = parseCube('LUT_1D_SIZE 3\n0 0 0\n.25 .5 1\n1 1 1', 'x')
  assert.deepEqual([curve.size, look(curve, 0.5, 0.5, 0.5), look(curve, 0.25, 0.25, 0.25), look(curve, 1, 0, 1)], [65, [64, 128, 255], [32, 64, 128], [255, 0, 255]])
  // Curves first, then the table.
  const both = parseCube('LUT_1D_SIZE 2\nLUT_3D_SIZE 2\n1 1 1\n0 0 0\n' + text(2, (r, g, b) => [b, g, r]), 'x')
  assert.deepEqual(look(both, 1, 0.5, 0), [255, 128, 0])
  // A table that covers more than from black to white, in both ways to say so.
  for (const range of ['DOMAIN_MIN 0 0 0\nDOMAIN_MAX 2 2 2', 'LUT_3D_INPUT_RANGE 0.0 2.0']) assert.deepEqual(look(parseCube(`LUT_3D_SIZE 5\n${range}\n` + text(5, (r, g, b) => [r, g, b]), 'x'), 1, 0.5, 0), [128, 64, 0])
  const fine = parseCube('LUT_3D_SIZE 65\n' + text(65, (r, g, b) => [r * r, g, 1 - b]), 'x'), small = coarser(fine)
  assert.deepEqual([small.size, look(small, 0.5, 0.25, 1), coarser(swap) === swap], [33, look(fine, 0.5, 0.25, 1), true])
  for (const bad of ['', 'LUT_3D_SIZE 2\n0 0 0', 'LUT_3D_SIZE 500', 'LUT_3D_SIZE 2\n' + '0 x 0\n'.repeat(8), 'LUT_1D_SIZE 2\nDOMAIN_MIN 1 1 1\nDOMAIN_MAX 0 0 0\n0 0 0\n1 1 1', 'LUT_3D_SIZE 2.5']) assert.throws(() => parseCube(bad, 'x'), Error)

  // What a grade names is asked for by its exact name, wherever it lay.
  const F = await load('./web/nle/find.ts'), { translate } = await load('./web/nle/fxmap.ts'), { Paint } = await load('./web/nle/paint.ts')
  const node = { match: 'Resolve node', name: 'Warm', on: true, p: { '860000a1': "*'Pack\\Looks/Day.cube" } }, script = { match: 'com.blackmagicdesign.resolvefx.dctl', name: 'DCTL', on: true, p: { DCTLs: 'DCTL\\Mine.dctl', sliderFloatParam0: 0.5, sliderFloatParam1: 2 } }
  assert.deepEqual([F.tablesOf(node), F.tablesOf(script), F.tablesOf({ ...script, p: { DCTLs: 'a.dctle' } })], [['Pack\\Looks/Day.cube'], ['DCTL\\Mine.dctl'], []])
  const adobe = { match: 'ADBE Lumetri', name: 'Lumetri Color', on: true, p: { 25: new Uint8Array(Buffer.from('\0\0C:\\Looks\\Day.cube\0\0', 'utf16le')) } }
  assert.deepEqual(F.tablesOf(adobe), ['Day.cube'])
  const media = { name: 'Day.cube', path: 'Pack\\Looks/Day.cube', table: true }
  assert.deepEqual([F.match(media, [new File([''], 'Day.mp4')]), F.match(media, [new File([''], 'day.CUBE')])?.name], [undefined, 'day.CUBE'])
  const paint = (extra) => Object.assign(new Paint(1920, 1080), { extra }), without = translate(node, paint())
  assert.equal(without.how, 'left'), assert.match(without.note, /“Day\.cube”\. Add that file/)
  for (const e of [node, adobe]) {
    const p = paint((path) => (/Day\.cube$/.test(path) ? { lut: 'one' } : undefined)), said = translate(e, p)
    assert.deepEqual([said.how === 'left', p.s['n1.lut']], [false, 'one'])
  }
  assert.match(translate(script, paint()).note, /Mine\.dctl/)
  console.log('Color tables and what a grade names')
}
