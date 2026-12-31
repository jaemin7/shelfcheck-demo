import { digitAt, projectedDigit } from './digitShape.js'
import Tesseract from 'tesseract.js'
import { validCode } from './domain.js'
import { canonicalLabel, wrongLength } from './iosLength.js'

const { createWorker, OEM, PSM } = Tesseract
let ready

// The worker and its model must come from the same offline installation.
export function warmOcr() {
  if (!ready) {
    const root = new URL('./ocr/', document.baseURI).href
    ready = createOcrWorker({
      workerPath: root + 'worker.min.js',
      workerBlobURL: false,
      corePath: root,
      langPath: root,
    }).catch(error => {
      ready = undefined
      throw error
    })
  }
  return ready
}

export async function createOcrWorker(paths) {
  // Some language load failures only reach Tesseract's error callback.
  // Reject those too so a damaged installation cannot stall the scanner.
  const worker = await new Promise((resolve, reject) => {
    createWorker('eng', OEM.LSTM_ONLY, {
      ...paths,
      cacheMethod: 'none',
      errorHandler: reject,
    }, { load_system_dawg: '0', load_freq_dawg: '0' }).then(resolve, reject)
  })
  await worker.setParameters({
    tessedit_pageseg_mode: PSM.SINGLE_LINE,
    tessedit_char_whitelist: 'EWMNew0123456789',
    // Every PGM has dark print on a white border. Do not run a second
    // recognition on inverted noise during a book change.
    tessedit_do_invert: '0',
    invert_threshold: '0',
    user_defined_dpi: '300',
  })
  return worker
}

// Estimate a frame-specific threshold using Otsu's between-class variance.
function inkThreshold(gray) {
  const hist = new Uint32Array(256)
  let total = 0
  for (const v of gray) {
    hist[v]++
    total += v
  }
  let best = 0, count = 0, sum = 0, threshold = 0
  for (let i = 0; i < 255; i++) {
    count += hist[i]
    sum += i * hist[i]
    if (!count || count === gray.length) continue
    const score = (sum * gray.length - total * count) ** 2 / (count * (gray.length - count))
    if (score > best) {
      best = score
      threshold = i
    }
  }
  return threshold
}

// Drop border-connected ink (barcode above, book cover below) and specks.
// Blurry adjacent digits can form a single component.
function components(gray, w, h, threshold) {
  const parts = []
  const queue = new Uint32Array(w * h)
  const visited = new Uint8Array(w * h)
  for (let i = 0; i < gray.length; i++) {
    if (visited[i] || gray[i] > threshold) continue
    let top = h, left = w, right = 0, bottom = 0, n = 1
    visited[i] = 1
    queue[0] = i
    for (let j = 0; j < n; j++) {
      const p = queue[j], x = p % w, y = Math.floor(p / w)
      left = Math.min(x, left)
      right = Math.max(x, right)
      top = Math.min(y, top)
      bottom = Math.max(y, bottom)
      for (let row = Math.max(0, y - 1); row <= Math.min(h - 1, y + 1); row++) {
        for (let col = Math.max(0, x - 1); col <= Math.min(w - 1, x + 1); col++) {
          const k = row * w + col
          if (!visited[k] && gray[k] <= threshold) {
            visited[k] = 1
            queue[n++] = k
          }
        }
      }
    }
    if (!left || !top || right === w - 1 || bottom === h - 1) continue
    const height = bottom - top + 1, width = right - left + 1
    if (height < h * .135 || width < height * .14 || n < height * width * .09) continue
    parts.push({ left, right, height, x: (left + right) / 2, y: (top + bottom) / 2 })
  }
  return parts.sort((a, b) => a.x - b.x)
}

function wellSeparated(cells) {
  if (cells.length !== 7) return false
  const meanHeight = cells.reduce((sum,p) => sum+p.height,0)/7
  const pitch = (cells[6].right-cells[0].left)/7
  return cells.every((p,i) => p.height > meanHeight*.76 && p.height < meanHeight*1.25 &&
    p.right-p.left <= pitch*(i ? 1.23 : 1.65) && (!i || p.left > cells[i-1].right-pitch*.08))
}

// Six components may also mean a valid label with two touching digits.
// Only treat them as a short row when the five digit cells have uniform
// spacing, widths below one pitch and no pronounced change in height.
function regularWrongLength(parts) {
  if (parts.length !== 6 && parts.length !== 8) return false
  const pitch = (parts.at(-1).x - parts[1].x) / (parts.length - 2)
  return parts.every((p, i) => {
    if (i === 0) return p.right-p.left < pitch*1.52
    const gap = (p.x - parts[i-1].x) / pitch
    return gap > .77 && gap < (i === 1 ? 1.38 : 1.23) &&
      p.right-p.left < pitch && Math.abs(p.height-parts[1].height) < parts[1].height*.2
  })
}

function locate({ width: w, height: h, data, aspect }, edge) {
  const gray = new Uint8Array(w * h)
  let darkest = 255
  for (let i = 0, k = 0; i < gray.length; i++, k += 4) {
    gray[i] = (data[k] + data[k + 1] * 2 + data[k + 2]) >> 2
    if (gray[i] < darkest) darkest = gray[i]
  }
  if (edge) {
    // Restore contrast across the stroke at two orientations. Use only
    // pixels of the same photographed line, never a generated character.
    const raw = gray.slice(), r = Math.max(1, Math.round(h*.075)), dy = r*w
    const a = edge === 1 ? r : dy+r, b = edge === 1 ? dy : dy-r
    for (let y=r; y<h-r; y++) for (let x=r, p=y*w+r; x<w-r; x++,p++) {
      const mean = (raw[p-a]+raw[p+a]+raw[p-b]+raw[p+b])/4
      gray[p] = Math.min(255,Math.max(0,Math.round(2*raw[p]-mean)))
    }
  }
  let threshold = inkThreshold(gray)
  // A shallow camera angle compresses the vertical strokes. Faint ink may
  // split a digit into two halves. Ignore small fragments in these crops.
  const oblique = aspect > 7.1
  let parts = components(gray, w, h, threshold)
  if (oblique && parts.length > 7) parts = parts.filter(p => p.height > h * .4)
  // With defocus the entire line can fuse into one or two ink blobs.
  // Accept a darker cut only for seven separated, similarly tall boxes.
  const joinedInk = parts.length > 0 && parts.length < 3
  if (joinedInk && parts[parts.length-1].right-parts[0].left > w*.38) {
    for (const level of [.21,.27,.33,.38]) {
      const cut = threshold - level*(threshold-darkest)
      const recovered = components(gray,w,h,cut)
      if (!wellSeparated(recovered)) continue
      parts = recovered
      threshold = cut
      break
    }
  }
  if (parts.length < 3 || parts.length > (oblique ? 9 : 8)) return null
  const first = parts[0], last = parts[parts.length - 1]
  // A lowercase prefix has a lower centre than the digits. Use the digit
  // baseline for this case so the first digit isn't clipped or sheared.
  const lower = parts.length >= 6 && first.height < .9 * last.height &&
    first.height > .61 * last.height && parts.slice(1).every(p => Math.abs(p.height-last.height) < last.height*.12)
  const start = lower ? parts[1] : first
  const slope = (last.y - start.y) / (last.x - start.x)
  const height = parts.reduce((acc, p) => acc + p.height, 0) / parts.length
  const width = last.right - first.left
  if (width < w * .25 || width / height < 3 || width / height > 12 || Math.abs(slope) > .27) return null
  const cx = first.left + width / 2, cy = start.y + slope * (cx - start.x)
  const sample = (x, y, tilt) => {
    const col = Math.round(cx + x + tilt * y), row = Math.round(cy + y + slope * x)
    return col >= 0 && col < w && row >= 0 && row < h ? gray[row * w + col] : 255
  }

  // Correct perspective by finding the baseline-normal direction that
  // concentrates ink into the fewest columns (upright letter stems).
  let best = -1, shear = 0
  for (let i = -14; i <= 14; i++) {
    const tilt = i * .05
    let score = 0
    for (let x = -width / 2; x <= width / 2; x += 2) {
      let count = 0
      for (let y = -height * .48; y < height * .48; y += 2) {
        if (sample(x, y, tilt) <= threshold) count++
      }
      score += count * count
    }
    if (score > best) {
      best = score
      shear = tilt
    }
  }
  // Only split joined glyphs when we actually need digit verification.
  // Keep Tesseract's original line geometry independent of these boxes.
  let cells
  function separate() {
    if (parts.length >= 7) return parts
    for (const shade of [.16,.28,.4]) {
      const split = components(gray, w, h, threshold - shade * (threshold - darkest))
      if (!wellSeparated(split) || split.some(p => p.height < height*.73)) continue
      if (Math.abs(split[0].left-first.left) > width*.03 || Math.abs(split[6].right-last.right) > width*.03) continue
      return split
    }
    return parts
  }
  return { width, height, sample, shear, threshold, darkest, parts, cx, cy, slope, oblique, joinedInk, lower,
    get cells() { return cells ||= separate() }, readings:[] }
}

// Send one grayscale PGM line to the worker. No full frame or JPEG is saved.
function lineImage(line, textWidth, textHeight, thin = 0, sharpen = false) {
  const width = textWidth + 24, height = textHeight + 24
  const header = new TextEncoder().encode('P5\n' + width + ' ' + height + '\n255\n')
  const bytes = new Uint8ClampedArray(header.length + width * height).fill(255)
  bytes.set(header)
  const threshold = line.threshold - thin * (line.threshold - line.darkest)
  const radius = line.height * .18
  for (let j = 0; j < height; j++) {
    const y = (j - height / 2) * line.height / textHeight
    if (Math.abs(y) > line.height * .56) continue
    for (let i = 0; i < width; i++) {
      const x = (i - width / 2) * line.width / textWidth
      let v = line.sample(x, y, line.shear)
      if (sharpen) {
        const avg = (line.sample(x, y - radius, line.shear) + line.sample(x, y + radius, line.shear)) / 2
        v += 3 * (v - avg)
      }
      bytes[header.length + j * width + i] = (v - threshold) * 2 + 128
    }
  }
  return new Uint8Array(bytes.buffer)
}

// These labels print 5 with a square upper-left corner and a gap below
// the right end of the top bar. A 6 curves up from the left instead.
// Measure patches, not individual pixels, on the deskewed grayscale line.
function fiveOrSix(line, i) {
  const merged = line.parts.length < 7
  const first = line.parts[0]
  const pitch = (line.width - (first.right - first.left)) / 6
  if (line.parts.length > 7 || (merged && (pitch < .4*line.height || pitch > line.height ||
      first.right - first.left > 1.85*pitch))) return ''
  const part = merged ? { x:line.cx + line.width/2 - (6.5-i)*pitch, height:line.height } : line.parts[i]
  const w = merged ? pitch : part.right - part.left
  if (w < 5 || part.height < 10 || w / part.height > 1.2) return ''
  function density(x0, x1, y0, y1) {
    let count = 0
    for (let j = 0; j < 6; j++) {
      const y = (y0 + (y1-y0)*j/5 - .5) * part.height
      for (let k = 0; k < 7; k++) {
        const x = part.x - line.cx + (x0 + (x1-x0)*k/6 - .5) * w
        if (line.sample(x, y, line.shear) <= line.threshold) count++
      }
    }
    return count / 42
  }
  const left = density(.09,.25,.03,.15)
  // For touching glyphs, use the six-digit pitch and check the opening
  // on the lower left. Require agreement with an independently resized OCR.
  if (merged) {
    const waist = density(.13,.34,.565,.645)
    if (waist < .36 && left > .32) return '5'
    if (waist > .93 && left < .60) return '6'
    return ''
  }
  const corner = density(.02,.20,.01,.09)
  const right = density(.77,.91,.19,.26)
  const contrast = (left + corner) / 2 - right
  if (contrast > .06 && left >= .65) return '5'
  if (contrast < -.28 && right >= .6) return '6'
  return ''
}

// Cross-check against the independently read stripes. A 5/6 disagreement
// needs supporting evidence in the printed glyphs themselves.
// A catalog lookup, an isolated barcode or a partial line is never sufficient.
function corroborated(code, line, check) {
  if (!validCode(check) || !validCode(code)) return false
  let differences = 0
  for (let i = 0; i < 7; i++) {
    if (code[i] === check[i]) continue
    if (++differences > 2 || !'56'.includes(code[i]) || !'56'.includes(check[i])) return false
    const d = digitAt(line,i)
    if (!d || d.score < .75 || d.margin < .04 || d.digit !== check[i]) return false
  }
  return true
}

// A compressed 9 can look like 0 or 8 to the recognizer. Neither of
// those has a much darker lower counter. Veto, never substitute a digit.
function plausible(code, line, repeatedImage) {
  if (!validCode(code)) return false
  let faint = false
  for (let i = 1; i < 7; i++) {
    const c = code[i]
    if (!'05689'.includes(c)) continue
    // Fused or fragmented strokes can turn a printed 5 or 9 into an 8 or 0.
    // Estimate equal digit spacing only to reject an unverified reading.
    if ('08'.includes(c) && line.cells.length !== 7) {
      const guess = projectedDigit(line,i)
      if (!guess || guess.digit !== c || guess.score < .64 || guess.margin < .05) return false
      continue
    }
    const d = digitAt(line,i)
    if ('56'.includes(c)) {
      if (d && d.score >= .72 && d.margin >= .035) {
        if (d.digit !== c) return false
      } else if (line.parts.length === 7 || fiveOrSix(line,i) !== c) {
        // Two identical full reads may request another shape check.
        // A different best digit on the raw print remains a veto.
        if (!repeatedImage || (d && d.digit !== c)) return false
        faint = true
      }
    } else if (d && d.digit !== c && d.margin > .08 && d.score > .63) return false
    if ('08'.includes(c) && d && d.digit !== c && d.score > .6) return false
  }
  if (faint) {
    // Keep the same shape tests and confidence requirements. Do not
    // allow this path to verify a barcode conflict or to change the ID.
    let verified = false
    for (const edge of [1,2]) {
      const clearer = locate(repeatedImage, edge)
      if (clearer && Math.abs(clearer.width-line.width) < .05*line.width && plausible(code,clearer)) {
        verified = true
        break
      }
    }
    if (!verified) return false
  }
  if (line.cells.length !== 7) return true
  for (let i = 1; i < code.length; i++) {
    if (code[i] !== '8' && code[i] !== '0') continue
    const part = line.cells[i]
    const center = y => {
      let value = 0
      for (let j = -2; j <= 2; j++) {
        value += line.sample(part.x - line.cx + j * part.height * .03, y * part.height, line.shear)
      }
      return value / 5
    }
    const upper = Math.max(center(-.2), center(-.1))
    const lower = Math.max(center(.2), center(.3))
    if (upper > line.threshold && upper - lower > (line.threshold - line.darkest) * .48) return false
  }
  return true
}

// Read all unaffected characters together without the ambiguous glyphs.
// These are original pixels from the label. Never feed the worker rendered
// guesses, catalog IDs or digits inferred from the barcode.
function remainingImage(line, code) {
  const count = code.replace(/[56]/g,'').length
  // Short remnants give the OCR engine little context. Narrow and erode
  // heavy strokes only in this extra check, leaving the original intact.
  const short = count <= 3
  const w = short ? 26 : 28, h = short ? 46 : 42, pitch = w + (short ? 5 : 6)
  const width = count*pitch + 24, height = h + 24
  const header = new TextEncoder().encode('P5\n'+width+' '+height+'\n255\n')
  const out = new Uint8ClampedArray(header.length + width*height).fill(255)
  out.set(header)
  const threshold = line.threshold - (short ? .15*(line.threshold-line.darkest) : 0)
  let left = 12
  for (let i=0; i<7; i++) {
    if ('56'.includes(code[i])) continue
    const p = line.cells[i], x = p.x-line.cx
    const span = Math.min(w,Math.round(w*(p.right-p.left)/p.height*1.55))
    const start = left+Math.round((w-span)/2)
    const radius = p.height*.04
    for (let row=0; row<h; row++) {
      const sy = ((row+.5)/h-.5)*p.height
      for (let k=0; k<span; k++) {
        const sx = x+((k+.5)/span-.5)*(p.right-p.left)
        let v = line.sample(sx,sy,line.shear)
        if (short) v = Math.max(v,line.sample(sx,sy-radius,line.shear),line.sample(sx,sy+radius,line.shear),
          line.sample(sx-radius,sy,line.shear),line.sample(sx+radius,sy,line.shear))
        out[header.length+(row+12)*width+start+k] = (v-threshold)*4+128
      }
    }
    left += pitch
  }
  return new Uint8Array(out.buffer)
}

// A changed digit requires clear strokes, a full OCR candidate, no other
// conflicting digit and an independent read of the remaining text.
// If that fails do not manufacture a number by swapping 5s and 6s.
async function verifyAmbiguousDigits(line, first, retry, worker) {
  let a=canonicalLabel(first.text.trim()), b=canonicalLabel(retry.text.trim())
  if (!validCode(a)) [a,b]=[b,a]
  if (!validCode(a) || !/[56]/.test(a) || line.cells.length!==7) return null
  const rest=a.replace(/[56]/g,'')
  if (rest.length<3 || b.replace(/[56]/g,'')!==rest) return null
  // A broken 5 can disappear or split on one pass. The other read must
  // be complete and the same non-5/6 sequence must survive both passes.
  const partial=!validCode(b)
  if (partial) b=a
  let resolved='', changes=0
  for (let i=0;i<7;i++) {
    if (!'56'.includes(a[i])) {
      if (a[i]!==b[i]) return null
      resolved+=a[i]
      continue
    }
    if (!'56'.includes(b[i])) return null
    const d=digitAt(line,i)
    if (!d || !'56'.includes(d.digit) || d.score<.75 || d.margin<.035) return null
    if (partial || a[i]!==d.digit || b[i]!==d.digit) {
      if (d.score<.80 || d.margin<.043) return null
      if (a[i]!==d.digit && ++changes>2) return null
      if (a[i]===b[i] && fiveOrSix(line,i)!==d.digit) return null
    }
    resolved+=d.digit
  }
  if (!plausible(resolved,line)) return null
  const {data}=await worker.recognize(remainingImage(line,a))
  return canonicalLabel(data.text.trim())===rest && data.confidence>=(partial ? 70 : 60) ? resolved : null
}

export async function readPrintedCode(imageData, reader, check = '', stale, observeLength) {
  const line = locate(imageData)
  if (!line) return null
  check = canonicalLabel(check)
  const warningOnly = imageData.warningOnly || (line.parts.length === 8 && !line.oblique) ||
    regularWrongLength(line.parts)
  if (warningOnly && (!observeLength || check)) return null
  const worker = reader || await warmOcr()
  // Keep condensed labels and small reconstructed strokes closer to their
  // original proportions. Large, clear print retains the wider sampling.
  const compact = imageData.aspect < 5.2
  const soft = line.oblique && !imageData.enhanced && line.height < imageData.height * .59
  const first = soft ? lineImage(line, 242, 42, 0, true)
    : line.oblique ? lineImage(line, 282, 44, .55)
    : imageData.enhanced ? lineImage(line, 248, 44)
    : compact ? lineImage(line, 244, 42) : lineImage(line, 282, 44)
  const { data } = await worker.recognize(first)
  const code = canonicalLabel(data.text.trim())
  if (!warningOnly && corroborated(code, line, check)) return check
  // Motion, background text and upside-down rows often yield only
  // fragments. Spend the next recognition on another crop or fresh frame.
  if (code.replace(/\D/g,'').length < 3) return null
  const touching = line.parts.length < 7 && /[56]/.test(code)
  if (!warningOnly && !check && !touching && !line.joinedInk && data.confidence >= 75 && plausible(code, line)) return code
  if (!check && observeLength && wrongLength(code) && code.length === line.parts.length && data.confidence >= 75) {
    observeLength(code)
    return null
  }
  if (stale?.()) return check && validCode(code) ? code : null
  // Try a narrower aspect ratio for condensed print. Never resolve conflicting
  // results by picking whichever registration number happens to exist in the DB.
  const retryImage = soft ? lineImage(line, 218, 36, 0, true)
    : line.oblique ? lineImage(line, 242, 42, .67)
    : compact || imageData.enhanced || line.lower ? lineImage(line, 188, 36) : lineImage(line, 154, 32)
  const { data: retry } = await worker.recognize(retryImage)
  const other = canonicalLabel(retry.text.trim())
  if (!check && observeLength && wrongLength(other) && other.length === line.parts.length &&
      ((code === other && Math.max(data.confidence,retry.confidence) >= 60) ||
      (retry.confidence >= 75 && !validCode(code) && !wrongLength(code)))) {
    observeLength(other)
    return null
  }
  if (warningOnly) return null
  if (corroborated(other, line, check)) return check
  // Preserve the disagreement for the tracker, which blocks this reading.
  if (check) return validCode(code) ? code : validCode(other) ? other : null
  const conflict = validCode(code) && validCode(other) && code !== other
  const joined = line.parts.length < 7 && /[56]/.test(other) && other !== code
  const repeated = code === other && Math.max(data.confidence,retry.confidence) >= 60
  if (!conflict && !joined && (!line.joinedInk || other === code) && (retry.confidence >= 75 || repeated) &&
      plausible(other,line,repeated && !stale?.() ? imageData : null)) return other
  return stale?.() ? null : verifyAmbiguousDigits(line,data,retry,worker)
}
