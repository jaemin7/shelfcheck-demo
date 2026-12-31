import { locateSticker } from './sticker.js'
import { locateText } from './textLocator.js'
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'
import { validCode } from './domain.js'
import { canonicalLabel } from './iosLength.js'
import { readLabel39 } from './code39.js'

// Apply mild edge enhancement only to the resampled fallback. Leave the full
// resolution OCR input untouched, and use the same confidence thresholds.
function sharpen({data:src, width, height}) {
  const radius = Math.max(1, Math.round(height / 20))
  const row = radius * width * 4, col = radius * 4
  const data = src.slice()
  for (let y = radius; y < height-radius; y++) {
    for (let x = radius; x < width-radius; x++) {
      const k = (y*width+x)*4
      const bg = (src[k-col]+src[k+col]+src[k-row]+src[k+row])/4
      data[k] = data[k+1] = data[k+2] = 2*src[k]-bg
    }
  }
  return {data, width, height}
}

// A box filter merges small gaps in faint strokes and lets the same physical
// sticker be detected close to the camera. Scale the overlay back to video pixels.
function smallerSticker(frame) {
  const width = frame.width >> 1, height = frame.height >> 1
  const stride = frame.width * 4
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0, dest = 1; y < height; y++) {
    for (let x = 0, p = y * stride * 2 + 1; x < width; x++, p += 8, dest += 4) {
      data[dest] = (frame.data[p] + frame.data[p+4] + frame.data[p+stride] + frame.data[p+stride+4]) >> 2
    }
  }
  const small = locateSticker({ width, height, data })
  if (!small?.lines) return null
  const restore = points => points.map(([x,y]) => [2*x, 2*y])
  const { image, corners } = small.lines[0]
  return { line:{ image, corners:restore(corners) }, corners:restore(small.corners), get bar() { return small.bar } }
}

// Always look for a printed line, including on books without a sticker.
// Parallel bars, if present, offer additional line crops, never a lookup key.
export async function analyzeFrame(frame, verify = false, fallback = verify ? readLabel39 : null) {
  const region = locateSticker(frame)
  if (region?.ambiguous) return { ambiguous: true, lines: [] }
  const small = frame.width >= 540 && (!region || region.length > 210) ? smallerSticker(frame) : null
  let check = ''
  let verifiedRegion
  const crops = []
  let otherBarcode = false
  // The half-size pass also recovers unusually wide or broken stripes.
  for (const sticker of verify || fallback ? [region, small] : []) {
    if (!sticker || check) continue
    const bar = sticker.bar
    crops.push({bar, sticker})
    if (!verify) continue
    const matches = await readBarcodes(bar, {
      formats: ['Code39', 'Code128', 'Code93'], minLineCount: 2, tryRotate: false,
    }).catch(() => [])
    const values = matches.filter(m => m.isValid).map(m => canonicalLabel(m.text))
    if (values.some(value => !validCode(value))) otherBarcode = true
    const unique = new Set(values.filter(validCode))
    if (unique.size > 1) return { ambiguous: true, lines: [] }
    if (unique.size === 1) {
      check = [...unique][0]
      verifiedRegion = sticker
    }
  }
  // Retry only unread stripes. Do not reinterpret a decoded non-library
  // barcode. A disagreement across scales or bands cannot be corroboration.
  if (!check && !otherBarcode && fallback) {
    for (const {bar, sticker} of crops) {
      const candidate = canonicalLabel(fallback(bar))
      if (candidate === null || (check && candidate && candidate !== check)) {
        return { ambiguous: true, lines: [] }
      }
      if (validCode(candidate)) {
        check = candidate
        verifiedRegion ||= sticker
      }
    }
  }
  const lines = locateText(frame, verifiedRegion?.corners, (verifiedRegion || region || small)?.corners)
  if (region) lines.splice(1, 0, region.lines[0])
  if (small) lines.splice(2, 0, small.line)
  if (region) lines.push(region.lines[1])
  if (small) lines.push({ ...small.line, image:sharpen(small.line.image) })
  return { lines, corners: lines[0]?.corners, check }
}

if (typeof self !== 'undefined') {
  let verify = false
  self.onmessage = async ({ data: { id, frame, wasmUrl } }) => {
    try {
      if (wasmUrl) verify = await prepareZXingModule({
        overrides: { locateFile: () => wasmUrl }, fireImmediately: true,
      }).then(() => true, () => false)
      // The local JS reader is also usable if the WASM module failed to load.
      const result = frame ? await analyzeFrame(frame, verify, readLabel39) : {}
      self.postMessage({ id, result }, result.lines?.map(line => line.image.data.buffer) || [])
    } catch (error) {
      self.postMessage({ id, error: error.message || '등록번호 영역 분석 오류' })
    }
  }
}
