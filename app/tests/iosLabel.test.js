import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { trackBooks } from '../src/domain.js'
import { analyzeFrame } from '../src/decoder.worker.js'
import { canonicalLabel, createLengthWarningTracker, wrongLength } from '../src/iosLength.js'
import { createOcrWorker, readPrintedCode } from '../src/ocr.js'

// Isolated components for checking the reader's decisions with scripted OCR.
function boxes(count) {
  const width = 320, height = 80
  const data = new Uint8ClampedArray(width*height*4).fill(255)
  for (let i = 0; i < count; i++) {
    const left = 40 + 29*i
    for (let y = 20; y < 60; y++) for (let x = left; x < left+20; x++) {
      const offset = (y*width+x)*4
      data.fill(0,offset,offset+3)
    }
  }
  return { width, height, data }
}

function reader(text, confidence = 91) {
  return { recognize: async () => ({data:{text,confidence}}) }
}

test('iPhone canonicalizes e and w before corroboration and keeps conflicts', async () => {
  assert.equal(canonicalLabel(null), null)
  assert.equal(canonicalLabel('m930002'), 'm930002')
  assert.equal(canonicalLabel('n930002'), 'n930002')
  assert.equal(canonicalLabel('E12e412'), 'E12e412')
  for (const prefix of ['E','M','N','W','e','w']) {
    const value = prefix + '930002'
    const expected = value.toUpperCase()
    assert.equal(await readPrintedCode(boxes(7), reader(value)), expected)
    assert.equal(await readPrintedCode(boxes(7), reader(value), value), expected)
    const different = 'W930003'
    const printed = await readPrintedCode(boxes(7), reader(value), different)
    const outcome = trackBooks()([printed], 0, {}, different)
    assert.equal(outcome.mismatch, true)
    assert.equal(outcome.fresh, null)
    assert.equal(await readPrintedCode(boxes(7), reader(value, 24)), null)
  }
})

test('wrong lengths never supply a candidate, even on a truncated eight-glyph read', async () => {
  for (const value of ['e93000','w9300023','M93000','N9300023']) {
    const observations = []
    const observe = candidate => observations.push(candidate)
    const image = boxes(value.length)
    assert.equal(await readPrintedCode(image,reader(value)), null)
    assert.equal(await readPrintedCode(image,reader(value,30),'',undefined,observe), null)
    assert.equal(observations.length, 0)
    assert.equal(await readPrintedCode(image,reader(value),'',undefined,observe), null)
    assert.deepEqual(observations, [value.toUpperCase()])
  }
  assert.equal(await readPrintedCode(boxes(8),reader('e930002'),'E930002'), null)
  assert.equal(await readPrintedCode(boxes(8),reader('e930002'),'',undefined,()=>{}), null)
  assert.equal(await readPrintedCode(boxes(6),reader('e930002'),'E930002'), null)
  assert.equal(await readPrintedCode(boxes(6),reader('e930002'),'',undefined,()=>{}), null)
  for (const text of ['X93000','E930002','W1234','N93000234','M12O41','E93000.']) {
    assert.equal(wrongLength(text), false)
  }
})

test('warnings need three separate consistent exposures and reset after a conflict or timeout', () => {
  const a = 'E93000', b = 'W9300023'
  const tracker = createLengthWarningTracker()
  function submit(now, samples, printed, check, ambiguous) {
    samples.forEach(tracker.observe)
    return tracker.finish(printed, check, ambiguous, now)
  }
  assert.equal(submit(0,[a,a,a]), false)
  assert.equal(submit(100,[a,b]), false)
  assert.equal(submit(200,[a]), false)
  assert.equal(submit(300,[a]), false)
  assert.equal(submit(400,[a],null,'E930002'), false)
  assert.equal(submit(500,[a]), false)
  assert.equal(submit(600,[a]), false)
  assert.equal(submit(700,[a],null,'',true), false)
  assert.equal(submit(800,[a]), false)
  assert.equal(submit(900,[a]), false)
  assert.equal(submit(1000,[a],'E930002'), false)
  assert.equal(submit(1100,[a]), false)
  assert.equal(submit(1200,[a]), false)
  assert.equal(submit(2800,[a]), false)
  assert.equal(submit(2900,[a]), false)
  for (const now of [3000,3100,3200]) assert.equal(submit(now,[]), false)
  assert.equal(submit(3300,[a]), false)
  assert.equal(submit(3400,[a]), false)
  assert.equal(submit(3500,[b]), false)
  assert.equal(submit(3600,[b]), false)
  assert.equal(submit(3700,[]), false)
  assert.equal(submit(3800,[b]), true)
})

// Optional real-model integration, using an optional local installation of sharp.
const require = createRequire(import.meta.url)
let sharp
try { sharp = require('sharp') } catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND') throw error
}
test('offline synthetic camera frames distinguish five, six and seven digits', { skip: !sharp }, async () => {
  const worker = await createOcrWorker({langPath:'node_modules/@tesseract.js-data/eng/4.0.0_best_int'})
  try {
    for (const prefix of ['E','W','M','N','e','w']) for (const digits of ['12345','123456','1234567']) {
      const input = prefix + digits
      const svg = '<svg width="640" height="400"><rect width="100%" height="100%" fill="white"/>' +
        '<text x="320" y="221.6" font-family="Arial" font-size="60" font-weight="700" text-anchor="middle">' +
        input + '</text></svg>'
      const data = await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer()
      const {lines} = await analyzeFrame({data,width:640,height:400})
      const warnings = []
      let printed = null
      for (const {image} of lines) {
        printed = await readPrintedCode(image,worker,'',undefined,value => warnings.push(value))
        if (printed) break
      }
      const valid = digits.length === 6
      assert.equal(printed,valid ? input.toUpperCase() : null)
      assert.deepEqual(warnings,valid ? [] : [input.toUpperCase()])
    }
  } finally {
    await worker.terminate()
  }
})
